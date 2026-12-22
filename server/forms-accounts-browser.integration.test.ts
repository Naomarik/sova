// Run: pnpm test:int -- server/forms-accounts-browser.integration.test.ts
// Settings → Accounts' rename box and per-item reset, in a real Chrome against a hermetic server: opening Rename
// focuses and selects the current name, shows it as the placeholder; Escape and Cancel discard the typed draft (a
// later Use toggle sends no stale label); Enter saves once and closes the box, the row's name shows and focus returns
// to Rename; blank clears the label; a too-long name stays red and sends nothing; a confirm, the rename box and its
// typed text do not survive switching parts away and back. The login is created through the stand-in claude.
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { Locator, Page, Route } from "playwright-core";
import { formsBrowser, until } from "./forms-browser.test.helper";

const h = formsBrowser();

const ID = "l-000000b1";

/** Two animation frames: layout and reactive effects from an interaction have run — no fixed sleep guessing at speed. */
const frames = (page: Page) =>
  page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));

/** A request the test itself makes and awaits after an interaction: writes its handlers and reactive effects issue
    are sent before this request, so once it answers the log covers them without a blind sleep. */
const marker = async (page: Page) => {
  const status = await page.evaluate(async () => (await fetch("/api/health")).status);
  assert.equal(status, 200, "the marker request answered");
};

/** Settles after an interaction: two frames, a marker request, two frames. */
const settled = async (page: Page) => {
  await frames(page);
  await marker(page);
  await frames(page);
};

/** The copy contract for a promised sentence: polled and asserted once here; elsewhere the test asserts state
    (roles, aria attributes, disabled) or a key word instead of repeating the sentence. */
const copyIs = (loc: Locator, want: string, what: string) =>
  until(
    what,
    async () => ((await loc.innerText()) ?? "").replace(/\s+/g, " ").trim() === want,
    15_000,
    async () => `read "${((await loc.innerText().catch(() => "?")) ?? "").replace(/\s+/g, " ").trim()}"`,
  );

test("the rename box: focus/select, placeholder, Escape/Cancel discard, Enter saves and closes, blank, too-long; per-item reset across a part switch", { skip: h.skip, timeout: 180_000 }, async () => {
  const { s, page } = h;
  // Seed one named login on this computer (no mesh, no real login or ~/.pi); the agent's own claude-projects/
  // keeps the stand-in's login directory links out of the sentinel home.
  mkdirSync(join(s.agentDir, "claude-projects"), { recursive: true });
  writeFileSync(join(s.agentDir, "claude-accounts.json"), JSON.stringify({ version: 1, logins: [{ id: ID, label: "Work", addedAt: Date.UTC(2026, 0, 5), enabled: true, device: null, identity: { accountUuid: "u-work", email: "work@example.com" } }], devices: {} }));
  // A saved Anthropic key so the shared key row draws its saved state (with Remove); its first-open check is answered here.
  writeFileSync(join(s.agentDir, "auth.json"), JSON.stringify({ anthropic: { type: "api_key", key: "sk-ant-test-1234" } }));
  const checkedRow = { provider: "anthropic", name: "Anthropic", tab: "claude", saved: true, last4: "1234", source: "saved", envSet: false, status: "unchecked", checkable: true, providerEnabled: true, lastCheck: { at: Date.UTC(2026, 0, 6), result: "accepted" } };
  await page.route("**/api/settings/accounts/keys/anthropic/test", (route) => route.fulfill({ json: checkedRow }));
  page.on("pageerror", (err) => console.error("PAGEERROR:", err.message));
  const id = ID;

  const writes: { method: string; path: string; body: unknown }[] = [];
  page.on("request", (req) => {
    const u = new URL(req.url());
    if (req.method() !== "GET") writes.push({ method: req.method(), path: u.pathname, body: req.postData() ? JSON.parse(req.postData()!) : undefined });
  });
  const labelWrites = () => writes.filter((w) => w.method === "PATCH" && w.path === `/api/claude/accounts/${id}` && !!w.body && typeof w.body === "object" && "label" in w.body);
  const row = page.locator(`[data-login="${id}"]`);
  const box = page.locator(".accounts-rename-box input");
  const renameButton = row.locator('[data-local="Rename Login"]');
  const openRename = async () => {
    await renameButton.click();
    await box.waitFor();
  };
  const closeRename = async () => {
    await box.waitFor({ state: "detached" });
  };

  await page.goto("about:blank");
  await page.goto(`${s.base}/#/settings/accounts/claude`);
  // Folded, the row holds its name, chips and Use; its buttons are drawn once it is open, and it stays open for the visit.
  await row.locator(".open-row-toggle").click();
  await renameButton.waitFor();

  // B1: opening Rename focuses the input, selects the current name, and uses the current name as its placeholder.
  await openRename();
  assert.equal(await box.inputValue(), "Work");
  assert.equal(await box.getAttribute("placeholder"), "Work", "the placeholder is the login's current name, not 'Work of <email>'");
  assert.equal(await box.evaluate((el) => document.activeElement === el), true, "the input is focused on open");
  assert.deepEqual(await box.evaluate((el) => [(el as HTMLInputElement).selectionStart, (el as HTMLInputElement).selectionEnd]), [0, 4], "the current name is selected on open");

  // B3/B4: Escape discards the typed draft: reopening shows Work and a later Use toggle sends no stale label.
  await box.fill("Temp");
  await box.press("Escape");
  await closeRename();
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("data-local")), "Rename Login", "focus returns to Rename");
  assert.equal(labelWrites().length, 0, "Escape sends nothing");
  await openRename();
  assert.equal(await box.inputValue(), "Work", "the cancelled draft is discarded");
  await box.press("Escape");
  await closeRename();
  writes.length = 0;
  const use = row.locator(".accounts-login-toggle input");
  const on = await use.isChecked();
  await row.locator(".accounts-login-toggle").click();
  await until("the Use switch saved", async () => (await use.isChecked()) !== on && (await use.isEnabled()));
  assert.deepEqual(writes.map((w) => `${w.method} ${w.path} ${JSON.stringify(w.body)}`), [`PATCH /api/claude/accounts/${id} ${JSON.stringify({ enabled: !on })}`], "the Use toggle sends no abandoned label");

  // A1 Cancel also discards typed text.
  await openRename();
  await box.fill("Typed");
  await page.locator('.accounts-rename-box [data-local="Cancel Rename"]').click();
  await closeRename();
  assert.equal(labelWrites().length, 0, "Cancel sends nothing");
  await openRename();
  assert.equal(await box.inputValue(), "Work", "Cancel discards the typed draft");
  await box.press("Escape");
  await closeRename();

  // B6: Enter saves once and closes the box; the row's name shows and focus returns to Rename.
  writes.length = 0;
  await openRename();
  await box.fill("New Work");
  await box.press("Enter");
  await closeRename();
  await until("the new name shows", async () => (await row.locator(".open-row-toggle").innerText()) === "New Work");
  assert.deepEqual(labelWrites().map((w) => w.body), [{ label: "New Work" }], "one PATCH carries the new label");
  assert.equal(writes.length, 1, "Enter sends one write only");
  await until("focus returns to Rename", async () => await page.evaluate(() => document.activeElement?.getAttribute("data-local") === "Rename Login"));

  // B8: a blank name clears the label (label: null) and closes the box.
  writes.length = 0;
  await openRename();
  await box.fill("");
  await box.press("Enter");
  await closeRename();
  await until("the cleared name shows", async () => (await row.locator(".open-row-toggle").innerText()) !== "New Work");
  assert.deepEqual(labelWrites().map((w) => w.body), [{ label: null }], "blank clears the label");
  assert.equal(writes.length, 1);
  await until("focus returns to Rename after a blank save", async () => await page.evaluate(() => document.activeElement?.getAttribute("data-local") === "Rename Login"));
  await openRename();
  await box.fill("Work");
  await box.press("Enter");
  await closeRename();
  await until("the name shows again", async () => (await row.locator(".open-row-toggle").innerText()) === "Work");

  // B7: too-long names stay red, Save Name waits, Enter sends nothing and keeps the box open.
  writes.length = 0;
  await openRename();
  await box.fill("x".repeat(81));
  await page.locator(".accounts-rename-box .field-error", { hasText: "Login name can be at most 80 characters." }).waitFor();
  assert.equal(await page.getByRole("button", { name: "Save Name" }).isDisabled(), true, "Save Name waits while the name is too long");
  await box.press("Enter");
  await settled(page);
  assert.equal(labelWrites().length, 0, "a too-long name sends nothing");
  assert.equal(await box.count(), 1, "the too-long box stays open");
  await box.press("Escape");
  await closeRename();

  // C4: the rename box and its typed text do not survive switching parts away and back.
  await openRename();
  await box.fill("Typed");
  await page.locator('[data-fold-group="providers-openai"] .fold-summary').click();
  await until("OpenAI opened", async () => (await page.locator('[data-fold-group="providers-openai"] .fold-summary').getAttribute("aria-expanded")) === "true");
  await page.locator('[data-fold-group="providers-claude"] .fold-summary').click();
  await until("Claude opened again", async () => (await page.locator('[data-fold-group="providers-claude"] .fold-summary').getAttribute("aria-expanded")) === "true");
  assert.equal(await box.count(), 0, "the rename box is closed after the round trip");
  await copyIs(row.locator(".open-row-toggle"), "Work", "the row still shows the login's name Work");
  await openRename();
  assert.equal(await box.inputValue(), "Work", "the abandoned rename text is gone after the round trip");
  await box.press("Escape");
  await closeRename();

  // C3: the Remove Login confirm does not survive the round trip.
  await row.getByRole("button", { name: /^Remove / }).click();
  await row.locator(".confirm").waitFor();
  await page.locator('[data-fold-group="providers-openai"] .fold-summary').click();
  await until("OpenAI opened", async () => (await page.locator('[data-fold-group="providers-openai"] .fold-summary').getAttribute("aria-expanded")) === "true");
  await page.locator('[data-fold-group="providers-claude"] .fold-summary').click();
  await until("Claude opened again", async () => (await page.locator('[data-fold-group="providers-claude"] .fold-summary').getAttribute("aria-expanded")) === "true");
  assert.equal(await row.locator(".confirm").count(), 0, "the Remove Login confirm is closed after the round trip");

  // C2: the Remove Key confirm does not survive the round trip.
  const keyRow = page.getByTestId("key-row-anthropic");
  await keyRow.getByRole("button", { name: "Remove" }).click();
  await keyRow.locator(".confirm").waitFor();
  await page.locator('[data-fold-group="providers-openai"] .fold-summary').click();
  await until("OpenAI opened", async () => (await page.locator('[data-fold-group="providers-openai"] .fold-summary').getAttribute("aria-expanded")) === "true");
  await page.locator('[data-fold-group="providers-claude"] .fold-summary').click();
  await until("Claude opened again", async () => (await page.locator('[data-fold-group="providers-claude"] .fold-summary').getAttribute("aria-expanded")) === "true");
  assert.equal(await keyRow.locator(".confirm").count(), 0, "the Remove Key confirm is closed after the round trip");
  await page.unroute("**/api/settings/accounts/keys/anthropic/test");
});

test("B2: a typed key is not sent by a part switch, its failed save error clears, and the box is empty on return", { skip: h.skip, timeout: 180_000 }, async () => {
  const { s, page } = h;
  const errors: string[] = [];
  const onErr = (e: Error) => errors.push(e.message);
  page.on("pageerror", onErr);
  const writes: { method: string; path: string; body: unknown }[] = [];
  const onReq = (req: import("playwright-core").Request) => {
    if (req.method() !== "GET") writes.push({ method: req.method(), path: new URL(req.url()).pathname, body: req.postData() ? JSON.parse(req.postData()!) : undefined });
  };
  page.on("request", onReq);
  const checkedRow = { provider: "anthropic", name: "Anthropic", tab: "claude", saved: true, last4: "1234", source: "saved", envSet: false, status: "unchecked", checkable: true, providerEnabled: true, lastCheck: { at: Date.UTC(2026, 0, 6), result: "accepted" } };
  await page.route("**/api/settings/accounts/keys/anthropic/test", (route) => route.fulfill({ json: checkedRow }));
  // The row checks its saved key once on opening; wait for that answer before the log starts at empty.
  const firstOpenCheck = page
    .waitForResponse((res) => res.request().method() === "POST" && new URL(res.url()).pathname === "/api/settings/accounts/keys/anthropic/test", { timeout: 30_000 })
    .then((res) => res.ok())
    .catch(() => false);
  await page.goto("about:blank");
  await page.goto(`${s.base}/#/settings/accounts/claude`);
  const keyRow = page.getByTestId("key-row-anthropic");
  await keyRow.waitFor();
  assert.equal(await firstOpenCheck, true, "the first-open key check was answered");
  await frames(page);
  writes.length = 0;
  await keyRow.locator('[data-local="Replace Key"]').click();
  const box = keyRow.locator('input[type="password"]');
  await box.waitFor();
  await box.fill("sk-ant-unsaved-key");
  writes.length = 0;
  await page.locator('[data-fold-group="providers-deepseek"] .fold-summary').click();
  await until("DeepSeek opened", async () => (await page.locator('[data-fold-group="providers-deepseek"] .fold-summary').getAttribute("aria-expanded")) === "true");
  await settled(page);
  assert.equal(writes.length, 0, "the part switch sends no key PUT and no other write");
  await page.locator('[data-fold-group="providers-claude"] .fold-summary').click();
  await until("Claude opened again", async () => (await page.locator('[data-fold-group="providers-claude"] .fold-summary').getAttribute("aria-expanded")) === "true");
  await keyRow.locator('[data-local="Replace Key"]').click();
  await box.waitFor();
  assert.equal(await box.inputValue(), "", "the key box is empty when you return");
  // A failed Save Key (500) shows its error; a part switch clears it and sends no retry PUT.
  await page.route("**/api/settings/accounts/keys/anthropic", (route) => (route.request().method() === "PUT" ? route.fulfill({ status: 500, json: { error: "The server isn't reachable." } }) : route.continue()));
  await box.fill("sk-ant-bad-key");
  writes.length = 0;
  await keyRow.getByRole("button", { name: "Save" }).click();
  const errLine = keyRow.locator('[data-item="accounts.api-keys#action-failed"]');
  await errLine.waitFor();
  assert.equal(await errLine.getAttribute("role"), "alert", "the failed key save shows as an alert");
  await copyIs(errLine, "The server isn't reachable.", "the failed key save shows the server's reason");
  assert.equal(writes.filter((w) => w.method === "PUT" && w.path === "/api/settings/accounts/keys/anthropic").length, 1);
  writes.length = 0;
  await page.locator('[data-fold-group="providers-deepseek"] .fold-summary').click();
  await until("DeepSeek opened", async () => (await page.locator('[data-fold-group="providers-deepseek"] .fold-summary').getAttribute("aria-expanded")) === "true");
  await page.locator('[data-fold-group="providers-claude"] .fold-summary').click();
  await until("Claude opened again", async () => (await page.locator('[data-fold-group="providers-claude"] .fold-summary').getAttribute("aria-expanded")) === "true");
  assert.equal(await keyRow.locator('[data-item="accounts.api-keys#action-failed"]').count(), 0, "the failed key error is gone after the switch");
  await settled(page);
  assert.equal(writes.length, 0, "the switch does not retry the failed PUT");
  await page.unroute("**/api/settings/accounts/keys/anthropic");
  await page.unroute("**/api/settings/accounts/keys/anthropic/test");
  page.off("request", onReq);
  page.off("pageerror", onErr);
  assert.deepEqual(errors, []);
});

test("B1: opening OpenAI or Antigravity first draws its body from Claude and from a direct hash, with no loading crash", { skip: h.skip, timeout: 180_000 }, async () => {
  const { s, page } = h;
  const errors: string[] = [];
  const onErr = (e: Error) => errors.push(e.message);
  page.on("pageerror", onErr);
  const onSettings = await fetch(`${s.base}/api/settings`, { method: "PUT", headers: { "x-sova-token": s.token, "content-type": "application/json" }, body: JSON.stringify({ experimental: { antigravity: true } }) });
  assert.ok(onSettings.ok, `experimental.antigravity on: ${onSettings.status}`);
  const open = async (part: "openai" | "antigravity", fromClaude: boolean) => {
    await page.goto("about:blank");
    if (fromClaude) {
      await page.goto(`${s.base}/#/settings/accounts/claude`);
      await page.locator('[data-fold-group="providers-claude"] .fold-summary').waitFor();
      await page.locator(`[data-fold-group="providers-${part}"] .fold-summary`).click();
    } else await page.goto(`${s.base}/#/settings/accounts/${part}`);
    const body = page.locator(`.accounts-part-body[data-part="${part}"]`);
    await body.locator(part === "openai" ? '[data-testid="key-row-openai"]' : '[data-item="accounts.antigravity"]').waitFor();
    assert.equal(await page.locator(`[data-fold-group="providers-${part}"] .accounts-part-loading`).count(), 0, `${part}: no Loading… fallback remains`);
  };
  await open("openai", true);
  await open("openai", false);
  await open("antigravity", true);
  await open("antigravity", false);
  page.off("pageerror", onErr);
  assert.deepEqual(errors, [], "no page errors");
});

const putSettings = async (s: { base: string; token: string }, body: unknown): Promise<void> => {
  const res = await fetch(`${s.base}/api/settings`, { method: "PUT", headers: { "x-sova-token": s.token, "content-type": "application/json" }, body: JSON.stringify(body) });
  assert.ok(res.ok, `PUT /api/settings ${JSON.stringify(body)}: ${res.status}`);
};

const foldsOf = (page: import("playwright-core").Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll("#settings-panel-accounts .fold-summary")].map((b) => {
      const r = b.getBoundingClientRect();
      const cs = getComputedStyle(b);
      return {
        name: (b.querySelector(".fold-summary-text")?.textContent ?? "").trim(),
        open: b.getAttribute("aria-expanded") === "true",
        disabled: (b as HTMLButtonElement).disabled,
        visible: r.width > 0 && r.height > 0 && !(b as HTMLButtonElement).hidden && cs.display !== "none" && cs.visibility !== "hidden",
      };
    }),
  );

const storedTab = (page: import("playwright-core").Page) => page.evaluate(() => localStorage.getItem("sova.settings.accountsTab"));

// D1 + R1: the folds are drawn, visible and usable while the screen is reading, opening a part while the reads are
// pending repeats no endpoint read (coalesced per endpoint, as on master), and a direct link at phone width scrolls
// its fold into the panel once the fold exists.
test("D1: provider folds are drawn and usable while the screen reads, a fold click while reading reads each endpoint once, and a direct link at phone width scrolls its fold into view", { skip: h.skip, timeout: 180_000 }, async () => {
  const { s, page } = h;
  const errors: string[] = [];
  const onErr = (e: Error) => errors.push(e.message);
  page.on("pageerror", onErr);
  await putSettings(s, { experimental: { antigravity: true } });
  const tracked = ["/api/settings/accounts/keys", "/api/claude/accounts", "/api/settings/accounts/antigravity", "/api/settings/accounts/openai"];
  let gets: string[] = [];
  const onReq = (req: import("playwright-core").Request) => {
    if (req.method() !== "GET") return;
    const p = new URL(req.url()).pathname;
    if (tracked.includes(p)) gets.push(p);
  };
  page.on("request", onReq);
  const readCount = (p: string) => gets.filter((x) => x === p).length;
  // Deferred read gate: each routed read waits on this scenario's promise; release() resolves it and each handler
  // continues its own route (and any request arriving after release continues at once), so no request is stranded.
  const gate = () => {
    let open!: () => void;
    const wait = new Promise<void>((resolve) => (open = resolve));
    const pending: Route[] = [];
    let released = false;
    return {
      handler: async (route: Route) => {
        if (released) return void (await route.continue().catch(() => {}));
        pending.push(route);
        await wait;
        pending.splice(pending.indexOf(route), 1);
        await route.continue().catch(() => {});
      },
      heldPaths: () => pending.map((r) => new URL(r.request().url()).pathname),
      release: () => {
        released = true;
        open();
      },
    };
  };
  const READ_PATHS = ["/api/claude/accounts", "/api/settings/accounts/antigravity", "/api/settings/accounts/keys"];
  let current = gate();
  const readGate = (route: Route) => current.handler(route);
  await page.route("**/api/settings/accounts/keys", readGate);
  await page.route("**/api/claude/accounts", readGate);
  await page.route("**/api/settings/accounts/antigravity", readGate);
  try {
    // Scenario 1: a key fold (DeepSeek) opened while keys / Claude / Antigravity are still in flight.
    gets = [];
    await page.goto("about:blank");
    await page.goto(`${s.base}/#/settings/accounts/claude`);
    await page.locator('[data-testid="accounts-panel"]').waitFor();
    await until("the three initial reads are held in flight", async () => READ_PATHS.every((p) => current.heldPaths().includes(p)), 10_000, async () => current.heldPaths().join(", "));
    await until("the seven folds are drawn while the reads are held", async () => (await page.locator("#settings-panel-accounts .fold-summary").count()) === 7, 10_000);
    // The reads are still in flight: the seven folds (Antigravity waits for its switch's read) are drawn, visible and enabled.
    const reading = await foldsOf(page);
    assert.deepEqual(reading.map((f) => f.name), ["Claude", "OpenAI", "Ollama Cloud", "DeepSeek", "Z.ai", "Fireworks", "Other provider"], `while reading the seven folds are drawn: ${JSON.stringify(reading)}`);
    assert.deepEqual(reading.filter((f) => !f.visible), [], `every fold summary is visible while reading: ${JSON.stringify(reading)}`);
    assert.deepEqual(reading.filter((f) => f.disabled), [], "no fold summary is disabled while reading");
    // Usable while reading: opening DeepSeek works before the reads land, and repeats no endpoint read (R1).
    await page.locator('[data-fold-group="providers-deepseek"] .fold-summary').click();
    await until("DeepSeek opens while the screen is still reading", async () => (await page.locator('[data-fold-group="providers-deepseek"] .fold-summary').getAttribute("aria-expanded")) === "true", 3_000);
    assert.deepEqual([...current.heldPaths()].sort(), READ_PATHS, "opening DeepSeek while reading adds no read (the three initial reads are still held)");
    current.release();
    await until("the delayed reads land and Antigravity joins the folds", async () => (await page.locator("#settings-panel-accounts .fold-summary").count()) === 8, 15_000);
    await until("status marks draw once the read lands", async () => (await page.locator("#settings-panel-accounts .accounts-part-mark").count()) === 8, 15_000);
    await settled(page);
    assert.equal(readCount("/api/settings/accounts/keys"), 1, `DeepSeek while reading: keys read once (saw ${JSON.stringify(gets)})`);
    assert.equal(readCount("/api/claude/accounts"), 1, `DeepSeek while reading: Claude accounts read once (saw ${JSON.stringify(gets)})`);
    assert.equal(readCount("/api/settings/accounts/antigravity"), 1, `DeepSeek while reading: Antigravity read once (saw ${JSON.stringify(gets)})`);
    assert.equal(readCount("/api/settings/accounts/openai"), 0, `DeepSeek while reading: no OpenAI read (saw ${JSON.stringify(gets)})`);
    // Scenario 2: OpenAI opened while keys / Claude / Antigravity are still in flight adds only its own read.
    gets = [];
    current = gate();
    await page.goto("about:blank");
    await page.goto(`${s.base}/#/settings/accounts/claude`);
    await page.locator('[data-testid="accounts-panel"]').waitFor();
    await until("scenario 2: the three initial reads are held in flight", async () => READ_PATHS.every((p) => current.heldPaths().includes(p)), 10_000, async () => current.heldPaths().join(", "));
    await page.locator('[data-fold-group="providers-openai"] .fold-summary').click();
    await until("OpenAI opens while the screen is still reading", async () => (await page.locator('[data-fold-group="providers-openai"] .fold-summary').getAttribute("aria-expanded")) === "true", 3_000);
    assert.deepEqual([...current.heldPaths()].sort(), READ_PATHS, "the three held reads stay in flight while OpenAI opens");
    current.release();
    await until("the delayed reads land and status marks draw", async () => (await page.locator("#settings-panel-accounts .accounts-part-mark").count()) === 8, 15_000);
    await settled(page);
    assert.equal(readCount("/api/settings/accounts/keys"), 1, `OpenAI while reading: keys read once (saw ${JSON.stringify(gets)})`);
    assert.equal(readCount("/api/claude/accounts"), 1, `OpenAI while reading: Claude accounts read once (saw ${JSON.stringify(gets)})`);
    assert.equal(readCount("/api/settings/accounts/antigravity"), 1, `OpenAI while reading: Antigravity read once (saw ${JSON.stringify(gets)})`);
    assert.equal(readCount("/api/settings/accounts/openai"), 1, `OpenAI while reading: OpenAI read once (saw ${JSON.stringify(gets)})`);
  } finally {
    current.release();
    await page.unroute("**/api/settings/accounts/keys", readGate);
    await page.unroute("**/api/claude/accounts", readGate);
    await page.unroute("**/api/settings/accounts/antigravity", readGate);
    page.off("request", onReq);
  }
  // A direct link at 390x844: the target fold is scrolled into the panel (the request waits until the fold exists —
  // Antigravity's fold only appears once its switch's delayed read lands and says on).
  await page.setViewportSize({ width: 390, height: 844 });
  try {
    await page.goto("about:blank");
    await page.goto(`${s.base}/#/settings/accounts/antigravity`);
    await page.locator('[data-fold-group="providers-antigravity"] .fold-summary').waitFor({ timeout: 15_000 });
    const scrollState = () =>
      page.evaluate(() => {
        const panel = document.getElementById("settings-panel-accounts")!;
        const fold = document.querySelector('[data-fold-group="providers-antigravity"]')!;
        const p = panel.getBoundingClientRect();
        const f = fold.getBoundingClientRect();
        return { scrollTop: panel.scrollTop, panelTop: p.top, panelBottom: p.bottom, foldTop: f.top, opened: document.querySelector('[data-fold-group="providers-antigravity"] .fold-summary')?.getAttribute("aria-expanded") };
      });
    await until("the linked fold scrolls into the panel", async () => {
      const r = await scrollState();
      return r.scrollTop > 0 && r.opened === "true" && r.foldTop >= r.panelTop - 4 && r.foldTop < r.panelBottom;
    }, 10_000, async () => JSON.stringify(await scrollState()));
  } finally {
    await page.setViewportSize({ width: 1440, height: 1000 });
  }
  page.off("pageerror", onErr);
  assert.deepEqual(errors, [], "no page errors");
});

// D2: Escape on the Remove Key, Remove Login and Sign Out confirms closes only the confirm (Settings stays open) and
// returns focus to its opener; Escape with no confirm still closes Settings.
test("D2: Escape closes only the Remove Key, Remove Login and Sign Out confirms and returns focus to their opener", { skip: h.skip, timeout: 180_000 }, async () => {
  const { s, page } = h;
  const id = "l-000000b2";
  mkdirSync(join(s.agentDir, "claude-projects"), { recursive: true });
  writeFileSync(join(s.agentDir, "claude-accounts.json"), JSON.stringify({ version: 1, logins: [{ id, label: "Work", addedAt: Date.UTC(2026, 0, 5), enabled: true, device: null, identity: { accountUuid: "u-work2", email: "work@example.com" } }], devices: {} }));
  writeFileSync(join(s.agentDir, "auth.json"), JSON.stringify({ anthropic: { type: "api_key", key: "sk-ant-test-1234" } }));
  const checkedRow = { provider: "anthropic", name: "Anthropic", tab: "claude", saved: true, last4: "1234", source: "saved", envSet: false, status: "unchecked", checkable: true, providerEnabled: true, lastCheck: { at: Date.UTC(2026, 0, 6), result: "accepted" } };
  await page.route("**/api/settings/accounts/keys/anthropic/test", (route) => route.fulfill({ json: checkedRow }));
  const openaiJson = { signedIn: true, email: "user@example.com", codexAppSignedIn: false, meshSharesLogins: false, apiKeysOnly: false, flow: null };
  await page.route("**/api/settings/accounts/openai", (route) => (route.request().method() === "GET" ? route.fulfill({ json: openaiJson }) : route.fulfill({ json: { ...openaiJson, signedIn: false, email: undefined } })));
  const errors: string[] = [];
  const onErr = (e: Error) => errors.push(e.message);
  page.on("pageerror", onErr);
  const dialogVisible = () => page.locator(".settings-modal").isVisible();
  const checkEscape = async (label: string, opener: import("playwright-core").Locator, confirm: import("playwright-core").Locator) => {
    await opener.click();
    await confirm.waitFor({ state: "visible", timeout: 10_000 });
    await page.keyboard.press("Escape");
    await until(`${label}: Escape closes the confirm`, async () => (await confirm.count()) === 0, 5_000);
    assert.equal(await dialogVisible(), true, `${label}: Settings stays open after Escape on the confirm`);
    assert.equal(await opener.evaluate((el) => document.activeElement === el), true, `${label}: focus returns to its opener`);
  };
  try {
    await page.goto("about:blank");
    await page.goto(`${s.base}/#/settings/accounts/claude`);
    const keyRow = page.getByTestId("key-row-anthropic");
    await keyRow.waitFor({ timeout: 15_000 });
    const loginRow = page.locator(`[data-login="${id}"]`);
    await loginRow.waitFor({ timeout: 15_000 });
    // Remove Key: the confirm's Escape closes only the confirm; focus goes back to Remove.
    await checkEscape("Remove Key", keyRow.locator('[data-row="accounts.remove-key"] button').first(), keyRow.locator(".confirm"));
    // Remove Login, in its open row: likewise, focus back to its Remove button.
    await loginRow.locator(".open-row-toggle").click();
    await checkEscape("Remove Login", loginRow.locator('[data-row="accounts.remove-login"] button').first(), loginRow.locator(".confirm"));
    // Sign Out of OpenAI: opening the OpenAI part draws its signed-in row with Sign Out; Escape closes only its confirm.
    await page.locator('[data-fold-group="providers-openai"] .fold-summary').click();
    const signOut = page.locator('[data-row="accounts.openai-sign-out"] button').first();
    await signOut.waitFor({ timeout: 15_000 });
    await checkEscape("Sign Out of OpenAI", signOut, page.locator('[data-row="accounts.openai-sign-out"] .confirm'));
    // Escape with focus on the footer's Close (outside the panel) still closes only the confirm and returns focus
    // to its opener: Kit 187's window-capture handler owns it (the old panel-local handler missed this focus).
    await signOut.click();
    const signOutConfirm = page.locator('[data-row="accounts.openai-sign-out"] .confirm');
    await signOutConfirm.waitFor({ state: "visible", timeout: 10_000 });
    const footerClose = page.locator(".settings-foot").getByRole("button", { name: "Close", exact: true });
    await footerClose.focus();
    assert.equal(await footerClose.evaluate((el) => document.activeElement === el), true, "focus is on the footer Close");
    await page.keyboard.press("Escape");
    await until("footer-focused Escape closes the confirm", async () => (await signOutConfirm.count()) === 0, 5_000);
    assert.equal(await dialogVisible(), true, "Settings stays open after Escape on the footer Close");
    assert.equal(await signOut.evaluate((el) => document.activeElement === el), true, "focus returns to Sign Out after footer-focused Escape");
    // Escape with no confirm open still closes Settings.
    await page.keyboard.press("Escape");
    await until("Escape with no confirm closes Settings", async () => !(await dialogVisible()), 5_000);
  } finally {
    await page.unroute("**/api/settings/accounts/keys/anthropic/test");
    await page.unroute("**/api/settings/accounts/openai");
    page.off("pageerror", onErr);
  }
  assert.deepEqual(errors, [], "no page errors");
});

// D3 + D4: Antigravity is listed only while Experimental's Antigravity switch is on (ACC-001) and the stored
// accounts.tab preference is never rewritten by a first open, a switch-off snap or a link while Accounts is open;
// only a user's open stores it (master ProviderKeys.tsx:55-60 setTab vs :69-76 choose).
test("D3/D4: Antigravity is listed only with its switch on without rewriting the stored accounts.tab, and a link while open does not store it", { skip: h.skip, timeout: 180_000 }, async () => {
  const { s, page } = h;
  const errors: string[] = [];
  const onErr = (e: Error) => errors.push(e.message);
  page.on("pageerror", onErr);
  try {
    // Switch off, stored antigravity: seven folds, no Antigravity fold or mark, stored preference left antigravity, Claude open.
    await putSettings(s, { experimental: { antigravity: false } });
    await page.goto(`${s.base}/`);
    await page.evaluate(() => localStorage.setItem("sova.settings.accountsTab", "antigravity"));
    await page.goto("about:blank");
    await page.goto(`${s.base}/#/settings/accounts`);
    await until("switch off: seven folds with statuses drawn", async () => (await page.locator("#settings-panel-accounts .accounts-part-mark").count()) === 7, 15_000);
    const offFolds = await foldsOf(page);
    assert.deepEqual(offFolds.map((f) => f.name), ["Claude", "OpenAI", "Ollama Cloud", "DeepSeek", "Z.ai", "Fireworks", "Other provider"], `switch off: no Antigravity fold: ${JSON.stringify(offFolds)}`);
    assert.equal(await page.locator('[data-fold-group="providers-antigravity"]').count(), 0, "switch off: no Antigravity fold element");
    assert.equal(await page.locator('#settings-panel-accounts .accounts-part-mark[aria-label^="Antigravity"]').count(), 0, "switch off: no Antigravity mark or stale Signed in");
    assert.equal(await page.locator("#settings-panel-accounts").innerText().then((t) => t.includes("Antigravity")), false, "switch off: Antigravity is not named in the panel");
    assert.deepEqual(offFolds.filter((f) => f.open).map((f) => f.name), ["Claude"], "switch off: the stored antigravity opens Claude");
    assert.equal(await storedTab(page), "antigravity", "switch off: the stored accounts.tab stays antigravity");
    // Switch on: eight folds, Antigravity present, and the stored antigravity now opens it (still stored antigravity).
    await putSettings(s, { experimental: { antigravity: true } });
    await page.goto("about:blank");
    await page.goto(`${s.base}/#/settings/accounts`);
    await until("switch on: eight folds with statuses drawn", async () => (await page.locator("#settings-panel-accounts .accounts-part-mark").count()) === 8, 15_000);
    assert.equal((await foldsOf(page)).length, 8, "switch on: eight folds including Antigravity");
    assert.equal(await page.locator('[data-fold-group="providers-antigravity"] .fold-summary').getAttribute("aria-expanded"), "true", "switch on: the stored antigravity opens Antigravity");
    assert.equal(await storedTab(page), "antigravity", "switch on: the stored antigravity is still untouched");
    // D4: stored deepseek; a link to antigravity while Accounts is open opens Antigravity but leaves the stored tab deepseek.
    await page.evaluate(() => localStorage.setItem("sova.settings.accountsTab", "deepseek"));
    await page.goto("about:blank");
    await page.goto(`${s.base}/#/settings/accounts`);
    await until("stored deepseek opens DeepSeek", async () => (await page.locator('[data-fold-group="providers-deepseek"] .fold-summary').getAttribute("aria-expanded")) === "true" && (await page.locator("#settings-panel-accounts .accounts-part-mark").count()) === 8, 15_000);
    assert.equal(await storedTab(page), "deepseek");
    await page.evaluate(() => {
      location.hash = "#/settings/accounts/antigravity";
    });
    await until("the link opens Antigravity while Accounts is open", async () => (await page.locator('[data-fold-group="providers-antigravity"] .fold-summary').getAttribute("aria-expanded")) === "true", 10_000);
    assert.equal(await dialogVisible(page), true, "the link keeps Settings open");
    assert.equal(await storedTab(page), "deepseek", "a link while Accounts is open does not overwrite the stored accounts.tab");
    // Closing and reopening plainly opens DeepSeek again from the untouched stored preference.
    await page.keyboard.press("Escape");
    await until("Settings closes", async () => !(await dialogVisible(page)), 5_000);
    await page.goto("about:blank");
    await page.goto(`${s.base}/#/settings/accounts`);
    await until("the plain reopen opens the stored DeepSeek", async () => (await page.locator('[data-fold-group="providers-deepseek"] .fold-summary').getAttribute("aria-expanded")) === "true" && (await page.locator("#settings-panel-accounts .accounts-part-mark").count()) === 8, 15_000);
    assert.equal(await storedTab(page), "deepseek", "the stored preference is still deepseek after the plain reopen");
    // R3(a): a COLD #/settings/accounts/antigravity link with stored deepseek opens Antigravity without storing it;
    // a plain reopen afterwards still opens DeepSeek from the untouched stored preference.
    await page.keyboard.press("Escape");
    await until("Settings closes after the plain reopen", async () => !(await dialogVisible(page)), 5_000);
    await page.goto("about:blank");
    await page.goto(`${s.base}/#/settings/accounts/antigravity`);
    await until("the cold Antigravity link opens Antigravity", async () => (await page.locator('[data-fold-group="providers-antigravity"] .fold-summary').getAttribute("aria-expanded")) === "true" && (await page.locator("#settings-panel-accounts .accounts-part-mark").count()) === 8, 15_000);
    assert.equal(await dialogVisible(page), true, "the cold link opens Settings");
    assert.equal(await storedTab(page), "deepseek", "a cold Antigravity link keeps the stored accounts.tab");
    await page.keyboard.press("Escape");
    await until("Settings closes after the cold link", async () => !(await dialogVisible(page)), 5_000);
    await page.goto("about:blank");
    await page.goto(`${s.base}/#/settings/accounts`);
    await until("a plain reopen after the cold link opens the stored DeepSeek", async () => (await page.locator('[data-fold-group="providers-deepseek"] .fold-summary').getAttribute("aria-expanded")) === "true" && (await page.locator("#settings-panel-accounts .accounts-part-mark").count()) === 8, 15_000);
    assert.equal(await storedTab(page), "deepseek", "the stored preference is still deepseek after the cold link and plain reopen");
  } finally {
    page.off("pageerror", onErr);
  }
  assert.deepEqual(errors, [], "no page errors");
});

async function dialogVisible(page: import("playwright-core").Page): Promise<boolean> {
  return page.locator(".settings-modal").isVisible();
}

// D5: the inline button-links (Mesh settings, Open Models, Fireworks Try Again/Open Models) and the provider fold
// summaries reach 44 px on a phone, across default, OpenAI-open, provider-off, mesh-shared, confirm and Fireworks-failure
// states, each fold summary's content centred in it; desktop keeps its inline button-link size.
test("D5: inline button-links and fold summaries are 44 px on a phone across the states and desktop keeps its inline size", { skip: h.skip, timeout: 180_000 }, async () => {
  const { s, page } = h;
  const errors: string[] = [];
  const onErr = (e: Error) => errors.push(e.message);
  page.on("pageerror", onErr);
  const NOW = Date.UTC(2026, 0, 6);
  const rows = [
    { provider: "anthropic", name: "Anthropic", tab: "claude", saved: true, last4: "1234", source: "saved", envSet: false, status: "connected", checkable: true, providerEnabled: true, lastCheck: { at: NOW, result: "accepted" } },
    { provider: "openai", name: "OpenAI", tab: "openai", saved: true, last4: "5678", source: "saved", envSet: false, status: "connected", checkable: true, providerEnabled: false, lastCheck: { at: NOW, result: "accepted" } },
    { provider: "fireworks", name: "Fireworks", tab: "fireworks", saved: true, last4: "9999", source: "saved", envSet: false, status: "connected", checkable: true, providerEnabled: true, lastCheck: { at: NOW, result: "accepted" } },
  ];
  await page.route("**/api/settings/accounts/keys", (route) => route.fulfill({ json: { rows, others: [], revealAllowed: true, meshSharesLogins: true, signIns: { claude: true, openai: false } } }));
  await page.route("**/api/settings/models/check/fireworks", (route) => route.fulfill({ status: 500, json: { error: "RAW_FIREWORKS_500" } }));
  const under44 = () =>
    page.evaluate(() => {
      const panel = document.getElementById("settings-panel-accounts")!;
      const out: { tag: string; text: string; cls: string; w: number; h: number }[] = [];
      for (const el of [...panel.querySelectorAll("button, a[href]")]) {
        const h = el as HTMLElement;
        // A row that opens is pressed anywhere on its line, not only on its name.
        const r = (h.closest(".open-row-toggle")?.closest(".open-row-head") ?? h).getBoundingClientRect();
        if (r.width === 0 && r.height === 0) continue;
        if (r.height < 44 || r.width < 44) out.push({ tag: el.tagName, text: (h.innerText || h.getAttribute("data-local") || "").trim().slice(0, 40), cls: String(h.className), w: Math.round(r.width), h: Math.round(r.height) });
      }
      return out;
    });
  const foldTargets = () =>
    page.evaluate(() => {
      const panel = document.getElementById("settings-panel-accounts")!;
      const out: { name: string; w: number; h: number; alignItems: string; outside: boolean; offCentre: number }[] = [];
      for (const el of [...panel.querySelectorAll(".fold-summary")]) {
        const b = el as HTMLElement;
        const r = b.getBoundingClientRect();
        const cs = getComputedStyle(b);
        const kids = [...b.children].map((c) => c.getBoundingClientRect()).filter((q) => q.width > 0 && q.height > 0);
        const top = Math.min(...kids.map((q) => q.top));
        const bottom = Math.max(...kids.map((q) => q.bottom));
        out.push({
          name: (b.innerText || b.getAttribute("data-fold-group") || b.textContent || "?").replace(/\s+/g, " ").trim().slice(0, 40),
          w: r.width,
          h: r.height,
          alignItems: cs.alignItems,
          outside: kids.length === 0 || top < r.top - 0.5 || bottom > r.bottom + 0.5,
          offCentre: Math.abs((top + bottom) / 2 - (r.top + r.bottom) / 2),
        });
      }
      return out;
    });
  const sweep = async (state: string) => {
    const under = await under44();
    assert.deepEqual(under, [], `${state}: targets under 44 px on a phone: ${JSON.stringify(under)}`);
    // Every provider fold summary is a >= 44 px target on the phone with its content vertically centred (computed
    // style + measured box): the 44 px phone rule the fold stylesheet promises, checked as rendered geometry.
    const folds = await foldTargets();
    assert.ok(folds.length >= 7, `${state}: the phone sweep measured the provider fold summaries: ${JSON.stringify(folds)}`);
    assert.deepEqual(folds.filter((f) => f.h < 44 || f.w < 44), [], `${state}: a fold summary is under 44 px on a phone: ${JSON.stringify(folds)}`);
    assert.deepEqual(folds.filter((f) => f.alignItems !== "center"), [], `${state}: a fold summary's content is not centred (align-items): ${JSON.stringify(folds)}`);
    assert.deepEqual(folds.filter((f) => f.outside), [], `${state}: a fold summary's content overflows its box: ${JSON.stringify(folds)}`);
    assert.deepEqual(folds.filter((f) => !(f.offCentre <= 1.5)), [], `${state}: a fold summary's content is off centre: ${JSON.stringify(folds)}`);
  };
  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("about:blank");
    await page.goto(`${s.base}/#/settings/accounts/claude`);
    await until("Claude drew its mesh-shared key row", async () => (await page.locator('[data-item="accounts.api-keys#shared"] .button-link').count()) === 1, 15_000);
    await sweep("default (mesh-shared Claude key row)");
    // OpenAI open: its switched-off provider note draws Open Models, and its key row draws Mesh settings too.
    await page.locator('[data-fold-group="providers-openai"] .fold-summary').click();
    await page.locator('[data-item="accounts.api-keys#provider-off"] .button-link').waitFor({ timeout: 15_000 });
    await sweep("OpenAI open (provider-off Open Models + mesh-shared)");
    // Fireworks open: the failed check line draws Try Again and Open Models.
    await page.locator('[data-fold-group="providers-fireworks"] .fold-summary').click();
    await page.locator('[data-item="accounts.test-key#fireworks-check"] .button-link').first().waitFor({ timeout: 15_000 });
    await until("Fireworks failure line draws Try Again", async () => (await page.locator('[data-item="accounts.test-key#fireworks-check"] .button-link').count()) === 2, 15_000);
    await sweep("Fireworks failure (Try Again + Open Models)");
    // Confirm open on Claude: Remove Key's confirm, still all targets at least 44 px.
    await page.locator('[data-fold-group="providers-claude"] .fold-summary').click();
    const keyRow = page.getByTestId("key-row-anthropic");
    await keyRow.locator('[data-row="accounts.remove-key"] button').first().click();
    await keyRow.locator(".confirm").waitFor({ timeout: 10_000 });
    await sweep("Remove Key confirm open");
    await keyRow.locator(".confirm button.button-ghost").click();
    await until("the confirm closes", async () => (await keyRow.locator(".confirm").count()) === 0, 5_000);
    // Desktop: the 19 px inline button-link is unchanged (the 44 px rule is phone-only).
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto("about:blank");
    await page.goto(`${s.base}/#/settings/accounts/claude`);
    const mesh = page.locator('[data-item="accounts.api-keys#shared"] .button-link');
    await mesh.waitFor({ timeout: 15_000 });
    const desktop = await mesh.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { w: Math.round(r.width), h: Math.round(r.height) };
    });
    const phoneMesh = await (async () => {
      await page.setViewportSize({ width: 390, height: 844 });
      await frames(page);
      return page.locator('[data-item="accounts.api-keys#shared"] .button-link').evaluate((el) => {
        const r = el.getBoundingClientRect();
        return { w: Math.round(r.width), h: Math.round(r.height) };
      });
    })();
    assert.ok(desktop.h < 44, `desktop keeps the inline size, not the 44 px phone target: ${JSON.stringify(desktop)}`);
    assert.ok(phoneMesh.h >= 44 && phoneMesh.w >= 44, `phone Mesh settings is at least 44 px: ${JSON.stringify(phoneMesh)}`);
  } finally {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.unroute("**/api/settings/accounts/keys");
    await page.unroute("**/api/settings/models/check/fireworks");
    page.off("pageerror", onErr);
  }
  assert.deepEqual(errors, [], "no page errors");
});

test("Add Login keeps the list in place during refresh and reveals the code and actions together", { skip: h.skip, timeout: 90_000 }, async () => {
  const { page, s } = h;
  const url = `https://example.org/authorize?state=${"x".repeat(400)}`;
  const logins = Array.from({ length: 14 }, (_, i) => ({
    id: `l-${String(i).padStart(8, "0")}`, identity: { accountUuid: `u${i}`, email: `user${i}@example.org` },
    enabled: true, signedIn: true, standing: { state: "ready" },
  }));
  const accounts = { device: { id: "local", label: "Here" }, logins, elsewhere: [], flow: null };
  await page.route("**/api/claude/accounts/flow", (r) => r.fulfill({ json: r.request().method() === "DELETE" ? accounts : { state: "waiting", url } }));
  await page.route("**/api/claude/accounts", (r) => r.fulfill({ json: accounts }));
  for (const width of [1440, 375]) {
    await page.goto("about:blank");
    await page.goto(`${s.base}/#/settings/accounts/claude`);
    await page.setViewportSize({ width, height: 760 });
    assert.equal(await page.evaluate(() => innerWidth), width);
    const panel = page.locator("#settings-panel-accounts");
    const add = panel.getByRole("button", { name: "Add Login" });
    await add.waitFor();
    // Plenty of space below Add on desktop; on the phone the new step needs to come into view.
    await add.evaluate((el, block) => el.scrollIntoView({ block }), width === 375 ? "end" as const : "center" as const);
    await frames(page);
    const scroll = () => panel.evaluate((el) => el.scrollTop);
    const before = await scroll();
    assert.ok(before > 1000, "the form is well below the first screen of logins");
    let hold!: (r: Route) => void;
    const refresh = new Promise<Route>((resolve) => { hold = resolve; });
    await page.route("**/api/claude/accounts", hold, { times: 1 });
    await add.click();
    const request = await refresh;
    await frames(page);
    const during = await scroll();
    await request.fulfill({ json: accounts });
    await panel.getByRole("textbox", { name: "Code" }).waitFor();
    await frames(page);
    assert.ok(during >= before, `refresh scrolled away from the login: ${before} → ${during}`);
    if (width === 1440) assert.equal(await scroll(), before, "no scrolling when the step already fits");
    const flow = panel.locator('[data-item="accounts.add-login#code"]');
    assert.equal(await flow.getByRole("link").getAttribute("href"), url);
    const bounds = (loc: Locator) => loc.evaluate((el) => {
      const { top, bottom } = el.getBoundingClientRect();
      return { top, bottom };
    });
    const box = await bounds(panel);
    const step = await bounds(flow);
    assert.ok(step.top >= box.top && step.bottom <= box.bottom, "the code step fits inside the visible panel");
    assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth), "no sideways scroll");
    const cancel = flow.getByRole("button", { name: "Cancel" });
    const finish = flow.getByRole("button", { name: "Finish Sign-In" });
    assert.equal((await bounds(cancel)).top, (await bounds(finish)).top, "one action row");
    assert.equal((await bounds(flow.getByRole("link"))).top, (await bounds(flow.getByRole("button", { name: "Copy Link" }))).top, "one link row");
    assert.equal(await finish.isEnabled(), false);
    await flow.getByRole("textbox").fill("sample");
    assert.equal(await finish.isEnabled(), true);
    await cancel.click();
    await add.waitFor();
  }
});

test("OpenAI reveals the device or browser sign-in step and copies the full link on a phone", { skip: h.skip, timeout: 90_000 }, async () => {
  const { page, s } = h;
  const url = `https://example.org/authorize?state=${"y".repeat(400)}`;
  const info = { signedIn: false, codexAppSignedIn: false, meshSharesLogins: false, apiKeysOnly: false, flow: null };
  await page.route("**/api/settings/accounts/openai", (r) => r.fulfill({ json: info }));
  for (const state of ["code", "browser"]) {
    const flow = { state, url, userCode: "ABCD-EFGH" };
    await page.route("**/api/settings/accounts/openai/login", (r) => r.fulfill({ json: flow }));
    await page.goto("about:blank");
    await page.goto(`${s.base}/#/settings/accounts/openai`);
    await page.setViewportSize({ width: 375, height: 650 });
    assert.equal(await page.evaluate(() => innerWidth), 375);
    const panel = page.locator("#settings-panel-accounts");
    const signIn = panel.getByRole("button", { name: "Sign In", exact: true });
    await signIn.evaluate((el) => el.scrollIntoView({ block: "end" }));
    await signIn.click();
    const step = panel.locator(`[data-item="accounts.openai-sign-in#by-${state}"]`);
    await step.waitFor();
    await frames(page);
    assert.ok(await step.evaluate((el) => {
      const box = el.getBoundingClientRect();
      const view = el.closest(".settings-panel")!.getBoundingClientRect();
      return box.top >= view.top && box.bottom <= view.bottom;
    }), `${state} step fits in the panel`);
    await page.evaluate(() => Object.defineProperty(navigator, "clipboard", { value: { writeText: async (url: string) => { document.body.dataset.copied = url; } } }));
    await step.getByRole("button", { name: "Copy Link" }).click();
    assert.equal(await page.evaluate(() => document.body.dataset.copied), url);
    await step.getByRole("button", { name: "Copied" }).waitFor();
    await step.getByRole("button", { name: "Cancel" }).click();
    await page.unroute("**/api/settings/accounts/openai/login");
  }
});
