// Run: pnpm test -- src/lib/profiles-user-action.browser.test.ts
// Settings → Profiles' user-action imports (scripts/user-action-imports.json): the Starts tab body
// (./profiles-starts-body) and the open-row worker details (./profiles-worker-details) load only after their clicks,
// or on mount at the way-in addresses that open them directly (the Starts section address
// #/settings/profiles/section/starts, and the Spec writer address #/settings/profiles/section/spec).
// Mounts the real screen (ProfilesSettingsSection) through Solid's universal renderer over the shared unit DOM shim
// (src/lib/test-dom-shim.test.helper.ts) — a shim unit test under --conditions=browser, never real-browser or Chrome
// coverage: opening Profiles loads neither module; clicking the When a Chat Starts tab
// loads its body with focus staying on the tab; clicking back to Models and toggling the Planning row loads the worker
// details with aria-expanded true and focus staying on the toggle; mounting at the Spec address loads the details on
// open. Frame's Kit 119 case covers browser focus.
// Time (R6): ~3–5 s fresh: babel-preset-solid compiles the screen/kit .tsx graph for the universal renderer once per
// run (no browser, no socket); the tests themselves are milliseconds.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { copyFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { listingFixture } from "./profiles-test-fixture.test.helper";
import { createTestDom, createUniversalCompiler, findAll, fireBubble, handlerNames, installTestDom, keyDown, makeNode, mouseClick, textOf, type DomNode } from "./test-dom-shim.test.helper";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const tick = (ms = 0) => new Promise<void>((r) => setTimeout(r, ms));
const until = async (what: string, check: () => boolean, tries = 300): Promise<void> => {
  for (let i = 0; i < tries; i++) {
    if (check()) return;
    await tick(5);
  }
  assert.fail(`${what}: never happened`);
};

// Way-in addresses (scripts/user-action-imports.json): the Starts tab body opens on mount at the Starts section
// address; the worker details open on mount at the Spec writer address (PRF-061).
const STARTS_ADDRESS = "#/settings/profiles/section/starts";
const SPEC_ADDRESS = "#/settings/profiles/section/spec";

const realFetch = globalThis.fetch;
after(() => {
  globalThis.fetch = realFetch;
});

test("opening Profiles loads neither lazy chunk; each loads only after its click, or on mount at the Spec address, keeping focus and aria-expanded", async () => {
  assert.ok(STARTS_ADDRESS.includes("/section/starts") && SPEC_ADDRESS.includes("/section/spec"));
  const world = listingFixture();
  let failNextOptions = false;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const raw = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const path = raw.startsWith("http") ? new URL(raw).pathname + new URL(raw).search : raw;
    if (failNextOptions && path === "/api/settings/delegate/options") {
      failNextOptions = false;
      throw new TypeError("Failed to fetch");
    }
    return world.transport(path, init);
  }) as typeof fetch;

  const doc = createTestDom();
  const restore = installTestDom(doc);
  const compiler = createUniversalCompiler(ROOT);
  const root = makeNode(doc, "root");
  doc.setRoot(root);
  let dispose: (() => void) | null = null;
  let dispose2: (() => void) | null = null;
  try {
    const shim = (await import(compiler.shimUrl)) as { render(fn: () => unknown, parent: DomNode): () => void };
    const solid = await import("solid-js");
    const screen = (await import(compiler.compile(fileURLToPath(new URL("../components/ProfilesSettings.tsx", import.meta.url))))) as {
      ProfilesSettingsSection: (props: { cwd: string | null }) => unknown;
    };
    // The shared universal compiler leaves a dynamic import's relative specifier as written; put the compiled
    // bodies where the compiled lazy module's `import("./profiles-starts-body")` / details resolve them.
    copyFileSync(compiler.compile(fileURLToPath(new URL("./profiles-starts-body.tsx", import.meta.url))), join(compiler.out, "profiles-starts-body.mjs"));
    copyFileSync(compiler.compile(fileURLToPath(new URL("./profiles-worker-details.tsx", import.meta.url))), join(compiler.out, "profiles-worker-details.mjs"));
    copyFileSync(compiler.compile(fileURLToPath(new URL("./profiles-edits.ts", import.meta.url))), join(compiler.out, "profiles-edits.mjs"));
    copyFileSync(compiler.compile(fileURLToPath(new URL("./profiles-edit-helpers.ts", import.meta.url))), join(compiler.out, "profiles-edit-helpers.mjs"));
    copyFileSync(compiler.compile(fileURLToPath(new URL("./profiles-more.tsx", import.meta.url))), join(compiler.out, "profiles-more.mjs"));
    const lazy = (await import(compiler.compile(fileURLToPath(new URL("./profiles-lazy.tsx", import.meta.url))))) as {
      startsBodyNow: () => unknown;
      workerDetailsNow: () => unknown;
      profilesEditsNow: () => unknown;
      profilesEditHelpersNow: () => unknown;
      profilesMoreNow: () => unknown;
      resetProfilesLazy: () => void;
    };
    const nav = (await import(fileURLToPath(new URL("./settings-nav.ts", import.meta.url)))) as { openProfiles(opts: { section?: "spec" }): void };
    const formMod = (await import(fileURLToPath(new URL("./settings-forms/profiles.ts", import.meta.url)))) as { profilesWriteLoadedNow: () => boolean };
    const draftMod = (await import(fileURLToPath(new URL("./profiles-draft.ts", import.meta.url)))) as { profilesForm: { save(): Promise<{ status: string }> } };

    dispose = shim.render(() => solid.createComponent(screen.ProfilesSettingsSection as never, { cwd: "/work" } as never), root);
    await until("Profiles loaded its listing and editor", () => doc.getElementById("profile-editor-tab-start") !== null);
    assert.equal(lazy.startsBodyNow(), null, "./profiles-starts-body is not loaded on open");
    assert.equal(lazy.workerDetailsNow(), null, "./profiles-worker-details is not loaded on open");
    assert.ok(!textOf(root).includes("Mode and add-ons are where a chat begins"), "the Starts body is not drawn on open");
    // The Profile name box's label is read aloud, not drawn (copy.hideLabel, master ProfilesSettings.tsx:600-601).
    const nameLabel = findAll(root, (n) => n.kind === "el" && n.tag === "label" && textOf(n).trim() === "Profile name")[0];
    assert.ok(nameLabel, "the Profile name box has its label");
    assert.equal(nameLabel!.props?.["class"], "visually-hidden", "the Profile name label is read aloud, not drawn");
    assert.equal(lazy.profilesMoreNow(), null, "./profiles-more is not loaded on open");
    assert.equal(findAll(root, (n) => n.kind === "el" && n.props?.["data-item"] === "profiles.hide").length, 0, "the More menu contents are not drawn before More opens");
    // Opening More loads ./profiles-more (its click event), draws its words and marks, and focus stays on the summary.
    const moreSummary = findAll(root, (n) => n.kind === "el" && n.tag === "summary" && textOf(n).trim() === "More")[0];
    assert.ok(moreSummary, "the More summary is drawn on open");
    mouseClick(doc, moreSummary!);
    await until("./profiles-more loads when More opens", () => lazy.profilesMoreNow() !== null);
    await until("the More menu draws its marks", () => findAll(root, (n) => n.kind === "el" && n.props?.["data-item"] === "profiles.hide").length > 0);
    assert.ok(textOf(root).includes("Hide From Picker"), "the More menu draws its words");
    assert.equal(doc.activeElement, moreSummary, "focus stays on the More summary after its chunk arrives");
    // Closing and opening with Enter, then with Space, keeps the menu working and focus on the summary.
    mouseClick(doc, moreSummary!);
    await until("More closes on a second click", () => findAll(root, (n) => n.kind === "el" && n.props?.["data-item"] === "profiles.hide").length === 0);
    moreSummary!.focus?.();
    keyDown(moreSummary!, "Enter");
    await until("Enter opens More", () => findAll(root, (n) => n.kind === "el" && n.props?.["data-item"] === "profiles.hide").length > 0);
    assert.equal(doc.activeElement, moreSummary, "focus stays on the More summary after Enter");
    moreSummary!.focus?.();
    keyDown(moreSummary!, " ");
    await until("Space closes More", () => findAll(root, (n) => n.kind === "el" && n.props?.["data-item"] === "profiles.hide").length === 0);
    moreSummary!.focus?.();
    keyDown(moreSummary!, " ");
    await until("Space opens More", () => findAll(root, (n) => n.kind === "el" && n.props?.["data-item"] === "profiles.hide").length > 0);
    assert.equal(doc.activeElement, moreSummary, "focus stays on the More summary after Space");
    moreSummary!.focus?.();
    keyDown(moreSummary!, "Enter");
    await until("Enter closes More", () => findAll(root, (n) => n.kind === "el" && n.props?.["data-item"] === "profiles.hide").length === 0);

    // The When a Chat Starts tab click loads ./profiles-starts-body; focus stays on the tab.
    const startTab = doc.getElementById("profile-editor-tab-start")!;
    mouseClick(doc, startTab);
    await until("./profiles-starts-body loads after the When a Chat Starts tab click", () => lazy.startsBodyNow() !== null);
    await until("the Starts body is drawn", () => textOf(root).includes("Mode and add-ons are where a chat begins"));
    assert.equal(doc.activeElement, startTab, "focus stays on the Starts tab after the chunk arrives");

    // Back to Models, then a role row toggle loads ./profiles-worker-details; aria-expanded and focus hold.
    const modelsTab = doc.getElementById("profile-editor-tab-models")!;
    mouseClick(doc, modelsTab);
    await tick(10);
    const planning = findAll(root, (n) => n.kind === "el" && n.tag === "button" && n.props?.["data-local"] === "Role Row" && textOf(n).trim() === "Planning")[0];
    assert.ok(planning, "the Planning row toggle is drawn");
    assert.equal(lazy.workerDetailsNow(), null, "./profiles-worker-details is not loaded before the toggle");
    assert.equal(planning!.props?.["aria-expanded"], false);
    // The worker row's own live read fails once: its couldn't-check banner follows the read, and Check Again clears it.
    failNextOptions = true;
    mouseClick(doc, planning!);
    await until("./profiles-worker-details loads after the Planning row toggle", () => lazy.workerDetailsNow() !== null);
    await until("the worker row is drawn", () => findAll(root, (n) => n.kind === "el" && String(n.props?.["data-item"] ?? "").startsWith("profiles.helpers#delegate-planning-primary:")).length > 0);
    assert.equal(planning!.props?.["aria-expanded"], true, "the row toggle keeps today's aria-expanded");
    assert.equal(doc.activeElement, planning, "focus stays on the row toggle after the chunk arrives");
    const unchecked = () => findAll(root, (n) => n.kind === "el" && n.props?.["data-item"] === "profiles.helpers#delegate-planning-primary:mine#options-unchecked");
    await until("the worker picker's couldn't-check banner follows its failed live read", () => unchecked().length > 0);
    assert.ok(textOf(unchecked()[0]!).includes("Couldn't check which models are offered."), "the row banner says couldn't check");
    const checkAgain = findAll(root, (n) => n.kind === "el" && n.tag === "button" && textOf(n).trim() === "Check Again")[0];
    assert.ok(checkAgain, "Check Again is drawn in the row's banner");
    mouseClick(doc, checkAgain!);
    await until("Check Again clears the worker picker's banner after the read succeeds", () => unchecked().length === 0);
    planning!.focus?.();
    // The worker picker still works on the first toggle: its model select loads the saved model and picks another.
    const workerModel = findAll(root, (n) => n.kind === "el" && n.tag === "select" && String(n.props?.["id"] ?? "").includes("delegate-planning-primary") && String(n.props?.["id"] ?? "").endsWith("-model"))[0];
    assert.ok(workerModel, "the worker picker's model select is drawn on the first toggle");
    assert.equal(workerModel!.value, "claude-sonnet-5-5", "the worker picker shows the saved model");
    workerModel!.value = "claude-opus-5-5";
    fireBubble(workerModel!, handlerNames("onChange"), { type: "change" });
    await until("the worker picker picks the new model", () => workerModel!.value === "claude-opus-5-5");
    // Opus 5.5 takes only high effort: pick it so the helper slot is complete and Save stays valid later.
    const workerEffort = findAll(root, (n) => n.kind === "el" && n.tag === "select" && String(n.props?.["id"] ?? "").includes("delegate-planning-primary") && String(n.props?.["id"] ?? "").endsWith("-effort"))[0];
    assert.ok(workerEffort, "the worker picker's effort select is drawn");
    workerEffort!.value = "high";
    fireBubble(workerEffort!, handlerNames("onChange"), { type: "change" });
    await until("the worker picker picks the new effort", () => workerEffort!.value === "high");
    assert.equal(doc.activeElement, planning, "focus stays on the row toggle after a worker pick");
    dispose();
    dispose = null;

    // The Spec writer address opens its row on mount, so the worker details load as an open there.
    lazy.resetProfilesLazy();
    nav.openProfiles({ section: "spec" });
    const root2 = makeNode(doc, "root");
    doc.setRoot(root2);
    dispose2 = shim.render(() => solid.createComponent(screen.ProfilesSettingsSection as never, { cwd: "/work" } as never), root2);
    await until("the Spec address opens the Spec writer row", () => findAll(root2, (n) => n.kind === "el" && String(n.props?.["data-item"] ?? "").startsWith("profiles.helpers#spec-on:")).length > 0);
    assert.notEqual(lazy.workerDetailsNow(), null, "the Spec address loads ./profiles-worker-details on mount");
    assert.equal(lazy.startsBodyNow(), null, "the Spec address does not load ./profiles-starts-body");
    assert.equal(lazy.profilesMoreNow(), null, "./profiles-more is not loaded on open");
    // The edit stages (./profiles-edits) are not loaded on open; the first press of New Profile loads them and still
    // stages the new profile (the press is kept and re-run once the module arrives).
    assert.equal(lazy.profilesEditsNow(), null, "./profiles-edits is not loaded on open");
    assert.equal(lazy.profilesEditHelpersNow(), null, "./profiles-edit-helpers is not loaded on open");
    // Set All To's pick loads ./profiles-edit-helpers (its click-only draft helper) and still applies to the draft.
    const setAll = findAll(root2, (n) => n.kind === "el" && n.tag === "select" && String(n.props?.["id"] ?? "").startsWith("setting-profiles.helpers#set-all:"))[0];
    assert.ok(setAll, "the Set All To select is drawn");
    setAll!.value = "0";
    fireBubble(setAll!, handlerNames("onChange"), { type: "change" });
    await until("./profiles-edit-helpers loads on the Set All To pick", () => lazy.profilesEditHelpersNow() !== null);
    const newProfile = findAll(root2, (n) => n.kind === "el" && n.tag === "button" && n.props?.["data-item"] === "profiles.yours#new")[0];
    assert.ok(newProfile, "the New Profile edit button is drawn");
    mouseClick(doc, newProfile!);
    await until("./profiles-edits loads on the first press of an edit button", () => lazy.profilesEditsNow() !== null);
    await until("the first press still stages New profile", () => textOf(root2).includes("New profile"));
    assert.ok(!textOf(root2).includes("New profile 2"), "only one press was staged");
    // The save half (./profiles-write) is not loaded until Save; saving the staged New profile loads it and saves.
    assert.equal(formMod.profilesWriteLoadedNow(), false, "./profiles-write is not loaded before Save");
    const out = await draftMod.profilesForm.save();
    assert.equal(out.status, "saved");
    assert.equal(formMod.profilesWriteLoadedNow(), true, "./profiles-write loads at Save");
  } finally {
    dispose2?.();
    dispose?.();
    restore();
    compiler.dispose();
  }
});
