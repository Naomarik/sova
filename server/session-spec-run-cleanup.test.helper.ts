// A step that happened stays ticked, whatever goes: one file of a draft whose folder stands, a folder caught while it is being
// deleted, work removed before any review, and a chat from before a piece of work had a record of its own.
// The journeys that clean up after a landing and go on elsewhere are in session-spec-run-optional.test.helper.ts.
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { type Now, Reviewed, rv } from "./session-spec-review-work.test.helper";
import { SPEC_KEPT } from "./harness/state-kinds";
import { readBranch } from "./harness/pi/reader";
import { stateView } from "./harness/state-view";
import { copiesToSave } from "./spec-kept-copies.test.helper";
import { agreedOf, plain, says, Tab, type Target, text, until } from "./session-spec-run.test.helper";
import { answered, chat, KEPT_WITH, LANDED, type Left, shown, START } from "./session-spec-run-optional.test.helper";

const NAMES = ["ferry", "canoe"], KEPT = "No landing is on record. What you agreed is kept with this chat.";
/** Work with a list, a first wording, a division, two reports and a result for each promise; nobody reviewed it. */
async function built(t: Target, name: string): Promise<Reviewed> {
  const work = new Reviewed(await chat(t), name, NAMES);
  await work.listed3();
  await work.chat.say("Write them, divide them, build them.", [...NAMES.map((n) => work.edit(plain(n), agreedOf(n))), work.draftTool("first-wording"), work.division({ ferry: "Ferry builder (all)", canoe: "Canoe builder (all)" }),
    work.code(NAMES, "Ferry and canoe"), work.report("Ferry builder", "ferry", "yes"), work.report("Canoe builder", "canoe", "yes"), rv({ op: "result", results: NAMES.map((n) => ({ id: `§app.boat/${n}` as const, result: "met" as const })) }), says("Built.")]);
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
  assert.doesNotMatch(await text(tab.root), /went with the draft|No review on record yet/, when);
}
/** What `git worktree remove` takes of a draft, in its order. */
const REMOVAL = ["reports", "first-wording", "agreed.md", "spec/claims/app/boat.md", "spec", "base", "draft.json", ""];
const keptLine = (tab: Tab) => tab.section("agreed").getByText(/Kept with this chat on /).count();

/** One part after another is deleted, emptied or can't be read, and put back; then the folder goes, file by file. */
export async function partsGone(t: Target): Promise<Left> {
  const work = await built(t, "parts-gone");
  const rita = await work.worker("Rita", { review: true });
  await work.rest(rita, [...NAMES, "A1", "A2", "journey"]);
  await rita.ends();
  await work.chat.say("Mark it.", [rv({ op: "write_open" }), ...work.notes(NAMES), work.done(), says("Marked done.")]);
  const tab = await Tab.open(t, work.chat.path), dots = "A● P● V● B● C● M● L○", sentence = "Reviewed: everything matches what you agreed.", check = "Reviewed · 2 promises match the code";
  const { facts } = await work.shows(tab, "all of it there", { dots, sentence, check }), same: Partial<Now> = { dots, sentence, check, facts };
  assert.equal(await keptLine(tab), 0);
  const REPORTS = ["reports/Ferry-builder.md", "reports/Canoe-builder.md"], DIVISION = ["reports/division.md"], LIST = ["agreed.md"];
  const cases: [what: string, files: string[], ways: Way[], changes: Record<string, string>, team?: string][] = [
    ["the division", DIVISION, ["deleted", "emptied"], { divided: "Not kept" }, "2 reports"],
    ["the division", DIVISION, ["unreadable"], { divided: "Can't be read" }, "2 reports"],
    ["one report", REPORTS.slice(0, 1), ["deleted"], {}, "1 report"],
    ["every report", REPORTS, ["deleted"], {}, "Not kept"],
    ["the list", LIST, ["deleted", "emptied"], {}],
    ["the list", LIST, ["unreadable"], { agreed: "Can't be read" }],
    ["the promises", ["spec/claims/app/boat.md"], ["unreadable"], {}],
  ];
  for (const [what, files, ways, changes, team] of cases) for (const way of ways) {
    const when = `${what} ${way}, the folder there`, back = takeAway(work.dir, files, way);
    try {
      await tab.refresh();
      // No dot moves: the words under a step say what is gone.
      await work.shows(tab, when, what === "the promises" ? { dots } : { ...same, facts: { ...facts, ...changes } });
      if (team) assert.equal(await tab.meta("team"), team, when);
      await nothingWent(tab, when);
      if (what === "the list") assert.equal(await keptLine(tab), way === "unreadable" ? 0 : 1, `${when}: a kept copy says that it is one`);
      if (what === "the list" && way !== "unreadable") await until(`${when}: the list as kept`, async () => (await tab.section("agreed").locator("[data-line]").count()) === 2);
    } finally { back(); }
    await tab.refresh();
    await work.shows(tab, `${what} is back`, same);
    assert.equal(await keptLine(tab), 0, `${what} is back: the draft's own list`);
  }

  // As `git worktree remove` does it: the list before the promises and draft.json. Seen after each of them.
  for (const gone of REMOVAL) {
    rmSync(`${work.dir}/${gone}`, { recursive: true, force: true });
    await tab.refresh();
    const when = `the folder being deleted, ${gone || "the draft's own"} gone`;
    await work.shows(tab, when, { dots });
    assert.equal(await tab.root.locator(".spec-piece").count(), 1, `${when}: the block is there`);
    if (existsSync(`${work.dir}/draft.json`)) await nothingWent(tab, when);
  }
  work.remove();
  const last = await work.shows(tab, "then the whole worktree", { dots, check, sentence: KEPT, entries: {}, chip: "", rows: { ferry: "Draft unavailable", canoe: "Draft unavailable" }, results: {} });
  await tab.shot("51-parts-gone-cleaned-up");
  await tab.close();
  return { work, last };
}

/** Removed before any review, mark or landing: what builders recorded stays. */
export async function goneBeforeCheck(t: Target): Promise<Left> {
  const work = await built(t, "before-check"), tab = await Tab.open(t, work.chat.path), facts = { agreed: "2 lines", promises: "2 promises · first wording saved", divided: "On record", built: "2 of 2 promises recorded as met", check: "None on record yet", marked: "", landed: "" };
  await work.shows(tab, "built, not reviewed", { dots: "A● P● V● B● C○ M○ L○", facts });
  assert.ok(work.recordFile, "known while its folder is there");
  work.remove();
  const { check: _, ...kept } = facts;
  const last = await work.shows(tab, "gone before any review", { dots: "A● P● V● B● M○ L○", facts: { ...kept, promises: "2 promises · first wording not kept", divided: "Not kept" }, check: null, sentence: KEPT, entries: {}, chip: "", rows: { ferry: "Draft unavailable", canoe: "Draft unavailable" }, results: { ferry: "Met (Chat)", canoe: "Met (Chat)" } });
  await tab.close();
  return { work, last };
}

/** A chat as one from before a piece of work had a record left it: the copies of its draft are its own entries, the check was a
 * report, and its card names a draft alone and no difference. Landed and cleaned up; `restart` comes before anyone reads it. */
export async function olderChat(t: Target, restart: () => Promise<void>) {
  const { work, tab } = await shown(t, "older", ["depth", "speed"]);
  await work.chat.say("al_1: 1a. Go ahead with that.", [answered(work, "accept"), () => work.recorded("q1"), rv({ op: "write_open" }), ...work.notes(["depth"]), says("The depth stays.")]);
  await work.lands(tab);
  await work.shows(tab, "landed, one left open", { dots: `${START} M● L● (D○ F○)` });
  await tab.close();
  mkdirSync(`${work.dir}/reports`, { recursive: true });
  writeFileSync(`${work.dir}/reports/check.md`, "# Check\n\nMatches 0 of 2.\n");
  const copies = copiesToSave({ session: work.chat.id, cwd: t.project, state: stateView(await readBranch(work.chat.path)) });
  assert.equal(copies.length, 1, "what such a chat saved of its draft");
  work.remove();
  rmSync(work.recordFile);
  const lines = work.chat.text().trimEnd().split("\n").map((l) => JSON.stringify(JSON.parse(l, (key, v) => (key === "finding" && /^find_/.test(v) ? undefined : key === "differences" && v?.draft ? { draft: v.draft } : key === "mark" && v?.covers ? { ...v, path: undefined, covers: undefined } : v))));
  for (const data of copies) lines.push(JSON.stringify({ type: "custom", customType: SPEC_KEPT.type, data, id: `kept${lines.length}`, parentId: JSON.parse(lines.at(-1)!).id, timestamp: new Date().toISOString() }));
  writeFileSync(work.chat.path, `${lines.join("\n")}\n`);
  await restart();
  const before = work.chat.text(), old = await Tab.open(t, work.chat.path);
  await work.shows(old, "an older chat, opened again", { dots: `${START} M● L● (D○ F○)`, sentence: `${LANDED}${KEPT_WITH}`, check: "Report not kept", left: "1 not answered. You can still answer it.",
    entries: { "The depth": "Answered: Keep it as built · It isn't known whether this was applied.", "The speed": "Left open" }, rows: { depth: "Landed", speed: "Landed" } });
  assert.match(await text(await old.unfold("agreed")), /Kept with this chat on/);
  await old.shot("53-an-older-chat");
  await old.close();
  assert.equal(work.chat.text(), before, "opening and reading wrote nothing");
}
