// The top of the session list in a real browser, at desktop and phone width (§app.extensions/list-top), against a
// throwaway server: two stub extensions whose answers the test sets, and six chats on disk that carry labels. What the
// page alone can show: the filter over every region of the list with Sova's own lines about it, the first frame after a
// reload, focus and keys, a button's question and end, and nothing at all while the place is off.
// Chrome or Chromium must be installed.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { chromium, type Browser, type Page } from "playwright-core";
import { builtApp } from "./built-app.test.helper";
import { until } from "./forms-browser.test.helper";
import { chooseBrowserTemp } from "./settings-browser-temp.test.helper";
import { startHermeticServer, type HermeticServer } from "./testing/hermetic-server";
import { discoverTourBrowser } from "./tours/browser";

const APP = await builtApp();
const PEOPLE = "people-demo";
const BUILD = "build-demo";
const MINE = "Kim fixes the login page";
const LEES = "Lee drafts the invoice email";
const ANAS = "Ana checks the invoice total";
const NOBODYS = "Notes with no owner";
const OLD_MINE = "Kim packs last year";
const OLD_LEES = "Lee packs last year";
const OPEN = [MINE, LEES, ANAS, NOBODYS];

const LIST = {
  people: [
    { id: "kim", name: "Kim Ortega", initials: "KO", callers: ["operator"] },
    { id: "lee", name: "Lee Varga", initials: "LV", callers: [] },
    { id: "ana", name: "Ana Ito", initials: "AI", callers: [] },
  ],
  ownerKey: "owner",
  self: "kim",
};
const MINE_TEAM = {
  controls: [
    {
      kind: "tabs",
      id: "view",
      label: "Whose sessions",
      default: "mine",
      options: [
        { id: "mine", label: "Mine", show: { label: { key: "owner" }, is: ["kim"], unlabelled: "here" } },
        { id: "team", label: "Team" },
      ],
    },
    { kind: "people", when: { control: "view", option: "team" } },
  ],
};
const BUILDS = {
  controls: [
    { kind: "status", text: "Last build failed", tone: "error", open: "latest" },
    { kind: "button", label: "Run Build", confirm: "Run the build now?", run: "build" },
    {
      kind: "menu",
      id: "result",
      label: "Build result",
      options: [
        { id: "any", label: "Any result" },
        { id: "failed", label: "Build failed", show: { label: { key: "result" }, is: ["failed"] } },
      ],
    },
  ],
};
/** What each stub answers now; a command waits for `release` when it is set. */
let peopleTop: unknown = MINE_TEAM;
let buildTop: unknown = null;
let runStatus = 200;
let held: Promise<void> | null = null;
let asked: string[] = [];

const temp = chooseBrowserTemp();
const skip = "skip" in temp ? temp.skip : undefined;
const keptTmpdir = process.env.TMPDIR;
let s: HermeticServer;
let browser: Browser | undefined;
const backends: Server[] = [];

/** A finished chat on disk, its last turn failed when `failed`: that waits in Needs you. */
function chat(agentDir: string, cwd: string, title: string, failed: boolean): string {
  const id = randomUUID();
  const t0 = Date.now() - 600_000;
  const iso = (k: number) => new Date(t0 + k * 1000).toISOString();
  const usage = { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
  const reply = { role: "assistant", content: [{ type: "text", text: "Done." }], provider: "mock", model: "m1", api: "openai-completions", usage, stopReason: failed ? "error" : "stop", ...(failed ? { errorMessage: "The model went away" } : {}), timestamp: t0 + 3000 };
  const lines = [
    { type: "session", version: 3, id, timestamp: iso(0), cwd },
    { type: "session_info", id: "e1", parentId: null, timestamp: iso(1), name: title },
    { type: "message", id: "e2", parentId: "e1", timestamp: iso(2), message: { role: "user", content: [{ type: "text", text: title }], timestamp: t0 + 2000 } },
    { type: "message", id: "e3", parentId: "e2", timestamp: iso(3), message: reply },
  ];
  const dir = join(agentDir, "sessions", `--${cwd.replace(/^\//, "").replace(/\//g, "-")}--`);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${iso(0).replace(/[:.]/g, "-")}_${id}.jsonl`), `${lines.map((l) => JSON.stringify(l)).join("\n")}\n`);
  return id;
}

async function stub(id: string, answer: (url: string) => unknown): Promise<string> {
  const server = createServer(async (req, res) => {
    const url = req.url ?? "";
    if (url.includes("/screens/")) asked.push(`${id} ${url.split("/screens/")[1]}`);
    if (url.includes("/commands/")) {
      asked.push(`${id} run`);
      await held;
      res.writeHead(runStatus).end("{}");
      return;
    }
    const body = answer(url);
    if (body === null) return void res.writeHead(204).end();
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(body));
  });
  backends.push(server);
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

before(async () => {
  if (skip) return;
  process.env.TMPDIR = (temp as { dir: string }).dir;
  const people = await stub(PEOPLE, (url) => (url.endsWith("/screens/list-top") ? peopleTop : url.endsWith("/screens/list") ? LIST : {}));
  const build = await stub(BUILD, (url) => (url.endsWith("/screens/list-top") ? buildTop : {}));
  s = await startHermeticServer({
    env: { SOVA_DIST: APP },
    prepare: ({ agentDir, scratch, work }) => {
      const page = (id: string) => {
        const folder = join(scratch, "ext", id);
        mkdirSync(folder, { recursive: true });
        writeFileSync(join(folder, "index.html"), `<!doctype html><title>${id}</title>`);
        return folder;
      };
      const state = join(agentDir, "sova");
      mkdirSync(state, { recursive: true });
      const put = (name: string, value: unknown) => writeFileSync(join(state, name), JSON.stringify(value));
      const entry = (id: string, title: string, api: string, rest: object) => ({ id, title, folder: page(id), dist: page(id), api, ...rest });
      put("extensions.json", {
        version: 1,
        extensions: [entry(PEOPLE, "People Demo", people, { screens: ["list", "list-top"] }), entry(BUILD, "Build Demo", build, { screens: ["list-top"], commands: [{ name: "build", label: "Run Build" }] })],
      });
      const ids = Object.fromEntries([...OPEN, OLD_MINE, OLD_LEES].map((t) => [t, chat(agentDir, work, t, [MINE, LEES, ANAS].includes(t))]));
      const label = (owner: string, result: string) => ({ [PEOPLE]: { owner }, [BUILD]: { result } });
      put("session-labels.json", {
        version: 1,
        sessions: { [ids[MINE]!]: label("kim", "passed"), [ids[LEES]!]: label("lee", "failed"), [ids[ANAS]!]: label("ana", "passed"), [ids[OLD_MINE]!]: label("kim", "passed"), [ids[OLD_LEES]!]: label("lee", "failed") },
      });
      put("web-sessions.json", Object.values(ids));
      put("archived-sessions.json", [ids[OLD_MINE], ids[OLD_LEES]]);
      put("session-groups.json", { version: 1, groups: [{ id: "g_billing", name: "Billing", createdAt: new Date().toISOString() }], assignments: { [ids[MINE]!]: "g_billing", [ids[LEES]!]: "g_billing" } });
    },
  });
  browser = await chromium.launch({ executablePath: discoverTourBrowser(), headless: true, env: { ...process.env } });
}, { timeout: 240_000 });

after(async () => {
  await browser?.close();
  await s?.stop();
  for (const b of backends) b.close();
  if (keptTmpdir === undefined) delete process.env.TMPDIR;
  else process.env.TMPDIR = keptTmpdir;
  if ("cleanup" in temp) temp.cleanup();
});

const list = (p: Page) => p.getByRole("navigation", { name: "Session list" });
const tab = (p: Page, name: string) => p.getByRole("tab", { name: new RegExp(`^${name}( \\d+)?$`) });
const squeezed = async (p: Page, sel: string) => (await p.locator(sel).allInnerTexts()).join(" ").replace(/\s+/g, " ").trim();
/** The seeded chats the list's regions show outside Needs you, each once, and the place's line under the controls. */
const pane = async (p: Page) =>
  JSON.stringify({
    shown: await list(p).evaluate((nav) => [...new Set([...nav.querySelectorAll(".session-row .list-title")].filter((a) => !a.closest(".sidebar-needs-you")).map((a) => a.textContent!.trim().replace(/^Turn failed\. /, "")))].sort()),
    line: await squeezed(p, ".list-top-hidden"),
  });
const settles = (p: Page, what: string, shown: string[], line: string) => {
  const want = JSON.stringify({ shown: [...shown].sort(), line: line && (line.startsWith("0 ") ? line : `${line} Show All`) });
  return until(what, async () => (await pane(p)) === want, 25_000, () => pane(p));
};
const needsYou = (p: Page) => squeezed(p, "#r-needs-you, .sidebar-needs-you + .list-top-outside");

async function opened(width: number): Promise<Page> {
  const phone = width < 768;
  const ctx = await browser!.newContext({ viewport: { width, height: 900 }, hasTouch: phone, isMobile: phone, reducedMotion: "reduce", serviceWorkers: "block" });
  const { authCookieName } = await import("./auth");
  await ctx.addCookies([{ name: authCookieName(s.agentDir), value: s.token, url: s.base }]);
  await ctx.addInitScript(() => {
    // This tab has been opened before: a phone's first launch would land on Home, over the list.
    sessionStorage.setItem("sova:launched", "1");
    // Every title a frame ever held, from the first one on.
    const seen = ((window as unknown as { seen: string[] }).seen = []) as string[];
    new MutationObserver(() => {
      for (const el of document.querySelectorAll(".sidebar-list .list-title")) {
        const title = el.textContent!.trim().replace(/^Turn failed\. /, "");
        if (title && !seen.includes(title)) seen.push(title);
      }
    }).observe(document, { childList: true, subtree: true });
  });
  const page = await ctx.newPage();
  await page.goto(`${s.base}/#/`);
  await list(page).waitFor({ timeout: 30_000 });
  return page;
}

describe("the top of the session list in a browser", { timeout: 240_000, skip }, () => {
  for (const width of [1440, 390]) {
    test(`at ${width}px: a filter narrows every region, each says what it left out, and a reload draws it from the first frame`, async () => {
      peopleTop = MINE_TEAM;
      buildTop = null;
      const page = await opened(width);
      try {
        await settles(page, "on Mine", [MINE, NOBODYS], "2 hidden by this filter");
        assert.equal(await squeezed(page, ".list-top-tabs"), "Mine 2 Team 4");
        assert.equal((await needsYou(page)).toLowerCase(), "needs you · 1 2 more outside this filter");
        assert.equal(await page.locator("#session-count").innerText(), "2 sessions. 2 hidden by this filter.");
        assert.equal(await page.locator(".person-menu-trigger").count(), 0, "the person menu has left the foot, and Mine hides it up here");

        // The Archive: no number until its rows are read, then its rows, and nothing that acts on all of them.
        const archive = page.locator(".sidebar-archive");
        assert.equal((await archive.locator("> summary").innerText()).trim().toLowerCase(), "archive");
        await archive.locator("> summary").click();
        await settles(page, "the archived rows are counted once read", [MINE, NOBODYS, ...(await dated(page, OLD_MINE))], "2 hidden, and 1 archived");
        assert.match(await archive.locator("> summary").innerText(), /·\s*1/);
        assert.equal(await archive.locator(".archive-cleanup").count(), 0, "Clean Up… would act on hidden rows");

        // A group the filter cuts says so; its members are all counted before it is deleted.
        await page.locator(".sidebar-groups > summary").click();
        const group = page.locator(".group-section", { hasText: "Billing" });
        if (!(await group.evaluate((el) => (el as HTMLDetailsElement).open))) await group.locator("> summary").click();
        assert.equal(await group.locator(".sidebar-region-note").innerText(), "1 more outside this filter.");

        // A search never says "no match" while the filter hides one.
        await page.locator("#session-search").fill("invoice");
        await settles(page, "two matches outside", [], "2 matches outside this filter");
        assert.equal(await squeezed(page, ".sidebar-list .empty"), "0 matches for “invoice” in this filter. 2 matches outside it. Show All");
        await page.locator(".sidebar-list .empty-action").click();
        await settles(page, "Show All keeps the search", [LEES, ANAS], "");
        assert.equal(await tab(page, "Team").getAttribute("aria-selected"), "true");
        await page.locator("#session-search").fill("");

        // Team is remembered, with the person menu under the tabs; a person chosen there filters like a tab.
        await page.locator(".list-top .person-menu-trigger").click();
        await page.locator(".list-top .person-menu-panel").getByText("Lee Varga").click();
        await until("only Lee's", async () => (await squeezed(page, ".list-top-hidden")).startsWith("3 hidden"), 10_000, () => pane(page));
        // The place's code comes late: the list waits for it instead of showing everyone first.
        await page.route(/\/assets\/(list-top-page|ListTop)-[^/]*\.js/, async (r) => {
          await new Promise((ok) => setTimeout(ok, 1000));
          await r.continue();
        });
        await page.reload();
        await list(page).waitFor();
        // The Archive stays open over a reload, so its rows are read and Lee's is listed there.
        await settles(page, "Lee's, after a reload", [LEES, OLD_LEES], "3 hidden, and 1 archived");
        assert.deepEqual(await page.evaluate(() => (window as unknown as { seen: string[] }).seen.sort()), [LEES, OLD_LEES], "no other chat was ever drawn");
        await page.locator(".list-top-all").click();
        await settles(page, "Show All", [...OPEN, OLD_MINE, OLD_LEES], "");
      } finally {
        await page.context().close();
      }
    });
  }

  test("the open session stays listed, arrow keys choose and keep the focus, and the folded list has its dot", async () => {
    peopleTop = MINE_TEAM;
    const page = await opened(1440);
    try {
      await settles(page, "on Mine", [MINE, NOBODYS], "2 hidden by this filter");
      await tab(page, "Mine").focus();
      await page.keyboard.press("ArrowRight");
      await settles(page, "Team by its arrow", OPEN, "");
      assert.equal(await page.evaluate(() => document.activeElement?.textContent?.replace(/\s+/g, " ").trim()), "Team 4");
      await list(page).locator(".session-row", { hasText: LEES }).first().click();
      await page.getByRole("heading", { name: LEES }).first().waitFor();
      await tab(page, "Mine").click();
      await settles(page, "Lee's chat is open, so it is listed and not counted as hidden", [MINE, NOBODYS, LEES], "1 hidden by this filter");
      await page.getByRole("button", { name: "Collapse sessions pane" }).click();
      const expand = page.getByRole("button", { name: "Expand sessions pane. A filter is on" });
      assert.equal(await expand.locator(".update-dot").count(), 1);
      assert.equal(await page.locator(".spine-region").first().getAttribute("aria-label"), "Needs you · 2 sessions, 1 more outside this filter");
      await expand.click();
      await page.locator(".list-top-all").click();
      await page.getByRole("button", { name: "Collapse sessions pane" }).click();
      assert.equal(await page.getByRole("button", { name: "Expand sessions pane", exact: true }).locator(".update-dot").count(), 0);
    } finally {
      await page.context().close();
    }
  });

  test("with the list folded, the keys for the next and previous session open only what the list would show", async () => {
    peopleTop = MINE_TEAM;
    const page = await opened(1440);
    try {
      await settles(page, "on Mine", [MINE, NOBODYS], "2 hidden by this filter");
      const listed = await list(page).evaluate((nav) => [...new Set([...nav.querySelectorAll("a.session-row")].map((a) => a.getAttribute("href")!))].sort());
      assert.equal(listed.length, 2);
      await page.getByRole("button", { name: "Collapse sessions pane" }).click();
      const opens: string[] = [];
      // More often than there are chats, each way: the hidden ones would be in between or past the end.
      for (const key of [...OPEN, "+"].map(() => "Alt+ArrowDown").concat([...OPEN, "+"].map(() => "Alt+ArrowUp"))) {
        await page.keyboard.press(key);
        const hash = await page.evaluate(() => location.hash);
        opens.push(hash);
        await until(`${hash} is open`, async () => (await page.locator('.spine-tile[aria-current="page"]').getAttribute("href", { timeout: 1000 })) === hash, 10_000);
      }
      assert.deepEqual([...new Set(opens)].sort(), listed);
    } finally {
      await page.context().close();
    }
  });

  test("two extensions filter together; a button asks first, says it is waiting, and says how it ended", async () => {
    peopleTop = MINE_TEAM;
    buildTop = BUILDS;
    runStatus = 500;
    asked = [];
    let release!: () => void;
    held = new Promise((r) => (release = r));
    const page = await opened(1440);
    try {
      await settles(page, "on Mine", [MINE, NOBODYS], "2 hidden by this filter");
      const place = page.getByRole("region", { name: "Build Demo" });
      await place.getByRole("button", { name: "Run Build" }).click();
      await place.getByText("Run the build now?").waitFor();
      await page.keyboard.press("Escape");
      await place.getByText("Run the build now?").waitFor({ state: "detached" });
      assert.equal(asked.filter((a) => a.endsWith(" run")).length, 0, "a question without its yes runs nothing");
      await place.getByRole("button", { name: "Run Build" }).click();
      await place.locator(".list-top-ask").getByRole("button", { name: "Run Build" }).click();
      await place.getByText("Waiting for Build Demo…").waitFor({ timeout: 10_000 });
      release();
      await place.getByText("Build Demo answered HTTP 500.").waitFor({ timeout: 10_000 });

      await place.getByRole("button", { name: "Build result: Any result" }).click();
      await page.getByRole("menuitemradio", { name: /Build failed/ }).click();
      await settles(page, "mine AND failed leaves none", [], "4 hidden by this filter");
      assert.equal(await squeezed(page, ".sidebar-list .empty-title"), "0 of 4 sessions match this filter.");
      assert.equal(await page.locator(".sidebar-folders .sidebar-region-note").innerText(), "No folder sessions match this filter.");
    } finally {
      release();
      held = null;
      await page.context().close();
    }
  });

  test("a command's question is asked also when only a button that isn't drawn has it", async () => {
    peopleTop = null;
    const [status, button, menu] = BUILDS.controls;
    buildTop = { controls: [menu, { kind: "button", label: "Build Now", run: "build" }, { ...button, when: { control: "result", option: "failed" } }, status] };
    asked = [];
    const page = await opened(1440);
    try {
      const place = page.getByRole("region", { name: "Build Demo" });
      await place.getByRole("button", { name: "Build Now" }).click();
      await place.getByText("Run the build now?").waitFor();
      await place.getByRole("button", { name: "Cancel" }).click();
      await place.getByText("Run the build now?").waitFor({ state: "detached" });
      assert.deepEqual(asked.filter((a) => a.endsWith(" run")), []);
    } finally {
      await page.context().close();
    }
  });

  test("a drawing whose code can't be loaded takes nothing with it: one line, and the tabs still filter", async () => {
    peopleTop = MINE_TEAM;
    buildTop = null;
    const page = await opened(1440);
    try {
      await settles(page, "on Mine", [MINE, NOBODYS], "2 hidden by this filter");
      await page.route(/\/assets\/ListTopView-[^/]*\.js/, (r) => r.abort());
      peopleTop = { controls: [...MINE_TEAM.controls, { kind: "view", label: "Who works on what", view: "who.js", height: 80 }] };
      await page.reload();
      await page.getByText("People Demo's drawing couldn't be shown.").waitFor({ timeout: 15_000 });
      await tab(page, "Team").click();
      await settles(page, "Team", OPEN, "");
      await tab(page, "Mine").click();
      await settles(page, "back on Mine", [MINE, NOBODYS], "2 hidden by this filter");
    } finally {
      await page.context().close();
    }
  });

  test("hidden on both extensions' pages, the place is not there at all: no node, no request, no filter, and the person menu is in the foot", async () => {
    peopleTop = MINE_TEAM;
    buildTop = BUILDS;
    const page = await opened(1440);
    try {
      await settles(page, "on Mine", [MINE, NOBODYS], "2 hidden by this filter");
      for (const id of [PEOPLE, BUILD]) {
        await page.goto(`${s.base}/#/ext/${id}`);
        await page.getByRole("button", { name: "Hide at Top of Session List" }).click();
        await page.getByRole("button", { name: "Show at Top of Session List" }).waitFor();
      }
      await settles(page, "everything is back", OPEN, "");
      asked = [];
      await page.goto(`${s.base}/#/`);
      await page.reload();
      await settles(page, "after a reload too", OPEN, "");
      await page.locator(".sidebar-foot .person-menu-trigger").waitFor();
      assert.equal(await page.locator(".list-top").count(), 0);
      assert.equal(await list(page).getAttribute("id"), null);
      assert.deepEqual(asked.filter((a) => a.endsWith("list-top")), []);
    } finally {
      await page.context().close();
    }
  });
});

/** The archived title once its row is drawn: its date section and folder open collapsed. */
async function dated(p: Page, title: string): Promise<string[]> {
  const row = p.locator(".sidebar-archive .session-row", { hasText: title });
  await until(`${title} is drawn`, async () => {
    for (const closed of await p.locator(".sidebar-archive details:not([open]) > summary").all()) if (await closed.isVisible()) await closed.click();
    return (await row.count()) > 0;
  });
  return [title];
}
