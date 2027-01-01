// The end check as a review of each promise, job by job: a throwaway Sova server, real chats, builders, reviewers and
// landings, Chrome; only the model is scripted. The jobs are in session-spec-review-jobs.test.helper.ts.
import { test } from "node:test";
import { alone, several, small } from "./session-spec-review-jobs.test.helper";
import { runHarness } from "./session-spec-run-harness.test.helper";

const h = runHarness(), restart = async () => { await h.s.restart(); };
test("small: three promises, one reviewer, nothing differs", { timeout: 240_000 }, () => small(h.t, restart));
test("alone: the chat's own review counts for nothing", { timeout: 240_000 }, () => alone(h.t, restart));
test("several: differences, a card, two answers released, a fix, a landing with two left", { timeout: 480_000 }, () => several(h.t, restart));
