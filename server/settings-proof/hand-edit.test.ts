// The shared hand edit's own test (read-point.test.helper.ts handEdit, desk 2's H2). Every read-point test rests on
// its order: set the file's time, read, rewrite keeping size, mtime and inode, read again. With the first two steps
// swapped, a reader that caches on the file's stat sees a new mtime after the edit and reads afresh, so every
// read-point test would go blind at once with nothing red. Here a reader of the test's own, which caches on size,
// mtime and inode, must answer the old value after the edit, and a reader that reads afresh the new one; both in the
// sync and the async form.
import "../testing/scratch-agent-dir.ts";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { handEdit } from "./read-point.test.helper";

const dir = mkdtempSync(join(tmpdir(), "hand-edit-"));
after(() => rmSync(dir, { recursive: true, force: true }));

/** A file holding `{ v }` in indented JSON, as the owners write it (so the compact rewrite has room). */
function fileWith(name: string, v: number): string {
  const file = join(dir, name);
  writeFileSync(file, JSON.stringify({ v }, null, 2));
  return file;
}
const fresh = (file: string) => (JSON.parse(readFileSync(file, "utf8")) as { v: number }).v;
/** A reader that keeps its answer while the file's size, mtime and inode stay the same. */
function caching(file: string): () => number {
  let held: { key: string; v: number } | null = null;
  return () => {
    const s = statSync(file);
    const key = `${s.size}:${s.mtimeMs}:${s.ino}`;
    if (held?.key !== key) held = { key, v: fresh(file) };
    return held.v;
  };
}
const toTwo = (d: Record<string, unknown>) => ({ ...d, v: 2 });

test("a reader that caches on the file's stat answers the old value after the hand edit", () => {
  const file = fileWith("cached.json", 1);
  assert.deepEqual(handEdit(file, toTwo, caching(file)), { before: 1, after: 1 });
});

test("a reader that reads afresh answers the edit's value", () => {
  const file = fileWith("fresh.json", 1);
  assert.deepEqual(handEdit(file, toTwo, () => fresh(file)), { before: 1, after: 2 });
});

test("a text file's edit keeps the same order and the file's size, mtime and inode", () => {
  const plain = (name: string) => {
    const file = join(dir, name);
    writeFileSync(file, "one-value\n");
    return file;
  };
  const read = (file: string) => readFileSync(file, "utf8").trim();
  const toTwo = { text: () => "two-value" };
  const cachedFile = plain("cached.txt");
  let held: { key: string; v: string } | null = null;
  const cached = () => {
    const s = statSync(cachedFile);
    const key = `${s.size}:${s.mtimeMs}:${s.ino}`;
    if (held?.key !== key) held = { key, v: read(cachedFile) };
    return held.v;
  };
  assert.deepEqual(handEdit(cachedFile, toTwo, cached), { before: "one-value", after: "one-value" });
  const freshFile = plain("fresh.txt");
  assert.deepEqual(handEdit(freshFile, toTwo, () => read(freshFile)), { before: "one-value", after: "two-value" });
  assert.equal(readFileSync(freshFile, "utf8"), "two-value ", "padded with spaces to the file's byte length");
});

test("the async form keeps the same order", async () => {
  const cachedFile = fileWith("cached-async.json", 1);
  const cached = caching(cachedFile);
  assert.deepEqual(await handEdit(cachedFile, toTwo, async () => cached()), { before: 1, after: 1 });
  const freshFile = fileWith("fresh-async.json", 1);
  assert.deepEqual(await handEdit(freshFile, toTwo, async () => fresh(freshFile)), { before: 1, after: 2 });
});
