// The session Spec tab in a real Chrome against a real Sova server (server/session-spec-tab-browser.test.helper.ts):
// real session files, a real project spec, real drafts and real session state under a throwaway server's root.
// Only the independent review exercise supplies staged job progress. GET /api/sessions/spec is the server's own
// read of those files. Covers §app.subagents-pane/spec-tab: desktop and phone, expand and wording views, refresh,
// grouping by project and worktree with independent histories, workers and gaps, review and landed facts, and the
// edge states (empty, not-read, failed request, cleaned-up draft, outside a project). Chrome or Chromium must be
// installed (as the tour tests: nothing is downloaded).
import assert from "node:assert/strict";
import { readFileSync, renameSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { Locator, Page } from "playwright-core";
import type { SessionSpecDetail, SessionSpecView, SpecReviewStatus } from "../shared/session-spec";
import {
  C, P, appendSession, call, controlsTall, isoAgo, noSideScroll, result, seen, specHarness, until, wholeAnswer, words,
} from "./session-spec-tab-browser.test.helper";

const h = specHarness();

const spec = (page: Page) => page.locator("#session-spec");
const row = (page: Page, id: string, scope = "") => page.locator(`${scope ? `${scope} ` : ""}article[data-promise="${id}"]`);
const shopTree = 'section[data-worktree="shop"]';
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
const stageText = async (article: Locator) => (await article.locator(".spec-stage").allInnerTexts()).map((t) => t.replace(/\s+/g, " ").trim().toLowerCase());

test("1440px: the real branch groups by project and worktree, lists changes before reads, and reports unreadable edges without leaking paths or conversation text", async () => {
  const o = await h.open(1440);
  const { page } = o;
  await openTab(o);

  // The route's own answer: three roots under two projects, no worker's tab cross-contamination.
  const view = h.fx.parentView as Extract<SessionSpecView, { read: "ok" }>;
  assert.equal(view.read, "ok");
  assert.deepEqual(view.groups.map((g) => [g.project, g.worktree]), [["Shop", "shop"], ["Shop", "shop-cart"], ["Billing", "billing"]]);
  assert.deepEqual(view.groups[0]!.rows.map((r) => r.id), [
    "§app.cart/total", "§app.cart/discount", "§app.cart/empty", "§app.cart/tax", "§app.cart/gift",
    "§app.cart/shipping", "§app.cart/refund", "§app.cart/warranty", "§app.cart/pickup", "§app.cart/promo",
  ]);
  assert.deepEqual([...view.gaps].sort(), ["Chat: 1 lookup result missing.", "Chat: 1 lookup result unreadable.", "Worker 5: saved record unavailable."]);
  // Nothing private crosses the wire: no paths, session ids, call ids, conversation text or raw tool errors.
  const wire = JSON.stringify(view);
  for (const leak of [h.fx.roots.shop, h.fx.roots.cartWt, h.fx.roots.billing, ".jsonl", h.fx.ids.parent, h.fx.ids.worker1, "Fix the cart total", "could not read that passage", "cut at 120 bytes", "This project has no spec here"]) {
    assert.equal(wire.includes(leak), false, `the view leaks ${JSON.stringify(leak)}`);
  }

  // Summary line: promises with draft or review activity, then whole/partial reads, search matches, and the edge outcomes
  // (unreadable, no spec, missing result) counted apart as not read — never as delivered.
  assert.equal(await seen(page.locator(".spec-summary")), "8 promises with draft or review activity · 1 read only · 1 search match · 3 not read");
  assert.equal(await page.locator("#session-spec .empty").count(), 0);

  // Grouped when there is more than one root: two projects, three worktrees with their counts.
  assert.equal(await page.locator("section[data-project]").count(), 2);
  assert.deepEqual(await page.locator("section[data-project]").evaluateAll((els) => els.map((e) => e.getAttribute("data-project"))), ["Shop", "Billing"]);
  assert.deepEqual(await page.locator("section[data-worktree]").evaluateAll((els) => els.map((e) => e.getAttribute("data-worktree"))), ["shop", "shop-cart", "billing"]);
  const shopProject = page.locator('section[data-project="Shop"]');
  const shopCaption = await seen(page.locator('section[data-project="Shop"] > .spec-group'));
  assert.ok(shopCaption.includes("2 worktrees · 11 entries"), shopCaption);
  assert.equal(await page.locator("section[data-project] > .spec-group").first().getAttribute("aria-expanded"), "true");
  assert.equal(await page.locator('section[data-worktree="shop"] > .spec-group').getAttribute("aria-expanded"), "true");

  // A gap is a warning banner naming what is missing; nothing is credited to the chat for it.
  const gapBanner = page.locator("#session-spec .banner-warn");
  assert.equal(await seen(gapBanner.locator(".banner-title")), "Some activity is missing.");
  assert.deepEqual((await gapBanner.locator(".banner-body p").allInnerTexts()).sort(), [...view.gaps].sort());
  assert.equal(await seen(spec(page).getByRole("group", { name: "Failed attempts" })), "Chat: 1 lookup failed.");

  // Work rows lead in the worktree: the five changed promises, in the wire's order, before any read-only row.
  // The collapsed search group's rows aren't in the DOM yet; the nine shown rows keep their order.
  const shopArticles = page.locator(`${shopTree} article[data-promise]`);
  assert.deepEqual(await shopArticles.evaluateAll((els) => els.map((e) => e.getAttribute("data-promise"))), [
    "§app.cart/total", "§app.cart/discount", "§app.cart/empty", "§app.cart/tax", "§app.cart/gift",
    "§app.cart/shipping", "§app.cart/refund", "§app.cart/warranty", "§app.cart/pickup",
  ]);
  // The first five are work entries (cards); the read rows follow; the one search match sits in its own collapsed group.
  for (const id of ["§app.cart/total", "§app.cart/discount", "§app.cart/empty", "§app.cart/tax", "§app.cart/gift"]) {
    assert.equal(await row(page, id, shopTree).evaluate((el) => el.classList.contains("spec-entry") && !el.classList.contains("spec-read")), true, `${id} is a work row`);
  }
  for (const id of ["§app.cart/shipping", "§app.cart/refund", "§app.cart/warranty", "§app.cart/pickup"]) {
    assert.equal(await row(page, id, shopTree).evaluate((el) => el.classList.contains("spec-read")), true, `${id} is a read row`);
  }
  const searchGroup = page.locator(`${shopTree} .spec-group`, { hasText: "Search matches 1" });
  assert.equal(await searchGroup.count(), 1);
  assert.equal(await searchGroup.getAttribute("aria-expanded"), "false", "search matches start collapsed");
  assert.equal(await row(page, "§app.cart/promo", shopTree).isVisible(), false, "a collapsed match is not shown");
  await searchGroup.click();
  await until("the search matches opened", async () => (await searchGroup.getAttribute("aria-expanded")) === "true");
  assert.equal(await row(page, "§app.cart/promo", shopTree).isVisible(), true);
  assert.equal(await seen(row(page, "§app.cart/promo", shopTree).locator(".spec-name")), "Promo codes");
  assert.equal(await words(row(page, "§app.cart/promo", shopTree).locator(".chip")), "Match");
  assert.equal(await row(page, "§app.cart/promo", shopTree).locator(".spec-toggle").getAttribute("aria-expanded"), "false");

  // Read outcomes keep their own words: a clipped passage is Partial, a failed call failed, no spec is its own answer.
  for (const [id, label] of [
    ["§app.cart/shipping", "Unreadable"], ["§app.cart/refund", "No spec"], ["§app.cart/warranty", "Missing result"], ["§app.cart/pickup", "Read"],
  ] as const) {
    assert.equal(await words(row(page, id, shopTree).locator(".spec-id .chip")), label, `${id}: ${label}`);
  }
  assert.equal(await row(page, "§app.cart/total", shopTree).locator(".spec-name").innerText(), "The cart shows its total");
  assert.equal(await row(page, "§app.cart/total", shopTree).locator(".spec-id code").innerText(), "§app.cart/total");

  // A row with two drafts names each draft and its state, and a landed draft says so.
  const totalStages = await stageText(row(page, "§app.cart/total", shopTree));
  assert.equal(totalStages.length, 2);
  assert.match(totalStages[0]!, /wording updated cart-v2 draft · checked · landed/);
  assert.match(totalStages[1]!, /wording updated cart-fix draft · checked$/);
  // A row with one draft doesn't repeat its name in the stage.
  assert.match((await stageText(row(page, "§app.cart/empty", shopTree)))[0]!, /details only draft · needs checking$/);
  assert.match((await stageText(row(page, "§app.cart/gift", shopTree)))[0]!, /wording updated draft conflict · needs checking · decision needed$/);
  assert.match((await stageText(row(page, "§app.cart/discount", shopTree)))[0]!, /new draft · checked · landed$/);
  assert.match((await stageText(row(page, "§app.cart/tax", shopTree)))[0]!, /removed draft · needs checking$/);
  // The same § id in the worktree has its own independent history.
  assert.match((await stageText(row(page, "§app.cart/total", 'section[data-worktree="shop-cart"]')))[0]!, /wording updated draft · checked$/);
  // Billing's draft is already current, and its official promise carries its review.
  assert.match((await stageText(row(page, "§billing.invoice/total", 'section[data-worktree="billing"]')))[0]!, /wording updated already current · checked$/);
  assert.match((await stageText(row(page, "§billing.invoice/due", 'section[data-worktree="billing"]')))[0]!, /review checked$/);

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

  // Each worktree row offers the other worktree's row of the same id.
  assert.equal(await page.getByRole("button", { name: "Open §app.cart/total in shop-cart", exact: true }).count(), 1);
  assert.equal(await page.locator(`${shopTree} .spec-other`).count(), 1);
  assert.equal(await page.locator('section[data-worktree="shop-cart"] .spec-other').getAttribute("aria-label"), "Open §app.cart/total in shop");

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
    assert.deepEqual(wire.drafts.map((d) => [d.draft, d.change, d.status, d.checked, d.outcome, d.landing]), [
      ["cart-v2", "rewritten", "pending", true, "updated", "landed"],
      ["cart-fix", "rewritten", "pending", true, "updated", "unknown"],
    ]);
    // Wording and reasons cross only in the detail, never in the light view.
    assert.match(wire.drafts[0]!.before ?? "", /updates it when a line changes/);
    assert.match(wire.drafts[0]!.after ?? "", /or is removed/);
    assert.equal(wire.drafts[0]!.reason, "The total now changes when a line is removed.");
    const light = JSON.stringify(h.fx.parentView);
    assert.equal(light.includes("or is removed"), false, "the light view carries no draft wording");
    assert.equal(light.includes("The total now changes"), false, "the light view carries no reason");
  }

  // The history: each event with its kind, actor, recorded time and only what was delivered.
  const events = detail.locator(".spec-history li[data-event]");
  assert.deepEqual(await events.evaluateAll((els) => els.map((e) => e.getAttribute("data-event"))), ["read", "change", "read", "intent", "review", "change", "intent", "review"]);
  const first = events.nth(0);
  assert.match(await seen(first), /^Read · requested/);
  assert.equal(await first.locator("time").getAttribute("datetime"), isoAgo(49), "the event carries the result's recorded time");
  assert.match(await seen(first), /Chat/);
  assert.match(await seen(first), /The cart shows the total of its lines/);
  assert.match(await seen(events.nth(1)), /Wording updated/);
  assert.match(await seen(events.nth(2)), /Worker 1/);
  assert.match(await seen(events.nth(3)), /Reason/);
  assert.match(await seen(events.nth(3)), /The total now changes when a line is removed\./);
  assert.match(await seen(events.nth(4)), /Reviewed update/);
  assert.match(await seen(events.nth(4)), /Compared the wording with the cart code/);
  assert.match(await seen(events.nth(5)), /Wording updated/);
  assert.match(await seen(events.nth(7)), /Reviewed update/);
  assert.doesNotMatch(await seen(detail), /Fix the cart total|could not read that passage/, "no conversation text or raw tool output");

  // The drafts: before/after wording, why separately, review and landing as separate facts.
  const v2 = detail.locator('.spec-draft[data-draft="cart-v2"]');
  assert.equal(await words(v2.locator("h4").first()), "Draft · cart-v2");
  assert.match(await seen(v2), /Wording updated · Draft · pending · Checked · Landed/);
  assert.match(await seen(v2), /Reviewed update/);
  assert.match(await seen(v2), /Why · The total now changes when a line is removed\./);
  const diff = v2.locator(".spec-diff");
  assert.equal(await diff.locator('[data-side="Before"]').count(), 1);
  assert.equal(await diff.locator('[data-side="After"]').count(), 1);
  assert.match(await seen(diff.locator('[data-side="Before"]')), /Before · when this draft began/);
  assert.match(await seen(diff.locator('[data-side="After"]')), /After · this version/);
  // This rewrite only adds words, so the added run is marked on the After side and Before carries no struck words.
  assert.equal(await diff.locator('[data-side="Before"] del').count(), 0);
  assert.match(await diff.locator('[data-side="After"] ins').first().innerText(), /or is removed/);
  // Before / After switch the visible side; Changes restores both marked.
  const views = v2.locator(".spec-views");
  await views.getByRole("button", { name: "Before", exact: true }).click();
  assert.equal(await v2.locator('[data-side="After"]').count(), 0);
  assert.equal(await v2.locator('[data-side="Before"]').count(), 1);
  assert.equal(await views.getByRole("button", { name: "Before", exact: true }).getAttribute("aria-pressed"), "true");
  await views.getByRole("button", { name: "After", exact: true }).click();
  assert.equal(await v2.locator('[data-side="Before"]').count(), 0);
  assert.equal(await v2.locator('[data-side="After"]').count(), 1);
  assert.equal(await v2.locator("del").count(), 0, "After alone has no struck-through words");
  await views.getByRole("button", { name: "Changes", exact: true }).click();
  assert.equal(await v2.locator('[data-side="Before"]').count(), 1);
  assert.equal(await v2.locator('[data-side="After"]').count(), 1);
  // A second draft of the same promise keeps its own wording and state.
  const fix = detail.locator('.spec-draft[data-draft="cart-fix"]');
  assert.match(await seen(fix), /Wording updated · Draft · pending · Checked · Landing unknown/);
  assert.match(await seen(fix), /Why · Tightened the update sentence for the worker's fix\./);
  assert.match(await seen(fix), /updates it whenever a line changes/);
  assert.equal(await detail.getByRole("link", { name: /Current Promise/ }).count(), 1);

  // A later code change puts an earlier review back to Needs checking, and the review stays in the history.
  const empty = row(page, "§app.cart/empty", shopTree);
  const emptyDetail = await expand(empty);
  assert.match(await seen(emptyDetail), /Partial · requested/);
  const emptyReview = emptyDetail.locator('.spec-history li[data-event="review"]');
  assert.equal(await emptyReview.count(), 1, "the earlier review remains in the history");
  assert.match(await seen(emptyReview), /Worker 1/);
  const emptyDraft = emptyDetail.locator('.spec-draft[data-draft="cart-fix"]');
  assert.match(await seen(emptyDraft), /Details only · Draft · pending · Needs checking · Landing unknown/);
  assert.doesNotMatch(await seen(emptyDraft), /Reviewed update/, "a stale review is not the draft's current outcome");
  // A details-only change keeps the wording: both sides read the same and nothing is struck or added.
  assert.equal(await emptyDraft.locator(".spec-diff del, .spec-diff ins").count(), 0, "details only marks no words");
  assert.match(await seen(emptyDraft.locator('.spec-diff [data-side="Before"]')), /An empty cart says it is empty/);

  // A conflicting draft and a stale-wording review each say they need a decision.
  const giftDetail = await expand(row(page, "§app.cart/gift", shopTree));
  const giftDraft = giftDetail.locator('.spec-draft[data-draft="cart-conflict"]');
  assert.match(await seen(giftDraft), /Wording updated · Draft conflict · Needs checking · Landing unknown/);
  assert.match(await seen(giftDraft), /Stale wording · decision needed/);
  assert.match(await seen(giftDraft), /Why · Cards should show the remaining balance at checkout\./);

  // An added promise shows no earlier wording, and its "No wording change needed" review reads as its own outcome.
  const discountDetail = await expand(row(page, "§app.cart/discount", shopTree));
  // A later read of the draft's wording sits in its recorded place after the change and review, and the change still leads the row.
  const discountEvents = discountDetail.locator(".spec-history li[data-event]");
  assert.deepEqual(await discountEvents.evaluateAll((els) => els.map((e) => e.getAttribute("data-event"))), ["match", "change", "review", "read"]);
  const laterRead = discountEvents.last();
  assert.match(await seen(laterRead), /^Read · requested/);
  assert.match(await seen(laterRead), /Chat · cart-v2/);
  assert.match(await seen(laterRead), /A discount code shows as its own line under the subtotal\./);
  const discountDraft = discountDetail.locator('.spec-draft[data-draft="cart-v2"]');
  assert.match(await seen(discountDraft), /New · Draft · pending · Checked · Landed/);
  assert.match(await seen(discountDraft), /No wording change needed/);
  assert.match(await seen(discountDraft.locator('.spec-diff [data-side="Before"]')), /New promise\. No earlier wording\./);

  // A removed promise keeps its old wording and says it was removed.
  const taxDetail = await expand(row(page, "§app.cart/tax", shopTree));
  const taxFailed = taxDetail.locator('.spec-history li[data-event="failed"]');
  assert.equal(await taxFailed.count(), 1);
  assert.match(await seen(taxFailed), /^Failed/);
  const taxDraft = taxDetail.locator('.spec-draft[data-draft="cart-v2"]');
  assert.match(await seen(taxDraft), /Removed · Draft · pending · Needs checking · Landing unknown/);
  assert.match(await seen(taxDraft.locator('.spec-diff [data-side="After"]')), /Promise removed\./);
  assert.match(await seen(taxDraft.locator('.spec-diff [data-side="Before"]')), /Tax appears on the summary/);
  assert.equal(await taxDraft.locator('.spec-diff [data-side="Before"] del').count(), 1, "a removed promise's old wording is struck through");

  // The worktree's same id has its own comparison and its own "No wording change needed" review.
  const wtDetail = await expand(row(page, "§app.cart/total", 'section[data-worktree="shop-cart"]'));
  assert.match(await seen(wtDetail.locator('.spec-draft[data-draft="cart-wt"]')), /Wording updated · Draft · pending · Checked · Landing unknown/);
  assert.match(await seen(wtDetail.locator('.spec-draft[data-draft="cart-wt"]')), /No wording change needed/);
  assert.match(await seen(wtDetail.locator('.spec-draft[data-draft="cart-wt"]')), /recalculates it on every change/);
  // Billing's draft comparison is already current; its official promise shows the review with no draft.
  const billingTotal = await expand(row(page, "§billing.invoice/total", 'section[data-worktree="billing"]'));
  assert.match(await seen(billingTotal.locator('.spec-draft[data-draft="invoice-v1"]')), /Wording updated · Already current · Checked · Landing history not read/);
  assert.match(await seen(billingTotal.locator('.spec-draft[data-draft="invoice-v1"]')), /No wording change needed/);
  const billingDue = await expand(row(page, "§billing.invoice/due", 'section[data-worktree="billing"]'));
  assert.match(await seen(billingDue.locator('.spec-draft[data-draft=""]')), /Review · Checked · Landing unknown|Wording unavailable|Current promise/);
  assert.equal(await words(billingDue.locator('.spec-draft[data-draft=""] h4').first()), "Current promise");
  assert.match(await seen(billingDue.locator('.spec-draft[data-draft=""]')), /No wording change needed/);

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
  assert.deepEqual(await w1.page.locator("#session-spec article[data-promise]").evaluateAll((els) => els.map((e) => e.getAttribute("data-promise"))), ["§app.cart/total", "§app.cart/empty"]);
  assert.equal(await w1.page.locator("section[data-project], section[data-worktree]").count(), 0, "one root is not grouped");
  assert.deepEqual(w1.specReads.map((r) => r.path), [h.fx.paths.worker1], "the worker's own file only");
  const w1Total = row(w1.page, "§app.cart/total");
  assert.match((await stageText(w1Total))[0]!, /wording updated draft · checked$/);
  assert.equal((await stageText(w1Total)).length, 1, "the parent's cart-v2 draft is not the worker's");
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
  assert.equal(await words(row(w2.page, "§app.cart/pickup").locator(".spec-id .chip")), "Read");
  assert.equal(await w2.page.locator("article", { hasText: "§app.cart/total" }).count(), 0);
  await h.close(w2);

  // The worktree worker: only its worktree's history of the same id, never the shop root's drafts.
  const wt = await h.open(1440, { path: h.fx.paths.tree });
  await openTab(wt);
  assert.deepEqual(await wt.page.locator("#session-spec article[data-promise]").evaluateAll((els) => els.map((e) => e.getAttribute("data-promise"))), ["§app.cart/total"]);
  assert.deepEqual(wt.specReads.map((r) => r.path), [h.fx.paths.tree]);
  assert.match((await stageText(row(wt.page, "§app.cart/total")))[0]!, /wording updated draft · checked$/);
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
  assert.equal(await words(page.locator("#session-spec article[data-promise] .spec-id .chip")), "Read");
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
  assert.equal(await seen(row(page, "§app.cart/empty").locator(".spec-name")), "An empty cart says so");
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
  assert.match(text, /Wording updated · Draft unavailable · Needs checking · Landing unknown/);
  assert.match(text, /Why · This wording was agreed before the draft was cleaned up\./);
  assert.match(await seen(draft.locator('.spec-diff [data-side="Before"]')), /The cart shows the total of its lines, tax included, and updates it when a line changes\./);
  assert.match(await seen(draft.locator('.spec-diff [data-side="After"]')), /The cart total was once phrased this way\./);
  assert.doesNotMatch(text, /updates it when a line changes or is removed/, "today's proposed wording is not substituted for the lost draft");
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
  assert.equal(await e.page.locator("#session-spec .empty-title").innerText(), "No promises used yet.");
  assert.match(await seen(e.page.locator("#session-spec .empty-body")), /Promises this session or its workers read or change will show here\./);
  assert.equal(await e.page.locator("#session-spec article, #session-spec .spec-summary, #session-spec .banner").count(), 0);
  const emptyView = await h.api<SessionSpecView>(`/api/sessions/spec?path=${encodeURIComponent(h.fx.paths.empty)}`);
  assert.equal(emptyView.read, "ok");
  const { review, ...activity } = emptyView;
  assert.deepEqual(activity, { read: "ok", groups: [], gaps: [], warnings: [] });
  assert.equal(review?.state, "idle", "an unrelated chat is neither paused nor complete");
  assert.equal(await e.page.locator(".spec-review, .run-status-spec").count(), 0);
  await h.close(e);

  // Outside a project: the known activity is shown, with no project and no promise link.
  const o = await h.open(1440, { path: h.fx.paths.outside });
  await openTab(o);
  const rowEl = row(o.page, "§notes/todo");
  assert.equal(await rowEl.count(), 1);
  assert.equal(await o.page.locator("section[data-project], section[data-worktree]").count(), 0, "one root is not grouped");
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
  assert.equal(await page.locator("#session-spec article, #session-spec .spec-summary, #session-spec .spec-draft").count(), 0);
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
  assert.equal(await words(page.locator("#session-spec article[data-promise] .spec-id .chip")), "Read");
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
  assert.equal(await seen(o.page.locator(".spec-summary")), "2 search matches");
  const group = o.page.locator("#session-spec .spec-group", { hasText: "Search matches 2" });
  assert.equal(await group.count(), 1);
  assert.equal(await group.getAttribute("aria-expanded"), "true", "matches alone are never hidden behind a collapsed group");
  assert.equal(await o.page.locator("#session-spec article[data-promise]").count(), 2);
  for (const id of ["§app.cart/promo", "§app.cart/refund"]) {
    assert.equal(await words(row(o.page, id).locator(".spec-id .chip")), "Match");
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
  assert.deepEqual(o.requests.filter((r) => r.includes("/sessions/spec/review")), [], "no local review of remote work");
  assert.equal(await spec(o.page).getAttribute("data-spec-session-read"), "not-read");
  assert.equal(await o.page.locator("#session-spec .empty-title").innerText(), "Not read.");
  assert.match(await seen(o.page.locator("#session-spec .empty-body")), /This session's files are on another device\./);
  assert.equal(await o.page.locator('button[aria-label="Refresh Spec Use"]').count(), 0, "a remote session is not read on this host");
  assert.equal(await o.page.locator("#session-spec article").count(), 0);
  await h.close(o);
});

// Supply job transitions without paying for a model call. Keep the real transcript (no Spec
// activity) deliberately different from the session's required checks. Even when the
// reviewer verdicts pass, the writer can still owe a note.
test("390px: Spec beside Inputs counts only required changes, keeps evidence and retries only on request", async () => {
  const path = h.fx.paths.empty;
  const old = new Date(Date.now() - 600_000);
  utimesSync(path, old, old); // a chat, not the read-only view of a recently written file
  const posts: unknown[] = [];
  const advisory: SpecReviewStatus["advisory"] = { total: 2, passed: 1, rows: [
    { id: "§cart/discount", title: "Rounding a discount", state: "blocked", reason: "The discount now rounds up." },
    { id: "§cart/returns", state: "passed", reason: "The return period is unchanged.", reused: true },
  ] };
  let review: SpecReviewStatus = {
    state: "reviewing", total: 3, passed: 1, added: 1, edited: 1, removed: 1, batches: { done: 1, total: 2 },
    projectId: "shop", advisory, proposals: ["§cart/promo"],
    rows: [
      { id: "§cart/tax", state: "passed", change: "edited", reason: "The rate is applied before rounding.", reasons: ["Tax rule edited"], depth: "full", reused: false,
        reviewer: "Pi · Sol", reviewedAt: isoAgo(2), writerActor: "Worker", writer: "Pi · glm-5.3", writerAt: isoAgo(4), evidence: ["cart.ts:31"],
        note: "current", verification: [{ text: "Checked two rates.", at: isoAgo(3), current: true }] },
      { id: `§cart/${"long".repeat(20)}`, state: "reviewing", change: "new", reason: "Checking line items." },
      { id: "§cart/total", state: "pending", change: "removed", reason: "Not checked yet." },
    ],
  };
  const o = await h.open(390, { path, setup: async (page) => {
    await page.route((u) => u.pathname === "/api/sessions/spec/review", async (route) => {
      const req = route.request();
      if (req.method() === "POST") {
        posts.push(req.postDataJSON());
        review = { ...review, state: "capturing", rows: [], total: 0, passed: 0, incomplete: true, reason: undefined, issues: undefined };
      }
      const summary = new URL(req.url()).searchParams.has("summary");
      await route.fulfill({ json: summary ? { ...review, rows: [], advisory: undefined } : review });
    });
    await page.route((u) => u.pathname === "/api/sessions/spec" && !u.searchParams.has("detail"), async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, json: { ...await response.json(), review } });
    });
  } });
  const { page } = o;
  try {
    await page.getByRole("button", { name: "Close session detail" }).click();
    const trigger = page.locator(".run-status-spec");
    const inputs = page.locator("button.run-status-inputs");
    await inputs.waitFor();
    await trigger.waitFor();
    const [a, b] = await Promise.all([trigger.boundingBox(), inputs.boundingBox()]);
    assert.ok(a && b && a.x >= 0 && a.x + a.width <= b.x + 1 && b.x + b.width <= 391, "Spec fits beside Inputs");
    assert.match(await trigger.getAttribute("aria-label") ?? await words(trigger), /1\/3 reviewed.*1 new.*1 edited.*1 removed/);
    await h.shot(page, "review-composer");
    await trigger.click();
    const panel = page.locator(".spec-review");
    await panel.waitFor();
    assert.equal(await page.locator("#session-tab-spec").getAttribute("aria-selected"), "true");
    const required = panel.getByRole("status");
    const extra = panel.getByRole("region", { name: "Additional checks" });
    assert.equal(await seen(required), "1/3 reviewed");
    assert.match(await seen(panel), /1 new.*1 edited.*1 removed.*1 fresh.*1\/2 batches/);
    assert.match(await seen(extra), /1\/2 passed/);
    assert.match(await extra.getByRole("link", { name: "Open Project Spec" }).getAttribute("href") ?? "", /\/shop\/spec$/);
    await extra.locator("summary").filter({ hasText: "Rounding a discount" }).click();
    assert.match(await seen(extra), /The discount now rounds up/);
    assert.match(await extra.getByRole("link", { name: "Open Promise" }).getAttribute("href") ?? "", /\/shop\/spec\/%C2%A7cart%2Fdiscount$/);
    await panel.locator("summary").filter({ hasText: "Proposals" }).click();
    assert.match(await seen(panel), /§cart\/promo/);
    await panel.locator("summary").filter({ hasText: "§cart/tax" }).click();
    const tax = panel.locator('[data-review-promise="§cart/tax"]');
    for (const fact of ["cart.ts:31", "Tax rule edited", "Full comparison", "Pi · Sol", "Worker", "Pi · glm-5.3", "Checked two rates."]) assert.ok((await seen(tax)).includes(fact), fact);
    assert.deepEqual(await tax.locator("time").evaluateAll((times) => times.map((t) => t.getAttribute("datetime"))), [isoAgo(4), isoAgo(2), isoAgo(3)], "writer, reviewer and note have distinct times");
    await controlsTall(page, "review");
    await noSideScroll(page);
    await h.shot(page, "review-progress");
    review = { ...review, state: "blocked", passed: 3, reason: "Verification note missing.", issues: ["Confirm the updated tax rule."],
      batches: { done: 2, total: 2 }, canStart: true,
      rows: review.rows.map((r) => ({ ...r, state: "passed", note: r.change === "edited" ? "missing" : undefined,
        verification: r.verification?.map(note => ({ ...note, current: false })) })) };
    await h.refresh(o);
    const retry = panel.getByRole("button", { name: "Retry Review" });
    await retry.waitFor();
    const blocked = await seen(panel);
    assert.match(blocked, /note missing/i);
    assert.match(await seen(tax), /Earlier note/);
    assert.doesNotMatch(await seen(tax), /Writer verified/i);
    assert.match(blocked, /Confirm the updated tax rule/);
    assert.equal(await seen(required), "3/3 reviewed · Paused");
    assert.deepEqual(posts, [], "opening, expanding and refreshing never start a job");
    await page.setViewportSize({ width: 320, height: 740 });
    assert.equal(await page.evaluate(() => innerWidth), 320);
    await noSideScroll(page);
    await h.shot(page, "review-missing-note");
    await retry.click();
    await until("retry accepted", async () => (await seen(required)) === "Finding changes");
    assert.deepEqual(posts, [{ path, action: "retry" }]);
    review = { state: "blocked", total: 1, passed: 1, rows: [], incomplete: true, reason: "Some files are unreadable." };
    await h.refresh(o);
    assert.match(await seen(panel), /unreadable/);
    assert.equal(await seen(required), "Coverage unknown");
    assert.doesNotMatch(await seen(panel), /1\/1/);
    await until("unknown coverage beside Inputs", async () => (await words(trigger)).includes("Coverage unknown"));
    await h.shot(page, "review-unknown");
    review = { state: "ready", total: 1, passed: 1, advisory, rows: [{ id: "§cart/tax", state: "passed", reason: "Applied before rounding.", reused: true, depth: "focused" }] };
    await h.refresh(o);
    assert.match(await seen(panel), /carried over/i);
    assert.equal(await seen(required), "Done", "an additional finding doesn't block required review");
    assert.doesNotMatch(await seen(panel), /\blanded\b/i);
    await until("completed beside Inputs", async () => (await words(trigger)).includes("Spec done"));
    review = { state: "idle", canStart: true, total: 0, passed: 0, rows: [] };
    await h.refresh(o);
    const start = panel.getByRole("button", { name: "Start Review" });
    await start.waitFor();
    assert.equal(posts.length, 1, "no automatic start at idle");
    await start.click();
    await until("start requested", () => posts.length === 2);
    assert.deepEqual(posts[1], { path, action: "start" });
    assert.deepEqual(o.errors, []);
  } finally { await h.close(o); }
});

test("Profiles: independent Spec reviewer, invalid fallback holds Save, a valid one saves without changing the writer", async () => {
  const file = join(h.s.agentDir, "subagent-profiles.json");
  const primary = { backend: "claude-code", model: "claude-opus-5-5", effort: "high" };
  const route = { primary, fallback: null };
  const delegate = { planning: route, investigation: route, routine: route, complex: route };
  writeFileSync(file, JSON.stringify({ version: 1, profiles: [{ id: "shop", name: "Shop", delegate, teams: null, members: null, specWriter: null }] }));
  const o = await h.open(390);
  const { page } = o;
  try {
    await page.goto(`${h.s.base}/#/settings/profiles`);
    assert.equal(await page.evaluate(() => innerWidth), 390);
    await page.locator(".profiles-pick").filter({ hasText: "Shop" }).first().click();
    const role = page.locator('[id$="-row-spec-reviewer"]');
    await role.getByRole("button", { name: "Spec reviewer" }).click();
    assert.match(await seen(role), /separate session/);
    const toggle = role.getByRole("checkbox");
    assert.equal(await toggle.isChecked(), false);
    await role.locator("label.toggle").click();
    await role.getByRole("button", { name: "Add Fallback" }).click();
    const save = page.getByRole("button", { name: "Save Changes" });
    const fallback = role.getByRole("group", { name: "Fallback" });
    const effort = fallback.getByRole("combobox", { name: "Effort" });
    await fallback.getByRole("combobox", { name: "Model" }).selectOption(primary.model);
    await effort.selectOption(primary.effort);
    assert.equal(await save.isDisabled(), true, "a duplicate isn't a fallback");
    await effort.selectOption("medium");
    await role.scrollIntoViewIfNeeded();
    await h.shot(page, "review-settings");
    assert.equal(await role.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), true);
    await save.click();
    await page.locator("#settings-foot-status").getByText(/Saved Profiles/).waitFor();
    await page.setViewportSize({ width: 1440, height: 960 });
    assert.equal(await page.evaluate(() => innerWidth), 1440);
    await page.emulateMedia({ colorScheme: "light" });
    await role.scrollIntoViewIfNeeded();
    await h.shot(page, "review-settings-wide");
    const [saved] = JSON.parse(readFileSync(file, "utf8")).profiles;
    assert.equal(saved.specWriter, null);
    assert.deepEqual(saved.specReviewer, { primary, fallback: { ...primary, effort: "medium" } });
    assert.deepEqual(o.errors, []);
  } finally { await h.close(o); }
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
    assert.equal(await panel.locator(".empty, .banner, .spec-summary, article").count(), 0);
    await h.close(o);

    writeFileSync(path, saved);
    appendSession(path, lookup("chat-only"));
    const before = readFileSync(path);
    const reopened = await h.open(1440, { path });
    const notes = spec(reopened.page);
    await openTab(reopened);
    assert.equal(await notes.locator(".empty, .banner, .spec-summary, article").count(), 0);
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
    assert.match(await seen(panel.locator(".banner-warn")), /Worker 5/);
    assert.doesNotMatch(await seen(panel.locator(".banner-warn")), /failed|unverified|Worker [12]/i);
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
