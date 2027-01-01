// Jobs about what comes after the mark: alignment cards off from the first difference to the reopened chat, a landing with
// everything left open that is answered later, and a follow-up that takes the first work's folder and name.
import assert from "node:assert/strict";
import type { Step } from "./session-spec-model.test.helper";
import { KEPT, label, OFFICIAL, WAITING } from "./session-spec-review-jobs.test.helper";
import { CHANGE, KEEP, Reviewed, rv } from "./session-spec-review-work.test.helper";
import { git, LiveChat, pid, says, Tab, type Target, text, until } from "./session-spec-run.test.helper";

const START = "A● P● B● C●";
const NOT = "Not answered", RECORDED = "Accepted. On the promise's record.", RIGHT = "Changed and reviewed again", STILL = "Reviewed again: it still differs · round 2";
const begin = async (t: Target, name: string, names: string[], minor = ["spec", "align"], chat?: LiveChat) => {
  const work = new Reviewed(chat ?? (await LiveChat.start(t, t.project, minor)), name, names);
  await work.listed3();
  await work.written();
  await work.builds();
  return work;
};

/** No card: the differences are in the reply, answered by typing, and the tab says of each what it says with a card. */
export async function cardsOff(t: Target, restart: () => Promise<void>) {
  const work = await begin(t, "cards-off", ["hours", "delay", "radio"], ["spec"]), [hours, delay, radio] = (await work.allDiffer()) as [string, string, string];
  const tab = await Tab.open(t, work.chat.path), open = () => tab.optional.getByRole("button", { name: "Open the Reply" });
  const at = (h: string, d: string, r: string) => ({ "#1": h, "#2": d, "#3": r }), FOUND = "Found, not put to you yet";
  await work.shows(tab, "found, no reply yet", { block: null, entries: at(FOUND, FOUND, FOUND), dots: `${START} M○ L○` });
  assert.equal(await tab.root.getByRole("button", { name: "Open the Reply" }).count(), 0, "a way to a reply that isn't there");
  const REPLY = "Three places differ from what you agreed. 1. The hours: a keep, b change. 2. The delay: a keep, b change. 3. The radio: a keep, b change.";
  await work.chat.say("Show me.", [rv({ op: "shown", questions: [{ difference: hours }, { difference: delay }, { difference: radio }] }), rv({ op: "write_open" }), ...work.notes(work.names), work.done(), says(REPLY)]);
  await work.shows(tab, "in the reply", { dots: `${START} M● L○ (D○ F○)`, chip: "Ready to land", block: "3 differences from what you agreed · optional", entries: at(NOT, NOT, NOT) });
  assert.match(await text(tab.optional), /Answer in the chat, tell it to go ahead, or land as it is\./);
  await until("the way to the reply comes by itself", async () => (await open().count()) === 1).catch(async (e: Error) => {
    const tied = work.of("reply").length;
    await tab.refresh();
    throw new Error(`${e.message}: the record has ${tied} replies, and after Refresh there are ${await open().count()} buttons`);
  });
  await tab.lands(open(), /Three places differ from what you agreed/);
  await tab.shot("80-cards-off");

  // "1a, 2b, go ahead": both released. Then "3b", and no word to go ahead with it.
  const answers = (...a: [find: string, choice: "accept" | "change", released?: boolean][]): Step => rv({ op: "answer", answers: a.map(([difference, choice, released]) => ({ difference, choice, text: choice === "accept" ? KEEP : CHANGE, ...(released ? { released } : {}) })) });
  await work.chat.say("1a, 2b. Go ahead with those.", [answers([hours, "accept", true], [delay, "change", true]), says("I go ahead with those two.")]);
  await work.shows(tab, "two answered and released", { entries: at("Accepted, not on the promise yet", "To be changed", NOT) });
  await work.chat.say("3b.", [answers([radio, "change"]), () => decided(work, "hours"), says("Noted. The radio waits for your go-ahead.")]);
  const WAITS = `Answered: ${CHANGE} · waiting for your go-ahead`;
  await work.shows(tab, "the third isn't released", { entries: at(RECORDED, "To be changed", WAITS) });

  // Changed, and it still differs: the same one again, in the next reply. Then right.
  const sent = (find: string) => () => rv({ op: "sent", differences: [find], to: work.last });
  await work.round({ n: "delay", find: delay, by: "Cleo", reviewer: "Tess", gives: sent(delay), still: true, needs: ["A2"], says: { A2: { result: "differs", still: [delay] } }, between: () => work.shows(tab, "being changed", { entries: at(RECORDED, "Being changed · Cleo", WAITS) }) });
  await work.shows(tab, "it still differs", { entries: at(RECORDED, STILL, WAITS) });
  await work.chat.say("And?", [work.says_("delay", "built"), rv({ op: "shown", questions: [{ difference: delay }] }), rv({ op: "again" }), says("The delay still differs. Again: a keep, b change.")]);
  await work.chat.say("b, go ahead.", [answers([delay, "change", true]), says("Once more.")]);
  await work.round({ n: "delay", find: delay, by: "Dan", reviewer: "Vera", gives: sent(delay), needs: ["A2"] });
  await work.chat.say("Done?", [rv({ op: "write_open" }), ...work.notes(["hours", "delay"]), work.done(), says("Marked done again. The radio waits for you.")]);
  const END = at(RECORDED, RIGHT, WAITS);
  await work.shows(tab, "marked again", { chip: "Ready to land", entries: END, rows: { hours: "Matches", delay: "Matches", radio: `Matches · ${WAITING}` } });
  await work.lands(tab);
  await work.shows(tab, "landed", { chip: "Landed", block: null, entries: END, rows: { hours: "Landed", delay: "Landed", radio: `Landed · ${WAITING}` }, sentence: `${OFFICIAL} 1 difference from what you agreed is still open, and its promise says so. 1 changed and reviewed again.` });
  await label(t, work, { radio: 1 });
  work.remove();
  const last = await work.shows(tab, "its worktree gone", { chip: "Landed · cleaned up", entries: END, sentence: `${OFFICIAL}${KEPT} 1 difference from what you agreed is still open, and its promise says so. 1 changed and reviewed again.` });
  await tab.close();
  // The way to the reply that showed them stays, also in the chat opened again.
  await work.again(last, restart, async (again) => { await again.lands(again.root.getByRole("button", { name: "Open the Reply" }).first(), /still differs|Three places differ/); });
}
/** With no card, an accepted answer goes on its promise by the very command the tool gave with it. */
function decided(work: Reviewed, name: string): Step {
  const said = work.chat.lines().filter((l) => l.message?.toolName === "spec_review").flatMap((l) => (l.message!.content as { text?: string }[]).map((c) => c.text ?? "")).filter((x) => x.includes("--from-align")).at(-1) ?? "", json = /--from-align '(.+?)'(?:\s|$)/s.exec(said)?.[1];
  assert.ok(json && json.includes(pid(name)), `the answer gave no command to record the decision with: ${said.slice(0, 600)}`);
  return work.draftTool("decision", "--id", pid(name), "--from-align", json.replaceAll("'\\''", "'"));
}

/** Landed as it is; one is changed afterwards on the same branch. The project page says so until that lands. */
export async function landedThenChanged(t: Target, restart: () => Promise<void>) {
  const work = await begin(t, "landed-then-changed", ["light", "gear"]), [light, gear] = (await work.allDiffer()) as [string, string];
  await work.chat.say("Show me.", [work.asks([{ topic: "The light", promise: "light", finding: light }, { topic: "The gear", promise: "gear", finding: gear }]), rv({ op: "write_open" }), ...work.notes(work.names), work.done(), says("2 differ. They are on the card.")]);
  const tab = await Tab.open(t, work.chat.path);
  await work.shows(tab, "marked", { dots: `${START} M● L○ (D○ F○)`, block: "2 differences from what you agreed · optional" });
  await work.lands(tab);
  await work.shows(tab, "landed as it is", { dots: `${START} M● L● (D○ F○)`, block: null, left: "2 not answered. You can still answer them.", entries: { "The light": "Left open", "The gear": "Left open" }, rows: { light: "Landed · Left open", gear: "Landed · Left open" }, sentence: `${OFFICIAL} 2 differences from what you agreed are still open, and their promises say so.` });
  await label(t, work, { light: 1, gear: 1 });
  await tab.lands(tab.left.getByRole("button"), /2 places where this work differs/);

  await work.chat.say("al_1: 1b. Go ahead with that.", [work.align(work.decide("q1", "change"), { op: "status", to: "implementing" }), says("I have the light changed.")]);
  await work.round({ n: "light", find: light, by: "Cleo", reviewer: "Tess", landed: true, needs: ["A1"], gives: () => work.align({ op: "fix", q: "q1", step: "sent", worker: work.last }),
    between: () => work.shows(tab, "being changed after the landing", { dots: `${START} M● L● (D○ F○)`, entries: { "The light": "Being changed · Cleo", "The gear": "Left open" }, left: "1 not answered. You can still answer it." }) });
  await work.chat.say("Then mark it.", [rv({ op: "write_open" }), ...work.notes(["light"]), work.done(), says("The light is right, and marked done. You can land it.")]);
  await work.shows(tab, "changed, not landed again", { chip: "Ready to land", entries: { "The light": RIGHT, "The gear": "Left open" } });
  await label(t, work, { light: 1, gear: 1 });
  await work.lands(tab);
  const end = { dots: `${START} M● L● (D○ F○)`, entries: { "The light": RIGHT, "The gear": "Left open" }, rows: { light: "Landed", gear: "Landed · Left open" }, sentence: `${OFFICIAL} 1 difference from what you agreed is still open, and its promise says so. 1 changed and reviewed again.` };
  await work.shows(tab, "landed again", end);
  await label(t, work, { gear: 1 });
  await tab.shot("81-landed-then-changed");
  work.remove();
  const last = await work.shows(tab, "its worktree gone", { ...end, chip: "Landed · cleaned up", sentence: end.sentence.replace(OFFICIAL, OFFICIAL + KEPT) });
  await tab.close();
  await work.again(last, restart);
}

/** A follow-up with the same folder and name: the first work keeps its two optional steps and how each difference ended. */
export async function reusedName(t: Target, restart: () => Promise<void>) {
  const first = await begin(t, "reused", ["clock", "stove"]), [clock, stove] = (await first.allDiffer()) as [string, string];
  await first.chat.say("Show me.", [first.asks([{ topic: "The clock", promise: "clock", finding: clock }, { topic: "The stove", promise: "stove", finding: stove }]), rv({ op: "write_open" }), ...first.notes(first.names), first.done(), says("2 differ. They are on the card.")]);
  await first.chat.say("al_1: 1a, 2b.", [first.align(first.decide("q1", "accept"), first.decide("q2", "change"), { op: "status", to: "implementing" }), () => first.recorded("q1"), says("The clock stays; the stove is changed.")]);
  await first.round({ n: "stove", find: stove, by: "Cleo", reviewer: "Tess", needs: ["A2"], gives: () => first.align({ op: "fix", q: "q2", step: "sent", worker: first.last }) });
  await first.chat.say("Mark it.", [rv({ op: "write_open" }), ...first.notes(first.names), first.done(), says("Both are settled. Marked done.")]);
  const tab = await Tab.open(t, first.chat.path), settled = { "The clock": RECORDED, "The stove": RIGHT };
  await first.lands(tab);
  const was = await first.shows(tab, "the first work, landed", { dots: `${START} M● (D● F●) L●`, entries: settled });
  first.remove();
  git(first.root, "branch", "-D", first.branch);

  // The same name again, in the same chat: a draft of its own, so work of its own.
  const next = new Reviewed(first.chat, "reused", ["shade"]), LINE = "Earlier work · Landed · master at # · Fixes: 1 changed and reviewed again";
  await next.start();
  await next.writeList();
  await next.written();
  assert.notEqual(next.work, first.work, "a draft made anew has the first one's identity");
  const above = async (page: Tab, when: string) => {
    const [line, ...rest] = await first.earlier(page);
    assert.equal(rest.length, 0, `${when}: one line`);
    assert.deepEqual([line!.closed, line!.dots], [LINE, was.dots], when);
    for (const has of [/The clock/, /The stove/, new RegExp(RECORDED.replace(/[.']/g, ".")), new RegExp(RIGHT), /the clock is in numbers too/]) assert.match(line!.words, has, when);
    assert.doesNotMatch(line!.words, /\u00a7/, `${when}: each promise by its title`);
  };
  await next.shows(tab, "the follow-up has none of its own", { dots: "A● P● B○ C○ M○ L○", entries: {}, block: null, left: null, sentence: "1 promise written.", rows: { shade: "Needs checking" } });
  await above(tab, "beside a follow-up");
  await tab.shot("82-reused-name");
  // One of its own: its own two steps, and the line above as it was. A card of its own is no second card of the first work.
  await next.builds();
  const [shade] = (await next.allDiffer("Uma", "Walt")) as [string];
  await next.chat.say("Show me.", [next.asks([{ topic: "The shade", promise: "shade", finding: shade }]), rv({ op: "write_open" }), ...next.notes(["shade"]), next.done(), says("1 differs. It is on a card of its own.")]);
  const last = await next.shows(tab, "with a difference of its own", { dots: `${START} M● L○ (D○ F○)`, entries: { "The shade": NOT }, block: "1 difference from what you agreed · optional", chip: "Ready to land", rows: { shade: "Matches · 1 difference open" } });
  await above(tab, "beside a follow-up with one of its own");
  await tab.close();
  await next.again(last, restart, (page) => above(page, "opened again after a restart"));
}
