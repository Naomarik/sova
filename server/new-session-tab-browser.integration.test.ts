// An extension's tab in New Session end to end in a real browser (§app.new-session-dialog/extension-tab,
// §app.extensions/new-session-tab, ext-contract-v1.23), against a throwaway server. The sample extension
// (examples/extensions/new-session-tab) is installed from a scratch copy as a person installs it, and Sova runs
// its own program (its description's backend.run, on the detached driver); each test says what tab it offers
// through the program's tab.json in its data folder. A second extension is a stub whose answer the test holds,
// for a tab that answers late.
// A linked computer is a stand-in: the page's GET /api/mesh names two peers that work fully, and their
// /peer/<id>/ requests are answered here (a create is refused; the rest of the first one's reads go to this same
// server). Chrome or Chromium must be installed.
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { chromium, type Browser, type BrowserContext, type Frame, type Page, type Request } from "playwright-core";
import { builtApp } from "./built-app.test.helper";
import { chooseBrowserTemp } from "./settings-browser-temp.test.helper";
import { until } from "./forms-browser.test.helper";
import { startHermeticServer, type HermeticServer } from "./testing/hermetic-server";
import { discoverTourBrowser } from "./tours/browser";
import { EXTENSION_CONTRACT } from "../shared/extension-contract";
import { WIRE_AREAS } from "../shared/wire-areas";
import { START_ACK_TIMEOUT_MS, START_SESSION_ACK, START_SESSION_RESULT } from "../src/lib/start-session";
import { MUTE_AFTER } from "../src/lib/reply-slot";

const APP = await builtApp();
const EXT = "ns-tab-demo";
/** The stub whose tab answers when the test says. */
const LATE = "ns-tab-late";
const SAMPLE = join(import.meta.dirname, "..", "examples", "extensions", "new-session-tab");
/** The stand-in linked computer a host-naming tab names. */
const PEER = "peer-a1b2";
/** A second stand-in linked computer, which only records what it is asked to create. */
const PEER_B = "host-b";
const peerCreates: unknown[] = [];
/** The stand-in peer answers a create once this settles (a test holds it to see the dialog while it runs). */
let peerHold: Promise<void> = Promise.resolve();
const peerBCreates: unknown[] = [];

const temp = chooseBrowserTemp();
const skip = "skip" in temp ? temp.skip : undefined;
let s: HermeticServer;
let browser: Browser | undefined;
let ctx: BrowserContext;
let page: Page;
let lateBackend: Server | undefined;
/** The late stub: no tab, or a tab held until `releaseLate` (each opening asks once). */
let lateMode: "none" | "held" = "none";
let lateAsks = 0;
let releaseLate: () => void = () => {};
/** What each watched frame heard from Sova, in order (`heardBy`). */
const heard: { frame: Frame; data: Record<string, unknown>; at: number }[] = [];

/** The sample program's tab for the next opening: what its tab.json says (server.mjs reads it on each ask). */
function sampleTab(tab: { label: string; icon?: string; host?: string }): void {
  const dir = join(s.agentDir, "sova", "extension-data", EXT);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "tab.json"), JSON.stringify({ route: "new-session", ...tab }));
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
        await peerHold;
        return route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ error: "No box called demo-box on Office Sova." }) });
      }
      // Its reads (folders, targets) are this server's.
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
}

async function lateStub(): Promise<number> {
  lateBackend = createServer((req, res) => {
    const path = new URL(req.url ?? "/", "http://x").pathname;
    const answer = (body: unknown) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    if (path !== "/api/screens/new-session") return answer({ ok: true });
    lateAsks++;
    if (lateMode === "none") return answer({});
    releaseLate = () => answer({ tab: { label: "Late Tab", icon: "wrench", route: "new-session" } });
  });
  await new Promise<void>((r) => lateBackend!.listen(0, "127.0.0.1", r));
  return (lateBackend.address() as AddressInfo).port;
}

/** The page's cookie and no token: a person's request, what Settings → Extensions sends. */
const personCookie = async () => `${(await import("./auth")).authCookieName(s.agentDir)}=${s.token}`;
async function asPerson(path: string, body: unknown): Promise<Record<string, unknown>> {
  const r = await fetch(`${s.base}${path}`, { method: "POST", headers: { cookie: await personCookie(), "content-type": "application/json" }, body: JSON.stringify(body) });
  return (await r.json()) as Record<string, unknown>;
}

before(async () => {
  if (skip) return;
  const keptTmpdir = process.env.TMPDIR;
  process.env.TMPDIR = (temp as { dir: string }).dir;
  const latePort = await lateStub();
  s = await startHermeticServer({
    // Its program on the detached driver: never a unit in the user's own systemd.
    env: { SOVA_DIST: APP, SOVA_PROJECT_NO_SYSTEMD: "1" },
    prepare: ({ agentDir, scratch }) => {
      cpSync(SAMPLE, join(scratch, "ext", EXT), { recursive: true });
      const late = join(scratch, "ext", LATE);
      cpSync(join(SAMPLE, "page"), join(late, "page"), { recursive: true });
      mkdirSync(join(agentDir, "sova"), { recursive: true });
      // Already listed at the first start: approved as it stands (§app.extensions/loader, Already in use).
      const entries = [{ id: LATE, title: "Late Tab Demo", icon: "wrench", needsContract: "1.23", folder: late, dist: join(late, "page"), api: `http://127.0.0.1:${latePort}`, screens: ["new-session"] }];
      writeFileSync(join(agentDir, "sova", "extensions.json"), JSON.stringify({ version: 1, extensions: entries }));
    },
  });
  // The sample, added as a person adds it: Review, then Install, which starts its program.
  const folder = join(s.scratch, "ext", EXT);
  const review = (await asPerson("/api/extensions/inspect", { folder })) as { review?: { version: string } };
  assert.ok(review.review, JSON.stringify(review));
  const installed = await asPerson("/api/extensions/install", { folder, version: review.review.version });
  assert.equal(installed.id, EXT, JSON.stringify(installed));
  sampleTab({ label: "Demo Tab" });
  await until("the sample's own program answers", async () => (await fetch(`${s.base}/ext/${EXT}/api/screens/new-session`, { headers: { cookie: await personCookie() } })).ok, 30_000);
  browser = await chromium.launch({ executablePath: discoverTourBrowser(), headless: true, env: { ...process.env } });
  ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 1, serviceWorkers: "block" });
  const { authCookieName } = await import("./auth");
  await ctx.addCookies([{ name: authCookieName(s.agentDir), value: s.token, url: s.base }]);
  await standIns(ctx);
  await ctx.exposeBinding("nsHeard", ({ frame }, data: Record<string, unknown>) => void heard.push({ frame, data, at: Date.now() }));
  await ctx.addInitScript(OBSERVE);
  page = await ctx.newPage();
  // Fake clock, flowing naturally: the ack-timeout tests advance it by exact amounts (runFor) instead of waiting
  // out real 2 s limits.
  await page.clock.install();
  if (keptTmpdir === undefined) delete process.env.TMPDIR;
  else process.env.TMPDIR = keptTmpdir;
}, { timeout: 240_000 });

after(async () => {
  await browser?.close();
  // Its program outlives the server, as every extension program does: end it here.
  const procs = s ? join(s.agentDir, "sova", "extension-programs", "procs") : "";
  const pids = procs && existsSync(procs) ? readdirSync(procs).filter((f) => f.endsWith(".json")).map((f) => Number(JSON.parse(readFileSync(join(procs, f), "utf8")).pid)) : [];
  await s?.stop();
  for (const pid of pids.filter((p) => Number.isInteger(p) && p > 0)) {
    try {
      process.kill(-pid, "SIGTERM");
    } catch {
      try {
        process.kill(pid, "SIGTERM");
      } catch {
        // already gone
      }
    }
  }
  lateBackend?.close();
  if ("cleanup" in temp) temp.cleanup();
});

const dialogOf = (p: Page) => p.locator('.modal[aria-labelledby="ns-title"]');
const dialog = () => dialogOf(page);
const tabOf = (id: string, p: Page = page) => dialogOf(p).locator(`#ns-tab-ext-${id}`);
const hostSelect = () => dialog().locator("#ns-host");
const mainButton = (p: Page = page) => dialogOf(p).locator('.modal-foot button[type="submit"]');
/** The id of the element that has focus, and whether it is inside the dialog. */
const focus = () => page.evaluate(() => ({ id: document.activeElement?.id ?? "", inDialog: !!document.activeElement?.closest('.modal[aria-labelledby="ns-title"]') }));
const tabNames = async () => (await dialog().locator('[role="tab"]').allInnerTexts()).map((t) => t.trim());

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
const heardSova = async (f: Frame) => ((await f.locator("#where").textContent()) ?? "").includes(`Contract ${EXTENSION_CONTRACT} `);

/** Every frame of the page records what it hears from Sova (`heard`), from before its own scripts run, so its
    listener is the first; once `watch(f, true)` is set the start's result stops there and the page never sees it
    (so it never acks). */
const OBSERVE = `addEventListener("message", (e) => {
  if (parent === window || e.source !== parent) return;
  window.nsHeard(e.data);
  if (window.nsSwallowResults && e.data && e.data.type === ${JSON.stringify(START_SESSION_RESULT)}) e.stopImmediatePropagation();
});`;
const watch = (f: Frame, swallowResults: boolean) => f.evaluate((on) => void ((window as unknown as { nsSwallowResults: boolean }).nsSwallowResults = on), swallowResults);
const resultIn = (f: Frame) => heard.find((h) => h.frame === f && h.data.type === START_SESSION_RESULT);
const ack = (f: Frame, id: unknown) => f.evaluate(({ type, id }) => parent.postMessage({ type, id }, location.origin), { type: START_SESSION_ACK, id });

/** On the no-host tab, the sample's form filled and Sova's button pressed; resolves with the result it heard. */
async function startFromTab(swallow: boolean): Promise<{ frame: Frame; result: { data: Record<string, unknown>; at: number } }> {
  sampleTab({ label: "Demo Tab" });
  await openNewSession();
  await tabOf(EXT).click();
  const frame = await tabFrame(heardSova);
  await watch(frame, swallow);
  await frame.locator("#cwd").fill(s.work);
  await frame.locator("#name").fill("a session");
  await until("the button enabled by the tab", async () => (await mainButton().getAttribute("aria-disabled")) === null);
  await mainButton().click();
  await until("the tab heard its result", async () => !!resultIn(frame), 20_000);
  return { frame, result: resultIn(frame)! };
}

describe("an extension's tab in New Session", { timeout: 300_000, skip }, () => {
  test("a tab with no host: stays chosen and keeps its state across a Host change; its steps drive Sova's button; its start opens the chat", async () => {
    sampleTab({ label: "Demo Tab" });
    await openNewSession();
    await tabOf(EXT).waitFor({ timeout: 15_000 });
    const tabs = await tabNames();
    // With a linked computer, This Computer's tab names this host.
    assert.equal(tabs[0], "Project", "Sova's own tabs first");
    assert.ok(tabs.indexOf("Demo Tab") > tabs.indexOf("Remote") && tabs.indexOf("Remote") > 0, `after Sova's own: ${tabs.join(", ")}`);
    assert.ok(!tabs.includes("Late Tab"), "an extension with no tab this time shows none");
    const scratchButton = dialog().getByRole("button", { name: "Create Scratch Session" });
    assert.equal(await scratchButton.count(), 1, "Sova's own tab on this computer offers a scratch session");
    await tabOf(EXT).click();
    let frame = await tabFrame(heardSova);
    assert.equal(await scratchButton.count(), 0, "the extension's tab doesn't: its own button is the only start");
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

    // The tab asks Sova to create the session on this computer; the success answer reaches it, it acks, and only
    // then the dialog closes and the chat opens, composer focused.
    await until("the chat opened", async () => (await dialog().count()) === 0 && page.url().includes("#/s/"), 30_000);
    const result = resultIn(frame)?.data;
    assert.equal(result?.ok, true, `the tab heard the success answer: ${JSON.stringify(result)}`);
    assert.equal(result?.host, null);
    assert.match(String(result?.id), /^demo-/, "with its request's id");
    assert.match(String(result?.path), /\.jsonl$/);
    const composer = page.getByPlaceholder("Enter sends");
    await composer.waitFor({ timeout: 30_000 });
    await until("the composer focused", () => composer.evaluate((el) => document.activeElement === el));
  });

  test("after its success answer the dialog waits for the tab's ack, its own id only, and at most the time limit", async () => {
    // Acked by hand: still open, Opening…, until the ack with the request's id; then at once.
    const a = await startFromTab(true);
    assert.equal(a.result.data.ok, true, JSON.stringify(a.result.data));
    await ack(a.frame, "not-this-request");
    // 600 ms of page time, under the limit: what this proves is that nothing closes before the right ack.
    await page.clock.runFor(600);
    assert.equal(await dialog().count(), 1, "still open, waiting for the ack");
    assert.equal((await mainButton().textContent())?.trim(), "Opening…");
    assert.equal(await mainButton().getAttribute("aria-busy"), "true");
    await ack(a.frame, a.result.data.id);
    // Well inside what is left of the limit: the ack closed it, not the time limit.
    await dialog().waitFor({ state: "detached", timeout: 800 });
    await until("the chat opened", async () => page.url().includes("#/s/"), 15_000);

    // Never acked: open while the limit runs, then closed and the chat opened anyway.
    const b = await startFromTab(true);
    await page.clock.runFor(START_ACK_TIMEOUT_MS - 500);
    assert.equal(await dialog().count(), 1, "open until the limit");
    await page.clock.runFor(600);
    await dialog().waitFor({ state: "detached", timeout: 10_000 });
    await until("the chat opened", async () => page.url().includes("#/s/"), 15_000);
  });

  test("a tab that names a host: Esc and focus stay with the dialog; it sets and holds the Host; the peer gets the target; an error stays in the tab", async () => {
    sampleTab({ label: "Demo Box", icon: "building", host: PEER });
    // Choosing it keeps the keyboard in the dialog, and Esc closes it.
    await openNewSession();
    await tabOf(EXT).click();
    await until("the Host taken", async () => (await hostSelect().inputValue()) === PEER);
    assert.deepEqual(await focus(), { id: `ns-tab-ext-${EXT}`, inDialog: true }, "the chosen tab keeps focus");
    await page.keyboard.press("Escape");
    await dialog().waitFor({ state: "detached", timeout: 5_000 });
    // Tab goes on into the tab's page, inside the dialog; Esc pressed there closes it too.
    await openNewSession();
    await tabOf(EXT).click();
    let frame = await tabFrame(heardSova);
    await tabOf(EXT).focus();
    await page.keyboard.press("Tab");
    assert.equal((await focus()).inDialog, true, "Tab stays in the dialog");
    await frame.locator("#name").focus();
    await page.keyboard.press("Escape");
    await dialog().waitFor({ state: "detached", timeout: 5_000 });

    peerCreates.length = 0;
    await openNewSession();
    await tabOf(EXT).click();
    frame = await tabFrame(heardSova);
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
    let answer: () => void = () => {};
    peerHold = new Promise<void>((r) => (answer = r));
    try {
      await frame.evaluate(() => parent.postMessage({ type: "sova:start-session", cwd: "/x" }, location.origin));
      await until("the tab's own host got the start", async () => peerCreates.length === 2, 15_000);
      assert.deepEqual(peerCreates[1], { cwd: "/x" }, "created on the tab's host A");
      assert.deepEqual(peerBCreates, [], "never on the dialog's Host B");
      // While it runs, the tab in view says which tab is creating, and its own button waits.
      const note = dialog().locator('.modal-foot [role="status"]');
      await until("the foot names the creating tab", async () => ((await note.textContent()) ?? "").trim() === "Demo Box is creating a session…");
      assert.equal(await mainButton().getAttribute("aria-disabled"), "true");
    } finally {
      answer();
      peerHold = Promise.resolve();
    }
    // Its failure is its own tab's: nothing under Remote, and there under the tab when it is shown again.
    await until("the foot clear again", async () => (await dialog().locator('.modal-foot [role="status"]').count()) === 0);
    assert.equal(await dialog().locator("#ns-tabpanel .field-error").filter({ hasText: "No box called" }).count(), 0, "not under Remote");
    await tabOf(EXT).click();
    await until("the error back under its tab", async () => /No box called demo-box/.test((await err.textContent()) ?? ""));
  });

  test("a tab whose host isn't linked can't be chosen, and says why where touch and keyboard reach it", async () => {
    sampleTab({ label: "Demo Box", icon: "building", host: "gone-host" });
    await openNewSession();
    await tabOf(EXT).waitFor({ timeout: 15_000 });
    assert.equal(await tabOf(EXT).getAttribute("aria-disabled"), "true");
    const why = await tabOf(EXT).getAttribute("aria-describedby");
    assert.equal(((await dialog().locator(`#${why}`).textContent()) ?? "").trim(), "Demo Box: gone-host isn't linked to this computer.");
    // aria-disabled, so the click is forced: a person's click still lands on it.
    await tabOf(EXT).click({ force: true });
    assert.equal(await tabOf(EXT).getAttribute("aria-selected"), "false", "a click doesn't choose it");
    assert.equal(await hostSelect().inputValue(), "", "nor take the Host");
  });

  test("leaving a tab that took the Host gives it back, with this computer's own folder", async () => {
    sampleTab({ label: "Demo Box", icon: "building", host: PEER });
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
    assert.ok((await tabNames()).includes("Project"), "this computer's tabs again, Project among them");
    assert.equal(await dialog().locator("#ns-cwd").getAttribute("title"), folder, "the folder is this computer's, as it was");

    // By the keyboard too: ArrowLeft from the tab to Remote gives the Host back, which brings the Project tab back
    // ahead of it, and the focus is still Remote's.
    await tabOf(EXT).click();
    await until("the tab took the Host", async () => (await hostSelect().inputValue()) === PEER);
    assert.ok(!(await tabNames()).includes("Project"), "no Project tab on another host");
    await tabOf(EXT).focus();
    await page.keyboard.press("ArrowLeft");
    await until("the Host given back", async () => (await hostSelect().inputValue()) === "");
    assert.ok((await tabNames()).includes("Project"));
    assert.deepEqual(await focus(), { id: "ns-tab-remote", inDialog: true });
    assert.equal(await dialog().locator("#ns-tab-remote").getAttribute("aria-selected"), "true");
  });

  test("a tab that answers late is added after the tabs shown, and the focused tab stays put", async () => {
    sampleTab({ label: "Demo Tab" });
    lateMode = "held";
    const asked = lateAsks;
    try {
      await openNewSession();
      await tabOf(EXT).click();
      await until("the late one asked", async () => lateAsks > asked);
      assert.deepEqual(await focus(), { id: `ns-tab-ext-${EXT}`, inDialog: true });
      const before = await tabNames();
      releaseLate();
      await tabOf(LATE).waitFor({ timeout: 10_000 });
      // It comes first on the list of extensions, but it answered after the strip was drawn: last.
      assert.deepEqual(await tabNames(), [...before, "Late Tab"]);
      assert.deepEqual(await focus(), { id: `ns-tab-ext-${EXT}`, inDialog: true }, "the focused tab didn't move");
      assert.equal(await tabOf(EXT).getAttribute("aria-selected"), "true");
      // The arrows find tabs by their place now.
      await page.keyboard.press("ArrowRight");
      await until("the arrow reached the late tab", async () => (await focus()).id === `ns-tab-ext-${LATE}`);
      await page.keyboard.press("ArrowLeft");
      await until("and back", async () => (await focus()).id === `ns-tab-ext-${EXT}`);
    } finally {
      lateMode = "none";
    }
  });

  test("the extension's page opens New Session on its tab, but not over a person's own choice", async () => {
    sampleTab({ label: "Demo Tab" });
    const ownPage = async (id: string): Promise<Frame> => {
      await page.goto("about:blank");
      await page.goto(`${s.base}/#/ext/${id}`);
      let own: Frame | null = null;
      await until("its page loaded", async () => {
        own = (await (await page.locator("iframe.ext-frame").elementHandle())?.contentFrame()) ?? null;
        return !!own && (await own.locator("#open-tab").isVisible());
      });
      return own!;
    };
    await (await ownPage(EXT)).locator("#open-tab").click();
    await dialog().waitFor({ timeout: 15_000 });
    await until("opened on its tab", async () => (await tabOf(EXT).getAttribute("aria-selected")) === "true");
    await tabFrame(heardSova);
    await until("the selected tab has focus", async () => (await focus()).id === `ns-tab-ext-${EXT}`);
    await page.keyboard.press("Escape");
    await dialog().waitFor({ state: "detached", timeout: 5_000 });

    // A tab that answers after the person chose another one: the dialog stays where they are.
    lateMode = "held";
    const asked = lateAsks;
    try {
      await (await ownPage(LATE)).locator("#open-tab").click();
      await dialog().waitFor({ timeout: 15_000 });
      await until("the late one asked", async () => lateAsks > asked);
      await dialog().locator("#ns-tab-remote").click();
      releaseLate();
      await tabOf(LATE).waitFor({ timeout: 10_000 });
      assert.equal(await dialog().locator("#ns-tab-remote").getAttribute("aria-selected"), "true", "no jump");
      assert.equal(await tabOf(LATE).getAttribute("aria-selected"), "false");
    } finally {
      lateMode = "none";
    }
  });

  test("the extension's page starts a session: its answer reaches the page, and nothing opens once the person left", async () => {
    sampleTab({ label: "Demo Tab" });
    const ownPage = async (): Promise<Frame> => {
      await page.goto("about:blank");
      await page.goto(`${s.base}/#/ext/${EXT}`);
      let own: Frame | null = null;
      await until("its page loaded", async () => {
        own = (await (await page.locator("iframe.ext-frame").elementHandle())?.contentFrame()) ?? null;
        return !!own && (await own.locator("#start-here").isVisible());
      });
      return own!;
    };
    // The sample's page acks by itself: the chat opens once it has.
    let own = await ownPage();
    await own.locator("#start-here").click();
    await until("the chat opened", async () => page.url().includes("#/s/"), 30_000);
    const r = resultIn(own)?.data;
    assert.deepEqual([r?.ok, r?.id], [true, "home"], `its page heard the success answer before the chat opened: ${JSON.stringify(r)}`);

    // Unacked: the person stays on its page, told the session is opening, until the ack.
    own = await ownPage();
    await watch(own, true);
    await own.locator("#start-here").click();
    await until("its page heard the answer", async () => !!resultIn(own), 30_000);
    await page.getByText("Opening the new session…").waitFor({ timeout: 5_000 });
    assert.match(page.url(), new RegExp(`#/ext/${EXT}$`), "still on its page");
    await ack(own, "home");
    await until("the chat opened", async () => page.url().includes("#/s/"), 1_500);

    // A create still running when the person leaves the page: the session is made, but nothing pulls them to it.
    let release: () => void = () => {};
    const held = new Promise<void>((r) => (release = r));
    let created = false;
    const creates = (u: URL) => u.pathname === "/api/sessions";
    await page.route(
      creates,
      async (route) => {
        if (route.request().method() !== "POST") return route.fallback();
        await held;
        const res = await route.fetch();
        created = res.ok();
        await route.fulfill({ response: res });
      },
    );
    try {
      own = await ownPage();
      await own.locator("#start-here").click();
      await page.evaluate(() => (location.hash = "#/"));
      await until("left its page", async () => (await page.locator("iframe.ext-frame").count()) === 0);
      const answered = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/sessions" && r.request().method() === "POST", { timeout: 15_000 });
      release();
      await until("the session was made", async () => created, 15_000);
      await answered;
      // Past the whole ack wait in page time: a start that still opened would have by now.
      await page.clock.runFor(START_ACK_TIMEOUT_MS + 500);
      await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => r())));
      assert.match(page.url(), /#\/$/, "the person stays where they went");
    } finally {
      await page.unroute(creates);
    }
  });

  test("Hide in New Session takes its tab away until Show; a tab whose answers break the rules is hidden until the page reloads", async () => {
    sampleTab({ label: "Demo Tab" });
    const extPage = async () => {
      await page.evaluate((id) => (location.hash = `#/ext/${id}`), EXT);
      await page.getByRole("button", { name: /^(Hide|Show) in New Session$/ }).waitFor({ timeout: 15_000 });
    };
    // What the page asked the sample's program, and what came back.
    let asked = 0;
    let answered = 0;
    const ask = `/ext/${EXT}/api/screens/new-session`;
    const onAsk = (r: Request) => void (new URL(r.url()).pathname === ask && asked++);
    const onAnswer = (r: Request) => void (new URL(r.url()).pathname === ask && answered++);
    page.on("request", onAsk);
    page.on("requestfinished", onAnswer);
    /** New Session opened and closed again within this page (no reload), with the tabs it showed. `expectAsk`: whether
        the sample is asked this time; when it is, the dialog stays open until its answer is in and read. */
    const tabsOnce = async (expectAsk: boolean): Promise<string[]> => {
      const [late, a0, b0] = [lateAsks, asked, answered];
      await page.evaluate(() => (location.hash = "#/"));
      await page.locator('button[aria-label="New Session"]:visible, button:has-text("New Session"):visible').first().click();
      await dialog().waitFor({ timeout: 15_000 });
      // Every extension is asked at once on opening: once the late stub has been, the sample has been too, or never.
      await until("the dialog asked", async () => lateAsks > late);
      if (expectAsk) {
        await until("the sample's answer in", async () => answered > b0);
        // Its body is read and checked in the page's next tasks: a moment there, so a miss is counted before the close.
        await page.evaluate(() => new Promise((r) => setTimeout(r, 100)));
      } else assert.equal(asked, a0, "not asked");
      const names = await tabNames();
      await page.keyboard.press("Escape");
      await dialog().waitFor({ state: "detached", timeout: 5_000 });
      return names;
    };
    try {
      await page.goto("about:blank");
      await page.goto(`${s.base}/#/`);
      await extPage();
      await page.getByRole("button", { name: "Hide in New Session" }).click();
      assert.ok(!(await tabsOnce(false)).includes("Demo Tab"), "hidden: not asked, not shown");
      await extPage();
      await page.getByRole("button", { name: "Show in New Session" }).click();
      assert.ok((await tabsOnce(true)).includes("Demo Tab"), "shown again");

      // Answers that break the rules MUTE_AFTER times in a row: Sova hides it, says so on its page, and asks no more.
      sampleTab({ label: "<b>Bad</b>" });
      for (let i = 0; i < MUTE_AFTER; i++) assert.ok(!(await tabsOnce(true)).includes("Demo Tab"));
      await extPage();
      await page.getByText("Hidden in New Session until you reload: what it sent broke Sova's rules for it.").waitFor({ timeout: 5_000 });
      sampleTab({ label: "Demo Tab" });
      assert.ok(!(await tabsOnce(false)).includes("Demo Tab"), "muted until the page reloads");
      await page.goto("about:blank");
      await page.goto(`${s.base}/#/`);
      assert.ok((await tabsOnce(true)).includes("Demo Tab"), "back after a reload");
    } finally {
      page.off("request", onAsk);
      page.off("requestfinished", onAnswer);
    }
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
    // The rebuilt Extensions screen draws the add flow inline: its folder step is a named group, not a dialog.
    const pick = page.getByRole("group", { name: "Choose the extension's folder" });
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
  });
});
