import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fil from "../src/index.ts";

type Handler = (event: unknown, ctx: unknown) => unknown;

const FIL_VARIABLES = [
  "FIL_DATABASE",
  "FIL_BACKEND",
  "FIL_SCOPES",
  "FIL_LOG_FILTER",
  "FIL_LOG_FORMAT",
];

let bin: string;

beforeEach(() => {
  bin = mkdtempSync(join(tmpdir(), "fil-pi-"));
  vi.stubEnv("PATH", bin);
  vi.stubEnv("PI_CODING_AGENT_DIR", bin);
  for (const variable of FIL_VARIABLES) vi.stubEnv(variable, undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  rmSync(bin, { recursive: true });
});

function installFil(script: string): void {
  const path = join(bin, "fil");
  writeFileSync(path, `#!${process.execPath}\n${script}`);
  chmodSync(path, 0o755);
}

function installRecordingFil(): void {
  installFil(`
    const { readFileSync, writeFileSync } = require("node:fs");
    const args = process.argv.slice(2);
    const input = JSON.parse(readFileSync(0, "utf8"));
    const backend = process.env.FIL_BACKEND;
    writeFileSync(${JSON.stringify(join(bin, "call.json"))}, JSON.stringify({ args, input, backend }));
  `);
}

function recordedCall(): unknown {
  return JSON.parse(readFileSync(join(bin, "call.json"), "utf8"));
}

function configure(settings: object): void {
  writeFileSync(join(bin, "fil.json"), JSON.stringify(settings));
}

interface Start {
  mode?: string;
  cwd?: string;
  reason?: string;
  entries?: object[];
  signedIn?: boolean;
}

async function startSession(
  session: string,
  { mode = "print", cwd = "/", reason = "startup", entries = [], signedIn = true }: Start = {},
) {
  const handlers = new Map<string, Handler>();
  const registerMcpServer = vi.fn();
  const notify = vi.fn();
  const ctx = {
    mode,
    cwd,
    model: { provider: "pi", id: "default" },
    modelRegistry: {
      find: (provider: string, id: string) => (provider === "gone" ? undefined : { provider, id }),
    },
    sessionManager: { getSessionId: () => session, getEntries: () => entries },
    ui: { notify },
  };
  const emit = async (event: string, payload: object) => handlers.get(event)?.(payload, ctx);
  const select = async (name: string) => {
    const [provider = "", ...id] = name.split("/");
    ctx.model = { provider, id: id.join("/") };
    await emit("model_select", { model: ctx.model, source: "set" });
  };
  const setThinkingLevel = vi.fn();
  const pi = {
    getThinkingLevel: () => "high",
    setThinkingLevel,
    on: (event: string, handler: Handler) => handlers.set(event, handler),
    registerMcpServer,
    setModel: async (model: { provider: string; id: string }) => {
      if (signedIn) await select(`${model.provider}/${model.id}`);
      return signedIn;
    },
  };
  // The extension only uses these methods of Pi's API.
  fil(pi as unknown as ExtensionAPI);
  await emit("session_start", { reason });
  const server = registerMcpServer.mock.calls[0]?.[1];
  const model = () => `${ctx.model.provider}/${ctx.model.id}`;
  return { emit, registerMcpServer, server, notify, select, model, setThinkingLevel };
}

function shellResult(command: string, output: string) {
  return { toolName: "bash", input: { command }, content: [{ type: "text", text: output }] };
}

describe("session start", () => {
  it("connects fil with the session id", async () => {
    const { registerMcpServer } = await startSession("s1");

    expect(registerMcpServer).toHaveBeenCalledExactlyOnceWith(
      "fil",
      expect.objectContaining({ command: "fil", args: ["mcp", "--session-id", "s1"] }),
    );
  });

  it("describes fil within what Pi shows the model", async () => {
    const { server } = await startSession("s1");

    expect(server.description.length).toBeLessThanOrEqual(250);
    expect(server.description).not.toContain("\n");
  });

  it("tells the hook which session the terminal runs", async () => {
    installRecordingFil();
    configure({ backend: "herdr-core" });

    await startSession("s1", { mode: "tui" });

    expect(recordedCall()).toEqual({
      args: ["hook"],
      input: { hook_event_name: "SessionStart", session_id: "s1" },
      backend: "herdr-core",
    });
  });

  it.each(["print", "json", "rpc"])("runs no hook in %s mode", async (mode) => {
    installRecordingFil();

    await startSession("s1", { mode });

    expect(existsSync(join(bin, "call.json"))).toBe(false);
  });

  it("connects fil even when the hook fails", async () => {
    installFil(`console.error("herdr-core cannot be reached"); process.exit(1);`);

    const { registerMcpServer, notify } = await startSession("s1", { mode: "tui" });

    expect(registerMcpServer).toHaveBeenCalledOnce();
    expect(notify).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining("herdr-core cannot be reached"),
      "warning",
    );
  });
});

describe("configuration file", () => {
  it("is optional", async () => {
    const { server } = await startSession("s1");

    expect(server.env).toEqual({});
  });

  it("gives fil each of its settings", async () => {
    configure({
      database: "/data/fil.db",
      backend: "herdr",
      scopes: { work: "~/work", home: ["~/personal", "/srv/home"] },
      logFilter: "debug",
      logFormat: "json",
    });

    const { server } = await startSession("s1");

    expect(server.env).toEqual({
      FIL_DATABASE: "/data/fil.db",
      FIL_BACKEND: "herdr",
      FIL_SCOPES: "work=~/work,home=~/personal,home=/srv/home",
      FIL_LOG_FILTER: "debug",
      FIL_LOG_FORMAT: "json",
    });
  });

  it("expands the home directory in the path of the database", async () => {
    configure({ database: "~/fil.db" });

    const { server } = await startSession("s1");

    expect(server.env).toEqual({ FIL_DATABASE: join(homedir(), "fil.db") });
  });

  it("loses to the environment", async () => {
    vi.stubEnv("FIL_BACKEND", "none");
    configure({ backend: "herdr", logFilter: "debug" });

    const { server } = await startSession("s1");

    expect(server.env).toEqual({ FIL_LOG_FILTER: "debug" });
  });

  it.each([
    ["an unknown setting", '{ "backends": "herdr" }', 'unknown setting "backends"'],
    ["a setting of the wrong type", '{ "backend": 1 }', '"backend" must be a string'],
    ["a scope without a directory", '{ "scopes": { "work": [""] } }', '"scopes" must be'],
    [
      "a model without its provider",
      '{ "scopes": { "work": { "directories": "/work", "model": "opus" } } }',
      '"scopes" must be',
    ],
    [
      "an unknown setting of a scope",
      '{ "scopes": { "work": { "directories": "/work", "models": "a/b" } } }',
      '"scopes" must be',
    ],
    ["a list", "[]", "must hold a JSON object"],
    ["broken JSON", "{", "fil.json: "],
  ])("keeps fil off when it holds %s", async (_case, content, reason) => {
    writeFileSync(join(bin, "fil.json"), content);

    const { registerMcpServer, notify } = await startSession("s1");

    expect(registerMcpServer).not.toHaveBeenCalled();
    expect(notify).toHaveBeenCalledExactlyOnceWith(expect.stringContaining(reason), "error");
  });
});

describe("model of a scope", () => {
  const scopes = { work: { directories: "/work", model: "a/first" }, home: "/home" };

  async function selectedIn(cwd: string, model: string): Promise<void> {
    const { select } = await startSession("before", { cwd });
    await select(model);
  }

  it("is the one last selected there", async () => {
    configure({ scopes });
    await selectedIn("/work/api", "a/b/c");

    const { model } = await startSession("s1", { cwd: "/work/web" });

    expect(model()).toBe("a/b/c");
  });

  it("is the one of the configuration file until one is selected", async () => {
    configure({ scopes });

    const { model } = await startSession("s1", { cwd: "/work" });

    expect(model()).toBe("a/first");
  });

  it("follows the configuration file when the user selected none", async () => {
    configure({ scopes });
    await startSession("before", { cwd: "/work" });
    configure({ scopes: { work: { directories: "/work", model: "a/second" } } });

    const { model } = await startSession("s1", { cwd: "/work" });

    expect(model()).toBe("a/second");
  });

  it("leaves the other scopes alone", async () => {
    configure({ scopes });
    await selectedIn("/work", "a/b");

    const { model } = await startSession("s1", { cwd: "/home" });

    expect(model()).toBe("pi/default");
  });

  it("is not kept outside every scope", async () => {
    configure({ scopes });

    await selectedIn("/workshop", "a/b");

    expect(existsSync(join(bin, "fil-state.json"))).toBe(false);
  });

  it("is the one of the closest scope", async () => {
    configure({
      scopes: { client: { directories: "/work/client", model: "a/client" }, ...scopes },
    });

    const { model } = await startSession("s1", { cwd: "/work/client/api" });

    expect(model()).toBe("a/client");
  });

  it("applies to the scopes of the environment", async () => {
    vi.stubEnv("FIL_SCOPES", "work=/elsewhere");
    configure({ scopes });

    const { model } = await startSession("s1", { cwd: "/elsewhere" });

    expect(model()).toBe("a/first");
  });

  it("follows the symbolic links of a directory", async () => {
    mkdirSync(join(bin, "real"));
    symlinkSync(join(bin, "real"), join(bin, "link"));
    configure({ scopes: { work: { directories: join(bin, "link"), model: "a/first" } } });

    const { model } = await startSession("s1", { cwd: join(bin, "real", "gone") });

    expect(model()).toBe("a/first");
  });

  it("applies to a session opened with /new", async () => {
    configure({ scopes });

    const { model } = await startSession("s1", { cwd: "/work", reason: "new" });

    expect(model()).toBe("a/first");
  });

  it.each([
    ["continued", { reason: "startup", entries: [{ type: "message" }] }],
    ["resumed", { reason: "resume" }],
    ["reloaded", { reason: "reload" }],
  ])("does not replace the one of a session that is %s", async (_case, start) => {
    configure({ scopes });

    const { model } = await startSession("s1", { cwd: "/work", ...start });

    expect(model()).toBe("pi/default");
  });

  it.each([
    ["startup", "--model"],
    ["startup", "--models"],
    ["new", "--model"],
  ])("loses to the command line on %s with %s", async (reason, flag) => {
    vi.spyOn(process, "argv", "get").mockReturnValue(["node", "pi", flag, "default"]);
    configure({ scopes });

    const { model } = await startSession("s1", { cwd: "/work", reason });

    expect(model()).toBe("pi/default");
  });

  it("keeps the thinking level of the command line", async () => {
    vi.spyOn(process, "argv", "get").mockReturnValue(["node", "pi", "--thinking", "high"]);
    configure({ scopes });

    const { setThinkingLevel } = await startSession("s1", { cwd: "/work" });

    expect(setThinkingLevel).toHaveBeenCalledExactlyOnceWith("high");
  });

  it("survives a damaged state file", async () => {
    configure({ scopes });
    writeFileSync(join(bin, "fil-state.json"), "{");

    const { model } = await startSession("s1", { cwd: "/work" });

    expect(model()).toBe("a/first");
  });

  it.each([
    ["Pi does not know it", "gone/model", true],
    ["Pi is not signed in", "a/b", false],
  ])("warns when %s", async (reason, name, signedIn) => {
    configure({ scopes: { work: { directories: "/work", model: name } } });

    const { notify, server } = await startSession("s1", { cwd: "/work", signedIn });

    expect(notify).toHaveBeenCalledExactlyOnceWith(expect.stringContaining(reason), "warning");
    expect(server).toBeDefined();
  });

  it("warns when it cannot be written", async () => {
    configure({ scopes });
    mkdirSync(join(bin, "fil-state.json"));
    const { select, notify } = await startSession("s1", { cwd: "/work" });

    await select("a/b");

    expect(notify).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining("Cannot remember the model"),
      "warning",
    );
  });
});

describe("tool result", () => {
  it("hands a shell command and its output to the hook", async () => {
    installRecordingFil();
    const { emit } = await startSession("s1");

    await emit(
      "tool_result",
      shellResult("gh pr create --title x", "https://github.com/o/r/pull/4\n"),
    );

    expect(recordedCall()).toEqual({
      args: ["hook"],
      input: {
        hook_event_name: "PostToolUse",
        session_id: "s1",
        tool_input: { command: "gh pr create --title x" },
        tool_response: { stdout: "https://github.com/o/r/pull/4\n" },
      },
    });
  });

  it("hands a PowerShell command and its output to the hook", async () => {
    installRecordingFil();
    const { emit } = await startSession("s1");
    const result = shellResult("gh pr create --title x", "https://github.com/o/r/pull/4\r\n");

    await emit("tool_result", { ...result, toolName: "powershell" });

    expect(recordedCall()).toMatchObject({
      input: {
        tool_input: { command: "gh pr create --title x" },
        tool_response: { stdout: "https://github.com/o/r/pull/4\r\n" },
      },
    });
  });

  it("gives the hook the settings of the configuration file", async () => {
    installRecordingFil();
    configure({ backend: "herdr" });
    const { emit } = await startSession("s1");

    await emit("tool_result", shellResult("ls", ""));

    expect(recordedCall()).toMatchObject({ backend: "herdr" });
  });

  it("runs no hook when the configuration file is invalid", async () => {
    installRecordingFil();
    configure({ backend: 1 });
    const { emit } = await startSession("s1");

    await emit("tool_result", shellResult("ls", ""));

    expect(existsSync(join(bin, "call.json"))).toBe(false);
  });

  it("ignores the other tools", async () => {
    installRecordingFil();
    const { emit } = await startSession("s1");

    await emit("tool_result", { ...shellResult("ls", ""), toolName: "read" });

    expect(existsSync(join(bin, "call.json"))).toBe(false);
  });

  it("warns once when fil is not installed", async () => {
    const { emit, notify } = await startSession("s1");

    await emit("tool_result", shellResult("ls", ""));
    await emit("tool_result", shellResult("ls", ""));

    expect(notify).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("ENOENT"), "warning");
  });

  it("warns with the error fil prints", async () => {
    installFil(`console.error("no home directory"); process.exit(1);`);
    const { emit, notify } = await startSession("s1");

    await emit("tool_result", shellResult("ls", ""));

    expect(notify).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining("no home directory"),
      "warning",
    );
  });

  it("survives a hook that stops before reading a large output", async () => {
    installFil("process.exit(0);");
    const { emit, notify } = await startSession("s1");

    await emit("tool_result", shellResult("cat big", "x".repeat(5_000_000)));

    expect(notify).not.toHaveBeenCalled();
  });
});
