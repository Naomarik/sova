// Run: pnpm test:int server/shown-labels-browser.integration.test.ts
// The labels an extension shows on sessions, measured in a real browser against a throwaway server. In the open session's head the line is the head's own
// last line, across its whole width under the title, folder and chips, at every width; a later value gives way first;
// a head with none is today's; Focus hides it. On the Agents board a row's "No project" and "No branch" go the moment
// its labels arrive (the same items its line draws), its folder stays (a remote one as target:folder, the whole path on
// hover), and a row with none keeps both. Chrome or Chromium must be installed.
// Measured on the tree before this behaviour: the head's line sat inside the title block (starting 28px above the row's
// end, 485px wide at 1440 beside a 414px remote chip, every value cut), and the board row read "No project · <Sova's
// storage folder>" and "No branch" beside the labels: the first and last tests fail there.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { createServer, type Server, type ServerResponse } from "node:http";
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
const EXT = "boxes";
// A target whose name alone makes the head's remote chip some 400px wide, and values longer than a narrow head.
const TARGET = "kim--fix-rounding-in-the-checkout-totals";
const REMOTE_CWD = "/home/dev/work/web-shop";
const LABELS = { project: "web-shop-storefront", branch: "fix-rounding-in-the-checkout-totals", box: TARGET };
const SHOW = {
  show: [
    { key: "project", name: "Project", on: ["row", "head"] },
    { key: "branch", name: "Branch", on: ["row", "head"] },
    { key: "box", name: "Box", on: ["head"] },
  ],
};

const temp = chooseBrowserTemp();
const skip = "skip" in temp ? temp.skip : undefined;
const keptTmpdir = process.env.TMPDIR;
let s: HermeticServer;
let browser: Browser | undefined;
let api: Server | undefined;
/** The extension keeps its answers while held, so a page draws its rows first and the labels arrive later. */
let held = false;
const waiting: ServerResponse[] = [];
const answer = (res: ServerResponse) => res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(SHOW));
const release = () => {
  held = false;
  for (const res of waiting.splice(0)) answer(res);
};
const paths = { labelled: "", plain: "", remoteCwd: "" };

before(async () => {
  if (skip) return;
  process.env.TMPDIR = (temp as { dir: string }).dir;
  api = createServer((req, res) => {
    if (!(req.url ?? "").endsWith("/screens/labels")) return void res.writeHead(200, { "content-type": "application/json" }).end("{}");
    if (held) waiting.push(res);
    else answer(res);
  });
  await new Promise<void>((r) => api!.listen(0, "127.0.0.1", r));
  const apiBase = `http://127.0.0.1:${(api.address() as AddressInfo).port}`;
  s = await startHermeticServer({
    env: { SOVA_DIST: APP },
    prepare: ({ agentDir, scratch, work }) => {
      const folder = join(scratch, "ext", EXT);
      mkdirSync(folder, { recursive: true });
      writeFileSync(join(folder, "index.html"), `<!doctype html><title>${EXT}</title>`);
      const state = join(agentDir, "sova");
      mkdirSync(state, { recursive: true });
      const put = (name: string, value: unknown) => writeFileSync(join(state, name), JSON.stringify(value));
      put("extensions.json", { version: 1, extensions: [{ id: EXT, title: "Boxes", folder, dist: folder, api: apiBase, screens: ["labels"] }] });
      // A remote session's folder here is Sova's placeholder for the target's folder (src/lib/remote-session.ts).
      paths.remoteCwd = join(scratch, ".pi/agent/sova/targets", TARGET) + REMOTE_CWD;
      const chat = (title: string, cwd: string, k: number) => {
        const id = randomUUID();
        const at = (n: number) => new Date(Date.now() - 600_000 + k * 1000 + n).toISOString();
        const dir = join(agentDir, "sessions", `--${cwd.replace(/^\//, "").replace(/\//g, "-")}--`);
        mkdirSync(dir, { recursive: true });
        const lines = [
          { type: "session", version: 3, id, timestamp: at(0), cwd },
          { type: "session_info", id: "e1", parentId: null, timestamp: at(1), name: title },
          { type: "message", id: "e2", parentId: "e1", timestamp: at(2), message: { role: "user", content: [{ type: "text", text: title }], timestamp: Date.parse(at(2)) } },
        ];
        const path = join(dir, `${at(0).replace(/[:.]/g, "-")}_${id}.jsonl`);
        writeFileSync(path, `${lines.map((l) => JSON.stringify(l)).join("\n")}\n`);
        return { id, path };
      };
      const labelled = chat("Fix checkout rounding", paths.remoteCwd, 1);
      const plain = chat("Tidy the price list", work, 2);
      paths.labelled = labelled.path;
      paths.plain = plain.path;
      put("web-sessions.json", [labelled.id, plain.id]);
      put("session-labels.json", { version: 1, sessions: { [labelled.id]: { [EXT]: LABELS } } });
    },
  });
  browser = await chromium.launch({ executablePath: discoverTourBrowser(), headless: true, env: { ...process.env } });
}, { timeout: 240_000 });

after(async () => {
  release();
  await browser?.close();
  await s?.stop();
  api?.close();
  if (keptTmpdir === undefined) delete process.env.TMPDIR;
  else process.env.TMPDIR = keptTmpdir;
  if ("cleanup" in temp) temp.cleanup();
});

async function opened(hash: string, width: number, store: Record<string, string> = {}): Promise<Page> {
  const ctx = await browser!.newContext({ viewport: { width, height: 900 }, reducedMotion: "reduce" });
  await ctx.addInitScript((kept: Record<string, string>) => {
    if (navigator.serviceWorker) navigator.serviceWorker.register = () => new Promise(() => {});
    for (const [k, v] of Object.entries(kept)) localStorage.setItem(k, v);
  }, store);
  const { authCookieName } = await import("./auth");
  await ctx.addCookies([{ name: authCookieName(s.agentDir), value: s.token, url: s.base }]);
  const page = await ctx.newPage();
  await page.goto(`${s.base}/${hash}`);
  return page;
}
const sessionHash = (path: string) => `#/s/${encodeURIComponent(path)}`;

type Box = { left: number; right: number; top: number; bottom: number; height: number };
/** The open session's head, its labels line and the head's first chip, as the browser lays them out. */
const headLayout = (page: Page) =>
  page.evaluate(() => {
    const box = (e: Element | null): Box | null => {
      if (!e) return null;
      const r = e.getBoundingClientRect();
      return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, height: r.height };
    };
    const head = document.querySelector(".app-main > .session-head");
    const line = document.querySelector(".shown-labels-head");
    const items = [...document.querySelectorAll(".shown-labels-head .shown-labels-item")];
    return {
      innerWidth,
      head: box(head),
      headEdge: head ? getComputedStyle(head).borderBottomWidth : null,
      /** The row's own bottom padding and least height, which it gives up only while a labels line follows it. */
      headRow: head ? `${getComputedStyle(head).paddingBottom} ${getComputedStyle(head).minHeight}` : null,
      line: box(line),
      lineShown: !!line && getComputedStyle(line).display !== "none",
      firstChip: box(head?.querySelector(":scope > .chip") ?? null),
      /** Each value cut with its ellipsis. */
      cut: items.map((i) => i.scrollWidth > i.clientWidth + 0.5),
      words: line?.textContent ?? "",
    };
  });

describe("labels on sessions in a browser", { timeout: 240_000, skip }, () => {
  test("the head: its own last line, across the head's whole width, under the chips; a later value gives way first", async () => {
    for (const width of [1440, 768, 390]) {
      const page = await opened(sessionHash(paths.labelled), width);
      try {
        await page.locator(".shown-labels-head").waitFor({ timeout: 30_000 });
        const m = await headLayout(page);
        assert.equal(m.innerWidth, width);
        const head = m.head!;
        const line = m.line!;
        // Under the row, edge to edge with it: the head's last line, not a line inside the title block beside the chips.
        assert.ok(Math.abs(line.top - head.bottom) < 1, `${width}: the line starts where the row ends (${line.top} vs ${head.bottom})`);
        assert.ok(Math.abs(line.left - head.left) < 1 && Math.abs(line.right - head.right) < 1, `${width}: the line spans the head (${JSON.stringify({ line, head })})`);
        if (width === 1440) {
          // Wider than the title block could ever be: it reaches under the remote chip, and every value shows whole.
          assert.ok(m.firstChip && line.right > m.firstChip.left, `the line reaches past the first chip's left edge (${JSON.stringify(m.firstChip)})`);
          assert.deepEqual(m.cut, [false, false, false], m.words);
          assert.equal(m.headEdge, "0px", "the head's bottom edge moved to the line");
          assert.ok(head.height + line.height < 90, `about today's height (${head.height} + ${line.height})`);
        } else {
          // Too long for the head: once one value is cut, every later one is too (the last gives way first).
          assert.ok(m.cut.at(-1), `${width}: the last value is cut (${JSON.stringify(m.cut)})`);
          assert.ok(m.cut.every((c, i) => !c || m.cut.slice(i).every(Boolean)), `${width}: later values cut first (${JSON.stringify(m.cut)})`);
        }
      } finally {
        await page.context().close();
      }
    }
  });

  test("a head with no labels is today's: no line, its own edge and height; Focus hides the line", async () => {
    const plain = await opened(sessionHash(paths.plain), 1440);
    try {
      await plain.locator(".app-main > .session-head .session-head-title").waitFor({ timeout: 30_000 });
      // The labelled session's line would have come with the same page's list; this one carries none.
      await plain.waitForTimeout(500);
      const m = await headLayout(plain);
      assert.equal(m.line, null, "no line in the page");
      assert.equal(m.headEdge, "1px");
      assert.equal(m.headRow, "8px 56px", "the row keeps its own padding and least height");
    } finally {
      await plain.context().close();
    }
    const focus = await opened(sessionHash(paths.labelled), 1440, { "sova:focus": "true" });
    try {
      await focus.locator(".shown-labels-head").waitFor({ state: "attached", timeout: 30_000 });
      await until("Focus on", async () => (await focus.locator('.app[data-focus="on"]').count()) === 1);
      const m = await headLayout(focus);
      assert.equal(m.lineShown, false, "hidden in Focus");
      assert.equal(m.headEdge, "1px", "the head keeps its own edge in Focus");
    } finally {
      await focus.context().close();
    }
  });

  test("the board: labels arriving after the first draw take \"No project\" and \"No branch\" off that row only", async () => {
    held = true;
    const page = await opened("#/agents", 1440);
    try {
      const row = (title: string) => page.locator(".board-row", { hasText: title });
      const read = (title: string) =>
        row(title).evaluate((r) => ({
          where: r.querySelector(".board-where")?.textContent?.trim() ?? null,
          whereTitle: r.querySelector(".board-where")?.getAttribute("title") ?? null,
          labels: !!r.querySelector(".shown-labels-row"),
          noBranch: !!r.querySelector(".psess-nobranch"),
        }));
      await row("Fix checkout rounding").waitFor({ timeout: 30_000 });
      await until("the page asked for the labels", async () => waiting.length > 0);
      const remoteFolder = `${TARGET}:${REMOTE_CWD}`;
      // Drawn before the labels came: Sova's own words, and the remote folder as the head says it.
      assert.deepEqual(await read("Fix checkout rounding"), { where: `No project · ${remoteFolder}`, whereTitle: paths.remoteCwd, labels: false, noBranch: true });
      release();
      await until("the labels line drawn", async () => (await read("Fix checkout rounding")).labels);
      assert.deepEqual(await read("Fix checkout rounding"), { where: remoteFolder, whereTitle: paths.remoteCwd, labels: true, noBranch: false });
      // A row with none is exactly as it was.
      const plain = await read("Tidy the price list");
      assert.match(plain.where ?? "", /^No project · /);
      assert.equal(plain.labels, false);
      assert.equal(plain.noBranch, true);
    } finally {
      release();
      await page.context().close();
    }
  });
});
