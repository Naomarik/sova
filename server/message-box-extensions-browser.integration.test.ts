// Run: pnpm test:int server/message-box-extensions-browser.integration.test.ts
// What extensions bring to an ordinary chat beside its message box, end to end in a real browser: their rows of the + menu
// (§app.extensions/plus-menu), their cards in Waiting on you (§chat.composer/waiting-badge), and the text a card's view
// puts in the box, which no Enter of that moment sends (§chat.composer/behavior, §app.extensions/offered-text). Against a
// throwaway server (message-box-browser.test.helper.ts). Chrome or Chromium must be installed.
import assert from "node:assert/strict";
import { describe } from "node:test";
import { ENTER_SETTLE_MS } from "../src/lib/input-mode";
import { until } from "./forms-browser.test.helper";
import { box, cardsNow, chat, chatHash, opened, raise, ran, sent, skip, test, useMessageBox } from "./message-box-browser.test.helper";

useMessageBox();

describe("what extensions bring to a chat, in a browser", { timeout: 300_000, skip }, () => {
  test("the + menu: extensions' rows after Sova's, under their titles, reached by keyboard; one runs its command and the box is untouched", async () => {
    const { page, ctx } = await opened(chatHash(chat.path));
    try {
      await box(page).waitFor({ timeout: 30_000 });
      await page.locator(".composer-menu-trigger").click();
      const menu = page.locator('.composer-flyout-plus[role="menu"]');
      await until("the extensions' rows", async () => (await menu.getByRole("menuitem").count()) === 4);
      assert.deepEqual((await menu.innerText()).split("\n").map((l) => l.trim().toLowerCase()).filter(Boolean), [
        "attach images", "playbooks", "hide tool calls", "hide thinking",
        "field notes", "check field notes", "reads them again",
        "checks", "check checks", "reads them again",
      ]);
      await page.keyboard.press("End");
      await page.keyboard.press("Enter");
      await page.getByText("Sent to Checks.").first().waitFor({ timeout: 15_000 });
      assert.deepEqual(ran, [{ ext: "checks", name: "check", body: { session: chat.id } }]);
      assert.equal(await box(page).inputValue(), "");
    } finally {
      await ctx.close();
    }
  });

  test("an extension's card joins what waits on you, and answering it on the card, as you, takes it out", async () => {
    const { page, ctx } = await opened(chatHash(chat.path));
    try {
      await box(page).waitFor({ timeout: 30_000 });
      const id = await raise("notes.ask", { title: "Keep the wording?", buttons: [{ label: "Keep It", does: { kind: "answer" } }, { label: "Tell It", does: { kind: "send", text: "land it" } }] });
      await page.locator(".waiting-badge").click();
      const dialog = page.locator(".waiting-dialog");
      await dialog.locator(`[data-waiting-card="${id}"]`).waitFor({ timeout: 15_000 });
      assert.match(await dialog.innerText(), /Waiting on you · 1[\s\S]*Keep the wording\?[\s\S]*From Field Notes/);
      assert.deepEqual(await dialog.locator(".waiting-item button").allInnerTexts(), ["Show in Chat"], "the dialog never answers one");
      await dialog.getByRole("button", { name: "Show in Chat" }).click();
      await dialog.waitFor({ state: "detached" });
      await page.locator(`[data-card-id="${id}"]`).getByRole("button", { name: "Keep It" }).click();
      await until("the card is answered", async () => (await cardsNow()).cards.find((c) => c.id === id)?.state === "answered");
      const answer = (await cardsNow()).cards.find((c) => c.id === id)!.answer!;
      assert.deepEqual([answer.by, answer.text], ["you", "Keep It"]);
      // Nothing waits any more, and nothing else of this chat stands in the ring.
      await page.locator(".waiting-badge").waitFor({ state: "detached" });
      assert.deepEqual(sent.get(page), []);
    } finally {
      await ctx.close();
    }
  });

  test("text a card's view put in the box isn't sent by an Enter right after it, and is by a later one", async () => {
    const { page, ctx } = await opened(chatHash(chat.path));
    try {
      await box(page).waitFor({ timeout: 30_000 });
      const id = await raise("notes.offer", {});
      const offer = page.frameLocator(`[data-card-id="${id}"] iframe`).frameLocator("iframe").getByRole("button", { name: "Offer It" });
      await offer.waitFor({ timeout: 30_000 });
      // When a key last went down, on the clock of the page's own events.
      await page.evaluate(() => addEventListener("keydown", (e) => ((window as unknown as { downAt: number }).downAt = e.timeStamp), true));
      let soon = false;
      // A slow machine may press too late to say anything: then again.
      for (let i = 0; i < 6 && !soon; i++) {
        await box(page).fill("");
        sent.get(page)!.length = 0;
        const arrived = box(page).evaluate((el: HTMLTextAreaElement) => new Promise<number>((done) => {
          const look = () => (el.value ? (el.focus(), done(performance.now())) : requestAnimationFrame(look));
          look();
        }));
        await offer.click();
        const since = await arrived;
        await page.keyboard.press("Enter");
        soon = (await page.evaluate(() => (window as unknown as { downAt: number }).downAt)) - since < ENTER_SETTLE_MS - 100;
      }
      assert.ok(soon, "an Enter came soon enough to tell");
      await page.waitForTimeout(ENTER_SETTLE_MS + 100);
      assert.deepEqual([await box(page).inputValue(), sent.get(page)], ["Keep the wording.", []]);
      await page.keyboard.press("Enter");
      await until("sent", async () => sent.get(page)!.length === 1);
    } finally {
      await ctx.close();
    }
  });
});
