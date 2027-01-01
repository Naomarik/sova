// Scratch sessions on the page: when Delete can run, and what it says (§app.session-list/scratch).
import assert from "node:assert/strict";
import { test } from "node:test";
import { SCRATCH_IN_TERMINAL, SCRATCH_WORKING } from "../../shared/scratch-sessions";
import { deleteAllConfirm, deleteAllText, deletedText, deleteFailedText, scratchDeleteBlock, startBeside } from "./scratch";

test("scratchDeleteBlock: open in a terminal, then mid-reply or a helper working, in the server's own words; idle runs", () => {
  assert.equal(scratchDeleteBlock({ live: null }), null);
  assert.equal(scratchDeleteBlock({ live: null, busy: false, workers: { working: 0, total: 2 } }), null, "helpers that are done don't block");
  assert.equal(scratchDeleteBlock({ live: { pid: 1, status: "idle" } }), SCRATCH_IN_TERMINAL);
  assert.equal(scratchDeleteBlock({ live: { pid: 1, status: "idle" }, busy: true }), SCRATCH_IN_TERMINAL, "the terminal is said first");
  assert.equal(scratchDeleteBlock({ live: null, busy: true }), SCRATCH_WORKING);
  assert.equal(scratchDeleteBlock({ live: null, workers: { working: 1, total: 1 } }), SCRATCH_WORKING);
});

test("one Delete says the title once it went, and the server's reason when it didn't", () => {
  assert.equal(deletedText("Try regex"), "Deleted “Try regex”.");
  assert.equal(deleteFailedText("Try regex", SCRATCH_WORKING), "Couldn't delete “Try regex”. The agent is working. Stop it first.");
});

test("Delete All's confirm: the count, no undo, how many are in groups, and how many stay working", () => {
  assert.deepEqual(deleteAllConfirm(4, 0, 0), {
    title: "Delete 4 scratch sessions?",
    button: "Delete 4 Scratch Sessions",
    body: "Their conversations and their folders go for good. There is no undo.",
    groups: null,
    stays: null,
  });
  const one = deleteAllConfirm(1, 0, 1);
  assert.deepEqual([one.title, one.button, one.body, one.groups], ["Delete 1 scratch session?", "Delete Scratch Session", "Its conversation and its folder go for good. There is no undo.", "It is in a group."]);
  assert.equal(deleteAllConfirm(4, 0, 1).groups, "1 of them is in a group and goes too.");
  assert.equal(deleteAllConfirm(4, 1, 2).groups, "2 of them are in groups and go too.");
  assert.equal(deleteAllConfirm(4, 1, 0).stays, "1 still working stays.");
  assert.equal(deleteAllConfirm(4, 2, 0).stays, "2 still working stay.");
  assert.equal(deleteAllConfirm(2, 2, 0).stays, "All of them are working, so nothing would be deleted now.");
  assert.equal(deleteAllConfirm(1, 1, 0).stays, "It is working, so nothing would be deleted now.");
});

test("Delete All's result: what went, then each one left and why", () => {
  assert.equal(deleteAllText({ deletedIds: [], refused: [] }), "No scratch sessions to delete.");
  assert.equal(deleteAllText({ deletedIds: ["a", "b", "c"], refused: [] }), "Deleted 3 scratch sessions.");
  assert.equal(deleteAllText({ deletedIds: ["a"], refused: [] }), "Deleted 1 scratch session.");
  const busy = { id: "x", path: "/x", title: "Long run", reason: SCRATCH_WORKING };
  assert.equal(deleteAllText({ deletedIds: ["a", "b"], refused: [busy] }), "Deleted 2 scratch sessions. “Long run” stays: The agent is working. Stop it first.");
  assert.equal(
    deleteAllText({ deletedIds: [], refused: [busy, { ...busy, id: "y", title: "Other" }, { ...busy, id: "z", reason: SCRATCH_IN_TERMINAL }] }),
    "Nothing was deleted. 3 stay: The agent is working. Stop it first. It is open in a terminal. Close it there first.",
  );
});

test("a new chat started from one (Run Again, a playbook in a new chat): from a scratch session a new scratch session, else in its folder", () => {
  assert.deepEqual(startBeside({ cwd: "/state/scratch/a", scratch: true }), { scratch: true }, "never its folder");
  assert.deepEqual(startBeside({ cwd: "/w/app" }), { cwd: "/w/app" });
  assert.equal(startBeside({ cwd: "" }), null, "no folder known yet");
  assert.equal(startBeside(undefined), null);
});
