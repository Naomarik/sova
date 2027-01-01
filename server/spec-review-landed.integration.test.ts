// When a draft's work needs no review because it has landed: a landing on its work's record, or the default branch's own
// committed spec saying what the draft says. Never the draft's own receipt, nor the spec of the branch it is on. In real
// repositories, through the draft tool.
import { dropScratchAgentDir } from "./testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { scratchRoot } from "./test-scratch";
import { completeMark, prepareMark, recordLanded } from "./spec-work/index";
import { holds } from "./spec-work/held";
import { review } from "./spec-work/tool";
import { Hands, pid, Shop } from "./spec-work/work.test.helper";
import { draftNeed } from "./spec-review-needed";

const core = join(dirname(fileURLToPath(import.meta.url)), "../pi-config/extensions/spec/core");
const SPEC = [".sova/spec/claims", ".sova/spec/manifest.json"];
const shops: Shop[] = [];
after(() => { for (const s of shops) s.drop(); dropScratchAgentDir(); });
const gitAt = (cwd: string) => (...a: string[]) => execFileSync("git", ["-c", "user.name=f", "-c", "user.email=f@example.invalid", ...a], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
let n = 0;
/** A draft nobody reviewed yet, its code committed: on main, or in a worktree of its own. */
function work(tree = true) {
  const main = scratchRoot("review-landed-"), root = tree ? join(main, "trees/one") : main, id = `l${++n}`;
  const first = new Shop(["total", "tax"], { draft: "mine", root: main }), git = gitAt(main), at = gitAt(root);
  git("init", "-q", "-b", "main"); first.put(".gitignore", "/trees/\n.sova/spec/drafts/\n"); git("add", "src", ".gitignore", ...SPEC); git("commit", "-qm", "one");
  if (tree) { first.removes(); git("worktree", "add", "-q", root, "-b", "feat/one"); }
  const s = tree ? new Shop(["total", "tax"], { draft: "mine", root, work: `wk_${n}0000000` }) : first;
  shops.push(first);
  s.code("total", 2); at("add", "src"); at("commit", "-qm", "code");
  const tool = (...a: string[]) => JSON.parse(execFileSync("node", [join(core, "sova-spec-draft.mjs"), ...a, "--root", root, "--json", "--write"], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] })) as { exit: number };
  const reviewer = new Hands({ ...s.seat(`${id}-r`), chat: id }, review), lead = new Hands(s.chat(id), review);
  return {
    s, root, main, git, at, lead, reviewer, needs: () => draftNeed(root, "mine"),
    lands(of = ["total", "tax"]) {
      for (const p of of.map(pid)) assert.equal(tool("evidence", "mine", "--id", p, "--by", "chat", "--verification", "looked", "--note").exit, 0);
      assert.equal(tool("land", "--commit", "HEAD", "--by", "chat", "--verification", "looked").exit, 0);
    },
    refreshes: () => tool("refresh", "mine") as { exit: number; kept?: string[] },
    commits() { at("add", ...SPEC); at("commit", "-qm", "spec"); },
    mark: () => prepareMark({ root, branch: "feat/one", commit: at("rev-parse", "HEAD"), by: s.chat(id), drafts: ["mine"] }),
    recorded: () => recordLanded(s.work, { root, run: "r1", target: "main", commit: git("rev-parse", "HEAD"), pins: Object.fromEntries(holds(root, "mine")!.promises.map((p) => [p.id, p.pin!])), open: {} }),
  };
}

test("made official in its own branch by the draft tool, it still needs its review; merged into the default branch, it needs none", async () => {
  const w = work();
  w.lands();
  assert.equal(await w.needs(), true, "the spec isn't committed");
  w.commits();
  assert.equal(await w.needs(), true, "only this branch says so");
  const no = await w.mark();
  assert.match("refused" in no ? no.refused : "", /isn't divided yet: call plan\. This branch's own spec already has mine, but that is no landing and no review: have it reviewed, with spec_review's plan\.$/);
  w.git("merge", "-q", "--no-ff", "feat/one", "-m", "by hand");
  assert.equal(await w.needs(), false, "the default branch's own spec says it, with no record of the work");
  // A list of open differences changes nothing in that; a decision written since, or other words, do.
  w.s.record("total", { openFindings: ["find_00000000-0000-4000-8000-000000000001"] });
  assert.equal(await w.needs(), false);
  w.s.record("total", { decisions: [{ id: "dec_1" }] });
  assert.equal(await w.needs(), true);
  w.s.says("total", "The total is shown in blue.");
  assert.equal(await w.needs(), true);
});

test("on the default branch itself its committed spec counts, and not before it is committed", async () => {
  const w = work(false);
  w.lands();
  assert.equal(await w.needs(), true);
  w.commits();
  assert.equal(await w.needs(), false);
});

test("the default branch as last fetched, where only its host has it", async () => {
  const w = work();
  w.lands(); w.commits();
  w.at("update-ref", "refs/remotes/origin/main", "HEAD"); w.at("symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/main");
  assert.equal(await w.needs(), true, "main is here too, without it");
  w.git("checkout", "-q", "--detach"); w.git("branch", "-D", "main");
  assert.equal(await w.needs(), false);
});

test("reviewed, then made official in its own branch: it can be marked, and nothing is asked twice", async () => {
  const w = work();
  await w.lead.call({ op: "plan" });
  await w.reviewer.all();
  w.lands(); w.commits();
  assert.equal(await w.needs(), true);
  const got = await w.mark();
  assert.ok("id" in got, JSON.stringify(got));
  assert.equal(got.counts.all, true);
});

test("a receipt in draft.json shows no landing; nor does a promise where only a decision is new", async () => {
  const w = work(), file = join(w.s.dir, "draft.json");
  for (const p of ["total", "tax"]) w.s.says(p, w.s.words.get(p)!.was);
  writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, "utf8")) as object, promotions: [{}] }));
  assert.equal(await w.needs(), true, "its lines and the journey");
  w.s.record("total", { decisions: [{ id: "dec_1" }] });
  assert.equal(await w.needs(), true, "the default branch says nothing else of it, and nobody looked at the lines");
});

test("a landing on record counts whatever the default branch says since; a line agreed after it is owed, until a mark had it", async () => {
  const w = work();
  await w.lead.call({ op: "plan" });
  await w.reviewer.all();
  assert.equal(await w.needs(), true, "reviewed is not landed");
  await w.recorded();
  assert.equal(await w.needs(), false);
  w.s.list([...w.s.lines, "and the fee"]);
  assert.equal(await w.needs(), true);
  await w.lead.call({ op: "plan" });
  await w.reviewer.all();
  const got = await w.mark();
  assert.ok("id" in got, JSON.stringify(got));
  await completeMark(got.id);
  assert.equal(await w.needs(), false);
});

test("an accepted answer after the landing, its decision on the promise and its line on the agreed list: the line is owed, with the landing on record or merged by hand, marked before or never", async () => {
  for (const how of ["on record", "by hand", "by hand, never marked"] as const) {
    const w = work();
    await w.lead.call({ op: "plan" });
    await w.reviewer.all();
    if (how !== "by hand, never marked") {
      const first = await w.mark();
      assert.ok("id" in first, JSON.stringify(first));
      await completeMark(first.id);
    }
    w.lands(); w.commits();
    w.git("merge", "-q", "--no-ff", "feat/one", "-m", "landed");
    if (how === "on record") await w.recorded();
    assert.equal(await w.needs(), false, how);
    w.s.record("total", { decisions: [{ id: "dec_1" }] });
    assert.equal(await w.needs(), true, `${how}: the decision hasn't landed`);
    w.s.list([...w.s.lines, "the total may stay as it is"]);
    assert.equal(await w.needs(), true, how);
    assert.match(JSON.stringify(await w.mark()), /call plan again/, how);
    await w.lead.call({ op: "plan" });
    assert.deepEqual((await w.reviewer.all()).flat(), ["A3", "journey"], `${how}: and nothing else`);
    assert.ok("id" in await w.mark(), how);
  }
});

const changed = (w: ReturnType<typeof work>) => holds(w.root, "mine")!.promises.map((p) => p.id).sort();
test("made official in its own branch and then refreshed: the promises stay the draft's own change, so an unreviewed one is asked for, and a review there is still counts", async () => {
  const w = work(), both = [pid("tax"), pid("total")];
  w.lands(); w.commits();
  assert.deepEqual(w.refreshes().kept, both);
  assert.deepEqual(changed(w), both);
  const no = await w.mark();
  assert.match("refused" in no ? no.refused : "", /isn't divided yet/);
  await w.lead.call({ op: "plan", draft: "mine" });
  const still = await w.mark();
  assert.match("refused" in still ? still.refused : "", new RegExp(`${both[0]}: no review yet, ${both[1]}: no review yet`));
  await w.reviewer.all();
  assert.ok("id" in await w.mark());
  // Reviewed, and refreshed once more: nothing is asked twice, and nothing moves.
  const had = readFileSync(join(w.s.dir, "base/claims/shop/total.md"), "utf8");
  assert.deepEqual(w.refreshes().kept, both);
  assert.equal(readFileSync(join(w.s.dir, "base/claims/shop/total.md"), "utf8"), had);
  const got = await w.mark();
  assert.ok("id" in got, JSON.stringify(got));
  assert.equal(got.counts.matches, 2);
});

test("a catch-up merge in between keeps them too; once the default branch has them, refresh forgets them as before", async () => {
  const w = work(), both = [pid("tax"), pid("total")];
  w.lands(); w.commits();
  // Other work lands on the default branch, in a file of its own, and is merged in.
  w.git("checkout", "-q", "-b", "other"); mkdirSync(join(w.main, "src"), { recursive: true }); writeFileSync(join(w.main, "src/other.ts"), "1\n"); w.git("add", "src/other.ts"); w.git("commit", "-qm", "other"); w.git("checkout", "-q", "main"); w.git("merge", "-q", "other");
  w.at("merge", "-q", "--no-edit", "main");
  assert.deepEqual(w.refreshes().kept, both);
  assert.deepEqual(changed(w), both);
  w.git("merge", "-q", "--no-ff", "feat/one", "-m", "landed");
  assert.equal(await w.needs(), false, "the default branch says it now");
  assert.equal(w.refreshes().kept, undefined);
  assert.deepEqual(changed(w), []);
});

test("one promise landed and one official in this folder alone, in one draft: refreshed, the landed one rests with its review, and the other is the draft's own change and is asked for", async () => {
  const w = work();
  await w.lead.call({ op: "plan" });
  await w.reviewer.all();
  w.lands(); w.commits();
  w.git("merge", "-q", "feat/one"); await w.recorded();
  const file = join(w.s.dir, "spec/claims/shop/total.md");
  writeFileSync(file, readFileSync(file, "utf8").replace("in words and numbers", "in blue"));
  w.lands(["total"]); w.commits();
  assert.equal(await w.needs(), true, "before the refresh too");
  assert.deepEqual(w.refreshes().kept, [pid("total")]);
  assert.deepEqual(changed(w), [pid("total")]);
  assert.equal(await w.needs(), true);
  const no = await w.mark();
  assert.match("refused" in no ? no.refused : "", /^The review isn't complete: \u00a7shop\/total: its words changed since its review, the journey as a whole: [^.]*\. This branch's own spec already has mine/);
  await w.lead.call({ op: "again" });
  assert.deepEqual((await w.reviewer.all()).flat(), [pid("total"), "journey"], "the landed one is given to nobody");
  const got = await w.mark();
  assert.ok("id" in got, JSON.stringify(got));
  w.git("merge", "-q", "feat/one");
  assert.equal(await w.needs(), false, "the default branch says both now");
});

// The cases the rule was read against before it was built, each by its number there.
test("work that really landed is asked for nothing: by the queue, by the tool, merged by hand as a merge, squashed, or picked; refreshed since, where the landing is on record", async () => {
  const merges: Record<string, (w: ReturnType<typeof work>) => void> = {
    "2a merged": (w) => { w.git("merge", "-q", "--no-ff", "feat/one", "-m", "m"); },
    "2b squashed": (w) => { w.git("merge", "-q", "--squash", "feat/one"); w.git("commit", "-qm", "all in one"); },
    "2c picked": (w) => { w.git("cherry-pick", "main..feat/one"); },
  };
  for (const [how, merge] of Object.entries(merges)) {
    const w = work();
    w.lands(); w.commits();
    assert.equal(await w.needs(), true, `${how}: not yet`);
    merge(w);
    assert.equal(await w.needs(), false, how);
  }
  const queue = work();
  await queue.lead.call({ op: "plan" });
  await queue.recorded();
  assert.equal(await queue.needs(), false, "the queue's own receipt, its commit not in this folder yet");
  queue.lands(); queue.commits(); queue.git("merge", "-q", "feat/one"); await queue.recorded();
  queue.refreshes();
  assert.deepEqual([changed(queue), await queue.needs()], [[], false], "6: it changes nothing any more, and its landing is on record");
});

test("what is no landing of it: nothing of it on the default branch, other words there, an undone one, a landing of another version, a list of open differences alone", async () => {
  const bare = work();
  bare.git("merge", "-q", "feat/one");
  assert.equal(await bare.needs(), true, "2d: its code is there, its promises aren't official anywhere");
  const other = work();
  await other.lead.call({ op: "plan" });
  other.lands(); other.commits();
  other.git("merge", "-q", "feat/one");
  writeFileSync(join(other.main, ".sova/spec/claims/shop/total.md"), "# \u00a7shop/total \u2014 total\n\nOther work says this.\n");
  other.git("commit", "-qam", "other work rewords it");
  assert.equal(await other.needs(), true, "B3: by hand, and reworded there since");
  await other.recorded();
  assert.equal(await other.needs(), false, "B3: a landing on record covers it");
  other.s.says("total", "The total is shown in blue.");
  assert.equal(await other.needs(), true, "B2: reworded after it");
  const undone = work();
  undone.lands(); undone.commits(); undone.git("merge", "-q", "feat/one");
  assert.equal(await undone.needs(), false);
  undone.git("reset", "-q", "--hard", "HEAD~2");
  assert.equal(await undone.needs(), true, "5a");
  const lists = work(), t = lists.s.words.get("total")!, x = lists.s.words.get("tax")!;
  for (const w of [t, x]) Object.assign(w, { now: w.was });
  lists.s.record("total", { openFindings: ["find_00000000-0000-4000-8000-000000000001"] });
  assert.equal(await lists.needs(), true, "4: its list alone, which says nothing of a landing");
});
