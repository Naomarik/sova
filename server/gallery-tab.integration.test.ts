// The session pane's Gallery tab in a real Chrome: the app's own build, every request
// answered here (no server, no network). The chat's rows, light list and pictures come from the server's own readers
// over one made-up session file, so what the tab lists and where it lands is what a real chat gives.
// Show in Chat brings the item itself into view with no toast: a picture and a drawing the page had not loaded, a
// picture in a folded run, one among hidden tool steps (the setting stays), each of two drawings in one long reply; the
// pane closes under 1280 px only. What a tool or a reply adds is listed while the run goes on. The viewer steps across
// messages. An older host's rows, a chat on another computer and a chat with a Lookbook each draw as they should.
// Which items qualify is src/lib/gallery.test.ts.
// Chrome or Chromium must be installed (as the tour tests).
import { dropScratchAgentDir, scratchAgentDir } from "./testing/scratch-agent-dir"; // first: the agent dir before product modules load
import assert from "node:assert/strict";
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, normalize } from "node:path";
import { after, before, test } from "node:test";
import { crc32, deflateSync } from "node:zlib";
import type { Browser, Locator, Page } from "playwright-core";
import type { DesignChatView } from "../shared/design";
import type { SessionSummary, TranscriptItem } from "../shared/protocol";
import { WIRE_AREAS } from "../shared/wire-areas";
import { builtApp } from "./built-app.test.helper";

const { launchTourBrowser } = await import("./tours/browser");
const { transcriptLight, transcriptRows } = await import("./transcript-rows");
const { transcriptImage } = await import("./transcript-image");
const { piToolContent } = await import("./transcript-tool");

const ORIGIN = "http://sova.test";
const dist = await builtApp();
let browser: Browser;
before(async () => {
  browser = await launchTourBrowser();
});
after(async () => {
  await browser?.close();
  dropScratchAgentDir();
});

// ---- The chat ------------------------------------------------------------------------------------

const CWD = "/w/projects/shop";
const T0 = Date.parse("2026-10-20T12:00:00.000Z");
const PATH = join(scratchAgentDir, "sessions", "--w-projects-shop--", "2026-10-20T12-00-00-000Z_01a0e2e0-0000-7000-8000-0000000000aa.jsonl");
/** A PNG of one colour, `w` by `h`. */
function png(w: number, h: number, rgb: number[]): Buffer {
  const u32 = (n: number) => {
    const b = Buffer.alloc(4);
    b.writeUInt32BE(n >>> 0);
    return b;
  };
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    return Buffer.concat([u32(data.length), body, u32(crc32(body))]);
  };
  const row = Buffer.concat([Buffer.from([0]), ...Array.from({ length: w }, () => Buffer.from(rgb))]);
  return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", Buffer.concat([u32(w), u32(h), Buffer.from([8, 2, 0, 0, 0])])), chunk("IDAT", deflateSync(Buffer.concat(Array.from({ length: h }, () => row)))), chunk("IEND", Buffer.alloc(0))]);
}
const picture = (...rgb: number[]) => ({ type: "image", data: png(120, 80, rgb).toString("base64"), mimeType: "image/png" });
const flow = (title: string) => `\`\`\`vis flow\ntitle: ${title}\na "Open" -> b "Pay"\n\`\`\``;
const paragraphs = (n: number) => Array.from({ length: n }, (_, i) => `Paragraph ${i}. ${"Words that take up room. ".repeat(12)}`).join("\n\n");
{
  const lines: Record<string, unknown>[] = [{ type: "session", version: 3, id: "01a0e2e0-0000-7000-8000-0000000000aa", timestamp: new Date(T0).toISOString(), cwd: CWD }];
  let parentId: string | null = null;
  const push = (id: string, message: Record<string, unknown>) => {
    lines.push({ type: "message", id, parentId, timestamp: new Date(T0 + lines.length * 1000).toISOString(), message: { timestamp: 0, ...message } });
    parentId = id;
  };
  const user = (id: string, text: string, ...images: unknown[]) => push(id, { role: "user", content: [{ type: "text", text }, ...images] });
  const assistant = (id: string, content: unknown[]) => push(id, { role: "assistant", content, provider: "t", model: "m", api: "t", stopReason: "stop" });
  const tool = (id: string, name: string, args: unknown, ...images: unknown[]) => {
    assistant(id, [{ type: "toolCall", id: `call-${id}`, name, arguments: args }]);
    push(`${id}r`, { role: "toolResult", toolCallId: `call-${id}`, toolName: name, content: [{ type: "text", text: "ok" }, ...images], isError: false });
  };
  user("old", "The first picture.", picture(200, 40, 40));
  assistant("olddraw", [{ type: "text", text: `Drawn early.\n\n${flow("Near the top")}` }]);
  for (let i = 0; i < 400; i++) {
    user(`q${i}`, `Question ${i}`);
    assistant(`a${i}`, [{ type: "text", text: `Answer ${i}. ${"Some words. ".repeat(60)}` }]);
  }
  user("u1", "Look at these.");
  tool("s1", "bash", { command: "ls" });
  tool("s2", "read", { path: `${CWD}/shots/pay.png` }, picture(40, 160, 90));
  tool("s3", "write", { path: `${CWD}/docs/report.md`, content: "x" });
  tool("s4", "read", { path: `${CWD}/docs/handbook.pdf` });
  assistant("two", [{ type: "text", text: `${flow("First of two")}\n\n${paragraphs(30)}\n\n${flow("Second of two")}` }]);
  user("u2", "Thanks.", picture(40, 60, 200));
  assistant("end", [{ type: "text", text: "Done." }]);
  mkdirSync(join(PATH, ".."), { recursive: true });
  writeFileSync(PATH, `${lines.map((l) => JSON.stringify(l)).join("\n")}\n`);
}
const none = async () => null;
const LIGHT = await transcriptLight(PATH, none, 2);
const rowsFor = async (file: string, q: Record<string, string>) => {
  const r = await transcriptRows(file, { tail: q.tail === "1", before: q.before, from: q.from, explain: q.explain, chars: q.chars ? Number(q.chars) : undefined }, none, 2);
  return r.status === 200 ? { status: 200, body: r.body } : { status: r.status, body: JSON.stringify({ error: r.error, code: r.code }) };
};
/** The light list as a host from before the Gallery sends it. */
const OLDER_LIGHT = (() => {
  const answer = JSON.parse(LIGHT) as { items: TranscriptItem[] };
  for (const it of answer.items) {
    delete it.drawings;
    delete it.imageKeys;
    delete it.tool?.tour;
  }
  return JSON.stringify(answer);
})();

const SESSION = { id: "01a0e2e0-0000-7000-8000-0000000000aa", path: PATH, cwd: CWD, title: "Shop", createdAt: new Date(T0).toISOString(), lastActiveAt: new Date(T0 + 900_000).toISOString(), model: "t/m", context: null, live: null, origin: "web", archived: false, busy: false } as unknown as SessionSummary;
const at = new Date(T0).toISOString();
const design = (label: string, over: object = {}) => ({ label, runId: "run1", direction: "Quiet", model: "t/m", modelName: "Mock", parents: [], status: "ready", route: "tool", versions: [{ n: 1, at, chars: 20, by: "first" }], workerState: "idle", vision: true, createdAt: at, updatedAt: at, ...over });
const NO_LOOKBOOK = { v: 1, sessionId: SESSION.id, runs: [], designs: [], coordinator: null, caps: {} } as unknown as DesignChatView;
const LOOKBOOK = {
  ...NO_LOOKBOOK,
  runs: [{ id: "run1", setup: { brief: "A shop", models: [], directions: [] }, phase: "done", labels: ["A", "B"], createdAt: at }],
  designs: [design("A"), design("B", { direction: "Loud", removed: { at, by: "user" } })],
  coordinator: { sessionId: "cd", sessionFile: "/w/cd.jsonl", model: "t/m", status: "idle", card: "", revision: 0 },
} as unknown as DesignChatView;

// ---- The page ------------------------------------------------------------------------------------

const TYPES: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".json": "application/json", ".webmanifest": "application/manifest+json" };
interface Open {
  light?: string;
  design?: DesignChatView;
  /** The chat is on this linked computer: its address names it, and only /peer/<id>/ answers for it. */
  peer?: string;
  /** The session file its rows come from, read at each ask. */
  file?: string;
  /** The images its Lookbook holds. */
  assets?: object[];
  /** The page captures that brought them in. */
  captures?: object[];
}
type Shown = Page & { asked: string[]; errors: string[]; say(event: object): void };

async function open(width: number, over: Open = {}): Promise<Shown> {
  const phone = width < 768;
  const ctx = await browser.newContext({ viewport: { width, height: phone ? 844 : 900 }, hasTouch: phone, isMobile: phone, reducedMotion: "reduce", serviceWorkers: "block" });
  const page = (await ctx.newPage()) as Shown;
  page.asked = [];
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(e.message));
  const chat = over.file ?? PATH;
  /** What the chat's socket opens with: its newest rows, and how many are above them. */
  const newest = JSON.parse((await rowsFor(chat, { tail: "1" })).body) as { items: TranscriptItem[]; older: number; olderSummary: unknown };
  const mount = over.peer ? `/peer/${over.peer}` : "";
  await page.routeWebSocket(/.*/, (ws) => {
    if (!new URL(ws.url()).pathname.startsWith(`${mount}/ws/chat`)) return;
    page.say = (event) => ws.send(JSON.stringify({ type: "event", v: 2, event }));
    ws.send(JSON.stringify({ type: "hello", items: newest.items, older: newest.older, olderSummary: newest.olderSummary, isStreaming: false, model: "t/m", thinking: "off", context: null }));
  });
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== ORIGIN) return route.abort();
    const json = (body: unknown, status = 200) => route.fulfill({ status, contentType: "application/json", body: typeof body === "string" ? body : JSON.stringify(body) });
    if (url.pathname.includes("/api/")) page.asked.push(url.pathname);
    const q = Object.fromEntries(url.searchParams);
    // The chat's own routes, answered only where the chat is.
    const own = url.pathname.startsWith(`${mount}/api/`) ? url.pathname.slice(mount.length) : "";
    if (own === "/api/transcript") {
      if (q.view === "light") return json(over.light ?? (await transcriptLight(chat, none, 2, { after: q.after, set: q.set })));
      const r = await rowsFor(chat, q.before || q.from || q.explain ? q : { tail: "1" });
      return json(r.body, r.status);
    }
    if (own === "/api/transcript/tool") return json({ items: await piToolContent(chat, (q.ids ?? "").split(",")) });
    if (own === "/api/transcript/image") {
      const image = await transcriptImage(chat, q.row ?? "", Number(q.i));
      return image ? route.fulfill({ status: 200, contentType: image.mime!, body: Buffer.from(image.bytes()) }) : json({ error: "No such picture" }, 404);
    }
    if (own === "/api/design") return json(over.design ?? NO_LOOKBOOK);
    if (own === "/api/design/assets") return json({ assets: over.assets ?? [], captures: over.captures ?? [], signedInConsent: [] });
    if (own.startsWith("/api/design/assets/")) return route.fulfill({ status: 200, contentType: "image/png", body: png(60, 40, [90, 90, 90]) });
    if (own === "/api/attachment") return existsSync(q.path ?? "") ? route.fulfill({ status: 200, contentType: "image/png", body: readFileSync(q.path!) }) : json({ error: "gone" }, 404);
    const p = url.pathname;
    if (p === "/api/sessions") return json(over.peer ? [] : [SESSION]);
    if (over.peer && p === "/api/mesh")
      return json({ enabled: true, self: { id: "here", label: "Here", hostname: "here" }, peers: [{ id: over.peer, label: "Box", nodeId: "n-box", name: "box", url: "http://127.0.0.1:9", state: "up", areas: WIRE_AREAS, lastSeen: T0 }], sync: [], frontDoor: null });
    if (over.peer && p === "/api/mesh/sessions") return json({ peers: [{ id: over.peer, label: "Box", state: "up", sessions: [SESSION] }] });
    if (p === "/api/projects") return json({ projects: [] });
    if (p === "/api/overseer/attention") return json({ generatedAt: T0, counts: { act: 0, decide: 0, fyi: 0 }, items: [] });
    if (p === "/api/overseer") return json({ history: [], badge: { act: 0, decide: 0 }, unread: 0, proactivity: "badge", busy: false });
    if (p === "/api/session-groups" || p === "/api/extensions") return json([]);
    if (p === "/api/schedules") return json({ schedules: [] });
    if (p === "/api/settings") return json({ experimental: {}, alignment: { review: false } });
    if (p.includes("/api/") || p.includes("/ws") || p === "/sw.js") return json({}, 404);
    const file = normalize(join(dist, p === "/" ? "index.html" : p));
    const found = file.startsWith(dist) && existsSync(file) && statSync(file).isFile() ? file : join(dist, "index.html");
    return route.fulfill({ status: 200, contentType: TYPES[/\.[a-z0-9]+$/.exec(found)?.[0] ?? ""] ?? "application/octet-stream", body: readFileSync(found) });
  });
  await page.goto(`${ORIGIN}/#/s/${encodeURIComponent(PATH)}${over.peer ? `?host=${over.peer}` : ""}`);
  await page.locator('#transcript [data-entry^="end"]').first().waitFor({ timeout: 20_000 });
  await gallery(page);
  return page;
}
/** The pane on its Gallery tab, opened when a jump closed it. */
async function gallery(page: Page) {
  if (!(await page.locator("#session-pane").isVisible())) await page.locator(".session-details-open").first().click();
  await page.locator("#session-tab-gallery").click();
  await page.locator(".session-gallery .gallery-fold").first().waitFor({ timeout: 20_000 });
}
const showInChat = (page: Page, what: string): Locator => page.locator(`.session-gallery .gallery-jump[aria-label*="${what}"]`).first();
const sections = (page: Page) => page.locator(".session-gallery .gallery-fold-title").allTextContents();

/** Presses `what`'s Show in Chat and waits for the landing: the tinted element, once it has stood still in full view. */
async function land(page: Page, press: () => Promise<void>): Promise<{ entry: string; text: string; src: string | null }> {
  await page.waitForFunction(() => !document.querySelector(".entry-jumped"));
  await press();
  const el = await page.waitForSelector("#transcript .entry-jumped", { timeout: 15_000 });
  const seen = await el.evaluate((e) => ({ entry: e.closest<HTMLElement>("[data-entry]")?.dataset.entry ?? "", text: e.textContent ?? "", src: e.querySelector("img")?.getAttribute("src") ?? null }));
  await page.waitForFunction(
    (e) => {
      const view = document.querySelector("#transcript")!.getBoundingClientRect();
      const box = e.getBoundingClientRect();
      return box.height > 0 && box.top >= view.top - 1 && box.bottom <= view.bottom + 1;
    },
    el,
    { timeout: 5_000 },
  );
  assert.equal(await page.locator(".toast").count(), 0, "a landing says nothing");
  return seen;
}
const jump = async (page: Page, what: string) => {
  await gallery(page);
  return land(page, () => showInChat(page, what).click());
};
/** The picture stored on a row, as the chat's own rows carry it. */
const stored = async (row: string) => Buffer.from((await transcriptImage(PATH, row, 0))!.bytes()).toString("base64");

// ---- What must hold ------------------------------------------------------------------------------

for (const width of [390, 1279, 1280]) {
  test(`at ${width}px: Show in Chat fetches a picture and a drawing the page hadn't loaded, lands on each, and the pane ${width < 1280 ? "closes" : "stays"}`, async () => {
    const page = await open(width);
    try {
      assert.deepEqual(await sections(page), ["Images", "Drawings", "Files"], "only the kinds the chat has");
      assert.equal(await page.locator('#transcript [data-entry="old"]').count(), 0, "the first message isn't loaded, or this proves nothing");
      const drawn = await jump(page, "Near the top");
      assert.match(drawn.entry, /^olddraw/);
      assert.match(drawn.text, /Near the top/);
      assert.equal(await page.locator("#session-pane").isVisible(), width >= 1280);
      await gallery(page);
      // Newest first: the last tile is the first message's.
      const seen = await land(page, () => page.locator(".session-gallery .gallery-tile").last().locator(".gallery-jump").click());
      assert.equal(seen.entry, "old");
      assert.ok(seen.src?.endsWith(await stored("old")), "the picture itself");
      assert.deepEqual(page.errors, []);
    } finally {
      await page.context().close();
    }
  });
}

test("a tool's picture is landed on in a folded run and among hidden tool steps, which stay hidden for the next open", async () => {
  const page = await open(1440);
  try {
    const right = async (seen: { entry: string; src: string | null }) => {
      assert.match(seen.entry, /^s2/);
      assert.ok(seen.src?.endsWith(await stored("s2r")), "the picture itself");
    };
    await right(await jump(page, "pay.png"));
    await page.locator('#transcript .entry[data-entry="s1:0"] .chain-fold').click();
    await page.locator('#transcript [data-entry="s2:0"]').waitFor({ state: "detached" });
    await right(await jump(page, "pay.png"));

    const toggle = async () => {
      await page.getByRole("button", { name: "More Actions" }).last().click();
      return page.getByRole("menuitemcheckbox", { name: "Hide tool calls" });
    };
    await (await toggle()).click();
    await page.keyboard.press("Escape");
    await page.locator('#transcript [data-entry="s2:0"]').waitFor({ state: "detached" });
    await right(await jump(page, "pay.png"));
    assert.equal(await (await toggle()).getAttribute("aria-checked"), "true", "the setting is the reader's");
    await page.reload();
    await page.locator('#transcript [data-entry^="end"]').first().waitFor({ timeout: 20_000 });
    assert.equal(await page.locator('#transcript [data-entry="s2:0"]').count(), 0, "still hidden after a reload");
    assert.deepEqual(page.errors, []);
  } finally {
    await page.context().close();
  }
});

test("while a run goes on, a finished tool's picture and a finished reply's drawing are listed in place and landed on; streamed words read nothing, nor does a tab nobody sees", async () => {
  const file = PATH.replace("aa.jsonl", "ab.jsonl");
  copyFileSync(PATH, file);
  const page = await open(1440, { file });
  const reads = () => page.asked.filter((p) => p === "/api/transcript").length;
  const save = (id: string, parentId: string, message: object) => appendFileSync(file, `${JSON.stringify({ type: "message", id, parentId, timestamp: new Date(T0 + 9e6).toISOString(), message: { timestamp: 0, ...message } })}\n`);
  const reply = { role: "assistant", provider: "t", model: "m", api: "t", stopReason: "stop" };
  try {
    await page.evaluate(() => void ((window as unknown as { kept: Element | null }).kept = document.querySelector(".gallery-tile")));
    const args = { path: `${CWD}/shots/mid.png` };
    const shot = picture(230, 180, 20);
    const parts = [{ kind: "toolCall", id: "call-mid", name: "read", args }];
    page.say({ type: "run.start" });
    page.say({ type: "message.start", role: "assistant", model: "t/m", parts });
    save("mid", "end", { ...reply, content: [{ type: "toolCall", id: "call-mid", name: "read", arguments: args }] });
    page.say({ type: "message.end", role: "assistant", entryId: "mid", stop: "ok", parts });
    page.say({ type: "tool.start", callId: "call-mid", name: "read", args });
    save("midr", "mid", { role: "toolResult", toolCallId: "call-mid", toolName: "read", content: [{ type: "text", text: "ok" }, shot], isError: false });
    page.say({ type: "tool.end", callId: "call-mid", name: "read", args, isError: false, output: "ok", images: [`data:image/png;base64,${shot.data}`] });
    await showInChat(page, "mid.png").waitFor({ timeout: 15_000 });
    assert.equal(await page.locator(".session-gallery .gallery-tile").count(), 4);
    assert.ok(await page.evaluate(() => (window as unknown as { kept: Element | null }).kept?.isConnected), "the tiles already there are kept");
    assert.ok((await jump(page, "mid.png")).src?.endsWith(shot.data), "the picture, still drawn by the run");

    // Three seconds of words: longer than any debounce, so a read per word, or per pause between them, would show.
    page.say({ type: "message.start", role: "assistant", model: "t/m", parts: [] });
    page.say({ type: "part.start", index: 0, kind: "text" });
    await page.waitForTimeout(3_000);
    const before = reads();
    for (let i = 0; i < 30; i++) {
      page.say({ type: "part.delta", index: 0, kind: "text", delta: `word ${i} ` });
      await page.waitForTimeout(100);
    }
    await page.waitForTimeout(3_000);
    assert.equal(reads(), before, "nothing was saved, so nothing is read");
    save("drawn", "midr", { ...reply, content: [{ type: "text", text: flow("Just drawn") }] });
    page.say({ type: "message.end", role: "assistant", entryId: "drawn", stop: "ok", parts: [{ kind: "text", text: flow("Just drawn") }] });
    await showInChat(page, "Just drawn").waitFor({ timeout: 15_000 });
    assert.match((await jump(page, "Just drawn")).text, /Just drawn/);

    // Behind another tab nothing is read; coming back brings what was missed.
    await page.locator("#session-tab-session").click();
    const away = reads();
    save("later", "drawn", { ...reply, content: [{ type: "text", text: flow("While away") }] });
    page.say({ type: "message.start", role: "assistant", model: "t/m", parts: [] });
    page.say({ type: "message.end", role: "assistant", entryId: "later", stop: "ok", parts: [{ kind: "text", text: flow("While away") }] });
    await page.locator('#transcript .md-vis:has-text("While away")').waitFor({ timeout: 15_000 });
    await page.waitForTimeout(3_000);
    assert.equal(reads(), away, "no read for a list nobody sees");
    await page.locator("#session-tab-gallery").click();
    await showInChat(page, "While away").waitFor({ timeout: 15_000 });
    assert.equal(reads(), away + 1, "one read catches up");

    page.say({ type: "run.settled" });
    await page.locator('#transcript .entry[data-entry^="drawn"]').waitFor({ timeout: 15_000 });
    assert.match((await jump(page, "mid.png")).entry, /^mid/, "and once it is saved history");
    assert.deepEqual(page.errors, []);
  } finally {
    await page.context().close();
  }
});

test("each of two drawings in one reply, more than a screen apart, is itself brought into view", async () => {
  const page = await open(1440);
  try {
    for (const title of ["First of two", "Second of two"]) {
      const seen = await jump(page, title);
      assert.match(seen.entry, /^two/);
      assert.ok(seen.text.includes(title) && !seen.text.includes("Paragraph"), "the drawing, not its reply");
    }
  } finally {
    await page.context().close();
  }
});

test("the viewer steps through every message's pictures, and its Show in Chat closes it and lands", async () => {
  const page = await open(1440);
  try {
    await page.locator(".session-gallery .gallery-thumb").first().click();
    const viewer = page.locator("dialog.lightbox[open]");
    assert.equal(await viewer.locator(".lightbox-count").innerText(), "1 / 3");
    await page.keyboard.press("ArrowRight");
    assert.match(await viewer.locator(".lightbox-caption").innerText(), /pay\.png/);
    assert.deepEqual(await viewer.locator(".lightbox-bar button").evaluateAll((b) => b.map((x) => x.getAttribute("aria-label") ?? x.textContent?.trim())), ["Show in Chat", "Close Image"]);
    const seen = await land(page, () => viewer.getByRole("button", { name: "Show in Chat" }).click());
    assert.match(seen.entry, /^s2/);
    assert.equal(await viewer.count(), 0);
  } finally {
    await page.context().close();
  }
});

test("a picture only named by its path is listed while it is on disk, shown, and landed on where it is named", async () => {
  const file = PATH.replace("aa.jsonl", "ac.jsonl");
  const folder = join(scratchAgentDir, "sova", "attachments", SESSION.id);
  mkdirSync(folder, { recursive: true });
  for (const name of ["sent", "made", "told"]) writeFileSync(join(folder, `${name}.png`), png(90, 60, [name.length * 9, 120, 60]));
  const on = (name: string) => join(folder, `${name}.png`);
  const rows: [string, object][] = [
    ["p1", { role: "user", content: [{ type: "text", text: `Look at ${on("sent")} and ${on("gone")}` }] }],
    ["p2", { role: "assistant", content: [{ type: "toolCall", id: "call-p2", name: "bash", arguments: { command: "node shoot.mjs" } }], provider: "t", model: "m", api: "t", stopReason: "toolUse" }],
    ["p2r", { role: "toolResult", toolCallId: "call-p2", toolName: "bash", content: [{ type: "text", text: `Saved ${on("made")}` }], isError: false }],
    ["p3", { role: "assistant", content: [{ type: "text", text: `It is at ${on("told")} now.` }], provider: "t", model: "m", api: "t", stopReason: "stop" }],
  ];
  copyFileSync(PATH, file);
  rows.forEach(([id, message], i) => appendFileSync(file, `${JSON.stringify({ type: "message", id, parentId: rows[i - 1]?.[0] ?? "end", timestamp: new Date(T0 + 9e6).toISOString(), message: { timestamp: 0, ...message } })}\n`));
  const page = await open(1440, { file });
  try {
    assert.equal(await page.locator(".session-gallery .gallery-tile").count(), 6, "three stored, three on disk, the one that is gone left out");
    await page.waitForFunction(() => [...document.querySelectorAll<HTMLImageElement>('.gallery-tile img[src*="/api/attachment"]')].filter((i) => i.naturalWidth > 0).length === 3);
    for (const [name, row] of [["sent", /^p1/], ["made", /^p2/], ["told", /^p3/]] as const) assert.match((await jump(page, `${name}.png`)).entry, row);
    assert.deepEqual(page.errors, []);
  } finally {
    await page.context().close();
  }
});

test("an item whose message isn't in the conversation on screen says so, and nothing moves", async () => {
  // The list still holds a message the chat has since dropped: the server has no such row to send.
  const stale = JSON.parse(LIGHT) as { items: TranscriptItem[] };
  stale.items.unshift({ id: "dropped", kind: "assistant-text", at, drawings: [{ kind: "flow", title: "Taken back" }] });
  const page = await open(390, { light: JSON.stringify(stale) });
  try {
    const top = () => page.locator("#transcript").evaluate((e) => e.scrollTop);
    const before = await top();
    await showInChat(page, "Taken back").click();
    await page.locator(".toast", { hasText: "That message isn't in the transcript on screen." }).waitFor({ timeout: 15_000 });
    assert.equal(await page.locator(".entry-jumped").count(), 0);
    assert.equal(await top(), before);
    assert.deepEqual(page.errors, []);
  } finally {
    await page.context().close();
  }
});

test("rows from an older host: tiles without a picture that still land, and no drawings listed", async () => {
  const page = await open(1440, { light: OLDER_LIGHT });
  try {
    assert.deepEqual(await sections(page), ["Images", "Files"]);
    assert.equal(await page.locator(".session-gallery .gallery-tile img").count(), 0);
    assert.match((await jump(page, "pay.png")).entry, /^s2/);
    assert.ok(!page.asked.some((p) => p.endsWith("/api/transcript/image")), "no picture is asked for");
    assert.deepEqual(page.errors, []);
  } finally {
    await page.context().close();
  }
});

test("a chat on another computer: its pictures come from there, and no file offers to open", async () => {
  const actions = (page: Page, file: string) => page.locator(".session-gallery .gallery-row", { hasText: file }).locator("button").evaluateAll((b) => b.slice(1).map((x) => x.getAttribute("aria-label")));
  const here = await open(1440);
  try {
    assert.deepEqual(await actions(here, "report.md"), ["Show in Chat: report.md"], "here a text document opens");
    assert.deepEqual(await actions(here, "handbook.pdf"), ["Copy Path: handbook.pdf", "Show in Chat: handbook.pdf"]);
    await here.locator(".session-gallery .gallery-row", { hasText: "report.md" }).locator(".gallery-open").click();
    await here.waitForFunction(() => document.querySelector(".toast"));
    assert.ok(here.asked.includes("/api/sessions/file"), "pressing it asks for the file");
  } finally {
    await here.context().close();
  }
  const page = await open(1440, { peer: "box" });
  try {
    for (const file of ["report.md", "handbook.pdf"]) assert.deepEqual(await actions(page, file), [`Copy Path: ${file}`, `Show in Chat: ${file}`]);
    const seen = await land(page, () => page.locator(".session-gallery .gallery-row", { hasText: "report.md" }).locator(".gallery-open").click());
    assert.match(seen.entry, /^s3/, "pressing the row leads to its place");
    await page.waitForFunction(() => [...document.querySelectorAll<HTMLImageElement>(".gallery-tile img")].some((i) => i.naturalWidth > 0));
    assert.ok(page.asked.includes("/peer/box/api/transcript/image"));
    assert.ok(!page.asked.some((p) => p.endsWith("/api/sessions/file")), "no file is asked for");
  } finally {
    await page.context().close();
  }
});

test("a chat with a Lookbook has its section first, with its designs, Open Creative Director, the removed ones and its page assets", async () => {
  const size = { w: 60, h: 40, bytes: 100 };
  const asset = { name: "a1", sha256: "0", source: "page", mime: "image/png", ext: "png", bytes: 100, width: 60, height: 40, small: size, full: size, describe: size, context: {}, addedAt: at, note: "The shop's front" };
  const page = await open(1440, { design: LOOKBOOK, assets: [asset] });
  try {
    await page.locator("#gallery-prototypes").waitFor();
    assert.deepEqual(await sections(page), ["Lookbook", "Images", "Drawings", "Files"]);
    const box = page.locator(".gallery-prototypes");
    assert.equal((await box.locator("#gallery-prototypes").innerText()).trim().toLowerCase(), "prototypes");
    assert.equal(await box.getByRole("button", { name: "Open Creative Director" }).count(), 1);
    assert.match(await box.innerText(), /Removed\s*·\s*1/);
    const images = page.locator(".design-page-assets");
    assert.match(await images.innerText(), /Page Assets · 1/i);
    assert.equal(await images.getByRole("link", { name: "Download a1" }).count(), 1);
    assert.deepEqual(page.errors, []);
  } finally {
    await page.context().close();
  }
});

// ---- A Lookbook's items lead to their run's card -------------------------------------------------

/** The chat with two Lookbook runs: run1's card up among its first messages, run2's at the end, after an earlier call for
    it that draws one line. */
const TWO_RUNS_FILE = PATH.replace("aa.jsonl", "ad.jsonl");
{
  const call = (id: string, parentId: string, runId: string) => [
    { type: "message", id, parentId, timestamp: at, message: { role: "assistant", content: [{ type: "toolCall", id: `call-${id}`, name: "lookbook", arguments: { action: "setup" } }], provider: "t", model: "m", api: "t", stopReason: "toolUse", timestamp: 0 } },
    { type: "message", id: `${id}r`, parentId: id, timestamp: at, message: { role: "toolResult", toolCallId: `call-${id}`, toolName: "lookbook", content: [{ type: "text", text: "A Lookbook is on its card." }], details: { designCard: { runId } }, isError: false, timestamp: 0 } },
  ];
  const lines = readFileSync(PATH, "utf8").trim().split("\n").map((l) => JSON.parse(l) as { id: string; parentId?: string | null });
  const early = lines.findIndex((l) => l.id === "q0");
  lines[early]!.parentId = "lb1r";
  lines.splice(early, 0, ...call("lb1", "olddraw", "run1"));
  lines.push(...call("lb2", "end", "run2"), ...call("lb3", "lb2r", "run2"));
  writeFileSync(TWO_RUNS_FILE, `${lines.map((l) => JSON.stringify(l)).join("\n")}\n`);
}
const later = new Date(T0 + 60_000).toISOString();
const TWO_RUNS = {
  ...LOOKBOOK,
  runs: [
    { id: "run1", setup: { brief: "A shop", models: [], directions: [] }, phase: "done", labels: ["A", "B"], images: ["a2"], createdAt: at },
    { id: "run2", setup: { brief: "A till", models: [], directions: [] }, phase: "done", labels: ["C"], createdAt: later },
  ],
  designs: [design("A"), design("B", { direction: "Loud", removed: { at, by: "user" } }), design("C", { direction: "Plain", runId: "run2" }), design("D", { direction: "Lost", runId: "run-gone" })],
} as unknown as DesignChatView;
const pageAsset = (name: string, source: string) => {
  const size = { w: 60, h: 40, bytes: 100 };
  return { name, sha256: name, source, mime: "image/png", ext: "png", bytes: 100, width: 60, height: 40, small: size, full: size, describe: size, context: {}, addedAt: at };
};
const TWO_RUNS_PAGE: Open = { file: TWO_RUNS_FILE, design: TWO_RUNS, assets: [pageAsset("a1", "page"), pageAsset("a2", "yours"), pageAsset("a3", "page")], captures: [{ id: "c1", runId: "run1", url: "https://shop.example/", at, names: ["a1"], skipped: [], notes: {}, signedIn: false, bytes: 1, ms: 1 }] };
/** Presses `what`'s Show in Chat in the Lookbook section, and which run's card is then in view and tinted. */
async function cardOf(page: Page, what: string): Promise<{ entry: string; card: string | null }> {
  await gallery(page);
  await page.waitForFunction(() => !document.querySelector(".entry-jumped"));
  await page.locator(".session-gallery").getByRole("button", { name: `Show in Chat: ${what}`, exact: true }).click();
  const el = await page.waitForSelector("#transcript .entry-jumped", { timeout: 15_000 });
  await page.waitForFunction((e) => {
    const view = document.querySelector("#transcript")!.getBoundingClientRect();
    const box = e.getBoundingClientRect();
    return box.height > 0 && box.top < view.bottom - 40 && box.bottom > view.top + 40;
  }, el, { timeout: 5_000 });
  assert.equal(await page.locator(".toast").count(), 0, "a landing says nothing");
  return el.evaluate((e) => ({ entry: e.closest<HTMLElement>("[data-entry]")?.dataset.entry ?? "", card: (e.matches(".design-card") ? e : e.querySelector(".design-card"))?.getAttribute("aria-label") ?? null }));
}

for (const width of [390, 1440]) {
  test(`at ${width}px: each design and page asset lands on its own run's full card, one of them not loaded yet`, async () => {
    const page = await open(width, TWO_RUNS_PAGE);
    try {
      await page.locator("#gallery-page-assets").waitFor();
      assert.equal(await page.locator('#transcript [data-entry^="lb1"]').count(), 0, "run1's card isn't loaded, or this proves nothing");
      assert.deepEqual(await cardOf(page, "A Quiet"), { entry: "lb1:0", card: "Lookbook: A shop" });
      assert.equal(await page.locator("#session-pane").isVisible(), width >= 1280);
      assert.deepEqual(await cardOf(page, "C Plain"), { entry: "lb3:0", card: "Lookbook: A till" }, "its newest call, not the earlier one-line row");
      await gallery(page);
      if (!(await page.locator(".design-tile[data-removed]").count())) await page.locator(".session-gallery .design-removed-fold").click();
      assert.equal((await cardOf(page, "B Loud")).entry, "lb1:0", "a removed one too");
      // Taken by run1's page capture; attached to run1; nothing recorded, so the newest run.
      for (const [name, entry] of [["a1", "lb1:0"], ["a2", "lb1:0"], ["a3", "lb3:0"]] as const) assert.equal((await cardOf(page, name)).entry, entry, name);
      await gallery(page);
      const box = await page.locator(".session-gallery").evaluate((e) => ({ sideways: e.scrollWidth - e.clientWidth, cut: [...e.querySelectorAll<HTMLElement>(".design-asset, .design-tile")].filter((x) => x.scrollHeight > x.clientHeight + 1).length }));
      assert.deepEqual(box, { sideways: 0, cut: 0 }, "nothing cut off, nothing scrolling sideways");
      assert.deepEqual(page.errors, []);
    } finally {
      await page.context().close();
    }
  });
}

test("a design whose run has no card in the conversation says so; a host that can't say which card is whose offers no jump", async () => {
  const page = await open(1440, TWO_RUNS_PAGE);
  try {
    await page.locator(".session-gallery").getByRole("button", { name: "Show in Chat: D Lost", exact: true }).click();
    await page.locator(".toast", { hasText: "That message isn't in the transcript on screen." }).waitFor({ timeout: 15_000 });
    assert.equal(await page.locator(".entry-jumped").count(), 0);
  } finally {
    await page.context().close();
  }
  const light = JSON.parse(await transcriptLight(TWO_RUNS_FILE, none, 2)) as { items: TranscriptItem[] };
  for (const it of light.items) delete it.tool?.designRun;
  const older = await open(1440, { ...TWO_RUNS_PAGE, light: JSON.stringify(light) });
  try {
    await older.locator("#gallery-page-assets").waitFor();
    assert.equal(await older.locator(".gallery-prototypes .design-tile").count(), 3, "its designs are listed");
    assert.equal(await older.locator(".gallery-prototypes .gallery-jump, .design-page-assets .gallery-jump").count(), 0);
    assert.ok((await older.locator(".gallery-tile .gallery-jump").count()) > 0, "other items keep theirs");
  } finally {
    await older.context().close();
  }
});
