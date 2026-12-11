// Strict order in the merge queue's screens, in a real Chrome at 1280px and 390px: Land in Strict Order and its confirm,
// the Worktrees window in land order, a held line on the Merge Queue tab, and a chat's cards in land order. Its own
// file (merge-queue-ui.test.helper.ts drives the app the same way), so merge-queue-ui.integration.test.ts keeps within
// the runner's per-file time.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { MergeCard, MergeEntry } from "../shared/merge-queue";
import { T0, iso, sha, PID, PATH, qi, wt, READY_ROWS, entry, viewOf, open, shot, until, words, called, lastCall, noRestartOrLive, noSideScroll, CHAT_ITEMS, mc, showTab, useBrowser } from "./merge-queue-ui.test.helper";

useBrowser();

/** A Land All confirm's branches, as listed ("1st feat/a"). */
const listed2 = (scope: import("playwright-core").Locator) => scope.locator(".wt-land-all-item").evaluateAll((els) => els.map((e) => (e as HTMLElement).innerText.replace(/\s+/g, " ").trim()));

for (const width of [1280, 390]) {
  describe(`${width}px`, () => {
    test("strict order: Land in Strict Order asks with its order line; plain Land says it lets others pass; the Worktrees window lists branches in land order", async () => {
      const set = { id: "ls_1", order: "in-order" as const, size: 2 };
      const rows = [
        wt("feat/composer-drafts"),
        wt("feat/second", { queue: qi({ id: "me_s2", state: "queued", position: 2, order: "strict", set: { ...set, place: 2 }, lands: { place: 3, after: "feat/first" }, eta: { startsInMs: 20 * 60_000, takesMs: 9 * 60_000 } }) }),
        wt("feat/first", { queue: qi({ id: "me_s1", state: "queued", position: 1, order: "strict", set: { ...set, place: 1 }, lands: { place: 2, after: "fix/now" }, eta: { startsInMs: 6 * 60_000, takesMs: 9 * 60_000 } }) }),
        wt("fix/now", { queue: qi({ id: "me_n", state: "checking", lands: { place: 1 } }) }),
      ];
      const o = await open(width, `#/s/${encodeURIComponent(PATH)}`, { rows });
      const { page } = o;
      const control = page.getByRole("button", { name: /^Worktrees: / });
      await control.waitFor({ timeout: 20_000 });
      await control.click();
      const modal = page.getByRole("dialog", { name: "Worktrees" });
      await modal.waitFor();
      // Checking first, then 1st, 2nd…; the rest after, in the order the chat tracks them.
      assert.deepEqual(await modal.locator(".wt-queue-row").evaluateAll((els) => els.map((e) => e.getAttribute("data-branch"))), ["fix/now", "feat/first", "feat/second", "feat/composer-drafts"]);
      assert.equal((await words(modal.locator('[data-branch="feat/first"] .wt-queue-order'))).trim(), "Lands 2nd · after fix/now · Strict order · In order · 1 of 2");
      assert.equal((await words(modal.locator('[data-branch="feat/second"] .wt-queue-order'))).trim(), "Lands 3rd · after feat/first · Strict order · In order · 2 of 2");
      assert.equal(await modal.locator('[data-branch="fix/now"] .wt-queue-order').count(), 0, "the checking one says Checking already");
      // One branch Ready to land: no Land All (it takes 2 or more).
      assert.equal(await modal.getByRole("button", { name: /^Land all / }).count(), 0);
      assert.doesNotMatch(await words(modal.locator('[data-branch="feat/first"]')), /Queued · 1st/, "one count of places, never two");
      // Plain Land: its confirm says which order it uses.
      const row = modal.locator('[data-branch="feat/composer-drafts"]');
      await row.getByRole("button", { name: "Land feat/composer-drafts", exact: true }).click();
      const plain = row.getByRole("group", { name: "Land feat/composer-drafts", exact: true });
      await plain.waitFor();
      assert.equal((await words(plain.locator("[data-order]"))).trim(), "If it needs a fix, the branches behind it go first.");
      await plain.getByRole("button", { name: "Not Yet" }).click();
      await until("the confirm closed", async () => (await plain.count()) === 0);
      // Land in Strict Order, first in the ▾: it asks too, naming its order, and only its action lands.
      await row.getByRole("button", { name: "More ways to land feat/composer-drafts" }).click();
      const items = page.getByRole("menuitem");
      await items.first().waitFor();
      assert.equal((await items.first().getAttribute("aria-label")) ?? (await words(items.first())), "Land feat/composer-drafts in strict order");
      await page.getByRole("menuitem", { name: "Land feat/composer-drafts in strict order" }).click();
      const strict = row.getByRole("group", { name: "Land feat/composer-drafts in strict order", exact: true });
      await strict.waitFor();
      assert.match(await words(strict), /Land feat\/composer-drafts in strict order\?/);
      assert.match(await words(strict), /3 commits go to the merge queue; master moves once checks pass\./);
      assert.equal((await words(strict.locator("[data-order]"))).trim(), "Strict order: nothing approved after it starts until it lands or you remove it.");
      assert.deepEqual(await strict.getByRole("button").allTextContents(), ["Not Yet", "Land 3 Commits"]);
      assert.equal(o.calls.filter((c) => c.verb === "merge.add").length, 0, "the menu item alone lands nothing");
      await until("focus on the confirm's action", () => strict.getByRole("button", { name: "Land 3 Commits" }).evaluate((el) => el === document.activeElement));
      await shot(page, `${width}-modal-land-strict`);
      await strict.getByRole("button", { name: "Land 3 Commits" }).click();
      await called(o, "merge.add");
      assert.deepEqual(lastCall(o, "merge.add").body, { checkout: "/w/.worktrees/sova-composer-drafts", commit: sha("d"), strict: true });
      await noRestartOrLive(page, ".wt-queue-modal");
      await noSideScroll(page);
      await o.ctx.close();
    });

    test("Land All: the ready rows already in land order after the line, Land All (2) and its ▾, one confirm to rearrange, one set sent, all or none", async () => {
      /** Ready to land: marked done by its chat at `at` (the one marked first lands first). */
      const readyAt = (branch: string, at: number) => wt(branch, { readiness: { path: "", branch, state: "ready", landing: { state: "ready", commit: sha("d") }, mark: { commit: sha("d"), at } } });
      const rows = [
        wt("feat/not-done", { readiness: { path: "", branch: "feat/not-done", state: "ready" } }),
        readyAt("feat/b-later", 300),
        wt("feat/draft-sync-tabs", { readiness: { path: "", branch: "feat/draft-sync-tabs", state: "in-progress", dirtyCount: 3 } }),
        readyAt("feat/a-early", 100),
        wt("feat/q", { queue: qi({ id: "me_q", state: "queued", position: 1, lands: { place: 2, after: "fix/now" } }) }),
        wt("fix/now", { queue: qi({ id: "me_n", state: "checking", lands: { place: 1 } }) }),
      ];
      let refuse = false;
      const o = await open(width, `#/s/${encodeURIComponent(PATH)}`, {
        rows,
        answer: (verb) =>
          verb === "merge.add-set" && refuse ? { ok: false, changed: false, error: { code: "invalid-request", message: "feat/b-later can't be queued: feat/b-later's head is a TEMP commit (\"TEMP wip\"): it isn't finished. None of the 2 branches was queued." } } : undefined,
      });
      const { page } = o;
      const control = page.getByRole("button", { name: /^Worktrees: / });
      await control.waitFor({ timeout: 20_000 });
      await control.click();
      const modal = page.getByRole("dialog", { name: "Worktrees" });
      await modal.waitFor();
      // Sorted before anything is pressed: the line in land order, then the ready ones in the order they would land
      // (the one marked done first, first), then the rest as the chat tracks them.
      assert.deepEqual(await modal.locator(".wt-queue-row").evaluateAll((els) => els.map((e) => e.getAttribute("data-branch"))), ["fix/now", "feat/q", "feat/a-early", "feat/b-later", "feat/not-done", "feat/draft-sync-tabs"]);
      const landAll = modal.getByRole("button", { name: "Land all 2 ready branches", exact: true });
      await landAll.waitFor();
      assert.equal((await words(landAll)).trim(), "Land All (2)");
      await shot(page, `${width}-land-all-box`);
      // Its ▾ holds Land All in Order; the item alone sends nothing.
      await modal.getByRole("button", { name: "More ways to land all" }).click();
      const inOrder = page.getByRole("menuitem", { name: "Land all 2 ready branches in order" });
      await inOrder.waitFor();
      assert.match(await words(inOrder), /Land All in Order/);
      assert.match(await words(inOrder), /Each one holds the ones after it until it lands or you remove it\./);
      await shot(page, `${width}-land-all-menu`);
      await page.keyboard.press("Escape");
      await until("the menu closed", async () => (await inOrder.count()) === 0);
      // Plain Land All: one confirm, the branches 1st, 2nd… in the box's order, its order line, the ones left out and why.
      await landAll.click();
      const confirm = modal.getByRole("group", { name: "Land all", exact: true });
      await confirm.waitFor();
      const listed = () => listed2(confirm);
      assert.deepEqual(await listed(), ["1st feat/a-early", "2nd feat/b-later"]);
      assert.match(await words(confirm), /Land these 2 branches\?/);
      assert.match(await words(confirm), /all 2 go in, or none do\./);
      assert.equal((await words(confirm.locator("[data-order]"))).trim(), "Any order: they start in this order, and if one needs a fix, the ones after it go first.");
      assert.deepEqual(await confirm.locator("[data-left-out] li").allTextContents(), ["feat/not-done · Not marked done", "feat/draft-sync-tabs · Uncommitted · 3 files not committed"]);
      assert.equal(await confirm.getByRole("button", { name: "Move feat/a-early earlier" }).isDisabled(), true);
      assert.equal(await confirm.getByRole("button", { name: "Move feat/b-later later" }).isDisabled(), true);
      await until("focus on the confirm's action", () => confirm.getByRole("button", { name: "Land 2 Branches" }).evaluate((el) => el === document.activeElement));
      // Rearrange: feat/b-later earlier; focus stays with it.
      await confirm.getByRole("button", { name: "Move feat/b-later earlier" }).click();
      assert.deepEqual(await listed(), ["1st feat/b-later", "2nd feat/a-early"]);
      await until("focus stays on the moved branch", () => confirm.getByRole("button", { name: "Move feat/b-later later" }).evaluate((el) => el === document.activeElement));
      assert.equal(o.calls.filter((c) => c.verb === "merge.add-set" || c.verb === "merge.add").length, 0, "opening and rearranging land nothing");
      await shot(page, `${width}-land-all-confirm`);
      await confirm.getByRole("button", { name: "Land 2 Branches" }).click();
      await called(o, "merge.add-set");
      assert.deepEqual(lastCall(o, "merge.add-set").body, { checkouts: ["/w/.worktrees/sova-b-later", "/w/.worktrees/sova-a-early"], commits: [sha("d"), sha("d")] });
      assert.equal(o.calls.filter((c) => c.verb === "merge.add").length, 0, "one set, never one Land per branch");
      await until("the toast names the set", async () => (await page.getByText("Landing 2 branches: feat/b-later, feat/a-early.").count()) > 0);
      await until("the confirm closed", async () => (await confirm.count()) === 0);
      // Land All in Order, refused whole: the confirm stays, naming the branch and why; nothing else is sent.
      refuse = true;
      await modal.getByRole("button", { name: "More ways to land all" }).click();
      await page.getByRole("menuitem", { name: "Land all 2 ready branches in order" }).click();
      const strict = modal.getByRole("group", { name: "Land all in order", exact: true });
      await strict.waitFor();
      assert.match(await words(strict), /Land these 2 branches in order\?/);
      assert.equal((await words(strict.locator("[data-order]"))).trim(), "In order: each one holds the ones after it until it lands or you remove it.");
      assert.deepEqual(await listed2(strict), ["1st feat/a-early", "2nd feat/b-later"], "a new confirm starts from the box's order");
      await shot(page, `${width}-land-all-in-order-confirm`);
      await strict.getByRole("button", { name: "Land 2 in Order" }).click();
      await until("the refusal shown", async () => (await strict.getByRole("alert").count()) > 0);
      assert.match(await words(strict.getByRole("alert")), /^feat\/b-later can't be queued: .*TEMP.*None of the 2 branches was queued\.$/);
      assert.deepEqual(lastCall(o, "merge.add-set").body, { checkouts: ["/w/.worktrees/sova-a-early", "/w/.worktrees/sova-b-later"], commits: [sha("d"), sha("d")], strict: true });
      assert.equal(o.calls.filter((c) => c.verb === "merge.add-set").length, 2);
      await strict.getByRole("button", { name: "Not Yet" }).click();
      await until("the confirm closed, focus back on Land All", () => modal.getByRole("button", { name: "Land all 2 ready branches", exact: true }).evaluate((el) => el === document.activeElement));
      await noRestartOrLive(page, ".wt-queue-modal");
      await noSideScroll(page);
      await o.ctx.close();
    });

    test("a held line: Holding (never Held), the held branch where Checking now goes with Remove from Queue, the line behind it waiting without estimates", async () => {
      const held = { entry: "me_h", branch: "feat/strict", session: PATH, since: iso(25), waiting: 2, waitsFor: "back with its chat · try 1 of 3 · Integration failed" };
      const view = viewOf({
        state: "idle",
        current: undefined,
        checking: [],
        held,
        waiting: [
          entry({ id: "me_w1", branch: "feat/pending-chip", state: "queued", position: 1, lands: { place: 2, after: "feat/strict" }, heldBy: "feat/strict" }),
          entry({ id: "me_w2", branch: "feat/replay-timeouts", state: "queued", position: 2, lands: { place: 3, after: "feat/pending-chip" }, heldBy: "feat/strict" }),
        ],
        needsYou: [
          entry({
            id: "me_h",
            branch: "feat/strict",
            state: "with-chat",
            approval: { by: "land-button", at: iso(30), commit: sha("c"), order: "strict" },
            standing: { phase: "with-chat", try: 1, of: 3, why: "Integration failed" },
            holding: 2,
            lands: { place: 1 },
          } as Partial<MergeEntry>),
        ],
      });
      const o = await open(width, `#/projects/${PID}/merge-queue`, { view });
      const { page } = o;
      const tab = page.locator(".mq-tab");
      const card = tab.getByRole("group", { name: "Holding · feat/strict" });
      await card.waitFor({ timeout: 20_000 });
      assert.equal((await words(tab.locator(".mq-head .chip").first())).trim(), "Holding");
      assert.equal((await words(card.locator("h3"))).trim(), "Holding");
      assert.doesNotMatch(await words(card), /\bHeld\b/, "the card says Holding: Held is the retired folders' tab");
      // The retired folders' own Held tab stays as it was.
      assert.equal(await page.getByRole("tablist", { name: "Merge queue" }).getByRole("tab", { name: /^Held( · \d+)?$/ }).count(), 1);
      assert.equal(await tab.getByRole("group", { name: "Checking now" }).count(), 0, "the held branch stands where Checking now goes");
      const ct = await words(card);
      assert.match(ct, /Back with its chat · try 1 of 3 · Integration failed\./);
      assert.match(ct, /It runs next once it's fixed\. 2 approved after it wait until it lands or you remove it\./);
      // The line behind it: held, no estimate, each row saying what it waits for.
      const waiting = tab.getByRole("button", { name: /^Waiting · 2 · holding for feat\/strict$/ });
      await waiting.click();
      const line = tab.getByRole("region", { name: "Waiting" });
      await until("Waiting open", async () => (await waiting.getAttribute("aria-expanded")) === "true");
      const lt = await words(line);
      assert.match(lt, /starts once feat\/strict lands or you remove it/);
      assert.doesNotMatch(lt, /starts in ~/, "no estimate while held");
      assert.match(lt, /Lands 2nd · after feat\/strict/);
      // The held branch's own row says it holds them, with its order.
      await showTab(page, "With its chat");
      assert.match(await words(tab.getByRole("tabpanel").locator('[data-branch="feat/strict"]')), /Lands 1st · Strict order · Holding: 2 approved after it wait/);
      await shot(page, `${width}-queue-held`);
      // Remove from Queue frees the line at once, and says which branch starts next.
      await card.getByRole("button", { name: "Remove feat/strict from the merge queue" }).click();
      await until("a cancel of the held entry", () => o.calls.some((c) => c.verb === "merge.cancel" && c.body.entry === "me_h"));
      await until("the toast names who starts next", async () => (await page.getByText("Removed feat/strict from the merge queue. feat/pending-chip starts next.").count()) > 0);
      await noRestartOrLive(page, ".mq-tab");
      await noSideScroll(page);
      await o.ctx.close();
    });

    test("a chat's cards raised together stand in land order, each with its place; the strict one holding the line says so", async () => {
      const at = (s: number) => new Date(T0 - 40 * 60_000 + s * 1000).toISOString();
      const rev = (id: string, s: number) => [{ id: `${id}:1`, kind: "approved" as const, at: at(s), after: "u1", state: "queued" as const }];
      const cards = [
        mc("me_3", "feat/third", { state: "queued", lands: { place: 3, after: "feat/second" }, set: { id: "ls_1", order: "any", place: 3, size: 3 }, revisions: rev("me_3", 1) }),
        mc("me_2", "feat/second", { state: "queued", lands: { place: 2, after: "feat/first" }, set: { id: "ls_1", order: "any", place: 2, size: 3 }, heldBy: "feat/first", revisions: rev("me_2", 2) }),
        mc("me_1", "feat/first", { state: "with-chat", order: "strict", holding: 2, lands: { place: 1 }, standing: { phase: "with-chat", try: 1, of: 3, why: "Unit tests failed" }, set: { id: "ls_1", order: "any", place: 1, size: 3 }, revisions: rev("me_1", 3) } as Partial<MergeCard>),
      ];
      const o = await open(width, `#/s/${encodeURIComponent(PATH)}`, { rows: READY_ROWS, cards, items: CHAT_ITEMS });
      const { page } = o;
      await until("three cards", async () => (await page.locator(".transcript-card > .mq-chat-card").count()) === 3, 20_000);
      assert.deepEqual(await page.locator(".transcript-card > .mq-chat-card").evaluateAll((els) => els.map((e) => e.getAttribute("data-branch"))), ["feat/first", "feat/second", "feat/third"], "in land order, not the order raised");
      const card = (b: string) => page.locator(`.transcript-card > .mq-chat-card[data-branch="${b}"]`);
      assert.deepEqual(await card("feat/first").locator(".mq-card-order").allTextContents(), ["Lands 1st · Strict order · Any order · 3 together", "Holding: 2 approved after it wait until it lands or you remove it."]);
      assert.deepEqual(await card("feat/second").locator(".mq-card-order").allTextContents(), ["Lands 2nd · after feat/first · starts once feat/first lands or you remove it · Any order · 3 together"]);
      assert.deepEqual(await card("feat/third").locator(".mq-card-order").allTextContents(), ["Lands 3rd · after feat/second · Any order · 3 together"]);
      await noSideScroll(page);
      await shot(page, `${width}-chat-cards-order`);
      await o.ctx.close();
    });
  });
}
