// Run: pnpm test -- server/extension-labels-older-sova.test.ts
// An extension that shows labels keeps working on a Sova not yet updated (§app.extensions/offers, al_1's first
// decision): its description names only the place, `"screens": ["labels"]`, never a key of its own, so the last
// Sova before contract 26 accepts the description as the guide writes it and leaves only that place out, the rest of
// the extension running. Read from the guide itself (docs/customization.md, "Labels Sova shows on sessions"), and
// checked against that older Sova's own description reader, taken from its commit, not a copy of its rules: a guide
// that adds a key, or raises needsContract past 25, fails here.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { scratchRoot } from "./test-scratch";

/** The last Sova without the labels place: extension contract 25 (master when the place was built). */
const OLDER = "a814c3b479b9250c3de1c6a7ff6fbc792bcc7fa0";
const repo = join(import.meta.dirname, "..");
const root = scratchRoot("sova-labels-older-");
process.env.PI_CODING_AGENT_DIR = join(root, "agent");
mkdirSync(join(root, "agent", "sova"), { recursive: true });
after(() => rmSync(root, { recursive: true, force: true }));

const git = (...args: string[]) => execFileSync("git", ["-C", repo, ...args], { maxBuffer: 64 * 1024 * 1024 });

/** The guide's description of an extension that shows labels: the JSON block in its section. */
function guideDescription(): Record<string, unknown> {
  const doc = readFileSync(join(repo, "docs", "customization.md"), "utf8");
  const at = doc.search(/^\*\*Labels Sova shows on sessions\*\* \(extension contract/m);
  assert.ok(at >= 0, "the guide has its section");
  const block = /```json\n([\s\S]*?)```/.exec(doc.slice(at));
  assert.ok(block, "the section shows a description file");
  return JSON.parse(block[1]!) as Record<string, unknown>;
}

function extensionFolder(name: string, desc: Record<string, unknown>): string {
  const dir = join(root, name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "sova-extension.json"), JSON.stringify(desc));
  writeFileSync(join(dir, "server.mjs"), "");
  return dir;
}

test("the guide's description of a labels extension: the older Sova runs it, leaving only the place out; this one takes the place", async () => {
  const desc = guideDescription();
  assert.deepEqual(desc.screens, ["labels"], "the section's description names the place");

  // The older Sova, as its commit has it: contract 25, no `labels` place.
  assert.match(git("show", `${OLDER}:shared/extension-contract.ts`).toString(), /EXTENSION_CONTRACT = 25;/);
  assert.doesNotMatch(git("show", `${OLDER}:shared/extension-offers.ts`).toString(), /"labels"/);
  const older = join(root, "older");
  mkdirSync(older);
  // Its files, written by git alone into the scratch folder through an index of the test's own (the checkout's index
  // and files are never touched).
  const index = { ...process.env, GIT_INDEX_FILE: join(root, "older.index") };
  const files = git("ls-tree", "-r", "--name-only", OLDER, "server", "shared", "src/lib", "pi-config/extensions");
  execFileSync("git", ["-C", repo, "read-tree", OLDER], { env: index });
  execFileSync("git", ["-C", repo, "checkout-index", `--prefix=${older}/`, "--stdin"], { env: index, input: files });
  symlinkSync(join(repo, "node_modules"), join(older, "node_modules"));
  const before = (await import(join(older, "server", "extension-description.ts"))) as typeof import("./extension-description");
  const now = await import("./extension-description");

  const was = before.readDescription(extensionFolder("boxes-older", desc));
  assert.ok(was.ok, `the older Sova refuses it: ${was.ok ? "" : was.reason}`);
  assert.equal(was.described.asks.screens, undefined, "the older Sova adds it to no place");
  assert.deepEqual(was.described.leftOut, ["1 of its screens"], "and says the place was left out, nothing else");
  assert.equal(was.described.entry.id, "boxes");

  const is = now.readDescription(extensionFolder("boxes-now", desc));
  assert.ok(is.ok, is.ok ? "" : is.reason);
  assert.deepEqual([is.described.asks.screens, is.described.leftOut], [["labels"], []]);

  // What the older Sova does with a description that names the labels some other way, or asks for this contract:
  // refused whole. The check above can tell them apart.
  const newer = before.readDescription(extensionFolder("boxes-newer", { ...desc, needsContract: "1.26" }));
  assert.ok(!newer.ok);
  assert.match(newer.reason, /needs a newer Sova/);
  const keyed = before.readDescription(extensionFolder("boxes-keyed", { ...desc, showLabels: [{ key: "project" }] }));
  assert.ok(!keyed.ok);
  assert.match(keyed.reason, /a key Sova doesn't know: showLabels/);
});
