// The other ways a piece of work with an agreed list can go (session-spec-run-browser has the whole way): landed half
// answered, End review off, answers after the done mark, two chats in one folder. The same server, model and
// project; the acts are in session-spec-run-acts.test.helper.ts, the rest of them in session-spec-run-others-browser.
// Chrome or Chromium must be installed.
import { test } from "node:test";
import { afterTheMark, bareLanding, belowTheFolder, endReviewOff, endReviewOffReopened, farAndFolded, sameName, twoChats } from "./session-spec-run-acts.test.helper";
import { runHarness } from "./session-spec-run-harness.test.helper";

const h = runHarness();
let unreviewed = "";

test("landed half answered, nothing is applied: what isn't settled and what isn't answered are two counts", { timeout: 120_000 }, () => bareLanding(h.t));
test("with End review off there is no check to wait for, and the open window hears the switch", { timeout: 90_000 }, async () => { unreviewed = await endReviewOff(h.t); });
test("two chats with a list each in one folder never show or save the other's", { timeout: 90_000 }, () => twoChats(h.t));
test("an answer, a dropped question or a settled promise after the done mark moves every count, and the mark's old line goes", { timeout: 120_000 }, () => afterTheMark(h.t));
test("one draft name used again and again in a folder: no chat keeps or shows the other's list", { timeout: 150_000 }, () => sameName(h.t, () => h.s.restart()));
test("landed without a check, opened again after that restart with End review on: none is said to be missing", { timeout: 60_000 }, () => endReviewOffReopened(h.t, unreviewed));
test("a chat opened above the project keeps the list it wrote there", { timeout: 90_000 }, () => belowTheFolder(h.t, () => h.s.restart()));
test("Review in Chat lands on a card far up the chat, and on one closed meanwhile", { timeout: 150_000 }, () => farAndFolded(h.t));
