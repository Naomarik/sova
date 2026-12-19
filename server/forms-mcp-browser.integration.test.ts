// Run: pnpm test:int -- server/forms-mcp-browser.integration.test.ts
// Settings → MCP Servers in a real Chrome (Desk 3 re-check P6, P5): a card is NOT rebuilt on a switch's save, a
// Check Again or the 30 s list read — the card's element, its switch and its Check Again are the same nodes after
// each — and a secret box being typed in keeps its element, its focus, its keys and its text across the 30 s read.
// The closed card's Check Again runs the check route, never the Remove action (both marks live on the page).
// Focus on the acted-on control itself is blurred while Kit's SwitchRow/ButtonRow disables it for its own write
// (Kit's, as today's Toggle did); what this file holds is that no rebuild throws the card away.
// In the "forms" group.
import assert from "node:assert/strict";
import { join } from "node:path";
import { before, test } from "node:test";
import type { Page } from "playwright-core";
import { formsBrowser, until } from "./forms-browser.test.helper";

const h = formsBrowser({ width: 1440, height: 1000 });
const skip = h.skip;
let page: Page;
let s: typeof h.s;
let cookie: string;

/** The stand-in MCP program the servers run (a real Check connects to it). */
const STUB = join(import.meta.dirname, "harness", "pi", "testing", "mcp-stub.fixture.mjs");

/** A page-only write (the install's cookie, as the operator's own browser sends): seed one server through the real route. */
async function addServer(name: string, withSecret: boolean): Promise<void> {
  const r = await fetch(`${s.base}/api/mcp/servers`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({
      way: "command",
      name,
      command: `node ${STUB} --name ${name} --tools read_notes,write_notes`,
      ...(withSecret ? { secretName: "API_KEY", secret: "s3cret" } : {}),
    }),
  });
  assert.ok(r.ok, `POST /api/mcp/servers ${name}: ${r.status} ${await r.text()}`);
}

before(async () => {
  if (skip) return;
  ({ page, s } = h);
  const { authCookieName } = await import("./auth");
  cookie = `${authCookieName(s.agentDir)}=${s.token}`;
  await addServer("notes", true);
  await addServer("plain", false);
});

const card = (name: string) => page.locator(`article.mcps-card[aria-label="${name}"]`);
/** Elements remembered on window.__seen by name; a check below proves the SAME node is still in the document. */
const remember = (locator: ReturnType<typeof card>, key: string) =>
  locator.evaluate((n, k) => {
    const w = window as unknown as { __seen?: Record<string, Element> };
    (w.__seen ??= {})[k] = n;
  }, key);
const sameNode = (key: string) =>
  page.evaluate((k) => {
    const el = (window as unknown as { __seen?: Record<string, Element> }).__seen?.[k];
    return !!el && document.contains(el);
  }, key);
const focusedKey = () =>
  page.evaluate(() => {
    const seen = (window as unknown as { __seen?: Record<string, Element> }).__seen ?? {};
    return Object.keys(seen).find((k) => document.activeElement === seen[k]) ?? null;
  });

test("a switch save, Check Again and the 30 s read keep each card's element; the secret box keeps its focus, keys and text across the read", { skip, timeout: 180_000 }, async () => {
  await page.goto("about:blank");
  await page.goto(`${s.base}/#/settings/mcp-servers`);
  await page.locator(".settings-modal").waitFor({ timeout: 30_000 });
  await until("the two server cards", async () => (await card("notes").count()) === 1 && (await card("plain").count()) === 1, 20_000);
  await remember(card("notes"), "notesCard");
  await remember(card("plain"), "plainCard");

  // 1) Focus on "plain"'s New Chats switch and press Space: the switch saves, and the card, the switch input and the
  //    other card are the same elements afterwards (no rebuild).
  const plainSwitch = card("plain").locator('input[type="checkbox"]').first();
  await plainSwitch.focus();
  await remember(plainSwitch, "switch");
  const patched = page.waitForResponse((r) => r.url().includes("/api/mcp/rows/") && r.request().method() === "PATCH", { timeout: 15_000 });
  await page.keyboard.press("Space");
  await patched;
  await until("the switch saved", async () => (await plainSwitch.isChecked()) === false && (await plainSwitch.isEnabled()), 10_000);
  assert.equal(await sameNode("switch"), true, "the switch input is the same element after its save (the card was not rebuilt)");
  assert.equal(await sameNode("notesCard"), true, "the other card is the same element after the save");
  assert.equal(await sameNode("plainCard"), true, "the acted-on card is the same element after the save");

  // 2) Focus on "notes"' Check Again and press Enter: it checks, the button and both cards are the same elements, and
  //    the closed card's Check Again ran the check route (no Remove confirm opened beside it).
  const check = card("notes").locator('button[data-item="mcp-servers.check"]');
  await check.focus();
  await remember(check, "check");
  const checked = page.waitForResponse((r) => r.url().endsWith("/check") && r.request().method() === "POST", { timeout: 15_000 });
  await page.keyboard.press("Enter");
  await checked;
  await until("Check Again finished", async () => (await card("notes").locator('[data-item="mcp-servers.remove-server#confirm"]').count()) === 0 && (await check.isEnabled()), 10_000);
  assert.equal(await sameNode("check"), true, "the Check Again button is the same element after it ran (the card was not rebuilt)");
  assert.equal(await sameNode("notesCard"), true, "the card is the same element after Check Again");

  // 3) Open "notes", Replace its secret and type "abc"; when the 30 s list read lands the box is the same element,
  //    still focused; the next keys reach it.
  await card("notes").locator('button[data-local="Details"]').click();
  await card("notes").locator('button[data-item="mcp-servers.secrets#replace"]').click();
  const box = card("notes").locator('input[type="password"]');
  await box.waitFor({ timeout: 10_000 });
  await box.focus();
  await page.keyboard.type("abc");
  assert.equal(await box.inputValue(), "abc");
  await remember(box, "secretBox");
  const read = page.waitForResponse((r) => r.url().endsWith("/api/mcp/servers") && r.request().method() === "GET", { timeout: 40_000 });
  await read;
  await page.waitForTimeout(300);
  assert.equal(await sameNode("secretBox"), true, "the secret box is the same element after the 30 s read (the card was not rebuilt)");
  assert.equal(await focusedKey(), "secretBox", "the secret box still has focus after the 30 s read");
  await page.keyboard.type("def");
  assert.equal(await box.inputValue(), "abcdef", "the keys typed after the 30 s read reach the same box (the earlier text stayed)");
  assert.equal(await sameNode("notesCard"), true, "the card is the same element after the 30 s read");
});
