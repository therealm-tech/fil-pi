import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fil from "../src/index.ts";

type Handler = (event: unknown, ctx: unknown) => unknown;

let bin: string;

beforeEach(() => {
  bin = mkdtempSync(join(tmpdir(), "fil-pi-"));
  vi.stubEnv("PATH", bin);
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
    writeFileSync(${JSON.stringify(join(bin, "call.json"))}, JSON.stringify({ args, input }));
  `);
}

function recordedCall(): unknown {
  return JSON.parse(readFileSync(join(bin, "call.json"), "utf8"));
}

function loadExtension(session: string) {
  const handlers = new Map<string, Handler>();
  const registerMcpServer = vi.fn();
  const notify = vi.fn();
  const pi = {
    on: (event: string, handler: Handler) => handlers.set(event, handler),
    registerMcpServer,
  };
  // The extension only uses these two methods of Pi's API.
  fil(pi as unknown as ExtensionAPI);
  const ctx = { sessionManager: { getSessionId: () => session }, ui: { notify } };
  const emit = async (event: string, payload: object) => handlers.get(event)?.(payload, ctx);
  return { emit, registerMcpServer, notify };
}

function shellResult(command: string, output: string) {
  return { toolName: "bash", input: { command }, content: [{ type: "text", text: output }] };
}

describe("session start", () => {
  it("connects fil with the session id", async () => {
    const { emit, registerMcpServer } = loadExtension("s1");

    await emit("session_start", { reason: "startup" });

    expect(registerMcpServer).toHaveBeenCalledExactlyOnceWith(
      "fil",
      expect.objectContaining({ command: "fil", args: ["mcp", "--session-id", "s1"] }),
    );
  });

  it("describes fil within what Pi shows the model", async () => {
    const { emit, registerMcpServer } = loadExtension("s1");

    await emit("session_start", { reason: "startup" });

    const { description } = registerMcpServer.mock.calls[0]?.[1] ?? {};
    expect(description.length).toBeLessThanOrEqual(250);
    expect(description).not.toContain("\n");
  });
});

describe("tool result", () => {
  it("hands a shell command and its output to the hook", async () => {
    installRecordingFil();
    const { emit } = loadExtension("s1");

    await emit(
      "tool_result",
      shellResult("gh pr create --title x", "https://github.com/o/r/pull/4\n"),
    );

    expect(recordedCall()).toEqual({
      args: ["hook"],
      input: {
        session_id: "s1",
        tool_input: { command: "gh pr create --title x" },
        tool_response: { stdout: "https://github.com/o/r/pull/4\n" },
      },
    });
  });

  it("ignores the other tools", async () => {
    installRecordingFil();
    const { emit } = loadExtension("s1");

    await emit("tool_result", { ...shellResult("ls", ""), toolName: "read" });

    expect(existsSync(join(bin, "call.json"))).toBe(false);
  });

  it("warns once when fil is not installed", async () => {
    const { emit, notify } = loadExtension("s1");

    await emit("tool_result", shellResult("ls", ""));
    await emit("tool_result", shellResult("ls", ""));

    expect(notify).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("ENOENT"), "warning");
  });

  it("warns with the error fil prints", async () => {
    installFil(`console.error("no home directory"); process.exit(1);`);
    const { emit, notify } = loadExtension("s1");

    await emit("tool_result", shellResult("ls", ""));

    expect(notify).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining("no home directory"),
      "warning",
    );
  });

  it("survives a hook that stops before reading a large output", async () => {
    installFil("process.exit(0);");
    const { emit, notify } = loadExtension("s1");

    await emit("tool_result", shellResult("cat big", "x".repeat(5_000_000)));

    expect(notify).not.toHaveBeenCalled();
  });
});
