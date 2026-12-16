import assert from "node:assert/strict";
import { test } from "node:test";
import { stepSession } from "./session-step";

test("stepSession: one step either way, stopping at the ends", () => {
  const order = ["a", "b", "c"];
  assert.equal(stepSession(order, "b", 1), "c");
  assert.equal(stepSession(order, "b", -1), "a");
  assert.equal(stepSession(order, "c", 1), null);
  assert.equal(stepSession(order, "a", -1), null);
});

test("stepSession: from outside the list, next is the first and previous the last; an empty list has none", () => {
  assert.equal(stepSession(["a", "b"], null, 1), "a");
  assert.equal(stepSession(["a", "b"], "z", -1), "b");
  assert.equal(stepSession([], "a", 1), null);
});

test("stepSession: a session listed twice (Needs you and its project) counts at its first place", () => {
  assert.equal(stepSession(["a", "b", "a", "c"], "a", 1), "b");
  assert.equal(stepSession(["a", "b", "a", "c"], "c", -1), "b");
});
