// Run: pnpm test -- src/lib/profiles-footer-name.test.ts
// W1 (desk 5): the R1 `unquoted` "Profiles" exemption for PRF-002 names the footer's form name. This test holds that
// name where the footer draws it: the Profiles form joins the footer registry with its own label, and the footer's own
// status line reads "Unsaved: Profiles" / "Saved Profiles." (SettingsDialog.tsx:131,347 through footerStatus).
// Time (R6): milliseconds (pure modules, no SSR compile).
import assert from "node:assert/strict";
import { test } from "node:test";
import "./profiles-draft";
import { PROFILES_FORM } from "./settings-forms/profiles";
import { footerStatus, gatedForms } from "./settings-draft";

test("Profiles' form is named Profiles where the footer draws it: its label joins the footer and reads Unsaved: Profiles / Saved Profiles.", () => {
  const form = gatedForms().find((f) => f.tab === "profiles");
  assert.ok(form, "the Profiles form joined the footer registry");
  assert.equal(form!.label, "Profiles", "the footer draws the form's name from its label");
  assert.equal(PROFILES_FORM.label, "Profiles");
  assert.equal(footerStatus({ saving: false, dirty: [form!], problem: null, failed: [], lastSaved: [] }), "Unsaved: Profiles", "the footer's unsaved line names Profiles");
  assert.equal(footerStatus({ saving: false, dirty: [], problem: null, failed: [], lastSaved: [form!] }), "Saved Profiles.", "the footer's saved line names Profiles");
});
