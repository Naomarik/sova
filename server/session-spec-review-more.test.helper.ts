// Jobs about reviews that say something else than matches or differs: a difference that never was one, a review nobody
// assigned, a choice left to the chat, and one change in code that several promises share.
import assert from "node:assert/strict";
import { join } from "node:path";
import { label, OFFICIAL } from "./session-spec-review-jobs.test.helper";
import { full, Reviewed, reviewed, rv } from "./session-spec-review-work.test.helper";
import { agreedOf, bash, LiveChat, pid, plain, says, Tab, type Target, text, until } from "./session-spec-run.test.helper";

const START = "A● P● B● C●";
const begin = async (t: Target, name: string, names: string[]) => {
  const work = new Reviewed(await LiveChat.start(t, t.project, ["spec", "align"]), name, names);
  await work.listed3();
  await work.written();
  await work.builds();
  return work;
};

/** A difference that isn't one: the chat asks for one second look, and another reviewer says so. One the user has answered
 * can't end that way. */
export async function mistake(t: Target, restart: () => Promise<void>) {
  const work = await begin(t, "mistake", ["canoe", "winch"]), WHY = "The numbers are on the page's second half.";
  const rita = await work.worker("Rita", { review: true });
  await work.saved(2, () => rita.more([...reviewed("canoe", { found: [{ line: "A1", what: "the canoe is in numbers too" }] }), ...reviewed("winch", { found: [{ line: "A2", what: "the winch is in numbers too" }] })]));
  const [canoe] = work.found("canoe") as [string], [winch] = work.found("winch") as [string];
  await work.rest(rita, ["A1", "A2", "journey"], { A1: { result: "differs", still: [canoe] }, A2: { result: "differs", still: [winch] } });
  await rita.ends();
  const tab = await Tab.open(t, work.chat.path);
  await work.chat.say("Show me.", [work.asks([{ topic: "The canoe", promise: "canoe", finding: canoe }, { topic: "The winch", promise: "winch", finding: winch }]), says("2 differ. They are on the card.")]);
  await work.shows(tab, "both asked", { entries: { "The canoe": "Not answered", "The winch": "Not answered" }, block: "2 differences from what you agreed · optional" });
  await work.chat.say("al_1: 2a.", [work.align(work.decide("q2", "accept")), says("Noted.")]);
  await work.refuses({ op: "second_look", difference: winch }, /has answered/);
  // Asked twice before anybody looked, it is one look.
  await work.chat.say("Is the canoe really missing?", [rv({ op: "second_look", difference: canoe }), rv({ op: "second_look", difference: canoe }), says("Someone else looks.")]);
  assert.equal(work.of("look").length, 1);
  const sam = await work.worker("Sam", { review: true });
  // Given the promise, and the line whose review named it too: said of the promise, it is gone for the line.
  await work.rest(sam, ["canoe", "A1", "journey"], { canoe: { mistaken: [{ difference: canoe, why: WHY }] } });
  await sam.ends();
  const BY_MISTAKE = `Found by mistake: ${WHY} · Sam`, WAITS = "Answered: Keep it as built · waiting for your go-ahead";
  const ended = await work.shows(tab, "found by mistake", { needs: [], entries: { "The winch": WAITS, "The canoe": BY_MISTAKE }, sentence: "Reviewed. 1 difference from what you agreed is open.", rows: { canoe: "Matches", winch: `Differs · ${"Answered, waiting for your go-ahead"}` } });
  assert.ok(!/canoe/i.test(ended.block ?? ""), "it isn't asked about any more");
  await tab.shot("90-found-by-mistake");
  // The chat drops its question with that reason: nothing asks, and the last answer is released since all are settled.
  await work.chat.say("So drop it.", [work.align({ op: "drop_question", q: "q1", reason: WHY }, { op: "status", to: "implementing" }), () => work.recorded("q2"), rv({ op: "write_open" }), ...work.notes(work.names), work.done(), says("The canoe was found by mistake. The winch stays as built. Marked done.")]);
  const quiet = await work.shows(tab, "dropped, and marked", { chip: "Ready to land", needs: [], block: null, entries: { "The winch": "Accepted. On the promise's record.", "The canoe": BY_MISTAKE }, rows: { canoe: "Matches", winch: "Differs · settled since" }, sentence: "Reviewed. Nothing is left open." });
  const rounds = await work.signed(tab, "canoe");
  assert.ok(rounds.some((r) => /Rita/.test(r)), "who had found it is still there");
  await tab.close();
  await work.again(quiet, restart);
}

/** A worker nobody gave it to reviews a fix: kept and shown for what it is, and nothing moves. */
export async function unassigned(t: Target) {
  const work = await begin(t, "unassigned", ["ferry"]);
  const rita = await work.worker("Rita", { review: true });
  await work.saved(1, () => rita.more(reviewed("ferry", { found: [{ line: "A1", what: "the ferry is in numbers too" }] })));
  const [ferry] = work.found("ferry") as [string];
  await work.rest(rita, ["A1", "journey"], { A1: { result: "differs", still: [ferry] } });
  await rita.ends();
  const cleo = await work.worker("Cleo", { sends: [() => rv({ op: "sent", differences: [ferry], to: work.last })] });
  await work.fixes(cleo, "ferry", ferry);
  await cleo.ends();
  const tab = await Tab.open(t, work.chat.path), was = { rows: { ferry: "Code changed since its check · Changed, not reviewed again yet" }, sentence: "0 of 3 reviewed. 3 to review again.", bar: "Review progress: 0 of 3 reviewed", entries: { "#1": "Changed, not reviewed again yet" } };
  await work.shows(tab, "fixed", was);
  const dan = await work.worker("Dan"), [b, r] = reviewed("ferry", { settled: [ferry] });
  await work.saved(1, () => dan.more([{ ...b!, args: { op: "begin", id: full("ferry"), draft: work.draft } } as typeof b & object, r!]));
  await dan.ends();
  // The page reads as it did, so it is looked at only once that review is on it.
  let own = "";
  await until("Dan's review is on the page", async () => /Dan/.test((own = (await work.signed(tab, "ferry"))[0]!)));
  await work.shows(tab, "reviewed by a worker nobody gave it to", was);
  for (const has of [/Dan/, /Another worker/, /Matches/, /Doesn't count for the done mark\./]) assert.match(own, has);
  await tab.shot("91-another-worker");
  await work.refusedMark(/§app\.boat\/ferry/);
  await work.chat.say("Then have it reviewed.", [rv({ op: "again" }), says("Someone looks.")]);
  const sam = await work.worker("Sam", { review: true });
  await work.rest(sam, ["ferry", "A1", "journey"], { ferry: { settled: [ferry] } });
  await sam.ends();
  await work.shows(tab, "by one who was given it", { rows: { ferry: "Matches" }, sentence: "Reviewed. Nothing is left open.", entries: { "#1": "Fixed before you were asked" }, block: null, dots: `${START} M○ L○` });
  await tab.close();
}

/** A choice that was left to the chat came out otherwise than the promise says: never open, never asked about. */
export async function choice(t: Target) {
  const work = await begin(t, "choice", ["swell", "depth"]);
  const rita = await work.worker("Rita", { review: true });
  await work.rest(rita, ["swell", "depth", "A1", "A2", "journey"], { swell: { found: [{ kind: "choice", what: "the numbers come first" }] } });
  await rita.ends();
  const tab = await Tab.open(t, work.chat.path), none = { needs: [], block: null, entries: {}, dots: `${START} M○ L○` };
  await work.shows(tab, "a choice came out otherwise", { ...none, rows: { swell: "Differs", depth: "Matches" }, sentence: "Reviewed. 1 choice came out differently." });
  await work.chat.say("Say what was chosen.", [work.edit(agreedOf("swell"), `${agreedOf("swell")} The words come first.`), rv({ op: "again" }), says("The promise says it.")]);
  await work.shows(tab, "reworded to the choice", { ...none, rows: { swell: "Words changed since its check", depth: "Matches" } });
  // Another one, found only now: it is listed in the reply and holds nothing.
  const sam = await work.worker("Sam", { review: true });
  await work.rest(sam, ["swell", "journey"], { swell: { found: [{ kind: "choice", what: "the numbers are bold" }] } });
  await sam.ends();
  await work.chat.say("Mark it.", [rv({ op: "write_open" }), ...work.notes(work.names), work.done(), says("Marked done. Choices made: the numbers aren't bold.")]);
  await work.counted({ matches: 1, differs: 1, unchecked: 0, open: 0, choices: 1 });
  await work.shows(tab, "marked with a choice found last", { ...none, dots: `${START} M● L○`, chip: "Ready to land", rows: { swell: "Differs", depth: "Matches" } });
  const [sign] = await work.signed(tab, "swell");
  assert.match(sign!, /the numbers are bold/, "what was found is in its sign-off");
  await work.lands(tab);
  await work.shows(tab, "landed", { sentence: OFFICIAL, needs: [], entries: {}, rows: { swell: "Landed", depth: "Landed" } });
  await label(t, work, {});
  await tab.close();
}

/** One change in a file four of six promises list: those four are to be reviewed again, and no other. */
export async function sharedFile(t: Target) {
  const names = ["route", "fare", "hours", "guests", "gear", "sound"], four = names.slice(0, 4), work = new Reviewed(await LiveChat.start(t, t.project, ["spec", "align"]), "shared-file", names);
  await work.listed3();
  const records = join(work.dir, "spec/claims/app/boat.json"), ids = four.map(pid);
  await work.chat.say("Write the promises.", [...names.map((n) => work.edit(plain(n), agreedOf(n))), bash(`node -e ${JSON.stringify(`const fs=require("fs"),f=${JSON.stringify(records)},r=JSON.parse(fs.readFileSync(f,"utf8"));for(const k of ${JSON.stringify(ids)})r[k].code.push("src/money.ts");fs.writeFileSync(f,JSON.stringify(r,null,2)+"\\n")`)}`), work.draftTool("first-wording"), says("Written.")]);
  const money = (v: number) => bash(`cd ${JSON.stringify(work.tree)} && echo 'export const money = ${v};' > src/money.ts && git add src && git -c user.name=Fixture -c user.email=fixture@example.invalid commit -q -m 'Money ${v}'`);
  await work.chat.say("Build them.", [work.code(names, "Built shared-file"), money(1), says("Built.")]);
  const rita = await work.worker("Rita", { review: true });
  await work.rest(rita, [...names, "journey"]);
  await rita.ends();
  const tab = await Tab.open(t, work.chat.path), rows = (of: (n: string) => string) => Object.fromEntries(names.map((n) => [n, of(n)]));
  await work.shows(tab, "all reviewed", { dots: `${START} M○ L○`, sentence: "Reviewed: everything matches what you agreed.", bar: null, rows: rows(() => "Matches") });
  await work.chat.say("One thing about the money.", [money(2), says("Mended.")]);
  const CODE = "Code changed since its check";
  const again = await work.shows(tab, "the shared file changed", { dots: `${START} M○ L○`, sentence: "8 of 13 reviewed. 5 to review again.", bar: "Review progress: 8 of 13 reviewed", rows: rows((n) => (four.includes(n) ? CODE : "Matches")) });
  assert.match(again.facts.check!, /5 to review again$/);
  await tab.shot("92-shared-file");
  const refusal = await work.refusedMark(/§app\.boat\/route/);
  assert.deepEqual([...new Set(refusal.match(/§app\.boat\/\w+/g))].sort(), [...ids].sort(), "those four and no other");
  await work.chat.say("And the route leads.", [work.edit(agreedOf("route"), `${agreedOf("route")} It leads the page.`), rv({ op: "again" }), says("Someone looks at the four.")]);
  await work.shows(tab, "one reworded too", { rows: rows((n) => (n === "route" ? "Words changed since its check" : four.includes(n) ? CODE : "Matches")) });
  const sam = await work.worker("Sam", { review: true }), had = work.of("review").length;
  await work.rest(sam, [...four, "journey"]);
  await sam.ends();
  assert.equal(work.of("review").length - had, 5, "four short reviews and the journey");
  await work.shows(tab, "all reviewed again", { sentence: "Reviewed: everything matches what you agreed.", bar: null, rows: rows(() => "Matches") });
  const phone = await Tab.open(t, work.chat.path, { width: 390 });
  await phone.shot("93-shared-file-390");
  assert.ok(await phone.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "nothing scrolls sideways");
  assert.match(await text(phone.root), /Reviewed: everything matches what you agreed\./);
  await phone.close();
  await tab.close();
}
