// A project's Spec tab in a real Chrome, at 1280px and 390px: the app's own build served from a scratch origin, every
// request answered by the test (project-spec-ui.test.helper.ts; no server, no network). What is driven is what a
// person does: opening the tab, changing the period, opening a promise and coming back, on a phone and by keyboard.
// What is asserted is what they must see, and how often the page reads: once per period, never while idle.
// Chrome or Chromium must be installed (as the tour tests: nothing is downloaded).
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Locator, Page } from "playwright-core";
import { EMPTY, PID, PROMISES, RECEIPT, TOTAL, controlsTall, specView, largeSpecView, emptyUseView, failureView, frequencyView, notReadUseView, daysOf, hashOf, headGap, idle, noSideScroll, open, readsOf, seen, shot, until, useBrowser, words } from "./project-spec-ui.test.helper";

useBrowser();

const TAB = `#/projects/${PID}/spec`;
const promiseHash = (id: string) => `${TAB}/${encodeURIComponent(id)}`;
const folds = ["Measures in the period", "All promises", "Unlinked decisions", "Local activity by session"] as const;
const fold = (page: Page, name: string) => page.locator("#project-tabpanel h3").getByRole("button", { name, exact: true });
/** The first read is drawn when the disclosure becomes available, not when its list is drawn. */
async function drawn(page: Page) {
  await fold(page, "All promises").waitFor({ timeout: 20_000 });
  assert.equal(await page.locator('#project-tabpanel .placeholder[aria-label="Reading this project\'s spec"]').count(), 0, "the tab's placeholder is gone once the read has drawn");
}

for (const width of [1280, 390]) {
  test(`${width}px: a first visit shows the compact overview and reads the spec once`, async () => {
    const o = await open(width, TAB);
    const { page } = o;
    await drawn(page);
    assert.equal(await page.getByRole("tab", { name: "Spec", exact: true }).getAttribute("aria-selected"), "true");
    assert.equal(await page.locator('#project-tabpanel h3 button[aria-expanded]').count(), folds.length);
    for (const [i, name] of folds.entries()) {
      const heading = fold(page, name);
      assert.equal(await heading.getAttribute("aria-expanded"), "false", name);
      assert.match(await seen(heading), [/4 measures/, /3 promises/, /1 decision/, /2 editing · 3 tool calls · 1 command attempt · 1 draft attempt/][i]!, `${name} tells what it holds`);
      assert.equal(await heading.evaluate((el) => !!document.getElementById(el.getAttribute("aria-controls") ?? "")), true, `${name} controls its own panel`);
    }
    // Count DOM nodes, not visible roles: hiding mounted lists with CSS doesn't keep the overview small.
    assert.equal(await page.locator("#project-tabpanel :is(.spec-find, .spec-items, .spec-page-table, [data-measure])").count(), 0, "no folded lists or their controls are mounted");
    // Snapshot counts and period events are two sections; each count shows its figure, what it is out of and its definition.
    const now = page.locator('section[aria-labelledby="spec-now"]');
    const period = page.locator('section[aria-labelledby="spec-period"]');
    assert.match(await seen(now.locator(".spec-count").nth(1)), /^Checked 1 of 3 current promises Promises whose check still matches the record and its words\.$/);
    assert.match(await seen(period.locator(".spec-count").first()), /^Decisions 2 of 2 decisions on current promises /);
    assert.match(await seen(period), /an event exactly at the start counts, one exactly at the end doesn't/);
    // A heading sits on what it heads, never a block stretched tall (it once stood 16rem high).
    const g = await headGap(page, "spec-now");
    assert.ok(g.gap <= 24 && g.block <= g.text + 12, `Now's heading fits its text and sits above its counts: ${JSON.stringify(g)}`);
    await until("rule updates requested with Measures still closed", () => readsOf(o, "updates").length === 1);
    assert.equal(readsOf(o, "spec").length, 1, "the view is read once");
    assert.equal(readsOf(o, "updates").length, 1, "rule updates are read once");
    assert.equal(readsOf(o, "promise").length, 0);
    assert.equal(await hashOf(page), TAB);
    assert.equal(daysOf(readsOf(o, "spec")[0]!.query), 30, "the default period is 30 UTC days");
    assert.deepEqual(o.errors, [], "no uncaught error");
    await noSideScroll(page);
    await shot(page, `${width}-overview`);
    await o.ctx.close();
  });

  test(`${width}px: a host on older code still leaves the placeholder and says what it doesn't report`, async () => {
    // An answer with no measures and no unlinked part, and no rule-updates route: what an older host sends.
    const o = await open(width, TAB, {
      view: (since, until) => ({ state: "ok", revisionRead: null, interval: { since, until, bounds: "[)" }, snapshot: [], events: [], promises: PROMISES.map(({ text, ...p }) => p), decisions: [], tests: [], checks: { read: "ok", problems: [] }, activity: { read: "not-read", why: "Local sessions aren't read on this host." } }),
      updates: null,
    });
    const { page } = o;
    await drawn(page);
    const banner = page.locator("#project-tabpanel").getByText(/^This host doesn't report /);
    assert.match(await words(banner.first()), /^This host doesn't report unlinked decisions and the period's measures\.$/);
    await fold(page, "Measures in the period").click();
    await fold(page, "Local activity by session").click();
    assert.equal(await page.locator("#project-tabpanel").getByText("This host doesn't report these measures.", { exact: true }).isVisible(), true);
    assert.match(await seen(page.locator('section[aria-labelledby="spec-sessions"]')), /Local activity wasn't read\. Local sessions aren't read on this host\./);
    await fold(page, "All promises").click();
    await page.getByLabel("Find a promise", { exact: true }).fill("cart/empty");
    assert.match(await seen(page.locator(".spec-find")), /words aren't available to search/);
    assert.deepEqual(await page.locator(".spec-row-title").allTextContents(), [EMPTY.title]);
    await idle(600);
    assert.equal(readsOf(o, "spec").length, 1);
    assert.equal(readsOf(o, "updates").length, 0, "rule updates aren't asked of a host that reports no measures");
    assert.deepEqual(o.errors, []);
    await noSideScroll(page);
    await shot(page, `${width}-older-host`);
    await o.ctx.close();
  });

  test(`${width}px: a host that says nothing of its checks: every row reads Not read, and none is given a check or a test state`, async () => {
    // The missing-checks fixture: the whole view as the route answers it, without `checks`.
    const o = await open(width, TAB, {
      view: (since, until) => {
        const { checks: _checks, ...rest } = specView(since, until);
        return rest;
      },
    });
    const { page } = o;
    await drawn(page);
    const panel = page.locator("#project-tabpanel");
    // Said once, with why; and named among what the host doesn't report.
    assert.match(await seen(panel), /This host doesn't report how its checks were read\./);
    assert.match(await seen(panel), /Checks and named tests weren't read, so no promise shows a check or a test state\. This host doesn't report them\./);
    // Every promise's row: "Not read" where its check and its tests would be, and no mark of either.
    await fold(page, "All promises").click();
    const rows = page.locator('section[aria-labelledby="spec-rows"]');
    assert.equal(await rows.locator("tbody tr").count(), PROMISES.length);
    assert.deepEqual(await rows.locator('td[data-label="Check"]').allInnerTexts(), PROMISES.map(() => "Not read"));
    assert.deepEqual(await rows.locator('td[data-label="Named tests"]').allInnerTexts(), PROMISES.map(() => "Not read"));
    assert.equal(await rows.locator(".chip").count(), 0, "no check or test mark on a row");
    assert.doesNotMatch(await seen(rows), /no test linked|no check kept|unchecked|\bchecked\b|passing|no result|code (changed|unchanged|comparison)|promise changed/i);
    // The promise whose test state would have read "No test linked": its page says Not read in each place, never that.
    await page.locator(`a.spec-row-title[href="${promiseHash(EMPTY.id)}"]`).click();
    await page.locator(".spec-text").waitFor();
    const facts = await seen(page.locator(".spec-page-facts").first());
    assert.match(facts, /Check Not read\. Code Not read\./);
    assert.match(facts, /Named tests Not read\.$/);
    assert.equal(await page.locator(".spec-marks").count(), 0, "no mark under the title");
    assert.match(await seen(page.locator('section[aria-labelledby="spec-promise-tests"]')), /^Named tests Named tests and their results weren't read\.$/);
    // Its page says why, once; and its dated changes are silent on the check rather than dating or denying one.
    assert.match(await seen(page.locator('section[aria-labelledby="spec-promise-title"]')), /Checks and named tests weren't read, so no promise shows a check or a test state\. This host doesn't report them\./);
    const changes = await seen(page.locator('section[aria-labelledby="spec-promise-changes"]'));
    assert.match(changes, /Its records date no agreement and no decision\. Its check wasn't read, so no check is dated here\.$/);
    assert.doesNotMatch(await seen(panel), /no test (is named|linked)|no check (is )?kept|\b(un)?checked\b|the code (changed|is unchanged|comparison)|promise changed since/i);
    assert.deepEqual(o.errors, []);
    await noSideScroll(page);
    await shot(page, `${width}-missing-checks`);
    await o.ctx.close();
  });

  test(`${width}px: each period change reads once more, for that period, and nothing is read while idle`, async () => {
    const o = await open(width, TAB);
    const { page } = o;
    await drawn(page);
    await until("rule updates read", () => readsOf(o, "updates").length === 1);
    // The control is named by its label alone: "Period", never the label with the picked option.
    const select = page.getByRole("combobox", { name: "Period", exact: true });
    await select.waitFor({ timeout: 3_000 });
    assert.equal(await page.locator("#project-tabpanel").getByRole("combobox").count(), 1, "the one select on the tab");
    assert.equal(await select.evaluate((el) => (el as HTMLSelectElement).labels?.[0]?.textContent?.trim()), "Period");
    for (const name of folds.filter((name) => name !== "All promises")) await fold(page, name).click();
    let n = 1;
    for (const days of [7, 30, 90]) {
      await fold(page, "All promises").click();
      assert.equal(await page.locator(".spec-row-title").count(), PROMISES.length);
      await select.selectOption({ label: `Last ${days} days` });
      n++;
      await until(`the read for ${days} days`, () => readsOf(o, "spec").length === n);
      assert.equal(daysOf(readsOf(o, "spec")[n - 1]!.query), days);
      // Rule updates follow the period the view answered; a new period starts with all folds closed.
      await until(`rule updates for ${days} days`, () => readsOf(o, "updates").length === n);
      assert.equal(daysOf(readsOf(o, "updates")[n - 1]!.query), days);
      await until("the reading line gone", async () => (await page.locator('section[aria-labelledby="spec-period"][aria-busy="true"]').count()) === 0);
      for (const name of folds) assert.equal(await fold(page, name).getAttribute("aria-expanded"), "false", name);
      assert.equal(await page.locator(".spec-row-title").count(), 0);
      await idle(700);
      assert.equal(readsOf(o, "spec").length, n, `no read while idle after ${days} days`);
      assert.equal(readsOf(o, "updates").length, n);
    }
    // The end of each period is the day after today (UTC), not included; its start is `days` before that.
    const last = readsOf(o, "spec")[n - 1]!.query;
    assert.match(last.get("since")!, /^\d{4}-\d{2}-\d{2}$/);
    assert.match(last.get("until")!, /^\d{4}-\d{2}-\d{2}$/);
    assert.deepEqual(o.errors, []);
    await o.ctx.close();
  });

  test(`${width}px: several choices can stand; gaps in attribution and code comparison stay visible`, async () => {
    const o = await open(width, promiseHash(TOTAL.id), {
      view: (since, until) => {
        const v = specView(since, until);
        const first = { id: "dc1", promise: TOTAL.id, statement: "Round each total.", ask: "What should we round?", basis: "stated", by: "Mira", reason: "Match the bank.", recordedBy: "writer", at: v.decisions[0]!.at, inPeriod: true };
        const next = { id: "dc2", promise: TOTAL.id, statement: "Show cents.", basis: "delegated", recordedBy: "agent", at: v.decisions[1]!.at, inPeriod: true };
        // All three of its models are Fireworks', whose refs are paths: each place reads the name.
        const ref = (id: string) => `fireworks/accounts/fireworks/models/${id}`;
        const named = { id: "dc3", promise: TOTAL.id, statement: "Hide the currency.", basis: "delegated", decidedByModel: ref("glm-5p3-flash-us"), recommendation: "Hide it", recommendedBy: ref("glm-5p3-fast"), recordedBy: "agent", recordedByModel: ref("glm-5p3"), at: v.decisions[1]!.at, inPeriod: true };
        return { ...v, promises: [{ ...TOTAL, codeMoved: "unknown" }], decisions: [first, next, named] };
      },
    });
    const { page } = o;
    await page.locator(".spec-text").waitFor({ timeout: 20_000 });
    assert.match(await seen(page.locator(".spec-page-facts").first()), /Check Checked.*Code The code comparison is unavailable/);
    const decisions = page.locator('section[aria-labelledby="spec-promise-decisions"] .spec-item');
    assert.match(await seen(decisions.first()), /Round each total\. Status Current Asked What should we round\? Basis Stated Decided by Mira Why chosen Match the bank\. Reason from Not recorded Recommendation Not recorded Recorded by writer/);
    assert.match(await seen(decisions.filter({ hasText: "Show cents." })), /Status Current.*Decided by Agent, model not recorded Why chosen Not recorded.*Recorded by agent Recorder model Not recorded/);
    const named = await seen(decisions.filter({ hasText: "Hide the currency." }));
    assert.match(named, /Decided by GLM 5\.3 Flash \(US\) Why chosen.*Recommended by GLM 5\.3 Fast Why recommended.*Recorder model GLM 5\.3 When/);
    assert.doesNotMatch(named, /accounts\//);
    await noSideScroll(page);
    assert.deepEqual(o.errors, []);
    await o.ctx.close();
  });

  test(`${width}px: a count lists the rows it counted, and a row opens its promise with its decisions, tests and activity`, async () => {
    const o = await open(width, TAB);
    const { page } = o;
    await drawn(page);
    // "With tests" counted two promises: pressing it lists exactly those two, and says so.
    const withTests = page.locator('section[aria-labelledby="spec-now"] button.spec-count', { hasText: "With tests" });
    await withTests.click();
    assert.equal(await withTests.getAttribute("aria-pressed"), "true");
    assert.deepEqual(await page.locator(".spec-row-title").allTextContents(), [TOTAL.title, RECEIPT.title]);
    assert.equal(await fold(page, "With tests").getAttribute("aria-expanded"), "true");
    // The period's decisions are decisions, each with its promise; the unlinked one is never among them.
    const rows = page.locator('section[aria-labelledby="spec-rows"]');
    /** One of the period's counts, pressed: it alone is pressed, and the rows' heading is its label, figure and definition. */
    const openPeriodCount = async (label: string, figure: string) => {
      const tile = page.locator('section[aria-labelledby="spec-period"] button.spec-count', { hasText: new RegExp(`^${label}`) });
      await tile.click();
      assert.equal(await tile.getAttribute("aria-pressed"), "true", label);
      assert.equal(await page.locator('#project-tabpanel button.spec-count[aria-pressed="true"]').count(), 1, `${label}: the only count pressed`);
      const disclosure = rows.getByRole("heading", { level: 3 }).getByRole("button", { name: label, exact: true });
      assert.equal(await disclosure.getAttribute("aria-expanded"), "true");
      assert.match(await seen(rows), new RegExp(figure), `${label}: its figure over its rows`);
      assert.equal(await rows.locator(".spec-row-title").count(), 0, `${label}: its own rows, not the promises`);
    };
    // Each of the period's four counts lists its own rows, from its own list, and nothing of another's.
    await openPeriodCount("Decisions", "2 of 2 decisions on current promises\\.");
    assert.deepEqual(await rows.locator(".spec-item .spec-statement").allTextContents(), ["Totals include tax.", "Totals include tax and shipping."]);
    assert.equal(await rows.locator(".spec-item").count(), 2);
    assert.doesNotMatch(await seen(rows), /Ship the beta on Friday/);
    // A decision on a promise names it, linked.
    assert.equal(await rows.locator(`.spec-item a.spec-page-link[href="${promiseHash(TOTAL.id)}"]`).count(), 2);

    await openPeriodCount("Unlinked decisions", "1 of 3 local decisions in the period\\.");
    assert.deepEqual(await rows.locator(".spec-item .spec-statement").allTextContents(), ["Ship the beta on Friday."]);
    assert.match(await seen(rows.locator(".spec-item")), /^Ship the beta on Friday\. It names no promise\. Basis Stated .*Recommendation Wait until Monday\./);
    assert.equal(await rows.locator(".spec-item a").count(), 0, "an unlinked decision links to no promise");

    await openPeriodCount("Test results", "2 of 2 shared results\\.");
    assert.equal(await rows.locator("table.spec-page-table tbody tr").count(), 2);
    assert.match(await seen(rows.locator("table.spec-page-table tbody tr").nth(0)), /src\/cart\/total\.test\.ts › the total includes tax.*passed.*3f9c1a7b2/i);
    assert.match(await seen(rows.locator("table.spec-page-table tbody tr").nth(1)), /src\/cart\/total\.test\.ts › the total includes tax.*failed.*a1b2c3d4e/i);
    assert.equal(await rows.locator(`table.spec-page-table a.spec-page-link[href="${promiseHash(TOTAL.id)}"]`).count(), 2);
    assert.equal(await rows.locator(".spec-item").count(), 0);

    await openPeriodCount("First mapped edits", "4 of 4 session and promise pairs\\.");
    assert.deepEqual(await rows.locator("tr[data-row]").evaluateAll((els) => els.map((e) => e.getAttribute("data-row"))), ["r1", "r2", "r3", "r4"]);
    // Pressed again, a count closes: every promise is listed once more.
    await page.locator('section[aria-labelledby="spec-period"] button.spec-count', { hasText: /^First mapped edits/ }).click();
    assert.equal(await page.locator('#project-tabpanel button.spec-count[aria-pressed="true"]').count(), 0);
    assert.equal(await page.locator(".spec-row-title").count(), PROMISES.length);
    await page.locator('section[aria-labelledby="spec-period"] button.spec-count', { hasText: /^Decisions/ }).click();
    await page.getByRole("button", { name: "Show All Promises" }).click();
    assert.equal(await page.locator(".spec-row-title").count(), PROMISES.length);

    const find = rows.getByLabel("Find a promise", { exact: true });
    assert.match(await seen(rows), /Code unchanged.*Promise changed · Code changed/);
    for (const [query, title, source] of [
      ["a line changes", TOTAL.title, "promise text"], ["receipt.test.ts", RECEIPT.title, "named test"],
      ["beta on Friday", null, "No match here"], ["Match the invoice", TOTAL.title, "replaced decision · recommendation"],
      ["Exclude shipping", TOTAL.title, "current decision · recommendation"], ["BUYER pays", TOTAL.title, "current decision · choice reason"],
    ] as const) {
      await find.fill(query);
      assert.deepEqual(await rows.locator(".spec-row-title").allTextContents(), title ? [title] : [], query);
      assert.ok((await seen(rows)).includes(source), `${query}: ${source}`);
    }
    assert.equal(readsOf(o, "promise").length, 0, "Find never opens promises to search them");
    await noSideScroll(page);
    const link = rows.getByRole("link", { name: TOTAL.title, exact: true });
    if (width === 390) await link.tap();
    else await link.press("Enter");
    const title = page.locator("#spec-promise-title");
    await title.waitFor();
    assert.equal(await hashOf(page), promiseHash(TOTAL.id));
    assert.equal(await words(title), TOTAL.title);
    await until("the promise's words", async () => (await page.locator(".spec-text").count()) === 1);
    assert.match(await words(page.locator(".spec-text")), /The cart shows the total of its lines, tax included/);
    // Its decisions oldest first, the later one saying what it replaces and the earlier one what replaced it.
    const decisions = page.locator('section[aria-labelledby="spec-promise-decisions"] .spec-item');
    assert.equal(await decisions.count(), 2);
    assert.match(await seen(page.locator(".spec-page-facts").first()), /Check Checked.*Code The code is unchanged since the check\./);
    assert.match(await seen(page.locator(".spec-page-facts").first()), /Agreed By user,.*older than the text/, "an open difference's agreed stamp reads older than the text");
    const prior = await seen(decisions.first());
    assert.match(prior, /^Totals include tax\. Status Replaced.*Decided by user Why chosen Not recorded/);
    assert.match(prior, /Recommended by Not recorded Why recommended Match the invoice\..*Recorded by assistant.*Replaced by Totals include tax and shipping\./);
    const current = await seen(decisions.last());
    assert.match(current, /^Totals include tax and shipping\. Status Current Asked Should shipping be part of the total\? Choice Yes, include shipping/);
    assert.match(current, /Delegated to a model Decided by model-b Why chosen Shipping is part of what a buyer pays\. Reason from model-b/);
    assert.match(current, /Recommendation Exclude shipping Recommended by model-a Why recommended Rates depend on the destination\./);
    assert.match(current, /Recorded by agent Recorder model model-c.*Replaces Totals include tax\./);
    assert.match(current, /model-c[a-z]{80}/);
    // Its named test with every shared result at its own revision, and the local observation apart from them.
    const tests = page.locator('section[aria-labelledby="spec-promise-tests"]');
    assert.match(await seen(tests), /src\/cart\/total\.test\.ts › the total includes tax/);
    assert.equal(await tests.locator("table.spec-page-table tbody tr").count(), 2, "both shared results are listed");
    assert.match(await seen(tests.locator("table.spec-page-table tbody tr").nth(0)), /passed.*3f9c1a7b2/i);
    assert.match(await seen(tests.locator("table.spec-page-table tbody tr").nth(1)), /failed.*a1b2c3d4e/i);
    assert.match(await seen(tests), /Local observations Seen on this computer only\..*Observed passing, locally/i);
    // Its local activity: the chat's row and the worker's, each its own; never another promise's.
    const activity = page.locator('section[aria-labelledby="spec-promise-activity"]');
    assert.deepEqual(await activity.locator("tr[data-row]").evaluateAll((els) => els.map((e) => e.getAttribute("data-row"))), ["r1", "r3"]);
    assert.match(await seen(activity.locator('tr[data-row="r3"]')), /Worker 1 a2.*The rule was attached by the handoff\./i);
    // One read of its words; the view isn't read again for it.
    assert.equal(readsOf(o, "promise").length, 1);
    assert.equal(readsOf(o, "promise")[0]!.query.get("id"), TOTAL.id);
    assert.equal(readsOf(o, "spec").length, 1);
    await noSideScroll(page);
    await shot(page, `${width}-promise`);

    await page.getByRole("link", { name: "Back to Spec", exact: true }).click();
    await until("Back restores the filtered promise link", async () => await link.count() === 1 && await focused(link) && await inView(link));
    assert.equal(await find.inputValue(), "BUYER pays");
    assert.deepEqual(await rows.locator(".spec-row-title").allTextContents(), [TOTAL.title]);

    // A promise with nothing recorded says each gap in words.
    await page.goto(`http://sova.test/${promiseHash(RECEIPT.id)}`);
    await until("the other promise", async () => (await words(page.locator("#spec-promise-title"))) === RECEIPT.title);
    assert.match(await seen(page.locator('section[aria-labelledby="spec-promise-decisions"]')), /No decision is recorded for this promise\./);
    assert.match(await seen(page.locator('section[aria-labelledby="spec-promise-tests"]')), /No shared result is recorded for this test\./);
    assert.match(await seen(page.locator(".spec-page-facts").first()), /Check No check is kept for it\./);
    // This promise was reached by address, not by one of the drawn links. Back takes us to the heading.
    await page.getByRole("link", { name: "Spec", exact: true }).click();
    await until("Back returns to the opened rows heading without an originating link", async () => {
      const head = page.locator("#spec-rows");
      return await head.count() === 1 && await focused(head) && await inView(head);
    });
    assert.equal(await fold(page, "All promises").getAttribute("aria-expanded"), "true");
    assert.deepEqual(o.errors, []);
    await o.ctx.close();
  });
}

const focused = (target: Locator) => target.evaluate((el) => el === document.activeElement);
// Test actual visibility in the scroll pane, not just whether the heading is mounted. A clipped
// heading can have a layout box but cannot be hit at its center.
const inView = (target: Locator) => target.evaluate((el) => {
  const b = el.getBoundingClientRect();
  return el.contains(document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2));
});

/** Each Show More appends a page (the last can be short) and keeps the total unchanged. */
async function pageList(scope: Locator, rows: Locator, total: number) {
  const more = scope.getByRole("button", { name: "Show 25 More", exact: true });
  for (let n = 25; n < total; n += 25) {
    assert.equal(await rows.count(), n);
    assert.equal(await scope.getByText(`${n} of ${total} shown`, { exact: true }).isVisible(), true);
    await more.click();
  }
  assert.equal(await rows.count(), total);
  assert.equal(await scope.getByText(`${total} of ${total} shown`, { exact: true }).isVisible(), true);
  assert.equal(await more.count(), 0, "the list has no next page once every row is drawn");
}

test("390px: folded lists keep full totals, open at the focused heading, and page every row by 25", async () => {
  const o = await open(390, TAB, { view: largeSpecView });
  const { page } = o;
  await drawn(page);
  const section = (id: string) => page.locator(`section[aria-labelledby="${id}"]`);
  const rows = section("spec-rows");
  const count = section("spec-period").getByRole("button", { name: /^First mapped edits\b/ });
  const rowsHead = rows.getByRole("heading", { level: 3 });
  const ruleUse = page.locator('[data-measure="rule-use"]');
  await fold(page, "Measures in the period").tap();
  // With the measures open above it, Rows starts outside the visible scroll pane.
  await count.scrollIntoViewIfNeeded();
  assert.equal(await inView(rowsHead), false);
  await count.tap();
  await until("the heading of the counted rows focused and in view", async () => await focused(rowsHead) && await inView(rowsHead));
  assert.equal(await fold(page, "First mapped edits").getAttribute("aria-expanded"), "true");
  assert.match(await seen(count), /79 of 79 session and promise pairs/);
  await fold(page, "First mapped edits").tap();
  assert.equal(await rows.locator("tr[data-row]").count(), 0);
  await count.tap();
  assert.equal(await fold(page, "First mapped edits").getAttribute("aria-expanded"), "true", "the same count reopens its folded rows");
  const edits = rows.locator("tr[data-row]");
  // The last activity row and the first open the same promise, so Back must restore the link
  // that was actually used, not just the first link with the same destination.
  const openingLink = rows.locator('tr[data-row="large-edit-79"]').getByRole("link", { name: TOTAL.title, exact: true });
  await pageList(rows, edits, 79);
  await openingLink.tap();
  await page.locator(".spec-text").waitFor();
  await page.getByRole("link", { name: "Spec", exact: true }).tap();
  await until("Back returns to the counted row that opened the promise", async () => await openingLink.count() === 1 && await focused(openingLink) && await inView(openingLink));
  assert.equal(await edits.count(), 79, "Back leaves the counted list open at the pages already drawn");

  await rows.getByRole("button", { name: "Show All Promises", exact: true }).tap();
  const promises = rows.locator(".spec-row-title");
  const find = rows.getByLabel("Find a promise", { exact: true });
  const tail = "An order keeps its ledger marker";
  assert.equal(await promises.count(), 25);
  assert.equal(await rows.getByRole("link", { name: tail, exact: true }).count(), 0);
  await find.fill("ledger marker");
  assert.deepEqual(await promises.allTextContents(), [tail], "Find a promise searches beyond the pages drawn");
  await find.fill("Cart promise");
  const moreMatches = rows.getByRole("button", { name: "Show 25 More", exact: true });
  await moreMatches.press("Enter");
  assert.equal(await promises.count(), 49, "only the matching rows are drawn on the last search page");
  assert.equal(await focused(rows.getByRole("status")), true, "the last page keeps keyboard focus when its Show More button leaves");
  await find.fill("");
  await pageList(rows, promises, 53);
  assert.equal(await words(promises.last()), tail);
  await fold(page, "All promises").tap();

  const bucket = ruleUse.getByRole("button", { name: /^Full before\b/ });
  await bucket.tap();
  const bucketRows = ruleUse.locator("[data-shown]");
  const bucketHead = bucketRows.getByRole("heading");
  await until("the measure's counted rows heading focused and in view", async () => await bucketHead.count() === 1 && await focused(bucketHead) && await inView(bucketHead));
  await pageList(bucketRows, bucketRows.locator("tr[data-row]"), 79);
  const group = ruleUse.getByRole("button", { name: /^Show rows of Chat a1$/ });
  await group.tap();
  await pageList(bucketRows, bucketRows.locator("tr[data-row]"), 53);
  await pageList(ruleUse, ruleUse.locator("tr[data-group]"), 27);
  await fold(page, "Measures in the period").tap();

  await fold(page, "Unlinked decisions").tap();
  const unlinked = section("spec-unlinked");
  await pageList(unlinked, unlinked.locator(".spec-statement"), 27);
  assert.equal(await words(unlinked.locator(".spec-statement").last()), "Loose decision 27.");
  await fold(page, "Local activity by session").tap();
  const sessions = section("spec-sessions");
  // The fold opens on Workers; this fixture's sessions are the chat, so the table shows the same
  // sessions only after Chats is chosen. The project-wide summary does not change with the filter.
  await sessions.locator("#spec-sessions-chats").tap();
  assert.equal(await sessions.locator("#spec-sessions-workers").getAttribute("aria-pressed"), "false");
  assert.equal(await sessions.locator("#spec-sessions-chats").getAttribute("aria-pressed"), "true");
  await pageList(sessions, sessions.locator("tbody tr[data-actor]"), 27);
  await noSideScroll(page);
  await controlsTall(page, "paged unlinked decisions and sessions");
  assert.equal(await hashOf(page), TAB, "only the promise detail changes the route");
  assert.equal(readsOf(o, "spec").length, 1, "folds, search, paging and Back use the complete read already on the page");
  assert.equal(readsOf(o, "updates").length, 1);
  assert.deepEqual(o.errors, []);
  await o.ctx.close();
});

for (const width of [1280, 390]) test(`${width}px: a promise and an area's heading with a difference left open say so in the list and when opened, and never what differs`, async () => {
  const HEADING = { id: "§shop/cart", title: "The cart", text: "# §shop/cart — The cart\n\nWhat the cart does, from the first item to paying.", open: 1 };
  const o = await open(width, TAB, { view: (since, until) => { const v = specView(since, until); return { ...v, headings: [HEADING], ...(v.state === "ok" && { promises: v.promises.map(p => (p.id === TOTAL.id ? { ...p, open: 2 } : p)) }) }; } });
  const { page } = o;
  await drawn(page);
  assert.match(await seen(fold(page, "All promises")), /3 promises/, "a heading is in no count");
  await fold(page, "All promises").click();
  const rows = page.locator('section[aria-labelledby="spec-rows"] tbody tr');
  assert.deepEqual(await rows.locator(".spec-open").allInnerTexts(), ["Differs from what was agreed · 1 open", "Differs from what was agreed · 2 open"]);
  assert.equal(await rows.first().getAttribute("data-heading"), HEADING.id);
  await noSideScroll(page);
  await controlsTall(page, "the list");
  await rows.first().scrollIntoViewIfNeeded();
  await shot(page, `${width}-open-list`);
  await rows.first().locator("a").click();
  await page.locator(".spec-text").waitFor();
  const panel = page.locator('section[aria-labelledby="spec-promise-title"]');
  assert.equal(await seen(panel), "The cart §shop/cart Differs from what was agreed · 1 open What differs is in the Spec tab of the chat that did the work, on its computer. A heading, not a promise. No promise covers what differs. What the cart does, from the first item to paying.");
  await noSideScroll(page);
  await shot(page, `${width}-open-heading`);
  await page.goBack();
  await page.locator(`a.spec-row-title[href="${promiseHash(TOTAL.id)}"]`).click();
  await page.locator(".spec-text").waitFor();
  assert.match(await seen(page.locator('section[aria-labelledby="spec-promise-title"]')), /Differs from what was agreed · 2 open What differs is in the Spec tab/);
  await noSideScroll(page);
  await shot(page, `${width}-open-promise`);
  assert.deepEqual(o.errors, []);
  await o.ctx.close();
});

test("390px: rows stack, nothing scrolls sideways, and every control is a full tap target", async () => {
  const o = await open(390, TAB);
  const { page } = o;
  await drawn(page);
  await controlsTall(page, "the folded overview");
  await fold(page, "All promises").tap();
  // A table is a stack under the phone width: no header row, a block per row, each cell under the one before it.
  const table = page.locator('section[aria-labelledby="spec-rows"] table.spec-page-table');
  assert.equal(await table.locator("thead").evaluate((el) => getComputedStyle(el).display), "none");
  const cells = await table.locator("tbody tr").first().evaluate((tr) => [...tr.children].map((c) => Math.round(c.getBoundingClientRect().top)));
  assert.deepEqual(cells, [...cells].sort((a, b) => a - b));
  assert.equal(new Set(cells).size, cells.length, "each cell on a line of its own");
  // A stacked cell names itself: its column's heading is its label.
  assert.equal(await table.locator('tbody tr td[data-label="Check"]').first().evaluate((el) => getComputedStyle(el, "::before").content), '"Check"');
  await noSideScroll(page);
  await controlsTall(page, "the overview");
  // The same with a session's rows open under a measure, and on a promise's page.
  await fold(page, "Measures in the period").tap();
  await page.locator('[data-measure="rule-use"]').getByRole("button", { name: /^Show rows of Chat a1$/ }).tap();
  await page.locator("[data-shown] tr[data-row]").first().waitFor();
  await noSideScroll(page);
  await controlsTall(page, "a measure's rows");
  await page.locator(`a.spec-row-title[href="${promiseHash(TOTAL.id)}"]`).click();
  await page.locator(".spec-text").waitFor();
  await noSideScroll(page);
  await controlsTall(page, "a promise's page");
  await shot(page, "390-promise-stacked");
  assert.deepEqual(o.errors, []);
  await o.ctx.close();
});

test("1280px, by keyboard: the tab strip is reached and shows focus, Enter opens a promise, and focus comes back to its row", async () => {
  const o = await open(1280, `#/projects/${PID}`);
  const { page } = o;
  const strip = page.getByRole("tablist", { name: "Project" });
  await strip.waitFor({ timeout: 20_000 });
  const active = () => page.evaluate(() => ({ role: document.activeElement?.getAttribute("role") ?? "", text: document.activeElement?.textContent?.trim() ?? "", id: document.activeElement?.id ?? "", cls: document.activeElement?.className ?? "" }));
  /** Tab until `ok` holds for the focused element; fails rather than loop forever. */
  const tabTo = async (what: string, ok: (a: Awaited<ReturnType<typeof active>>) => boolean, key = "Tab") => {
    for (let i = 0; i < 120; i++) {
      await page.keyboard.press(key);
      if (ok(await active())) return;
    }
    assert.fail(`Tab never reached ${what}`);
  };
  // The strip is one stop: Tab lands on the selected tab, the arrows move along it, Enter picks.
  await tabTo("the tab strip", (a) => a.id === "project-tab-sessions");
  assert.equal((await active()).role, "tab");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  assert.equal((await active()).id, "project-tab-spec", "Spec is the third tab");
  const ring = await page.evaluate(() => {
    const cs = getComputedStyle(document.activeElement!);
    return { visible: document.activeElement!.matches(":focus-visible"), style: cs.outlineStyle, width: parseFloat(cs.outlineWidth) };
  });
  assert.ok(ring.visible && ring.style !== "none" && ring.width >= 2, `the focused tab shows a ring: ${JSON.stringify(ring)}`);
  await page.keyboard.press("Enter");
  await until("the Spec tab", async () => (await hashOf(page)) === TAB);
  await drawn(page);

  // The closed list has no tab stops; reach its disclosure, open it with Space, then reach the row.
  const promiseDisclosure = fold(page, "All promises");
  for (let i = 0; i < 120 && !(await focused(promiseDisclosure)); i++) await page.keyboard.press("Tab");
  assert.equal(await focused(promiseDisclosure), true, "Tab reaches the closed All promises disclosure");
  await page.keyboard.press("Space");
  assert.equal(await fold(page, "All promises").getAttribute("aria-expanded"), "true");
  await tabTo("a promise's row", (a) => a.cls.includes("spec-row-title"));
  assert.equal((await active()).text, TOTAL.title);
  const rowRing = await page.evaluate(() => {
    const el = document.activeElement as HTMLElement;
    const after = getComputedStyle(el, "::after");
    const row = el.closest("tr")!.getBoundingClientRect();
    return { visible: el.matches(":focus-visible"), style: after.outlineStyle, width: parseFloat(after.outlineWidth), covers: Math.abs(parseFloat(after.width) - row.width) <= 2 && Math.abs(parseFloat(after.height) - row.height) <= 2 };
  });
  assert.ok(rowRing.visible && rowRing.style !== "none" && rowRing.width >= 2 && rowRing.covers, `the focused row shows a ring over the row: ${JSON.stringify(rowRing)}`);
  await tabTo("the second promise's row", (a) => a.cls.includes("spec-row-title"));
  assert.equal((await active()).text, EMPTY.title);

  await page.keyboard.press("Enter");
  await until("the promise's page", async () => (await hashOf(page)) === promiseHash(EMPTY.id));
  // Focus moves to the promise's title, so a screen reader starts there.
  await until("focus on the title", async () => (await active()).id === "spec-promise-title");
  assert.equal((await active()).text, EMPTY.title);
  // Back by keyboard: the trail's link is the stop before the title.
  await tabTo("the trail's Spec link", (a) => a.cls.includes("spec-page-link") && a.text === "Spec", "Shift+Tab");
  await page.keyboard.press("Enter");
  await until("the tab again", async () => (await hashOf(page)) === TAB);
  // Focus returns to the row that opened the promise.
  await until("focus on the row that opened it", async () => (await active()).text === EMPTY.title && (await active()).cls.includes("spec-row-title"));
  assert.equal(readsOf(o, "spec").length, 1, "coming back reads nothing again");
  assert.deepEqual(o.errors, []);
  await o.ctx.close();
});

// ---- Spec use: the frequencies in the Local activity fold ----

const specUse = (page: Page) => page.locator('section[aria-labelledby="spec-sessions"]');
const specSummary = (page: Page) => page.locator("#spec-sessions-summary");
const sumAttr = async (page: Page, name: string) => (await specSummary(page).getAttribute(name)) ?? "";

test("1280px: the Local activity fold carries project-wide Spec use, opens on Workers, and keeps tool and command apart", async () => {
  const o = await open(1280, TAB);
  const { page } = o;
  await drawn(page);
  const section = specUse(page);
  await until("the distinct landings reading", async () => (await specSummary(page).getAttribute("data-spec-landings-total")) === "1");
  assert.equal(await section.getAttribute("data-spec-kind"), "workers", "the fold opens on Workers");
  // Project-wide figures: the parent looked after its first edit, the worker before it.
  assert.equal(await sumAttr(page, "data-spec-editing"), "2");
  assert.equal(await sumAttr(page, "data-spec-looked"), "2");
  assert.equal(await sumAttr(page, "data-spec-before"), "1");
  assert.equal(await sumAttr(page, "data-spec-avg-tool-calls"), "1.5");
  assert.equal(await sumAttr(page, "data-spec-tool-calls"), "3");
  assert.equal(await sumAttr(page, "data-spec-command-attempts"), "1");
  assert.equal(await sumAttr(page, "data-spec-draft-attempts"), "1");
  assert.equal(await sumAttr(page, "data-spec-gaps"), "0");
  assert.equal(await sumAttr(page, "data-spec-not-read"), "0");
  assert.equal(await sumAttr(page, "data-spec-landings-updated"), "1");
  assert.equal(await sumAttr(page, "data-spec-landings-total"), "1");
  const line = await seen(specSummary(page));
  // The line carries the figures it can fit; the shares and average live in the open section.
  assert.match(line, /2 editing/);
  assert.match(line, /3 tool calls/);
  assert.match(line, /1 command attempt/);
  assert.match(line, /1 draft attempt/);

  await fold(page, "Local activity by session").click();
  assert.match(await seen(page.locator("#spec-sessions-shares")), /2 of 2 looked at the spec/);
  assert.match(await seen(page.locator("#spec-sessions-shares")), /1 of 2 had a first answer before editing/);
  assert.match(await seen(page.locator("#spec-sessions-shares")), /1\.5 tool calls each/);
  const workers = page.locator("#spec-sessions-workers");
  const chats = page.locator("#spec-sessions-chats");
  assert.equal(await workers.getAttribute("aria-pressed"), "true");
  assert.equal(await chats.getAttribute("aria-pressed"), "false");
  assert.match(await seen(workers), /1/);
  assert.match(await seen(chats), /1/);
  const rows = page.locator("#spec-sessions-panel tbody tr[data-actor]");
  assert.equal(await rows.count(), 1, "Workers shows the worker alone");
  const worker = rows.first();
  assert.equal(await worker.getAttribute("data-spec-kind"), "worker");
  const workerUse = worker.locator(".spec-use");
  assert.equal(await workerUse.getAttribute("data-spec-tool-calls"), "1");
  assert.equal(await workerUse.getAttribute("data-spec-tool-answers"), "1");
  assert.equal(await workerUse.getAttribute("data-spec-tool-failures"), "0");
  assert.equal(await workerUse.getAttribute("data-spec-tool-unknowns"), "0");
  assert.equal(await workerUse.getAttribute("data-spec-command-attempts"), "0");
  assert.equal(await workerUse.getAttribute("data-spec-command-failures"), "0");
  assert.equal(await workerUse.getAttribute("data-spec-command-unknown"), "0");
  assert.equal(await workerUse.getAttribute("data-spec-command-unconfirmed"), "0");
  assert.equal(await workerUse.getAttribute("data-spec-looked-first"), "before");
  assert.equal(await workerUse.getAttribute("data-spec-rule-before"), "1");
  assert.equal(await workerUse.getAttribute("data-spec-mapped-promises"), "2");
  assert.equal(await workerUse.getAttribute("data-spec-draft-attempts"), "0");
  assert.equal(await workerUse.getAttribute("data-spec-mode"), "unknown", "a worker's mode isn't recorded");
  const workerWords = await seen(workerUse);
  assert.match(workerWords, /1 of 2 mapped promises/);
  assert.match(workerWords, /tool/i);
  assert.doesNotMatch(workerWords, /command[^.]*answer/i, "a worker with no command doesn't say its command answered");

  const landings = page.locator("#spec-sessions-landings");
  assert.equal(await landings.getAttribute("data-spec-landings-updated"), "1");
  assert.equal(await landings.getAttribute("data-spec-landings-total"), "1");
  assert.match(await seen(landings), /1 of 1 landing/);
  assert.match(await seen(landings), /Every session, not split by Workers or Chats|every session/i);

  await chats.click();
  assert.equal(await chats.getAttribute("aria-pressed"), "true");
  assert.equal(await workers.getAttribute("aria-pressed"), "false");
  const chat = page.locator("#spec-sessions-panel tbody tr[data-actor]").first();
  assert.equal(await chat.getAttribute("data-spec-kind"), "chat");
  const chatUse = chat.locator(".spec-use");
  assert.equal(await chatUse.getAttribute("data-spec-tool-calls"), "2");
  assert.equal(await chatUse.getAttribute("data-spec-tool-answers"), "1");
  assert.equal(await chatUse.getAttribute("data-spec-tool-failures"), "1");
  assert.equal(await chatUse.getAttribute("data-spec-command-attempts"), "1");
  assert.equal(await chatUse.getAttribute("data-spec-command-unconfirmed"), "1");
  assert.equal(await chatUse.getAttribute("data-spec-looked-first"), "after");
  assert.equal(await chatUse.getAttribute("data-spec-rule-before"), "1");
  assert.equal(await chatUse.getAttribute("data-spec-mapped-promises"), "2");
  assert.equal(await chatUse.getAttribute("data-spec-draft-attempts"), "1");
  assert.equal(await chatUse.getAttribute("data-spec-mode"), "on");
  assert.match(await seen(chatUse), /2 tool calls|2 calls/i);
  assert.match(await seen(chatUse), /1 failed/i);
  assert.match(await seen(chatUse), /1 unconfirmed/i);
  // The distinct landings line is outside the filter and did not change.
  assert.equal(await landings.getAttribute("data-spec-landings-updated"), "1");
  assert.equal(await landings.getAttribute("data-spec-landings-total"), "1");

  // The summary is project-wide and is the same after the filter changed: re-open it closed.
  await fold(page, "Local activity by session").click();
  assert.equal(await sumAttr(page, "data-spec-editing"), "2");
  assert.equal(await sumAttr(page, "data-spec-tool-calls"), "3");
  assert.equal(await section.getAttribute("data-spec-kind"), "chats");
  assert.equal(readsOf(o, "updates").length, 1, "toggling the filter reads nothing again");
  // No al_2 surfaces: its condition, decision-source, named-test and Compare work stays out.
  for (const name of ["Specification condition", "Decision sources", "Named tests", "Wording updates"]) {
    assert.equal(await page.locator("#project-tabpanel").getByRole("heading", { name, exact: true }).count(), 0, name);
  }
  assert.equal(await page.getByRole("button", { name: "Compare", exact: true }).count(), 0);
  assert.deepEqual(o.errors, []);
  await noSideScroll(page);
  await o.ctx.close();
});

test("1280px: resumed, zero-call, mapping-gap and unread sessions are kept apart, never merged or shown twice", async () => {
  const o = await open(1280, TAB, { view: frequencyView });
  const { page } = o;
  await drawn(page);
  await until("the distinct landings reading", async () => (await specSummary(page).getAttribute("data-spec-landings-total")) === "1");
  assert.equal(await sumAttr(page, "data-spec-editing"), "4", "the resumed and zero-call editors are in the denominator");
  assert.equal(await sumAttr(page, "data-spec-looked"), "2", "an answered call at any time is a look; the zero-call sessions are not");
  assert.equal(await sumAttr(page, "data-spec-before"), "1");
  assert.equal(await sumAttr(page, "data-spec-avg-tool-calls"), "0.8", "3 tool calls over 4 editing sessions, one decimal; commands are not averaged in");
  assert.equal(await sumAttr(page, "data-spec-tool-calls"), "3");
  assert.equal(await sumAttr(page, "data-spec-command-attempts"), "1");
  assert.equal(await sumAttr(page, "data-spec-draft-attempts"), "1");
  assert.equal(await sumAttr(page, "data-spec-gaps"), "1");
  assert.equal(await sumAttr(page, "data-spec-not-read"), "1");
  assert.equal(await sumAttr(page, "data-spec-landings-updated"), "1");
  assert.equal(await sumAttr(page, "data-spec-landings-total"), "1");

  await fold(page, "Local activity by session").click();
  const workers = page.locator("#spec-sessions-workers");
  const chats = page.locator("#spec-sessions-chats");
  assert.equal(await workers.getAttribute("aria-pressed"), "true");
  assert.match(await seen(workers), /3/, "Workers' own editing count is 3");
  assert.match(await seen(chats), /1/, "Chats' own editing count is 1");
  const table = page.locator("#spec-sessions-panel tbody tr[data-actor]");
  assert.equal(await table.count(), 2, "the two workers with mapped promises; the gap is listed apart");
  const resumed = page.locator("#spec-sessions-panel .spec-use[data-spec-resumed]");
  assert.equal(await resumed.count(), 1, "the resumed editor is marked once");
  assert.equal(await resumed.getAttribute("data-spec-looked-first"), "no");
  assert.equal(await resumed.getAttribute("data-spec-tool-calls"), "0");
  assert.equal(await resumed.getAttribute("data-spec-command-attempts"), "0");
  assert.equal(await resumed.getAttribute("data-spec-draft-attempts"), "0");
  assert.equal(await resumed.getAttribute("data-spec-mode"), "off", "a resumed session keeps the mode at its first turn");
  assert.match(await seen(resumed), /No spec tool calls/);
  assert.match(await seen(resumed), /No command attempts/);
  assert.match(await seen(resumed), /No draft attempts/);

  const gaps = page.locator("#spec-sessions-panel li.spec-item[data-spec-kind]");
  assert.equal(await gaps.count(), 2, "one mapping gap and one unread session");
  const gap = page.locator("#spec-sessions-panel li.spec-item", { hasText: "Mapped no promise" });
  assert.equal(await gap.count(), 1);
  assert.match(await seen(gap), /Mapped no promise/);
  assert.equal(await gap.locator(".spec-use").getAttribute("data-spec-tool-calls"), "0", "the gap's own spec use is still counted");
  const unread = page.locator("#spec-sessions-panel li.spec-item", { hasText: "Spec use not read" });
  assert.equal(await unread.count(), 1);
  assert.match(await seen(unread), /Spec use not read/);
  assert.match(await seen(unread), /couldn't be read|unreadable/i);
  // A session is either a table row or a gap/unread line, never both.
  const tableKeys = await table.evaluateAll((rows) => rows.map((r) => r.getAttribute("data-session")));
  const asideKeys = await gaps.evaluateAll((rows) => rows.map((r) => r.getAttribute("data-session")));
  assert.equal(new Set([...tableKeys, ...asideKeys]).size, tableKeys.length + asideKeys.length, "no session appears twice");

  await chats.click();
  assert.equal(await table.count(), 1, "the parent chat alone");
  assert.equal(await table.first().getAttribute("data-spec-kind"), "chat");
  assert.equal(await table.first().locator(".spec-use").getAttribute("data-spec-looked-first"), "after");
  assert.equal(await page.locator("#spec-sessions-panel li.spec-item[data-spec-kind]").count(), 0, "the unread worker is filtered with Workers");
  await fold(page, "Local activity by session").click();
  assert.equal(await sumAttr(page, "data-spec-editing"), "4", "the project-wide denominator is not narrowed by the filter");
  assert.equal(await sumAttr(page, "data-spec-not-read"), "1");
  assert.deepEqual(o.errors, []);
  await noSideScroll(page);
  await o.ctx.close();
});

test("1280px: a failed tool call is a call but not a look; every command outcome is said and never summed", async () => {
  const o = await open(1280, TAB, { view: failureView });
  const { page } = o;
  await drawn(page);
  assert.equal(await sumAttr(page, "data-spec-editing"), "2");
  assert.equal(await sumAttr(page, "data-spec-looked"), "1", "the other session has no answered call");
  assert.equal(await sumAttr(page, "data-spec-before"), "0");
  assert.equal(await sumAttr(page, "data-spec-tool-calls"), "3");
  assert.equal(await sumAttr(page, "data-spec-command-attempts"), "3");
  await fold(page, "Local activity by session").click();
  await page.locator("#spec-sessions-chats").click();
  const use = page.locator('#spec-sessions-panel tr[data-spec-kind="chat"] .spec-use');
  assert.equal(await use.getAttribute("data-spec-tool-calls"), "3");
  assert.equal(await use.getAttribute("data-spec-tool-answers"), "1");
  assert.equal(await use.getAttribute("data-spec-tool-failures"), "1");
  assert.equal(await use.getAttribute("data-spec-tool-unknowns"), "1");
  assert.equal(await use.getAttribute("data-spec-command-attempts"), "3");
  assert.equal(await use.getAttribute("data-spec-command-failures"), "1");
  assert.equal(await use.getAttribute("data-spec-command-unknown"), "1");
  assert.equal(await use.getAttribute("data-spec-command-unconfirmed"), "1");
  assert.equal(await use.getAttribute("data-spec-looked-first"), "after", "the failed call doesn't hide the answer after the edit");
  const text = await seen(use);
  assert.match(text, /3 calls/);
  assert.match(text, /1 answered/);
  assert.match(text, /1 failed/);
  assert.match(text, /1 unknown/);
  assert.match(text, /3 attempts/);
  assert.match(text, /1 unconfirmed/);
  const numbers = await use.evaluate((el) => ({
    tool: Number(el.getAttribute("data-spec-tool-calls")),
    answers: Number(el.getAttribute("data-spec-tool-answers")),
    failures: Number(el.getAttribute("data-spec-tool-failures")),
    unknowns: Number(el.getAttribute("data-spec-tool-unknowns")),
    attempts: Number(el.getAttribute("data-spec-command-attempts")),
    commandFailures: Number(el.getAttribute("data-spec-command-failures")),
    commandUnknowns: Number(el.getAttribute("data-spec-command-unknown")),
    commandUnconfirmed: Number(el.getAttribute("data-spec-command-unconfirmed")),
  }));
  assert.equal(numbers.tool, numbers.answers + numbers.failures + numbers.unknowns, "tool calls are answered + failed + unknown");
  assert.equal(numbers.attempts, numbers.commandFailures + numbers.commandUnknowns + numbers.commandUnconfirmed, "commands are failed + unknown + unconfirmed");
  assert.doesNotMatch(text, /6 calls|6 attempts|4 answered|2 answered/, "tool calls and commands are never summed");
  await page.locator("#spec-sessions-workers").click();
  const zero = page.locator('#spec-sessions-panel tr[data-spec-kind="worker"] .spec-use');
  assert.equal(await zero.getAttribute("data-spec-looked-first"), "no");
  assert.match(await seen(zero), /No spec tool calls/);
  assert.match(await seen(zero), /No command attempts/);
  assert.deepEqual(o.errors, []);
  await o.ctx.close();
});

test("1280px: an empty period is a read zero; a read that didn't happen says so and draws no zero", async () => {
  const empty = await open(1280, TAB, { view: emptyUseView });
  await drawn(empty.page);
  assert.equal(await sumAttr(empty.page, "data-spec-editing"), "0");
  assert.equal(await sumAttr(empty.page, "data-spec-looked"), "0");
  assert.equal(await sumAttr(empty.page, "data-spec-tool-calls"), "0");
  assert.match(await seen(specSummary(empty.page)), /No local session edited this project's code in this period/);
  await fold(empty.page, "Local activity by session").click();
  assert.equal(await empty.page.locator("#spec-sessions-panel tbody tr[data-actor]").count(), 0);
  assert.equal(await empty.page.locator("#spec-sessions-panel li.spec-item[data-spec-kind]").count(), 0);
  assert.match(await seen(empty.page.locator("#spec-sessions-panel")), /No workers edited code in this period\./);
  assert.deepEqual(empty.errors, []);
  await empty.ctx.close();

  const notRead = await open(1280, TAB, { view: notReadUseView });
  await drawn(notRead.page);
  assert.match(await seen(specSummary(notRead.page)), /not read/i);
  assert.equal(await notRead.page.locator("#spec-sessions-panel [data-spec-tool-calls]").count(), 0, "no figures under a failed read");
  assert.equal(await specSummary(notRead.page).getAttribute("data-spec-tool-calls"), null);
  await fold(notRead.page, "Local activity by session").click();
  const body = notRead.page.locator("#spec-sessions-panel");
  assert.match(await seen(body), /Local activity wasn't read\./);
  assert.match(await seen(body), /aren't read on this host/);
  assert.equal(await notRead.page.locator("#spec-sessions-panel tbody tr").count(), 0);
  assert.equal(await notRead.page.locator("#spec-sessions-panel .spec-use").count(), 0);
  assert.deepEqual(notRead.errors, []);
  await notRead.ctx.close();
});

test("390px: the Spec use line wraps, nothing scrolls sideways, and every control is a tap target", async () => {
  const o = await open(390, TAB);
  const { page } = o;
  await drawn(page);
  await noSideScroll(page);
  await controlsTall(page, "the folded Spec use line");
  await fold(page, "Local activity by session").tap();
  assert.equal(await page.locator("#spec-sessions-workers").getAttribute("aria-pressed"), "true");
  assert.equal(await page.locator("#spec-sessions-panel tbody tr[data-actor]").count(), 1);
  await noSideScroll(page);
  await controlsTall(page, "the Spec use fold");
  await shot(page, "390-spec-use");
  assert.deepEqual(o.errors, []);
  await o.ctx.close();
});
