import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { getAgentDir } from "@earendil-works/pi-coding-agent";
import { isObject } from "./config.ts";

function stateFile(): string {
  return join(getAgentDir(), "fil-state.json");
}

/** The model last selected in a scope, as `provider/id`. */
export function lastModel(scope: string): string | undefined {
  return readModels().get(scope);
}

export function rememberModel(scope: string, model: string): void {
  const models = readModels();
  if (models.get(scope) === model) return;
  models.set(scope, model);
  const file = stateFile();
  // Another session may read the file at any time: renaming never shows it half written.
  const draft = `${file}.${process.pid}`;
  writeFileSync(draft, `${JSON.stringify({ models: Object.fromEntries(models) }, null, 2)}\n`);
  renameSync(draft, file);
}

// A missing or damaged file only costs the models it held: the next selection writes it again.
function readModels(): Map<string, string> {
  let state: unknown;
  try {
    state = JSON.parse(readFileSync(stateFile(), "utf8"));
  } catch {
    return new Map();
  }
  if (!isObject(state) || !isObject(state.models)) return new Map();
  return new Map(
    Object.entries(state.models).filter(
      (entry): entry is [string, string] => typeof entry[1] === "string",
    ),
  );
}
