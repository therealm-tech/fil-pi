import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { getAgentDir } from "@earendil-works/pi-coding-agent";

type Reader = (value: unknown) => string | undefined;

const text: Reader = (value) => (typeof value === "string" && value !== "" ? value : undefined);

// fil relies on the shell to expand the tilde of its database, and no shell reads this file.
const path: Reader = (value) => text(value)?.replace(/^~(?=\/)/, () => homedir());

const scopes: Reader = (value) => {
  if (!isObject(value)) return undefined;
  const rules = Object.entries(value).flatMap(([name, scope]) => {
    const { directories, model, ...unknown } = isObject(scope) ? scope : { directories: scope };
    if (Object.keys(unknown).length > 0 || (model !== undefined && !modelName(model))) return [""];
    return [directories].flat().map((directory) => text(directory) && `${name}=${directory}`);
  });
  return rules.length > 0 && rules.every(Boolean) ? rules.join(",") : undefined;
};

const modelName: Reader = (value) => text(value)?.match(/^[^/]+\/.+$/)?.[0];

const SETTINGS = new Map<string, { variable: string; read: Reader; expected: string }>([
  ["database", { variable: "FIL_DATABASE", read: path, expected: "a path" }],
  ["backend", { variable: "FIL_BACKEND", read: text, expected: "a string" }],
  [
    "scopes",
    {
      variable: "FIL_SCOPES",
      read: scopes,
      expected:
        "an object that gives each scope a directory, a list of them, or an object with its " +
        '"directories" and its "model", written "provider/id"',
    },
  ],
  ["logFilter", { variable: "FIL_LOG_FILTER", read: text, expected: "a string" }],
  ["logFormat", { variable: "FIL_LOG_FORMAT", read: text, expected: "a string" }],
]);

export interface Config {
  /** The variables `fil.json` gives fil, without those the environment already sets. */
  env: Record<string, string>;
  /** The rules of the scopes, wherever they are set, as `FIL_SCOPES` writes them. */
  scopes: string;
  /** The model each scope starts with until one is selected there, as `provider/id`. */
  models: Map<string, string>;
}

export function loadConfig(): Config {
  const file = join(getAgentDir(), "fil.json");
  const env: Record<string, string> = {};
  const settings = readSettings(file);
  for (const [key, value] of Object.entries(settings)) {
    const setting = SETTINGS.get(key);
    if (!setting) {
      const known = [...SETTINGS.keys()].join(", ");
      throw new Error(`${file}: unknown setting "${key}", expected one of ${known}`);
    }
    const read = setting.read(value);
    if (read === undefined) throw new Error(`${file}: "${key}" must be ${setting.expected}`);
    if (process.env[setting.variable] === undefined) env[setting.variable] = read;
  }
  const models = new Map<string, string>();
  for (const [name, scope] of Object.entries(settings.scopes ?? {})) {
    const model = isObject(scope) ? modelName(scope.model) : undefined;
    if (model) models.set(name, model);
  }
  return { env, scopes: process.env.FIL_SCOPES ?? env.FIL_SCOPES ?? "", models };
}

function readSettings(file: string): Record<string, unknown> {
  let content: string;
  try {
    content = readFileSync(file, "utf8");
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return {};
    throw error;
  }
  let settings: unknown;
  try {
    settings = JSON.parse(content);
  } catch (error) {
    throw new Error(`${file}: ${errorMessage(error)}`);
  }
  if (!isObject(settings)) throw new Error(`${file}: must hold a JSON object`);
  return settings;
}

export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
