import { spawn } from "node:child_process";

const TIMEOUT_MS = 10_000;

export interface ShellCommand {
  session: string;
  command: string;
  output: string;
  env: Record<string, string>;
}

/** Tells `fil hook` which session this terminal runs, in the shape of Claude Code's `SessionStart`. */
export function reportStart(session: string, env: Record<string, string>): Promise<void> {
  return runHook({ hook_event_name: "SessionStart", session_id: session }, env);
}

/** Hands a finished command to `fil hook`, in the shape of Claude Code's `PostToolUse` input. */
export function reportCommand({ session, command, output, env }: ShellCommand): Promise<void> {
  return runHook(
    {
      hook_event_name: "PostToolUse",
      session_id: session,
      tool_input: { command },
      tool_response: { stdout: output },
    },
    env,
  );
}

function runHook(input: object, env: Record<string, string>): Promise<void> {
  return new Promise((resolve, reject) => {
    const hook = spawn("fil", ["hook"], {
      env: { ...process.env, ...env },
      stdio: ["pipe", "ignore", "pipe"],
      timeout: TIMEOUT_MS,
    });
    let stderr = "";
    hook.stderr.setEncoding("utf8").on("data", (chunk: string) => {
      stderr += chunk;
    });
    hook.on("error", reject);
    hook.on("close", (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error(stderr.trim() || `fil hook stopped with ${signal ?? `code ${code}`}`));
    });
    // Without a listener, a hook that exits before reading its input would crash Pi with an EPIPE.
    hook.stdin.on("error", () => {});
    hook.stdin.end(JSON.stringify(input));
  });
}
