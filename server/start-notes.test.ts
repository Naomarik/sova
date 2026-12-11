// A failed start's words (server/start-notes.ts): a slow start says it was still starting and, while the merge queue
// checks a branch, why; a worker's failure names the cause, the share agents had, and asks for another try.
import assert from "node:assert/strict";
import { test } from "node:test";
import { coresWord, slowStartText, workerStartFailedText } from "./start-notes";

test("a slow start says it was still starting, and why when the checks went first", () => {
  assert.equal(slowStartText({ seconds: 60, holding: false }), "Its process was still starting after 60 s.");
  assert.equal(slowStartText({ seconds: 60 }), "Its process was still starting after 60 s.");
  assert.equal(
    slowStartText({ seconds: 60, holding: true }),
    "Its process was still starting after 60 s: the merge queue is checking a branch, and its checks go first.",
  );
  assert.equal(slowStartText({ seconds: 60.4, holding: true }), "Its process was still starting after 60 s: the merge queue is checking a branch, and its checks go first.");
});

test("a worker's failed start names the cause and asks for another try", () => {
  assert.equal(
    workerStartFailedText("it could not start its process (no hello)", null),
    "The worker's process did not start: it could not start its process (no hello). Try again shortly.",
  );
  assert.equal(
    workerStartFailedText("it could not start its process (no hello).", { cores: 21 }),
    "The worker's process did not start: it could not start its process (no hello). The merge queue is checking a branch, so agents get at most 21 cores. Try again shortly.",
  );
});

test("a share of one core reads singular, and a non-finite share says nothing of cores", () => {
  assert.equal(
    workerStartFailedText("it stopped", { cores: 1 }),
    "The worker's process did not start: it stopped. The merge queue is checking a branch, so agents get at most 1 core. Try again shortly.",
  );
  assert.equal(workerStartFailedText("it stopped", { cores: Number.NaN }), "The worker's process did not start: it stopped. Try again shortly.");
});

test("a worker's failure with no cause still says what to do", () => {
  assert.equal(workerStartFailedText("   ", null), "The worker's process did not start. Try again shortly.");
});

test("a share prints exactly as placed: never rounded to 0, never rounded past the cap", () => {
  assert.deepEqual([1, 2, 21, 7.5, 0.75].map(coresWord), ["1 core", "2 cores", "21 cores", "7.5 cores", "0.75 cores"]);
  assert.equal(
    workerStartFailedText("it stopped", { cores: 0.75 }),
    "The worker's process did not start: it stopped. The merge queue is checking a branch, so agents get at most 0.75 cores. Try again shortly.",
  );
});
