// The end check as a review of each promise, end to end: a throwaway Sova server, real chats, workers and landings, Chrome;
// only the model is scripted. The jobs are in session-spec-review-run.test.helper.ts.
import { test } from "node:test";
import { releasedOnly, settingReaches } from "./session-spec-review-run.test.helper";
import { runHarness } from "./session-spec-run-harness.test.helper";

const h = runHarness();
test("End review switched while a chat runs: told once on its next turn, and after a restart", { timeout: 120_000 }, () => settingReaches(h.t, async () => { await h.s.restart(); }));
test("on a card of differences a worker is handed only the answers the user released", { timeout: 120_000 }, () => releasedOnly(h.t));
