// Run: pnpm test:int -- server/mode-menu-late-answer-browser.integration.test.ts
// A read the open mode menu made and whose answer comes late (held back here), in a real Chrome against a throwaway
// server: the rows, the focus and an open question stay as they are, whatever the answer adds, takes away or repeats.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { until } from "./forms-browser.test.helper";
import { api, footButton, menu, modeMenuBrowser, newChat, openMenu, page, profileRow, readsYours, s, turnOn } from "./mode-menu-browser.test.helper";

const skip = modeMenuBrowser();

/** Hold the page's GETs of `url` back: `release` lets them through, each answered as the server did, `change` applied. */
async function holdBack(url: RegExp, change: (body: any) => unknown = (body) => body) {
  let letGo!: () => void;
  const gate = new Promise<void>((r) => (letGo = r));
  let waiting = 0;
  await page.route(url, async (r) => {
    if (r.request().method() !== "GET") return r.fallback();
    const answer = await r.fetch();
    const json = change(await answer.json());
    waiting++;
    await gate;
    await r.fulfill({ response: answer, json });
  });
  return {
    asked: () => until(`a read of ${url} waits`, async () => waiting > 0),
    release: async () => {
      const answered = page.waitForResponse((r) => url.test(r.url()) && r.request().method() === "GET");
      letGo();
      await (await answered).finished();
      await drawn();
      await page.unroute(url);
    },
  };
}
/** What was just answered is on the page: two frames, and the timers before them. */
const drawn = () => page.evaluate(() => new Promise<void>((done) => setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(() => done())))));
const focusId = () => page.evaluate(() => document.activeElement?.id.replace(/^.*(?=mode-(radio|check|project|action)-)/, "") || document.activeElement?.textContent?.trim().slice(0, 60));
const question = () => menu().getByRole("group", { name: "Reset Claude" });
/** By keyboard alone, from the Profile row to the open question. */
const askByKeyboard = async () => {
  await profileRow().focus();
  await page.keyboard.press("Tab");
  assert.equal(await focusId(), "Reset to Defaults");
  await page.keyboard.press("Enter");
  await question().waitFor();
};
const theQuestionHasFocus = () => question().evaluate((el) => el === document.activeElement);
/** From now on, every change to the menu is noted, and which row elements it has now. */
const watchMenu = () =>
  menu().evaluate((el) => {
    const seen = { rows: [...el.querySelectorAll("[role^=menuitem]")], changes: [] as string[] };
    new MutationObserver((all) => seen.changes.push(...all.map((m) => `${m.type} ${m.attributeName ?? ""} in ${(m.target as Element).className ?? m.target.textContent}`))).observe(el, { subtree: true, childList: true, characterData: true, attributes: true });
    (window as any).menuSeen = seen;
  });
const menuChanges = () => page.evaluate(() => (window as any).menuSeen.changes as string[]);
/** The ids of the rows that were there and still are, each the very element it was. */
const rowsKept = () => page.evaluate(() => ((window as any).menuSeen.rows as Element[]).filter((r) => r.isConnected).map((r) => r.id));
const rowIds = () => menu().locator("[role^=menuitem]").evaluateAll((all) => all.map((r) => r.id));

describe("an answer that comes late", { skip }, () => {
  /** A chat on a Claude of yours, its menu opened once, so its rows, foot and Reset to Defaults are known, and closed. */
  const knownMenu = async () => {
    const made = (await api("GET", `/api/profiles?cwd=${encodeURIComponent(s.work)}`)) as { joined: { key: string; replaces?: string }[] };
    await newChat();
    await openMenu();
    if (!made.joined.some((r) => r.replaces === "sova:claude")) {
      await turnOn("delegate");
      await footButton("Update Claude").click();
      await until("the button reads Saved", async () => (await footButton("Saved").count()) === 1);
      await until("then goes", async () => (await footButton("Saved").count()) === 0);
    }
    await readsYours(true);
    await until("its rows are settled", async () => /^mode-radio-|^mode-action-|^mode-check-/.test((await focusId()) ?? ""));
    await close();
  };
  const close = async () => {
    await page.keyboard.press("Escape");
    await until("the menu is closed", async () => (await menu().count()) === 0);
  };
  /** The chat's own answer with two modes of an extension in it, as while that extension is on. */
  const withKit = (body: any) => ({
    ...body,
    projectMinors: [...(body.projectMinors ?? []), ...["look", "zoom"].map((id) => ({ id, description: `The ${id}`, workers: false, tools: [], dir: `/kit/${id}`, extension: { id: "kit", title: "The Kit" } }))],
  });
  const CHAT = /\/api\/mode\?path=/;

  test("and says the same changes nothing on screen, whichever read it is", { timeout: 90_000 }, async () => {
    await knownMenu();
    for (const url of [CHAT, /\/api\/mode$/, /\/api\/profiles\?/]) {
      const held = await holdBack(url);
      await openMenu();
      await held.asked();
      await askByKeyboard();
      await watchMenu();
      await held.release();
      // The reads after the one held are answered too.
      await page.waitForLoadState("networkidle");
      await drawn();
      assert.deepEqual(await menuChanges(), [], String(url));
      assert.ok(await theQuestionHasFocus(), `${url}: the question keeps the focus`);
      await close();
    }
    // Nothing chosen while it waited: the focus goes to the checked mode, as at any open.
    const held = await holdBack(CHAT);
    await openMenu();
    await held.asked();
    await held.release();
    const checked = await menu().locator('[role=menuitemradio][aria-checked="true"]').getAttribute("id");
    await until("the checked mode has the focus", async () => (await page.evaluate(() => document.activeElement?.id)) === checked);
    await close();
  });

  test("and adds or takes rows away keeps the others, the focus and an open question", { timeout: 90_000 }, async () => {
    await knownMenu();
    const comes = await holdBack(CHAT, withKit);
    await openMenu();
    await comes.asked();
    await askByKeyboard();
    await watchMenu();
    const before = await rowIds();
    await comes.release();
    assert.ok(await theQuestionHasFocus());
    assert.deepEqual(await rowsKept(), before);
    assert.equal((await rowIds()).length, before.length + 2, "the extension's 2 modes came");
    await close();

    const goes = await holdBack(CHAT);
    await openMenu();
    await goes.asked();
    await profileRow().focus();
    await watchMenu();
    await goes.release();
    assert.deepEqual(await rowIds(), before, "the extension went off: its modes have no row");
    assert.deepEqual(await rowsKept(), before);
    assert.ok(await profileRow().evaluate((el) => el === document.activeElement && (el as HTMLElement).tabIndex === 0));
    await close();
  });

  test("and takes the row that has the focus gives it to the row in its place", { timeout: 60_000 }, async () => {
    await knownMenu();
    const comes = await holdBack(CHAT, withKit);
    await openMenu();
    await comes.release();
    const look = menu().locator('[id$="mode-project-look"]');
    await look.waitFor();
    await close();
    const goes = await holdBack(CHAT);
    await openMenu();
    await goes.asked();
    await look.focus();
    await goes.release();
    assert.equal(await look.count(), 0);
    assert.ok(await profileRow().evaluate((el) => el === document.activeElement), await focusId());
    await close();
  });

  test("after a refused reset leaves the focus where you put it, and the question can be asked again at once", { timeout: 60_000 }, async () => {
    await knownMenu();
    await openMenu();
    await askByKeyboard();
    await page.route("**/api/profiles/mine/delete", (r) => r.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ error: "The disk is full." }) }));
    const held = await holdBack(/\/api\/profiles\?/);
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    await menu().getByText("Couldn't reset Claude.").waitFor();
    await held.asked();
    await until("the Profile row has the focus", async () => profileRow().evaluate((el) => el === document.activeElement));
    await askByKeyboard();
    await held.release();
    assert.ok(await theQuestionHasFocus());
    await page.unroute("**/api/profiles/mine/delete");
  });
});
