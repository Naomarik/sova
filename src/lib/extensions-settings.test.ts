import assert from "node:assert/strict";
import { test } from "node:test";
import { PLACE_WORDS, placeLines, reviewTitle } from "./extensions-settings";
import { SCREEN_PLACES } from "../../shared/extension-offers";

test("the review's title says what it does, in the extension's own title", () => {
  assert.equal(reviewTitle("install", "Stand-in"), "Add Stand-in?");
  assert.equal(reviewTitle("approve", "Stand-in"), "Approve Stand-in?");
  assert.equal(reviewTitle("folder", "Stand-in"), "Use this folder for Stand-in?");
});

test("the review names each place on Sova's screens it adds to, one line each, in Sova's order", () => {
  assert.deepEqual(placeLines(["new-session", "reply"]), ["Adds lines under replies", "Adds a tab to New Session"]);
  assert.deepEqual(placeLines(undefined), []);
  assert.deepEqual(placeLines(["nope"]), [], "an unknown place never reaches the review");
  for (const p of SCREEN_PLACES) assert.ok(PLACE_WORDS[p], `${p} has its words`);
});
