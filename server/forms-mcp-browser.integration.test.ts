// Run: pnpm test:int -- server/forms-mcp-browser.integration.test.ts
// Settings → MCP Servers in a real Chrome:
// - P6/Kit 119: a card is NOT rebuilt on a switch's save, a Check Again or the 30 s list read — the card's element,
//   its switch and its Check Again are the same nodes after each — AND the acted-on control keeps focus while its own
//   write runs (Kit 119: aria-disabled, not native disabled): Space on a switch leaves focus on it, Enter on Check
//   Again leaves focus on it. A secret box being typed in keeps its element, its focus, its keys and its text across
//   the 30 s read. The closed card's Check Again runs the check route, never the Remove action.
// - P7 / Kit 124: typing in a secret box then flipping another server's switch must leave the typed text VISIBLE in
//   the input, and Save Secret must send that same text (Kit's settle keeps a part's typed text for fields the save
//   did not carry).
// - Finding "add server" or "add extension" puts focus on that button: it stands in its list's heading, while the
//   setting the find box names is a form that isn't drawn until the button is pressed.
// - An extension's Remove question stands in Remove's place, and focus goes in and back out with it.
// - On a phone, a closed server's button never stands on its name or its state.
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

const card = (name: string) => page.locator(`article[data-mcp-id][aria-label="${name}"]`);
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

/** Settings → MCP Servers freshly loaded, the two cards drawn. */
async function openPage(): Promise<void> {
  await page.goto("about:blank");
  await page.goto(`${s.base}/#/settings/mcp-servers`);
  await page.locator(".settings-modal").waitFor({ timeout: 30_000 });
  await until("the two server cards", async () => (await card("notes").count()) === 1 && (await card("plain").count()) === 1, 20_000);
  await remember(card("notes"), "notesCard");
  await remember(card("plain"), "plainCard");
}

test("a switch save, Check Again and the 30 s read keep each card's element; the acted-on controls keep focus; the secret box keeps its focus, keys and text across the read", { skip, timeout: 180_000 }, async () => {
  await openPage();

  // 1) Focus on "plain"'s New Chats switch and press Space: the switch saves, and the card, the switch input and the
  //    other card are the same elements afterwards (no rebuild). Kit 119: focus STAYS on the switch (no native
  //    disabled while its own write runs).
  const plainSwitch = card("plain").locator('input[type="checkbox"]').first();
  await plainSwitch.focus();
  await remember(plainSwitch, "switch");
  const patched = page.waitForResponse((r) => r.url().includes("/api/mcp/rows/") && r.request().method() === "PATCH", { timeout: 15_000 });
  await page.keyboard.press("Space");
  await patched;
  await until("the switch saved", async () => (await plainSwitch.isChecked()) === false && (await plainSwitch.getAttribute("aria-disabled")) === null, 10_000);
  assert.equal(await sameNode("switch"), true, "the switch input is the same element after its save (the card was not rebuilt)");
  assert.equal(await focusedKey(), "switch", "focus stays on the switch after Space: its own write ran aria-disabled, not native disabled (Kit 119)");
  assert.equal(await sameNode("notesCard"), true, "the other card is the same element after the save");
  assert.equal(await sameNode("plainCard"), true, "the acted-on card is the same element after the save");

  // 2) Focus on "notes"' Check Again and press Enter: it checks, the button and both cards are the same elements,
  //    focus stays on the button (Kit 119), and the closed card's Check Again ran the check route (no Remove confirm).
  const check = card("notes").locator('[data-item="mcp-servers.check"] button');
  await check.focus();
  await remember(check, "check");
  const checked = page.waitForResponse((r) => r.url().endsWith("/check") && r.request().method() === "POST", { timeout: 15_000 });
  await page.keyboard.press("Enter");
  await checked;
  await until("Check Again finished", async () => (await card("notes").locator('[data-item="mcp-servers.remove-server#confirm"]').count()) === 0 && (await check.getAttribute("aria-disabled")) === null, 10_000);
  assert.equal(await sameNode("check"), true, "the Check Again button is the same element after it ran (the card was not rebuilt)");
  assert.equal(await focusedKey(), "check", "focus stays on Check Again after Enter: its write ran aria-disabled, not native disabled (Kit 119)");
  assert.equal(await sameNode("notesCard"), true, "the card is the same element after Check Again");

  // 3) Open "notes", Replace its secret and type "abc"; when the 30 s list read lands the box is the same element,
  //    still focused; the next keys reach it.
  await card("notes").locator('button[data-local="Open Row"]').click();
  await card("notes").locator('button[data-item="mcp-servers.secrets#replace"]').click();
  const box = card("notes").locator('input[type="password"]');
  await box.waitFor({ timeout: 10_000 });
  await box.focus();
  await page.keyboard.type("abc");
  assert.equal(await box.inputValue(), "abc");
  await remember(box, "secretBox");
  // The 30 s list read answers with "notes" in another state, so the chip's update proves the read landed in the page
  // (no blind wait after the response): route the read to a state different from the chip drawn now.
  const chip = card("notes").locator(".mcps-chip");
  await chip.waitFor({ state: "attached", timeout: 10_000 });
  const shownMark = await chip.getAttribute("data-item");
  const nextState = shownMark === "mcp-servers.check#connected" ? "failed" : "connected";
  const nextMark = nextState === "failed" ? "mcp-servers.check#failed" : "mcp-servers.check#connected";
  await page.route("**/api/mcp/servers", async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    const res = await route.fetch();
    const body = (await res.json()) as { servers: Record<string, unknown>[] };
    for (const s of body.servers) if (s.name === "notes") s.state = nextState;
    await route.fulfill({ status: res.status(), contentType: "application/json", body: JSON.stringify(body) });
  });
  try {
    const read = page.waitForResponse((r) => r.url().endsWith("/api/mcp/servers") && r.request().method() === "GET", { timeout: 40_000 });
    await read;
    await until("the 30 s list read updated the card's state", async () => (await card("notes").locator(`[data-item="${nextMark}"]`).count()) === 1, 10_000);
    assert.equal(await sameNode("secretBox"), true, "the secret box is the same element after the 30 s read (the card was not rebuilt)");
    assert.equal(await focusedKey(), "secretBox", "the secret box still has focus after the 30 s read");
    await page.keyboard.type("def");
    assert.equal(await box.inputValue(), "abcdef", "the keys typed after the 30 s read reach the same box (the earlier text stayed)");
    assert.equal(await sameNode("notesCard"), true, "the card is the same element after the 30 s read");
  } finally {
    await page.unroute("**/api/mcp/servers");
  }
});

// P7 / Kit 124: a save keeps the typed text of fields it didn't carry, so the rendered input still shows it while the
// screen's write-only fallback holds the text Save Secret sends.
test("Kit 124: typed secret text stays visible in its box after another server's switch save, and Save Secret sends that same text", { skip, timeout: 120_000 }, async () => {
  await openPage();
  await card("notes").locator('button[data-local="Open Row"]').click();
  await card("notes").locator('button[data-item="mcp-servers.secrets#replace"]').click();
  const box = card("notes").locator('input[type="password"]');
  await box.waitFor({ timeout: 10_000 });
  await box.focus();
  await page.keyboard.type("half-typed");
  assert.equal(await box.inputValue(), "half-typed");

  // Flip "plain"'s New Chats switch: a PATCH on another server, no secret route.
  const plainSwitch = card("plain").locator('input[type="checkbox"]').first();
  await plainSwitch.focus();
  const patched = page.waitForResponse((r) => r.url().includes("/api/mcp/rows/") && r.request().method() === "PATCH", { timeout: 15_000 });
  await page.keyboard.press("Space");
  await patched;
  await until("the switch saved", async () => (await plainSwitch.getAttribute("aria-disabled")) === null, 10_000);
  // (a) The box still SHOWS the typed text (the rendered input, not only the binding's fallback).
  assert.equal(await box.inputValue(), "half-typed", "a switch save on another server cleared the visible secret box (Kit 124)");
  // (b) Save Secret then sends that same text.
  const save = card("notes").locator('[data-item="mcp-servers.secrets#save"] button');
  const put = page.waitForResponse((r) => r.url().includes("/secrets/") && r.request().method() === "PUT", { timeout: 15_000 });
  await save.click();
  const req = await put;
  assert.deepEqual(req.request().postDataJSON(), { value: "half-typed" }, "Save Secret sends the typed text");
});

test("finding Add Server or Add Extension puts focus on the button itself", { skip, timeout: 60_000 }, async () => {
  for (const [query, screen, button] of [
    ["add server", "mcp-servers", "Add Server"],
    ["add extension", "extensions", "Add Extension"],
  ] as const) {
    await page.goto("about:blank");
    await page.goto(`${s.base}/#/settings/general`);
    await page.locator(".settings-find-trigger").click();
    await page.keyboard.type(query);
    await page.locator(".settings-find-option").first().waitFor({ timeout: 10_000 });
    await page.keyboard.press("Enter");
    await until(`${button} has focus`, () => page.evaluate(([id, name]) => document.activeElement?.tagName === "BUTTON" && document.activeElement.textContent?.trim() === name && !!document.activeElement.closest(`#settings-panel-${id}`), [screen, button] as const), 10_000);
  }
});

test("an extension's Remove question takes Remove's place: focus goes to Keep, and back to Remove when it is kept", { skip, timeout: 60_000 }, async () => {
  const list = "**/api/extensions/installed";
  await page.route(list, (r) => r.fulfill({ json: { rows: [{ key: "notes", id: "notes", title: "Notes", folder: "/x/notes", state: "off", on: false }], others: [], has: "1.22", home: "/x" } }));
  try {
    await page.goto("about:blank");
    await page.goto(`${s.base}/#/settings/extensions`);
    const remove = page.locator('[data-item="extensions.remove"] > .cluster > button');
    await remove.waitFor({ timeout: 20_000 });
    await remove.focus();
    await page.keyboard.press("Enter");
    const focused = () => page.evaluate(() => document.activeElement?.textContent?.trim());
    await until("focus on Keep", async () => (await focused()) === "Keep", 5_000);
    assert.equal(await remove.isVisible(), false, "the button that asked is still beside its question");
    await page.keyboard.press("Enter");
    await until("focus back on Remove", async () => (await focused()) === "Remove" && (await page.locator(".exts-card .confirm").count()) === 0, 5_000);
  } finally {
    await page.unroute(list);
  }
});

test("on a phone a closed server's button and switch stand under its words, never on them", { skip, timeout: 60_000 }, async () => {
  await page.setViewportSize({ width: 390, height: 900 });
  try {
    await openPage();
    const row = card("notes").locator(".open-row-head");
    await row.locator(".form-row-end button").first().waitFor();
    const [words, end] = await Promise.all([row.locator(".form-row-text > *").evaluateAll((els) => els.map((e) => e.getBoundingClientRect().bottom)), row.locator(".form-row-end").evaluate((e) => e.getBoundingClientRect().top)]);
    assert.ok(Math.max(...words) <= end, `the words end at ${Math.max(...words)}, the button starts at ${end}`);
  } finally {
    await page.setViewportSize({ width: 1440, height: 1000 });
  }
});
