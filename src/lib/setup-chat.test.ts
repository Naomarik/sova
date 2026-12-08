import assert from "node:assert/strict";
import { test } from "node:test";
import { changedFiles, changesHead, chatLine, durationWords, landState, notSetUpWords, setupButtonLabel, setupRowChip, standsInQueue, trialChip, trialLine, trialStale, type SetupProposal, type SetupTrial, type SetupTrialCheck } from "./setup-chat";

const HEAD = "a1b2c3d4e5f6a7b8c9d0";
const OLD = "0f9e8d7c6b5a49382716";
const check = (state: SetupTrialCheck["state"], name = "Unit tests"): SetupTrialCheck => ({ name, kind: "merge", state, durationMs: 48_000, run: "mr_1" });
const trial = (state: SetupTrial["state"], o: Partial<SetupTrial> = {}): SetupTrial => ({
  id: "mr_1",
  commit: HEAD,
  at: "2026-11-05T00:00:00Z",
  pass: state === "passed",
  state,
  checks: [check(state === "passed" ? "passed" : state === "running" ? "running" : "failed")],
  ...o,
});
const proposal = (o: Partial<SetupProposal> = {}): SetupProposal => ({
  branch: "sova/setup",
  target: "main",
  commit: HEAD,
  served: true,
  hash: "h1",
  services: [],
  merge: { checks: [{ id: "unit", label: "Unit tests", run: ["pnpm", "test"], timeoutSec: 600, optional: false, requires: [] }] },
  files: [],
  trial: trial("passed"),
  land: { can: true },
  ...o,
});
const chat = { sessionId: "s", title: "Setup · demo", startedAt: "", proposal: null, setUp: { merge: false, release: false, deploy: false } };

test("a Setup row's chip is the first line of the promise that holds, for every combination", () => {
  type Case = { queued: boolean; problem: boolean; state: SetupTrial["state"] | "none" | "stale"; refused: boolean; served: boolean };
  // The promise, line by line, in its order.
  const headTried = (c: Case, s: SetupTrial["state"]) => c.state === s;
  const lines: [(c: Case) => boolean, string, string | undefined][] = [
    [(c) => c.queued, "Queued", undefined],
    [(c) => c.problem, "Blocked", "warn"],
    [(c) => headTried(c, "running"), "Running", "accent"],
    // No dry run of the head yet: on a served project Land runs one first (Ready where Land is on offer).
    [(c) => (c.state === "none" || c.state === "stale") && c.served && !c.refused, "Ready", "success"],
    [(c) => (c.state === "none" || c.state === "stale") && c.served, "Blocked", "warn"],
    [(c) => c.state === "none" || c.state === "stale", "Your turn", "warn"],
    [(c) => headTried(c, "failed"), "Failed", "error"],
    [(c) => headTried(c, "machine") || headTried(c, "void"), "Your turn", "warn"],
    [(c) => headTried(c, "passed") && c.refused, "Blocked", "warn"],
    [(c) => headTried(c, "passed") && !c.refused, "Ready", "success"],
  ];
  let ready = 0;
  for (const queued of [false, true])
    for (const problem of [false, true])
      for (const refused of [false, true])
        for (const served of [false, true])
          for (const state of ["none", "stale", "running", "passed", "failed", "machine", "void"] as const) {
            const c: Case = { queued, problem, state, refused, served };
            const p = proposal({
              served,
              trial: state === "none" ? null : state === "stale" ? trial("passed", { commit: OLD }) : trial(state),
              land: refused ? { can: false, why: "It conflicts with main." } : { can: true },
              ...(problem ? { problem: "merge.checks[0] has no command." } : {}),
            });
            const [, word, tone] = lines.find(([holds]) => holds(c))!;
            assert.deepEqual(setupRowChip(p, queued), { word, tone }, JSON.stringify(c));
            assert.ok(word.length <= 12, word);
            // The chip and the button read the proposal alike: Ready is exactly Land or Merge Branch on offer.
            const st = landState(p);
            if (!queued) assert.equal(word === "Ready", st.can && (st.action === "land" || st.action === "merge"), JSON.stringify(c));
            if (word === "Ready") ready++;
          }
  assert.equal(ready, 4, "Ready: not queued, no problem, not refused, and passed either way of landing, or served with no dry run of the head (Land runs it first)");
});

test("a Setup proposal that isn't read, or couldn't be, is never Ready", () => {
  for (const queued of [false, true]) for (const p of [null, undefined]) assert.deepEqual(setupRowChip(p, queued), { word: "Proposed", tone: undefined });
});

test("a queue entry sent back to its chat isn't standing in the queue", () => {
  for (const state of ["needs-fix", "drafts-changed"]) assert.equal(standsInQueue({ state }), undefined, state);
  for (const state of ["waiting", "checking", "needs-you"]) assert.deepEqual(standsInQueue({ state }), { state });
  assert.equal(standsInQueue(undefined), undefined);
});

test("the button: Set Up with a Chat until set up, then Change Setup", () => {
  assert.equal(setupButtonLabel(false), "Set Up with a Chat");
  assert.equal(setupButtonLabel(true), "Change Setup");
});

test("not set up: each surface says what the part does and names the target", () => {
  const mq = notSetUpWords("merge-queue", "trunk");
  assert.equal(mq.title, "No merge queue settings are set up for this project");
  assert.match(mq.body, /merged onto trunk in a separate copy/);
  assert.match(mq.body, /branches land here only through the queue/);
  assert.deepEqual(notSetUpWords("settings", "trunk"), mq, "Settings says the tab's words");
  assert.equal(notSetUpWords("releases", "main").title, "Releases aren't set up for this project");
  assert.equal(notSetUpWords("deploy", "main").title, "Main declares no deploy yet.");
  for (const s of ["merge-queue", "releases", "deploy"] as const) assert.doesNotMatch(notSetUpWords(s, "main").body, /!/, "no exclamation marks");
});

test("the chat's chip: questions counted, working live, idle says nothing", () => {
  assert.deepEqual(chatLine({ ...chat, state: "waiting", questions: 1 }), { word: "1 question for you", tone: "warn" });
  assert.deepEqual(chatLine({ ...chat, state: "waiting", questions: 3 }), { word: "3 questions for you", tone: "warn" });
  assert.deepEqual(chatLine({ ...chat, state: "working" }), { word: "Working", tone: "accent", live: true });
  assert.equal(chatLine({ ...chat, state: "idle" }), null);
  assert.equal(chatLine(null), null);
});

test("a dry-run check's chip says the word, never hue alone", () => {
  assert.equal(trialChip(check("passed")).word, "Passed");
  assert.equal(trialChip(check("failed")).word, "Failed");
  assert.equal(trialChip(check("running")).live, true);
  assert.equal(trialChip(check("not-run")).word, "Not run (unchanged)");
  assert.equal(trialChip(check("skipped")).word, "Skipped", "a check that skipped itself is not an unchanged one");
});

test("durations: seconds, then minutes and seconds", () => {
  assert.equal(durationWords(48_000), "48s");
  assert.equal(durationWords(192_000), "3m 12s");
  assert.equal(durationWords(120_000), "2m");
  assert.equal(durationWords(undefined), null);
});

test("the dry-run line names the commit it ran on, never 'trial'", () => {
  assert.equal(trialLine(proposal()), "Dry run of a1b2c3d: passed");
  assert.equal(trialLine(proposal({ trial: trial("failed") })), "Dry run of a1b2c3d: failed");
  assert.equal(trialLine(proposal({ trial: trial("running") })), "Dry run of a1b2c3d: running");
  assert.equal(trialLine(proposal({ trial: trial("machine", { why: "the merge copy's disk is full." }) })), "Dry run of a1b2c3d: couldn't run, the merge copy's disk is full");
  assert.equal(trialLine(proposal({ trial: trial("void", { why: "stopped by a Sova restart" }) })), "Dry run of a1b2c3d: stopped, stopped by a Sova restart");
  assert.equal(trialLine(proposal({ trial: null })), null);
  assert.equal(trialStale(proposal({ trial: trial("passed", { commit: OLD }) })), true);
});

test("a project whose queue is switched off: no dry run, nothing lands from the card, and the row says so", () => {
  for (const t of [null, trial("passed"), trial("failed")]) {
    assert.deepEqual(landState(proposal({ served: false, off: true, trial: t })), { action: "merge", can: false, why: "Turn the merge queue on to land its setup." });
  }
  assert.deepEqual(setupRowChip(proposal({ served: false, off: true }), false), { word: "Queue off", tone: undefined });
});

test("Land runs the dry run first on a served project; Merge Branch waits for a passing one; else Run Dry Run says why", () => {
  assert.deepEqual(landState(proposal()), { action: "land", can: true });
  assert.deepEqual(landState(proposal({ served: false })), { action: "merge", can: true });
  assert.deepEqual(landState(proposal({ trial: null })), { action: "land", can: true, why: "A dry run of a1b2c3d runs first. Once it passes, it lands by itself." });
  assert.deepEqual(landState(proposal({ served: false, trial: null })), { action: "trial", can: true, why: "Run a dry run of a1b2c3d first: it merges only once its new checks pass." }, "Merge Branch is gated");
  // A passing dry run of an older commit doesn't count for the head: Land runs a new one first.
  assert.equal(landState(proposal({ trial: trial("passed", { commit: OLD }) })).action, "land");
  assert.equal(landState(proposal({ served: false, trial: trial("passed", { commit: OLD }) })).action, "trial");
  // A dry run of the head that failed, stopped or couldn't run offers Run Dry Run Again, never "fix it" for a stop.
  for (const st of ["failed", "machine", "void"] as const) {
    const s = landState(proposal({ trial: trial(st) }));
    assert.equal(s.action, "trial", st);
    assert.equal(s.again, true, st);
    if (st !== "failed") assert.doesNotMatch(s.why!, /fix/i, st);
  }
  assert.deepEqual(landState(proposal({ trial: trial("running") })), { action: "wait", can: false, why: "Dry run of a1b2c3d: running" });
  // The host's own refusal stands after a passing trial; a definition that doesn't read refuses before it.
  assert.deepEqual(landState(proposal({ land: { can: false, why: "It conflicts with main." } })), { action: "land", can: false, why: "It conflicts with main." });
  assert.equal(landState(proposal({ problem: "merge.checks[0] has no command." })).can, false);
});

test("no automated tests: a dry run of the merge copy alone passes with no checks, and lands", () => {
  const p = proposal({ merge: { checks: "none" }, trial: trial("passed", { checks: [] }) });
  assert.equal(trialLine(p), "Dry run of a1b2c3d: passed");
  assert.deepEqual(landState(p), { action: "land", can: true });
});

test("what it brings in: every changed file, the host's setup ones first, the rest flagged", () => {
  assert.deepEqual(changedFiles([]), { setup: [], other: [], count: 0 });
  const f = changedFiles([
    { path: ".sova/project.json", status: "M", setup: true },
    { path: ".sova/spec/claims/app/x.md", status: "A", setup: false },
    { path: "ops/release/run.sh", status: "A", setup: true },
    { path: "README.md", status: "M", setup: false },
  ]);
  assert.deepEqual(f.setup, [".sova/project.json", "ops/release/run.sh"]);
  assert.deepEqual(f.other, [".sova/spec/claims/app/x.md", "README.md"]);
  assert.equal(f.count, 4);
  assert.equal(changesHead(1), "Changes 1 file");
  assert.equal(changesHead(4), "Changes 4 files");
});

test("the empty Setup chat's opening (§app.project-setup/opening): one line per part, its count first; long lists cut to 4 and a count; health said even with none counted", async () => {
  const { openingLines, openingHealth, setupChoices, setupToldLabel } = await import("./setup-chat");
  const none = { project: "Shop", merge: null, release: null, deploy: null };
  assert.deepEqual(openingLines(none), ["The merge queue isn't set up.", "Releases aren't set up.", "Deploy isn't set up."]);
  assert.equal(openingHealth(none), null, "no queue: no health line");
  const all = { project: "Shop", merge: { target: "master", checks: ["A", "B", "C", "D", "E", "F"], review: true }, release: { steps: 1, scheme: "semver" }, deploy: { targets: [] } };
  assert.deepEqual(openingLines(all), ["Branches land on master after 6 checks (A, B, C, D and 2 more), with a review.", "Releases: semver, 1 step.", "Deploy: no targets yet."]);
  assert.equal(openingHealth(all), "Last 30 days: nothing landed.");
  assert.equal(openingHealth({ ...all, health: { line: "Last 30 days: 9 branches landed" } }), "Last 30 days: 9 branches landed");
  assert.equal(openingLines({ ...none, merge: { target: "main", checks: [], review: false } })[0], "Branches land on main once they merge cleanly, with no checks.");
  assert.equal(openingLines({ ...none, release: { steps: 0 } })[1], "Releases: set up.");
  assert.equal(openingLines({ ...none, release: { steps: 3 } })[1], "Releases: 3 steps.");
  assert.deepEqual(openingLines({ ...none, deploy: { targets: ["site", "api"] } })[2], "Deploy: 2 targets (site, api).");
  const choices = setupChoices("Shop");
  assert.deepEqual(choices.map((c) => c.label), ["Review How Landing Is Going", "Change the Merge Checks", "Change Releases or Deploy", "Draw the Current Setup"]);
  assert.equal(choices[2]!.text, "I want to change how Shop releases or deploys: ");
  assert.deepEqual([setupToldLabel(false), setupToldLabel(true)], ["Show What the Chat Was Told", "Hide What the Chat Was Told"]);
});
