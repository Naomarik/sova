// Jobs about where a difference is kept and who is asked to look again: one of the journey's, one of an agreed line in no
// promise, one of a promise that goes, and one that later work settles.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Step } from "./session-spec-model.test.helper";
import { label, OFFICIAL } from "./session-spec-review-jobs.test.helper";
import { Reviewed, reviewed, rv } from "./session-spec-review-work.test.helper";
import { agreedOf, bash, builtOf, git, LiveChat, pid, plain, says, Tab, type Target, until } from "./session-spec-run.test.helper";

const START = "A● P● B● C●", HEAD = "§app/boat";
const NOT = "Not answered", LEFT = "Left open", RIGHT = "Changed and reviewed again", RECORDED = "Accepted. On the promise's record.";
const begin = async (t: Target, name: string, names: string[], agreed?: string[]) => {
  const work = new Reviewed(await LiveChat.start(t, t.project, ["spec", "align"]), name, names, agreed);
  await work.listed3();
  await work.written();
  await work.builds();
  return work;
};
let notes = 0;
/** A commit that touches no promise's code. */
const aside = (work: Reviewed): Step => bash(`cd ${JSON.stringify(work.tree)} && echo ${++notes} > note.txt && git add note.txt && git -c user.name=Fixture -c user.email=fixture@example.invalid commit -q -m 'A note, ${notes}'`);
const noteOf = (work: Reviewed, id: string): Step => work.draftTool("evidence", "--id", id, "--by", "the chat", "--verification", "Read what is there.", "--note");
/** Mended without a promise's code, and recorded as the fix. */
async function mends(work: Reviewed, by: { more(add: Step[]): Promise<void> }, id: string, find: string) {
  const fixes = () => work.of("result").filter((r) => r.items.some((i) => i.fixes?.find === find)).length, had = fixes();
  await by.more([aside(work), rv({ op: "result", results: [{ id, result: "met", fixes: find }], ...work.at })]);
  await until("the fix is on record", () => fixes() > had).catch((e: Error) => { throw new Error(`${e.message}\n${JSON.stringify(work.chat.lines().slice(-2)).slice(0, 1500)}`); });
}
/** How many the area's heading has already on the project page, from the jobs before. */
const onHead = (t: Target) => ((JSON.parse(git(t.project, "show", "master:.sova/spec/claims/app/boat.json")) as Record<string, { openFindings?: string[] }>)[HEAD]?.openFindings ?? []).length;
const shownAt = (work: Reviewed, subject: string) => work.of("begin").filter((b) => b.subject === subject).at(-1)!.saw.map((x) => x.find);

/** What only the journey found, mended: the journey is owed again, and nothing else is. Then a promise put back as it was and its
 * line replaced, with its difference mended so: nothing is about it any more, so the journey is shown it and ends it. */
export async function journeyFinds(t: Target) {
  const work = await begin(t, "journey-finds", ["berth", "meal"]), rita = await work.worker("Rita", { review: true });
  await work.rest(rita, ["berth", "meal", "A1", "A2", "journey"], { journey: { found: [{ what: "a trip can be booked from end to end" }] } });
  await rita.ends();
  const [trip] = work.found("journey") as [string], tab = await Tab.open(t, work.chat.path);
  await work.shows(tab, "the journey found one", { dots: `${START} M○ L○`, sentence: "Reviewed. 1 difference from what you agreed is open.", rows: { berth: "Matches", meal: "Matches" }, entries: { "#1": "Found, not put to you yet" } });
  // Who reviewed it can't be given it.
  await work.refuses({ op: "sent", differences: [trip], to: "ag_01" }, /reviews this work/);
  const cleo = await work.worker("Cleo", { sends: [() => rv({ op: "sent", differences: [trip], to: work.last })] });
  await mends(work, cleo, HEAD, trip);
  await cleo.ends();
  await work.shows(tab, "mended, and only the journey is owed", { sentence: "4 of 5 reviewed. 1 to review again.", bar: "Review progress: 4 of 5 reviewed", rows: { berth: "Matches", meal: "Matches" }, entries: { "#1": "Changed, not reviewed again yet" } });
  assert.doesNotMatch(await work.refusedMark(/journey/), /§app\.boat/, "a promise is asked for too");
  await work.chat.say("Again.", [rv({ op: "again" }), says("Someone looks.")]);
  const sam = await work.worker("Sam", { review: true });
  await work.rest(sam, ["journey"], { journey: { settled: [trip] } });
  await sam.ends();
  await work.shows(tab, "the journey is right", { sentence: "Reviewed. Nothing is left open.", bar: null, entries: { "#1": "Fixed before you were asked" }, block: null });

  // The meal differs after a change of its code; the user thinks again, and the promise goes back to what it was.
  await work.chat.say("One thing about the meal.", [work.numbers("meal"), rv({ op: "again" }), says("Changed.")]);
  const uma = await work.worker("Uma", { review: true });
  await work.rest(uma, ["meal", "journey"], { meal: { found: [{ what: "the meal is in numbers too" }] } });
  await uma.ends();
  const [meal] = work.found("meal") as [string];
  const list = join(work.dir, "agreed.md");
  await work.chat.say("Leave the meal as it was.", [work.edit(agreedOf("meal"), plain("meal")),
    bash(`node -e ${JSON.stringify(`const fs=require("fs"),f=${JSON.stringify(list)};fs.writeFileSync(f,fs.readFileSync(f,"utf8").replace(/^- (A2\\..*)$/m,(_,l)=>"- ~~"+l+"~~ (replaced by A3)\\n- A3. You said (${work.replies.blue}): the meal stays as it was."))`)}`),
    rv({ op: "sent", differences: [meal], to: "me" }), aside(work), rv({ op: "result", results: [{ id: pid("meal"), result: "met", fixes: meal }] }), rv({ op: "plan" }), rv({ op: "again" }), says("The meal is as it was.")]);
  await work.shows(tab, "put back as it was", { entries: { "#1": "Changed, not reviewed again yet", "#2": "Fixed before you were asked" } });
  const vera = await work.worker("Vera", { review: true });
  await work.rest(vera, ["A3", "journey"], { journey: { settled: [meal] } });
  await vera.ends();
  assert.ok(shownAt(work, "journey").includes(meal), "nobody was shown the difference of a promise that went back");
  await work.shows(tab, "all settled", { sentence: "Reviewed. Nothing is left open.", bar: null, entries: { "#1": "Fixed before you were asked", "#2": "Fixed before you were asked" }, needs: [] });
  await work.chat.say("Mark it.", [rv({ op: "write_open" }), ...work.notes(["berth"]), work.done(), says("Marked done. Fixed back to what you agreed: the trip, and the meal.")]);
  await work.shows(tab, "marked", { dots: `${START} M● L○`, chip: "Ready to land" });
  await work.lands(tab);
  await work.shows(tab, "landed", { dots: `${START} M● L●`, sentence: OFFICIAL, chip: "Landed" });
  await label(t, work, {}, [...work.names, HEAD]);
  await tab.close();
}

/** Agreed, and in no promise: kept on the area's heading. Settled, asked again and mended again, its line is owed again each
 * time; another one there is accepted with no decision, and a third stays open and lands on the heading. */
export async function uncovered(t: Target, restart: () => Promise<void>) {
  const had = onHead(t), work = await begin(t, "uncovered", ["horn"], ["the horn is in numbers too", "a page can be printed", "a page has a date", "a page has a foot"]), rita = await work.worker("Rita", { review: true });
  const lines = ["A2", "A3", "A4"], topics = ["Printing", "The date", "The foot"];
  await work.rest(rita, ["horn", "A1", ...lines, "journey"], Object.fromEntries(lines.map((l, i) => [l, { found: [{ what: work.agreed[i + 1]! }] }])));
  await rita.ends();
  const finds = lines.map((l) => work.found(l)[0]!), [print] = finds as [string];
  await work.chat.say("Show me.", [work.asks(finds.map((finding, i) => ({ topic: topics[i]!, promise: HEAD, finding }))), rv({ op: "write_open" }), ...work.notes(["horn"]), noteOf(work, HEAD), work.done(), says("3 differ. They are on the card.")]);
  const tab = await Tab.open(t, work.chat.path), at = (...s: string[]) => Object.fromEntries(topics.map((x, i) => [x, s[i]!]));
  await work.shows(tab, "marked", { dots: `${START} M● L○ (D○ F○)`, entries: at(NOT, NOT, NOT), sentence: "Reviewed. 3 differences from what you agreed are open.", rows: { horn: "Matches" }, needs: [] });
  // Accepted where no decision can go: the answer alone settles it.
  await work.chat.say("al_1: 1b, 2a. Go ahead with those.", [work.align(work.decide("q1", "change"), work.decide("q2", "accept"), { op: "status", to: "implementing" }), says("I go ahead with those two.")]);
  await work.shows(tab, "one accepted", { entries: at("To be changed", RECORDED, NOT), sentence: "Reviewed. 2 differences from what you agreed are open." });
  const change = async (by: string, reviewer: string) => {
    const fixer = await work.worker(by, { sends: [() => work.align({ op: "fix", q: "q1", step: "sent", worker: work.last })] });
    await mends(work, fixer, HEAD, print);
    await fixer.ends();
    // The line's words and every promise are as they were reviewed: still it is owed a look.
    await work.refusedMark(/A2/);
    await work.chat.say("Again.", [rv({ op: "again" }), says("Someone looks.")]);
    const r = await work.worker(reviewer, { review: true });
    await work.rest(r, ["A2", "journey"], { A2: { settled: [print] } });
    await r.ends();
  };
  await change("Cleo", "Sam");
  await work.shows(tab, "mended", { entries: at(RIGHT, RECORDED, NOT), sentence: "Reviewed. 1 difference from what you agreed is open. 1 changed and reviewed again." });
  // The user comes back to it.
  await work.chat.say("The printing isn't what I meant.", [work.align({ op: "reopen", q: "q1" }), says("It is open again.")]);
  await work.shows(tab, "asked again", { entries: at(NOT, RECORDED, NOT), dots: `${START} M● (D○ F○) L○` });
  await work.chat.say("al_1: 1b. Go ahead with that.", [work.align(work.decide("q1", "change"), { op: "status", to: "implementing" }), says("Once more.")]);
  await change("Dan", "Tess");
  await work.chat.say("Mark it.", [rv({ op: "write_open" }), ...work.notes(["horn"]), noteOf(work, HEAD), work.done(), says("Marked done again.")]);
  await work.shows(tab, "mended twice", { entries: at(RIGHT, RECORDED, NOT), chip: "Ready to land" });
  await work.lands(tab);
  const last = await work.shows(tab, "landed", { chip: "Landed", entries: at(RIGHT, RECORDED, LEFT), rows: { horn: "Landed" }, sentence: `${OFFICIAL} 1 difference from what you agreed is still open, and its promise says so. 1 changed and reviewed again.` });
  await label(t, work, { [HEAD]: had + 1 }, [HEAD, "horn"]);
  await tab.close();
  await work.again(last, restart);
}

/** Two promises with a difference each, both removed: an accepted one is settled with no decision, for none can go there; an
 * open one moves to the area's heading and lands there. */
export async function removed(t: Target, restart: () => Promise<void>) {
  const had = onHead(t), work = await begin(t, "removed", ["bell", "winch", "clock"]), [bell, winch, clock] = (await work.allDiffer()) as [string, string, string];
  const Q = { bell: "The bell", winch: "The winch", clock: "The clock" };
  await work.chat.say("Show me.", [work.asks(([["bell", bell], ["winch", winch], ["clock", clock]] as const).map(([n, finding]) => ({ topic: Q[n], promise: n, finding }))), rv({ op: "write_open" }), ...work.notes(work.names), work.done(), says("3 differ. They are on the card.")]);
  await work.chat.say("al_1: 1a. Go ahead with that, and take the bell and the winch off the page.", [work.align(work.decide("q1", "accept"), { op: "status", to: "implementing" }), says("I take both off.")]);
  const tab = await Tab.open(t, work.chat.path);
  await work.shows(tab, "accepted, not recorded", { entries: { [Q.bell]: "Accepted, not on the promise yet", [Q.winch]: NOT, [Q.clock]: NOT } });
  await work.chat.say("Go on.", [work.shellEdits({ bell: null, winch: null }), rv({ op: "plan" }), rv({ op: "again" }), says("Both are off the page.")]);
  await work.shows(tab, "both removed", { entries: { [Q.bell]: RECORDED, [Q.winch]: NOT, [Q.clock]: NOT } });
  const tess = await work.worker("Tess", { review: true });
  await work.rest(tess, ["bell", "winch", "journey"], { winch: { still: [winch] } });
  await tess.ends();
  await work.chat.say("Mark it.", [rv({ op: "write_open" }), ...work.notes(work.names), noteOf(work, HEAD), work.done(), says("Marked done again.")]);
  await work.shows(tab, "marked again", { chip: "Ready to land", entries: { [Q.bell]: RECORDED, [Q.winch]: NOT, [Q.clock]: NOT } });
  await work.lands(tab);
  const last = await work.shows(tab, "landed", { chip: "Landed", entries: { [Q.bell]: RECORDED, [Q.winch]: LEFT, [Q.clock]: LEFT }, sentence: `${OFFICIAL} 2 differences from what you agreed are still open, and their promises say so.` });
  await label(t, work, { clock: 1, [HEAD]: had + 1 }, ["clock", HEAD]);
  await tab.close();
  await work.again(last, restart);
}

/** Landed with two open, one on a promise and one on the area. Later work, on a branch and a draft of its own, is shown both,
 * mends the first, and the first work says so at once; the project page says it until that landed. */
export async function followUp(t: Target, restart: () => Promise<void>) {
  const had = onHead(t), first = await begin(t, "first-trip", ["ferry"], ["the ferry is in numbers too", "a page can be printed"]), { chat } = first;
  const rita = await first.worker("Rita", { review: true });
  await first.saved(1, () => rita.more(reviewed("ferry", { found: [{ line: "A1", what: "the ferry is in numbers too" }] })));
  const [ferry] = first.found("ferry") as [string];
  await first.rest(rita, ["A1", "A2", "journey"], { A1: { result: "differs", still: [ferry] }, A2: { found: [{ what: "a page can be printed" }] } });
  await rita.ends();
  const [print] = first.found("A2") as [string];
  await chat.say("Say what was built.", [first.says_("ferry", "built"), rv({ op: "again" }), says("It says what was built.")]);
  const sam = await first.worker("Sam", { review: true });
  await first.rest(sam, ["ferry", "journey"], { ferry: { still: [ferry] } });
  await sam.ends();
  await chat.say("Show me.", [first.asks([{ topic: "The ferry", promise: "ferry", finding: ferry }, { topic: "Printing", promise: HEAD, finding: print }]), rv({ op: "write_open" }), ...first.notes(["ferry"]), noteOf(first, HEAD), first.done(), says("2 differ. They are on the card.")]);
  const tab = await Tab.open(t, chat.path);
  await first.lands(tab);
  await first.shows(tab, "landed as it is", { entries: { "The ferry": LEFT, Printing: LEFT }, left: "2 not answered. You can still answer them." });
  await label(t, first, { ferry: 1, [HEAD]: had + 1 }, ["ferry", HEAD]);
  first.remove();

  await chat.say("al_1: 1b. Go ahead with that.", [first.align(first.decide("q1", "change"), { op: "status", to: "implementing" }), says("I do it as work of its own.")]);
  // One more piece of work from before it is settled: it goes on listing it.
  const other = new Reviewed(chat, "third-trip", ["ferry"], ["the ferry is bold"]), next = new Reviewed(chat, "second-trip", ["ferry"], ["the ferry is in numbers now"]);
  other.draft = "bold-ferry";
  next.draft = "ferry-numbers";
  for (const w of [first, next, other]) w.beside = true;
  const listed = (w: Reviewed, id: string) => ((JSON.parse(readFileSync(join(w.dir, "spec/claims/app/boat.json"), "utf8")) as Record<string, { openFindings?: string[] }>)[id]?.openFindings ?? []);
  await other.listed3();
  await chat.say("Bold.", [other.edit(builtOf("ferry"), `${builtOf("ferry")} They are bold.`), other.draftTool("first-wording"), says("Written.")]);
  await next.listed3();
  await chat.say("Write it.", [next.says_("ferry", "agreed"), next.draftTool("first-wording"), says("Written.")]);
  await chat.say("Start.", [rv({ op: "plan", ...next.at }), says("Divided.")]);
  // Reviewed before the change is made: its reviewers are shown what the first work left open, each where it is kept.
  const uma = await next.worker("Uma", { review: true });
  await next.rest(uma, ["ferry", "A1", "journey"], { ferry: { result: "differs", still: [ferry] } });
  await uma.ends();
  assert.deepEqual([shownAt(next, pid("ferry")).includes(ferry), shownAt(next, "journey").includes(print)], [true, true], "what an earlier work left open wasn't shown to the one who reviews it");
  const cleo = await next.worker("Cleo", { sends: [() => first.align({ op: "fix", q: "q1", step: "sent", worker: first.last })] });
  await first.shows(tab, "with the one who makes it", { entries: { "The ferry": "Being changed · Cleo", Printing: LEFT } });
  await mends(next, cleo, pid("ferry"), ferry);
  await cleo.ends();
  await first.shows(tab, "mended in later work", { entries: { "The ferry": "Changed, not reviewed again yet", Printing: LEFT } });
  await next.refusedMark(/§app\.boat\/ferry/);
  await chat.say("Again.", [rv({ op: "again", ...next.at }), says("Someone looks.")]);
  const tess = await next.worker("Tess", { review: true });
  await next.rest(tess, ["ferry", "journey"], { ferry: { settled: [ferry] } });
  await tess.ends();
  const ENDED = { "The ferry": RIGHT, Printing: LEFT };
  await first.shows(tab, "settled at once in the first work, by work that hasn't landed", { entries: { ...ENDED, "The ferry": `${RIGHT}, not landed yet` }, left: "1 not answered. You can still answer it." });
  await next.shows(tab, "the later work has none of its own", { dots: `${START} M○ L○`, entries: {}, sentence: "Reviewed: everything matches what you agreed." });
  await chat.say("Mark it.", [rv({ op: "write_open", ...next.at }), rv({ op: "write_open", ...other.at }), ...next.notes(["ferry"]), next.done(), says("The ferry is in numbers. Marked done.")]);
  assert.deepEqual([listed(next, pid("ferry")), listed(next, HEAD).length, listed(other, pid("ferry"))], [[], had + 1, [ferry]], "what each draft's records list");
  await label(t, first, { ferry: 1, [HEAD]: had + 1 }, ["ferry", HEAD]);
  await next.lands(tab);
  await next.shows(tab, "the later work landed", { chip: "Landed", entries: {} });
  await label(t, first, { [HEAD]: had + 1 }, ["ferry", HEAD]);
  const last = await first.shows(tab, "the first work, once it landed", { entries: ENDED });
  await tab.close();
  // As a stop between the two records leaves it: the first wasn't told of the last review. The next start tells it.
  await first.again(last, async () => {
    const whole = readFileSync(first.recordFile, "utf8"), lines = whole.trimEnd().split("\n"), cut = lines.length - 1;
    assert.equal((JSON.parse(lines[cut]!) as { kind?: string }).kind, "from", "the last it was told isn't its last line");
    writeFileSync(first.recordFile, `${lines.slice(0, cut).join("\n")}\n`);
    await restart();
    await until("it is told at the start", () => first.of("from").some((f) => f.settled?.some((x) => x.find === ferry)));
  });
}
