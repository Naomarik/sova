// Run: pnpm test:int -- server/forms-themes-browser.integration.test.ts
// Settings → Themes' card grid in Chrome (Themes-owned; the Forms in a browser harness is forms-browser.test.helper.ts):
// today's picking on the same cards through Kit 146's CompositeGrid — a click picks and saves exactly once, Left/Right
// wrap, Up/Down step one rendered row and stop at the edges, Home/End reach the first and last usable card, broken
// files stay listed disabled with their reason and are skipped by the keyboard; the cards keep today's marks,
// swatches and Aa 0x1F sample in the theme's own faces. A broken file and a user theme with its own faces are seeded
// into the throwaway server's themes folder before the first page load.
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { before, describe, test } from "node:test";
import type { Page } from "playwright-core";
import { formsBrowser, until } from "./forms-browser.test.helper";

const h = formsBrowser();
const skip = h.skip;
let page: Page;
let s: typeof h.s;

before(async () => {
  ({ page, s } = h);
  if (!s) return;
  const dir = join(s.agentDir, "sova", "themes");
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, "mine.json"),
    JSON.stringify({
      name: "Mine",
      extends: "dark",
      colors: { accent: "#123456", bg: "#101018", surface: "#181822", "status-error": "#aa2222", ink: "#f0f0f0" },
      typography: { "font-body": '"Georgia", serif', "font-mono": '"Courier New", monospace' },
    }),
  );
  writeFileSync(join(dir, "zz-broken.json"), '{ "name": "Broken", ');
  // Count the browser-theme store's writes: one write per pick, never two.
  await page.addInitScript(() => {
    const w = globalThis as unknown as { __themeWrites?: number; __themeHooked?: boolean };
    w.__themeWrites = 0;
    if (w.__themeHooked) return;
    w.__themeHooked = true;
    const orig = Storage.prototype.setItem;
    Storage.prototype.setItem = function (this: Storage, key: string, value: string) {
      if (key === "sova:theme") w.__themeWrites = (w.__themeWrites ?? 0) + 1;
      return orig.call(this, key, value);
    };
  });
});

const writes = () => page.evaluate(() => (globalThis as unknown as { __themeWrites?: number }).__themeWrites ?? 0);
const resetWrites = () => page.evaluate(() => void ((globalThis as unknown as { __themeWrites: number }).__themeWrites = 0));
const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem("sova:theme") ?? "null") as { dark?: { id?: string } | null } | null);
const darkId = async () => (await stored())?.dark?.id ?? null;
const section = (slot: "dark" | "light") => page.locator(`[data-section="${slot}-themes"]`);
const card = (slot: "dark" | "light", key: string) => section(slot).locator(`[data-grid-option="${key}"]`);
const radio = (slot: "dark" | "light", key: string) => card(slot, key).locator('input[type="radio"]');
const usableCards = (slot: "dark" | "light") => section(slot).locator('label[data-grid-option]:has(input[type="radio"])');
const usableKeys = (slot: "dark" | "light") => usableCards(slot).evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.gridOption ?? ""));
const columns = (slot: "dark" | "light") =>
  usableCards(slot).evaluateAll((els) => {
    const tops = els.map((e) => (e as HTMLElement).offsetTop);
    const first = tops[0];
    let n = 0;
    for (const t of tops) {
      if (t === first) n++;
      else break;
    }
    return Math.max(1, n);
  });

async function open(): Promise<void> {
  await page.goto("about:blank");
  await page.goto(`${s.base}/#/settings/themes`);
  await page.waitForSelector('[data-section="dark-themes"] [data-grid-choice="themes.dark"]', { timeout: 20_000 });
  await page.waitForSelector('[data-section="dark-themes"] [data-grid-option="dark"] input[type="radio"]', { timeout: 20_000 });
  await page.waitForTimeout(300);
}

describe("Settings → Themes in a browser: the card grid", { timeout: 240_000, skip }, () => {
  test("the cards carry today's marks, swatches, the Aa 0x1F sample in the theme's own faces and the listed broken file", async () => {
    await open();
    assert.equal(await section("dark").locator("[aria-readonly]").count(), 0, "the cards are not aria-readonly");
    const keys = section("dark").locator('[data-item="themes.files#keys"][role="radiogroup"]');
    assert.equal(await keys.count(), 1, "the dark list is the declared radiogroup carrying the keys mark");
    assert.equal(await keys.getAttribute("data-grid-choice"), "themes.dark");
    assert.equal(await keys.getAttribute("aria-label"), "Dark theme");
    const darkCard = card("dark", "dark");
    assert.equal(await darkCard.getAttribute("data-item"), "themes.dark#dark");
    const body = darkCard.locator('[data-item="themes.files#swatches"]');
    assert.equal(await body.count(), 1, "the usable card's body wrapper carries the swatches mark");
    assert.equal(await body.locator('[data-item="themes.files#built-in"]').count(), 1, "a built-in card's body carries the nested built-in mark");
    assert.equal(await body.locator(".settings-theme-swatch").count(), 5, "five swatches");
    const builtInText = (await body.textContent()) ?? "";
    assert.match(builtInText, /Aa\s*0x1F/);
    assert.match(builtInText, /Dark base · Built-in/);
    const mine = card("dark", "mine");
    assert.match((await mine.getAttribute("title")) ?? "", /mine\.json$/);
    const mineBody = mine.locator('[data-item="themes.files#swatches"]');
    assert.equal(await mineBody.locator('[data-item="themes.files#user-file"]').count(), 1, "a user card's body carries the nested user-file mark");
    assert.match((await mineBody.textContent()) ?? "", /Dark base · User/);
    const face = await mineBody.locator(".settings-theme-font-sample").evaluate((el) => getComputedStyle(el).fontFamily);
    assert.match(face, /Georgia/, `the text sample renders in the theme's own face (got ${face})`);
    const mono = await mineBody.locator(".settings-theme-font-sample .mono").evaluate((el) => getComputedStyle(el).fontFamily);
    assert.match(mono, /Courier New/, `the mono sample renders in the theme's own face (got ${mono})`);
    // The broken file stays listed last, disabled, with its reason and spoken suffix, and no radio.
    const broken = card("dark", "zz-broken");
    assert.equal(await broken.count(), 1, "the broken file stays listed");
    assert.equal(await broken.getAttribute("data-disabled"), "true");
    assert.equal(await broken.locator('input[type="radio"]').count(), 0, "a broken card has no radio");
    assert.equal(await broken.locator('[data-item="themes.files#broken"]').count(), 1);
    const brokenText = (await broken.textContent()) ?? "";
    assert.match(brokenText, /zz-broken\.json/);
    assert.match(brokenText, /We couldn't read this theme\./);
    assert.match(brokenText, /, can't be used/);
    assert.match((await broken.getAttribute("title")) ?? "", /zz-broken\.json$/);
    // One roving tab stop per list; the broken card is no tab stop.
    for (const slot of ["dark", "light"] as const) {
      const stops = section(slot).locator('label[data-grid-option] input[type="radio"][tabindex="0"]');
      assert.equal(await stops.count(), 1, `${slot}: one roving tab stop`);
    }
    assert.equal(await card("dark", "zz-broken").getAttribute("tabindex"), null);
  });

  test("a click picks once, arrows step by row and column, Home/End reach the ends, and broken cards are skipped", async () => {
    await open();
    const keys = await usableKeys("dark");
    assert.ok(keys.length >= 6, `enough cards to step: ${keys.length}`);
    assert.equal(keys[keys.length - 1], "mine", "the user file is the last usable dark card; the broken file follows it");
    const cols = await columns("dark");
    assert.ok(cols >= 2, `the desktop grid has columns: ${cols}`);
    assert.equal(await darkId(), null, "nothing stored yet: the built-in Dark is checked");
    assert.equal(await radio("dark", "dark").isChecked(), true);

    // A click picks through the field's own pick and saves exactly once.
    await resetWrites();
    await card("dark", "dracula").click();
    await until("the click picks Dracula", async () => (await radio("dark", "dracula").isChecked()) && (await darkId()) === "dracula");
    assert.equal(await writes(), 1, "one save for the click");
    await page.waitForTimeout(250);
    assert.equal(await writes(), 1, "still one save once the click settled");
    assert.equal(
      await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--color-surface").trim()),
      "#363848",
      "the picked theme paints at once",
    );

    // Left/Right step one usable card and wrap; each move picks and saves once.
    await radio("dark", "dracula").focus();
    let at = keys.indexOf("dracula");
    await resetWrites();
    await page.keyboard.press("ArrowRight");
    at = (at + 1) % keys.length;
    await until(`Right picks ${keys[at]}`, async () => (await darkId()) === keys[at]);
    assert.equal(await writes(), 1, "one save for ArrowRight");
    await resetWrites();
    await page.keyboard.press("ArrowLeft");
    at = (at - 1 + keys.length) % keys.length;
    await until(`Left picks ${keys[at]}`, async () => (await darkId()) === keys[at]);
    assert.equal(await writes(), 1, "one save for ArrowLeft");

    // Home: first card. Down: one rendered row (cols cards on); Up: back; Up at the top row stops with no save.
    await resetWrites();
    await page.keyboard.press("Home");
    await until("Home picks the first card", async () => (await darkId()) === keys[0]);
    assert.equal(await writes(), 1, "one save for Home");
    await resetWrites();
    await page.keyboard.press("ArrowDown");
    await until(`Down picks ${keys[cols]}`, async () => (await darkId()) === keys[cols]);
    assert.equal(await writes(), 1, "one save for ArrowDown");
    await resetWrites();
    await page.keyboard.press("ArrowUp");
    await until("Up returns to the first card", async () => (await darkId()) === keys[0]);
    assert.equal(await writes(), 1, "one save for ArrowUp");
    await resetWrites();
    await page.keyboard.press("ArrowUp");
    await page.waitForTimeout(150);
    assert.equal(await writes(), 0, "Up at the top row saves nothing");
    assert.equal(await darkId(), keys[0]);

    // End: the last usable card, skipping the broken file listed after it; Down there stops with no save.
    await resetWrites();
    await page.keyboard.press("End");
    await until("End picks the last usable card", async () => (await darkId()) === keys[keys.length - 1]);
    assert.equal(await darkId(), "mine", "End lands on the last usable card, never the broken one");
    assert.equal(await writes(), 1, "one save for End");
    await resetWrites();
    await page.keyboard.press("ArrowDown");
    await page.waitForTimeout(150);
    assert.equal(await writes(), 0, "Down at the bottom row saves nothing");

    // Left wraps from the first to the last usable card, never the broken one.
    await resetWrites();
    await page.keyboard.press("Home");
    await until("Home picks the first card again", async () => (await darkId()) === keys[0]);
    await resetWrites();
    await page.keyboard.press("ArrowLeft");
    await until("Left wraps to the last usable card", async () => (await darkId()) === "mine");
    assert.equal(await writes(), 1);

    // Phone: one column, so Down steps one card.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => localStorage.removeItem("sova:theme"));
    await open();
    assert.equal(await columns("dark"), 1, "one column at 390");
    assert.equal(await radio("dark", "dark").isChecked(), true);
    const phoneKeys = await usableKeys("dark");
    await radio("dark", "dark").focus();
    await resetWrites();
    await page.keyboard.press("ArrowDown");
    await until("Down steps one card in one column", async () => (await darkId()) === phoneKeys[1]);
    assert.equal(await writes(), 1, "one save for the phone row step");
  });
});
