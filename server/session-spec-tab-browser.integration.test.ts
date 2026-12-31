// The session Spec tab in a real Chrome against a real Sova server (server/session-spec-tab-browser.test.helper.ts):
// real session files, a real project spec, real drafts and real session state under a throwaway server's root.
// Nothing in the page's reads is answered from a fixture of the wire: GET /api/sessions/spec is the server's own
// read of those files. Covers §app.subagents-pane/spec-tab: desktop and phone, expand and wording views, refresh,
// grouping by project and worktree with independent histories, workers and gaps, review and landed facts, and the
// edge states (empty, not-read, failed request, cleaned-up draft, outside a project). Chrome or Chromium must be
// installed (as the tour tests: nothing is downloaded).
import assert from "node:assert/strict";
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { test } from "node:test";
import type { Locator, Page } from "playwright-core";
import type { SessionSpecDetail, SessionSpecView } from "../shared/session-spec";
import {
  C, P, appendSession, call, controlsTall, isoAgo, noSideScroll, result, seen, specHarness, until, wholeAnswer, words,
} from "./session-spec-tab-browser.test.helper";

const h = specHarness();

const spec = (page: Page) => page.locator("#session-spec");
const row = (page: Page, id: string, scope = "") => page.locator(`${scope ? `${scope} ` : ""}article[data-promise="${id}"]`);
const shopTree = 'section[data-worktree="shop"]';
const READ = "[data-reads]";
/** A row's state in words, with what stands beside it. */
const stateOf = async (article: Locator) => [await seen(article.locator(".spec-states, .spec-top .spec-state:not(.spec-states *)")), ...(await article.locator("[data-note]").allInnerTexts())].filter(Boolean).join(" · ");
const chipOf = (article: Locator) => words(article.locator(".spec-id .chip"));
/** Opens a folded part of the page by its head. */
const unfold = async (page: Page, name: RegExp) => {
  const head = page.locator("#session-spec").getByRole("button", { name });
  if ((await head.getAttribute("aria-expanded")) === "false") await head.click();
  return head;
};
const openTab = async (o: Awaited<ReturnType<typeof h.open>>) => {
  await h.openSpec(o);
  assert.equal(await spec(o.page).getAttribute("data-spec-session-state"), "ok");
  assert.equal(await spec(o.page).getAttribute("data-spec-session-read"), "ok");
};
const expand = async (article: Locator) => {
  const toggle = article.locator(".spec-toggle");
  assert.equal(await toggle.getAttribute("aria-expanded"), "false");
  await toggle.click();
  await until("the row expanded", async () => (await toggle.getAttribute("aria-expanded")) === "true");
  await article.locator(".spec-detail").waitFor({ state: "visible" });
  // A row's evidence is read when it opens; wait for the history list (or its "Not read" / "History unavailable" line).
  await until("the row's detail read landed", async () => (await article.locator(".spec-detail [aria-busy=true]").count()) === 0);
  return article.locator(".spec-detail");
};
test("1440px: the real branch groups by project and worktree, lists changes before reads, and reports unreadable edges without leaking paths or conversation text", async () => {
  const o = await h.open(1440);
  const { page } = o;
  await openTab(o);

  // The route's own answer: three roots under two projects, no worker's tab cross-contamination.
  const view = h.fx.parentView as Extract<SessionSpecView, { read: "ok" }>;
  assert.equal(view.read, "ok");
  assert.deepEqual(view.groups.map((g) => [g.project, g.worktree, g.branch]), [["Shop", "shop", "master"], ["Shop", "shop-cart", "feat/cart"], ["Billing", "billing", "master"]]);
  assert.deepEqual(view.groups[0]!.rows.map((r) => r.id).sort(), [
    "§app.cart/discount", "§app.cart/empty", "§app.cart/gift", "§app.cart/pickup", "§app.cart/promo",
    "§app.cart/refund", "§app.cart/shipping", "§app.cart/tax", "§app.cart/total", "§app.cart/warranty",
  ]);
  assert.deepEqual([...view.gaps].sort(), ["Chat: 1 lookup result missing.", "Chat: 1 lookup result unreadable.", "Worker 5: saved record unavailable."]);
  // Nothing private crosses the wire: no paths, session ids, call ids, conversation text or raw tool errors.
  const wire = JSON.stringify(view);
  for (const leak of [h.fx.roots.shop, h.fx.roots.cartWt, h.fx.roots.billing, ".jsonl", h.fx.ids.parent, h.fx.ids.worker1, "Fix the cart total", "could not read that passage", "cut at 120 bytes", "This project has no spec here"]) {
    assert.equal(wire.includes(leak), false, `the view leaks ${JSON.stringify(leak)}`);
  }

  // One page in this order: what needs you, the work, what was only read, the notes.
  const order = await page.evaluate(() => {
    const parts = [".spec-needs", ".spec-work", "[data-reads]", ".spec-gaps", '[aria-label="Failed attempts"]', ".spec-foot"].map((q) => document.querySelector(`#session-spec ${q}`)!);
    return parts.every((el, i) => i === 0 || !!(parts[i - 1]!.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING));
  });
  assert.equal(order, true, "needs you, work, read, notes");

  // A block per worktree under its branch's name, never its folder's; grouped by project.
  assert.deepEqual(await page.locator("section[data-project]").evaluateAll((els) => els.map((e) => e.getAttribute("data-project"))), ["Shop", "Billing"]);
  assert.deepEqual(await page.locator("section[data-worktree]").evaluateAll((els) => els.map((e) => e.getAttribute("data-worktree"))), ["shop", "shop-cart", "billing"]);
  assert.deepEqual(await page.locator(".spec-branch").allInnerTexts(), ["master", "feat/cart", "master"]);
  assert.deepEqual((await page.locator(".spec-project").allInnerTexts()).map((t) => t.replace(/\s+/g, " ")), ["Shop 2 branches", "Billing 1 branch"]);
  assert.equal(await page.locator("[data-work]").count(), 0, "this chat tracks none of these worktrees, and two are the main branch: no chip");
  assert.equal(await seen(page.locator(`${shopTree} .spec-say`)), "1 of 5 promises landed. 1 of the other 4 is checked. 1 needs a decision.");

  // A gap names what is missing; nothing is credited to the chat for it.
  const gaps = page.locator(".spec-gaps");
  assert.equal(await seen(gaps.locator(".banner-title")), "Some activity is missing.");
  assert.deepEqual((await gaps.locator(".banner-body p").allInnerTexts()).sort(), [...view.gaps].sort());
  assert.equal(await seen(spec(page).getByRole("group", { name: "Failed attempts" })), "Chat: 1 lookup failed.");

  // Worked promises only, by what needs most: a decision, then what needs checking, then Matches, then Landed.
  assert.deepEqual(await page.locator(`${shopTree} article[data-promise]`).evaluateAll((els) => els.map((e) => [e.getAttribute("data-promise"), e.getAttribute("data-state"), e.getAttribute("data-change")])), [
    ["§app.cart/gift", "differs", "rewritten"], ["§app.cart/empty", "code", "details"], ["§app.cart/tax", "never", "removed"],
    ["§app.cart/total", "matches", "rewritten"], ["§app.cart/discount", "landed", "added"],
  ]);
  const shop = (id: string) => row(page, id, shopTree);
  assert.deepEqual([await stateOf(shop("§app.cart/gift")), await chipOf(shop("§app.cart/gift"))], ["Differs Decision needed · Draft conflict", "Changed"]);
  assert.deepEqual([await stateOf(shop("§app.cart/empty")), await chipOf(shop("§app.cart/empty"))], ["Code changed since its check", "Details only"]);
  assert.deepEqual([await stateOf(shop("§app.cart/tax")), await chipOf(shop("§app.cart/tax"))], ["Needs checking", "Removed"]);
  // Two drafts, one landed and one only checked: the row stands where the one that needs more does.
  assert.deepEqual([await stateOf(shop("§app.cart/total")), await chipOf(shop("§app.cart/total"))], ["Matches", "Changed"]);
  assert.deepEqual([await stateOf(shop("§app.cart/discount")), await chipOf(shop("§app.cart/discount"))], ["Landed", "New"]);
  // The same § id in the worktree has its own history, and names the worker who did it.
  const wtTotal = row(page, "§app.cart/total", 'section[data-worktree="shop-cart"]');
  assert.equal(await stateOf(wtTotal), "Matches");
  assert.match(await seen(wtTotal), /By Worker 3/);
  assert.equal(await stateOf(row(page, "§billing.invoice/total", 'section[data-worktree="billing"]')), "Matches · Already current");
  const due = row(page, "§billing.invoice/due", 'section[data-worktree="billing"]');
  assert.deepEqual([await stateOf(due), await chipOf(due)], ["Matches", "Review"]);
  // No closed row calls a landed promise a draft, or speaks of landing before it has.
  for (const text of await page.locator(".spec-work .spec-top").allInnerTexts()) assert.doesNotMatch(text, /landing|Draft · pending/i);

  // Only read: folded to one line with its count, search matches folded inside it.
  const reads = page.locator(READ);
  const head = reads.getByRole("button", { name: /^Read, not changed/ });
  assert.equal(await seen(head), "Read, not changed 4 promises");
  assert.equal(await head.getAttribute("aria-expanded"), "false");
  assert.equal(await reads.locator("article").count(), 0);
  await head.click();
  for (const [id, label] of [
    ["§app.cart/shipping", "Unreadable"], ["§app.cart/refund", "No spec"], ["§app.cart/warranty", "Missing result"], ["§app.cart/pickup", "Read"],
  ] as const) {
    assert.equal(await stateOf(row(page, id, READ)), label, `${id}: ${label}`);
  }
  const searches = reads.getByRole("button", { name: "Search matches 1" });
  assert.equal(await searches.getAttribute("aria-expanded"), "false", "search matches start folded");
  assert.equal(await row(page, "§app.cart/promo", READ).count(), 0, "a folded match is not shown");
  await searches.click();
  assert.equal(await seen(row(page, "§app.cart/promo", READ).locator(".spec-toggle")), "Promo codes");
  assert.equal(await stateOf(row(page, "§app.cart/promo", READ)), "Match");

  assert.equal(await page.locator("#session-spec .spec-detail:visible").count(), 0, "nothing is expanded before a reader opens a row");
  await h.shot(page, "desktop-1440-parent-collapsed");

  // Copy control named by the promise id; no link for a promise the project's current spec doesn't have.
  assert.equal(await page.getByRole("button", { name: "Copy §app.cart/total", exact: true }).count(), 2, "one per worktree row");
  await expand(row(page, "§app.cart/discount", shopTree));
  assert.equal(await row(page, "§app.cart/discount", shopTree).getByRole("link", { name: /Current Promise/ }).count(), 0, "a new promise has no current promise to link");
  await expand(row(page, "§app.cart/total", shopTree));
  const link = row(page, "§app.cart/total", shopTree).getByRole("link", { name: /Current Promise/ });
  assert.equal(await link.count(), 1);
  const href = (await link.getAttribute("href")) ?? "";
  assert.ok(href.includes(h.fx.projects.shop) && href.includes(encodeURIComponent("§app.cart/total")), href);

  // Each worktree row names the other branch and its state there, and opens and focuses the same promise in it.
  const other = shop("§app.cart/total").locator(".spec-other");
  assert.equal(await seen(other), "Also in feat/cart · Matches");
  assert.equal(await seen(wtTotal.locator(".spec-other")), "Also in master · Matches");
  await other.click();
  await until("the same promise in the other worktree has the focus", () => wtTotal.locator(".spec-toggle").evaluate((el) => el === document.activeElement));
  assert.equal(await wtTotal.locator(".spec-toggle").getAttribute("aria-expanded"), "true");

  // Opening wrote nothing to the saved session.
  assert.deepEqual(o.errors, []);
  await h.close(o);
});

test("1440px: expanding a row fetches its detail once and shows who read it, when, the change and why, the review, and wording views", async () => {
  const o = await h.open(1440);
  const { page } = o;
  await openTab(o);
  assert.deepEqual(o.specReads.filter((r) => r.detail), [], "no wording is fetched before a row is expanded");

  const total = row(page, "§app.cart/total", shopTree);
  const detail = await expand(total);
  await h.shot(page, "desktop-1440-parent-expanded");
  // One detail read for the expanded row, keyed by the row key, never the path or a promise id.
  assert.equal(o.specReads.filter((r) => r.detail).length, 1);
  assert.equal(o.specReads.filter((r) => r.detail)[0]!.detail, h.fx.key);
  assert.notEqual(h.fx.key, undefined);
  const wire = await h.api<SessionSpecDetail>(`/api/sessions/spec?path=${encodeURIComponent(h.fx.paths.parent)}&detail=${encodeURIComponent(h.fx.key!)}`);
  assert.equal(wire.read, "ok");
  if (wire.read === "ok") {
    // Both actors recorded an event 29 minutes ago. Traversal order breaks that tie.
    assert.deepEqual(wire.events.map((e) => [e.kind, e.actor, e.draft, e.at]), [
      ["read", "Chat", undefined, isoAgo(49)], ["change", "Chat", "cart-v2", isoAgo(36)],
      ["read", "Worker 1", undefined, isoAgo(31)], ["intent", "Chat", "cart-v2", isoAgo(30)],
      ["review", "Chat", "cart-v2", isoAgo(29)], ["change", "Worker 1", "cart-fix", isoAgo(29)],
      ["intent", "Worker 1", "cart-fix", isoAgo(27)], ["review", "Worker 1", "cart-fix", isoAgo(26)],
    ]);
    assert.deepEqual(wire.drafts.map((d) => [d.draft, d.change, d.status, d.review, d.landing]), [
      ["cart-v2", "rewritten", "pending", "matches", "landed"],
      ["cart-fix", "rewritten", "pending", "matches", "unknown"],
    ]);
    // Wording and reasons cross only in the detail, never in the light view.
    assert.match(wire.drafts[0]!.before ?? "", /updates it when a line changes/);
    assert.match(wire.drafts[0]!.after ?? "", /or is removed/);
    assert.equal(wire.drafts[0]!.reason, "The total now changes when a line is removed.");
    const light = JSON.stringify(h.fx.parentView);
    assert.equal(light.includes("or is removed"), false, "the light view carries no draft wording");
    assert.equal(light.includes("The total now changes"), false, "the light view carries no reason");
  }

  // The drafts: each its own change, check, landing, reason and wording, the wording as prose in one flow.
  const v2 = detail.locator('.spec-draft[data-draft="cart-v2"]');
  assert.match(await seen(v2), /^cart-v2 Changed/i);
  assert.equal(await seen(v2.locator(".spec-facts")), "Matches Draft · pending Landed");
  assert.match(await seen(v2), /Why The total now changes when a line is removed\./i);
  const wording = v2.locator(".spec-words");
  assert.equal(await seen(wording), "The cart shows the total of its lines, tax included, and updates it when a line changes or is removed.", "prose, with no heading line and no id");
  assert.match(await wording.locator("ins").first().innerText(), /or is removed/);
  assert.equal(await wording.locator("del").count(), 0, "this rewrite only adds words");
  const views = v2.getByRole("group", { name: "Wording view" });
  await views.getByRole("button", { name: "Before", exact: true }).click();
  assert.equal(await seen(wording), "The cart shows the total of its lines, tax included, and updates it when a line changes.");
  assert.equal(await views.getByRole("button", { name: "Before", exact: true }).getAttribute("aria-pressed"), "true");
  await views.getByRole("button", { name: "After", exact: true }).click();
  assert.match(await seen(wording), /or is removed\.$/);
  assert.equal(await wording.locator("ins, del").count(), 0, "one version alone has no marks");
  await views.getByRole("button", { name: "Changes", exact: true }).click();
  assert.equal(await wording.locator("ins").count(), 1);
  const fix = detail.locator('.spec-draft[data-draft="cart-fix"]');
  assert.equal(await seen(fix.locator(".spec-facts")), "Matches Draft · pending No landing on record");
  assert.match(await seen(fix), /Why Tightened the update sentence for the worker's fix\./i);
  assert.match(await seen(fix.locator(".spec-words ins")), /whenever/);

  // The history: each event with its actor and recorded time, in recorded order. A reason stands once, under Why.
  const events = detail.locator(".spec-history li[data-event]");
  assert.deepEqual(await events.evaluateAll((els) => els.map((e) => e.getAttribute("data-event"))), ["read", "change", "read", "review", "change", "review"]);
  const first = events.nth(0);
  assert.match(await seen(first), /^Read · requested/);
  assert.equal(await first.locator("time").getAttribute("datetime"), isoAgo(49), "the event carries the result's recorded time");
  assert.match(await seen(first), /Chat/);
  assert.match(await seen(events.nth(2)), /Worker 1/);
  assert.match(await seen(events.nth(3)), /^Reviewed update/);
  assert.match(await seen(events.nth(5)), /Reviewed update.*Worker 1/);
  assert.match(await seen(detail.locator("[data-signed-off]")), /Compared the wording with the cart code/, "a review's own words stand with who signed it off");
  const text = await seen(detail);
  assert.doesNotMatch(text, /Fix the cart total|could not read that passage/, "no conversation text or raw tool output");
  assert.doesNotMatch(text, /##|— The cart shows its total/, "no raw heading");
  for (const once of ["The total now changes when a line is removed.", "Tightened the update sentence", "Compared the wording with the cart code"]) assert.equal(text.split(once).length, 2, `once: ${once}`);
  assert.equal(await detail.getByRole("link", { name: /Current Promise/ }).count(), 1);

  // A later code change puts an earlier review out of date and says so; the review stays, without a tick.
  const emptyDetail = await expand(row(page, "§app.cart/empty", shopTree));
  assert.match(await seen(emptyDetail), /Partial · requested/);
  const emptyReview = emptyDetail.locator('.spec-history li[data-event="review"]');
  assert.equal(await emptyReview.count(), 1, "the earlier review remains in the history");
  assert.match(await seen(emptyReview), /Reviewed update.*Worker 1/);
  assert.equal(await emptyReview.getAttribute("data-mark"), "none");
  assert.equal(await emptyDetail.locator(".spec-words del, .spec-words ins").count(), 0, "details only marks no words");

  // The history gives a review's result, and never that it asked for a decision.
  const giftDetail = await expand(row(page, "§app.cart/gift", shopTree));
  const giftReview = giftDetail.locator('.spec-history li[data-event="review"]');
  assert.match(await seen(giftReview), /^Words out of date/);
  assert.equal(await giftReview.getAttribute("data-mark"), "none");
  assert.match(await seen(giftDetail), /Why Cards should show the remaining balance at checkout\./i);

  // An added promise says it had no earlier wording. A later read of it keeps its recorded place, and hides no change.
  const discountDetail = await expand(row(page, "§app.cart/discount", shopTree));
  const discountEvents = discountDetail.locator(".spec-history li[data-event]");
  assert.deepEqual(await discountEvents.evaluateAll((els) => els.map((e) => e.getAttribute("data-event"))), ["match", "change", "review", "read"]);
  assert.match(await seen(discountEvents.last()), /^Read · requested.*Chat · cart-v2/);
  assert.match(await seen(discountDetail), /New promise\. No earlier wording\./);
  assert.match(await seen(discountDetail), /No wording change needed/);
  assert.equal(await seen(discountDetail.locator(".spec-facts")), "Matches Draft · pending", "its head says Landed; the rest is a fact of its own");

  // A removed promise keeps its old wording, struck through.
  const taxDetail = await expand(row(page, "§app.cart/tax", shopTree));
  assert.match(await seen(taxDetail.locator('.spec-history li[data-event="failed"]')), /^Failed/);
  assert.match(await seen(taxDetail), /Promise removed\./);
  assert.match(await seen(taxDetail.locator(".spec-words del")), /Tax appears on the summary/);

  // The worktree's same id has its own comparison and review; Billing's landing history could not be read, and says so.
  const wtDetail = await expand(row(page, "§app.cart/total", 'section[data-worktree="shop-cart"]'));
  assert.match(await seen(wtDetail), /recalculates it.*on every change.*No wording change needed/);
  const billingTotal = await expand(row(page, "§billing.invoice/total", 'section[data-worktree="billing"]'));
  assert.match(await seen(billingTotal.locator(".spec-facts")), /Landing history not read/);
  const billingDue = await expand(row(page, "§billing.invoice/due", 'section[data-worktree="billing"]'));
  assert.match(await seen(billingDue), /No wording change needed/);

  // Collapsing hides the detail again, and re-opening reads it from the server once more.
  const detailReads = o.specReads.filter((r) => r.detail).length;
  await total.locator(".spec-toggle").click();
  await until("the row collapsed", async () => (await total.locator(".spec-toggle").getAttribute("aria-expanded")) === "false");
  assert.equal(await total.locator(".spec-detail").isVisible(), false);
  await total.locator(".spec-toggle").click();
  await until("the row's detail came back", async () => o.specReads.filter((r) => r.detail).length > detailReads);
  assert.deepEqual(o.errors, []);
  await h.close(o);
});

test("1440px: a worker's own Spec tab holds only its own work — not its parent's and not its siblings'", async () => {
  // Worker 1: two rows from its own branch (and its own draft), no parent read, no sibling's pickup, no other draft.
  const w1 = await h.open(1440, { path: h.fx.paths.worker1 });
  await openTab(w1);
  assert.deepEqual(await w1.page.locator("#session-spec article[data-promise]").evaluateAll((els) => els.map((e) => e.getAttribute("data-promise"))), ["§app.cart/empty", "§app.cart/total"], "what needs checking first");
  assert.equal(await w1.page.locator(".spec-project").count(), 0, "one project needs no heading");
  assert.deepEqual(w1.specReads.map((r) => r.path), [h.fx.paths.worker1], "the worker's own file only");
  const w1Total = row(w1.page, "§app.cart/total");
  assert.equal(await stateOf(w1Total), "Matches");
  const w1Detail = await expand(w1Total);
  assert.doesNotMatch(await seen(w1Detail), /cart-v2|The total now changes when a line is removed\./, "no parent draft or reason");
  assert.match(await seen(w1Detail), /Tightened the update sentence for the worker's fix\./);
  const w1Actors = await w1Detail.locator(".spec-history li[data-event]").evaluateAll((els) => els.map((e) => e.textContent ?? ""));
  assert.ok(w1Actors.length > 0);
  for (const text of w1Actors) assert.doesNotMatch(text, /Chat/, "never the parent's activity");
  await h.close(w1);

  // Worker 2: only the pickup promise it read itself.
  const w2 = await h.open(1440, { path: h.fx.paths.worker2 });
  await openTab(w2);
  assert.deepEqual(await w2.page.locator("#session-spec article[data-promise]").evaluateAll((els) => els.map((e) => e.getAttribute("data-promise"))), ["§app.cart/pickup"]);
  assert.equal(await stateOf(row(w2.page, "§app.cart/pickup")), "Read");
  assert.equal(await w2.page.locator("article", { hasText: "§app.cart/total" }).count(), 0);
  await h.close(w2);

  // The worktree worker: only its worktree's history of the same id, never the shop root's drafts.
  const wt = await h.open(1440, { path: h.fx.paths.tree });
  await openTab(wt);
  assert.deepEqual(await wt.page.locator("#session-spec article[data-promise]").evaluateAll((els) => els.map((e) => e.getAttribute("data-promise"))), ["§app.cart/total"]);
  assert.deepEqual(wt.specReads.map((r) => r.path), [h.fx.paths.tree]);
  assert.equal(await stateOf(row(wt.page, "§app.cart/total")), "Matches");
  await h.close(wt);

  // The billing worker: its project's own promises and links, no Shop rows.
  const bw = await h.open(1440, { path: h.fx.paths.billing });
  await openTab(bw);
  assert.deepEqual((await bw.page.locator("#session-spec article[data-promise]").evaluateAll((els) => els.map((e) => e.getAttribute("data-promise")))).sort(), ["§billing.invoice/due", "§billing.invoice/total"]);
  assert.equal(await bw.page.locator("article", { hasText: "§app.cart" }).count(), 0);
  assert.equal(await bw.page.locator("#session-spec article").count(), 2);
  assert.deepEqual(bw.specReads.map((r) => r.path), [h.fx.paths.billing]);
  const bDetail = await expand(row(bw.page, "§billing.invoice/total"));
  assert.match(await seen(bDetail), /No further wording change needed after comparing with the invoice code\./);
  await h.close(bw);
});

test("1440px: Refresh reads the saved branch again and re-opens wording for expanded rows; the insight poll does not refetch", async () => {
  const o = await h.open(1440, { path: h.fx.paths.refresh });
  const { page } = o;
  const savedBefore = readFileSync(h.fx.paths.refresh, "utf8");
  await openTab(o);
  assert.equal(await page.locator("#session-spec article[data-promise]").count(), 1);
  assert.equal(await stateOf(page.locator("#session-spec article[data-promise]")), "Read");
  // Expanding asks for wording; the open row follows a refresh.
  const rowEl = row(page, "§app.cart/total");
  await expand(rowEl);
  assert.equal(o.specReads.filter((r) => !r.detail).length >= 1, true);
  assert.equal(o.specReads.filter((r) => r.detail).length, 1);

  assert.equal(readFileSync(h.fx.paths.refresh, "utf8"), savedBefore, "opening the tab and expanding a row wrote nothing into the saved session");

  // Nothing is re-read on the pane's 3-second insight poll (a saved record is read on opening and on Refresh).
  const readsBefore = o.specReads.filter((r) => !r.detail).length;
  await new Promise((r) => setTimeout(r, 3_600));
  assert.equal(o.specReads.filter((r) => !r.detail).length, readsBefore, "no insight-poll refetch");

  // Append a new spec read to the saved file as a later turn writes it; Refresh reads the branch again.
  appendSession(h.fx.paths.refresh, [
    call(isoAgo(3), "f2-read-empty", "spec", { op: "read", id: C.empty.id, whole: true }),
    result(isoAgo(2), "f2-read-empty", "spec", wholeAnswer(C.empty.id, C.empty.title, P(C.empty.id))),
  ]);
  await h.refresh(o);
  await until("the new row shows after Refresh", async () => (await row(page, "§app.cart/empty").count()) === 1);
  assert.equal(await seen(row(page, "§app.cart/empty").locator(".spec-toggle")), "An empty cart says so");
  // The expanded row's detail is read again for the new view.
  await until("the open row's detail refreshed", () => o.specReads.filter((r) => r.detail).length >= 2);
  assert.equal(o.specReads.filter((r) => r.detail)[0]!.detail, o.specReads.filter((r) => r.detail)[1]!.detail);

  // Only the test's append changed the file; Refresh and the open detail wrote nothing.
  assert.equal(readFileSync(h.fx.paths.refresh, "utf8").startsWith(savedBefore), true);
  assert.deepEqual(o.errors, []);
  await h.close(o);
});

test("1440px: reopening after draft cleanup keeps the known id and recorded wording, says the draft is unavailable, and never substitutes today's text", async () => {
  const o = await h.open(1440, { path: h.fx.paths.reopen });
  const { page } = o;
  await openTab(o);
  const rowEl = row(page, "§app.cart/total");
  assert.equal(await rowEl.count(), 1);
  const detail = await expand(rowEl);
  const draft = detail.locator('.spec-draft[data-draft="gone-draft"]');
  assert.equal(await draft.count(), 1);
  const text = await seen(draft);
  assert.equal(await stateOf(rowEl), "Draft unavailable");
  assert.equal(await seen(page.locator(".spec-say")), "1 promise changed, not checked yet. 1 couldn't be read.");
  assert.match(text, /Why This wording was agreed before the draft was cleaned up\./i);
  const views = draft.getByRole("group", { name: "Wording view" });
  await views.getByRole("button", { name: "Before", exact: true }).click();
  assert.equal(await seen(draft.locator(".spec-words")), "The cart shows the total of its lines, tax included, and updates it when a line changes.");
  await views.getByRole("button", { name: "After", exact: true }).click();
  assert.equal(await seen(draft.locator(".spec-words")), "The cart total was once phrased this way.", "today's proposed wording is not substituted for the lost draft");
  // The id stays linkable to the project's current promise.
  assert.equal(await detail.getByRole("link", { name: /Current Promise/ }).count(), 1);
  // The wire carries the stored wording, not today's file (the draft no longer exists on disk).
  const view = await h.api<SessionSpecView>(`/api/sessions/spec?path=${encodeURIComponent(h.fx.paths.reopen)}`);
  assert.equal(view.read, "ok");
  assert.equal(view.read === "ok" && view.groups[0]!.rows[0]!.key, h.fx.key);
  const wire = await h.api<SessionSpecDetail>(`/api/sessions/spec?path=${encodeURIComponent(h.fx.paths.reopen)}&detail=${encodeURIComponent(h.fx.key!)}`);
  assert.equal(wire.read, "ok");
  if (wire.read === "ok") {
    assert.equal(wire.drafts.length, 1);
    assert.equal(wire.drafts[0]!.draft, "gone-draft");
    assert.equal(wire.drafts[0]!.status, "unavailable");
    assert.match(wire.drafts[0]!.after ?? "", /once phrased this way/);
    assert.equal(wire.drafts[0]!.reason, "This wording was agreed before the draft was cleaned up.");
  }
  assert.equal(await rowEl.getAttribute("data-promise"), "§app.cart/total");
  assert.deepEqual(o.errors, []);
  await h.close(o);
});

test("1440px: an empty session says no promises were used yet; a session outside a project shows its promise without inventing a link", async () => {
  // Empty: no spec activity, and the drafts sitting in its shared checkout are not its work.
  const e = await h.open(1440, { path: h.fx.paths.empty });
  await openTab(e);
  assert.equal(await e.page.locator("#session-spec .empty-title").innerText(), "Spec is off in this chat.");
  assert.match(await seen(e.page.locator("#session-spec .empty-body")), /Turn it on in the mode menu to have promises written and checked\./);
  assert.equal(await e.page.locator("#session-spec article, #session-spec .spec-say, #session-spec .banner").count(), 0);
  const emptyView = await h.api<SessionSpecView>(`/api/sessions/spec?path=${encodeURIComponent(h.fx.paths.empty)}`);
  assert.deepEqual(emptyView, { read: "ok", spec: "off", needs: [], groups: [], gaps: [], warnings: [] });
  await h.close(e);

  // Outside a project: the known activity is shown, with no project and no promise link.
  const o = await h.open(1440, { path: h.fx.paths.outside });
  await openTab(o);
  const rowEl = row(o.page, "§notes/todo");
  assert.equal(await rowEl.count(), 1);
  const view = await h.api<SessionSpecView>(`/api/sessions/spec?path=${encodeURIComponent(h.fx.paths.outside)}`);
  assert.equal(view.read, "ok");
  if (view.read === "ok") {
    assert.equal(view.groups.length, 1);
    assert.equal(view.groups[0]!.project, "Outside a project");
    assert.equal(view.groups[0]!.worktree, "notes");
    assert.equal(view.groups[0]!.rows[0]!.projectId, undefined, "no project id to link");
  }
  const detail = await expand(rowEl);
  assert.equal(await detail.getByRole("link", { name: /Current Promise/ }).count(), 0);
  assert.match(await seen(detail), /Read · requested/);
  assert.match(await seen(detail), /A note is done when its checkbox is checked\./);
  await h.close(o);
});

test("1440px: a saved session file that is gone says Not read with its reason and draws no rows or zeros", async () => {
  // The route itself answers a valid session path whose file is gone with Not read and its reason.
  const missing = await h.api<SessionSpecView>(`/api/sessions/spec?path=${encodeURIComponent(h.fx.paths.worker3Missing)}`);
  assert.deepEqual(missing, { read: "not-read", why: "This session’s saved record could not be read." });

  // The open chat's Spec tab says the same after its saved file disappears and the reader refreshes.
  const o = await h.open(1440, { path: h.fx.paths.gone });
  const { page } = o;
  await openTab(o);
  assert.equal(await page.locator("#session-spec article[data-promise]").count(), 1);
  renameSync(h.fx.paths.gone, `${h.fx.paths.gone}.moved`);
  await page.locator('button[aria-label="Refresh Spec Use"]').click();
  await until("the refresh answers Not read", async () => (await spec(page).getAttribute("data-spec-session-state").catch(() => null)) === "not-read", 8_000);
  assert.equal(await spec(page).getAttribute("data-spec-session-read"), "not-read");
  assert.equal(await page.locator("#session-spec .empty-title").innerText(), "Not read.");
  assert.match(await seen(page.locator("#session-spec .empty-body")), /This session’s saved record could not be read\./);
  assert.equal(await page.locator("#session-spec article, #session-spec .spec-say, #session-spec .spec-draft").count(), 0);
  assert.equal(await page.locator('button[aria-label="Refresh Spec Use"]').count(), 1, "a host-read session can refresh again");
  assert.doesNotMatch(await seen(spec(page)), /\b0\b/, "never a zero");
  await h.close(o);
});

test("1440px: a failed read gives its reason and Try Again; the retry reads the real route again", async () => {
  const o = await h.open(1440, { path: h.fx.paths.failing });
  const { page } = o;
  let failures = 0;
  await page.route("**/api/sessions/spec?*", async (route) => {
    if (failures++ === 0) return route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "fixture failure" }) });
    return route.continue();
  });
  await h.openSpec(o);
  assert.equal(await spec(page).getAttribute("data-spec-session-state"), "error");
  const banner = page.locator("#session-spec .banner-error");
  assert.equal(await seen(banner.locator(".banner-title")), "Couldn't read the saved record.");
  assert.match(await seen(banner.locator(".banner-body")), /The server refused the read \(HTTP 500\)\./);
  assert.equal(await page.locator("#session-spec article").count(), 0);
  await banner.getByRole("button", { name: "Try Again", exact: true }).click();
  await until("the retry settled", async () => (await spec(page).getAttribute("data-spec-session-state")) === "ok");
  assert.equal(await page.locator("#session-spec .banner-error").count(), 0);
  assert.equal(await page.locator("#session-spec article[data-promise]").count(), 1);
  assert.equal(await stateOf(page.locator("#session-spec article[data-promise]")), "Read");
  await page.unroute("**/api/sessions/spec?*");
  await h.close(o);
});

test("1440px: the tab strip keeps all eight tabs, Session is the default, and Sharing stays the Session tab's last section", async () => {
  const o = await h.open(1440, { path: h.fx.paths.empty });
  const { page } = o;
  const tabs = (await page.locator("#session-pane .session-tabs [role=tab]").allInnerTexts()).map((t) => t.trim());
  assert.deepEqual(tabs, ["Session", "Timeline", "Agents", "Usage", "Time Spent", "Context", "Spec", "Gallery"]);
  assert.equal((await page.locator('[role="tab"][aria-selected="true"]').innerText()).trim(), "Session");
  await page.locator("#sharing-section").waitFor({ timeout: 15_000 });
  const last = page.locator("#session-tabpanel .session-panel-scroll > *").last();
  assert.equal(await last.getAttribute("id"), "sharing-section");
  assert.equal(await page.locator("#session-pane [role=tab]").filter({ hasText: "Spec" }).getAttribute("aria-label"), null);
  assert.deepEqual(o.errors, []);
  await h.close(o);
});

test("1440px: when title-only search matches are all there is, the search group opens expanded", async () => {
  const o = await h.open(1440, { path: h.fx.paths.matches });
  await openTab(o);
  const group = o.page.locator("#session-spec").getByRole("button", { name: "Search matches 2" });
  assert.equal(await group.count(), 1);
  assert.equal(await group.getAttribute("aria-expanded"), "true", "matches alone are never hidden behind a collapsed group");
  assert.equal(await o.page.locator("#session-spec article[data-promise]").count(), 2);
  for (const id of ["§app.cart/promo", "§app.cart/refund"]) {
    assert.equal(await stateOf(row(o.page, id)), "Match");
  }
  // A title-only match is not a read: its detail says so and has no wording.
  const detail = await expand(row(o.page, "§app.cart/promo"));
  const event = detail.locator(".spec-history li[data-event]");
  assert.equal(await event.count(), 1);
  assert.match(await seen(event), /Search match · title only/);
  assert.equal(await event.locator(".spec-prose").count(), 0, "a title-only match delivered no wording");
  assert.equal(await detail.locator(".spec-draft").count(), 0);
  await h.close(o);
});

test("1440px: a session on another device is never requested and says Not read with its reason", async () => {
  const REMOTE = "/srv/sova/sessions/remote-1.jsonl";
  const ITEMS = [
    { id: "u0", kind: "user", text: "Remote hello.", at: isoAgo(5) },
    { id: "a0", kind: "assistant-text", text: "Done.", at: isoAgo(4), model: "mock/m1" },
  ];
  const o = await h.open(1440, {
    path: REMOTE,
    hash: `#/s/${encodeURIComponent(REMOTE)}?host=office`,
    setup: async (page) => {
      const { WIRE_AREAS } = await import("../shared/wire-areas");
      const json = (body: unknown) => ({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
      await page.route((u) => u.pathname === "/api/mesh", async (route) => {
        const body = (await (await route.fetch()).json()) as { peers: unknown[] };
        body.peers = [{ id: "office", label: "Office", nodeId: "n-office", name: "office", url: "http://127.0.0.1:9", state: "up", areas: WIRE_AREAS, lastSeen: Date.now() }];
        await route.fulfill(json(body));
      });
      await page.route((u) => u.pathname === "/api/mesh/sessions", (route) => route.fulfill(json({ peers: [{ id: "office", label: "Office", state: "up", sessions: [{ path: REMOTE, id: "s3", cwd: "/srv", title: "Remote chat", createdAt: isoAgo(60), lastActiveAt: isoAgo(5), model: "mock/m1", live: null, origin: "web", archived: false, busy: false }] }] })));
      await page.routeWebSocket(/.*/, (ws) => {
        if (!/^\/peer\/office\/ws\/chat$/.test(new URL(ws.url()).pathname)) return;
        ws.send(JSON.stringify({ type: "hello", items: ITEMS, isStreaming: false, model: "mock/m1", thinking: "off", context: null }));
      });
      await page.route((u) => u.pathname.startsWith("/peer/office/"), (route) => {
        const rest = new URL(route.request().url()).pathname.slice("/peer/office".length);
        if (rest === "/api/sessions") return route.fulfill(json([{ path: REMOTE, id: "s3", cwd: "/srv", title: "Remote chat", createdAt: isoAgo(60), lastActiveAt: isoAgo(5), model: "mock/m1", live: null, origin: "web", archived: false, busy: false }]));
        if (rest === "/api/transcript") return route.fulfill(json({ items: ITEMS, context: null }));
        if (rest === "/api/insights/session") return route.fulfill(json({ outline: null, compactions: [], teams: [], workers: [], explanations: [] }));
        if (rest === "/api/session-shares") return route.fulfill(json([]));
        if (rest === "/api/usage/session") return route.fulfill(json({ sid: "s3", total: { calls: 0, usd: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, models: [], workerList: [] }));
        if (rest === "/api/sessions/git") return route.fulfill(json({ state: "none", where: { kind: "local" }, cwd: "/srv", checkedAt: Date.now() }));
        return route.fulfill(json({}));
      });
    },
  });
  await h.openSpec(o);
  assert.deepEqual(o.specReads, [], "neither the local spec route nor the peer's was asked");
  assert.equal(await spec(o.page).getAttribute("data-spec-session-read"), "not-read");
  assert.equal(await o.page.locator("#session-spec .empty-title").innerText(), "Not read.");
  assert.match(await seen(o.page.locator("#session-spec .empty-body")), /This session's files are on another device\./);
  assert.equal(await o.page.locator('button[aria-label="Refresh Spec Use"]').count(), 0, "a remote session is not read on this host");
  assert.equal(await o.page.locator("#session-spec article").count(), 0);
  await h.close(o);
});

const lookup = (id: string, suffix = "") => [
  call(isoAgo(3), id, "bash", { command: `node /private/sova-spec.mjs read '§app.cart/private'${suffix}` }),
  result(isoAgo(2), id, "bash", "private output"),
];

test("1440px: failed edits and unverified lookups stand alone without a false empty state or warning", async () => {
  const path = h.fx.paths.empty;
  const saved = readFileSync(path);
  try {
    appendSession(path, [
      call(isoAgo(5), "bad-edit", "edit", { path: ".sova/spec/drafts/cart-v2/spec/claims/app/cart.md", oldText: "private", newText: "other" }),
      result(isoAgo(4), "bad-edit", "edit", "private error", true),
    ]);
    const o = await h.open(1440, { path });
    const panel = spec(o.page);
    await openTab(o);
    assert.equal(await seen(panel.getByRole("group", { name: "Failed attempts" })), "Chat: 1 draft edit failed.");
    // Spec is off here, which the tab says; it never adds that nothing was used, nor calls a failure a gap.
    assert.equal(await panel.locator(".banner, .spec-say, article").count(), 0);
    assert.doesNotMatch(await seen(panel), /No promises used/);
    await h.close(o);

    writeFileSync(path, saved);
    appendSession(path, lookup("chat-only"));
    const before = readFileSync(path);
    const reopened = await h.open(1440, { path });
    const notes = spec(reopened.page);
    await openTab(reopened);
    assert.equal(await notes.locator(".banner, .spec-say, article").count(), 0);
    assert.doesNotMatch(await seen(notes), /No promises used/);
    const toggle = notes.getByRole("button", { name: /Unverified lookups.*Chat$/ });
    await toggle.press("Enter");
    assert.match(await seen(notes), /Chat: 1 lookup · The saved result/);
    assert.doesNotMatch(await seen(notes), /failed|private|sova-spec|retry/i);
    assert.deepEqual(readFileSync(path), before);
    await h.close(reopened);
  } finally {
    writeFileSync(path, saved);
  }
});

test("390px: one disclosure counts workers once, keeps the chat separate and stays open on Refresh alongside real gaps", async () => {
  const { parent, worker1, worker2 } = h.fx.paths;
  const originals = [parent, worker1, worker2].map(path => [path, readFileSync(path)] as const);
  try {
    appendSession(parent, lookup("chat"));
    appendSession(worker1, [...lookup("one"), ...lookup("two"), ...lookup("mixed", " | head")]);
    appendSession(worker2, lookup("three"));
    const o = await h.open(390);
    const { page } = o;
    await openTab(o);
    const panel = spec(page);
    const toggle = panel.getByRole("button", { name: /Unverified lookups/ });
    assert.equal(await toggle.getAttribute("aria-expanded"), "false");
    assert.match(await seen(toggle), /Chat and 2 workers/);
    const details = panel.locator(`[id="${await toggle.getAttribute("aria-controls")}"]`);
    assert.equal(await details.isVisible(), false);
    assert.match(await seen(panel.locator(".spec-gaps")), /Worker 5/);
    assert.doesNotMatch(await seen(panel.locator(".spec-gaps")), /failed|unverified|Worker [12]/i);
    assert.equal(await panel.getByRole("group", { name: "Failed attempts" }).isVisible(), true);
    await controlsTall(page, "lookup disclosure");
    await noSideScroll(page);
    await toggle.click();
    assert.match(await seen(details), /Worker 1: 2 lookups · The saved result/);
    assert.match(await seen(details), /Worker 1: 1 lookup · Several commands/);
    assert.match(await seen(details), /Worker 2: 1 lookup/);
    assert.doesNotMatch(await seen(panel), /private|sova-spec|retry/i);
    await noSideScroll(page);
    await h.shot(page, "phone-390-lookup-notes");
    await h.refresh(o);
    assert.equal(await toggle.getAttribute("aria-expanded"), "true");
    assert.equal(await details.isVisible(), true);
    assert.equal(o.specReads.some(r => r.detail), false);
    assert.deepEqual(o.errors, []);
    await h.close(o);
  } finally {
    for (const [path, saved] of originals) writeFileSync(path, saved);
  }
});

test("390px: the phone pane reaches Spec, fits sideways, keeps every control a full tap target and expands a row", async () => {
  const o = await h.open(390);
  const { page } = o;
  await openTab(o);
  assert.equal(await page.locator("#session-pane .session-tabs [role=tab]").count(), 8);
  // The Spec tab is scrolled into the strip's view at 390px.
  const tab = await page.locator("#session-tab-spec").boundingBox();
  const strip = await page.locator("#session-pane .session-tabs").boundingBox();
  assert.ok(tab && strip && tab.x >= strip.x - 1 && tab.x + tab.width <= strip.x + strip.width + 1, "the Spec tab is in view");
  await noSideScroll(page);
  await controlsTall(page, "the phone Spec tab, collapsed");
  assert.equal(await page.locator("section[data-project]").count(), 2);
  await h.shot(page, "phone-390-parent-collapsed");
  // Expand the first work row (the hero promise) and read its detail on the phone.
  const total = row(page, "§app.cart/total", shopTree);
  const detail = await expand(total);
  assert.match(await seen(detail.locator(".spec-history li[data-event]").first()), /Read · requested/);
  assert.equal(await detail.locator(".spec-draft").count(), 2);
  await controlsTall(page, "the phone Spec tab, expanded");
  await noSideScroll(page);
  await h.shot(page, "phone-390-parent-expanded");
  assert.deepEqual(o.errors, []);
  await h.close(o);
});
