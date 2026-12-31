// A block of work with an agreed list in the session Spec tab, in a real Chrome on a real Sova server. The server's
// answer is put in place by the page's own route (session-spec-work-states.test.helper.ts), so each state can be shown
// exactly; the chat it jumps in is a real saved one, and the last test takes the server's own answer for a real list.
// The facts themselves are the server's tests; the words, src/lib/spec-work.test.ts.
import assert from "node:assert/strict";
import { statSync } from "node:fs";
import { test } from "node:test";
import type { Page } from "playwright-core";
import { focused, seen, until } from "./session-spec-tab-browser.test.helper";
import { head, opened, ROWS, section, setTheme, spec, type State, STATES, workHarness } from "./session-spec-work-states.test.helper";

const { h, chat, show } = workHarness();
const button = (page: Page, name: string | RegExp) => spec(page).getByRole("button", { name, ...(typeof name === "string" && { exact: true }) }).first();
/** The chat's row for an entry, in the view the reader has. */
const inView = (page: Page, entry: string) => page.evaluate(id => {
  const row = document.querySelector(`#transcript [data-entry="${id}"], #transcript [data-entry^="${id}:"]`)?.firstElementChild, view = document.querySelector("#transcript")!.getBoundingClientRect();
  if (!row) return false;
  const box = row.getBoundingClientRect();
  return box.bottom > view.top + 20 && box.top < view.bottom - 20;
}, entry);

test("one section opens by itself; what the reader opened or folded stays through a reread, whatever that rule says then", async () => {
  const o = await show("check");
  assert.deepEqual(await opened(o.page), ["promises"]);
  // Untouched, the rule moves on with the work: a card with a question left opens Differences instead.
  o.say(STATES.differences);
  await h.refresh(o);
  await until("Differences opened by itself", async () => (await opened(o.page)).join() === "differences");
  await head(o.page, "differences").click();
  await head(o.page, "team").click();
  await section(o.page, "team").getByRole("button", { name: "Read Report: Alerts builder" }).click();
  o.say(STATES.marked);
  await h.refresh(o);
  await until("the mark is on the page", async () => /Checked; 2 differences not settled\./.test(await seen(spec(o.page))));
  assert.deepEqual(await opened(o.page), ["team"], "marked done, the rule still says Differences, which was folded by hand");
  assert.equal(await section(o.page, "team").getByRole("button", { name: "Read Report: Alerts builder" }).getAttribute("aria-expanded"), "true");
  // Landed, the rule says Promises; reading there keeps it open when the rule goes back to Differences.
  o.say(STATES.landed);
  await h.refresh(o);
  await until("Promises opened by itself", async () => (await opened(o.page)).join() === "promises,team");
  const read = spec(o.page).locator('[data-promise="§pantry.list/sort"] .spec-toggle');
  await read.click();
  o.say(STATES["one-answered"]);
  await h.refresh(o);
  await until("the count moved", async () => /1 of 3 answered/.test(await seen(head(o.page, "differences"))));
  assert.deepEqual(await opened(o.page), ["promises", "team"], "folded by hand, Differences stays folded");
  assert.equal(await read.getAttribute("aria-expanded"), "true");
  assert.deepEqual(o.errors, []);
  await h.close(o);
});

test("a section's words are asked for only once it is open, and again after a reread while it is", async () => {
  const o = await show("marked");
  await until("the open section's words are read", () => o.parts.length > 0);
  assert.deepEqual(o.parts, ["differences w1"], "the first draw asks for none but the one that opens by itself");
  await head(o.page, "differences").click();
  await head(o.page, "agreed").click();
  await section(o.page, "agreed").locator("[data-line=A1]").waitFor();
  assert.deepEqual(o.parts, ["differences w1", "agreed w1"]);
  await head(o.page, "team").click();
  assert.deepEqual(o.parts, ["differences w1", "agreed w1"], "a report is asked for by its own button");
  await button(o.page, "Read Report: List builder").click();
  await until("the report is read", () => o.parts.includes("report w1 r-List builder"));
  await head(o.page, "agreed").click();
  o.parts.length = 0;
  await h.refresh(o);
  await until("the open report is read again", () => o.parts.length > 0);
  assert.deepEqual(o.parts, ["report w1 r-List builder"], "and nothing that is folded");
  await h.close(o);
});

test("the tab reads again on a done mark and a worktree that went, with nothing pressed", async () => {
  const o = await show("differences");
  const reads = () => o.specReads.length;
  let before = reads();
  o.say({ ...STATES.marked, trees: STATES.marked.trees });
  await until("the mark shows", async () => /Checked; 2 differences not settled\./.test(await seen(spec(o.page))), 20_000);
  assert.ok(reads() > before);
  before = reads();
  o.say(STATES.kept);
  await until("the removed worktree shows", async () => /What you agreed is kept with this chat\./.test(await seen(spec(o.page))), 20_000);
  // The same rows again are no news.
  before = reads();
  await new Promise(r => setTimeout(r, 1_500)); // half the pane's own poll: a reread per poll would show in two
  await new Promise(r => setTimeout(r, 1_900));
  assert.equal(reads(), before);
  await h.close(o);
});

test("buttons land on the card, on your reply, and on the worker's message; the pane stays beside the chat", async () => {
  const o = await show("differences");
  await button(o.page, "Review in Chat").click();
  await until("the card is in view", () => inView(o.page, ROWS.card));
  await head(o.page, "agreed").click();
  await button(o.page, "Show Reply: A1").click();
  await until("the reply is in view", () => inView(o.page, ROWS.said));
  assert.equal(await o.page.locator(`#transcript [data-entry="${ROWS.said}"] .entry-jumped, #transcript [data-entry="${ROWS.said}"].entry-jumped`).count(), 1, "and marked for a moment");
  o.say(STATES.building);
  await h.refresh(o);
  await button(o.page, "Show in Chat: Alerts builder stopped on A3").click();
  await until("the worker's message is in view", () => inView(o.page, ROWS.stopped));
  assert.equal(await o.page.locator("#session-pane").count(), 1);
  o.say(STATES["align-off"]);
  await h.refresh(o);
  await button(o.page, "Open the Reply").click();
  await until("the reply after the check is in view", () => inView(o.page, ROWS.after));
  await h.close(o);
});

test("a review with no place in the chat says who reported it: the name on record, else Worker N", async () => {
  const o = await show("building");
  const review = { kind: "stale" as const, title: "Sorting the pantry list", worker: "Worker 1", group: "g" };
  o.say({ ...STATES.building, view: { ...STATES.building.view, needs: [{ ...review, key: "r1", name: "Alerts builder" }, { ...review, key: "r2", worker: "Worker 2" }] } });
  await h.refresh(o);
  const said = () => o.page.locator(".spec-need .spec-need-main > p:last-child").allInnerTexts();
  await until("both reviews show", async () => (await said()).length === 2);
  assert.deepEqual(await said(), ["Reported by Alerts builder", "Reported by Worker 2"]);
  await h.close(o);
});

for (const width of [1440, 390]) test(`${width}px: Answer in Chat goes to the end of the chat with the cursor in the message box`, async () => {
  const o = await show("building", width);
  const end = () => o.page.locator("#transcript").evaluate(el => el.scrollHeight - el.scrollTop - el.clientHeight < 4);
  if (width === 1440) {
    await button(o.page, "Show in Chat: Sorting the pantry list").click();
    await until("away from the end", async () => !(await end()));
  }
  await button(o.page, "Answer in Chat: What you agreed has a line waiting for you").click();
  await until("the message box has the cursor", () => focused(o.page.locator("#composer-input")));
  await until("the end of the chat", end);
  assert.equal(await o.page.locator("#session-pane").count(), width === 1440 ? 1 : 0, "a pane over the chat closes first");
  assert.deepEqual(o.errors, []);
  await h.close(o);
});

test("the keyboard reaches and opens everything, and each step, section and row says how it stands", async () => {
  const o = await show("marked");
  const { page } = o;
  const names: string[] = [];
  await button(page, "Refresh Spec Use").focus();
  for (let i = 0; i < 60; i++) {
    await page.keyboard.press("Tab");
    const at = await page.evaluate(() => { const el = document.activeElement as HTMLElement; return el.closest("#session-spec") ? (el.getAttribute("aria-label") ?? el.textContent ?? "").replace(/\s+/g, " ").trim() : null; });
    if (at === null) break;
    names.push(at);
  }
  const all = await spec(page).locator("button:visible, a:visible").count();
  assert.equal(names.length, all - 1, "every control but the one it started on, once");
  assert.deepEqual(names.slice(0, 2), ["Review in Chat", "Steps: Marked done, at 3f2a9c1, Optional: Differences, 2 of 3 answered"], "the line itself is the sentence above");
  await button(page, /^Steps:/).press("Enter");
  assert.deepEqual(await spec(page).locator(".spec-step-name").evaluateAll(els => els.map(e => e.textContent)), [
    "Agreed list, done", "Promises written, done", "Divided, done", "Built, done", "End check, done", "Marked done, done", "Landed, not yet", "Differences, not yet", "Fixes, not yet"]);
  for (const key of ["promises", "check"]) {
    await head(page, key).press("Enter");
    assert.equal(await head(page, key).getAttribute("aria-expanded"), "true");
    assert.equal(await focused(head(page, key)), true, "opening a section keeps the place");
  }
  const row = spec(page).getByRole("button", { name: "Expiring items are pinned to the top, §pantry.list/expiring-first, New, Needs checking, List builder, reported, Differs · not answered", exact: true });
  await row.press("Enter");
  assert.equal(await row.getAttribute("aria-expanded"), "true");
  await until("the differences are read", async () => (await section(page, "differences").locator("[data-question]").count()) === 3);
  assert.deepEqual(await section(page, "differences").locator("[data-question]").evaluateAll(els => els.map(e => e.getAttribute("data-difference"))), ["answered", "unapplied", "open"]);
  o.say(STATES.kept);
  await h.refresh(o);
  assert.deepEqual((await spec(page).locator(".spec-step-name").evaluateAll(els => els.map(e => e.textContent))).slice(2, 5), ["Divided, done", "Built, done", "End check, done"]);
  assert.match(await seen(spec(page).locator("[data-step=landed]")), /^Landed ?, done main at 9c41e07 Dec 14/, "with its place and time, though the folder is gone");
  await h.close(o);
});

test("an opened row: three views of a changed promise, one of a new one, then what its report and the division say of it", async () => {
  const o = await show("building");
  const open = async (id: string) => {
    const at = spec(o.page).locator(`[data-promise="${id}"]`);
    await at.locator(".spec-toggle").click();
    await at.locator(".spec-draft").waitFor();
    await until("its parts are read", async () => (await at.locator("[aria-busy=true]").count()) === 0);
    return at;
  };
  const changed = await open("§pantry.list/sort"), views = changed.locator(".spec-views button");
  assert.deepEqual(await views.allInnerTexts(), ["Since First Written", "Since the Draft Began", "As It Is Now"]);
  assert.equal(await views.nth(0).getAttribute("aria-pressed"), "true", "a reworded promise opens on what was reworded");
  assert.equal(await seen(changed.locator(".spec-words del")), "any");
  await views.nth(2).click();
  assert.equal(await changed.locator(".spec-words :is(del,ins)").count(), 0);
  const fresh = await open("§pantry.alerts/expiry-warning"), one = fresh.locator(".spec-views button");
  assert.deepEqual(await one.allInnerTexts(), ["Since First Written"]);
  assert.match(await seen(fresh.locator("[data-row-report]")), /^ALERTS BUILDER .*Met: yes, for items that have an expiry date/i);
  assert.doesNotMatch(await seen(fresh.locator("[data-row-report]")), /quiet-hours/, "only this promise's part");
  await one.click();
  assert.match(await seen(fresh.locator(".spec-draft")), /New promise\. No earlier wording\./);
  const nobody = await open("§pantry.alerts/weekly-email");
  assert.match(await seen(nobody.locator("[data-row-division]")), /nobody, the mail service isn't in this project$/);
  assert.match(await seen(nobody.locator(".spec-top")), /Nobody can take it$/);
  await h.close(o);
});

test("a long promise: what stayed the same folds, tables are drawn and marked, and what was opened stays through a reread", async () => {
  const o = await show("long");
  const at = spec(o.page).locator('[data-promise="§pantry.alerts/how-it-warns"]'), folds = at.locator(".spec-unchanged"), text = () => seen(at.locator(".spec-words").first());
  assert.equal(await seen(at.locator("[data-fact=who]")), "Alerts builder, List builder and 4 more");
  assert.match((await at.locator(".spec-toggle").getAttribute("aria-label"))!, /, Alerts builder, List builder and 4 more, says met, Reworded since first written$/);
  await at.locator(".spec-toggle").click();
  await folds.first().waitFor();
  assert.deepEqual(await folds.allInnerTexts(), ["11 unchanged paragraphs", "5 unchanged paragraphs"]);
  assert.doesNotMatch(await text(), /Shelf 4|Rule 2|\|---/);
  // Marked in the cell, or as a row.
  const states = at.locator(".spec-table").first(), rows = states.locator("tbody tr");
  assert.deepEqual(await rows.evaluateAll(els => els.map(e => e.getAttribute("data-mark"))), [null, null, "del", "ins", null]);
  assert.equal(await seen(rows.first().locator("ins")), ", and it has a date");
  assert.equal(await seen(rows.first().locator("td").nth(2).locator("div")), "soon | {n} days", "an escaped pipe is a letter of its cell");
  assert.equal(await at.locator(".spec-table").nth(1).locator("ins").count(), 1);
  // Code keeps its lines, and is marked by them.
  const code = at.locator(".spec-words pre").first();
  assert.deepEqual(await code.locator("del, ins").evaluateAll(els => els.map(e => [e.tagName, e.textContent])), [["DEL", "  <p>{date}</p>\n"], ["INS", '  <time datetime="{date}">{date}</time>\n'], ["INS", '  <button type="button">Not at Night</button>\n']]);
  assert.match((await code.textContent())!, /^<article class="warning" data-days="\{n\}">\n {2}<h3>\{item\}<\/h3> {3}<!--.*\n {2}<p>/);
  assert.match((await code.textContent())!, /\n\n {2}<!-- \| not \| a table \| -->\n/);
  assert.equal(await code.evaluate(el => el.scrollWidth <= el.clientWidth && getComputedStyle(el).fontFamily.includes("ono")), true);
  // By keyboard, and still open and focused after a reread.
  await folds.first().press("Enter");
  assert.match(await text(), /Shelf 4/);
  await o.page.keyboard.press("Tab");
  assert.equal(await focused(folds.nth(1)), true);
  await folds.first().focus();
  await h.refresh(o);
  await until("read again", async () => (await at.locator("[aria-busy=true]").count()) === 0);
  assert.deepEqual(await folds.evaluateAll(els => els.map(e => e.getAttribute("aria-expanded"))), ["true", "false"]);
  await at.getByRole("button", { name: "As It Is Now" }).click();
  assert.equal(await folds.count(), 0);
  assert.match(await text(), /Shelf 4.*Rule 2/s);
  assert.equal(await at.locator(".spec-words :is(del,ins)").count(), 0);
  // The opened row names everybody, by their reports.
  assert.equal(await at.locator("[data-row-report]").count(), 6);
  await h.close(o);
});

test("a table that doesn't fit is rows of labels and texts, never wider than the pane", async () => {
  const o = await show("long");
  const at = spec(o.page).locator('[data-promise="§pantry.alerts/how-it-warns"]');
  await at.locator(".spec-toggle").click();
  await at.locator(".spec-table").first().waitFor();
  const heads = () => at.locator(".spec-words").first().locator(".spec-table").evaluateAll(els => els.map(e => getComputedStyle(e.querySelector("thead")!).display !== "none"));
  assert.deepEqual(await heads(), [true, false], "3 columns fit the pane, 6 don't");
  await o.page.setViewportSize({ width: 390, height: 900 });
  assert.deepEqual(await heads(), [false, false]);
  const first = at.locator(".spec-table").first().locator("tbody tr").first();
  assert.equal(await seen(first), "State Expires soon When 3 days or less are left, and it has a date Shown as soon | {n} days");
  for (const width of [390, 416]) {
    const over = await o.page.locator(".spec-scroll").evaluate((pane, w) => { pane.style.width = `${w}px`; return pane.scrollWidth - pane.clientWidth; }, width);
    assert.equal(over, 0, String(width));
    assert.deepEqual(await at.locator(".spec-words pre, .spec-words table").evaluateAll(els => els.map(e => e.scrollWidth - e.clientWidth)), [0, 0, 0]);
  }
  await h.close(o);
});

test("unchanged rows of a long table fold under its head, by keyboard and through a reread, as a table and as labels", async () => {
  const o = await show("long");
  const at = spec(o.page).locator('[data-promise="§pantry.alerts/every-word"]'), words = at.locator(".spec-words").first(), folds = words.locator(".spec-unchanged");
  await at.locator(".spec-toggle").click();
  await folds.first().waitFor();
  assert.deepEqual(await folds.allInnerTexts(), [...Array.from({ length: 12 }, () => "4 unchanged rows"), "5 unchanged rows"], "and so do those of a table with no change, beside a paragraph with one");
  const rows = () => words.locator("tbody tr:not(.spec-fold-row)").count();
  const headed = () => words.locator("thead").evaluateAll(els => els.length === 2 && els.every(el => getComputedStyle(el).display !== "none" && el.getBoundingClientRect().height > 0));
  for (const [width, other] of [[1440, 390], [390, 1440]] as const) {
    await o.page.setViewportSize({ width, height: 900 });
    assert.equal(await rows(), 12, "the changed ones alone");
    assert.equal(await headed(), true);
    await folds.nth(1).press("Enter");
    assert.equal(await rows(), 16);
    assert.match(await seen(words), /Place 9 .*the words shown there 9/);
    assert.equal(await focused(folds.nth(1)), true);
    // Refresh takes the focus itself: the same button after it means a reread by itself would leave the focus there.
    await folds.nth(1).evaluate((el, w) => { el.dataset.same = String(w); }, width);
    await h.refresh(o);
    await until("read again", async () => (await at.locator("[aria-busy=true]").count()) === 0);
    assert.deepEqual([await rows(), await folds.nth(1).getAttribute("data-same"), await headed()], [16, String(width), true]);
    await o.page.setViewportSize({ width: other, height: 900 });
    assert.equal(await rows(), 16, "still open in its other form");
    assert.equal(await o.page.locator(".spec-scroll").evaluate(el => el.scrollWidth - el.clientWidth), 0);
    await folds.nth(1).press("Enter");
  }
  await at.getByRole("button", { name: "As It Is Now" }).click();
  assert.deepEqual([await folds.count(), await rows()], [0, 65]);
  // 2 unchanged rows, or a row alone, never fold: the 3-column table of the other promise has no run of 3.
  const small = spec(o.page).locator('[data-promise="§pantry.alerts/how-it-warns"]');
  await small.locator(".spec-toggle").click();
  await small.locator(".spec-table").first().waitFor();
  assert.equal(await small.locator(".spec-fold-row").count(), 0);
  await h.close(o);
});

test("a title's inline code reads without its backticks wherever the title is drawn or heard, with a list or without", async () => {
  const written = "The `sort` tool keeps ``a`b`` and one ` alone", heard = "The sort tool keeps a`b and one ` alone";
  const titled = (state: State): State => JSON.parse(JSON.stringify(state).replaceAll(JSON.stringify("Sorting the pantry list"), JSON.stringify(written)).replaceAll(JSON.stringify("A weekly email lists expired items"), JSON.stringify(written)));
  const o = await show("building");
  const building = titled(STATES.building);
  building.view.needs.push({ key: "n5", kind: "stopped", name: "List builder", id: "§pantry.list/sort", title: written, jump: { rowId: ROWS.stopped }, work: "w1", group: "g" });
  o.say(building);
  await h.refresh(o);
  await until("the new titles", async () => (await seen(spec(o.page))).includes(heard));
  assert.deepEqual(await spec(o.page).locator(".spec-need-title").allInnerTexts(), ["Alerts builder stopped on A3", "What you agreed has a line waiting for you", `Nobody can take ${heard}`, heard, `List builder stopped on ${heard}`]);
  assert.deepEqual((await spec(o.page).locator(".spec-need .button").evaluateAll(els => els.map(e => e.getAttribute("aria-label")))).slice(2), [`Answer in Chat: Nobody can take ${heard}`, `Show in Chat: ${heard}`, `Show in Chat: List builder stopped on ${heard}`]);
  const row = spec(o.page).locator('[data-promise="§pantry.list/sort"] .spec-toggle');
  assert.equal(await row.innerText(), heard);
  assert.deepEqual(await row.locator("code").allInnerTexts(), ["sort", "a`b"]);
  assert.ok((await row.getAttribute("aria-label"))!.startsWith(`${heard}, §pantry.list/sort, `));
  // Opened, the wording doesn't say its title again.
  await row.click();
  const opened = spec(o.page).locator('[data-promise="§pantry.list/sort"] .spec-words').first();
  await opened.waitFor();
  assert.doesNotMatch(await seen(opened), /tool keeps|§pantry/);
  // What was only read, and what a search found.
  const looked = JSON.parse(JSON.stringify(STATES.building)) as State;
  looked.view.groups[0]!.rows = (["read", "match"] as const).map(read => ({ key: read, id: `§pantry.items/${read}`, title: written, projectId: "p1", read, drafts: [] }));
  o.say(looked);
  await h.refresh(o);
  await until("the reads", async () => (await spec(o.page).locator("[data-reads]").count()) === 1);
  for (const fold of [/^Read, not changed/, /^Search matches/]) {
    const b = spec(o.page).locator("[data-reads]").getByRole("button", { name: fold });
    if (await b.getAttribute("aria-expanded") === "false") await b.click();
  }
  assert.deepEqual(await spec(o.page).locator("[data-reads] .spec-toggle").evaluateAll(els => els.map(e => [e.textContent, e.getAttribute("aria-label")!.split(", §")[0]])), [[heard, heard], [heard, heard]]);
  // Kept with the chat after its worktree went.
  o.say(titled(STATES.kept));
  await h.refresh(o);
  await until("a kept row", async () => (await seen(spec(o.page).locator('[data-promise="§pantry.list/sort"] .spec-toggle'))) === heard);
  // In Differences, where its own button's words are its name.
  o.say(titled(STATES["one-answered"]));
  await h.refresh(o);
  await until("Differences", async () => (await section(o.page, "differences").locator("[data-question=q4]").count()) === 1);
  assert.equal(await section(o.page, "differences").locator("[data-question=q4] .spec-difference-promise").innerText(), heard);
  // The card's own topic too, on screen and in the name its button is heard by.
  const topic = section(o.page, "differences").locator("[data-question=q4] .spec-difference-topic");
  assert.deepEqual([await seen(topic), await topic.locator("code").allInnerTexts()], ["q4 The arrow on the sort button", ["sort"]]);
  assert.equal(await section(o.page, "differences").getByRole("button", { name: /^q4 The arrow on the sort button / }).count(), 1);
  // Work without a list has the same titles.
  o.say(titled(STATES.several));
  await h.refresh(o);
  const plain = spec(o.page).locator('[data-branch="fix/sorting"] [data-promise="§pantry.list/sort"] .spec-toggle');
  await until("the other block", async () => (await plain.count()) === 1);
  assert.deepEqual([await plain.innerText(), (await plain.getAttribute("aria-label"))!.split(", §")[0]], [heard, heard]);
  assert.equal(await spec(o.page).locator("[aria-label*='`sort`']").count(), 0);
  await h.close(o);
});

test("a promise changed with nothing on record names nobody and says only what is known", async () => {
  const o = await show("long");
  const at = spec(o.page).locator('[data-promise="§pantry.items/unrecorded-1"]');
  assert.equal(await seen(at.locator(".spec-top")), "Shelf 2 keeps its own order Needs checking CHANGED §pantry.items/unrecorded-1");
  await at.locator(".spec-toggle").click();
  await at.locator(".spec-history").waitFor();
  assert.match(await seen(at.locator(".spec-history")), /^History unavailable\.$/);
  assert.doesNotMatch(await seen(at), /\bBy\b|Why|undefined/);
  // Its words before can't be read: what is there is named for what it is, never as a change.
  assert.deepEqual(await at.locator(".spec-views button").evaluateAll(els => els.map(e => [e.textContent, e.getAttribute("aria-pressed")])), [["As It Is Now", "true"]]);
  assert.equal(await seen(at.locator(".spec-words")), "A shelf keeps the order you gave it.");
  assert.match(await seen(spec(o.page).locator(".spec-more")), /^Show 8 More$/);
  // In the first wording and gone since: what it said is still there to read.
  await spec(o.page).locator(".spec-more button").click();
  const back = spec(o.page).locator('[data-promise="§pantry.alerts/put-back"]');
  assert.match(await seen(back.locator(".spec-top")), /REVERTED .*Removed since first written$/);
  await back.locator(".spec-toggle").click();
  await until("its first words", async () => (await seen(back.locator(".spec-words del").first())) === "The app sends a list by post every week.");
  assert.deepEqual(await back.locator(".spec-views button").allInnerTexts(), ["Since First Written"]);
  await h.close(o);
});

test("earlier work of the same folder and name is one closed line above, its list read only once it is opened, and open it stays", async () => {
  const o = await show("earlier"), line = spec(o.page).locator(".spec-steps[data-earlier]"), head = line.locator(".spec-steps-head");
  assert.deepEqual([await line.count(), await head.getAttribute("aria-expanded"), await seen(line.locator(".spec-steps-line"))], [1, "false", "Earlier work · Landed · main at 9c41e07"]);
  assert.ok(await line.evaluate(el => el.nextElementSibling!.matches(".spec-steps:not([data-earlier])")), "directly above the later work's own");
  assert.ok(!o.parts.includes("agreed e1"));
  await head.click();
  await until("its list", async () => (await line.locator("[data-line]").count()) === 5);
  assert.deepEqual(await line.locator(".spec-step-list li").evaluateAll(els => els.map(el => `${el.getAttribute("data-step")} ${el.getAttribute("data-step-state")}: ${(el.querySelector(".spec-step-fact") as HTMLElement).innerText}`)),
    ["agreed done: 5 lines · 1 replaced", "promises done: 6 promises · first wording not kept", "divided done: Not kept", "built done: Reports not kept", "check done: Report not kept", "marked done: at 77aa001", "landed done: main at 9c41e07"]);
  assert.equal(await line.locator("[data-optional], [data-question], article").count(), 0, "neither optional step, no difference, no promise");
  assert.match(await seen(line), /Kept with this chat on Dec 14(?:, 2026)?\. This tab is never part of a shared link\.$/);
  await h.refresh(o);
  assert.equal(await head.getAttribute("aria-expanded"), "true");
  await line.getByRole("button", { name: "Show Reply: A1", exact: true }).click();
  await until("the reply is in view", () => inView(o.page, ROWS.said));
  // The later work is what it is without it.
  const own = async () => [await seen(spec(o.page).locator(".spec-say").first()), await seen(spec(o.page).locator(".spec-steps:not([data-earlier])")), await opened(o.page), await spec(o.page).locator(".spec-needs li, .spec-optional").count(), await spec(o.page).locator("article[data-promise]").count()];
  const withIt = await own(), { earlier: _, ...rest } = STATES.earlier.view.groups[0]!.works![0]!;
  o.say({ ...STATES.earlier, view: { ...STATES.earlier.view, groups: [{ ...STATES.earlier.view.groups[0]!, works: [rest] }] } });
  await h.refresh(o);
  await until("the line is gone", async () => !(await line.count()));
  assert.deepEqual(await own(), withIt);
  await h.close(o);
});

test("a kept copy that left promises out says how many at the end of the list, never that all landed, and that wording is gone", async () => {
  const o = await show("kept-more");
  assert.equal(await seen(spec(o.page).locator(".spec-say").first()), "7 of 7 promises landed.");
  assert.equal(await seen(section(o.page, "promises").locator(".spec-section-body > :last-child")), "12 more promises weren't kept.");
  const at = spec(o.page).locator('[data-promise="§pantry.alerts/mail-setting"]');
  await at.locator(".spec-toggle").click();
  await until("no wording", async () => /WORDING Wording unavailable\./i.test(await seen(at)));
  o.say(STATES.kept);
  await h.refresh(o);
  await until("nothing left out", async () => /The promises are official/.test(await seen(spec(o.page).locator(".spec-say").first())));
  assert.equal(await spec(o.page).locator("[data-not-kept]").count(), 0);
  await h.close(o);
});

test("differences start open when there are 3 or fewer and folded when there are more, and a press holds through a reread", async () => {
  const o = await show("marked");
  const entries = section(o.page, "differences").locator(".spec-difference-head"), folds = () => entries.evaluateAll(els => els.map(e => e.getAttribute("aria-expanded")).join());
  await until("all 3 are open, answered or not", async () => (await folds()) === "true,true,true");
  await entries.nth(1).click();
  o.say(STATES["one-answered"]);
  await h.refresh(o);
  await until("all 4 are folded", async () => (await folds()) === "false,false,false,false");
  await entries.nth(0).click();
  o.say(STATES.marked);
  await h.refresh(o);
  await until("what was pressed stays as it was left", async () => (await folds()) === "true,false,true");
  await entries.nth(2).click();
  await entries.nth(2).click();
  o.say(STATES["one-answered"]);
  await h.refresh(o);
  await until("a fourth difference folds nothing the reader opened", async () => (await folds()) === "true,false,true,false");
  await h.close(o);
});

test("a difference's state ends the topic's line, and goes under it when there is no room", async () => {
  const o = await show("marked");
  const places = () => section(o.page, "differences").locator(".spec-difference-first").evaluateAll(els => els.map(e => {
    const [topic, state] = [...e.children].map(c => c.getBoundingClientRect()), line = e.getBoundingClientRect();
    return state!.top >= topic!.bottom ? "under" : Math.abs(state!.right - line.right) < 1 && state!.left > topic!.left ? "at the end" : "elsewhere";
  }));
  await until("the entries are there", async () => (await places()).length === 3);
  assert.deepEqual(await places(), ["under", "under", "at the end"]);
  o.say(STATES.differences);
  await o.page.setViewportSize({ width: 390, height: 900 });
  await h.refresh(o);
  await until("on a phone a short one still fits beside its topic", async () => (await places()).join() === "at the end,at the end,at the end");
  await h.close(o);
});

for (const width of [1440, 390]) test(`${width}px: the closed step line is one line, only its fact cut when it is longer; opened, the fact is whole`, async () => {
  const o = await show("marked-long", width), long = STATES["marked-long"], group = long.view.groups[0]!, line = group.mark!.line!;
  const now = spec(o.page).locator(".spec-steps-now").first(), steps = spec(o.page).locator(".spec-steps-head").first(), pane = o.page.locator(".spec-scroll");
  /** Its lines, whether it is cut, whether the step's name and every dot are in view, and what reaches past the pane. */
  const shape = () => now.evaluate(el => {
    const box = el.getBoundingClientRect(), name = el.querySelector("b")!.getBoundingClientRect(), pane = el.closest(".spec-scroll")!, edge = pane.getBoundingClientRect().right;
    const dots = [...el.closest(".spec-steps-head")!.querySelectorAll(".spec-dots > i")].map(i => i.getBoundingClientRect());
    return { lines: Math.round(box.height / parseFloat(getComputedStyle(el).lineHeight)), cut: el.scrollWidth > el.clientWidth && getComputedStyle(el).textOverflow === "ellipsis",
      name: name.width > 0 && name.right <= box.right, dots: dots.length > 0 && dots.every(d => d.width === 10 && d.right <= edge), over: pane.scrollWidth - pane.clientWidth };
  });
  const cut = { lines: 1, cut: true, name: true, dots: true, over: 0 };
  assert.equal(line.length, 230);
  for (const said of [line, `Not ${"unbroken".repeat(28)}`]) {
    o.say({ ...long, view: { ...long.view, groups: [{ ...group, mark: { ...group.mark!, line: said } }] } });
    await h.refresh(o);
    await until("the line is there", async () => (await now.textContent()) === `Marked done · at 3f2a9c1 · ${said}`);
    assert.equal(await steps.getAttribute("aria-label"), `Steps: Marked done, at 3f2a9c1 · ${said}`);
    for (const wide of width === 390 ? [390] : [390, 576, 880]) {
      await pane.evaluate((el, w) => { el.style.width = `${w}px`; }, wide);
      assert.deepEqual(await shape(), cut, `closed at ${wide}`);
      await steps.click();
      assert.deepEqual(await shape(), cut, `above its steps at ${wide}`);
      const fact = spec(o.page).locator("[data-step=marked] .spec-step-fact");
      assert.equal(await seen(fact), `at 3f2a9c1 · ${said}`);
      assert.deepEqual(await fact.evaluate(el => [el.scrollWidth <= el.clientWidth, getComputedStyle(el).textOverflow]), [true, "clip"], `whole at ${wide}`);
      await steps.click();
    }
  }
  // A short fact has nothing to cut.
  o.say(STATES.check);
  await h.refresh(o);
  await until("a short fact", async () => (await now.textContent()) === "End check · Report written");
  assert.deepEqual(await shape(), { ...cut, cut: false });
  await h.close(o);
});

test("the closed step leaves the mark's line to the sentence above it, opened it is whole; a line that isn't that sentence stays", async () => {
  const o = await show("marked");
  const say = () => seen(spec(o.page).locator(".spec-say").first()), now = () => seen(spec(o.page).locator(".spec-steps-now").first());
  assert.deepEqual([await say(), await now()], ["Checked; 2 differences not settled.", "Marked done · at 3f2a9c1"]);
  await spec(o.page).locator(".spec-steps-head").first().click();
  assert.equal(await seen(spec(o.page).locator("[data-step=marked] .spec-step-fact")), "at 3f2a9c1 · checked; 2 differences not settled");
  assert.equal(await now(), "Marked done · at 3f2a9c1");
  o.say(STATES["marked-long"]);
  await h.refresh(o);
  await until("what wasn't checked is said", async () => (await say()) === "Checked. No open difference on record.");
  assert.equal(await now(), `Marked done · at 3f2a9c1 · ${STATES["marked-long"].view.groups[0]!.mark!.line}`);
  await h.close(o);
});

/** The dots left to right: a filled or an empty one, "|" where they stand apart, and the optional ones in lower case. */
const dots = (page: Page) => spec(page).locator(".spec-dot-groups").first().locator(".spec-dots").evaluateAll(all => all.map(g => [...g.children].map(i => {
  const key = i.getAttribute("data-dot")!, letter = ({ differences: "d", fixes: "f", marked: "M", landed: "L" } as Record<string, string>)[key] ?? "·";
  return `${i.getAttribute("data-step-state") === "done" ? "●" : "○"}${letter}`;
}).join("")).join(" | "));
test("the optional steps stand apart in a colour of their own, in front of Landed or after it, and the closed line names one of them", async () => {
  const o = await show("just-marked");
  const line = async () => [await dots(o.page), await seen(spec(o.page).locator(".spec-steps-line").first())];
  const at = async (name: keyof typeof STATES, shape: string, said: string) => {
    o.say(STATES[name]);
    await h.refresh(o);
    await until(`${name}: ${shape}, ${said}, not ${(await line()).join(", ")}`, async () => (await line()).join() === [shape, said].join());
  };
  const main = "●·●·●·●·●·●M";
  await at("just-marked", `${main}○L | ○d○f`, "Marked done · at 3f2a9c1 · Differences: 3 not answered");
  // Reviewed as well, each with the word that it differs: the same line, and no decision asked for.
  await at("just-marked-reviewed", `${main}○L | ○d○f`, "Marked done · at 3f2a9c1 · Differences: 3 not answered");
  await until("each reads Checked", async () => (await spec(o.page).locator("article[data-promise] .spec-state").allInnerTexts()).every(s => s.trim() === "Checked"));
  assert.doesNotMatch(await seen(spec(o.page)), /decision/i);
  await at("being-changed", `${main} | ●d○f | ○L`, "Marked done · at 3f2a9c1 · Fixes: 1 being changed");
  await at("not-checked-again", `${main} | ●d○f | ○L`, "Marked done · at 3f2a9c1, newer work since · Fixes: 1 not checked again yet");
  await at("changed", `${main} | ●d●f | ○L`, "Marked done · at 3f2a9c1 · Fixes: 1 changed and checked again");
  await at("changed-landed", `${main} | ●d●f | ●L`, "Landed · main at 9c41e07 · Fixes: 1 changed and checked again");
  await at("landed-changed", `${main}●L | ●d●f`, "Landed · main at 9c41e07 · Fixes: 1 changed and checked again");
  // Landed, and a fix committed since: only the opened step says so.
  await at("landed-newer", `${main}●L | ●d○f`, "Landed · main at 9c41e07 · Fixes: 1 not checked again yet");
  await spec(o.page).locator(".spec-steps-head").first().click();
  await until("the row says the mark is behind", async () => (await seen(spec(o.page).locator("[data-step=marked] .spec-step-fact"))) === "at 3f2a9c1, newer work since");
  await spec(o.page).locator(".spec-steps-head").first().click();
  await at("still-differs", `${main} | ○d○f | ○L`, "Marked done · at 3f2a9c1, newer work since · Differences: 3 of 4 answered");
  await at("said-checked", `${main} | ●d●f | ○L`, "Marked done · at 3f2a9c1 · Fixes: 1 changed, said to be checked again");
  await at("all-accepted", `${main} | ●d | ○L`, "Marked done · at 3f2a9c1 · Differences: 3 answered");
  await at("history-unread", `${main}○L | ●d`, "Marked done · at 3f2a9c1 · Differences: 3 answered");
  await at("landed-no-mark", "●·●·●·●·●·●L | ○d○f", "Landed · main at 9c41e07 · Differences: 3 left open");
  await at("align-off-marked", `${main}○L | ○d`, "Marked done · at 3f2a9c1");
  await at("check", `●·●·●·●·●·○M○L`, "End check · Report written");
  // Its own colour, no line across the gap, and a head of its own once opened. Never amber.
  o.say(STATES.changed);
  await h.refresh(o);
  await until("changed", async () => (await dots(o.page)).includes("●d●f | ○L"));
  await spec(o.page).locator(".spec-steps-head").first().click();
  const drawnIn = async () => {
    const [info, ...drawn] = await spec(o.page).evaluate(el => {
      const probe = el.appendChild(document.createElement("i"));
      probe.style.color = "var(--status-info)";
      const info = getComputedStyle(probe).color;
      probe.remove();
      const groups = [...el.querySelectorAll(".spec-dot-groups > .spec-dots")];
      return [info, ...groups.map(g => [getComputedStyle(g.lastElementChild!).backgroundColor, getComputedStyle(g.firstElementChild!, "::before").content])] as [string, ...string[][]];
    });
    assert.deepEqual(drawn.map(d => d[1]), ["none", "none", "none"]);
    return drawn[1]![0] === info && drawn[0]![0] !== info;
  };
  for (const theme of ["dark", "light"]) {
    await setTheme(o.page, theme);
    await until(`${theme}: the info colour for them alone`, drawnIn);
  }
  assert.deepEqual(await spec(o.page).locator(".spec-step-groups h5, .spec-step-groups .spec-step-name").evaluateAll(els => els.map(e => e.textContent!.split(",")[0])),
    ["Agreed list", "Promises written", "Divided", "Built", "End check", "Marked done", "Optional", "Differences", "Fixes", "Landed"]);
  assert.deepEqual(o.errors, []);
  await h.close(o);
});

test("a change in Differences: how far it got, the answer, what the chat recorded, and whether the check was written again", async () => {
  const o = await show("changed");
  const entry = section(o.page, "differences").locator("[data-question=q2]");
  await head(o.page, "differences").click();
  await until("the entries are read", async () => (await entry.locator(".spec-difference-change").count()) === 2);
  assert.equal(await seen(entry.locator(".spec-difference-state")), "Changed and checked again");
  assert.match((await entry.locator(".spec-difference-change").allInnerTexts()).join("|"), /^Answered: Hold it until 7, but only on weekdays\|As the chat recorded it: fixed Dec 14 [\d:]+ [AP]M · Alerts builder; checked again Dec 14 [\d:]+ [AP]M · Second checker$/);
  assert.equal(await seen(spec(o.page).locator(".spec-say").first()), "Checked. No open difference on record. 1 changed and checked again.");
  assert.equal(await seen(spec(o.page).locator('[data-promise="§pantry.alerts/quiet-hours"] [data-fact=differs]')), "Changed · checked again");
  await head(o.page, "check").click();
  assert.equal(await seen(section(o.page, "check").locator(".spec-check-again")), "Written again after the last fix on record.");
  o.say(STATES["said-checked"]);
  await h.refresh(o);
  await until("the weaker words", async () => (await seen(entry.locator(".spec-difference-state"))) === "Changed · the chat says it was checked again");
  assert.equal(await seen(section(o.page, "check").locator(".spec-check-again")), "Not written again since the last fix on record.");
  assert.equal(await seen(spec(o.page).locator(".spec-say").first()), "Checked. No open difference on record.");
  await h.close(o);
});

test("a review that found only an optional difference asks for nothing: the row is Checked, its history says so with no mark; any other still warns", async () => {
  const base = STATES["just-marked"], key = "g-quiet-hours";
  /** The end check's review of one promise, and an older one of it that no difference stands for. */
  const reviewed = (optional: boolean): State => ({ ...base, view: { ...base.view, groups: base.view.groups.map(g => ({ ...g, rows: g.rows.map(r => (r.key === key
    ? { ...r, drafts: r.drafts.map(d => ({ ...d, check: "current" as const, outcome: "disagreement" as const, ...(optional && { optional: true as const }) })) } : r)) })) } });
  const o = await show("just-marked"), at = spec(o.page).locator('[data-promise="§pantry.alerts/quiet-hours"]');
  let now = true;
  await o.page.route(u => u.pathname === "/api/sessions/spec" && u.searchParams.get("detail") === key, route => {
    const review = { actor: "Chat", draft: "alerts", kind: "review", outcome: "disagreement" }, { drafts } = reviewed(now).view.groups[0]!.rows.find(r => r.key === key)!;
    return route.fulfill({ json: { read: "ok", drafts, events: [{ ...review, reason: "An older finding." }, { ...review, reason: "The screen still lights up.", ...(now && { optional: true }) }] } });
  });
  const lines = () => at.locator('.spec-history li[data-event="review"]').evaluateAll(all => all.map(l => [l.getAttribute("data-mark"), l.querySelector(".spec-marker")!.childElementCount, /Implementation differs(, decision needed)?/.exec(l.textContent!)?.[0]]));
  const older = ["warn", 1, "Implementation differs, decision needed"];
  o.say(reviewed(true));
  await h.refresh(o);
  await head(o.page, "promises").click();
  await until("the row is checked", async () => (await at.getAttribute("data-state")) === "checked");
  assert.deepEqual([await seen(at.locator(".spec-state")), await seen(at.locator(".spec-differs"))], ["Checked", "Differs · not answered"]);
  assert.doesNotMatch(await seen(spec(o.page)), /Decision needed|need a decision|Needs you/i);
  await at.locator(".spec-toggle").click();
  await until("both reviews", async () => (await lines()).length === 2);
  assert.deepEqual(await lines(), [older, ["none", 0, "Implementation differs"]]);
  now = false;
  o.say(reviewed(false));
  await h.refresh(o);
  await until("the row asks", async () => (await at.getAttribute("data-state")) === "decision");
  assert.equal(await seen(at.locator(".spec-state")), "Decision needed");
  await until("both ask", async () => (await lines()).every(l => l[0] === "warn"));
  assert.deepEqual(await lines(), [older, older]);
  await h.close(o);
});

test("cards off: Differences goes to the chat's reply for as long as it is there, before the mark, after it and after the landing", async () => {
  const o = await show("align-off");
  for (const [name, shown] of [["align-off", 1], ["align-off-marked", 1], ["align-off-landed", 0]] as const) {
    o.say(STATES[name]);
    await h.refresh(o);
    await until(`${name}: ${shown} optional block`, async () => (await spec(o.page).locator("[data-optional]:is(section)").count()) === shown && (await dots(o.page)).includes(name === "align-off-landed" ? "●L" : "○L"));
    if (await head(o.page, "differences").getAttribute("aria-expanded") === "false") await head(o.page, "differences").click();
    await button(o.page, /^Steps:/).scrollIntoViewIfNeeded();
    await o.page.locator("#transcript").evaluate(el => { el.scrollTop = 0; });
    await until("away from the reply", async () => !(await inView(o.page, ROWS.after)));
    await section(o.page, "differences").getByRole("button", { name: "Open the Reply" }).click();
    await until(`${name}: the reply is in view`, () => inView(o.page, ROWS.after));
  }
  await h.close(o);
});

test("an agreed line's citation stands over its words, and the list's own heading isn't said twice", async () => {
  const o = await show("differences");
  await head(o.page, "agreed").click();
  const at = section(o.page, "agreed"), line = (id: string) => at.locator(`[data-line=${id}]`);
  await line("A1").waitFor();
  const said = async (id: string) => [await seen(line(id).locator(".spec-agreed-words > .text-caption")), await seen(line(id).locator(".spec-prose"))];
  assert.deepEqual(await said("A3"), ["You accepted · b2c3d4e5, to q1 of al_1", "one notification a day, in place of the weekly email."]);
  assert.deepEqual(await said("A4"), ["You accepted · b2c3d4e5 · Replaced", "the list sorts by expiry date. (replaced 2026-12-14 by A5)"]);
  assert.equal((await seen(at)).match(/What you agreed/gi)?.length, 1);
  await h.close(o);
});

test("work without a list has its head, its counts and its promises, and nothing of the rest; the live line stands once above several blocks", async () => {
  const o = await show("several");
  const plain = spec(o.page).locator('[data-branch="fix/sorting"]');
  assert.equal(await seen(plain.locator(".spec-say")), "2 promises changed, all checked.");
  assert.equal(await plain.locator("[data-section], .spec-steps, .spec-live, .spec-left, .spec-review-off, [data-fact]").count(), 0);
  assert.equal(await plain.locator("article").count(), 2);
  assert.equal(await spec(o.page).locator(".spec-live").count(), 1);
  assert.equal(await spec(o.page).locator(".spec-work .spec-live").count(), 0);
  o.say(STATES["card-without-list"]);
  await h.refresh(o);
  await until("the card alone", async () => (await spec(o.page).locator(".spec-work").count()) === 1);
  assert.deepEqual(await spec(o.page).locator("[data-section]").evaluateAll(els => els.map(e => e.getAttribute("data-section"))), ["differences"]);
  assert.equal(await spec(o.page).locator(".spec-steps").count(), 0);
  o.say(STATES.unread);
  await h.refresh(o);
  await head(o.page, "team").click();
  await until("a part that can't be read says which", async () => (await seen(section(o.page, "team").locator("[data-division]"))) === "Divided Can't be read: it isn't text");
  assert.match(await seen(section(o.page, "promises")), /The first wording can't be read: it holds no file/);
  o.say(STATES["card-without-list"]);
  await h.refresh(o);
  await until("the card alone again", async () => (await spec(o.page).locator(".spec-steps").count()) === 0);
  assert.doesNotMatch(await seen(spec(o.page)), /agreed list|incomplete|unchecked|missing/i);
  await h.close(o);
});

test("in the chat a card of differences is calm and says optional; an ordinary card is as it was", async () => {
  const o = await show("differences");
  await button(o.page, "Review in Chat").click();
  const calm = o.page.locator("article[data-align-doc=al_2]"), plain = o.page.locator("article[data-align-doc=al_1]");
  await until("the card is in view", () => inView(o.page, ROWS.card));
  await until("the card says so", async () => (await seen(calm.locator(".align-doc-titlerow"))) === "3 places where this work differs from what you agreed optional");
  assert.equal(await calm.locator(".align-q").count(), 3);
  assert.equal(await calm.locator(".chip-warn, .chip-error").count(), 0);
  await head(o.page, "agreed").click();
  await button(o.page, "Show Reply: A1").click();
  await plain.scrollIntoViewIfNeeded();
  assert.equal(await plain.locator(".align-q .chip-warn").count(), 1);
  assert.doesNotMatch(await seen(plain.locator(".align-doc-titlerow")), /optional/);
  for (const theme of ["dark", "light"]) { await setTheme(o.page, theme); await button(o.page, "Review in Chat").click(); await h.shot(o.page, `work-card-in-chat-${theme}`); }
  await h.close(o);
});

test("with every question answered an ordinary card offers Begin and a card of differences nothing, not even an empty foot", async () => {
  const o = await show("all-accepted", 1440, chat.answered);
  const calm = o.page.locator("article[data-align-doc=al_2]"), plain = o.page.locator("article[data-align-doc=al_1]");
  await until("the ordinary card's Begin", async () => (await plain.getByRole("button", { name: "Begin", exact: true }).count()) === 1);
  assert.match(await seen(plain.locator(".align-doc-foot")), /Begin Or type what to change below\./);
  assert.match(await seen(calm.locator(".align-doc-meta")), /All 3 decided/);
  assert.equal(await calm.locator(".align-doc-foot").count(), 0);
  assert.doesNotMatch(await seen(calm), /Begin|Or type what to change/);
  for (const width of [1440, 390]) {
    await o.page.setViewportSize({ width, height: 900 });
    for (const theme of ["dark", "light"]) {
      await setTheme(o.page, theme);
      if (width === 1440) await calm.scrollIntoViewIfNeeded();
      await h.shot(o.page, `work-card-answered-${width}-${theme}`);
    }
  }
  assert.deepEqual(o.errors, []);
  await h.close(o);
});

test("the server's own answer for a real list: as written, with a way to a reply only where this chat has it, and nothing written", async () => {
  const before = statSync(chat.path).size;
  const o = await h.open(1440, { path: chat.path });
  await h.openSpec(o);
  // The card in this chat is known by its mark, so its questions are differences; the ordinary card's one needs you.
  assert.equal(await seen(spec(o.page).locator(".spec-say")), "Checked. 3 differences from what you agreed.");
  assert.equal(await spec(o.page).locator(".spec-need").count(), 1);
  // The section's own words are read from the server once it is open.
  await until("the 3 differences", async () => (await section(o.page, "differences").locator("[data-difference=open]").count()) === 3);
  await head(o.page, "agreed").click();
  await section(o.page, "agreed").locator("[data-line=A1]").waitFor();
  assert.equal(await seen(head(o.page, "agreed")), "What you agreed 2 lines · 1 replaced");
  assert.deepEqual(await section(o.page, "agreed").locator("[data-line]").evaluateAll(els => els.map(e => [e.getAttribute("data-line"), e.hasAttribute("data-replaced"), !!e.querySelector("button")])), [["A1", false, true], ["A2", true, true], ["A3", false, false]]);
  assert.match(await seen(section(o.page, "agreed").locator("[data-beside=left]")), /^LEFT TO US the wording\.$/i);
  assert.equal((await spec(o.page).innerText()).includes("019f9999"), false, "never the chat's id");
  await button(o.page, "Show Reply: A1").click();
  await until("the reply is in view", () => inView(o.page, ROWS.said));
  assert.equal(statSync(chat.path).size, before);
  assert.deepEqual(o.errors, []);
  await h.close(o);
});
