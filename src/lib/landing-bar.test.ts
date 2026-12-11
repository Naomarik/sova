// The landing bar's reduction (al_1): which project, its words, its step track, its actions.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { MergeDecision, MergeDecisionAction, MergeEntry, MergeRun, RunStep } from "../../shared/merge-queue";
import type { ReleaseRecord, ReleaseStep } from "../../shared/release";
import { answeredKey, INVALID_TITLE, reduceLanding, withoutAnswered, splitActions, runSegments, runNow, SHOWN_MS, type LandingAction, type LandingProjectInput, type LandingQueueCut, type LandingReleaseCut } from "./landing-bar";
import { BAR_ANSWERS, entryAnswers } from "./merge-answers";
import { DECISION_ACTION_LABEL, DECISION_LABEL } from "./merge-standing";

const NOW = Date.parse("2026-11-05T12:00:00Z");
const iso = (msAgo: number) => new Date(NOW - msAgo).toISOString();
const SHA = "3f2a1c0".padEnd(40, "0");
const TIP = "9b81e44".padEnd(40, "0");

const step = (id: string, kind: RunStep["kind"], result: RunStep["result"], x: Partial<RunStep> = {}): RunStep => ({ id, kind, label: id.replace(/^check:/, ""), result, ms: 0, log: `${id}.log`, ...x });
const run = (steps: RunStep[], x: Partial<MergeRun> = {}): MergeRun => ({
  id: "mr_1",
  entry: "me_1",
  project: "prj_a",
  branch: "feat/mesh-bar",
  base: SHA,
  commit: TIP,
  tip: TIP,
  steps,
  checks: [],
  verdict: "running",
  startedAt: iso(60_000),
  ...x,
});
const entry = (x: Partial<MergeEntry>): MergeEntry =>
  ({ id: "me_1", project: "prj_a", target: "master", branch: "feat/x", commit: SHA, approval: { by: "land-button", at: iso(0), commit: SHA }, state: "queued", runs: [], picks: [], notes: [], createdAt: iso(0), updatedAt: iso(0), ...x }) as MergeEntry;
const queue = (x: Partial<LandingQueueCut> = {}): LandingQueueCut => ({
  project: "prj_a",
  root: "/r/a",
  target: "master",
  state: "idle",
  served: true,
  checking: [],
  waiting: [],
  needsYou: [],
  recent: [],
  heads: { target: SHA },
  at: iso(0),
  ...x,
});
const proj = (x: Partial<LandingProjectInput> = {}): LandingProjectInput => ({ id: "prj_a", root: "/r/a", name: "alpha", queue: null, release: null, ...x });
const rstep = (id: string, state: ReleaseStep["state"], x: Partial<ReleaseStep> = {}): ReleaseStep => ({ id, label: id[0]!.toUpperCase() + id.slice(1), phase: "prepare", state, ...x });
const record = (x: Partial<ReleaseRecord> = {}): ReleaseRecord =>
  ({
    id: "rl_abcdef",
    project: "/r/a",
    state: "preparing",
    version: "1.4.0",
    tag: "v1.4.0",
    channels: [],
    base: SHA,
    commit: null,
    entry: null,
    thread: { session: "s_rel" },
    steps: [],
    notes: null,
    artifacts: [],
    startedAt: iso(0),
    startedBy: "operator",
    lastReportAt: null,
    manifest: { v: 1, steps: [] },
    settings: {} as ReleaseRecord["settings"],
    ...x,
  }) as ReleaseRecord;
const release = (x: Partial<LandingReleaseCut> = {}): LandingReleaseCut => ({ project: "/r/a", initialized: true, open: null, last: null, gates: null, quiet: null, target: "master", remote: true, ...x });
/** The check segments alone. */
const checkSegs = (r: MergeRun) => runSegments(r, { landsLocally: false }).filter((s) => s.id.startsWith("check:"));
const bar = (ps: LandingProjectInput[], seen?: Map<string, number>, now = NOW) => reduceLanding(ps, now, seen).bar;

test("nothing running, nothing waiting: no bar", () => {
  assert.equal(bar([proj({ queue: queue() })]), null);
  assert.equal(bar([]), null);
});

test("a landing running: title, step N of M, time left, +N in line", () => {
  const r = run([step("copy", "copy", "passed"), step("merge", "merge", "passed"), step("check:unit", "check", "passed"), step("check:test:int", "check", "running")], {
    checks: [
      { id: "unit", label: "unit", source: "required" },
      { id: "test:int", label: "test:int", source: "required" },
      { id: "build", label: "build", source: "required" },
    ],
  });
  const q = queue({ state: "running", current: r, checking: [entry({ id: "me_1", state: "checking", eta: { startsInMs: 0, takesMs: 4 * 60_000 } })], waiting: [entry({ id: "me_2", branch: "feat/y" }), entry({ id: "me_3", branch: "feat/z" })] });
  const b = bar([proj({ queue: q })])!;
  assert.equal(b.top.title, "Landing feat/mesh-bar");
  assert.equal(b.top.sub, "step 7 of 11 · test:int · ~3 min left");
  assert.deepEqual(b.top.count, { text: "+2", label: "2 in line" });
  // The hover card: the step running now (with its time when it has a start) and the next in line.
  assert.equal(b.top.peek.length, 2);
  assert.ok(b.top.peek[0]!.text.startsWith("test:int"), b.top.peek[0]!.text);
  assert.equal(b.top.peek[1]!.text, "Next: feat/y");
  assert.deepEqual(
    b.top.segments.map((s) => `${s.id}:${s.state}`),
    ["copy:passed", "merge:passed", "setup:skipped", "install:skipped", "docs:skipped", "check:unit:passed", "check:test:int:running", "check:build:waiting", "land:waiting", "main-checkout:waiting", "push:waiting"],
  );
  assert.equal(b.top.lines[0]!.text, "master 3f2a1c0 + feat/mesh-bar → 9b81e44");
  assert.ok(b.top.actions.some((a) => a.kind === "link" && a.label === "Checks" && a.href === "#/projects/prj_a/merge-queue/mr_1"));
  assert.ok(b.top.actions.some((a) => a.kind === "link" && a.label === "Queue" && a.href === "#/projects/prj_a/merge-queue"));
});

test("no eta, or an eta already passed: no 'left'", () => {
  const r = run([step("check:unit", "check", "running")], { checks: [{ id: "unit", label: "unit", source: "required" }] });
  assert.equal(runNow(r, undefined, NOW), "step 6 of 9 · unit");
  assert.equal(runNow(r, { startsInMs: 0, takesMs: 1000 }, NOW), "step 6 of 9 · unit");
});

test("reruns fold into their check's segment, which runs again; never a segment of their own", () => {
  const r = run([step("copy", "copy", "passed"), step("check:unit", "check", "failed"), step("rerun-tip:unit", "rerun-tip", "running")], { checks: [{ id: "unit", label: "unit", source: "required" }] });
  assert.deepEqual(runSegments(r, { landsLocally: false }).map((s) => `${s.id}:${s.state}`), ["copy:passed", "merge:skipped", "setup:skipped", "install:skipped", "docs:skipped", "check:unit:running"]);
  const passed = run([step("check:unit", "check", "failed"), step("rerun-tip:unit", "rerun-tip", "passed")], { checks: [{ id: "unit", label: "unit", source: "required" }] });
  assert.deepEqual(checkSegs(passed).map((s) => s.state), ["passed"]);
  const master = run([step("check:unit", "check", "failed"), step("rerun-master:copy", "rerun-master", "passed"), step("rerun-master:unit", "rerun-master", "running")], { checks: [{ id: "unit", label: "unit", source: "required" }] });
  assert.deepEqual(checkSegs(master).map((s) => `${s.id}:${s.state}`), ["check:unit:running"]);
  assert.equal(runSegments(master).filter((s) => s.id.startsWith("rerun")).length, 0);
  const masterDone = run([step("check:unit", "check", "failed"), step("rerun-master:unit", "rerun-master", "passed")], { checks: [{ id: "unit", label: "unit", source: "required" }] });
  assert.deepEqual(checkSegs(masterDone).map((s) => s.state), ["failed"]);
  // While the rerun runs, the sub line still names its check.
  assert.equal(runNow(r, undefined, NOW), "step 6 of 9 · unit");
});

test("fixed steps: waiting before they run, skipped once a later step started; no push without origin; none after the checks for a request run", () => {
  const early = run([step("copy", "copy", "running")], { checks: [{ id: "unit", label: "unit", source: "required" }] });
  assert.deepEqual(runSegments(early).map((s) => `${s.id}:${s.state}`), ["copy:running", "merge:waiting", "setup:waiting", "install:waiting", "docs:waiting", "check:unit:waiting", "land:waiting", "main-checkout:waiting", "push:waiting"]);
  const setup = run([step("copy", "copy", "passed"), step("merge", "merge", "passed"), step("setup:db", "setup", "running")]);
  assert.deepEqual(runSegments(setup, { push: false }).map((s) => `${s.id}:${s.state}`), ["copy:passed", "merge:passed", "setup:db:running", "install:waiting", "docs:waiting", "land:waiting", "main-checkout:waiting", "push:skipped"]);
  assert.ok(!runSegments(setup, { landsLocally: false }).some((s) => s.id === "land"));
});

test("review is never a segment nor in the row: the detail and the hover card say it; notice never shows", () => {
  const r = run([step("check:unit", "check", "running"), step("review", "review", "running"), step("notice", "notice", "passed")], { checks: [{ id: "unit", label: "unit", source: "required" }] });
  const b = bar([proj({ queue: queue({ state: "running", current: r }) })])!;
  assert.deepEqual(b.top.segments.filter((s) => s.id.startsWith("check:")).map((s) => s.id), ["check:unit"]);
  assert.ok(!b.top.segments.some((s) => s.id === "review" || s.id === "notice"));
  assert.ok(!("review" in b.top));
  assert.ok(b.top.lines.some((l) => l.text === "Review running"));
  assert.ok(b.top.peek.some((l) => l.text === "Review running"));
});

test("a check added mid-run adds a segment and grows the total", () => {
  const checks = [{ id: "unit", label: "unit", source: "required" as const }];
  const before = run([step("check:unit", "check", "running")], { checks });
  assert.equal(runNow(before, undefined, NOW), "step 6 of 9 · unit");
  const after = run([step("check:unit", "check", "running")], { checks: [...checks, { id: "e2e", label: "e2e", source: "picked" as const }] });
  assert.equal(runNow(after, undefined, NOW), "step 6 of 10 · unit");
  assert.deepEqual(checkSegs(after).map((s) => s.id), ["check:unit", "check:e2e"]);
  // Started but not in the run's list (the list came before the pick): still counted, once.
  const started = run([step("check:unit", "check", "passed"), step("check:e2e", "check", "running")], { checks });
  assert.equal(runNow(started, undefined, NOW), "step 7 of 10 · e2e");
  assert.equal(checkSegs(started).length, 2);
});

test("merge needs-you while a landing runs: no chip and no count on the running bar, listed only in the detail", () => {
  const r = run([step("check:unit", "check", "running")]);
  const q = queue({ state: "running", current: r, needsYou: [entry({ id: "me_9", branch: "feat/flag", state: "unattributed", reason: "unit fails on master too" })] });
  const b = bar([proj({ queue: q })])!;
  assert.equal(b.top.kind, "landing");
  assert.equal(b.top.count, undefined);
  assert.ok(!("needsChip" in b.top));
  assert.ok(!b.name.includes("needs you"), b.name);
  assert.ok(!b.top.peek.some((l) => l.text.includes("feat/flag")));
  assert.ok(b.top.lines.some((l) => l.text.startsWith("feat/flag · Can't tell whose failure")));
  // Its line opens the Needs you tab, where it is listed (its run from there when it has one); the bar's own Queue is
  // about the landing, so it stays Ready to land.
  assert.ok(b.top.lines.some((l) => l.href === "#/projects/prj_a/merge-queue/needs-you"));
  assert.ok(b.top.actions.some((a) => a.kind === "link" && a.label === "Queue" && a.href === "#/projects/prj_a/merge-queue"));
});

test("merge needs-you with nothing running takes the whole bar, in the tab's words: answers as buttons, places as links", () => {
  const q = queue({ needsYou: [entry({ id: "me_9", branch: "feat/flag", state: "unattributed", run: "mr_7" })] });
  const b = bar([proj({ queue: q })])!;
  assert.equal(b.top.kind, "merge-needs");
  assert.equal(b.top.tone, "warn");
  assert.equal(b.top.title, "Can't tell whose failure · waiting for you");
  assert.equal(b.top.sub, "feat/flag");
  assert.ok(!b.top.lines.some((l) => l.text.startsWith("feat/flag")), "the detail doesn't repeat the face");
  const { doing, places } = splitActions(b.top.actions);
  assert.deepEqual(doing.map((a) => a.label), ["Land Anyway", "Try Again"], "the things that do something: buttons, their own row");
  assert.deepEqual(places.map((a) => a.label), ["Queue"], "the places to go: one row of links");
  assert.ok(places.every((a) => a.aria?.startsWith("Open")), "each place keeps a full accessible name");
});

/** What the bar may offer for a branch that waits for you (al_1 q1, q3), as faults: each answer either acts right there
    (after its confirm) with an answer the Needs you row and the run page offer that entry, or is a link to one of those
    screens, where a control of the same label waits; every answer the bar acts on is offered; every way to the queue
    opens Needs you (its run from there), never Ready to land. The screens' controls are entryAnswers (both draw
    DecisionButtons over it, entry-decision.test.ts). */
function barFaults(e: MergeEntry, actions: LandingAction[]): string[] {
  const out: string[] = [];
  const offered = entryAnswers(e);
  const onScreen = offered.map((a) => DECISION_ACTION_LABEL[a]);
  const needsYou = `#/projects/prj_a/merge-queue/needs-you${e.run ? `/${e.run}` : ""}`;
  const { doing, places } = splitActions(actions);
  for (const a of doing) {
    if (a.kind === "answer") {
      if (a.entry.id !== e.id) out.push(`${a.label}: answers another entry`);
      if (!offered.includes(a.answer)) out.push(`${a.label}: ${a.answer} isn't one of the entry's answers`);
      if (a.label !== DECISION_ACTION_LABEL[a.answer] || a.confirm.confirm !== a.label) out.push(`${a.label}: not the answer's own word`);
      if (!BAR_ANSWERS[a.answer]) out.push(`${a.label}: not an answer the bar acts on`);
    } else if (a.kind === "link") {
      if (!onScreen.includes(a.label)) out.push(`${a.label}: its screen offers no control of that label`);
      if (a.href !== needsYou) out.push(`${a.label}: opens ${a.href}, not ${needsYou}`);
    } else out.push(`${a.label}: not a waiting entry's action`);
  }
  for (const a of offered) if (BAR_ANSWERS[a] && !doing.some((x) => x.kind === "answer" && x.answer === a)) out.push(`${DECISION_ACTION_LABEL[a]}: offered on the row, missing from the bar`);
  for (const p of places) if (p.href.includes("/merge-queue") && !p.href.includes("/merge-queue/needs-you")) out.push(`${p.label}: opens ${p.href}, not Needs you`);
  return out;
}

test("a branch waiting for you, every decision kind and every state from before decisions: the bar's answers act in place or open a screen that offers them, and every way to the queue opens Needs you", () => {
  const KINDS = Object.keys(DECISION_LABEL) as MergeDecision["kind"][];
  const ACTIONS = Object.keys(DECISION_ACTION_LABEL) as MergeDecisionAction[];
  const decided = (kind: MergeDecision["kind"], actions: MergeDecisionAction[]) => ({ state: "needs-user" as const, decision: { id: "dc_1", kind, question: "Which way?", choices: [], raisedBy: "queue" as const, actions, at: iso(0) } });
  const shapes: Partial<MergeEntry>[] = [
    ...KINDS.flatMap((k) => [[], ACTIONS, ...ACTIONS.map((a) => [a])].map((acts) => decided(k, acts))),
    { state: "behaviour-differs", conflict: { files: ["a.ts"], verdict: "behaviour-differs", ours: "x", theirs: "y", proposal: "z", commit: SHA } as MergeEntry["conflict"] },
    { state: "behaviour-differs" },
    { state: "unattributed" },
    { state: "drafts-changed" },
    { state: "needs-user" },
    { state: "request-review" },
  ];
  let checked = 0;
  for (const shape of shapes)
    for (const run of [undefined, "mr_7"]) {
      const e = entry({ id: "me_w", branch: "feat/w", session: "s_w", ...shape, ...(run ? { run } : {}) });
      const b = bar([proj({ queue: queue({ needsYou: [e] }) })]);
      const what = `${e.decision ? `${e.decision.kind} [${e.decision.actions.join(",")}]` : e.state}${run ? " with a run" : ""}`;
      assert.ok(b, `${what}: it waits for you, so it takes the bar`);
      assert.deepEqual(barFaults(e, b.top.actions), [], what);
      if (e.decision) assert.equal(b.top.title, DECISION_LABEL[e.decision.kind], `${what}: the title is the decision's own words`);
      checked++;
    }
  assert.ok(checked >= 100, `${checked} cases`);
  // The rule catches what it forbids: an answer that only links to Ready to land, an answer the entry doesn't offer, a
  // Queue link to Ready to land, an answer the row offers but the bar leaves out.
  const e = entry({ id: "me_w", branch: "feat/w", state: "unattributed", run: "mr_7" });
  const good = bar([proj({ queue: queue({ needsYou: [e] }) })])!.top.actions;
  const answer = good.find((a) => a.kind === "answer")!;
  assert.ok(barFaults(e, [{ kind: "link", label: "Land Anyway", href: "#/projects/prj_a/merge-queue/mr_7" }, ...good.slice(1)]).length);
  assert.ok(barFaults(e, [{ ...answer, answer: "land", label: "Land", confirm: { ...answer.confirm, confirm: "Land" } } as LandingAction, ...good.slice(1)]).length);
  assert.ok(barFaults(e, [...good.filter((a) => a.label !== "Queue"), { kind: "link", label: "Queue", href: "#/projects/prj_a/merge-queue", place: true }]).length);
  assert.ok(barFaults(e, good.slice(1)).length);
});

test("an answered wait loses its buttons at once, only its own; a new decision on the same entry asks again", () => {
  const dec = (id: string) => ({ id, kind: "out-of-tries" as const, question: "Tried 3 times", choices: [], raisedBy: "queue" as const, actions: ["land" as const], at: iso(0) });
  const actionsOf = (...es: MergeEntry[]) => bar([proj({ queue: queue({ needsYou: es }) })])!.top.actions;
  const a = entry({ id: "me_a", branch: "feat/a", state: "needs-user", decision: dec("dc_1") });
  const u = entry({ id: "me_u", branch: "feat/u", state: "unattributed" });
  const land = actionsOf(a).find((x) => x.kind === "answer")! as Extract<LandingAction, { kind: "answer" }>;
  const answered = new Set([answeredKey(land)]);
  // Still listed (the queue's frame hasn't come yet): no answer of it is drawn; places stay.
  assert.deepEqual(withoutAnswered(actionsOf(a), answered).filter((x) => x.kind === "answer"), []);
  assert.ok(withoutAnswered(actionsOf(a), answered).some((x) => x.label === "Queue"));
  // Another entry's answers stay.
  const legacy = actionsOf(u);
  assert.deepEqual(withoutAnswered(legacy, answered), legacy);
  // The same entry waiting on a new decision is a new wait: its Land is back.
  const again = actionsOf(entry({ ...a, decision: dec("dc_2") }));
  assert.equal(withoutAnswered(again, answered).filter((x) => x.kind === "answer").length, 1);
});

test("an answer in the bar asks first: what it does, at which commit, with the answer's own word and Not Yet's choice", () => {
  const fixOk = entry({ id: "me_f", branch: "feat/x", commit: "20e78aa".padEnd(40, "0"), state: "needs-user", decision: { id: "dc_2", kind: "fix-ok", question: "The fix changes more than was asked. Land it?", choices: [], raisedBy: "queue", actions: ["land"], at: iso(0) } });
  const b = bar([proj({ queue: queue({ needsYou: [fixOk] }) })])!;
  const land = b.top.actions.find((a) => a.kind === "answer")!;
  assert.equal(land.kind === "answer" && land.confirm.title, "Land feat/x at 20e78aa?");
  assert.equal(land.kind === "answer" && land.root, "/r/a");
  assert.ok(b.top.lines.some((l) => l.text === "The fix changes more than was asked. Land it?"), "the face's decision: its question in the detail");
  assert.ok(!b.top.actions.some((a) => a.label === "Remove from Queue"), "Remove from Queue stays on the row and the run page");
});

test("several merge needs-you with nothing running: the first takes the bar, the rest one short count", () => {
  const q = queue({ needsYou: [entry({ id: "me_8", branch: "feat/a", state: "drafts-changed" }), entry({ id: "me_9", branch: "feat/b", state: "unattributed" })] });
  const b = bar([proj({ queue: q })])!;
  assert.equal(b.top.kind, "merge-needs");
  assert.equal(b.top.icon, "alert-circle");
  assert.deepEqual(b.top.count, { text: "+1", label: "1 more needs you" });
});

test("an entry back with its chat is never needs-you; a decision is, in its own words and answers", () => {
  assert.equal(bar([proj({ queue: queue({ needsYou: [entry({ branch: "feat/r", state: "review-flagged" })] }) })]), null, "review findings go back to the chat by themselves");
  assert.equal(bar([proj({ queue: queue({ needsYou: [entry({ branch: "feat/u", state: "unattributed", waitingRuling: true })] }) })]), null, "the merge thread rules on whose failure first: nothing asks you yet");
  const decision = { id: "dc_1", kind: "out-of-tries" as const, question: "Tried 3 times: Unit tests failed each time", choices: [], raisedBy: "queue" as const, actions: ["land" as const], at: "" };
  const b = bar([proj({ queue: queue({ needsYou: [entry({ id: "me_7", branch: "feat/o", state: "needs-fix", decision })] }) })])!;
  assert.equal(b.top.kind, "merge-needs");
  assert.deepEqual(splitActions(b.top.actions).doing.map((a) => a.label), ["Land"]);
});

test("a conflict the thread is judging is not needs-you: at most a detail line", () => {
  const q = queue({ needsYou: [entry({ branch: "feat/c", state: "conflict" })] });
  assert.equal(bar([proj({ queue: q })]), null);
  const r = run([step("check:unit", "check", "running")]);
  const b = bar([proj({ queue: queue({ state: "running", current: r, needsYou: [entry({ branch: "feat/c", state: "conflict" })] }) })])!;
  assert.equal(b.top.count, undefined);
  assert.ok(b.top.lines.some((l) => l.text === "feat/c · conflict being judged"));
});

test("paused: always shown, even with nothing in line, with Resume Queue", () => {
  const b = bar([proj({ queue: queue({ state: "paused", paused: { kind: "operator", why: "", at: iso(0) } }) })])!;
  assert.equal(b.top.kind, "paused");
  assert.equal(b.top.title, "Paused by you");
  assert.ok(b.top.actions.some((a) => a.kind === "resume" && a.root === "/r/a"));
  assert.ok(b.top.actions.some((a) => a.label === "Queue"));
  const moved = bar([proj({ queue: queue({ state: "paused", paused: { kind: "master-moved", why: "master moved outside the queue: the run was voided", at: iso(0) } }) })])!;
  assert.equal(moved.top.sub, "master moved outside the queue: the run was voided");
  assert.ok(!moved.top.lines.some((l) => l.text.includes("the run was voided")), "the reason is said once");
});

test("a line held behind a strict branch: what it waits for, the branches it holds, Remove from Queue after a confirm", () => {
  const held = { entry: "me_h", branch: "feat/strict", session: "s_h", since: iso(60_000), waiting: 2, waitsFor: "back with its chat · try 1 of 3 · Integration failed" };
  const waiting = [entry({ id: "me_w1", branch: "feat/next", position: 1, heldBy: "feat/strict" }), entry({ id: "me_w2", branch: "feat/later", position: 2, heldBy: "feat/strict" })];
  const b = bar([proj({ queue: queue({ held, waiting }) })])!;
  assert.equal(b.top.kind, "held");
  assert.equal(b.top.title, "Holding · feat/strict");
  assert.doesNotMatch(b.top.oneLine, /\bHeld\b/, "Holding, never Held (the Merge Queue tab's Held tab is retired folders)");
  assert.equal(b.top.sub, "back with its chat · try 1 of 3 · Integration failed");
  assert.equal(b.top.count?.label, "2 in line");
  assert.ok(b.top.lines.some((l) => l.text === "It runs next once it's fixed; 2 approved after it wait until it lands or you remove it."));
  assert.ok(b.top.lines.some((l) => l.text === "Next: feat/next · starts once feat/strict lands or you remove it"), "no estimate while held");
  const remove = b.top.actions.find((a) => a.kind === "answer");
  assert.ok(remove && remove.kind === "answer");
  assert.equal(remove.label, "Remove from Queue");
  assert.equal(remove.answer, "remove");
  assert.equal(remove.entry.id, "me_h");
  assert.equal(remove.confirm.line, "Its branch, folder, commits and drafts stay. The line goes on: feat/next starts next.");
  assert.deepEqual(b.top.peek, [{ text: "2 approved after it wait" }]);
  assert.equal(remove.done, "Removed feat/strict from the merge queue. feat/next starts next.");
  assert.deepEqual(b.top.actions.filter((a) => a.kind === "link").map((a) => a.label), ["Branch Chat", "Queue"]);
  // A run checking, a pause or a decision waiting for you take the bar first, as before.
  assert.equal(bar([proj({ queue: queue({ held, waiting, state: "paused", paused: { kind: "operator", why: "", at: iso(0) } }) })])!.top.kind, "paused");
});

test("definition-invalid: its own words, Queue only, no Resume", () => {
  const q = queue({ state: "paused", invalid: "$.merge: unknown key", paused: { kind: "definition-invalid", why: "x", at: iso(0) } });
  const b = bar([proj({ queue: q })])!;
  assert.equal(b.top.title, INVALID_TITLE);
  assert.equal(b.top.title, "Queue settings are broken: nothing runs until they are fixed");
  assert.deepEqual(b.top.actions.map((a) => a.label), ["Queue"]);
});

test("a queue switched off on this computer has no bar, whatever its last view said", () => {
  const q = queue({ state: "paused", invalid: "$.merge: unknown key", paused: { kind: "definition-invalid", why: "x", at: iso(0) } });
  assert.ok(bar([proj({ queue: q })]));
  assert.equal(bar([proj({ queue: { ...q, off: true, served: false } })]), null);
  assert.equal(bar([proj({ queue: { ...q, off: true } })]), null, "off alone is enough");
});

test("just landed: ~1 minute, pushed or not, the thread's note word for word; gone after", () => {
  const landed = (pushed: "pushed" | "not-pushed", msAgo: number, why?: string) =>
    queue({ recent: [{ entry: entry({ id: "me_5", branch: "feat/x", state: "landed", landed: { sha: TIP, from: SHA, at: iso(msAgo), pushed, ...(why ? { pushWhy: why } : {}) }, notes: [{ kind: "thread", text: "changes server code; restart Sova to pick it up", at: iso(0) }] }), run: { id: "mr_5", verdict: "passed", startedAt: iso(0) } }] });
  const b = bar([proj({ queue: landed("pushed", 10_000) })])!;
  assert.equal(b.top.title, "Landed feat/x");
  assert.equal(b.top.sub, "as 9b81e44 · pushed");
  assert.equal(b.top.tone, "success");
  assert.deepEqual(b.top.lines.map((l) => l.text), ["changes server code; restart Sova to pick it up"]);
  assert.deepEqual(b.top.peek.map((l) => l.text), ["changes server code; restart Sova to pick it up"], "the hover card carries the note");
  assert.equal(b.top.count, undefined);
  const np = bar([proj({ queue: landed("not-pushed", 10_000, "held for a release") })])!;
  assert.equal(np.top.sub, "as 9b81e44 · not pushed: held for a release");
  assert.equal(np.top.tone, "warn");
  assert.equal(bar([proj({ queue: landed("pushed", SHOWN_MS + 1) })]), null);
  // Seen long ago (a reload after it went): never shown again.
  assert.equal(bar([proj({ queue: landed("pushed", 10_000) })], new Map([["landed:me_5", NOW - SHOWN_MS - 5]])), null);
  // Its key is handed back so the store remembers it.
  assert.deepEqual(reduceLanding([proj({ queue: landed("pushed", 10_000) })], NOW).shown, ["landed:me_5"]);
});

test("the next run starting retires the landing before it at once", () => {
  const q = queue({ state: "running", current: run([step("copy", "copy", "running")]), recent: [{ entry: entry({ id: "me_5", state: "landed", landed: { sha: TIP, from: SHA, at: iso(5_000), pushed: "pushed" } }) }] });
  const r = reduceLanding([proj({ queue: q })], NOW);
  assert.equal(r.bar?.top.kind, "landing");
  assert.ok(r.retire.includes("landed:me_5"));
});

test("PR projects: 'Pull request opened · #N' for the minute; an open request waiting on the host doesn't keep the bar", () => {
  const req = entry({ id: "me_p", branch: "feat/pr", state: "requested", updatedAt: iso(5_000), request: { how: "github-pr", branch: "feat/pr", base: "main", number: 12, url: "https://github.com/o/r/pull/12" } });
  const b = bar([proj({ queue: queue({ waitingOnHost: [req] }) })])!;
  assert.equal(b.top.title, "Pull request opened · #12");
  assert.equal(b.top.tone, "success");
  const old = { ...req, updatedAt: iso(SHOWN_MS + 10) };
  assert.equal(bar([proj({ queue: queue({ waitingOnHost: [old] }) })]), null);
  // A host check bumping updatedAt later doesn't bring it back: the first sight starts its minute.
  assert.equal(bar([proj({ queue: queue({ waitingOnHost: [req] }) })], new Map([["host:me_p:requested", NOW - SHOWN_MS - 1]])), null);
  assert.deepEqual(splitActions(b.top.actions).places.map((a) => a.label), ["On GitHub", "Queue"]);
  const mr = entry({ ...req, id: "me_m", request: { how: "gitlab-mr", branch: "feat/pr", base: "main", url: "https://gitlab.example/o/r/-/merge_requests/3" } });
  assert.equal(bar([proj({ queue: queue({ waitingOnHost: [mr] }) })])!.top.actions[0]!.label, "On GitLab");
  const pushed = entry({ id: "me_q", branch: "feat/q", state: "pushed", updatedAt: iso(1_000), request: { how: "push-branch", branch: "feat/q", base: "main" } });
  const pb = bar([proj({ queue: queue({ waitingOnHost: [pushed] }) })])!;
  assert.equal(pb.top.title, "Pushed feat/q");
  assert.equal(pb.top.sub, "on origin · opens into main");
});

const plan = (states: Partial<Record<string, ReleaseStep["state"]>> = {}): ReleaseStep[] => [
  rstep("version", states.version ?? "done"),
  rstep("changelog", states.changelog ?? "running"),
  rstep("commit", states.commit ?? "waiting"),
  { id: "checks", label: "Gating checks", phase: "sova", state: states.checks ?? "waiting" },
  rstep("tryout", states.tryout ?? "waiting", { phase: "check", held: true }),
  { id: "publish", label: "Publish", phase: "sova", state: states.publish ?? "waiting" },
  rstep("announce", states.announce ?? "waiting", { phase: "after" }),
  rstep("unpublish", "waiting", { phase: "withdraw" }),
];

test("release running: its step track in plan order, withdraw steps never; Step N of M; the frozen count", () => {
  const rel = release({ open: record({ steps: plan() }) });
  const b = bar([proj({ queue: queue({ waiting: [entry({ id: "w1" }), entry({ id: "w2" })] }), release: rel })])!;
  assert.equal(b.top.kind, "release");
  assert.equal(b.top.title, "Releasing v1.4.0");
  assert.equal(b.top.sub, "Step 2 of 7 · Changelog");
  assert.deepEqual(b.top.count, { text: "+2", label: "2 waiting for the release" });
  assert.ok(!b.top.peek.some((l) => l.text.includes("wait")), "the count says it, once");
  const alone = bar([proj({ release: rel })])!;
  assert.equal(alone.top.count, undefined, "nothing waiting: no count");
  assert.ok(alone.top.peek.some((l) => l.text === "Landings wait until it publishes"));
  assert.deepEqual(b.top.segments.map((s) => s.id), ["version", "changelog", "commit", "checks", "tryout", "publish", "announce"]);
  assert.ok(b.top.actions.some((a) => a.label === "Releases" && a.kind === "link" && a.href === "#/projects/prj_a/releases"));
  assert.ok(b.top.actions.some((a) => a.label === "Release Chat"));
  const unnamed = bar([proj({ release: release({ open: record({ version: null, tag: null, steps: plan({ version: "running", changelog: "waiting" }) }) }) })])!;
  assert.equal(unnamed.top.title, "Releasing a new version");
});

test("release gating checks: the segment carries the queue run's progress and the sub line its check", () => {
  const r = run([step("check:unit", "check", "passed"), step("check:build", "check", "running")], { id: "mr_r", entry: "me_rel", checks: [{ id: "unit", label: "unit", source: "release" }, { id: "build", label: "build", source: "release" }] });
  const rec = record({ entry: "me_rel", state: "checking", steps: plan({ changelog: "done", commit: "done", checks: "running" }).map((s) => (s.id === "checks" ? { ...s, run: "mr_r" } : s)) });
  const b = bar([proj({ queue: queue({ state: "running", current: r }), release: release({ open: rec }) })])!;
  assert.equal(b.top.kind, "release");
  assert.equal(b.top.sub, "Step 4 of 7 · Gating checks · build");
  assert.equal(b.top.segments.find((s) => s.id === "checks")?.progress, 0.5);
});

test("a held release step is warn and needs you, with Continue in place; a failed one Retry Step", () => {
  const held = bar([proj({ release: release({ open: record({ state: "checking", steps: plan({ changelog: "done", commit: "done", checks: "done", tryout: "held" }) }) }) })])!;
  assert.equal(held.top.kind, "release-needs");
  assert.equal(held.top.tone, "warn");
  assert.equal(held.top.title, "Tryout is held for you");
  assert.equal(held.top.segments.find((s) => s.id === "tryout")?.state, "held");
  assert.ok(held.top.actions.some((a) => a.kind === "continue" && a.step === "tryout" && a.release === "rl_abcdef"));
  const failed = bar([proj({ release: release({ open: record({ steps: plan({ changelog: "failed" }) }) }) })])!;
  assert.equal(failed.top.title, "Changelog failed");
  assert.ok(failed.top.actions.some((a) => a.kind === "retry" && a.step === "changelog"));
  // Publish and Cancel Release are never in the bar.
  for (const a of [...held.top.actions, ...failed.top.actions]) assert.ok(!/Publish|Cancel Release|Abandon/.test(a.label));
});

test("ready to publish, the power's countdown, a quiet chat", () => {
  const ready = record({ state: "ready", steps: plan({ changelog: "done", commit: "done", checks: "done", tryout: "done" }), power: { heldUntil: new Date(NOW + 161_000).toISOString(), act: "publish" } });
  const b = bar([proj({ release: release({ open: ready, gates: { checksPassed: true, stepsDone: true, notes: true, why: [] } }) })])!;
  assert.equal(b.top.title, "Ready to publish · v1.4.0");
  assert.equal(b.top.sub, "Publishes in 2:41");
  const quiet = bar([proj({ release: release({ open: record({ steps: plan() }), quiet: { minutes: 30 } }) })])!;
  assert.equal(quiet.top.title, "No word from the release chat for 30 min");
});

test("published: its minute, pushed or this machine only; after steps keep it; a failed after step needs you", () => {
  const pub = (states: Partial<Record<string, ReleaseStep["state"]>>, msAgo: number, pushed: "pushed" | "no-remote" = "pushed") =>
    release({ last: record({ state: "published", steps: plan({ changelog: "done", commit: "done", checks: "done", tryout: "done", publish: "done", ...states }), publish: { at: iso(msAgo), by: "operator", pushed, channelsFrom: {} } }) });
  assert.equal(bar([proj({ release: pub({ announce: "done" }, 5_000) })])!.top.title, "Published v1.4.0");
  assert.equal(bar([proj({ release: pub({ announce: "done" }, 5_000) })])!.top.sub, "pushed to origin");
  assert.equal(bar([proj({ release: pub({ announce: "done" }, 5_000, "no-remote") })])!.top.sub, "on this machine only");
  assert.equal(bar([proj({ release: pub({ announce: "done" }, SHOWN_MS + 1) })]), null);
  assert.equal(bar([proj({ release: pub({ announce: "running" }, SHOWN_MS * 5) })])!.top.title, "Published, finishing · Announce");
  const f = bar([proj({ release: pub({ announce: "failed" }, SHOWN_MS * 5) })])!;
  assert.equal(f.top.kind, "release-needs");
  assert.ok(f.top.actions.some((a) => a.kind === "retry"));
});

test("priority across projects: release needs-you > merge needs-you > release > landing > paused > landed; +N project", () => {
  const landing = proj({ id: "p_land", name: "land", queue: queue({ state: "running", current: run([step("copy", "copy", "running")]) }) });
  const paused = proj({ id: "p_pause", name: "pause", queue: queue({ state: "paused", paused: { kind: "operator", why: "", at: iso(0) } }) });
  const landed = proj({ id: "p_done", name: "done", queue: queue({ recent: [{ entry: entry({ id: "me_d", state: "landed", landed: { sha: TIP, from: SHA, at: iso(1000), pushed: "pushed" } }) }] }) });
  const rel = proj({ id: "p_rel", name: "rel", release: release({ open: record({ steps: plan() }) }) });
  const mneeds = proj({ id: "p_mn", name: "mn", queue: queue({ needsYou: [entry({ state: "drafts-changed" })] }) });
  const rneeds = proj({ id: "p_rn", name: "rn", release: release({ open: record({ steps: plan({ changelog: "failed" }) }) }) });
  const order = [landed, paused, landing, rel, mneeds, rneeds];
  const kinds: string[] = [];
  for (let i = order.length; i > 0; i--) kinds.push(bar(order.slice(0, i))!.top.project);
  assert.deepEqual(kinds, ["p_rn", "p_mn", "p_rel", "p_land", "p_pause", "p_done"]);
  const two = bar([landed, landing])!;
  assert.equal(two.top.project, "p_land");
  assert.equal(two.more, 1);
  assert.equal(two.top.count, undefined, "the other projects are no count on the row");
  assert.ok(!two.name.includes("project"), "the other projects are in the hover card and the detail only");
  assert.deepEqual(two.all.map((b) => b.project), ["p_land", "p_done"]);
  assert.equal(bar([landed, landing, paused])!.more, 2);
});

test("a release takes its project's bar over the queue's landing (q4)", () => {
  const r = run([step("check:unit", "check", "running")]);
  const b = bar([proj({ queue: queue({ state: "running", current: r }), release: release({ open: record({ steps: plan() }) }) })])!;
  assert.equal(b.all.length, 1);
  assert.equal(b.top.kind, "release");
});

test("the accessible name says the title and the sub line", () => {
  const b = bar([proj({ queue: queue({ state: "paused", paused: { kind: "operator", why: "", at: iso(0) } }) })])!;
  assert.equal(b.name, "Paused by you. Nothing in line");
  const r = run([step("check:unit", "check", "running")], { checks: [{ id: "unit", label: "unit", source: "required" }] });
  const l = bar([proj({ queue: queue({ state: "running", current: r, waiting: [entry({ id: "w" })] }) })])!;
  assert.equal(l.name, "Landing feat/mesh-bar. step 6 of 9 · unit. 1 in line");
});

/** The counter counts every segment drawn: M is the track's length, N the running (or next waiting) one's place. */
function assertCounter(r: MergeRun, o: { landsLocally?: boolean; push?: boolean }, id: string) {
  const segs = runSegments(r, o);
  const m = /^step (\d+) of (\d+) · (.+)$/.exec(runNow(r, undefined, NOW, o));
  assert.ok(m, runNow(r, undefined, NOW, o));
  assert.equal(Number(m[2]), segs.length);
  const i = segs.findIndex((s) => s.id === id);
  assert.ok(i >= 0, id);
  assert.equal(Number(m[1]), i + 1);
  assert.equal(m[3], segs[i]!.label);
}

test("the counter counts every segment: usual run, installing, no push, a check added mid-run, between steps", () => {
  const checks = [{ id: "unit", label: "unit", source: "required" as const }, { id: "build", label: "build", source: "required" as const }];
  const usual = run([step("copy", "copy", "passed"), step("merge", "merge", "passed"), step("check:unit", "check", "running")], { checks });
  assertCounter(usual, {}, "check:unit");
  assert.deepEqual(runSegments(usual).filter((s) => s.state === "skipped").map((s) => s.id), ["setup", "install", "docs"]);
  const installs = run([step("copy", "copy", "passed"), step("merge", "merge", "passed"), step("install", "install", "running")], { checks });
  assertCounter(installs, {}, "install");
  const noPush = run([step("copy", "copy", "passed"), step("check:unit", "check", "passed"), step("check:build", "check", "running")], { checks });
  assertCounter(noPush, { push: false }, "check:build");
  assert.equal(runSegments(noPush, { push: false }).at(-1)!.state, "skipped");
  const before = runSegments(usual).length;
  const added = run(usual.steps, { checks: [...checks, { id: "e2e", label: "e2e", source: "picked" as const }] });
  assertCounter(added, {}, "check:unit");
  assert.equal(runSegments(added).length, before + 1);
  const between = run([step("copy", "copy", "passed"), step("merge", "merge", "passed"), step("check:unit", "check", "passed")], { checks });
  assertCounter(between, {}, "check:build");
  assert.equal(runNow(run([], { checks }), undefined, NOW), "Starting");
});

test("a running dry run is the bar's running state: Dry run · {branch}, never Landing, its track only the steps it runs", () => {
  const r = run([step("copy", "copy", "passed"), step("setup", "setup", "passed"), step("check:playbook", "check", "running")], { entry: "trial", branch: "feat/play", base: TIP });
  const trialNow = {
    trial: { run: "mr_1", commit: TIP, branch: "feat/play", verdict: "running" as const, by: { kind: "land" as const, entry: "me_9" }, startedAt: iso(60_000), needs: "adds the merge check Playbook tests" },
    run: r,
    progress: { at: 1, of: 2 },
  };
  const q = queue({ state: "running", trialNow, waiting: [entry({ id: "me_2", branch: "feat/next", position: 1 })] });
  const bar = reduceLanding([proj({ queue: q })], NOW).bar!.top;
  assert.equal(bar.title, "Dry run · feat/play");
  assert.doesNotMatch(`${bar.title} ${bar.sub} ${bar.oneLine}`, /Landing/);
  assert.equal(bar.sub, "check 1 of 2");
  assert.deepEqual(bar.segments.map((s) => s.id), ["copy", "setup", "check:playbook"]);
  assert.equal(bar.count?.text, "+1");
  assert.ok(bar.lines.some((l) => l.text === "Nothing lands from a dry run."));
  assert.ok(bar.peek.some((l) => l.text === "Needed: adds the merge check Playbook tests"));
  assert.deepEqual(bar.actions.map((a) => a.label), ["Checks", "Queue"]);
});
