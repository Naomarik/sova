// Run: pnpm test src/lib/profiles-folded-rows.test.ts
// Settings → Profiles' role rows, folded: each says its own worker (or why it has none) beside its label, before anything
// is opened. The kit rebuild (cddeed57d) drew the label alone, so every row read as empty; here the screen is drawn over
// its own form with no row open, and each row's words are read back.
import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToString } from "solid-js/web";
import type { FormBinding } from "../../shared/settings-kit";
import { createForm } from "./settings-kit/form";
import { plainCells } from "./settings-kit/cells";
import { PROFILES_FORM } from "./settings-forms/profiles";
import { listingFixture } from "./profiles-test-fixture.test.helper";
import { HELPER, PROFILES_R1_DELEGATE_SETTINGS, PROFILES_R1_OPTIONS, ROW, listingOf } from "./profiles-r1-fixtures.test.helper";
import { libraryPart, rowsPart } from "./profiles-parts";
import type { Helpers } from "./profiles-settings";
import { setProfilesOverride, type ProfilesOverride } from "./profiles-state";
import { loadR1Screen } from "./settings-kit/r1.test.helper";
import { PAGE } from "./settings-pages/profiles";

const screen = await loadR1Screen("profiles", {
  component: new URL("../components/ProfilesSettings.tsx", import.meta.url),
  helper: new URL("../components/ProfilesSettings.r1.test.helper.tsx", import.meta.url),
  words: "PROFILES_WORDS",
  views: "PROFILES_VIEWS",
  editors: "PROFILES_EDITORS",
  actions: "PROFILES_ACTIONS",
  offer: "PROFILES_OFFER",
  states: "PROFILES_STATES",
  primeFrom: "profile: yours",
});

const ROLES = ["Planning", "Investigation", "Routine", "Complex", "Coordinator", "Monitor", "Spec writer", "Reviewer"];

/** What each role's row says, folded: the text from its label to the next role's label or the next heading. */
async function folded(helpers: Partial<Helpers> = {}, over: ProfilesOverride = {}): Promise<Record<string, string>> {
  const form = createForm(PROFILES_FORM, listingFixture().transport, plainCells) as FormBinding<any>;
  await form.load();
  form.part("profiles.yours" as never, rowsPart() as never).pick([ROW()] as never);
  form.part("profiles.helpers" as never, libraryPart() as never).pick({ mine: HELPER(helpers) } as never);
  setProfilesOverride({
    listing: listingOf(),
    options: PROFILES_R1_OPTIONS as never,
    optionsError: false,
    delegateSettings: PROFILES_R1_DELEGATE_SETTINGS as never,
    adversarialReview: true,
    picked: "user:mine",
    part: "models",
    openRows: [],
    ...over,
  });
  const html = renderToString(() =>
    screen.PageView({ page: PAGE, forms: [form], words: screen.words, views: screen.views, editors: screen.editors, actions: screen.actions, offer: screen.offer } as never),
  );
  const words = html
    .slice(html.indexOf('id="profiles-group-delegate"'))
    .replace(/<h[1-6]\b/g, "\n<h4")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;|\u00a0/g, " ")
    .replace(/[^\S\n]+/g, " ");
  const at = ROLES.map((label) => ({ label, i: words.search(new RegExp(`(^|[>\\s])${label}(?= )`)) }));
  return Object.fromEntries(
    at.map(({ label, i }, n) => {
      assert.ok(i >= 0, `${label} is drawn`);
      const from = i + label.length + 1;
      const heading = words.indexOf("\n", from);
      const next = at[n + 1]?.i ?? words.length;
      return [label, words.slice(from, Math.min(next, heading < 0 ? words.length : heading)).trim()];
    }),
  );
}

test("folded, every role row says its model, its backend and its effort, and its fallback when it has one", async () => {
  const rows = await folded();
  const says = (label: string, ...parts: string[]) => {
    for (const part of parts) assert.ok(rows[label]!.includes(part), `${label} says ${part}: "${rows[label]}"`);
  };
  says("Planning", "Sonnet 5.5", "Claude Code", "low");
  says("Investigation", "glm-5.3", "pi", "medium");
  says("Routine", "glm-5.3", "low", "Fallback", "high");
  says("Complex", "Opus 5.5", "Claude Code", "high");
  says("Coordinator", "Sonnet 5.5", "Claude Code", "low");
  says("Monitor", "Sonnet 5.5", "Claude Code", "low");
  says("Spec writer", "glm-5.3", "medium");
  says("Reviewer", "glm-5.3", "medium");
  assert.doesNotMatch(rows.Planning!, /Fallback/, "no fallback, none named");
});

test("folded, a role with no worker says why, and a pick that can't be used or checked says so", async () => {
  const off = await folded({ teams: null, specWriter: null, reviewer: null });
  assert.equal(off.Coordinator, "Uses the chat's own model");
  assert.ok(off.Monitor!.startsWith("Uses the chat's own model"), off.Monitor);
  assert.equal(off["Spec writer"], "Off · the session writes it");
  assert.equal(off.Reviewer, "Off · no review");
  const gone = HELPER();
  gone.delegate.planning.primary = { backend: "pi", model: "other/retired-model", effort: "low" } as never;
  const missing = await folded({ delegate: gone.delegate });
  assert.match(missing.Planning!, /retired-model.*Not offered/);
  const unchecked = await folded({}, { options: undefined, optionsError: true });
  assert.match(unchecked.Investigation!, /glm-5\.3.*Not verified/);
  const reading = await folded({}, { options: undefined, optionsError: false });
  assert.match(reading.Investigation!, /glm-5\.3/);
  assert.doesNotMatch(reading.Investigation!, /Not (verified|offered)/, "nothing is said while the offer is still read");
});
