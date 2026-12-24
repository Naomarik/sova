// A chat's message box in a real browser: the throwaway server, three extensions' stand-in programs and what a test does
// with a page, for the files that test what extensions add to a chat (message-box-extensions-browser), a short window
// (message-box-short-window-browser) and a chat that still starts (send-while-starting-browser, all .integration.test.ts).
// Each test has a chat of its own and a limit of its own (`test`), so one that fails takes nothing from the next. Chrome
// or Chromium must be installed.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { createServer, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { after, before, beforeEach, test as nodeTest } from "node:test";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright-core";
import { builtApp } from "./built-app.test.helper";
import { chooseBrowserTemp } from "./settings-browser-temp.test.helper";
import { startHermeticServer, type HermeticServer } from "./testing/hermetic-server";
import { discoverTourBrowser } from "./tours/browser";

const APP = await builtApp();
const temp = chooseBrowserTemp();
export const skip = "skip" in temp ? temp.skip : undefined;
const keptTmpdir = process.env.TMPDIR;
const IDS = ["notes", "checks", "tickets"] as const;
type Id = (typeof IDS)[number];
const TITLES: Record<Id, string> = { notes: "Field Notes", checks: "Checks", tickets: "Tickets" };

export let s: HermeticServer;
let browser: Browser | undefined;
let program: Server | undefined;
/** Every command an extension was sent. */
export const ran: { ext: string; name: string; body: unknown }[] = [];
type Chat = { id: string; path: string };
/** The chat of the test that runs: its own, so what an earlier one left open, typed or running is never in it. */
export const chat: Chat = { id: "", path: "" };
/** One for each test of a file, and to spare. */
const POOL = 30;
const pool: Chat[] = [];

/** The server, the extensions' programs and the browser of a test file: call it once, at its top. */
export function useMessageBox(): void {
  before(async () => {
    if (skip) return;
    process.env.TMPDIR = (temp as { dir: string }).dir;
    program = createServer(async (req, res: ServerResponse) => {
      let body = "";
      for await (const c of req) body += c;
      const [, ext, rest] = /^\/([a-z]+)(\/.*)$/.exec(new URL(req.url ?? "/", "http://x").pathname) ?? [];
      const command = /^\/api\/commands\/(.+)$/.exec(rest ?? "");
      if (command) {
        ran.push({ ext: ext!, name: command[1]!, body: JSON.parse(body) });
      }
      res.writeHead(200, { "content-type": "application/json" }).end("{}");
    });
    await new Promise<void>((r) => program!.listen(0, "127.0.0.1", r));
    const base = `http://127.0.0.1:${(program.address() as AddressInfo).port}`;
    s = await startHermeticServer({
      env: { SOVA_DIST: APP },
      prepare: ({ agentDir, scratch, work }) => {
        const state = join(agentDir, "sova");
        mkdirSync(state, { recursive: true });
        const put = (name: string, value: unknown) => writeFileSync(join(state, name), JSON.stringify(value));
        put("extensions.json", {
          version: 1,
          extensions: IDS.map((id) => {
            const folder = join(scratch, "ext", id);
            mkdirSync(folder, { recursive: true });
            writeFileSync(join(folder, "index.html"), `<!doctype html><title>${id}</title><p>Page of ${id}`);
            writeFileSync(join(folder, "offer.js"), `import { card } from "sova:card";\nconst b = document.createElement("button");\nb.textContent = "Offer It";\nb.onclick = () => card.stage("Keep the wording.");\ndocument.getElementById("root").append(b);`);
            return {
              id,
              title: TITLES[id],
              folder,
              dist: folder,
              api: `${base}/${id}`,
              commands: [{ name: "tidy", label: `Tidy ${TITLES[id]}` }, ...(id === "tickets" ? [] : [{ name: "check", label: `Check ${TITLES[id]}`, summary: "Reads them again", menu: "composer" }])],
              ...(id === "notes" ? { cards: [{ name: "ask", title: "Decision", draws: "buttons", answer: "at-once", toolkit: 1 }, { name: "offer", title: "Offer", draws: "view", view: "offer.js", answer: "none", toolkit: 1, data: { type: "object" } }] } : {}),
            };
          }),
        });
        const made = (title: string, k: number): Chat => {
          const id = randomUUID();
          const at = (n: number) => new Date(Date.now() - 600_000 + k * 1000 + n).toISOString();
          const dir = join(agentDir, "sessions", `--${work.replace(/^\//, "").replace(/\//g, "-")}--`);
          mkdirSync(dir, { recursive: true });
          const lines = [
            { type: "session", version: 3, id, timestamp: at(0), cwd: work },
            { type: "message", id: "e2", parentId: null, timestamp: at(2), message: { role: "user", content: [{ type: "text", text: title }], timestamp: Date.parse(at(2)) } },
          ];
          const path = join(dir, `${at(0).replace(/[:.]/g, "-")}_${id}.jsonl`);
          writeFileSync(path, `${lines.map((l) => JSON.stringify(l)).join("\n")}\n`);
          // Last written long ago: a file that changed just now may have another writer, so its chat only reads.
          const old = new Date(Date.now() - 600_000);
          utimesSync(path, old, old);
          return { id, path };
        };
        for (let i = 0; i < POOL; i++) pool.push(made("Change the opening hours", i));
        put("web-sessions.json", pool.map((c) => c.id));
        // Each chat's card types, as its start took them.
        mkdirSync(join(state, "session-cards"), { recursive: true });
        for (const c of pool) writeFileSync(
          join(state, "session-cards", `${c.id}.json`),
          JSON.stringify({ v: 1, sessionId: c.id, path: c.path, taken: true, takenAt: new Date().toISOString(), n: 0, cards: [], snapshot: { v: 1, types: [{ type: "notes.ask", title: "Decision", draws: "buttons", answer: "at-once", placement: "anchored", ext: { id: "notes", title: "Field Notes" } }, { type: "notes.offer", title: "Offer", draws: "view", answer: "none", placement: "anchored", toolkit: 1, data: { type: "object" }, ext: { id: "notes", title: "Field Notes", view: "offer.js" } }] } }),
        );
      },
    });
    browser = await chromium.launch({ executablePath: discoverTourBrowser(), headless: true, env: { ...process.env } });
  }, { timeout: 240_000 });

  after(async () => {
    await browser?.close();
    await s?.stop();
    program?.close();
    if (keptTmpdir === undefined) delete process.env.TMPDIR;
    else process.env.TMPDIR = keptTmpdir;
    if ("cleanup" in temp) temp.cleanup();
  });
  beforeEach(async () => {
    ran.length = 0;
    if (skip) return;
    const own = pool.shift();
    assert.ok(own, "every test has a chat of its own: raise POOL");
    Object.assign(chat, own);
  });
}

/**
 * How long a test may run. Bun has a limit of its own, 60 s, and at that one it kills every process the file started, the
 * server and the browser among them, so every test after it fails too. This one ends first, and takes only its own pages.
 */
const TEST_LIMIT_MS = 45_000;
/** A test that ends within TEST_LIMIT_MS or fails alone, its pages closed before the next one starts. */
export function test(name: string, body: () => Promise<void>): void {
  nodeTest(name, async () => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<never>((_, fail) => (timer = setTimeout(() => fail(new Error(`still running after ${TEST_LIMIT_MS / 1000} s`)), TEST_LIMIT_MS)));
    const run = body();
    try {
      await Promise.race([run, late]);
    } finally {
      clearTimeout(timer);
      await Promise.all((browser?.contexts() ?? []).map((c) => c.close().catch(() => undefined)));
      // A late one's next step finds its page closed: it ends here, not during the next test.
      await Promise.race([run.catch(() => undefined), new Promise((go) => setTimeout(go, 2_000))]);
    }
  });
}

/** What this page sent to a chat over a socket: every frame that would write to it. */
export const sent = new WeakMap<Page, string[]>();
export async function opened(hash: string, width = 1440): Promise<{ page: Page; ctx: BrowserContext }> {
  const ctx = await browser!.newContext({ viewport: { width, height: 900 }, reducedMotion: "reduce", serviceWorkers: "block" });
  const { authCookieName } = await import("./auth");
  await ctx.addCookies([{ name: authCookieName(s.agentDir), value: s.token, url: s.base }]);
  const page = await ctx.newPage();
  sent.set(page, []);
  page.on("websocket", (ws) => ws.on("framesent", (f) => /"type":"(?:prompt|steer|shell|ui_response)"/.test(String(f.payload)) && void sent.get(page)!.push(String(f.payload))));
  // The page's feed, open and joined: what changes in a chat reaches it from here on.
  const joined = new Promise<void>((r) => page.on("websocket", (ws) => void (ws.url().includes("feed=sessions") && ws.on("framereceived", () => r()))));
  await page.goto(`${s.base}/${hash}`);
  await joined;
  return { page, ctx };
}
export const chatHash = (path: string) => `#/s/${encodeURIComponent(path)}`;
export const box = (page: Page) => page.locator("textarea.composer-input");
export const stopOf = (page: Page) => page.locator(".composer").getByRole("button", { name: "Stop", exact: true });
/** A card of Field Notes' own, raised in the test's chat with its key, as its program would. Its id. */
export async function raise(type: string, data: object): Promise<string> {
  const { keyFileName } = await import("./extension-keys");
  const key = readFileSync(join(s.agentDir, "sova", "extension-keys", keyFileName("notes")), "utf8").trim();
  const r = await fetch(`${s.base}/api/session-cards/post`, { method: "POST", headers: { "x-sova-token": key, "content-type": "application/json" }, body: JSON.stringify({ path: chat.path, type, data }) });
  const { card } = (await r.json()) as { card?: { id: string } };
  assert.ok(card, `raised (${r.status})`);
  return card.id;
}
export const cardsNow = async () => (await (await fetch(`${s.base}/api/session-cards?path=${encodeURIComponent(chat.path)}`, { headers: { "x-sova-token": s.token } })).json()) as { cards: { id: string; state: string; answer?: { by: string; text: string } }[] };
