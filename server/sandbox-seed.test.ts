// The sandbox policy a starting server puts where a person has none (server/sandbox-seed.ts): copied whole from Sova's
// own templates, never over anything already there, also on a disk without hard links, and never from a template that
// isn't a valid policy. Throwaway folders only.
import assert from "node:assert/strict";
import { existsSync, linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { after, test } from "node:test";
import { seedSandboxPolicy } from "./sandbox-seed";

const SHIPPED = fileURLToPath(new URL("../pi-config/sandbox-policy", import.meta.url));
const root = mkdtempSync(join(tmpdir(), "sova-sandbox-seed-"));
after(() => rmSync(root, { recursive: true, force: true }));
let n = 0;
const fresh = () => join(root, `agent-${++n}`);
const shipped = (platform: string, name: string) => readFileSync(join(SHIPPED, platform, name), "utf8");
/** Templates of one platform, `linux`, holding these files. */
function templates(files: Record<string, string>): string {
  const dir = join(root, `templates-${++n}`);
  mkdirSync(join(dir, "linux"), { recursive: true });
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, "linux", name), text);
  return dir;
}
const leftovers = (dir: string) => readdirSync(dir).filter((f) => f.endsWith(".part"));
const errno = (code: string) => Object.assign(new Error(code), { code });

test("nothing there yet: every template is put in place as shipped, and the policies it put are named", () => {
  const agentDir = fresh();
  const result = seedSandboxPolicy(SHIPPED, agentDir);
  const platforms = readdirSync(SHIPPED).sort();
  assert.deepEqual(result, { put: platforms.map((p) => join(agentDir, "sandbox-policy", p, "policy.json")) });
  for (const p of platforms) {
    const at = join(agentDir, "sandbox-policy", p);
    for (const name of readdirSync(join(SHIPPED, p))) assert.equal(readFileSync(join(at, name), "utf8"), shipped(p, name), `${p}/${name}`);
    assert.equal(statSync(join(at, "policy.json")).mode & 0o777, 0o644);
    assert.deepEqual(leftovers(at), []);
  }
  assert.deepEqual(seedSandboxPolicy(SHIPPED, agentDir), { put: [] }, "a second start puts nothing");
});

test("whatever is there already is the person's and stays: a damaged policy, a link, a file where a folder goes", () => {
  const agentDir = fresh();
  const linux = join(agentDir, "sandbox-policy", "linux");
  mkdirSync(linux, { recursive: true });
  writeFileSync(join(linux, "policy.json"), "{damaged");
  symlinkSync(join(root, "nowhere"), join(linux, "caches.json"));
  writeFileSync(join(agentDir, "sandbox-policy", "darwin"), "not a folder");
  const result = seedSandboxPolicy(SHIPPED, agentDir);
  assert.deepEqual(result, { put: [] });
  assert.equal(readFileSync(join(linux, "policy.json"), "utf8"), "{damaged");
  assert.equal(existsSync(join(linux, "caches.json")), false, "the dangling link is still a dangling link");
  assert.equal(readFileSync(join(agentDir, "sandbox-policy", "darwin"), "utf8"), "not a folder");
  assert.equal(readFileSync(join(linux, "CLAUDE.md"), "utf8"), shipped("linux", "CLAUDE.md"), "what was missing beside them is still put");
});

test("a disk without hard links: the copy is renamed into place instead, unless a file appeared there meanwhile", () => {
  const policy = shipped("linux", "policy.json");
  const from = templates({ "policy.json": policy });
  const noLinks: typeof linkSync = () => {
    throw errno("EPERM");
  };
  const agentDir = fresh();
  const at = join(agentDir, "sandbox-policy", "linux");
  assert.deepEqual(seedSandboxPolicy(from, agentDir, noLinks), { put: [join(at, "policy.json")] });
  assert.equal(readFileSync(join(at, "policy.json"), "utf8"), policy);
  assert.deepEqual(leftovers(at), []);

  // Someone's file appears between the look and the put: with links refused (EEXIST), and on a disk without them.
  for (const code of ["EEXIST", "EPERM"]) {
    const raced = fresh();
    const theirs: typeof linkSync = (_part, to) => {
      writeFileSync(to, "theirs");
      throw errno(code);
    };
    assert.deepEqual(seedSandboxPolicy(from, raced, theirs), { put: [] }, code);
    const place = join(raced, "sandbox-policy", "linux");
    assert.equal(readFileSync(join(place, "policy.json"), "utf8"), "theirs", code);
    assert.deepEqual(leftovers(place), [], code);
  }
});

test("a template that isn't a valid policy is never put, and the error says why, never a throw", () => {
  // [the template, what the error must name]: a policy that fails validation names its file; text that isn't JSON says so.
  for (const [text, names] of [["{}", "/linux/policy.json: "], ["not json", "JSON"]] as const) {
    const from = templates({ "policy.json": text });
    const agentDir = fresh();
    const result = seedSandboxPolicy(from, agentDir);
    assert.deepEqual(result.put, [], text);
    assert.ok(result.error?.includes(names), `${text}: ${result.error}`);
    assert.equal(existsSync(join(agentDir, "sandbox-policy", "linux", "policy.json")), false, text);
  }
});
