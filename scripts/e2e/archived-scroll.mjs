#!/usr/bin/env node
// E2E: older rows in a chat that isn't running (§chat.transcript/instant-open; a compressed one too,
// §app.session-list/archive-compression).
//
// An archived chat opens with no socket and reads its file's newest rows at every open, even when the
// tab keeps rows from an earlier visit. Scrolling to its top reads the older rows from the file, before
// and after Unarchive, and nothing starts it. In the composer's place it shows only its archived line
// and Unarchive; Unarchive brings the composer back with the draft typed before. A compressed chat
// opens the same way, its first row is reached by scrolling, and its Unarchive unpacks it.
//
//   pnpm run build && node scripts/e2e/archived-scroll.mjs
//
// Its own server and browser come from scripts/e2e/start.mjs (SOVA_E2E_CHROMIUM, SOVA_E2E_CDP there).
// Always its private server: the chats' marks are seeded before it starts (no SOVA_E2E_PORT).

import { existsSync, mkdirSync, readdirSync, utimesSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { tokenHeaders } from "../sova-token.mjs";
import { whenListed } from "./listed.mjs";
import { startWalkthrough } from "./start.mjs";


let passed = 0;
const failures = [];
async function check(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  ok  ${name}`);
  } catch (err) {
    failures.push(name);
    console.log(`  FAIL ${name}\n       ${String(err?.message ?? err).split("\n").join("\n       ")}`);
  }
}
function assert(cond, message) {
  if (!cond) throw new Error(message);
}
const api = async (path, body) => {
  const r = await fetch(`${BASE}${path}`, body ? { method: "POST", headers: { ...tokenHeaders(AGENT), "content-type": "application/json" }, body: JSON.stringify(body) } : { headers: tokenHeaders(AGENT) });
  if (!r.ok) throw new Error(`${body ? "POST" : "GET"} ${path}: ${r.status} ${await r.text()}`);
  return r.json();
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- the fixtures: long chats, written long ago, all archived; one compressed ----

/** Where the chats are, set by the seed. */
let dir = "";
/** A chat of `turns` question-and-answer pairs; long answers, so the newest rows are a small part. */
function chat(n, turns, cwd) {
  const id = `01a0e2e0-0000-7000-8000-0000000a5c0${n}`;
  const path = join(dir, `2026-09-0${n}T00-00-00-000Z_${id}.jsonl`);
  const lines = [{ type: "session", version: 3, id, timestamp: `2026-09-0${n}T00:00:00.000Z`, cwd }];
  let parent = null;
  for (let i = 0; i < turns; i++) {
    const at = new Date(Date.parse(`2026-09-0${n}T00:00:00.000Z`) + i * 1000).toISOString();
    lines.push({ type: "message", id: `u${i}`, parentId: parent, timestamp: at, message: { role: "user", content: [{ type: "text", text: `question ${i} of ${n}` }], timestamp: 0 } });
    lines.push({ type: "message", id: `a${i}`, parentId: `u${i}`, timestamp: at, message: { role: "assistant", content: [{ type: "text", text: `answer ${i} of ${n}. ${"words ".repeat(120)}` }], provider: "e2e", model: "m", api: "anthropic-messages", stopReason: "stop", timestamp: 0 } });
    parent = `a${i}`;
  }
  writeFileSync(path, lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
  const old = new Date(`2026-09-0${n}T01:00:00.000Z`);
  utimesSync(path, old, old);
  return { id, path };
}
const made = [];
/** Before the server starts: the chats, each started in Sova and archived (the marks it reads once, at start). */
const seed = (agent) => {
  const cwd = join(agent, "e2e-archived-scroll-cwd");
  mkdirSync(cwd, { recursive: true });
  dir = join(agent, "sessions", `--${cwd.replace(/^\//, "").replace(/\//g, "-")}--`);
  mkdirSync(dir, { recursive: true });
  made.push(chat(1, 150, cwd), chat(2, 3, cwd), chat(3, 150, cwd));
  const ids = JSON.stringify(made.map((c) => c.id));
  mkdirSync(join(agent, "sova"), { recursive: true });
  writeFileSync(join(agent, "sova", "web-sessions.json"), ids);
  writeFileSync(join(agent, "sova", "archived-sessions.json"), ids);
};
if (process.env.SOVA_E2E_PORT) throw new Error("archived-scroll seeds its own server: unset SOVA_E2E_PORT");
const RUN = await startWalkthrough({ label: "e2e-archived-scroll", seed });
const { agent: AGENT, base: BASE, browser } = RUN;
const [A, B, C] = made.map((c) => c.path);

const listed = await whenListed(api, [A, B, C], "path");
if (![A, B, C].every((p) => listed.get(p).archived)) throw new Error("the fixtures aren't archived");
// Drafts typed before the chats were archived (and compressed): Unarchive brings each back in the composer.
const DRAFT = { [A]: "a draft kept through the archive", [C]: "a draft kept through compression" };
const putDraft = async (path, text) => {
  const r = await fetch(`${BASE}/api/sessions/draft`, { method: "PUT", headers: { ...tokenHeaders(AGENT), "content-type": "application/json" }, body: JSON.stringify({ path, text, attachments: [] }) });
  if (!r.ok) throw new Error(`PUT draft: ${r.status} ${await r.text()}`);
};
for (const p of [A, C]) await putDraft(p, DRAFT[p]);
const compressed = await api("/api/sessions/cleanup", { mode: "paths", paths: [C], action: "compress", dryRun: false });
if (process.env.SOVA_E2E_DEBUG) console.log(JSON.stringify(compressed));

// ---- one tab: what it asks for, by session ----

const ctx = await browser.newContext({ serviceWorkers: "block", viewport: { width: 1280, height: 820 } });
await ctx.setExtraHTTPHeaders(tokenHeaders(AGENT));
const page = await ctx.newPage();
const asked = [];
const sockets = [];
/** Draft reads (GET /api/sessions/draft), by path. */
const draftReads = [];
page.on("request", (r) => {
  if (r.url().includes("/api/transcript?")) asked.push(new URL(r.url()));
  if (r.method() === "GET" && r.url().includes("/api/sessions/draft?")) draftReads.push(new URL(r.url()).searchParams.get("path"));
});
/** Requests the server refused (409: a compressed chat's routes), and toasts shown. */
const refused = [];
page.on("response", (r) => {
  if (r.status() === 409) refused.push(new URL(r.url()).pathname);
});
page.on("websocket", (ws) => {
  if (ws.url().includes("/ws/chat")) sockets.push(ws.url());
});
const reads = (path, what) => asked.filter((u) => u.searchParams.get("path") === path && u.searchParams.has(what)).length;
const socketsTo = (path) => sockets.filter((u) => new URL(u).searchParams.get("path") === path).length;
const shows = (text) => page.evaluate((t) => document.querySelector("section.transcript")?.innerText.includes(t) ?? false, text);
async function until(what, fn, ms = 15_000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) if (await fn()) return;
  throw new Error(`timed out waiting for ${what}`);
}
const open = async (path) => {
  await page.evaluate((h) => (location.hash = h), `#/s/${encodeURIComponent(path)}`);
};
/** Scrolls the transcript to its top again and again until `text` is on screen. */
/** With SOVA_E2E_DEBUG: a screenshot in <checkout>/.cache/e2e-archived-scroll/, its path printed. */
async function shot(name) {
  if (!process.env.SOVA_E2E_DEBUG) return;
  const dir = join(import.meta.dirname, "../../.cache/e2e-archived-scroll");
  mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: join(dir, `${name}.png`) });
  console.log(`  shot ${join(dir, `${name}.png`)}`);
}
/** The archived chat's bar in the composer's place. */
const bar = () => page.locator("[data-testid=archived-bar]");
/** Only the bar: its line and Unarchive, no message box, attachments, model or mode. */
async function onlyTheBar() {
  assert((await bar().count()) === 1, "no archived bar");
  assert((await bar().locator("button").innerText()).trim() === "Unarchive", "its button isn't Unarchive");
  assert((await bar().innerText()).includes("This session is archived. Unarchive it to send."), "its line");
  for (const sel of ["textarea.composer-input", ".composer-foot", ".composer-model", "form.composer-inner"]) assert((await page.locator(sel).count()) === 0, `${sel} is drawn`);
}
async function scrollToTop(text) {
  await until(`"${text}" after scrolling up`, async () => {
    await page.locator("section.transcript").first().evaluate((t) => t.scrollTo(0, 0));
    await sleep(150);
    return shows(text);
  }, 30_000);
}

try {
  await page.goto(`${BASE}/`);
  await open(A);
  await until("chat A's newest row", () => shows("answer 149 of 1"));
  await sleep(500);
  await check("an archived chat's first open reads its file once and makes no socket", () => {
    assert(reads(A, "tail") === 1, `tail reads ${reads(A, "tail")}`);
    assert(socketsTo(A) === 0, `sockets ${socketsTo(A)}`);
  });

  await open(B);
  await until("chat B's newest row", () => shows("answer 2 of 2"));
  await open(A);
  await until("chat A again", () => shows("answer 149 of 1"));
  await sleep(500);
  await check("coming back to it (rows kept in the tab) reads its file again, once", () => {
    assert(reads(A, "tail") === 2, `tail reads ${reads(A, "tail")}`);
    assert(socketsTo(A) === 0, `sockets ${socketsTo(A)}`);
  });

  await check("an archived chat shows only its line and Unarchive in the composer's place", onlyTheBar);
  await shot("archived-desktop");
  await bar().locator("button").click();
  await until("the composer back after Unarchive", async () => (await page.locator("textarea.composer-input").count()) === 1);
  await check("Unarchive brings the composer back, with the draft typed before archiving", async () => {
    assert((await bar().count()) === 0, "the archived bar stayed");
    await until("the draft in the box", async () => (await page.locator("textarea.composer-input").inputValue()) === DRAFT[A]);
  });
  // Typed in the composer and archived at once from the pane's own control, before the draft's debounced
  // save: the composer going away saves it, so after a reload Unarchive brings the text back.
  const typed = "typed just before archiving it again";
  await page.locator("textarea.composer-input").fill(typed);
  await page.locator('button[aria-label="Session details"]').first().click();
  await page.locator('button[aria-label="Archive Session"]').click();
  // Archiving the open chat leaves it (the page goes to the Overview): its composer goes away.
  await until("the chat archived", async () => (await whenListed(api, [A], "path")).get(A).archived === true);
  await until("the composer gone", async () => (await page.locator("textarea.composer-input").count()) === 0);
  await sleep(500);
  await page.reload();
  await open(A);
  await until("the bar again", async () => (await bar().count()) === 1);
  await bar().locator("button").click();
  await until("the composer back after Unarchive", async () => (await page.locator("textarea.composer-input").count()) === 1);
  await check("text typed and archived at once from the pane is the draft, in the composer after Unarchive (after a reload)", async () => {
    await until("the typed text in the box", async () => (await page.locator("textarea.composer-input").inputValue()) === typed);
  });
  await shot("unarchived-desktop");
  await scrollToTop("question 0 of 1");
  await check("after Unarchive, scrolling up reaches its first row from the file; nothing starts it", () => {
    assert(reads(A, "before") >= 1, `before= reads ${reads(A, "before")}`);
    assert(socketsTo(A) === 0, `sockets ${socketsTo(A)}`);
  });

  await check("compressing the third chat worked (fixture)", async () => {
    const row = (await whenListed(api, [C], "path")).get(C);
    assert(row.compressed === true && row.archived === true, JSON.stringify({ compressed: row.compressed, archived: row.archived, answer: compressed }));
  });
  await page.reload();
  await open(C);
  await until("the compressed chat's newest row", () => shows("answer 149 of 3"));
  await check("a compressed chat opens as any archived one: its rows, only the archived line and Unarchive, the archived reason", async () => {
    await onlyTheBar();
    // No composer, so nothing asks for its draft while it is compressed.
    assert(!draftReads.includes(C), "its draft was read before Unarchive");
    // Each disabled action says why, in an archived chat's words.
    const reasons = await page.locator(".message-action[aria-disabled=true]").evaluateAll((bs) => [...new Set(bs.map((b) => b.title))]);
    assert(reasons.length > 0 && reasons.every((t) => t === "This session is archived. Unarchive it to send."), `reasons: ${reasons.join(" | ")}`);
  });
  // Whatever its other reads answer (refused, or read through), nothing on screen says anything went wrong.
  if (process.env.SOVA_E2E_DEBUG) console.log(`refused: ${refused.join(", ")}`);
  await check("…and nothing refused is said in a toast", async () => {
    const toasts = await page.locator(".toast").allInnerTexts();
    assert(toasts.length === 0, `toasts: ${toasts.join(" | ")}`);
  });
  await scrollToTop("question 0 of 3");
  await check("…and scrolling up reaches its first row, with no socket", () => {
    assert(reads(C, "tail") === 1, `tail reads ${reads(C, "tail")}`);
    assert(reads(C, "before") >= 1, `before= reads ${reads(C, "before")}`);
    assert(socketsTo(C) === 0, `sockets ${socketsTo(C)}`);
  });
  await check("…and viewing it unpacked nothing: still listed compressed and archived, its file not back, no unpack under way", async () => {
    const row = (await whenListed(api, [C], "path")).get(C);
    assert(row.compressed === true && row.archived === true, JSON.stringify({ compressed: row.compressed, archived: row.archived }));
    assert(!existsSync(C), `${C} is back in place`);
    const temps = readdirSync(dirname(C)).filter((f) => f.includes(".unpack."));
    assert(temps.length === 0, `unpack temps: ${temps.join(", ")}`);
  });

  // At phone width: the line and Unarchive still fit the pane, Unarchive a whole touch target.
  await page.setViewportSize({ width: 390, height: 800 });
  await sleep(300);
  await shot("compressed-phone");
  await check("at phone width the bar fits: Unarchive inside the window, 44 px tall", async () => {
    const box = await bar().locator("button").boundingBox();
    assert(box && box.x >= 0 && box.x + box.width <= 390 && box.y + box.height <= 800 && box.height >= 44, JSON.stringify(box));
    assert(await bar().locator(".composer-notice-text").isVisible(), "the line is hidden");
  });
  await page.setViewportSize({ width: 1280, height: 820 });
  await sleep(300);
  await bar().locator("button").click();
  await until("the composer back after Unarchive", async () => (await page.locator("textarea.composer-input").count()) === 1, 60_000);
  await check("Unarchive unpacks it: listed neither archived nor compressed, its rows still there, nothing started", async () => {
    const row = (await whenListed(api, [C], "path")).get(C);
    assert(!row.archived && !row.compressed, JSON.stringify({ archived: row.archived, compressed: row.compressed }));
    assert(await shows("question 0 of 3"), "the first row went");
    assert(socketsTo(C) === 0, `sockets ${socketsTo(C)}`);
    // The pane flips in place: the composer with its draft, Send, and no action says archived.
    await until("the draft in the box", async () => (await page.locator("textarea.composer-input").inputValue()) === DRAFT[C]);
    assert((await page.locator(".composer-actions .button-primary").count()) === 1, "no Send");
    const still = await page.locator(".message-action[aria-disabled=true]").evaluateAll((bs) => bs.filter((b) => b.title.includes("archived")).length);
    assert(still === 0, `${still} actions still say archived`);
  });
} finally {
  await ctx.close().catch(() => {});
  await RUN.stop();
}

console.log(`\n${passed} passed, ${failures.length} failed`);
process.exit(failures.length ? 1 : 0);
