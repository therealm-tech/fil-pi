import { type ExtensionAPI, isBashToolResult } from "@earendil-works/pi-coding-agent";
import { reportCommand } from "./hook.ts";

// Pi shows the model 250 characters of a server's instructions at most, on one line.
const DESCRIPTION =
  "Groups the user's agent sessions by topic. Before the first call, read its rules in full with " +
  'describeNamespace("mcp__fil") from a codemode script.';

export default function fil(pi: ExtensionAPI): void {
  let warned = false;

  pi.on("session_start", (_event, ctx) => {
    pi.registerMcpServer("fil", {
      command: "fil",
      args: ["mcp", "--session-id", ctx.sessionManager.getSessionId()],
      description: DESCRIPTION,
    });
  });

  pi.on("tool_result", async (event, ctx) => {
    if (!isBashToolResult(event)) return;
    const { command } = event.input;
    if (typeof command !== "string") return;
    const output = event.content.flatMap((part) => (part.type === "text" ? [part.text] : []));
    try {
      await reportCommand({
        session: ctx.sessionManager.getSessionId(),
        command,
        output: output.join("\n"),
      });
    } catch (error) {
      if (warned) return;
      warned = true;
      const reason = error instanceof Error ? error.message : String(error);
      ctx.ui.notify(`fil cannot record the pull requests of this session: ${reason}`, "warning");
    }
  });
}
