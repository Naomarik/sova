// The done mark waits for the review of the work (§tools.spec-agreed/check, §chat.worktrees/ready-to-land): the real
// record, a real draft in a made-up worktree, the mark route's own function. Git is faked.
import { dropScratchAgentDir, scratchAgentDir } from "./testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { chmodSync, cpSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import type { SessionSummary } from "../shared/protocol";
import { differs, Hands, pid, Shop } from "./spec-work/work.test.helper";
import type { GitResult } from "./worktrees";

const r = await import("./merge-readiness");
const { fileLandingStore } = await import("./ready-to-land");
const works = await import("./spec-work/index");
const { review } = await import("./spec-work/tool");
const { draftNeed, draftsToReview } = await import("./spec-review-needed");
const real = { ...works, draftsToReview };
const { store: records } = await import("./spec-work/works");

const HEAD = "a".repeat(40), NEWER = "b".repeat(40), TOTAL = pid("total");
const shops: Shop[] = [];
after(() => { for (const s of shops) s.drop(); dropScratchAgentDir(); });
let n = 0;

function rig(names = ["total"], o: { spec?: boolean; shop?: ConstructorParameters<typeof Shop>[1] } = {}) {
  const shop = new Shop(names, { draft: `job-${++n}`, ...o.shop }), id = `01a0f111-e385-72b1-a202-${String(n).padStart(12, "0")}`;
  shops.push(shop);
  const tree = shop.root, file = join(tree, "..", `marks-${n}.json`), st = { head: HEAD, porcelain: "", realWork: 0, merged: "no" as "no" | "ancestor", subjects: undefined as string[] | undefined };
  const store = fileLandingStore(() => file);
  const git = async (args: readonly string[]): Promise<GitResult> => {
    const k = args.join(" "), ok = (stdout: string) => ({ code: 0, stdout, stderr: "" });
    if (k === "rev-parse HEAD") return ok(`${st.head}\n`);
    if (k.startsWith("symbolic-ref")) return ok("feat/x\n");
    if (k === "status --porcelain") return ok(st.porcelain);
    if (k.startsWith("cat-file") || k.startsWith("merge-base --is-ancestor")) return ok("");
    return { code: 1, stdout: "", stderr: "" };
  };
  const use = (over: object = {}) => r.configureReadiness({
    insights: { treeStatus: async () => ({ path: tree, source: "session", exists: true, branch: "feat/x", base: "master", merged: st.merged, ahead: 2, behind: 0, dirty: false, head: st.head }) },
    git, asksUser: () => undefined, now: () => 9_000_000, processStart: 0, landing: store, drafts: () => undefined, nudge: async () => {}, served: async () => true, queueTests: async () => true,
    realWorkSince: async () => st.realWork, treeStamp: () => null, commitAt: async () => null, passedAfter: async () => false, review: real, ...over,
  });
  use();
  const entry = (type: object, i: number) => ({ ...type, type: "custom", id: `e${n}${i}`.padEnd(8, "0"), parentId: i ? `e${n}${i - 1}`.padEnd(8, "0") : null, timestamp: "2026-11-01T10:00:00.000Z" });
  const chat = (spec: boolean) => [{ type: "session", version: 3, id, timestamp: "2026-11-01T10:00:00.000Z", cwd: tree },
    entry({ customType: "worktrees", data: { version: 1, trees: [{ path: tree, branch: "feat/x", base: "b0", baseBranch: "master", status: "active", session: id, how: "created", at: 1 }] } }, 0),
    entry({ customType: "mode", data: { version: 1, active: { version: 1, mode: "normal", strict: false, minorModes: spec ? ["spec"] : [] } } }, 1)].map((l) => JSON.stringify(l)).join("\n") + "\n";
  const path = join(tree, "..", `2026-11-01T10-00-00-000Z_${id}.jsonl`);
  writeFileSync(path, chat(o.spec ?? true));
  const row = { id, path, cwd: tree, title: "t", createdAt: "", lastActiveAt: "2026-11-01T10:30:00.000Z", model: null, live: null, busy: false, origin: "web", archived: false } as SessionSummary;
  const ask = async (action: "done" | "undone", more: object = {}, over: Partial<SessionSummary> = {}) => {
    const a = await r.markBranch({ ...row, ...over }, { action, path: tree, branch: "feat/x", commit: st.head, call: "call_1", ...more });
    return { status: a.status, said: a.body.ok ? a.body.text : a.body.error };
  };
  return {
    shop, id, tree, st, store, path, use, lead: new Hands(shop.chat(id), review), reviewer: new Hands({ ...shop.seat(`${id}-r`), chat: id }, review), ask,
    done: (more?: object, over?: Partial<SessionSummary>) => ask("done", more, over), kept: () => store.mark(id, tree),
    async reads() { r.resetReadiness(); use(); r.readinessOverlay({ ...row }); await r.readinessIdle(); const v = r.readinessReading(path); assert.ok(v.known); return v.value!.trees[0]!; },
    lines: (kind: string) => { const got = records.read(shop.work); return got && "lines" in got ? got.lines.filter((l) => l.kind === kind) : []; },
    async reviewed() { await this.lead.call({ op: "plan" }); await this.reviewer.all(); },
  };
}

test("praise in a report marks nothing: the mark waits for a review of each promise, and says what has none", async () => {
  const w = rig();
  mkdirSync(join(w.shop.dir, "reports"), { recursive: true });
  writeFileSync(join(w.shop.dir, "reports/check.md"), "Everything was checked and matches. Great work.\n");
  const no = await w.done();
  assert.equal(no.status, 409);
  assert.match(no.said, /isn't divided.*Nothing was marked\.$/);
  await w.lead.call({ op: "plan" });
  assert.match((await w.done()).said, /§shop\/total: no review yet.*Nothing was marked\.$/);
  assert.equal(w.kept(), undefined);
  assert.equal(w.lines("mark").length, 0);
  await w.reviewer.all();
  rmSync(join(w.shop.dir, "reports"), { recursive: true });
  assert.equal((await w.done()).status, 200, "no report is asked for");
});

test("the counts are Sova's own, whatever line the chat gives; an open difference holds nothing", async () => {
  const w = rig(["total", "tax"]);
  await w.lead.call({ op: "plan" });
  await w.reviewer.call({ op: "take" });
  await w.reviewer.reviews(TOTAL, { result: "differs", found: [differs()] });
  await w.reviewer.all();
  assert.match((await w.done()).said, /its list of open differences isn't up to date/);
  await w.lead.call({ op: "write_open" });
  const yes = await w.done({ unchecked: "checked; 0 differences not settled" }, { align: { openQuestions: 3 } } as Partial<SessionSummary>);
  assert.equal(yes.status, 200, yes.said);
  assert.match(yes.said, / Reviewed\. 1 difference from what you agreed is open\./);
  const mark = (await w.reads()).mark!;
  assert.deepEqual(mark.reviewed, { matches: 1, differs: 1, unchecked: 0, open: 1 });
  assert.deepEqual(w.lines("mark").map((l) => l.kind === "mark" && l.step), ["prepared", "complete"]);
});

test("work that needs no review is marked as before, with no counts: Spec off, no first wording, no list and nothing else kept beside it, no draft, no spec, End review off", async () => {
  const setting = join(scratchAgentDir, "end-review.json");
  for (const [name, w] of [["spec off", rig(["total"], { spec: false })], ["no first wording", rig(["total"], { shop: { first: false } })], ["no list", rig(["total"], { shop: { first: false } })], ["no draft", rig()], ["no spec", rig()], ["End review off", rig()]] as const) {
    if (name === "no list") rmSync(join(w.shop.dir, "agreed.md"));
    if (name === "no draft") w.shop.removes();
    if (name === "no spec") rmSync(join(w.tree, ".sova"), { recursive: true });
    if (name === "End review off") writeFileSync(setting, JSON.stringify({ version: 1, on: false }));
    w.use();
    try {
      const a = await w.done();
      assert.equal(a.status, 200, `${name}: ${a.said}`);
      assert.doesNotMatch(a.said, /Reviewed/);
      assert.deepEqual([w.kept()!.commit, w.kept()!.id, w.kept()!.reviewed], [HEAD, undefined, undefined], name);
    } finally { rmSync(setting, { force: true }); }
  }
});

test("where the record, or whether Spec is on, can't be read, the mark is refused and says so", async () => {
  const w = rig();
  await w.reviewed();
  w.use({ review: { ...real, draftsToReview: async () => ({ why: "Sova can't read whether this chat has Spec on" }) } });
  assert.deepEqual(await w.done(), { status: 409, said: "Sova can't read whether this chat has Spec on. Nothing was marked." });
  assert.ok("why" in await real.draftsToReview(join(w.tree, "gone.jsonl"), w.tree), "a conversation that isn't there is no Spec off");
  w.use();
  const file = join(scratchAgentDir, "sova", "spec-work", `${w.shop.work}.jsonl`), whole = readFileSync(file, "utf8");
  writeFileSync(file, `${whole}rubbish\n`);
  const no = await w.done();
  assert.equal(no.status, 409);
  assert.match(no.said, /damaged.*Nothing was marked\.$/);
  assert.equal(w.kept(), undefined);
  writeFileSync(file, whole);
  assert.equal((await w.done()).status, 200);
});

test("a reworded promise takes the mark; a decision, a note's file or the open list doesn't; nothing does while no review is needed", async () => {
  const w = rig();
  await w.reviewed();
  await w.done();
  const id = w.kept()!.id;
  assert.ok(id);
  w.shop.record("total", { decisions: [{ id: "dec_1" }], openFindings: ["find_1"] });
  assert.ok((await w.reads()).mark);
  const setting = join(scratchAgentDir, "end-review.json");
  w.shop.says("total", "The total is shown as a picture.");
  writeFileSync(setting, JSON.stringify({ version: 1, on: false }));
  try { assert.ok((await w.reads()).mark, "End review is off"); } finally { rmSync(setting); }
  const now = await w.reads();
  assert.equal(now.mark, undefined);
  assert.equal(now.notReady, "its chat hasn't marked it done");
  assert.equal(w.kept(), undefined);
  assert.deepEqual(w.lines("unmark").map((l) => l.kind === "unmark" && [l.mark, l.why]), [[id, "promise-changed"]]);
  assert.match((await w.done()).said, /changed.*Nothing was marked\.$/);
});

test("a commit of real work and the chat's own undone end it in the record too; a landing leaves it there", async () => {
  for (const [end, why] of [["commit", ["new-commit"]], ["undone", ["taken-back"]], ["landed", []]] as const) {
    const w = rig();
    await w.reviewed();
    await w.done();
    if (end === "commit") Object.assign(w.st, { head: NEWER, realWork: 1 });
    if (end === "landed") w.st.merged = "ancestor";
    if (end === "undone") assert.match((await w.ask("undone")).said, /Took back the done mark/);
    await w.reads();
    assert.equal(w.kept(), undefined, end);
    assert.deepEqual(w.lines("unmark").map((l) => l.kind === "unmark" && l.why), why, end);
  }
});

test("a mark cut short counts for nothing until Sova starts again, which finishes the one it had kept and undoes the other", async () => {
  const kept = rig();
  await kept.reviewed();
  kept.use({ review: { ...real, completeMark: () => new Promise(() => {}) } });
  void kept.done();
  while (!kept.kept()) await new Promise((go) => setTimeout(go, 1));
  const id = kept.kept()!.id!;
  assert.equal((await kept.reads()).mark, undefined, "between the steps the branch isn't marked");
  await r.settleMarks();
  assert.deepEqual((await kept.reads()).mark!.reviewed, { matches: 1, differs: 0, unchecked: 0, open: 0, all: true });
  assert.equal((await works.markOf(id) as { state: string }).state, "complete");
  const lost = rig();
  await lost.reviewed();
  await works.prepareMark({ root: lost.tree, branch: "feat/x", commit: HEAD, by: lost.shop.chat(lost.id), drafts: [lost.shop.draft] });
  await r.settleMarks();
  assert.equal((await lost.reads()).mark, undefined);
  assert.deepEqual(lost.lines("unmark").map((l) => l.kind === "unmark" && l.why), ["undone"]);
});

test("a mark that can't be kept leaves the one before it", async () => {
  const w = rig();
  await w.reviewed();
  await w.done();
  const before = w.kept();
  w.use({ review: { ...real, completeMark: async () => { throw new Error("no room"); } } });
  const no = await w.done();
  assert.deepEqual([no.status, /no room.*Nothing was marked\.$/.test(no.said)], [409, true], no.said);
  assert.deepEqual(w.kept(), before);
  assert.ok((await w.reads()).mark);
});

test("what is kept beside a draft never counts as an uncommitted file at the mark", async () => {
  const w = rig();
  await w.reviewed();
  const at = `.sova/spec/drafts/${w.shop.draft}`;
  w.st.porcelain = [`?? ${at}/agreed.md`, ` M ${at}/first-wording/claims/shop/total.md`, `A  ${at}/reports/check.md`, `?? ${at}/reports/`, `?? "${at}/first-wording/a b.md"`, `R  ${at}/agreed.md -> ${at}/first-wording/old.md`].join("\n") + "\n";
  const yes = await w.done();
  assert.equal(yes.status, 200, yes.said);
  w.st.porcelain += "?? src/new.ts\n";
  assert.match((await w.done()).said, /1 uncommitted file/);
});

test("one mark over the drafts of a worktree: it waits for each that needs its review, and for no other", async () => {
  const w = rig(), other = new Shop(["total"], { root: w.tree, draft: `beside-${n}`, first: false }), lead = new Hands(other.chat(w.id), review), reviewer = new Hands({ ...other.seat(`${w.id}-r2`), chat: w.id }, review);
  await w.lead.call({ op: "plan", draft: w.shop.draft });
  await w.reviewer.all();
  assert.match((await w.done()).said, /Reviewed: everything matches what you agreed\./, "the other asks for none");
  await w.ask("undone");
  const marks = w.lines("mark").length;
  mkdirSync(join(other.dir, "first-wording"));
  const no = await w.done();
  assert.equal(no.status, 409);
  assert.match(no.said, new RegExp(`${other.draft}, .*isn't divided`));
  assert.doesNotMatch(no.said, new RegExp(w.shop.draft));
  assert.equal(w.lines("mark").length, marks, "nothing is prepared in the one that is ready");
  await lead.call({ op: "plan", draft: other.draft });
  await reviewer.all();
  assert.match((await w.done()).said, /Reviewed: everything matches what you agreed\./);
  // A word changed in either takes the one mark.
  other.says("total", "Something else.");
  assert.equal((await w.reads()).mark, undefined);
});

test("a draft whose files can't be read is never taken for one that needs no review", async () => {
  const w = rig(), claims = join(w.shop.dir, "spec/claims");
  await w.reviewed();
  chmodSync(claims, 0);
  try { assert.equal((await w.done()).status, 409); } finally { chmodSync(claims, 0o700); }
  assert.equal(w.kept(), undefined);
  assert.equal((await w.done()).status, 200);
});

test("a record damaged after the mark holds nothing up: new work still ends the mark, the chat can still take it back, and a start settles the others", async () => {
  for (const end of ["commit", "undone"] as const) {
    const w = rig(), file = join(scratchAgentDir, "sova", "spec-work", `${w.shop.work}.jsonl`);
    await w.reviewed();
    await w.done();
    const whole = readFileSync(file, "utf8");
    writeFileSync(file, `${whole}rubbish\n`);
    if (end === "commit") Object.assign(w.st, { head: NEWER, realWork: 1 });
    else assert.match((await w.ask("undone")).said, /Took back the done mark/);
    assert.equal((await w.reads()).notReady, "its chat hasn't marked it done", end);
    assert.equal(w.kept(), undefined, end);
    writeFileSync(file, whole);
  }
  const undone: string[] = [], w = rig();
  w.use({ review: { ...real, openMarks: async () => [{ id: "a" }, { id: "b" }], undoMark: async (id: string) => { if (id === "a") throw new Error("damaged"); undone.push(id); } } });
  await r.settleMarks();
  assert.deepEqual(undone, ["b"]);
});

test("a drafts folder, or one draft's, that is there and can't be opened refuses the mark and says so; one that isn't there is no draft", async () => {
  for (const at of ["drafts", "draft"] as const) {
    const w = rig(), dir = at === "draft" ? w.shop.dir : join(w.shop.dir, "..");
    await w.reviewed();
    chmodSync(dir, 0);
    try {
      const no = await w.done();
      assert.equal(no.status, 409, at);
      assert.match(no.said, /^Sova can't open .*drafts.*Nothing was marked\.$/);
      assert.equal(w.kept(), undefined);
      const setting = join(scratchAgentDir, "end-review.json");
      writeFileSync(setting, JSON.stringify({ version: 1, on: false }));
      try { assert.equal((await w.done()).status, 200, "End review off asks nothing of it"); } finally { rmSync(setting); }
      w.store.clearMark(w.id, w.tree);
    } finally { chmodSync(dir, 0o700); }
    assert.equal((await w.done()).status, 200);
  }
  const off = rig(["total"], { spec: false });
  chmodSync(off.shop.dir, 0);
  try { assert.equal((await off.done()).status, 200, "Spec off"); } finally { chmodSync(off.shop.dir, 0o700); }
});

test("marked again with End review off, over a reviewed mark: the row has the newer mark, with no counts", async () => {
  const w = rig(), setting = join(scratchAgentDir, "end-review.json");
  await w.reviewed();
  await w.done();
  Object.assign(w.st, { head: NEWER, realWork: 1 });
  assert.equal((await w.reads()).mark, undefined);
  writeFileSync(setting, JSON.stringify({ version: 1, on: false }));
  try { assert.equal((await w.done()).status, 200); } finally { rmSync(setting); }
  const { mark } = await w.reads();
  assert.deepEqual([mark!.commit, mark!.reviewed], [NEWER, undefined]);
});

test("a list or a first wording gone missing since never ends the need for the review: the list has to be back, whatever was reviewed", async () => {
  for (const reviewed of [true, false]) for (const how of ["list deleted", "list emptied", "first wording deleted"] as const) {
    const w = rig(), list = join(w.shop.dir, "agreed.md"), whole = readFileSync(list, "utf8"), what = `${how}, ${reviewed ? "reviewed" : "not reviewed yet"}`;
    await w.lead.call({ op: "plan" });
    if (reviewed) await w.reviewer.all();
    if (how === "list deleted") rmSync(list);
    if (how === "list emptied") writeFileSync(list, "");
    if (how === "first wording deleted") rmSync(join(w.shop.dir, "first-wording"), { recursive: true });
    for (const _ of ["at once", "after a turn's end"]) {
      const a = await w.done();
      if (how === "first wording deleted") {
        assert.match(a.said, reviewed ? /Reviewed: everything matches what you agreed\./ : /§shop\/total: no review yet.*Nothing was marked\.$/, what);
      } else {
        assert.equal(a.status, 409, what);
        assert.match(a.said, /its agreed list is gone: put agreed\.md back\. Nothing was marked\.$/, what);
        assert.equal(w.kept(), undefined, what);
      }
      assert.notEqual(await draftNeed(w.tree, w.shop.draft), false, what);
      await works.saveSnapshot(w.shop.chat(w.id), "turn-end", []);
    }
    writeFileSync(list, whole);
    assert.equal((await w.done()).status, reviewed ? 200 : 409, `${what}, and the list back`);
  }
});

test("a draft that never had a list or a first wording, and one that is gone are still asked nothing; a damaged record refuses", async () => {
  const bare = rig(["total"], { shop: { first: false } });
  rmSync(join(bare.shop.dir, "agreed.md"));
  await bare.lead.begin(TOTAL, { draft: bare.shop.draft });
  assert.ok(bare.lines("begin").length, "it has a record");
  assert.equal((await bare.done()).status, 200, "never a list");
  const gone = rig();
  await gone.lead.call({ op: "plan" });
  gone.shop.removes();
  assert.equal((await gone.done()).status, 200, "the whole draft is gone: nothing of it lands");
  const damaged = rig(), file = join(scratchAgentDir, "sova", "spec-work", `${damaged.shop.work}.jsonl`);
  await damaged.reviewed();
  rmSync(join(damaged.shop.dir, "first-wording"), { recursive: true });
  writeFileSync(file, `${readFileSync(file, "utf8")}rubbish\n`);
  const no = await damaged.done();
  assert.deepEqual([no.status, /record.*Nothing was marked\.$/.test(no.said)], [409, true], no.said);
});

test("a list gone missing asks nothing with Spec off, End review off or a draft already official", async () => {
  const setting = join(scratchAgentDir, "end-review.json");
  for (const name of ["spec off", "End review off", "official"] as const) {
    const w = rig(["total"], { spec: name !== "spec off" });
    await w.lead.call({ op: "plan" });
    rmSync(join(w.shop.dir, "agreed.md"));
    if (name === "official") cpSync(join(w.shop.dir, "spec"), join(w.tree, ".sova/spec"), { recursive: true });
    if (name === "End review off") writeFileSync(setting, JSON.stringify({ version: 1, on: false }));
    try { assert.equal((await w.done()).status, 200, name); } finally { rmSync(setting, { force: true }); }
  }
});

test("a draft whose draft.json alone is gone refuses the mark until it is back, so putting it back later slips nothing past the review", async () => {
  for (const reviewed of [true, false]) {
    const w = rig(), file = join(w.shop.dir, "draft.json"), whole = readFileSync(file, "utf8"), lists = ["agreed.md", "first-wording"];
    await w.lead.call({ op: "plan" });
    if (reviewed) await w.reviewer.all();
    rmSync(file);
    for (const gone of [undefined, ...lists]) {
      if (gone) rmSync(join(w.shop.dir, gone), { recursive: true });
      const no = await w.done();
      assert.deepEqual([no.status, no.said], [409, `The draft ${w.shop.draft} has lost its draft.json, so Sova can't tell whether its work was reviewed: put it back. Nothing was marked.`], `${gone} gone too`);
    }
    assert.equal(w.kept(), undefined);
    w.shop.list(w.shop.lines);
    writeFileSync(file, whole);
    assert.equal((await w.done()).status, reviewed ? 200 : 409, "back");
  }
  // No draft's folder: only what is kept beside one.
  const beside = rig();
  await beside.lead.call({ op: "plan" });
  for (const f of ["draft.json", "spec", "base"]) rmSync(join(beside.shop.dir, f), { recursive: true });
  assert.equal((await beside.done()).status, 200, "only what is kept beside a draft is left: gone, as with its folder");
});

const moved = (w: ReturnType<typeof rig>, act: () => void | Promise<void>) => { const away = join(w.tree, "..", `away-${n}`); renameSync(w.shop.dir, away); return Promise.resolve(act()).then(() => renameSync(away, w.shop.dir)); };

test("a mark covers the work it names: a draft there since that needs its review takes its word, by its name, until that is reviewed and marked too", async () => {
  const w = rig();
  await w.reviewed();
  await w.done();
  assert.ok((await w.reads()).landing, "ready");
  const other = new Shop(["total"], { root: w.tree, draft: `later-${n}` }), lead = new Hands(other.chat(w.id), review), reviewer = new Hands({ ...other.seat(`${w.id}-r2`), chat: w.id }, review);
  const now = await w.reads();
  assert.deepEqual([now.mark, now.landing, now.notReady], [undefined, undefined, `its done mark doesn't cover the draft ${other.draft}, which needs its review`]);
  assert.match((await w.done()).said, new RegExp(`${other.draft}, .*isn't divided`));
  // Taken away again, nothing is there that the mark doesn't name.
  renameSync(other.dir, join(w.tree, "..", other.draft));
  assert.ok((await w.reads()).landing);
  renameSync(join(w.tree, "..", other.draft), other.dir);
  await lead.call({ op: "plan", draft: other.draft });
  await reviewer.all();
  assert.equal((await w.reads()).landing, undefined, "reviewed, and not marked");
  assert.match((await w.done()).said, /Reviewed: everything matches what you agreed\./);
  assert.ok((await w.reads()).landing);
});

test("a draft moved out of its folder, marked and put back is not covered, nor is a copy of one that is; marks given with a setting off, and older ones, stand", async () => {
  const w = rig(), setting = join(scratchAgentDir, "end-review.json");
  await w.lead.call({ op: "plan" });
  await moved(w, async () => assert.equal((await w.done()).status, 200, "nothing there to review"));
  assert.match((await w.reads()).notReady!, new RegExp(`doesn't cover the draft ${w.shop.draft}`));
  await w.reviewer.all();
  await w.done();
  assert.ok((await w.reads()).landing);
  const copy = `${w.shop.draft}-copy`;
  cpSync(w.shop.dir, join(w.shop.dir, "..", copy), { recursive: true });
  assert.match((await w.reads()).notReady!, new RegExp(`doesn't cover the draft ${copy}`));
  // End review off: nothing is asked of what is there, and a mark given so is never judged by it.
  writeFileSync(setting, JSON.stringify({ version: 1, on: false }));
  try { assert.ok((await w.reads()).landing, "off"); await w.done(); } finally { rmSync(setting); }
  assert.deepEqual([!!(await w.reads()).landing, w.kept()!.covers], [true, undefined], "on again");
  const spec = rig(["total"], { spec: false });
  await spec.done();
  writeFileSync(spec.path, readFileSync(spec.path, "utf8").replace('"minorModes":[]', '"minorModes":["spec"]'));
  assert.ok((await spec.reads()).landing, "Spec off when it was given");
  const old = rig();
  old.store.setMark(old.id, old.tree, { branch: "feat/x", commit: HEAD, at: 1 });
  assert.ok((await old.reads()).landing, "a mark from before this was kept");
});

test("a mark over a draft whose folder was renamed or copied ends when that folder's promises change, and for no other reason", async () => {
  const at = (w: ReturnType<typeof rig>, name: string) => join(w.shop.dir, "..", name);
  const named = (dir: string, name: string) => { const f = join(dir, "draft.json"); writeFileSync(f, JSON.stringify({ ...JSON.parse(readFileSync(f, "utf8")) as object, name })); };
  const rewords = (dir: string) => { const f = join(dir, "spec/claims/shop/total.md"); writeFileSync(f, readFileSync(f, "utf8").replace("in words and numbers", "in words only")); };
  const renamed = rig(), to = `${renamed.shop.draft}-b`;
  await renamed.reviewed();
  renameSync(renamed.shop.dir, at(renamed, to));
  named(at(renamed, to), to);
  await renamed.done();
  assert.deepEqual([!!(await renamed.reads()).landing, renamed.kept()!.covers!.map((c) => c.draft)], [true, [to]]);
  rewords(at(renamed, to));
  assert.equal((await renamed.reads()).landing, undefined, "renamed, marked, reworded");
  assert.equal(renamed.kept(), undefined);
  // Both folders of one work under one mark: a change in either ends it, and one of them going doesn't.
  for (const which of ["copy", "first", "gone"] as const) {
    const w = rig(), copy = `${w.shop.draft}-copy`;
    await w.reviewed();
    cpSync(w.shop.dir, at(w, copy), { recursive: true });
    named(at(w, copy), copy);
    await w.done();
    assert.deepEqual([!!(await w.reads()).landing, w.kept()!.covers!.length], [true, 2], which);
    if (which === "gone") rmSync(w.shop.dir, { recursive: true }); else rewords(which === "copy" ? at(w, copy) : w.shop.dir);
    assert.equal(!!(await w.reads()).landing, which === "gone", which);
  }
});

test("whether a merge into another branch may make its drafts official: not while their review is owed or can't be told; nothing is kept", async () => {
  const w = rig(), may = async (o: ReturnType<typeof rig> = w) => { const a = await r.mayBeOfficial({ id: o.id, path: o.path } as SessionSummary, { path: o.tree, branch: "feat/x" }); return a.body.ok ? a.body.state : `${a.status} ${a.body.error}`; };
  assert.match(await may(), /^409 this would make feat\/x's spec drafts official in another branch before they were reviewed\. Nothing is on record .* withoutDocs true\.$/);
  await w.lead.call({ op: "plan" });
  assert.match(await may(), new RegExp(`The review isn't complete: ${TOTAL}: no review yet`));
  await w.reviewer.all();
  assert.equal(await may(), "official");
  assert.deepEqual([w.lines("mark").length, w.kept()], [0, undefined]);
  rmSync(join(w.shop.dir, "draft.json"));
  assert.match(await may(), /has lost its draft\.json/);
  const off = rig(["total"], { spec: false });
  assert.equal(await may(off), "official", "Spec off");
  assert.equal((await r.mayBeOfficial(undefined, { path: w.tree, branch: "feat/x" })).status, 403);
});

test("what is there and isn't what it should be is refused by its name, never taken as absent", async () => {
  const draft = (w: ReturnType<typeof rig>) => `.sova/spec/drafts/${w.shop.draft}`;
  for (const reviewed of [true, false]) {
    const w = rig(), first = join(w.shop.dir, "first-wording"), list = join(w.shop.dir, "agreed.md"), whole = readFileSync(list, "utf8"), refused = async (words: string) => assert.deepEqual(await w.done(), { status: 409, said: `${words}. Nothing was marked.` });
    if (reviewed) await w.reviewed();
    renameSync(first, `${first}-was`);
    writeFileSync(first, "");
    await refused(`${draft(w)}/first-wording isn't a folder`);
    rmSync(first);
    renameSync(`${first}-was`, first);
    rmSync(list);
    mkdirSync(list);
    await refused(`${draft(w)}/agreed.md isn't a file`);
    rmSync(list, { recursive: true });
    // Whatever work its draft.json names, or none: what is kept beside a list says that there was one.
    const json = join(w.shop.dir, "draft.json"), had = JSON.parse(readFileSync(json, "utf8")) as { work: string };
    for (const { work } of [had, { work: undefined }, { work: "wk_other123" }]) {
      writeFileSync(json, JSON.stringify({ ...had, work }));
      await refused(`The draft ${w.shop.draft}: its agreed list is gone: put agreed.md back`);
    }
    for (const [i, said] of ["", "{", "[]"].entries()) { writeFileSync(json, said); if (i) writeFileSync(list, whole); assert.match((await w.done()).said, new RegExp(`^The draft ${w.shop.draft} .*draft\\.json.*Nothing was marked\\.$`)); }
    writeFileSync(json, JSON.stringify(had));
    writeFileSync(list, whole);
    assert.equal((await w.done()).status, reviewed ? 200 : 409);
  }
  const w = rig(), drafts = join(w.shop.dir, "..");
  rmSync(drafts, { recursive: true });
  writeFileSync(drafts, "");
  assert.match((await w.done()).said, /^Sova can't open \.sova\/spec\/drafts/);
});

test("work with an agreed list needs the review of its lines and the journey also when it changes no promise, or only what documents", async () => {
  for (const how of ["put back", "a note"] as const) {
    const w = rig();
    if (how === "put back") w.shop.says("total", w.shop.words.get("total")!.was);
    else {
      const rel = "claims/shop/total.json", json = join(w.shop.dir, "draft.json"), note = readFileSync(join(w.shop.dir, "base", rel), "utf8").replace('"behavior"', '"note"');
      for (const side of ["base", "spec"]) writeFileSync(join(w.shop.dir, side, rel), note);
      const d = JSON.parse(readFileSync(json, "utf8")) as { base: { files: Record<string, string> } };
      d.base.files[rel] = createHash("sha256").update(note).digest("hex");
      writeFileSync(json, JSON.stringify(d));
    }
    assert.match((await w.done()).said, /isn't divided/, how);
    await w.lead.call({ op: "plan" });
    assert.match((await w.done()).said, /A1: no review yet.*the journey as a whole: no review yet/, how);
    await w.reviewer.all();
    assert.equal((await w.done()).status, 200, how);
  }
});

test("a list nobody could go through line by line is refused, by the division and by the mark, and says which line", async () => {
  const at = '- A1. You said (bbbb2222): "the total is in numbers too".', said = (id: string, words: string) => `- ${id}. You said (bbbb2222): ${words}`;
  for (const [what, change, words] of [
    ["a number twice", (l: string) => `${l}${said("A1", '"in blue".')}\n`, /more than one A1/],
    ["a header and no lines", (l: string) => `${l.split("\n")[0]}\n`, /no numbered line/],
    ["a line in a quote", (l: string) => l.replace(at, `${said("A1", '"see')}\n${said("A2", 'this" too.')}`), /A2 reads as part of a quote/],
    ["a line gone", (l: string) => l.replace(`${said("A2", '"b".')}\n`, ""), /A2 was on the agreed list and isn't any more/],
  ] as const) {
    const w = rig(), list = join(w.shop.dir, "agreed.md"), whole = `${readFileSync(list, "utf8")}${what === "a line gone" ? `${said("A2", '"b".')}\n` : ""}`;
    assert.ok(whole.includes(at));
    writeFileSync(list, whole);
    await w.reviewed();
    writeFileSync(list, change(whole));
    for (let i = 0; i < 2; i++) {
      await assert.rejects(w.lead.call({ op: "plan" }), words, what);
      assert.match(await w.lead.call({ op: "status" }), words, what);
      const no = await w.done();
      assert.deepEqual([no.status, words.test(no.said)], [409, true], `${what}: ${no.said}`);
    }
    if (what === "a line gone") writeFileSync(list, `${change(whole)}- ~~${said("A2", '"b".').slice(2)}~~ (replaced by A1)\n`);
    else writeFileSync(list, whole);
    if (what === "a line gone") { await w.lead.call({ op: "plan" }); await w.lead.call({ op: "again" }); await w.reviewer.all(); }
    const yes = await w.done();
    assert.equal(yes.status, 200, `${what}, put right: ${yes.said}`);
  }
});
