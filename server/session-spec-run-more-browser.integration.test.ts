// The other ways a piece of work with an agreed list can go (session-spec-run-browser has the whole way): End review
// off, two chats in one folder, one name used again and again, a card far up the chat. The same
// server, model and project; the acts are in session-spec-run-acts.test.helper.ts, the rest in session-spec-run-others-browser.
// Chrome or Chromium must be installed.
import { test } from "node:test";
import { belowTheFolder, endReviewOff, endReviewOffReopened, farAndFolded, sameName, twoChats } from "./session-spec-run-acts.test.helper";
import { runHarness } from "./session-spec-run-harness.test.helper";

const h = runHarness();
let unreviewed = "";

test("with End review off there is no check to wait for, and the open window hears the switch", { timeout: 90_000 }, async () => { unreviewed = await endReviewOff(h.t); });
test("two chats with a list each in one folder never show or save the other's", { timeout: 90_000 }, () => twoChats(h.t));
test("one draft name used again and again in a folder: no chat keeps or shows the other's list", { timeout: 150_000 }, () => sameName(h.t, () => h.s.restart()));
test("landed without a check, opened again after that restart with End review on: none is said to be missing", { timeout: 60_000 }, () => endReviewOffReopened(h.t, unreviewed));
test("a chat opened above the project keeps the list it wrote there", { timeout: 90_000 }, () => belowTheFolder(h.t, () => h.s.restart()));
test("Review in Chat lands on a card far up the chat, and on one closed meanwhile", { timeout: 150_000 }, () => farAndFolded(h.t));
