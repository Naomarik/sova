// What is put back: a chat that goes back to before it took its done mark back, and a draft whose own files go missing.
import assert from "node:assert/strict";
import { chmodSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Reviewed, rv } from "./session-spec-review-work.test.helper";
import { call, LiveChat, says, Tab, type Target, text, until } from "./session-spec-run.test.helper";

const LOST = "This draft's own file is missing or can't be read, so its review can't be shown. Put draft.json back.";
const START = "A● P● B● C●", MATCHES = "Reviewed: everything matches what you agreed.";
/** One promise, built and reviewed: it matches. */
async function whole(t: Target, name: string, promise: string) {
  const work = new Reviewed(await LiveChat.start(t, t.project, ["spec", "align"]), name, [promise]);
  await work.listed3();
  await work.written();
  await work.builds();
  const rita = await work.worker("Rita", { review: true });
  await work.rest(rita, [promise, "A1", "journey"]);
  await rita.ends();
  return work;
}

/** Marked, taken back, and the chat goes back to before it took it back: its messages have the mark and not the taking back. */
export async function takenBack(t: Target) {
  const work = await whole(t, "taken-back", "sound"), tab = await Tab.open(t, work.chat.path), rows = { sound: "Matches" };
  await work.chat.say("Mark it.", [rv({ op: "write_open" }), ...work.notes(work.names), work.done(), says("Marked done.")]);
  await work.shows(tab, "marked", { dots: `${START} M● L○`, chip: "Ready to land", rows, sentence: MATCHES });
  const back = await work.chat.say("Wait, something is off.", [{ call: "worktree", args: { action: "undone", path: work.tree } }, says("I took the mark back.")]);
  const open = { dots: `${START} M○ L○`, chip: "Not marked done", rows, sentence: MATCHES };
  await work.shows(tab, "taken back", open);
  const record = readFileSync(work.recordFile, "utf8"), words = () => tab.page.locator("#transcript").innerText();
  await call(t, "POST", `/api/chat/action?path=${encodeURIComponent(work.chat.path)}&wait=20000`, { type: "rewind", entryId: back });
  // The thread is blank for a moment while it is drawn anew.
  await until("the chat went back, and still says that it marked it", async () => { const now = await words(); return /Marked done\./.test(now) && !/I took the mark back/.test(now); });
  await tab.refresh();
  await work.shows(tab, "gone back to before that", open);
  await tab.shot("C1-taken-back");
  assert.equal(readFileSync(work.recordFile, "utf8"), record, "going back wrote to the record");
  await work.chat.say("No, it is fine.", [work.done(), says("Marked done again.")]);
  await work.shows(tab, "marked again", { dots: `${START} M● L○`, chip: "Ready to land", rows, sentence: MATCHES });
  await tab.close();
}

/** Once all is reviewed the agreed list is deleted, then draft.json is deleted, emptied, cut short or not readable: the mark waits
 * until it is back and says so. Without the list the tab goes on with the kept one; without draft.json the block says that and
 * claims nothing, and what is on record of the work made there has a line of its own, with its steps as they were. */
export async function filesGone(t: Target) {
  const work = await whole(t, "files-gone", "depth"), tab = await Tab.open(t, work.chat.path), rows = { depth: "Matches" };
  await work.chat.say("Note it.", [rv({ op: "write_open" }), ...work.notes(work.names), says("Noted.")]);
  const open = { dots: `${START} M○ L○`, rows, sentence: MATCHES }, lines = async () => (await (await tab.unfold("agreed")).locator("[data-line]").allInnerTexts()).map((x) => x.replace(/\s+/g, " ").trim());
  await work.shows(tab, "reviewed", open);
  const agreed = await lines();
  assert.match(agreed[0]!, /^A1 .*the depth is in numbers too/);
  const json = join(work.dir, "draft.json"), list = join(work.dir, "agreed.md"), UNREADABLE = /its draft\.json can't be read/;
  const states: [what: string, file: string, act: (had: Buffer) => void, refused: RegExp][] = [
    ["no agreed list", list, () => rmSync(list), /its agreed list is gone: put agreed\.md back/],
    ["no draft.json", json, () => rmSync(json), /has lost its draft\.json, so Sova can't tell whether its work was reviewed: put it back/],
    ["draft.json emptied", json, () => writeFileSync(json, ""), UNREADABLE],
    ["draft.json cut short", json, (had) => writeFileSync(json, had.subarray(0, 40)), UNREADABLE],
    ["draft.json not readable", json, () => chmodSync(json, 0), UNREADABLE],
  ];
  for (const [what, file, act, refused] of states) {
    const had = readFileSync(file);
    act(had);
    await work.refusedMark(refused);
    await tab.refresh();
    if (file === list) {
      await work.shows(tab, what, { ...open, check: "Reviewed · 1 promise matches the code", bar: null, chip: "Not marked done" });
      assert.match(await text(tab.section("agreed")), /Kept with this chat/, "nothing says that this is the kept list");
    } else {
      // Whose the recorded promises are nobody can say, so none is listed as this draft's.
      await work.shows(tab, what, { dots: "", sentence: LOST, rows: {}, chip: "Not marked done", bar: null, check: null });
      assert.match(await text(tab.section("promises")), /^Promises Can't be read Can't be read: /, what);
      assert.deepEqual((await work.earlier(tab)).map((e) => e.dots), [open.dots], `${what}: what happened stays ticked, on its own line`);
    }
    assert.deepEqual(await lines(), agreed, `${what}: what was agreed went with it`);
    await tab.shot(`C2-${what.replace(/\W/g, "-")}`);
    if (existsSync(file)) chmodSync(file, 0o644);
    writeFileSync(file, had);
  }
  await work.chat.say("Mark it.", [work.done(), says("Marked done.")]);
  await tab.refresh();
  await work.shows(tab, "put back and marked", { ...open, dots: `${START} M● L○`, chip: "Ready to land" });
  assert.deepEqual(await lines(), agreed);
  await tab.close();
}
