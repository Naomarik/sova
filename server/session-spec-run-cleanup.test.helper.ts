// A step that happened stays ticked, whatever goes: one file of a draft whose folder stands, a folder caught while it is being
// deleted, work removed before any check, and a chat saved before a copy said as much (§app.subagents-pane/spec-tab-work, -kept).
// The journeys that clean up after a landing and come back are in session-spec-run-optional.test.helper.ts.
import assert from "node:assert/strict";
import { chmodSync, cpSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { BUILT, chat, KEPT_WITH, keptOf, LANDED, linkLands, type Reopen, type Seen, Settling } from "./session-spec-run-optional.test.helper";
import { agreedOf, LiveChat, plain, says, Tab, type Target, text, until } from "./session-spec-run.test.helper";

const NAMES = ["ferry", "canoe"];
/** Work with a list, a first wording, a division and two reports that both say met; nothing checked it. */
async function built(t: Target, name: string): Promise<Settling> {
  const work = new Settling(await chat(t), name, NAMES);
  await work.start();
  await work.writeList();
  await work.chat.say("Write them, divide them, build them.", [...NAMES.map((n) => work.edit(plain(n), agreedOf(n))), work.draftTool("first-wording"), work.division({ ferry: "Ferry builder (all)", canoe: "Canoe builder (all)" }),
    work.code(NAMES, "Ferry and canoe"), work.report("Ferry builder", "ferry", "yes"), work.report("Canoe builder", "canoe", "yes"), says("Built.")]);
  return work;
}

type Way = "deleted" | "emptied" | "unreadable";
/** Take files of the draft away in one `way`; answers what puts them back as they were. */
function takeAway(dir: string, files: string[], way: Way): () => void {
  const had = files.map((f) => ({ path: `${dir}/${f}`, text: readFileSync(`${dir}/${f}`, "utf8"), s: statSync(`${dir}/${f}`) }));
  for (const { path } of had) way === "deleted" ? rmSync(path) : way === "emptied" ? writeFileSync(path, "") : chmodSync(path, 0);
  return () => { for (const { path, text, s } of had) { if (way === "unreadable") chmodSync(path, s.mode); else writeFileSync(path, text); utimesSync(path, s.atime, s.mtime); } };
}
/** While the folder stands no sentence says that anything went with it. */
async function nothingWent(tab: Tab, when: string) {
  for (const key of ["team", "check", "agreed"]) if (await tab.section(key).locator("button.spec-fold").count()) await tab.unfold(key);
  assert.doesNotMatch(await text(tab.root), /went with the draft|None on record yet|No end check on record/, when);
}
/** What `git worktree remove` takes of a draft, in its order. */
const REMOVAL = ["reports/check.md", "reports", "first-wording", "agreed.md", "spec/claims/app/boat.md", "spec", "base", "draft.json", ""];
const keptLine = (tab: Tab) => tab.section("agreed").getByText(/Kept with this chat on /).count();

/** One part after another is deleted, emptied or can't be read, and put back; then the folder goes, file by file. */
export async function partsGone(t: Target): Promise<Reopen> {
  const work = await built(t, "parts-gone");
  await work.chat.say("Check it, and mark it.", [work.reports("Matches 2 of 2."), ...work.compares(NAMES, "updated", "Both are in numbers too."), ...work.notes(NAMES), work.done(), says("Marked done.")]);
  const tab = await Tab.open(t, work.chat.path), dots = "A● P● V● B● C● M● L○", sentence = "Checked. No open difference on record.";
  const whole = await work.shows(tab, "all of it there", { dots, sentence, check: "Report written", team: "2 reports" });
  const { facts, check, times } = whole, checkMeta = await tab.meta("check");
  assert.equal(await keptLine(tab), 0);
  const REPORTS = ["reports/Ferry-builder.md", "reports/Canoe-builder.md"], CHECK = ["reports/check.md"], DIVISION = ["reports/division.md"], LIST = ["agreed.md"];
  // The sentence goes by what is there now, as it did before: with no report, the counts.
  const counts = "2 promises changed, all checked.";
  const cases: [what: string, files: string[], ways: Way[], want: Partial<Seen>][] = [
    ["the check's report", CHECK, ["deleted", "emptied"], { sentence: counts, facts: { ...facts, check: "Report not kept" }, check: "Report not kept" }],
    ["the check's report", CHECK, ["unreadable"], { sentence: counts, facts: { ...facts, check: "Can't be read" }, check: "Can't be read" }],
    ["the division", DIVISION, ["deleted", "emptied"], { facts: { ...facts, divided: "Not kept" }, team: "2 reports" }],
    ["the division", DIVISION, ["unreadable"], { facts: { ...facts, divided: "Can't be read" } }],
    ["one report", REPORTS.slice(0, 1), ["deleted"], { facts: { ...facts, built: "1 of 2 promises reported" }, team: "1 report" }],
    ["every report", REPORTS, ["deleted"], { facts: { ...facts, built: "Reports not kept" } }],
    ["the reports and the division", [...REPORTS, ...DIVISION], ["deleted"], { facts: { ...facts, built: "Reports not kept", divided: "Not kept" }, team: "Not kept" }],
    ["the list", LIST, ["deleted", "emptied"], { facts }],
    ["the list", LIST, ["unreadable"], { facts: { ...facts, agreed: "Can't be read" } }],
    ["the promises", ["spec/claims/app/boat.md"], ["unreadable"], {}],
  ];
  for (const [what, files, ways, want] of cases) for (const way of ways) {
    const when = `${what} ${way}, the folder there`, back = takeAway(work.dir, files, way);
    try {
      await tab.refresh();
      // No dot moves: the words under a step say what is gone.
      const got = await work.shows(tab, when, { dots, ...(what === "the promises" ? {} : { sentence }), ...want });
      if (what !== "the check's report") assert.equal(got.times.check, times.check, `${when}: the check's time`);
      else if (way !== "unreadable") assert.equal(got.times.check, times.check, `${when}: its saved time`);
      await nothingWent(tab, when);
      if (what === "the list") assert.equal(await keptLine(tab), way === "unreadable" ? 0 : 1, `${when}: the chat's own copy says that it is one`);
      if (what === "the list" && way !== "unreadable") await until(`${when}: the list as kept`, async () => (await tab.section("agreed").locator("[data-line]").count()) === 4);
      if (what === "one report") assert.equal(await tab.section("team").locator('[data-report="Ferry builder"]').count(), 0, `${when}: it isn't listed`);
      if (what === "every report" || what === "the reports and the division") await tab.shot(`50-${what.replaceAll(" ", "-")}-gone`);
    } finally { back(); }
    await tab.refresh();
    await work.shows(tab, `${what} is back`, { dots, sentence, facts, check, team: "2 reports" });
    assert.equal(await tab.meta("check"), checkMeta);
    assert.equal(await keptLine(tab), 0, `${what} is back: the draft's own list`);
  }

  // As `git worktree remove` does it: the newest first, the list before the promises and draft.json. Seen after each of them.
  for (const gone of REMOVAL) {
    rmSync(`${work.dir}/${gone}`, { recursive: true, force: true });
    await tab.refresh();
    const when = `the folder being deleted, ${gone || "the draft's own"} gone`;
    await work.shows(tab, when, { dots });
    assert.equal(await tab.root.locator(".spec-piece").count(), 1, `${when}: the block is there`);
    // With neither its list nor its draft.json nothing says whose folder it is: the draft counts as gone.
    if (existsSync(`${work.dir}/draft.json`)) await nothingWent(tab, when);
  }
  // The rest of the worktree: a clean-up like any other, though nothing landed.
  work.remove();
  const after = { ...keptOf(whole), entries: {}, sentence: "No landing is on record. What you agreed is kept with this chat." };
  await work.shows(tab, "then the whole worktree", after);
  await tab.shot("51-parts-gone-cleaned-up");
  await tab.close();
  return { path: work.chat.path, name: work.name, names: work.names, cards: true, want: after };
}

/** Removed before any check, mark or landing: reports were there, and nobody knows whether all of them said met. The one dash there is. */
export async function goneBeforeCheck(t: Target): Promise<Reopen> {
  const work = await built(t, "before-check"), tab = await Tab.open(t, work.chat.path);
  const before = await work.shows(tab, "built and reported, not checked", { dots: "A● P● V● B● C○ M○ L○", facts: { agreed: "3 lines · 1 replaced", promises: "2 promises · first wording saved", divided: "On record", built: "2 of 2 promises reported", check: "None on record yet", marked: "", landed: "" } });
  // Nothing has proven it yet, so it goes by the reports: with one of them blank or shut nobody knows any more, and Built has its dash.
  const one = ["reports/Ferry-builder.md"], again = () => work.shows(tab, "the report is back", { dots: before.dots, facts: before.facts, team: before.team });
  for (const [way, said] of [["unreadable", "Can't be read"], ["emptied", "Reports not kept"]] as const) {
    const back = takeAway(work.dir, one, way), when = `one report ${way}, nothing checked`;
    try {
      await tab.refresh();
      await work.shows(tab, when, { dots: "A● P● V● B– C○ M○ L○", facts: { ...before.facts, built: said }, closed: `Built · ${said}` });
      if (way === "unreadable") await tab.shot("54-a-report-cant-be-read");
    } finally { back(); }
    await tab.refresh();
    await again();
  }
  // One just begun, with its title alone, is there to read: the count says how far it is.
  const back = takeAway(work.dir, one, "emptied");
  writeFileSync(`${work.dir}/${one[0]}`, "# Ferry builder\n");
  await tab.refresh();
  await work.shows(tab, "one report just begun", { dots: "A● P● V● B○ C○ M○ L○", facts: { ...before.facts, built: "1 of 2 promises reported" } });
  back();
  await tab.refresh();
  await again();
  work.remove();
  // Nothing is owed any more, so nothing is said of a check nobody made.
  const { check: _, ...facts } = keptOf(before).facts;
  const want: Partial<Seen> = { dots: "A● P● V● B– M○ L○", facts, closed: "Built · Reports not kept", team: "Not kept", check: null, sentence: "No landing is on record. What you agreed is kept with this chat.", entries: {} };
  await work.shows(tab, "gone before any check", want);
  await tab.shot("52-gone-before-a-check");
  await tab.close();
  return { path: work.chat.path, name: work.name, names: work.names, cards: true, want };
}

/** Cards off, so the check's report alone says that there is anything to look at: whatever becomes of it, the way to the chat's
 * reply stays where it was, up to the landing in the optional block and after it in the section. */
export async function cardsOffPartsGone(t: Target): Promise<Reopen> {
  const NAME = ["clock"], words = "The clock is in words only", CHECK = ["reports/check.md"], block = "The end check has run · optional";
  const work = new Settling(await chat(t, ["spec"]), "cards-off-parts", NAME, false);
  // Not marked yet: only the report's time says which reply it is.
  await work.checked({ mark: false, words: `1. ${words}. a. Keep it. b. Change it. You may leave it.` });
  const tab = await Tab.open(t, work.chat.path);
  const goes = async (when: string, want: Partial<Seen>, gone: Partial<Seen>, ways: Way[], meanwhile?: () => Promise<void>) => {
    const whole = await work.shows(tab, when, want);
    await linkLands(tab, words);
    for (const way of ways) {
      const back = takeAway(work.dir, CHECK, way);
      try {
        await meanwhile?.();
        await tab.refresh();
        await work.shows(tab, `${when}, the report ${way}`, { dots: whole.dots, block: whole.block, meta: whole.meta, ...gone });
        await linkLands(tab, words);
      } finally { back(); }
      await tab.refresh();
      await work.shows(tab, `${when}, the report is back`, { ...want, meta: whole.meta });
    }
    return whole;
  };
  const open = { dots: `${BUILT} M○ L○`, sentence: "The end check has run. Any differences come in the chat's reply.", block }, counts = "1 promise written.";
  await goes("checked, cards off", open, { sentence: counts }, ["deleted", "emptied"]);
  // A turn meanwhile: the chat's newest copy knows of no report, an older one does.
  await goes("checked, and the chat goes on", open, { sentence: counts }, ["deleted"], () => work.chat.say("Anything else?", [says("Nothing else.")]).then(() => {}));
  // Its folder caught while it is being deleted, seen after each part, then put back.
  const spare = mkdtempSync(`${tmpdir()}/spare-`);
  cpSync(work.dir, spare, { recursive: true, preserveTimestamps: true });
  for (const gone of REMOVAL) {
    rmSync(`${work.dir}/${gone}`, { recursive: true, force: true });
    await tab.refresh();
    await work.shows(tab, `cards off, the folder being deleted, ${gone || "the draft's own"} gone`, { dots: open.dots, block });
    await linkLands(tab, words);
  }
  cpSync(spare, work.dir, { recursive: true, preserveTimestamps: true });
  rmSync(spare, { recursive: true });
  await tab.refresh();
  await work.shows(tab, "cards off, the folder is back", open);
  await work.chat.say("Mark it.", [...work.compares(NAME, "updated", "It says what is built."), ...work.notes(NAME), work.done(), says("Marked done.")]);
  await goes("marked with no count, cards off", { dots: `${BUILT} M● L○`, sentence: "Checked. No open difference on record.", block }, { sentence: "1 promise changed and checked." }, ["deleted", "emptied"]);
  await work.lands(tab, "clock", "agreed");
  await goes("landed, cards off", { dots: `${BUILT} M● L●`, sentence: LANDED, block: null }, { sentence: LANDED }, ["deleted"]);
  const later = await work.goes(tab, { dots: `${BUILT} M● L●`, sentence: `${LANDED}${KEPT_WITH}` });
  return { ...later, reply: words };
}

/** The same chats as one saved before a copy held more than the list and which files there were. The server is not running them. */
export async function asOldCopies(t: Target, was: Reopen) {
  const text = readFileSync(was.path, "utf8"), FIELDS = ["made", "rows", "edits", "moreRows"];
  let n = 0;
  const old = text.split("\n").map((line) => {
    if (!line.includes("sova-spec-kept")) return line;
    const e = JSON.parse(line, (key, v) => (key === "beside" && v ? Object.fromEntries(Object.entries(v).filter(([k]) => k !== "checkAt")) : v));
    for (const at of [e.data, e.data?.data]) if (at?.beside) { n++; for (const f of FIELDS) delete at[f]; }
    return JSON.stringify(e);
  }).join("\n");
  assert.ok(n > 1 && !/"checkAt"/.test(old), `the newer fields are out of ${n} copies`);
  writeFileSync(was.path, old);
  const work = new Settling(new LiveChat(t, was.path), was.name, was.names), tab = await Tab.open(t, was.path);
  // Which promises there were isn't in it, but the chat's own edits are on its record: every step stands as in a new copy.
  const got = await work.shows(tab, `${was.name}, as an older chat kept it`, { dots: was.want.dots!, facts: was.want.facts! });
  assert.equal(got.times.check, undefined, "and no time of the report");
  await tab.shot("53-an-older-chats-copy");
  await tab.close();
}

