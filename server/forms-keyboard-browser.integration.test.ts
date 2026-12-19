// Run: pnpm test:int -- server/forms-keyboard-browser.integration.test.ts
// Chrome for Settings → Keyboard (desk 6 fixes): K1 the naming form (focus/select on open, typing, Enter only from
// the box, Enter on Cancel creates nothing, Escape cancels); K2 key rows keep the same element and focus across a
// key save and a search keystroke, and recording stops when the set switches; K3 a failed save is drawn once in
// today's words with no raw reason (key save, Reset All Keys, Delete Set); S1 starting one item closes the others;
// S2 Delete Set's confirm card sits full width below the actions without stretching them; S3 Reset All Keys focuses
// its confirm and Undo, and Cancel returns focus to the opener. In the "forms" group (scripts/test-groups.mjs).
import assert from "node:assert/strict";
import { test, before } from "node:test";
import { formsBrowser, until } from "./forms-browser.test.helper";
import type { Page } from "playwright-core";

const h = formsBrowser({ width: 1440, height: 960 });
const skip = h.skip;
let page: Page;
let base: string;
before(() => {
  if (skip) return;
  page = h.page;
  base = h.s.base;
});

type KSet = { id: string; name: string; defaults: Record<string, unknown>; overrides: Record<string, string | null> };
const DEFAULT_SET: KSet = { id: "default", name: "Default", defaults: {}, overrides: {} };
const LAPTOP_SET: KSet = { id: "laptop", name: "Laptop", defaults: {}, overrides: { "session.new": "Alt+Y" } };

/** Puts the server's keyboard sets to `sets` (revision from the route), clears the browser pick/remembered keys, and opens Keyboard. */
async function openWith(sets: KSet[]): Promise<void> {
  await page.goto("about:blank");
  await page.goto(`${base}/#/settings/keyboard`);
  await page.locator(".settings-modal").waitFor({ timeout: 30_000 });
  const put = await page.evaluate(async (next) => {
    const get = await fetch("/api/settings/keybindings");
    const body = (await get.json()) as { revision?: number };
    const res = await fetch("/api/settings/keybindings", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ revision: body.revision ?? 0, document: { sets: next } }),
    });
    localStorage.removeItem("sova:keyboard-set");
    localStorage.removeItem("sova:keyboard-keys");
    return { ok: res.ok, status: res.status, text: await res.text() };
  }, sets);
  assert.ok(put.ok, `openWith PUT failed: ${put.status} ${put.text}`);
  await page.goto(`${base}/?k=${Date.now()}#/settings/keyboard`, { waitUntil: "domcontentloaded" });
  await page.locator('#settings-panel-keyboard [data-item="keyboard.set"] select').waitFor({ timeout: 30_000 });
  await page.waitForFunction(() => !document.querySelector('#settings-panel-keyboard [aria-busy="true"]'), null, { timeout: 20_000, polling: "raf" });
}

const SEL = {
  name: "#kb-set-name",
  pick: '#settings-panel-keyboard [data-item="keyboard.set"] select',
  newSet: '#settings-panel-keyboard [data-item="keyboard.new-set#start"]',
  rename: '#settings-panel-keyboard [data-item="keyboard.rename-set"]',
  cancelNaming: '#settings-panel-keyboard [data-item="keyboard.new-set#cancel"]',
  deleteOpen: '#settings-panel-keyboard [data-item="keyboard.delete-set"] button',
  deleteConfirm: '#settings-panel-keyboard [data-item="keyboard.delete-set#confirm"]',
  resetOpen: '#settings-panel-keyboard [data-item="keyboard.reset-all"] button',
  resetConfirm: '#settings-panel-keyboard [data-item="keyboard.reset-all#confirm"]',
  search: '#settings-panel-keyboard [data-item="frame:keyboard#search"] input',
  row: (id: string) => `#settings-panel-keyboard [data-item="keyboard.sets#${id}"]`,
};

test("K1: naming opens focused with its text selected, typing works, Enter only submits from the box, Enter on Cancel creates nothing, Escape cancels", { timeout: 60_000, skip }, async () => {
  await openWith([DEFAULT_SET, LAPTOP_SET]);
  let puts = 0;
  const onReq = (r: import("playwright-core").Request) => {
    if (r.method() === "PUT" && r.url().includes("/api/settings/keybindings")) puts++;
  };
  page.on("request", onReq);
  try {
    // New Set: the box is focused and selected, and typing without clicking lands in it.
    await page.locator(SEL.newSet).click();
    await page.locator(SEL.name).waitFor();
    await until("New Set focuses the name box", () => page.evaluate((sel) => document.activeElement === document.querySelector(sel), SEL.name));
    await page.keyboard.type("Desk K1");
    assert.equal(await page.inputValue(SEL.name), "Desk K1", "typing lands in the focused box without clicking it");
    await page.locator(SEL.cancelNaming).click();
    await until("Cancel closes naming", async () => (await page.locator(SEL.name).count()) === 0);

    // Rename Set: the box is focused with the existing name selected.
    await page.locator(SEL.rename).click();
    await page.locator(SEL.name).waitFor();
    await until("Rename Set focuses the name box", () => page.evaluate((sel) => document.activeElement === document.querySelector(sel), SEL.name));
    const selected = await page.evaluate((sel) => {
      const el = document.activeElement as HTMLInputElement;
      return el === document.querySelector(sel) && el.selectionStart === 0 && el.selectionEnd === el.value.length && el.value.length > 0;
    }, SEL.name);
    assert.ok(selected, "opening the naming form selects the existing name");
    await page.keyboard.press("Escape");
    await until("Escape closes naming", async () => (await page.locator(SEL.name).count()) === 0);

    // Enter on the focused Cancel button creates nothing and sends no request.
    await page.locator(SEL.newSet).click();
    await page.locator(SEL.name).waitFor();
    await page.fill(SEL.name, "Never Made");
    await page.locator(SEL.cancelNaming).focus();
    const before = puts;
    await page.keyboard.press("Enter");
    await page.waitForTimeout(250);
    assert.equal(puts, before, "Enter on Cancel sends no request");
    const names = await page.evaluate((sel) => [...((document.querySelector(sel) as HTMLSelectElement)?.options ?? [])].map((o) => o.textContent), SEL.pick);
    assert.ok(!names.includes("Never Made"), "Enter on Cancel creates no set");
    assert.equal(await page.locator(SEL.name).count(), 0, "Enter on Cancel activates Cancel and closes naming");

    // Enter in the name box submits and creates the set.
    await page.locator(SEL.newSet).click();
    await page.locator(SEL.name).waitFor();
    await page.fill(SEL.name, "Desk K1");
    const beforeOk = puts;
    await page.keyboard.press("Enter");
    await until("Enter in the name box saves the set", async () => puts > beforeOk);
    await until("the new set is in the picker", () => page.evaluate((sel) => [...((document.querySelector(sel) as HTMLSelectElement)?.options ?? [])].some((o) => o.textContent === "Desk K1"), SEL.pick));
  } finally {
    page.off("request", onReq);
  }
});

test("K2: a key save and a search keystroke keep the same row element and focus; switching the set stops recording", { timeout: 60_000, skip }, async () => {
  await openWith([DEFAULT_SET, LAPTOP_SET]);
  const row = SEL.row("session.new");
  await page.locator(row).scrollIntoViewIfNeeded();
  await page.evaluate((sel) => ((document.querySelector(sel) as HTMLElement & { __mark?: string }).__mark = "row"), row);
  // Record a free chord on New session; the same row element keeps focus.
  const keyBtn = page.locator(`${row} button.kb-key`).first();
  await keyBtn.click();
  await page.keyboard.press("Alt+J");
  await until("the recorded key saves and shows", async () => ((await page.locator(`${row} button.kb-key`).first().innerText()) ?? "").includes("Alt+J"), 8_000);
  const afterSave = await page.evaluate((sel) => {
    const el = document.querySelector(sel) as (HTMLElement & { __mark?: string }) | null;
    return { same: el?.__mark === "row", focusInRow: !!document.activeElement?.closest(sel), focusedTag: document.activeElement?.tagName };
  }, row);
  assert.equal(afterSave.same, true, "a key save keeps the same row element (outside For keyed by group name)");
  assert.equal(afterSave.focusInRow, true, `focus stays on the row's key button across a save (was ${afterSave.focusedTag})`);

  // Typing in search keeps the row element and the search box's focus.
  const search = page.locator(SEL.search);
  await search.focus();
  await search.pressSequentially("new", { delay: 30 });
  const afterSearch = await page.evaluate((sel) => {
    const el = document.querySelector(sel) as (HTMLElement & { __mark?: string }) | null;
    return { same: el?.__mark === "row", focusSearch: document.activeElement === document.querySelector(sel.replace("keyboard.sets#session.new", "frame:keyboard#search") + " input") };
  }, row);
  assert.equal(afterSearch.same, true, "a search keystroke keeps the same row element");
  const searchFocused = await page.evaluate((sel) => document.activeElement === document.querySelector(sel), SEL.search);
  assert.equal(afterSearch.focusSearch || searchFocused, true, "typing in search keeps focus in the search box");
  await search.fill("");

  // Recording ends when the set switches (programmatic select change: no focus leaves the row).
  await page.locator(`${row} button.kb-key`).first().click();
  await until("the key recorder listens", () => page.evaluate((sel) => document.querySelector(`${sel} button.kb-key`)?.getAttribute("aria-pressed") === "true", row));
  await page.evaluate((sel) => {
    const pick = document.querySelector(sel) as HTMLSelectElement;
    pick.value = "laptop";
    pick.dispatchEvent(new Event("change", { bubbles: true }));
  }, SEL.pick);
  await until("recording ends when the set switches", () => page.evaluate((sel) => document.querySelector(`${sel} button.kb-key`)?.getAttribute("aria-pressed") !== "true", row), 8_000);
});

test("K3: a failed save is drawn once in today's words with no raw reason, for a key save, Reset All Keys and Delete Set", { timeout: 60_000, skip }, async () => {
  let failPut = false;
  const route = async (r: import("playwright-core").Route) => {
    if (r.request().method() === "PUT" && failPut) await r.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "disk full." }) });
    else await r.continue();
  };
  await page.route("**/api/settings/keybindings", route);
  const failureOnce = async (what: string) => {
    await page.locator('#settings-panel-keyboard [data-item="keyboard.sets#failed"]').waitFor({ timeout: 10_000 });
    const info = await page.evaluate(() => {
      const panel = document.querySelector("#settings-panel-keyboard")!;
      const text = (panel.textContent ?? "").replace(/\s+/g, " ");
      const lines = [...panel.querySelectorAll('[data-item="keyboard.sets#failed"]')].map((el) => (el.textContent ?? "").replace(/\s+/g, " ").trim());
      const raw = (text.match(/disk full\./g) ?? []).length;
      const alerts = [...panel.querySelectorAll('[role="alert"]')].map((el) => (el.textContent ?? "").replace(/\s+/g, " ").trim());
      return { lines, raw, alerts, partFailed: panel.querySelectorAll('[data-item$="#failed"]:not([data-item="keyboard.sets#failed"])').length };
    });
    assert.deepEqual(info.lines, ["Couldn't save that. disk full. Nothing changed."], `${what}: one failure line in today's words`);
    assert.equal(info.raw, 1, `${what}: the raw reason is not drawn a second time`);
    assert.equal(info.partFailed, 0, `${what}: no per-part raw failed line`);
  };
  try {
    // Key save failure.
    await openWith([DEFAULT_SET]);
    failPut = true;
    await page.locator(`${SEL.row("session.new")} button.kb-key`).first().click();
    await page.keyboard.press("Alt+J");
    await failureOnce("key save");
    failPut = false;

    // Reset All Keys failure (a set with a chosen key).
    await openWith([{ ...DEFAULT_SET, overrides: { "session.new": "Alt+Y" } }]);
    failPut = true;
    await page.locator(SEL.resetOpen).click();
    await page.locator(SEL.resetConfirm).waitFor();
    await page.locator(`${SEL.resetConfirm} button`, { hasText: "Reset All Keys" }).click();
    await failureOnce("Reset All Keys");
    failPut = false;

    // Delete Set failure keeps today's sentence and restores the pick.
    await openWith([DEFAULT_SET, LAPTOP_SET]);
    await page.selectOption(SEL.pick, "laptop");
    await until("laptop is picked", () => page.evaluate((sel) => (document.querySelector(sel) as HTMLSelectElement)?.value === "laptop", SEL.pick));
    failPut = true;
    await page.locator(SEL.deleteOpen).click();
    await page.locator(SEL.deleteConfirm).waitFor();
    await page.locator(`${SEL.deleteConfirm} button`, { hasText: "Delete Set" }).click();
    await failureOnce("Delete Set");
    failPut = false;
    await until("Delete Set's failed save keeps the prior pick", () => page.evaluate((sel) => (document.querySelector(sel) as HTMLSelectElement)?.value === "laptop", SEL.pick));
  } finally {
    failPut = false;
    await page.unroute("**/api/settings/keybindings", route);
  }
});

test("S1: starting one item closes the others (confirms, naming, judged warning)", { timeout: 60000, skip }, async () => {
  await openWith([{ ...DEFAULT_SET, overrides: { "session.new": "Alt+Y" } }, LAPTOP_SET]);
  await page.locator(SEL.deleteOpen).click();
  await page.locator(SEL.deleteConfirm).waitFor();
  await page.locator(SEL.newSet).click();
  await page.locator(SEL.name).waitFor();
  assert.equal(await page.locator(SEL.deleteConfirm).count(), 0, "New Set closes Delete Set's confirm");
  await page.locator(SEL.resetOpen).click();
  await page.locator(SEL.resetConfirm).waitFor();
  assert.equal(await page.locator(SEL.name).count(), 0, "Reset All Keys closes naming");
  await page.locator(SEL.deleteOpen).click();
  await page.locator(SEL.deleteConfirm).waitFor();
  assert.equal(await page.locator(SEL.resetConfirm).count(), 0, "Delete Set closes Reset All Keys' confirm");
  await page.locator(`${SEL.deleteConfirm} button`, { hasText: "Cancel" }).click();
  await until("Delete cancel closes the confirm", async () => (await page.locator(SEL.deleteConfirm).count()) === 0);
  // A judged warning closes when another row starts recording.
  await page.locator(`${SEL.row("session.new")} button.kb-key`).first().click();
  await page.keyboard.press("Alt+D");
  await page.locator('#settings-panel-keyboard [data-item="keyboard.sets#confirm"]').waitFor({ timeout: 8000 });
  await page.locator(`${SEL.row("session.archive")} button.kb-key`).first().click();
  await until("recording another row closes the judged warning", async () => (await page.locator('#settings-panel-keyboard [data-item="keyboard.sets#confirm"]').count()) === 0);
});

test("S2: Delete Set's confirm sits full width below the actions with its card look and doesn't stretch them", { timeout: 60000, skip }, async () => {
  await openWith([DEFAULT_SET, LAPTOP_SET]);
  const heightOf = (sel: string) => page.evaluate((s) => Math.round((document.querySelector(s) as HTMLElement).getBoundingClientRect().height), sel);
  const closedNew = await heightOf(SEL.newSet);
  const closedDelete = await heightOf(SEL.deleteOpen);
  await page.locator(SEL.deleteOpen).click();
  await page.locator(SEL.deleteConfirm).waitFor();
  const info = await page.evaluate((s) => {
    const rect = (sel: string) => {
      const r = (document.querySelector(sel) as HTMLElement).getBoundingClientRect();
      return { h: Math.round(r.height), top: Math.round(r.top), left: Math.round(r.left), width: Math.round(r.width) };
    };
    const actions = rect("#settings-panel-keyboard .kb-set-actions");
    const conf = document.querySelector(s.confirm) as HTMLElement;
    const st = getComputedStyle(conf);
    return { actions, confirm: rect(s.confirm), newSet: rect(s.newSet), del: rect(s.deleteOpen), border: parseFloat(st.borderTopWidth), bg: st.backgroundColor };
  }, { confirm: SEL.deleteConfirm, newSet: SEL.newSet, deleteOpen: SEL.deleteOpen });
  assert.ok(Math.abs(info.newSet.h - closedNew) <= 1, `New Set keeps its ${closedNew}px height with the confirm open (was ${info.newSet.h})`);
  assert.ok(Math.abs(info.del.h - closedDelete) <= 1, `Delete Set keeps its ${closedDelete}px height with the confirm open (was ${info.del.h})`);
  assert.ok(info.confirm.top >= info.newSet.top + info.newSet.h - 1, "the confirm sits below the action buttons");
  assert.ok(info.confirm.width >= info.actions.width - 2, `the confirm spans the actions row (${info.confirm.width} of ${info.actions.width})`);
  assert.ok(info.border > 0, "the confirm keeps its card border");
});

test("S3: Reset All Keys focuses its confirm and Undo; Cancel returns focus to its opener", { timeout: 60000, skip }, async () => {
  await openWith([{ ...DEFAULT_SET, overrides: { "session.new": "Alt+Y" } }]);
  await page.locator(SEL.resetOpen).click();
  await page.locator(SEL.resetConfirm).waitFor();
  await until("opening Reset All Keys focuses its confirm", () => page.evaluate((sel) => !!document.activeElement?.closest(sel) || document.activeElement === document.querySelector(sel), SEL.resetConfirm));
  await page.locator(`${SEL.resetConfirm} button`, { hasText: "Cancel" }).click();
  await until("Cancel returns focus to the Reset All Keys opener", () => page.evaluate((sel) => document.activeElement?.tagName === "BUTTON" && !!document.activeElement?.closest(sel), '#settings-panel-keyboard [data-item="keyboard.reset-all"]'));
  await page.locator(SEL.resetOpen).click();
  await page.locator(SEL.resetConfirm).waitFor();
  await page.locator(`${SEL.resetConfirm} button`, { hasText: "Reset All Keys" }).click();
  await page.locator('#settings-panel-keyboard [data-item="keyboard.reset-all#undo"]').waitFor();
  await until("a successful reset focuses Undo", () => page.evaluate(() => document.activeElement?.tagName === "BUTTON" && !!document.activeElement?.closest('[data-item="keyboard.reset-all#undo"]')));
});

test("Kit 142: pick optionsFrom option marks, No Key/Reset/Undo part ButtonRows, Delete Set focusable on the last set, naming submit primary", { timeout: 60000, skip }, async () => {
  await openWith([{ ...DEFAULT_SET, overrides: { "session.new": "Alt+Y" } }]);
  // Delete Set is a ButtonRow, focusable (aria-disabled, no native disabled) with its visible reason on the last set.
  const del = await page.evaluate(() => {
    const row = document.querySelector('#settings-panel-keyboard [data-item="keyboard.delete-set"]') as HTMLElement | null;
    const b = row?.querySelector("button") as HTMLButtonElement | null;
    return { row: row?.classList.contains("row-button") ?? false, aria: b?.getAttribute("aria-disabled") ?? null, disabled: b?.disabled ?? null, reason: document.querySelector("#settings-panel-keyboard")?.textContent?.includes("Sova keeps at least 1 set: make another to delete this one.") ?? false };
  });
  assert.equal(del.row, true, "Delete Set is a Kit ButtonRow");
  assert.equal(del.aria, "true", "off on the last set via aria-disabled");
  assert.equal(del.disabled, false, "focusable: no native disabled");
  assert.ok(del.reason, "its reason is visible");
  // Pick options carry the optionsFrom parity marks.
  assert.ok((await page.locator('#settings-panel-keyboard [data-item="keyboard.set#default"]').count()) >= 1, "the pick select's option is marked keyboard.set#default");
  // Reset on a changed row is the declared part ButtonRow.
  const resetRow = await page.evaluate(() => {
    const row = document.querySelector('#settings-panel-keyboard [data-item="keyboard.sets#reset"]') as HTMLElement | null;
    return { row: row?.classList.contains("row-button") ?? false, text: (row?.querySelector("button")?.textContent ?? "").trim() };
  });
  assert.equal(resetRow.row, true, "Reset is a Kit ButtonRow root");
  assert.equal(resetRow.text, "Reset");
  // Recording shows No Key as the declared part ButtonRow.
  await page.locator(`${SEL.row("session.new")} button.kb-key`).first().click();
  await page.locator('#settings-panel-keyboard [data-item="keyboard.sets#no-key"]').waitFor({ timeout: 5000 });
  const noKeyRow = await page.evaluate(() => document.querySelector('#settings-panel-keyboard [data-item="keyboard.sets#no-key"]')?.classList.contains("row-button") ?? false);
  assert.equal(noKeyRow, true, "No Key is a Kit ButtonRow root");
  await page.locator(`${SEL.row("session.new")} button.kb-key`).first().click();
  // Reset All Keys confirm, then Undo appears as the declared part ButtonRow with its icon.
  await page.locator(SEL.resetOpen).click();
  await page.locator(SEL.resetConfirm).waitFor();
  await page.locator(`${SEL.resetConfirm} button`, { hasText: "Reset All Keys" }).click();
  await page.locator('#settings-panel-keyboard [data-item="keyboard.reset-all#undo"]').waitFor({ timeout: 10_000 });
  const undoRow = await page.evaluate(() => {
    const row = document.querySelector('#settings-panel-keyboard [data-item="keyboard.reset-all#undo"]') as HTMLElement | null;
    return { row: row?.classList.contains("row-button") ?? false, icon: !!row?.querySelector(".icon-sm"), text: (row?.querySelector("button")?.textContent ?? "").trim() };
  });
  assert.equal(undoRow.row, true, "Undo is a Kit ButtonRow root");
  assert.equal(undoRow.icon, true, "Undo draws the small undo icon");
  assert.equal(undoRow.text, "Undo");
  // The naming submit carries button-primary.
  await page.locator(SEL.newSet).click();
  await page.locator(SEL.name).waitFor();
  const submitClass = await page.locator('[data-item="keyboard.new-set#form"] [data-row="keyboard.new-set"] button').getAttribute("class");
  assert.match(submitClass ?? "", /\bbutton-primary\b/, "Create Set keeps today's primary look");
});
