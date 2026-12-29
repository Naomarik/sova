// The first word of an extension's program → what to start. Built-ins only, like extension-folder.ts: Sova starts
// programs with it (extension-program.ts), and so does the check an author runs (scripts/extension-check.mjs).
import { execFileSync } from "node:child_process";
import { accessSync, constants, realpathSync } from "node:fs";
import { delimiter, isAbsolute, join, resolve } from "node:path";

const runnable = (p: string): boolean => {
  try {
    accessSync(p, constants.X_OK);
    return true;
  } catch {
    return false;
  }
};

const onPath = (name: string, path: string | undefined): string | null => {
  for (const dir of (path ?? "").split(delimiter)) {
    if (!dir) continue;
    const p = join(dir, name);
    if (runnable(p)) return p;
  }
  return null;
};

/** mise's shim needs a trusted config where it runs, and an extension's folder has none: use what it points at. */
function throughMise(name: string, folder: string): string | null {
  try {
    const p = execFileSync("mise", ["which", name], { cwd: folder, encoding: "utf8", timeout: 5_000, stdio: ["ignore", "pipe", "ignore"] }).trim();
    return p && runnable(p) ? p : null;
  } catch {
    return null;
  }
}

/**
 * The program's first word → what to start, or null when it can't be found. A relative path starts from
 * its folder. A bare name is looked for on Sova's PATH, seen through mise's shims. `node` always has an
 * answer: SOVA_NODE, then this server's own runtime, because a service's PATH often holds no node.
 */
export function resolveProgram(word: string, folder: string, env: NodeJS.ProcessEnv = process.env, execPath: string = process.execPath): string | null {
  if (isAbsolute(word)) return runnable(word) ? word : null;
  if (word.includes("/")) {
    const p = resolve(folder, word);
    return runnable(p) ? p : null;
  }
  const found = onPath(word, env.PATH);
  if (found) {
    let real = found;
    try {
      real = realpathSync(found);
    } catch {
      // the path as found
    }
    const shim = found.includes("/shims/") || /\/mise(\.exe)?$/.test(real);
    return shim ? (throughMise(word, folder) ?? (word === "node" ? (env.SOVA_NODE ?? execPath) : found)) : found;
  }
  if (word === "node") return env.SOVA_NODE ?? execPath;
  return null;
}
