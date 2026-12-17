/**
 * What runs a Node script inside a chat on a computer without Node: a small program named `node` that Sova writes
 * and that runs the script on Sova's own Bun, in Bun's Node mode. A chat gets its folder last on PATH, so a
 * computer's own `node` is always found first and this one only where there is none.
 *
 * Why a wrapper and not Bun or a link to it: Bun does two things Node never does.
 * - It reads the `.env` and `bunfig.toml` of the folder it is started in, and a bunfig can preload code. The spec
 *   tools run with a project as their folder, so a project's own file would run inside them.
 * - It downloads a package a script imports and the folder has no copy of, and runs it, asking nobody. A missing
 *   package must fail, as on Node: --no-install, and BUN_OPTIONS for a script that starts another through
 *   process.execPath.
 * Not a whole Node: `node --test` and a debugger need one.
 *
 * Builtins only.
 */
import { chmodSync, mkdirSync, readFileSync, readlinkSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

/** The wrapper under an agent dir (beside Sova's git config there, so a sandboxed command can read it). */
export const chatNodePath = (agentDir: string): string => join(agentDir, "sova", "node", "node");

const quoted = (s: string) => `'${s.replaceAll("'", "'\\''")}'`;

/** The wrapper's text; `link` is a link named `node` to Bun (the name is what puts Bun in Node mode). Only Bun under
 *  its own name reads a script from stdin. */
export function chatNodeScript(link: string, bun: string): string {
  return `#!/bin/sh
# Written by Sova: runs a Node script on Sova's own Bun, which then reads no .env or bunfig.toml of the folder
# it starts in and downloads no package a script is missing.
node=${quoted(link)}
bun=${quoted(bun)}
export BUN_OPTIONS="\${BUN_OPTIONS:+$BUN_OPTIONS }--no-install"
set_aside="--no-env-file --config=/dev/null --no-install"
case "$#:\${1:-}" in
  1:-v | 1:--version) exec "$node" $set_aside -p process.version ;;
  *:-) shift; exec "$bun" $set_aside run - "$@" ;;
  0:) [ -t 0 ] || exec "$bun" $set_aside run - ;;
esac
exec "$node" $set_aside "$@"
`;
}

/** Write the wrapper and its link, each only when it would change; its path, or null when it can't be written. */
export function writeChatNode(agentDir: string, bun: string): string | null {
  const file = chatNodePath(agentDir);
  const link = join(dirname(file), "bun", "node");
  const script = chatNodeScript(link, bun);
  const at = <T>(read: () => T): T | null => {
    try {
      return read();
    } catch {
      return null;
    }
  };
  try {
    mkdirSync(dirname(link), { recursive: true });
    if (at(() => readlinkSync(link)) !== bun) {
      const tmp = `${link}.${process.pid}.tmp`;
      rmSync(tmp, { force: true });
      symlinkSync(bun, tmp);
      renameSync(tmp, link);
    }
    if (at(() => readFileSync(file, "utf8")) !== script) {
      const tmp = `${file}.${process.pid}.tmp`;
      writeFileSync(tmp, script);
      chmodSync(tmp, 0o755);
      renameSync(tmp, file);
    }
    return file;
  } catch {
    return null;
  }
}
