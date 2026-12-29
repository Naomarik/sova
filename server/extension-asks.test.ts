// Run: pnpm test server/extension-asks.test.ts
// The `asks` key (§app.extensions/folder): which moments an extension is asked at, read alike from its folder's
// description and from the installed list, and what the review says of the rest. In-process, no server.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

const root = realpathSync(mkdtempSync(join(tmpdir(), "sova-ext-asks-")));
process.env.PI_CODING_AGENT_DIR = join(root, "agent");
delete process.env.SOVA_EXTENSIONS_FILE;
mkdirSync(join(root, "agent", "sova"), { recursive: true });
after(() => rmSync(root, { recursive: true, force: true }));

const { readDescription } = await import("./extension-description");
const { validateExtension } = await import("./extensions");
const { momentLines } = await import("../src/lib/extensions-settings");

let n = 0;
function described(desc: object) {
  const dir = join(root, `f${++n}`);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "sova-extension.json"), JSON.stringify({ version: 1, id: `guard${n}`, title: "Guard", needsContract: "1.32", backend: { run: ["node", "x.mjs"] }, ...desc }));
  return readDescription(dir);
}

/** What the review says it is asked at, and what the installed list then acts on: one answer, never two. */
function read(desc: object) {
  const r = described(desc);
  assert.ok(r.ok, JSON.stringify(r));
  const v = validateExtension({ ...r.described.entry, api: "http://127.0.0.1:4999" });
  assert.ok(!("error" in v));
  assert.deepEqual(v.moments ?? [], r.described.asks.moments ?? [], "the list acts on exactly what the review states");
  return { moments: r.described.asks.moments ?? [], leftOut: r.described.leftOut.join("\n") };
}

test("each known moment is taken once, in Sova's order; whatever else is named is left out and said", () => {
  assert.deepEqual(read({}), { moments: [], leftOut: "" });
  assert.deepEqual(read({ asks: ["edit"] }), { moments: ["edit"], leftOut: "" });
  assert.deepEqual(read({ asks: ["ready", "edit"] }), { moments: ["edit", "ready"], leftOut: "" });
  for (const asks of [["edit", "edit"], ["edit", "land"], ["edit", 7], ["edit", null]]) {
    const r = read({ asks });
    assert.deepEqual(r.moments, ["edit"], JSON.stringify(asks));
    assert.match(r.leftOut, /1 of its asks/, JSON.stringify(asks));
  }
  for (const asks of ["edit", { edit: true }, true]) assert.deepEqual(read({ asks }), { moments: [], leftOut: "asks is not an array" });
});

test("with a lower needsContract it is not asked, and the review says which number it needs", () => {
  for (const needsContract of ["1.20", "1.31"]) {
    const r = read({ asks: ["edit"], needsContract });
    assert.deepEqual(r.moments, []);
    assert.match(r.leftOut, /"needsContract": "1\.32"/);
  }
});

test("with no program there is nobody to ask: the description can't be used", () => {
  const r = described({ asks: ["edit"], backend: undefined });
  assert.deepEqual(r, { ok: false, reason: "It lists asks but no program to answer them." });
});

test("the review words each moment, edit in the promise's own sentence", () => {
  assert.deepEqual(momentLines(undefined), []);
  assert.deepEqual(momentLines(["edit"]), ["Can refuse an agent's edits before they are made. It sees who is editing, the file and the change."]);
  assert.equal(momentLines(["ready", "edit"]).length, 2);
});
