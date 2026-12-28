import assert from "node:assert/strict";
import { test } from "node:test";
import { lastEditLine, modeLine, modeRuns, PLACE_WORDS, placeLines, rowModesLine } from "./extensions-settings";
import { removeQuestion, reviewTitle } from "../../shared/extension-questions";
import { SCREEN_PLACES } from "../../shared/extension-offers";

test("the review's title says what it does, in the extension's own title", () => {
  assert.equal(reviewTitle("install", "Stand-in"), "Add Stand-in?");
  assert.equal(reviewTitle("approve", "Stand-in"), "Approve Stand-in?");
  assert.equal(reviewTitle("folder", "Stand-in"), "Use this folder for Stand-in?");
});

test("Remove's question names the extension and what stays", () => {
  assert.equal(
    removeQuestion("Stand-in"),
    "Remove Stand-in? Its program stops and its key stops working. Old cards say it's no longer installed. Your folder stays.",
  );
});

test("the last edit is said by when it was, or that there is none yet", () => {
  const now = Date.parse("2026-02-01T02:00:00.000Z");
  assert.equal(lastEditLine("2026-02-01T01:55:00.000Z", now), "Last edit 5m ago.");
  assert.equal(lastEditLine(undefined, now), "No edits yet.");
});

test("the review names each place on Sova's screens it adds to, one line each, in Sova's order", () => {
  assert.deepEqual(placeLines(["new-session", "reply"]), ["Adds lines under replies", "Adds a tab to New Session"]);
  assert.deepEqual(placeLines(["session-tab"]), ["Adds a tab to the session pane"]);
  assert.deepEqual(placeLines(undefined), []);
  assert.deepEqual(placeLines(["nope"]), [], "an unknown place never reaches the review");
  for (const p of SCREEN_PLACES) assert.ok(PLACE_WORDS[p], `${p} has its words`);
});

test("the review names each mode an extension brings and every program it runs", () => {
  const t = (name: string) => ({ name, command: ["node", "./a b.mjs"] });
  const m = { id: "look", description: "", tools: [t("a"), t("b")], commands: [t("c")], hooks: [t("turn.ended")] };
  assert.equal(modeLine(m), "Brings the mode look: it runs 2 tools, 1 command and 1 hook.");
  assert.deepEqual(modeRuns(m).map((x) => x.name), ["a", "b", "c", "After each reply"]);
  assert.equal(modeRuns(m)[0]!.command, "node './a b.mjs'");
  assert.equal(modeLine({ ...m, tools: [], commands: [], hooks: [] }), "Brings the mode look: it gives the model instructions.");
  assert.equal(modeLine({ ...m, commands: [], hooks: [], approved: true }), "Brings the mode look: it runs 2 tools. You approved it before, so approving this covers it too: it is on again in every chat that had it on.");
  assert.deepEqual([rowModesLine(["a"]), rowModesLine(["a", "b", "c"])], ["Brings the mode a.", "Brings the modes a, b and c."]);
});
