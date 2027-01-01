// What becomes of the differences after a piece of work is marked done: accepted, changed or none left, before a landing, across
// it or after it, also from another branch once the first worktree is gone. Each journey is whole: the chat does what
// spec/AGREED.md says, workers build and review, the project's own queue lands, and the open tab is read at every step.
import assert from "node:assert/strict";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { CHANGE, KEEP, type Now, Reviewed, reviewed, rv } from "./session-spec-review-work.test.helper";
import { git, landing, LiveChat, says, Tab, type Target, text, until } from "./session-spec-run.test.helper";

export const START = "A● P● B● C●", LANDED = "Landed. The promises are official.", KEPT_WITH = " What you agreed is kept with this chat.";
const RECORDED = "Accepted. On the promise's record.", RIGHT = "Changed and reviewed again", NEWER = ", newer work since", ONCE = " 1 changed and reviewed again.";
/** What a journey leaves for a visit after the server was started again. */
export interface Left { work: Reviewed; last: Now; more?: (tab: Tab) => Promise<unknown> }
export const chat = (t: Target) => LiveChat.start(t, t.project, ["spec", "align"]);
const topic = (n: string) => `The ${n}`;

/** Up to the reply that shows the differences: every promise differs, says what was built, is on the card, and the branch is marked. */
export async function shown(t: Target, name: string, names: string[], Kind = Reviewed) {
  const work = new Kind(await chat(t), name, names);
  await work.listed3();
  await work.written();
  await work.builds();
  const finds = await work.allDiffer();
  await work.chat.say("Show me.", [work.asks(names.map((n, i) => ({ topic: topic(n), promise: n, finding: finds[i]! }))), rv({ op: "write_open" }), ...work.notes(names), work.done(), says(`${names.length} differ. They are on the card, and you may leave them.`)]);
  return { work, find: finds[0]!, tab: await Tab.open(t, work.chat.path) };
}
/** What the chat does with an accepted answer: the decision on the promise, a line on the list, the open list and its note. */
const accepts = (work: Reviewed, n: string) => [() => work.recorded("q1"), work.listed(`the ${n} stays in words only`), rv({ op: "write_open" }), ...work.notes([n])];
export const answered = (work: Reviewed, outcome: "accept" | "change") => work.align(work.decide("q1", outcome), { op: "status", to: "implementing" });
/** The chat acts by itself: its answered card has no Begin. */
async function noBegin(tab: Tab) {
  const card = tab.page.locator("#transcript article.align-doc").filter({ hasText: /places? where this work differs from what you agreed/ }).last();
  await card.scrollIntoViewIfNeeded();
  assert.match(await card.innerText(), /Decided/i);
  assert.equal(await card.getByRole("button", { name: "Begin" }).count(), 0, "a Begin on an answered card of differences");
}
/** Its worktree goes: what it says then, and once more after a restart. */
async function goes(work: Reviewed, tab: Tab, want: Partial<Now>): Promise<Left> {
  work.remove();
  const last = await work.shows(tab, "its worktree gone", { chip: "Landed · cleaned up", ...want });
  await tab.close();
  return { work, last };
}

/** Kept as it was built, before the landing: nothing is left to fix. */
export async function allAccepted(t: Target): Promise<Left> {
  const { work, tab } = await shown(t, "all-accepted", ["heat"]);
  await work.chat.say("al_1: 1a.", [answered(work, "accept"), ...accepts(work, "heat"), says("Kept as it is.")]);
  const all: Partial<Now> = { dots: `${START} M● (D●) L○`, entries: { "The heat": RECORDED }, rows: { heat: "Matches" }, block: null, left: null };
  await work.shows(tab, "accepted", { ...all, chip: "Ready to land", closed: "Marked done · at # · Differences: 1 answered" });
  await noBegin(tab);
  await work.lands(tab);
  const landed = { ...all, dots: `${START} M● (D●) L●`, rows: { heat: "Landed" } };
  await work.shows(tab, "accepted, then landed", { ...landed, sentence: LANDED, chip: "Landed" });
  return goes(work, tab, { ...landed, sentence: `${LANDED}${KEPT_WITH}` });
}

/** One simple difference, mended before there is any card: no optional step at all, and nothing ever asks for a decision. */
export async function noDifferences(t: Target): Promise<Left> {
  const work = new Reviewed(await chat(t), "no-differences", ["light"]);
  await work.listed3();
  await work.written();
  await work.builds();
  const rita = await work.worker("Rita", { review: true });
  await work.saved(1, () => rita.more(reviewed("light", { found: [{ line: "A1", what: "the light is in numbers too" }] })));
  const [light] = work.found("light") as [string];
  await work.rest(rita, ["journey"], { A1: { result: "differs", still: [light] } });
  await rita.ends();
  const tab = await Tab.open(t, work.chat.path);
  await work.shows(tab, "something simple is found", { dots: `${START} M○ L○`, rows: { light: "Differs · 1 difference open" }, block: null });
  const cleo = await work.worker("Cleo", { sends: [() => rv({ op: "sent", differences: [light], to: work.last })] });
  await work.fixes(cleo, "light", light);
  await cleo.ends();
  await work.chat.say("And now?", [rv({ op: "again" }), says("Someone else looks at the light.")]);
  const tess = await work.worker("Tess", { review: true });
  await work.rest(tess, ["light", "A1", "journey"], { light: { settled: [light] } });
  await tess.ends();
  await work.chat.say("Mark it.", [rv({ op: "write_open" }), ...work.notes(["light"]), work.done(), says("Fixed back to what you agreed: the light. All met.")]);
  const all: Partial<Now> = { block: null, left: null, entries: { "#1": "Fixed before you were asked" } };
  await work.shows(tab, "nothing differs", { ...all, dots: `${START} M● L○`, sentence: "Reviewed. Nothing is left open.", chip: "Ready to land", closed: "Marked done · at #", rows: { light: "Matches" } });
  await work.lands(tab);
  const landed = { ...all, dots: `${START} M● L●`, closed: "Landed · master at #", rows: { light: "Landed" } };
  await work.shows(tab, "nothing differs, landed", { ...landed, sentence: LANDED, chip: "Landed" });
  return goes(work, tab, { ...landed, sentence: `${LANDED}${KEPT_WITH}` });
}

/** A change, and the landing before it is done: it is finished afterwards, and lands on its own. */
export async function landedMeanwhile(t: Target): Promise<Left> {
  const { work, find, tab } = await shown(t, "landed-meanwhile", ["hours"]), after = `${START} M● L● (D● F○)`;
  await work.chat.say("al_1: 1b.", [answered(work, "change"), says("I have it changed.")]);
  await work.round({ n: "hours", find, by: "Cleo", reviewer: "Tess", needs: ["A1"], gives: () => work.align({ op: "fix", q: "q1", step: "sent", worker: work.last }), between: async () => {
    await work.shows(tab, "being changed", { dots: `${START} M● (D● F○) L○`, entries: { "The hours": "Being changed · Cleo" } });
    await work.lands(tab);
    await work.shows(tab, "landed while it is being changed", { dots: after, sentence: `${LANDED} 1 difference from what you agreed is still open, and its promise says so.`, closed: "Landed · master at # · Fixes: 1 being changed", block: null, left: null, chip: "Landed" });
  } });
  await work.chat.say("Mark it.", [rv({ op: "write_open" }), ...work.notes(["hours"]), work.done(), says("The hours are right, and marked done.")]);
  const done: Partial<Now> = { dots: `${START} M● L● (D● F●)`, entries: { "The hours": RIGHT } };
  await work.shows(tab, "finished after the landing", { ...done, chip: "Ready to land" });
  await work.lands(tab);
  await work.shows(tab, "landed on its own", { ...done, sentence: `${LANDED}${ONCE}`, chip: "Landed", rows: { hours: "Landed" } });
  return goes(work, tab, { ...done, sentence: `${LANDED}${KEPT_WITH}${ONCE}` });
}

/** A change made while the landing waits in line: no promise moves meanwhile, so what was approved lands. */
export async function fixedWhileQueued(t: Target): Promise<Left> {
  const { work, find, tab } = await shown(t, "while-queued", ["gear"]), before = git(t.project, "rev-parse", "master");
  const queue = async (verb: string) => assert.match(await tab.page.evaluate(async ({ verb, project }) => (await fetch(`/api/project-services/${verb}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ project }) })).text(), { verb, project: t.project }), /"ok":true/);
  await queue("merge.pause");
  await landing(tab.page, work.tree);
  await work.chat.say("al_1: 1b.", [answered(work, "change"), says("I have it changed. The landing goes on without it.")]);
  const cleo = await work.worker("Cleo", { sends: [() => work.align({ op: "fix", q: "q1", step: "sent", worker: work.last })] });
  await work.fixes(cleo, "gear", find);
  await cleo.ends();
  const waits: Partial<Now> = { entries: { "The gear": "Changed, not reviewed again yet" } };
  await work.shows(tab, "changed while it waits", { ...waits, dots: `${START} M● (D● F○) L○`, chip: "Queued" });
  await queue("merge.resume");
  await until("the queue landed what was approved", () => git(t.project, "rev-parse", "master") !== before, 90_000);
  assert.doesNotMatch(git(t.project, "show", "master:src/gear.ts"), /v = 3/, "the change landed unseen");
  const landed = await work.shows(tab, "what was approved landed", { ...waits, dots: `${START} M● L● (D● F○)` });
  assert.ok(landed.facts.marked!.endsWith(NEWER), landed.facts.marked);
  await work.chat.say("It landed.", [work.says_("gear", "agreed"), rv({ op: "again" }), says("It says what we agreed. Someone else looks at it.")]);
  const tess = await work.worker("Tess", { review: true });
  await work.rest(tess, ["gear", "A1", "journey"], { gear: { settled: [find] } });
  await tess.ends();
  await work.chat.say("Mark it.", [rv({ op: "write_open" }), ...work.notes(["gear"]), work.done(), says("Marked done.")]);
  await work.lands(tab);
  const done: Partial<Now> = { dots: `${START} M● L● (D● F●)`, entries: { "The gear": RIGHT }, rows: { gear: "Landed" } };
  await work.shows(tab, "the change landed", { ...done, sentence: `${LANDED}${ONCE}`, chip: "Landed" });
  return goes(work, tab, { ...done, sentence: `${LANDED}${KEPT_WITH}${ONCE}` });
}

/** Accepted after the landing: its record alone changes, which takes no new mark, and lands with Land. */
export async function acceptedAfter(t: Target): Promise<Left> {
  const { work, tab } = await shown(t, "accepted-after", ["sound"]);
  await work.lands(tab);
  await work.shows(tab, "landed, one left open", { dots: `${START} M● L● (D○ F○)`, closed: "Landed · master at # · Differences: 1 left open" });
  await work.chat.say("al_1: 1a.", [answered(work, "accept"), ...accepts(work, "sound"), says("It is on its promise, and you can press Land.")]);
  const done: Partial<Now> = { dots: `${START} M● L● (D●)`, entries: { "The sound": RECORDED }, block: null, left: null, closed: "Landed · master at # · Differences: 1 answered" };
  await work.shows(tab, "accepted after the landing", done);
  await work.lands(tab);
  await work.shows(tab, "its record landed", { ...done, sentence: LANDED, chip: "Landed", rows: { sound: "Landed" } });
  return goes(work, tab, { ...done, sentence: `${LANDED}${KEPT_WITH}` });
}

/** Work beside other work of the same chat: it reads its own branch's block alone. */
class Beside extends Reviewed {
  override now(tab: Tab) { return super.now(Object.create(tab, { root: { get: () => tab.root.locator(`[data-branch="${this.branch}"]`) } }) as Tab); }
}
/** Landed with one left open, and cleaned up. */
async function leftOpen(t: Target, name: string, n: string) {
  const { work, find, tab } = await shown(t, name, [n], Beside);
  await work.lands(tab);
  await work.shows(tab, "landed, one left open", { dots: `${START} M● L● (D○ F○)`, entries: { [topic(n)]: "Left open" }, rows: { [n]: "Landed · Left open" } });
  work.remove();
  await work.shows(tab, "its worktree gone", { dots: `${START} M● L● (D○ F○)`, left: "1 not answered. You can still answer it." });
  return { work, find, tab };
}
/** Later work of the same chat about that promise, with a branch, a folder and a draft of new names. */
async function followUp(first: Reviewed, name: string, n: string): Promise<Reviewed> {
  const next = new Beside(first.chat, name, [n]);
  next.draft = name;
  await next.start();
  await next.writeList();
  return next;
}

/** Accepted once the first folder is gone: the decision lands from another branch, and the first work tells of it. */
export async function acceptedElsewhere(t: Target): Promise<Left> {
  const { work, tab } = await leftOpen(t, "accepted-elsewhere", "knot");
  await work.chat.say("al_1: 1a.", [answered(work, "accept"), says("The first folder is gone, so this goes on a new branch.")]);
  const stays: Partial<Now> = { chip: "Landed · cleaned up", left: null };
  await work.shows(tab, "accepted, nothing written yet", { ...stays, dots: `${START} M● L● (D○ F○)`, entries: { "The knot": "Accepted, not on the promise yet" } });
  const next = await followUp(work, "knot-words", "knot");
  await next.chat.say("Go on.", [() => next.recorded("q1"), rv({ op: "write_open" }), ...next.notes(["knot"]), says("It is on its promise, and you can press Land.")]);
  await next.lands(tab);
  await work.shows(tab, "its record landed from there", { ...stays, dots: `${START} M● L● (D●)`, entries: { "The knot": RECORDED }, sentence: `${LANDED}${KEPT_WITH}` });
  next.remove();
  const last = await work.shows(tab, "the second worktree gone too", { ...stays, dots: `${START} M● L● (D●)`, entries: { "The knot": RECORDED } });
  await tab.close();
  return { work, last };
}

/** A change once the first folder is gone: built and reviewed on another branch. The first work says how it goes, the later one has a
 * block of its own and no optional step: the difference isn't its own. */
export async function changedElsewhere(t: Target): Promise<Left> {
  const { work, find, tab } = await leftOpen(t, "changed-elsewhere", "winch");
  await work.chat.say("al_1: 1b.", [answered(work, "change"), says("The first folder is gone, so this goes on a new branch.")]);
  const next = await followUp(work, "winch-numbers", "winch"), stays: Partial<Now> = { chip: "Landed · cleaned up", rows: { winch: "Landed · Being changed · Cleo" } };
  // After a landing the promise says first what was agreed: the difference is on it, and only so the later work knows it.
  await next.chat.say("Go on.", [next.says_("winch", "agreed"), next.draftTool("first-wording"), says("Its promise says what we agreed.")]);
  const cleo = await next.worker("Cleo", { sends: [() => work.align({ op: "fix", q: "q1", step: "sent", worker: next.last })] });
  await work.shows(tab, "being changed on another branch", { ...stays, dots: `${START} M● L● (D● F○)`, entries: { "The winch": "Being changed · Cleo" } });
  await next.shows(tab, "the follow-up's own block", { entries: {}, dots: "A● P● B○ C○ M○ L○" });
  await next.fixes(cleo, "winch", find);
  await cleo.ends();
  const tess = await next.worker("Tess", { review: true });
  await next.rest(tess, ["winch", "A1", "journey"], { winch: { settled: [find] } });
  await tess.ends();
  await next.chat.say("Mark it.", [rv({ op: "write_open" }), ...next.notes(["winch"]), next.done(), says("The winch is right, and marked done.")]);
  const done: Partial<Now> = { dots: `${START} M● L● (D● F●)`, left: null, entries: { "The winch": RIGHT }, rows: { winch: "Landed" }, sentence: `${LANDED}${KEPT_WITH}${ONCE}` };
  await work.shows(tab, "reviewed again there, and not landed", { ...done, entries: { "The winch": `${RIGHT}, not landed yet` } });
  await next.shows(tab, "the follow-up, marked done", { entries: {}, chip: "Ready to land", dots: `${START} M● L○`, sentence: "Reviewed: everything matches what you agreed." });
  await next.lands(tab);
  const over: Partial<Now> = { entries: {}, dots: `${START} M● L●`, rows: { winch: "Landed" } };
  await next.shows(tab, "the follow-up, landed", { ...over, chip: "Landed", sentence: LANDED });
  next.remove();
  const last = await work.shows(tab, "the second worktree gone too", done);
  await next.shows(tab, "the follow-up, gone too", { ...over, sentence: `${LANDED}${KEPT_WITH}` });
  await tab.close();
  return { work, last, more: (again) => next.shows(again, "the follow-up, opened again", over) };
}

/** Wording out of date, which asks at once, seen from three sides: where the reviewer's last words are it goes to them, in the
 * reviewer's own chat to the review itself, and in another chat on the same work, which has neither, it says who reported it. */
export async function reportedBy(t: Target, minor: string[], name: string, n: string) {
  const work = new Reviewed(await LiveChat.start(t, t.project, minor), name, [n]), ITEM = `The ${n} is shown The promise's words are out of date.`;
  await work.listed3();
  await work.written();
  await work.builds();
  const rita = await work.worker("Rita", { review: true });
  await work.saved(1, () => rita.more(reviewed(n, { found: [{ kind: "stale", what: `the ${n} is in words` }] })));
  await rita.ends();
  const own = await Tab.open(t, work.chat.path);
  await work.shows(own, "in the chat that had it reviewed", { needs: [ITEM] });
  await own.lands(own.need(ITEM.slice(0, 12)).getByRole("button"), /That is all from me, Rita/);
  await own.close();

  const two = await LiveChat.start(t, t.project, minor), list = `${work.dir}/agreed.md`;
  const asked = await two.say("Take it over, and make it bold.", [{ call: "worktree", args: { action: "attach", path: work.tree } }, says("I have it.")]);
  writeFileSync(list, readFileSync(list, "utf8").replace("\n\nLeft to us", `\n\nReplies are message ids in chat ${two.id}.\n\n- A2. You said (${asked}): it is bold.\n\nLeft to us`));
  const other = await Tab.open(t, two.path), item = other.need(ITEM.slice(0, 12));
  await until("another chat's item says who reported it", async () => (await text(item).catch(() => "")) === `${ITEM} Reported by Rita`).catch(async () => assert.equal(await text(other.root.locator(".spec-needs")), `${ITEM} Reported by Rita`));
  assert.equal(await item.getByRole("button").count(), 0, "a way to a place that isn't there");
  await other.shot(`84-reported-by-${name}`);
  await other.close();

  const dir = dirname(work.chat.path), file = readdirSync(dir).find((f) => f.endsWith(".jsonl") && join(dir, f) !== work.chat.path && readFileSync(join(dir, f), "utf8").includes("Review this work: call take."));
  assert.ok(file, "the reviewer's own chat");
  const hers = await Tab.open(t, join(dir, file));
  await until("the reviewer's own item", async () => (await hers.root.locator(".spec-needs li").count()) === 1);
  assert.doesNotMatch(await text(hers.root.locator(".spec-needs")), /Reported by/, "in its own tab it is the reporter");
  await hers.lands(hers.root.locator(".spec-needs").getByRole("button"), /spec.?review/i);
  await hers.close();
}
