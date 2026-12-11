// The merge queue UI tests' shared fixtures and driver (merge-queue-ui*.integration.test.ts): the merge queue's screens in a real Chrome, at 1280px and 390px: the composer's worktrees control
// and its modal, the session pane's Worktrees rows, a project's Merge Queue tab, one run's page and the
// onboarding of a project not set up. The app's own build, served from a scratch build with every
// request answered here (no server, no network); each action's verb call is recorded and checked.
// A guard: none of these screens says Restart, live or not live.
// Chrome or Chromium must be installed (as the tour tests: nothing is downloaded).
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { join, normalize } from "node:path";
import { after, before } from "node:test";
import type { Browser, BrowserContext, Locator, Page } from "playwright-core";
import type { MergeCard, MergeEntry, MergeQueueView, MergeRun, WorktreeMergeProject, WorktreeQueueInfo } from "../shared/merge-queue";
import type { SessionSummary, SessionWorktreeInfo } from "../shared/protocol";
import type { ProjectSummary } from "../shared/projects";
import type { SetupProposal, SetupStatus } from "../shared/setup-chat";
import { launchTourBrowser } from "./tours/browser";
import { builtApp } from "./built-app.test.helper";
import { formatHeldNote } from "../shared/topic-message";

export const ORIGIN = "http://sova.test";
// SOVA_MQ_UI_DIST=<dir>: drive a build made elsewhere (by hand, to show a tree without the change fails).
/** This tree's app, built once for every file that serves it (built-app.test.helper.ts). Only read. */
export const dist = process.env.SOVA_MQ_UI_DIST || (await builtApp());
let browser: Browser;

/** One Chrome for the calling test file: started before its tests, closed after (call at the file's top level). */
export function useBrowser(): void {
  before(async () => {
    browser = await launchTourBrowser();
  });
  after(async () => {
    await browser?.close();
  });
}

export const T0 = Date.now();
export const iso = (minAgo: number) => new Date(T0 - minAgo * 60_000).toISOString();
export const sha = (c: string) => c.repeat(40);
export const PID = "prj_sova0001";
export const ROOT_DIR = "/w/sova";
export const SETUP_BRANCH = "sova/setup-sova-1a2b3c";
export const SETUP_HEAD = "5e7c0de".padEnd(40, "0");
export const NO_SETUP: SetupStatus = { chat: null, setUp: { merge: false, release: false, deploy: false }, can: { open: true }, history: [] };
/** The Setup chat proposes on its branch; `trial`: the trial of its head, or none yet. */
export function setupProposed(trial: "passed" | null): SetupStatus {
  const t = trial ? { id: "mr_trial1", commit: SETUP_HEAD, at: "2026-11-05T05:00:00.000Z", pass: true, state: "passed" as const, checks: [{ name: "Tests", kind: "merge" as const, state: "passed" as const, durationMs: 1200, run: "mr_trial1", step: "check:tests" }] } : null;
  const proposal = { branch: SETUP_BRANCH, target: "master", commit: SETUP_HEAD, served: false, hash: "sha256:setup", services: [], files: [{ path: ".sova/project.json", status: "M", setup: true }, { path: "docs/x.md", status: "A", setup: false }], merge: { checks: [{ id: "tests", label: "Tests", run: ["sh", "test/run.sh"], timeoutSec: 60, optional: false, requires: [] }], target: "master", push: false, land: "local" }, trial: t, land: trial ? { can: true } : { can: false, why: "This setup branch has no passing trial at 5e7c0de: run a trial of it first." } } as unknown as SetupProposal;
  return { chat: { sessionId: "s-setup", title: "Setup · sova", state: "proposed", startedAt: "2026-11-05T04:50:00.000Z", branch: SETUP_BRANCH, proposal, setUp: { merge: false, release: false, deploy: false } }, setUp: { merge: false, release: false, deploy: false }, can: { open: true }, history: [] };
}
export const PATH = "/w/sessions/s1.jsonl";
export const NOTE = "Changes server code; restart Sova to pick it up.";

export const SESSION = {
  id: "s1",
  path: PATH,
  cwd: ROOT_DIR,
  title: "Composer drafts survive reload",
  createdAt: iso(120),
  lastActiveAt: iso(9),
  model: "mock/m1",
  context: { tokens: 1, window: 100_000 },
  live: null,
  origin: "web",
  archived: false,
  busy: false,
} as unknown as SessionSummary;

export const PROJECT: ProjectSummary = { id: PID, name: "sova", root: ROOT_DIR, origin: "folder", createdAt: iso(10_000), space: { kind: "standalone" } };

export const mergeProject: WorktreeMergeProject = { id: PID, root: ROOT_DIR, target: "master", checks: "declared", review: true };
export const qi = (x: Partial<WorktreeQueueInfo>): WorktreeQueueInfo => ({ id: "me_x", state: "queued", commit: sha("c"), notes: [], project: PID, ...x }) as WorktreeQueueInfo;
/** A row as the server sends it: `mergeServed` only where its project's merge setup is done (or is broken, still a
 *  setup); a row may say otherwise. */
export const setUpProject = (p: WorktreeMergeProject | undefined): boolean => !!p && (p.checks !== "unset" || !!p.invalid);
export const wt = (branch: string, x: Partial<SessionWorktreeInfo> = {}): SessionWorktreeInfo => ({
  ...(setUpProject("mergeProject" in x ? x.mergeProject : mergeProject) ? { mergeServed: true as const } : {}),
  path: `/w/.worktrees/sova-${branch.split("/")[1]}`,
  branch,
  status: "active",
  how: "created",
  exists: true,
  hasAgentDir: false,
  runningWorkers: 0,
  // Marked done by its chat at its head (worktree done), as every Ready to land or Done reading is.
  readiness: { path: "", branch, state: "ready", landing: { state: "ready", commit: sha("d") }, mark: { commit: sha("d"), at: 1 } },
  mergeProject,
  // The numbers and the head they were read at (the commit a Land pins).
  mergeStats: { ahead: 3, added: 40, removed: 2, head: sha("d") } as SessionWorktreeInfo["mergeStats"],
  ...x,
});

/** A decision only the user can make (§chat.merge-queue/decision): its question, choices that fill the message box,
 *  and the queue's note held until the user's answer goes with it. */
export const DECISION = {
  id: "dc_1",
  kind: "needs-you" as const,
  question: "Keep the Save button at the top, or move it under the form?",
  choices: ["Keep it at the top", "Move it under the form"],
  heldNote: { request: "rq_0123456789ab", text: "Place the Save button where the user says, then answer Fixed." },
  raisedBy: "merge-thread" as const,
  actions: [],
  at: iso(2),
};
/** Every state a row can be in. */
export const ALL_ROWS = [
  wt("feat/composer-drafts", {
    // When the branch last changed: drawn after its size.
    mergeStats: { ahead: 3, added: 40, removed: 2, head: sha("d"), headAt: iso(3 * 60) } as SessionWorktreeInfo["mergeStats"],
    mergeOwner: { session: "s1", path: PATH, title: "Composer drafts survive reload" },
    mergeSummary: { commit: sha("d"), state: "ready", bullets: ["Keeps a draft through a reload", "Restores the cursor where it was"] },
  }),
  wt("feat/composer-shortcuts"),
  wt("fix/paste-images", { queue: qi({ id: "me_q", state: "queued", position: 2, eta: { startsInMs: 4 * 60_000, takesMs: 9 * 60_000 }, newerCommits: 1 }) }),
  wt("feat/draft-sync-tabs", { readiness: { path: "", branch: "feat/draft-sync-tabs", state: "in-progress", dirtyCount: 3 } }),
  // Sent back at its commit (c), and still reading at that commit: no Land until a newer commit reads finished (al_4).
  wt("fix/draft-autosave-race", {
    queue: qi({ id: "me_f", state: "needs-fix", reason: "unit failed: src/lib/drafts.test.ts", run: "mr_fail" }),
    readiness: { path: "", branch: "fix/draft-autosave-race", state: "ready", landing: { state: "ready", commit: sha("c") } },
    mergeStats: { ahead: 3, added: 40, removed: 2, head: sha("c") } as SessionWorktreeInfo["mergeStats"],
  }),
  wt("fix/conflict-chip", {
    queue: qi({ id: "me_b", state: "behaviour-differs", conflict: { files: ["src/a.ts"], verdict: "behaviour-differs", ours: "Master retries the save twice.", theirs: "The branch never retries.", proposal: "Keep master's retry.", at: iso(3) } }),
  }),
  wt("feat/hack", { queue: qi({ id: "me_r", state: "needs-user", decision: DECISION } as Partial<WorktreeQueueInfo>) }),
  // Landed, with nothing left on the branch: the shared answer says so. A reading of real work would bring its own state back.
  wt("feat/composer-hints", {
    queue: qi({ id: "me_l", state: "landed", landed: { sha: sha("b"), from: sha("a"), at: iso(30), pushed: "pushed" }, notes: [{ kind: "thread", text: NOTE, at: iso(29) }] }),
    readiness: { path: "", branch: "feat/composer-hints", state: "merged", merged: true, left: "nothing" },
  }),
];
export const READY_ROWS = [ALL_ROWS[0]!, ALL_ROWS[1]!, ALL_ROWS[2]!, ALL_ROWS[7]!];

export const entry = (x: Partial<MergeEntry>): MergeEntry => ({
  id: "me_x",
  project: PID,
  target: "master",
  branch: "feat/x",
  session: PATH,
  commit: sha("c"),
  approval: { by: "land-button", at: iso(12), commit: sha("c") },
  state: "queued",
  runs: [],
  picks: [],
  notes: [],
  createdAt: iso(12),
  updatedAt: iso(5),
  ...x,
});

export const RUN: MergeRun = {
  id: "mr_now",
  entry: "me_c",
  project: PID,
  branch: "fix/worker-restore",
  base: sha("1"),
  commit: sha("2"),
  tip: sha("3"),
  checks: [{ id: "statecharts", label: "Statecharts", source: "picked", why: "statecharts/** changed" }],
  steps: [
    { id: "copy", kind: "copy", label: "Merge copy", result: "passed", ms: 4000, log: "copy.log" },
    { id: "setup", kind: "setup", label: "Setup", result: "passed", ms: 21_000, log: "setup.log" },
    { id: "merge", kind: "merge", label: "Merge onto master", result: "passed", ms: 1000, log: "merge.log" },
    { id: "check:typecheck", kind: "check", label: "Typecheck", result: "passed", ms: 48_000, source: "required", log: "t.log", counts: null },
    { id: "check:unit", kind: "check", label: "Unit tests", result: "running", ms: 60_000, source: "required", log: "u.log" },
    { id: "check:statecharts", kind: "check", label: "Statecharts", result: "pending", ms: 0, source: "picked", why: "The branch changes statecharts/merge.ts.", log: "s.log" },
    { id: "check:integration", kind: "check", label: "Integration", result: "pending", ms: 0, source: "trigger", why: "server/** changed", log: "i.log" },
    { id: "check:spec-replay", kind: "check", label: "Spec replay", result: "skipped", ms: 0, source: "trigger", detail: "skipped: no change to its paths", log: "r.log" },
  ],
  verdict: "running",
  startedAt: iso(3),
};
export const FAILED: MergeRun = {
  ...RUN,
  id: "mr_fail",
  entry: "me_f",
  branch: "fix/draft-autosave-race",
  verdict: "failed",
  blame: "branch",
  why: "“saves a draft once” fails with this branch and passes on master.",
  endedAt: iso(1),
  steps: [
    { id: "copy", kind: "copy", label: "Merge copy", result: "passed", ms: 4000, log: "copy.log" },
    { id: "check:unit", kind: "check", label: "Unit tests", result: "failed", ms: 70_000, source: "required", log: "u.log", failures: [{ file: "src/lib/drafts.test.ts", name: "saves a draft once", message: "expected 1, got 2" }] },
    { id: "rerun-tip:unit", kind: "rerun-tip", label: "Unit tests again", result: "failed", ms: 9000, log: "rt.log" },
    { id: "rerun-master:unit", kind: "rerun-master", label: "Unit tests on master alone", result: "passed", ms: 9000, log: "rm.log" },
  ],
};

export function viewOf(x: Partial<MergeQueueView> = {}): MergeQueueView {
  return {
    project: PID,
    root: ROOT_DIR,
    target: "master",
    batch: 1,
    state: "running",
    checks: "declared",
    review: true,
    served: true,
    current: RUN,
    checking: [entry({ id: "me_c", branch: "fix/worker-restore", state: "checking" })],
    waiting: [
      entry({ id: "me_w1", branch: "feat/pending-chip", state: "queued", position: 1, eta: { startsInMs: 6 * 60_000, takesMs: 9 * 60_000 } }),
      entry({ id: "me_w2", branch: "feat/replay-timeouts", state: "queued", position: 2, eta: { startsInMs: 15 * 60_000, takesMs: 22 * 60_000 }, newerCommits: 2, approval: { by: "typed", at: iso(8), commit: sha("c") } }),
    ],
    needsYou: [
      entry({ id: "me_b", branch: "fix/conflict-chip", state: "behaviour-differs", conflict: { files: ["src/a.ts"], verdict: "behaviour-differs", ours: "Master retries the save twice.", theirs: "The branch never retries.", proposal: "Keep master's retry.", at: iso(3) } }),
      entry({ id: "me_r", branch: "feat/hack", state: "needs-user", decision: DECISION }),
    ],
    needsFix: [entry({ id: "me_f", branch: "fix/draft-autosave-race", state: "needs-fix", reason: "unit failed: src/lib/drafts.test.ts", run: "mr_fail" })],
    recent: [
      {
        entry: entry({ id: "me_l", branch: "feat/composer-hints", state: "landed", landed: { sha: sha("b"), from: sha("a"), at: iso(30), pushed: "pushed" }, notes: [{ kind: "thread", text: NOTE, at: iso(29) }] }),
        run: { id: "mr_old", verdict: "passed", startedAt: iso(40), endedAt: iso(30) },
      },
    ],
    heads: { target: sha("1"), pushed: sha("1") },
    ready: [{ branch: "feat/ready-one", worktree: "/w/.worktrees/sova-ready-one", commit: sha("9"), ahead: 3 }],
    thread: { session: "/w/sessions/thread.jsonl", startedAt: iso(60), state: "idle" },
    at: iso(0),
    ...x,
  };
}

/** A coding session of the project, in its own worktree, and its branch facts. */
export const CODING = { ...SESSION, id: "c1", path: "/w/sessions/c1.jsonl", title: "Fix the cart", project: { kind: "coding", projectId: PID, operator: true } } as unknown as SessionSummary;
export const CODING_B = { ...SESSION, id: "c2", path: "/w/sessions/c2.jsonl", title: "Fix the badge", project: { kind: "coding", projectId: PID, operator: true } } as unknown as SessionSummary;
export const tree = (s: SessionSummary, branch: string) => ({
  sessionId: s.id,
  path: s.path,
  title: s.title,
  startedBy: "operator",
  branch,
  base: sha("1"),
  target: "master",
  running: false,
  workers: 0,
  createdAt: iso(50),
  worktree: `/w/.worktrees/sova-${branch.split("/")[1]}`,
  head: sha("8"),
  state: "open",
  merged: false,
  ahead: 2,
  dirty: false,
});
export const WORKTREES = { available: true, sessions: [tree(CODING, "sova/fix-cart"), tree(CODING_B, "sova/fix-badge")] };
/** The cart session as the session list reads it once its branch is Ready to land at the head the page shows (the
    Sessions tab's Land comes from that reading). `served`: the merge queue serves its repo; `invalid`: the project's
    .sova/project.json doesn't parse. */
export const codingReady = (served: boolean, invalid?: string): SessionSummary =>
  ({
    ...CODING,
    branches: [{ path: "/w/.worktrees/sova-fix-cart", branch: "sova/fix-cart", status: "active", exists: true, ...(served ? { mergeServed: true } : {}), mergeProject: { target: "master", checks: served && !invalid ? "declared" : "unset", ...(invalid ? { invalid } : {}) } }],
    readiness: { trees: [{ path: "/w/.worktrees/sova-fix-cart", branch: "sova/fix-cart", state: "ready", landing: { state: "ready", commit: sha("8") } }], since: 0 },
  }) as unknown as SessionSummary;
/** A proposed playbook run, its branch's hash valid: Merge Branch, or Land once the queue is set up. */
export const RUNTIME = {
  projectId: PID,
  standing: "registered",
  playbookState: "proposed",
  def: null,
  commit: null,
  suite: null,
  services: [],
  orphans: [],
  data: [],
  sources: [],
  drift: null,
  proof: null,
  registered: null,
  playbook: { label: "Project verbs playbook", branch: "sova/project-verbs", target: "master", branchHash: `sha256:${"f".repeat(64)}`, commit: sha("7"), proposes: "definition" },
  can: { onboard: false },
  feed: [],
};

export const CONTENT: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".json": "application/json", ".webmanifest": "application/manifest+json" };

export interface Opened {
  page: Page;
  ctx: BrowserContext;
  /** Each verb call: its name and body. */
  calls: { verb: string; body: Record<string, unknown> }[];
  /** From now on the server answers the worktree rows through `f`. */
  move(f: (rows: SessionWorktreeInfo[]) => SessionWorktreeInfo[]): void;
  /** Every frame the page sent on the chat's socket: a prompt or steer here would be a post into the chat. */
  frames: string[];
  /** Each diff read's query (GET /api/diff/summary|patch), in order. */
  diffs: { kind: "summary" | "patch"; query: URLSearchParams }[];
}

/** Sova at `width` on `hash`, every request answered: the session, its worktrees, the project, its queue. */
export async function open(width: number, hash: string, o: { rows?: SessionWorktreeInfo[]; view?: MergeQueueView; cards?: MergeCard[]; items?: unknown[]; sessions?: SessionSummary[]; home?: string; setup?: () => SetupStatus; /** A verb's own answer (a refusal), else the default below. */ answer?: (verb: string, body: Record<string, unknown>) => Record<string, unknown> | undefined } = {}): Promise<Opened> {
  const phone = width < 768;
  // Reduced motion: a screenshot shows each screen's end state, never a fade half-way.
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, hasTouch: phone, isMobile: phone, reducedMotion: "reduce" });
  const page = await ctx.newPage();
  const calls: Opened["calls"] = [];
  /** merge.setup dry runs: each starts a run; the view's tryRun ends it, failing the first time, passing after. */
  let tries = 0;
  /** Set by a test: what the server answers from now on (a branch that moved after the page read it). */
  let moved: ((rows: SessionWorktreeInfo[]) => SessionWorktreeInfo[]) | undefined;
  let tryRun: MergeRun | undefined;
  const json = (body: unknown, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });
  const ok = (verb: string, merge: unknown) => ({ v: 1, verb, project: ROOT_DIR, instance: null, slot: null, generation: null, checkout: null, branch: null, ok: true, changed: true, state: "stopped", steps: [], services: [], data: [], links: [], defHash: null, merge });
  const frames: string[] = [];
  const diffs: Opened["diffs"] = [];
  const items = o.items ?? [{ id: "u1", kind: "user", text: "Make drafts survive a reload.", at: iso(20) }];
  await page.routeWebSocket(/.*/, (ws) => {
    if (!new URL(ws.url()).pathname.startsWith("/ws/chat")) return;
    ws.onMessage((m) => frames.push(String(m)));
    ws.send(JSON.stringify({ type: "hello", items, isStreaming: false, model: "mock/m1", thinking: "off", context: null }));
  });
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== ORIGIN) return route.abort();
    const p = url.pathname;
    const verb = /^\/api\/project-services\/(merge\.[a-z-]+)$/.exec(p)?.[1];
    if (verb) {
      const body = JSON.parse(route.request().postData() ?? "{}") as Record<string, unknown>;
      calls.push({ verb, body });
      const own = o.answer?.(verb, body);
      if (own) return route.fulfill(json({ ...ok(verb, undefined), ...own }));
      if (verb === "merge.status") return route.fulfill(json(ok(verb, { view: { ...(o.view ?? viewOf()), ...(tryRun ? { tryRun } : {}) } })));
      if (verb === "merge.setup" && body.dryRun) {
        tries++;
        const run = { ...RUN, id: `mr_try${tries}`, verdict: "running" as const };
        tryRun =
          tries === 1
            ? { ...run, verdict: "failed", why: "install stopped: no lockfile found: it fails on master itself, so it is the project's setup to fix, not any branch's" }
            : { ...run, verdict: "passed", why: "the checks pass on master" };
        return route.fulfill(json(ok(verb, { run })));
      }
      if (verb === "merge.try") return route.fulfill(json(ok(verb, { trial: { run: "mr_trial1", commit: body.commit, verdict: "running" }, run: { ...RUN, id: "mr_trial1", verdict: "running" } })));
      if (verb === "merge.logs") {
        const run = body.run === "mr_fail" ? FAILED : body.run === "mr_unclear" ? UNCLEAR_RUN : RUN;
        return route.fulfill(json(ok(verb, { run, lines: [`log of ${String(body.step ?? "every step")}`, "14:06 ok"] })));
      }
      return route.fulfill(json(ok(verb, { entry: entry({}) })));
    }
    if (p === "/api/sessions") return route.fulfill(json(o.sessions ?? [SESSION, CODING, CODING_B]));
    if (p === "/api/sessions/dir") return o.home ? route.fulfill(json({ sessionsDir: `${o.home}/.pi/agent/sessions`, home: o.home })) : route.fulfill(json({ error: "no home" }, 500));
    if (p === "/api/diff/summary" || p === "/api/diff/patch") {
      diffs.push({ kind: p.endsWith("summary") ? "summary" : "patch", query: url.searchParams });
      return route.fulfill(json(p.endsWith("summary") ? { ...DIFF_SUMMARY, scope: Object.fromEntries(url.searchParams) } : { path: url.searchParams.get("file"), status: "M", patch: DIFF_PATCH, base: DIFF_SUMMARY.base, head: DIFF_SUMMARY.head }));
    }
    if (p === `/api/projects/${PID}/setup/merge`) {
      calls.push({ verb: "setup.merge", body: JSON.parse(route.request().postData() ?? "{}") });
      return route.fulfill(json({ queued: false, setup: o.setup ? o.setup() : NO_SETUP }));
    }
    if (p === `/api/projects/${PID}/setup`) {
      if (route.request().method() === "POST") {
        calls.push({ verb: "setup.open", body: JSON.parse(route.request().postData() ?? "{}") });
        return route.fulfill(json({ sessionId: SESSION.id, path: SESSION.path, reopened: false }, 201));
      }
      return route.fulfill(json(o.setup ? o.setup() : NO_SETUP));
    }
    if (p === `/api/projects/${PID}/runtime`) return route.fulfill(json(RUNTIME));
    if (p === `/api/projects/${PID}/overseer/worktrees`) return route.fulfill(json(WORKTREES));
    if (p === `/api/projects/${PID}/runtime/merge` || p === `/api/projects/${PID}/overseer/worktrees/merge`) {
      calls.push({ verb: p.endsWith("runtime/merge") ? "runtime.merge" : "worktrees.merge", body: JSON.parse(route.request().postData() ?? "{}") });
      return route.fulfill(json(p.endsWith("runtime/merge") ? RUNTIME : WORKTREES));
    }
    if (p === "/api/transcript") return route.fulfill(json({ items, context: null }));
    if (p === `/api/merge-queue/projects/${PID}/branch-summary`) {
      calls.push({ verb: "branch-summary.retry", body: JSON.parse(route.request().postData() ?? "{}") });
      return route.fulfill(json({ ok: true, state: "writing" }));
    }
    if (p === `/api/merge-queue/projects/${PID}/switch`) {
      const body = JSON.parse(route.request().postData() ?? "{}") as { on?: boolean };
      calls.push({ verb: "switch", body });
      return route.fulfill(json({ on: !!body.on, changed: true }));
    }
    if (p === "/api/merge-queue/cards") return route.fulfill(json({ cards: url.searchParams.get("session") === SESSION.id ? (o.cards ?? []) : [] }));
    if (p === "/api/insights/session") return route.fulfill(json({ outline: null, compactions: [], teams: [], workers: [], worktrees: moved ? moved(o.rows ?? ALL_ROWS) : (o.rows ?? ALL_ROWS) }));
    if (p === "/api/projects") return route.fulfill(json({ projects: [PROJECT] }));
    if (p === `/api/projects/${PID}`) return route.fulfill(json(PROJECT));
    if (p === "/api/overseer/attention") return route.fulfill(json({ generatedAt: T0, counts: { act: 0, decide: 0, fyi: 0 }, items: [] }));
    if (p === "/api/overseer") return route.fulfill(json({ history: [], badge: { act: 0, decide: 0 }, unread: 0, proactivity: "badge", busy: false }));
    if (p === "/api/session-groups" || p === "/api/extensions") return route.fulfill(json([]));
    if (p === "/api/schedules") return route.fulfill(json({ schedules: [] }));
    if (p === "/api/settings") return route.fulfill(json({ experimental: {}, alignment: { review: false } }));
    if (p.startsWith("/api/") || p.startsWith("/ws") || p === "/sw.js") return route.fulfill(json({}, 404));
    const file = normalize(join(dist, p === "/" ? "index.html" : p));
    if (file.startsWith(dist) && existsSync(file) && statSync(file).isFile()) {
      const ext = /\.[a-z0-9]+$/.exec(file)?.[0] ?? "";
      return route.fulfill({ status: 200, contentType: CONTENT[ext] ?? "application/octet-stream", body: readFileSync(file) });
    }
    return route.fulfill({ status: 200, contentType: "text/html", body: readFileSync(join(dist, "index.html")) });
  });
  await page.goto(`${ORIGIN}/${hash}`);
  assert.equal(await page.evaluate(() => innerWidth), width);
  return { page, ctx, calls, frames, diffs, move: (f) => (moved = f) };
}

/** MQ_UI_SHOTS=<dir>: keep a screenshot of each screen (by hand, for a look). */
export const shot = async (page: Page, name: string) => {
  const dir = process.env.MQ_UI_SHOTS;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: join(dir, `${name}.png`), fullPage: false });
};

/** Every row action in `scope` (the rows' actions and an open confirm's two): Land's size, button-sm's height, at
 *  its label's width, never stretched or lifted to 44px, on every width and pointer. The ▾ is checked for height. */
export async function rowActionsSized(scope: Locator, what: string) {
  const r = await scope.evaluate((root) => {
    const sm = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--control-sm"));
    const bad: string[] = [];
    let n = 0;
    for (const el of root.querySelectorAll<HTMLElement>(":is(.wt-queue-act, .mq-row-act, .wt-queue-confirm-act) .button")) {
      if (!el.getClientRects().length) continue;
      n++;
      const b = el.getBoundingClientRect();
      const name = el.getAttribute("aria-label") ?? el.textContent?.trim() ?? "?";
      if (Math.abs(b.height - sm) > 0.5) bad.push(`${name}: ${b.height}px tall, not ${sm}`);
      if (el.getAttribute("aria-haspopup") === "menu") continue;
      const cs = getComputedStyle(el);
      const range = document.createRange();
      range.selectNodeContents(el);
      const natural = range.getBoundingClientRect().width + [cs.paddingLeft, cs.paddingRight, cs.borderLeftWidth, cs.borderRightWidth].reduce((s, v) => s + parseFloat(v), 0);
      if (b.width > natural + 1.5) bad.push(`${name}: ${b.width}px wide, its label needs ${natural}`);
    }
    return { bad, n };
  });
  assert.ok(r.n > 0, `${what}: row actions found`);
  assert.deepEqual(r.bad, [], `${what}: every row action at Land's size`);
}

export async function until(what: string, ok: () => boolean | Promise<boolean>, ms = 10_000) {
  const t0 = Date.now();
  while (!(await ok())) {
    if (Date.now() - t0 >= ms) assert.fail(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 50));
  }
}
/** The words as written (chips draw uppercase; innerText would read them so). */
export const words = async (l: { textContent(): Promise<string | null> }) => (await l.textContent()) ?? "";
export const called = (o: Opened, verb: string) => until(`a ${verb} call`, () => o.calls.some((c) => c.verb === verb));
export const lastCall = (o: Opened, verb: string) => [...o.calls].reverse().find((c) => c.verb === verb)!;
/** Land asks first: it opens the row's confirm (its actions step aside) with focus on the confirm's action, and only
    that action lands. `confirm` is the action's words: "Land 3 Commits" from the row's count. */
export async function confirmLand(o: Opened, scope: Locator, branch: string, confirm: string | RegExp = /^Land (\d+ Commits?|Branch)$/) {
  const before = o.calls.filter((c) => c.verb === "merge.add").length;
  await scope.getByRole("button", { name: `Land ${branch}`, exact: true }).click();
  const ask = scope.getByRole("group", { name: `Land ${branch}`, exact: true });
  await ask.waitFor();
  assert.equal(o.calls.filter((c) => c.verb === "merge.add").length, before, "Land alone lands nothing");
  const go = ask.getByRole("button", { name: confirm });
  await until("focus on the confirm's action", () => go.evaluate((el) => el === document.activeElement));
  await go.click();
}

/** No screen of the queue says Restart, live or not live. Notes are the merge thread's own words, so they're left out. */
export async function noRestartOrLive(page: Page, scope: string) {
  const text = await page.locator(scope).first().evaluate((el) => {
    const c = el.cloneNode(true) as HTMLElement;
    for (const n of c.querySelectorAll(".wt-queue-note, .mq-note, .mq-card-note")) n.remove();
    return `${c.innerText} ${[...c.querySelectorAll("[aria-label],[title]")].map((e) => `${e.getAttribute("aria-label") ?? ""} ${e.getAttribute("title") ?? ""}`).join(" ")}`;
  });
  assert.doesNotMatch(text, /\brestart|\bnot live\b|\blive\b/i, `${scope} says Restart or live: ${text.slice(0, 400)}`);
}
export const noSideScroll = async (page: Page) => assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, "nothing scrolls sideways");

/** The chat's rows: Land typed early, the chat went on, then later messages. */
export const CHAT_ITEMS = [
  { id: "u1", kind: "user", text: "land it", at: iso(40) },
  { id: "a1", kind: "assistant-text", text: "Queued.", at: iso(39), model: "mock/m1" },
  { id: "u2", kind: "user", text: "Now the badge.", at: iso(10) },
  { id: "a2", kind: "assistant-text", text: "On it.", at: iso(9), model: "mock/m1" },
];
export const mc = (id: string, branch: string, x: Partial<MergeCard>): MergeCard => ({
  id,
  entry: id,
  session: SESSION.id,
  project: PID,
  root: ROOT_DIR,
  branch,
  target: "master",
  commit: sha("c"),
  approvedBy: "typed",
  state: "queued",
  notes: [],
  revisions: [{ id: `${id}:1`, kind: "approved", at: iso(40), after: "u1", state: "queued", position: 1 }],
  updatedAt: iso(1),
  ...x,
});
export const LANDED_AT = iso(5);
/** Seven branches, seven cards: one landed (its approval folded above), one of every other kind. */
export const CARDS: MergeCard[] = [
  mc("me_a", "feat/settle-cpu", {
    state: "landed",
    stats: { commits: 8, added: 970, removed: 45 },
    landed: { sha: sha("4"), from: sha("1"), at: LANDED_AT, pushed: "not-pushed", pushWhy: "push held: private names not set up yet" },
    newerCommits: 1,
    head: sha("5"),
    notes: [
      { kind: "thread", text: NOTE, at: LANDED_AT },
      { kind: "flaky", text: "server/a.test.ts failed, then passed on a rerun", at: LANDED_AT },
    ],
    revisions: [
      { id: "me_a:1", kind: "approved", at: iso(40), after: "u1", state: "queued", position: 1 },
      { id: "me_a:2", kind: "landed", at: LANDED_AT, after: "a2", state: "landed" },
    ],
  }),
  mc("me_b", "fix/conflict-chip", {
    state: "behaviour-differs",
    conflict: { files: ["src/a.ts"], verdict: "behaviour-differs", ours: "Master retries the save twice.", theirs: "The branch never retries.", proposal: "Keep master's retry.", at: iso(4) },
    revisions: [
      { id: "me_b:1", kind: "approved", at: iso(40), after: "u1", state: "queued", position: 2 },
      { id: "me_b:2", kind: "behaviour-differs", at: iso(4), after: "a2", state: "behaviour-differs" },
    ],
  }),
  mc("me_c", "feat/hack", {
    state: "needs-user",
    decision: DECISION,
    revisions: [{ id: "me_c:1", kind: "needs-fix", at: iso(3), after: "a2", state: "needs-user" }],
  }),
  // Back with the chat: one card in place, the try and the reason, the chat's answer, and only Remove from Queue.
  mc("me_g", "feat/save-hint", {
    state: "with-chat",
    standing: { phase: "with-chat", try: 2, of: 3, why: "Unit tests failed", answer: { kind: "cant", why: "the test needs a network", at: iso(1) } },
    revisions: [{ id: "me_g:1", kind: "approved", at: iso(39), after: "a1", state: "queued", position: 3 }],
  } as Partial<MergeCard>),
  mc("me_d", "fix/worker-restore", { state: "checking", progress: { done: 4, total: 7 }, revisions: [{ id: "me_d:1", kind: "approved", at: iso(39), after: "a1", state: "queued", position: 1 }] }),
  mc("me_e", "feat/pending-chip", { state: "queued", position: 2, eta: { startsInMs: 6 * 60_000, takesMs: 9 * 60_000 }, revisions: [{ id: "me_e:1", kind: "approved", at: iso(39), after: "a1", state: "queued", position: 2 }] }),
  mc("me_f", "fix/draft-autosave-race", {
    state: "needs-fix",
    run: "mr_fail",
    reason: "Unit tests fail with this branch and pass on master.",
    failures: [{ run: "mr_fail", step: "check:unit", label: "Unit tests", detail: "1 failed", tests: ["src/lib/drafts.test.ts › saves a draft once"] }],
    explanation: { text: "The autosave timer now fires twice when the tab regains focus.", at: iso(2) },
    revisions: [{ id: "me_f:1", kind: "needs-fix", at: iso(2), after: "a2", state: "needs-fix", run: "mr_fail" }],
  }),
];
/** Can't tell whose failure: the build fails on the merge and on master alone, naming no tests. */
export const UNCLEAR_WHY = "Build failed with this branch and on master alone, and names no tests";
export const UNCLEAR = [{ check: "build", label: "Build", run: "mr_unclear", step: "rerun-master:build", why: "fails with this branch and on master alone, naming no tests" }];
export const UNCLEAR_RUN: MergeRun = {
  ...RUN,
  id: "mr_unclear",
  entry: "me_u",
  branch: "feat/slow-build",
  verdict: "waiting",
  why: UNCLEAR_WHY,
  endedAt: iso(1),
  steps: [
    { id: "check:build", kind: "check", label: "Build", result: "failed", ms: 50_000, source: "required", log: "b.log" },
    { id: "rerun-master:build", kind: "rerun-master", label: "Build on master alone", result: "failed", ms: 40_000, log: "bm.log" },
  ],
};
export const POSTS = /"type":"(prompt|steer|follow_up)"/;

/** What Review Changes reads: one committed file and one uncommitted (untracked) one. */
export const DIFF_SUMMARY = {
  repo: "/w/.worktrees/sova-ready-one",
  base: { label: "master (merge-base)", oid: sha("1") },
  head: { label: "feat/ready-one with uncommitted files" },
  files: [
    { path: "src/a.ts", status: "M", added: 3, removed: 1 },
    { path: "src/loose.ts", status: "A", added: 2, removed: 0, untracked: true, uncommitted: true },
  ],
  totals: { files: 2, added: 5, removed: 1 },
  uncommitted: 1,
  generatedAt: T0,
};
export const DIFF_PATCH = "diff --git a/src/a.ts b/src/a.ts\n--- a/src/a.ts\n+++ b/src/a.ts\n@@ -1 +1 @@\n-old\n+new\n";
/** An archived chat of the project, and the three ready rows: its chat known, none found, an archived one. */
export const ARCHIVED = { ...SESSION, id: "c3", path: "/w/sessions/c3.jsonl", title: "Old search", archived: true } as unknown as SessionSummary;
export const READY: MergeQueueView["ready"] = [
  {
    branch: "feat/ready-one",
    worktree: "/w/.worktrees/sova-ready-one",
    commit: sha("9"),
    ahead: 3,
    added: 40,
    removed: 2,
    headAt: iso(2 * 24 * 60),
    session: "c2",
    summary: { commit: sha("9"), state: "ready", bullets: ["Shows what each branch does in a few plain bullets", "Fixes the badge color on a narrow screen, so it no longer wraps onto a second line and overlaps the chat's title"] },
  },
  { branch: "feat/no-chat", worktree: "/w/.worktrees/sova-no-chat", commit: sha("8"), ahead: 1, added: 6, removed: 1, summary: { commit: sha("8"), state: "writing" } },
  { branch: "feat/search-ab-with-a-much-longer-branch-name", worktree: "/w/.worktrees/sova-search-ab", commit: sha("7"), ahead: 12, added: 310, removed: 88, session: "c3", sessionArchived: true, summary: { commit: sha("7"), state: "failed", bullets: ["Searches the archive"], stale: { commit: sha("6") } } },
];
export const hashOf = (page: Page) => page.evaluate(() => location.hash);
/** One of the Merge Queue tab's own tabs, by its label (its count after it): picked, then shown. */
export async function showTab(page: Page, label: string) {
  const t = page.getByRole("tablist", { name: "Merge queue" }).getByRole("tab", { name: new RegExp(`^${label}( · \\d+)?$`) });
  await t.click();
  await until(`${label} shown`, async () => (await t.getAttribute("aria-selected")) === "true");
}
/** The Merge Queue tab's Waiting, which starts closed: opened. */
export async function openWaiting(page: Page) {
  const b = page.locator(".mq-tab").getByRole("button", { name: /^Waiting · / });
  await b.click();
  await until("Waiting open", async () => (await b.getAttribute("aria-expanded")) === "true");
}
export const box = async (l: { boundingBox(): Promise<{ x: number; y: number; width: number; height: number } | null> }) => (await l.boundingBox())!;
/** Which edges of a tab strip fade (the design system's .tabs mask, its edge widths read from the strip), and whether
    it overflows. */
export const stripFade = (strip: Locator) =>
  strip.evaluate((el) => {
    const cs = getComputedStyle(el);
    const w = (p: string) => parseFloat(cs.getPropertyValue(p)) || 0;
    return { start: w("--tabs-fade-start") > 0, end: w("--tabs-fade-end") > 0, overflows: el.scrollWidth > el.clientWidth };
  });
/** The strip's top against the top of the pane that scrolls it, and that pane's scroll. `toTop`: scroll it there first. */
export const stripAtTop = (strip: Locator, toTop = false) =>
  strip.evaluate((el, toTop) => {
    let p = el.parentElement;
    while (p && !/auto|scroll/.test(getComputedStyle(p).overflowY)) p = p.parentElement;
    const pane = p ?? (document.scrollingElement as HTMLElement);
    const top = () => (p ? p.getBoundingClientRect().top : 0);
    if (toTop) pane.scrollTop += el.getBoundingClientRect().top - top();
    return { gap: el.getBoundingClientRect().top - top(), y: el.getBoundingClientRect().top, scroll: pane.scrollTop, atEnd: pane.scrollTop + pane.clientHeight >= pane.scrollHeight - 1 };
  }, toTop);
/** The strip's top where it rests: read at animation frames (what is painted), once two frames in a row agree. A read
    in a task of its own can land inside a pick's re-render, where the pane is clamped for a moment and put back before
    the next frame is painted. (Checked against a scratch build without the panel's kept height in QueueTabs: the strip
    rests about 270 px and 400 px lower, and this fails.) */
export const stripSettled = (strip: Locator) =>
  strip.evaluate(
    (el) =>
      new Promise<number>((done) => {
        let last = Number.NaN;
        let frames = 0;
        const read = () => {
          const y = el.getBoundingClientRect().top;
          if (Math.abs(y - last) < 0.5 || ++frames > 300) done(y);
          else {
            last = y;
            requestAnimationFrame(read);
          }
        };
        requestAnimationFrame(read);
      }),
  );

