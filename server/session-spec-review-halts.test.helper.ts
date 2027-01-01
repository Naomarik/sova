// Jobs about a review that can't go its usual way: no reviewer can be started, the team's coordinator is gone, and a
// project no merge queue serves.
import assert from "node:assert/strict";
import { dirname, join } from "node:path";
import type { Step } from "./session-spec-model.test.helper";
import { label, OFFICIAL } from "./session-spec-review-jobs.test.helper";
import { Team } from "./session-spec-review-large.test.helper";
import { Reviewed, reviewed, rv } from "./session-spec-review-work.test.helper";
import { agreedOf, call, git, harbor, LiveChat, pid, plain, says, Tab, type Target, text, until } from "./session-spec-run.test.helper";

/** What a whole review that found nothing says. */
const ALL = "Reviewed: everything matches what you agreed.", START = "A● P● B● C●";

/** The one promise is put back, so only the agreed lines and the journey are left to review. At first no reviewer can be
 * started: nothing is on record and the mark is refused, until one can. */
export async function noReviewer(t: Target) {
  const work = new Reviewed(await LiveChat.start(t, t.project, ["spec", "align"]), "no-reviewer", ["depth"], ["the page is quicker", "its words stay"]), { chat } = work;
  await work.listed3();
  await work.written();
  await work.builds();
  await chat.say("Leave its words as they were.", [work.edit(agreedOf("depth"), plain("depth")), says("They are as they were.")]);
  const tab = await Tab.open(t, chat.path), OWED = { check: "None on record yet", bar: null };
  await work.shows(tab, "put back", OWED);
  await work.refusedMark(/review isn't complete/);
  chat.refusals.push(/disabled|not allowed|switched off/i);
  // A model this install has switched off.
  const spawn: Step = { call: "agent_ops", args: { op: "spawn", agents: [{ name: "Rita", prompt: "Review this work: call take.", cwd: work.tree, review: work.draft, model: "openai/gpt-5.2" }] } };
  await chat.say("Have it reviewed.", [rv({ op: "plan" }), spawn, says("It wasn't reviewed: no reviewer could be started.")]);
  assert.ok(chat.lines().filter((l) => l.message?.toolName === "agent_ops").at(-1)!.message!.isError, "a reviewer was started");
  assert.deepEqual([work.of("assign").length, work.of("review").length], [0, 0], "something was given out or reviewed");
  await work.shows(tab, "no reviewer", OWED);
  const refusal = await work.refusedMark(/A1/);
  assert.match(refusal, /A2/);
  assert.match(refusal, /journey/);
  assert.doesNotMatch(refusal, /§app\.boat|End review/, "a promise that was put back is asked for, or the switch is offered as a way round");
  await tab.shot("D0-no-reviewer");
  const sam = await work.worker("Sam", { review: true });
  await work.rest(sam, ["A1", "A2", "journey"], { journey: { result: "unchecked", why: "The page didn't start." } });
  await sam.ends();
  const UNCHECKED = "Reviewed. The whole journey couldn't be checked.";
  await work.shows(tab, "reviewed", { dots: `${START} M○ L○`, sentence: UNCHECKED });
  await chat.say("Mark it.", [rv({ op: "write_open" }), work.done(), says("Marked done.")]);
  await work.shows(tab, "marked", { dots: `${START} M● L○`, sentence: UNCHECKED, chip: "Ready to land" });
  await work.lands(tab);
  await work.shows(tab, "landed", { dots: `${START} M● L●`, chip: "Landed" });
  await tab.shot("D1-no-promise-landed");
  await tab.close();
}

/** The coordinator of a review team is stopped once its groups are settled and one is reviewed: one more reviewer, started by
 * the chat alone, does the rest, and nothing is reviewed twice. */
export async function leaderless(t: Target, restart: () => Promise<void>) {
  const names = "swell speed price heat light route fare hours guests gear sound shade".split(" "), chat = await LiveChat.start(t, t.project, ["spec", "align"]), work = new Team(chat, "leaderless", names, ["the swell is in numbers too"]);
  await work.listed3();
  await work.linked();
  await work.builds();
  await chat.say("Divide the review.", [rv({ op: "plan" }), says("Divided.")]);
  await chat.say("Have a team review it.", [work.team(["reviewer 1", "reviewer 2"]), says("A team is at it.")]);
  await work.coordinator(rv({ op: "settle" }));
  const one = await work.plays("leaderless-one", [rv({ op: "take" })]);
  await work.coordinator(work.brief("reviewer 1", one.tag));
  await until("the first has work", () => work.given().length === 1, 60_000);
  const mine = work.given()[0]!.subjects;
  await work.saved(mine.length, () => one.more(mine.flatMap((x) => reviewed(x))));
  await one.end("My group is done.");
  await chat.say("Stop the coordinator.", [{ call: "agent_ops", args: { op: "kill", ids: [work.member("coordinator")] } }, says("It is stopped.")]);
  const tab = await Tab.open(t, chat.path), all = names.length + 2, had = work.of("review").length;
  await work.shows(tab, "one group of two", { bar: `Review progress: ${had} of ${all} reviewed`, sentence: `${had} of ${all} reviewed.` });
  const check = await work.unfold(tab);
  assert.match(await text(check), /waiting for a reviewer/i);
  await work.refusedMark(/§app\.boat/);
  await tab.shot("D2-no-coordinator");
  const zoe = await work.worker("Zoe", { review: true }), left = [...names.map(pid).filter((x) => !mine.includes(x)), ...(mine.includes("A1") ? [] : ["A1"]), "journey"];
  await work.rest(zoe, left);
  await zoe.ends();
  assert.equal(work.of("review").length, all, "something was reviewed twice, or not at all");
  const last = await work.shows(tab, "the rest is done", { dots: "A● P● B● C● M○ L○", sentence: ALL, bar: null, rows: Object.fromEntries(names.map((n) => [n, "Matches"])) });
  await tab.close();
  await work.again(last, restart);
}

/** A project whose queue is switched off: a marked branch reads Done with no Land, and the chat merges it itself. */
export async function unserved(t: Target, restart: () => Promise<void>) {
  const home = harbor(join(dirname(t.project), "skiff")), here = { ...t, project: home };
  // Sova's own merge commits as whoever works there.
  for (const [k, v] of [["name", "Fixture"], ["email", "fixture@example.invalid"]]) git(home, "config", `user.${k}`, v!);
  await call(t, "POST", "/api/projects", { root: home, name: "Skiff", origin: "folder" });
  const work = new Reviewed(await LiveChat.start(here, home, ["spec", "align"]), "unserved", ["radio", "berth"]), { chat } = work;
  await work.listed3();
  const { projects } = await call<{ projects: { id: string; root: string }[] }>(t, "GET", "/api/projects"), tab = await Tab.open(here, chat.path);
  // Only the user's own page may turn a queue off.
  const off = await tab.page.evaluate(async (id) => {
    const r = await fetch(`/api/merge-queue/projects/${id}/switch`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ on: false }) });
    return `${r.status} ${await r.text()}`;
  }, projects.find((p) => p.root === home)!.id);
  assert.match(off, /^200 .*"on":false/);
  await work.written();
  await work.builds();
  const rita = await work.worker("Rita", { review: true });
  await work.saved(2, () => rita.more([...reviewed("radio"), ...reviewed("berth", { found: [{ line: "A2", what: "the berth is in numbers too" }] })]));
  const [berth] = work.found("berth") as [string];
  await work.rest(rita, ["A1", "A2", "journey"], { A2: { result: "differs", still: [berth] } });
  await rita.ends();
  await chat.say("Say what was built.", [work.says_("berth", "built"), rv({ op: "again" }), says("It does.")]);
  const sam = await work.worker("Sam", { review: true });
  await work.rest(sam, ["berth", "journey"], { berth: { still: [berth] } });
  await sam.ends();
  await chat.say("Show me.", [work.asks([{ topic: "The berth", promise: "berth", finding: berth }]), rv({ op: "write_open" }), ...work.notes(work.names), work.done(), says("1 differs. It is on the card.")]);
  await work.shows(tab, "marked", { dots: `${START} M● L○ (D○ F○)`, chip: "Done", block: "1 difference from what you agreed · optional", rows: { radio: "Matches", berth: "Matches · 1 difference open" } });
  await tab.shot("D3-unserved-marked");
  const before = git(home, "rev-parse", "master");
  await chat.say("Merge it.", [{ call: "worktree", args: { action: "merge", path: work.tree } }, says("Merged.")]);
  assert.notEqual(git(home, "rev-parse", "master"), before, "nothing was merged");
  // Its own landing made the drafts official on the branch; once that is on the default branch, they have landed.
  const merged = await work.shows(tab, "merged by the chat", { chip: "Landed", dots: `${START} M● L● (D○ F○)`, block: null, left: "1 not answered. You can still answer it.", rows: { radio: "Landed", berth: "Landed · Left open" }, entries: { "The berth": "Left open" },
    sentence: `${OFFICIAL} 1 difference from what you agreed is still open, and its promise says so.` });
  await tab.shot("D4-unserved-merged");
  await label(here, work, { berth: 1 });
  await tab.close();
  await work.again(merged, restart);
}
