// Two jobs about what becomes of a difference: a fix that fails once, and words that are out of date, which ask at once.
import assert from "node:assert/strict";
import { CHANGE, Reviewed, reviewed, rv } from "./session-spec-review-work.test.helper";
import { LiveChat, says, Tab, type Target, text, until } from "./session-spec-run.test.helper";

const chat = (t: Target) => LiveChat.start(t, t.project, ["spec", "align"]);
const START = "A● P● B● C●";

/** A change that still differs after its new review is a second round of the same difference, and a new one beside it hides
 * nothing. */
export async function secondRound(t: Target, restart: () => Promise<void>) {
  const work = new Reviewed(await chat(t), "second-round", ["speed", "shade"], ["the speed is in numbers too", "the shade is in numbers too", "the speed has its unit"]);
  await work.listed3();
  await work.written();
  await work.builds();
  await work.recorded_("Ann", work.names.map((id) => ({ id, result: "met" as const })));
  const rita = await work.worker("Rita", { review: true });
  await work.saved(1, () => rita.more(reviewed("speed", { found: [{ line: "A1", what: "the speed is in numbers too" }] })));
  const [speed] = work.found("speed") as [string];
  await work.rest(rita, ["shade", "A3", "journey"], { A1: { result: "differs", still: [speed] } });
  await rita.ends();
  await work.chat.say("Say what was built.", [work.says_("speed", "built"), rv({ op: "again" }), says("It says what was built.")]);
  const sam = await work.worker("Sam", { review: true });
  await work.rest(sam, ["speed", "journey"], { speed: { still: [speed] } });
  await sam.ends();
  await work.chat.say("Show me.", [work.asks([{ topic: "The speed", promise: "speed", finding: speed }]), rv({ op: "write_open" }), ...work.notes(work.names), work.done(), says("1 of these differs from what you agreed. It is on the card.")]);
  const tab = await Tab.open(t, work.chat.path);
  await work.shows(tab, "marked", { dots: `${START} M● L○ (D○ F○)`, entries: { "The speed": "Not answered" }, block: "1 difference from what you agreed · optional", rows: { speed: "Matches · 1 difference open", shade: "Matches" } });

  // The only question answered: released without another word. The first fix fails.
  await work.chat.say("al_1: 1b.", [work.align(work.decide("q1", "change"), { op: "status", to: "implementing" }), says("I have it changed.")]);
  const cleo = await work.worker("Cleo", { sends: [() => work.align({ op: "fix", q: "q1", step: "sent", worker: work.last })] });
  await work.shows(tab, "being changed", { dots: `${START} M● (D● F○) L○`, entries: { "The speed": "Being changed · Cleo" }, block: null });
  await work.fixes(cleo, "speed", speed);
  await cleo.ends();
  await work.chat.say("Go on.", [work.says_("speed", "agreed"), rv({ op: "again" }), says("Someone else looks.")]);
  const tess = await work.worker("Tess", { review: true });
  await work.saved(1, () => tess.more(reviewed("speed", { still: [speed], found: [{ line: "A3", what: "the speed has its unit" }] })));
  const [, unit] = work.found("speed") as [string, string];
  await work.rest(tess, ["speed", "A1", "journey"], { A1: { result: "differs", still: [speed] } });
  await tess.ends();
  const STILL = "Reviewed again: it still differs · round 2";
  await work.shows(tab, "it still differs", { dots: `${START} M● (D○ F○) L○`, entries: { "The speed": STILL, "#2": "Found, not put to you yet" }, rows: { speed: "Differs · 2 differences open, the least far: Found, not put to you yet", shade: "Matches" } });
  await tab.shot("60-second-round");

  // Its own question is open again; the new difference gets one of its own, and is accepted. Round 2 stays open and counted.
  await work.chat.say("Show me again.", [work.says_("speed", "built"), work.align({ op: "reopen", q: "q1" }), work.addsQuestion({ topic: "The unit", promise: "speed", finding: unit }), says("One is back for a second round, and there is a new one.")]);
  await work.shows(tab, "both asked", { entries: { "The speed": STILL, "The unit": "Not answered" }, block: "2 differences from what you agreed · optional" });
  await work.chat.say("al_1: 2a. Go ahead with that one.", [work.align(work.decide("q2", "accept"), { op: "status", to: "implementing" }), () => work.recorded("q2"), says("The unit stays as it is.")]);
  await work.shows(tab, "the new one accepted", { dots: `${START} M● (D○ F○) L○`, entries: { "The speed": STILL, "The unit": "Accepted. On the promise's record." } });

  // The second fix. A review begun before it and sent after it is refused: it read other code than is there now.
  await work.chat.say("al_1: 1b.", [work.align(work.decide("q1", "change")), rv({ op: "again" }), says("Changed once more.")]);
  const vera = await work.worker("Vera", { review: true });
  const begun = work.of("begin").length, before = work.of("review").length;
  await vera.more(reviewed("speed", { settled: [speed] }).slice(0, 1));
  await until("Vera began", () => work.of("begin").length > begun);
  const dan = await work.worker("Dan", { sends: [() => work.align({ op: "fix", q: "q1", step: "sent", worker: work.last })] });
  await work.fixes(dan, "speed", speed);
  await dan.ends();
  await work.chat.say("And its words.", [work.says_("speed", "agreed"), rv({ op: "again" }), says("It says what we agreed.")]);
  const refused = (await t.model.state("Nothing was saved")).has;
  await vera.more(reviewed("speed", { settled: [speed] }).slice(1));
  await until("the late report is refused", async () => (await t.model.state("Nothing was saved")).has > refused);
  assert.equal(work.of("review").length, before, "a review begun before the fix was saved after it");
  await work.shows(tab, "fixed again, not reviewed", { entries: { "The speed": "Changed, not reviewed again yet", "The unit": "Accepted. On the promise's record." } });
  await work.rest(vera, ["speed", "A1", "journey"], { speed: { settled: [speed] } });
  await vera.ends();
  await work.chat.say("Done?", [rv({ op: "write_open" }), ...work.notes(["speed"]), work.done(), says("It is right now, and marked done.")]);
  await work.shows(tab, "right the second time", { dots: `${START} M● (D● F●) L○`, entries: { "The speed": "Changed and reviewed again", "The unit": "Accepted. On the promise's record." }, rows: { speed: "Matches", shade: "Matches" }, block: null });
  // Both rounds are there, each with its answer, who fixed it and what its review found.
  const entry = tab.section("differences").locator("[data-difference]").filter({ has: tab.page.locator(".spec-difference-topic", { hasText: /The speed$/ }) });
  if (!(await entry.locator("[data-round]").count())) await entry.locator("button").first().click();
  await until("both rounds", async () => (await entry.locator("[data-round]").count()) === 2);
  const [one, two] = [await text(entry.locator('[data-round="1"]')), await text(entry.locator('[data-round="2"]'))];
  for (const [round, who] of [[one, ["Cleo", "Tess"]], [two, ["Dan", "Vera"]]] as const) { assert.match(round, new RegExp(`Answered: ${CHANGE}`)); for (const w of who) assert.match(round, new RegExp(w), `round of ${who}`); }
  await tab.shot("61-both-rounds");
  await work.lands(tab);
  const landed = await work.shows(tab, "landed", { dots: `${START} M● (D● F●) L●`, chip: "Landed", left: null, rows: { speed: "Landed", shade: "Landed" } });
  await tab.close();
  await work.again(landed, restart);
}

/** Words that are out of date ask at once, unless that very difference is on the card; what was built otherwise waits for the mark. */
export async function stale(t: Target, restart: () => Promise<void>) {
  const work = new Reviewed(await chat(t), "stale", ["price", "heat"]), OLD = "The price is shown The promise's words are out of date.", HEAT = "The heat is shown What was built differs from A2 of your agreed list.";
  await work.listed3();
  await work.written();
  await work.builds();
  const rita = await work.worker("Rita", { review: true });
  await work.saved(1, () => rita.more(reviewed("price", { found: [{ kind: "stale", what: "the price is in words" }] })));
  const [first] = work.found("price") as [string];
  const tab = await Tab.open(t, work.chat.path);
  await work.shows(tab, "found while the work goes on, by one who has said no last word yet", { needs: [`${OLD} Reported by Rita`], rows: { price: "Differs · Decision needed", heat: "Needs checking" }, block: null });
  // Another one, of the same promise, found while its agreed line is reviewed.
  await work.chat.say("Show me the price.", [work.asks([{ topic: "The price", promise: "price", finding: first }]), says("The price's words are out of date. It is on the card.")]);
  await work.shows(tab, "on the card", { needs: [], rows: { price: "Differs · 1 difference open", heat: "Needs checking" } });
  await work.saved(1, () => rita.more(reviewed("A1", { found: [{ kind: "stale", about: "§app.boat/price", what: "the price has a currency" }] })));
  const [second] = work.found("A1") as [string];
  await work.shows(tab, "a second one on the same promise", { needs: [`${OLD} Reported by Rita`] });
  await tab.shot("62-out-of-date-asks");
  await work.rest(rita, ["heat", "A2", "journey"], { heat: { found: [{ line: "A2", what: "the heat is in numbers too" }] }, A2: { result: "unchecked", why: "The page didn't start." } });
  const [heat] = work.found("heat") as [string];
  await rita.ends();
  await work.shows(tab, "what was built otherwise asks nothing yet", { needs: [OLD] });
  await tab.lands(tab.need("The price is shown").getByRole("button"), /That is all from me, Rita/);

  await work.chat.say("Ask me that one too.", [work.addsQuestion({ topic: "Its currency", promise: "price", finding: second }), says("It is on the card.")]);
  await work.shows(tab, "both on the card", { needs: [], block: "2 differences · optional" });
  await work.chat.say("Forget the currency.", [work.align({ op: "drop_question", q: "q2", reason: "It is asked elsewhere" }), says("Dropped.")]);
  await work.shows(tab, "a dropped question asks at once, before the mark too", { needs: [`${OLD} The chat dropped the question about it.`], entries: { "The price": "Not answered", "Its currency": "Dropped: It is asked elsewhere", "#3": "Found, not put to you yet" } });
  await work.chat.say("Mark it.", [rv({ op: "write_open" }), ...work.notes(work.names), work.done(), says("Marked done.")]);
  await work.shows(tab, "marked: the heat asks from now on", { needs: [`${OLD} The chat dropped the question about it.`, HEAT], rows: { price: "Differs · Decision needed", heat: "Differs · Decision needed" } });
  await work.chat.say("Put both on the card.", [work.align({ op: "reopen", q: "q2" }), work.addsQuestion({ topic: "The heat", promise: "heat", finding: heat }), says("Both are on the card.")]);
  const quiet = await work.shows(tab, "all of it on the card", { needs: [], block: "3 differences · optional", sentence: "Reviewed. 3 differences are still open. 1 couldn't be checked.", entries: { "The price": "Not answered", "Its currency": "Not answered", "The heat": "Not answered" } });
  await tab.close();
  await work.again(quiet, restart);
}

/** Landed without a mark: what was built otherwise asks from the landing on. */
export async function landedUnmarked(t: Target) {
  const work = new Reviewed(await chat(t), "landed-unmarked", ["sound"]);
  await work.listed3();
  await work.written();
  await work.builds();
  const rita = await work.worker("Rita", { review: true });
  await work.saved(1, () => rita.more(reviewed("sound", { found: [{ line: "A1", what: "the sound is in numbers too" }] })));
  await work.rest(rita, ["A1", "journey"], { A1: { result: "differs", still: work.found("sound") } });
  await rita.ends();
  await work.chat.say("Note what you saw.", [rv({ op: "write_open" }), ...work.notes(["sound"]), says("Noted. I haven't marked it.")]);
  const tab = await Tab.open(t, work.chat.path);
  await work.shows(tab, "not marked", { dots: "A● P● B● C● M○ L○", needs: [], rows: { sound: "Differs · 1 difference open" } });
  await work.lands(tab);
  await work.shows(tab, "landed without a mark", { dots: "A● P● B● C● L●", needs: ["The sound is shown What was built differs from A1 of your agreed list."], rows: { sound: "Landed · Decision needed" } });
  await tab.shot("63-landed-unmarked");
  await tab.close();
}
