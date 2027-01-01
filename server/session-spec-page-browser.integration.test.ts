// The Spec tab's page in a real Chrome on a real server (§app.subagents-pane/spec-tab): Needs you and its jumps, every
// state a row can be in, the block's sentence and name, 25 rows against 26 and 34, what a refresh keeps, spec on and
// off, and removed worktrees. The seeds (session-spec-page.test.helper.ts) are saved files, drafts, reviews and queue
// records as Sova leaves them; the server answers the tab itself. The older tab test covers workers' own tabs, reads,
// gaps, wording and the not-read states. Chrome or Chromium must be installed.
import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import type { Page } from "playwright-core";
import type { SessionSpecView } from "../shared/session-spec";
import { harborWorld, pid, type World } from "./session-spec-page.test.helper";
import { controlsTall, focused, noSideScroll, seen, specHarness, until, type Opened } from "./session-spec-tab-browser.test.helper";
import { recordTree } from "./testing/hermetic-server";

let w: World;
const h = specHarness({
  async write(dirs) {
    w = await harborWorld(dirs);
    return { projects: [{ root: w.harbor, name: "Harbor" }, { root: w.fleet, name: "Fleet" }] };
  },
});
const open = async (chat: keyof World["chats"], width = 1440): Promise<Opened> => {
  const o = await h.open(width, { path: w.chats[chat] });
  await h.openSpec(o);
  assert.equal(await o.page.locator("#session-spec").getAttribute("data-spec-session-state"), "ok");
  return o;
};
const close = async (o: Opened) => {
  assert.deepEqual(o.errors, []);
  await h.close(o);
};
const row = (page: Page, name: string) => page.locator(`#session-spec .spec-work article[data-promise="${pid(name)}"]`);
const rows = (page: Page) => page.locator("#session-spec .spec-work article[data-promise]").evaluateAll((els) => els.map((e) => [e.getAttribute("data-promise")!.split("/")[1], e.getAttribute("data-state"), e.getAttribute("data-change")]));
const need = (page: Page, name: string) => page.locator(`#session-spec .spec-needs li[data-promise-id="${pid(name)}"]`);
const says = (page: Page) => page.locator("#session-spec .spec-say").allInnerTexts();

test("Needs you leads with decisions and open questions, says only where a question is, and each button lands in the chat", async () => {
  const o = await open("states");
  const { page } = o;
  assert.deepEqual((await page.locator(".spec-needs li").allInnerTexts()).map((t) => t.replace(/\s+/g, " ").trim()), [
    "A boat shows its deck plan What was built differs from the promise. Show in Chat",
    "A trip can be sailed or motored A question in the chat is waiting for your answer · al_1 · q1 Show in Chat",
    "Crew are listed by name The promise's words are out of date. Show in Chat",
    // Its worker finished before it filed the review: no place in this chat to go to.
    "Fuel is counted in the price What was built differs from the promise. Reported by Worker 2",
    "A safety talk comes first A question in the chat is waiting for your answer · al_1 · q3 Show in Chat",
  ]);
  assert.doesNotMatch(await seen(page.locator("#session-spec")), /SECRET/, "no question's words, worker's name or report");
  const wire = JSON.stringify(await h.api<SessionSpecView>(`/api/sessions/spec?path=${encodeURIComponent(w.chats.states)}`));
  for (const leak of ["SECRET", "private failure", h.s.scratch, ".jsonl", "30000000-", "worker-1"]) assert.equal(wire.includes(leak), false, `the wire leaks ${leak}`);

  const landsOn = async (name: string, on: RegExp) => {
    const button = need(page, name).getByRole("button");
    assert.match((await button.getAttribute("aria-label")) ?? "", /^Show in Chat: /);
    await button.click();
    await until(`${name} lands`, async () => (await page.locator("#transcript .entry-jumped, .entry-jumped").allInnerTexts()).some((t) => on.test(t)));
    assert.equal(await page.locator(".entry-jumped").first().evaluate((el) => { const b = el.getBoundingClientRect(); return b.bottom > 0 && b.top < innerHeight; }), true, `${name} is on screen`);
    await until("the mark goes", async () => (await page.locator(".entry-jumped").count()) === 0);
  };
  await landsOn("deck", /spec_review[\s\S]*§app\.boat\/deck/);
  await landsOn("crew", /worker-1/);
  await landsOn("safe", /al_1/);
  await close(o);
});

test("a row says its state in words, what needs most stands first, and one sentence counts them", async () => {
  const o = await open("states");
  const { page } = o;
  assert.deepEqual(await rows(page), [
    ["deck", "differs", "rewritten"], ["sail", "differs", "rewritten"], ["crew", "differs", "rewritten"], ["fuel", "differs", "rewritten"],
    ["dock", "words", "rewritten"], ["rope", "code", "rewritten"], ["mast", "code-unreadable", "rewritten"], ["keel", "never", "rewritten"],
    ["helm", "never", "removed"], ["buoy", "never", "added"], ["oars", "never", "rewritten"], ["wake", "never", "details"],
    ["safe", "matches", "rewritten"], ["hull", "matches", "rewritten"], ["lamp", "matches", "review"],
  ]);
  for (const [name, state] of Object.entries({
    deck: "Differs Decision needed", dock: "Words changed since its check", rope: "Code changed since its check", mast: "Couldn't read its code",
    // Its list of code files changed, not its words: nothing says the words did.
    keel: "Needs checking", helm: "Needs checking", safe: "Matches",
  })) {
    assert.equal(await seen(row(page, name).locator(".spec-states")), state, name);
    assert.ok(((await row(page, name).locator(".spec-toggle").getAttribute("aria-label")) ?? "").includes(state.replace(" Decision", ", Decision")), `${name}: its name carries its state`);
  }
  // The three kinds look different from each other.
  const looks = await Promise.all(["buoy", "deck", "helm"].map((n) => row(page, n).locator(".spec-id .chip").evaluate((el) => { const c = getComputedStyle(el); return `${el.textContent}|${c.color}|${c.backgroundColor}`; })));
  assert.deepEqual(looks.map((l) => l.split("|")[0]), ["New", "Changed", "Removed"]);
  assert.equal(new Set(looks.map((l) => l.split("|").slice(1).join())).size, 3);
  // Counts cover the 14 changed; "all" is out of the question with one unread.
  assert.deepEqual(await says(page), ["14 promises changed, 2 checked. 4 need a decision. 1 couldn't be read."]);
  assert.match(await seen(row(page, "crew")), /By Worker 1/);

  // A new title is a change of its own, though the heading line is gone from the wording.
  await row(page, "oars").locator(".spec-toggle").click();
  const words = row(page, "oars").locator(".spec-words");
  await words.waitFor();
  assert.equal(await seen(words.locator("ins").first()), "Two oars");
  assert.doesNotMatch(await seen(words), /§|##/);
  await close(o);
});

test("an answered question gives its place back to the review; a refresh keeps focus, open rows and their view", async () => {
  const o = await open("states");
  const { page } = o;
  await row(page, "dock").locator(".spec-toggle").click();
  await row(page, "dock").getByRole("button", { name: "Before", exact: true }).click();
  w.answer();
  await h.refresh(o);
  await until("the review is back", async () => /What was built differs/.test(await seen(need(page, "sail"))));
  assert.equal(await page.locator(".spec-needs li").count(), 5);
  assert.equal(await row(page, "dock").locator(".spec-toggle").getAttribute("aria-expanded"), "true");
  assert.equal(await row(page, "dock").getByRole("button", { name: "Before", exact: true }).getAttribute("aria-pressed"), "true");
  await close(o);
});

test("a decision asked of the official promise is over once a later review in a draft settles it, and stays in the history", async () => {
  const o = await open("answered");
  const { page } = o;
  assert.deepEqual((await page.locator(".spec-needs li").allInnerTexts()).map((t) => t.replace(/\s+/g, " ").trim()), [
    // Its draft was put back as it was: nothing answers the first review any more.
    "feat/answered The helm is shown in a photo The promise's words are out of date. Show in Chat",
    // Only the draft's own review asks.
    "feat/answered A trip can be sailed or motored What was built differs from the promise. Show in Chat",
    // Asked again, after the draft's review.
    "feat/answered A safety talk comes first The promise's words are out of date. Show in Chat",
    // The same promise in another worktree, where nobody answered.
    "feat/beside A boat shows its deck plan The promise's words are out of date. Show in Chat",
    // The question stands by itself: the review it would have taken over is answered.
    "feat/answered Fuel is counted in the price A question in the chat is waiting for your answer · al_1 · q1 Show in Chat",
  ]);
  const block = (branch: string) => page.locator(`#session-spec .spec-work[data-branch="${branch}"]`);
  const states = async (branch: string) => Object.fromEntries(await block(branch).locator("article[data-promise]").evaluateAll((els) => els.map((e) => [e.getAttribute("data-promise")!.split("/")[1], e.getAttribute("data-state")])));
  assert.deepEqual(await states("feat/answered"), { helm: "differs", sail: "differs", safe: "differs", mast: "words", rope: "code", deck: "matches", fuel: "matches", port: "matches", crew: "matches" });
  assert.deepEqual(await states("feat/beside"), { deck: "differs" });
  assert.equal(await row(page, "port").locator(".spec-id .chip").textContent(), "Review", "a draft that never touched it wasn't put back");
  // One worker asked, another settled it: the row is the second one's.
  assert.match(await seen(row(page, "crew")), /By Worker 2/);
  assert.doesNotMatch(await seen(row(page, "crew")), /Worker 1/);
  await row(page, "crew").locator(".spec-toggle").click();
  const opened = row(page, "crew").locator(".spec-detail");
  await opened.locator(".spec-history").waitFor();
  const text = await seen(opened);
  assert.match(text, /Words out of date[\s\S]*Reviewed update/, "both reviews, in order");
  assert.doesNotMatch(text, /Decision needed/, "and no draft that still asks");
  await close(o);
});

test("25 changed promises are one plain list; 26 are paged and filtered", async () => {
  const few = await open("n25");
  assert.equal((await rows(few.page)).length, 25);
  assert.equal(await few.page.locator(".spec-filters, .spec-more").count(), 0);
  await close(few);
  const more = await open("n26");
  assert.equal((await rows(more.page)).length, 25);
  assert.equal(await seen(more.page.locator(".spec-more")), "Show 1 More");
  assert.deepEqual((await more.page.locator(".spec-filter").allInnerTexts()).map((t) => t.replace(/\s+/g, " ")), ["All 26", "New 10", "Changed 16"], "no filter without rows");
  await close(more);
});

test("34 changed promises, by keyboard: filter, show more, and a refresh that moves a row keeps the reader's place", async () => {
  const o = await open("n34");
  const { page } = o;
  const filters = page.getByRole("group", { name: "Filter promises" });
  assert.deepEqual((await filters.getByRole("button").allInnerTexts()).map((t) => t.replace(/\s+/g, " ")), ["All 34", "Decision needed 3", "Differs 3", "New 20", "Changed 10", "Removed 4"]);
  await filters.getByRole("button", { name: /^Removed/ }).press("Enter");
  assert.deepEqual((await rows(page)).map((r) => r[2]), ["removed", "removed", "removed", "removed"]);
  await h.refresh(o);
  assert.equal((await rows(page)).length, 4, "the filter survives a refresh");
  await filters.getByRole("button", { name: /^All/ }).press("Enter");

  await page.getByRole("button", { name: "Show 9 More" }).press("Enter");
  assert.equal((await rows(page)).length, 34);
  await until("the first new row has the focus", () => page.locator(".spec-work .spec-toggle").nth(25).evaluate((el) => el === document.activeElement));
  // A row that needed checking is opened, then checked by a later turn: it moves down, open and focused.
  const first = (await rows(page)).find((r) => r[1] === "never" && r[2] === "rewritten")![0]!;
  const toggle = row(page, first).locator(".spec-toggle");
  await toggle.press("Enter");
  assert.equal(await toggle.getAttribute("aria-expanded"), "true");
  await w.check34(first);
  await until("the later turn is read", async () => {
    await h.api("/api/health").catch(() => undefined);
    return (await row(page, first).getAttribute("data-state")) === "matches" || (await page.locator('button[aria-label="Refresh Spec Use"]').evaluate((b) => (b as HTMLButtonElement).click()), false);
  });
  assert.equal(await toggle.getAttribute("aria-expanded"), "true", "still open");
  assert.equal(await focused(toggle), true, "still focused");
  assert.equal((await rows(page)).length, 34, "still 34 shown");
  await close(o);
});

test("a block names its branch, or says there is none; spec off is said, and earlier work stays", async () => {
  const heads = (page: Page) => page.locator(".spec-branch").allInnerTexts();
  for (const [chat, names, sentences] of [
    ["detached", ["No branch"], ["1 promise changed, not checked yet."]],
    ["reverted", ["feat/reverted"], ["No wording changed."]],
    // Removed after their landing: the queue's record still proves it, whatever the folder was called.
    ["gone", ["feat/gone · Worktree removed", "feat/side · Worktree removed"], ["1 of 2 promises landed. The other isn't checked yet. 1 couldn't be read.", "1 promise changed and landed."]],
    ["two", ["master", "feat/deck-two", "feat/fleet-two"], ["1 promise changed, not checked yet.", "1 promise changed and checked.", "1 promise changed, not checked yet."]],
    ["old", ["feat/old"], ["1 promise changed, not checked yet."]],
    ["folder", ["Folder notes"], ["1 promise changed, not checked yet."]],
  ] as const) {
    const o = await open(chat);
    assert.deepEqual([await heads(o.page), await says(o.page)], [names, sentences], chat);
    if (chat === "gone") assert.deepEqual(await rows(o.page), [["crew", "unavailable", "rewritten"], ["deck", "landed", "rewritten"], ["sail", "landed", "rewritten"]]);
    if (chat === "two") assert.deepEqual((await o.page.locator(".spec-project").allInnerTexts()).map((t) => t.replace(/\s+/g, " ")), ["Harbor 2 branches", "Fleet 1 branch"]);
    await close(o);
  }
  for (const [chat, text] of [
    ["off", "Spec is off in this chat. Turn it on in the mode menu to have promises written and checked. Promises the chat reads are still listed here."],
    ["offGap", "Spec is off in this chat."], ["offEarlier", "Spec is off in this chat. What it read or changed earlier is below."],
    ["on", "Spec is on. No promises used yet. Promises this session or its workers read or change will show here."],
  ] as const) {
    const o = await open(chat);
    assert.ok((await seen(o.page.locator("#session-spec"))).includes(text), chat);
    assert.equal(await o.page.locator("#session-spec article").count(), chat === "offEarlier" ? 1 : 0, chat);
    await close(o);
  }
});

test("nothing is cut off or scrolls sideways from a phone to the widest pane, and looking writes nothing", async () => {
  // sessions/live/ is each running chat process's own sign of life, renewed while any chat is open.
  const held = [join(h.s.agentDir, "sessions"), join(h.s.agentDir, "sova", "merge-queue"), join(w.trees.states!, ".sova"), join(w.harbor, ".sova")];
  const record = () => held.map((dir) => [...recordTree(dir)].filter(([file]) => !file.startsWith("live")));
  const before = record();
  for (const [width, pane] of [[390, 390], [768, 404], [780, 416], [1440, 576], [2200, 880]] as const) {
    const o = await open("states", width);
    const { page } = o;
    assert.equal(Math.round((await page.locator("#session-pane").boundingBox())!.width), pane);
    for (const name of ["deck", "helm", "hull", "oars"]) await row(page, name).locator(".spec-toggle").click();
    await until("the opened rows are read", async () => (await page.locator(".spec-detail:visible .spec-history").count()) === 4);
    await noSideScroll(page);
    const scroll = await page.locator(".spec-scroll").evaluate((el) => el.scrollWidth - el.clientWidth);
    assert.ok(scroll <= 0, `${width}: the pane scrolls sideways by ${scroll}px`);
    if (width === 390) await controlsTall(page, "the phone Spec tab");
    await close(o);
  }
  assert.deepEqual(record(), before);
});
