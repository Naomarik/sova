// Run: pnpm test:int -- server/forms-memory-browser.integration.test.ts
// Desk 6 for Settings → Memory in a real browser: the one GET /api/settings/memory on open, Try Again recovering the
// stored path and the help's opening type, one shared /api/settings/delegate/options read feeding the picker and the
// couldn't-check banner (Check Again refetches that same route), the delegate catalog read once for both model rows,
// the banner gated on the form being loaded, and the help usable on a failed read and while the form is unread.
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { before, describe, test } from "node:test";
import type { Page } from "playwright-core";
import { formsBrowser, until } from "./forms-browser.test.helper";

const h = formsBrowser();
const skip = h.skip;
let page: Page;
let s: typeof h.s;
before(() => {
  ({ page, s } = h);
});

const DIALOG = '[role="dialog"]:has(#settings-foot-status)';
const dialog = () => page.locator(DIALOG);
const HAIKU = { backend: "claude-code", model: "claude-haiku-5-5", effort: "low" };
type Settings = { version: number; summarizer: { primary: typeof HAIKU; fallback: typeof HAIKU | null }; sizes: { uniichat: number; zoomable: number }; default?: { type: "uniichat" | "zoomable" } };
const settingsFile = () => join(s.agentDir, "mode-memory.json");
const seed = (settings: Settings) => writeFileSync(settingsFile(), JSON.stringify(settings));
const DEFAULTS: Settings = { version: 1, summarizer: { primary: HAIKU, fallback: null }, sizes: { uniichat: 128, zoomable: 32 } };

/** Requests the page makes while `run` runs, as "METHOD /path". */
async function requestsDuring(run: () => Promise<void>): Promise<string[]> {
  const seen: string[] = [];
  const onRequest = (r: import("playwright-core").Request) => {
    const u = new URL(r.url());
    if (u.pathname.startsWith("/api/")) seen.push(`${r.method()} ${u.pathname}`);
  };
  page.on("request", onRequest);
  try {
    await run();
  } finally {
    page.off("request", onRequest);
  }
  return seen;
}
const count = (seen: readonly string[], what: string) => seen.filter((r) => r === what).length;

/** A fresh page load, Settings open on Memory, both model rows drawn and its pickers ready. */
async function openMemory(): Promise<void> {
  await page.goto("about:blank");
  await page.goto(`${s.base}/#/settings/memory`);
  await dialog().waitFor({ state: "visible", timeout: 30_000 });
  await dialog().getByRole("tab", { name: /^Memory/ }).click();
  await dialog().locator('[data-item="memory.summarizer"]').waitFor({ state: "visible", timeout: 30_000 });
  await until("Memory's two model rows are drawn", async () => (await dialog().locator('[data-item="memory.fallback"]').count()) === 1);
}

describe("Settings → Memory desk 6 in a browser", { timeout: 180_000, skip }, () => {
  test("M1/M2 counts: opening Memory sends one GET /api/settings/memory, one shared /api/settings/delegate/options and one GET /api/settings/delegate for both model rows; no memory/options; save does one fresh memory GET and one PUT", async () => {
    seed(DEFAULTS);
    const opened = await requestsDuring(async () => {
      await openMemory();
      await until("Memory's picker lists its models", async () => (await dialog().locator('[id="setting-memory.summarizer-model"] option').count()) > 1);
      await until("Memory's backend labels are read", async () => (await dialog().locator('[id="setting-memory.summarizer-backend"] option').count()) >= 1);
    });
    assert.equal(count(opened, "GET /api/settings/memory"), 1, "one GET /api/settings/memory on open");
    assert.equal(count(opened, "GET /api/settings/delegate/options"), 1, "one shared delegate-options read for the picker and the offer");
    assert.equal(count(opened, "GET /api/settings/delegate"), 1, "one delegate catalog read for both model rows");
    assert.equal(count(opened, "GET /api/settings/memory/options"), 0, "no separate memory/options read");
    assert.equal(await dialog().locator('[data-item="memory.summarizer"]').count(), 1);
    assert.equal(await dialog().locator('[data-item="memory.fallback"]').count(), 1);

    // Leaving Memory and returning reads memory and the picker list once each again; the catalog labels stay cached.
    const again = await requestsDuring(async () => {
      await dialog().getByRole("tab", { name: /^General/ }).click();
      await dialog().getByRole("tab", { name: /^Memory/ }).click();
      await dialog().locator('[data-item="memory.summarizer"]').waitFor({ state: "visible", timeout: 30_000 });
      await until("Memory's picker lists its models on return", async () => (await dialog().locator('[id="setting-memory.summarizer-model"] option').count()) > 1);
    });
    assert.equal(count(again, "GET /api/settings/memory"), 1, "one GET /api/settings/memory on return");
    assert.equal(count(again, "GET /api/settings/delegate/options"), 1, "one shared delegate-options read on return");
    assert.equal(count(again, "GET /api/settings/delegate"), 0, "the delegate catalog labels are read once per page");

    // A save does the kit's fresh memory GET (rebase, main-chat ruling b) and one PUT.
    const saved = await requestsDuring(async () => {
      await dialog().locator('[id="setting-memory.size-uniichat"]').selectOption("64");
      await dialog().getByRole("button", { name: "Save Changes", exact: true }).click();
      await until("Memory saved", async () => ((await page.locator("#settings-foot-status").textContent()) ?? "").trim() === "Saved Memory.");
    });
    assert.equal(count(saved, "GET /api/settings/memory"), 1, "a save does its one fresh memory GET (the kit's rebase)");
    assert.equal(count(saved, "PUT /api/settings/memory"), 1, "and one PUT");
    assert.equal(count(saved, "GET /api/settings/delegate/options"), 0, "a save reads no model list");
  });

  test("M1: a failed read's Try Again recovers the stored path, Copy Path shows that path, and the help opens on the saved default type", async () => {
    seed({ ...DEFAULTS, default: { type: "zoomable" } });
    let fail = true;
    await page.route("**/api/settings/memory", (route) => {
      if (route.request().method() === "GET" && fail) return route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "EACCES /secret/mode-memory.json" }) });
      return route.continue();
    });
    try {
      await openMemory();
      await dialog().locator('[data-item="frame:memory#load-error"]').waitFor({ state: "visible", timeout: 15_000 });
      const stored = await dialog().locator('[data-item="frame:memory#stored-in"]').innerText();
      assert.match(stored.replace(/\s+/g, " "), /Stored in …\./, "the failed read draws the blank path");
      assert.equal(await dialog().getByRole("button", { name: "Copy Path" }).count(), 0, "no Copy Path before a read lands");
      fail = false;
      await dialog().getByRole("button", { name: "Try Again" }).click();
      await dialog().locator('[data-item="frame:memory#load-error"]').waitFor({ state: "hidden", timeout: 15_000 });
      await dialog().getByRole("button", { name: "Copy Path" }).waitFor({ state: "visible", timeout: 15_000 });
      const recovered = (await dialog().locator('[data-item="frame:memory#stored-in"]').innerText()).replace(/\s+/g, " ");
      assert.ok(!recovered.includes("Stored in …."), `the path recovered: ${recovered}`);
      assert.match(recovered, /mode-memory\.json/);
      // Copy Path copies the recovered path (the toast says so, and the clipboard holds it).
      await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
      await dialog().getByRole("button", { name: "Copy Path" }).click();
      await until("Copy Path's toast", async () => (await page.getByText("Copied the path.").count()) > 0);
      const clipboard = await page.evaluate(() => navigator.clipboard.readText());
      assert.match(clipboard, /mode-memory\.json$/, "Copy Path copies the recovered stored path");
      // The help opens on the saved default type (Zoomable), not UniiChat.
      await dialog().getByRole("button", { name: "How memory works" }).click();
      const card = page.locator(".help-card");
      await card.waitFor({ state: "visible" });
      assert.equal(await card.locator("[role=tab][aria-selected=true]").getAttribute("id"), "memory-help-tab-zoomable", "the help opens on the saved default type");
    } finally {
      await page.unroute("**/api/settings/memory");
    }
  });

  test("M2: the couldn't-check banner and Check Again follow /api/settings/delegate/options (the picker's read); memory/options failing alone does nothing", async () => {
    seed(DEFAULTS);
    // Failing the picker's route shows the banner; Check Again refetches that same route, clears it and fills the picker.
    let delegateOptionsFail = true;
    let optionGets = 0;
    await page.route("**/api/settings/delegate/options", (route) => {
      optionGets++;
      return delegateOptionsFail ? route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "down" }) }) : route.continue();
    });
    try {
      await openMemory();
      const banner = dialog().locator('[data-item="memory.summarizer#options-unchecked"]');
      await banner.waitFor({ state: "visible", timeout: 15_000 });
      assert.equal(await dialog().locator('[data-item="memory.summarizer#options-unchecked"]').count(), 1, "one couldn't-check banner");
      const bannerText = (await banner.innerText()).replace(/\s+/g, " ");
      assert.match(bannerText, /Couldn't check which models/, "the banner says the offered models couldn't be checked");
      assert.match(bannerText, /not verified/, "the banner says saved choices stay marked not verified");
      delegateOptionsFail = false;
      await banner.getByRole("button", { name: "Check Again" }).click();
      await banner.waitFor({ state: "hidden", timeout: 15_000 });
      await until("the picker's model list is filled after Check Again", async () => (await dialog().locator('[id="setting-memory.summarizer-model"] option').count()) > 1);
      assert.ok(optionGets >= 2, "Check Again re-read the same delegate-options route");
    } finally {
      await page.unroute("**/api/settings/delegate/options");
    }
    // memory/options failing alone is not the picker's read: no banner and the picker lists its models.
    let memoryOptionsGets = 0;
    await page.route("**/api/settings/memory/options", (route) => {
      memoryOptionsGets++;
      return route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "down" }) });
    });
    try {
      await openMemory();
      await until("the picker lists its models", async () => (await dialog().locator('[id="setting-memory.summarizer-model"] option').count()) > 1);
      assert.equal(await dialog().locator('[data-item="memory.summarizer#options-unchecked"]').count(), 0, "no banner from the unused memory/options route");
      assert.equal(memoryOptionsGets, 0, "Memory never requests memory/options");
    } finally {
      await page.unroute("**/api/settings/memory/options");
    }
  });

  test("M2 gate: when both the memory read and the picker's model list fail, only the load-error banner shows", async () => {
    seed(DEFAULTS);
    let failMemory = true;
    await page.route("**/api/settings/memory", (route) => (route.request().method() === "GET" && failMemory ? route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "boom" }) }) : route.continue()));
    await page.route("**/api/settings/delegate/options", (route) => route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "down" }) }));
    try {
      await openMemory();
      await dialog().locator('[data-item="frame:memory#load-error"]').waitFor({ state: "visible", timeout: 15_000 });
      assert.equal(await dialog().locator('[data-item="memory.summarizer#options-unchecked"]').count(), 0, "the options banner waits while the form is not loaded");
      // Try Again recovers the form; the still-broken picker list then shows its banner.
      failMemory = false;
      await dialog().getByRole("button", { name: "Try Again" }).click();
      await dialog().locator('[data-item="frame:memory#load-error"]').waitFor({ state: "hidden", timeout: 15_000 });
      await dialog().locator('[data-item="memory.summarizer#options-unchecked"]').waitFor({ state: "visible", timeout: 15_000 });
      assert.equal(await dialog().locator('[data-item="memory.summarizer#options-unchecked"]').count(), 1, "one options banner once the form loaded");
    } finally {
      await page.unroute("**/api/settings/memory");
      await page.unroute("**/api/settings/delegate/options");
    }
  });

  test("S2: the help stays usable on a failed read and while the form is unread", async () => {
    seed(DEFAULTS);
    // Failed read.
    await page.route("**/api/settings/memory", (route) => route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "boom" }) }));
    try {
      await openMemory();
      await dialog().locator('[data-item="frame:memory#load-error"]').waitFor({ state: "visible", timeout: 15_000 });
      const help = dialog().getByRole("button", { name: "How memory works" });
      assert.equal(await help.isDisabled(), false, "the help button is enabled on a failed read");
      await help.click();
      const card = page.locator(".help-card");
      await card.waitFor({ state: "visible" });
      await card.getByRole("tab", { name: "Zoomable compaction" }).click();
      assert.equal(await card.locator("[role=tab][aria-selected=true]").getAttribute("id"), "memory-help-tab-zoomable");
      await card.getByRole("button", { name: "Close" }).click();
      await card.waitFor({ state: "hidden" });
    } finally {
      await page.unroute("**/api/settings/memory");
    }
    // Unread (the read hangs): the help is enabled and opens while reading.
    await page.goto("about:blank");
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    let routeDone: Promise<unknown> | undefined;
    const hanging = async (route: import("playwright-core").Route) => {
      await held;
      routeDone = route.continue().catch(() => undefined);
      await routeDone;
    };
    await page.route("**/api/settings/memory", hanging);
    try {
      await page.goto(`${s.base}/#/settings/memory`);
      await dialog().waitFor({ state: "visible", timeout: 30_000 });
      await dialog().getByRole("tab", { name: /^Memory/ }).click();
      await dialog().locator('[data-item="memory.summarizer"]').waitFor({ state: "visible", timeout: 15_000 });
      const help = dialog().getByRole("button", { name: "How memory works" });
      await help.waitFor({ state: "visible", timeout: 15_000 });
      assert.equal(await help.isDisabled(), false, "the help button is enabled while the form is unread");
      await help.click();
      const card = page.locator(".help-card");
      await card.waitFor({ state: "visible" });
      await card.getByRole("button", { name: "Close" }).click();
      await card.waitFor({ state: "hidden" });
    } finally {
      release();
      await routeDone;
      await page.unroute("**/api/settings/memory").catch(() => undefined);
    }
  });

  test("rows-model layout: the model row's fieldset draws no box, its legend sits above its pickers, and its picker grid is three across at a wide panel and one column on a phone", async () => {
    seed(DEFAULTS);
    await openMemory();
    const grid = dialog().locator('[data-item="memory.summarizer"] .picker-grid');
    const selects = grid.locator("select");
    await until("the summarizer's three pickers are drawn", async () => (await selects.count()) === 3);
    const measure = () =>
      page.evaluate(() => {
        const row = document.querySelector<HTMLElement>('#settings-panel-memory [data-item="memory.summarizer"]')!;
        const legend = row.querySelector<HTMLElement>("legend")!;
        const gridEl = row.querySelector<HTMLElement>(".picker-grid")!;
        const rcs = getComputedStyle(row);
        const lcs = getComputedStyle(legend);
        const boxes = [...gridEl.querySelectorAll<HTMLElement>("select")].map((s) => {
          const b = s.getBoundingClientRect();
          return { left: Math.round(b.left), top: Math.round(b.top), width: Math.round(b.width), height: Math.round(b.height) };
        });
        const gr = gridEl.getBoundingClientRect();
        const lr = legend.getBoundingClientRect();
        return {
          border: [rcs.borderTopWidth, rcs.borderRightWidth, rcs.borderBottomWidth, rcs.borderLeftWidth],
          margin: [rcs.marginTop, rcs.marginRight, rcs.marginBottom, rcs.marginLeft],
          padding: [rcs.paddingTop, rcs.paddingRight, rcs.paddingBottom, rcs.paddingLeft],
          legendDisplay: lcs.display,
          legendBottom: lr.bottom,
          gridTop: gr.top,
          gridLeft: gr.left,
          gridRight: gr.right,
          gridWidth: gr.width,
          boxes,
        };
      });
    const wide = await measure();
    assert.deepEqual(wide.border, ["0px", "0px", "0px", "0px"], "the model row's fieldset has no border");
    assert.deepEqual(wide.margin, ["0px", "0px", "0px", "0px"], "the model row's fieldset has no margin");
    assert.deepEqual(wide.padding, ["0px", "0px", "0px", "0px"], "the model row's fieldset has no padding");
    assert.equal(wide.legendDisplay, "block", "the legend is drawn as a row label");
    assert.ok(wide.legendBottom <= wide.gridTop + 1, "the legend sits above its pickers");
    assert.equal(wide.boxes.length, 3, "the summarizer row draws its three pickers");
    assert.equal(new Set(wide.boxes.map((b) => b.top)).size, 1, `wide panel: the three pickers share one row (${JSON.stringify(wide.boxes)})`);
    assert.equal(new Set(wide.boxes.map((b) => b.left)).size, 3, "wide panel: the three pickers sit side by side");
    // A phone-width panel (under the container query's 620px): one column, the three pickers stacked and spanning it.
    await page.setViewportSize({ width: 390, height: 844 });
    try {
      await until(
        "the narrow panel stacks the three pickers",
        async () => {
          const m = await measure();
          return m.boxes.length === 3 && new Set(m.boxes.map((b) => b.left)).size === 1 && m.boxes[0]!.top < m.boxes[1]!.top && m.boxes[1]!.top < m.boxes[2]!.top;
        },
        10_000,
        async () => JSON.stringify(await measure()),
      );
      const narrow = await measure();
      assert.equal(new Set(narrow.boxes.map((b) => b.left)).size, 1, "narrow panel: the pickers are one column");
      assert.ok(narrow.boxes[0]!.top < narrow.boxes[1]!.top && narrow.boxes[1]!.top < narrow.boxes[2]!.top, "narrow panel: the pickers stack top to bottom");
      for (const b of narrow.boxes) {
        assert.ok(b.left >= narrow.gridLeft - 1 && b.left + b.width <= narrow.gridRight + 1, "a stacked picker stays inside the grid");
        assert.ok(b.width >= narrow.gridWidth - 2, `a stacked picker spans the column (${b.width} of ${narrow.gridWidth})`);
      }
    } finally {
      await page.setViewportSize({ width: 1440, height: 1000 });
    }
  });
});
