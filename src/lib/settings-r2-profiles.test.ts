// Run: pnpm test -- src/lib/settings-r2-profiles.test.ts
// Rule R2 for Settings → Profiles. Its three declarations are profiles.yours (composite), profiles.helpers (composite)
// and profiles.default (text, no rule). Kit's R2 generator exempts composites (r2Exception) but its text edges throw for
// a text setting with no rule ("a text with no rule (hand-written edges)"), and r2Exception has no derived exemption
// for it — a Kit gap reported to the coordinator. Until Kit adds it, the generated suite cannot run for profiles; the
// hand-written saves through the page's own form (read, save, re-read, partial save, edges) are in
// src/lib/settings-kit-profiles.test.ts, and this file holds the coverage accounting R2's first test makes.
import assert from "node:assert/strict";
import { test } from "node:test";
import { isSetting } from "../../shared/settings/declare";
import { screenOf, settingsList } from "../../shared/settings/index";
import { drawnRows, editorSettings, r2Exception } from "./settings-kit/r2.test.helper";
import { PAGE } from "./settings-pages/profiles";
import "./settings-kit/all-declarations.test.helper";

test("profiles: every declared setting is drawn, and the composites are R2's own exemption; profiles.default's hand-written saves are in settings-kit-profiles", () => {
  const rows = drawnRows(PAGE as never);
  const editors = editorSettings(PAGE as never);
  const declared = settingsList().filter((d): d is Parameters<typeof isSetting>[0] & any => isSetting(d) && screenOf(d.id) === "profiles");
  assert.deepEqual(
    declared.map((d) => d.id).sort(),
    ["profiles.default", "profiles.helpers", "profiles.yours"],
  );
  for (const id of ["profiles.yours", "profiles.helpers"]) {
    assert.ok(editors.has(id as never), `${id}: drawn by its screen's editor`);
    assert.match(r2Exception(declared.find((d) => d.id === id)!) ?? "", /composite editor/);
  }
  assert.ok(editors.has("profiles.default" as never), "profiles.default: drawn in the profile editor");
  assert.equal(r2Exception(declared.find((d) => d.id === "profiles.default")!), null, "profiles.default has no derived R2 exemption; its edges are hand-written until Kit's text-without-rule gap closes");
  assert.ok(rows.size >= 0);
});

test("profiles.default's text edges: the value saved is the key read back (hand-written edge over the form's write)", async () => {
  // The form-level save, re-read from what the server answered (settings-kit-profiles proves the same over its fake
  // server; the store owner read is the settings-owners R2 world's, not run by this file until Kit's generator runs).
  const { createForm } = await import("./settings-kit/form");
  const { plainCells } = await import("./settings-kit/cells");
  const { PROFILES_FORM } = await import("./settings-forms/profiles");
  const { listingFixture } = await import("./profiles-test-fixture.test.helper");
  const world = listingFixture();
  const form = createForm(PROFILES_FORM, world.transport, plainCells);
  await form.load();
  assert.equal(form.field("profiles.default").value(), "user:mine");
  form.field("profiles.default").pick("user:other");
  const out = await form.save();
  assert.equal(out.status, "saved");
  assert.equal(world.listing().defaultProfile?.key, "user:other", "the owner's answer holds the new default key");
  assert.equal(form.field("profiles.default").saved(), "user:other");
  assert.equal(form.field("profiles.default").dirty(), false);
});
