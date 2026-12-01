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

/** The app with its API answered just enough to reach the projects page. */
async function open(blockLazy = false, width = 390, phone = true): Promise<{ page: Page; ctx: BrowserContext }> {
  const first = new Set<string>((JSON.parse(readFileSync(join(dist, "assets", "sova-chunks.json"), "utf8")) as { first: string[] }).first);
  const ctx = await browser.newContext({ viewport: { width, height: 800 }, hasTouch: phone, isMobile: phone });
  const page = await ctx.newPage();
  const json = (body: unknown, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== ORIGIN) return route.abort();
    const p = url.pathname;
    // The landing cards must paint without any on-demand screen chunk: hold every one of them back.
    if (blockLazy && p.startsWith("/assets/") && p.endsWith(".js") && !first.has(p)) return route.abort();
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

test("a phone: the landing page's cards paint with every on-demand chunk held back", async () => {
  const { page, ctx } = await open(true);
  await page.locator("#mesh-section-title").waitFor({ timeout: 20_000 });
  await page.locator("#explain-section-title").waitFor({ timeout: 20_000 });
  await ctx.close();
});

test("a desktop: the same cards paint with every on-demand chunk held back", async () => {
  const { page, ctx } = await open(true, 1280, false);
  await page.locator("#mesh-section-title").waitFor({ timeout: 20_000 });
  await page.locator("#explain-section-title").waitFor({ timeout: 20_000 });
  await ctx.close();
});
