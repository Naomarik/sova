// A moved screen at phone width (§app.shell/overview, lib/screen-focus): the landing page is up,
// the hash moves to #/projects, ProjectsView arrives on demand, and focus lands on its heading. A
// lazily loaded screen mounts after the route moved, so the shell cannot be the one to focus it.
// The app's own build is served from a scratch copy with every request answered here; Chrome or
// Chromium must be installed, as the other browser tests require.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join, normalize } from "node:path";
import { after, before, test } from "node:test";
import type { Browser, BrowserContext, Page } from "playwright-core";
import { launchTourBrowser } from "./tours/browser";
import { scratchRoot } from "./test-scratch";

const ROOT = join(import.meta.dirname, "..");
const ORIGIN = "http://sova.test";
let dist = "";
let browser: Browser;

before(async () => {
  dist = join(scratchRoot("sova-lazy-focus-"), "dist");
  const r = spawnSync(process.execPath.includes("bun") ? "node" : process.execPath, [join(ROOT, "node_modules/vite/bin/vite.js"), "build", "--outDir", dist, "--emptyOutDir", "--logLevel", "error"], { cwd: ROOT, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  browser = await launchTourBrowser();
});
after(async () => {
  await browser?.close();
});

const CONTENT: Record<string, string> = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
};

/** The paths `open` refuses while `down` is on: a screen's code file that can't be fetched, as a
    dropped connection or a file gone mid-deploy gives, until the test turns it off. Every request for
    it is refused while it is down, not only the first: a browser may ask for a file again by itself
    (a newer Chrome retries a failed import that an older one kept failed for the page's life). */
type Outage = { paths: RegExp; down: boolean };

/** The app with its API answered just enough to reach the projects page. */
async function open(opts: { blockLazy?: boolean; width?: number; phone?: boolean; outage?: Outage } = {}): Promise<{ page: Page; ctx: BrowserContext }> {
  const { blockLazy = false, width = 390, phone = true, outage } = opts;
  const first = new Set<string>((JSON.parse(readFileSync(join(dist, "assets", "sova-chunks.json"), "utf8")) as { first: string[] }).first);
  const ctx = await browser.newContext({ viewport: { width, height: 800 }, hasTouch: phone, isMobile: phone });
  const page = await ctx.newPage();
  const json = (body: unknown, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== ORIGIN) return route.abort();
    const p = url.pathname;
    if (outage?.down && outage.paths.test(p)) return route.abort();
    // The landing cards must paint without any on-demand screen's files: hold back every code file and
    // every stylesheet that isn't the first load's, so a card whose styles moved into its screen's
    // chunk loses them here (a blocked .css is what shows that: a stylesheet's absence has no error).
    if (blockLazy && p.startsWith("/assets/") && !first.has(p) && /\.(?:js|css)$/.test(p)) return route.abort();
    if (p === "/api/sessions") return route.fulfill(json([]));
    if (p === "/api/projects") return route.fulfill(json({ projects: [] }));
    if (p === "/api/session-groups") return route.fulfill(json([]));
    if (p === "/api/explanations") return route.fulfill(json([]));
    if (p === "/api/extensions") return route.fulfill(json([]));
    if (p === "/api/overseer/attention") return route.fulfill(json({ generatedAt: Date.now(), counts: { act: 0, decide: 0, fyi: 0 }, items: [] }));
    if (p.startsWith("/api/") || p.startsWith("/ws") || p === "/sw.js") return route.fulfill(json({}, 404));
    const file = normalize(join(dist, p === "/" ? "index.html" : p));
    if (file.startsWith(dist) && existsSync(file) && statSync(file).isFile()) {
      const ext = /\.[a-z0-9]+$/.exec(file)?.[0] ?? "";
      return route.fulfill({ status: 200, contentType: CONTENT[ext] ?? "application/octet-stream", body: readFileSync(file) });
    }
    return route.fulfill({ status: 200, contentType: "text/html", body: readFileSync(join(dist, "index.html")) });
  });
  await page.goto(`${ORIGIN}/#/`);
  await page.getByRole("heading", { name: "Overview" }).waitFor({ timeout: 20_000 });
  assert.equal(await page.evaluate(() => innerWidth), width);
  return { page, ctx };
}

test("a phone: moving to #/projects loads it on demand and lands with focus on its heading", async () => {
  const { page, ctx } = await open();
  await page.evaluate(() => {
    location.hash = "#/projects";
  });
  await page.getByRole("heading", { name: "Projects" }).waitFor({ timeout: 20_000 });
  await page.waitForFunction(() => document.activeElement?.matches("h1.session-head-title") && document.activeElement.textContent?.trim() === "Projects", undefined, { timeout: 15_000 });
  await ctx.close();
});

/** The styles the browser actually drew for an element: a rule only its own stylesheet sets, or the
    browser's default for it. A stylesheet that never arrived shows here as that default. */
const drawn = (page: Page, selector: string) =>
  page.locator(selector).first().evaluate((el) => {
    const s = getComputedStyle(el);
    return { display: s.display, flexDirection: s.flexDirection, paddingTop: s.paddingTop, gap: s.gap };
  });

/** The landing page's cards are drawn by rules in the cards' own stylesheets (extensions.css, home.css),
    which the first load carries: measured on the page, not assumed from the headings being there. */
async function assertCardsDrawn(page: Page) {
  // The Mesh and Explanations cards (extensions.css): the stacked, padded card, not a bare block. It
  // was a card whose styles moved into its on-demand screen's chunk that this test is for.
  for (const section of ["mesh-section-title", "explain-section-title"]) {
    assert.deepEqual(await drawn(page, `section[aria-labelledby="${section}"] a.ext-card`), { display: "flex", flexDirection: "column", paddingTop: "16px", gap: "4px" }, section);
  }
  // The Start section's list (home.css): a one-column grid with its cards' gutter.
  assert.deepEqual(await drawn(page, "ul.overview-actions"), { display: "grid", flexDirection: "row", paddingTop: "0px", gap: "16px" });
}

test("a phone: a screen whose code can't be fetched says so, and Try Again draws it", async () => {
  // The screen's own code file can't be fetched, as a dropped connection or a file gone mid-deploy gives.
  const outage: Outage = { paths: /^\/assets\/ProjectsView-.*\.js$/, down: true };
  const { page, ctx } = await open({ outage });
  await page.evaluate(() => {
    location.hash = "#/projects";
  });
  // Instead of the skeleton forever: the column says the screen couldn't be loaded.
  await page.getByText("This screen couldn't be loaded.").waitFor({ timeout: 20_000 });
  assert.equal(await page.locator(".app-loading").count(), 0, "the skeleton is not left up under the failure");
  // The connection is back: Try Again draws the screen.
  outage.down = false;
  await page.getByRole("button", { name: "Try Again" }).click();
  await page.getByRole("heading", { name: "Projects" }).waitFor({ timeout: 20_000 });
  await ctx.close();
});

test("a phone: the landing page's cards paint with every on-demand chunk held back", async () => {
  const { page, ctx } = await open({ blockLazy: true });
  await page.locator("#mesh-section-title").waitFor({ timeout: 20_000 });
  await page.locator("#explain-section-title").waitFor({ timeout: 20_000 });
  await assertCardsDrawn(page);
  await ctx.close();
});

test("a desktop: the same cards paint with every on-demand chunk held back", async () => {
  const { page, ctx } = await open({ blockLazy: true, width: 1280, phone: false });
  await page.locator("#mesh-section-title").waitFor({ timeout: 20_000 });
  await page.locator("#explain-section-title").waitFor({ timeout: 20_000 });
  await assertCardsDrawn(page);
  await ctx.close();
});
