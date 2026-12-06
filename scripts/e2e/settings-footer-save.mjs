#!/usr/bin/env node
// E2E: Settings saves from the dialog's footer (§app.settings-dialog/save-bar).
//
// Drives a hermetic server — `pnpm run dev:hermetic` in THIS worktree, which serves the built app
// (`pnpm run build` first) on 4810 with PI_CODING_AGENT_DIR=<worktree>/.agent — through the
// playwright skill's own browser (start-browser.sh: an isolated Chromium on a freshly claimed CDP
// port, stopped at the end). Every write is checked on disk in that .agent, so the script refuses
// a server whose files live anywhere else (the real ~/.pi, another worktree's .agent).
//
//   pnpm run build && pnpm run dev:hermetic        # in one terminal
//   pnpm run e2e:settings-footer-save              # in another
//
// Env: SOVA_E2E_PORT (default 4810) when 4810 is held by another worktree's server and this one
// runs the same command on another port; SOVA_E2E_SHOTS, a folder for the footer screenshots.
// The playwright skill needs its node_modules (`npm ci` in .agents/skills/playwright/scripts, or a
// symlink to another checkout's).

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { tokenHeaders } from "../sova-token.mjs";

const ROOT = resolve(import.meta.dirname, "../..");
const AGENT = join(ROOT, ".agent");
const PORT = Number(process.env.SOVA_E2E_PORT ?? 4810);
const BASE = `http://127.0.0.1:${PORT}`;
const SHOTS = process.env.SOVA_E2E_SHOTS ?? null;
const SKILL = join(ROOT, ".agents/skills/playwright/scripts");

let passed = 0;
const failures = [];
/** With SOVA_E2E_SHOTS, a failed check leaves the page as it was in FAIL-<name>.png there. */
let failShot = async () => {};
/** One named check: a failure is recorded and the run goes on, so one report says everything. */
async function check(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  ok  ${name}`);
  } catch (err) {
    failures.push(name);
    try {
      await failShot(name);
    } catch {}
    console.log(`  FAIL ${name}\n       ${String(err?.message ?? err).split("\n").join("\n       ")}`);
  }
}
function assert(cond, message) {
  if (!cond) throw new Error(message);
}
const eq = (actual, expected, what) => assert(JSON.stringify(actual) === JSON.stringify(expected), `${what}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);

const api = async (path) => {
  const r = await fetch(`${BASE}${path}`, { headers: tokenHeaders(AGENT) });
  if (!r.ok) throw new Error(`GET ${path}: ${r.status}`);
  return r.json();
};
const readJson = (file) => JSON.parse(readFileSync(file, "utf8"));
const meshFile = join(AGENT, "sova", "peers.json");
/** This host's name as peers.json stores it (`self.label`). */
const meshLabelOnDisk = () => (existsSync(meshFile) ? (readJson(meshFile).self?.label ?? null) : null);

// ---- preflight: the server is this worktree's hermetic one ----
try {
  const d = await api("/api/settings/decisions");
  assert(d.file.startsWith(AGENT + "/"), `the server on ${PORT} writes ${d.file}, not into ${AGENT}: start this worktree's hermetic server (pnpm run dev:hermetic)`);
} catch (err) {
  console.error(`preflight: ${err.message}`);
  process.exit(2);
}
if (!existsSync(join(SKILL, "node_modules", "playwright"))) {
  console.error(`preflight: no playwright in ${SKILL}/node_modules — run npm ci there, or symlink another checkout's`);
  process.exit(2);
}

const skillRequire = createRequire(join(SKILL, "package.json"));
const { chromium } = skillRequire("playwright");
const started = execFileSync(join(SKILL, "start-browser.sh"), ["--headless"], { cwd: SKILL, stdio: ["ignore", "pipe", "pipe"] }).toString();
const cdpPort = /PW_PORT=(\d+)/.exec(started)?.[1];
if (!cdpPort) throw new Error(`start-browser.sh printed no PW_PORT:\n${started}`);
const browser = await chromium.connectOverCDP(`http://127.0.0.1:${cdpPort}`);

try {
  // The token on every request the page makes (the gate's header): no unlock screen to pass.
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: 1, colorScheme: "dark", extraHTTPHeaders: tokenHeaders(AGENT) });
  const page = await context.newPage();
  // The app's service worker serves the build it cached, not the one on disk: drop it first.
  await page.goto(`${BASE}/`);
  await page.evaluate(async () => {
    for (const r of (await navigator.serviceWorker?.getRegistrations?.()) ?? []) await r.unregister();
    for (const k of (await caches?.keys?.()) ?? []) await caches.delete(k);
  });
  await page.goto(`${BASE}/`);
  await page.reload();
  assert((await page.evaluate(() => innerWidth)) === 1280, "viewport width");

  const dialog = page.getByRole("dialog", { name: "Settings" });
  const foot = dialog.locator(".settings-foot");
  const footButton = (name) => foot.getByRole("button", { name, exact: true });
  const status = dialog.locator("#settings-foot-status");
  const tab = (name) => dialog.getByRole("tab", { name, exact: true });
  const panel = dialog.locator(".settings-panel");
  const openTab = async (name, ready) => {
    await tab(name).click();
    await ready.waitFor({ state: "visible", timeout: 20000 });
  };
  const hostInput = dialog.locator("#mesh-host-label");
  /** The first of your profiles in Settings → Profiles' list (the library is seeded on first read). */
  const firstMine = dialog.locator('ul[aria-label="Yours"] .profiles-pick').first();
  const profileName = dialog.locator("#profile-name");
  const neverTui =dialog.getByRole("checkbox", { name: "Never send TUI sessions" });
  /** A switch's input is drawn by its label (the box is visual only): click the label to move it. */
  const setSwitch = async (input, on) => {
    await input.waitFor({ state: "attached", timeout: 20000 });
    if ((await input.isChecked()) !== on) await input.locator("xpath=ancestor::label[1]").click();
    assert((await input.isChecked()) === on, "the switch moved");
  };

  const waitStatus = async (text) => {
    try {
      await page.waitForFunction(([t]) => document.querySelector("#settings-foot-status")?.textContent?.trim() === t, [text], { timeout: 20000 });
    } catch {
      throw new Error(`footer status: expected ${JSON.stringify(text)}, got ${JSON.stringify((await status.textContent())?.trim())}`);
    }
  };
  const gear = page.getByRole("button", { name: "Settings", exact: true }).first();
  const reopen = async () => {
    await gear.click();
    await dialog.waitFor({ state: "visible" });
  };
  /** Cancel closes at once: a hold, or anything else that keeps the dialog up, fails the wait. */
  const cancelCloses = async () => {
    await footButton("Cancel").click();
    await dialog.waitFor({ state: "hidden", timeout: 5000 });
  };
  /** A panel's fields are disabled until its settings are read: the value once they have been. */
  const readValue = async (input) => {
    await input.and(page.locator(":enabled")).waitFor({ timeout: 20000 });
    return input.inputValue();
  };
  const readChecked = async (input) => {
    await input.and(page.locator(":enabled")).waitFor({ state: "attached", timeout: 20000 });
    return input.isChecked();
  };
  const shot = async (name, locator = dialog) => {
    if (!SHOTS) return;
    mkdirSync(SHOTS, { recursive: true });
    await locator.screenshot({ path: join(SHOTS, `${name}.png`), animations: "disabled" });
  };

  if (SHOTS)
    failShot = async (name) => {
      mkdirSync(SHOTS, { recursive: true });
      await page.screenshot({ path: join(SHOTS, `FAIL-${name.slice(0, 20).replace(/[^a-z0-9]+/gi, "-")}.png`) });
    };
  await reopen();

  const decisionsFile = (await api("/api/settings/decisions")).file;
  const tuiOnDisk = () => (existsSync(decisionsFile) ? readJson(decisionsFile).neverSendTui : (null));

  console.log(`settings-footer-save e2e against ${BASE} (agent dir ${AGENT})`);

  // Every tab in the rail, in rail order, each with what its panel shows once it is up (taken from
  // the panel's own source). The first check holds this list to the rail itself, so a tab added,
  // renamed or moved fails here instead of going unvisited.
  const allTabs = [
    ["General", dialog.locator("#recent-count")],
    ["Models", dialog.locator(".model-policy-list")],
    ["Accounts", dialog.locator("#settings-accounts-title")],
    ["MCP Servers", dialog.locator("#settings-mcp-title")],
    ["Search", dialog.locator("#settings-search-title")],
    ["Extensions", dialog.locator("#settings-ext-title")],
    ["Alignment", panel.getByText("How the align mode plans with you.", { exact: true })],
    ["Profiles", firstMine],
    ["Overseer", dialog.locator(".overseer-advanced")],
    ["Notifications", dialog.locator("#settings-push-title")],
    ["Decisions", dialog.locator("#decisions-exclusions")],
    ["Summaries", dialog.locator("#settings-summaries-title")],
    ["Memory", dialog.locator("#settings-memory-title")],
    ["Organizations", dialog.locator("#settings-orgs-title")],
    ["Merge Queue", dialog.locator("#settings-mq-title")],
    ["Themes", dialog.getByRole("radiogroup", { name: "Dark theme", exact: true })],
    ["Mesh", hostInput],
    ["Public links", dialog.locator("#settings-public-links-title")],
    ["Outreach", dialog.locator("#outreach-heading")],
    ["Voice", dialog.locator("#voice-settings-title")],
    ["Experimental", panel.getByText("No experimental features right now.", { exact: true })],
  ];

  await check("the rail's tabs are exactly the tabs this script visits, in the same order", async () => {
    const rail = (await dialog.getByRole("tab").allTextContents()).map((n) => n.trim());
    eq(rail, allTabs.map(([name]) => name), "Settings tabs");
  });

  await check("no form has a Save bar: every tab's panel has no Save Changes or Discard Changes", async () => {
    for (const [name, ready] of allTabs) {
      await openTab(name, ready);
      if (name === "Summaries") await shot("dialog-summaries");
      for (const b of ["Save Changes", "Discard Changes"])
        eq(await panel.getByRole("button", { name: b }).count(), 0, `${name}: "${b}" buttons in the panel`);
    }
  });

  await check("clean: the footer offers Close only, and says nothing", async () => {
    await openTab("General", dialog.locator("#recent-count"));
    eq(await footButton("Close").count(), 1, "Close");
    eq(await footButton("Save Changes").count(), 0, "Save Changes");
    eq(await footButton("Discard Changes").count(), 0, "Discard Changes");
    eq((await status.textContent()).trim(), "", "status");
    await shot("footer-clean", foot);
    await shot("dialog-clean");
  });

  const tui0 = tuiOnDisk() ?? false;
  const label0 = (await api("/api/mesh/settings")).hostLabel;
  const label1 = `e2e-${Date.now().toString(36)}`;

  await check("dirty: edits on 2 tabs; the footer names both and reads Save Changes · Cancel", async () => {
    await openTab("Decisions", dialog.locator("#decisions-exclusions"));
    await setSwitch(neverTui, !tui0);
    await openTab("Mesh", hostInput);
    await hostInput.fill(label1);
    await waitStatus("Unsaved: Decisions, Mesh");
    const names = await foot.getByRole("button").allTextContents();
    eq(names.map((n) => n.trim()), ["Save Changes", "Cancel"], "footer buttons, left to right");
    assert(await footButton("Save Changes").isEnabled(), "Save Changes is enabled");
    await shot("footer-dirty", foot);
    await shot("dialog-dirty-mesh");
  });

  await check("Summaries tab: each form ends in its Stored in line, and its Reset to Defaults sits in its heading", async () => {
    await openTab("Summaries", dialog.locator("#settings-summaries-title"));
    // Two forms: Summary line and Session titles.
    for (const name of ["Summary line", "Session titles"]) {
      const form = dialog.getByLabel(name);
      await form.locator(".settings-delegate-file").waitFor({ state: "visible", timeout: 20000 });
      eq(await form.getByRole("button", { name: "Reset to Defaults" }).count(), 1, `${name}: Reset to Defaults`);
      const inHead = await form.locator(".settings-type-head").getByRole("button", { name: "Reset to Defaults" }).count();
      eq(inHead, 1, `${name}: Reset to Defaults sits in the section heading`);
    }
    await shot("dialog-summaries-dirty");
  });

  await check("Save from a third tab (General) writes both forms; the files on disk say so", async () => {
    await openTab("General", dialog.locator("#recent-count"));
    await footButton("Save Changes").click();
    await waitStatus("Saved Decisions and Mesh.");
    eq(tuiOnDisk(), !tui0, `neverSendTui in ${decisionsFile}`);
    eq(meshLabelOnDisk(), label1, `hostLabel in ${meshFile}`);
    eq(await footButton("Close").count(), 1, "Close is back");
    eq(await footButton("Save Changes").count(), 0, "Save Changes is gone");
    eq(await tab("General").getAttribute("aria-selected"), "true", "stayed on General");
  });

  await check("Cancel from a third tab closes at once, reverts every tab, and writes nothing", async () => {
    await openTab("Decisions", dialog.locator("#decisions-exclusions"));
    await setSwitch(neverTui, tui0);
    await openTab("Mesh", hostInput);
    await hostInput.fill(`${label1}-x`);
    await openTab("General", dialog.locator("#recent-count"));
    await waitStatus("Unsaved: Decisions, Mesh");
    await cancelCloses();
    await reopen();
    await waitStatus("");
    eq(await footButton("Close").count(), 1, "Close");
    eq(await footButton("Save Changes").count(), 0, "Save Changes");
    await openTab("Mesh", hostInput);
    eq(await readValue(hostInput), label1, "Mesh name");
    await openTab("Decisions", dialog.locator("#decisions-exclusions"));
    eq(await readChecked(neverTui), !tui0, "Decisions switch");
    eq(tuiOnDisk(), !tui0, "decisions file unchanged");
    eq(meshLabelOnDisk(), label1, "mesh file unchanged");
  });

  await check("an invalid form disables Save, and the footer names it", async () => {
    await openTab("Decisions", dialog.locator("#decisions-exclusions"));
    await setSwitch(neverTui, tui0);
    await openTab("Mesh", hostInput);
    await hostInput.fill("  ");
    await waitStatus("Mesh: This host needs a name.");
    assert(await footButton("Save Changes").isDisabled(), "Save Changes is disabled");
    eq(await dialog.locator("#mesh-host-label-error.field-error").allTextContents(), ["This host needs a name."], "the field says it inline too");
    await shot("footer-invalid", foot);
    await hostInput.fill(label1);
    await waitStatus("Unsaved: Decisions");
    assert(await footButton("Save Changes").isEnabled(), "Save Changes is enabled again");
    await cancelCloses();
    eq(tuiOnDisk(), !tui0, "decisions file unchanged");
    eq(meshLabelOnDisk(), label1, "mesh file unchanged");
    await reopen();
    await waitStatus("");
  });

  await check("a failing save: the others stay saved, the dialog opens the failed tab, and its banner says why", async () => {
    await page.route("**/api/settings/decisions", (route) =>
      route.request().method() === "PUT" ? route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "Injected failure" }) }) : route.fallback(),
    );
    const label2 = `${label1}-2`;
    await openTab("Decisions", dialog.locator("#decisions-exclusions"));
    await setSwitch(neverTui, tui0);
    await openTab("Mesh", hostInput);
    await hostInput.fill(label2);
    await openTab("General", dialog.locator("#recent-count"));
    await footButton("Save Changes").click();
    await waitStatus("Saved Mesh; Decisions failed.");
    eq(meshLabelOnDisk(), label2, "the mesh save stands");
    eq(tuiOnDisk(), !tui0, "the decisions file is unchanged");
    eq(await tab("Decisions").getAttribute("aria-selected"), "true", "the dialog is on Decisions");
    const banner = dialog.locator(".banner-error", { hasText: "Couldn't save the decision settings." });
    await banner.waitFor({ state: "visible", timeout: 5000 });
    assert((await banner.textContent()).includes("Injected failure."), "the banner quotes the server");
    eq(await neverTui.isChecked(), tui0, "the edit is kept");
    await shot("footer-failed", foot);
    await shot("dialog-failed");
    await page.unroute("**/api/settings/decisions");
    // An edit clears the failure; Save then writes it.
    await setSwitch(neverTui, !tui0);
    await setSwitch(neverTui, tui0);
    await waitStatus("Unsaved: Decisions");
    await footButton("Save Changes").click();
    await waitStatus("Saved Decisions.");
    eq(tuiOnDisk(), tui0, "the retry is written");
  });

  await check("Profiles' editor: an edit is a draft until the footer saves it, and Cancel brings the saved value back", async () => {
    await openTab("Profiles", firstMine);
    const shown = (await firstMine.locator(".profiles-pick-title").textContent()).trim();
    await firstMine.click();
    await profileName.waitFor({ state: "visible", timeout: 20000 });
    eq(await profileName.inputValue(), shown, "the picked profile is in the editor");
    // Where its name is saved: the session half's label in your file, else the library profile's name.
    const listing = await api("/api/profiles");
    const row = listing.joined.find((x) => x.group === "yours" && x.name === shown);
    assert(row, `${shown} is one of yours in GET /api/profiles`);
    const nameOnDisk = row.session
      ? () => readJson(listing.yoursFile).profiles.find((p) => p.id === row.session.id)?.label
      : () => readJson(listing.library.file).profiles.find((p) => p.id === row.libraryId)?.name;
    const file = row.session ? listing.yoursFile : listing.library.file;
    // Not what an earlier run saved: the edit must make the form dirty.
    const custom = `E2E ${Date.now().toString(36)}`;
    await profileName.fill(custom);
    await waitStatus("Unsaved: Profiles");
    await footButton("Save Changes").click();
    await waitStatus("Saved Profiles.");
    eq(nameOnDisk(), custom, `the profile's name in ${file}`);
    await profileName.fill(`${custom} x`);
    await waitStatus("Unsaved: Profiles");
    eq(nameOnDisk(), custom, "the file is unchanged");
    await cancelCloses();
    eq(nameOnDisk(), custom, "Cancel leaves the file as saved");
    await reopen();
    await waitStatus("");
    await openTab("Profiles", firstMine);
    const titles = dialog.locator('ul[aria-label="Yours"] .profiles-pick-title');
    assert(!(await titles.allTextContents()).some((t) => t.trim() === `${custom} x`), "the cancelled name is not in the list");
    await dialog.locator('ul[aria-label="Yours"] .profiles-pick').filter({ has: page.locator(".profiles-pick-title", { hasText: new RegExp(`^\\s*${custom}\\s*$`) }) }).click();
    await profileName.waitFor({ state: "visible", timeout: 20000 });
    eq(await profileName.inputValue(), custom, "Cancel brings the saved value back");
    await waitStatus("");
    eq(nameOnDisk(), custom, "reading it wrote nothing");
  });

  await check("Esc and the scrim with unsaved edits hold the close and ask; Keep Editing keeps the edit, Discard and Close drops it", async () => {
    const saved = meshLabelOnDisk();
    const held = `${label1}-held`;
    const hold = dialog.locator(".settings-close-held");
    const asked = async () => {
      await hold.getByText("Your Mesh changes aren't saved.", { exact: true }).waitFor({ state: "visible", timeout: 5000 });
      eq(await hold.getByText("Save them, or discard them and close.", { exact: true }).count(), 1, "what the hold says to do");
      assert(await dialog.isVisible(), "the dialog stays open");
      eq(await tab("Mesh").getAttribute("aria-selected"), "true", "it brings the edit's tab forward");
    };
    await openTab("Mesh", hostInput);
    await hostInput.fill(held);
    await waitStatus("Unsaved: Mesh");

    await openTab("General", dialog.locator("#recent-count"));
    await tab("General").focus();
    await page.keyboard.press("Escape");
    await asked();
    await shot("dialog-close-held");
    await hold.getByRole("button", { name: "Keep Editing", exact: true }).click();
    await hold.waitFor({ state: "hidden", timeout: 5000 });
    assert(await dialog.isVisible(), "Keep Editing leaves the dialog open");
    await waitStatus("Unsaved: Mesh");
    eq(await hostInput.inputValue(), held, "Keep Editing keeps the edit");
    eq(meshLabelOnDisk(), saved, "the hold wrote nothing");

    await openTab("General", dialog.locator("#recent-count"));
    await page.locator(".scrim:has(+ .settings-modal)").click({ position: { x: 4, y: 4 } });
    await asked();
    await hold.getByRole("button", { name: "Discard and Close", exact: true }).click();
    await dialog.waitFor({ state: "hidden", timeout: 5000 });
    eq(meshLabelOnDisk(), saved, "Discard and Close wrote nothing");

    await reopen();
    await waitStatus("");
    await openTab("Mesh", hostInput);
    eq(await readValue(hostInput), saved, "the edit is gone after reopening");
    await footButton("Close").click();
    await dialog.waitFor({ state: "hidden", timeout: 5000 });
  });

  await check("folded (390px): status and Cancel share a line, Save Changes the next at the trailing edge; every button inside the sheet", async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    assert((await page.evaluate(() => innerWidth)) === 390, "viewport width 390");
    // Folded, the gear lives in the foot bar's sheet (§app.insights/sidebar-foot-phone).
    await page.locator(".sidebar-footbar").click();
    await page.getByRole("dialog", { name: /^Hosts, usage/ }).getByRole("button", { name: "Settings", exact: true }).click();
    await dialog.waitFor({ state: "visible" });
    const saved = meshLabelOnDisk();
    await openTab("Mesh", hostInput);
    await hostInput.fill(`${label1}-phone`);
    await waitStatus("Unsaved: Mesh");
    const box = await foot.boundingBox();
    const at = {};
    for (const name of ["Save Changes", "Cancel"]) {
      const b = await footButton(name).boundingBox();
      assert(b && box && b.x >= box.x && b.x + b.width <= box.x + box.width + 0.5, `${name} fits the footer`);
      assert(b.height >= 44, `${name} is a 44px target (${b.height}px)`);
      at[name] = b;
    }
    const line = await status.boundingBox();
    assert(at["Cancel"].y + at["Cancel"].height <= at["Save Changes"].y, "Cancel is on the line above Save Changes");
    assert(line.y < at["Cancel"].y + at["Cancel"].height && line.y + line.height > at["Cancel"].y, "the status shares Cancel's line");
    assert(Math.abs(at["Save Changes"].x + at["Save Changes"].width - (box.x + box.width - 16)) < 1, "Save sits at the trailing edge");
    await shot("footer-dirty-folded", foot);
    await cancelCloses();
    eq(meshLabelOnDisk(), saved, "Cancel wrote nothing");
  });
} finally {
  try {
    await browser.close();
  } catch {}
  try {
    execFileSync(join(SKILL, "stop-browser.sh"), [], { cwd: SKILL, env: { ...process.env, PW_PORT: cdpPort }, stdio: "ignore" });
  } catch {}
}

console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length) {
  for (const f of failures) console.log(`  - ${f}`);
  process.exit(1);
}
