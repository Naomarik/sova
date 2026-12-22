// Run: pnpm test:int -- server/forms-confirm-focus-browser.integration.test.ts
// A question opens in its button's place with the focus on Cancel, whatever its button's look, so Enter pressed twice
// or held never says yes: Restart Sova, Reset All Keys and Reconnect Now, the ones with no red button, in a real
// Chrome. Escape and Cancel bring the focus back to the button. Each one's own request is stubbed and counted here, so
// nothing restarts, resets or reconnects. In the "forms" group.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { Page, Route } from "playwright-core";
import { formsBrowser, until } from "./forms-browser.test.helper";

const h = formsBrowser({ width: 1440, height: 1000 });

interface Question {
  tab: string;
  action: string;
  /** Changes what the page reads, so the button is there and on. */
  reads: { path: string; answer: (real: any) => unknown };
  /** The request yes would send. */
  sends: { path: string; method: string };
}

const QUESTIONS: Record<string, Question> = {
  "Restart Sova": {
    tab: "general",
    action: "general.restart",
    reads: {
      path: "/api/updates",
      answer: (real) => ({ ...real, running: { ...real.running, canRestart: true, restartWhyNot: null, restartUnit: { manager: "systemd", name: "example.service" } } }),
    },
    sends: { path: "/api/updates/restart", method: "POST" },
  },
  "Reset All Keys": {
    tab: "keyboard",
    action: "keyboard.reset-all",
    reads: {
      path: "/api/settings/keybindings",
      answer: (real) => ({ ...real, document: { sets: real.document.sets.map((s: any) => ({ ...s, overrides: { "sidebar.toggle": null } })) } }),
    },
    sends: { path: "/api/settings/keybindings", method: "PUT" },
  },
  "Reconnect Now": {
    tab: "outreach",
    action: "outreach.reconnect",
    reads: {
      path: "/api/outreach",
      answer: (real) => ({ ...real, file: { ...real.file, sender: { local: {} } }, selected: "local", sender: { state: "blocked", me: "…400" } }),
    },
    sends: { path: "/api/outreach/sender/reconnect", method: "POST" },
  },
};

async function openOn(page: Page, base: string, q: Question): Promise<string[]> {
  const sent: string[] = [];
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await page.route(
    (url) => url.pathname === q.reads.path || url.pathname === q.sends.path,
    async (route: Route) => {
      const r = route.request();
      if (r.method() === q.sends.method && new URL(r.url()).pathname === q.sends.path) {
        sent.push(`${r.method()} ${q.sends.path}`);
        return route.fulfill({ status: 409, json: { error: "Stubbed: nothing ran." } });
      }
      const real = await route.fetch();
      return route.fulfill({ json: q.reads.answer(await real.json()) });
    },
  );
  await page.goto("about:blank");
  await page.goto(`${base}/#/settings/${q.tab}`);
  return sent;
}

describe("Enter on a button that asks first", { skip: h.skip, timeout: 180_000 }, () => {
  for (const [name, q] of Object.entries(QUESTIONS))
    test(`${name}: the focus is on Cancel, and neither a second Enter nor a held one says yes`, async () => {
      const { page, s } = h;
      const sent = await openOn(page, s.base, q);
      const row = page.locator(`[data-row="${q.action}"]`);
      const button = row.locator(":scope > .cluster > button");
      const question = row.locator(":scope > .confirm");
      await until(`${name} can be pressed`, async () => (await button.isVisible()) && (await button.isEnabled()), 30_000);
      const focused = () => page.evaluate(() => document.activeElement?.textContent?.trim() ?? "");
      const focusOn = (words: string) => until(`the focus is on ${words}`, async () => (await focused()) === words, 5_000, focused);

      for (const leave of ["Escape", "Enter"]) {
        await button.focus();
        await page.keyboard.press("Enter");
        await question.waitFor();
        await focusOn("Cancel");
        await page.keyboard.press(leave);
        await question.waitFor({ state: "detached" });
        await focusOn(name);
      }

      await page.keyboard.press("Enter");
      await page.keyboard.press("Enter");
      await focusOn(name);
      assert.deepEqual(sent, [], "Enter twice, as fast as it goes");

      // A held key repeats: each down after the first is a repeat of it.
      for (let i = 0; i < 25; i++) await page.keyboard.down("Enter");
      await page.keyboard.up("Enter");
      await until("the page settled", async () => ["Cancel", name].includes(await focused()), 5_000, focused);
      assert.deepEqual(sent, [], "Enter held");
    });

  test("a question with a box to fill puts the focus in the box", async () => {
    const { page, s } = h;
    const sent = await openOn(page, s.base, { ...QUESTIONS["Reconnect Now"]!, sends: { path: "/api/outreach/sender/unlink", method: "POST" } });
    const row = page.locator('[data-row="outreach.unlink"]');
    const button = row.locator(":scope > .cluster > button");
    await until("Unlink This Number can be pressed", async () => (await button.isVisible()) && (await button.isEnabled()), 30_000);
    await button.focus();
    await page.keyboard.press("Enter");
    await until("the focus is in the box", () => row.locator(".confirm input").evaluate((el) => el === document.activeElement), 5_000);
    await page.keyboard.press("Enter");
    assert.deepEqual(sent, [], "Enter in the empty box sends nothing");
    await page.keyboard.press("Escape");
    await until("the focus is back on Unlink This Number", () => button.evaluate((el) => el === document.activeElement), 5_000);
  });
});
