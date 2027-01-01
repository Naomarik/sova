// What is put back: a chat that goes back to before it took its done mark back, and a draft whose own files go missing.
import assert from "node:assert/strict";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Reviewed, rv } from "./session-spec-review-work.test.helper";
import { call, LiveChat, says, Tab, type Target, text, until } from "./session-spec-run.test.helper";

const START = "A● P● B● C●", MATCHES = "Reviewed: it matches.";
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
  await until("the chat went back", async () => !/I took the mark back/.test(await words()));
  assert.match(await words(), /Marked done\./, "the chat still says that it marked it");
  await tab.refresh();
  await work.shows(tab, "gone back to before that", open);
  await tab.shot("C1-taken-back");
  assert.equal(readFileSync(work.recordFile, "utf8"), record, "going back wrote to the record");
  await work.chat.say("No, it is fine.", [work.done(), says("Marked done again.")]);
  await work.shows(tab, "marked again", { dots: `${START} M● L○`, chip: "Ready to land", rows, sentence: MATCHES });
  await tab.close();
}

/** The agreed list, then the draft's own draft.json, deleted once all is reviewed: the mark waits until it is back and says so, and
 * the tab goes on showing what was agreed and that it was reviewed. */
export async function filesGone(t: Target) {
  const work = await whole(t, "files-gone", "depth"), tab = await Tab.open(t, work.chat.path), rows = { depth: "Matches" };
  await work.chat.say("Note it.", [rv({ op: "write_open" }), ...work.notes(work.names), says("Noted.")]);
  const open = { dots: `${START} M○ L○`, rows, sentence: MATCHES }, lines = async () => (await (await tab.unfold("agreed")).locator("[data-line]").allInnerTexts()).map((x) => x.replace(/\s+/g, " ").trim());
  await work.shows(tab, "reviewed", open);
  const agreed = await lines();
  assert.match(agreed[0]!, /^A1 .*the depth is in numbers too/);
  for (const [file, why] of [["agreed.md", /its agreed list is gone: put agreed\.md back/], ["draft.json", /has lost its draft\.json, so Sova can't tell whether its work was reviewed: put it back/]] as const) {
    const at = join(work.dir, file), had = readFileSync(at);
    rmSync(at);
    await work.refusedMark(why);
    await tab.refresh();
    if (file === "agreed.md") {
      await work.shows(tab, "no agreed list", { ...open, check: "Reviewed · 1 matches", bar: null, chip: "Not marked done" });
      assert.match(await text(tab.section("agreed")), /Kept with this chat/, "nothing says that this is the kept list");
    } else {
      // Its list still tells which work it is: what was built and reviewed stays ticked, and the row says what can't be read.
      await work.shows(tab, "no draft.json", { dots: open.dots, rows: { depth: "Draft unavailable" }, bar: null, chip: "Not marked done" });
    }
    assert.deepEqual(await lines(), agreed, `what was agreed went with ${file}`);
    await tab.shot(`C2-no-${file.replace(".", "-")}`);
    writeFileSync(at, had);
  }
  await work.chat.say("Mark it.", [work.done(), says("Marked done.")]);
  await tab.refresh();
  await work.shows(tab, "put back and marked", { ...open, dots: `${START} M● L○`, chip: "Ready to land" });
  assert.deepEqual(await lines(), agreed);
  await tab.close();
}
