// Jobs about what becomes of a difference: a fix that fails once, words that are out of date, which ask at once, and a card
// that changes between the tab's two readings.
import assert from "node:assert/strict";
import type { Route } from "playwright-core";
import { CHANGE, KEEP, Reviewed, reviewed, rv } from "./session-spec-review-work.test.helper";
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

const isWords = (r: Route) => /[?&](part|detail)=/.test(r.request().url());
/** What a page asks for, kept back until it is let go: nothing here waits on a clock. The tab takes its page (`view`) and the
 * words of an open part (`words`) in two readings; `news` is all that tells it of a change: the chat's insight and the session
 * feed. Kept back, a request hasn't reached the server yet; of `answers`, the server has given its answer to one for words, and
 * that is kept. */
class Kept {
  private held = { view: [] as (() => void)[], words: [] as (() => void)[], answers: [] as (() => void)[], news: [] as (() => void)[] };
  private back = new Set<keyof Kept["held"]>();
  private constructor(private readonly tab: Tab) {}
  static async on(tab: Tab): Promise<Kept> {
    const kept = new Kept(tab), { page } = tab;
    const answered = async (r: Route) => { const response = await r.fetch(); pass("answers", () => r.fulfill({ response }).catch(() => {})); };
    const pass = (what: keyof Kept["held"], go: () => unknown) => { if (kept.back.has(what)) kept.held[what].push(() => void go()); else void go(); };
    await page.route((u) => u.pathname === "/api/sessions/spec", (r) => pass(isWords(r) ? "words" : "view", () => (kept.back.has("answers") && isWords(r) ? answered(r) : r.fallback()).catch(() => {})));
    await page.route((u) => u.pathname === "/api/insights/session", (r) => pass("news", () => r.fallback().catch(() => {})));
    await page.routeWebSocket(/\/ws\/watch\?feed=sessions/, (ws) => { const server = ws.connectToServer(); server.onMessage((m) => pass("news", () => ws.send(m))); });
    await page.reload(); // the feed's socket was open already
    await page.locator(".entry").first().waitFor({ timeout: 40_000 });
    await tab.pane();
    return kept;
  }
  count(what: keyof Kept["held"]) { return this.held[what].length; }
  /** From now on the page hears of nothing, and asks for no view: whatever asks for one from here on is kept. */
  async quiet() {
    this.back.add("news");
    await until("the tab reads nothing", async () => (await this.tab.root.getAttribute("aria-busy")) === "false" && !(await this.tab.root.locator('[aria-busy="true"]').count()));
    this.back.add("view");
  }
  keep(what: keyof Kept["held"]) { this.back.add(what); }
  go(...what: (keyof Kept["held"])[]) { for (const w of what) { this.back.delete(w); for (const f of this.held[w].splice(0)) f(); } }
}

/** A chat whose two promises differ, with `n` of them on its card, and its tab, told of a change only when it is let. */
async function onTheCard(t: Target, name: string, [a, b]: [string, string], n: 1 | 2) {
  const work = new Reviewed(await chat(t), name, [a, b]);
  await work.listed3();
  await work.written();
  await work.builds();
  const rita = await work.worker("Rita", { review: true });
  await work.saved(2, () => rita.more([a, b].flatMap((x, i) => reviewed(x, { found: [{ line: `A${i + 1}`, what: `the ${x} is in numbers too` }] }))));
  const finds = [a, b].map((x) => work.found(x)[0]!);
  await work.rest(rita, ["journey"], { A1: { result: "differs", still: [finds[0]!] }, A2: { result: "differs", still: [finds[1]!] } });
  await rita.ends();
  const questions = [a, b].map((x, i) => ({ topic: `The ${x}`, promise: x, finding: finds[i]! }));
  await work.chat.say("Show me.", [work.asks(questions.slice(0, n)), says("It is on the card.")]);
  const tab = await Tab.open(t, work.chat.path), kept = await Kept.on(tab), section = tab.section("differences");
  /** What stands there now: each entry's topic and words with its state, as they are, with nothing opened or waited for. */
  const stands = () => section.locator("[data-difference]").evaluateAll((els) => els.map((el) => [".spec-difference-topic", ".spec-difference-state"].map((c) => el.querySelector<HTMLElement>(c)?.innerText.replace(/\s+/g, " ").trim().replace(/^q\d+ /, "") ?? "").join(": ")));
  const head = section.locator(".spec-fold").first(), folds = async () => { await head.click(); await until("it is folded", async () => (await section.locator("[data-difference]").count()) === 0); };
  return { work, tab, kept, section, stands, head, folds, questions };
}

/** The card changes between the tab's two readings: one card's question never stands beside another card's state. The tab reads
 * again by itself, and until that reading ends only a section's head may be newer than what is under it. */
export async function twoReadings(t: Target) {
  const { work, tab, kept, section, stands, head, folds, questions } = await onTheCard(t, "two-readings", ["fare", "gear"], 1);
  await work.shows(tab, "one of them on the card", { entries: { "The fare": "Not answered", "#2": "Found, not put to you yet" } });
  const had = await tab.meta("differences");

  // The reader has it folded, and opens it just as the card has changed: its words are of the new card, the page of the old one.
  await folds();
  await kept.quiet();
  await work.chat.say("Show me the gear too.", [work.addsQuestion(questions[1]!), says("The gear is on the card too.")]);
  assert.equal(kept.count("view"), 0, "nothing told the page of it");
  await head.click();
  await until("the tab reads again", async () => kept.count("view") > 0 || (await stands()).length > 0);
  assert.deepEqual(await stands(), [], "one card's question stands beside another's state");
  assert.equal(kept.count("view"), 1, "one reading of the page, asked for by the tab itself");
  assert.match(await text(section), /Reading…$/);
  assert.equal(await tab.meta("differences"), had, "the page is of the old card still");
  await tab.shot("64-between-two-readings");
  kept.go("view");
  await until("both are of the new card, and nothing was pressed", async () => (await stands()).join() === "The fare: Not answered,The gear: Not answered");
  kept.go("news");
  await work.shows(tab, "both on the card", { entries: { "The fare": "Not answered", "The gear": "Not answered" } });

  // The other way round: the page is of the new card, and the words under the head are still to come.
  const old = await stands();
  kept.keep("words");
  await work.chat.say("al_1: 1a.", [work.align(work.decide("q1", "accept")), says("I keep the fare.")]);
  await until("the head is of the new card", async () => /1 of 2 answered/.test(await tab.meta("differences")));
  await until("its words are asked for", () => kept.count("words") > 0);
  assert.deepEqual(await stands(), old, "the last pair stays until its words are there");
  await tab.shot("65-the-head-is-newer");
  kept.go("words");
  await work.shows(tab, "the answer and its state together", { entries: { "The fare": `Answered: ${KEEP} · waiting for your go-ahead`, "The gear": "Not answered" } });
  await tab.close();
}

/** The words late: the server answers with them before the card changes, and they arrive when the page is of the new card. They
 * never stand beside its states; the new words come by themselves. */
export async function lateWords(t: Target) {
  const { work, tab, kept, section, stands, head, folds } = await onTheCard(t, "late-words", ["route", "bell"], 2);
  await work.shows(tab, "both on the card", { entries: { "The route": "Not answered", "The bell": "Not answered" } });
  await folds();
  kept.keep("answers");
  await head.click();
  await until("the server has answered with the old words", () => kept.count("answers") > 0);
  kept.keep("words");
  await work.chat.say("al_1: 1a.", [work.align(work.decide("q1", "accept")), says("I keep the route.")]);
  await until("the page is of the new card", async () => /1 of 2 answered/.test(await tab.meta("differences")));
  assert.deepEqual([kept.count("answers"), kept.count("words"), await stands()], [1, 0, []], "the old words are still on their way, and no newer ones asked for");
  kept.go("answers");
  // The tab asks for the next words only once it has taken these.
  await until("the old words have arrived", () => kept.count("words") > 0);
  assert.deepEqual(await stands(), [], "words of the old card stand beside states of the new one");
  assert.match(await text(section), /Reading…$/);
  await tab.shot("66-old-words-arrived");
  kept.go("words");
  await work.shows(tab, "the new words with their states", { entries: { "The route": `Answered: ${KEEP} · waiting for your go-ahead`, "The bell": "Not answered" } });
  await tab.close();
}
