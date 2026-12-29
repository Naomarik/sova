// A sidebar session row's own menu: what it offers a session and why a row can't run.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { SessionSummary } from "../../shared/protocol";
import type { ArchiveDrag } from "./drag-archive";
import { SCRATCH_IN_TERMINAL, SCRATCH_WORKING } from "../../shared/scratch-sessions";
import { archiveDragOf } from "./drag-archive";
import { dropTiles } from "./drag-overlay";
import { groupRefusal } from "./regions";
import { groupChoices, rowMenuOf } from "./session-context-menu";

const row = (over: Partial<SessionSummary> = {}) => ({ title: "Fix the build", archived: false, ...over }) as SessionSummary;
const ARCHIVES: ArchiveDrag = { kind: "archive" };
const NO_NOTE = { groupNote: null };

test("rowMenuOf: a self-named chat has no title rows; Regenerate waits on its own run, Reset says why it can't run", () => {
  assert.equal(rowMenuOf(row({ fixedName: "overseer" as SessionSummary["fixedName"] }), ARCHIVES, NO_NOTE).title, null);
  assert.equal(rowMenuOf(row({ fixedName: "overseer" as SessionSummary["fixedName"] }), ARCHIVES, NO_NOTE, true).title, null);
  const plain = rowMenuOf(row(), ARCHIVES, NO_NOTE).title!;
  assert.deepEqual([plain.regenerateDesc, plain.regenerateDisabled, plain.resetDisabled], ["A short name from what the session became.", "", "Not renamed."]);
  const renamed = rowMenuOf(row({ originalTitle: "first words" }), ARCHIVES, NO_NOTE).title!;
  assert.deepEqual([renamed.original, renamed.resetDisabled], ["first words", ""]);
  const running = rowMenuOf(row(), ARCHIVES, NO_NOTE, true).title!;
  assert.equal(running.regenerateDisabled, "Regenerating title…");
});

test("rowMenuOf: a compressed chat offers no Regenerate Title (its conversation isn't opened), and keeps Rename and Reset", () => {
  assert.equal(rowMenuOf(row(), ARCHIVES, NO_NOTE).title!.regenerate, true);
  assert.equal(rowMenuOf(row({ archived: true }), { kind: "none" }, NO_NOTE).title!.regenerate, true, "an archived chat still can");
  const packed = rowMenuOf(row({ archived: true, compressed: true, originalTitle: "first words" }), { kind: "none" }, NO_NOTE).title!;
  assert.equal(packed.regenerate, false);
  assert.deepEqual([packed.original, packed.resetDisabled], ["first words", ""], "Rename and Reset stay");
});

test("rowMenuOf: Archive and Move to Group refuse exactly what the drop panel refuses, in its words", () => {
  assert.deepEqual(rowMenuOf(row(), ARCHIVES, NO_NOTE).archive, { label: "Archive", act: "archive", disabled: "" });
  assert.deepEqual(rowMenuOf(row({ archived: true }), { kind: "none" }, NO_NOTE).archive, { label: "Unarchive", act: "unarchive", disabled: "" });
  assert.equal(rowMenuOf(row({ archived: true, compressed: true }), { kind: "none" }, NO_NOTE).archive.act, "unarchive", "Unarchive unpacks a compressed chat");
  assert.equal(rowMenuOf(row({ archived: true, compressed: true, moved: { to: "Laptop" } as never }), { kind: "none" }, NO_NOTE).archive.act, null, "a moved chat's compressed safety copy: Move Back, never Unarchive");
  assert.deepEqual(rowMenuOf(row(), { kind: "blocked", reason: "its turn is running" }, NO_NOTE).archive, { label: "Archive", act: null, disabled: "Can't archive: its turn is running" });
  assert.equal(rowMenuOf(row(), { kind: "none" }, NO_NOTE).archive.disabled, "Already in the Archive.");
  const note = "Groups hold this host's sessions only. That one lives on box.";
  assert.equal(rowMenuOf(row(), ARCHIVES, { groupNote: note }).moveDisabled, note);
  assert.equal(rowMenuOf(row(), ARCHIVES, { groupNote: "Organization sessions stay with their project." }).moveDisabled, "Organization sessions stay with their project.");
  assert.equal(rowMenuOf(row(), ARCHIVES, NO_NOTE).moveDisabled, "");
  assert.deepEqual(
    groupChoices({ remove: { name: "Work" }, groups: [{ id: "g1", name: "Work", count: 2, current: true, disabled: null }, { id: "g2", name: "Play", count: 0, current: false, disabled: note }] }),
    [
      { id: null, name: "No group", current: false, disabled: "" },
      { id: "g1", name: "Work", current: true, disabled: "" },
      { id: "g2", name: "Play", current: false, disabled: note },
    ],
  );
});

test("rowMenuOf: a scratch session has Delete in Archive's place, disabled with the server's words while it works, and no Transport", () => {
  const scratch = row({ scratch: true, origin: "web", live: null, path: "/s/x.jsonl" });
  const drag = archiveDragOf(scratch);
  assert.deepEqual(drag, { kind: "none" }, "never archived: nothing for the Archive tile");
  const tiles = dropTiles({ path: scratch.path, title: scratch.title, groupId: null, groupRefusal: groupRefusal(scratch), orgProject: null, archivedProject: null, peer: null, archive: drag, archived: false, scratch: true }, [], new Map());
  assert.equal(tiles.archiveShown, false, "no Archive tile");
  const m = rowMenuOf(scratch, drag, tiles);
  assert.deepEqual(m.archive, { label: "Delete", act: "delete", disabled: "" });
  assert.equal(m.transport, false);
  assert.equal(m.moveDisabled, "", "Move to Group… is any session's");
  assert.deepEqual(rowMenuOf({ ...scratch, busy: true }, drag, tiles).archive, { label: "Delete", act: null, disabled: SCRATCH_WORKING });
  assert.deepEqual(rowMenuOf({ ...scratch, workers: { working: 2, total: 3 } }, drag, tiles).archive, { label: "Delete", act: null, disabled: SCRATCH_WORKING }, "a helper working");
  assert.deepEqual(rowMenuOf({ ...scratch, live: { pid: 1, status: "idle" } }, drag, tiles).archive, { label: "Delete", act: null, disabled: SCRATCH_IN_TERMINAL });
  // An ordinary row is unchanged.
  assert.equal(rowMenuOf(row(), ARCHIVES, NO_NOTE).transport, true);
});
