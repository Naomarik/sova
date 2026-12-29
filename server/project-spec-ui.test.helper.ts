// The project Spec tab's browser tests' fixtures and driver (project-spec-ui.integration.test.ts), after
// merge-queue-ui.test.helper.ts: this tree's own build, served from a scratch origin with every request answered
// here (no server, no network), in a real Chrome. The view answered is typed by the shared contract
// (shared/spec-view.ts) and its measures are built by the server's own builder (projects/spec-metrics.ts), so the
// page is driven with an answer shaped as the route shapes it. Each read of the tab's three routes is recorded.
// Chrome or Chromium must be installed (as the tour tests: nothing is downloaded).
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { join, normalize } from "node:path";
import { after, before } from "node:test";
import type { Browser, BrowserContext, Page } from "playwright-core";
import type { ProjectSummary } from "../shared/projects";
import type { SpecActivity, SpecActivityActor, SpecActivityRow, SpecActivityUse, SpecUseAnswer, SpecUseExcluded } from "../shared/spec-activity";
import type { SpecDetailAnswer, SpecMetric, SpecPromise, SpecView } from "../shared/spec-view";
import { builtApp } from "./built-app.test.helper";
import { activityMetrics, updates as ruleUpdates } from "./projects/spec-metrics";
import { launchTourBrowser } from "./tours/browser";

export const ORIGIN = "http://sova.test";
/** This tree's app, built once for every file that serves it (built-app.test.helper.ts). Only read. */
export const dist = await builtApp();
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

const DAY_MS = 86_400_000;
export const T0 = Date.now();
/** The UTC day `n` days before today, as the records write it. */
export const day = (n: number): string => new Date(T0 - n * DAY_MS).toISOString().slice(0, 10);
/** An instant at 09:30 UTC `n` days before today. */
export const at = (n: number): string => `${day(n)}T09:30:00.000Z`;
export const PID = "prj_shop0001";
export const PROJECT: ProjectSummary = { id: PID, name: "shop", root: "/w/shop", origin: "folder", createdAt: at(400), space: { kind: "standalone" } };
export const REV = "3f9c1a7b2e4d5f60718293a4b5c6d7e8f9012345";
export const OLD_REV = "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678";

export const WORDS = "The cart shows the **total of its lines**, tax included, and updates it when a line changes.";

/** Three promises: one checked with decisions, a test and results; one whose check no longer matches; one with no check and a test that never ran. */
export const TOTAL: SpecPromise = {
  id: "cart/total",
  title: "The cart shows its total",
  text: WORDS,
  kind: "behavior",
  file: "spec/claims/cart.md",
  labels: { authority: "accepted", evidence: "verified" },
  agreed: { by: "user", at: at(6), older: true },
  check: { mark: "checked", binding: "matches", at: at(2), by: "user", revision: REV },
  codeMoved: "not-moved",
  decisionIds: ["dc1", "dc2"],
  testState: "passing",
};
export const EMPTY: SpecPromise = {
  id: "cart/empty",
  title: "An empty cart says so",
  text: "Show a message when the basket is empty.",
  kind: "behavior",
  file: "spec/claims/cart.md",
  labels: { authority: "accepted" },
  check: { mark: "unchecked", binding: "changed", at: at(20), revision: OLD_REV },
  codeMoved: "moved",
  decisionIds: [],
  testState: "none-linked",
};
export const RECEIPT: SpecPromise = {
  id: "checkout/receipt",
  title: "A receipt follows every order",
  text: "Email a receipt on checkout.",
  kind: "surface",
  file: "spec/claims/checkout.md",
  labels: {},
  check: { mark: "unchecked", binding: "no-check" },
  codeMoved: "no-check",
  decisionIds: [],
  testState: "missing",
};
export const PROMISES = [TOTAL, EMPTY, RECEIPT];

const chat: SpecActivityActor = { key: "a1", kind: "parent", label: "Chat" };
const worker: SpecActivityActor = { key: "a2", kind: "worker", label: "Worker 1", parent: "a1" };
const edit = (id: string, actor: SpecActivityActor, promise: SpecPromise, classification: SpecActivityRow["classification"], x: Partial<SpecActivityRow> = {}): SpecActivityRow => ({
  id,
  promise: promise.id,
  promiseTitle: promise.title,
  actor,
  edit: { at: at(3), path: "src/cart/total.ts", tool: "edit" },
  classification,
  preExisting: true,
  ...x,
});
const ROWS = [
  edit("r1", chat, TOTAL, "before", { passage: { id: TOTAL.id, version: { kind: "agreed", at: at(6) }, delivery: "whole", at: at(3) } }),
  edit("r2", chat, EMPTY, "after"),
  edit("r3", worker, TOTAL, "before", { handoff: "attached", passage: { id: TOTAL.id, version: null, delivery: "whole", at: at(3) } }),
  edit("r4", worker, EMPTY, "unknown", { handoff: "unknown", why: "handoff-not-recorded" }),
];

/** One editing session's use, with every count defaulted to a read zero. */
const useSession = (actor: SpecActivityActor, x: Partial<SpecActivityUse> = {}): SpecActivityUse => ({
  actor,
  editing: true,
  firstEditAt: at(3),
  firstTurn: "in-period",
  startedNew: true,
  resumed: false,
  zeroCalls: false,
  toolCalls: 0,
  toolAnswered: 0,
  toolFailed: 0,
  toolUnknown: 0,
  commandAttempts: 0,
  commandFailed: 0,
  commandUnknown: 0,
  commandUnconfirmed: 0,
  draftEdits: 0,
  lookedFirst: "no",
  answersBeforeFirstEdit: 0,
  mappedPromises: 0,
  rulesBeforeEditing: 0,
  ...x,
});

/** The totals the server derives from the editing sessions: tool and command counted apart. */
export function useOf(sessions: SpecActivityUse[], excluded: SpecUseExcluded[] = []): SpecUseAnswer {
  const sum = (f: (s: SpecActivityUse) => number) => sessions.reduce((n, s) => n + f(s), 0);
  const editingSessions = sessions.length;
  return {
    read: "ok",
    sessions,
    excluded,
    totals: {
      editingSessions,
      resumedSessions: sessions.filter((s) => s.resumed).length,
      zeroCallSessions: sessions.filter((s) => s.zeroCalls).length,
      answeredSessions: sessions.filter((s) => s.toolAnswered > 0).length,
      lookedFirstSessions: sessions.filter((s) => s.lookedFirst === "before").length,
      lookedFirstUnknown: sessions.filter((s) => s.lookedFirst === "unknown").length,
      draftSessions: sessions.filter((s) => s.draftEdits > 0).length,
      toolCalls: sum((s) => s.toolCalls),
      toolAnswered: sum((s) => s.toolAnswered),
      toolFailed: sum((s) => s.toolFailed),
      toolUnknown: sum((s) => s.toolUnknown),
      commandAttempts: sum((s) => s.commandAttempts),
      commandFailed: sum((s) => s.commandFailed),
      commandUnknown: sum((s) => s.commandUnknown),
      commandUnconfirmed: sum((s) => s.commandUnconfirmed),
      draftEdits: sum((s) => s.draftEdits),
      answersBeforeFirstEdit: sum((s) => s.answersBeforeFirstEdit),
      mappedPromises: sum((s) => s.mappedPromises),
      rulesBeforeEditing: sum((s) => s.rulesBeforeEditing),
      ruleSessions: sessions.filter((s) => s.rulesBeforeEditing > 0).length,
      averageToolCalls: editingSessions ? sum((s) => s.toolCalls) / editingSessions : null,
    },
  };
}

/** The parent chat looked after its first edit; the worker looked before it. */
export const USE_CHAT = useSession(chat, {
  toolCalls: 2, toolAnswered: 1, toolFailed: 1, commandAttempts: 1, commandUnconfirmed: 1, draftEdits: 1,
  firstAnswerAt: at(4), firstEditAt: at(3), lookedFirst: "after", mappedPromises: 2, rulesBeforeEditing: 1,
  mode: { spec: true, rest: "align on" },
});
export const USE_WORKER = useSession(worker, {
  toolCalls: 1, toolAnswered: 1, commandAttempts: 0, draftEdits: 0,
  firstAnswerAt: at(2), firstEditAt: at(3), lookedFirst: "before", answersBeforeFirstEdit: 1, mappedPromises: 2, rulesBeforeEditing: 1,
});

function activityOf(since: string, until: string): SpecActivity {
  return {
    read: "ok",
    interval: { since, until, bounds: "[)" },
    adoption: [
      { id: "ad1", actor: chat, firstTurnAt: at(4), mode: { spec: true, rest: "align on" } },
      { id: "ad2", actor: worker, firstTurnAt: at(3) },
    ],
    rows: ROWS,
    mappingGaps: [],
    actors: [
      { actor: chat, rows: ["r1", "r2"], counts: { before: 1, after: 1, partial: 0, "title-only": 0, "none-full-capture": 0, "incomplete-record": 0, unknown: 0 } },
      { actor: worker, rows: ["r3", "r4"], counts: { before: 1, after: 0, partial: 0, "title-only": 0, "none-full-capture": 0, "incomplete-record": 0, unknown: 1 } },
    ],
    unread: [],
    use: useOf([USE_CHAT, USE_WORKER]),
  };
}

/** The view as the route answers it for the days asked: the interval is the request's own. */
export function specView(since: string, until: string, x: Partial<SpecView> = {}): SpecView {
  const activity = activityOf(since, until);
  const all = PROMISES.map((p) => p.id);
  const of = "current promises";
  return {
    state: "ok",
    revisionRead: REV,
    interval: { since, until, bounds: "[)" },
    snapshot: [
      { id: "promises", label: "Promises", definition: "Behavior and surface records in the current spec.", denominatorLabel: of, of: "promises", rows: all, denominator: 3 },
      { id: "checked", label: "Checked", definition: "Promises whose check still matches the record and its words.", denominatorLabel: of, of: "promises", rows: [TOTAL.id], denominator: 3 },
      { id: "with-decisions", label: "With decisions", definition: "Promises with at least one recorded decision.", denominatorLabel: of, of: "promises", rows: [TOTAL.id], denominator: 3 },
      { id: "with-tests", label: "With tests", definition: "Promises that name at least one test, whether or not it ran.", denominatorLabel: of, of: "promises", rows: [TOTAL.id, RECEIPT.id], denominator: 3 },
    ],
    events: [
      { id: "decisions", label: "Decisions", definition: "Decisions on a current promise dated in the period.", denominatorLabel: "decisions on current promises", of: "decisions", rows: ["dc1", "dc2"], denominator: 2 },
      { id: "unlinked", label: "Unlinked decisions", definition: "Local decisions dated in the period that are on no current promise.", denominatorLabel: "local decisions in the period", of: "unlinked", rows: ["u1"], denominator: 3 },
      { id: "results", label: "Test results", definition: "Shared results of named tests dated in the period.", denominatorLabel: "shared results", of: "results", rows: ["res1", "res2"], denominator: 2 },
      { id: "edits", label: "First mapped edits", definition: "Each session's first edit in the period of a file a promise maps.", denominatorLabel: "session and promise pairs", of: "activity", rows: ROWS.map((r) => r.id), denominator: 4 },
    ],
    metrics: activityMetrics(activity),
    promises: PROMISES,
    decisions: [
      {
        id: "dc1", promise: TOTAL.id, statement: "Totals include tax.", basis: "accepted-recommendation", by: "user", chosenOption: "Include tax",
        recommendation: "Include tax", rationale: "Match the invoice.", recordedBy: "assistant", at: at(5), inPeriod: true,
      },
      {
        id: "dc2", promise: TOTAL.id, statement: "Totals include tax and shipping.", ask: "Should shipping be part of the total?",
        chosenOption: "Yes, include shipping", basis: "delegated", decidedByModel: "model-b",
        reason: "Shipping is part of what a buyer pays.", reasonBy: "model-b",
        recommendation: "Exclude shipping", recommendedBy: "model-a",
        rationale: "Rates depend on the destination. A quote before the address is known might mislead a buyer comparing delivery methods.",
        recordedBy: "agent", recordedByModel: `model-c${"x".repeat(80)}`, at: at(4), supersedes: "dc1", inPeriod: true,
      },
    ],
    tests: [
      {
        id: "t1",
        promise: TOTAL.id,
        name: "src/cart/total.test.ts › the total includes tax",
        state: "passing",
        results: [
          { id: "res1", outcome: "passing", revision: REV, day: day(1), atRevisionRead: true, inPeriod: true },
          { id: "res2", outcome: "failed", revision: OLD_REV, day: day(3), atRevisionRead: false, inPeriod: true },
        ],
        local: [{ state: "local", observed: "passing", revision: REV, day: day(0) }],
      },
      { id: "t2", promise: RECEIPT.id, name: "src/checkout/receipt.test.ts › a receipt is sent", state: "missing", results: [] },
    ],
    checks: { read: "ok", problems: [] },
    activity,
    unlinked: { read: "ok", decisions: [{ id: "u1", promise: null, unlinked: "no-target", statement: "Ship the beta on Friday.", recommendation: "Wait until Monday.", basis: "stated", by: "user", recordedBy: "assistant", at: at(2), inPeriod: true }], hasOutsidePeriod: false },
    ...x,
  } as SpecView;
}

/** Crosses two page boundaries for promises and activity, and one for sessions and unlinked decisions. */
export function largeSpecView(since: string, until: string): SpecView {
  const base = specView(since, until);
  const promises = [...PROMISES, ...Array.from({ length: 50 }, (_, i): SpecPromise => ({
    ...EMPTY, id: `cart/extra-${i + 4}`, title: i === 49 ? "An order keeps its ledger marker" : `Cart promise ${i + 4}`,
  }))];
  const unlinked = Array.from({ length: 27 }, (_, i) => ({
    id: `large-decision-${i + 1}`, promise: null, unlinked: "no-target" as const,
    statement: `Loose decision ${i + 1}.`, basis: "stated" as const, by: "user", recordedBy: "assistant", at: at(2), inPeriod: true as const,
  }));
  const entries = [{ actor: chat, promises }, ...Array.from({ length: 26 }, (_, i) => ({
    actor: { key: `extra-${i + 1}`, kind: "parent" as const, label: "Chat" }, promises: [TOTAL],
  }))];
  const rows: SpecActivityRow[] = [];
  const actors = entries.map((entry) => {
    const own = entry.promises.map((p, i) => edit(`large-edit-${rows.length + i + 1}`, entry.actor, p, "before", {
      passage: { id: p.id, version: null, delivery: "whole", at: at(4) },
    }));
    rows.push(...own);
    return { actor: entry.actor, rows: own.map((r) => r.id), counts: { before: own.length, after: 0, partial: 0, "title-only": 0, "none-full-capture": 0, "incomplete-record": 0, unknown: 0 } };
  });
  const useSessions = entries.map((entry) => useSession(entry.actor, {
    toolCalls: 1, toolAnswered: 1, firstAnswerAt: at(4), firstEditAt: at(4), lookedFirst: "before",
    answersBeforeFirstEdit: 1, mappedPromises: entry.promises.length, rulesBeforeEditing: entry.promises.length,
  }));
  const activity: SpecActivity = { ...activityOf(since, until), rows, actors, adoption: [], use: useOf(useSessions) };
  return {
    ...base, promises, activity,
    metrics: activityMetrics(activity),
    snapshot: base.snapshot.map((c) => c.rows === null ? c : {
      ...c, denominator: promises.length, rows: c.id === "promises" ? promises.map((p) => p.id) : c.rows,
    }),
    events: base.events.map((c) => c.id === "edits" ? { ...c, rows: rows.map((r) => r.id), denominator: rows.length }
      : c.id === "unlinked" ? { ...c, rows: unlinked.map((d) => d.id), denominator: unlinked.length + base.decisions.length } : c),
    unlinked: { read: "ok", decisions: unlinked, hasOutsidePeriod: false },
  };
}

/** Rule updates as their own route answers them: one landing that updated the wording, one that left it. */
export const UPDATES: SpecMetric = {
  ...ruleUpdates,
  read: "ok",
  denominator: 2,
  buckets: [
    { id: "updated", label: "Updated", rows: ["l1"] },
    { id: "neutral", label: "Neutral", rows: ["l2"] },
    { id: "unknown", label: "Unknown", rows: [], unknown: true },
  ],
  groups: [],
  sessions: [],
  landings: [
    { id: "l1", day: day(2), revision: REV, state: "updated", promise: TOTAL.id, promiseTitle: TOTAL.title },
    { id: "l2", day: day(9), revision: OLD_REV, state: "neutral", promise: EMPTY.id, promiseTitle: EMPTY.title },
  ],
  pending: [],
  // One landing touched both promises' mapped code and changed one wording: one landing, two pair rows.
  distinctLandings: {
    definition: "Landed changes in the period that touched a promise's mapped code, each landing once, by whether it changed a touched promise's wording.",
    denominatorLabel: "landed changes in this period that touched a promise's mapped code",
    total: 1,
    updated: 1,
    neutral: 0,
    unknown: 0,
  },
};

/**
 * A project whose Spec use exercises the edges: a worker that looked before its edit, a resumed
 * worker that made no call, a worker that mapped no promise, an unread worker, and an adoption-only
 * chat that edited nothing. The delivery activity stays the base one; `use` carries the frequencies.
 */
export function frequencyActivity(since: string, until: string): SpecActivity {
  const base = activityOf(since, until);
  const resumed = { key: "a3", kind: "worker" as const, label: "Worker 2", parent: "a1" };
  const gap = { key: "a4", kind: "worker" as const, label: "Worker 3", parent: "a1" };
  const unread = { key: "a5", kind: "worker" as const, label: "Worker 4", parent: "a1" };
  const resumedUse = useSession(resumed, {
    firstEditAt: at(5), firstTurn: "before", startedNew: false, resumed: true, zeroCalls: true,
    lookedFirst: "no", mappedPromises: 1, mode: { spec: false, rest: "normal" },
  });
  const gapUse = useSession(gap, { firstEditAt: at(4), zeroCalls: true, lookedFirst: "no" });
  const r5 = edit("r5", resumed, TOTAL, "unknown", { edit: { at: at(5), path: "src/cart/total.ts", tool: "edit" } });
  return {
    ...base,
    rows: [...base.rows, r5],
    actors: [...base.actors, { actor: resumed, rows: [r5.id], counts: { before: 0, after: 0, partial: 0, "title-only": 0, "none-full-capture": 0, "incomplete-record": 0, unknown: 1 } }],
    mappingGaps: [{ id: "g1", actor: gap, at: at(4) }],
    unread: [{ actor: unread, why: "session-unreadable" }],
    use: useOf([USE_CHAT, USE_WORKER, resumedUse, gapUse], [{ actor: unread, why: "session-unreadable" }]),
  };
}

/** The Spec use view with the edge sessions and the landings line. */
export function frequencyView(since: string, until: string): SpecView {
  const base = specView(since, until);
  const activity = frequencyActivity(since, until);
  return { ...base, activity, metrics: activityMetrics(activity) };
}

/** A tool call whose result is missing, and command attempts with each command outcome, apart. */
export function failureView(since: string, until: string): SpecView {
  const base = specView(since, until);
  const chatFail = useSession(chat, {
    toolCalls: 3, toolAnswered: 1, toolFailed: 1, toolUnknown: 1,
    commandAttempts: 3, commandFailed: 1, commandUnknown: 1, commandUnconfirmed: 1,
    firstAnswerAt: at(4), firstEditAt: at(3), lookedFirst: "after", mappedPromises: 2, rulesBeforeEditing: 1,
    mode: { spec: true, rest: "align on" },
  });
  const workerZero = useSession(worker, {
    zeroCalls: true, firstAnswerAt: undefined, firstEditAt: at(3), lookedFirst: "no", mappedPromises: 2, rulesBeforeEditing: 1,
  });
  const activity = { ...base.activity, use: useOf([chatFail, workerZero]) } as SpecActivity;
  return { ...base, activity, metrics: activityMetrics(activity) };
}

/** A readable period in which no session edited this project's code: zeros, never a not-read. */
export function emptyUseView(since: string, until: string): SpecView {
  const base = specView(since, until);
  const activity = { ...base.activity, rows: [], mappingGaps: [], actors: [], unread: [], use: useOf([]) } as SpecActivity;
  return { ...base, activity, metrics: activityMetrics(activity) };
}

/** The local read failed: the Spec use part says so too, and no figure is a zero. */
export function notReadUseView(since: string, until: string): SpecView {
  const base = specView(since, until);
  const why = "This project's local sessions aren't read on this host.";
  const activity = {
    read: "not-read" as const,
    why,
    interval: { since, until, bounds: "[)" as const },
    adoption: [], rows: [], mappingGaps: [], actors: [], unread: [],
    use: { read: "not-read" as const, why },
  };
  return { ...base, activity, metrics: activityMetrics(activity) };
}

const CONTENT: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".json": "application/json", ".webmanifest": "application/manifest+json" };

export interface Opened {
  page: Page;
  ctx: BrowserContext;
  /** Each read of the tab's routes, in order: which, and its query. */
  reads: { route: "spec" | "updates" | "promise"; query: URLSearchParams }[];
  /** Every uncaught error the page raised. */
  errors: string[];
}

/** Sova at `width` on `hash`, every request answered: the project, and its Spec tab's three reads. */
export async function open(
  width: number,
  hash: string,
  o: {
    /** The view for the days asked (default `specView`); a plain object stands for a host on older code. */
    view?: (since: string, until: string) => unknown;
    /** Rule updates' own answer; null: this host doesn't serve the route (404). */
    updates?: SpecMetric | null;
    detail?: (id: string) => SpecDetailAnswer;
  } = {},
): Promise<Opened> {
  const phone = width < 768;
  // Reduced motion: every screen is read at its end state, never a fade half-way.
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, hasTouch: phone, isMobile: phone, reducedMotion: "reduce" });
  const page = await ctx.newPage();
  const reads: Opened["reads"] = [];
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const json = (body: unknown, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });
  await page.routeWebSocket(/.*/, () => {});
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== ORIGIN) return route.abort();
    const p = url.pathname;
    const q = url.searchParams;
    if (p === `/api/projects/${PID}/spec`) {
      reads.push({ route: "spec", query: q });
      return route.fulfill(json((o.view ?? specView)(q.get("since") ?? "", q.get("until") ?? "")));
    }
    if (p === `/api/projects/${PID}/spec/updates`) {
      reads.push({ route: "updates", query: q });
      return o.updates === null ? route.fulfill(json({ error: "Not found" }, 404)) : route.fulfill(json(o.updates ?? UPDATES));
    }
    if (p === `/api/projects/${PID}/spec/promise`) {
      reads.push({ route: "promise", query: q });
      const id = q.get("id") ?? "";
      const promise = PROMISES.find((x) => x.id === id);
      const own = o.detail?.(id);
      if (own) return route.fulfill(json(own));
      return promise ? route.fulfill(json({ promise, checks: { read: "ok", problems: [] }, text: promise.text! } satisfies SpecDetailAnswer)) : route.fulfill(json({ error: "No such promise" }, 404));
    }
    if (p === "/api/sessions") return route.fulfill(json([]));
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
  // Everything is answered from memory: a control that isn't there fails in 3 s, never in the runner's 30.
  page.setDefaultTimeout(3_000);
  return { page, ctx, reads, errors };
}

/** SPEC_UI_SHOTS=<dir>: keep a screenshot of each screen (by hand, for a look). */
export const shot = async (page: Page, name: string) => {
  const dir = process.env.SPEC_UI_SHOTS;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: join(dir, `${name}.png`), fullPage: true });
};

export async function until(what: string, ok: () => boolean | Promise<boolean>, ms = 10_000) {
  const t0 = Date.now();
  while (!(await ok())) {
    if (Date.now() - t0 >= ms) assert.fail(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 50));
  }
}
export const idle = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** How many times the page read one of the tab's routes. */
export const readsOf = (o: Opened, route: Opened["reads"][number]["route"]) => o.reads.filter((r) => r.route === route);
/** The whole days a read asked for: its end minus its start. */
export const daysOf = (q: URLSearchParams) => (Date.parse(`${q.get("until")}T00:00:00Z`) - Date.parse(`${q.get("since")}T00:00:00Z`)) / DAY_MS;
export const hashOf = (page: Page) => page.evaluate(() => location.hash);
/** The words as written (chips draw uppercase; innerText would read them so). */
export const words = async (l: { textContent(): Promise<string | null> }) => ((await l.textContent()) ?? "").replace(/\s+/g, " ").trim();

/** The text as laid out and read: each block on its own, joined by one space. A chip reads in capitals here, so match it without case. */
export const seen = async (l: { innerText(): Promise<string> }) => (await l.innerText()).replace(/\s+/g, " ").trim();

/** Nothing scrolls sideways: the document doesn't, and nothing in the tab's panel reaches past the window. */
export async function noSideScroll(page: Page) {
  const r = await page.evaluate(() => {
    const over: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement>("#project-tabpanel *")) {
      if (!el.getClientRects().length || el.closest(".visually-hidden")) continue;
      const b = el.getBoundingClientRect();
      if (b.width > 0 && b.right > innerWidth + 1) over.push(`${el.tagName.toLowerCase()}.${el.className}: right ${Math.round(b.right)}`);
    }
    return { doc: document.documentElement.scrollWidth <= innerWidth + 1, over: over.slice(0, 5) };
  });
  assert.equal(r.doc, true, "the document doesn't scroll sideways");
  assert.deepEqual(r.over, [], "nothing in the tab reaches past the window");
}

/**
 * Every control in the tab's panel is at least the tap minimum tall (the design's --tap-min, read from the page). A
 * promise's row is one target (its title's link is stretched over the row), so the row is what is measured.
 */
export async function controlsTall(page: Page, what: string) {
  const r = await page.evaluate(() => {
    const min = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--tap-min"));
    const short: string[] = [];
    let n = 0;
    for (const el of document.querySelectorAll<HTMLElement>("#project-tabpanel :is(button, a[href], select, input)")) {
      if (!el.getClientRects().length) continue;
      n++;
      const target = el.classList.contains("spec-row-title") ? (el.closest("tr") ?? el) : el;
      const h = target.getBoundingClientRect().height;
      if (h < min - 0.5) short.push(`${el.getAttribute("aria-label") ?? el.textContent?.trim().slice(0, 40) ?? el.tagName}: ${Math.round(h)}px`);
    }
    return { min, short, n };
  });
  assert.ok(r.n > 0, `${what}: controls found`);
  assert.deepEqual(r.short, [], `${what}: every control at least ${r.min}px tall`);
}

/** The space between a section's heading block and what follows it, in px: a section's own gap, never a stretched block. */
export const headGap = (page: Page, heading: string) =>
  page.evaluate((id) => {
    const h = document.getElementById(id)!;
    const section = h.closest("section")!;
    // The heading's block: the section's child that holds it.
    let block: Element = h;
    while (block.parentElement !== section) block = block.parentElement!;
    const next = block.nextElementSibling!;
    return { block: block.getBoundingClientRect().height, gap: next.getBoundingClientRect().top - block.getBoundingClientRect().bottom, text: [...block.children].reduce((n, c) => n + c.getBoundingClientRect().height, 0) };
  }, heading);
