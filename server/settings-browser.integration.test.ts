// Run: pnpm test:int -- server/settings-browser.integration.test.ts
// The harness (build, throwaway server, Chrome, short temp dir, cookie sign-in) is
// forms-browser.test.helper.ts, shared by every area file of the "forms" group.
// Settings in a real browser (§app.settings-dialog/save-bar), against a throwaway server
// (server/testing/hermetic-server.ts) serving this tree's frontend, built fresh into the scratch root
// (a stale dist/ would test old code). The dialog opens clean; typing boxes keep their element and focus
// key by key. Hand-off defaults' Message limit is the seam between a drawn control and the server: an
// invalid value stays red with Save disabled and sends no request; a valid edit sends one real PUT
// /api/baton/settings with messagesMax changed and its sibling photos and files unchanged, and a reload
// shows the saved value. The forms' every field is src/lib/settings-forms-roundtrip.test.ts (unit) and
// every route server/settings-roundtrip.integration.test.ts: this file is the seams between them (the
// boxes, the footer, the request, the reload), which only a browser sees.
// In the "forms" slow group (scripts/test-groups.mjs): a landing runs it only when form code changes.
// Chrome is found as the tour tests find it (discoverTourBrowser): none installed fails.
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { before, describe, test } from "node:test";
import type { Page } from "playwright-core";
import { formsBrowser, keepsFocus, until as untilSeen } from "./forms-browser.test.helper";
import { STAND_IN_MODEL } from "./testing/hermetic-server";

const h = formsBrowser();
const skip = h.skip;
let page: Page;
let s: typeof h.s;
// After the harness's own before (registered first): its server and page, and one helper profile
// of yours for the Profiles tests (Sova creates none of its own).
const route = (model: string, effort: string) => ({ primary: { backend: "claude-code", model, effort }, fallback: null });
before(() => {
  ({ page, s } = h);
  if (!s) return;
  const delegate = { planning: route("claude-opus-5-5", "high"), investigation: route("claude-opus-5-5", "medium"), routine: route("claude-opus-5-5", "medium"), complex: route("claude-opus-5-5", "high") };
  writeFileSync(join(s.agentDir, "subagent-profiles.json"), JSON.stringify({ version: 1, profiles: [{ id: "mine", name: "Mine", delegate, teams: null, members: null, specWriter: null }] }));
});

const NAMES: Record<string, string> = { general: "General", models: "Models", alignment: "Alignment", profiles: "Profiles", overseer: "Overseer", notifications: "Notifications", decisions: "Decisions", summaries: "Summaries", memory: "Memory", organizations: "Hand-off defaults", mesh: "Mesh", "public-links": "Public links" };
/** The Settings dialog (the close-hold asks in a dialog of its own). */
const dialog = () => page.locator('[role="dialog"]:has(#settings-foot-status)');
const status = async () => ((await page.locator("#settings-foot-status").textContent()) ?? "").replace(/\s+/g, " ").trim();
const saveButton = () => dialog().getByRole("button", { name: "Save Changes", exact: true });
/** Polls until `check` holds, else fails saying what the footer last read. */
const until = (what: string, check: () => Promise<boolean>, timeoutMs = 15_000) => untilSeen(what, check, timeoutMs, async () => `footer: "${await status()}"`);
const statusIs = (want: string | RegExp) => until(`footer reads ${want}`, async () => (typeof want === "string" ? (await status()) === want : want.test(await status())));

/** A fresh page load (every draft forgotten), Settings open on `tab`, its forms loaded and clean. */
async function open(tab: string, ready: () => ReturnType<Page["locator"]>): Promise<void> {
  // A real load: a hash change alone keeps the page, its drafts and its last "Saved".
  await page.goto("about:blank");
  await page.goto(`${s.base}/#/settings/${tab}`);
  await dialog().waitFor({ timeout: 30_000 });
  await dialog().getByRole("tab", { name: NAMES[tab], exact: true }).or(dialog().locator("nav").getByRole("button", { name: NAMES[tab], exact: true })).first().click();
  await ready().first().waitFor({ state: "attached", timeout: 15_000 });
  await statusIs("No unsaved changes.");
  assert.equal(await saveButton().count(), 0, `${tab}: Save Changes shows on a clean dialog`);
  assert.equal(await dialog().locator('[aria-invalid="true"]').count(), 0, `${tab}: a red box on a clean dialog`);
}
async function save(label: string): Promise<void> {
  await statusIs(`Unsaved: ${label}`);
  assert.equal(await saveButton().isDisabled(), false, `${label}: Save Changes is disabled on a valid edit`);
  await saveButton().click();
  await statusIs(`Saved ${label}.`);
}
/** A box typed into: it keeps the text, goes red, the footer names the form, and Save waits.
    `keys`: typed key by key (what freezes a box that holds a number, not text: D2, D2b). */
async function refused(box: ReturnType<Page["locator"]>, text: string, label: string, keys = false): Promise<void> {
  if (keys) {
    await box.fill("");
    await box.pressSequentially(text);
  } else await box.fill(text);
  await until(`${label}: "${text}" turns its box red`, async () => (await box.getAttribute("aria-invalid")) === "true");
  assert.equal(await box.inputValue(), text, `${label}: the box doesn't keep "${text}" as typed`);
  const said = await status();
  assert.match(said, new RegExp(label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), `${label}: the footer doesn't name the form: "${said}"`);
  assert.equal(await saveButton().isDisabled(), true, `${label}: Save Changes is enabled over "${text}"`);
}
const box = (sel: string) => dialog().locator(sel);

describe("Settings in a browser: typing, an invalid box, a real save, a reload", { timeout: 280_000, skip }, () => {
  test("every box this file drives keeps its element and focus while typed key by key (a rebuilt box loses every key after the first: W1-D1)", async () => {
    const boxes: [string, string, () => ReturnType<Page["locator"]>][] = [
      ["models", "zai's At once", () => dialog().getByLabel("Requests at once for zai", { exact: true })],
      ["general", "Sessions in Recent", () => box('[id="setting-general.recent-count"]')],
      ["decisions", "Exclusions", () => box('[id="setting-decisions.exclusions-lines"]')],
    ];
    for (const [tab, what, get] of boxes) {
      await open(tab, get);
      await keepsFocus(get(), what);
    }
    // Hand-off defaults: each number box, the photo boxes (W1-D1) included. Drawn by the Settings kit's number row, so
    // these are the kit's number box's case (one per control kind: settings methodology, R1).
    const labels = ["Message limit", "Per message", "Largest photo (MB)", "Per conversation", "Largest file (MB)"];
    await open("organizations", () => dialog().getByRole("textbox", { name: /^Message limit/ }));
    for (const l of labels) await keepsFocus(dialog().getByRole("textbox", l === "Message limit" ? { name: /^Message limit/ } : { name: l, exact: true }), `Hand-off defaults' ${l}`, "12");
  });

  test("Hand-off defaults' Message limit: an invalid value stays red with Save disabled and writes nothing; a valid edit sends one PUT to /api/baton/settings with only messagesMax changed, and a reload shows it", async () => {
    const limit = dialog().getByRole("textbox", { name: /^Message limit/ });
    await open("organizations", () => limit);
    const baseline = (await page.evaluate(async () => (await fetch("/api/baton/settings")).json())) as { messagesMax: number; photos: unknown; files: unknown };
    const writes: { method: string; path: string }[] = [];
    const onRequest = (r: import("playwright-core").Request) => {
      const u = new URL(r.url());
      if (u.pathname.startsWith("/api/") && r.method() !== "GET") writes.push({ method: r.method(), path: u.pathname });
    };
    page.on("request", onRequest);
    try {
      await refused(limit, "0", "Hand-off defaults");
      assert.deepEqual(writes, [], `an invalid Message limit wrote something: ${JSON.stringify(writes)}`);
      const next = baseline.messagesMax < 1000 ? baseline.messagesMax + 1 : baseline.messagesMax - 1;
      await limit.fill(String(next));
      await statusIs("Unsaved: Hand-off defaults");
      assert.deepEqual(writes, [], `a valid edit sent a request before Save: ${JSON.stringify(writes)}`);
      const put = page.waitForRequest((r) => r.method() === "PUT" && new URL(r.url()).pathname === "/api/baton/settings", { timeout: 15_000 });
      await save("Hand-off defaults");
      const req = await put;
      assert.deepEqual(writes, [{ method: "PUT", path: "/api/baton/settings" }], "Save Changes sends exactly one write, the baton settings PUT");
      const body = req.postDataJSON() as { messagesMax: number; photos: unknown; files: unknown };
      assert.equal(body.messagesMax, next, "the PUT carries the new Message limit");
      assert.deepEqual(body.photos, baseline.photos, "the PUT leaves the sibling photos settings as stored");
      assert.deepEqual(body.files, baseline.files, "the PUT leaves the sibling files setting as stored");
      const stored = (await page.evaluate(async () => (await fetch("/api/baton/settings")).json())) as typeof baseline;
      assert.equal(stored.messagesMax, next, "the GET reads back the saved Message limit");
      assert.deepEqual(stored.photos, baseline.photos, "a load leaves the sibling photos settings as stored");
      assert.deepEqual(stored.files, baseline.files, "a load leaves the sibling files setting as stored");
      await open("organizations", () => limit);
      await until("the reloaded Message limit box shows the saved value", async () => (await limit.inputValue()) === String(next));
      assert.deepEqual(writes, [{ method: "PUT", path: "/api/baton/settings" }], "the reload and its reads sent no additional write");
    } finally {
      page.off("request", onRequest);
    }
  });

  test("Models' Instructions: a box keeps its focus and text while a check reads the model list again; the server's refusal is shown and the edit stays; the next save sends that one text, and a reload shows it", async () => {
    const [provider] = STAND_IN_MODEL.split("/") as [string];
    const PATH = "/api/settings/model-instructions";
    const row = () => dialog().getByRole("button", { name: `Instructions for ${STAND_IN_MODEL}`, exact: true });
    const main = () => dialog().getByRole("textbox", { name: `Main chat instructions for ${STAND_IN_MODEL}`, exact: true });
    const openBoxes = async () => {
      await open("models", () => dialog().getByLabel("Search models and providers"));
      await dialog().getByRole("button", { name: new RegExp(`^${provider}`) }).click();
      await row().click();
      await main().waitFor();
    };
    const puts: unknown[] = [];
    const onRequest = (r: import("playwright-core").Request) => {
      if (r.method() === "PUT" && new URL(r.url()).pathname === PATH) puts.push(r.postDataJSON());
    };
    // Fireworks' check: running until the box is typed in, then done with a model it hadn't named, which reads the list again.
    let done = false;
    const status = () => ({ provider: "fireworks", enabled: true, hasKey: true, checking: !done, ...(done ? { checkedAt: Date.now() } : {}), models: done ? [{ ref: "fireworks/found", name: "Found", state: "refused" }] : [] });
    const FIREWORKS = "**/api/settings/models/check/fireworks";
    await page.route(FIREWORKS, (r) => r.fulfill({ json: status() }));
    page.on("request", onRequest);
    try {
      await openBoxes();
      await keepsFocus(main(), "Main chat instructions", "abc");
      await main().fill("Answer in Dutch.");
      const box = await main().elementHandle();
      const listRead = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/models", { timeout: 15_000 });
      done = true;
      await listRead;
      await dialog().getByText("Found", { exact: true }).waitFor({ state: "attached" });
      assert.ok(await box!.evaluate((el) => el.isConnected && document.activeElement === el), "the box typed in is the same one, still focused");
      await page.keyboard.type(" Always.");
      assert.equal(await main().inputValue(), "Answer in Dutch. Always.");

      await page.route(`**${PATH}`, (r) => (r.request().method() === "PUT" ? r.fulfill({ status: 409, json: { error: "The saved file is a newer Sova's." } }) : r.continue()));
      await saveButton().click();
      await dialog().getByText("Couldn't save the model instructions.").waitFor();
      assert.match((await dialog().locator(".banner-error").textContent()) ?? "", /The saved file is a newer Sova's\. Your saved instructions are unchanged\./);
      assert.equal(await main().inputValue(), "Answer in Dutch. Always.");
      await page.unroute(`**${PATH}`);
      puts.length = 0;
      await saveButton().click();
      await statusIs("Saved Model instructions.");
      assert.deepEqual(puts, [{ models: { [STAND_IN_MODEL]: { main: "Answer in Dutch. Always." } } }]);

      await openBoxes();
      await until("the reloaded box shows the saved text", async () => (await main().inputValue()) === "Answer in Dutch. Always.");
    } finally {
      page.off("request", onRequest);
      await page.unroute(FIREWORKS);
      await page.unroute(`**${PATH}`);
    }
  });

  test("Models' Instructions on a phone: the boxes open under their row, inside its width, and the button is 44px to press", async () => {
    const [provider] = STAND_IN_MODEL.split("/") as [string];
    await page.setViewportSize({ width: 390, height: 844 });
    try {
      await open("models", () => dialog().getByLabel("Search models and providers"));
      await dialog().getByRole("button", { name: new RegExp(`^${provider}`) }).click();
      const button = dialog().getByRole("button", { name: `Instructions for ${STAND_IN_MODEL}`, exact: true });
      assert.ok(((await button.boundingBox())?.height ?? 0) >= 44);
      await button.focus();
      await page.keyboard.press("Enter");
      for (const which of ["Main chat", "Subagents"]) {
        const at = await dialog().getByRole("textbox", { name: `${which} instructions for ${STAND_IN_MODEL}`, exact: true }).boundingBox();
        assert.ok(at && at.x >= 0 && at.x + at.width <= 390 && at.y > (await button.boundingBox())!.y, `${which}: ${JSON.stringify(at)}`);
      }
    } finally {
      await page.setViewportSize({ width: 1440, height: 1000 });
    }
  });
});
