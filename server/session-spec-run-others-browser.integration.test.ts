// What else happens beside a piece of work with an agreed list: a card with a misspelled draft, a team's member that
// stops, an answer put on by shell, a landing the queue no longer lists, and who gets none of it (a share, a relayed
// request, the agent). A file of its own, apart from session-spec-run-more-browser, so neither nears the runner's limit.
// Chrome or Chromium must be installed.
import { test } from "node:test";
import { editedLate, landedByShell, misspelled, namedWorkers, namesOnRows, olderLanding, onlyHere, teamStops } from "./session-spec-run-acts.test.helper";
import { runHarness } from "./session-spec-run-harness.test.helper";

const h = runHarness();

test("a card marked with a draft nobody has still shows its differences, and claims nothing of the work", { timeout: 90_000 }, () => misspelled(h.t));
test("a team's member that stops needs the reader until the chat answers its coordinator", { timeout: 150_000 }, () => teamStops(h.t));
test("a list, a report and a check only a worker wrote are in the tab alone: no share, relayed request or agent has a word", { timeout: 90_000 }, () => onlyHere(h.t));
test("an answer the chat put on a promise by shell still reads Landed, with its draft and once that is gone", { timeout: 150_000 }, () => landedByShell(h.t));
test("a promise a worker edits after it landed isn't Landed, once the worktree is gone either", { timeout: 120_000 }, () => editedLate(h.t));
test("stopped workers go by their names on record, but where two would read the same or a path is all there is", { timeout: 150_000 }, () => namedWorkers(h.t));
test("rows go by a worker's own name in work with a list, and by Worker N in the same chat's work without one", { timeout: 150_000 }, () => namesOnRows(h.t));
test("a landing the queue no longer lists still reads Landed", { timeout: 120_000 }, () => olderLanding(h.t));
