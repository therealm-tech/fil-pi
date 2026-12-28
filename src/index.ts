import {
  type ExtensionAPI,
  isBashToolResult,
  isPowerShellToolResult,
} from "@earendil-works/pi-coding-agent";
import { errorMessage, loadFilEnv } from "./config.ts";
import { reportCommand, reportStart } from "./hook.ts";

// Pi shows the model 250 characters of a server's instructions at most, on one line.
const DESCRIPTION =
  "Groups the user's agent sessions by topic. Before the first call, read its rules in full with " +
  'describeNamespace("mcp__fil") from a codemode script.';

export default function fil(pi: ExtensionAPI): void {
  let env: Record<string, string> | undefined;
  let warned = false;

  pi.on("session_start", async (_event, ctx) => {
    try {
      env = loadFilEnv();
    } catch (error) {
      ctx.ui.notify(`fil is off in this session: ${errorMessage(error)}`, "error");
      return;
    }
    const session = ctx.sessionManager.getSessionId();
    // Without its interface, Pi is a command that another session may run in this terminal.
    if (ctx.mode === "tui") {
      try {
        await reportStart(session, env);
      } catch (error) {
        const reason = errorMessage(error);
        ctx.ui.notify(`fil cannot tell which session this terminal runs: ${reason}`, "warning");
      }
    }
    pi.registerMcpServer("fil", {
      command: "fil",
      args: ["mcp", "--session-id", session],
      env,
      description: DESCRIPTION,
    });
  });

  pi.on("tool_result", async (event, ctx) => {
    if (!env || !(isBashToolResult(event) || isPowerShellToolResult(event))) return;
    const { command } = event.input;
    if (typeof command !== "string") return;
    const output = event.content.flatMap((part) => (part.type === "text" ? [part.text] : []));
    try {
      await reportCommand({
        session: ctx.sessionManager.getSessionId(),
        command,
        output: output.join("\n"),
        env,
      });
    } catch (error) {
      if (warned) return;
      warned = true;
      const reason = errorMessage(error);
      ctx.ui.notify(`fil cannot record the pull requests of this session: ${reason}`, "warning");
    }
  });
}
