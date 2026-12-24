// An extension's tab in the session pane end to end in a real browser (§app.extensions/session-tab,
// §app.subagents-pane/tabs, ext-contract-v1.27), against a throwaway server. The extension is a stub made here: a page
// that writes down what Sova tells it, and a program whose answer each test sets. Chrome or Chromium must be installed.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { chromium, type Browser, type Frame, type Page, type Route, type WebSocketRoute } from "playwright-core";
import { builtApp } from "./built-app.test.helper";
import { keyFileName } from "./extension-keys";
import { until } from "./forms-browser.test.helper";
import { chooseBrowserTemp } from "./settings-browser-temp.test.helper";
import { startHermeticServer, type HermeticServer } from "./testing/hermetic-server";
import { discoverTourBrowser } from "./tours/browser";
import { EXTENSION_CONTRACT } from "../shared/extension-contract";

const APP = await builtApp();
const EXT = "pane-notes";
const TITLE = "Notes Demo";
/** Its strip, by the ids the pane gives. */
const TAB = `#session-tab-ext-${EXT}`;
const SOVAS = ["Session", "Timeline", "Agents", "Usage", "Time Spent", "Context", "Spec", "Gallery"];

const temp = chooseBrowserTemp();
const skip = "skip" in temp ? temp.skip : undefined;
let s: HermeticServer;
let browser: Browser | undefined;
let cookie: { name: string; value: string; url: string };
let backend: Server | undefined;
/** What the stub answers, by session id; "hold" keeps the question open. */
let answer: (session: string) => unknown = () => ({ label: "Notes", icon: "file", route: "session" });
const asked: string[] = [];
const held: ServerResponse[] = [];
let one: { id: string; path: string };
let two: { id: string; path: string };
let project: string;

const PAGE = `<!doctype html><meta charset="utf-8"><title>notes</title><body>
<p id="at"></p><textarea id="text"></textarea><div style="height:3000px"></div>
<script>
window.heard = [];
addEventListener("message", (e) => { if (e.source === parent && e.origin === location.origin) heard.push(e.data); });
const show = () => (document.getElementById("at").textContent = location.hash);
addEventListener("hashchange", show); show();
</script>`;

const api = async (method: string, path: string, body?: unknown) => {
  const r = await fetch(`${s.base}${path}`, { method, headers: { cookie: `${cookie.name}=${cookie.value}`, ...(body === undefined ? {} : { "content-type": "application/json" }) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  assert.ok(r.ok, `${method} ${path}: ${r.status} ${text}`);
  return JSON.parse(text);
};

/** The extension's program asking to be read again, with the key Sova gave it. */
const readAgain = async (session?: string) => {
  const key = readFileSync(join(s.agentDir, "sova", "extension-keys", keyFileName(EXT)), "utf8").trim();
  const r = await fetch(`${s.base}/api/extensions/read-again`, { method: "POST", headers: { "x-sova-token": key, "content-type": "application/json" }, body: JSON.stringify({ place: "session-tab", ...(session ? { session } : {}) }) });
  assert.equal(r.status, 200, await r.text());
};

/** A session file of one exchange, so the list has it. */
function writeSession(agentDir: string, cwd: string, n: number): { id: string; path: string } {
  const id = `0000000${n}-0000-4000-8000-000000000000`;
  const dir = join(agentDir, "sessions", `--${cwd.replace(/^\//, "").replaceAll("/", "-")}--`);
  mkdirSync(dir, { recursive: true });
  const at = new Date(Date.now() - n * 60_000).toISOString();
  const path = join(dir, `${at.replace(/[:.]/g, "-")}_${id}.jsonl`);
  const rows = [
    { type: "session", version: 3, id, timestamp: at, cwd },
    { type: "message", id: `u${n}`, parentId: null, timestamp: at, message: { role: "user", content: [{ type: "text", text: `Question ${n}` }], timestamp: Date.parse(at) } },
    { type: "message", id: `a${n}`, parentId: `u${n}`, timestamp: at, message: { role: "assistant", content: [{ type: "text", text: `Answer ${n}` }], provider: "mock", model: "m1", api: "openai-completions", usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } }, stopReason: "stop", timestamp: Date.parse(at) } },
  ];
  writeFileSync(path, rows.map((r) => JSON.stringify(r)).join("\n") + "\n");
  return { id, path };
}

before(async () => {
  if (skip) return;
  const keptTmpdir = process.env.TMPDIR;
  process.env.TMPDIR = (temp as { dir: string }).dir;
  backend = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://x");
    const say = (body: unknown) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    if (url.pathname !== "/api/screens/session-tab") return say({ ok: true });
    const session = url.searchParams.get("session") ?? "";
    asked.push(session);
    const a = answer(session);
    if (a === "hold") return void held.push(res);
    say(a);
  });
  await new Promise<void>((r) => backend!.listen(0, "127.0.0.1", r));
  const port = (backend.address() as AddressInfo).port;
  s = await startHermeticServer({
    env: { SOVA_DIST: APP, SOVA_PROJECT_NO_SYSTEMD: "1" },
    prepare: ({ agentDir, scratch, work }) => {
      const folder = join(scratch, "ext", EXT);
      mkdirSync(join(folder, "page"), { recursive: true });
      writeFileSync(join(folder, "page", "index.html"), PAGE);
      mkdirSync(join(agentDir, "sova"), { recursive: true });
      const entry = { id: EXT, title: TITLE, icon: "file", folder, dist: join(folder, "page"), api: `http://127.0.0.1:${port}`, screens: ["session-tab"] };
      writeFileSync(join(agentDir, "sova", "extensions.json"), JSON.stringify({ version: 1, extensions: [entry] }));
      project = join(work, "shop");
      mkdirSync(join(project, "deep"), { recursive: true });
      one = writeSession(agentDir, join(project, "deep"), 1);
      two = writeSession(agentDir, work, 2);
      // Sova's own, so it can be archived.
      writeFileSync(join(agentDir, "sova", "web-sessions.json"), JSON.stringify([two.id]));
    },
  });
  const { authCookieName } = await import("./auth");
  cookie = { name: authCookieName(s.agentDir), value: s.token, url: s.base };
  await api("POST", "/api/projects", { root: project });
  browser = await chromium.launch({ executablePath: discoverTourBrowser(), headless: true, env: { ...process.env } });
  if (keptTmpdir === undefined) delete process.env.TMPDIR;
  else process.env.TMPDIR = keptTmpdir;
}, { timeout: 240_000 });

after(async () => {
  await browser?.close();
  await s?.stop();
  for (const r of held) r.end();
  backend?.close();
  if ("cleanup" in temp) temp.cleanup();
});

const strip = (p: Page) => p.locator('#session-pane [role="tab"]');
const names = async (p: Page) => (await strip(p).allInnerTexts()).map((t) => t.trim());
const selected = async (p: Page) => ((await p.locator('#session-pane [role="tab"][aria-selected="true"]').innerText()) ?? "").trim();
const frameEl = (p: Page) => p.locator("#session-pane iframe");
const frameOf = async (p: Page): Promise<Frame> => {
  let f: Frame | null = null;
  await until("the tab's page loaded", async () => {
    f = (await (await frameEl(p).elementHandle({ timeout: 1000 }))?.contentFrame()) ?? null;
    return !!f && (await f.evaluate(() => (window as unknown as { heard: unknown[] }).heard.length > 0));
  });
  return f!;
};
const heard = (f: Frame) => f.evaluate(() => (window as unknown as { heard: Record<string, unknown>[] }).heard);
const open = async (p: Page) => {
  await p.locator(".session-details-open:visible, #session-details-open:visible").first().click();
  await p.locator("#session-pane .session-tabs").waitFor();
};
/** Opened on the tab it last showed: the toggle key. The head's button always opens Session. */
const reopen = async (p: Page) => {
  const mac = await p.evaluate(() => /mac/i.test(navigator.platform));
  await p.keyboard.press(mac ? "Alt+KeyD" : "Alt+Shift+KeyD");
  await p.locator("#session-pane .session-tabs").waitFor();
};
const close = async (p: Page) => {
  await p.getByRole("button", { name: "Close session detail" }).click();
  await p.locator("#session-pane").waitFor({ state: "detached" });
};

async function chat(at: { path: string }, width = 1440): Promise<Page> {
  const phone = width < 768;
  const ctx = await browser!.newContext({ viewport: { width, height: phone ? 844 : 900 }, hasTouch: phone, isMobile: phone, reducedMotion: "reduce", serviceWorkers: "block" });
  await ctx.addCookies([cookie]);
  const p = await ctx.newPage();
  p.setDefaultTimeout(15_000);
  await p.goto(`${s.base}/#/s/${encodeURIComponent(at.path)}`);
  await p.locator(".entry").first().waitFor({ timeout: 25_000 });
  return p;
}
const done = (p: Page) => p.context().close();
const reset = () => {
  answer = () => ({ label: "Notes", icon: "file", route: "session" });
};

describe("an extension's tab in the session pane", { timeout: 300_000, skip }, () => {
  test("it stands last, named as the extension's, opens its own page, hears which session it is beside, and keeps what it showed", async () => {
    reset();
    const p = await chat(one);
    await open(p);
    await p.locator(TAB).waitFor();
    assert.deepEqual(await names(p), [...SOVAS, "Notes"]);
    assert.equal(await selected(p), "Session", "never the tab a pane opens on by itself");
    assert.equal(asked.at(-1), one.id);
    assert.equal(await p.locator(TAB).getAttribute("title"), `Notes · From ${TITLE}`);
    assert.equal(await p.getByRole("tab", { name: `Notes · From ${TITLE}` }).count(), 1);
    assert.equal(await frameEl(p).count(), 0, "its page loads only once chosen");

    // Reached with the arrow keys as any other.
    await p.locator("#session-tab-gallery").focus();
    await p.keyboard.press("ArrowRight");
    await p.keyboard.press("Enter");
    await until("the tab chosen", async () => (await selected(p)) === "Notes");
    const f = await frameOf(p);
    assert.equal(new URL(f.url()).pathname, `/ext/${EXT}/`);
    assert.equal(await f.locator("#at").textContent(), "#/session");
    await until("told its project", async () => (await heard(f)).at(-1)?.project === project);
    const told = await heard(f);
    assert.deepEqual(told.at(-1), { type: "sova:session-tab-context", contract: EXTENSION_CONTRACT, extension: EXT, session: one.id, folder: join(project, "deep"), project });
    assert.equal(await frameEl(p).getAttribute("sandbox"), null);

    // It fills the panel, and another tab and back finds it as it was.
    const [panel, box] = [await p.locator("#session-tabpanel").boundingBox(), await frameEl(p).boundingBox()];
    assert.deepEqual(box, panel);
    await f.locator("#text").fill("half a thought");
    await p.locator("#session-tab-usage").click();
    assert.equal(await frameEl(p).isVisible(), false);
    await p.locator(TAB).click();
    assert.equal(await f.locator("#text").inputValue(), "half a thought", "the frame wasn't loaded again");
    assert.equal((await heard(f)).length, told.length);

    // It has nothing to ask of Sova here: what Sova takes from the extension's page elsewhere does nothing.
    const before = p.url();
    await f.evaluate((path) => {
      for (const m of [{ type: "sova:maximize" }, { type: "sova:route", hash: "#/x" }, { type: "sova:open-new-session", tab: true }, { type: "sova:open-session", session: { path } }, { type: "sova:start-session", cwd: "/" }]) parent.postMessage(m, location.origin);
    }, two.path);
    await p.evaluate(() => new Promise((r) => setTimeout(r, 300)));
    assert.equal(p.url(), before);
    assert.equal(await p.locator("[data-ext-maximized]").count(), 0);
    assert.equal(await p.locator('[role="dialog"]').count(), 0);
    assert.equal((await heard(f)).length, told.length, "nothing is answered either");
    await done(p);
  });

  test("a pane left on it opens on it again; the shortcuts stay with Sova's eight; another session has its own answer", async () => {
    answer = (id) => (id === one.id ? { label: "Usage" } : {});
    const p = await chat(one);
    await open(p);
    // Even one that calls itself Usage: Alt+4 (Alt+Shift+4 off a Mac) is Sova's.
    await p.locator(TAB).click();
    await frameOf(p);
    await close(p);
    await reopen(p);
    await until("on its tab again", async () => (await p.locator(TAB).getAttribute("aria-selected")) === "true");
    await frameOf(p);
    const title = (await p.locator("#session-tab-usage").getAttribute("title")) ?? "";
    assert.match(title, /^Usage \(.*4\)$/);
    await p.locator(TAB).focus();
    await p.keyboard.press(/⇧|Shift/.test(title) ? "Alt+Shift+Digit4" : "Alt+Digit4");
    await until("Sova's own Usage", async () => (await p.locator("#session-tab-usage").getAttribute("aria-selected")) === "true");

    await p.goto(`${s.base}/#/s/${encodeURIComponent(two.path)}`);
    await p.getByText("Answer 2").first().waitFor();
    await open(p);
    await until("asked about this one", async () => asked.at(-1) === two.id);
    assert.deepEqual(await names(p), SOVAS);
    await done(p);
  });

  test("an answer that never comes holds nothing up; a kept tab with no tab this time opens as if none were kept", async () => {
    reset();
    const p = await chat(one);
    await open(p);
    await p.locator(TAB).click();
    await frameOf(p);
    await close(p);
    answer = () => "hold";
    const n = asked.length;
    await reopen(p);
    await until("asked", async () => asked.length > n);
    assert.deepEqual(await names(p), SOVAS);
    assert.equal(await selected(p), "Session");
    await p.locator("#session-tab-context").click();
    assert.equal(await selected(p), "Context", "Sova's tabs work meanwhile");
    await close(p);
    // Asked again with an answer: still on Context, where the person went.
    reset();
    await reopen(p);
    await p.locator(TAB).waitFor();
    assert.equal(await selected(p), "Context");
    await close(p);

    reset();
    await open(p);
    await p.locator(TAB).click();
    await close(p);
    answer = () => ({});
    const m = asked.length;
    await reopen(p);
    await until("asked", async () => asked.length > m);
    assert.equal(await selected(p), "Session");
    assert.deepEqual(await names(p), SOVAS);
    await done(p);
  });

  test("a project list that doesn't answer holds nothing back: the page is told at once, and again once the project is known", async () => {
    reset();
    const p = await chat(one);
    let release: Route[] | null = [];
    await p.route((u) => u.pathname === "/api/projects", (route) => (release ? void release.push(route) : route.continue()));
    await open(p);
    await p.locator(TAB).click();
    const f = await frameOf(p);
    const folder = join(project, "deep");
    const places = async () => (await heard(f)).map((m) => [m.folder, m.project]);
    assert.deepEqual(await places(), [[folder, null]]);
    const waiting = release;
    release = null;
    for (const r of waiting) await r.continue();
    await until("told again", async () => (await heard(f)).length > 1);
    assert.deepEqual(await places(), [[folder, null], [folder, project]]);
    await done(p);
  });

  test("the extension asks to be read again: an open pane shows the new answer, one lost while the page was cut off too; focus on a tab that goes moves to the one showing", async () => {
    reset();
    const p = await chat(one);
    // The page's feed, so a frame can be lost and the socket dropped as a cut connection does.
    const feeds: WebSocketRoute[] = [];
    let lost: number | null = null;
    await p.routeWebSocket(/feed=sessions/, (ws) => {
      feeds.push(ws);
      ws.connectToServer().onMessage((m) => {
        if (lost !== null && String(m).includes("extension_read_again")) lost++;
        else ws.send(m);
      });
    });
    await p.reload();
    await p.locator(".entry").first().waitFor({ timeout: 25_000 });
    await open(p);
    await p.locator(TAB).waitFor();
    await until("the feed open", async () => feeds.length === 1);

    answer = () => ({ label: "Notes 2" });
    const n = asked.length;
    await readAgain(two.id);
    await readAgain(one.id);
    await until("the new label", async () => (await names(p)).at(-1) === "Notes 2");
    assert.deepEqual(asked.slice(n), [one.id], "asked once, about the session it named and this pane shows");

    lost = 0;
    answer = () => ({ label: "Notes 3" });
    await readAgain();
    await until("the frame lost", async () => lost === 1);
    assert.equal((await names(p)).at(-1), "Notes 2");
    lost = null;
    await feeds[0]!.close();
    await until("the new label once connected again", async () => (await names(p)).at(-1) === "Notes 3");
    assert.equal(feeds.length, 2);

    // Session showing, focus on the extension's tab, and the tab goes: focus stays in the pane, so Escape still closes it.
    await p.locator("#session-tab-session").click();
    await p.locator(TAB).focus();
    answer = () => ({});
    await readAgain(one.id);
    await until("its tab gone", async () => (await p.locator(TAB).count()) === 0);
    await until("focus on the tab showing", async () => (await p.evaluate(() => document.activeElement?.id)) === "session-tab-session");
    await p.keyboard.press("Escape");
    await p.locator("#session-pane").waitFor({ state: "detached" });
    await done(p);
  });

  test("turned off while its tab shows: the pane goes to Session, focus with it; on again, the tab is back at the end and takes nobody to it", async () => {
    reset();
    const p = await chat(one);
    await open(p);
    await p.locator(TAB).click();
    const f = await frameOf(p);
    await f.locator("#text").focus();
    await api("POST", `/api/extensions/${EXT}/off`, {});
    try {
      await until("its tab gone", async () => (await p.locator(TAB).count()) === 0, 25_000);
      assert.equal(await selected(p), "Session");
      assert.equal(await frameEl(p).count(), 0);
      assert.equal(await p.evaluate(() => document.activeElement?.id), "session-tab-session");
    } finally {
      await api("POST", `/api/extensions/${EXT}/on`, {});
    }
    await until("its tab back", async () => (await p.locator(TAB).count()) === 1, 40_000);
    assert.equal(await selected(p), "Session");
    await done(p);
  });

  test("Hide in Session Pane takes it out of a pane open in another window at once; Show brings it back", async () => {
    reset();
    const p = await chat(one);
    await open(p);
    await p.locator(TAB).click();
    await frameOf(p);
    const other = await p.context().newPage();
    await other.goto(`${s.base}/#/ext/${EXT}`);
    await other.getByRole("button", { name: "Hide in Session Pane" }).click();
    await until("gone here", async () => (await p.locator(TAB).count()) === 0, 5_000);
    assert.equal(await selected(p), "Session");
    const n = asked.length;
    await close(p);
    await open(p);
    assert.equal(asked.length, n, "hidden, it isn't asked");
    await other.getByRole("button", { name: "Show in Session Pane" }).click();
    await p.locator(TAB).waitFor({ timeout: 5_000 });
    await done(p);
  });

  test("a phone: the whole screen, the tab scrolled into view; an archived session has it too", async () => {
    reset();
    const row = await api("POST", "/api/sessions/archive", { path: two.path, archived: true });
    assert.equal(row.archived, true);
    const p = await chat(two, 390);
    await open(p);
    await p.locator(TAB).click();
    const f = await frameOf(p);
    assert.equal((await heard(f))[0]?.session, two.id);
    assert.equal((await heard(f))[0]?.project, null, "its folder is in no project");
    const [pane, box, tab] = [(await p.locator("#session-pane").boundingBox())!, (await frameEl(p).boundingBox())!, (await p.locator(TAB).boundingBox())!];
    assert.deepEqual([pane.x, pane.y, pane.width, pane.height], [0, 0, 390, 844]);
    assert.deepEqual([box.x, box.width, Math.round(box.y + box.height)], [0, 390, 844]);
    assert.ok(tab.x >= 0 && tab.x + tab.width <= 390.5, `in view: ${JSON.stringify(tab)}`);
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), 390);
    await done(p);
  });
});
