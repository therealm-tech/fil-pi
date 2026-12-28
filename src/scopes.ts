import { realpathSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, sep } from "node:path";

/** The scope fil gives a directory, from the value of `FIL_SCOPES`: the closest one that holds it. */
export function scopeOf(directory: string, rules: string): string | undefined {
  const target = resolved(directory);
  let closest: { name: string; root: string } | undefined;
  for (const rule of rules.split(",")) {
    const separator = rule.indexOf("=");
    const name = rule.slice(0, Math.max(separator, 0)).trim();
    const path = rule
      .slice(separator + 1)
      .trim()
      .replace(/^~(?=\/)/, () => homedir());
    if (name === "" || !isAbsolute(path)) continue;
    const root = resolved(path);
    if (holds(root, target) && root.length >= (closest?.root.length ?? 0)) closest = { name, root };
  }
  return closest?.name;
}

function holds(root: string, directory: string): boolean {
  const path = relative(root, directory);
  return path !== ".." && !path.startsWith(`..${sep}`) && !isAbsolute(path);
}

// Like fil, resolves what is gone from what is left of its path.
function resolved(directory: string): string {
  try {
    return realpathSync(directory);
  } catch {
    const parent = dirname(directory);
    return parent === directory ? directory : join(resolved(parent), basename(directory));
  }
}
