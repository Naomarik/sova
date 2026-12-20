// Run: pnpm test -- src/lib/settings-kit-153.test.ts
// Item 153: R1 draws a partial:true write state for every form declaring savePartial (item 72) and checks its quotes
// there — including when the declaring form isn't the first form makeDirty would edit — and the parity quote check
// looks for `#save-error` quotes in those partial renders too.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { FormBinding, FormStatus, FormSpec } from "../../shared/settings-kit";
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

test("item 153: R1 draws a partial write state for the second form declaring savePartial, not only the first form, and its banner is checked", async () => {
  const { OPTIONS_SPECS } = await import("./settings-kit/r1-options.test.helper");
  const screen = await loadR1Screen("alignment", { component, words: "PARTIAL_PER_FORM" });
  const { renderToString } = await import("solid-js/web");
  const page = { screen: "alignment", sections: [{ id: "all", title: "All", items: OPTIONS_SPECS.flatMap((sp) => sp.settings.map((row) => ({ row }))) }] };
  const html = (f: () => unknown) => renderToString(f as never).replace(/ data-hk="[^"]*"/g, "").replace(/<!--[\s\S]*?-->/g, "");
  const words = (await import("./settings-kit/r1-options.test.helper")).PARTIAL_PER_FORM;
  const render = (forms: readonly FormBinding<any>[]) => html(() => screen.PageView({ page: page as never, forms, words } as never));
  const states = await partialStatesFor("alignment", OPTIONS_SPECS, screen.sentencesOf, primerOver(render));
  assert.equal(states.length, 1, "only the Review form declares savePartial: one partial state for it");
  assert.equal(states[0]!.form, states[0]!.forms[1], "the partial state edits the Review form (second), not the align file form makeDirty picks first");
  assert.equal(states[0]!.form.label, "Review");
  assert.equal(states[0]!.immediate, false);
  const sentence = states[0]!.sentences.savePartial!;
  assert.equal(sentence, "Your review changes were saved.");
  assert.match(states[0]!.out, /Your review changes were saved\./, "the partial banner says the Review form's own savePartial sentence");
  const sentences: R1Sentences = states[0]!.sentences;
  const base = {
    ready: "",
    readFailed: { out: "", sentences: [] },
    saveFailed: [],
    savedWithNotes: { out: `<div data-item="frame:alignment#save-notes">${sentences.savedWithNotes} ${R1_NOTES.join(" ")}</div>`, sentences, immediate: false },
  };
  assert.deepEqual(bannerProblems("alignment", { ...base, partials: states }), [], "the Review form's partial banner passes with its savePartial sentence");
  // A fixture form whose banner drops the savePartial words is red.
  const dropped = states.map((s) => ({ ...s, out: s.out.split(sentence).join("") }));
  assert.deepEqual(bannerProblems("alignment", { ...base, partials: dropped }), [`the partial save doesn't say "${sentence}"`], "a partial banner dropping its savePartial sentence is red");
});

test("item 153: R1 checks one partial state per form declaring savePartial (two declaring forms, two states, each with its own sentence)", async () => {
  const { OPTIONS_SPECS } = await import("./settings-kit/r1-options.test.helper");
  const screen = await loadR1Screen("alignment", { component, words: "PARTIAL_BOTH_WORDS" });
  const { renderToString } = await import("solid-js/web");
  const page = { screen: "alignment", sections: [{ id: "all", title: "All", items: OPTIONS_SPECS.flatMap((sp) => sp.settings.map((row) => ({ row }))) }] };
  const html = (f: () => unknown) => renderToString(f as never).replace(/ data-hk="[^"]*"/g, "").replace(/<!--[\s\S]*?-->/g, "");
  const words = (await import("./settings-kit/r1-options.test.helper")).PARTIAL_BOTH_WORDS;
  const render = (forms: readonly FormBinding<any>[]) => html(() => screen.PageView({ page: page as never, forms, words } as never));
  const states = await partialStatesFor("alignment", OPTIONS_SPECS, screen.sentencesOf, primerOver(render));
  assert.deepEqual(states.map((s) => s.form.label), ["Align file", "Review"], "one partial state per form declaring savePartial");
  assert.deepEqual(states.map((s) => s.sentences.savePartial), ["Align file was saved in part.", "Review was saved in part."]);
  for (const s of states) assert.ok(s.out.includes(s.sentences.savePartial!), `${s.form.label}'s partial state banner says its own sentence`);
});

test("item 153: the quote lookup for #save-error reads the partial states' banners too (textsOfMark accepts several renders)", () => {
  const failed = `<div data-item="frame:alignment#save-error"><p>Couldn't save.</p><p>boom.</p></div>`;
  const partial = `<div data-item="frame:alignment#save-error"><p>Couldn't save.</p><p>One part landed. Your other changes were saved.</p></div>`;
  const texts = textsOfMark("frame:alignment#save-error", [failed, partial], []);
  assert.deepEqual(unsaidWords('"Your other changes were saved."', texts), [], "a quote only the partial banner says is found");
  assert.deepEqual(unsaidWords('"boom."', texts), []);
  assert.deepEqual(unsaidWords('"never said"', texts), ["never said"]);
});
