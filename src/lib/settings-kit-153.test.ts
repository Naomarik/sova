// Run: pnpm test -- src/lib/settings-kit-153.test.ts
// Item 153 + item 184 (q14): R1 draws a partial:true write state for every editable form (no savePartial opt-in any
// more) and checks that each form's partial banner says the kit's "Your other changes were saved." sentence — and the
// quote lookup for #save-error reads the partial states' banners too.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { FormBinding, FormSpec } from "../../shared/settings-kit";
import {
  bannerProblems,
  loadR1Screen,
  partialStatesFor,
  primerOver,
  R1_NOTES,
  textsOfMark,
  unsaidWords,
  type R1Sentences,
} from "./settings-kit/r1.test.helper";

const component = new URL("./settings-kit/r1-options.test.helper.tsx", import.meta.url);
const KIT_SENTENCE = "Your other changes were saved.";

test("item 153 + 184: R1 draws a partial write state for every editable form (no opt-in) and its banner says the kit's q14 sentence", async () => {
  const { OPTIONS_SPECS, PER_FORM_WORDS } = await import("./settings-kit/r1-options.test.helper");
  const screen = await loadR1Screen("alignment", { component, words: "PER_FORM_WORDS" });
  const { renderToString } = await import("solid-js/web");
  const page = { screen: "alignment", sections: [{ id: "all", title: "All", items: OPTIONS_SPECS.flatMap((sp) => sp.settings.map((row) => ({ row }))) }] };
  const html = (f: () => unknown) => renderToString(f as never).replace(/ data-hk="[^"]*"/g, "").replace(/<!--[\s\S]*?-->/g, "");
  const render = (forms: readonly FormBinding<any>[]) => html(() => screen.PageView({ page: page as never, forms, words: PER_FORM_WORDS } as never));
  const states = await partialStatesFor("alignment", OPTIONS_SPECS, screen.sentencesOf, primerOver(render));
  assert.deepEqual(states.map((s) => s.form.label), ["Align file", "Review"], "one partial state per editable form, in order — no savePartial opt-in decides");
  for (const s of states) {
    assert.equal(s.sentences.savePartial, KIT_SENTENCE, "every form's sentences carry the kit's q14 sentence");
    assert.equal(s.immediate, false);
    assert.ok(s.out.includes(KIT_SENTENCE), `${s.form.label}'s partial banner says the kit's q14 sentence`);
    assert.ok(!s.out.includes("unchanged"), "a partial banner never says the saved setting is unchanged");
  }
  const sentences: R1Sentences = states[0]!.sentences;
  const base = {
    ready: "",
    readFailed: { out: "", sentences: [] },
    saveFailed: [],
    savedWithNotes: { out: `<div data-item="frame:alignment#save-notes">${sentences.savedWithNotes} ${R1_NOTES.join(" ")}</div>`, sentences, immediate: false },
  };
  assert.deepEqual(bannerProblems("alignment", { ...base, partials: states }), [], "each form's partial banner passes with the kit's sentence");
  // Fixture banners dropping the sentence are red, one line per form.
  const dropped = states.map((s) => ({ ...s, out: s.out.split(KIT_SENTENCE).join("") }));
  assert.deepEqual(
    bannerProblems("alignment", { ...base, partials: dropped }),
    states.map(() => `the partial save doesn't say "${KIT_SENTENCE}"`),
    "a partial banner dropping the kit's sentence is red",
  );
});

test("item 153: the quote lookup for #save-error reads the partial states' banners too (textsOfMark accepts several renders)", () => {
  const failed = `<div data-item="frame:alignment#save-error"><p>Couldn't save.</p><p>boom.</p></div>`;
  const partial = `<div data-item="frame:alignment#save-error"><p>Couldn't save.</p><p>One part landed. Your other changes were saved.</p></div>`;
  const texts = textsOfMark("frame:alignment#save-error", [failed, partial], []);
  assert.deepEqual(unsaidWords('"Your other changes were saved."', texts), [], "a quote only the partial banner says is found");
  assert.deepEqual(unsaidWords('"boom."', texts), []);
  assert.deepEqual(unsaidWords('"never said"', texts), ["never said"]);
});
