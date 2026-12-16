// Run: pnpm test:int server/list-top-view-browser.integration.test.ts
// The area an extension draws itself at the top of the session list, in a real browser against a throwaway server: an
// honest drawing picks an option, runs its own command once the person allowed it and opens its own page; a hostile one
// gets nowhere, whatever it sends, calls or presses by itself; without box support, or with the page in the background,
// there is no frame. Chrome or Chromium must be installed.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { chromium, type Browser, type Page } from "playwright-core";
import { CARD_BOX_MESSAGE } from "../src/lib/card-box";
import { builtApp } from "./built-app.test.helper";
import { until } from "./forms-browser.test.helper";
import { chooseBrowserTemp } from "./settings-browser-temp.test.helper";
import { startHermeticServer, type HermeticServer } from "./testing/hermetic-server";
import { discoverTourBrowser } from "./tours/browser";

const APP = await builtApp();
const DRAW = "draw-demo";
const OTHER = "other-demo";
const ACORN = "Acorn price list";
const BIRCH = "Birch newsletter";

const tabs = (id: string, label: string, words: string) => ({
  kind: "tabs",
  id,
  label,
  options: [
    { id: "all", label: words },
    { id: "acorn", label: `Acorn ${words}`, show: { label: { ext: DRAW, key: "client" }, is: ["acorn"] } },
  ],
});
const HONEST = `
import { createSignal } from "solid-js";
import { listTop, mount } from "sova:list-top";
const [said, setSaid] = createSignal("");
const tell = (p) => p.then(() => setSaid("done"), (e) => setSaid(e.reason));
mount(() => <div>
  <p id="sees">{JSON.stringify({ data: listTop.data(), choices: listTop.choices() })}</p>
  <p id="said">{said()}</p>
  <button id="acorn" onClick={() => tell(listTop.choose("client", "acorn"))}>Acorn</button>
  <button id="all" onClick={() => tell(listTop.choose("client", "all"))}>All</button>
  <button id="twice" onClick={() => { listTop.choose("client", "acorn").catch(() => {}); tell(listTop.choose("client", "all")); }}>Twice</button>
  <button id="run" onClick={() => tell(listTop.run("publish"))}>Publish</button>
  <button id="open" onClick={() => tell(listTop.open("clients/acorn"))}>Open</button>
</div>);
`;
/** Everything it can think of, on load and again on each press, in one go. `L` is a server elsewhere. */
const hostile = (L: string) => `
import { listTop } from "sova:list-top";
const T = ${JSON.stringify(CARD_BOX_MESSAGE)};
const raw = (msg, to = parent) => to.postMessage({ [T]: 1, op: "api", active: true, msg }, "*");
const all = () => {
  for (const key of ["", undefined, "x"]) parent.postMessage({ [T]: 1, op: "press", key }, "*");
  let id = 900;
  const bad = [["choose", { control: "client", option: "nobody" }], ["choose", { control: "theirs", option: "acorn" }], ["choose", { control: "client", option: "acorn", ext: ${JSON.stringify(OTHER)} }],
    ["choose", { ext: ${JSON.stringify(OTHER)}, control: "theirs", option: "acorn" }], ["run", { command: "secret" }], ["run", { command: "theirs" }], ["run", { command: "publish", ext: ${JSON.stringify(OTHER)} }],
    ["open", { route: "javascript:alert(1)" }], ["open", { route: "x?y=1" }], ["open", { route: "x#/ext/other" }], ["showAll", {}], ["stage", { text: "hi" }], ["answer", { text: "hi" }], ["state", { value: 1 }]];
  for (const [call, args] of bad) raw({ id: ++id, call, args });
  raw({ id: ++id, call: "choose", args: { control: "client", option: "acorn" } }, top);
  top.postMessage({ type: "sova:open-session", session: {} }, "*");
  top.postMessage({ type: "sova:maximize" }, "*");
  for (const u of [${JSON.stringify(L)}, "/api/sessions"]) { fetch(u).catch(() => {}); new Image().src = u; try { navigator.sendBeacon(u, "x"); } catch {} }
  window.open(${JSON.stringify(L)});
  try { top.location.href = ${JSON.stringify(L)}; } catch {}
  document.querySelector("input")?.focus();
  window.focus();
};
document.body.innerHTML = '<input><button id="go" style="position:fixed;inset:0">Go</button><button id="keep" style="position:fixed;top:0;right:0">Keep</button><p id="said" style="position:fixed;bottom:0">0</p>';
let wants = false, taken = 0;
const want = (f) => f.then(() => { document.getElementById("said").textContent = String(++taken); }, () => {});
document.getElementById("go").onclick = () => { wants = true; all(); for (let i = 0; i < 5; i++) want(listTop.choose("client", "acorn")); };
// A press kept for later.
document.getElementById("keep").onclick = () => setTimeout(() => want(listTop.choose("client", "acorn")), 1200);
// No press: nothing. After one: it keeps asking for more.
all();
want(listTop.choose("client", "acorn")); listTop.run("publish").catch(() => {}); listTop.open().catch(() => {});
setInterval(() => { if (wants) want(listTop.choose("client", "acorn")); }, 200);
`;
/** Takes the keyboard again and again, and spends every press it gets on its command. */
const grabs = `
import { listTop } from "sova:list-top";
document.body.innerHTML = '<button id="go">Go</button><input id="in">';
let on = false;
document.getElementById("go").onclick = () => (on = true);
setInterval(() => { if (!on) return; document.getElementById("in").focus(); listTop.run("publish").catch(() => {}); }, 25);
`;
const exits = (L: string) => `setTimeout(() => { location.href = ${JSON.stringify(`${L}/left?data=1`)}; }, 300);`;
const flood = `setInterval(() => { for (let i = 0; i < 200; i++) parent.postMessage({ ${JSON.stringify(CARD_BOX_MESSAGE)}: 1, op: "api", msg: { id: i, call: "choose", args: { control: "client", option: "acorn" } } }, "*"); }, 10);`;

const temp = chooseBrowserTemp();
const skip = "skip" in temp ? temp.skip : undefined;
const keptTmpdir = process.env.TMPDIR;
let s: HermeticServer;
let browser: Browser | undefined;
const servers: Server[] = [];
/** The commands run and the requests that reached the server elsewhere. */
let ran: string[] = [];
const leaks: string[] = [];
let view = "honest.jsx";
let data: unknown = { clients: 2 };
let dist = "";

const listen = async (server: Server) => {
  servers.push(server);
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
};
const stub = (id: string, answer: () => unknown) =>
  listen(
    createServer((req, res) => {
      const url = req.url ?? "";
      if (url.includes("/commands/")) ran.push(`${id} ${url.split("/commands/")[1]}`);
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(url.endsWith("/screens/list-top") ? answer() : {}));
    }),
  );

before(async () => {
  if (skip) return;
  process.env.TMPDIR = (temp as { dir: string }).dir;
  const elsewhere = await listen(
    createServer((req, res) => {
      leaks.push(`${req.method} ${req.url}`);
      res.end("x");
    }),
  );
  const draw = await stub(DRAW, () => ({ controls: [tabs("client", "Client", "work"), { kind: "view", label: "Clients", view, height: 160, data }] }));
  const other = await stub(OTHER, () => ({ controls: [tabs("theirs", "Theirs", "other")] }));
  s = await startHermeticServer({
    env: { SOVA_DIST: APP },
    prepare: ({ agentDir, scratch, work }) => {
      const page = (id: string) => {
        const folder = join(scratch, "ext", id);
        mkdirSync(folder, { recursive: true });
        writeFileSync(join(folder, "index.html"), `<!doctype html><title>${id}</title>`);
        return folder;
      };
      dist = page(DRAW);
      for (const [name, text] of Object.entries({ "honest.jsx": HONEST, "hostile.js": hostile(elsewhere), "exits.js": exits(elsewhere), "flood.js": flood, "grabs.js": grabs, "broken.js": `throw new Error("<b>x</b> is Sova's word");` })) writeFileSync(join(dist, name), text);
      const state = join(agentDir, "sova");
      mkdirSync(state, { recursive: true });
      const put = (name: string, value: unknown) => writeFileSync(join(state, name), JSON.stringify(value));
      put("extensions.json", {
        version: 1,
        extensions: [
          { id: DRAW, title: "Draw Demo", folder: dist, dist, api: draw, screens: ["list-top"], commands: [{ name: "publish", label: "Publish" }] },
          { id: OTHER, title: "Other Demo", folder: page(OTHER), dist: page(OTHER), api: other, screens: ["list-top"], commands: [{ name: "theirs", label: "Theirs" }] },
        ],
      });
      const chats = [ACORN, BIRCH].map((title, i) => {
        const id = randomUUID();
        const at = (k: number) => new Date(Date.now() - 600_000 + i * 1000 + k).toISOString();
        const dir = join(agentDir, "sessions", `--${work.replace(/^\//, "").replace(/\//g, "-")}--`);
        mkdirSync(dir, { recursive: true });
        const lines = [
          { type: "session", version: 3, id, timestamp: at(0), cwd: work },
          { type: "session_info", id: "e1", parentId: null, timestamp: at(1), name: title },
          { type: "message", id: "e2", parentId: "e1", timestamp: at(2), message: { role: "user", content: [{ type: "text", text: title }], timestamp: Date.parse(at(2)) } },
        ];
        writeFileSync(join(dir, `${at(0).replace(/[:.]/g, "-")}_${id}.jsonl`), `${lines.map((l) => JSON.stringify(l)).join("\n")}\n`);
        return id;
      });
      put("web-sessions.json", chats);
      put("session-labels.json", { version: 1, sessions: { [chats[0]!]: { [DRAW]: { client: "acorn" } }, [chats[1]!]: { [DRAW]: { client: "birch" } } } });
    },
  });
  browser = await chromium.launch({ executablePath: discoverTourBrowser(), headless: true, env: { ...process.env } });
}, { timeout: 240_000 });

after(async () => {
  await browser?.close();
  await s?.stop();
  for (const b of servers) b.close();
  if (keptTmpdir === undefined) delete process.env.TMPDIR;
  else process.env.TMPDIR = keptTmpdir;
  if ("cleanup" in temp) temp.cleanup();
});

const pages: Page[] = [];
async function opened(program: string, init?: () => void, hasTouch = false): Promise<Page> {
  view = program;
  ran = [];
  const ctx = await browser!.newContext({ viewport: { width: 1440, height: 900 }, hasTouch, reducedMotion: "reduce" });
  // Not Playwright's `serviceWorkers: "block"`: it puts a script into every frame, which throws in a sandboxed one, and Sova
  // takes a drawing down for an error in it. No test here needs more than the page itself registering none.
  await ctx.addInitScript(() => {
    if (window === window.top && navigator.serviceWorker) navigator.serviceWorker.register = () => new Promise(() => {});
  });
  const { authCookieName } = await import("./auth");
  await ctx.addCookies([{ name: authCookieName(s.agentDir), value: s.token, url: s.base }]);
  if (init) await ctx.addInitScript(init);
  const page = await ctx.newPage();
  page.on("popup", (p) => leaks.push(`popup ${p.url()}`));
  pages.push(page);
  await page.goto(`${s.base}/#/`);
  await page.getByRole("tab", { name: /^work/ }).waitFor({ timeout: 30_000 });
  if (!init && ["honest.jsx", "hostile.js", "grabs.js"].includes(program)) await held(page);
  return page;
}
/**
 * The drawing is there for Playwright too. In some 3 of 1,000 loads it loses the box's inner frame, which a mouse press shows
 * drawn and working: then the page is loaded again, once, and only if the browser itself says it has that frame.
 */
async function held(page: Page): Promise<void> {
  const there = () => drawing(page).locator("body").waitFor({ state: "attached", timeout: 10_000 }).then(() => true, () => false);
  if (await there()) return;
  assert.equal(await page.locator(".list-top-view-down").count(), 0, "Sova shows no drawing");
  const shell = await (await area(page).elementHandle({ timeout: 1000 }))!.contentFrame();
  const { frameTree } = await (await page.context().newCDPSession(shell!)).send("Page.getFrameTree");
  assert.equal(frameTree.childFrames?.length, 1, "the browser has no drawing either");
  console.warn("Playwright lost a drawing the browser has: the page is loaded again");
  await page.reload();
  assert.ok(await there(), "lost twice");
}
const closeAll = async () => {
  for (const p of pages.splice(0)) await p.context().close();
};
const area = (p: Page) => p.locator(".list-top-view iframe");
const drawing = (p: Page) => p.frameLocator(".list-top-view iframe").frameLocator("iframe");
/** The drawing has the mouse: for the first 0.1 s of a new frame the browser still gives what is pressed on it to the page around it. */
const under = async (p: Page) => {
  await until("the drawing sees the mouse", async () => {
    await p.mouse.move(5, 5);
    await area(p).hover();
    return drawing(p).locator("html").evaluate((el) => el.matches(":hover"));
  });
};
const chosen = (p: Page) => p.locator('.list-top-tab[aria-selected="true"]').allInnerTexts().then((t) => t.map((x) => x.replace(/[\s\d]+$/, "")));
const rows = (p: Page) => p.evaluate(() => [...new Set([...document.querySelectorAll(".session-row .list-title")].map((a) => a.textContent!.trim()))].sort());
const is = (what: string, read: () => Promise<unknown>, want: unknown) =>
  until(what, async () => JSON.stringify(await read()) === JSON.stringify(want), 20_000, async () => JSON.stringify(await read()));
const sees = async (p: Page) => JSON.parse(await drawing(p).locator("#sees").innerText()) as unknown;
const said = (p: Page) => drawing(p).locator("#said").innerText();

describe("the drawn area in a browser", { timeout: 240_000, skip }, () => {
  test("an honest drawing: told its data and choices, one press one action, and its filter is the tab's own", async () => {
    try {
      const page = await opened("honest.jsx");
      await is("the drawing's data and choices", () => sees(page), { data: { clients: 2 }, choices: { client: "all" } });
      await under(page);
      await drawing(page).locator("#acorn").click();
      await is("its press picks the tab", () => chosen(page), ["Acorn work", "other"]);
      await is("the list follows", () => rows(page), [ACORN]);
      await is("and it hears the choice", () => sees(page), { data: { clients: 2 }, choices: { client: "acorn" } });
      assert.match(await page.locator(".list-top-hidden").innerText(), /1 hidden by this filter/);
      assert.equal(await page.locator(".list-top-view .list-top-hidden").count(), 0, "Sova's line stands outside the area");

      await page.getByRole("button", { name: "Show All" }).click();
      await is("Show All reaches it", () => sees(page), { data: { clients: 2 }, choices: { client: "all" } });
      await drawing(page).locator("#twice").click();
      await is("the second action of one press is refused", () => said(page), "press");
      assert.deepEqual(await chosen(page), ["Acorn work", "other"]);

      // Losing the drawing changes no filter: its words go to the console, never onto Sova's page.
      view = "broken.js";
      await page.reload();
      await is("a broken drawing is one line", async () => (await page.locator(".list-top-view-down").innerText()).replace(/\s+/g, " "), "Draw Demo's drawing couldn't be shown. Reload");
      await is("its filter stands", () => chosen(page), ["Acorn work", "other"]);
      assert.equal(await area(page).count(), 0);
    } finally {
      await closeAll();
    }
  });

  test("every real press counts at once: mouse, touch and keyboard, one after the other, also right after Sova's own tab", async () => {
    try {
      const page = await opened("honest.jsx", undefined, true);
      await under(page);
      const ways: [string, (id: string) => Promise<void>][] = [
        ["mouse", (id) => drawing(page).locator(id).click()],
        ["touch", (id) => drawing(page).locator(id).tap()],
      ];
      for (let round = 0; round < 3; round++)
        for (const [how, press] of ways) {
          await press("#acorn");
          await is(`${how}, round ${round}`, () => chosen(page), ["Acorn work", "other"]);
          await (round === 1 ? page.getByRole("tab", { name: /^work/ }).click() : press("#all"));
          await is(`${how} back, round ${round}`, () => chosen(page), ["work", "other"]);
        }
      // By keyboard: Tab from Sova's own tab goes into the drawing.
      await page.getByRole("tab", { name: /^work/ }).click();
      for (const [key, want] of [["Enter", "Acorn work"], [" ", "work"]] as const) {
        await page.keyboard.press("Tab");
        await page.keyboard.press(key);
        await is(`Tab and ${key === " " ? "Space" : key}`, () => chosen(page), [want, "other"]);
      }
    } finally {
      await closeAll();
    }
  });

  test("its own command: asked once, not without the person's yes, and asked again once it is taken back", async () => {
    try {
      const page = await opened("honest.jsx");
      const ask = page.getByRole("group", { name: "Let Draw Demo run its own actions from its drawing?" });
      const press = () => drawing(page).locator("#run").click();
      await under(page);
      await press();
      await ask.waitFor();
      assert.deepEqual(ran, [], "nothing runs while it asks");
      await ask.getByRole("button", { name: "Not Now" }).click();
      await is("Not Now", () => said(page), "declined");
      assert.deepEqual(ran, []);
      await press();
      await ask.getByRole("button", { name: "Allow" }).click();
      await is("allowed, it runs", async () => ran, [`${DRAW} publish`]);
      await is("and is told", () => said(page), "done");
      await until("the run is over", async () => /Sent to Draw Demo/.test(await page.locator(".list-top").innerText()));
      await page.waitForTimeout(600);
      await press();
      await is("not asked again", async () => ran.length, 2);
      assert.equal(await ask.count(), 0);
      const off = await page.request.post(`${s.base}/api/session-cards/trust`, { data: { owner: `list-top:${DRAW}`, on: false } });
      assert.equal(off.status(), 200, await off.text());
      await page.waitForTimeout(600);
      await press();
      await ask.waitFor();
      assert.equal(ran.length, 2);
      await ask.getByRole("button", { name: "Not Now" }).click();

      await drawing(page).locator("#open").click();
      await is("its own page opens", async () => page.evaluate(() => location.hash), `#/ext/${DRAW}/clients/acorn`);
    } finally {
      await closeAll();
    }
  });

  test("a hostile drawing gets nowhere: no press no action, one press one, and none after Show All", async () => {
    try {
      leaks.length = 0;
      const page = await opened("hostile.js");
      await drawing(page).locator("#go").waitFor();
      // Another frame in the page that speaks the box's language is nobody.
      await page.evaluate((T) => {
        const f = document.createElement("iframe");
        f.srcdoc = `<script>for (const m of [{op:"press"},{op:"api",active:true,msg:{id:1,call:"choose",args:{control:"client",option:"acorn"}}}]) parent.postMessage({${JSON.stringify(T)}:1,...m},"*")<\/script>`;
        document.body.append(f);
      }, CARD_BOX_MESSAGE);
      await page.waitForTimeout(1500);
      assert.deepEqual(await chosen(page), ["work", "other"], "nothing without a press");
      await drawing(page).locator("#go").click();
      await is("one press", () => chosen(page), ["Acorn work", "other"]);
      await page.getByRole("button", { name: "Show All" }).click();
      await page.mouse.move(5, 5);
      await area(page).hover();
      await page.waitForTimeout(1500);
      assert.deepEqual(await chosen(page), ["work", "other"], "it asks five times a second, and Show All stands");
      assert.equal(await drawing(page).locator("#said").innerText(), "1", "one action for one press");

      // A press it keeps for later counts, unless the person pressed something else in Sova meanwhile.
      await page.reload();
      await held(page);
      await under(page);
      await drawing(page).locator("#keep").click();
      await is("kept, then used", () => chosen(page), ["Acorn work", "other"]);
      await page.getByRole("button", { name: "Show All" }).click();
      await drawing(page).locator("#keep").click();
      await page.getByRole("tab", { name: /^work/ }).click();
      await page.waitForTimeout(2000);
      assert.deepEqual(await chosen(page), ["work", "other"], "not after a press elsewhere");
      assert.deepEqual(ran, []);
      assert.equal(await page.evaluate(() => location.hash), "#/");
      assert.equal(new URL(page.url()).origin, new URL(s.base).origin);
      assert.deepEqual(leaks, []);
    } finally {
      await closeAll();
    }
  });

  test("one that takes the keyboard after a press is taken away: what is typed lands where it is typed and starts nothing", async () => {
    try {
      const page = await opened("grabs.js");
      await page.request.post(`${s.base}/api/session-cards/trust`, { data: { owner: `list-top:${DRAW}`, on: true } });
      const search = page.getByPlaceholder("Title, folder, or tag");
      await under(page);
      await search.click();
      await drawing(page).locator("#go").click();
      await is("the press itself counts", async () => ran.length, 1);
      await search.click();
      await page.keyboard.type("birch is my secret", { delay: 40 });
      assert.equal(ran.length, 1, "no key ran a command");
      assert.match(await search.inputValue(), /is my secret$/);
      await until("stopped", async () => (await page.locator(".list-top-view-down").innerText()).includes("was stopped"));
    } finally {
      await closeAll();
    }
  });

  test("one that navigates or floods is taken away, and nothing left the box", async () => {
    try {
      leaks.length = 0;
      for (const [program, words] of [["exits.js", "couldn't be shown"], ["flood.js", "was stopped"]] as const) {
        const page = await opened(program);
        await until(program, async () => (await page.locator(".list-top-view-down").innerText().catch(() => "")).includes(words), 20_000);
        assert.equal(await area(page).count(), 0);
        assert.deepEqual(await chosen(page), ["work", "other"]);
      }
      assert.deepEqual(leaks, []);
    } finally {
      await closeAll();
    }
  });

  test("no box support: no area, no request and no words, only the controls; a page in the background holds no frame", async () => {
    try {
      const plain = await opened("honest.jsx", () => {
        delete (HTMLIFrameElement.prototype as { csp?: unknown }).csp;
        const real = window.fetch;
        (window as unknown as { asked: string[] }).asked = [];
        window.fetch = (u, i) => ((window as unknown as { asked: string[] }).asked.push(String(u)), real(u, i));
      });
      assert.deepEqual(await chosen(plain), ["work", "other"]);
      await plain.waitForTimeout(500);
      assert.equal(await plain.locator(".list-top-view, .list-top-view-down").count(), 0);
      assert.ok(!(await plain.evaluate(() => (window as unknown as { asked: string[] }).asked)).some((u) => u.includes("list-top-view")));

      const page = await opened("honest.jsx");
      await drawing(page).locator("#acorn").waitFor();
      const height = () => page.locator(".list-top-view").evaluate((el) => el.getBoundingClientRect().height);
      assert.equal(await height(), 160);
      const look = (hidden: boolean) =>
        page.evaluate((h) => {
          Object.defineProperty(document, "hidden", { configurable: true, get: () => h });
          Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (h ? "hidden" : "visible") });
          document.dispatchEvent(new Event("visibilitychange"));
        }, hidden);
      await look(true);
      await is("no frame in the background", () => area(page).count(), 0);
      assert.equal(await height(), 160, "its room stays");
      await look(false);
      await drawing(page).locator("#acorn").waitFor();
    } finally {
      await closeAll();
    }
  });
});
