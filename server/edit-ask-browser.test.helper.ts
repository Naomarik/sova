// The world of server/edit-ask.integration.fixture.ts with a browser on it: a whole Sova, on this tree's build, whose
// extension list isn't named, so an extension's changed code reads Changed there as on a person's computer. For the tests
// that see a refused edit in a page (edit-allow-browser and extension-update-browser .integration.test.ts).
import { after, before } from "node:test";
import { chromium, type Browser, type Page } from "playwright-core";
import { authCookieName } from "./auth";
import { builtApp } from "./built-app.test.helper";
import { startWorld, type Chat, type World } from "./edit-ask.integration.fixture";
import { chooseBrowserTemp } from "./settings-browser-temp.test.helper";
import { discoverTourBrowser } from "./tours/browser";

const APP = await builtApp();

export interface BrowserWorld {
  /** Why the file skips (no short writable temp dir), else undefined. */
  skip: string | undefined;
  w: World;
  /** A page of its own on that chat, a phone below 768 px; its rows are there. */
  open(c: Chat, width: number): Promise<Page>;
}

/** Registers before/after: call it once, at a file's top. */
export function browserWorld(): BrowserWorld {
  const temp = chooseBrowserTemp();
  const keptTmpdir = process.env.TMPDIR;
  let browser: Browser | undefined;
  const b = { skip: "skip" in temp ? temp.skip : undefined } as BrowserWorld;
  before(async () => {
    if ("skip" in temp) return;
    process.env.TMPDIR = temp.dir;
    b.w = await startWorld({ env: { SOVA_DIST: APP, SOVA_EXTENSIONS_FILE: "" } });
    browser = await chromium.launch({ executablePath: discoverTourBrowser(), headless: true, env: { ...process.env } });
  }, { timeout: 240_000 });
  after(async () => {
    await browser?.close();
    await b.w?.s.stop();
    if (keptTmpdir === undefined) delete process.env.TMPDIR;
    else process.env.TMPDIR = keptTmpdir;
    if ("cleanup" in temp) temp.cleanup();
  });
  b.open = async (c, width) => {
    const phone = width < 768;
    const ctx = await browser!.newContext({ viewport: { width, height: phone ? 844 : 950 }, hasTouch: phone, isMobile: phone, reducedMotion: "reduce", serviceWorkers: "block" });
    await ctx.addCookies([{ name: authCookieName(b.w.s.agentDir), value: b.w.s.token, url: b.w.s.base }]);
    const page = await ctx.newPage();
    page.setDefaultTimeout(30_000);
    // The page's feed, open and joined: what the server says from here on reaches it.
    const joined = new Promise<void>((r) => page.on("websocket", (ws) => void (ws.url().includes("feed=sessions") && ws.on("framereceived", () => r()))));
    await page.goto(`${b.w.s.base}/#/s/${encodeURIComponent(c.path)}`);
    await page.locator(".entry").first().waitFor({ timeout: 45_000 });
    await joined;
    return page;
  };
  return b;
}
