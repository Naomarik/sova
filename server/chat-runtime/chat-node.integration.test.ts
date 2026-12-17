// Sova's stand-in `node` run as a chat runs it (server/chat-runtime/chat-node.ts), on the Bun running this test: its
// argument cases (-v, a script from stdin named by -, no arguments with stdin, a script file) and that a project's
// .env and bunfig.toml in the folder it starts in are never read. Where it is written and its place on PATH:
// chat-node.test.ts.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { writeChatNode } from "./chat-node";

const root = mkdtempSync(join(tmpdir(), "sova-chat-node-run-"));
after(() => rmSync(root, { recursive: true, force: true }));
// A path with a space and a quote: the script must keep each one word.
const node = writeChatNode(join(root, "it's an agent"), process.execPath)!;
assert.ok(node);
// A project's folder: its .env and bunfig.toml would set a variable and preload code under plain Bun.
const project = join(root, "project");
mkdirSync(project);
const preloaded = join(root, "preloaded");
writeFileSync(join(project, ".env"), "from_dotenv=read\n");
writeFileSync(join(project, "preload.js"), `require("node:fs").writeFileSync(${JSON.stringify(preloaded)}, "ran");\n`);
writeFileSync(join(project, "bunfig.toml"), `preload = ["./preload.js"]\n`);
const SAYS = `console.log(JSON.stringify({ args: process.argv.slice(2), dotenv: process.env.from_dotenv ?? null }))`;
writeFileSync(join(project, "says.js"), SAYS);

const run = (args: string[], input?: string) => {
  const r = spawnSync(node, args, { cwd: project, input, encoding: "utf8", env: { PATH: process.env.PATH, HOME: root }, timeout: 30_000 });
  assert.equal(r.status, 0, `node ${args.join(" ")}: ${r.stderr}`);
  return r.stdout.trim();
};
const said = (out: string) => JSON.parse(out) as { args: string[]; dotenv: string | null };

test("-v and --version print a Node version, alone", () => {
  for (const flag of ["-v", "--version"]) assert.match(run([flag]), /^v\d+\.\d+\.\d+$/, flag);
});

test("- runs the script on stdin, with the arguments after it", () => {
  assert.deepEqual(said(run(["-", "a", "b c"], SAYS)), { args: ["a", "b c"], dotenv: null });
});

test("no arguments with stdin that isn't a terminal runs stdin's script", () => {
  assert.deepEqual(said(run([], SAYS)), { args: [], dotenv: null });
});

test("a script file runs with its arguments", () => {
  assert.deepEqual(said(run(["says.js", "x"])), { args: ["x"], dotenv: null });
});

test("no case reads the folder's .env or runs its bunfig's preload", () => {
  // Every run above started in the project folder.
  assert.equal(existsSync(preloaded), false);
});
