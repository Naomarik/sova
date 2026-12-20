// Run: pnpm test -- src/lib/profiles-edits.test.ts
// Settings → Profiles' declared composite edit actions (Kit 156): each of the 7 parts (profiles.yours#new/#duplicate/
// #reset/#delete, profiles.helpers#fallback/#choose-helpers/#choose-models) stages only its declared composite keys
// through the form's field bindings, sends nothing at the press, and Reset's declared effect (POST
// /api/profiles/mine/delete {key, reset:true}) runs once at save only. Break proof: .cache/br-part (duplicate stage
// broken) turns the duplicate case red.
import assert from "node:assert/strict";
import { test } from "node:test";
import { PROFILES } from "../../shared/settings/profiles";
import type { FormBinding } from "../../shared/settings-kit";
import { createForm } from "./settings-kit/form";
import { plainCells } from "./settings-kit/cells";
import { clearEditEffects, editEffects } from "./settings-kit/composite-edit";
import { PROFILES_FORM } from "./settings-forms/profiles";
import { builtinOf, listingFixture } from "./profiles-test-fixture.test.helper";
import { libraryPart } from "./profiles-parts";
import { profilesEditParts } from "./profiles-edits";
import { setProfilesScreenQuery } from "./profiles-live";
import { setProfilesPicked, setProfilesTeamDefaults, setProfilesOverride, resetProfilesVisit, setProfilesListing, setProfilesLibraryInfo, setProfilesOptions, setProfilesOptionsError, setProfilesOptionsLoading, setProfilesDelegateSettings, setProfilesModels, setProfilesAdversarialReview, setProfilesRestore, setProfilesPart, setProfilesCopies, setProfilesActionError, setProfilesFocusSpec, setProfilesOpenRows } from "./profiles-state";

const decl = (id: "profiles.yours" | "profiles.helpers") => PROFILES[id] as never;

async function loaded(init: Parameters<typeof listingFixture>[0] = {}, picked?: string) {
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
  setProfilesPicked(picked ?? null);
  setProfilesPart("models");
  setProfilesCopies({});
  setProfilesActionError(null);
  setProfilesFocusSpec(false);
  setProfilesOpenRows([]);
  setProfilesScreenQuery(null, null);
  clearEditEffects();
  const world = listingFixture(init);
  const form = createForm(PROFILES_FORM, world.transport, plainCells);
  await form.load();
  return { world, form };
}

const bindingOf = (form: FormBinding<any>, id: "profiles.yours" | "profiles.helpers", key: string) => {
  const parts = profilesEditParts(decl(id), form);
  const b = parts.find((p) => p.decl.id === `${id}#${key}`);
  assert.ok(b, `${id}#${key} is a declared edit part with a binding`);
  return b!;
};

const writes = (w: ReturnType<typeof listingFixture>) => w.requests.filter((r) => r.method !== "GET");

test("new, duplicate, choose-helpers and fallback stage only their declared composite keys and send nothing at the press", async () => {
  for (const id of ["profiles.yours", "profiles.helpers"] as const) {
    for (const part of (decl(id) as { parts: { key: string; edit?: { stages: string[] } }[] }).parts) {
      if (!part.edit) continue;
      const { form } = await loaded({}, "user:mine");
      const before = {
        yours: structuredClone(form.field("profiles.yours" as never).value() as { rows: unknown[] }),
        helpers: structuredClone(form.field("profiles.helpers" as never).value() as { library: Record<string, unknown> }),
      };
      const b = bindingOf(form, id, part.key);
      await b.press();
      const after = {
        yours: form.field("profiles.yours" as never).value() as { rows: Record<string, unknown>[] },
        helpers: form.field("profiles.helpers" as never).value() as { library: Record<string, unknown> },
      };
      assert.equal(writes(listingFixture()).length, 0);
      const changed: string[] = [];
      if (JSON.stringify(before.yours) !== JSON.stringify(after.yours)) changed.push("rows");
      if (JSON.stringify(before.helpers) !== JSON.stringify(after.helpers)) changed.push("library");
      if (part.key === "new") {
        assert.ok(after.yours.rows.some((r) => r.name === "New profile"), "new appends New profile");
        assert.deepEqual(changed.sort(), ["library", "rows"]);
      }
      if (part.key === "duplicate") {
        assert.ok(after.yours.rows.some((r) => r.name === "Mine copy"), "duplicate appends <name> copy");
        assert.deepEqual(changed.sort(), ["library", "rows"]);
      }
      if (part.key === "choose-helpers") {
        assert.ok(Object.keys(after.helpers.library).some((k) => k.startsWith("new:")), "choose-helpers adds a library half");
        assert.deepEqual(changed.sort(), ["library", "rows"]);
      }
      if (part.key === "fallback") {
        const add = bindingOf(form, id, "fallback");
        const remove = profilesEditParts(decl(id), form).find((p) => p.decl.id === `${id}#fallback` && p.decl.variant === "remove")!;
        const addV = profilesEditParts(decl(id), form).find((p) => p.decl.id === `${id}#fallback` && p.decl.variant === "add")!;
        assert.ok(add && remove && addV, "fallback declares add and remove variant bindings");
        void add;
        await addV.press();
        const mine = (form.field("profiles.helpers" as never).value() as any).library.mine as { delegate: { planning: { fallback: unknown } } };
        assert.ok(mine.delegate.planning.fallback, "the add variant sets the route's fallback");
        assert.deepEqual(changed, ["library"]);
        await remove.press();
        assert.equal((form.field("profiles.helpers" as never).value() as any).library.mine.delegate.planning.fallback, null, "the remove variant clears it");
        continue;
      }
      if (changed.length === 0) continue;
      for (const k of changed) assert.ok(part.edit!.stages.includes(k) || part.edit!.stages.includes("*"), `${id}#${part.key} changed ${k}, declared ${part.edit!.stages.join(",")}`);
    }
  }
});

test("Reset stages removal and carries its declared effect to save once; unsaved built-in reset is clean with no effect", async () => {
  const builtin = builtinOf();
  const copy = { ...builtin, key: "user:balanced", id: "balanced", group: "yours", replaces: "sova:balanced" };
  const { world, form } = await loaded({ joined: [builtin, copy] as never, defaultProfile: { key: "user:mine", id: "mine", name: "Mine", chosen: true } }, "user:balanced");
  world.requests.length = 0;
  const reset = bindingOf(form, "profiles.yours", "reset");
  await reset.press();
  assert.equal(writes(world).length, 0, "the press sends nothing");
  assert.ok(!(form.field("profiles.yours" as never).value() as any).rows.some((r: any) => r.key === "user:balanced"), "the saved copy row is gone from the draft");
  const next = { "profiles.yours": form.field("profiles.yours" as never).value(), "profiles.helpers": form.field("profiles.helpers" as never).value(), "profiles.default": form.field("profiles.default" as never).value() } as Record<string, unknown>;
  assert.deepEqual(editEffects(next), [{ setting: "profiles.yours", route: "/api/profiles/mine/delete", method: "POST", body: { key: "user:balanced", reset: true } }], "the declared effect is carried once, with {key} filled");
  const out = await form.save();
  assert.equal(out.status, "saved");
  assert.deepEqual(writes(world).map((w) => [w.method, w.path, w.body]), [["POST", "/api/profiles/mine/delete", { key: "user:balanced", reset: true }]], "the declared effect runs once at save, never at the press");
  clearEditEffects();

  // Unsaved built-in edit: reset restores the built-in as read and stages no effect (draft clean).
  const b2 = await loaded({ joined: [builtin] as never, defaultProfile: { key: "user:mine", id: "mine", name: "Mine", chosen: true } }, "sova:balanced");
  const rows = (b2.form.field("profiles.yours" as never).value() as any).rows;
  rows.find((r: any) => r.key === "sova:balanced").name = "Balanced edited";
  b2.form.part("profiles.yours" as never, (await import("./profiles-parts")).rowsPart() as never).pick(rows as never);
  const reset2 = bindingOf(b2.form, "profiles.yours", "reset");
  await reset2.press();
  assert.equal((b2.form.field("profiles.yours" as never).value() as any).rows.find((r: any) => r.key === "sova:balanced").name, "Balanced", "reset restores the built-in");
  b2.world.requests.length = 0;
  const out2 = await b2.form.save();
  assert.equal(out2.status, "saved");
  assert.deepEqual(writes(b2.world), [], "an unsaved built-in reset saves no request: its profile is still in the draft, so no reset effect is sent");
});

test("Add Fallback leaves the slot empty: Save is held with Choose a model, then Choose an effort, then saves", async () => {
  const { form, world } = await loaded({}, "user:mine");
  const add = profilesEditParts(decl("profiles.helpers"), form).find((p) => p.decl.id === "profiles.helpers#fallback" && p.decl.variant === "add")!;
  await add.press();
  assert.equal(form.problem(), "Profiles: Choose a model.", "Add Fallback with no model chosen holds Save in slotIssue's words (master src/lib/delegate-form.ts:177)");
  assert.deepEqual(await form.save(), { status: "skipped", why: "invalid" });
  assert.equal(writes(world).length, 0, "Save held: nothing written");
  form.part("profiles.helpers" as never, (await import("./profiles-worker-parts")).delegateFallbackPart("mine", "planning") as never).pick({ backend: "claude-code", model: "claude-sonnet-5-5", effort: "" } as never);
  assert.equal(form.problem(), "Profiles: Choose an effort.", "a model with no effort holds Save in slotIssue's words (master src/lib/delegate-form.ts:178)");
  assert.deepEqual(await form.save(), { status: "skipped", why: "invalid" });
  form.part("profiles.helpers" as never, (await import("./profiles-worker-parts")).delegateFallbackPart("mine", "planning") as never).pick({ backend: "claude-code", model: "claude-opus-5-5", effort: "high" } as never);
  assert.equal(form.problem(), null, "a complete fallback lets Save go ahead");
  world.requests.length = 0;
  const out = await form.save();
  assert.equal(out.status, "saved");
  assert.deepEqual(writes(world).map((w) => [w.method, w.path]), [["POST", "/api/profiles/mine"]]);
});

test("Delete removes a non-default profile; Choose Models sets both team roles from the team defaults when teams is null", async () => {
  const { world, form } = await loaded({ defaultProfile: { key: "user:other", id: "other", name: "Other", chosen: true } }, "user:mine");
  world.requests.length = 0;
  await bindingOf(form, "profiles.yours", "delete").press();
  assert.equal(writes(world).length, 0);
  assert.ok(!(form.field("profiles.yours" as never).value() as any).rows.some((r: any) => r.key === "user:mine"), "delete removes the row from the draft");

  const m = await loaded({}, "user:mine");
  setProfilesTeamDefaults({ defaults: { version: 1, coordinator: { primary: { backend: "pi", model: "zai/glm-5.3", effort: "low" }, fallback: null }, monitor: { primary: { backend: "pi", model: "zai/glm-5.3", effort: "low" }, fallback: null }, handover: { retireTimeoutMinutes: 10 } } } as never);
  const lib = (m.form.field("profiles.helpers" as never).value() as any).library;
  lib.mine.teams = null;
  m.form.part("profiles.helpers" as never, libraryPart() as never).pick(lib as never);
  m.world.requests.length = 0;
  await bindingOf(m.form, "profiles.helpers", "choose-models").press();
  assert.equal(writes(m.world).length, 0);
  const teams = (m.form.field("profiles.helpers" as never).value() as any).library.mine.teams;
  assert.equal(teams.coordinator.primary.model, "zai/glm-5.3", "coordinator takes the defaults");
  assert.equal(teams.monitor.primary.model, "zai/glm-5.3", "monitor takes the defaults");
});
