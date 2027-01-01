// The end check as a review of each promise, played whole on a throwaway Sova server in Chrome; only the model is scripted.
// The jobs are in session-spec-review-ways.test.helper.ts.
import { test } from "node:test";
import { runHarness } from "./session-spec-run-harness.test.helper";
import { brokenRecord, reloaded, rewound, stopsAndForgets, takenOver } from "./session-spec-review-ways.test.helper";

const h = runHarness(), restart = async () => { await h.s.restart(); };
test("a second chat takes the work over: one division, one card, and both say the same", { timeout: 480_000 }, () => takenOver(h.t));
test("the chat goes back to before its review: every review and difference stays", { timeout: 480_000 }, () => rewound(h.t));
test("a record that can't be read says so, holds the mark and is never written over", { timeout: 480_000 }, () => brokenRecord(h.t, restart));
test("a worker that records nothing, and two that stop on one line", { timeout: 480_000 }, () => stopsAndForgets(h.t));
test("the server and the chat start anew while the review runs: nothing is reviewed twice", { timeout: 480_000 }, () => reloaded(h.t, restart));
