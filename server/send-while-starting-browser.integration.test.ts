// Run: pnpm test:int server/send-while-starting-browser.integration.test.ts
// A message sent while its chat still starts, in a real browser (§chat.transcript/send-while-starting,
// §chat.composer/esc-stop): Stop and Escape take it back, and a connection or a start that fails puts it back in the box
// with no Stop left over. Against a throwaway server (message-box-browser.test.helper.ts).
// Chrome or Chromium must be installed.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe } from "node:test";
import type { Page, WebSocketRoute } from "playwright-core";
import { until } from "./forms-browser.test.helper";
import { box, chat, chatHash, opened, s, skip, stopOf, test, useMessageBox } from "./message-box-browser.test.helper";

useMessageBox();

describe("a message sent while its chat starts, in a browser", { timeout: 300_000, skip }, () => {
  test("while a chat still starts, Escape takes the waiting message back, also after the list's row for that chat changed", async () => {
    const { page, ctx } = await opened("#/");
    try {
      // The chat's own socket stays silent: its start is as slow as this test needs. Only the taking back is answered.
      const wrote: string[] = [];
      await page.routeWebSocket(/\/ws\/chat/, (ws) => {
        ws.connectToServer().onMessage(() => undefined);
        ws.onMessage((m) => {
          const f = JSON.parse(String(m)) as { type: string; id?: string; itemId?: string };
          wrote.push(f.type);
          if (f.type === "queue_remove") ws.send(JSON.stringify({ type: "queue_removed", id: f.id, itemId: f.itemId }));
        });
      });
      await page.goto(`${s.base}/${chatHash(chat.path)}`);
      await page.reload();
      await box(page).waitFor({ timeout: 30_000 });
      await box(page).fill("Take your time");
      await box(page).press("Enter");
      await stopOf(page).waitFor();
      // The server holds the chat by now and the list's row says its model: "not running", as the message never got there.
      await page.locator(".composer").getByRole("button", { name: /\bm1\b/ }).first().waitFor({ timeout: 30_000 });
      assert.deepEqual([await stopOf(page).count(), await page.getByText("Sending…").count()], [1, 1], "it still waits, with Stop");
      await page.keyboard.press("Escape");
      await until("the message is back in the box", async () => (await box(page).inputValue()) === "Take your time");
      assert.deepEqual([await stopOf(page).count(), await page.getByText("Sending…").count(), wrote.filter((t) => t === "abort")], [0, 0, []]);
    } finally {
      await ctx.close();
    }
  });

  /** A page on that chat. While `starting`, the chat says nothing yet: no hello comes, and what the page sends is lost on
      the way. */
  const starting = async () => {
    const { page, ctx } = await opened("#/");
    const at = { starting: true };
    let socket: WebSocketRoute | undefined;
    await page.routeWebSocket(/\/ws\/chat/, (ws) => {
      socket = ws;
      const up = ws.connectToServer();
      ws.onMessage((m) => void (at.starting || up.send(m)));
      up.onMessage((m) => void (at.starting || ws.send(m)));
    });
    return {
      page,
      ctx,
      at,
      say: (m: object) => socket!.send(JSON.stringify(m)),
      cut: () => socket!.close(),
      open: async () => {
        await page.goto(`${s.base}/${chatHash(chat.path)}`);
        await page.reload();
        await box(page).waitFor({ timeout: 30_000 });
      },
      send: async (text: string) => {
        await box(page).fill(text);
        await box(page).press("Enter");
        await page.getByText("Sending…").waitFor();
        // On its connection, no longer kept for one: Stop is usable once that is open.
        await until("the connection is open", async () => (await stopOf(page).getAttribute("aria-disabled")) === null);
      },
    };
  };
  const back = (page: Page, text: string) => until("the message is back in the box", async () => (await box(page).inputValue()) === text);
  const left = async (page: Page) => [await stopOf(page).count(), await page.getByText("Sending…").count()];

  for (const how of ["drops the connection", "can't be reached", "says the chat didn't start"] as const)
    test(`a server that ${how} before the chat's hello: the message is back in the box once, with no Stop and no Sending row; sent again, it is answered once`, async () => {
      const d = await starting();
      const { page } = d;
      try {
        await d.open();
        await d.send("Take your time");
        await stopOf(page).waitFor();
        if (how === "can't be reached") await d.ctx.setOffline(true);
        if (how !== "says the chat didn't start") await d.cut();
        else d.say({ type: "error", message: "It broke.", code: "internal" });
        await back(page, "Take your time");
        await until("Stop and the Sending row are gone", async () => (await left(page)).join() === "0,0", 5_000, async () => `Stop, Sending: ${await left(page)}`);
        // Through the next tries too, none of which reaches a chat.
        await page.waitForTimeout(1_500);
        assert.deepEqual([...(await left(page)), await box(page).inputValue()], [0, 0, "Take your time"]);
        d.at.starting = false;
        if (how === "can't be reached") await d.ctx.setOffline(false);
        else await d.cut();
        const send = page.locator(".composer").getByRole("button", { name: "Send", exact: true });
        await until("the chat is connected", async () => (await send.count()) === 1 && (await send.getAttribute("aria-disabled")) === null && (await page.getByText(/Reconnecting|Connecting to chat/).count()) === 0, 30_000);
        await box(page).press("Enter");
        await until("answered", async () => (await page.getByText("The package name is in package.json.").count()) > 0 && (await stopOf(page).count()) === 0, 30_000);
        const said = readFileSync(chat.path, "utf8");
        assert.deepEqual([said.split('"Take your time"').length - 1, said.split("The package name is in package.json.").length - 1, await box(page).inputValue()], [1, 1, ""]);
      } finally {
        await d.ctx.close();
      }
    });

  test("a chat that closed after a reply, woken by a message whose connection drops: no Stop stays", async () => {
    const d = await starting();
    const { page } = d;
    try {
      d.at.starting = false;
      await d.open();
      await box(page).fill("First");
      await box(page).press("Enter");
      await until("answered", async () => (await page.getByText("The package name is in package.json.").count()) > 0 && (await stopOf(page).count()) === 0, 30_000);
      d.at.starting = true;
      d.say({ type: "closed" });
      await page.waitForTimeout(300);
      await d.send("Take your time");
      await stopOf(page).waitFor();
      await d.cut();
      await back(page, "Take your time");
      await until("Stop and the Sending row are gone", async () => (await left(page)).join() === "0,0", 5_000, async () => `Stop, Sending: ${await left(page)}`);
    } finally {
      await d.ctx.close();
    }
  });

  test("a reply already under way keeps Stop when a message of this page comes back", async () => {
    // Another page's, the stand-in's of 30 s.
    const other = await opened(chatHash(chat.path));
    await box(other.page).waitFor({ timeout: 30_000 });
    await box(other.page).fill("[[slow]] Take your time");
    await box(other.page).press("Enter");
    await other.page.getByText(/^part 1\b/).waitFor({ timeout: 30_000 });
    const d = await starting();
    const { page } = d;
    try {
      await d.open();
      await stopOf(page).waitFor();
      await d.send("Take your time");
      await d.cut();
      await back(page, "Take your time");
      await page.waitForTimeout(1_000);
      assert.deepEqual(await left(page), [1, 0]);
    } finally {
      await d.ctx.close();
    }
  });
});
