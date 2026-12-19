// Run: pnpm test:int -- server/settings-browser.integration.test.ts
// The harness (build, throwaway server, Chrome, short temp dir, cookie sign-in) is
// forms-browser.test.helper.ts, shared by every area file of the "forms" group.
// Settings in a real browser (§app.settings-dialog/save-bar), against a throwaway server
// (server/testing/hermetic-server.ts) serving this tree's frontend, built fresh into the scratch root
// (a stale dist/ would test old code). Per tab: the dialog opens clean; an edit says "Unsaved: <form>";
// Save Changes says "Saved <form>."; a reload and reopen shows the value; an invalid box is red, keeps
// what was typed, the footer names the form and Save waits; Reset to Defaults leaves no red box and
// saves; a reload shows the default. The forms' every field is src/lib/settings-forms-roundtrip.test.ts
// (unit) and every route server/settings-roundtrip.integration.test.ts: this file is the seams between
// them (the boxes, the footer, the reload), which only a browser sees.
// In the "forms" slow group (scripts/test-groups.mjs): a landing runs it only when form code changes.
// Chrome is found as the tour tests find it (discoverTourBrowser): none installed fails.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { before, describe, test } from "node:test";
import type { Page } from "playwright-core";
import { assertOwnRepo, formsBrowser, isRed, keepsFocus, typeInto, until as untilSeen } from "./forms-browser.test.helper";

const h = formsBrowser();
const skip = h.skip;
let page: Page;
let s: typeof h.s;
// After the harness's own before (registered first): its server and page, and one helper profile
// of yours for the Profiles tests (Sova creates none of its own).
const route = (model: string, effort: string) => ({ primary: { backend: "claude-code", model, effort }, fallback: null });
before(() => {
  ({ page, s } = h);
  if (!s) return;
  const delegate = { planning: route("claude-opus-5-5", "high"), investigation: route("claude-opus-5-5", "medium"), routine: route("claude-opus-5-5", "medium"), complex: route("claude-opus-5-5", "high") };
  writeFileSync(join(s.agentDir, "subagent-profiles.json"), JSON.stringify({ version: 1, profiles: [{ id: "mine", name: "Mine", delegate, teams: null, members: null, specWriter: null }] }));
});

const NAMES: Record<string, string> = { general: "General", models: "Models", alignment: "Alignment", profiles: "Profiles", overseer: "Overseer", notifications: "Notifications", decisions: "Decisions", summaries: "Summaries", memory: "Memory", organizations: "Hand-off defaults", mesh: "Mesh", "public-links": "Public links" };
/** The Settings dialog (the close-hold asks in a dialog of its own). */
const dialog = () => page.locator('[role="dialog"]:has(#settings-foot-status)');
const status = async () => ((await page.locator("#settings-foot-status").textContent()) ?? "").replace(/\s+/g, " ").trim();
const saveButton = () => dialog().getByRole("button", { name: "Save Changes", exact: true });
/** Polls until `check` holds, else fails saying what the footer last read. */
const until = (what: string, check: () => Promise<boolean>, timeoutMs = 15_000) => untilSeen(what, check, timeoutMs, async () => `footer: "${await status()}"`);
const statusIs = (want: string | RegExp) => until(`footer reads ${want}`, async () => (typeof want === "string" ? (await status()) === want : want.test(await status())));

/** A fresh page load (every draft forgotten), Settings open on `tab`, its forms loaded and clean. */
async function open(tab: string, ready: () => ReturnType<Page["locator"]>): Promise<void> {
  // A real load: a hash change alone keeps the page, its drafts and its last "Saved".
  await page.goto("about:blank");
  await page.goto(`${s.base}/#/settings/${tab}`);
  await dialog().waitFor({ timeout: 30_000 });
  await dialog().getByRole("tab", { name: NAMES[tab], exact: true }).or(dialog().locator("nav").getByRole("button", { name: NAMES[tab], exact: true })).first().click();
  await ready().first().waitFor({ state: "attached", timeout: 15_000 });
  await statusIs("No unsaved changes.");
  assert.equal(await saveButton().count(), 0, `${tab}: Save Changes shows on a clean dialog`);
  assert.equal(await dialog().locator('[aria-invalid="true"]').count(), 0, `${tab}: a red box on a clean dialog`);
}
async function save(label: string): Promise<void> {
  await statusIs(`Unsaved: ${label}`);
  assert.equal(await saveButton().isDisabled(), false, `${label}: Save Changes is disabled on a valid edit`);
  await saveButton().click();
  await statusIs(`Saved ${label}.`);
}
/** A box typed into: it keeps the text, goes red, the footer names the form, and Save waits.
    `keys`: typed key by key (what freezes a box that holds a number, not text: D2, D2b). */
async function refused(box: ReturnType<Page["locator"]>, text: string, label: string, keys = false): Promise<void> {
  if (keys) {
    await box.fill("");
    await box.pressSequentially(text);
  } else await box.fill(text);
  await until(`${label}: "${text}" turns its box red`, async () => (await box.getAttribute("aria-invalid")) === "true");
  assert.equal(await box.inputValue(), text, `${label}: the box doesn't keep "${text}" as typed`);
  const said = await status();
  assert.match(said, new RegExp(label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), `${label}: the footer doesn't name the form: "${said}"`);
  assert.equal(await saveButton().isDisabled(), true, `${label}: Save Changes is enabled over "${text}"`);
}
/** A checkbox, or a Settings kit switch row (role="switch", src/components/form/rows.tsx): either is checked or not. */
const checkbox = (label: string | RegExp) => dialog().getByRole("checkbox", { name: label }).or(dialog().getByRole("switch", { name: label }));
const box = (sel: string) => dialog().locator(sel);
/** A group's Reset to Defaults: in the Overseer group's fieldset, else beside its section heading. */
const resetIn = (heading: string) =>
  dialog().locator(`fieldset:has(> legend:text-is("${heading}")), .settings-type-head:has(h3:text-is("${heading}"))`).getByRole("button", { name: "Reset to Defaults" }).first();
/** A switch: the box is drawn by its label (visually hidden), so it is clicked through it. */
async function setSwitch(label: string | RegExp, on: boolean): Promise<void> {
  const c = checkbox(label);
  // What the user clicks: the switch's label (the box itself is drawn off-screen).
  if ((await c.isChecked()) !== on) await c.evaluate((e) => ((e.closest("label") as HTMLElement | null) ?? (e as HTMLElement)).click());
  await until(`the switch ${label} moves`, async () => (await c.isChecked()) === on);
  assert.equal(await c.isChecked(), on, `the switch ${label} didn't move`);
}

describe("Settings in a browser: edit, save, reload, invalid, reset", { timeout: 280_000, skip }, () => {
  test("Overseer: a limit up to 1000 saves (D1); a half-typed or too-large box stays red as typed (D2); over-long notes wait (D5); Reset to Defaults recovers", async () => {
    const cap = () => box("#overseer-cap-concurrentSessions");
    await open("overseer", cap);
    await cap().fill("600");
    await save("Overseer");
    await open("overseer", cap);
    assert.equal(await cap().inputValue(), "600");
    for (const t of ["", "1e", "-5", "1.5", "1001", "a5"]) await refused(cap(), t, "Overseer");
    for (const t of ["-3", "2.5", "1e"]) await refused(cap(), t, "Overseer", true);
    // The co-worker's report: Reset to Defaults over a red box leaves no red box and saves.
    await resetIn("Limits").click();
    await until("Reset to Defaults clears every red box", async () => (await dialog().locator('[aria-invalid="true"]').count()) === 0);
    assert.equal(await cap().inputValue(), "10");
    await save("Overseer");
    await open("overseer", cap);
    assert.equal(await cap().inputValue(), "10");
    assert.equal(await resetIn("Limits").isDisabled(), true, "Limits' Reset to Defaults is enabled at the defaults (D4)");
    await refused(box("#overseer-notes"), "n".repeat(8001), "Overseer");
  });

  test("Overseer on the form kit: each bad box shows one sentence in the shared words, long text keeps whole with its 'n / most', a quick action saves and reloads", async () => {
    const cap = () => box("#overseer-cap-concurrentSessions");
    await open("overseer", cap);
    for (const [t, how] of [["a5", "keys"], ["-", "keys"], ["1e", "fill"], ["", "fill"], ["1001", "paste"]] as const) {
      await typeInto(cap(), t, how);
      assert.equal(await isRed(cap(), t, "Running at once"), "Running at once must be a whole number from 0 to 1,000.");
      assert.equal(await saveButton().isDisabled(), true, `Save Changes is enabled over "${t}"`);
    }
    await typeInto(cap(), "12", "keys");
    await until("a valid limit clears its red", async () => (await cap().getAttribute("aria-invalid")) === null);
    // A new quick action: a pasted 41-character label stays whole, red, counted; blank says it can't be.
    await dialog().getByRole("button", { name: "Add Quick Action" }).click();
    const label = () => dialog().locator('input[id^="overseer-qa-label-"]').last();
    const n = Number((await label().getAttribute("id"))!.split("-").pop()) + 1;
    await typeInto(label(), "L".repeat(41), "paste");
    assert.equal(await isRed(label(), "L".repeat(41), "quick action label"), `Quick action ${n}'s label can be at most 40 characters.`);
    assert.equal(await page.locator(`#${await label().getAttribute("id")}-count`).textContent(), "41 / 40");
    assert.equal(await saveButton().isDisabled(), true);
    await typeInto(label(), "", "fill");
    assert.equal(await isRed(label(), "", "quick action label"), `Quick action ${n}'s label can't be empty.`);
    await typeInto(label(), "Ship it", "keys");
    const prompt = () => box(`#overseer-qa-prompt-${n - 1}`);
    await typeInto(prompt(), "Land what's ready.", "fill");
    // Notes and extra instructions over 8,000: whole, red, counted; Save waits.
    for (const id of ["#overseer-notes", "#overseer-extra-prompt"]) {
      if (id === "#overseer-extra-prompt") await dialog().locator(".overseer-advanced > summary").click();
      await typeInto(box(id), "n".repeat(8001), "paste");
      await isRed(box(id), "n".repeat(8001), id);
      assert.equal(await page.locator(`${id}-count`).textContent(), "8,001 / 8,000");
      assert.equal(await saveButton().isDisabled(), true, `Save Changes is enabled over ${id} at 8,001`);
      await typeInto(box(id), "", "fill");
    }
    await save("Overseer");
    await open("overseer", cap);
    assert.equal(await cap().inputValue(), "12");
    assert.equal(await dialog().locator('input[id^="overseer-qa-label-"]').count(), 0, "a saved quick action reopens folded");
    await dialog().getByRole("button", { name: "Edit Ship it" }).click();
    assert.equal(await label().inputValue(), "Ship it");
    assert.equal(await prompt().inputValue(), "Land what's ready.");
  });

  test("Models: a provider switch and its At once box save together; a half-typed At once is red", async () => {
    const zai = () => dialog().getByLabel("Requests at once for zai", { exact: true });
    await open("models", zai);
    await refused(zai(), "1e", "Request limits");
    await zai().fill("7");
    await setSwitch("Allow subagents to use zai", false);
    await statusIs("Unsaved: Models, Request limits");
    await saveButton().click();
    await statusIs("Saved Models and Request limits.");
    await open("models", zai);
    assert.equal(await zai().inputValue(), "7");
    assert.equal(await checkbox("Allow subagents to use zai").isChecked(), false);
  });

  test("General: Updates' switches save and reload", async () => {
    const auto = () => checkbox("Check for updates automatically");
    await open("general", auto);
    await setSwitch("Check for updates automatically", false);
    await save("Updates");
    await open("general", auto);
    assert.equal(await auto().isChecked(), false);
  });

  test("General: Sessions in Recent saves as typed and, on leaving, repairs to the nearest count it can show, saying so", async () => {
    // The operator's exception to "keep it red" (no Save: it is this browser's own setting).
    const recent = () => box("#recent-count");
    await open("general", recent);
    for (const [typed, fixed] of [["7.5", "8"], ["0", "3"], ["999", "20"], ["7.4", "7"]] as const) {
      await recent().fill("");
      await recent().pressSequentially(typed);
      await recent().press("Tab");
      await until(`"${typed}" becomes ${fixed} on leaving`, async () => (await recent().inputValue()) === fixed);
      await until(`the repair to ${fixed} is announced`, async () => (await page.getByText(`Recent shows ${fixed} sessions.`).count()) > 0);
      assert.equal(await saveButton().count(), 0, "Sessions in Recent never holds Save");
    }
    await open("general", recent);
    assert.equal(await recent().inputValue(), "7", "a reload keeps the repaired count");
  });

  test("Profiles: a pasted 60-character name stays whole and red with its count, Save waits, and shortening it clears that (D10)", async () => {
    // The Subagents tab's rows are Profiles' Models part now (§chat.subagent-profiles/settings).
    const row = (name: string) => box(".profiles-pick").filter({ hasText: name });
    await open("profiles", () => row("Mine"));
    await row("Mine").first().click();
    const name = box("#profile-name");
    await until("Mine is in the editor", async () => (await name.inputValue()) === "Mine");
    const sixty = "P".repeat(60);
    await name.fill("");
    await name.focus();
    // A paste is one text insertion (a box's maxlength would cut it to 48 here).
    await page.keyboard.insertText(sixty);
    await until("the 60-character name turns its box red", async () => (await name.getAttribute("aria-invalid")) === "true");
    assert.equal(await name.inputValue(), sixty, "the pasted name was cut");
    assert.equal(((await box("#profile-name-count").textContent()) ?? "").trim(), "60 / 48");
    assert.match(await status(), /Profiles/, "the footer names Profiles");
    assert.equal(await saveButton().isDisabled(), true, "Save Changes is enabled over a 60-character name");
    await name.fill("P".repeat(48));
    await until("a 48-character name clears the red box", async () => (await name.getAttribute("aria-invalid")) === null);
    assert.equal(((await box("#profile-name-count").textContent()) ?? "").trim(), "48 / 48");
    await save("Profiles");
    await open("profiles", () => row("P".repeat(48)));
    await row("P".repeat(48)).first().click();
    await until("the saved name reads back", async () => (await box("#profile-name").inputValue()) === "P".repeat(48));
  });

  test("Profiles → Models → Teams: a cleared or 'abc' Wrap-up context % stays as typed and red; Save waits (D14)", async () => {
    // The test above renamed Mine; either name is the same library half.
    const mine = () => box(".profiles-pick").filter({ hasText: /^(Mine|P{48})/ });
    await open("profiles", mine);
    await mine().first().click();
    await until("Mine is in the editor", async () => /^(Mine|P{48})$/.test(await box("#profile-name").inputValue()));
    await dialog().getByRole("button", { name: "Monitor", exact: true }).click();
    const choose = dialog().getByRole("button", { name: "Choose Models" });
    if (await choose.count()) await choose.first().click();
    const pct = box('[id$="-contextPct"]').first();
    await pct.waitFor({ timeout: 15_000 });
    for (const f of ["contextPct", "everyMinutes"]) await keepsFocus(box(`[id$="-${f}"]`).first(), `Teams' ${f}`);
    await keepsFocus(box("#profile-name"), "Profiles' name");
    for (const t of ["", "abc", "1.", "500"]) await refused(pct, t, "Profiles");
    for (const t of ["-3", "2.5"]) await refused(pct, t, "Profiles", true);
  });

  test("Merge Queue: a bad time limit stays as typed and red, holds Save to master and the close; what's committed is what's on screen (D13)", async () => {
    // A throwaway project with one declared check (10 min), registered as the operator adds a folder.
    const repo = join(s.work, "mq-repo");
    mkdirSync(join(repo, ".sova"), { recursive: true });
    const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { cwd: repo, encoding: "utf8" });
    git("init", "-q", "-b", "master");
    writeFileSync(join(repo, ".sova", "project.json"), `${JSON.stringify({ version: 1, merge: { target: "master", push: false, checks: [{ id: "unit", label: "Unit tests", run: ["true"], timeout: 600 }] } }, null, 2)}\n`);
    git("add", "-A");
    git("commit", "-q", "-m", "init");
    assertOwnRepo(repo);
    const res = await fetch(`${s.base}/api/projects`, { method: "POST", headers: { "x-sova-token": s.token, "content-type": "application/json", origin: s.base, "sec-fetch-site": "same-origin" }, body: JSON.stringify({ root: repo }) });
    assert.equal(res.status, 201, await res.clone().text());
    const pid = ((await res.json()) as { project: { id: string } }).project.id;
    await page.goto("about:blank");
    await page.goto(`${s.base}/#/settings/merge-queue/${pid}`);
    const minutes = dialog().getByRole("textbox", { name: "Unit tests: time limit in minutes" });
    await minutes.waitFor({ timeout: 30_000 });
    assert.equal(await minutes.inputValue(), "10");
    await keepsFocus(minutes, "Merge Queue's time limit", "1x2");
    const saveTo = dialog().getByRole("button", { name: "Save to master…" });
    const typeIn = async (t: string, keys: boolean) => {
      await minutes.fill("");
      if (keys) await minutes.pressSequentially(t);
      else await minutes.fill(t);
    };
    for (const [t, keys] of [["99999", false], ["1e", true], ["1.", true], ["2.5", true], ["-3", true], ["0", false], ["31", false], ["", false], ["-", true]] as const) {
      await typeIn(t, keys);
      // The box's one sentence is the shared rule's (shared/form-rules.ts), and the save row says the same.
      const said = await isRed(minutes, t, "Unit tests' time limit");
      assert.equal(said, "Unit tests: the time limit in minutes must be a whole number from 1 to 30.");
      await until(`"${t}": the save row says what the box says`, async () => ((await dialog().locator("#mqs-save-problem").textContent({ timeout: 500 })) ?? "").trim() === said, 5_000);
      assert.equal(await saveTo.isDisabled(), true, `Save to master… is enabled over "${t}"`);
    }
    // The bad box is unsaved work: the dialog's close asks first.
    await dialog().locator(".settings-foot").getByRole("button", { name: /^(Close|Cancel)$/ }).click();
    await until("closing over a bad time limit asks first", async () => (await page.getByRole("button", { name: "Discard and Close" }).count()) > 0);
    await page.keyboard.press("Escape");
    await typeIn("12", false);
    await until("12 is a time limit", async () => (await minutes.getAttribute("aria-invalid")) !== "true");
    await saveTo.click();
    await until("the confirm lists the change on screen", async () => (await dialog().getByText("Unit tests: time limit 12 min").count()) > 0);
    await dialog().getByRole("button", { name: "Save to master", exact: true }).click();
    await until("master has the commit", async () => JSON.parse(git("show", "master:.sova/project.json")).merge.checks[0].timeout === 720, 30_000);
  });

  test("Alignment: a switch saves and reloads", async () => {
    const draw = () => checkbox("Draw when it helps");
    await open("alignment", draw);
    await setSwitch("Draw when it helps", true);
    await save("Alignment");
    await open("alignment", draw);
    assert.equal(await draw().isChecked(), true);
  });

  test("Notifications: a kind's switch saves and reloads", async () => {
    const kind = () => checkbox(/^Subagent error/);
    await open("notifications", kind);
    await setSwitch(/^Subagent error/, true);
    await save("Phone Notifications");
    await open("notifications", kind);
    assert.equal(await kind().isChecked(), true);
  });

  test("Decisions: a switch saves; a folder that isn't a full path waits", async () => {
    const tui = () => checkbox("Never send TUI sessions");
    await open("decisions", tui);
    await setSwitch("Never send TUI sessions", true);
    await save("Decisions");
    await open("decisions", tui);
    assert.equal(await tui().isChecked(), true);
    await box("#decisions-exclusions").fill("relative/path");
    await until("Decisions' problem in the footer", async () => /Decisions/.test(await status()));
    assert.equal(await saveButton().isDisabled(), true);
  });

  test("Summaries: Session titles' minutes save, a half-typed one is red as typed, Reset to Defaults recovers", async () => {
    const interval = () => box("#session-titles-interval");
    await open("summaries", interval);
    await interval().fill("10");
    await save("Session titles");
    await open("summaries", interval);
    assert.equal(await interval().inputValue(), "10");
    for (const t of ["", "1e", "0", "1441"]) await refused(interval(), t, "Session titles");
    for (const t of ["-3", "2.5", "1e"]) await refused(interval(), t, "Session titles", true);
    await resetIn("Session titles").click();
    await until("Reset to Defaults clears every red box", async () => (await dialog().locator('[aria-invalid="true"]').count()) === 0);
    await save("Session titles");
    await open("summaries", interval);
    assert.equal(await interval().inputValue(), "5");
    assert.equal(await resetIn("Session titles").isDisabled(), true, "Session titles' Reset to Defaults is enabled at the defaults");
  });

  test("Memory: a summary size saves, and Reset to Defaults puts it back", async () => {
    const size = () => box("#memory-size-zoomable");
    await open("memory", size);
    await size().selectOption("64");
    await save("Memory");
    await open("memory", size);
    assert.equal(await size().inputValue(), "64");
    await resetIn("Summary size").click();
    await save("Memory");
    await open("memory", size);
    assert.equal(await size().inputValue(), "32");
  });

  test("every box this file drives keeps its element and focus while typed key by key (a rebuilt box loses every key after the first: W1-D1)", async () => {
    const boxes: [string, string, () => ReturnType<Page["locator"]>][] = [
      ["overseer", "Running at once", () => box("#overseer-cap-concurrentSessions")],
      ["overseer", "Standing notes", () => box("#overseer-notes")],
      ["models", "zai's At once", () => dialog().getByLabel("Requests at once for zai", { exact: true })],
      ["general", "Sessions in Recent", () => box("#recent-count")],
      ["decisions", "Exclusions", () => box("#decisions-exclusions")],
      ["summaries", "Session titles' minutes", () => box("#session-titles-interval")],
      ["mesh", "the host's name", () => box("#mesh-host-label")],
    ];
    for (const [tab, what, get] of boxes) {
      await open(tab, get);
      await keepsFocus(get(), what);
    }
    // Hand-off defaults: each number box, the photo boxes (W1-D1) included.
    const labels = ["Message limit", "Per message", "Largest photo (MB)", "Per conversation", "Largest file (MB)"];
    await open("organizations", () => dialog().getByRole("textbox", { name: /^Message limit/ }));
    for (const l of labels) await keepsFocus(dialog().getByRole("textbox", l === "Message limit" ? { name: /^Message limit/ } : { name: l, exact: true }), `Hand-off defaults' ${l}`, "12");
  });

  test("Hand-off defaults: the message limit saves; out of range is red as typed", async () => {
    const limit = () => dialog().getByRole("textbox", { name: /^Message limit/ });
    await open("organizations", limit);
    await limit().fill("100");
    await save("Hand-off defaults");
    await open("organizations", limit);
    assert.equal(await limit().inputValue(), "100");
    for (const t of ["", "0", "1001", "1e"]) await refused(limit(), t, "Hand-off defaults");
    for (const t of ["-3", "2.5", "1e"]) await refused(limit(), t, "Hand-off defaults", true);
  });

  test("Mesh: the host's name saves; a blank one waits", async () => {
    const name = () => box("#mesh-host-label");
    await open("mesh", name);
    await name().fill("test-box");
    await save("Mesh");
    await open("mesh", name);
    assert.equal(await name().inputValue(), "test-box");
    await name().fill("");
    await until("Mesh's problem in the footer", async () => /Mesh|name/.test(await status()));
    assert.equal(await saveButton().isDisabled(), true);
  });

  test("Public links: Log visitors saves and reloads", async () => {
    const log = () => checkbox(/^Log visitors/);
    await open("public-links", log);
    await setSwitch(/^Log visitors/, true);
    await save("Visitor logging");
    await open("public-links", log);
    assert.equal(await log().isChecked(), true);
  });
});

// The update dot, driven from what the page is told: GET /api/updates answered as the server does, with
// `available` forced. The gear, the General tab and the Updates heading read one answer, so each case
// checks all three, by their accessible names as Chrome computes them, after the section has drawn that
// same answer (its running line), so "no dot" is never read before the answer arrived.
describe("Settings in a browser: the update dot", { timeout: 120_000, skip }, () => {
  async function told(available: boolean): Promise<void> {
    await page.route("**/api/updates", async (r) => {
      const res = await r.fetch();
      await r.fulfill({ response: res, json: { ...(await res.json()), available } });
    });
    await page.goto("about:blank");
    await page.goto(`${s.base}/#/settings/general`);
    await dialog().locator(`section[aria-labelledby="settings-updates-title"] .settings-updates-running`).waitFor({ timeout: 30_000 });
  }
  /** The sidebar foot's gear (the Resource monitor button beside it shares its class). */
  const gear = () => page.locator('.sidebar-settings[aria-label^="Settings"]');
  const rail = () => dialog().getByRole("tablist", { name: "Settings sections" });
  const heading = () => dialog().locator("#settings-updates-title");

  test("an update available: the gear, the General tab and the Updates heading carry the dot, and the gear and tab say why", async () => {
    try {
      await told(true);
      await until("the gear's name says it", async () => (await gear().getAttribute("aria-label")) === "Settings · update available");
      assert.equal(await gear().locator(".update-dot").isVisible(), true, "no dot on the gear");
      const tab = rail().getByRole("tab", { name: "General · update available", exact: true });
      assert.equal(await tab.count(), 1, "the General tab isn't named \"General · update available\"");
      assert.equal(await tab.locator(".update-dot").isVisible(), true, "no dot on the General tab");
      assert.equal(await rail().locator(".update-dot").count(), 1, "a dot on a tab other than General");
      assert.equal(await heading().locator(".update-dot").isVisible(), true, "no dot on the Updates heading");
      // The dots are drawn, never read: the heading keeps its own name.
      assert.equal(await dialog().getByRole("heading", { name: "Updates · this machine", exact: true }).count(), 1);
    } finally {
      await page.unroute("**/api/updates");
    }
  });

  test("no update available: no dot anywhere, and the gear and General tab carry their plain names", async () => {
    try {
      await told(false);
      assert.equal(await gear().getAttribute("aria-label"), "Settings");
      assert.equal(await page.locator(".update-dot").count(), 0, "a dot shows with no update");
      assert.equal(await rail().getByRole("tab", { name: "General", exact: true }).count(), 1, "the General tab's name isn't plain \"General\"");
    } finally {
      await page.unroute("**/api/updates");
    }
  });
});
