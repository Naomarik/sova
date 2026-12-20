// Run: pnpm test -- src/lib/settings-rows-part-save.test.ts
// The Settings kit's part-save button (src/components/form/part-save.tsx, item 126): a button bound to a field or a
// composite's part that saves its typed value through its form (Accounts' Save Name over a login's label part,
// Decisions' Save Key over the key), with its plain-data label. String renders over real bindings: the mark, the
// label, a press saving through the form and calling onSaved only when the save lands; off while the value is
// invalid or unchanged, the field is disabled or its form is saving (own write aria-disabled and ignored, item 119).
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { PUBLIC_URL_RULE, SHARE_PORT_RULE } from "../../shared/public-links-limits";
import type { FormSpec, PartSpec } from "../../shared/settings-kit";
import { plainCells } from "./settings-kit/cells";
import { createForm } from "./settings-kit/form";
import { bindForTest, ownerHolds } from "./settings-kit/testing.test.helper";
import "./settings-kit/all-declarations.test.helper";

// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const { renderToString } = await import("solid-js/web");
const ps = await importSsr(new URL("../components/form/part-save.tsx", import.meta.url), (s: string) => import.meta.resolve(s));

const html = (f: () => unknown) =>
  renderToString(f as never)
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");

type Gateway = { publicUrl?: string; port?: number } | null;
const GW = "public-links.gateway" as const;
const URL_PART: PartSpec<Gateway, string> = { key: "publicUrl", label: "Public address", kind: "text", rule: PUBLIC_URL_RULE };
const PORT_PART: PartSpec<Gateway, number> = { key: "port", label: "Local port", kind: "number", rule: SHARE_PORT_RULE };

/** A staged form over Public links' gateway with its part bindings, over plain cells and an in-memory server. */
async function gatewayForm(initial: Gateway, mode: "ok" | "fail" | "hang" = "ok") {
  const state = { doc: initial, writes: [] as unknown[], release: null as (() => void) | null };
  const hang = mode === "hang" ? new Promise<void>((r) => (state.release = r)) : null;
  const spec: FormSpec<typeof GW> = {
    screen: "public-links",
    label: "Public links",
    save: "staged",
    settings: [GW],
    read: async () => ({ values: { [GW]: state.doc } as never }),
    async write(_t, next) {
      if (hang) await hang;
      if (mode === "fail") return { ok: false, outcome: "refused", message: "The local port is taken.", partial: false };
      state.writes.push(next);
      state.doc = (next as Record<typeof GW, Gateway>)[GW];
      return { ok: true, read: { values: { [GW]: state.doc } as never } };
    },
  };
  const form = createForm(spec, async () => new Response("{}"), plainCells, { outside: () => "self" });
  await form.load();
  return { form, state, port: form.part(GW, PORT_PART), url: form.part(GW, URL_PART) };
}

const KEY = `ts_${"a".repeat(32)}`;

describe("part-save button (item 126)", () => {
  test("string render: marked data-part-save=<field id>, its plain-data label, and a press saves through the form, calling onSaved only when the save lands", async () => {
    const { form, state, port } = await gatewayForm({ publicUrl: "https://share.example.com", port: 4802 });
    port.input("4900");
    const out = html(() => ps.PartSaveButton({ field: port, label: "Save Port" }));
    assert.match(out, /^<button type="button" class="button" data-part-save="public-links\.gateway#port"/);
    assert.match(out, />Save Port<\/button>/);
    assert.doesNotMatch(out, /\sdisabled/, "on while the typed value is valid and changed");
    let saved = 0;
    await ps.pressPartSave(port, () => saved++);
    assert.equal(saved, 1, "onSaved runs once the save landed");
    assert.equal(port.value(), 4900);
    assert.equal(form.dirty(), false, "the form saved the typed value");
    assert.deepEqual(state.writes, [{ [GW]: { publicUrl: "https://share.example.com", port: 4900 } }]);
    // A field binding (Decisions' key): the same button saves its typed value through the immediate form.
    const key = await bindForTest("decisions.jev-key", { stored: "" });
    key.input(KEY);
    const keyOut = html(() => ps.PartSaveButton({ field: key, label: "Save Key" }));
    assert.match(keyOut, /^<button type="button" class="button" data-part-save="decisions\.jev-key"/);
    assert.match(keyOut, />Save Key<\/button>/);
    assert.doesNotMatch(keyOut, /\sdisabled/);
    let keySaved = 0;
    assert.equal(key.value(), KEY, "the typed key is the field's draft before the save");
    await ps.pressPartSave(key, () => keySaved++);
    assert.equal(keySaved, 1);
    assert.equal(ownerHolds(key), KEY, "the key's form wrote the typed value");
    assert.equal(key.form.dirty(), false, "clean once saved");
    // A refused save calls no onSaved, keeps the typed text and leaves the button on to retry.
    const failed = await gatewayForm({ publicUrl: "https://share.example.com", port: 4802 }, "fail");
    failed.port.input("4900");
    let refusedSaved = 0;
    await ps.pressPartSave(failed.port, () => refusedSaved++);
    assert.equal(refusedSaved, 0, "onSaved never runs for a refusal");
    assert.equal(failed.port.text(), "4900", "the typed value stays");
    assert.equal(failed.port.dirty(), true);
    assert.doesNotMatch(html(() => ps.PartSaveButton({ field: failed.port, label: "Save Port" })), /\sdisabled/);
  });

  test("off while the value is invalid or unchanged, or the field is disabled, or its form is saving", async () => {
    const { port } = await gatewayForm({ publicUrl: "https://share.example.com", port: 4802 });
    // Unchanged: off, natively disabled, a press ignored.
    const clean = html(() => ps.PartSaveButton({ field: port, label: "Save Port" }));
    assert.match(clean, /<button\b[^>]*\sdisabled(?:=""|\s|>)/);
    assert.doesNotMatch(clean, /aria-disabled="true"/);
    assert.equal(ps.saveOff(port).ignore, true);
    // Invalid: off in the shared rule's own words.
    port.input("0");
    assert.equal(port.problem(), "The local port must be a whole number from 1 to 65,535.");
    const bad = html(() => ps.PartSaveButton({ field: port, label: "Save Port" }));
    assert.match(bad, /<button\b[^>]*\sdisabled(?:=""|\s|>)/);
    assert.equal(ps.saveOff(port).ignore, true);
    // Valid and changed: on.
    port.input("4900");
    const on = html(() => ps.PartSaveButton({ field: port, label: "Save Port" }));
    assert.doesNotMatch(on, /\sdisabled/);
    assert.equal(ps.saveOff(port).ignore, false);
    // A declared reason from the binding: native disabled, its reason drawn for screen readers only.
    const key = await bindForTest("decisions.jev-key", { stored: "" }, { disabled: () => "The key is set by SOVA_JEV_KEY." });
    const why = html(() => ps.PartSaveButton({ field: key, label: "Save Key" }));
    assert.match(why, /<button\b[^>]*\sdisabled(?:=""|\s|>)/);
    assert.match(why, /aria-describedby="part-save-decisions\.jev-key-why"/);
    assert.match(why, /<span class="visually-hidden row-why" id="part-save-decisions\.jev-key-why">The key is set by SOVA_JEV_KEY\.<\/span>/);
    assert.doesNotMatch(why, /class="field-hint row-why"/);
    // Reading: native disabled, names the page's one line, draws no why of its own.
    const reading = await bindForTest("decisions.jev-key", { stored: "", loaded: false });
    const readOut = html(() => ps.PartSaveButton({ field: reading, label: "Save Key" }));
    assert.match(readOut, /<button\b[^>]*\sdisabled/);
    assert.match(readOut, /aria-describedby="settings-decisions-not-read"/);
    assert.doesNotMatch(readOut, /row-why/);
    // Its own write: aria-disabled (no native disabled), busy, and a press is ignored (item 119).
    const hung = await gatewayForm({ publicUrl: "https://share.example.com", port: 4802 }, "hang");
    hung.port.input("4900");
    const save = hung.form.save();
    const writing = html(() => ps.PartSaveButton({ field: hung.port, label: "Save Port" }));
    assert.match(writing, /aria-disabled="true"/);
    assert.match(writing, /aria-busy="true"/);
    assert.doesNotMatch(writing, /\sdisabled(?:=""|\s|>)/, "no native disabled while its own write runs");
    assert.equal(ps.saveOff(hung.port).ignore, true, "a press while its own write runs is ignored");
    hung.state.release!();
    await save;
    assert.equal(hung.form.dirty(), false);
    assert.match(html(() => ps.PartSaveButton({ field: hung.port, label: "Save Port" })), /\sdisabled/, "off again once saved and unchanged");
  });
});
