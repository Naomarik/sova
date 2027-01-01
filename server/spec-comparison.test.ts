import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { compareVersion } from "./spec-comparison";
import { DraftCapture, pendingDraftIds } from "./spec-draft-capture";

const id = "§a.b/item", rel = "claims/a/b.md";
const body = (text: string) => `# §a/b — Other\n\nAdjacent declaration.\n\n${text && `## ${id} — Same title\n\n${text}\n`}`;
const make = (root: string, dir: string, text: string, details = "code.ts") => {
  const at = join(root, ".sova/spec", dir);
  mkdirSync(join(at, "claims/a"), { recursive: true });
  const files: Record<string, string> = {};
  for (const [name, value] of Object.entries({ "manifest.json": '{"formatVersion":2}', [rel]: body(text), "claims/a/b.json": JSON.stringify({ [id]: { code: [details] } }) })) {
    writeFileSync(join(at, name), value);
    files[name] = createHash("sha256").update(value).digest("hex");
  }
  if (dir.endsWith("base")) writeFileSync(join(at, "..", "draft.json"), JSON.stringify({ base: { files } }));
};

test("the draft's own baseline, never today's wording, determines each comparison", t => {
  const root = mkdtempSync(join(tmpdir(), "compare-"));
  t.after(() => rmSync(root, { recursive: true }));
  for (const [old, proposal, change] of [["", "new", "added"], ["old", "", "removed"], ["old", "new", "rewritten"], ["old", "old", "details"]] as const) {
    make(root, "drafts/one/base", old);
    make(root, "drafts/one/spec", proposal, "new.ts");
    for (const [current, status] of [[old, "pending"], [proposal, "current"], ["third", "conflict"]] as const) {
      make(root, "", current, status === "current" ? "new.ts" : status === "pending" ? "code.ts" : "third.ts");
      const v = compareVersion(root, "one", id)!;
      assert.equal(v.change, change);
      assert.equal(v.status, status);
      assert.equal(v.before, old ? body(old).split("Adjacent declaration.\n\n")[1] : undefined);
      assert.deepEqual(v.files, ["new.ts"]);
      assert.equal(compareVersion(root, "one", "§a/b")!.change, "reverted");
    }
  }
  const base = join(root, ".sova/spec/drafts/one/base", rel);
  rmSync(base);
  assert.equal(compareVersion(root, "one", id)!.change, "unknown");
  symlinkSync(join(root, ".sova/spec", rel), base);
  assert.equal(compareVersion(root, "one", id)!.before, undefined);
  assert.equal(compareVersion(root, "../one", id), undefined);
});

test("open differences on a record merge from every side: they alone are never a conflict, and still a change to land", t => {
  const root = mkdtempSync(join(tmpdir(), "compare-lists-"));
  t.after(() => rmSync(root, { recursive: true }));
  const find = (n: number) => `find_0000000${n}-0000-4000-8000-000000000001`;
  const is = (base: object, draft: object, official: object) => {
    for (const [dir, record] of [["drafts/one/base", base], ["drafts/one/spec", draft], ["", official]] as const) {
      make(root, dir, "same");
      writeFileSync(join(root, ".sova/spec", dir, "claims/a/b.json"), JSON.stringify({ [id]: record }));
    }
    const file = join(root, ".sova/spec/drafts/one/draft.json"), at = JSON.parse(readFileSync(file, "utf8"));
    at.base.files["claims/a/b.json"] = createHash("sha256").update(JSON.stringify({ [id]: base })).digest("hex");
    writeFileSync(file, JSON.stringify(at));
    const v = compareVersion(root, "one", id)!;
    return [v.change, v.status];
  };
  const plain = { code: ["a.ts"] }, one = { ...plain, openFindings: [find(1)] }, two = { ...plain, openFindings: [find(2)] }, other = { code: ["b.ts"] };
  assert.deepEqual(is(plain, one, two), ["details", "pending"]);
  assert.deepEqual(is(one, plain, two), ["details", "pending"]);
  assert.deepEqual(is(plain, one, other), ["details", "pending"], "the rest moved on the official side alone");
  assert.deepEqual(is(plain, { ...other, openFindings: [find(1)] }, two), ["details", "pending"], "or in the draft alone");
  assert.deepEqual(is(plain, { ...other, openFindings: [find(1)] }, { code: ["c.ts"] }), ["details", "conflict"]);
  assert.deepEqual(is(plain, one, one), ["details", "current"]);
});

test("cancelled, failed, racing, unchanged and out-of-root writes cannot claim the shared draft", t => {
  const root = mkdtempSync(join(tmpdir(), "capture-"));
  t.after(() => rmSync(root, { recursive: true }));
  const dir = "drafts/one/spec";
  make(root, "drafts/one/base", "old");
  const capture = new DraftCapture(), facts: unknown[] = [];
  for (const outcome of ["cancelled", "failed", "raced", "no-op", "outside", "success"]) {
    make(root, dir, "old");
    const path = join(root, ".sova/spec", dir, rel);
    const event = { toolName: "write", toolCallId: outcome, input: { path, content: body(outcome === "no-op" ? "old" : "new") } };
    assert.deepEqual(pendingDraftIds(root, "one", path, "write", event.input), outcome === "no-op" ? [] : [id]);
    capture.start(event, { cwd: outcome === "outside" ? join(root, "other") : root, state: () => { throw Error(); } });
    writeFileSync(path, outcome === "raced" ? body("someone else") : event.input.content);
    capture.finish({ ...event, isError: outcome === "failed" }, { append: (_, v) => { facts.push(v); return ""; } }, outcome === "cancelled" ? AbortSignal.abort() : undefined);
    assert.equal(facts.length, outcome === "success" ? 1 : 0, outcome);
  }
});

test("an in-flight edit with no heading maps to its own span; editing the record can't claim someone else's wording", t => {
  const root = mkdtempSync(join(tmpdir(), "pending-"));
  t.after(() => rmSync(root, { recursive: true }));
  make(root, "drafts/one/base", "initial");
  make(root, "drafts/one/spec", "now");
  const file = join(root, ".sova/spec/drafts/one/spec", rel);
  const args = { edits: [{ oldText: "now", newText: "next" }] };
  assert.deepEqual(pendingDraftIds(root, "one", file, "edit", args), [id]);
  assert.deepEqual(pendingDraftIds(root, "other", file, "edit", args), []);
  const path = file.replace(/\.md$/, ".json");
  const content = JSON.stringify({ [id]: { code: ["next.ts"] } });
  const capture = new DraftCapture(), facts: unknown[] = [];
  const event = { toolCallId: "one", toolName: "write", input: { path, content } };
  capture.start(event, { cwd: root, state: () => { throw Error(); } });
  writeFileSync(path, content);
  capture.finish(event, { append: (_, v) => { facts.push(v); return ""; } });
  assert.equal(facts.length, 1);
  assert.equal((facts[0] as { change: string }).change, "details");
});

test("the label a landing gave a record that had none, and wrote down, is no conflict; anything else that differs there still is", t => {
  const root = mkdtempSync(join(tmpdir(), "compare-label-"));
  t.after(() => rmSync(root, { recursive: true }));
  const draft = join(root, ".sova/spec/drafts/one/draft.json"), official = join(root, ".sova/spec/claims/a/b.json");
  make(root, "drafts/one/base", "");
  make(root, "drafts/one/spec", "new", "new.ts");
  make(root, "", "new", "new.ts");
  const made = JSON.parse(readFileSync(draft, "utf8")), status = () => compareVersion(root, "one", id)!.status;
  const says = (record: object) => writeFileSync(official, JSON.stringify({ [id]: { code: ["new.ts"], ...record } }));
  const landed = (authority: unknown) => writeFileSync(draft, JSON.stringify({ ...made, promotions: [{ ids: [id], landing: { commit: "c", authority } }] }));
  says({ authority: "accepted" });
  const before = compareVersion(root, "one", id)!;
  assert.equal(before.status, "conflict", "no landing says it gave the label");
  landed([id]);
  const after = compareVersion(root, "one", id)!;
  assert.deepEqual(after, { ...before, status: "current" }, "and nothing else of the answer moves");
  for (const record of [{ authority: "accepted", requires: ["§a/b"] }, { authority: "migrated" }, { authority: "accepted", code: ["third.ts"] }]) {
    says(record);
    assert.equal(status(), "conflict", JSON.stringify(record));
  }
  says({ authority: "accepted", openFindings: ["find_00000001-0000-4000-8000-000000000001"] });
  assert.notEqual(status(), "conflict", "a list beside it still merges");
  says({ authority: "accepted" });
  for (const other of [["§a/b"], [], "§a.b/item", undefined]) { landed(other); assert.equal(status(), "conflict", JSON.stringify(other)); }
});
