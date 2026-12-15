// The session pane's Spec tab's browser tests' fixtures and driver (session-spec-tab-browser.integration.test.ts):
// this tree's own build, served from a scratch origin with every request answered here (no server, no network), in a
// real Chrome. The session Spec read is answered with the shared contract's own type (shared/session-spec.ts), and
// every request for it is recorded, so a remote session proves it asked nothing. Chrome or Chromium must be installed
// (as the tour tests: nothing is downloaded).
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { join, normalize } from "node:path";
import { after, before } from "node:test";
import type { Browser, BrowserContext, Locator, Page } from "playwright-core";
import type { SessionInsight, SessionSummary } from "../shared/protocol";
import type { SessionSpecActor, SessionSpecEvent, SessionSpecView } from "../shared/session-spec";
import type { SessionShare } from "../shared/session-share";
import { builtApp } from "./built-app.test.helper";
import { launchTourBrowser } from "./tours/browser";
import { WIRE_AREAS } from "../shared/wire-areas";

export const ORIGIN = "http://sova.test";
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

const NOW = Date.parse("2026-12-15T12:00:00.000Z");
const iso = (minAgo: number) => new Date(NOW - minAgo * 60_000).toISOString();
export const CWD = "/home/you/projects/shop";
export const PARENT_PATH = "/home/you/.pi/agent/sessions/shop/chat-1.jsonl";
export const WORKER_PATH = "/home/you/.pi/agent/sessions/shop/worker-1.jsonl";
export const REMOTE_PATH = "/srv/sova/sessions/remote-1.jsonl";

const summary = (path: string, id: string, title: string, x: Record<string, unknown> = {}): SessionSummary =>
  ({ path, id, cwd: CWD, title, createdAt: iso(300), lastActiveAt: iso(9), model: "mock/m1", live: null, origin: "web", archived: false, busy: false, ...x }) as unknown as SessionSummary;
export const PARENT = summary(PARENT_PATH, "s1", "Checkout totals");
export const WORKER = summary(WORKER_PATH, "s2", "Worker: checkout totals", { workerSession: true, workerOf: { id: "s1", path: PARENT_PATH } });
export const REMOTE = summary(REMOTE_PATH, "s3", "Remote chat");

export const ITEMS = [
  { id: "u0", kind: "user", text: "Fix the checkout total.", at: iso(30) },
  { id: "a0", kind: "assistant-text", text: "Done.", at: iso(29), model: "mock/m1" },
];

const INSIGHT = { outline: null, compactions: [], teams: [], workers: [], explanations: [] } as unknown as SessionInsight;
const SPEND = { sid: "s1", total: { calls: 0, usd: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, models: [], workerList: [] };
const GIT = { state: "none", where: { kind: "local" }, cwd: CWD, checkedAt: NOW };

const recipient = (id: string, label: string, presence: "viewing" | "open" | "away", opened = 0, extra: Record<string, unknown> = {}) => ({
  id, label, state: "live", createdAt: iso(90), expiresAt: iso(-10_000), presence, opened,
  ...(opened ? { lastAt: iso(3) } : {}), ...extra,
});
const share = (x: Record<string, unknown> = {}): SessionShare =>
  ({ id: "ss_1", sessionId: "s1", sessionTitle: "Checkout totals", title: "Checkout totals", mode: "snapshot", cutAt: iso(60), createdAt: iso(120), recipients: [], ...x }) as unknown as SessionShare;
/** Two shares: one live with a viewer and an open tab, one stopped. The section's viewing count is 1. */
export const SHARES: SessionShare[] = [
  share({ recipients: [recipient("r1", "Ana", "viewing", 2), recipient("r2", "Ben", "open")] }),
  share({ id: "ss_2", title: "Up to message 14", stoppedAt: iso(30), recipients: [] }),
];
/** The same shares with nobody looking: no chip, the heading is just "Sharing". */
export const NO_VIEWERS: SessionShare[] = [share({ recipients: [recipient("r1", "Ana", "away", 2), recipient("r2", "Ben", "open")] })];

const ZERO_TOOL = { attempted: 0, answered: 0, failed: 0, unknown: 0 };
const ZERO_COMMAND = { attempted: 0, failed: 0, unknown: 0, unconfirmed: 0 };

/** One session's Spec use, with every count defaulted; tests override the part they are about. */
export const actor = (x: Partial<SessionSpecActor> = {}): SessionSpecActor => ({
  actor: "parent",
  record: "ok",
  calls: { tool: { attempted: 3, answered: 2, failed: 1, unknown: 0 }, command: { attempted: 2, failed: 1, unknown: 0, unconfirmed: 1 } },
  firstAnswerAt: iso(20),
  firstEditAt: iso(10),
  lookedFirst: "before",
  draftEdits: 2,
  events: [
    { kind: "read", source: "tool", at: iso(21), outcome: "answer", delivered: { whole: 1, clipped: 1, titleOnly: 0 } },
    { kind: "read", source: "tool", at: iso(20), outcome: "answer", delivered: { whole: 1, clipped: 0, titleOnly: 0 } },
    { kind: "read", source: "tool", at: iso(19), outcome: "failure", delivered: { whole: 0, clipped: 0, titleOnly: 0 } },
    { kind: "read", source: "command", at: iso(17), outcome: "failure" },
    { kind: "read", source: "command", at: iso(16), outcome: "unconfirmed" },
    { kind: "edit", at: iso(10), first: true, mapped: 2, promises: 3 },
    { kind: "draft", at: iso(9) },
    { kind: "draft", at: iso(8) },
    { kind: "edit-unconfirmed", at: iso(7), draft: true, why: "no-result" },
    { kind: "landing", at: iso(5), wording: "updated", updated: 2 },
  ],
  landed: { read: "ok", landings: 2, counts: { updated: 2, neutral: 0, unknown: 0 } },
  ...x,
});

export const okSpec = (session: SessionSpecActor, project: { spec: "read" | "not-read" } | null = { spec: "read" }): SessionSpecView => ({ read: "ok", session, project });
export const zeroActor = (x: Partial<SessionSpecActor> = {}) =>
  actor({ calls: { tool: ZERO_TOOL, command: ZERO_COMMAND }, firstAnswerAt: undefined, firstEditAt: undefined, lookedFirst: "no-edit", draftEdits: 0, events: [], landed: { read: "unknown", why: "No landed change names this session." }, ...x });

export interface Opened {
  page: Page;
  ctx: BrowserContext;
  /** Every GET /api/sessions/spec path, in order, and every peer spec path the page asked. */
  specReads: string[];
  /** Every session-shares read. */
  shareReads: string[];
  /** Every uncaught error the page raised. */
  errors: string[];
}

const CONTENT: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".json": "application/json", ".webmanifest": "application/manifest+json" };

const MESH = {
  enabled: true,
  self: { id: "here", label: "This computer", hostname: "here" },
  peers: [{ id: "office", label: "Office", nodeId: "n-office", name: "office", url: "http://127.0.0.1:9", state: "up", areas: WIRE_AREAS, lastSeen: Date.now() }],
  sync: [],
  frontDoor: null,
};
const MESH_OFF = { enabled: false, self: { id: "here", label: "This computer", hostname: "here" }, peers: [], sync: [], frontDoor: null };

/**
 * Sova's chat at `path` open, every request answered: the session list, the transcript, the pane's
 * insight, shares and spend, and GET /api/sessions/spec through `spec`. `mesh` puts `REMOTE` on a
 * peer, so its pane is remote (and must not ask the spec route).
 */
export async function open(
  width: number,
  o: {
    path?: string;
    spec?: (path: string) => SessionSpecView;
    shares?: SessionShare[];
    mesh?: boolean;
    height?: number;
  } = {},
): Promise<Opened> {
  const phone = width < 768;
  const ctx = await browser.newContext({ viewport: { width, height: o.height ?? (phone ? 844 : 960) }, hasTouch: phone, isMobile: phone, reducedMotion: "reduce" });
  const page = await ctx.newPage();
  const specReads: string[] = [];
  const shareReads: string[] = [];
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const json = (body: unknown, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });
  const specFor = o.spec ?? (() => okSpec(actor()));
  const shares = o.shares ?? SHARES;
  const peerSpec = (url: URL) => {
    const p = url.pathname.replace(/^\/peer\/office/, "");
    if (p === "/api/sessions/spec") {
      specReads.push(`peer:${url.searchParams.get("path") ?? ""}`);
      return true;
    }
    return false;
  };
  const answerApp = (url: URL, p: string): unknown => {
    const q = url.searchParams;
    if (p === "/api/sessions") return [PARENT, WORKER];
    if (p === "/api/transcript") return { items: ITEMS, context: null };
    if (p === "/api/insights/session") return INSIGHT;
    if (p === "/api/sessions/spec") {
      const path = q.get("path") ?? "";
      specReads.push(path);
      return specFor(path);
    }
    if (p === "/api/session-shares") {
      shareReads.push(q.get("session") ?? "");
      return shares;
    }
    if (/^\/api\/session-shares\/[^/]+\/activity$/.test(p)) return { shareId: p.split("/")[3], recipients: [] };
    if (p === "/api/usage/session") return SPEND;
    if (p === "/api/sessions/git") return GIT;
    if (p === "/api/projects") return { projects: [] };
    if (p === "/api/overseer/attention") return { generatedAt: NOW, counts: { act: 0, decide: 0, fyi: 0 }, items: [] };
    if (p === "/api/overseer") return { history: [], badge: { act: 0, decide: 0 }, unread: 0, proactivity: "badge", busy: false };
    if (p === "/api/session-groups" || p === "/api/extensions") return [];
    if (p === "/api/schedules") return { schedules: [] };
    if (p === "/api/settings") return { experimental: {}, alignment: { review: false } };
    if (p === "/api/mesh") return o.mesh ? MESH : MESH_OFF;
    if (p === "/api/mesh/sessions") return o.mesh ? { peers: [{ id: "office", label: "Office", state: "up", sessions: [REMOTE] }] } : { peers: [] };
    return undefined;
  };
  await page.routeWebSocket(/.*/, (ws) => {
    // A local chat opens /ws/chat; a peer's opens through the page host as /peer/<id>/ws/chat and
    // must get the same hello: its rows are the connection's, not a plain transcript read.
    const wpath = new URL(ws.url()).pathname;
    if (!/^\/(?:peer\/[^/]+\/)?ws\/chat$/.test(wpath)) return;
    ws.send(JSON.stringify({ type: "hello", items: ITEMS, isStreaming: false, model: "mock/m1", thinking: "off", context: null }));
  });
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== ORIGIN) return route.abort();
    const p = url.pathname;
    // A linked computer's own endpoints, answered as that host would; its sessions list is the mesh answer.
    if (p.startsWith("/peer/office/")) {
      if (peerSpec(url)) return route.fulfill(json(o.spec ? o.spec(url.searchParams.get("path") ?? "") : okSpec(actor())));
      const inner = p.replace(/^\/peer\/office/, "");
      if (inner === "/api/sessions") return route.fulfill(json([REMOTE]));
      if (inner === "/api/transcript") return route.fulfill(json({ items: ITEMS, context: null }));
      if (inner === "/api/insights/session") return route.fulfill(json(INSIGHT));
      if (inner === "/api/session-shares") return route.fulfill(json(shares));
      if (/^\/api\/session-shares\/[^/]+\/activity$/.test(inner)) return route.fulfill(json({ shareId: "ss_1", recipients: [] }));
      if (inner === "/api/usage/session") return route.fulfill(json(SPEND));
      if (inner === "/api/sessions/git") return route.fulfill(json(GIT));
      return route.fulfill(json({ error: "Not found" }, 404));
    }
    if (p.startsWith("/api/")) {
      const answer = answerApp(url, p);
      return answer === undefined ? route.fulfill(json({}, 404)) : route.fulfill(json(answer));
    }
    if (p.startsWith("/ws") || p === "/sw.js") return route.fulfill(json({}, 404));
    const file = normalize(join(dist, p === "/" ? "index.html" : p));
    if (file.startsWith(dist) && existsSync(file) && statSync(file).isFile()) {
      const ext = /\.[a-z0-9]+$/.exec(file)?.[0] ?? "";
      return route.fulfill({ status: 200, contentType: CONTENT[ext] ?? "application/octet-stream", body: readFileSync(file) });
    }
    return route.fulfill({ status: 200, contentType: "text/html", body: readFileSync(join(dist, "index.html")) });
  });
  const path = o.path ?? PARENT_PATH;
  // A peer's session route names its host before the load (sessionHrefOn's `?host=`), so the view
  // fetches through that peer; a plain `#/s/` path would wait for the list to map it and miss the
  // transcript fixture.
  const host = o.mesh ? MESH.peers[0]?.id : undefined;
  await page.goto(`${ORIGIN}/#/s/${encodeURIComponent(path)}${host ? `?host=${encodeURIComponent(host)}` : ""}`);
  assert.equal(await page.evaluate(() => innerWidth), width);
  page.setDefaultTimeout(3_000);
  // The chat is open before the pane is: its first row is the door's proof.
  await page.locator('.entry[data-entry="u0"]').waitFor({ timeout: 20_000 });
  await page.locator(".session-details-open").first().click();
  await page.locator("#session-pane .session-tabs").waitFor({ timeout: 10_000 });
  return { page, ctx, specReads, shareReads, errors };
}

/** Open the Spec tab and wait for its read (ok or not-read) to settle. */
export async function openSpec(o: Opened): Promise<void> {
  await o.page.locator("#session-tab-spec").click();
  await until("the Spec read", async () => {
    const sec = o.page.locator("#session-spec");
    const read = await sec.getAttribute("data-spec-session-read");
    return read === "ok" || read === "not-read";
  });
}

export async function openSession(o: Opened): Promise<void> {
  await o.page.locator("#session-tab-session").click();
  await o.page.locator("#sharing-section").waitFor({ timeout: 10_000 });
}

/** SHOTS=<dir>: keep a screenshot of each screen (by hand, for a look). */
export const shot = async (page: Page, name: string) => {
  const dir = process.env.SESSION_SPEC_SHOTS;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: join(dir, `${name}.png`) });
};

export async function until(what: string, ok: () => boolean | Promise<boolean>, ms = 10_000) {
  const t0 = Date.now();
  while (!(await ok())) {
    if (Date.now() - t0 >= ms) assert.fail(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 50));
  }
}

/** The words as laid out and read, whitespace collapsed. */
export const seen = async (l: { innerText(): Promise<string> }) => (await l.innerText()).replace(/\s+/g, " ").trim();
/** The words as written (chips draw uppercase; innerText would read them so). */
export const words = async (l: { textContent(): Promise<string | null> }) => ((await l.textContent()) ?? "").replace(/\s+/g, " ").trim();
export const focused = (l: Locator) => l.evaluate((el) => el === document.activeElement);

/** Nothing in the pane or the tab scrolls sideways. */
export async function noSideScroll(page: Page) {
  const r = await page.evaluate(() => {
    const over: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement>("#session-tabpanel *")) {
      if (!el.getClientRects().length || el.closest(".visually-hidden")) continue;
      const b = el.getBoundingClientRect();
      if (b.width > 0 && b.right > innerWidth + 1) over.push(`${el.tagName.toLowerCase()}.${el.className}: right ${Math.round(b.right)}`);
    }
    return { doc: document.documentElement.scrollWidth <= innerWidth + 1, over: over.slice(0, 5) };
  });
  assert.equal(r.doc, true, "the document doesn't scroll sideways");
  assert.deepEqual(r.over, [], "nothing in the pane reaches past the window");
}

/** Every visible control in the Spec tab is at least the app's tap minimum tall. */
export async function controlsTall(page: Page, what: string) {
  const r = await page.evaluate(() => {
    const min = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--tap-min"));
    const short: string[] = [];
    let n = 0;
    for (const el of document.querySelectorAll<HTMLElement>("#session-tabpanel :is(button, a[href], select, input)")) {
      if (!el.getClientRects().length) continue;
      n++;
      const h = el.getBoundingClientRect().height;
      if (h < min - 0.5) short.push(`${el.getAttribute("aria-label") ?? el.textContent?.trim().slice(0, 40) ?? el.tagName}: ${Math.round(h)}px`);
    }
    return { min, short, n };
  });
  assert.ok(r.n > 0, `${what}: controls found`);
  assert.deepEqual(r.short, [], `${what}: every control at least ${r.min}px tall`);
}

/** A timeline fixture with `n` answered reads in a row, then the first edit, a draft and a landing. */
export function longActor(n: number): SessionSpecActor {
  const events: SessionSpecEvent[] = Array.from({ length: n }, (_, i) => ({ kind: "read", source: "tool", at: iso(200 - i), outcome: "answer", delivered: { whole: 1, clipped: 0, titleOnly: 0 } }));
  events.push({ kind: "edit", at: iso(40), first: true, mapped: 1, promises: 2 });
  events.push({ kind: "draft", at: iso(30) });
  events.push({ kind: "landing", at: iso(20), wording: "neutral", updated: 0 });
  return actor({
    events,
    calls: { tool: { attempted: n, answered: n, failed: 0, unknown: 0 }, command: ZERO_COMMAND },
    firstAnswerAt: iso(200),
    firstEditAt: iso(40),
    lookedFirst: "before",
    draftEdits: 1,
    landed: { read: "ok", landings: 1, counts: { updated: 0, neutral: 1, unknown: 0 } },
  });
}
