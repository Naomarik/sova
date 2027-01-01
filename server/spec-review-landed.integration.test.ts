// When a draft's work needs no review because it has landed: a landing on its work's record, or the default branch's own
// committed spec saying what the draft says. Never the draft's own receipt, nor the spec of the branch it is on. In real
// repositories, through the draft tool.
import { dropScratchAgentDir } from "./testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Standing } from "../shared/spec-ledger";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { scratchRoot } from "./test-scratch";
import { completeMark, prepareMark, recordLanded, saveSnapshot, standing } from "./spec-work/index";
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
/** A draft nobody reviewed yet, its code committed: on main, or in a worktree of its own. `develop`: the project says that it
 * lands onto develop, which the main checkout has, while main is its host's first branch and says of the total what the draft does. */
function work(tree = true, develop = false) {
  const main = scratchRoot("review-landed-"), root = tree ? join(main, "trees/one") : main, id = `l${++n}`;
  const first = new Shop(["total", "tax"], { draft: "mine", root: main }), git = gitAt(main), at = gitAt(root);
  git("init", "-q", "-b", "main"); first.put(".gitignore", "/trees/\n.sova/spec/drafts/\n"); git("add", "src", ".gitignore", ...SPEC); git("commit", "-qm", "one");
  if (develop) {
    first.put(".sova/project.json", JSON.stringify({ merge: { target: "develop" } })); git("add", ".sova/project.json"); git("commit", "-qm", "project"); git("branch", "develop");
    const claim = join(main, ".sova/spec/claims/shop/total.md");
    writeFileSync(claim, readFileSync(claim, "utf8").replace("is shown", "is shown in words and numbers")); git("commit", "-qam", "a hotfix on main");
    git("update-ref", "refs/remotes/origin/main", "main"); git("symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/main"); git("checkout", "-q", "develop");
  }
  if (tree) { first.removes(); git("worktree", "add", "-q", root, "-b", "feat/one"); }
  const s = tree ? new Shop(["total", "tax"], { draft: "mine", root, work: `wk_${n}0000000` }) : first;
  shops.push(first);
  s.code("total", 2); at("add", "src"); at("commit", "-qm", "code");
  const tool = (...a: string[]) => JSON.parse(execFileSync("node", [join(core, "sova-spec-draft.mjs"), ...a, "--root", root, "--json", "--write"], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] })) as { exit: number };
  const reviewer = new Hands({ ...s.seat(`${id}-r`), chat: id }, review), lead = new Hands(s.chat(id), review);
  return {
    s, root, main, git, at, lead, reviewer, chat: id, needs: () => draftNeed(root, "mine"),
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

test("other work on the same promise merged in after it was made official in its own branch: refreshed and written together, it is still asked for", async () => {
  const w = work(), OTHERS = "\nOther work says this too.\n", official = ".sova/spec/claims/shop/total.md", mine = join(w.s.dir, "spec/claims/shop/total.md");
  w.lands(); w.commits();
  writeFileSync(join(w.main, official), readFileSync(join(w.main, official), "utf8") + OTHERS); w.git("commit", "-qam", "other work");
  const both = readFileSync(join(w.root, official), "utf8") + OTHERS;
  try { w.at("merge", "-q", "--no-commit", "main"); } catch { /* a clash, written by hand */ }
  writeFileSync(join(w.root, official), both); w.at("add", official); w.at("commit", "-qm", "catch up");
  assert.throws(() => w.refreshes(), "the two are for the chat to write together");
  writeFileSync(mine, both);
  assert.deepEqual(changed(w), [pid("tax"), pid("total")]);
  await w.lead.call({ op: "plan", draft: "mine" });
  const no = await w.mark();
  assert.match("refused" in no ? no.refused : "", /\u00a7shop\/total: no review yet/);
  await w.reviewer.all();
  assert.ok("id" in await w.mark());
  w.git("merge", "-q", "feat/one");
  assert.equal(await w.needs(), false, "the default branch says it now");
});

test("a project that lands onto another branch than its host's first: that one is asked, by the gate, by refresh and for a landing alike, also with no queue loaded", async () => {
  const w = work(true, true), both = [pid("tax"), pid("total")];
  w.s.says("tax", w.s.words.get("tax")!.was);
  assert.equal(await w.needs(), true, "main says all of it, which is no landing here");
  w.s.says("tax", "The tax is shown in words and numbers.");
  w.lands(); w.commits();
  assert.deepEqual([w.refreshes().kept, changed(w)], [both, both], "develop lacks both");
  await w.lead.call({ op: "plan", draft: "mine" });
  const no = await w.mark();
  assert.match("refused" in no ? no.refused : "", new RegExp(`${both[0]}: no review yet, ${both[1]}: no review yet`));
  await w.reviewer.all();
  assert.ok("id" in await w.mark());
  // Really landed there: on record by the tool's receipt, asked for nothing, and forgotten by refresh, whatever main says.
  w.git("merge", "-q", "--no-ff", "feat/one", "-m", "landed");
  assert.equal(await w.needs(), false);
  await saveSnapshot(w.s.chat(w.chat), "turn-end");
  const now = await standing({ root: w.root, draft: "mine", work: w.s.work }, { needed: true }) as Standing;
  assert.deepEqual(now.landed.map((l) => [l.target, Object.keys(l.pins).sort()]), [["develop", both]]);
  assert.deepEqual([w.refreshes().kept, changed(w), await w.needs()], [undefined, [], false]);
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

/** Landed and refreshed, then the total reworded and made official here: the follow-up. `more`: what else it changes. */
async function goesOn(w: ReturnType<typeof work>, more: () => void) {
  w.lands(); w.commits();
  w.git("merge", "-q", "feat/one"); await w.recorded();
  const file = join(w.s.dir, "spec/claims/shop/total.md");
  writeFileSync(file, readFileSync(file, "utf8").replace("in words and numbers", "in blue"));
  more();
  w.at("add", "src"); w.at("commit", "-q", "--allow-empty", "-m", "more code");
  w.lands(["total"]); w.commits();
  assert.deepEqual(w.refreshes().kept, [pid("total")]);
}
const stands = async (w: ReturnType<typeof work>) => { const s = await standing({ root: w.root, draft: "mine", work: w.s.work }, { needed: true }); assert.ok(s && !("unreadable" in s) && "groups" in s); return s; };
test("follow-up work changes code that a landed promise was read with: the last part waits for what the done mark waits for, never for the landed one", async () => {
  const TAX = pid("tax"), TOTAL = pid("total");
  const ways: Record<string, { first?: (w: ReturnType<typeof work>) => Promise<unknown>; more?: (w: ReturnType<typeof work>) => void }> = {
    "its own code": { more: (w) => w.s.code("tax", 9) },
    "code of the other that its review had read": { first: async (w) => w.reviewer.report(await w.reviewer.begin(TAX, { files: ["src/total.ts"] })), more: (w) => w.s.code("total", 9) },
    "it couldn't be checked, and there is a new commit": { first: async (w) => w.reviewer.report(await w.reviewer.begin(TAX), { result: "unchecked", why: "no way to run it" }) },
  };
  for (const [how, { first, more }] of Object.entries(ways)) {
    const w = work();
    await w.lead.call({ op: "plan" });
    await w.reviewer.call({ op: "take" });
    await first?.(w);
    await w.reviewer.all();
    await goesOn(w, () => more?.(w));
    await w.lead.call({ op: "again" });
    const before = await stands(w);
    assert.deepEqual([before.missing.map((m) => m.subject), before.groups.map((g) => [g.reviewed, g.promises])], [[TOTAL, "journey"], [[0, 1]]], how);
    assert.deepEqual((await w.reviewer.all()).flat(), [TOTAL, "journey"], how);
    const s = await stands(w);
    assert.deepEqual([s.groups.map((g) => [g.reviewed, g.promises]), s.counts.done === s.counts.of], [[[1, 1]], true], how);
    assert.ok("id" in await w.mark(), how);
  }
});

test("the landed one reworded again by the follow-up is owed like any other, and the last part waits for it", async () => {
  const w = work(), TAX = pid("tax"), TOTAL = pid("total");
  await w.lead.call({ op: "plan" });
  await w.reviewer.all();
  await goesOn(w, () => w.s.code("tax", 9));
  const file = join(w.s.dir, "spec/claims/shop/tax.md");
  writeFileSync(file, readFileSync(file, "utf8").replace("in words and numbers", "in red"));
  await w.lead.call({ op: "again" });
  assert.deepEqual((await stands(w)).groups.map((g) => [g.reviewed, g.promises]), [[0, 2]]);
  const end = new Hands(w.s.seat("end", "last"), review);
  await assert.rejects(end.call({ op: "take" }), new RegExp(`Still missing: .*${TAX}.*`));
  assert.match(await w.reviewer.call({ op: "take" }), new RegExp(`- ${TAX}[^]*- ${TOTAL}`));
  await w.reviewer.reviews(TOTAL);
  await assert.rejects(end.call({ op: "take" }), new RegExp(`Still missing: ${TAX}\\.`));
  await w.reviewer.reviews(TAX);
  assert.deepEqual((await w.reviewer.all()).flat(), ["journey"]);
  assert.ok("id" in await w.mark());
});

test("a landed one that nobody had reviewed is given to nobody either", async () => {
  const w = work(), TOTAL = pid("total");
  await w.lead.call({ op: "plan" });
  await goesOn(w, () => {});
  assert.deepEqual((await w.reviewer.all()).flat(), [TOTAL, "A1", "A2", "journey"]);
  assert.ok("id" in await w.mark());
});

test("a reviewer who held the landed one when it landed goes on with the rest", async () => {
  const w = work(), TOTAL = pid("total");
  await w.lead.call({ op: "plan" });
  await w.reviewer.call({ op: "take" });
  await goesOn(w, () => {});
  assert.deepEqual((await w.reviewer.all()).flat(), [TOTAL, "A1", "A2", "journey"]);
  assert.ok("id" in await w.mark());
});

test("several groups, one of them landed: the team's last reviewer gets the last part once the follow-up's group is done", async () => {
  const w = work(), TAX = pid("tax"), TOTAL = pid("total");
  w.s.says("tax", `The tax is shown in words and numbers.${" So it is.".repeat(1500)}`); // too long for one group with the other
  await w.lead.call({ op: "plan" });
  await new Hands(w.s.seat("head", "coordinator"), review).call({ op: "settle" });
  const one = new Hands(w.s.seat("one", "reviewer"), review), end = new Hands(w.s.seat("end", "last"), review);
  await one.all(); await end.all();
  await goesOn(w, () => w.s.code("tax", 9));
  await w.lead.call({ op: "again" });
  await assert.rejects(end.call({ op: "take" }), new RegExp(`Still missing: ${TOTAL}\\.`));
  assert.deepEqual((await one.all()).flat(), [TOTAL]);
  assert.deepEqual((await stands(w)).groups.map((g) => [g.reviewed, g.promises]).sort(), [[0, 0], [1, 1]]);
  assert.deepEqual((await end.all()).flat(), ["journey"]);
  assert.ok("id" in await w.mark());
});

test("a follow-up's promise that depends on a landed one: its reviewer, and the last one where a link crosses groups, read the landed one's words too", async () => {
  const TAX = pid("tax"), TOTAL = pid("total");
  for (const groups of [1, 2]) {
    const w = work();
    w.s.record("total", { requires: [TAX] });
    if (groups > 1) w.s.says("tax", `The tax is shown in words and numbers.${" So it is.".repeat(1500)}`);
    await w.lead.call({ op: "plan" });
    if (groups > 1) await new Hands(w.s.seat("head", "coordinator"), review).call({ op: "settle" });
    const one = new Hands(w.s.seat("one", groups > 1 ? "reviewer" : "alone"), review), end = groups > 1 ? new Hands(w.s.seat("end", "last"), review) : one;
    await one.all(); await end.all();
    await goesOn(w, () => {});
    await w.lead.call({ op: "again" });
    const given = await one.call({ op: "take" });
    assert.match(given, new RegExp(`${TOTAL} depends on ${TAX}\n[^]*It has landed[^]*The tax is shown in words and numbers`), `${groups}`);
    await one.reviews(TOTAL);
    const last = await end.call({ op: "take" });
    assert.match(last, /- the journey as a whole/);
    if (groups > 1) assert.match(last, new RegExp(`${TOTAL} \\(matches\\) depends on ${TAX} \\(matches\\)\n[^]*It has landed[^]*The tax is shown in words and numbers`));
    await end.reviews("journey");
    assert.ok("id" in await w.mark(), `${groups}`);
  }
});

test("the done mark, status and the last part say the same of each: landed and resting, a follow-up, a landed promise whose code changed, a line agreed since the last mark, a promise still owed", async () => {
  const TAX = pid("tax"), TOTAL = pid("total"), A3 = "the total may stay as it is";
  type Work = ReturnType<typeof work>;
  const marks = async (w: Work) => { const got = await w.mark(); assert.ok("id" in got, JSON.stringify(got)); await completeMark(got.id); };
  const turnEnds = (w: Work) => saveSnapshot(w.lead.who, "turn-end", [{ root: w.root, draft: "mine", at: Date.now() }]);
  const lands = async (w: Work) => { w.lands(); w.commits(); w.git("merge", "-q", "feat/one"); await w.recorded(); };
  const cases: Record<string, [(w: Work) => Promise<unknown>, string[] | "nothing" | "divide"]> = {
    "landed and resting": [async (w) => { await marks(w); await lands(w); }, "nothing"],
    "landed and resting, its code changed by more work": [async (w) => { await marks(w); await lands(w); w.s.code("tax", 9); w.at("commit", "-qam", "more"); }, "nothing"],
    "the same once refreshed": [async (w) => { await marks(w); await lands(w); w.refreshes(); w.s.code("tax", 9); w.at("commit", "-qam", "more"); }, "nothing"],
    "a follow-up": [async (w) => { await marks(w); await goesOn(w, () => {}); }, [TOTAL, "journey"]],
    "a follow-up, and a landed promise's code changed": [async (w) => { await marks(w); await goesOn(w, () => w.s.code("tax", 9)); }, [TOTAL, "journey"]],
    "a line agreed since the mark, then landed": [async (w) => { await marks(w); w.s.list([...w.s.lines, A3]); await turnEnds(w); await lands(w); }, "divide"],
    "a line agreed after the landing": [async (w) => { await marks(w); await lands(w); w.s.list([...w.s.lines, A3]); await turnEnds(w); }, "divide"],
    "landed with no mark, a line agreed before it": [async (w) => { w.s.list([...w.s.lines, A3]); await turnEnds(w); await lands(w); }, "nothing"],
    "a promise still owed": [async (w) => { w.s.says("tax", "The tax is shown in red."); }, [TAX, "journey"]],
  };
  for (const [how, [make, want]] of Object.entries(cases)) {
    const w = work(), end = new Hands(w.s.seat("end", "last"), review);
    await w.lead.call({ op: "plan" });
    await w.reviewer.all();
    await make(w);
    const says = async () => (await w.lead.call({ op: "status" })).split("\n\n"), now = await says();
    assert.equal(await w.needs(), want !== "nothing", `${how}: whether the mark asks`);
    if (want === "nothing") { assert.match(now.at(-1)!, /^The done mark waits for no review of this work now\.$/, how); if (!how.startsWith("landed with no")) assert.ok(!now.some((l) => /^(No result yet|To review again)/.test(l)), `${how}: ${now.join("\n")}`); continue; }
    const no = await w.mark();
    assert.ok("refused" in no, how);
    const named = no.missing!.flatMap((m) => m.missing);
    for (const m of named) assert.ok(now.at(-1)!.includes(m.why), `${how}: status says "${m.why}"`);
    if (want === "divide") {
      assert.deepEqual(named.map((m) => m.subject), [undefined], how);
      await assert.rejects(end.call({ op: "take" }), /changed since it was divided/, how);
      await w.lead.call({ op: "again" });
      assert.deepEqual((await end.all()).flat(), ["A3", "journey"], `${how}: a line no promise carries is the last reviewer's own`);
    } else {
      assert.deepEqual(named.map((m) => m.subject), want, how);
      await assert.rejects(end.call({ op: "take" }), (e: Error) => e.message.includes(`Still missing: ${want.filter((s) => s !== "journey").join(", ")}.`), how);
      await w.lead.call({ op: "again" });
      assert.deepEqual((await w.reviewer.all()).flat(), want, how);
    }
    assert.match((await says()).at(-1)!, /^Every review the done mark needs is there/, how);
    assert.ok("id" in await w.mark(), how);
  }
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
