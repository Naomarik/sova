// Run: pnpm test -- src/lib/profiles-desk5.browser.test.ts
// Desk 5 regression tests through the real Profiles screen (ProfilesSettingsSection) over the shared unit DOM shim
// (src/lib/test-dom-shim.test.helper.ts) — a shim unit test under --conditions=browser, never real-browser or Chrome
// coverage (real focus/typing/layout live in the server/*-browser.integration.test.ts Chrome files):
// B1 switching/New/Duplicate rebind the editor and focus the real name input; B2 Starts address, Find pick and later
// hash asks select their part; B3 Approve needs a project folder; B4 a failed Hide/Approve reason is drawn once;
// B5 Try Again redoes every screen read and clears the options banner; B6 open reads each of the 6 routes once (no
// /api/settings, one /api/models) and the Reviewer row follows the app signal; B7 loading shows no fake name box;
// W2 one part at a time, tab arrows, aria-controls target, and Make Default saving the open profile's key.
// Time (R6): ~2–4 s fresh: babel-preset-solid compiles the screen/kit graph for the universal renderer once per run
// (no browser, no socket); the tests themselves are milliseconds.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { copyFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { listingFixture, listingOf } from "./profiles-test-fixture.test.helper";
import { PROJECT_JOINED } from "./profiles-r1-fixtures.test.helper";
import { createTestDom, createUniversalCompiler, findAll, handlerNames, installTestDom, keyDown, makeNode, mouseClick, textOf, typeText, type DomNode } from "./test-dom-shim.test.helper";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const tick = (ms = 0) => new Promise<void>((r) => setTimeout(r, ms));
const until = async (what: string, check: () => boolean, tries = 400): Promise<void> => {
  for (let i = 0; i < tries; i++) {
    if (check()) return;
    await tick(5);
  }
  assert.fail(`${what}: never happened`);
};

const realFetch = globalThis.fetch;
let doc!: ReturnType<typeof createTestDom>;
let restoreDom!: () => void;
let compiler!: ReturnType<typeof createUniversalCompiler>;
let shim!: { render(fn: () => unknown, parent: DomNode): () => void };
let solid!: typeof import("solid-js");
let screen!: { ProfilesSettingsSection: (props: { cwd: string | null }) => unknown };
let lazy!: { resetProfilesLazy(): void };
let nav!: typeof import("./settings-nav");
let formMod!: typeof import("./settings-forms/profiles");
let draftMod!: typeof import("./profiles-draft");
let stateMod!: typeof import("./profiles-state");
let liveMod!: typeof import("./profiles-live");
let viewMod!: typeof import("./profiles-view");
let alignMod!: typeof import("./align-review");
let policyMod!: typeof import("./model-policy");
let editMod!: typeof import("./settings-kit/composite-edit");

before(async () => {
  doc = createTestDom();
  restoreDom = installTestDom(doc);
  compiler = createUniversalCompiler(ROOT);
  shim = (await import(compiler.shimUrl)) as typeof shim;
  solid = await import("solid-js");
  screen = (await import(compiler.compile(fileURLToPath(new URL("../components/ProfilesSettings.tsx", import.meta.url))))) as typeof screen;
  for (const [file, out] of [
    ["./profiles-starts-body.tsx", "profiles-starts-body.mjs"],
    ["./profiles-worker-details.tsx", "profiles-worker-details.mjs"],
    ["./profiles-edits.ts", "profiles-edits.mjs"],
    ["./profiles-edit-helpers.ts", "profiles-edit-helpers.mjs"],
    ["./profiles-more.tsx", "profiles-more.mjs"],
  ] as const) {
    copyFileSync(compiler.compile(fileURLToPath(new URL(file, import.meta.url))), join(compiler.out, out));
  }
  lazy = (await import(compiler.compile(fileURLToPath(new URL("./profiles-lazy.tsx", import.meta.url))))) as typeof lazy;
  nav = (await import(fileURLToPath(new URL("./settings-nav.ts", import.meta.url)))) as typeof nav;
  formMod = (await import(fileURLToPath(new URL("./settings-forms/profiles.ts", import.meta.url)))) as typeof formMod;
  draftMod = (await import(fileURLToPath(new URL("./profiles-draft.ts", import.meta.url)))) as typeof draftMod;
  stateMod = (await import(fileURLToPath(new URL("./profiles-state.ts", import.meta.url)))) as typeof stateMod;
  liveMod = (await import(fileURLToPath(new URL("./profiles-live.ts", import.meta.url)))) as typeof liveMod;
  viewMod = (await import(fileURLToPath(new URL("./profiles-view.ts", import.meta.url)))) as typeof viewMod;
  alignMod = (await import(fileURLToPath(new URL("./align-review.ts", import.meta.url)))) as typeof alignMod;
  policyMod = (await import(fileURLToPath(new URL("./model-policy.ts", import.meta.url)))) as typeof policyMod;
  editMod = (await import(fileURLToPath(new URL("./settings-kit/composite-edit.ts", import.meta.url)))) as typeof editMod;
});

after(() => {
  globalThis.fetch = realFetch;
  restoreDom?.();
  compiler?.dispose();
});

function resetState(): void {
  stateMod.setProfilesOverride(null);
  stateMod.resetProfilesVisit();
  stateMod.setProfilesListing(null);
  stateMod.setProfilesLibraryInfo(null);
  stateMod.setProfilesOptions(undefined);
  stateMod.setProfilesOptionsLoading(false);
  stateMod.setProfilesOptionsError(false);
  stateMod.setProfilesDelegateSettings(undefined);
  stateMod.setProfilesTeamDefaults(undefined);
  stateMod.setProfilesModels(null);
  stateMod.setProfilesAdversarialReview(false);
  stateMod.setProfilesRestore({});
  stateMod.setProfilesPicked(null);
  stateMod.setProfilesPart("models");
  stateMod.setProfilesCopies({});
  stateMod.setProfilesActionError(null);
  stateMod.setProfilesFocusSpec(false);
  stateMod.setProfilesOpenRows([]);
  stateMod.setProfilesMoreOpen(false);
  nav.clearSettingsSection();
  nav.clearProfilesRequest();
  draftMod.profilesLive.close();
  draftMod.profilesForm.reset();
  lazy.resetProfilesLazy();
  alignMod.setAdversarialReview(false);
  policyMod.cacheModelPolicy(policyMod.EMPTY_POLICY);
  editMod.clearEditEffects();
  liveMod.setProfilesScreenQuery(null, null);
}

/** Wraps a fake server's transport behind the screen's global fetch; `onRequest` may intercept (return a Response) or log. */
function installFetch(world: ReturnType<typeof listingFixture>, onRequest?: (path: string, init?: RequestInit) => Response | null | Promise<Response | null>): void {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const raw = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const url = new URL(raw, "http://x");
    const path = raw.startsWith("http") ? url.pathname + url.search : raw;
    const intercepted = onRequest ? await onRequest(path, init) : null;
    if (intercepted) return intercepted;
    return world.transport(path, init);
  }) as typeof fetch;
}

function mount(world: ReturnType<typeof listingFixture>, opts: { cwd?: string | null; onRequest?: (path: string, init?: RequestInit) => Response | null | Promise<Response | null> } = {}) {
  resetState();
  installFetch(world, opts.onRequest);
  const root = makeNode(doc, "root");
  doc.setRoot(root);
  const dispose = shim.render(() => solid.createComponent(screen.ProfilesSettingsSection as never, { cwd: opts.cwd ?? null } as never), root);
  return { root, dispose };
}

const byMark = (root: DomNode, mark: string): DomNode[] => findAll(root, (n) => n.kind === "el" && n.props?.["data-item"] === mark);
const nameInput = (root: DomNode): DomNode | undefined =>
  findAll(root, (n) => n.kind === "el" && n.tag === "input" && String(n.props?.["id"] ?? "").startsWith("setting-profiles.yours#name:"))[0];
const pickButton = (root: DomNode, name: string): DomNode | undefined =>
  findAll(root, (n) => n.kind === "el" && n.tag === "button" && n.props?.["data-local"] === "Pick profile" && textOf(n).includes(name))[0];
const buttonText = (root: DomNode, text: string): DomNode | undefined =>
  findAll(root, (n) => n.kind === "el" && n.tag === "button" && textOf(n).trim() === text)[0];
const firstMessage = (root: DomNode): DomNode | undefined =>
  findAll(root, (n) => n.kind === "el" && (n.tag === "textarea" || n.tag === "input") && String(n.props?.["id"] ?? "").startsWith("setting-profiles.yours#first-message:"))[0];
const writes = (world: ReturnType<typeof listingFixture>) => world.requests.filter((r) => r.method !== "GET");

test("B6: opening Profiles reads each of the 6 routes once (no /api/settings, one /api/models) and the Reviewer row follows the app signal", async () => {
  const world = listingFixture();
  // Hold the model row's first /api/models just past the screen's own side reads so a missing shared in-flight read shows up as a second GET.
  let firstModelsHeld = false;
  const { root, dispose } = mount(world, {
    onRequest: async (path) => {
      if (path === "/api/models" && !firstModelsHeld) {
        firstModelsHeld = true;
        await tick(15);
      }
      return null;
    },
  });
  try {
    await until("Profiles loaded its editor", () => doc.getElementById("profile-editor-tab-start") !== null);
    await until("Profiles' reads landed", () => stateMod.profilesModelsNow() !== null && stateMod.profilesOptionsNow() !== undefined && stateMod.profilesDelegateSettingsNow() !== undefined && stateMod.profilesTeamDefaultsNow() !== undefined);
    await tick(30);
    const gets = world.requests.filter((r) => r.method === "GET").map((r) => new URL(`http://x${r.path}`).pathname);
    const counts = gets.reduce<Record<string, number>>((m, p) => ((m[p] = (m[p] ?? 0) + 1), m), {});
    assert.deepEqual(counts, {
      "/api/profiles": 1,
      "/api/settings/subagents": 1,
      "/api/settings/delegate/options": 1,
      "/api/settings/delegate": 1,
      "/api/settings/team": 1,
      "/api/models": 1,
    });
    assert.equal((counts as Record<string, number>)["/api/settings"] ?? 0, 0, "no extra /api/settings read");
    assert.equal(gets.length, 6, "six GETs on open, as master");
    // The Reviewer row follows the app-level Alignment switch, not a screen /api/settings read.
    alignMod.setAdversarialReview(true);
    await until("the Reviewer row is drawn when the app signal is on", () => findAll(root, (n) => n.kind === "el" && textOf(n).trim() === "Reviewer").length > 0);
    alignMod.setAdversarialReview(false);
    await until("the Reviewer row hides when the app signal is off", () => findAll(root, (n) => n.kind === "el" && textOf(n).trim() === "Reviewer").length === 0);
  } finally {
    dispose();
  }
});

test("Use Default Model takes both team roles back to the chat's own model, and Choose Models gives them the computer's team models", async () => {
  const world = listingFixture();
  // The shared fixture's team answer has no models in it: this computer's are the profile's own, on another model.
  const role = (model: string) => ({ primary: { backend: "pi", model, effort: "low" }, fallback: null, role: "r", instructions: "" });
  const defaults = { coordinator: role("zai/glm-5.3"), monitor: { ...role("zai/glm-5.3"), contextPct: 80, everyMinutes: 5, usage: { enabled: false, pausePct: 90, resumeMarginMinutes: 30 } }, handover: { retireTimeoutMinutes: 10 } };
  const { root, dispose } = mount(world, { onRequest: (path) => (path === "/api/settings/team" ? new Response(JSON.stringify({ defaults }), { headers: { "content-type": "application/json" } }) : null) });
  const teams = () => viewMod.draftOfForm(draftMod.profilesForm).library.mine!.teams;
  try {
    await until("Profiles read the team models", () => doc.getElementById("profile-editor-tab-start") !== null && stateMod.profilesTeamDefaultsNow() !== undefined);
    mouseClick(doc, findAll(root, (n) => n.kind === "el" && n.tag === "button" && n.props?.["data-local"] === "Open Row" && textOf(n).trim() === "Coordinator")[0]!);
    await until("the Coordinator's row is open", () => buttonText(root, "Use Default Model") !== undefined);
    mouseClick(doc, buttonText(root, "Use Default Model")!);
    await until("both roles use the chat's own model", () => teams() === null && buttonText(root, "Choose Models") !== undefined);
    await until("focus goes on to Choose Models", () => doc.activeElement !== null && doc.activeElement === buttonText(root, "Choose Models"));
    mouseClick(doc, buttonText(root, "Choose Models")!);
    await until("both roles have a model again", () => teams() !== null);
    await until("focus goes on to the Coordinator's row", () => doc.activeElement !== null && textOf(doc.activeElement).trim() === "Coordinator");
    assert.deepEqual([teams()!.coordinator.primary, teams()!.monitor.primary], [defaults.coordinator.primary, defaults.monitor.primary]);
    assert.equal(buttonText(root, "Choose Models"), undefined, "the button goes once they are chosen");
  } finally {
    dispose();
  }
});

test("B1: switching profile, New Profile and Duplicate rebind the editor's controls; typing saves the right profile; New focuses the real name input", async () => {
  const world = listingFixture();
  const { root, dispose } = mount(world);
  try {
    await until("Profiles loaded its editor", () => doc.getElementById("profile-editor-tab-start") !== null);
    // Open Mine's name box.
    let input = nameInput(root);
    assert.ok(input, "the name input is drawn");
    assert.equal(input!.props?.["id"], "setting-profiles.yours#name:user:mine");
    assert.equal(input!.value, "Mine");

    // Switch to Other: the name box rebinds to Other's row (keyed editor).
    mouseClick(doc, pickButton(root, "Other")!);
    await until("the editor follows Other's row", () => nameInput(root)?.props?.["id"] === "setting-profiles.yours#name:user:other");
    input = nameInput(root)!;
    assert.equal(input.value, "Other", "the name box shows the picked profile's name");
    assert.ok(textOf(root).includes("Other"), "the editor title names Other");

    // Typing renames Other; Save posts to Other's key.
    typeText(input, "Other renamed");
    await until("typing stages Other's rename", () => viewMod.draftOfForm(draftMod.profilesForm).rows.some((r) => r.key === "user:other" && r.name === "Other renamed"));
    assert.ok(viewMod.draftOfForm(draftMod.profilesForm).rows.some((r) => r.key === "user:mine" && r.name === "Mine"), "Mine is untouched");
    world.requests.length = 0;
    const saved = await draftMod.profilesForm.save();
    assert.equal(saved.status, "saved");
    const posts = writes(world);
    assert.equal(posts.length, 1, "only Other was written");
    assert.equal(posts[0]!.path, "/api/profiles/mine");
    assert.equal((posts[0]!.body as any).key, "user:other", "the save posts to Other's key");
    assert.equal((posts[0]!.body as any).name, "Other renamed");

    // Switching profiles on the Starts tab rebinds its rows too.
    const startTab = doc.getElementById("profile-editor-tab-start")!;
    mouseClick(doc, startTab);
    await until("the Starts body is drawn", () => textOf(root).includes("Mode and add-ons are where a chat begins"));
    await until("the Starts first-message box is drawn for the picked profile", () => firstMessage(root)?.props?.["id"] === "setting-profiles.yours#first-message:user:other" || !!firstMessage(root));
    mouseClick(doc, pickButton(root, "Mine")!);
    await until("the Starts first-message box rebinds to Mine", () => firstMessage(root)?.props?.["id"] === "setting-profiles.yours#first-message:user:mine");
    const msg = firstMessage(root)!;
    typeText(msg, "Sent from Mine");
    await until("typing edits Mine's starts row", () => viewMod.draftOfForm(draftMod.profilesForm).rows.some((r) => r.key === "user:mine" && (r.starts as any)?.firstMessage === "Sent from Mine"));

    // Back to Models; New Profile opens the new row, binds its boxes and puts the cursor in the real name input.
    mouseClick(doc, doc.getElementById("profile-editor-tab-models")!);
    await tick(10);
    mouseClick(doc, pickButton(root, "Other")!);
    await until("Other is picked again", () => nameInput(root)?.props?.["id"] === "setting-profiles.yours#name:user:other");
    const newButton = byMark(root, "profiles.yours#new")[0];
    assert.ok(newButton, "New Profile is drawn");
    mouseClick(doc, newButton!);
    await until("New Profile opens its own row in the editor", () => {
      const id = String(nameInput(root)?.props?.["id"] ?? "");
      return id.startsWith("setting-profiles.yours#name:") && id !== "setting-profiles.yours#name:user:other" && nameInput(root)?.value === "New profile";
    });
    const freshInput = nameInput(root)!;
    await until("New Profile focuses the real name input", () => doc.activeElement === nameInput(root));
    assert.equal(doc.activeElement, freshInput, "the cursor is in the new profile's name box");
    const freshKey = String(freshInput.props?.["id"]).slice("setting-profiles.yours#name:".length);
    typeText(freshInput, "Fresh");
    world.requests.length = 0;
    const freshSaved = await draftMod.profilesForm.save();
    assert.equal(freshSaved.status, "saved");
    const freshPosts = writes(world).filter((r) => r.method === "POST" && r.path === "/api/profiles/mine");
    const freshPost = freshPosts.find((r) => (r.body as any).name === "Fresh");
    assert.ok(freshPost, "the new profile is written");
    assert.equal((freshPost!.body as any).key, undefined, "a new profile is written without a key");
    const minePost = freshPosts.find((r) => (r.body as any).key === "user:mine");
    assert.equal((minePost?.body as any)?.starts?.firstMessage, "Sent from Mine", "the earlier Starts edit saves Mine's own row");
    assert.ok(freshKey.length > 0);

    // Duplicate: the copy's boxes bind to the copy's row, and typing saves the copy.
    mouseClick(doc, pickButton(root, "Mine")!);
    await until("Mine is picked", () => nameInput(root)?.props?.["id"] === "setting-profiles.yours#name:user:mine");
    const more = findAll(root, (n) => n.kind === "el" && n.tag === "summary" && textOf(n).trim() === "More")[0];
    assert.ok(more, "the More summary is drawn");
    mouseClick(doc, more!);
    await until("the More menu draws Duplicate", () => buttonText(root, "Duplicate") !== undefined);
    mouseClick(doc, buttonText(root, "Duplicate")!);
    await until("Duplicate opens its copy in the editor", () => {
      const id = String(nameInput(root)?.props?.["id"] ?? "");
      return id.startsWith("setting-profiles.yours#name:") && id !== "setting-profiles.yours#name:user:mine" && nameInput(root)?.value === "Mine copy";
    });
    const copyInput = nameInput(root)!;
    const copyKey = String(copyInput.props?.["id"]).slice("setting-profiles.yours#name:".length);
    typeText(copyInput, "Copy renamed");
    world.requests.length = 0;
    const copySaved = await draftMod.profilesForm.save();
    assert.equal(copySaved.status, "saved");
    const copyPost = writes(world).find((r) => r.method === "POST" && r.path === "/api/profiles/mine");
    assert.ok(copyPost, "the copy is written");
    assert.equal((copyPost!.body as any).name, "Copy renamed", "the copy's rename is what is saved");
    assert.equal((copyPost!.body as any).key, undefined, "the copy is a new profile, written without a key");
    assert.notEqual(copyKey, "user:mine", "the copy's row is its own");
  } finally {
    dispose();
  }
});

test("B2: the Starts address, a Find section pick and later hash asks open their part while the screen is open", async () => {
  // Fresh Starts address: the frame's scroller clears the ask once the section exists, before the slow read lands.
  const world1 = listingFixture();
  const asked: { ask: ReturnType<typeof nav.settingsSectionAsk> } = { ask: null };
  let releaseRead!: () => void;
  const held = new Promise<void>((r) => (releaseRead = r));
  resetState();
  nav.openSettings("profiles", "starts");
  let heldOnce = false;
  installFetch(world1, async (path) => {
    if (path === "/api/profiles" && !heldOnce) {
      heldOnce = true;
      await Promise.race([held, tick(40)]);
    }
    return null;
  });
  const root1 = makeNode(doc, "root");
  doc.setRoot(root1);
  const dispose1 = shim.render(() => solid.createComponent(screen.ProfilesSettingsSection as never, { cwd: null } as never), root1);
  try {
    await until("the starts section exists", () => doc.getElementById("settings-profiles-starts") !== null);
    asked.ask = nav.settingsSectionAsk();
    if (asked.ask) nav.clearSettingsSection(asked.ask); // the frame's scroller settles on the section and clears its ask
    releaseRead();
    await until("Profiles loaded its editor from the Starts address", () => doc.getElementById("profile-editor-tab-start") !== null);
    await until("the Starts address selects the Starts part", () => doc.getElementById("profile-editor-tab-start")?.props?.["aria-selected"] === "true");
    await until("the Starts body is drawn", () => textOf(root1).includes("Mode and add-ons are where a chat begins"));
  } finally {
    dispose1();
  }

  // Find section pick and later hash changes while the screen is already open.
  const world2 = listingFixture();
  const { root, dispose } = mount(world2);
  try {
    await until("Profiles loaded its editor", () => doc.getElementById("profile-editor-tab-start") !== null);
    assert.equal(doc.getElementById("profile-editor-tab-models")?.props?.["aria-selected"], "true");
    // Find pick "When a Chat Starts": the frame's scroller clears the ask after the screen's own ask handling.
    nav.showSettingsSection("profiles", "starts");
    const findAsk = nav.settingsSectionAsk();
    if (findAsk) nav.clearSettingsSection(findAsk);
    await until("the Find section pick selects Starts", () => doc.getElementById("profile-editor-tab-start")?.props?.["aria-selected"] === "true");
    await until("the Find section pick draws the Starts body", () => textOf(root).includes("Mode and add-ons are where a chat begins"));

    // Hash change to Starts while open (from Models).
    mouseClick(doc, doc.getElementById("profile-editor-tab-models")!);
    await until("Models is selected again", () => doc.getElementById("profile-editor-tab-models")?.props?.["aria-selected"] === "true");
    nav.openSettings("profiles", "starts");
    const hashAsk = nav.settingsSectionAsk();
    if (hashAsk) nav.clearSettingsSection(hashAsk);
    await until("a hash ask to Starts selects Starts while open", () => doc.getElementById("profile-editor-tab-start")?.props?.["aria-selected"] === "true");

    // Hash change to the Spec writer address while open: Models part, Spec writer row open and scrolled into view.
    nav.openProfiles({ section: "spec" });
    await until("a later Spec hash ask opens the Spec writer row", () => {
      const rows = viewMod.draftOfForm(draftMod.profilesForm).rows;
      void rows;
      return doc.getElementById("profile-editor-tab-models")?.props?.["aria-selected"] === "true" && liveMod.profilesScreenCwd() === null && stateMod.profilesOpenRowsNow().includes("spec");
    });
    await until("the Spec row details are drawn", () => byMark(root, "profiles.helpers#spec-on:mine").length > 0 || findAll(root, (n) => n.kind === "el" && String(n.props?.["data-item"] ?? "").startsWith("profiles.helpers#spec-on:")).length > 0);
  } finally {
    dispose();
  }
});

test("B3/B4: Approve Profile needs a project folder; a failed Hide or Approve draws its reason once", async () => {
  // No project folder known: the project profile's banner draws no Approve Profile.
  const joined = [PROJECT_JOINED] as never;
  const world1 = listingFixture({ joined });
  const m1 = mount(world1, { cwd: null });
  try {
    await until("Profiles loaded without a project folder", () => doc.getElementById("profile-editor-tab-start") !== null);
    mouseClick(doc, pickButton(m1.root, "Team")!);
    await until("the project profile opens", () => textOf(m1.root).includes("This profile is a file in the project"));
    assert.equal(byMark(m1.root, "profiles.approve").length, 0, "no Approve mark without a project folder");
    assert.equal(buttonText(m1.root, "Approve Profile"), undefined, "no Approve Profile button without a project folder");
  } finally {
    m1.dispose();
  }

  // With a project folder: Approve is drawn, and a failed Approve and Hide each say their reason once.
  const world2 = listingFixture({ joined: [...(listingOf().joined as any[]), PROJECT_JOINED] as never });
  const m2 = mount(world2, { cwd: "/work" });
  try {
    await until("Profiles loaded with a project folder", () => doc.getElementById("profile-editor-tab-start") !== null);
    const teamRow = pickButton(m2.root, "Team")!;
    mouseClick(doc, teamRow);
    await until("the project profile opens with Approve", () => buttonText(m2.root, "Approve Profile") !== undefined);
    assert.ok(byMark(m2.root, "profiles.approve").length > 0, "Approve is drawn with a project folder");
    world2.failOnce("/api/profiles/approve", 409, "The folder is read-only.");
    mouseClick(doc, buttonText(m2.root, "Approve Profile")!);
    await until("the failed Approve reason is drawn", () => textOf(m2.root).includes("Couldn't approve Team. The folder is read-only"));
    assert.equal(textOf(m2.root).split("Couldn't approve Team. The folder is read-only").length - 1, 1, "the failed Approve reason is drawn once");

    mouseClick(doc, pickButton(m2.root, "Mine")!);
    await until("Mine opens again", () => byMark(m2.root, "profiles.yours").length > 0 && textOf(m2.root).includes("Mine"));
    const more = findAll(m2.root, (n) => n.kind === "el" && n.tag === "summary" && textOf(n).trim() === "More")[0];
    mouseClick(doc, more!);
    await until("the More menu draws Hide From Picker", () => buttonText(m2.root, "Hide From Picker") !== undefined);
    world2.failOnce("/api/profiles/hidden", 500, "disk full");
    mouseClick(doc, buttonText(m2.root, "Hide From Picker")!);
    await until("the failed Hide reason is drawn", () => textOf(m2.root).includes("Couldn't change Mine. disk full"));
    assert.equal(textOf(m2.root).split("Couldn't change Mine. disk full").length - 1, 1, "the failed Hide reason is drawn once");
  } finally {
    m2.dispose();
  }
});

test("B5: Try Again redoes every screen read once and clears the options banner", async () => {
  const world = listingFixture();
  const screenReads = ["/api/profiles", "/api/settings/subagents", "/api/settings/delegate/options", "/api/settings/delegate", "/api/settings/team", "/api/settings", "/api/models"];
  const log: { pass: number; path: string }[] = [];
  let pass = 1;
  resetState();
  installFetch(world, (path) => {
    if (pass === 1 && screenReads.includes(path)) {
      log.push({ pass: 1, path });
      return new Response(JSON.stringify({ error: "RAW-…-SECRET /secret/place" }), { status: 500, headers: { "content-type": "application/json" } });
    }
    return null;
  });
  // Log every forwarded request on the second pass too (wrap the transport via the screen's fetch above).
  const baseFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const raw = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const url = new URL(raw, "http://x");
    const path = raw.startsWith("http") ? url.pathname + url.search : raw;
    if (pass === 2) log.push({ pass: 2, path });
    return baseFetch(input, init);
  }) as typeof fetch;
  const root = makeNode(doc, "root");
  doc.setRoot(root);
  const dispose = shim.render(() => solid.createComponent(screen.ProfilesSettingsSection as never, { cwd: null } as never), root);
  try {
    await until("the failed read banner is drawn", () => byMark(root, "frame:profiles#load-error").length === 1);
    assert.ok(!textOf(root).includes("RAW-…-SECRET"), "no raw server text is drawn");
    assert.equal(byMark(root, "profiles.helpers#options-unchecked").length, 1, "the failed options read draws the couldn't-check banner");
    pass = 2;
    log.length = 0;
    mouseClick(doc, buttonText(root, "Try Again")!);
    await until("Try Again re-reads the form and draws the editor", () => doc.getElementById("profile-editor-tab-start") !== null);
    await until("the options banner clears after Try Again", () => byMark(root, "profiles.helpers#options-unchecked").length === 0);
    await tick(30);
    const second = log.filter((r) => r.pass === 2).map((r) => new URL(`http://x${r.path}`).pathname);
    const counts = second.reduce<Record<string, number>>((m, p) => ((m[p] = (m[p] ?? 0) + 1), m), {});
    assert.equal(counts["/api/profiles"], 1, "Try Again re-reads the listing once");
    for (const p of ["/api/settings/subagents", "/api/settings/delegate/options", "/api/settings/delegate", "/api/settings/team", "/api/models"]) {
      assert.equal(counts[p], 1, `Try Again re-reads ${p} once (saw ${counts[p] ?? 0})`);
    }
    assert.equal(counts["/api/settings"] ?? 0, 0, "no extra /api/settings read");
    assert.equal(byMark(root, "frame:profiles#load-error").length, 0, "the load-failed banner is cleared");
  } finally {
    dispose();
  }
});

test("B7: the loading state draws no Profile name box, value count or fake input, only a busy row", async () => {
  const world = listingFixture();
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  let held = false;
  const { root, dispose } = mount(world, {
    onRequest: async (path) => {
      if (path === "/api/profiles" && !held) {
        held = true;
        await gate;
      }
      return null;
    },
  });
  try {
    await until("the page says Not read yet.", () => textOf(root).includes("Not read yet."));
    assert.ok(!textOf(root).includes("Profile name"), "no stray Profile name label while loading");
    assert.ok(!textOf(root).includes("0 / 48"), "no stray value count while loading");
    assert.equal(findAll(root, (n) => n.kind === "el" && n.tag === "input" && String(n.props?.["id"] ?? "").startsWith("setting-profiles.yours#name:")).length, 0, "no fake name input while loading");
    const busy = byMark(root, "profiles.yours");
    assert.ok(busy.length > 0 && busy[0]!.props?.["aria-busy"] === "true", "a busy row is drawn while reading");
    release();
    await until("the editor draws after the read lands", () => doc.getElementById("profile-editor-tab-start") !== null);
  } finally {
    release();
    dispose();
  }
});

test("W2: tabs draw one part at a time, arrow keys switch and move focus, aria-controls names the active tabpanel; Make Default saves the open profile's key", async () => {
  const world = listingFixture();
  const { root, dispose } = mount(world);
  try {
    await until("Profiles loaded its editor", () => doc.getElementById("profile-editor-tab-start") !== null);
    const modelsTab = doc.getElementById("profile-editor-tab-models")!;
    const startTab = doc.getElementById("profile-editor-tab-start")!;
    assert.equal(modelsTab.props?.["aria-selected"], "true");
    assert.equal(startTab.props?.["aria-selected"], "false");
    assert.equal(modelsTab.props?.["aria-controls"], "profile-editor-part");
    assert.equal(startTab.props?.["aria-controls"], "profile-editor-part");
    const panel = doc.getElementById("profile-editor-part")!;
    assert.ok(panel, "aria-controls has a target");
    assert.equal(panel.props?.["role"], "tabpanel");
    assert.equal(panel.props?.["aria-labelledby"], "profile-editor-tab-models");
    // One part at a time: Models editor drawn, Starts body not.
    assert.ok(byMark(root, "profiles.helpers").length > 0, "the Models editor is drawn");
    assert.ok(!textOf(root).includes("Mode and add-ons are where a chat begins"), "the Starts body is not drawn");

    mouseClick(doc, startTab);
    await until("Starts is selected and its body drawn", () => textOf(root).includes("Mode and add-ons are where a chat begins"));
    assert.equal(startTab.props?.["aria-selected"], "true");
    assert.equal(byMark(root, "profiles.helpers").length, 0, "the Models editor is gone on Starts");
    assert.equal(doc.getElementById("profile-editor-part")?.props?.["aria-labelledby"], "profile-editor-tab-start");

    // ArrowRight on Models moves to Starts and focuses it; ArrowLeft comes back.
    mouseClick(doc, modelsTab);
    await until("Models is selected again and no Starts body is drawn", () => modelsTab.props?.["aria-selected"] === "true" && !textOf(root).includes("Mode and add-ons are where a chat begins"));
    modelsTab.focus?.();
    keyDown(modelsTab, "ArrowRight");
    await until("ArrowRight selects Starts", () => startTab.props?.["aria-selected"] === "true");
    await until("ArrowRight focuses the Starts tab", () => doc.activeElement === startTab);
    startTab.focus?.();
    keyDown(startTab, "ArrowLeft");
    await until("ArrowLeft selects Models", () => modelsTab.props?.["aria-selected"] === "true");
    await until("ArrowLeft focuses the Models tab", () => doc.activeElement === modelsTab);

    // Make Default on Other stages Other's key and Save sends it.
    mouseClick(doc, pickButton(root, "Other")!);
    await until("Other opens", () => nameInput(root)?.props?.["id"] === "setting-profiles.yours#name:user:other");
    const makeDefault = byMark(root, "profiles.default#make-default")[0];
    assert.ok(makeDefault, "Make Default is drawn on a non-default profile");
    mouseClick(doc, makeDefault!);
    await until("Make Default stages the open profile", () => draftMod.profilesForm.dirty());
    world.requests.length = 0;
    const saved = await draftMod.profilesForm.save();
    assert.equal(saved.status, "saved");
    const put = writes(world).find((r) => r.method === "PUT" && r.path === "/api/profiles/default");
    assert.ok(put, "Save writes the default");
    assert.equal((put!.body as any).key, "user:other", "Make Default saves the open profile's key");
  } finally {
    dispose();
  }
});
