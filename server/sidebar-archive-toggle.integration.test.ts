// The Archive opens and closes from its heading when Folders is empty (§app.session-list/regions-top-and-archive), in a
// real Chrome: the app's own build, every request answered here (no server, no network). The list is a project-only
// setup: one standalone project with 2 open sessions, 3 archived sessions, nothing for Folders. The Archive starts
// closed, one click on its heading opens it (a date section shows), the next closes it, and a list refresh leaves it
// closed. Chrome or Chromium must be installed (as the tour tests: nothing is downloaded).
import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join, normalize } from "node:path";
import { after, before, test } from "node:test";
import type { Browser, Page } from "playwright-core";
import type { ProjectSummary } from "../shared/projects";
import type { SessionSummary } from "../shared/protocol";
import { launchTourBrowser } from "./tours/browser";
import { builtApp } from "./built-app.test.helper";

const ORIGIN = "http://sova.test";
/** This tree's app, built once for every file that serves it (built-app.test.helper.ts). */
const dist = await builtApp();
let browser: Browser;

before(async () => {
  browser = await launchTourBrowser();
});
after(async () => {
  await browser?.close();
});

const T0 = Date.parse("2026-10-20T12:00:00.000Z");
const iso = (minAgo: number) => new Date(T0 - minAgo * 60_000).toISOString();
const SOLO = "/w/projects/solo";

function row(id: string, cwd: string, minAgo: number, extra: Partial<SessionSummary> = {}): SessionSummary {
  return {
    id,
    path: `/w/sessions/${id}.jsonl`,
    cwd,
    title: `Task ${id}`,
    createdAt: iso(minAgo + 60),
    lastActiveAt: iso(minAgo),
    model: "mock/m1",
    context: { tokens: 1, window: 100_000 },
    live: null,
    origin: "web",
    archived: false,
    busy: false,
    ...extra,
  } as SessionSummary;
}

const projects = [{ id: "prj_solo", name: "Solo", root: SOLO, origin: "folder", createdAt: iso(9999), space: { kind: "standalone" } } as unknown as ProjectSummary];
const sessions: SessionSummary[] = [
  ...[0, 1].map((i) => row(`solo-${i}`, SOLO, 20 + i, { project: { projectId: "prj_solo", projectName: "Solo", kind: "coding" } } as Partial<SessionSummary>)),
  ...[0, 1, 2].map((i) => row(`old-${i}`, "/w/old/notes", 60 * 24 * 40 + i, { archived: true })),
];

const CONTENT: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".json": "application/json", ".webmanifest": "application/manifest+json" };

/** How many times the page read the session list. */
let listReads = 0;

async function open(): Promise<Page> {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await ctx.addInitScript(() => sessionStorage.setItem("sova:launched", "1"));
  const page = await ctx.newPage();
  const json = (body: unknown, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });
  await page.routeWebSocket(/.*/, () => {});
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== ORIGIN) return route.abort();
    const p = url.pathname;
    if (p === "/api/sessions") {
      listReads++;
      return route.fulfill(json(sessions));
    }
    if (p === "/api/projects") return route.fulfill(json({ projects }));
    if (p === "/api/orgs") return route.fulfill(json({ operator: { name: "Operator" }, orgs: [] }));
    if (p === "/api/overseer/attention") return route.fulfill(json({ generatedAt: T0, counts: { act: 0, decide: 0, fyi: 0 }, items: [] }));
    if (p === "/api/overseer") return route.fulfill(json({ history: [], badge: { act: 0, decide: 0 }, unread: 0, proactivity: "badge", busy: false }));
    if (p === "/api/session-groups") return route.fulfill(json([]));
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
  await page.goto(`${ORIGIN}/`);
  await page.locator(".sidebar-archive > summary").waitFor({ timeout: 20_000 });
  return page;
}

const archiveOpen = (page: Page) => page.evaluate(() => document.querySelector<HTMLDetailsElement>("details.sidebar-archive")!.open);

/** Long enough for the sidebar to put back an `open` it holds (it did within 300 ms). */
const SETTLE_MS = 600;

test("with Folders at 0 the Archive starts closed and its heading opens and closes it, through a list refresh", async () => {
  const page = await open();
  try {
    assert.equal((await page.locator(".sidebar-folders > summary .sidebar-region-count").textContent())?.trim(), "· 0", "nothing in Folders");
    assert.equal((await page.locator(".sidebar-archive > summary .sidebar-region-count").textContent())?.trim(), "· 3");
    await page.waitForTimeout(SETTLE_MS);
    assert.equal(await archiveOpen(page), false, "closed on load");

    const head = page.locator(".sidebar-archive > summary");
    await head.click();
    await page.locator(".sidebar-archive .archive-date > summary").first().waitFor({ state: "visible", timeout: 10_000 });
    await page.waitForTimeout(SETTLE_MS);
    assert.equal(await archiveOpen(page), true, "open after one click");

    await head.click();
    await page.waitForTimeout(SETTLE_MS);
    assert.equal(await archiveOpen(page), false, "closed after the next click");

    const before = listReads;
    await page.evaluate(() => window.dispatchEvent(new Event("sova:list-refresh")));
    await assert.doesNotReject(waitFor(() => listReads > before), "the refresh read the list again");
    await page.waitForTimeout(SETTLE_MS);
    assert.equal(await archiveOpen(page), false, "still closed after a list refresh");
  } finally {
    await page.context().close();
  }
});

async function waitFor(ok: () => boolean, ms = 10_000) {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 50));
  }
}
