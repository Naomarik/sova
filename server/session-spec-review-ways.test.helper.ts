// Jobs about what comes between: a second chat that takes the work over, a chat whose history was switched, a record that
// can't be read, a chat loaded anew while its review runs, a worker that stops and one that records nothing.
import assert from "node:assert/strict";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { label, OFFICIAL } from "./session-spec-review-jobs.test.helper";
import { Reviewed, reviewed, rv } from "./session-spec-review-work.test.helper";
import { bash, builtOf, call, LiveChat, pid, says, Tab, type Target, text, until } from "./session-spec-run.test.helper";

const START = "A● P● B● C●", NOT = "Not answered", LEFT = "Left open";
const begin = async (t: Target, name: string, names: string[], agreed?: string[]) => {
  const work = new Reviewed(await LiveChat.start(t, t.project, ["spec", "align"]), name, names, agreed);
  await work.listed3();
  await work.written();
  await work.builds();
  return work;
};
const act = (work: Reviewed, action: object) => call<{ outcome: string }>(work.chat.t, "POST", `/api/chat/action?path=${encodeURIComponent(work.chat.path)}&wait=20000`, action);

/** Another chat takes the work over: it gets the division there is, can't have a second card, and both tabs say the same. */
export async function takenOver(t: Target) {
  const one = await begin(t, "taken-over", ["guests", "knot"]), finds = await one.allDiffer(), [guests] = finds as [string];
  await one.chat.say("Show me.", [one.asks([{ topic: "How many guests", promise: "guests", finding: guests }, { topic: "The knot", promise: "knot", finding: finds[1]! }]), rv({ op: "write_open" }), ...one.notes(one.names), one.done(), says("2 differ. They are on the card.")]);
  const two = new Reviewed(await LiveChat.start(t, t.project, ["spec", "align"]), "taken-over", one.names, one.agreed), ROW = "Matches · 1 difference open";
  two.tree = one.tree;
  const plans = one.of("plan").length, list = join(one.dir, "agreed.md");
  const asked = await two.chat.say("Take it over, and make the knot bold.", [{ call: "worktree", args: { action: "attach", path: one.tree } }, rv({ op: "plan" }), says("I have it.")]);
  assert.equal(one.of("plan").length, plans, "the same draft was divided anew for another chat");
  await two.chat.say("Write it down.", [bash(`node -e ${JSON.stringify(`const fs=require("fs"),f=${JSON.stringify(list)};fs.writeFileSync(f,fs.readFileSync(f,"utf8").replace("\\n\\nLeft to us","\\n\\nReplies are message ids in chat ${two.chat.id}.\\n\\n- A3. You said (${asked}): the knot is bold.\\n\\nLeft to us"))`)}`), says("It is on the list.")]);
  // A card of its own is refused, and the card there is is named.
  two.chat.refusals.push(/Another chat has this work's card/);
  await two.chat.say("Show me.", [two.asks([{ topic: "How many guests", promise: "guests", finding: guests }]), says("The other chat has the card.")]);
  const refused = two.chat.lines().filter((l) => l.message?.toolName === "align").at(-1)!;
  assert.match(JSON.stringify(refused.message!.content), /al_1/, "the refusal names the card there is");
  assert.ok(refused.message!.isError);

  const tabs = [await Tab.open(t, one.chat.path), await Tab.open(t, two.chat.path)] as const, want = { rows: { guests: ROW, knot: ROW } };
  // A new line has no review yet: the chats say so alike, each naming its own part of the list.
  for (const [i, w] of ([one, two] as const).entries()) {
    const got = await w.now(tabs[i]!);
    t.log?.(`  taken over, chat ${i + 1}: ${got.dots} · ${got.sentence} · ${JSON.stringify(got.entries)} · ${got.block} · ${got.check} · ${got.chip}`);
  }
  const [a, b] = [await one.now(tabs[0]), await two.now(tabs[1])];
  for (const k of ["dots", "sentence", "rows", "check", "bar", "block"] as const) assert.deepEqual(a[k], b[k], `the two chats say something else: ${k}`);
  assert.deepEqual(Object.values(a.entries), Object.values(b.entries));
  // The mark is the work's, so the second chat has it too.
  assert.equal(b.dots, `${START} M● L○ (D○ F○)`);
  assert.deepEqual([a.facts.marked, b.facts.marked], ["at #", "at #, by another chat"]);
  assert.deepEqual(a.rows, want.rows);
  for (const tab of tabs) {
    const said = await text(await tab.unfold("agreed"));
    assert.match(said, /From this chat/i);
    assert.match(said, /From another chat/i);
  }
  await tabs[1].shot("A0-taken-over");
  const go = tabs[1].optional.getByRole("button");
  t.log?.(`  taken over, the second chat's way to the card: ${await go.count() ? await text(go) : "no button"}`);
  // The second one's own reviewer looks at what is new, and what the first had reviewed isn't asked for twice.
  await two.chat.say("Review what is new.", [rv({ op: "again" }), says("Someone looks.")]);
  const vera = await two.worker("Vera", { review: true }), had = one.of("review").length;
  await two.rest(vera, ["A3", "journey"]);
  await vera.ends();
  assert.equal(one.of("review").length - had, 2, "more was reviewed again than what is new");
  // What another chat does is on the page once it is read again.
  await tabs[0].refresh();
  for (const [i, w] of ([one, two] as const).entries()) await w.shows(tabs[i]!, `reviewed by the second chat's reviewer, chat ${i + 1}`, { sentence: "Reviewed. 2 differences from what you agreed are open.", rows: want.rows });
  // The first chat's card still takes its answers, and the second says it at once.
  await one.chat.say("al_1: 1a. Go ahead with that.", [one.align(one.decide("q1", "accept"), { op: "status", to: "implementing" }), () => one.recorded("q1"), says("It stays.")]);
  await tabs[1].refresh();
  for (const [i, w] of ([one, two] as const).entries()) {
    const when = `answered in the first, chat ${i + 1}`;
    await w.shows(tabs[i]!, when, { rows: { guests: "Matches", knot: ROW } });
    // The section's words come with a read of their own, after the rows.
    let got: string[] = [];
    const want = ["Accepted", NOT], far = async () => (got = Object.values((await w.now(tabs[i]!)).entries).map((x) => x.replace(/^.*(Accepted|Not answered).*$/, "$1")));
    await until(when, async () => String(await far()) === String(want)).catch(() => assert.deepEqual(got, want, when));
  }
  for (const tab of tabs) await tab.close();
}

/** The chat goes back to before its review: every review, result and difference stays, and the card's button says when its place
 * isn't there. */
export async function rewound(t: Target) {
  const work = new Reviewed(await LiveChat.start(t, t.project, ["spec", "align"]), "rewound", ["sound", "swell"]);
  await work.listed3();
  await work.written();
  await work.builds();
  const back = await work.chat.say("Wait.", [says("I wait.")]), [sound, swell] = (await work.allDiffer()) as [string, string];
  await work.recorded_("Ann", [{ id: "sound", result: "met" }]);
  await work.chat.say("Show me.", [work.asks([{ topic: "The sound", promise: "sound", finding: sound }, { topic: "The swell", promise: "swell", finding: swell }]), rv({ op: "write_open" }), ...work.notes(work.names), work.done(), says("2 differ. They are on the card.")]);
  const tab = await Tab.open(t, work.chat.path), ROWS = { sound: "Matches · 1 difference open", swell: "Matches · 1 difference open" }, SENTENCE = "Reviewed. 2 differences from what you agreed are open.";
  await work.shows(tab, "before", { dots: `${START} M● L○ (D○ F○)`, rows: ROWS, entries: { "The sound": NOT, "The swell": NOT }, sentence: SENTENCE });
  const record = readFileSync(work.recordFile, "utf8");
  await act(work, { type: "rewind", entryId: back });
  await until("the chat went back", async () => !/2 differ\. They are on the card/.test(await tab.page.locator("#transcript").innerText()));
  await tab.refresh();
  const after = await work.now(tab);
  t.log?.(`  rewound: ${after.dots} · ${after.sentence} · ${JSON.stringify(after.rows)} · ${JSON.stringify(after.entries)} · ${after.block} · needs ${after.needs.length} · ${after.chip}`);
  assert.deepEqual(after.rows, ROWS, "a review went with the chat's history");
  assert.equal(after.sentence, SENTENCE);
  assert.equal(after.dots, `${START} M● L○ (D○ F○)`, "going back in the chat took a step from the line");
  assert.equal(Object.keys(after.entries).length, 2, "a difference went with the chat's history");
  assert.deepEqual(after.needs, [], "what is on the card asks the reader, for the card is on another branch of the chat");
  assert.equal((await work.signed(tab, "sound")).length, 2, "both reviews are still signed off");
  await tab.shot("A1-rewound");
  assert.equal(readFileSync(work.recordFile, "utf8"), record, "going back wrote to the record");
  // Going on from there: nothing is asked for again.
  await work.chat.say("Go on.", [rv({ op: "status" }), says("All of it is reviewed.")]);
  await work.shows(tab, "gone on from there", { rows: ROWS, sentence: SENTENCE });
  await tab.close();
}

/** A record with a broken line in its middle: the tab says that it can't be read and counts nothing, the mark is refused with
 * that reason, an answer on the card is kept, and nothing is written over it. One cut in its last line alone goes on. */
export async function brokenRecord(t: Target, restart: () => Promise<void>) {
  const work = await begin(t, "broken-record", ["fare", "gear"]), [fare, gear] = (await work.allDiffer()) as [string, string];
  await work.chat.say("Show me.", [work.asks([{ topic: "The fare", promise: "fare", finding: fare }, { topic: "The gear", promise: "gear", finding: gear }]), rv({ op: "write_open" }), ...work.notes(work.names), says("2 differ. They are on the card.")]);
  const tab = await Tab.open(t, work.chat.path), whole = { dots: `${START} M○ L○ (D○ F○)`, entries: { "The fare": NOT, "The gear": NOT }, sentence: "Reviewed. 2 differences from what you agreed are open." };
  await work.shows(tab, "whole", whole);
  // Its last line cut short, as a stop in the middle of a write leaves it: only that is lost.
  appendFileSync(work.recordFile, '{"seq":9999,"kind":"revi');
  await restart();
  await tab.close();
  const cut = await Tab.open(t, work.chat.path);
  await work.shows(cut, "its last line cut short", whole);
  await work.chat.say("Go on.", [rv({ op: "intent", id: pid("fare"), reason: "It says what was built.", draft: work.draft }), says("Noted.")]);
  assert.ok(readFileSync(work.recordFile, "utf8").split("\n").filter(Boolean).every((l) => { try { JSON.parse(l); return true; } catch { return false; } }), "the next write left the cut line in");

  const good = readFileSync(work.recordFile, "utf8"), lines = good.split("\n"), bad = [...lines.slice(0, 5), lines[5]!.slice(0, 30), ...lines.slice(6)].join("\n");
  writeFileSync(work.recordFile, bad);
  await restart();
  await cut.close();
  const torn = await Tab.open(t, work.chat.path), got = await work.now(torn);
  t.log?.(`  broken record: ${got.dots} · ${got.sentence} · check: ${got.check} · bar ${got.bar} · ${JSON.stringify(got.rows)} · ${JSON.stringify(got.entries)} · needs ${JSON.stringify(got.needs)}`);
  await torn.shot("A2-broken-record");
  assert.equal(got.check, "The review record can't be read.");
  assert.deepEqual([got.bar, got.bars], [null, 0], "a bar for a record that can't be read");
  assert.doesNotMatch(got.sentence, /match|reviewed|checked/i, "it says something of reviews that can't be read");
  assert.deepEqual(got.rows, { fare: "Couldn't read its review", gear: "Couldn't read its review" });
  assert.match(await work.refusedMark(/record/), /damaged|can't be read/);
  // The answer stays with the chat, and the chat is told that the record hasn't got it.
  await work.chat.say("al_1: 1a. Go ahead with that.", [work.align(work.decide("q1", "accept"), { op: "status", to: "implementing" }), says("Noted.")]);
  const said = JSON.stringify(work.chat.lines().filter((l) => l.message?.toolName === "align").at(-1)!.message!.content);
  assert.match(said, /record.*(damaged|can't be read)/, `the chat isn't told: ${said.slice(0, 1200)}`);
  assert.equal(readFileSync(work.recordFile, "utf8"), bad, "something was written to a record that can't be read");
  // Put right, the next change of the card brings the answer in.
  writeFileSync(work.recordFile, good);
  await restart();
  await torn.close();
  const again = await Tab.open(t, work.chat.path);
  await work.chat.say("Once more: 1a.", [work.align({ op: "edit_doc", summary: "Matches 0 of 2 agreed promises. One is answered." }), () => work.recorded("q1"), says("It is on its promise.")]);
  await work.shows(again, "put right", { entries: { "The fare": "Accepted. On the promise's record.", "The gear": NOT }, sentence: "Reviewed. 1 difference from what you agreed is open." });
  await again.close();
}

/** One worker records nothing, two stop on the same agreed line, each with its own question: each stays until it is answered by
 * name, and one the chat never ended is still there after the landing. */
export async function stopsAndForgets(t: Target) {
  const work = await begin(t, "stops", ["chart", "stove"]), tab = await Tab.open(t, work.chat.path), ITEM = (who: string, on: string, ask: string, by = "") => `${who} stopped on ${on} ${ask} That part waits for your answer.${by}`;
  const ann = await work.builder("Ann");
  await ann.records([{ id: "chart", result: "met" }]);
  await ann.ends();
  // Done, and nothing recorded: what it says in its last words is no result.
  const ben = await work.worker("Ben");
  await ben.more([work.report("Ben", "stove", "yes")]);
  await ben.ends();
  const seen = await work.shows(tab, "one forgot to record", { dots: "A● P● B○ C○ M○ L○", sentence: "2 promises, 1 with a result.", results: { chart: "Met (Ann)", stove: "No result recorded" } });
  assert.equal(seen.facts.built, "1 of 2 promises recorded as met");
  const [cleo, dan] = [await work.builder("Cleo"), await work.builder("Dan")];
  await cleo.records([{ id: "A2", result: "stopped", question: "Which numbers go on the stove?" }]);
  await dan.records([{ id: "stove", result: "stopped", line: "A2", question: "Who reads the stove's numbers?" }]);
  const items = (by: (who: string) => string) => [ITEM("Cleo", "A2", "Which numbers go on the stove?", by("Cleo")), ITEM("Dan", "The stove is shown", "Who reads the stove's numbers?", by("Dan"))], both = items(() => "");
  // Neither has said anything here yet, so there is no place to go to.
  await work.shows(tab, "two stopped on one line", { needs: items((who) => ` Reported by ${who}`) });
  // Something else said to it, a later result and its end: its question stays.
  await cleo.records([{ id: "chart", result: "met" }]);
  await cleo.ends();
  await dan.ends();
  await work.shows(tab, "gone on with something else", { needs: both });
  await tab.lands(tab.need("Cleo stopped on A2").getByRole("button"), /Cleo/);
  await tab.shot("A3-two-stopped");
  const [first] = work.of("result").filter((r) => r.items.some((i) => i.said === "stopped")).map((r) => `${r.seq}.0`);
  await work.chat.say("The numbers of the maker.", [rv({ op: "question_answered", question: first! }), says("I pass it on.")]);
  await work.shows(tab, "one answered", { needs: [both[1]!] });
  // Reviewed all the same: Built goes with the end check, and nothing waits for a result.
  const rita = await work.worker("Rita", { review: true });
  await work.rest(rita, ["chart", "stove", "A1", "A2", "journey"]);
  await rita.ends();
  await work.chat.say("Mark it.", [rv({ op: "write_open" }), ...work.notes(work.names), work.done(), says("Marked done.")]);
  await work.shows(tab, "marked with a question open", { dots: `${START} M● L○`, needs: [both[1]!], sentence: "Reviewed: everything matches what you agreed." });
  await work.lands(tab);
  await work.shows(tab, "landed with a question open", { dots: `${START} M● L●`, needs: [both[1]!], sentence: OFFICIAL });
  const second = work.of("result").filter((r) => r.items.some((i) => i.said === "stopped")).map((r) => `${r.seq}.0`)[1]!;
  await work.chat.say("Nobody does.", [rv({ op: "question_answered", question: second }), says("Noted.")]);
  await work.shows(tab, "both answered", { needs: [] });
  await label(t, work, {});
  await tab.close();
}

/** The chat is loaded anew while its one reviewer is halfway: what was reviewed stays, the rest goes to the next one, and no bar
 * moves back. */
export async function reloaded(t: Target, restart: () => Promise<void>) {
  const work = await begin(t, "reloaded", ["hours", "delay", "radio"]), rita = await work.worker("Rita", { review: true });
  await work.saved(2, () => rita.more([...reviewed("hours"), ...reviewed("delay")]));
  const tab = await Tab.open(t, work.chat.path), HALF = { bar: "Review progress: 2 of 7 reviewed", rows: { hours: "Matches", delay: "Matches", radio: "Needs checking" } };
  await work.shows(tab, "halfway", HALF);
  await restart();
  await tab.close();
  const later = await Tab.open(t, work.chat.path);
  await work.shows(later, "after a restart", HALF);
  const got = await act(work, { type: "reload_code" });
  t.log?.(`  reloaded: ${JSON.stringify(got)}`);
  await work.shows(later, "the chat loaded anew", HALF);
  // The first one is ended by the chat: what it held is free, what it reported stays.
  await work.chat.say("Stop her.", [{ call: "agent_ops", args: { op: "kill", ids: ["ag_01"] } }, rv({ op: "release", reviewer: "ag_01" }), says("She is stopped.")]);
  const had = work.of("review").length, sam = await work.worker("Sam", { review: true });
  await work.rest(sam, ["radio", "journey"]);
  await sam.ends();
  assert.equal(work.of("review").length - had, 5, "something was reviewed twice, or not at all");
  await work.shows(later, "the next one did the rest", { bar: null, sentence: "Reviewed: everything matches what you agreed." });
  await later.close();
}
