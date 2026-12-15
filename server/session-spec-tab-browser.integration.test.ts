// A session's own Spec tab in a real Chrome: the app's own build served
// from a scratch origin with every request answered here (session-spec-tab-browser.test.helper.ts; no server,
// no network). One session's saved record is answered as GET /api/sessions/spec shapes it; the tab is opened,
// read, paged and compared with another session's. Sharing's move to the bottom of Session, and the tab
// strip's Spec-for-Sharing swap, are driven the way a person does. Chrome or Chromium must be installed
// (as the tour tests: nothing is downloaded).
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Page } from "playwright-core";
import {
  NO_VIEWERS, PARENT_PATH, REMOTE_PATH, WORKER_PATH, actor, controlsTall, focused, longActor, noSideScroll, okSpec, open, openSession, openSpec, seen, shot, until, useBrowser, words, zeroActor,
} from "./session-spec-tab-browser.test.helper";

useBrowser();

const TABS = ["Session", "Timeline", "Agents", "Usage", "Time Spent", "Context", "Spec", "Gallery"];
const spec = (page: Page) => page.locator("#session-spec");
const attr = async (page: Page, name: string) => (await spec(page).getAttribute(name)) ?? "";
const figure = (page: Page, name: string) => page.locator(`#session-spec-figures [data-figure="${name}"]`);
const events = (page: Page) => page.locator("#session-spec-events li[data-spec-event]");
const selectedTab = async (page: Page) => (await page.locator('[role="tab"][aria-selected="true"]').innerText()).trim();

test("1440px: Spec takes Sharing's place in the strip, Sharing is the Session tab's last section, and neither shifts the default", async () => {
  const o = await open(1440);
  const { page } = o;
  const tabs = await page.locator("#session-pane .session-tabs [role=tab]").allInnerTexts();
  assert.deepEqual(tabs.map((t) => t.trim()), TABS);
  assert.equal(await selectedTab(page), "Session", "a pane with no kept tab opens on Session");
  assert.equal(await page.locator("#session-tab-sharing").count(), 0, "Sharing is no longer a tab");
  assert.equal(await page.locator("#session-tab-spec").count(), 1);

  // The Session tab's last section is Sharing, after Memory (which this host's empty outline leaves out).
  await openSession(o);
  await until("the section's shares read", async () => (await page.locator("#sharing-section").getAttribute("data-sharing-viewing")) === "1");
  assert.ok(o.shareReads.includes("s1"), "the section's one read is the session's");
  const last = page.locator("#session-tabpanel .session-panel-scroll > *").last();
  assert.equal(await last.getAttribute("id"), "sharing-section");
  assert.equal(await page.locator("#sharing-label").getAttribute("aria-label"), "Sharing, 1 viewing now");
  assert.equal(await page.locator("#sharing-viewing").innerText(), "1 viewing now");
  assert.equal(await page.locator("#sharing-section").getAttribute("data-sharing-viewing"), "1");
  assert.equal(await page.getByRole("link", { name: "All Shares", exact: true }).getAttribute("href"), "#/shares");
  assert.equal(await page.getByRole("link", { name: "Share Session", exact: true }).count(), 1);
  assert.equal(await page.getByRole("button", { name: "Manage Checkout totals", exact: true }).count(), 1);
  assert.match(await seen(page.locator("#sharing-section")), /Checkout totals/);
  assert.match(await seen(page.locator("#sharing-section")), /Ana/);
  assert.match(await words(page.locator("#sharing-section")), /Viewing now/);
  assert.match(await seen(page.locator("#sharing-section")), /Ben/);
  assert.match(await words(page.locator("#sharing-section")), /Open in a tab/);
  assert.match(await seen(page.locator("#sharing-section")), /Up to message 14/);
  assert.match(await seen(page.locator("#sharing-section")), /Stopped/);
  assert.equal(await page.locator("#session-tab-sharing, .session-tab-badge").count(), 0, "no tab badge anywhere");
  assert.equal(await page.locator("#session-pane [role=tab]").filter({ hasText: "Spec" }).getAttribute("aria-label"), null, "Spec's name is its label alone");

  // The sheet keeps the audience controls named: People, the person field, Add Anyone Link.
  await page.getByRole("button", { name: "Manage Checkout totals", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.waitFor();
  assert.match(await seen(dialog), /PEOPLE/);
  assert.equal(await dialog.getByLabel("Add a person", { exact: true }).count(), 1);
  assert.equal(await dialog.getByRole("button", { name: "Add Anyone Link", exact: true }).count(), 1);
  assert.match(await seen(dialog), /Ana/);
  await page.keyboard.press("Escape");
  await until("the sheet closed", async () => (await page.getByRole("dialog").count()) === 0);
  assert.equal(await focused(page.getByRole("button", { name: "Manage Checkout totals", exact: true })), true, "focus returns to the Manage that opened the sheet");
  assert.deepEqual(o.errors, []);
  await o.ctx.close();
});

test("1440px: a reader with nobody looking sees no chip, and the heading is just Sharing", async () => {
  const o = await open(1440, { shares: NO_VIEWERS });
  await openSession(o);
  await until("the shares read", () => o.shareReads.length > 0);
  assert.equal(await o.page.locator("#sharing-viewing").count(), 0);
  assert.equal(await o.page.locator("#sharing-label").getAttribute("aria-label"), null);
  assert.equal(await o.page.locator("#sharing-section").getAttribute("data-sharing-viewing"), "0");
  assert.equal((await words(o.page.locator("#sharing-label"))).trim(), "Sharing");
  assert.deepEqual(o.errors, []);
  await o.ctx.close();
});

test("1440px: the parent's Spec tab reads its own record once, with tool calls and commands apart and no worker's figures", async () => {
  const o = await open(1440);
  const { page } = o;
  await openSpec(o);
  assert.deepEqual(o.specReads, [PARENT_PATH], "one read for the parent's own path; no worker was read");
  assert.equal(await spec(page).getAttribute("data-spec-session-read"), "ok");
  assert.equal(await attr(page, "data-spec-session-state"), "ok");
  // Section hooks: tool calls, commands and draft attempts are three different kinds.
  assert.equal(await attr(page, "data-spec-session-tool-calls"), "3");
  assert.equal(await attr(page, "data-spec-session-tool-answered"), "2");
  assert.equal(await attr(page, "data-spec-session-tool-failed"), "1");
  assert.equal(await attr(page, "data-spec-session-tool-unknown"), "0");
  assert.equal(await attr(page, "data-spec-session-command-attempts"), "2");
  assert.equal(await attr(page, "data-spec-session-command-failed"), "1");
  assert.equal(await attr(page, "data-spec-session-command-unknown"), "0");
  assert.equal(await attr(page, "data-spec-session-command-unconfirmed"), "1");
  assert.equal(await attr(page, "data-spec-session-draft-attempts"), "2");
  assert.equal(await attr(page, "data-spec-session-zero-call"), "false");
  assert.equal(await attr(page, "data-spec-session-looked-first"), "before");
  assert.equal(await attr(page, "data-spec-session-landed"), "updated");
  // Each figure's value and the words the route's type gives it.
  assert.equal(await figure(page, "tool-calls").getAttribute("data-value"), "3");
  assert.equal(await figure(page, "tool-answered").getAttribute("data-value"), "2");
  assert.equal(await figure(page, "tool-failed").getAttribute("data-value"), "1");
  assert.equal(await figure(page, "tool-unknown").getAttribute("data-value"), "0");
  assert.equal(await figure(page, "command-attempts").getAttribute("data-value"), "2");
  assert.equal(await figure(page, "command-failed").getAttribute("data-value"), "1");
  assert.equal(await figure(page, "command-unknown").getAttribute("data-value"), "0");
  assert.equal(await figure(page, "command-unconfirmed").getAttribute("data-value"), "1");
  assert.equal(await figure(page, "draft-attempts").getAttribute("data-value"), "2");
  assert.match(await figure(page, "tool-calls").getAttribute("aria-label") ?? "", /^Spec tool: 3 calls · 2 answered · 1 failed · 0 unknown\.$/);
  assert.match(await figure(page, "command-attempts").getAttribute("aria-label") ?? "", /^Spec commands: 2 attempts · 1 failed · 0 unknown · 1 unconfirmed\.$/);
  assert.equal(await figure(page, "draft-attempts").getAttribute("aria-label"), "Draft attempts: 2.");
  assert.match(await seen(page.locator("#session-spec-status")), /^Looked first: yes\./);
  assert.equal(await page.locator("#session-spec-status").getAttribute("data-state"), "ok");
  assert.match(await seen(page.locator("#session-spec-landed")), /^Landed wording: 2 updated · 0 neutral · 0 unknown$/);
  assert.match(await seen(page.locator(".session-spec-landed-sub")), /^2 landed changes touched a promise\.$/);

  // The timeline: every event in recorded order, the first answer and the first edit marked once.
  assert.equal(await events(page).count(), 10);
  assert.equal(await page.locator('#session-spec-events [data-spec-first="answer"]').count(), 1);
  assert.equal(await page.locator('#session-spec-events [data-spec-first="edit"]').count(), 1);
  assert.equal(await page.locator('#session-spec-events li[data-spec-first="answer"]').getAttribute("data-spec-event"), "read");
  assert.equal(await page.locator('#session-spec-events li[data-spec-first="answer"]').getAttribute("data-spec-source"), "tool");
  assert.equal(await page.locator('#session-spec-events li[data-spec-first="answer"]').getAttribute("data-spec-outcome"), "answer");
  assert.match(await seen(page.locator('#session-spec-events li[data-spec-first="answer"]')), /Read 2 promises.*Spec tool · 1 whole · 1 part.*First answer/);
  assert.equal(await page.locator('#session-spec-events li[data-spec-first="edit"]').getAttribute("data-spec-event"), "edit");
  assert.match(await seen(page.locator('#session-spec-events li[data-spec-first="edit"]')), /First recorded edit.*First edit · maps 2 of 3 promises/);
  assert.equal(await page.locator('#session-spec-events li[data-spec-event="edit-unconfirmed"]').count(), 1, "an unconfirmed edit is drawn, not counted as an edit");
  assert.match(await seen(page.locator('#session-spec-events li[data-spec-event="edit-unconfirmed"]')), /Draft edit not confirmed/);
  assert.equal(await page.locator('#session-spec-events [data-spec-event="landing"]').getAttribute("data-spec-landing-updated"), "updated");
  assert.match(await seen(page.locator('#session-spec-events [data-spec-event="landing"]')), /Landed by this chat.*2 promises' wording updated/);
  assert.match(await seen(page.locator("#session-spec-events li[data-spec-event=read][data-spec-source=command]").first()), /Spec command failed/);
  assert.match(await seen(page.locator("#session-spec-events li[data-spec-event=read][data-spec-source=command]").nth(1)), /Ran a spec command.*answer not confirmed/);

  // No worker's figures in the parent's tab, and no path, session id or promise id on the page.
  assert.equal(await page.locator("#session-spec-workers, #session-spec [data-actor]").count(), 0);
  const text = await seen(spec(page));
  assert.doesNotMatch(text, /Worker \d|worker's/i);
  assert.doesNotMatch(text, /chat-1\.jsonl|worker-1\.jsonl|\/home\/you|src\/cart|\bs1\b|\b§/);
  assert.notEqual(text, "");

  // A read whole saved record, once: the pane's 3-second insight poll doesn't fetch it again.
  await new Promise((r) => setTimeout(r, 3_400));
  assert.deepEqual(o.specReads, [PARENT_PATH], "no insight-poll refetch of the session's whole record");
  assert.deepEqual(o.errors, []);
  await noSideScroll(page);
  await controlsTall(page, "the parent's Spec tab");
  await shot(page, "1440-parent-spec");
  await o.ctx.close();
});

test("1440px: opening the worker's own session shows only the worker's figures and landing, never the parent's", async () => {
  const worker = actor({
    actor: "worker",
    calls: { tool: { attempted: 1, answered: 1, failed: 0, unknown: 0 }, command: { attempted: 0, failed: 0, unknown: 0, unconfirmed: 0 } },
    draftEdits: 0,
    events: [{ kind: "read", source: "tool", at: "2026-12-15T10:00:00.000Z", outcome: "answer", delivered: { whole: 1, clipped: 0, titleOnly: 0 } }],
    landed: { read: "ok", landings: 1, counts: { updated: 0, neutral: 1, unknown: 0 } },
  });
  const o = await open(1440, { path: WORKER_PATH, spec: () => okSpec(worker) });
  const { page } = o;
  await openSpec(o);
  assert.deepEqual(o.specReads, [WORKER_PATH]);
  assert.equal(await attr(page, "data-spec-session-tool-calls"), "1");
  assert.equal(await attr(page, "data-spec-session-command-attempts"), "0");
  assert.equal(await attr(page, "data-spec-session-draft-attempts"), "0");
  assert.equal(await attr(page, "data-spec-session-landed"), "neutral");
  assert.match(await seen(page.locator("#session-spec-landed")), /^Landed wording: 0 updated · 1 neutral · 0 unknown$/);
  assert.equal(await figure(page, "tool-calls").getAttribute("data-value"), "1");
  assert.equal(await page.locator("#session-spec-workers, #session-spec [data-actor]").count(), 0);
  assert.doesNotMatch(await seen(spec(page)), /\b2 answered\b|\b3 calls\b|\b2 draft attempts\b/, "the parent's figures are not here");
  assert.deepEqual(o.errors, []);
  await o.ctx.close();
});

test("1440px: the landed line says a linked neutral, a known none, a not-known and a not-read in different words", async () => {
  const cases: { name: string; landed: NonNullable<ReturnType<typeof actor>["landed"]>; state: string; match: RegExp }[] = [
    { name: "neutral", landed: { read: "ok", landings: 1, counts: { updated: 0, neutral: 1, unknown: 0 } }, state: "neutral", match: /^Landed wording: 0 updated · 1 neutral · 0 unknown$/ },
    { name: "none", landed: { read: "ok", landings: 0, counts: { updated: 0, neutral: 0, unknown: 0 }, why: "Its landed changes touched no promise's mapped code." }, state: "none", match: /^Landed wording: Its landed changes touched no promise's mapped code\.$/ },
    { name: "not-known", landed: { read: "unknown", why: "No landed change names this session." }, state: "not-known", match: /^Landed wording: not known\. No landed change names this session\.$/ },
    { name: "not-read", landed: { read: "not-read", why: "The merge history couldn't be read." }, state: "not-read", match: /^Landed wording: not read\. The merge history couldn't be read\.$/ },
  ];
  for (const c of cases) {
    const o = await open(1440, { spec: () => okSpec(actor({ landed: c.landed })) });
    await openSpec(o);
    assert.equal(await attr(o.page, "data-spec-session-landed"), c.state, c.name);
    assert.match(await seen(o.page.locator("#session-spec-landed")), c.match, c.name);
    assert.equal(await o.page.locator("#session-spec-landed").getAttribute("data-spec-session-landed"), c.state, `${c.name}: the line carries its own state`);
    if (c.state === "none") assert.doesNotMatch(await seen(o.page.locator("#session-spec-landed")), /0 updated/, "a known none is not 0 updated");
    assert.deepEqual(o.errors, []);
    await o.ctx.close();
  }
});

test("1440px: only an answered tool call is a look; failed, command-only and unknown orders each say their own reason", async () => {
  const cases: {
    name: string;
    actor: ReturnType<typeof actor>;
    state: string;
    looked: string;
    match: RegExp;
  }[] = [
    { name: "before", actor: actor(), state: "ok", looked: "before", match: /^Looked first: yes\./ },
    { name: "after", actor: actor({ firstAnswerAt: "2026-12-15T11:55:00.000Z", firstEditAt: "2026-12-15T11:50:00.000Z", lookedFirst: "after" }), state: "ok", looked: "after", match: /^Looked first: no\. The first recorded edit came first/ },
    { name: "failed-tool", actor: actor({ calls: { tool: { attempted: 1, answered: 0, failed: 1, unknown: 0 }, command: { attempted: 0, failed: 0, unknown: 0, unconfirmed: 0 } }, firstAnswerAt: undefined, lookedFirst: "no" }), state: "ok", looked: "no", match: /^Looked first: no\. No spec tool call was answered\.$/ },
    { name: "no-edit", actor: zeroActor(), state: "no-edit", looked: "no-edit", match: /^Looked first: unknown\. No confirmed edit is recorded, so there's nothing to compare\.$/ },
    { name: "command-only", actor: actor({ calls: { tool: { attempted: 0, answered: 0, failed: 0, unknown: 0 }, command: { attempted: 1, failed: 0, unknown: 0, unconfirmed: 1 } }, firstAnswerAt: undefined, lookedFirst: "unknown", why: "command-unconfirmed" }), state: "ok", looked: "unknown", match: /^Looked first: unknown\. Its command attempts' answers are never confirmed\.$/ },
    { name: "cut-record", actor: actor({ record: "incomplete", lookedFirst: "unknown", why: "record-cut" }), state: "unknown", looked: "unknown", match: /^Looked first: unknown\. The saved record is cut short\.$/ },
  ];
  for (const c of cases) {
    const o = await open(1440, { spec: () => okSpec(c.actor) });
    await openSpec(o);
    assert.equal(await attr(o.page, "data-spec-session-looked-first"), c.looked, c.name);
    assert.equal(await attr(o.page, "data-spec-session-state"), c.state, c.name);
    assert.match(await seen(o.page.locator("#session-spec-status")), c.match, c.name);
    if (c.name === "failed-tool") {
      assert.equal(await figure(o.page, "tool-calls").getAttribute("data-value"), "1");
      assert.equal(await figure(o.page, "tool-failed").getAttribute("data-value"), "1");
      assert.equal(await figure(o.page, "tool-answered").getAttribute("data-value"), "0");
      assert.doesNotMatch(await seen(o.page.locator("#session-spec-status")), /unknown/i, "a failed call is a call, but not an unknown");
    }
    if (c.name === "command-only") {
      assert.equal(await figure(o.page, "tool-calls").getAttribute("data-value"), "0");
      assert.equal(await figure(o.page, "command-attempts").getAttribute("data-value"), "1");
      assert.equal(await figure(o.page, "command-unconfirmed").getAttribute("data-value"), "1");
      assert.match(await seen(o.page.locator("#session-spec-figures")), /Spec tool calls 0/);
    }
    if (c.name === "no-edit") {
      assert.equal(await attr(o.page, "data-spec-session-zero-call"), "true");
      assert.equal(await o.page.locator("#session-spec-events").count(), 0);
      assert.match(await seen(o.page.locator("#session-spec-events-empty")), /No spec activity in this session's saved record\./);
      assert.equal(await figure(o.page, "tool-calls").getAttribute("aria-label"), "No spec tool calls.");
      assert.equal(await figure(o.page, "command-attempts").getAttribute("aria-label"), "No command attempts.");
      assert.equal(await figure(o.page, "draft-attempts").getAttribute("aria-label"), "No draft attempts.");
    }
    assert.deepEqual(o.errors, []);
    await o.ctx.close();
  }
});

test("1440px: a long timeline pages by 25, keeps the first answer and edit marked, and moves focus to the count", async () => {
  const o = await open(1440, { spec: () => okSpec(longActor(30)) });
  const { page } = o;
  await openSpec(o);
  assert.equal(await events(page).count(), 25, "the first page holds 25 events");
  assert.equal(await page.locator("#session-spec-shown").innerText(), "25 of 33 shown");
  assert.equal(await page.getByRole("button", { name: "Show 25 More", exact: true }).count(), 1);
  assert.equal(await page.locator('#session-spec-events [data-spec-first="answer"]').count(), 1);
  assert.equal(await page.locator('#session-spec-events [data-spec-first="edit"]').count(), 0, "the first edit is past the first page");
  await page.getByRole("button", { name: "Show 25 More", exact: true }).click();
  assert.equal(await events(page).count(), 33);
  assert.equal(await page.locator("#session-spec-shown").innerText(), "33 of 33 shown");
  assert.equal(await page.getByRole("button", { name: "Show 25 More", exact: true }).count(), 0);
  assert.equal(await focused(page.locator("#session-spec-shown")), true, "the last page puts focus on the count");
  assert.equal(await page.locator('#session-spec-events [data-spec-first="edit"]').count(), 1);
  const landing = page.locator('#session-spec-events [data-spec-event="landing"]');
  assert.equal(await landing.getAttribute("data-spec-landing-updated"), "neutral");
  assert.match(await seen(landing), /Landed by this chat.*No wording changed/);
  assert.equal(await page.locator("#session-spec [data-spec-event=edit]").count(), 1, "only the first confirmed edit is a row");
  assert.doesNotMatch(await seen(spec(page)), /chat-1\.jsonl|\/home\/you|\b§/);
  assert.deepEqual(o.errors, []);
  await o.ctx.close();
});

test("1440px: a local read that wasn't taken says Not read with why and draws no zero", async () => {
  const o = await open(1440, { spec: () => ({ read: "not-read", why: "This session's saved record is gone." }) });
  const { page } = o;
  await openSpec(o);
  assert.deepEqual(o.specReads, [PARENT_PATH]);
  assert.equal(await spec(page).getAttribute("data-spec-session-read"), "not-read");
  assert.equal(await page.locator("#session-spec-figures").count(), 0, "not-read is not a row of zeros");
  assert.equal(await page.locator("#session-spec [data-spec-session-tool-calls]").count(), 0);
  assert.match(await seen(spec(page)), /Not read\./);
  assert.match(await seen(spec(page)), /This session's saved record is gone\./);
  assert.doesNotMatch(await seen(spec(page)), /\b0 (calls|attempts|draft)/);
  assert.deepEqual(o.errors, []);
  await o.ctx.close();
});

test("1440px: a remote session's Spec tab asks this host nothing and says its files are on another device", async () => {
  const o = await open(1440, { path: REMOTE_PATH, mesh: true });
  const { page } = o;
  await openSpec(o);
  assert.deepEqual(o.specReads, [], "neither the local route nor the peer's /api/sessions/spec was asked");
  assert.equal(await spec(page).getAttribute("data-spec-session-read"), "not-read");
  assert.match(await seen(spec(page)), /Not read\./);
  assert.match(await seen(spec(page)), /This session's files are on another device\./);
  assert.equal(await page.locator("#session-spec-figures").count(), 0);
  assert.doesNotMatch(await seen(spec(page)), /\b0 (calls|attempts|draft)/);
  assert.deepEqual(o.errors, []);
  await o.ctx.close();
});

test("390px: Spec stays in the strip, reaches its tab, and its controls are full tap targets with no sideways scroll", async () => {
  const o = await open(390);
  const { page } = o;
  const strip = page.locator("#session-pane .session-tabs");
  await page.locator("#session-tab-spec").click();
  await until("the Spec read", async () => (await page.locator("#session-spec").getAttribute("data-spec-session-read")) === "ok");
  const tab = await page.locator("#session-tab-spec").boundingBox();
  const box = await strip.boundingBox();
  assert.ok(tab && box && tab.x >= box.x - 1 && tab.x + tab.width <= box.x + box.width + 1, "the Spec tab is scrolled into view in the strip");
  assert.equal((await page.locator("#session-pane .session-tabs [role=tab]").allInnerTexts()).length, 8);
  await noSideScroll(page);
  // The tab strip's own controls and the timeline's rows are full targets; the small ghost buttons
  // stay the app's existing size, so only what this tab adds is measured here.
  const tabHeights = await page.locator("#session-pane .session-tabs [role=tab]").evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().height)));
  assert.ok(tabHeights.length === 8 && tabHeights.every((h) => h >= 43), `the tab strip keeps full tab targets: ${tabHeights.join(",")}`);
  const rowHeights = await page.locator("#session-spec-events li[data-spec-event]").evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().height)));
  assert.ok(rowHeights.length > 0 && rowHeights.every((h) => h >= 43), `timeline rows are full targets: ${rowHeights.join(",")}`);
  await page.locator("#session-tab-session").click();
  await page.locator("#sharing-section").waitFor();
  const last = page.locator("#session-tabpanel .session-panel-scroll > *").last();
  assert.equal(await last.getAttribute("id"), "sharing-section");
  await noSideScroll(page);
  assert.equal(await page.getByRole("link", { name: "All Shares", exact: true }).count(), 1);
  assert.equal(await page.getByRole("button", { name: "Manage Checkout totals", exact: true }).count(), 1);
  // No al_2 surfaces in the session's Spec tab: these are project-level measures, not this tab's.
  await page.locator("#session-tab-spec").click();
  await until("the Spec read again", async () => (await page.locator("#session-spec").getAttribute("data-spec-session-read")) === "ok");
  const text = await seen(page.locator("#session-tabpanel"));
  for (const name of ["Specification condition", "Decision sources", "Named tests", "Compare"]) assert.doesNotMatch(text, new RegExp(name, "i"));
  await shot(page, "390-session-spec");
  assert.deepEqual(o.errors, []);
  await o.ctx.close();
});
