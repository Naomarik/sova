// The sandbox policy a person hasn't got yet. A sandboxed chat runs nothing without
// <agent dir>/sandbox-policy/<platform>/policy.json (pi-config/extensions/sandbox/policy.ts). pi-config/install.sh
// copies it there; somebody who installed Sova alone never ran that. So a starting server copies the same files, from
// its own install, where there are none.
//
// Copied, never read in place: a sandboxed chat may write in Sova's own folder when its working folder holds it (a
// checkout, the home folder), and never in the agent dir. Whatever is there already is the person's, and stays: a
// damaged policy goes on refusing with its reason.
import { linkSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { POLICY_DIR_NAME, POLICY_FILE_NAME, validatePolicyFile } from "../pi-config/extensions/sandbox/policy.ts";

const kind = (path: string): "file" | "dir" | "other" | null => {
  try {
    const s = lstatSync(path);
    return s.isFile() ? "file" : s.isDirectory() ? "dir" : "other";
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw err;
  }
};
/** A real folder at `path`, made when nothing is there; anything else there is a person's, so no. */
function folder(path: string): boolean {
  if (kind(path) === null) mkdirSync(path);
  return kind(path) === "dir";
}

/** Puts `text` at `path`, whole or not at all, and only when nothing is there: written beside it, then given its name.
 *  A half-written policy would pass for a person's own damaged one for good. */
function putNew(path: string, text: string, link: typeof linkSync): boolean {
  const part = `${path}.${process.pid}.part`;
  try {
    writeFileSync(part, text, { flag: "wx", mode: 0o644 });
    try {
      link(part, path); // refuses an existing name, a link included
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "EEXIST") throw err;
      // A disk without hard links: a rename is whole too, but would replace a file made since the look just before it.
      if (kind(path) !== null) return false;
      renameSync(part, path);
    }
    return true;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "EEXIST") return false;
    throw err;
  } finally {
    rmSync(part, { force: true });
  }
}

/** Copies what is missing from `templates` (pi-config/sandbox-policy) into the agent dir. The policy files it put
 *  there, or why it couldn't: never throws, since Sova runs without a sandbox too. */
export function seedSandboxPolicy(templates: string, agentDir: string, link: typeof linkSync = linkSync): { put: string[]; error?: string } {
  const put: string[] = [];
  try {
    const root = join(agentDir, POLICY_DIR_NAME);
    for (const platform of readdirSync(templates).sort()) {
      const from = join(templates, platform);
      if (kind(from) !== "dir") continue;
      for (const name of readdirSync(from).sort()) {
        const to = join(root, platform, name);
        if (kind(join(from, name)) !== "file") continue;
        const text = readFileSync(join(from, name), "utf8");
        if (name === POLICY_FILE_NAME) {
          const valid = validatePolicyFile(JSON.parse(text));
          if (!valid.ok) throw new Error(`${join(from, name)}: ${valid.error}`);
        }
        mkdirSync(agentDir, { recursive: true });
        if (!folder(root) || !folder(join(root, platform))) continue;
        if (kind(to) === null && putNew(to, text, link) && name === POLICY_FILE_NAME) put.push(to);
      }
    }
    return { put };
  } catch (err) {
    return { put, error: err instanceof Error ? err.message : String(err) };
  }
}
