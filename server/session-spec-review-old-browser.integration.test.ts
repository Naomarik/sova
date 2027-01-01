// A chat from before the end check was a review of each promise, in Chrome on a throwaway Sova server; only the model is
// scripted. The job is in session-spec-review-old.test.helper.ts.
import { test } from "node:test";
import { oldChat, oldFiles } from "./session-spec-review-old.test.helper";
import { runHarness } from "./session-spec-run-harness.test.helper";

const h = runHarness(oldFiles);
test("a chat from before keeps what it said, asks nothing anew, and its unfinished work goes on as new work does", { timeout: 480_000 }, () => oldChat(h.t, async () => { await h.s.restart(); }));
