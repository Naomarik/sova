// The Spec tab beside real work, from the agreed list to a chat opened again after its worktree went
// (§app.subagents-pane/spec-tab-work, -agreed, -team, -differences, -kept). A throwaway Sova server, real chat processes and
// workers, the project's own merge queue, Chrome; only the model is scripted. The acts are in
// session-spec-run-acts.test.helper.ts, its other ways to end in session-spec-run-more-browser and -others-browser. Chrome must be installed.
import { test } from "node:test";
import { reopened, type Whole, wholeWay } from "./session-spec-run-acts.test.helper";
import { runHarness } from "./session-spec-run-harness.test.helper";

const h = runHarness();
let landed: Whole;

test("from the agreed list to the landing, the open tab says how far the work has got, with no Refresh", { timeout: 300_000 }, async () => { landed = await wholeWay(h.t); });
test("opened again after the worktree went and the server restarted, the chat still has the list and each answer", { timeout: 120_000 }, () => reopened(h.t, landed, () => h.s.restart()));
