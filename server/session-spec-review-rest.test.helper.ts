// The short jobs: the user's own words that read like the list's own structure, End review switched off with a difference on
// record, two drafts under one mark, work whose only differences were simple, and a turn the merge queue starts.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { label, OFFICIAL } from "./session-spec-review-jobs.test.helper";
import { Reviewed, reviewed, rv } from "./session-spec-review-work.test.helper";
import { agreedOf, call, LiveChat, pid, plain, says, Tab, type Target, text, until } from "./session-spec-run.test.helper";

const START = "A● P● B● C●", NOT = "Not answered", RECORDED = "Accepted. On the promise's record.";
const begin = async (t: Target, name: string, names: string[], agreed?: string[]) => {
  const work = new Reviewed(await LiveChat.start(t, t.project, ["spec", "align"]), name, names, agreed);
  await work.listed3();
  await work.written();
  await work.builds();
  return work;
};
const endReview = (t: Target, on: boolean) => call(t, "PUT", "/api/settings/end-review", { on });

/** Words of the user's that read like a header, a head, a number or an item: each line whole, with its number and its reply. */
export async function ownWords(t: Target) {
  const work = new Reviewed(await LiveChat.start(t, t.project, ["spec", "align"]), "own-words", ["depth"]), F = "```";
  work.list = () => `Replies are message ids in chat ${work.chat.id}.

- A1. You said (${work.replies.ask}): "hide message ids in chat titles".
- A2. You said (${work.replies.blue}): "three things
needs you to be quick
left to us by my aunt
- A2. is a size of paper
added 2027-01-01 by hand".
- ~~A3. You said (${work.replies.ask}): "a pipe of 5 inches".~~ (replaced by A4)
- A4. You said (${work.replies.blue}): a 6" pipe.

${F}
Replies are message ids in chat 0f0f0f0f-1111-7222-8333-444455556666.
Needs you: pick a colour
- A9. nobody said this
${F}

- A5. You said (${work.replies.ask}): "show the deck plan".

Left to us (${work.replies.blue}): the order of the page.

Needs you: which size of sign?
`;
  await work.listed3();
  const tab = await Tab.open(t, work.chat.path), list = await tab.unfold("agreed"), lines = list.locator("[data-line]");
  await until("the list is read", async () => (await lines.count()) === 5);
  const said = Object.fromEntries(await lines.evaluateAll((els) => els.map((e) => [e.getAttribute("data-line")!, (e as HTMLElement).innerText.replace(/\s+/g, " ").trim()])));
  assert.deepEqual(Object.keys(said), ["A1", "A2", "A3", "A4", "A5"]);
  assert.match(said.A1!, /"hide message ids in chat titles"/);
  assert.match(said.A2!, /"three things needs you to be quick left to us by my aunt (?:- )?A2\. is a size of paper added 2027-01-01 by hand"/);
  assert.match(said.A4!, /a 6" pipe\./);
  assert.equal(await tab.meta("agreed"), "4 lines · 1 replaced");
  for (const [id, on] of [["A1", /Boats need better rules/], ["A2", /Blue headings/], ["A4", /Blue headings/], ["A5", /Boats need better rules/]] as const) await tab.lands(list.locator(`[data-line="${id}"] button`), on);
  const items = (await tab.root.locator(".spec-needs li").allInnerTexts()).map((x) => x.replace(/\s+/g, " ").trim());
  assert.deepEqual(items, ["What you agreed has a line waiting for you which size of sign? Answer in Chat"], "what a quote or a code block says asks for nothing");
  await tab.shot("B0-own-words");
  // The review counts the lines that stand: nothing of a quote or the code block is one.
  await work.written();
  await work.builds();
  const rita = await work.worker("Rita", { review: true });
  await work.rest(rita, ["depth", "A1", "A2", "A4", "A5", "journey"]);
  await rita.ends();
  assert.deepEqual([...work.of("plan").at(-1)!.groups[0]!.lines].sort(), ["A1", "A2", "A4", "A5"]);
  await work.shows(tab, "all reviewed", { sentence: "Reviewed: everything matches what you agreed.", needs: ["What you agreed has a line waiting for you which size of sign?"] });
  await tab.close();
}

/** End review goes off with a difference on record: what is on record still shows, what nothing put to the user asks at once,
 * and the mark waits for nothing. */
export async function switchedOff(t: Target) {
  const work = await begin(t, "switched-off", ["route", "berth"]), tab = await Tab.open(t, work.chat.path);
  const rita = await work.worker("Rita", { review: true });
  await work.saved(1, () => rita.more(reviewed("route", { found: [{ line: "A1", what: "the route is in numbers too" }] })));
  const [route] = work.found("route") as [string], ASKS = "The route is shown What was built differs from A1 of your agreed list.";
  await work.shows(tab, "End review on", { rows: { route: "Differs · 1 difference open", berth: "Needs checking" }, needs: [], bar: "Review progress: 1 of 5 reviewed" });
  await rita.ends();
  try {
    await endReview(t, false);
    await tab.refresh();
    const off = await work.shows(tab, "End review off", { rows: { route: "Differs · Decision needed", berth: "Needs checking" }, needs: [ASKS], entries: { "#1": "Found, not put to you yet" } });
    assert.ok(off.check, "the End check that is on record is gone");
    await tab.shot("B1-switched-off");
    // Now a review of the chat's own speaks for a promise, and settles what it says it settles.
    await work.chat.say("Mend it.", [work.numbers("route"), rv({ op: "begin", id: pid("route"), draft: work.draft }), ...reviewed("route", { settled: [route] }).slice(1), rv({ op: "begin", id: pid("berth"), draft: work.draft }), ...reviewed("berth").slice(1), says("It is right now.")]);
    await work.shows(tab, "mended, and looked at by the chat", { rows: { route: "Matches", berth: "Matches" }, needs: [] });
    await work.chat.say("Mark it.", [rv({ op: "write_open" }), ...work.notes(work.names), work.done(), says("Marked done.")]);
    await work.shows(tab, "marked with no end check", { dots: "A● P● B● M● L○", chip: "Ready to land", rows: { route: "Matches", berth: "Matches" } });
    // On again, the mark that was given stays.
    await endReview(t, true);
    await tab.refresh();
    const on = await work.now(tab);
    t.log?.(`  switched on again after the mark: ${on.dots} · ${on.sentence} · ${on.chip} · ${JSON.stringify(on.rows)} · ${on.bar}`);
    assert.equal(on.chip, "Ready to land", "the switch took a mark back");
  } finally { await endReview(t, true); }
  await tab.close();
}

/** Two drafts with a list each in one worktree: one mark for both, refused while either lacks a review, and each its own steps. */
export async function twoDrafts(t: Target) {
  const one = await begin(t, "two-drafts", ["heat"]), two = new Reviewed(one.chat, "two-drafts", ["price"], ["the price is in numbers too"]);
  two.tree = one.tree;
  two.draft = "prices";
  two.replies = one.replies;
  await one.chat.say("And the prices.", [two.draftTool("new"), two.shellWrites({ "agreed.md": two.list() }), two.edit(plain("price"), agreedOf("price")), two.draftTool("first-wording"), two.code(["price"], "The price"), says("A draft of its own.")]);
  const of = (w: Reviewed) => ({ root: w.tree, draft: w.draft }), review = async (w: Reviewed, who: string) => {
    await one.chat.say("Divide it.", [rv({ op: "plan", ...of(w) }), says("Divided.")]);
    const s = await w.plays(`${w.draft}-${who}`, [rv({ op: "take" })]);
    await one.chat.say(`Have it reviewed by ${who}.`, [w.spawn(who, `Review this work: call take. ${s.tag}`, true), says(`${who} is at it, ${w.draft}.`)]);
    await w.rest(s, [w.names[0]!, "A1", "journey"]);
    await s.end(`That is all from me, ${who}.`);
  };
  await review(one, "Rita");
  const refused = await one.refusedMark(/prices/);
  assert.match(refused, /prices/, "the refusal names the draft that has no review");
  assert.doesNotMatch(refused, /§app\.boat\/heat/, "a promise that is reviewed is asked for");
  await review(two, "Sam");
  await one.chat.say("Mark it.", [rv({ op: "write_open", ...of(one) }), rv({ op: "write_open", ...of(two) }), ...one.notes(["heat"]), ...two.notes(["price"]), one.done(), says("Both are done.")]);
  const tab = await Tab.open(t, one.chat.path), pieces = tab.root.locator(".spec-steps:not([data-earlier])");
  await until("each draft has its steps", async () => (await pieces.count()) === 2);
  const lines = (await pieces.locator(".spec-steps-line").allInnerTexts()).map((x) => x.replace(/\s+/g, " ").replace(/\bat [0-9a-f]{7}\b/g, "at #").trim());
  assert.deepEqual(lines, ["Marked done · at #", "Marked done · at #"]);
  assert.deepEqual(await tab.root.locator("article[data-promise]").evaluateAll((els) => els.map((e) => e.getAttribute("data-promise")).sort()), [pid("heat"), pid("price")]);
  await tab.shot("B2-two-drafts");
  await tab.close();
}

/** Only a simple difference, mended before anybody was asked: no optional steps, no card, nothing to answer. The mark is taken
 * back and given again. */
export async function onlySimple(t: Target) {
  const work = await begin(t, "only-simple", ["clock", "bell"]), rita = await work.worker("Rita", { review: true });
  await work.saved(1, () => rita.more(reviewed("clock", { found: [{ line: "A1", what: "the clock is in numbers too" }] })));
  const [clock] = work.found("clock") as [string];
  await work.rest(rita, ["bell", "A1", "A2", "journey"], { A1: { result: "differs", still: [clock] } });
  await rita.ends();
  // The chat makes it itself: then it can't be the one who says that it is right.
  await work.chat.say("That one is simple.", [rv({ op: "sent", differences: [clock], to: "me" }), work.numbers("clock"), rv({ op: "result", results: [{ id: pid("clock"), result: "met", fixes: clock }] }), rv({ op: "again" }), says("Mended.")]);
  const tab = await Tab.open(t, work.chat.path), none = { block: null, needs: [] };
  work.chat.refusals.push(/was fixed by you: someone else has to say/);
  await work.chat.say("Look at it.", [rv({ op: "begin", id: pid("clock"), draft: work.draft }), ...reviewed("clock", { settled: [clock] }).slice(1), says("I can't be the one to say so.")]);
  assert.ok(work.chat.lines().filter((l) => l.message?.toolName === "spec_review").at(-1)!.message!.isError, "who mended it said that it is settled");
  await work.shows(tab, "mended by the chat", { ...none, entries: { "#1": "Changed, not reviewed again yet" }, dots: `${START} M○ L○` });
  const sam = await work.worker("Sam", { review: true });
  await work.rest(sam, ["clock", "A1", "journey"], { clock: { settled: [clock] } });
  await sam.ends();
  await work.chat.say("Mark it.", [rv({ op: "write_open" }), ...work.notes(work.names), work.done(), says("All met. Fixed back to what you agreed: the clock.")]);
  const marked = { ...none, dots: `${START} M● L○`, chip: "Ready to land", entries: { "#1": "Fixed before you were asked" }, sentence: "Reviewed. Nothing is left open." };
  await work.shows(tab, "marked", marked);
  assert.match(await text(tab.section("differences")), /1 fixed before you were asked/i);
  await work.chat.say("Wait, something is off.", [{ call: "worktree", args: { action: "undone", path: work.tree } }, says("I took the mark back.")]);
  await work.shows(tab, "the mark taken back", { ...marked, dots: `${START} M○ L○`, chip: "Not marked done" });
  await work.chat.say("No, it is fine.", [work.done(), says("Marked done again.")]);
  await work.shows(tab, "marked again", marked);
  await work.lands(tab);
  await work.shows(tab, "landed", { ...none, dots: `${START} M● L●`, sentence: OFFICIAL, chip: "Landed" });
  await label(t, work, {});
  await tab.close();
}

/** A difference an agreed line's review found about a promise this work doesn't change: kept on the area, and an accept of it
 * is settled by the answer alone, for that promise's record isn't this draft's to write. */
export async function aboutAnother(t: Target) {
  const work = await begin(t, "about-another", ["fare"], ["the fare is in numbers too", "the tide is in numbers too"]), rita = await work.worker("Rita", { review: true }), HEAD = "§app/boat";
  await work.rest(rita, ["fare", "A1", "A2", "journey"], { A2: { found: [{ line: "A2", about: pid("tide"), what: "the tide is in numbers too" }] } });
  await rita.ends();
  const [tide] = work.found("A2") as [string], found = work.of("review").flatMap((r) => r.found).find((f) => f.id === tide)!;
  assert.deepEqual([found.about, found.home], [pid("tide"), HEAD], "where it is kept");
  await work.chat.say("Show me.", [work.asks([{ topic: "The tide", promise: HEAD, finding: tide }]), rv({ op: "write_open" }), ...work.notes(["fare"]), work.draftTool("evidence", "--id", HEAD, "--by", "the chat", "--verification", "Read what is there.", "--note"), work.done(), says("1 differs. It is on the card.")]);
  const tab = await Tab.open(t, work.chat.path);
  await work.shows(tab, "asked", { entries: { "The tide": NOT }, rows: { fare: "Matches" }, sentence: "Reviewed. 1 difference from what you agreed is open." });
  await work.chat.say("al_1: 1a.", [work.align(work.decide("q1", "accept")), says("Noted.")]);
  await work.chat.say("Go ahead.", [work.align({ op: "status", to: "implementing" }), rv({ op: "write_open" }), says("It stays as it is.")]);
  await work.shows(tab, "accepted", { entries: { "The tide": RECORDED }, sentence: "Reviewed. Nothing is left open.", block: null });
  await work.lands(tab);
  await label(t, work, {}, ["tide", "fare", HEAD]);
  await tab.close();
}

/** End review switched while nobody types: a turn the merge queue starts is told of it like one the user starts. */
export async function queueTurn(t: Target) {
  const chat = await LiveChat.start(t, t.project, []), told = () => chat.text().split("\n").flatMap((l) => (/"customType":"mode-note"/.test(l) ? [...l.matchAll(/End review is now (on|off)/g)].map((m) => m[1]!) : []));
  await endReview(t, true);
  try {
    await chat.say("Hello.", [says("Hello to you.")]);
    await call(t, "POST", `/api/mode?path=${encodeURIComponent(chat.path)}`, { mode: "normal", minorModes: ["spec", "align"] });
    const work = new Reviewed(chat, "queue-turn", ["light"]);
    await work.listed3();
    await work.written();
    await work.builds();
    await endReview(t, false);
    await chat.say("Mark it.", [...work.notes(["light"]), work.done(), says("Marked done.")]);
    assert.deepEqual(told(), ["off"]);
    const tab = await Tab.open(t, chat.path);
    await work.shows(tab, "marked", { chip: "Ready to land" });
    await endReview(t, true);
    // Its note goes, so its draft no longer fits: the queue asks the chat to mend that, and that starts a turn.
    const file = join(work.dir, "draft.json"), had = chat.lines().length;
    writeFileSync(file, `${JSON.stringify({ ...JSON.parse(readFileSync(file, "utf8")), evidence: [] }, null, 2)}\n`);
    await until("the queue starts a turn", () => chat.lines().slice(had).some((l) => l.message?.role === "assistant"), 120_000);
    const started = chat.lines().slice(had).map((l) => JSON.stringify(l)).join("\n");
    assert.match(started, /merge.queue/i, "the turn wasn't the queue's");
    assert.deepEqual(told(), ["off", "on"], "a turn the queue started wasn't told that End review was switched");
    assert.ok((await t.model.state("End review is now on")).has > 0, "the model wasn't asked with it");
    await tab.close();
  } finally { await endReview(t, true); }
}
