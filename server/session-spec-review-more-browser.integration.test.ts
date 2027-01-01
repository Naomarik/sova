// Reviews that say something else than matches or differs, in a real server and Chrome; only the model is scripted. The
// jobs are in session-spec-review-more.test.helper.ts.
import { test } from "node:test";
import { choice, mistake, sharedFile, unassigned } from "./session-spec-review-more.test.helper";
import { runHarness } from "./session-spec-run-harness.test.helper";

const h = runHarness(), restart = async () => { await h.s.restart(); };
test("a difference found by mistake: one second look by another reviewer ends it", { timeout: 240_000 }, () => mistake(h.t, restart));
test("a review nobody assigned is kept for what it is, and moves nothing", { timeout: 240_000 }, () => unassigned(h.t));
test("a choice left to the chat is never open and never asked about", { timeout: 240_000 }, () => choice(h.t));
test("one change in code that four promises share: those four are reviewed again, and no other", { timeout: 240_000 }, () => sharedFile(h.t));
