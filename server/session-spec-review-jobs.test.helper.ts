// The jobs of the end check as a review of each promise: each one piece of work, from the user's first message to the chat
// opened again after a restart, with what the open page has to say at every step.
import assert from "node:assert/strict";
import { full, KEEP, CHANGE, type Now, Reviewed, reviewed, rv } from "./session-spec-review-work.test.helper";
import { agreedOf, builtOf, call, LiveChat, says, Tab, type Target, until } from "./session-spec-run.test.helper";

/** On a row, which has no room for the answer itself. */
export const WAITING = "Answered, waiting for your go-ahead";
export const OFFICIAL = "Landed. The promises are official.", KEPT = " What you agreed is kept with this chat.";
const chat = (t: Target) => LiveChat.start(t, t.project, ["spec", "align"]);

/** Three promises, one builder, one reviewer, and nothing differs. */
export async function small(t: Target, restart: () => Promise<void>) {
  const work = new Reviewed(await chat(t), "small", ["chart", "berth", "meal"]), every = (s: string) => Object.fromEntries(work.names.map((n) => [n, s]));
  await work.listed3();
  const tab = await Tab.open(t, work.chat.path);
  await work.shows(tab, "the list alone, where no check is owed before the first wording is saved", { dots: "A● P○ B○ M○ L○", sentence: "What you agreed is written: 3 lines. No promise is written yet.", block: null });
  await work.written();
  await work.shows(tab, "the promises", { dots: "A● P● B○ C○ M○ L○", sentence: "3 promises written.", rows: every("Needs checking") });
  await work.builds();
  await work.recorded_("Ann", work.names.map((id) => ({ id, result: "met" as const })));
  await work.shows(tab, "built", { dots: "A● P● B● C○ M○ L○", sentence: "3 promises, 3 with a result.", results: every("Met (Ann)"), check: "None on record yet", bar: null });
  assert.match((await work.shows(tab, "built, its steps", {})).facts.promises!, /^3 promises · first wording saved$/);
  await tab.shot("50-small-built");
  await work.refusedMark(/review isn't complete: the review isn't divided yet/);

  const rita = await work.worker("Rita", { review: true });
  await work.saved(2, () => rita.more([...reviewed("chart"), ...reviewed("berth")]));
  const two = await work.shows(tab, "two reviewed", { sentence: "2 of 7 reviewed.", bar: "Review progress: 2 of 7 reviewed", rows: { chart: "Matches", berth: "Matches", meal: "Needs checking" } });
  assert.doesNotMatch(two.words, /Group 1/, "one reviewer has no groups");
  await work.saved(3, () => rita.more([...reviewed("meal"), ...reviewed("A1"), ...reviewed("A3")]));
  await work.refusedMark(/A2/);
  await work.saved(1, () => rita.more(reviewed("A2")));
  await work.refusedMark(/journey/i);
  await rita.more([rv({ op: "take" })]);
  await work.rest(rita, ["journey"], { journey: { tried: [{ how: "ran", what: "the page, from the dock to the meal" }] } });
  await rita.ends();
  await work.shows(tab, "all reviewed", { dots: "A● P● B● C● M○ L○", sentence: "Reviewed: everything matches what you agreed.", bar: null, block: null, rows: every("Matches"), check: "Reviewed · 3 promises match the code" });
  const [signed] = await work.signed(tab, "chart");
  for (const has of [/Rita/, /The reviewer/, /Matches/, /Read as it is now/, /Read the code: its code and its promise/]) assert.match(signed!, has);
  assert.doesNotMatch(signed!, /Doesn't count/);
  await tab.shot("51-small-signed-off");

  await work.chat.say("Mark it done.", [rv({ op: "write_open" }), ...work.notes(work.names), work.done(), says("Checked against what you agreed: all of it is met. Marked done.")]);
  await work.counted({ matches: 3, differs: 0, unchecked: 0, open: 0, all: true });
  await work.shows(tab, "marked", { dots: "A● P● B● C● M● L○", sentence: "Reviewed: everything matches what you agreed.", chip: "Ready to land", block: null, entries: {} });
  await work.lands(tab);
  await work.shows(tab, "landed", { dots: "A● P● B● C● M● L●", sentence: OFFICIAL, chip: "Landed", rows: every("Landed"), bar: null, left: null });
  await label(t, work, {});
  work.remove();
  const last = await work.shows(tab, "its worktree gone", { chip: "Landed · cleaned up", dots: "A● P● B● C● M● L●", sentence: OFFICIAL + KEPT, rows: every("Landed"), bar: null });
  assert.equal((await work.signed(tab, "chart")).length, 1, "who signed it off is still there");
  await tab.close();
  await work.again(last, restart);
}

/** One ask, built by the chat itself: its own review counts for nothing. */
export async function alone(t: Target, restart: () => Promise<void>) {
  const work = new Reviewed(await chat(t), "alone", ["knot"]);
  await work.listed3();
  await work.written();
  await work.builds();
  await work.chat.say("Look at it yourself.", [rv({ op: "plan" }), rv({ op: "result", results: [{ id: full("knot"), result: "met" }] }), rv({ op: "begin", id: full("knot"), draft: work.draft }), ...reviewed("knot").slice(1), says("I think it matches.")]);
  const tab = await Tab.open(t, work.chat.path);
  await work.shows(tab, "reviewed by the chat alone", { dots: "A● P● B● C○ M○ L○", rows: { knot: "Needs checking" }, bar: "Review progress: 0 of 3 reviewed" });
  const [own] = await work.signed(tab, "knot");
  for (const has of [/This chat itself/, /Matches/, /Doesn't count for the done mark\./]) assert.match(own!, has);
  await tab.shot("52-alone-own-review");
  // Divided, with its own review there: the mark still names the promise.
  await work.refusedMark(/§app\.boat\/knot: only a review that doesn't count/);
  const rita = await work.worker("Rita", { review: true });
  await work.rest(rita, ["knot", "A1", "journey"]);
  await rita.ends();
  await work.chat.say("Then mark it.", [rv({ op: "write_open" }), ...work.notes(["knot"]), work.done(), says("Checked, and all of it is met.")]);
  const last = await work.shows(tab, "marked", { dots: "A● P● B● C● M● L○", sentence: "Reviewed: everything matches what you agreed.", chip: "Ready to land", rows: { knot: "Matches" }, bar: null, block: null });
  assert.equal((await work.signed(tab, "knot")).length, 2);
  await tab.close();
  await work.again(last, restart);
}

/** The main one: two builders, four differences on the card, a go-ahead with two of them, a fix, a landing with two left. */
export async function several(t: Target, restart: () => Promise<void>) {
  const names = ["route", "gear", "fare", "guests", "bell", "horn"];
  const work = new Reviewed(await chat(t), "several", names, ["the route is in numbers too", "the gear is in numbers too", "the fare is in numbers too", "the guests are in numbers too", "the guests have their ages", "the bell is in numbers too", "the horn is in numbers too"]);
  // What the guests' promise says, as it goes: both agreed, then as built, then with the first of its two differences mended.
  const both = `${agreedOf("guests")} It shows their ages.`, neither = `${builtOf("guests")} It shows no ages.`, first = `${agreedOf("guests")} It shows no ages.`;
  await work.listed3();
  await work.chat.say("Write the promises and divide them.", [...names.map((n) => work.edit(`A trip's page shows its ${n} in words.`, n === "guests" ? both : agreedOf(n))), work.draftTool("first-wording"),
    work.division({ route: "Ann", gear: "Ann (the page), Ben (the list)", fare: "Ben", guests: "Ben", bell: "Ben", horn: "Ann" }), says("Written, and divided between Ann and Ben.")]);
  await work.builds();
  const tab = await Tab.open(t, work.chat.path);
  await work.shows(tab, "divided", { dots: "A● P● V● B○ C○ M○ L○", sentence: "6 promises written." });
  const ann = await work.builder("Ann"), ben = await work.builder("Ben");
  await ann.records([{ id: "route", result: "met" }, { id: "gear", result: "met", part: "the page" }]);
  await ben.records([{ id: "fare", result: "met" }, { id: "guests", result: "partly" }]);
  await work.shows(tab, "partly built", { dots: "A● P● V● B○ C○ M○ L○", sentence: "6 promises, 4 with a result.", results: { route: "Met (Ann)", gear: "Part met (Ann)", fare: "Met (Ben)", guests: "Met in part (Ben)" } });
  await tab.shot("53-several-partly-built");
  await ann.records([{ id: "gear", result: "met" }, { id: "horn", result: "met" }]);
  await ben.records([{ id: "guests", result: "met" }, { id: "bell", result: "met" }]);
  await work.shows(tab, "built", { dots: "A● P● V● B● C○ M○ L○", check: "None on record yet", bar: null });

  await ann.ends();
  await ben.ends();

  // The first round: four promises differ, one of them twice.
  const rita = await work.worker("Rita", { review: true });
  await work.saved(6, () => rita.more([...reviewed("route"), ...reviewed("gear"), ...reviewed("fare", { found: [{ line: "A3", what: "the fare is in numbers too" }] }),
    ...reviewed("guests", { found: [{ line: "A4", what: "the guests are in numbers too" }, { line: "A5", what: "the guests have their ages" }] }), ...reviewed("bell", { found: [{ line: "A6", what: "the bell is in numbers too" }] }), ...reviewed("horn", { found: [{ line: "A7", what: "the horn is in numbers too" }] })]));
  const [fare] = work.found("fare") as [string], [count, ages] = work.found("guests") as [string, string], [bell] = work.found("bell") as [string], [horn] = work.found("horn") as [string];
  await work.shows(tab, "six reviewed", { bar: "Review progress: 6 of 14 reviewed", rows: { route: "Matches", gear: "Matches", fare: "Differs · 1 difference open", guests: "Differs · 2 differences open, the least far: Found, not put to you yet", bell: "Differs · 1 difference open", horn: "Differs · 1 difference open" }, needs: [], block: null });
  await tab.shot("54-several-found");
  // An agreed line's review is shown the same difference and says it is still there: none is counted twice.
  await work.rest(rita, ["A1", "A7", "journey"], Object.fromEntries([["A3", fare], ["A4", count], ["A5", ages], ["A6", bell], ["A7", horn]].map(([a, f]) => [a!, { result: "differs" as const, still: [f!] }])));
  await rita.ends();
  await work.shows(tab, "the first round is over", { dots: "A● P● V● B● C● M○ L○", bar: null, sentence: "Reviewed. 5 differences from what you agreed are open." });

  // The simple one is mended before the user is asked; two promises are reworded to what was built; the fare already said so.
  const dora = await work.worker("Dora", { sends: [() => rv({ op: "sent", differences: [horn], to: work.last })] });
  await work.shows(tab, "the horn is being mended", { entries: { "#1": "Found, not put to you yet", "#2": "Found, not put to you yet", "#3": "Found, not put to you yet", "#4": "Found, not put to you yet", "#5": "Being changed · Dora" } });
  await work.fixes(dora, "horn", horn);
  await dora.ends();
  await work.chat.say("Say what was built.", [work.edit(both, neither), work.says_("bell", "built"), rv({ op: "again" }), says("Two promises say what was built now.")]);
  // The horn's agreed line too: its review named what was mended since.
  await work.shows(tab, "a fix and two rewordings", { bar: "Review progress: 9 of 14 reviewed", sentence: "9 of 14 reviewed. 5 to review again.", dots: "A● P● V● B● C● M○ L○", rows: { route: "Matches", gear: "Matches", fare: "Differs · 1 difference open", guests: "Words changed since its check · 2 differences open, the least far: Found, not put to you yet", bell: "Words changed since its check · 1 difference open", horn: "Code changed since its check · Changed, not reviewed again yet" } });
  const second = await work.worker("Sam", { review: true });
  await work.rest(second, ["guests", "bell", "horn", "A7", "journey"], { guests: { still: [count, ages] }, bell: { still: [bell] }, horn: { settled: [horn] } });
  await second.ends();
  await work.shows(tab, "the second round is over", { sentence: "Reviewed. 4 differences from what you agreed are open.", bar: null, rows: { route: "Matches", gear: "Matches", fare: "Differs · 1 difference open", guests: "Matches · 2 differences open, the least far: Found, not put to you yet", bell: "Matches · 1 difference open", horn: "Matches" }, needs: [], block: null });

  // The card, in the reply that marks the branch.
  await work.refusedMark(/list of open differences|open differences/i);
  const card = work.asks([{ topic: "The fare", promise: "fare", finding: fare }, { topic: "How many guests", promise: "guests", finding: count }, { topic: "Their ages", promise: "guests", finding: ages }, { topic: "The bell", promise: "bell", finding: bell }]);
  await work.chat.say("Show me.", [card, rv({ op: "write_open" }), ...work.notes(names), work.done(), says("4 of these differ from what you agreed. They are on the card. Fixed back to what you agreed: the horn.")]);
  await work.counted({ matches: 5, differs: 1, unchecked: 0, open: 4, settled: true });
  const FIXED = { "The fare": "Not answered", "How many guests": "Not answered", "Their ages": "Not answered", "The bell": "Not answered" };
  await work.shows(tab, "marked with the card open", { dots: "A● P● V● B● C● M● L○ (D○ F○)", chip: "Ready to land", block: "4 differences from what you agreed · optional", left: null, entries: { ...FIXED, "#5": "Fixed before you were asked" }, needs: [] });
  await tab.lands(tab.optional.getByRole("button"), /4 places where this work differs/);
  await tab.shot("55-several-marked");

  // Two answers and a go-ahead with those; then a third answer, and no word to go ahead with it.
  await work.chat.say("al_1: 1a, 2b. Go ahead with those.", [work.align(work.decide("q1", "accept"), work.decide("q2", "change"), { op: "status", to: "implementing" }), says("I go ahead with those two.")]);
  await work.chat.say("al_1: 4b.", [work.align(work.decide("q4", "change")), says("Noted. It waits for your go-ahead.")]);
  await work.shows(tab, "one of three answers isn't released", { dots: "A● P● V● B● C● M● L○ (D○ F○)", entries: { "The fare": "Accepted, not on the promise yet", "How many guests": "To be changed", "Their ages": "Not answered", "The bell": `Answered: ${CHANGE} · waiting for your go-ahead`, "#5": "Fixed before you were asked" } });
  await tab.shot("56-several-waiting");
  const cleo = await work.worker("Cleo", { sends: [() => work.align({ op: "fix", q: "q2", step: "sent", worker: work.last })] });
  await until("Cleo was asked, with the plan", async () => (await t.model.state(`How many guests: ${CHANGE}`)).has > 0);
  assert.equal((await t.model.state(`The bell: ${CHANGE}`)).has, 0, "an answer nobody released is handed over as decided");
  assert.ok((await t.model.state("Answered, waiting for the user's go-ahead")).has > 0, "it stands as waiting");
  await work.shows(tab, "being changed", { entries: { "The fare": "Accepted, not on the promise yet", "How many guests": "Being changed · Cleo", "Their ages": "Not answered", "The bell": `Answered: ${CHANGE} · waiting for your go-ahead`, "#5": "Fixed before you were asked" } });
  await work.fixes(cleo, "guests", count);
  // The mark no longer stands and a review is owed again: so the bar is back.
  const fixed = await work.shows(tab, "fixed", { chip: "Not marked done", bar: "Review progress: 11 of 14 reviewed", entries: { "The fare": "Accepted, not on the promise yet", "How many guests": "Changed, not reviewed again yet", "Their ages": "Not answered", "The bell": `Answered: ${CHANGE} · waiting for your go-ahead`, "#5": "Fixed before you were asked" } });
  assert.match(fixed.facts.marked!, /newer work since$/);
  // Who made it can't say that it is right.
  const reviews = work.of("review").length;
  await cleo.more(reviewed("guests", { settled: [count] }));
  await cleo.ends();
  assert.equal(work.of("review").length, reviews, "the fixer's word that its own fix is right was saved");

  // The promise first, then someone else looks. The fare's decision goes on its promise, and asks for no review and no mark.
  await work.chat.say("Go on.", [work.edit(neither, first), rv({ op: "again" }), says("The promise says what we agreed again. Someone else looks.")]);
  await work.shows(tab, "reworded to what was agreed", { rows: { route: "Matches", gear: "Matches", fare: "Differs · Accepted, not on the promise yet", guests: "Words changed since its check · 2 differences open, the least far: Not answered", bell: `Matches · ${WAITING}`, horn: "Matches" } });
  const third = await work.worker("Tess", { review: true });
  await work.rest(third, ["guests", "A4", "journey"], { guests: { settled: [count], still: [ages] } });
  await third.ends();
  await work.chat.say("And the fare?", [work.recorded("q1"), rv({ op: "write_open" }), ...work.notes(["fare", "guests"]), work.done(), says("The fare stays as it was built. Marked done again.")]);
  const END = { "The fare": "Accepted. On the promise's record.", "How many guests": "Changed and reviewed again", "#5": "Fixed before you were asked" };
  await work.shows(tab, "marked again", { chip: "Ready to land", sentence: "Reviewed. 2 differences from what you agreed are open. 1 changed and reviewed again.", entries: { ...END, "Their ages": "Not answered", "The bell": `Answered: ${CHANGE} · waiting for your go-ahead` },
    rows: { route: "Matches", gear: "Matches", fare: "Differs · settled since", guests: "Matches · 1 difference open", bell: `Matches · ${WAITING}`, horn: "Matches" } });
  await tab.shot("57-several-marked-again");

  // Landed with one unanswered and one never released.
  await work.lands(tab);
  const landed: Partial<Now> = { chip: "Landed", block: null, left: "1 not answered. You can still answer it.", entries: { ...END, "Their ages": "Left open", "The bell": `Answered: ${CHANGE} · waiting for your go-ahead` }, rows: { route: "Landed", gear: "Landed", fare: "Landed", guests: "Landed · Left open", bell: `Landed · ${WAITING}`, horn: "Landed" } };
  await work.shows(tab, "landed", { ...landed, sentence: `${OFFICIAL} 2 differences from what you agreed are still open, and their promises say so. 1 changed and reviewed again.` });
  await tab.shot("58-several-landed");
  await label(t, work, { guests: 1, bell: 1 });
  work.remove();
  const last = await work.shows(tab, "its worktree gone", { ...landed, chip: "Landed · cleaned up", sentence: `${OFFICIAL}${KEPT} 2 differences from what you agreed are still open, and their promises say so. 1 changed and reviewed again.` });
  await tab.lands(tab.left.getByRole("button"), /4 places where this work differs/);
  await tab.close();
  await work.again(last, restart);
}

/** The project's own Spec page: which promises are said to differ, and how many are open on each; what differs is nowhere on it. */
export async function label(t: Target, work: Reviewed, want: Record<string, number>, names = work.names) {
  const { projects } = await call<{ projects: { id: string; root: string }[] }>(t, "GET", "/api/projects"), id = projects.find((p) => p.root === t.project)!.id;
  const tab = await Tab.open(t, work.chat.path), { page } = tab;
  await page.goto(`${t.base}/#/projects/${id}/spec`);
  await page.getByRole("button", { name: /^All promises/ }).click();
  const find = page.getByLabel("Find a promise");
  for (const n of names) {
    await find.fill(full(n));
    const row = page.locator("tr.spec-row-link").filter({ has: page.getByText(full(n), { exact: true }) });
    await row.waitFor();
    const words = (await row.innerText()).replace(/\s+/g, " ");
    if (want[n]) assert.match(words, new RegExp(`Differs from what was agreed · ${want[n]} open`), `the project page on ${n}`);
    else assert.doesNotMatch(words, /Differs from what was agreed/, `the project page on ${n}`);
  }
  assert.doesNotMatch(await page.locator("body").innerText(), new RegExp(`${KEEP}|It was agreed that`), "the page says what differs");
  await tab.close();
}
