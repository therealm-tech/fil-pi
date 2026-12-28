import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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

async function startSession(session: string, mode = "print") {
  const handlers = new Map<string, Handler>();
  const registerMcpServer = vi.fn();
  const notify = vi.fn();
  const pi = {
    on: (event: string, handler: Handler) => handlers.set(event, handler),
    registerMcpServer,
  };
  // The extension only uses these two methods of Pi's API.
  fil(pi as unknown as ExtensionAPI);
  const ctx = { mode, sessionManager: { getSessionId: () => session }, ui: { notify } };
  const emit = async (event: string, payload: object) => handlers.get(event)?.(payload, ctx);
  await emit("session_start", { reason: "startup" });
  const server = registerMcpServer.mock.calls[0]?.[1];
  return { emit, registerMcpServer, server, notify };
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

    await startSession("s1", "tui");

    expect(recordedCall()).toEqual({
      args: ["hook"],
      input: { hook_event_name: "SessionStart", session_id: "s1" },
      backend: "herdr-core",
    });
  });

  it.each(["print", "json", "rpc"])("runs no hook in %s mode", async (mode) => {
    installRecordingFil();

    await startSession("s1", mode);

    expect(existsSync(join(bin, "call.json"))).toBe(false);
  });

  it("connects fil even when the hook fails", async () => {
    installFil(`console.error("herdr-core cannot be reached"); process.exit(1);`);

    const { registerMcpServer, notify } = await startSession("s1", "tui");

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
    ["a list", "[]", "must hold a JSON object"],
    ["broken JSON", "{", "fil.json: "],
  ])("keeps fil off when it holds %s", async (_case, content, reason) => {
    writeFileSync(join(bin, "fil.json"), content);

    const { registerMcpServer, notify } = await startSession("s1");

    expect(registerMcpServer).not.toHaveBeenCalled();
    expect(notify).toHaveBeenCalledExactlyOnceWith(expect.stringContaining(reason), "error");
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
