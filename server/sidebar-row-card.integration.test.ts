// Session details on hover (Settings → General), in a real Chrome: the app's own build, served from a scratch build
// with every request answered here (no server, no network). Off by default: a resting pointer shows nothing. On: a
// mouse resting on a row opens the card after its rest (not before), beside the list; it swaps at once to the next
// row; a click takes it away and it stays away while the pointer rests; Escape and a scroll close it; Tabbing through
// 5 rows within 300ms shows none, resting on one opens it; a touch or a pen never opens it; in a 600px window it is a strip
// along the bottom. The rules themselves are src/lib/row-hover-card.test.ts's; this drives the page's own events.
// Chrome or Chromium must be installed (as the tour tests: nothing is downloaded).
import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join, normalize } from "node:path";
import { after, before, test } from "node:test";
import type { Browser, Page } from "playwright-core";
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

const T0 = Date.now();
const iso = (minAgo: number) => new Date(T0 - minAgo * 60_000).toISOString();
const SESSIONS: SessionSummary[] = Array.from(
  { length: 6 },
  (_, i) =>
    ({
      id: `r${i}`,
      path: `/w/sessions/r${i}.jsonl`,
      cwd: "/w/work",
      title: `Row task ${i}`,
      createdAt: iso(100 + i),
      lastActiveAt: iso(10 + i),
      model: "mock/m1",
      outlineGist: `What row ${i} is for`,
      live: null,
      origin: "web",
      archived: false,
      busy: false,
    }) as SessionSummary,
);

const CONTENT: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".json": "application/json", ".webmanifest": "application/manifest+json" };

async function open(o: { width: number; on: boolean; touch?: boolean; height?: number }): Promise<Page> {
  const ctx = await browser.newContext({ viewport: { width: o.width, height: o.height ?? 800 }, hasTouch: !!o.touch });
  await ctx.addInitScript((on) => {
    sessionStorage.setItem("sova:launched", "1");
    if (on) localStorage.setItem("sova:row-hover-card", "true");
  }, o.on);
  const page = await ctx.newPage();
  const json = (body: unknown, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });
  await page.routeWebSocket(/.*/, () => {});
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== ORIGIN) return route.abort();
    const p = url.pathname;
    if (p === "/api/sessions") return route.fulfill(json(SESSIONS));
    if (p === "/api/projects") return route.fulfill(json({ projects: [] }));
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
  assert.equal(await page.evaluate(() => innerWidth), o.width);
  await page.locator(".sidebar-list a.session-row").nth(4).waitFor({ timeout: 20_000 });
  return page;
}

const card = (page: Page) => page.locator("[data-testid=row-card]");
const rowAt = (page: Page, i: number) => page.locator(".sidebar-list .session-row-shell").nth(i);
async function rest(page: Page, i: number) {
  const b = (await rowAt(page, i).boundingBox())!;
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 2 });
  return b;
}

test("off by default: a resting pointer shows no card", async () => {
  const page = await open({ width: 1280, on: false });
  await rest(page, 1);
  // Past the rest, measured from the move that would have set it off.
  await page.waitForTimeout(900);
  assert.equal(await card(page).count(), 0);
  await page.context().close();
});

test("on: opens after the rest, beside the list, swaps at once, and every close holds", async () => {
  // 600px tall, so the list scrolls.
  const page = await open({ width: 1280, on: true, height: 600 });
  const b = await rest(page, 1);
  await page.waitForTimeout(250);
  assert.equal(await card(page).count(), 0, "not before the rest");
  await card(page).waitFor({ timeout: 2000 });
  const got = await card(page).evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { left: r.left, top: r.top, bottom: r.bottom, hidden: el.getAttribute("aria-hidden"), pe: getComputedStyle(el).pointerEvents, title: el.querySelector(".row-card-title")?.textContent, list: document.querySelector(".app-sidebar")!.getBoundingClientRect().right };
  });
  assert.equal(got.title, SESSIONS[1]!.title);
  assert.equal(Math.round(got.left), Math.round(got.list + 8), "8px right of the list");
  assert.ok(got.top <= b.y + b.height / 2 && got.bottom >= b.y + b.height / 2, "beside its row");
  assert.equal(got.hidden, "true");
  assert.equal(got.pe, "none");
  // The next row: the same card, its contents swapped with no rest.
  await rest(page, 2);
  await page.waitForTimeout(60);
  assert.equal(await card(page).locator(".row-card-title").textContent(), SESSIONS[2]!.title);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(60);
  assert.equal(await card(page).count(), 0, "Escape");
  await rest(page, 3);
  await card(page).waitFor({ timeout: 2000 });
  await page.mouse.wheel(0, 30);
  await page.waitForTimeout(150);
  assert.ok(await page.evaluate(() => document.querySelector(".sidebar-list")!.scrollTop > 0), "the list scrolled");
  assert.equal(await card(page).count(), 0, "a scroll");
  await page.evaluate(() => (document.querySelector(".sidebar-list")!.scrollTop = 0));
  const c = await rest(page, 0);
  await card(page).waitFor({ timeout: 2000 });
  await page.mouse.down();
  await page.mouse.up();
  await page.mouse.move(c.x + 20, c.y + 10);
  // Past the rest, measured from the click.
  await page.waitForTimeout(900);
  assert.equal(await card(page).count(), 0, "a click keeps it away while the pointer stays");
  await page.context().close();
});

test("Tabbing through 5 rows within 300ms shows no card; resting on one opens it", async () => {
  const page = await open({ width: 1280, on: true });
  await page.mouse.move(1270, 790);
  await page.locator(".sidebar-list a.session-row").first().focus();
  await page.keyboard.press("Shift+Tab");
  const seen: number[] = [];
  const t = Date.now();
  for (let i = 0; i < 5; i++) {
    await page.keyboard.press("Tab");
    seen.push(await card(page).count());
  }
  assert.ok(Date.now() - t < 300, "5 Tabs within 300ms");
  assert.deepEqual(seen, [0, 0, 0, 0, 0]);
  const focused = await page.evaluate(() => document.activeElement?.closest(".session-row-shell")?.querySelector(".list-title")?.textContent);
  await card(page).waitFor({ timeout: 2000 });
  assert.equal(await card(page).locator(".row-card-title").textContent(), focused);
  await page.context().close();
});

test("a touch or a pen never opens it; a mouse does", async () => {
  const page = await open({ width: 1280, on: true, touch: true });
  const b = (await rowAt(page, 1).boundingBox())!;
  await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
  // Past the rest, measured from the tap.
  await page.waitForTimeout(900);
  assert.equal(await card(page).count(), 0, "a tap");
  // A pen hovering, or a finger's pointerover, with no press after it (a tap's own press would close it anyway).
  const hoverAs = (kind: string, i: number) =>
    page.evaluate(
      ({ kind, i }) => {
        const link = document.querySelectorAll(".sidebar-list .session-row-shell a.session-row")[i]!;
        link.dispatchEvent(new PointerEvent("pointerover", { pointerType: kind, bubbles: true }));
      },
      { kind, i },
    );
  for (const kind of ["pen", "touch"]) {
    await hoverAs(kind, 2);
    await page.waitForTimeout(900);
    assert.equal(await card(page).count(), 0, kind);
  }
  // The same event from a mouse opens it: the check above can fail.
  await hoverAs("mouse", 3);
  await card(page).waitFor({ timeout: 2000 });
  await page.context().close();
});

test("600px: a strip along the bottom, away from a row near the top", async () => {
  const page = await open({ width: 600, on: true });
  await rest(page, 0);
  await card(page).waitFor({ timeout: 2000 });
  const got = await card(page).evaluate((el) => ({ place: (el as HTMLElement).dataset.place, r: el.getBoundingClientRect().toJSON() as DOMRect }));
  assert.equal(got.place, "bottom");
  assert.equal(Math.round(got.r.left), 8);
  assert.equal(Math.round(got.r.right), 600 - 8);
  assert.equal(Math.round(got.r.bottom), 800 - 8);
  await page.context().close();
});
