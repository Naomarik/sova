// Run: pnpm test:int server/forms-accounts-take-back-browser.integration.test.ts
// Settings → Accounts' logins moved to a linked Sova (§app.claude-logins/move-to-linked), in a real Chrome: no section
// when none was moved; Take Back shows it is working, can't be pressed twice (nor after Settings was closed and opened)
// and leaves the rest of the page usable; a refusal stays on its row; done, the list is read again. The note is
// seeded and the take-back's answer held here: the move itself is server/mesh/login-move.integration.test.ts's.
import assert from "node:assert/strict";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { Route } from "playwright-core";
import { formsBrowser, until } from "./forms-browser.test.helper";

const ID = "l-000000a1";
const h = formsBrowser();

test("a moved login's row: absent with none moved, one take-back at a time with the page usable, a refusal on the row, gone once it is back", { skip: h.skip, timeout: 180_000 }, async () => {
  const { s, page } = h;
  const file = join(s.agentDir, "sova", "claude-handed-over.json");
  const peers = join(s.agentDir, "sova", "peers.json");
  const open = async () => {
    await page.goto("about:blank");
    await page.goto(`${s.base}/#/settings/accounts/claude`);
    await page.getByRole("button", { name: "Add Login" }).waitFor();
  };
  const moved = page.getByTestId("claude-moved");
  await open();
  assert.equal(await moved.count(), 0);
  assert.equal(await page.getByRole("heading", { name: /logins moved/i }).count(), 0, "no moved-logins heading when none moved");

  writeFileSync(file, JSON.stringify({ version: 1, logins: { [ID]: { id: ID, email: "a@example.com", plan: "Pro", peer: "desk", peerLabel: "Desk", peerNode: "n-desk", at: Date.now(), group: "g" } } }));
  await open();
  assert.equal(await page.getByRole("heading", { name: /logins moved/i }).count(), 1, "the moved-logins section is headed");
  assert.equal(await moved.getByText(/no longer linked/).count(), 1);
  assert.equal(await moved.getByRole("button").count(), 0, "no button that can only fail");

  writeFileSync(peers, JSON.stringify({ version: 1, self: { id: "here", label: "Here" }, peers: [{ id: "desk", label: "Desk", nodeId: "n-desk", dnsName: "desk.example.invalid" }] }));
  const home = await fetch(`${s.base}/api/mesh/home`, { method: "POST", headers: { "x-sova-token": s.token, "content-type": "application/json" }, body: "{}" });
  assert.ok(home.ok);
  const held: Route[] = [];
  await page.route(`**/api/claude/accounts/${ID}/take-back`, (r) => void held.push(r));
  await open();
  const row = moved.locator(`[data-login="${ID}"]`);
  const button = row.getByRole("button");
  await button.click();
  await until("it is working", async () => (await button.getAttribute("aria-busy")) === "true" && (await button.getAttribute("aria-disabled")) === "true" && (await row.getAttribute("aria-busy")) === "true");
  // The busy sentence is asserted here once; the later busy checks assert the state (aria-busy/aria-disabled) only.
  await until("the working button says it is taking back", async () => ((await button.innerText()) ?? "").replace(/\s+/g, " ").trim() === "Taking Back…");
  assert.equal(await row.getByText(/up to 3 minutes/).count(), 1);
  await button.click({ force: true });
  // Another change meanwhile: it saves, and its answer (which lists no moved login) leaves the row and its state.
  const use = page.locator('[data-login="default"] .accounts-login-toggle input');
  const on = await use.isChecked();
  await page.locator('[data-login="default"] .accounts-login-toggle').click();
  await until("the switch saved", async () => (await use.isChecked()) !== on && (await use.isEnabled()));
  assert.equal(await button.getAttribute("aria-busy"), "true", "still working after another change saved");
  assert.equal(await button.getAttribute("aria-disabled"), "true", "still not pressable after another change saved");
  assert.equal(await row.getAttribute("aria-busy"), "true", "the row stays busy after another change saved");
  await button.focus();
  await page.keyboard.press("Escape");
  await until("Settings closed", async () => (await moved.count()) === 0);
  await page.evaluate(() => void (location.hash = "#/settings/accounts/claude"));
  await moved.waitFor();
  assert.equal(await button.getAttribute("aria-busy"), "true", "still working once opened again");
  assert.equal(await button.getAttribute("aria-disabled"), "true", "still not pressable once opened again");
  assert.equal(await row.getAttribute("aria-busy"), "true", "the row stays busy once opened again");
  await button.click({ force: true });
  assert.equal(held.length, 1);

  await held[0]!.fulfill({ status: 409, json: { code: "peer-offline", error: "Desk can't be reached." } });
  await until("the refusal on the row", async () => (await row.getByRole("alert").innerText()) === "Desk can't be reached.");
  await button.click();
  await until("asked again", async () => held.length === 2);
  assert.equal(await row.getByRole("alert").count(), 0);
  rmSync(file);
  await held[1]!.fulfill({ json: { ok: true } });
  await until("the section gone", async () => (await moved.count()) === 0);
});
