// Run: pnpm test -- src/lib/settings-rows-part-pick.test.ts
// The Settings kit's part-pick button (src/components/form/part-pick.tsx, item 120): a button bound to a field or a
// composite's part that picks one value through its binding (Voice's "Use This Model" picks voice.model, marked
// voice.model#choose), so the form saves as usual. String renders over real field bindings (bindForTest) and real
// part bindings (a form over Public links' gateway): the mark, plain-data label and name, the off states (a declared
// reason is native disabled, its own write aria-disabled and ignored, item 119), and the value rule: a value the
// field refuses (not one of a choice's choices, a wrong type, a rule's sentence) throws at render and on the press.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { problemOf } from "../../shared/form-rules";
import { JEV_KEY_RULE } from "../../shared/decision-limits";
import { PUBLIC_URL_RULE, SHARE_PORT_RULE } from "../../shared/public-links-limits";
import type { FormSpec, PartSpec } from "../../shared/settings-kit";
import { plainCells } from "./settings-kit/cells";
import { createForm } from "./settings-kit/form";
import { bindForTest } from "./settings-kit/testing.test.helper";
import "./settings-kit/all-declarations.test.helper";

// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const { renderToString } = await import("solid-js/web");
const pp = await importSsr(new URL("../components/form/part-pick.tsx", import.meta.url), (s: string) => import.meta.resolve(s));

const html = (f: () => unknown) =>
  renderToString(f as never)
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");

const MODEL = "ggml-large-v3-turbo-q5_0" as const;
const OTHER = "ggml-large-v3-turbo-q8_0" as const;

type Gateway = { publicUrl?: string; port?: number } | null;
const GW = "public-links.gateway" as const;
const URL_PART: PartSpec<Gateway, string> = { key: "publicUrl", label: "Public address", kind: "text", rule: PUBLIC_URL_RULE };
const PORT_PART: PartSpec<Gateway, number> = { key: "port", label: "Local port", kind: "number", rule: SHARE_PORT_RULE };

/** A staged form over Public links' gateway with a part binding, over plain cells and an in-memory server. */
async function gatewayForm(initial: Gateway) {
  const state = { doc: initial };
  const spec: FormSpec<typeof GW> = {
    screen: "public-links",
    label: "Public links",
    save: "staged",
    settings: [GW],
    read: async () => ({ values: { [GW]: state.doc } as never }),
    async write(_t, next) {
      state.doc = (next as Record<typeof GW, Gateway>)[GW];
      return { ok: true, read: { values: { [GW]: state.doc } as never } };
    },
  };
  const form = createForm(spec, async () => new Response("{}"), plainCells, { outside: () => "self" });
  await form.load();
  return { form, state, port: form.part(GW, PORT_PART), url: form.part(GW, URL_PART) };
}

describe("part-pick button (item 120)", () => {
  test("string render: the button carries <field id>#<part>, its plain-data label and name, and picks the value only through the binding", async () => {
    const field = await bindForTest("voice.model", { stored: MODEL });
    const out = html(() => pp.PartPickButton({ field, part: "choose", value: OTHER, label: "Use This Model" }));
    assert.match(out, /^<button type="button" class="button button-sm" data-item="voice\.model#choose" data-part-pick="voice\.model"/);
    assert.match(out, />Use This Model<\/button>/);
    assert.doesNotMatch(out, /aria-label=/, "no aria-label: the visible label names it");
    assert.doesNotMatch(out, /\sdisabled/, "on when the field is read and the screen gives no reason");
    const named = html(() => pp.PartPickButton({ field, part: "choose", value: OTHER, label: "Use This Model", name: "Use This Model for llama" }));
    assert.match(named, /aria-label="Use This Model for llama"/);
    pp.chooseValue(field, OTHER);
    assert.equal(field.value(), OTHER, "the press picked the value through the field binding");
    assert.equal(field.dirty(), true, "the pick is the form's edit");
  });

  test("rule: a value the field refuses throws at render and on the press — a choice's choices, a part's or field's rule, a kind's type", async () => {
    const choice = await bindForTest("voice.model", { stored: MODEL });
    assert.equal(pp.pickProblem(choice, OTHER), null);
    assert.equal(pp.pickProblem(choice, "not-a-model" as never), 'voice.model has no choice "not-a-model"');
    assert.throws(
      () => html(() => pp.PartPickButton({ field: choice, part: "choose", value: "not-a-model" as never, label: "Use This Model" })),
      /settings kit: voice\.model has no choice "not-a-model"/,
    );
    assert.throws(() => pp.chooseValue(choice, "not-a-model" as never), /has no choice/);
    assert.equal(choice.value(), MODEL, "a refused value is never picked");
    // A composite's parts: a text part's rule and a whole-number part's rule (the shared rules the server checks).
    const { port, url, form } = await gatewayForm({ publicUrl: "https://share.example.com", port: 4802 });
    assert.equal(pp.pickProblem(port, 4900), null);
    assert.equal(pp.pickProblem(port, 0), problemOf(SHARE_PORT_RULE, 0));
    assert.equal(pp.pickProblem(port, 70000), problemOf(SHARE_PORT_RULE, 70000));
    assert.equal(pp.pickProblem(url, "https://links.example.com"), null);
    assert.equal(pp.pickProblem(url, "http://x.example.com"), problemOf(PUBLIC_URL_RULE, "http://x.example.com"));
    assert.throws(
      () => html(() => pp.PartPickButton({ field: port, part: "choose", value: 70000, label: "Use This Port" })),
      new RegExp(problemOf(SHARE_PORT_RULE, 70000)!.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")),
    );
    pp.chooseValue(port, 4900);
    assert.equal(port.value(), 4900, "a valid pick reaches the part binding");
    assert.equal(form.field(GW).value() && (form.field(GW).value() as { port?: number }).port, 4900, "and the composite's draft");
    // A field with a custom text rule: the rule's own sentence refuses a bad value.
    const key = await bindForTest("decisions.jev-key", { stored: "" });
    assert.equal(pp.pickProblem(key, "nope"), "That doesn't look like a Jev key.");
    const good = `ts_${"a".repeat(32)}`;
    assert.equal(pp.pickProblem(key, good), null);
    pp.chooseValue(key, good);
    assert.equal(key.value(), good);
    // Kinds with a type of their own.
    const sw = await bindForTest("alignment.visuals", { stored: false });
    assert.equal(pp.pickProblem(sw, true), null);
    assert.equal(pp.pickProblem(sw, "true" as never), "alignment.visuals is a switch: pick true or false");
  });

  test("desk 6 S1: PartPickButton's copy takes a filled item template — the screen's filled words name it as they are (visible and aria-label), no braces left", async () => {
    const field = await bindForTest("voice.model", { stored: MODEL });
    const filled = html(() => pp.PartPickButton({ field, part: "choose", value: OTHER, label: "Remove Get Things Moving" }));
    assert.match(filled, />Remove Get Things Moving<\/button>/, "the filled item template draws as the visible words and accessible name");
    assert.doesNotMatch(filled, /aria-label=/, "no aria-label: the filled visible words name it");
    assert.doesNotMatch(filled, /\{[^}]*\}/, "the template was filled by the screen: no placeholder braces left");
    const named = html(() => pp.PartPickButton({ field, part: "choose", value: OTHER, label: "Done", name: "Done editing Get Things Moving" }));
    assert.match(named, /aria-label="Done editing Get Things Moving"/, "a filled name template names it when the visible label repeats");
    assert.match(named, />Done<\/button>/);
  });

  test("off states: a declared reason is native disabled with its why words for screen readers; reading names the page line; its own write is aria-disabled and ignores the press", async () => {
    const field = await bindForTest("voice.model", { stored: MODEL });
    const value = OTHER;
    const own = html(() => pp.PartPickButton({ field, part: "choose", value, label: "Use This Model", disabled: "Stop Calibration first." }));
    assert.match(own, /<button\b[^>]*\sdisabled(?:=""|\s|>)/);
    assert.match(own, /aria-describedby="part-pick-voice\.model-choose-why"/);
    assert.match(own, /<span class="visually-hidden row-why" id="part-pick-voice\.model-choose-why">Stop Calibration first\.<\/span>/);
    assert.doesNotMatch(own, /class="field-hint row-why"/, "the reason is for screen readers only");
    assert.equal(pp.pickOff(field, "Stop Calibration first.").ignore, true, "a press is ignored while the reason holds");
    // Reading: native disabled, names the page's one line, draws no why of its own.
    const reading = await bindForTest("voice.model", { stored: MODEL, loaded: false });
    const readOut = html(() => pp.PartPickButton({ field: reading, part: "choose", value, label: "Use This Model" }));
    assert.match(readOut, /<button\b[^>]*\sdisabled/);
    assert.match(readOut, /aria-describedby="settings-voice-not-read"/);
    assert.doesNotMatch(readOut, /row-why/);
    // Its own write: aria-disabled (no native disabled) so focus stays, busy, and the press is ignored (item 119).
    const saving = await bindForTest("voice.model", { stored: MODEL }, { atOnce: () => ({ state: "saving" }), disabled: () => "Saving…" });
    const savingOut = html(() => pp.PartPickButton({ field: saving, part: "choose", value, label: "Use This Model" }));
    assert.match(savingOut, /aria-disabled="true"/);
    assert.match(savingOut, /aria-busy="true"/);
    assert.doesNotMatch(savingOut, /\sdisabled(?:=""|\s|>)/, "no native disabled while its own write runs");
    assert.equal(pp.pickOff(saving, null).ignore, true, "a press while its own write runs is ignored");
  });
});
