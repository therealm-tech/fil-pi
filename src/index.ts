import {
  type ExtensionAPI,
  type ExtensionContext,
  isBashToolResult,
  isPowerShellToolResult,
} from "@earendil-works/pi-coding-agent";
import { type Config, errorMessage, loadConfig } from "./config.ts";
import { reportCommand, reportStart } from "./hook.ts";
import { scopeOf } from "./scopes.ts";
import { lastModel, rememberModel } from "./state.ts";

// Pi shows the model 250 characters of a server's instructions at most, on one line.
const DESCRIPTION =
  "Groups the user's agent sessions by topic. Before the first call, read its rules in full with " +
  'describeNamespace("mcp__fil") from a codemode script.';

export default function fil(pi: ExtensionAPI): void {
  let config: Config | undefined;
  let warned = false;
  let restoring = false;

  pi.on("session_start", async (event, ctx) => {
    try {
      config = loadConfig();
    } catch (error) {
      ctx.ui.notify(`fil is off in this session: ${errorMessage(error)}`, "error");
      return;
    }
    const session = ctx.sessionManager.getSessionId();
    // Without its interface, Pi is a command that another session may run in this terminal.
    if (ctx.mode === "tui") {
      try {
        await reportStart(session, config.env);
      } catch (error) {
        const reason = errorMessage(error);
        ctx.ui.notify(`fil cannot tell which session this terminal runs: ${reason}`, "warning");
      }
    }
    pi.registerMcpServer("fil", {
      command: "fil",
      args: ["mcp", "--session-id", session],
      env: config.env,
      description: DESCRIPTION,
    });
    if (!startsWithDefaultModel(event.reason, ctx)) return;
    const scope = scopeOf(ctx.cwd, config.scopes);
    const model = scope && (lastModel(scope) ?? config.models.get(scope));
    if (!model) return;
    restoring = true;
    try {
      await selectModel(pi, ctx, model);
    } catch (error) {
      const reason = errorMessage(error);
      ctx.ui.notify(`Cannot use ${model}, the model of the scope ${scope}: ${reason}`, "warning");
    } finally {
      restoring = false;
    }
  });

  pi.on("model_select", (event, ctx) => {
    if (!config || restoring || event.source === "restore") return;
    const scope = scopeOf(ctx.cwd, config.scopes);
    if (!scope) return;
    try {
      rememberModel(scope, `${event.model.provider}/${event.model.id}`);
    } catch (error) {
      const reason = errorMessage(error);
      ctx.ui.notify(`Cannot remember the model of the scope ${scope}: ${reason}`, "warning");
    }
  });

  pi.on("tool_result", async (event, ctx) => {
    if (!config || !(isBashToolResult(event) || isPowerShellToolResult(event))) return;
    const { command } = event.input;
    if (typeof command !== "string") return;
    const output = event.content.flatMap((part) => (part.type === "text" ? [part.text] : []));
    try {
      await reportCommand({
        session: ctx.sessionManager.getSessionId(),
        command,
        output: output.join("\n"),
        env: config.env,
      });
    } catch (error) {
      if (warned) return;
      warned = true;
      const reason = errorMessage(error);
      ctx.ui.notify(`fil cannot record the pull requests of this session: ${reason}`, "warning");
    }
  });
}

function startsWithDefaultModel(reason: string, ctx: ExtensionContext): boolean {
  if (reason !== "startup" && reason !== "new") return false;
  // `pi --continue` is a "startup" too, and its session already has a model.
  if (ctx.sessionManager.getEntries().some((entry) => entry.type === "message")) return false;
  // No event says that the model comes from the command line, which Pi applies to /new as well.
  return !hasFlag("--model") && !hasFlag("--models");
}

function hasFlag(flag: string): boolean {
  return process.argv.includes(flag);
}

async function selectModel(pi: ExtensionAPI, ctx: ExtensionContext, name: string): Promise<void> {
  const separator = name.indexOf("/");
  const [provider, id] = [name.slice(0, separator), name.slice(separator + 1)];
  if (ctx.model?.provider === provider && ctx.model.id === id) return;
  const model = ctx.modelRegistry.find(provider, id);
  if (!model) throw new Error("Pi does not know it");
  const thinking = pi.getThinkingLevel();
  if (!(await pi.setModel(model))) throw new Error(`Pi is not signed in to ${provider}`);
  // Selecting a model puts the default thinking level back, whatever the command line says.
  if (hasFlag("--thinking")) pi.setThinkingLevel(thinking);
}
