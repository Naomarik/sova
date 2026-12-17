// scripts/start-server.sh run as a program (the launcher, a bun stub, node stand-ins); the rules in-process are runtime-choice.test.ts.
import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { after, describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { resolveBun } from "./runtime-choice";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..");
const tmp = mkdtempSync(join(tmpdir(), "sova-runtime-"));
after(() => rmSync(tmp, { recursive: true, force: true }));
let n = 0;
/** The Bun the launcher's start check really runs on. */
const found = process.versions.bun ? { path: process.execPath } : resolveBun();
if ("missing" in found) throw new Error(found.missing);
const realBun = found.path;

/** A folder with one program in it, written as a shell script. */
function program(name: string, body: string): string {
  const dir = join(tmp, `bin${n++}`);
  mkdirSync(dir, { recursive: true });
  const path = join(dir, name);
  writeFileSync(path, `#!/bin/sh\n${body}\n`);
  chmodSync(path, 0o755);
  return path;
}
/** A bun whose version and start check are the real one's; asked to start a server, it says so instead. */
const bunStub = (says: string) => program("bun", `for a in "$@"; do case "$a" in --version | */runtime-choice.ts) exec "${realBun}" "$@" ;; esac; done\necho "${says} $*"`);
/** A version manager's node with no version set: what a fresh Omarchy's mise leaves on PATH. */
const brokenNode = () => program("node", 'echo "mise ERROR No version is set for shim: node" >&2\nexit 1');
const workingNode = () => program("node", 'echo "node $* SOVA_RUNTIME=$SOVA_RUNTIME"');
const path = (...programs: string[]) => [...programs.map((p) => dirname(p)), "/usr/bin", "/bin"].join(delimiter);

/** start-server.sh alone in a checkout of its own, with or without a .bun/bin/bun. */
function checkout(withBun?: string): string {
  const root = join(tmp, `checkout${n++}`);
  mkdirSync(join(root, "scripts"), { recursive: true });
  mkdirSync(join(root, "server"));
  for (const f of ["scripts/start-server.sh", "server/runtime-choice.ts"]) copyFileSync(join(REPO, f), join(root, f));
  if (withBun) {
    mkdirSync(join(root, ".bun", "bin"), { recursive: true });
    copyFileSync(withBun, join(root, ".bun", "bin", "bun"));
  }
  return root;
}

describe("scripts/start-server.sh", () => {
  function run(env: Record<string, string | undefined>, args: string[] = [], root = checkout()): { status: number; out: string; err: string } {
    const r = spawnSync(join(root, "scripts", "start-server.sh"), args, { env: { PATH: "/usr/bin:/bin", HOME: tmp, ...env }, encoding: "utf8" });
    return { status: r.status ?? -1, out: r.stdout.trim(), err: r.stderr.trim() };
  }

  test("execs bun by default, and a node on PATH that doesn't work never matters to it", () => {
    const bun = bunStub("bun");
    for (const env of [{ SOVA_BUN: bun }, { SOVA_BUN: bun, PATH: path(brokenNode()) }, { PATH: path(brokenNode(), bun) }]) {
      assert.deepEqual(run(env, ["--port", "1"]), { status: 0, out: "bun --no-install server/index.ts --port 1", err: "" }, JSON.stringify(env));
    }
  });

  test("node only on --node or SOVA_RUNTIME=node, and then bun isn't needed", () => {
    const node = workingNode();
    const SOVA_BUN = join(tmp, "missing-bun");
    assert.equal(run({ PATH: path(node), SOVA_BUN }, ["--node", "--port", "1"]).out, "node --import tsx server/index.ts --port 1 SOVA_RUNTIME=node");
    assert.equal(run({ SOVA_NODE: node, SOVA_BUN, SOVA_RUNTIME: "node" }).out, "node --import tsx server/index.ts SOVA_RUNTIME=node");
  });

  test("bun is SOVA_BUN alone when set, else the checkout's own, else the first on PATH that runs", () => {
    const own = bunStub("own");
    const onPath = bunStub("path");
    const dead = program("bun", "exit 1");
    const said = (env: Record<string, string>, root: string) => run(env, [], root).out.split(" ")[0];
    assert.equal(said({ SOVA_BUN: onPath, PATH: path(dead) }, checkout(own)), "path");
    assert.equal(said({ PATH: path(onPath) }, checkout(own)), "own");
    assert.equal(said({ PATH: path(dead, onPath) }, checkout()), "path");
  });

  test("no bun is one line and exit 1, never node", () => {
    for (const env of [{ SOVA_BUN: join(tmp, "missing-bun") }, {}]) {
      const r = run({ PATH: path(workingNode(), program("mise", "exit 1")), ...env });
      assert.equal(r.status, 1);
      assert.equal(r.out, "");
      assert.match(r.err, /^\[runtime\] bun not found: .*SOVA_RUNTIME=node or --node$/);
    }
  });
});
