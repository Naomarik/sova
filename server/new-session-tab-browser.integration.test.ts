// An extension's tab in New Session end to end in a real browser (§app.new-session-dialog/extension-tab,
// §app.extensions/new-session-tab, ext-contract-v1.23), against a throwaway server. The sample extension
// (examples/extensions/new-session-tab) is listed, from a scratch copy; its backend is answered here, so each
// test says what tab it offers.
// A linked computer is a stand-in: the page's GET /api/mesh names one peer that works fully, and its /peer/<id>/
// requests are answered here (refused, or passed to this same server). Chrome or Chromium must be installed.
//
// SOVA_SHOTS_DIR=<folder> also saves whole-window PNGs a person reviews (1600×1000 @2x); without it nothing is
// written outside the scratch root.
import assert from "node:assert/strict";
import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { chromium, type Browser, type BrowserContext, type Frame, type Page } from "playwright-core";
import { builtApp } from "./built-app.test.helper";
import { chooseBrowserTemp } from "./settings-browser-temp.test.helper";
import { until } from "./forms-browser.test.helper";
import { startHermeticServer, type HermeticServer } from "./testing/hermetic-server";
import { discoverTourBrowser } from "./tours/browser";
import { WIRE_AREAS } from "../shared/wire-areas";

const APP = await builtApp();
const EXT = "ns-tab-demo";
const SAMPLE = join(import.meta.dirname, "..", "examples", "extensions", "new-session-tab");
const SHOTS = process.env.SOVA_SHOTS_DIR;
/** The stand-in linked computer a host-naming tab names. */
const PEER = "peer-a1b2";
/** A second stand-in linked computer, which only records what it is asked to create. */
const PEER_B = "host-b";
const peerBCreates: unknown[] = [];

const temp = chooseBrowserTemp();
const skip = "skip" in temp ? temp.skip : undefined;
let s: HermeticServer;
let browser: Browser | undefined;
let ctx: BrowserContext;
let page: Page;
const backends: Server[] = [];
/** What each backend answers for the tab; each test sets them. */
let demoTab: unknown = { tab: { label: "Demo Tab", icon: "wrench", route: "new-session" } };
/** What the stand-in peer's session create does: refuse it, or pass it to this server in a folder here. */
let peerCreate: "refuse" | "here" = "refuse";
const peerCreates: unknown[] = [];

const shot = async (name: string, p: Page = page) => {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await p.waitForTimeout(400);
  await p.screenshot({ path: join(SHOTS, `sova-full-${name}`) });
};

async function backend(answer: () => unknown): Promise<number> {
  const b = createServer((req, res) => {
    const path = new URL(req.url ?? "/", "http://x").pathname;
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify(path === "/api/screens/new-session" ? answer() : { ok: true }));
  });
  await new Promise<void>((r) => b.listen(0, "127.0.0.1", r));
  backends.push(b);
  return (b.address() as AddressInfo).port;
}

/** The stand-in linked computers, for every page of a browser context. */
async function standIns(c: BrowserContext): Promise<void> {
  await c.route(
    (u) => u.pathname === "/api/mesh",
    async (route) => {
      const body = (await (await route.fetch()).json()) as { peers: unknown[] };
      body.peers = [
        { id: PEER, label: "Office Sova", nodeId: "n-office", name: "office", url: "http://127.0.0.1:9", state: "up", areas: WIRE_AREAS, lastSeen: Date.now() },
        { id: PEER_B, label: "Host B", nodeId: "n-b", name: "host-b", url: "http://127.0.0.1:9", state: "up", areas: WIRE_AREAS, lastSeen: Date.now() },
      ];
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
    },
  );
  await c.route(
    (u) => u.pathname.startsWith(`/peer/${PEER}/`),
    async (route) => {
      const req = route.request();
      const rest = new URL(req.url()).pathname.slice(`/peer/${PEER}`.length) + new URL(req.url()).search;
      if (req.method() === "POST" && rest === "/api/sessions") {
        peerCreates.push(req.postDataJSON());
        if (peerCreate === "refuse") return route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ error: "No box called demo-box on Office Sova." }) });
        // The stand-in host is this same server: the session is made here, in a folder of its own.
        const r = await fetch(`${s.base}/api/sessions`, { method: "POST", headers: { "x-sova-token": s.token, "content-type": "application/json" }, body: JSON.stringify({ cwd: s.work }) });
        return route.fulfill({ status: r.status, contentType: "application/json", body: await r.text() });
      }
      // Everything else the page asks the stand-in host is passed to this server.
      try {
        const r = await fetch(`${s.base}${rest}`, { method: req.method(), headers: { "x-sova-token": s.token, ...(req.postData() ? { "content-type": "application/json" } : {}) }, body: req.postData() ?? undefined });
        return route.fulfill({ status: r.status, headers: { "content-type": r.headers.get("content-type") ?? "application/json" }, body: Buffer.from(await r.arrayBuffer()) });
      } catch {
        return route.fulfill({ status: 502, contentType: "application/json", body: JSON.stringify({ error: "stand-in peer" }) });
      }
    },
  );
  await c.route(
    (u) => u.pathname.startsWith(`/peer/${PEER_B}/`),
    async (route) => {
      const req = route.request();
      if (req.method() === "POST" && new URL(req.url()).pathname === `/peer/${PEER_B}/api/sessions`) peerBCreates.push(req.postDataJSON());
      return route.fulfill({ status: req.method() === "POST" ? 400 : 502, contentType: "application/json", body: JSON.stringify({ error: "Host B is a stand-in." }) });
    },
  );
  // The stand-in host's sockets go to this same server, as its requests do.
  await c.routeWebSocket(
    (u) => u.pathname.startsWith(`/peer/${PEER}/`),
    (ws) => {
      const u = new URL(ws.url());
      const to = `${s.base.replace(/^http/, "ws")}${u.pathname.slice(`/peer/${PEER}`.length)}${u.search}`;
      const up = new WebSocket(to, { headers: { "x-sova-token": s.token } } as unknown as string[]);
      const held: (string | Buffer)[] = [];
      up.onmessage = (e) => ws.send(typeof e.data === "string" ? e.data : Buffer.from(e.data as ArrayBuffer));
      up.onopen = () => {
        for (const m of held.splice(0)) up.send(m);
      };
      up.onclose = () => ws.close();
      ws.onMessage((m) => (up.readyState === WebSocket.OPEN ? up.send(m) : held.push(m)));
      ws.onClose(() => up.close());
    },
  );
}

async function signedIn(c: BrowserContext): Promise<Page> {
  const { authCookieName } = await import("./auth");
  await c.addCookies([{ name: authCookieName(s.agentDir), value: s.token, url: s.base }]);
  await standIns(c);
  return c.newPage();
}

before(async () => {
  if (skip) return;
  const keptTmpdir = process.env.TMPDIR;
  process.env.TMPDIR = (temp as { dir: string }).dir;
  const demoPort = await backend(() => demoTab);
  s = await startHermeticServer({
    env: { SOVA_DIST: APP },
    prepare: ({ agentDir, scratch }) => {
      const folder = join(scratch, "ext", EXT);
      cpSync(SAMPLE, folder, { recursive: true });
      mkdirSync(join(agentDir, "sova"), { recursive: true });
      const entries: unknown[] = [
        { id: EXT, title: "New Session Tab Demo", icon: "wrench", needsContract: "1.23", folder, dist: join(folder, "page"), api: `http://127.0.0.1:${demoPort}`, screens: ["new-session"] },
      ];
      // Already listed at the first start: approved as they stand (§app.extensions/loader, Already in use).
      writeFileSync(join(agentDir, "sova", "extensions.json"), JSON.stringify({ version: 1, extensions: entries }));
    },
  });
  browser = await chromium.launch({ executablePath: discoverTourBrowser(), headless: true, env: { ...process.env } });
  ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 2, serviceWorkers: "block" });
  page = await signedIn(ctx);
  if (keptTmpdir === undefined) delete process.env.TMPDIR;
  else process.env.TMPDIR = keptTmpdir;
}, { timeout: 240_000 });

after(async () => {
  await browser?.close();
  await s?.stop();
  for (const b of backends) b.close();
  if ("cleanup" in temp) temp.cleanup();
});

const dialogOf = (p: Page) => p.locator('.modal[aria-labelledby="ns-title"]');
const dialog = () => dialogOf(page);
const tabOf = (id: string, p: Page = page) => dialogOf(p).locator(`#ns-tab-ext-${id}`);
const hostSelect = () => dialog().locator("#ns-host");
const mainButton = (p: Page = page) => dialogOf(p).locator('.modal-foot button[type="submit"]');

async function openNewSession(p: Page = page): Promise<void> {
  await p.goto("about:blank");
  await p.goto(`${s.base}/#/`);
  await p.locator('button[aria-label="New Session"]:visible, button:has-text("New Session"):visible').first().click();
  await dialogOf(p).waitFor({ timeout: 15_000 });
}
/** The visible tab frame, once `ready` holds in it. */
async function tabFrame(ready: (f: Frame) => Promise<boolean>, p: Page = page): Promise<Frame> {
  let f: Frame | null = null;
  await until("the tab's frame is ready", async () => {
    const el = await dialogOf(p).locator("iframe.ns-ext-frame:visible").elementHandle();
    f = (await el?.contentFrame()) ?? null;
    return !!f && (await ready(f));
  }, 20_000);
  return f!;
}
const heardSova = async (f: Frame) => /Contract 23/.test((await f.locator("#where").textContent()) ?? "");

describe("an extension's tab in New Session", { timeout: 300_000, skip }, () => {
  test("a tab with no host: stays chosen and keeps its state across a Host change; its steps drive Sova's button; its start opens the chat", async () => {
    demoTab = { tab: { label: "Demo Tab", icon: "wrench", route: "new-session" } };
    await openNewSession();
    await tabOf(EXT).waitFor({ timeout: 15_000 });
    const tabs = (await dialog().locator('[role="tab"]').allInnerTexts()).map((t) => t.trim());
    // With a linked computer, This Computer's tab names this host.
    assert.equal(tabs[0], "Project", "Sova's own tabs first");
    assert.ok(tabs.indexOf("Demo Tab") > tabs.indexOf("Remote") && tabs.indexOf("Remote") > 0, `after Sova's own: ${tabs.join(", ")}`);
    await tabOf(EXT).click();
    let frame = await tabFrame(heardSova);
    assert.equal((await mainButton().textContent())?.trim(), "Start", "the tab words Sova's main button");
    assert.equal(await mainButton().getAttribute("aria-disabled"), "true", "not pressable until the tab says so");
    await frame.locator("#name").fill("kept across hosts");
    await frame.locator("#cwd").fill(s.work);
    await until("the button enabled by the tab", async () => (await mainButton().getAttribute("aria-disabled")) === null);

    // A Host change keeps this tab (it names no host) and its frame, state and all.
    await hostSelect().selectOption(PEER);
    await until("the context names the new host", async () => new RegExp(PEER).test((await frame.locator("#where").textContent()) ?? ""));
    assert.equal(await tabOf(EXT).getAttribute("aria-selected"), "true");
    assert.equal(await frame.locator("#name").inputValue(), "kept across hosts", "the frame wasn't reloaded");
    await hostSelect().selectOption("");
    await until("back on this host", async () => !new RegExp(PEER).test((await frame.locator("#where").textContent()) ?? ""));
    frame = await tabFrame(heardSova);
    assert.equal(await frame.locator("#name").inputValue(), "kept across hosts");

    // Sova's button tells the tab; the tab's own steps show, busy, in Sova's button.
    await mainButton().click();
    await until("the tab's busy words in Sova's button", async () => (await mainButton().textContent())?.trim() === "Getting Ready…");
    assert.equal(await mainButton().getAttribute("aria-busy"), "true");

    // The tab asks Sova to create the session on this computer: the dialog closes, the chat opens, composer focused.
    await until("the chat opened", async () => (await dialog().count()) === 0 && page.url().includes("#/s/"), 30_000);
    const composer = page.getByPlaceholder("Enter sends");
    await composer.waitFor({ timeout: 30_000 });
    await until("the composer focused", () => composer.evaluate((el) => document.activeElement === el));
  });

  test("a tab that names a host sets and holds it; the peer gets the target; an error stays in the tab", async () => {
    demoTab = { tab: { label: "Demo Box", icon: "building", host: PEER, route: "new-session" } };
    peerCreate = "refuse";
    peerCreates.length = 0;
    await openNewSession();
    await tabOf(EXT).click();
    const frame = await tabFrame(heardSova);
    assert.equal(await hostSelect().inputValue(), PEER, "the Host follows the tab");
    assert.equal(await hostSelect().isDisabled(), true, "and is held there");
    assert.match((await dialog().locator("#ns-host-hint").textContent()) ?? "", /Demo Box works on Office Sova\./);
    assert.match((await dialog().locator("#ns-title").textContent()) ?? "", /New Session on Office Sova/);
    await frame.locator("#kind").selectOption("target");
    await frame.locator("#name").fill("my box");
    await until("the button enabled by the tab", async () => (await mainButton().getAttribute("aria-disabled")) === null);
    await mainButton().click();
    await until("the stand-in peer got the start", async () => peerCreates.length === 1, 20_000);
    assert.deepEqual(peerCreates[0], { target: "demo-box", remoteCwd: "/home/demo/repo" }, "created on the tab's host, through /peer/<id>");
    const err = dialog().locator("#ns-tabpanel .field-error");
    await until("the error under the tab", async () => /No box called demo-box/.test((await err.textContent()) ?? ""));
    assert.equal(await tabOf(EXT).getAttribute("aria-selected"), "true", "the dialog stays on the tab");
    assert.match((await frame.locator("#error").textContent()) ?? "", /No box called demo-box/, "the tab heard the result");
    assert.equal(await frame.locator("#name").inputValue(), "my box", "the tab's own state is intact");
    assert.equal(await frame.locator("#kind").inputValue(), "target");

    // Hidden, the tab still starts on its own host: on Remote with Host B chosen, a start naming no host goes to A.
    await dialog().locator("#ns-tab-remote").click();
    await until("the Host freed", async () => !(await hostSelect().isDisabled()));
    await hostSelect().selectOption(PEER_B);
    assert.equal(await tabOf(EXT).getAttribute("aria-selected"), "false");
    await frame.evaluate(() => parent.postMessage({ type: "sova:start-session", cwd: "/x" }, location.origin));
    await until("the tab's own host got the start", async () => peerCreates.length === 2, 15_000);
    assert.deepEqual(peerCreates[1], { cwd: "/x" }, "created on the tab's host A");
    assert.deepEqual(peerBCreates, [], "never on the dialog's Host B");
  });

  test("leaving a tab that took the Host gives it back, with this computer's own folder", async () => {
    demoTab = { tab: { label: "Demo Box", icon: "building", host: PEER, route: "new-session" } };
    await openNewSession();
    await tabOf(EXT).waitFor({ timeout: 15_000 });
    // On this computer, a folder of its own chosen: opening the picker chooses where it opens (home).
    assert.equal(await hostSelect().inputValue(), "");
    await dialog().locator("#ns-cwd").click();
    await until("a folder chosen here", async () => !!(await dialog().locator("#ns-cwd").getAttribute("title")));
    await dialog().locator("#ns-cwd").click();
    const folder = await dialog().locator("#ns-cwd").getAttribute("title");
    assert.ok(folder?.startsWith("/"), `a folder here to start with: ${folder}`);
    await tabOf(EXT).click();
    await until("the tab took the Host", async () => (await hostSelect().inputValue()) === PEER);
    // One click on This Computer's tab (named for the Host shown: the held one) gives this computer back.
    await dialog().locator("#ns-tab-local").click();
    await until("the Host given back", async () => (await hostSelect().inputValue()) === "");
    assert.equal(await hostSelect().isDisabled(), false);
    assert.equal(await dialog().locator("#ns-tab-local").getAttribute("aria-selected"), "true");
    assert.doesNotMatch((await dialog().locator("#ns-title").textContent()) ?? "", /Office Sova/);
    assert.ok((await dialog().locator('[role="tab"]').allInnerTexts()).map((t) => t.trim()).includes("Project"), "this computer's tabs again, Project among them");
    assert.equal(await dialog().locator("#ns-cwd").getAttribute("title"), folder, "the folder is this computer's, as it was");
  });

  test("the extension's page opens New Session on its tab", async () => {
    demoTab = { tab: { label: "Demo Tab", icon: "wrench", route: "new-session" } };
    await page.goto("about:blank");
    await page.goto(`${s.base}/#/ext/${EXT}`);
    let own: Frame | null = null;
    await until("its page loaded", async () => {
      own = (await (await page.locator("iframe.ext-frame").elementHandle())?.contentFrame()) ?? null;
      return !!own && (await own.locator("#open-tab").isVisible());
    });
    await own!.locator("#open-tab").click();
    await dialog().waitFor({ timeout: 15_000 });
    await until("opened on its tab", async () => (await tabOf(EXT).getAttribute("aria-selected")) === "true");
    await tabFrame(heardSova);
  });

  test("Settings → Extensions' review names the place", async () => {
    // Add Extension: its folder chosen in the picker (the folder being browsed is the choice), then Review.
    const folder = join(s.scratch, "ext", "ns-tab-review");
    cpSync(SAMPLE, folder, { recursive: true });
    const desc = JSON.parse(readFileSync(join(folder, "sova-extension.json"), "utf8"));
    writeFileSync(join(folder, "sova-extension.json"), JSON.stringify({ ...desc, id: "ns-tab-review", title: "Another Tab Demo" }));
    await page.goto("about:blank");
    await page.goto(`${s.base}/#/settings/extensions`);
    await page.getByRole("button", { name: "Add Extension" }).click();
    const pick = page.locator('[role="dialog"][aria-labelledby="ext-pick-title"]');
    // It opens at home (the scratch root's home): up one folder to the scratch root.
    await pick.locator(".folder-picker").waitFor({ timeout: 15_000 });
    await pick.locator(`[role="option"][title="${join(s.scratch, "home")}"], .folder-crumb-current`).first().waitFor({ timeout: 15_000 });
    await pick.locator(".folder-picker").focus();
    await page.keyboard.press("Backspace");
    await pick.locator(`[role="option"][title="${join(s.scratch, "ext")}"]`).click();
    await pick.locator(`[role="option"][title="${folder}"]`).click();
    await pick.getByText("Found an extension: Another Tab Demo").waitFor({ timeout: 15_000 });
    const review = pick.getByRole("button", { name: "Review", exact: true });
    await review.click();
    await page.getByText("Adds a tab to New Session", { exact: true }).waitFor({ timeout: 15_000 });
    await shot("4-settings-extensions-review-adds-a-tab.png");
  });
});
