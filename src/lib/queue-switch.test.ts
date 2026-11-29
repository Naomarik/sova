// The merge queue switch's words and how a press reads the server's answer (lib/queue-switch.ts).
import assert from "node:assert/strict";
import { test } from "node:test";
import { inLineWords, offLine, offParts, switchedWords, switchRefusal, turnOffWords } from "./queue-switch";

test("what's in line: each part that isn't zero, in order", () => {
  assert.equal(inLineWords({ waiting: 2, checking: 1 }), "2 in line, 1 checking");
  assert.equal(inLineWords({ waiting: 0, checking: 1 }), "1 checking");
  assert.equal(inLineWords({ waiting: 3, checking: 0 }), "3 in line");
  assert.equal(inLineWords({ waiting: 0, checking: 0 }), "Nothing in line");
});

test("the turn-off confirm says what goes, then what stays, and names each branch", () => {
  const w = turnOffWords({ waiting: 2, checking: 1, branches: ["feat/a", "feat/b", "feat/c"] });
  assert.equal(w.title, "Turn off the merge queue?");
  assert.match(w.line, /^2 in line, 1 checking\. Turning it off stops the check running now and takes them out of line\./);
  assert.match(w.line, /branches, commits and spec drafts stay/);
  assert.match(w.line, /doesn't put them back in line\.$/);
  assert.deepEqual(w.branches, ["feat/a", "feat/b", "feat/c"]);
  assert.equal(w.requests, null);
  // A request open on the host stays open, untouched: the confirm says so, by branch.
  assert.equal(turnOffWords({ waiting: 1, checking: 0, branches: ["feat/x"], openRequests: ["feat/x"] }).requests, "feat/x's request stays open on the host.");
  assert.equal(turnOffWords({ waiting: 2, checking: 0, branches: ["feat/x", "feat/y"], openRequests: ["feat/x", "feat/y"] }).requests, "feat/x's and feat/y's requests stay open on the host.");
  assert.equal(turnOffWords({ waiting: 3, checking: 0, branches: ["a", "b", "c"], openRequests: ["a", "b", "c"] }).requests, "a's, b's, and c's requests stay open on the host.");
  assert.equal(w.confirm, "Turn Off Queue");
  // Nothing checking: no check to stop; one branch reads as "it".
  const one = turnOffWords({ waiting: 1, checking: 0, branches: ["feat/a"] });
  assert.doesNotMatch(one.line, /stops the check/);
  assert.match(one.line, /takes it out of line/);
});

test("the off line names the target, as one line and as the banner's two sentences", () => {
  assert.equal(offLine("trunk"), "The merge queue is off for this project. Its chats merge branches into trunk themselves when you ask.");
  assert.deepEqual(offParts("main"), { title: "The merge queue is off for this project.", body: "Its chats merge branches into main themselves when you ask." });
});

test("a press's answer: on, off, off with branches taken out, nothing changed", () => {
  assert.equal(switchedWords({ on: true, changed: true }), "Turned the merge queue on.");
  assert.equal(switchedWords({ on: false, changed: true }), "Turned the merge queue off.");
  assert.equal(switchedWords({ on: false, changed: true, removed: 3 }), "Turned the merge queue off and took 3 branches out of line.");
  assert.equal(switchedWords({ on: false, changed: true, removed: 1 }), "Turned the merge queue off and took 1 branch out of line.");
  assert.equal(switchedWords({ on: true, changed: false }), "The merge queue is already on.");
});

test("a refusal: needs-confirm carries what's in line; anything else is its sentence", () => {
  const confirm = switchRefusal({ body: { error: { code: "needs-confirm", message: "x", inLine: { waiting: 2, checking: 1, branches: ["a", 3, "b"] } } } });
  assert.deepEqual(confirm, { kind: "confirm", inLine: { waiting: 2, checking: 1, branches: ["a", "b"] } });
  const withRequests = switchRefusal({ body: { error: { code: "needs-confirm", inLine: { waiting: 2, checking: 0, branches: ["a", "b"], openRequests: ["b", 7] } } } });
  assert.deepEqual(withRequests, { kind: "confirm", inLine: { waiting: 2, checking: 0, branches: ["a", "b"], openRequests: ["b"] } });
  assert.deepEqual(switchRefusal({ body: { error: { code: "busy", message: "A release is open: finish or cancel it first." } } }), { kind: "refused", message: "A release is open: finish or cancel it first." });
  assert.deepEqual(switchRefusal({ body: { error: "Only your own click turns it off." } }), { kind: "refused", message: "Only your own click turns it off." });
  assert.deepEqual(switchRefusal(new Error("The Sova server isn't reachable.")), { kind: "refused", message: "The Sova server isn't reachable." });
});
