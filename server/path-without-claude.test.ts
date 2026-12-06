// Run: pnpm test -- server/path-without-claude.test.ts
// pathWithoutClaude (server/testing/path-without-claude.ts): the PATH a test uses to say "Claude isn't
// installed" (or "only my stand-in is") finds no Claude program and still finds every other program,
// the same file as before, wherever the real Claude program lives: beside git (a system package in
// /usr/bin), alone in its folder, as a mise shim, or nowhere. Checked over each layout, with and
// without a stand-in, and in every order of the folders. Seen failing on a scratch copy whose helper
// dropped each folder holding a `claude`, as the four tests using it once did (`sh` and git were lost).
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { resolveClaudeExecutable } from "../pi-config/extensions/claude-code/claude-executable";
import { scratchRoot } from "./test-scratch";
import { pathWithoutClaude } from "./testing/path-without-claude";

const root = scratchRoot("sova-no-claude-path-");
after(() => rmSync(root, { recursive: true, force: true }));
const home = join(root, "home");
mkdirSync(home);

const exe = (dir: string, name: string, body = "#!/bin/sh\nexit 0\n"): string => {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, name), body);
  chmodSync(join(dir, name), 0o755);
  return join(dir, name);
};
const folder = (name: string, programs: string[]): string => {
  const dir = join(root, name);
  mkdirSync(dir, { recursive: true });
  for (const p of programs) exe(dir, p);
  return dir;
};

const system = folder("usr-bin", ["claude", "git", "node", "sh"]); // a system package's claude beside git and node
const alone = folder("local-bin", ["claude"]);
const shims = folder("mise-shims", []);
const mise = exe(join(root, "mise-bin"), "mise");
symlinkSync(mise, join(shims, "claude"));
symlinkSync(mise, join(shims, "python3"));
const tools = folder("tools", ["node", "rg"]); // a second node, behind the first one found
const standIn = folder("stand-in", ["claude"]);

/** What each program name resolves to on `path`: the real file of its first entry. */
const which = (path: string, name: string): string | undefined => {
  for (const dir of path.split(":")) {
    try {
      return realpathSync(join(dir, name));
    } catch {
      /* not here */
    }
  }
  return undefined;
};
const claudeOn = (path: string): string | null => {
  const found = resolveClaudeExecutable({ env: { PATH: path }, home, cwd: root, moduleDir: root, miseWhich: () => join(alone, "claude") });
  return "path" in found ? found.path : null;
};

const layouts: string[][] = [[system, tools], [alone, system], [shims, tools], [tools], [system, alone, shims, tools]];
const orders = (xs: string[]): string[][] => (xs.length <= 1 ? [xs] : xs.flatMap((x, i) => orders([...xs.slice(0, i), ...xs.slice(i + 1)]).map((rest) => [x, ...rest])));

test("no Claude program is found, or only the stand-in's, and every other program is the same file as before", () => {
  for (const layout of layouts) {
    for (const dirs of orders(layout)) {
      const path = dirs.join(":");
      for (const lead of [undefined, standIn]) {
        const out = pathWithoutClaude({ path, standIn: lead, home, scratch: scratchRoot("sova-no-claude-shadow-") });
        assert.equal(claudeOn(out), lead ? join(lead, "claude") : null, `${path} (stand-in: ${!!lead})`);
        for (const name of ["git", "node", "sh", "rg", "python3"]) assert.equal(which(out, name), which(path, name), `${name} on ${path}`);
      }
    }
  }
});

test("a Claude program it can't hide fails at once: the login's own ~/.local/bin/claude", () => {
  const withClaude = join(root, "home-with-claude");
  exe(join(withClaude, ".local", "bin"), "claude");
  assert.throws(() => pathWithoutClaude({ path: `${system}:${tools}`, home: withClaude, scratch: scratchRoot("sova-no-claude-shadow-") }), /resolves to .*home-with-claude/);
});
