// A confirmation, or an open menu, belongs to the branch it was opened on (§app.merge-queue/view,
// §chat.composer/worktrees-control): when that branch leaves the list it closes and is never the next branch's, and it
// stays open while a new reading leaves the branch there. In a real Chrome, on the Merge Queue page, in the Worktrees
// window and in the session pane. The app is driven as in merge-queue-ui.test.helper.ts.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Locator, Page } from "playwright-core";
import type { MergeReady } from "../shared/merge-queue";
import type { SessionWorktreeInfo } from "../shared/protocol";
import { iso, open, PATH, PID, ROOT_DIR, sha, until, useBrowser, viewOf, wt } from "./merge-queue-ui.test.helper";

useBrowser();

const LANDS = ["merge.add", "merge.add-set", "merge.answer", "merge.cancel"];
const ready = (branch: string, c: string, ahead: number, marked = true): MergeReady =>
  ({ branch, worktree: `/w/${branch}`, commit: sha(c), ahead, headAt: iso(60), session: "s1", ...(marked ? { mark: { commit: sha(c), at: 1 } } : {}) }) as MergeReady;

/** What is open in `scope`: each confirmation by its name, on the row it stands in. */
const asking = (scope: Locator) => scope.locator("li[data-branch] .wt-queue-confirm").evaluateAll((els) => els.map((el) => `${el.closest("li")!.dataset.branch}: ${el.getAttribute("aria-label")}`));
const menus = (page: Page) => page.locator(".wt-land-menu:popover-open").evaluateAll((els) => els.map((el) => el.closest("li")?.dataset.branch));
const branches = (scope: Locator) => scope.locator("li[data-branch]").evaluateAll((els) => els.map((el) => (el as HTMLElement).dataset.branch));
const focused = (page: Page) => page.evaluate(() => { const a = document.activeElement as HTMLElement | null; return `${a?.closest<HTMLElement>("li[data-branch]")?.dataset.branch ?? "none"}: ${a?.innerText.trim() ?? ""}`; });

test("the Merge Queue page: what is open on a branch goes with it, and stays while the branch does", async () => {
  let list = [ready("feat/a", "a", 1), ready("feat/b", "b", 3), ready("feat/c", "c", 2)];
  const o = await open(1280, `#/projects/${PID}/merge-queue`, { answer: (verb) => (verb === "merge.status" ? { merge: { view: viewOf({ state: "idle", current: undefined, checking: [], waiting: [], needsYou: [], ready: list }) } } : undefined) });
  const { page } = o, tab = page.locator(".mq-tab"), row = (b: string) => tab.locator(`li[data-branch="${b}"]`);
  /** The page reads the queue again at once (as when it is shown again), until it says `next`. */
  const shows = (next: MergeReady[]) => next.map((r) => `${r.branch} ${r.ahead} commit`).join();
  const now = async (next: MergeReady[]) => {
    list = next;
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await until("the page shows the new list", async () => (await tab.locator("li[data-branch]").evaluateAll((els) => els.map((el) => `${(el as HTMLElement).dataset.branch} ${/(\d+ commit)s? ahead/.exec((el as HTMLElement).innerText)?.[1]}`).join())) === shows(next));
  };
  await row("feat/a").waitFor({ timeout: 20_000 });

  for (const [what, name, press] of [
    ["Land", "Land feat/a", () => row("feat/a").locator("[data-land]").click()],
    ["Land in Strict Order", "Land feat/a in strict order", () => pick("feat/a", "Land feat/a in strict order")],
    ["Land Without Its Specs…", "Land feat/a without its specs", () => pick("feat/a", "Land feat/a without its specs")],
    ["Discard Branch…", "Discard feat/a", () => pick("feat/a", "Discard feat/a")],
  ] as const) {
    await press();
    await until(`${what} asks`, async () => (await asking(tab)).length === 1);
    assert.deepEqual(await asking(tab), [`feat/a: ${name}`]);
    // A reading with the branch still there, its numbers and its neighbours' changed: still open, on the same branch.
    await now([{ ...list[0]!, ahead: 2 }, { ...list[1]!, ahead: 4 }, list[2]!]);
    assert.deepEqual(await asking(tab), [`feat/a: ${name}`], `${what}: the branch is still there`);
    // The one below leaves: nothing moves. Then the branch itself does.
    await now([list[0]!, list[1]!]);
    assert.deepEqual(await asking(tab), [`feat/a: ${name}`], `${what}: another branch left`);
    await now([list[1]!]);
    assert.deepEqual(await asking(tab), [], `${what}: its branch left`);
    assert.equal(o.calls.filter((c) => LANDS.includes(c.verb)).length, 0, "nothing was landed");
    await now([ready("feat/a", "a", 1), ready("feat/b", "b", 3), ready("feat/c", "c", 2)]);
    assert.deepEqual(await asking(tab), [], `${what}: back in the list, it asks nothing by itself`);
  }
  async function pick(branch: string, name: string) {
    await row(branch).getByRole("button", { name: `More ways to land ${branch}` }).click();
    await page.getByRole("menuitem", { name, exact: true }).click();
  }

  // Open on the lower one, the upper one leaves: it stays open on its own branch, with the focus where it was.
  await row("feat/b").locator("[data-land]").click();
  await until("Land asks", async () => (await asking(tab)).length === 1);
  await now([list[1]!, list[2]!]);
  assert.deepEqual([await asking(tab), await focused(page)], [["feat/b: Land feat/b"], "feat/b: Land 3 Commits"]);
  await row("feat/b").getByRole("button", { name: "Land 3 Commits" }).click();
  await until("the branch it names is landed", () => o.calls.some((c) => c.verb === "merge.add"));
  assert.deepEqual(o.calls.filter((c) => c.verb === "merge.add").map((c) => [c.body.branch, c.body.commit]), [["feat/b", sha("b")]]);

  // An open ▾ is its branch's too.
  await now([ready("feat/a", "a", 1), ready("feat/b", "b", 3)]);
  await row("feat/a").getByRole("button", { name: "More ways to land feat/a" }).click();
  await until("the menu is open", async () => (await page.getByRole("menuitem").count()) > 0);
  await now([list[1]!]);
  assert.deepEqual([await page.getByRole("menuitem").count(), await menus(page)], [0, []], "its branch left");
  await o.ctx.close();
});

for (const where of ["the Worktrees window", "the session pane"] as const)
  test(`${where}: what is open on a branch goes with it, and stays while the branch does`, async () => {
    const at = (b: string, c: string, x: Partial<SessionWorktreeInfo> = {}) => wt(b, { mergeStats: { head: sha(c), ahead: 1, added: 1, removed: 0 }, readiness: { path: "", branch: b, state: "ready", landing: { state: "ready", commit: sha(c) }, mark: { commit: sha(c), at: 1 } }, ...x } as Partial<SessionWorktreeInfo>);
    const A = at("feat/a", "a"), B = at("feat/b", "b"), C = at("feat/c", "c");
    const o = await open(1440, `#/s/${encodeURIComponent(PATH)}`, { rows: [A, B, C] });
    const { page } = o;
    // The pane reads the rows every few seconds while it is open; the window over it draws the same ones.
    await page.getByRole("button", { name: /^Session details|^Details/ }).first().click({ timeout: 20_000 });
    let box = page.locator(".worktree-list");
    if (where === "the Worktrees window") {
      await page.getByRole("button", { name: /^Worktrees: / }).click({ timeout: 20_000 });
      box = page.getByRole("dialog", { name: "Worktrees" });
    }
    const row = (b: string) => box.locator(`li[data-branch="${b}"]`);
    await row("feat/a").waitFor({ timeout: 20_000 });
    const now = async (next: SessionWorktreeInfo[]) => {
      o.move(() => next);
      await until("the new rows are drawn", async () => JSON.stringify(await branches(box)) === JSON.stringify(next.map((w) => w.branch)), 30_000);
      await page.waitForTimeout(100);
    };
    await row("feat/a").locator("[data-land]").click();
    await until("Land asks", async () => (await asking(box)).length === 1);
    await now([A, B]);
    assert.deepEqual(await asking(box), ["feat/a: Land feat/a"], "another branch left");
    await now([B]);
    assert.deepEqual(await asking(box), [], "its branch left");
    await now([A, B]);
    await row("feat/b").locator("[data-land]").click();
    await until("Land asks", async () => (await asking(box)).length === 1);
    await now([B]);
    assert.deepEqual([await asking(box), await focused(page)], [["feat/b: Land feat/b"], "feat/b: Land 1 Commit"]);
    assert.equal(o.calls.filter((c) => LANDS.includes(c.verb)).length, 0, "nothing was landed");
    await o.ctx.close();
  });
