// Run: pnpm test -- server/spec-open-lists.test.ts. The one writer of a draft's lists of open differences: it writes what
// its caller says each should hold, in either record layout, and nothing else; never beside another writer, and never
// in a draft the user approved for landing.
import { dropScratchAgentDir } from "./testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { changedPromises } from "../pi-config/extensions/spec/core/agreed.mjs";
import { type OpenLists, readOpenLists, writeOpenLists } from "./spec-open-lists";
import { scratchRoot } from "./test-scratch";

after(dropScratchAgentDir);
const F = (n: number) => `find_00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [TOP, ONE, TWO, OTHER] = ["§a/top", "§a.top/one", "§a.top/two", "§b/other"];
const rec = (openFindings?: string[]) => ({ kind: "behavior", authority: "accepted", code: ["lib/a.ts"], ...(openFindings ? { openFindings } : {}) });
/** A draft in one record layout: `was` and `now` are each record's list. */
function draft(layout: 1 | 2, was: OpenLists = {}, now: OpenLists = was) {
  const root = scratchRoot("spec-open-lists-"), dir = join(root, ".sova/spec/drafts/work");
  const put = (rel: string, text: string) => { mkdirSync(dirname(join(dir, rel)), { recursive: true }); writeFileSync(join(dir, rel), text); };
  for (const [side, lists] of [["base", was], ["spec", now]] as const) {
    const records = Object.fromEntries([TOP, ONE, TWO, OTHER].map(id => [id, rec(lists[id])])), json = (ids: string[]) => `${JSON.stringify(Object.fromEntries(ids.map(id => [id, records[id]])), null, 2)}\n`;
    put(`${side}/manifest.json`, `${JSON.stringify(layout === 1 ? { formatVersion: 1, claims: records } : { formatVersion: 2, claims: "records live beside each claim file, in claims/**/*.json" }, null, 2)}\n`);
    put(`${side}/claims/a/top.md`, `# ${TOP}\n\nTop.\n\n## ${ONE}\n\nOne.\n\n## ${TWO}\n\nTwo.\n`);
    put(`${side}/claims/b/other.md`, `# ${OTHER}\n\nOther.\n`);
    if (layout === 2) { put(`${side}/claims/a/top.json`, json([TOP, ONE, TWO])); put(`${side}/claims/b/other.json`, json([OTHER])); }
  }
  put("draft.json", "{}");
  const text = (rel: string) => readFileSync(join(dir, "spec", rel), "utf8");
  return { root, dir, text, at: (rel: string) => join(root, ".sova/spec/drafts", rel), now: () => { const r = readOpenLists(root, "work"); assert.ok(!("why" in r)); return r.now; } };
}

for (const layout of [1, 2] as const) {
  test(`layout ${layout}: each record gets the list asked for, sorted and once, and the rest of the draft stays as it was`, async () => {
    const d = draft(layout, { [ONE]: [F(1), F(2)], [OTHER]: [F(9)] }, { [ONE]: [F(1), F(2), F(7)] }), words = d.text("claims/a/top.md");
    let asked: unknown;
    const got = await writeOpenLists(d.root, "work", r => { asked = r; return { [ONE]: [F(3), F(2), F(3)], [TOP]: [F(4)], [OTHER]: [F(9)] }; });
    assert.deepEqual(asked, { base: { [ONE]: [F(1), F(2)], [OTHER]: [F(9)] }, now: { [ONE]: [F(1), F(2), F(7)] }, records: new Set([TOP, ONE, TWO, OTHER]) });
    assert.deepEqual(got, { added: { [ONE]: [F(3)], [TOP]: [F(4)], [OTHER]: [F(9)] }, removed: { [ONE]: [F(1), F(7)] } });
    assert.deepEqual(d.now(), { [ONE]: [F(2), F(3)], [TOP]: [F(4)], [OTHER]: [F(9)] });
    assert.equal(d.text("claims/a/top.md"), words);
    assert.deepEqual(changedPromises(d.dir), { promises: [], problems: [] }, "a list alone is no change to a promise");
    const files = layout === 1 ? ["manifest.json"] : ["manifest.json", "claims/a/top.json", "claims/b/other.json"], were = files.map(d.text);
    assert.deepEqual(await writeOpenLists(d.root, "work", r => r.now), { added: {}, removed: {} });
    assert.deepEqual(files.map(d.text), were);
    await writeOpenLists(d.root, "work", () => ({}));
    assert.deepEqual([d.now(), files.some(f => d.text(f).includes("openFindings"))], [{}, false], "an empty list is left out");
  });
}

test("it writes nothing where a list has no record, another step holds the drafts or was cut off, or the draft can't be read", async () => {
  const d = draft(2), before = d.text("claims/a/top.json"), ask = (id = ONE) => writeOpenLists(d.root, "work", () => ({ [TOP]: [F(2)], [id]: [F(1)] }));
  const refused = async (why: RegExp, id?: string) => { const r = await ask(id); assert.match("refused" in r ? r.refused : "", why); assert.equal(d.text("claims/a/top.json"), before); };
  await refused(/no record of §a\.top\/gone/, "§a.top/gone");
  mkdirSync(d.at(".land"));
  await refused(/cut off half way/);
  rmSync(d.at(".land"), { recursive: true });
  writeFileSync(d.at(".lock"), "someone else");
  await refused(/Another step is writing/);
  rmSync(d.at(".lock"));
  writeFileSync(join(d.dir, "spec/claims/a/top.json"), "{");
  assert.ok("why" in readOpenLists(d.root, "work"));
  assert.match(JSON.stringify(await ask()), /can't be read/);
  assert.ok(!existsSync(d.at(".lock")));
  assert.deepEqual([readOpenLists(d.root, "none")].map(r => "why" in r), [true]);
});
