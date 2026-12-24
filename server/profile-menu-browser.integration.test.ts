// Run: pnpm test:int -- server/profile-menu-browser.integration.test.ts
// Update {name} and Reset to Defaults in a chat's mode menu, in a real Chrome against a throwaway server signed in to a
// stand-in Claude, on the built-in Claude profile: a press says what new chats start in, the next new chat does start
// so, the profile reads as yours, and Reset puts both back. Once with no default chosen, once with Claude made the
// default first (where the saved modes also reach mode.json). The menu's other lines run here too. And the empty screen
// itself: it stays drawn through every pick, hand change and Custom edit, each of which reopens the chat or comes before one.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { until } from "./forms-browser.test.helper";
import { api, foot, footButton, footSays, menu, modeMenuBrowser, newChat, openMenu, page, profileRow, readsYours, s, trigger, turnOn } from "./mode-menu-browser.test.helper";

const skip = modeMenuBrowser();

describe("Update {name} and Reset to Defaults in the mode menu", { skip }, () => {
  for (const chosen of [false, true])
    test(`press, Saved, a new chat follows it, Reset, a new chat is back (${chosen ? "Claude made the default" : "no default chosen"})`, { timeout: 120_000 }, async () => {
      if (chosen) await api("PUT", "/api/profiles/default", { key: "sova:claude", cwd: s.work });
      assert.equal(await newChat(), "normal");
      await openMenu();
      await turnOn("delegate");
      await turnOn("align");
      await footSays("New chats start in normal.");
      await readsYours(false, "nothing to reset on the shipped one");

      await footButton("Update Claude").click();
      await until("the button reads Saved", async () => (await footButton("Saved").count()) === 1);
      await footSays("Saved. New chats start in delegate · align.");
      assert.equal(await foot().locator(".icon").count(), 1, "a tick");
      await readsYours(true);
      assert.ok(await profileRow().evaluate((el) => el.getBoundingClientRect().bottom <= el.closest(".model-menu-list")!.getBoundingClientRect().bottom + 1), "in view, not below the fold");
      await until("the empty screen's card reads Yours too", async () => /yours/i.test((await page.locator(".profile-tile", { hasText: "Claude" }).first().textContent()) ?? ""));
      await until("then the button goes", async () => (await footButton("Saved").count()) === 0 && (await footButton("Update Claude").count()) === 0);
      assert.ok(await profileRow().evaluate((el) => el === document.activeElement), "focus moved to the Profile row, not to nothing");
      await footSays("Saved. New chats start in delegate · align.");

      assert.equal(await newChat(), "delegate · align", "what the line said");
      // Not only just after a save: the chip and Reset are there whenever the profile is yours.
      await openMenu();
      await readsYours(true);
      await footButton("Reset to Defaults").click();
      await menu().getByText("Claude goes back to what Sova ships now, models and modes included. Your version is deleted.").waitFor();
      await menu().getByRole("button", { name: "Cancel", exact: true }).click();
      await readsYours(true, "Cancel resets nothing");
      await footButton("Reset to Defaults").click();
      await menu().getByRole("button", { name: "Reset Claude", exact: true }).click();
      await footSays("Claude reset. New chats start in normal.");
      await readsYours(false);
      assert.equal(await footButton("Update Claude").count(), 1, "this chat keeps its modes, so it can be saved again");
      assert.equal(await newChat(), "normal", "what the line said");
    });

  test("a refused save or reset says so and claims nothing", { timeout: 60_000 }, async () => {
    await newChat();
    await openMenu();
    await turnOn("delegate");
    await page.route("**/api/profiles/update-from-chat", (r) => r.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ error: "The disk is full." }) }));
    await footButton("Update Claude").click();
    await menu().getByText("Couldn't update Claude.").waitFor();
    assert.doesNotMatch(await foot().innerText(), /Saved/);
    assert.equal(await footButton("Saved").count(), 0);
    await readsYours(false);
    await page.unroute("**/api/profiles/update-from-chat");

    await footButton("Update Claude").click();
    await footSays("Saved. New chats start in delegate.");
    await until("the button goes", async () => (await footButton("Saved").count()) === 0);
    await page.route("**/api/profiles/mine/delete", (r) => r.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ error: "The disk is full." }) }));
    await footButton("Reset to Defaults").click();
    await menu().getByRole("button", { name: "Reset Claude", exact: true }).click();
    await menu().getByText("Couldn't reset Claude.").waitFor();
    assert.doesNotMatch(await foot().innerText(), /reset/);
    await readsYours(true, "still yours");
    await page.unroute("**/api/profiles/mine/delete");
    // By keyboard alone: Tab from the rows to the foot, Enter to ask, Tab and Enter to confirm.
    await profileRow().focus();
    await page.keyboard.press("Tab");
    assert.equal(await page.evaluate(() => document.activeElement?.textContent?.trim()), "Reset to Defaults");
    await page.keyboard.press("Enter");
    await menu().getByRole("group", { name: "Reset Claude" }).waitFor();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    await footSays("Claude reset. New chats start in normal.");
    assert.ok(await profileRow().evaluate((el) => el === document.activeElement), "focus is on the Profile row");
  });
});

describe("the empty screen stays through what reopens the chat", { skip }, () => {
  const tile = (name: string) => page.locator(".profile-tile", { hasText: name }).first();
  const ticked = (name: string) => until(`${name} is ticked`, async () => ((await page.locator('.profile-tile[aria-checked="true"]').textContent({ timeout: 1000 })) ?? "").includes(name), 20_000, async () => (await page.locator("main").innerText()).slice(0, 300));
  const flipWeb = async () => {
    if (!(await page.locator(".profile-board").count())) await tile("Custom").click();
    await page.locator(".profile-board .profile-toggle", { hasText: "Web" }).click();
  };
  const byHand = async (...rows: string[]) => {
    await trigger().click();
    for (const r of rows) await turnOn(r);
    await page.keyboard.press("Escape");
  };
  /** A reopened chat's screen is redrawn after its hello: what is drawn once it has settled is what counts. */
  const settled = () => page.waitForTimeout(2500);

  test("a mode by hand, a card that sets only a mode, and edits before and after them", { timeout: 180_000 }, async () => {
    const starts = { remove: [], grant: [], singleton: false, limits: { hops: 3, perMessage: 10, perDay: 40, targetsPerRun: 5, perPair: 6 }, mode: "delegate" };
    await api("POST", "/api/profiles/mine", { name: "Modeonly", starts });
    const cases: [string, () => Promise<void>][] = [
      ["nothing", async () => {}],
      ["a main mode by hand", () => byHand("delegate")],
      ["an add-on by hand", () => byHand("vis")],
      ["both by hand", () => byHand("delegate", "align")],
      ["a card that sets only a main mode", async () => { await tile("Modeonly").click(); await ticked("Modeonly"); await settled(); await ticked("Modeonly"); }],
    ];
    for (const [what, act] of cases) {
      await newChat();
      await ticked("Claude");
      await act();
      const card = what.startsWith("a card") ? "Modeonly" : "Claude";
      // Off, a mode during the edit, off and on again: each flip reopens the chat.
      await flipWeb();
      await ticked("Custom");
      await settled();
      await ticked("Custom");
      await byHand("spec");
      await flipWeb();
      await ticked(card);
      await settled();
      await ticked(card);
      assert.ok(await page.getByText("Fixed once you send your first message.").isVisible(), `after ${what}`);
    }
  });
});
