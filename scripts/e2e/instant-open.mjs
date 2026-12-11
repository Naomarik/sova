#!/usr/bin/env node
// E2E: a chat opens on its saved rows while it starts (§chat.transcript/instant-open), and a file
// read that never answers doesn't hold the chat's socket.
//
// The view reads the session's newest rows (GET /api/transcript?…&tail=1) before it opens /ws/chat,
// so the socket can name the last row it holds (`have=`). A read that hangs must not keep the chat
// from opening: past about 1.5 s the socket opens naming no row, and the hello brings the rows.
// Two runs on a cold chat (its process stopped first):
//   1. the read answered: /ws/chat opens at once after it, with `have=`; the hello says `after`.
//   2. the read held unanswered (the route is never fulfilled): /ws/chat opens at ~1.5 s with no
//      `have=`, the hello is a whole one, and the rows come from it. Send (with text typed) stays
//      usable meanwhile: the tab woke the chat (§chat.transcript/send-while-starting).
//
//   pnpm run build && pnpm run e2e:instant-open
//
// Its own server and browser come from scripts/e2e/start.mjs (SOVA_E2E_PORT, SOVA_E2E_AGENT,
// SOVA_E2E_CHROMIUM, SOVA_E2E_CDP there).

import { mkdirSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tokenHeaders } from "../sova-token.mjs";
import { whenListed } from "./listed.mjs";
import { stopChats } from "./self-hosted.mjs";
import { startWalkthrough } from "./start.mjs";

const RUN = await startWalkthrough({ label: "e2e-instant-open" });
const { agent: AGENT, port: PORT, base: BASE, browser } = RUN;
/** src/lib/chat-wait.ts FILE_READ_WAIT_MS. */
const WAIT_MS = 1_500;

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
const api = async (path) => {
  const r = await fetch(`${BASE}${path}`, { headers: tokenHeaders(AGENT) });
  if (!r.ok) throw new Error(`GET ${path}: ${r.status}`);
  return r.json();
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- the fixture: a short top-level chat ----

const cwd = join(AGENT, "e2e-instant-open-cwd");
mkdirSync(cwd, { recursive: true });
const dir = join(AGENT, "sessions", `--${cwd.replace(/^\//, "").replace(/\//g, "-")}--`);
mkdirSync(dir, { recursive: true });
const id = "01a0e2e0-0000-7000-8000-00000010a001";
const path = join(dir, `2026-09-28T00-00-00-000Z_${id}.jsonl`);
{
  const lines = [{ type: "session", version: 3, id, timestamp: "2026-09-28T00:00:00.000Z", cwd }];
  let parent = null;
  for (let i = 0; i < 12; i++) {
    const at = `2026-09-28T00:00:${String(i).padStart(2, "0")}.000Z`;
    lines.push({ type: "message", id: `u${i}`, parentId: parent, timestamp: at, message: { role: "user", content: [{ type: "text", text: `question ${i}` }], timestamp: 0 } });
    lines.push({ type: "message", id: `a${i}`, parentId: `u${i}`, timestamp: at, message: { role: "assistant", content: [{ type: "text", text: `answer ${i}` }], provider: "e2e", model: "m", api: "anthropic-messages", stopReason: "stop", timestamp: 0 } });
    parent = `a${i}`;
  }
  writeFileSync(path, lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
  // Written long ago: a file an unknown process wrote in the last 2 minutes opens read only.
  const old = new Date("2026-09-28T00:01:00.000Z");
  utimesSync(path, old, old);
}

/** The chat's process stopped, and the list saying so. */
async function makeCold() {
  stopChats(AGENT);
  for (let i = 0; i < 200; i++) {
    // A row not listed yet is no answer: only a listed row without `chat` says the chat stopped.
    if (!(await whenListed(api, [path], "path")).get(path).chat) return;
    await sleep(100);
  }
  throw new Error("the chat did not stop");
}

/** Every frame from the open on: when Send (with text typed) is enabled, and the rows on screen. */
const RECORDER = () => {
  const R = (window.__open = { sendEnabledAt: null, sendDisabledSeen: false, rowsAt: null, typed: false, readAsked: null, socketMade: null });
  // On the page's own clock: when the view asked for the file's rows and when it made the chat's socket.
  const fetch0 = window.fetch;
  window.fetch = function (input, init) {
    const url = String(input?.url ?? input);
    if (R.readAsked === null && url.includes("/api/transcript") && url.includes("tail=1")) R.readAsked = performance.now();
    return fetch0.call(this, input, init);
  };
  const WS = window.WebSocket;
  window.WebSocket = class extends WS {
    constructor(url, protocols) {
      super(url, protocols);
      if (R.socketMade === null && String(url).includes("/ws/chat")) R.socketMade = performance.now();
    }
  };
  const tick = () => {
    const box = document.querySelector("textarea.composer-input");
    if (box && !R.typed) {
      // Typed as a person would, so Send's state is the connection's, not an empty draft's.
      const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set;
      set.call(box, "typed while it starts");
      box.dispatchEvent(new Event("input", { bubbles: true }));
      R.typed = true;
    }
    const send = document.querySelector(".composer-actions .button-primary");
    if (R.typed && send) {
      if (send.getAttribute("aria-disabled") === "true") R.sendDisabledSeen = true;
      else if (R.sendEnabledAt === null) R.sendEnabledAt = Date.now();
    }
    if (R.rowsAt === null && document.querySelector(".thread > .entry[data-entry]")) R.rowsAt = Date.now();
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
};

/** Opens the chat cold in a fresh tab (nothing kept), the file read held or not; what happened. */
async function openCold(hold) {
  await makeCold();
  const ctx = await browser.newContext({ serviceWorkers: "block", viewport: { width: 1280, height: 820 } });
  await ctx.setExtraHTTPHeaders(tokenHeaders(AGENT));
  const page = await ctx.newPage();
  const seen = { readAt: null, ws: [] };
  const target = encodeURIComponent(path);
  await page.route(
    (url) => url.pathname === "/api/transcript" && url.search.includes(`path=${target}`) && url.searchParams.get("tail") === "1",
    (route) => {
      seen.readAt ??= Date.now();
      if (!hold) void route.continue();
      // held: never answered, as a stalled read would be
    },
  );
  page.on("websocket", (ws) => {
    if (!ws.url().includes("/ws/chat")) return;
    const rec = { url: ws.url(), at: Date.now(), helloAt: null, hello: null };
    seen.ws.push(rec);
    ws.on("framereceived", (f) => {
      try {
        const m = JSON.parse(String(f.payload));
        if (m.type === "hello" && rec.helloAt === null) {
          rec.helloAt = Date.now();
          rec.hello = { items: m.items.length, after: m.after ?? null };
        }
      } catch {}
    });
  });
  await page.addInitScript(RECORDER);
  const t0 = Date.now();
  await page.goto(`${BASE}/#/s/${target}`);
  // Until the chat's hello (or 30 s): closing the tab sooner would stop the chat it started.
  for (const until = Date.now() + 30_000; Date.now() < until && !seen.ws.some((w) => w.helloAt !== null); ) await sleep(100);
  const rec = await page.evaluate(() => window.__open);
  await page.unrouteAll({ behavior: "ignoreErrors" }).catch(() => {});
  // Leave no draft behind for the next run.
  await page.evaluate(() => {
    const box = document.querySelector("textarea.composer-input");
    if (!box) return;
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(box, "");
    box.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await sleep(300);
  await ctx.close();
  if (process.env.SOVA_E2E_DEBUG) console.log(JSON.stringify({ t0, ...seen, ...rec }, null, 1));
  return { t0, ...seen, ...rec };
}

try {
  const answered = await openCold(false);
  await check("an answered read: the socket opens right after it, naming the last row; the hello carries only what follows", () => {
    const ws = answered.ws[0];
    assert(answered.readAt !== null && ws, `read ${answered.readAt}, sockets ${answered.ws.length}`);
    assert(ws.url.includes("&have="), `no have= in ${ws.url}`);
    // Measured from the read on the page's clock, not from the page load: a cold load of the app alone can take longer than the wait.
    assert(answered.readAsked !== null && answered.socketMade !== null, `the page saw no read (${answered.readAsked}) or no socket (${answered.socketMade})`);
    assert(answered.socketMade - answered.readAsked < WAIT_MS, `opened ${Math.round(answered.socketMade - answered.readAsked)} ms after the read was asked`);
    assert(ws.hello && ws.hello.after === "a11:0" && ws.hello.items === 0, `hello ${JSON.stringify(ws.hello)}`);
    assert(answered.rowsAt !== null && answered.rowsAt < ws.helloAt, "rows were on screen before the hello");
  });

  const held = await openCold(true);
  await check("a read held unanswered: /ws/chat still opens, at about 1.5 s, naming no row", () => {
    const ws = held.ws[0];
    assert(held.readAt !== null, "the file read was never asked");
    assert(ws, "no /ws/chat socket within 30 s");
    // On the page's clock: the wait starts right after the read is asked, so the socket comes no sooner
    // than WAIT_MS after it (a timer's rounding aside). Node's own stamps lag the page's by CDP's delivery.
    assert(held.readAsked !== null && held.socketMade !== null, `the page saw no read (${held.readAsked}) or no socket (${held.socketMade})`);
    const after = Math.round(held.socketMade - held.readAsked);
    assert(after >= WAIT_MS - 20 && after <= WAIT_MS + 1_000, `opened ${after} ms after the read was asked`);
    assert(!ws.url.includes("have="), `named a row it never painted: ${ws.url}`);
  });
  await check("…its hello is the whole one, the rows come from it, and Send stays usable meanwhile (a chat this tab woke)", () => {
    const ws = held.ws[0];
    assert(ws?.helloAt, "no hello");
    assert(ws.hello.after === null && ws.hello.items > 0, `hello ${JSON.stringify(ws.hello)}`);
    // helloAt is stamped in Node when CDP reports the frame, after the page already has it: allow that lag.
    assert(held.rowsAt !== null && held.rowsAt >= ws.helloAt - 25, "rows came before the hello, though the read was never answered");
    assert(!held.sendDisabledSeen && held.sendEnabledAt !== null && held.sendEnabledAt < ws.helloAt, "Send waited for the hello: a chat this tab wakes keeps Send usable while it starts");
  });

} finally {
  try {
    stopChats(AGENT);
  } catch {}
  await RUN.stop();
}

console.log(`\n${passed} passed, ${failures.length} failed`);
process.exit(failures.length ? 1 : 0);
