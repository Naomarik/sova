// The mode menu's browser files' shared harness (profile-menu-, mode-menu-late-answer-browser.integration.test.ts): one
// Chrome per file against a throwaway server signed in to a stand-in Claude, on the built-in Claude profile with no
// default chosen, and the menu's parts by name. Not a test file: each of them imports it.
import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { after, before } from "node:test";
import { chromium, type Browser, type Page } from "playwright-core";
import { builtApp } from "./built-app.test.helper";
import { until } from "./forms-browser.test.helper";
import { chooseBrowserTemp } from "./settings-browser-temp.test.helper";
import { startHermeticServer, type HermeticServer } from "./testing/hermetic-server";
import { discoverTourBrowser } from "./tours/browser";

const APP = await builtApp();
/** The file's server and signed-in page, there once its `before` ran. */
export let s: HermeticServer;
export let page: Page;

/** Registers before/after for one file; answers why it skips (no short writable temp dir), else undefined. */
export function modeMenuBrowser(): string | undefined {
  const temp = chooseBrowserTemp();
  const skip = "skip" in temp ? temp.skip : undefined;
  const keptTmpdir = process.env.TMPDIR;
  let browser: Browser | undefined;

  before(async () => {
    if (skip) return;
    process.env.TMPDIR = (temp as { dir: string }).dir;
    s = await startHermeticServer({
      extensions: ["claude-code"],
      env: { SOVA_DIST: APP },
      // No stand-in profile and no default chosen: the sentinel home's Claude login gives the built-in Claude profile.
      prepare: ({ agentDir }) => {
        for (const f of ["subagent-profiles.json", "subagent-profiles-default.json"]) rmSync(join(agentDir, f));
      },
    });
    browser = await chromium.launch({ executablePath: discoverTourBrowser(), headless: true, env: { ...process.env } });
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: "block" });
    const { authCookieName } = await import("./auth");
    await ctx.addCookies([{ name: authCookieName(s.agentDir), value: s.token, url: s.base }]);
    page = await ctx.newPage();
  }, { timeout: 180_000 });

  after(async () => {
    await browser?.close();
    await s?.stop();
    if (keptTmpdir === undefined) delete process.env.TMPDIR;
    else process.env.TMPDIR = keptTmpdir;
    if ("cleanup" in temp) temp.cleanup();
  });
  return skip;
}

export const api = async (method: string, path: string, body?: unknown) => {
  const r = await fetch(`${s.base}${path}`, { method, headers: { "x-sova-token": s.token, "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const json = (await r.json()) as Record<string, unknown>;
  assert.ok(r.ok, `${method} ${path}: ${JSON.stringify(json).slice(0, 400)}`);
  return json;
};
export const trigger = () => page.locator(".mode-trigger");
export const menu = () => page.locator(".mode-menu:popover-open");
export const foot = () => menu().locator(".mode-menu-foot-line");
export const footButton = (name: string) => menu().locator(".mode-menu-foot").getByRole("button", { name, exact: true });
export const profileRow = () => menu().locator("#mode-action-profile, [id$='mode-action-profile']").first();
export const row = (id: string) => menu().locator(`[id$="mode-radio-${id}"], [id$="mode-check-${id}"]`);
export const footSays = (text: string) => until(`the foot says "${text}"`, async () => (await foot().innerText()).replace(/\s+/g, " ").includes(text), 15_000, async () => foot().innerText());

/** A new chat in a plain folder, open on the page; answers the modes it started in, as the server holds them, once its
    trigger names the same ones. */
export async function newChat(): Promise<string> {
  const made = (await api("POST", "/api/sessions", { cwd: s.work })) as { path: string };
  await page.goto("about:blank"); // never the last chat's menu
  await page.goto(`${s.base}/#/s/${encodeURIComponent(made.path)}`);
  let modes = "";
  await until("the trigger names the modes the server holds", async () => {
    const at = (await api("GET", `/api/mode?path=${encodeURIComponent(made.path)}`)) as { mode: string; minorModes: string[] };
    modes = [at.mode, ...at.minorModes].join(" · ");
    return (await trigger().getAttribute("aria-label", { timeout: 1000 })) === `Mode: ${modes}`;
  }, 30_000, async () => `${modes}; ${(await page.locator("body").innerText()).slice(0, 600)}`);
  return modes;
}
export const openMenu = async () => {
  await trigger().click();
  await until("the profile row names Claude", async () => (await profileRow().innerText()).includes("Claude"));
};
export const readsYours = (want: boolean, why = "") =>
  until(`the Profile row ${want ? "reads Yours" : "has no chip"}${why && `: ${why}`}`, async () => ((await profileRow().textContent())!.includes("Yours")) === want && (await footButton("Reset to Defaults").count()) === (want ? 1 : 0), 15_000, async () => `${await profileRow().innerText()} / ${await foot().innerText()}`);
/** Pick a row and wait for its check. */
export const turnOn = async (id: string) => {
  await row(id).click();
  await until(`${id} is on`, async () => (await row(id).getAttribute("aria-checked")) === "true");
};
