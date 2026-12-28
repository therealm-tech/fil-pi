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
  const rules = Object.entries(value).flatMap(([name, directories]) =>
    [directories].flat().map((directory) => text(directory) && `${name}=${directory}`),
  );
  return rules.length > 0 && rules.every(Boolean) ? rules.join(",") : undefined;
};

const SETTINGS = new Map<string, { variable: string; read: Reader; expected: string }>([
  ["database", { variable: "FIL_DATABASE", read: path, expected: "a path" }],
  ["backend", { variable: "FIL_BACKEND", read: text, expected: "a string" }],
  [
    "scopes",
    {
      variable: "FIL_SCOPES",
      read: scopes,
      expected: "an object that gives each scope a directory, or a list of them",
    },
  ],
  ["logFilter", { variable: "FIL_LOG_FILTER", read: text, expected: "a string" }],
  ["logFormat", { variable: "FIL_LOG_FORMAT", read: text, expected: "a string" }],
]);

/** The variables `fil.json` gives fil, without those the environment already sets. */
export function loadFilEnv(): Record<string, string> {
  const file = join(getAgentDir(), "fil.json");
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(readSettings(file))) {
    const setting = SETTINGS.get(key);
    if (!setting) {
      const known = [...SETTINGS.keys()].join(", ");
      throw new Error(`${file}: unknown setting "${key}", expected one of ${known}`);
    }
    const read = setting.read(value);
    if (read === undefined) throw new Error(`${file}: "${key}" must be ${setting.expected}`);
    if (process.env[setting.variable] === undefined) env[setting.variable] = read;
  }
  return env;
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

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
