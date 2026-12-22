// Run: pnpm test:int -- server/forms-outreach-browser.integration.test.ts
// Settings → Outreach in a real Chrome (parity OUT-012): a sender's row opens by keyboard to inspect it, one at a time,
// and never changes the default; the open row keeps its Label box, its focus and its text across the 5 s read; and
// These peers with no peer on stays on the page alone. In the "forms" group.
import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { formsBrowser, until } from "./forms-browser.test.helper";

const h = formsBrowser({ width: 1440, height: 1000 });

test("Enter opens another sender's row without changing the default, and typing in it outlives the 5 s read", { skip: h.skip, timeout: 120_000 }, async () => {
  const { page, s } = h;
  const { authCookieName } = await import("./auth");
  const seeded = await fetch(`${s.base}/api/outreach`, {
    method: "PUT",
    headers: { "content-type": "application/json", cookie: `${authCookieName(s.agentDir)}=${s.token}` },
    body: JSON.stringify({ sender: { local: {} }, acceptFrom: [], numbers: [{ id: "office", socket: join(s.agentDir, "office.sock") }], labels: {} }),
  });
  assert.ok(seeded.ok, `PUT /api/outreach: ${seeded.status} ${await seeded.clone().text()}`);
  const writes: string[] = [];
  page.on("request", (r) => {
    if (r.method() !== "GET" && r.url().includes("/api/outreach")) writes.push(`${r.method()} ${r.url()}`);
  });
  await page.goto(`${s.base}/#/settings/outreach`);
  const row = (name: string) => page.locator('button[data-local="Open Row"]', { hasText: name });
  const open = (name: string) => row(name).getAttribute("aria-expanded");
  const chosen = () => page.getByLabel("Default sender").evaluate((el) => (el as HTMLSelectElement).selectedOptions[0]?.text);
  await until("both senders are listed, the default open", async () => (await open("This host")) === "true" && (await open("office")) === "false", 30_000);
  assert.equal(await chosen(), "This host");

  await row("office").focus();
  await page.keyboard.press("Enter");
  await until("office is open and This host is not", async () => (await open("office")) === "true" && (await open("This host")) === "false");
  assert.ok(await row("office").evaluate((el) => el === document.activeElement), "the row keeps the focus");
  assert.equal(await chosen(), "This host", "opening a row never changes the default");
  await page.getByText("No unsaved changes.").waitFor();
  await page.keyboard.press("Space");
  await until("Space folds it", async () => (await open("office")) === "false");
  await page.keyboard.press("Space");
  await until("and opens it", async () => (await open("office")) === "true");

  const label = page.getByLabel("Label");
  await label.fill("Front");
  const box = await label.elementHandle();
  const read = await page.waitForResponse((r) => /\/api\/outreach(\?|$)/.test(r.url()), { timeout: 15_000 });
  await read.finished();
  await page.keyboard.type(" desk");
  assert.ok(await label.evaluate((el, was) => el === was, box), "the same box after the read");
  assert.equal(await label.inputValue(), "Front desk");

  await label.fill("");
  await page.getByLabel("Accept sends from").selectOption({ label: "These peers" });
  await page.getByText("Until then it stays on No other host.").waitFor();
  await page.getByText("No unsaved changes.").waitFor();
  assert.deepEqual(writes, [], "nothing was written");
});
