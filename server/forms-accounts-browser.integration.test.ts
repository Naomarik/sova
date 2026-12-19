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
import { formsBrowser, until } from "./forms-browser.test.helper";

const h = formsBrowser();

const ID = "l-000000b1";

test("the rename box: focus/select, placeholder, Escape/Cancel discard, Enter saves and closes, blank, too-long; per-item reset across a part switch", { skip: h.skip, timeout: 180_000 }, async () => {
  const { s, page } = h;
  // Seed one named login on this computer (no mesh, no real login or ~/.pi); the agent's own claude-projects/
  // keeps the stand-in's login directory links out of the sentinel home.
  mkdirSync(join(s.agentDir, "claude-projects"), { recursive: true });
  writeFileSync(join(s.agentDir, "claude-accounts.json"), JSON.stringify({ version: 1, logins: [{ id: ID, label: "Work", addedAt: Date.UTC(2026, 0, 5), enabled: true, device: null, identity: { accountUuid: "u-work", email: "work@example.com" } }], devices: {} }));
  // A saved Anthropic key so the shared key row draws its saved state (with Remove); its first-open check is answered here.
  writeFileSync(join(s.agentDir, "auth.json"), JSON.stringify({ anthropic: { type: "api_key", key: "sk-ant-test-1234" } }));
  await page.route("**/api/settings/accounts/keys/anthropic/test", (route) =>
    route.fulfill({ json: { provider: "anthropic", name: "Anthropic", tab: "claude", saved: true, last4: "1234", source: "saved", envSet: false, status: "unchecked", checkable: true, providerEnabled: true } }),
  );
  page.on("pageerror", (err) => console.error("PAGEERROR:", err.message));
  const id = ID;

  const writes: { method: string; path: string; body: unknown }[] = [];
  page.on("request", (req) => {
    const u = new URL(req.url());
    if (req.method() !== "GET") writes.push({ method: req.method(), path: u.pathname, body: req.postData() ? JSON.parse(req.postData()!) : undefined });
  });
  const labelWrites = () => writes.filter((w) => w.method === "PATCH" && w.path === `/api/claude/accounts/${id}` && !!w.body && typeof w.body === "object" && "label" in w.body);
  const row = page.locator(`[data-login="${id}"]`);
  const box = page.locator(".accounts-rename input");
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
  await page.locator('.accounts-rename [data-local="Cancel Rename"]').click();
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
  await until("the new name shows", async () => (await row.locator(".accounts-login-name").innerText()) === "New Work");
  assert.deepEqual(labelWrites().map((w) => w.body), [{ label: "New Work" }], "one PATCH carries the new label");
  assert.equal(writes.length, 1, "Enter sends one write only");
  await until("focus returns to Rename", async () => await page.evaluate(() => document.activeElement?.getAttribute("data-local") === "Rename Login"));

  // B8: a blank name clears the label (label: null) and closes the box.
  writes.length = 0;
  await openRename();
  await box.fill("");
  await box.press("Enter");
  await closeRename();
  await until("the cleared name shows", async () => (await row.locator(".accounts-login-name").innerText()) !== "New Work");
  assert.deepEqual(labelWrites().map((w) => w.body), [{ label: null }], "blank clears the label");
  assert.equal(writes.length, 1);
  await openRename();
  await box.fill("Work");
  await box.press("Enter");
  await closeRename();
  await until("the name shows again", async () => (await row.locator(".accounts-login-name").innerText()) === "Work");

  // B7: too-long names stay red, Save Name waits, Enter sends nothing and keeps the box open.
  writes.length = 0;
  await openRename();
  await box.fill("x".repeat(81));
  await page.locator(".accounts-rename .field-error", { hasText: "Login name can be at most 80 characters." }).waitFor();
  assert.equal(await page.getByRole("button", { name: "Save Name" }).isDisabled(), true, "Save Name waits while the name is too long");
  await box.press("Enter");
  await page.waitForTimeout(150);
  assert.equal(labelWrites().length, 0, "a too-long name sends nothing");
  assert.equal(await box.count(), 1, "the too-long box stays open");
  await box.press("Escape");
  await closeRename();

  // C4: the rename box and its typed text do not survive switching parts away and back.
  await openRename();
  await box.fill("Typed");
  await page.locator('[data-part="openai"] > summary').click();
  await until("OpenAI opened", async () => (await page.locator('[data-part="openai"]').getAttribute("open")) !== null);
  await page.locator('[data-part="claude"] > summary').click();
  await until("Claude opened again", async () => (await page.locator('[data-part="claude"]').getAttribute("open")) !== null);
  assert.equal(await box.count(), 0, "the rename box is closed after the round trip");
  assert.equal(await row.locator(".accounts-login-name").innerText(), "Work");
  await openRename();
  assert.equal(await box.inputValue(), "Work", "the abandoned rename text is gone after the round trip");
  await box.press("Escape");
  await closeRename();

  // C3: the Remove Login confirm does not survive the round trip.
  await row.getByRole("button", { name: /^Remove / }).click();
  await row.locator(".confirm").waitFor();
  await page.locator('[data-part="openai"] > summary').click();
  await until("OpenAI opened", async () => (await page.locator('[data-part="openai"]').getAttribute("open")) !== null);
  await page.locator('[data-part="claude"] > summary').click();
  await until("Claude opened again", async () => (await page.locator('[data-part="claude"]').getAttribute("open")) !== null);
  assert.equal(await row.locator(".confirm").count(), 0, "the Remove Login confirm is closed after the round trip");

  // C2: the Remove Key confirm does not survive the round trip.
  const keyRow = page.getByTestId("key-row-anthropic");
  await keyRow.getByRole("button", { name: "Remove" }).click();
  await keyRow.locator(".confirm").waitFor();
  await page.locator('[data-part="openai"] > summary').click();
  await until("OpenAI opened", async () => (await page.locator('[data-part="openai"]').getAttribute("open")) !== null);
  await page.locator('[data-part="claude"] > summary').click();
  await until("Claude opened again", async () => (await page.locator('[data-part="claude"]').getAttribute("open")) !== null);
  assert.equal(await keyRow.locator(".confirm").count(), 0, "the Remove Key confirm is closed after the round trip");
});
