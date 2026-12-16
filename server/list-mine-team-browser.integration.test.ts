// Mine / Team in the sessions pane, in a real browser at desktop and phone width (§app.extensions/list-place),
// against a throwaway server: the switch is there only when the extension's list answer asks for it with
// `mineTeam: true`. Three chats on disk: Kim's and Lee's by their owner label, each with a failed turn (so both wait
// in Needs you), and one nobody is named on. The extension is a stub whose answer the test sets; Kim is "you".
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
const EXT = "people-demo";
const MINE = "Kim fixes the login page";
const THEIRS = "Lee drafts the invoice email";
const NOBODYS = "Notes with no owner";
const ALL = [MINE, NOBODYS, THEIRS];

const SELF_ONLY = {
  people: [
    { id: "kim", name: "Kim Ortega", initials: "KO", callers: [] },
    { id: "lee", name: "Lee Varga", initials: "LV", callers: [] },
  ],
  ownerKey: "owner",
  self: "kim",
};
const WITH_SWITCH = { ...SELF_ONLY, mineTeam: true };
let answer: unknown = SELF_ONLY;

const temp = chooseBrowserTemp();
const skip = "skip" in temp ? temp.skip : undefined;
const keptTmpdir = process.env.TMPDIR;
let s: HermeticServer;
let browser: Browser | undefined;
let backend: Server | undefined;

/** A finished chat on disk; `failed`: its last turn ended in an error, which waits on you. */
function chat(agentDir: string, cwd: string, title: string, failed: boolean): string {
  const id = randomUUID();
  const t0 = Date.now() - 600_000;
  const iso = (k: number) => new Date(t0 + k * 1000).toISOString();
  const reply = { role: "assistant", content: [{ type: "text", text: "Done." }], provider: "mock", model: "m1", api: "openai-completions", usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } }, stopReason: failed ? "error" : "stop", ...(failed ? { errorMessage: "The model went away" } : {}), timestamp: t0 + 3000 };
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

before(async () => {
  if (skip) return;
  process.env.TMPDIR = (temp as { dir: string }).dir;
  backend = createServer((_req, res) => {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify(answer));
  });
  await new Promise<void>((r) => backend!.listen(0, "127.0.0.1", r));
  const port = (backend.address() as AddressInfo).port;
  s = await startHermeticServer({
    env: { SOVA_DIST: APP },
    prepare: ({ agentDir, scratch, work }) => {
      const folder = join(scratch, "ext", EXT);
      mkdirSync(folder, { recursive: true });
      writeFileSync(join(folder, "index.html"), "<!doctype html><title>People demo</title>");
      const state = join(agentDir, "sova");
      mkdirSync(state, { recursive: true });
      writeFileSync(join(state, "extensions.json"), JSON.stringify({ version: 1, extensions: [{ id: EXT, title: "People Demo", folder, dist: folder, api: `http://127.0.0.1:${port}`, screens: ["list"] }] }));
      const kims = chat(agentDir, work, MINE, true);
      const lees = chat(agentDir, work, THEIRS, true);
      chat(agentDir, work, NOBODYS, false);
      writeFileSync(join(state, "session-labels.json"), JSON.stringify({ version: 1, sessions: { [kims]: { [EXT]: { owner: "kim" } }, [lees]: { [EXT]: { owner: "lee" } } } }));
    },
  });
  browser = await chromium.launch({ executablePath: discoverTourBrowser(), headless: true, env: { ...process.env } });
}, { timeout: 240_000 });

after(async () => {
  await browser?.close();
  await s?.stop();
  backend?.close();
  if (keptTmpdir === undefined) delete process.env.TMPDIR;
  else process.env.TMPDIR = keptTmpdir;
  if ("cleanup" in temp) temp.cleanup();
});

const list = (p: Page) => p.getByRole("navigation", { name: "Session list" });
const tabs = (p: Page) => p.getByRole("tablist", { name: "Whose sessions" });
const tab = (p: Page, name: "Mine" | "Team") => tabs(p).getByRole("tab", { name: new RegExp(`^${name} \\d+$`) });
/** The seeded chats the list shows outside Needs you, each once. */
const shown = (p: Page) =>
  list(p).evaluate((nav, titles) => {
    const rows = [...nav.querySelectorAll("a")].filter((a) => !a.closest(".sidebar-needs-you")).map((a) => a.textContent ?? "");
    return titles.filter((t) => rows.some((r) => r.includes(t)));
  }, ALL);
/** The seeded chats Needs you holds (its rows are in the page while it is collapsed). */
const waiting = (p: Page) => p.locator(".sidebar-needs-you").evaluate((el, titles) => titles.filter((t) => (el.textContent ?? "").includes(t)), ALL);
const marks = (p: Page) => list(p).locator(".owner-mark").evaluateAll((els) => [...new Set(els.map((e) => `${e.getAttribute("data-person-id")}${e.classList.contains("owner-mark-self") ? " (you)" : ""}`))].sort());
const pane = async (p: Page) => JSON.stringify({ tabs: await tabs(p).count(), shown: await shown(p), waiting: await waiting(p), marks: await marks(p) });
const settles = (p: Page, what: string, want: { tabs: number; shown: string[]; waiting: string[]; marks: string[] }) => until(what, async () => (await pane(p)) === JSON.stringify(want), 25_000, () => pane(p));

const PLAIN = { tabs: 0, shown: ALL, waiting: [MINE, THEIRS], marks: ["kim (you)", "lee"] };
const IN_MINE = { tabs: 1, shown: [MINE], waiting: [MINE], marks: [] };
const IN_TEAM = { tabs: 1, shown: ALL, waiting: [MINE], marks: ["kim (you)", "lee"] };

async function opened(width: number): Promise<Page> {
  const phone = width < 768;
  const ctx = await browser!.newContext({ viewport: { width, height: 900 }, hasTouch: phone, isMobile: phone, reducedMotion: "reduce", serviceWorkers: "block" });
  const { authCookieName } = await import("./auth");
  await ctx.addCookies([{ name: authCookieName(s.agentDir), value: s.token, url: s.base }]);
  // This tab has been opened before: a phone's first launch would land on Home, over the list.
  await ctx.addInitScript(() => sessionStorage.setItem("sova:launched", "1"));
  const page = await ctx.newPage();
  await page.goto(`${s.base}/#/`);
  await list(page).waitFor({ timeout: 30_000 });
  return page;
}

describe("Mine / Team in a browser", { timeout: 240_000, skip }, () => {
  for (const width of [1440, 390]) {
    test(`at ${width}px: \`self\` alone only highlights you; with \`mineTeam\`, Mine is the default, Team is everyone, and Needs you is yours in both`, async () => {
      answer = SELF_ONLY;
      const page = await opened(width);
      try {
        await settles(page, "self alone: no switch, every chat, marks, Needs you unfiltered", PLAIN);
        // The foot's rows: in the pane on a desktop, in the foot bar's sheet on a phone.
        if (width < 768) await page.locator(".sidebar-footbar").click();
        const foot = page.locator(width < 768 ? ".sidebar-foot-sheet" : ".sidebar-foot");
        await foot.locator(".person-menu-trigger").click({ timeout: 5_000 });
        await page.locator(".person-menu-panel").getByText("Kim Ortega (you)").waitFor({ timeout: 5_000 });

        answer = WITH_SWITCH;
        await page.reload();
        await settles(page, "the switch, on Mine", IN_MINE);
        assert.equal(await tab(page, "Mine").getAttribute("aria-selected"), "true");
        assert.equal((await tabs(page).innerText()).replace(/\s+/g, " ").trim(), "Mine 1 Team 3");
        assert.equal(await page.locator(".person-menu-trigger").count(), 0, "no person menu in Mine");
        await tab(page, "Team").click();
        await settles(page, "Team: everyone's, with marks; Needs you still yours", IN_TEAM);
        assert.equal(await page.locator(".sidebar-team .person-menu-trigger:visible").count(), 1, "the person menu is under the switch");
        await page.reload();
        await settles(page, "Team kept in this browser", IN_TEAM);
        await tab(page, "Mine").click();
        await settles(page, "back on Mine", IN_MINE);
      } finally {
        await page.context().close();
      }
    });
  }

  test("an answer that gains or loses `mineTeam` changes the open page, with no reload", async () => {
    answer = SELF_ONLY;
    const page = await opened(1440);
    try {
      await settles(page, "no switch", PLAIN);
      const card = page.locator(".home-sessions");
      await until("the Overview's card counts both", async () => /Needs you ·\s*2/i.test(await card.innerText()));
      /** The page asks again after its list changes, at most every 10 s: a chat that moves changes it. */
      const listMoves = () => chat(s.agentDir, s.work, "Another chat", false);
      answer = WITH_SWITCH;
      listMoves();
      await settles(page, "the switch arrived, on Mine", IN_MINE);
      await until("the card counts only yours", async () => /Needs you ·\s*1/i.test(await card.innerText()));
      answer = SELF_ONLY;
      listMoves();
      await settles(page, "the switch gone, everything back", PLAIN);
      await until("the card counts both again", async () => /Needs you ·\s*2/i.test(await card.innerText()));
      assert.equal(await page.locator(".sidebar-foot .person-menu-trigger").count(), 1);
    } finally {
      await page.context().close();
    }
  });
});
