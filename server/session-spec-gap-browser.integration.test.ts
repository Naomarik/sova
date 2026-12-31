// The moment after a turn ends: its rows are read again from the chat's file, and until they are in, a card, a question's card
// and a review of that turn are drawn without the id of their row. The Spec tab offers its buttons by then, and each must land
// (§chat.timeline/jumping). A real server and page, a scripted model, and every answer to the page held back 0.7 s; the rows'
// answer waits until the buttons were pressed, so the moment is always there. Chrome or Chromium must be installed.
import assert from "node:assert/strict";
import { test } from "node:test";
import { runHarness } from "./session-spec-run-harness.test.helper";
import { LiveChat, pid, says, Tab, until, Work } from "./session-spec-run.test.helper";

const h = runHarness();
const NO_ROW = /That message isn't in the transcript on screen\./;

test("each button lands in the moment after a turn ends, before the turn's rows have their ids, and as ever once they do", { timeout: 200_000 }, async () => {
  const chat = await LiveChat.start(h.t, h.t.project, ["spec", "align"]), work = new Work(chat, "in-the-gap");
  await work.start();
  await work.writeList();
  await work.promises();
  const review = (args: Record<string, unknown>) => ({ call: "spec_review", args: { id: pid("crew"), draft: "rules", root: work.tree, ...args } });
  await chat.say("Compare the crew.", [review({ outcome: "begin" }), says("Comparing.")]);
  const version = /version (\S+?)\.?["\\]/.exec(JSON.stringify(chat.lines().filter((l) => l.message?.toolName === "spec_review").at(-1)))![1]!;

  const tab = await Tab.open(h.t, chat.path), { page } = tab;
  let letGo!: () => void;
  const pressed = new Promise<void>((r) => { letGo = r; });
  let held = 0;
  await page.route((u) => u.pathname.startsWith("/api/"), async (route) => {
    await new Promise((r) => setTimeout(r, 700));
    if (new URL(route.request().url()).pathname === "/api/transcript") { held++; await pressed; }
    await route.fallback().catch(() => {}); // the page may be gone by then
  });
  await page.evaluate(() => {
    const said: string[] = (window as never as { said: string[] }).said = [];
    new MutationObserver((all) => { for (const m of all) for (const n of m.addedNodes) said.push(n.textContent ?? ""); }).observe(document.body, { childList: true, subtree: true });
  });
  const missed = async () => (await page.evaluate(() => (window as never as { said: string[] }).said)).filter((x) => NO_ROW.test(x));

  await chat.say("Check it.", [review({ outcome: "stale", version, reason: "It says less than the list does." }),
    work.card({ fuel: ["Fuel words", "Is fuel shown on its own?"] }, false), work.check(), work.card({ deck: ["Deck plan", "The plan is at the bottom. Keep that?"] }), says("One place differs.")]);
  const places = [
    ["the card of differences", tab.optional.getByRole("button"), /1 places? where this work differs/],
    ["a question's card", tab.need("Fuel is counted in the price").getByRole("button"), /How the boats should look/],
    ["a review", tab.need("The promise's words were already out of date.").getByRole("button"), /spec.?review|crew/i],
  ] as const;
  const press = async (when: string) => {
    for (const [what, button, on] of places) {
      await button.waitFor({ timeout: 30_000 });
      const idless = await page.evaluate(() => [...document.querySelectorAll("#transcript article.align-doc")].filter((el) => !el.closest("[data-entry]")).length);
      assert.equal(idless > 0, when === "in the gap", `${when}: cards without a row's id: ${idless}`);
      await button.click();
      await until(`${when}, ${what} is landed on`, async () => (await missed()).length > 0 || (await page.locator(".entry-jumped").allInnerTexts()).some((x) => on.test(x)));
      assert.deepEqual(await missed(), [], `${when}, ${what}`);
      assert.ok(await page.locator(".entry-jumped").first().evaluate((el) => { const b = el.getBoundingClientRect(); return b.bottom > 0 && b.top < innerHeight; }), `${when}, ${what} is on screen`);
      await until("its mark goes", async () => !(await page.locator(".entry-jumped").count()));
    }
  };
  await press("in the gap");
  assert.ok(held > 0, "the rows were asked for, and held back");
  letGo();
  await until("each card has its row's id", () => page.evaluate(() => [...document.querySelectorAll("#transcript article.align-doc")].every((el) => el.closest("[data-entry]"))), 30_000);
  await press("once the rows are in");
  await page.reload();
  await page.locator(".entry").first().waitFor({ timeout: 40_000 });
  await tab.pane();
  await page.evaluate(() => { (window as never as { said: string[] }).said = []; });
  await press("after a reload");
  await tab.close();
});
