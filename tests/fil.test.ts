// Runs the fil that mise.toml pins, to catch a release that stops understanding the extension.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { DatabaseSync } from "node:sqlite";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import fil from "../src/index.ts";

type Handler = (event: unknown, ctx: unknown) => unknown;

interface Server {
  command: string;
  args: string[];
  env: Record<string, string>;
}

const INITIALIZE = {
  jsonrpc: "2.0",
  id: 1,
  method: "initialize",
  params: {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "fil-pi-tests", version: "0.0.0" },
  },
};

let directory: string;
let database: string;

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "fil-pi-"));
  database = join(directory, "fil.db");
  for (const name of Object.keys(process.env)) {
    if (name.startsWith("FIL_")) vi.stubEnv(name, undefined);
  }
  vi.stubEnv("PI_CODING_AGENT_DIR", directory);
  writeFileSync(join(directory, "fil.json"), JSON.stringify({ database }));
});

afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(directory, { recursive: true });
});

async function startSession(session: string) {
  const handlers = new Map<string, Handler>();
  const registerMcpServer = vi.fn<(name: string, server: Server) => void>();
  const notify = vi.fn();
  const on = (event: string, handler: Handler) => handlers.set(event, handler);
  // The extension only uses these two methods of Pi's API.
  fil({ on, registerMcpServer } as unknown as ExtensionAPI);
  const sessionManager = { getSessionId: () => session, getEntries: () => [] };
  const ctx = { cwd: directory, sessionManager, ui: { notify } };
  const emit = async (event: string, payload: object) => handlers.get(event)?.(payload, ctx);
  await emit("session_start", { reason: "startup" });
  return { emit, notify, registerMcpServer };
}

function recordedPullRequests(): unknown[] {
  const db = new DatabaseSync(database);
  try {
    return db.prepare("SELECT url, session_id AS session FROM pull_requests").all();
  } finally {
    db.close();
  }
}

async function firstAnswer({ command, args, env }: Server, request: object): Promise<unknown> {
  const server = spawn(command, args, {
    env: { ...process.env, ...env },
    stdio: ["pipe", "pipe", "pipe"],
  });
  let stderr = "";
  server.stderr.setEncoding("utf8").on("data", (chunk: string) => {
    stderr += chunk;
  });
  const closed = once(server, "close");
  closed.catch(() => {});
  server.stdin.on("error", () => {});
  server.stdin.write(`${JSON.stringify(request)}\n`);
  try {
    const answer = once(createInterface({ input: server.stdout }), "line");
    const stopped = closed.then(() => Promise.reject(new Error(`fil mcp stopped: ${stderr}`)));
    const [line] = await Promise.race([answer, stopped]);
    return JSON.parse(line);
  } finally {
    server.kill();
    await closed;
  }
}

it("records the pull request a session opens", async () => {
  const { emit, notify } = await startSession("s1");

  await emit("tool_result", {
    toolName: "bash",
    input: { command: "gh pr create --title x" },
    content: [{ type: "text", text: "https://github.com/o/r/pull/4\n" }],
  });

  expect(notify).not.toHaveBeenCalled();
  expect(recordedPullRequests()).toEqual([{ url: "https://github.com/o/r/pull/4", session: "s1" }]);
});

it("starts the server the extension declares", async () => {
  const { registerMcpServer } = await startSession("s1");
  const [, server] = registerMcpServer.mock.calls[0] ?? [];

  const answer = server && (await firstAnswer(server, INITIALIZE));

  expect(answer).toMatchObject({ id: 1, result: { serverInfo: { name: "fil" } } });
});
