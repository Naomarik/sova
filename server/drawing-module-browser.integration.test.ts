// Sova's text and drawings on an extension's page (§app.extensions/drawings), end to end in a real browser: the built
// app's own /design/drawing.js on a throwaway server, an extension that is only a page, and a chat with the same text.
//   - The page is the guide's own example (docs/customization.md), as written there, so the example is run.
//   - Beside a chat, every kind in src/vis/registry.ts, each from the example its own guide file teaches (a new kind has
//     no entry here to forget: it is drawn or this fails), at a phone's and a desktop's width, light and dark: every
//     element of every block has the chat's place, size and look, inside a sandboxed frame too.
import assert from "node:assert/strict";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright-core";
import { LEFT_OUT } from "../src/drawing/left-out";
import { parseVis } from "../src/vis/parse";
import { KIND_WORDS, KINDS } from "../src/vis/registry";
import { builtApp } from "./built-app.test.helper";
import { until } from "./forms-browser.test.helper";
import { chooseBrowserTemp } from "./settings-browser-temp.test.helper";
import { startHermeticServer, type HermeticServer } from "./testing/hermetic-server";
import { discoverTourBrowser } from "./tours/browser";

const APP = await builtApp();
const ROOT = join(import.meta.dirname, "..");
const EXT = "drawing-demo";

/** The guide's example page, exactly as an author would copy it. */
const EXAMPLE = /### Sova's text and drawings on your page[\s\S]*?```html\n([\s\S]*?)^```$/m.exec(readFileSync(join(ROOT, "docs/customization.md"), "utf8"))![1]!;

/** One fence per kind, from the guide a model reads. */
const FENCES = (() => {
  const dir = join(ROOT, "pi-config/extensions/mode/vis");
  const text = readdirSync(dir).filter((f) => f.endsWith(".md")).map((f) => readFileSync(join(dir, f), "utf8")).join("\n");
  const out = new Map<string, string>();
  for (const [whole, kind, body] of text.matchAll(/^```vis ([a-z]+)\n([\s\S]*?)^```$/gm)) if (!out.has(kind!) && parseVis(kind!, body!).ok) out.set(kind!, whole!);
  // Its svg advice shows no whole fence.
  if (!out.has("svg")) out.set("svg", '```vis svg\ntitle: Dot\n<svg viewBox="0 0 80 40"><circle cx="40" cy="20" r="16" fill="var(--color-accent)"/></svg>\n```');
  return out;
})();
const HTML = "```vis html\ntitle: Counter\n<button id=\"b\">Count 0</button><script>let n=0;b.onclick=()=>b.textContent='Count '+(++n);try{parent.document.title='escaped'}catch{}</script>\n```";
for (const kind of KIND_WORDS) assert.ok(FENCES.has(kind) && !Object.hasOwn(LEFT_OUT, kind), `the guide has an example of vis ${kind} to draw`);
const SAMPLE = ["## Same text", "Some **words**, `code` and <b>no html</b>.", ...KIND_WORDS.map((k) => FENCES.get(k)!), HTML, "| a | b |\n|---|---|\n| 1 | 2 |", "```vis flow\n??? !!\n```", "```ts\nconst a: number = 1;\n```"].join("\n\n");

const temp = chooseBrowserTemp();
const skip = "skip" in temp ? temp.skip : undefined;
let s: HermeticServer;
let browser: Browser | undefined;
let ctx: BrowserContext;
let chatPath = "";
const keptTmpdir = process.env.TMPDIR;

/** A bare page of the extension's: the three stylesheets and the module on `window.sova`. */
const BLANK = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="/design/tokens.css"><link rel="stylesheet" href="/design/base.css"><link rel="stylesheet" href="/design/drawing.css"></head>
<body><main id="a"></main><section id="b"></section><script>window.failures = []; window.stored = []; const setItem = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { stored.push(k); setItem.call(this, k, v); }; addEventListener("error", (e) => e.message.startsWith("ResizeObserver loop") || failures.push(e.message)); addEventListener("unhandledrejection", (e) => failures.push(String(e.reason)));</script><script type="module">window.sova = await import("/design/drawing.js");</script></body></html>`;

function seedChat(agentDir: string, cwd: string): string {
  const at = Date.now() - 60_000;
  const iso = (k: number) => new Date(at + k * 1000).toISOString();
  const usage = { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
  const id = "0d2a4b6c-1111-4222-8333-444455556666";
  const lines = [
    { type: "session", version: 3, id, timestamp: iso(0), cwd },
    { type: "message", id: "e1", parentId: null, timestamp: iso(1), message: { role: "user", content: [{ type: "text", text: "Draw it" }], timestamp: at + 1000 } },
    { type: "message", id: "e2", parentId: "e1", timestamp: iso(2), message: { role: "assistant", content: [{ type: "text", text: SAMPLE }], provider: "mock", model: "m1", api: "openai-completions", usage, stopReason: "stop", timestamp: at + 2000 } },
  ];
  const dir = join(agentDir, "sessions", `--${cwd.replace(/^\//, "").replace(/\//g, "-")}--`);
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${iso(0).replace(/[:.]/g, "-")}_${id}.jsonl`);
  writeFileSync(file, `${lines.map((l) => JSON.stringify(l)).join("\n")}\n`);
  return file;
}

before(async () => {
  if (skip) return;
  process.env.TMPDIR = (temp as { dir: string }).dir;
  s = await startHermeticServer({
    env: { SOVA_DIST: APP },
    prepare: ({ agentDir, scratch, work }) => {
      const page = join(scratch, "ext", EXT, "page");
      mkdirSync(page, { recursive: true });
      writeFileSync(join(page, "index.html"), EXAMPLE);
      writeFileSync(join(page, "blank.html"), BLANK);
      mkdirSync(join(agentDir, "sova"), { recursive: true });
      // Already listed at the first start: approved as it stands (§app.extensions/loader, Already in use).
      writeFileSync(join(agentDir, "sova", "extensions.json"), JSON.stringify({ version: 1, extensions: [{ id: EXT, title: "Drawing Demo", needsContract: "1.28", folder: join(scratch, "ext", EXT), dist: page }] }));
      chatPath = seedChat(agentDir, work);
    },
  });
  browser = await chromium.launch({ executablePath: discoverTourBrowser(), headless: true, env: { ...process.env } });
  // Service workers stay allowed: blocking them is a script Playwright adds to every frame, and it throws in a sandboxed one.
  ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const { authCookieName } = await import("./auth");
  await ctx.addCookies([{ name: authCookieName(s.agentDir), value: s.token, url: s.base }]);
}, { timeout: 240_000 });

after(async () => {
  await browser?.close();
  await s?.stop();
  if (keptTmpdir === undefined) delete process.env.TMPDIR;
  else process.env.TMPDIR = keptTmpdir;
  if ("cleanup" in temp) temp.cleanup();
});

type Sova = typeof import("../src/drawing/drawing");
type Win = Window & { failures: string[]; stored: string[]; sova: Sova; drawn: import("../src/drawing/drawing").Drawn };

/** The extension's bare page, and what it asked for. */
async function blank(width = 1000): Promise<{ page: Page; asked: string[] }> {
  const page = await ctx.newPage();
  const asked: string[] = [];
  page.on("request", (r) => asked.push(new URL(r.url()).pathname));
  await page.setViewportSize({ width, height: 1000 });
  await page.goto(`${s.base}/ext/${EXT}/blank.html`);
  await page.waitForFunction(() => !!(window as unknown as Win).sova);
  return { page, asked };
}
/** What the page itself threw: a sandboxed frame's own errors (a script trying the wall) are not the page's, and the
    browser's notice that a resize takes another frame to settle is no error. */
const failures = (page: Page) => page.evaluate(() => (window as unknown as Win).failures);
/** What was written to the storage this page shares with Sova's own. */
const stored = (page: Page) => page.evaluate(() => (window as unknown as Win).stored);
const draw = (page: Page, text: string) => page.evaluate((t) => void ((window as unknown as Win).drawn = (window as unknown as Win).sova.drawMarkdown(document.getElementById("a")!, t)), text);
const update = (page: Page, text: string) => page.evaluate((t) => (window as unknown as Win).drawn.update(t), text);

type Part = { at: string; look: string; box: [number, number, number, number] };
/** Every element of a drawn body: what it is, how it looks, its text, and its place in its block; in its frames too. */
async function looks(page: Page, sel: string): Promise<{ figures: number; frames: number; parts: Part[] }> {
  const read = (root: Element): Part[] =>
    [...root.children].flatMap((block, i) => {
      const from = block.getBoundingClientRect();
      return [block, ...block.querySelectorAll("*")].map((e) => {
        const c = getComputedStyle(e);
        const b = e.getBoundingClientRect();
        const words = [...e.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.textContent!.trim()).join(" ");
        const kind = e.closest("figure")?.className ?? "";
        const look = [c.display, c.color, c.backgroundColor, c.fill, c.stroke, c.strokeWidth, c.fontSize, c.fontWeight, c.fontFamily, c.borderTopWidth, c.borderTopColor, c.borderRadius, c.opacity, c.maskImage].join("|");
        return { at: `block ${i} ${kind} <${e.tagName.toLowerCase()} ${e.getAttribute("class") ?? ""}> ${words}`, look, box: (b.width || b.height ? [b.x - from.x, b.y - from.y, b.width, b.height] : [0, 0, 0, 0]) as Part["box"] }; // nothing drawn is nowhere
      });
    });
  const body = page.locator(sel);
  const parts = await body.evaluate(read);
  const frames = await body.locator("iframe").elementHandles();
  for (const [n, el] of frames.entries()) {
    const frame = await el.contentFrame();
    const inside = (await frame?.locator("body").evaluate(read)) ?? [];
    if (!inside.length) parts.push({ at: `frame ${n} is blank`, look: "", box: [n, 0, 0, 0] });
    parts.push(...inside.map((p) => ({ ...p, at: `frame ${n} ${p.at}` })));
  }
  return { figures: await body.locator("figure.vis:not(:has(.vis-reserve, .vis-stub))").count(), frames: frames.length, parts };
}
/** How many colours a PNG has: a blank frame has one. */
const colours = (page: Page, png: string) =>
  page.evaluate(async (b64) => {
    const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
    const c = new OffscreenCanvas(image.width, image.height).getContext("2d")!;
    c.drawImage(image, 0, 0);
    return new Set(new Uint32Array(c.getImageData(0, 0, image.width, image.height).data.buffer)).size;
  }, png);
/** The first thing that isn't the same, or "": a place may differ by the pixel its rounding falls on. */
function difference(want: Part[], got: Part[]): string {
  for (let i = 0; i < Math.max(want.length, got.length); i++) {
    const [w, g] = [want[i], got[i]];
    if (!w || !g || w.at !== g.at || w.look !== g.look || w.box.some((v, k) => Math.abs(v - g.box[k]!) > 1)) return `in the chat ${JSON.stringify(w)}, on the page ${JSON.stringify(g)}`;
  }
  return "";
}

describe("the drawing module on an extension's page", { skip }, () => {
  test("the two files are served, revalidated and only they are", async () => {
    const get = (path: string, headers: Record<string, string> = {}) => fetch(`${s.base}${path}`, { headers: { "x-sova-token": s.token, ...headers } });
    for (const [name, type] of [["drawing.js", "text/javascript"], ["drawing.css", "text/css"]] as const) {
      const r = await get(`/design/${name}`);
      assert.equal(r.status, 200, name);
      assert.ok(r.headers.get("content-type")!.startsWith(type), name);
      assert.equal(r.headers.get("cache-control"), "no-cache");
      assert.equal(await r.text(), readFileSync(join(APP, "design", name), "utf8"));
      const again = await get(`/design/${name}`, { "if-none-match": r.headers.get("etag")! });
      assert.deepEqual([again.status, await again.text()], [304, ""]);
    }
    assert.equal((await get("/design/views.js")).status, 404);
    // Sova's own page never loads them: its list of its own files doesn't name them.
    assert.doesNotMatch(readFileSync(join(APP, "assets", "sova-chunks.json"), "utf8"), /design\/drawing/);
  });

  test("the guide's example runs as written, inside Sova, and wears Sova's theme as it changes", async () => {
    const page = await ctx.newPage();
    await page.goto(`${s.base}/#/ext/${EXT}`);
    const frame = page.frameLocator(`iframe[src*="/ext/${EXT}/"]`);
    await frame.locator("figure.vis-kind-timeline").waitFor({ timeout: 20_000 });
    assert.match(await frame.locator("#plan").innerText(), /The beta is next\./);
    await until("the example's own update", async () => /The beta is out\./.test(await frame.locator("#plan").innerText()));
    const colour = () => frame.locator("figure.vis").evaluate((e) => getComputedStyle(e).color);
    const dark = await colour();
    await page.evaluate(() => document.documentElement.setAttribute("data-theme", "light"));
    await until("the drawing on screen follows", async () => (await colour()) !== dark);
    await page.close();
  });

  test("beside a chat: every kind, block by block and element by element, on a phone and a desktop, light and dark", async () => {
    const figures = KIND_WORDS.length + 1; // and the counter
    const frames = KIND_WORDS.filter((k) => KINDS[k]!.framed).length + 1;
    for (const [width, height] of [[1440, 1000], [390, 844]] as const)
      for (const theme of ["dark", "light"] as const) {
        const name = `${width}-${theme}`;
        const chat = await ctx.newPage();
        await chat.setViewportSize({ width, height });
        await chat.addInitScript((mode) => {
          if (window === window.top) localStorage.setItem("sova:theme", JSON.stringify({ v: 2, mode })); // never in a sandboxed frame, where it throws
        }, theme);
        await chat.goto(`${s.base}/#/s/${encodeURIComponent(chatPath)}`);
        const body = ".message .message-body.md";
        await chat.locator(`${body} figure.vis`).first().waitFor({ timeout: 20_000 });
        // The page's text has no message frame: the same room is the width of the chat's own blocks.
        // (0 for a block the chat is just replacing as it opens.)
        let room = 0;
        await until("the chat's blocks have their width", async () => (room = await chat.locator(`${body} > .md-vis`).first().evaluate((e) => e.getBoundingClientRect().width)) > 200);

        const { page, asked } = await blank(width);
        await page.evaluate(([t, w]) => {
          document.documentElement.dataset.theme = t as string;
          document.getElementById("a")!.style.width = `${w}px`;
        }, [theme, room] as const);
        await draw(page, SAMPLE);
        const here = "#a .message-body.md";
        // A wireframe's arrows start where its words ended when it last measured, which may be before the font came
        // (in a chat as here): both measure again with the fonts in.
        for (const [p, at] of [[chat, body], [page, here]] as const) {
          await p.locator(`${at} iframe`).last().waitFor();
          await p.locator(at).evaluate(async (md: HTMLElement) => {
            const frame = () => new Promise((done) => requestAnimationFrame(() => setTimeout(done)));
            await document.fonts.ready;
            for (const width of ["calc(100% - 60px)", ""]) {
              md.style.width = width;
              await frame();
              await frame();
            }
          });
        }
        // Each side settles in its own time: a view arrives, a font loads, a frame reports its height.
        let why = "";
        await until(`${name}: the page is the chat's`, async () => {
          const [want, got] = [await looks(chat, body), await looks(page, here)];
          why = want.figures !== figures || want.frames !== frames ? `the chat drew ${want.figures} of ${figures} figures, ${want.frames} of ${frames} frames` : difference(want.parts, got.parts);
          return why === "";
        }, 20_000, async () => why);
        for (const frame of await page.locator(`${here} iframe`).all()) {
          assert.equal(await frame.getAttribute("sandbox"), "allow-scripts", "the frame's wall is the chat's");
          // The browser paints a frame a moment after it scrolls into view.
          await until(`${name}: a frame is painted`, async () => (await colours(page, (await frame.screenshot()).toString("base64"))) > 1, 10_000);
        }
        assert.equal(await page.title(), "", "a frame's script never reached the page");
        assert.ok((await page.evaluate(() => document.documentElement.scrollWidth)) <= width, "nothing widens the page");
        assert.deepEqual([...new Set(asked)].filter((p) => !/^\/(?:design|icons|fonts)\/|^\/ext\/|^\/favicon/.test(p)), [], "Sova is asked only for icons and fonts");
        assert.deepEqual([await failures(page), await stored(page)], [[], []]);
        await chat.close();
        await page.close();
      }
  });

  test("the reader's choices stay on this page: a chart's view is kept, and nothing is written to Sova's storage", async () => {
    const { page } = await blank();
    const kept = JSON.stringify({ aa: { view: "line", log: false, sort: true, pct: false } });
    await page.evaluate((v) => {
      sessionStorage.setItem("sova.vis.chart-views", v);
      (window as unknown as Win).stored.length = 0;
    }, kept);
    const text = `${FENCES.get("chart")!}\n\n${HTML}`;
    await draw(page, text);
    await page.frameLocator("#a iframe").locator("#b").waitFor();
    const views = page.locator("#a .vis-chart-view");
    await views.first().waitFor();
    const at = () => views.evaluateAll((all) => all.findIndex((v) => v.getAttribute("aria-checked") === "true"));
    const first = await at();
    const other = first === 0 ? 1 : 0;
    await views.nth(other).click();
    await until("the other view is picked", async () => (await at()) === other);
    await draw(page, "nothing");
    await draw(page, text);
    await views.first().waitFor();
    assert.equal(await at(), other, "drawn again, it keeps the view picked");
    assert.deepEqual(await stored(page), []);
    assert.equal(await page.evaluate(() => sessionStorage.getItem("sova.vis.chart-views")), kept);
    await page.close();
  });

  test("an outside link is an ordinary new tab in Sova's app window too, and its menu offers only what works here", async () => {
    const { page, asked } = await blank();
    await ctx.route("http://outside.test/**", (r) => r.fulfill({ contentType: "text/html", body: "outside" }));
    const network = { id: "wifi", kind: "trusted", label: "Wi-Fi", host: "192.0.2.7", aliases: [], scheme: "http", carried: [5001] };
    await page.route("**/api/links/networks", (r) => r.fulfill({ json: { sovaPort: 1, networks: [network], copies: [5001, 5002].map((port) => ({ port, state: "running" })), here: null } }));
    await page.evaluate(() => {
      const real = window.matchMedia.bind(window);
      window.matchMedia = (q) => (q.includes("display-mode") ? ({ matches: false } as MediaQueryList) : real(q)); // Sova's app window
    });
    await draw(page, "[out](http://outside.test/x) and [reachable](http://localhost:5001/) and [not yet](http://localhost:5002/)");
    const [tab] = await Promise.all([ctx.waitForEvent("page", { timeout: 10_000 }), page.locator("#a a").first().click()]);
    await tab.waitForLoadState();
    assert.equal(tab.url(), "http://outside.test/x");
    await tab.close();
    const rows = async (link: number) => {
      const answered = page.waitForResponse("**/api/links/networks");
      await page.locator("#a a").nth(link).click({ button: "right" });
      await answered;
      const menu = page.locator(".action-menu:popover-open");
      await menu.waitFor();
      const labels = await menu.locator(".popover-item-label").allInnerTexts();
      await page.keyboard.press("Escape");
      return labels;
    };
    assert.deepEqual(await rows(0), ["Open Link", "Copy Link", "Copy Link Text"]);
    await until("the networks are read", async () => (await rows(1)).includes("Open on Wi-Fi"));
    assert.deepEqual(await rows(2), ["Open Link", "Copy Link", "Copy Link Text"], "no row that would have to make the copy reachable");
    assert.equal(await page.locator(".toast").count(), 0);
    assert.deepEqual(asked.filter((p) => /links\/(?:open|reach)/.test(p)), []);
    assert.deepEqual(await failures(page), []);
    await page.close();
  });

  test("a page that empties or replaces its body keeps the toasts, the image viewer and the link menu", async () => {
    const { page } = await blank();
    const text = `![dot](data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==)\n\n\`\`\`ts\nconst a = 1;\n\`\`\`\n\n[out](http://outside.test/x)`;
    const works = async (what: string) => {
      const quick = { timeout: 3000 };
      const say = async (e: unknown) => assert.fail(`${what}: ${String(e)} ${JSON.stringify(await failures(page))}`);
      await page.locator("button.thumb").click(quick);
      await page.locator("dialog.lightbox[open] .lightbox-img").waitFor(quick).catch(say);
      await page.getByRole("button", { name: "Close Image" }).click(quick);
      await page.locator("a[target=_blank]").click({ button: "right", ...quick });
      await page.locator(".action-menu:popover-open").waitFor(quick).catch(say);
      await page.locator(".toast").evaluateAll((all) => all.forEach((t) => t.setAttribute("data-old", "")));
      await page.getByRole("menuitem", { name: /^Copy Link:/ }).click(quick);
      await page.locator(".toast-stack .toast:not([data-old])").waitFor(quick).catch(say);
      assert.deepEqual(await page.evaluate(() => [document.querySelectorAll(".toast-stack").length, document.querySelectorAll("dialog.lightbox").length, document.querySelectorAll(".action-menu").length]), [1, 1, 1], what);
      assert.deepEqual(await failures(page), [], what);
    };
    const onBody = () => page.evaluate((t) => void ((window as unknown as Win).drawn = (window as unknown as Win).sova.drawMarkdown(document.body, t)), text);
    await onBody();
    await works("the body itself");
    await onBody();
    await works("the body again");
    await page.evaluate(() => (window as unknown as Win).drawn.destroy());
    assert.deepEqual(await page.evaluate(() => [document.querySelectorAll(".sova-drawing, main, section").length, document.body.childElementCount]), [0, 1], "destroy empties the body but for the region");
    await onBody();
    await works("after destroy");
    // The page's own doing, around a drawing that stays: no call of ours follows.
    await page.evaluate(() => {
      const kept = document.querySelector(".sova-drawing")!;
      document.body.replaceChildren(kept);
    });
    await works("a body the page replaced");
    await page.evaluate(() => {
      const kept = document.querySelector(".sova-drawing")!;
      const body = document.createElement("body");
      body.append(kept);
      document.body.replaceWith(body);
    });
    await works("a new body");
    // Emptied while the viewer is open.
    await page.locator("button.thumb").click();
    await page.locator("dialog.lightbox[open]").waitFor();
    await page.evaluate((t) => {
      document.body.innerHTML = "<main id=a></main>";
      (window as unknown as Win).sova.drawMarkdown(document.getElementById("a")!, t);
    }, text);
    await works("emptied with the viewer open");
    // Gone between the press and what it says.
    await page.evaluate(() => {
      const w = window as unknown as Win & { say(): void };
      navigator.clipboard.writeText = () => new Promise((done) => (w.say = done));
    });
    await until("the toasts are gone", async () => (await page.locator(".toast").count()) === 0, 20_000);
    await page.locator(".md-code-copy").click();
    await page.locator("a[target=_blank]").click({ button: "right" });
    await page.getByRole("menuitem", { name: /^Copy Link:/ }).click();
    await page.evaluate(() => {
      document.body.replaceChildren(document.getElementById("a")!);
      (window as unknown as Win & { say(): void }).say();
    });
    await page.locator(".toast-stack .toast").waitFor({ timeout: 3000 });
    await page.close();
  });

  test("what it adds to the page takes no room, and a toast sits above the page's own layers", async () => {
    const { page } = await blank();
    // A page laid out by its body, with a rule for every child of it.
    await page.addStyleTag({ content: "body { display: flex; flex-direction: column; justify-content: space-between; gap: 40px; height: 100vh; margin: 0 } body > div { padding: 30px; min-height: 0; border: 5px solid } #a { position: fixed; inset: 0; z-index: 7; overflow: auto } #b { height: 50px }" });
    await page.evaluate(() => {
      const top = document.createElement("header");
      top.textContent = "top";
      document.body.prepend(top);
    });
    const layout = () => page.evaluate(() => [...["header", "#b"].map((q) => JSON.stringify(document.querySelector(q)!.getBoundingClientRect())), document.documentElement.scrollHeight, document.documentElement.scrollWidth]);
    const before = await layout();
    await draw(page, "```ts\nconst a = 1;\n```");
    assert.deepEqual(await layout(), before);
    await page.locator("#a .md-vis, #a .md-code").first().waitFor();
    // A toast, and the layout while it shows.
    await draw(page, FENCES.get("flow")!);
    await page.getByRole("button", { name: "Source" }).click();
    await page.getByRole("button", { name: "Copy source" }).click();
    await page.locator(".toast").waitFor();
    assert.ok(await page.locator(".toast-body").evaluate((e) => {
      const b = e.getBoundingClientRect();
      return !!document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)?.closest(".toast");
    }), "the toast is on top");
    assert.deepEqual(await layout(), before);
    await page.close();
  });

  test("update keeps an unchanged drawing's state, a second draw replaces the first, destroy empties", async () => {
    const { page } = await blank();
    const flow = FENCES.get("flow")!;
    await draw(page, `one\n\n${HTML}\n\n${flow}`);
    const frame = page.frameLocator("#a iframe");
    await frame.locator("#b").click();
    await update(page, `two\n\n${HTML}\n\n${flow}`);
    assert.match(await page.locator("#a").innerText(), /^two/);
    assert.equal(await frame.locator("#b").innerText(), "Count 1", "the frame was never rebuilt");
    // Source and Copy speak through the page's one set of regions.
    await page.locator("#a figure.vis-kind-flow").getByRole("button", { name: "Source" }).click();
    await page.locator("#a figure.vis-kind-flow .vis-source").waitFor();
    await page.locator("#a figure.vis-kind-flow").getByRole("button", { name: "Copy source" }).click();
    await page.locator(".toast-stack .toast").waitFor();
    // Another element, then the first again through a new call: the old handle draws nothing more.
    await page.evaluate(() => {
      const w = window as unknown as Win & { first: Win["drawn"] };
      w.first = w.drawn;
      w.sova.drawMarkdown(document.getElementById("b")!, "elsewhere");
      w.drawn = w.sova.drawMarkdown(document.getElementById("a")!, "again");
      w.first.update("stale");
      w.first.destroy();
    });
    assert.deepEqual([await page.locator("#a").innerText(), await page.locator("#b").innerText()], ["again", "elsewhere"]);
    const count = () => page.evaluate(() => document.body.childElementCount);
    const before = await count();
    await page.evaluate(() => {
      const w = window as unknown as Win;
      for (let i = 0; i < 5; i++) w.sova.drawMarkdown(document.getElementById("a")!, `n ${i}`).destroy();
      w.drawn.update("gone");
    });
    assert.equal(await page.locator("#a").evaluate((e) => e.childNodes.length), 0);
    assert.equal(await count(), before, "nothing piles up in the page");
    assert.deepEqual(await failures(page), []);
    await page.close();
  });

  test("nothing in the text throws, or becomes the page's own markup", async () => {
    const { page } = await blank();
    const nasty = ["<img src=x onerror=\"document.title='run'\">", "<script>document.title='run'</script>", "[x](javascript:document.title='run')", "```vis svg\n<svg viewBox=\"0 0 9 9\" onload=\"parent.document.title='run'\"><script>parent.document.title='run'</script></svg>\n```", "```vis tour\nx\n```", "```vis acme.map\nx\n```", "```vis"];
    for (const t of [...nasty, nasty.join("\n\n"), ""]) await draw(page, t);
    await draw(page, nasty.join("\n\n"));
    await page.evaluate(() => (window as unknown as Win).drawn.update(null as unknown as string));
    await draw(page, nasty.join("\n\n"));
    await page.locator("#a iframe").waitFor();
    assert.equal(await page.title(), "");
    assert.equal(await page.locator("#a script, #a img, #a svg, #a a[href^=javascript]").count(), 0);
    assert.match(await page.locator("#a").innerText(), /a tour plays from its chat[\s\S]*drawn only in a chat/);
    assert.deepEqual(await failures(page), []);
    await page.close();
  });

  test("a drawing whose own code throws shows its source, and the rest is drawn", async () => {
    const { page } = await blank();
    // The code drawing asks its marks through this as it draws; nothing else in the text does.
    await page.evaluate(() => {
      const some = Array.prototype.some;
      Array.prototype.some = function (this: unknown[], ...args: Parameters<typeof some>) {
        if ((this[0] as { note?: string } | undefined)?.note === "boom") throw new Error("a view's bug");
        return some.apply(this, args);
      } as typeof some;
    });
    await draw(page, 'before\n\n```vis code\nlang: ts\nmark 1 "boom"\n---\nconst x = 1;\n```\n\nafter');
    await page.locator("#a .md-vis-error").waitFor();
    assert.match((await page.locator("#a").innerText()).replace(/\s+/g, " "), /^before .*const x = 1;.*Couldn't draw this vis code block, so here is its source\. after$/i);
    await update(page, "fine again");
    assert.equal(await page.locator("#a").innerText(), "fine again");
    assert.deepEqual(await failures(page), []);
    await page.close();
  });

  test("a link into Sova opens in the whole tab, from inside the extension's frame", async () => {
    const page = await ctx.newPage();
    await page.goto(`${s.base}/#/ext/${EXT}`);
    const el = await page.waitForSelector(`iframe[src*="/ext/${EXT}/"]`);
    const frame = (await el.contentFrame())!;
    await frame.goto(`${s.base}/ext/${EXT}/blank.html`);
    await frame.waitForFunction(() => !!(window as unknown as Win).sova);
    await frame.evaluate(() => void (window as unknown as Win).sova.drawMarkdown(document.getElementById("a")!, "[usage](#/usage)"));
    await frame.locator("#a a").click();
    await until("Sova's own page moved", async () => new URL(page.url()).hash === "#/usage");
    await page.close();
  });
});
