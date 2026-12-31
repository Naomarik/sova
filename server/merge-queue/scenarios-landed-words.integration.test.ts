import assert from "node:assert/strict";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { APP, settled, setup, STATE } from "./testing/scenario-kit";
import { compareVersion, wordsPin } from "../spec-comparison";
import { createLandingReader } from "../spec-landing";
import { realGit } from "./guard";
import { LANDED_DRAFTS_FILE, type LandedDraftsRecord, landedWords, recordLandedDrafts, setWordsPinForTest } from "./landed-drafts";

/**
 * The receipt's `words` (§app.merge-queue/run, for Session detail): beside the `pins` it always had, and nothing a landing
 * rests on. The real queue on the real run, on real git.
 */

/** A branch with one draft, landed: what the run kept, what the branch folder's draft got, and what git holds. */
async function land() {
  const { fx, h } = await setup();
  await fx.withSpec();
  const b = fx.branch("doc", { "src/app.txt": APP("line 3 changed") });
  fx.draft(b.checkout, "doc");
  const version = compareVersion(b.checkout, "doc", "§b/doc")!;
  const e = await h.add({ branch: b.branch });
  const landed = await h.waitEntry(e.id, settled);
  const run = landed.runs.at(-1)!, file = join(h.runDir(run), LANDED_DRAFTS_FILE);
  const draft = () => JSON.parse(readFileSync(join(b.checkout, ".sova/spec/drafts/doc/draft.json"), "utf8")) as { promotions: unknown[]; landed?: Record<string, unknown> };
  return { fx, h, b, version, landed, run, file, record: JSON.parse(readFileSync(file, "utf8")) as LandedDraftsRecord, draft };
}
/** What a landing is, apart from the ids, times and commits every one has of its own. */
const shapeOf = (l: Awaited<ReturnType<typeof land>>) => {
  const steps = (l.h.run(l.run) as unknown as { steps: { id: string; state: string }[] }).steps.map((s) => [s.id, s.state]);
  return { state: l.landed.state, reason: l.landed.reason, steps, tip: l.fx.head() === l.record.commit, claim: l.fx.fileAt(l.fx.head(), ".sova/spec/claims/b/doc.md"),
    keys: Object.keys(l.record.drafts.doc!).filter((k) => k !== "words"), pins: Object.keys(l.record.drafts.doc!.pins ?? {}), promotions: l.draft().promotions.length, receipt: Object.keys(l.draft().landed ?? {}) };
};

describe("the words of what landed", () => {
  test("kept beside the pins, one for each; a landing whose words can't be computed is the same landing without them", async () => {
    const whole = await land();
    assert.equal(whole.landed.state, "landed", `${whole.landed.state}: ${whole.landed.reason}`);
    const { pins, words } = whole.record.drafts.doc!;
    assert.deepEqual(words, { "§b/doc": wordsPin("§b/doc", whole.version.before, whole.version.after) });
    assert.deepEqual(Object.keys(words!), Object.keys(pins!));
    setWordsPinForTest(() => { throw new Error("no hash today"); });
    try {
      const without = await land();
      assert.equal(without.record.drafts.doc!.words, undefined);
      assert.ok(!("words" in without.record.drafts.doc!), "left out, not empty");
      assert.deepEqual(shapeOf(without), shapeOf(whole));
    } finally {
      setWordsPinForTest();
    }
  });

  test("Session detail: the words speak only when asked, an old receipt answers as it did, and a reader that doesn't know them reads a new one", async () => {
    const l = await land();
    const event = { ...l.version, root: l.b.checkout, draft: "doc", id: "§b/doc", kind: "change" as const, at: 1, callId: "c" };
    const moved = { ...event, pin: "moved on" }, words = wordsPin("§b/doc", l.version.before, l.version.after);
    const ask = (e: typeof event, w?: string, session = l.landed.session!) => createLandingReader(STATE)(l.fx.project, session, e, w);
    assert.deepEqual([await ask(event), await ask(moved), await ask(moved, words), await ask(moved, wordsPin("§b/doc", l.version.before, "other")), await ask(moved, words, "someone-else")],
      ["landed", "unknown", "landed", "unknown", "unknown"]);
    // An older Sova asks with the version alone: a new receipt answers it as an old one does.
    const { words: _, ...old } = l.record.drafts.doc!;
    writeFileSync(l.file, JSON.stringify({ ...l.record, drafts: { doc: old } }));
    assert.deepEqual([await ask(event), await ask(moved), await ask(moved, words)], ["landed", "unknown", "unknown"]);
  });

  test("nothing in the queue reads them: damaged words change no receipt, no mark and no proof", async () => {
    const l = await land();
    const again = async (words: unknown) => {
      const { words: _, ...rest } = l.record.drafts.doc!;
      writeFileSync(l.file, JSON.stringify({ ...l.record, drafts: { doc: { ...rest, ...(words === undefined ? {} : { words }) } } }));
      const file = join(l.b.checkout, ".sova/spec/drafts/doc/draft.json"), { landed: _l, ...bare } = l.draft();
      writeFileSync(file, JSON.stringify({ ...bare, promotions: [] }));
      const wrote = await recordLandedDrafts({ git: realGit, root: l.fx.project, runDir: l.h.runDir(l.run), worktree: l.b.checkout, docs: "on-target", target: l.fx.target, tip: l.fx.head(), run: l.run, now: "2026-12-30T10:00:00.000Z" });
      return { wrote, draft: readFileSync(file, "utf8") };
    };
    const none = await again(undefined);
    assert.deepEqual(none.wrote, ["doc"]);
    for (const words of [{ "§b/doc": "0".repeat(64) }, {}, null, 7, "x", ["a"]]) assert.deepEqual(await again(words), none, JSON.stringify(words));
    assert.doesNotMatch(none.draft, /"words"/);
    // Only the writer's own file names the field at all.
    const dir = new URL(".", import.meta.url).pathname;
    const names = readdirSync(dir).filter((f) => f.endsWith(".ts") && !f.includes(".test.") && /\?\.words\b|\]!?\.words\b|drafts\[[^\]]+\][!?]?\.words/.test(readFileSync(join(dir, f), "utf8")));
    assert.deepEqual(names, []);
  });
});

test("no words with nothing promoted", () => {
  assert.deepEqual(landedWords(new Map()), {});
});
