import { mkdtempSync, readdirSync, realpathSync, statSync, symlinkSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { CLAUDE_PROGRAM, resolveClaudeExecutable } from "../../pi-config/extensions/claude-code/claude-executable";

/**
 * Tests only. A PATH on which no `claude` is found but every other program still is, the same file
 * as before: each folder of `path` that holds a `claude` is replaced by a scratch folder of links to
 * that folder's other entries. Dropping such a folder instead drops what lives beside the Claude
 * program: a system package puts it in /usr/bin, beside git and node.
 *
 * `standIn`, when given, leads the answer: its `claude` is then the one found (a test's own stand-in).
 * The answer checks itself and throws when it fails: the Claude program resolves to nothing (or to the
 * stand-in's) for `home`, and every name the old PATH found, but `claude` and the stand-in's own,
 * resolves to the same file. The links live under `scratch` (default: a new folder in the OS temp
 * dir, which the runner removes with the test file's root). Not for a command run in the sandbox:
 * bwrap gives it a private temp dir, where the links aren't.
 */
export function pathWithoutClaude(opts: { path?: string; standIn?: string; scratch?: string; home?: string } = {}): string {
  const path = opts.path ?? process.env.PATH ?? "";
  const home = opts.home ?? homedir();
  const scratch = opts.scratch ?? mkdtempSync(join(tmpdir(), "no-claude-path-"));
  const shadows = new Map<string, string>();
  const shadowOf = (dir: string): string => {
    const names = entries(dir);
    if (!names.includes(CLAUDE_PROGRAM)) return dir;
    const real = realpathSync(dir); // /bin, /sbin and /usr/sbin are often /usr/bin: one shadow serves them all
    let shadow = shadows.get(real);
    if (!shadow) {
      shadow = mkdtempSync(join(scratch, "dir-"));
      for (const name of names) if (name !== CLAUDE_PROGRAM) symlinkSync(join(dir, name), join(shadow, name));
      shadows.set(real, shadow);
    }
    return shadow;
  };
  const dirs = path.split(":").filter(Boolean);
  const out = [...(opts.standIn ? [opts.standIn] : []), ...dirs.map(shadowOf)].join(":");

  const found = resolveClaudeExecutable({ env: { PATH: out }, home, cwd: scratch, moduleDir: scratch, miseWhich: () => undefined });
  const want = opts.standIn ? join(opts.standIn, CLAUDE_PROGRAM) : null;
  if ("path" in found ? found.path !== want : want !== null) {
    throw new Error(`pathWithoutClaude: the Claude program resolves to ${"path" in found ? found.path : "nothing"} on ${out}, not ${want ?? "nothing"}`);
  }
  const standInNames = new Set(opts.standIn ? entries(opts.standIn) : []);
  const before = firstFound(dirs);
  const after = firstFound(out.split(":"));
  for (const [name, file] of before) {
    if (name === CLAUDE_PROGRAM || standInNames.has(name)) continue;
    if (after.get(name) !== file) throw new Error(`pathWithoutClaude: \`${name}\` was ${file}, is ${after.get(name) ?? "not found"} on ${out}`);
  }
  return out;
}

/** A folder's entries; none when it is missing, relative or not a folder. */
function entries(dir: string): string[] {
  if (!isAbsolute(dir)) return [];
  try {
    return statSync(dir).isDirectory() ? readdirSync(dir) : [];
  } catch {
    return [];
  }
}

/** Each name on `dirs` and the real file its first entry is; a dangling link is no program, so it counts as absent. */
function firstFound(dirs: string[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const dir of dirs) {
    for (const name of entries(dir)) {
      if (map.has(name)) continue;
      try {
        map.set(name, realpathSync(join(dir, name)));
      } catch {
        /* dangling */
      }
    }
  }
  return map;
}
