// Run: pnpm test:int -- server/forms-outreach-browser.integration.test.ts
// Settings → Outreach in a real Chrome (parity OUT-012): a sender's row opens by keyboard to inspect it, one at a time,
// and never changes the default; the open row keeps its Label box, its focus and its text across the 5 s read; and
// These peers with no peer on stays on the page alone. A folded row stays folded while another is read, and a row that
// can't be read says so. What is being typed in the open row outlives the list of senders arriving. In the "forms" group.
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

test("a folded sender stays folded while another is read; one that can't be read says so, and opens on the next press", { skip: h.skip, timeout: 120_000 }, async () => {
  const { page, s } = h;
  // How the read of office's state answers: held until released, refused, or as the server does.
  let office: "held" | "refused" | "real" = "held";
  let release = () => {};
  let asked = 0;
  await page.route(
    (url) => url.pathname === "/api/outreach" && url.searchParams.get("sender") === "local:office",
    async (route) => {
      asked++;
      if (office === "held") await new Promise<void>((r) => (release = r));
      return office === "refused" ? route.fulfill({ status: 503, json: { error: "Stubbed: not now." } }) : route.continue();
    },
  );
  await page.goto("about:blank");
  await page.goto(`${s.base}/#/settings/outreach`);
  const row = (name: string) => page.locator('button[data-local="Open Row"]', { hasText: name });
  const open = (name: string) => row(name).getAttribute("aria-expanded");
  const unread = page.locator('[data-item="outreach.sender#unreadable"]');
  await until("both senders are listed, the default open", async () => (await open("This host")) === "true" && (await open("office")) === "false", 30_000);
  await row("This host").click();
  await until("This host folds", async () => (await open("This host")) === "false");
  // Every state the rows go through from here on, not only the ones a poll happens to see.
  await page.evaluate(() => {
    const seen: string[] = ((window as any).__seen = []);
    const first = document.querySelector('button[data-local="Open Row"]')!;
    new MutationObserver(() => seen.push(first.getAttribute("aria-expanded")!)).observe(first, { attributes: true, attributeFilter: ["aria-expanded"] });
  });
  const reopened = () => page.evaluate(() => (window as any).__seen as string[]);

  await row("office").click();
  await until("office is asked for", async () => asked > 0);
  assert.deepEqual([await open("This host"), await open("office"), await unread.count()], ["false", "false", 0], "nothing moves until office is read");
  office = "refused";
  release();
  await unread.waitFor();
  assert.equal((await unread.textContent())!.trim(), "This sender can't be read. Press it again to retry.");
  assert.equal(await unread.evaluate((el) => el.closest(".open-row")!.querySelector("button")!.textContent), "office", "said under the row that was pressed");
  assert.deepEqual([await open("This host"), await open("office")], ["false", "false"]);

  office = "real";
  await row("office").click();
  await until("office opens", async () => (await open("office")) === "true");
  assert.equal(await unread.count(), 0, "read now: nothing is said");
  assert.deepEqual(await reopened(), [], "This host never sprang open");
  await row("This host").click();
  await until("This host opens on a press, though it was folded before", async () => (await open("This host")) === "true" && (await open("office")) === "false");
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

test("typing in the open sender's row goes on when the list of senders arrives", { skip: h.skip, timeout: 120_000 }, async () => {
  const { page, s } = h;
  const numbers = [{ id: "office", socket: join(s.agentDir, "office.sock") }];
  for (const [what, box, typed] of [
    ["its Label", '[data-item="outreach.labels"] input', ["Fro", "nt desk"]],
    ["the box of its question", '[data-row="outreach.unlink"] .confirm input', ["UNL", "INK"]],
  ] as const) {
    let release = () => {};
    const held = new Promise<void>((r) => (release = r));
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await page.route(
      (url) => url.pathname === "/api/outreach" || url.pathname === "/api/outreach/senders",
      async (route) => {
        const status = { state: "open", me: "…400" };
        if (route.request().url().endsWith("/senders")) {
          await held;
          return route.fulfill({
            json: {
              senders: [
                { id: "local", where: "local", label: "This host", status, chosen: true },
                { id: "local:office", where: "local", socket: numbers[0]!.socket, label: "office", status, chosen: false },
                { id: "peer:nDESK", where: "peer", label: "desk.example", status, chosen: false },
              ],
            },
          });
        }
        const real = (await (await route.fetch()).json()) as { file: object };
        return route.fulfill({ json: { ...real, file: { ...real.file, sender: { local: {} }, numbers }, selected: "local", sender: status, peers: [{ nodeId: "nDESK", label: "desk.example" }] } });
      },
    );
    await page.goto("about:blank");
    await page.goto(`${s.base}/#/settings/outreach`);
    const unlink = page.locator('[data-row="outreach.unlink"] > .cluster > button');
    await until("the open sender can be used before the list is read", async () => (await unlink.isVisible()) && (await unlink.isEnabled()), 30_000);
    if (what !== "its Label") await unlink.click();
    const input = page.locator(box);
    await input.focus();
    await page.keyboard.type(typed[0]);
    const was = await input.elementHandle();
    release();
    await page.locator('button[data-local="Open Row"]', { hasText: "desk.example" }).waitFor();
    assert.ok(await input.evaluate((el, w) => el === w && el === document.activeElement, was), `${what}: the same box, with the focus`);
    await page.keyboard.type(typed[1]);
    assert.equal(await input.inputValue(), typed.join(""), what);
  }
  await page.unrouteAll({ behavior: "ignoreErrors" });
});
