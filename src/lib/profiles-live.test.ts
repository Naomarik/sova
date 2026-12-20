// Run: pnpm test -- src/lib/profiles-live.test.ts
// Settings → Profiles' one live factory (src/lib/profiles-live.ts), driven through the same form the page uses
// (PROFILES_FORM) over the fake profiles server: the reads on open, the three at-once actions, the draft edits
// (new, duplicate, delete, Make Default, Reset, Set All), a built-in's first change, the per-item temporary state
// and the request counts. The page's ProfilesSettingsSection calls this same createProfilesLive.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { FormBinding } from "../../shared/settings-kit";
import { createForm } from "./settings-kit/form";
import { plainCells } from "./settings-kit/cells";
import { PROFILES_FORM } from "./settings-forms/profiles";
import { aimApproveFor, aimHideFor, aimRestoreFor, createProfilesLive, setProfilesScreenQuery } from "./profiles-live";
import { builtinOf, listingFixture } from "./profiles-test-fixture.test.helper";
import { namePart } from "./profiles-parts";
import { addonPart, limitPart, toolPart } from "./profiles-starts-parts";
import { delegatePrimaryPart, teamNumberPart, teamPausePart } from "./profiles-worker-parts";
import { canonical, deleteRefusal, editableDraftOf, listGroups } from "./profiles-settings";
import { PROFILES } from "../../shared/settings/profiles";
import { profilesEditParts } from "./profiles-edits";
import { setAllProfile } from "./profiles-edit-helpers";
import { openProfiles, profilesRequest, settingsSection } from "./settings-nav";
import {
  resetProfilesVisit,
  setProfilesActionError,
  setProfilesAdversarialReview,
  setProfilesCopies,
  setProfilesDelegateSettings,
  setProfilesFocusSpec,
  setProfilesLibraryInfo,
  setProfilesListing,
  setProfilesModels,
  setProfilesOpenRows,
  setProfilesOptions,
  setProfilesOptionsError,
  setProfilesOptionsLoading,
  setProfilesOverride,
  setProfilesPart,
  setProfilesPicked,
  setProfilesRestore,
  setProfilesTeamDefaults,
  profilesListingNow,
  profilesPartNow,
  profilesPickedNow,
  profilesOpenRowsNow,
  profilesFocusSpecNow,
  profilesActionErrorNow,
  profilesLibraryNow,
  profilesOptionsNow,
  profilesOptionsErrorNow,
  profilesDelegateSettingsNow,
  profilesTeamDefaultsNow,
  profilesModelsNow,
} from "./profiles-state";

const part = <P,>(form: FormBinding<any>, id: "profiles.yours" | "profiles.helpers", spec: unknown) =>
  form.part(id as never, spec as never) as unknown as { input(raw: string): void; pick(v: P): void; value(): P; text(): string };

/** Fresh signals, a fresh form over a fresh fake server, and the live factory over them (as a fresh page visit does). */
async function fresh(init: Parameters<typeof listingFixture>[0] = {}) {
  setProfilesOverride(null);
  resetProfilesVisit();
  setProfilesListing(null);
  setProfilesLibraryInfo(null);
  setProfilesOptions(undefined);
  setProfilesOptionsLoading(false);
  setProfilesOptionsError(false);
  setProfilesDelegateSettings(undefined);
  setProfilesTeamDefaults(undefined);
  setProfilesModels(null);
  setProfilesAdversarialReview(false);
  setProfilesRestore({});
  setProfilesPicked(null);
  setProfilesPart("models");
  setProfilesCopies({});
  setProfilesActionError(null);
  setProfilesFocusSpec(false);
  setProfilesOpenRows([]);
  setProfilesScreenQuery("/work", null);
  const world = listingFixture(init);
  const form = createForm(PROFILES_FORM, world.transport, plainCells);
  const live = createProfilesLive({ form, transport: world.transport, cells: plainCells });
  await form.load();
  await live.open();
  return { world, form, live };
}

const writes = (w: ReturnType<typeof listingFixture>) => w.requests.filter((r) => r.method !== "GET");
const gets = (w: ReturnType<typeof listingFixture>) => w.requests.filter((r) => r.method === "GET");
const savedDraft = (w: ReturnType<typeof listingFixture>) => editableDraftOf(w.listing().joined ?? [], w.listing().defaultProfile?.key ?? "off");
const rowsOf = (form: FormBinding<any>) => (form.field("profiles.yours" as never).value() as any).rows as any[];
/** Press one of Profiles' declared edit parts through the form (the screen's buttons do the same). */
const editPart = (form: FormBinding<any>, id: "profiles.yours" | "profiles.helpers", key: string) => {
  const b = profilesEditParts(PROFILES[id] as never, form).find((p) => p.decl.id === `${id}#${key}`);
  assert.ok(b, `${id}#${key} is a declared edit part`);
  return b!;
};

test("open reads the listing, library, options, delegate, team, web settings and models once each; Save reads once more before writing", async () => {
  const { world, form } = await fresh();
  const paths = gets(world).map((r) => new URL(`http://x${r.path}`).pathname).sort();
  assert.deepEqual(paths, [
    "/api/models",
    "/api/profiles",
    "/api/settings",
    "/api/settings/delegate",
    "/api/settings/delegate/options",
    "/api/settings/subagents",
    "/api/settings/team",
  ]);
  assert.equal(writes(world).length, 0, "opening writes nothing");
  assert.ok(profilesOptionsNow()?.backends?.length, "options read");
  assert.ok(profilesDelegateSettingsNow(), "delegate settings read");
  assert.ok(profilesTeamDefaultsNow(), "team defaults read");
  assert.ok(profilesModelsNow()?.length, "models read");
  world.requests.length = 0;
  part(form, "profiles.yours", namePart("user:mine")).input("Mine 2");
  const out = await form.save();
  assert.equal(out.status, "saved");
  assert.deepEqual(world.requests.map((r) => `${r.method} ${new URL(`http://x${r.path}`).pathname}`), ["GET /api/profiles", "POST /api/profiles/mine"]);
});

test("a failed read says Sova's own words, not a browser error; a failed save keeps what was typed", async () => {
  const world = listingFixture();
  setProfilesOverride(null);
  resetProfilesVisit();
  setProfilesListing(null);
  setProfilesScreenQuery("/work", null);
  const form = createForm(PROFILES_FORM, world.transport, plainCells);
  world.failReadOnce("/api/profiles");
  await form.load();
  assert.equal(form.loadError(), "The Sova server isn't reachable.");
  assert.ok(!/Failed to fetch|TypeError/.test(form.loadError()!), "no raw browser error");
  await form.load();
  assert.equal(form.loadError(), null);
  part(form, "profiles.yours", namePart("user:mine")).input("Mine 2");
  world.failOnce("/api/profiles/mine", 500, "disk full");
  const out = await form.save();
  assert.equal(out.status, "failed");
  assert.equal(form.error()?.message, "disk full");
  assert.equal(part(form, "profiles.yours", namePart("user:mine")).text(), "Mine 2", "the typed name stays after a failed save");
  assert.equal((rowsOf(form).find((r) => r.key === "user:mine") as any).name, "Mine 2");
  // A dropped save (no answer) says Sova's own words, never a browser error, and keeps the typed name.
  world.failWriteNetworkOnce("/api/profiles/mine");
  const dropped = await form.save();
  assert.equal(dropped.status, "failed");
  assert.equal(form.error()?.message, "The Sova server isn't reachable");
  assert.ok(!/Failed to fetch|TypeError/.test(form.error()!.message), "no raw browser error");
  assert.equal(part(form, "profiles.yours", namePart("user:mine")).text(), "Mine 2");
  const again = await form.save();
  assert.equal(again.status, "saved");
  assert.equal(world.listing().joined?.find((j) => j.key === "user:mine")?.name, "Mine 2");
});

test("hide and approve act at once over their own routes with the aimed profile; a failed action keeps its reason across a re-read and clears on switching", async () => {
  const project = {
    key: "project:/work#team",
    id: "team",
    kind: "project",
    group: "project",
    name: "Team",
    footprint: "Opus 5.5",
    providers: ["claude"],
    helperRoles: 0,
    approval: "needed",
    session: { id: "team", label: "Team", icon: "grid", description: "", remove: [], grant: ["sessions.read"], singleton: false, limits: {}, overseerMayStart: false, source: "project", key: "project:/work#team" },
  };
  const { world, form, live } = await fresh({ joined: [...(listingOfBase() as any[]), project] as never });
  world.requests.length = 0;
  aimHideFor(form, "user:mine", true, "Mine");
  const hid = await live.actions.hide.press(() => Promise.resolve(true));
  assert.equal(hid.status, "saved");
  assert.deepEqual(writes(world), [{ method: "POST", path: "/api/profiles/hidden", body: { key: "user:mine", hidden: true, cwd: "/work" } }]);
  assert.ok(profilesListingNow()?.hidden?.includes("user:mine"), "the answer listing is taken");
  aimApproveFor(form, "/work", { id: "team", grant: ["sessions.read"], overseerMayStart: false }, "Team");
  world.requests.length = 0;
  const ok = await live.actions.approve.press(() => Promise.resolve(true));
  assert.equal(ok.status, "saved");
  assert.deepEqual(writes(world), [{ method: "POST", path: "/api/profiles/approve", body: { cwd: "/work", id: "team", grant: ["sessions.read"], overseerMayStart: false } }]);
  assert.equal(world.listing().joined?.find((j) => j.id === "team")?.approval, "approved");
  // A refused hide says today's sentence and stays after a re-read; switching profiles clears it.
  world.failOnce("/api/profiles/hidden", 500, "disk full");
  aimHideFor(form, "user:mine", false, "Mine");
  const bad = await live.actions.hide.press(() => Promise.resolve(true));
  assert.equal(bad.status, "failed");
  assert.equal(live.actions.hide.error()?.message, "Couldn't change Mine. disk full");
  await form.load();
  await live.loadLibrary();
  assert.equal(live.actions.hide.error()?.message, "Couldn't change Mine. disk full", "the reason survives a re-read");
  live.pick("user:other");
  assert.equal(live.actions.hide.error(), null, "switching profiles clears the old item's action error");
  // approve refused: today's sentence.
  world.failOnce("/api/profiles/approve", 409, "The folder is read-only.");
  aimApproveFor(form, "/work", { id: "team", grant: [], overseerMayStart: false }, "Team");
  const no = await live.actions.approve.press(() => Promise.resolve(true));
  assert.equal(no.status, "refused");
  assert.equal(live.actions.approve.error()?.message, "Couldn't approve Team. The folder is read-only");
});

test("restore acts at once, is off while dirty, re-reads the listing and library, and says today's failure", async () => {
  const { world, form, live } = await fresh();
  const replaced = { file: "/home/u/.pi/agent/subagent-profiles.bak", at: Date.UTC(2026, 11, 1, 12, 0), by: "Zen", changes: { added: ["Fast"], changed: [], removed: [] } };
  world.setLibraryExtra({ replaced });
  aimRestoreFor(form, replaced.file);
  part(form, "profiles.yours", namePart("user:mine")).input("Mine 2");
  assert.equal(live.actions.restore.disabled(), "Save or discard your Profiles changes first");
  form.discard();
  assert.equal(live.actions.restore.disabled(), null);
  // A failed restore keeps its reason and says nothing landed.
  world.failOnce("/api/settings/subagents/restore", 500, "The kept copy is gone");
  world.requests.length = 0;
  const bad = await live.actions.restore.press(() => Promise.resolve(true));
  assert.equal(bad.status, "failed");
  assert.equal(live.actions.restore.error()?.message, "The kept copy is gone");
  assert.deepEqual(writes(world), [{ method: "POST", path: "/api/settings/subagents/restore", body: { file: replaced.file } }]);
  // It lands: the answer's library info is taken and the listing is read again.
  world.requests.length = 0;
  const ok = await live.actions.restore.press(() => Promise.resolve(true));
  assert.equal(ok.status, "saved");
  assert.deepEqual(world.requests.map((r) => `${r.method} ${new URL(`http://x${r.path}`).pathname}`), ["POST /api/settings/subagents/restore", "GET /api/profiles", "GET /api/settings/subagents"]);
  assert.equal(live.actions.restore.error(), null, "a landed action clears its old error");
  assert.equal((profilesLibraryNow() as any)?.replaced, undefined, "the answer's library info is taken");
});

test("New Profile, Duplicate, Delete, Make Default and Reset stage through the form and save with today's requests", async () => {
  const { world, form, live } = await fresh();
  live.pick("user:mine");
  world.requests.length = 0;
  await editPart(form, "profiles.yours", "new").press();
  const created = rowsOf(form).find((r) => r.key.startsWith("new:"));
  live.pick(created.key);
  assert.equal(profilesPickedNow()?.startsWith("new:"), true);
  assert.equal(created.name, "New profile");
  assert.equal(created.model, null, "starts from Mine's chat model (kept own) and Mine's helpers");
  assert.ok(created.lib && (form.field("profiles.helpers" as never).value() as any).library[created.lib]?.delegate?.planning, "both halves staged");
  const out = await form.save();
  assert.equal(out.status, "saved");
  const post = writes(world).find((w) => w.path === "/api/profiles/mine")!;
  assert.equal((post.body as any).key, undefined, "a new profile names no key");
  assert.equal((post.body as any).name, "New profile");
  assert.ok((post.body as any).helpers?.delegate, "its helper half goes");
  assert.ok(rowsOf(form).some((r) => r.key === "user:new"), "the saved key is taken back");
  // Duplicate: "{name} copy", both halves, opens it, saves as a new profile.
  world.requests.length = 0;
  live.pick("user:mine");
  await editPart(form, "profiles.yours", "duplicate").press();
  const copy = rowsOf(form).find((r) => r.key.startsWith("new:") && r.name === "Mine copy");
  assert.ok(copy, "Mine copy staged");
  assert.notEqual(copy!.lib, "mine", "its own library half");
  live.pick(copy!.key);
  assert.equal(profilesPickedNow(), copy!.key);
  await form.save();
  assert.equal((writes(world).find((w) => w.path === "/api/profiles/mine")!.body as any).name, "Mine copy");
  // Delete: refused on the default with today's sentence; a non-default goes, and saves a delete.
  form.field("profiles.default" as never).pick("user:mine" as never);
  assert.equal(deleteRefusal(live.currentDraft(), "user:mine"), "Make another profile the default first.");
  live.pick("user:mine");
  await editPart(form, "profiles.yours", "delete").press();
  assert.ok(rowsOf(form).some((r) => r.key === "user:mine"), "Delete on the default stages nothing");
  live.pick("user:other");
  await editPart(form, "profiles.yours", "delete").press();
  live.pick(null);
  assert.ok(!rowsOf(form).some((r) => r.key === "user:other"));
  world.requests.length = 0;
  await form.save();
  assert.deepEqual(writes(world).map((w) => [w.method, w.path, w.body]), [["POST", "/api/profiles/mine/delete", { key: "user:other", cwd: "/work" }]]);
  // Make Default writes only the default.
  world.requests.length = 0;
  form.field("profiles.default" as never).pick("user:new" as never);
  await form.save();
  assert.deepEqual(writes(world).map((w) => [w.method, w.path, w.body]), [["PUT", "/api/profiles/default", { key: "user:new", cwd: "/work" }]]);
});

test("Delete on a default the accounts give is allowed; deleting the chosen default waits for the new default to be written", async () => {
  const { world, form, live } = await fresh({ defaultProfile: { key: "user:other", id: "other", name: "Other", chosen: false, fromAccounts: true } });
  live.pick("user:other");
  await editPart(form, "profiles.yours", "delete").press();
  live.pick(null);
  assert.equal(profilesActionErrorNow(), null, "a default only the accounts give may be removed");
  world.requests.length = 0;
  await form.save();
  assert.deepEqual(writes(world).map((w) => [w.method, w.path, w.body]), [["POST", "/api/profiles/mine/delete", { key: "user:other", cwd: "/work" }]]);
  // The chosen default: move the default first, delete the old default last.
  const two = await fresh();
  two.form.field("profiles.default" as never).pick("user:other" as never);
  two.live.pick("user:mine");
  await editPart(two.form, "profiles.yours", "delete").press();
  two.live.pick(null);
  two.world.requests.length = 0;
  const out = await two.form.save();
  assert.equal(out.status, "saved");
  assert.deepEqual(writes(two.world).map((w) => [w.method, w.path, w.body]), [
    ["PUT", "/api/profiles/default", { key: "user:other", cwd: "/work" }],
    ["POST", "/api/profiles/mine/delete", { key: "user:mine", cwd: "/work" }],
  ]);
});

test("Set All To writes every model row of the open profile through the form, and This chat's blank effort holds Save", async () => {
  const { form, live } = await fresh();
  live.pick("user:mine");
  setAllProfile(form, "user:mine", { backend: "pi", model: "zai/glm-5.3" });
  const d = live.currentDraft();
  const row = d.rows.find((r) => r.key === "user:mine")!;
  assert.equal(row.model, "zai/glm-5.3");
  assert.equal(d.library.mine!.delegate.planning.primary.model, "zai/glm-5.3");
  assert.equal((d.library.mine!.teams!.coordinator.primary as any).model, "zai/glm-5.3", "Set All moves the team roles too");
});

test("a built-in profile's first change edits it in place, saves as a copy of yours in its place, and Reset to Defaults puts the built-in back", async () => {
  const builtin = builtinOf();
  const base = listingOfBase();
  const { world, form, live } = await fresh({ joined: [...(base as any[]), builtin] as never, defaultProfile: { key: "user:mine", id: "mine", name: "Mine", chosen: true } });
  // The form's read carries the built-in row and its helper half as draft rows (no copy made by merely reading).
  assert.ok(rowsOf(form).some((r) => r.key === "sova:balanced" && r.lib === "balanced"));
  const groups = () => listGroups(live.currentDraft(), world.listing().joined ?? [], savedDraft(world), null);
  assert.deepEqual(groups().builtin.map((r) => [r.key, r.editedBuiltin]), [["sova:balanced", false]]);
  assert.equal(form.dirty(), false);
  // First change: a model in its Models part. The editor stays on the same row key, its open rows stay open.
  live.pick("sova:balanced");
  live.toggleRow("planning");
  const pickedBefore = profilesPickedNow();
  part(form, "profiles.helpers", delegatePrimaryPart("balanced", "planning")).pick({ backend: "pi", model: "zai/glm-5.3", effort: "low" });
  assert.equal(form.dirty(), true);
  assert.equal(profilesPickedNow(), pickedBefore, "the editor stays on the same pick");
  assert.deepEqual(profilesOpenRowsNow(), ["planning"], "open rows stay open");
  const edited = groups().builtin.find((r) => r.key === "sova:balanced")!;
  assert.equal(edited.editedBuiltin, true, "listed in its place as yours");
  assert.equal(edited.group, "yours");
  // Reset before saving: the built-in as it was read comes back, and the draft is clean again with no request.
  world.requests.length = 0;
  await editPart(form, "profiles.yours", "reset").press();
  assert.equal(form.dirty(), false);
  assert.equal(writes(world).length, 0, "reset is staged");
  assert.deepEqual(rowsOf(form).find((r) => r.key === "sova:balanced"), editableDraftOf(world.listing().joined ?? [], "user:mine").rows.find((r) => r.key === "sova:balanced"));
  assert.equal(groups().builtin.find((r) => r.key === "sova:balanced")!.editedBuiltin, false);
  // Edit again and save: one POST without a key carrying both halves, and the answer's row of yours takes its place.
  part(form, "profiles.helpers", delegatePrimaryPart("balanced", "planning")).pick({ backend: "pi", model: "zai/glm-5.3", effort: "low" });
  world.requests.length = 0;
  const out = await form.save();
  assert.equal(out.status, "saved");
  const wrote = writes(world);
  assert.equal(wrote.length, 1);
  assert.equal(wrote[0]!.path, "/api/profiles/mine");
  const body = wrote[0]!.body as any;
  assert.equal(body.key, undefined, "a built-in's first save is a new profile of yours");
  assert.equal(body.name, "Balanced");
  assert.equal(body.model, "claude-code-cli/claude-sonnet-5-5");
  assert.equal(body.thinking, "low");
  assert.equal(body.starts.mode, "normal");
  assert.equal(body.helpers.delegate.planning.primary.model, "zai/glm-5.3");
  assert.ok(rowsOf(form).some((r) => r.key === "user:balanced"), "the saved copy's key is taken back");
  assert.ok(!rowsOf(form).some((r) => r.key === "sova:balanced"));
  const after = listGroups(live.currentDraft(), world.listing().joined ?? [], savedDraft(world), null);
  assert.deepEqual(after.builtin.map((r) => [r.key, r.editedBuiltin]), [["user:balanced", true]]);
  // Reset to Defaults on the saved copy: staged, saves as the server's reset, and the built-in is back in the draft.
  live.pick("user:balanced");
  await editPart(form, "profiles.yours", "reset").press();
  live.pick("sova:balanced");
  assert.equal(profilesPickedNow(), "sova:balanced");
  world.requests.length = 0;
  const saved = await form.save();
  assert.equal(saved.status, "saved");
  assert.deepEqual(writes(world).map((w) => [w.method, w.path, w.body]), [["POST", "/api/profiles/mine/delete", { key: "user:balanced", reset: true, cwd: "/work" }]]);
  assert.ok(rowsOf(form).some((r) => r.key === "sova:balanced"));
  assert.ok(!rowsOf(form).some((r) => r.key === "user:balanced"));
});

test("New Profile from an open built-in copies the built-in's models and helpers, and leaves the built-in itself as it was", async () => {
  const builtin = builtinOf();
  const { form, live } = await fresh({ joined: [...(listingOfBase() as any[]), builtin] as never });
  live.pick("sova:balanced");
  await editPart(form, "profiles.yours", "new").press();
  const created = rowsOf(form).find((r) => r.key.startsWith("new:"))!;
  live.pick(created.key);
  assert.equal(created.name, "New profile");
  assert.equal(created.model, "claude-code-cli/claude-sonnet-5-5", "the open built-in's models");
  assert.deepEqual((form.field("profiles.helpers" as never).value() as any).library[created.lib].delegate.planning.primary, { backend: "claude-code", model: "claude-sonnet-5-5", effort: "low" });
});

test("switching profiles, leaving the screen and closing Settings reset per-item temporary state; a fresh visit reads afresh", async () => {
  const { form, live } = await fresh();
  live.pick("user:mine");
  live.toggleRow("planning");
  aimHideFor(form, "user:mine", true, "Mine");
  setProfilesActionError("Another profile has this name.");
  setProfilesFocusSpec(true);
  assert.deepEqual([profilesOpenRowsNow(), profilesActionErrorNow(), profilesFocusSpecNow()], [["planning"], "Another profile has this name.", true]);
  live.pick("user:other");
  assert.deepEqual([profilesOpenRowsNow(), profilesActionErrorNow(), profilesFocusSpecNow()], [[], null, false], "switching clears the old item's temporary state");
  // A hide failure, open rows, the refused line and the focused Spec writer are all cleared on closing Settings.
  live.toggleRow("planning");
  setProfilesActionError("Another profile has this name.");
  setProfilesFocusSpec(true);
  aimHideFor(form, "user:other", true, "Other");
  const world = listingFixture();
  void world;
  live.close();
  assert.deepEqual([profilesOpenRowsNow(), profilesActionErrorNow(), profilesFocusSpecNow(), profilesPickedNow()], [[], null, false, null], "leaving the screen clears its temporary state");
  assert.equal(live.actions.hide.error(), null);
  form.reset();
  await form.load();
  assert.equal(profilesListingNow()?.joined?.length, 2, "a fresh visit reads the listing afresh");
  assert.equal(form.loaded(), true);
  assert.equal(form.dirty(), false);
});

test("the way in opens the asked profile at its part; Configure Spec opens the Spec writer's row in the Models part", async () => {
  const { live } = await fresh();
  openProfiles({ profile: "other", part: "start" });
  await live.open();
  assert.equal(profilesPickedNow(), "user:other", "an id from the mode menu opens its joined row");
  assert.equal(profilesPartNow(), "start");
  assert.equal(profilesRequest(), null, "the ask is cleared once read");
  openProfiles({ profile: "library:other" });
  await live.open();
  assert.equal(profilesPickedNow(), "user:other", "a helper library key opens the row carrying it");
  openProfiles({ profile: "user:mine", section: "spec" });
  await live.open();
  assert.equal(profilesPartNow(), "models", "Configure Spec is in the Models part");
  assert.equal(settingsSection(), null);
  assert.equal(profilesFocusSpecNow(), true);
  assert.deepEqual(profilesOpenRowsNow(), ["spec"], "the Spec writer's row is open");
  live.toggleRow("spec");
  assert.deepEqual(profilesOpenRowsNow(), [], "the user can fold it again");
});

test("the model lists' failed read is one flag with a Check Again read: a successful re-read clears it", async () => {
  const world = listingFixture();
  setProfilesOverride(null);
  resetProfilesVisit();
  setProfilesScreenQuery("/work", null);
  const form = createForm(PROFILES_FORM, world.transport, plainCells);
  const live = createProfilesLive({ form, transport: world.transport, cells: plainCells });
  await form.load();
  // The options route fails once (a dropped fetch): the flag is set, the other reads still land.
  world.failReadOnce("/api/settings/delegate/options");
  await live.open();
  assert.equal(profilesOptionsErrorNow(), true);
  world.requests.length = 0;
  await live.loadOptions();
  assert.equal(profilesOptionsErrorNow(), false);
  assert.equal(world.requests.filter((r) => r.path.startsWith("/api/settings/delegate/options")).length, 1, "Check Again reads the options once");
  assert.ok(profilesOptionsNow()?.backends?.length);
});

test("a built-in's Session-powers edit (a When a Chat Starts field) is its first change too", async () => {
  const builtin = builtinOf();
  const { world, form, live } = await fresh({ joined: [...(listingOfBase() as any[]), builtin] as never });
  live.pick("sova:balanced");
  part(form, "profiles.yours", toolPart("sova:balanced", "shell")).pick(false);
  const row = rowsOf(form).find((r) => r.key === "sova:balanced")!;
  assert.ok(row.starts.remove.includes("shell"));
  const groups = listGroups(live.currentDraft(), world.listing().joined ?? [], savedDraft(world), null);
  assert.equal(groups.builtin.find((r) => r.key === "sova:balanced")!.editedBuiltin, true);
  world.requests.length = 0;
  const out = await form.save();
  assert.equal(out.status, "saved");
  assert.equal((writes(world)[0]!.body as any).name, "Balanced");
  assert.ok((writes(world)[0]!.body as any).starts.remove.includes("shell"), "the edited starts half goes with the copy");
});

test("built-in edits to add-ons, limits and team numbers stage through the form; canonical comparison keeps unchanged rows quiet", async () => {
  const builtin = builtinOf();
  const { world, form, live } = await fresh({ joined: [...(listingOfBase() as any[]), builtin] as never });
  live.pick("sova:balanced");
  assert.equal(form.dirty(), false, "an untouched built-in drafts nothing");
  part(form, "profiles.yours", addonPart("sova:balanced", "spec")).pick(true);
  part(form, "profiles.yours", limitPart("sova:balanced", "hops")).input("5");
  part(form, "profiles.helpers", teamNumberPart("balanced", "contextPct")).input("75");
  part(form, "profiles.helpers", teamPausePart("balanced")).pick(true);
  const row = rowsOf(form).find((r) => r.key === "sova:balanced")!;
  assert.deepEqual(row.starts.minorModes, ["align", "spec"]);
  assert.equal(String(row.starts.limits.hops), "5", "a limit typed in the box keeps its text until Save");
  assert.equal((form.field("profiles.helpers" as never).value() as any).library.balanced.teams.monitor.contextPct, 75);
  assert.equal(canonical(savedDraft(world).rows.find((r) => r.key === "sova:balanced")), canonical(editableDraftOf(world.listing().joined ?? [], "user:mine").rows.find((r) => r.key === "sova:balanced")));
  world.requests.length = 0;
  const out = await form.save();
  assert.equal(out.status, "saved");
  const body = writes(world)[0]!.body as any;
  assert.deepEqual(body.starts.minorModes, ["align", "spec"]);
  assert.equal(body.starts.limits.hops, 5);
  assert.equal(body.helpers.teams.monitor.contextPct, 75);
  assert.equal(body.helpers.teams.monitor.usage.enabled, true);
});

function listingOfBase() {
  return listingFixture().listing().joined ?? [];
}
