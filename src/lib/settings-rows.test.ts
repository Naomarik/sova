// Run: pnpm test -- src/lib/settings-rows.test.ts
// The Settings kit's rows (src/components/form/rows.tsx), rendered with Solid's SSR build
// (src/lib/align-card-ssr.mjs): each row draws the declaration's label, the page's copy, the field
// binding's typed text, value, problem, changed word and disabled reason, and its parity marks, for
// every state (default, changed, problem, disabled-with-why; fact and button: loading, error, running).
// Every field binding is made by a real form (src/lib/settings-kit/testing.ts bindForTest).
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { action as declareAction } from "../../shared/settings/declare";
import { SETTINGS } from "../../shared/settings/index";
import type { ConfirmAnswer, FormSpec, Transport } from "../../shared/settings-kit";
import { createForm } from "./settings-kit/form";
import { createAction, createActionPart } from "./settings-kit/actions";
import { plainCells } from "./settings-kit/cells";
import { bindForTest, ownerHolds } from "./settings-kit/testing.test.helper";

// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const { renderToString } = await import("solid-js/web");
const rows = await importSsr(new URL("./settings-kit/rows-and-buttons.test.helper.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
const buttons = rows;
const factRow = await importSsr(new URL("./settings-kit/page-rows.test.helper.tsx", import.meta.url), (s: string) => import.meta.resolve(s));

const html = (f: () => unknown) =>
  renderToString(f as never)
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");
const attr = (out: string, tag: string, name: string) => new RegExp(`<${tag}[^>]*\\s${name}="([^"]*)"`).exec(out)?.[1];
const hasDisabled = (out: string, tag: string) => new RegExp(`<${tag}[^>]*\\sdisabled(?:=""|\\s|>)`).test(out);
const count = (out: string, piece: RegExp | string) => (typeof piece === "string" ? out.split(piece).length - 1 : (out.match(piece)?.length ?? 0));

const howMemory = SETTINGS["memory.how-it-works"];
const checkNow = SETTINGS["general.check-now"];
/** A key the Jev key rule takes (shared/decision-limits.ts JEV_KEY_RULE: 20 to 512 characters, no spaces). */
const JEV_KEY = "jev_live_0123456789abcdef";

const eagerCopy = {
  hint: "Either way, nothing is built until you confirm a card.",
  choices: {
    eager: { label: "Eager", hint: "Opens an alignment card for any request that implies work." },
    careful: { label: "Careful", hint: "Opens one when you want something changed." },
  },
};

describe("an immediate field's own save", () => {
  // An immediate row says why its change didn't save (its value is back to the saved one) under <id>#failed, which its
  // control names; a landed save is said politely, for screen readers only. A staged row draws neither.
  const failed = () => ({ state: "failed", failure: { message: "Summary lines are off on this host", partial: false } });
  const saved = () => ({ state: "saved", notes: [] });
  const cases = [
    ["switch", "general.summary-line", (field: any) => rows.SwitchRow({ field })],
    ["number", "general.recent-count", (field: any) => rows.NumberRow({ field })],
  ] as const;
  for (const [kind, id, draw] of cases) {
    test(`${kind}: the failure under its part, named by the control; then "Saved."`, async () => {
      const fieldFailed = await bindForTest(id, {}, { atOnce: failed });
      const failedOut = html(() => draw(fieldFailed));
      const line = new RegExp(`<span[^>]*role="alert"[^>]*data-item="${id.replace(".", "\\.")}#failed"[^>]*>Summary lines are off on this host\\.</span>`);
      assert.match(failedOut, line);
      assert.match(attr(failedOut, "input", "aria-describedby") ?? "", new RegExp(`setting-${id.replace(".", "\\.")}-failed`));
      assert.match(failedOut, /<span class="visually-hidden" role="status"><\/span>/, "the status box is there, empty");
      const fieldSaved = await bindForTest(id, {}, { atOnce: saved });
      const savedNow = html(() => draw(fieldSaved));
      assert.match(savedNow, /<span class="visually-hidden" role="status">Saved\.<\/span>/);
      assert.doesNotMatch(savedNow, /#failed/);
    });
  }
  test("a staged row draws neither the failure nor the status", async () => {
    const staged = await bindForTest("alignment.visuals", {}, { atOnce: failed });
    const drawn = html(() => rows.SwitchRow({ field: staged }));
    assert.doesNotMatch(drawn, /#failed|role="status"/);
  });
});

describe("every field row while the screen reads", () => {
  // The page says "Not read yet." once; a row draws no line of its own (it keeps its final height), its control is
  // off, and its root is busy for screen readers only.
  const cases = [
    ["switch", () => bindForTest("alignment.visuals", { loaded: false }), (field: any) => rows.SwitchRow({ field })],
    ["choice", () => bindForTest("alignment.eagerness", { loaded: false }), (field: any) => rows.ChoiceRow({ field, copy: eagerCopy })],
    ["number", () => bindForTest("general.recent-count", { loaded: false }), (field: any) => rows.NumberRow({ field })],
    ["text", () => bindForTest("mesh.host-name", { loaded: false }), (field: any) => rows.TextRow({ field })],
  ] as const;
  for (const [kind, bind, draw] of cases) {
    test(`${kind}: busy, off, and no line of its own`, async () => {
      const field = await bind();
      assert.equal(field.disabled(), "Not read yet.");
      const out = html(() => draw(field));
      assert.match(out, /^<[^>]*\saria-busy="true"/, "the row's root is busy");
      assert.doesNotMatch(out, /Not read yet|row-why/);
      assert.ok(/<(input|textarea)\b/.test(out) && !/<(input|textarea)\b(?![^>]*\sdisabled)[^>]*>/.test(out), "every control is off");
      assert.doesNotMatch(out, /aria-describedby="[^"]*-why/);
      // Each control names the page's one line instead, so it says why it is off.
      const line = `settings-${field.form.screen}-not-read`;
      const controls = [...out.matchAll(/<(?:input|textarea)\b[^>]*>/g)].map((m) => m[0]);
      assert.ok(controls.length > 0 && controls.every((c) => c.includes(`aria-describedby="${line}`)), `every control names #${line} first`);
    });
  }
});

describe("switch row", () => {
  test("default: label, switch off, hint as #applies with the when placeholder, no changed word", async () => {
    const field = await bindForTest("alignment.visuals", { stored: false });
    const out = html(() => rows.SwitchRow({ field, copy: { hint: "Draws a picture when it helps." } }));
    assert.match(out, /data-item="alignment\.visuals"/);
    assert.match(out, /<span class="toggle-title">Draw when it helps/);
    assert.match(out, /<input[^>]*type="checkbox"[^>]*role="switch"/);
    assert.doesNotMatch(out, /<input[^>]*\schecked/);
    assert.doesNotMatch(out, /disabled/);
    assert.doesNotMatch(out, /Changed/);
    assert.doesNotMatch(out, /field-error/);
    assert.match(out, /data-item="alignment\.visuals#applies"/);
    assert.match(out, /Draws a picture when it helps\./);
    assert.match(out, /<span class="row-when" data-when="alignment\.visuals">/);
    assert.match(out, /aria-describedby="setting-alignment\.visuals-hint"/);
  });

  test("changed: on, and the word Changed (no bar, no underline)", async () => {
    const field = await bindForTest("alignment.visuals", { stored: false, picked: true });
    const out = html(() => rows.SwitchRow({ field }));
    assert.match(out, /<input[^>]*\schecked[\s>]/);
    assert.match(out, /<span class="chip row-changed" aria-hidden="true"><i class="chip-dot" aria-hidden="true"><\/i>Changed<\/span><span class="visually-hidden" id="setting-alignment\.visuals-changed" aria-hidden="true">Changed<\/span>/);
    // The word describes the switch and stays out of its name (the label).
    assert.equal(attr(out, "input", "aria-describedby"), "setting-alignment.visuals-changed setting-alignment.visuals-hint");
    assert.doesNotMatch(out, /is-changed|underline/);
  });

  test("problem: one sentence under the row, wired to the switch", async () => {
    const field = await bindForTest("alignment.visuals", { stored: false }, { problem: () => "This can't be changed here." });
    const out = html(() => rows.SwitchRow({ field }));
    assert.equal(attr(out, "input", "aria-invalid"), "true");
    assert.equal(attr(out, "input", "aria-describedby"), "setting-alignment.visuals-error setting-alignment.visuals-hint");
    assert.equal(count(out, /class="field-error"/g), 1);
    assert.match(out, /<span class="field-error" id="setting-alignment\.visuals-error" data-item="alignment\.visuals#problems">This can't be changed here\.<\/span>/);
  });

  test("disabled with why: the switch is disabled and the reason is written on the row", async () => {
    const field = await bindForTest("alignment.visuals", { stored: false }, { disabled: () => "Turn on Experimental first." });
    const out = html(() => rows.SwitchRow({ field }));
    assert.ok(hasDisabled(out, "input"));
    assert.match(out, /<span class="field-hint row-why" id="setting-alignment\.visuals-why">Turn on Experimental first\.<\/span>/);
    assert.equal(attr(out, "input", "aria-describedby"), "setting-alignment.visuals-why setting-alignment.visuals-hint");
  });

  test("hidden by visibleWhen: the row draws nothing", async () => {
    const field = await bindForTest("alignment.visuals", { stored: false }, { shown: () => false });
    const out = html(() => rows.SwitchRow({ field }));
    assert.doesNotMatch(out, /data-item|Draw when it helps/);
  });

  test("item 114: form checkbox draws today's Profiles checkbox look and name (no switch track, no role=switch); the default stays a switch, and R1 still finds the row's mark and name", async () => {
    const field = await bindForTest("alignment.visuals", { stored: false });
    const out = html(() => rows.SwitchRow({ field, copy: { form: "checkbox", hint: "Draws a picture when it helps." } }));
    // Today's Profiles checkbox (Toggle without switch): <label class="toggle"> input, box, label text beside it.
    assert.match(out, /<label class="toggle"><input type="checkbox" id="setting-alignment\.visuals"[^>]*><span class="toggle-box" aria-hidden="true"><\/span><span>Draw when it helps<\/span><\/label>/);
    assert.doesNotMatch(out, /toggle-switch|toggle-text|toggle-title|role="switch"/);
    assert.equal(attr(out, "input", "id"), "setting-alignment.visuals");
    assert.equal(attr(out, "input", "aria-describedby"), "setting-alignment.visuals-hint");
    assert.ok(!hasDisabled(out, "input"));
    // Changed, problem and why work as on the switch: the Changed word describes the control, not its name.
    const picked = await bindForTest("alignment.visuals", { stored: false, picked: true });
    const changed = html(() => rows.SwitchRow({ field: picked, copy: { form: "checkbox" } }));
    assert.match(changed, /<input type="checkbox" id="setting-alignment\.visuals"[^>]*\schecked/);
    assert.match(attr(changed, "input", "aria-describedby") ?? "", /setting-alignment\.visuals-changed/);
    assert.match(changed, /<span>Draw when it helps<\/span><\/label><span class="chip row-changed"/);
    // R1 still finds the row's mark and its name is the declaration's label (the Changed chip and hidden word are hidden).
    const { elementsOf, rowNameOf, marksOf } = await import("./settings-kit/r1.test.helper");
    assert.ok(marksOf(changed).has("alignment.visuals"), "R1 finds the row's data-item mark");
    assert.equal(rowNameOf(elementsOf(changed, "alignment.visuals")[0]!, changed), "Draw when it helps");
    // Left out, the row is still a switch.
    const plain = html(() => rows.SwitchRow({ field, copy: { hint: "Draws a picture when it helps." } }));
    assert.match(plain, /<label class="toggle toggle-switch spread">/);
    assert.match(plain, /<input type="checkbox" role="switch"/);
  });
});

describe("choice row", () => {
  test("default: round-radio choice cards from the declaration's choices, words from the page, #applies", async () => {
    const field = await bindForTest("alignment.eagerness", { stored: "eager" });
    const out = html(() => rows.ChoiceRow({ field, copy: eagerCopy }));
    assert.match(out, /<fieldset class="field row-choice" data-item="alignment\.eagerness"/);
    assert.match(out, /<legend class="field-label">Eagerness/);
    assert.equal(count(out, /<label class="choice" data-item="alignment\.eagerness#/g), 2);
    assert.match(out, /data-item="alignment\.eagerness#eager"><input[^>]*type="radio"[^>]*checked/);
    assert.match(out, /data-item="alignment\.eagerness#careful"><input[^>]*type="radio"/);
    assert.match(out, /<span class="choice-title" id="setting-alignment\.eagerness-eager-title">Eager<\/span>/);
    assert.match(out, /<span class="choice-desc" id="setting-alignment\.eagerness-eager-desc">Opens an alignment card for any request that implies work\.<\/span>/);
    assert.match(out, /<span class="choice-title" id="setting-alignment\.eagerness-careful-title">Careful<\/span>/);
    // Each radio is named by its title only, and its sentence describes it.
    assert.match(out, /<input[^>]*value="eager"[^>]*aria-labelledby="setting-alignment\.eagerness-eager-title"[^>]*aria-describedby="setting-alignment\.eagerness-eager-desc"/);
    assert.equal(count(out, /<input[^>]*type="radio"[^>]*checked/g), 1, "exactly one radio is checked");
    assert.doesNotMatch(out, /Changed/);
  });

  test("default: exactly one radio is checked, the current value", async () => {
    const field = await bindForTest("alignment.eagerness", { stored: "careful" });
    const out = html(() => rows.ChoiceRow({ field, copy: eagerCopy }));
    assert.match(out, /data-item="alignment\.eagerness#careful"><input[^>]*checked/);
    assert.doesNotMatch(out, /data-item="alignment\.eagerness#eager"><input[^>]*checked/);
    assert.match(out, /<span class="choice-desc" id="setting-alignment\.eagerness-careful-desc">Opens one when you want something changed\.<\/span>/);
    assert.match(out, /data-item="alignment\.eagerness#applies"/);
    assert.match(out, /Either way, nothing is built until you confirm a card\./);
  });

  test("an option's parity part can differ from its stored value (technical for default)", async () => {
    const copy = {
      choices: {
        pm: { label: "Project manager" },
        simplified: { label: "Simplified" },
        default: { label: "Technical", part: "technical" },
      },
    };
    const field = await bindForTest("alignment.style", { stored: "default" });
    const out = html(() => rows.ChoiceRow({ field, copy }));
    assert.match(out, /data-item="alignment\.style#technical"><input[^>]*type="radio"[^>]*value="default"[^>]*checked/);
    assert.doesNotMatch(out, /data-item="alignment\.style#default"/);
  });

  test("changed: the row says Changed and the new option is checked", async () => {
    const field = await bindForTest("alignment.eagerness", { stored: "eager", picked: "careful" });
    const out = html(() => rows.ChoiceRow({ field, copy: eagerCopy }));
    assert.match(out, /Changed/);
    assert.match(out, /<span class="chip row-changed" aria-hidden="true"><i class="chip-dot" aria-hidden="true"><\/i>Changed<\/span><span class="visually-hidden" id="setting-alignment\.eagerness-changed" aria-hidden="true">Changed<\/span>/);
    assert.match(out, /<fieldset[^>]*aria-describedby="setting-alignment\.eagerness-changed setting-alignment\.eagerness-hint"/);
    assert.match(out, /data-item="alignment\.eagerness#careful"><input[^>]*checked/);
  });

  test("problem: no option checked, the field's own sentence shown and wired", async () => {
    const field = await bindForTest(
      "alignment.eagerness",
      { stored: "eager" },
      { value: () => undefined, problem: () => "Pick one of the options." },
    );
    const out = html(() => rows.ChoiceRow({ field, copy: eagerCopy }));
    assert.doesNotMatch(out, /checked/);
    assert.match(out, /aria-invalid="true"/);
    // Every radio is invalid and described by the problem line (the fieldset too).
    assert.equal(count(out, /<input[^>]*type="radio"[^>]*aria-invalid="true"/g), 2);
    assert.equal(count(out, /<input[^>]*type="radio"[^>]*aria-describedby="[^"]*setting-alignment\.eagerness-error"/g), 2, "each radio's description names the problem line");
    assert.equal(count(out, /class="field-error"/g), 1);
    assert.match(out, /<span class="field-error" id="setting-alignment\.eagerness-error" data-item="alignment\.eagerness#problems">Pick one of the options\.<\/span>/);
  });

  test("disabled with why: every radio waits, each card is marked disabled, and the reason is written", async () => {
    const field = await bindForTest("alignment.eagerness", { stored: "eager" }, { disabled: () => "Read the settings first." });
    const out = html(() => rows.ChoiceRow({ field, copy: eagerCopy }));
    assert.equal(count(out, /<input[^>]*type="radio"[^>]*disabled/g), 2);
    assert.equal(count(out, /<label class="choice" data-item="[^"]+" data-disabled="true">/g), 2, "each disabled card says so on its own element");
    assert.match(out, /Read the settings first\./);
    // A card that can be picked carries no disabled marking.
    const live = await bindForTest("alignment.eagerness", { stored: "eager" });
    assert.equal(count(html(() => rows.ChoiceRow({ field: live, copy: eagerCopy })), /data-disabled/g), 0);
  });

  test("pinned while overridden: the value in force is checked, every radio waits, and the read point's words are under #pinned", async () => {
    const from = "Set by SOVA_SYNC_LOGIN_KINDS on this host.";
    const pinned = { value: "api-keys", why: "overridden", stored: "all", from };
    const field = await bindForTest("mesh.subscriptions", { stored: "all", outside: (id) => (id === "mesh.sync-logins" || id === "mesh.on" ? true : undefined) }, { inForce: () => pinned, disabled: () => from });
    const copy = { choices: { all: { label: "All" }, "api-keys": { label: "API keys only" } } };
    const out = html(() => rows.ChoiceRow({ field, copy }));
    assert.match(out, /<input[^>]*value="api-keys"[^>]*checked/, "the value in force, never the stored one");
    assert.doesNotMatch(out, /<input[^>]*value="all"[^>]*checked/);
    assert.equal(count(out, /<input[^>]*type="radio"[^>]*disabled/g), 2);
    assert.match(out, /<span class="field-hint row-why" id="setting-mesh\.subscriptions-why" data-item="mesh\.subscriptions#pinned">Set by SOVA_SYNC_LOGIN_KINDS on this host\.<\/span>/);
    // Overridden by a profile (not pinned): its own value, no #pinned line.
    const own = await bindForTest("alignment.eagerness", { stored: "eager" }, { inForce: () => ({ value: "careful", why: "overridden", stored: "eager", from: "Its profile." }) });
    const ownOut = html(() => rows.ChoiceRow({ field: own, copy: eagerCopy }));
    assert.match(ownOut, /<input[^>]*value="eager"[^>]*checked/);
    assert.doesNotMatch(ownOut, /#pinned/);
  });
});

describe("part rows' errors (item 91)", () => {
  /** A form over one composite (public-links.gateway), whose parts are bound through the form as an editor does. */
  async function gatewayForm() {
    const GW = "public-links.gateway" as const;
    const spec: FormSpec<typeof GW> = {
      screen: "public-links",
      label: "Public links",
      save: "staged",
      settings: [GW],
      read: async () => ({ values: { [GW]: null } }) as never,
      write: async () => ({ ok: true, read: { values: { [GW]: null } } }) as never,
    };
    const form = createForm(spec, (async () => new Response("{}")) as Transport, plainCells, { outside: () => "self" });
    await form.load();
    return { form, GW };
  }

  test("a text part's invalid text: aria-invalid on the box and aria-describedby pointing at its problem line", async () => {
    const { form, GW } = await gatewayForm();
    const part = form.part(GW, { key: "url", label: "Public address", kind: "text", rule: { kind: "text", label: "Public address", min: 1, max: 10, trim: true } });
    part.input("x".repeat(11));
    assert.equal(part.problem(), "Public address can be at most 10 characters.");
    const out = html(() => rows.TextRow({ field: part as never }));
    assert.equal(attr(out, "input", "aria-invalid"), "true");
    assert.match(attr(out, "input", "aria-describedby") ?? "", /setting-public-links\.gateway#url-error/, "the box's description names its problem line");
    assert.ok(out.includes(`<span class="field-error" id="setting-public-links.gateway#url-error" data-item="public-links.gateway#url#problems">Public address can be at most 10 characters.</span>`), `the problem line exists under the part's mark: ${out}`);
  });

  test("a choice part's problem: every radio is aria-invalid and described by the part's problem line", async () => {
    const { form, GW } = await gatewayForm();
    const part = form.part(GW, { key: "accept", label: "Accept links from", kind: "choice", choices: ["all", "some"] });
    const bad = { ...part, problem: () => "Pick who may send links." } as never;
    const out = html(() => rows.ChoiceRow({ field: bad, copy: { choices: { all: { label: "All hosts" }, some: { label: "These hosts" } } } as never }));
    assert.equal(count(out, /<input[^>]*type="radio"[^>]*aria-invalid="true"/g), 2);
    assert.equal(count(out, /<input[^>]*type="radio"[^>]*aria-describedby="[^"]*setting-public-links\.gateway#accept-error"/g), 2, "each radio's description names the part's problem line");
    assert.ok(out.includes(`<span class="field-error" id="setting-public-links.gateway#accept-error" data-item="public-links.gateway#accept#problems">Pick who may send links.</span>`), `the problem line is marked under the part: ${out}`);
  });

  test("Outreach bug: a changed part row's label is the label alone; Changed stays separate visible text and R1 names the part row by its label", async () => {
    const { form, GW } = await gatewayForm();
    const part = form.part(GW, { key: "url", label: "Public address", kind: "text" }) as unknown as { input(raw: string): void };
    part.input("https://example.com");
    const out = html(() => rows.TextRow({ field: part as never }));
    // The label element carries the label alone; Changed is drawn outside it, as visible text, and describes the box.
    assert.match(out, /<div class="cluster"><label class="field-label" for="setting-public-links\.gateway#url">Public address<\/label><span class="chip row-changed" aria-hidden="true">/);
    assert.ok(out.includes('<span class="visually-hidden" id="setting-public-links.gateway#url-changed" aria-hidden="true">Changed</span>'), `Changed stays drawn as separate visible text: ${out}`);
    assert.match(attr(out, "input", "aria-describedby") ?? "", /setting-public-links\.gateway#url-changed/);
    const { rowNameOf } = await import("./settings-kit/r1.test.helper");
    assert.equal(rowNameOf(out, out), "Public address", "R1 names the part row by its label alone");
    // R1 pins it: with Changed back inside the label the name is \"Public address Changed Changed\", so the old markup is red.
    const leaked = out.replace(
      /<label class="field-label" for="([^"]+)">Public address<\/label>(<span class="chip row-changed"[\s\S]*?<\/span>\s*<span class="visually-hidden"[^>]*>Changed<\/span>)/,
      '<label class="field-label" for="$1">Public address $2</label>',
    );
    assert.notEqual(leaked, out);
    assert.equal(rowNameOf(leaked, leaked), "Public address Changed Changed");
  });
});

describe("number row", () => {
  test("default: the box is text with numeric input, its unit beside it, hint as #applies", async () => {
    const field = await bindForTest("general.recent-count", { stored: 5 });
    const out = html(() => rows.NumberRow({ field, copy: { hint: "The top of the sidebar.", unit: "sessions" } }));
    assert.match(out, /data-item="general\.recent-count"/);
    assert.match(out, /<label class="field-label" for="setting-general\.recent-count">Sessions in Recent/);
    assert.equal(attr(out, "input", "value"), "5");
    assert.equal(attr(out, "input", "type"), "text");
    assert.equal(attr(out, "input", "inputmode"), "numeric");
    assert.equal(attr(out, "input", "aria-invalid"), undefined);
    assert.match(out, /<div class="num-line">[\s\S]*<span class="field-hint">sessions<\/span>/);
    assert.match(out, /data-item="general\.recent-count#applies"/);
    assert.match(out, /The top of the sidebar\./);
    assert.doesNotMatch(out, /Changed/);
  });

  test("half-typed stays as typed, red, with the rule's one sentence under the box", async () => {
    const field = await bindForTest("general.recent-count", { stored: 5, typed: "1e" });
    assert.equal(field.text(), "1e");
    assert.equal(field.value(), undefined);
    assert.equal(field.problem(), "Sessions in Recent must be a whole number from 3 to 20.");
    const out = html(() => rows.NumberRow({ field }));
    assert.equal(attr(out, "input", "value"), "1e");
    assert.equal(attr(out, "input", "aria-invalid"), "true");
    // Typed differs from the saved: it changed, so its Changed word describes the box too.
    assert.equal(attr(out, "input", "aria-describedby"), "setting-general.recent-count-changed setting-general.recent-count-hint setting-general.recent-count-error");
    assert.equal(count(out, /class="field-error"/g), 1);
    assert.match(out, /<span class="field-error" id="setting-general\.recent-count-error" data-item="general\.recent-count#problems">Sessions in Recent must be a whole number from 3 to 20\.<\/span>/);
  });

  test("changed: the typed value is drawn and the row says Changed", async () => {
    const field = await bindForTest("general.recent-count", { stored: 5, typed: "7" });
    assert.equal(field.dirty(), true);
    const out = html(() => rows.NumberRow({ field }));
    assert.equal(attr(out, "input", "value"), "7");
    assert.match(out, /Changed/);
  });

  test("disabled with why: the box waits and the reason is written", async () => {
    const field = await bindForTest("general.recent-count", { stored: 5 }, { disabled: () => "Saving…" });
    const out = html(() => rows.NumberRow({ field }));
    assert.ok(hasDisabled(out, "input"));
    assert.match(out, /<span class="field-hint row-why" id="setting-general\.recent-count-why">Saving…<\/span>/);
  });
});

describe("text row", () => {
  test("default: one line, label, value, hint as #applies", async () => {
    const field = await bindForTest("mesh.host-name", { stored: "atlas" });
    const out = html(() => rows.TextRow({ field, copy: { hint: "The name other computers see." } }));
    assert.match(out, /data-item="mesh\.host-name"/);
    assert.match(out, /<label class="field-label" for="setting-mesh\.host-name">This host's name/);
    assert.match(out, /<input[^>]*class="input\s*"/);
    assert.equal(attr(out, "input", "value"), "atlas");
    assert.match(out, /data-item="mesh\.host-name#applies"/);
    assert.match(out, /The name other computers see\./);
    assert.doesNotMatch(out, /Changed/);
  });

  test("problem: blank required text is red with its own sentence", async () => {
    const field = await bindForTest("mesh.host-name", { stored: "atlas", typed: "" });
    assert.equal(field.problem(), "This host needs a name.");
    const out = html(() => rows.TextRow({ field }));
    assert.equal(attr(out, "input", "aria-invalid"), "true");
    assert.equal(count(out, /class="field-error"/g), 1);
    assert.match(out, /<span class="field-error" id="setting-mesh\.host-name-error" data-item="mesh\.host-name#problems">This host needs a name\.<\/span>/);
  });

  test("the Jev key's own rule draws its three sentences inside the key's row (decisions.jev-key); the valid JEV_KEY draws none", async () => {
    // JEV_KEY_RULE (shared/decision-limits.ts), the same rule the server's PUT checks: trimmed, no spaces, 20 to 512.
    const cases = [
      ["   ", "Paste a key."],
      ["jev live key", "A key has no spaces."],
      ["jev_live_x", "That doesn't look like a Jev key."],
    ] as const;
    for (const [typed, sentence] of cases) {
      const field = await bindForTest("decisions.jev-key", { typed });
      assert.equal(field.problem(), sentence, `typed ${JSON.stringify(typed)}`);
      const out = html(() => rows.TextRow({ field }));
      assert.match(out, /<div class="row-text" data-item="decisions\.jev-key"/, "the key's own row mark");
      assert.equal(attr(out, "input", "aria-invalid"), "true");
      assert.match(attr(out, "input", "aria-describedby") ?? "", /setting-decisions\.jev-key-error/);
      assert.equal(count(out, /class="field-error"/g), 1, "one sentence under the box");
      assert.ok(out.includes(`<span class="field-error" id="setting-decisions.jev-key-error" data-item="decisions.jev-key#problems">${sentence}</span>`), `the problem inside the key's row: ${sentence}`);
      const rowAt = out.indexOf('data-item="decisions.jev-key"');
      assert.ok(rowAt >= 0 && out.indexOf('data-item="decisions.jev-key#problems"') > rowAt, "the problem is drawn inside the row's mark, not elsewhere");
    }
    // A key the rule takes carries no problem and no invalid mark; the box never echoes a stored key.
    const good = await bindForTest("decisions.jev-key", { typed: JEV_KEY });
    assert.equal(good.problem(), null);
    const ok = html(() => rows.TextRow({ field: good }));
    assert.doesNotMatch(ok, /data-item="decisions\.jev-key#problems"/);
    assert.equal(attr(ok, "input", "aria-invalid"), undefined);
    assert.equal(attr(ok, "input", "value"), JEV_KEY, "what was typed shows in the password box (hidden)");
  });

  test("a box nobody typed in isn't red, though its rule needs a value once typed (a setting that holds none)", async () => {
    const field = await bindForTest("mesh.host-name", { stored: null });
    assert.equal(field.problem(), null);
    const out = html(() => rows.TextRow({ field }));
    assert.equal(attr(out, "input", "value"), "");
    assert.equal(attr(out, "input", "aria-invalid"), undefined);
    assert.doesNotMatch(out, /field-error|needs a name/);
    assert.match(out, /0 \/ 80/, "its count still shows");
  });

  test("a secret's box hides what was typed, never spellchecked or filled in; any other box is plain text", async () => {
    const key = await bindForTest("decisions.jev-key", { typed: JEV_KEY });
    const out = html(() => rows.TextRow({ field: key }));
    assert.equal(attr(out, "input", "type"), "password");
    assert.equal(attr(out, "input", "autocomplete"), "off");
    assert.equal(attr(out, "input", "spellcheck"), "false");
    const host = await bindForTest("mesh.host-name", { stored: "atlas" });
    const plain = html(() => rows.TextRow({ field: host }));
    assert.doesNotMatch(plain, /type="password"|spellcheck/);
  });

  test("a secret's box draws only what was typed: never the stored key, a draft or the value it follows", async () => {
    const LEAK = "jev_live_x";
    // A binding whose text, draft value and read point all hold the stored key (as a leaky read would hand it).
    const leaky = await bindForTest("decisions.jev-key", {}, {
      text: () => LEAK,
      value: () => LEAK,
      saved: () => LEAK,
      inForce: () => ({ value: LEAK, why: "inherited", stored: LEAK, from: "the server's environment" }),
    });
    const out = html(() => rows.TextRow({ field: leaky, copy: { placeholder: "Paste a key" } }));
    assert.doesNotMatch(out, new RegExp(LEAK));
    assert.equal(attr(out, "input", "value"), "");
    assert.equal(attr(out, "input", "placeholder"), "Paste a key", "its placeholder is the page's, never the key it follows");
    // A key its owner holds is never read back, so never drawn.
    const stored = await bindForTest("decisions.jev-key", { stored: LEAK });
    assert.doesNotMatch(html(() => rows.TextRow({ field: stored })), new RegExp(LEAK));
    // A value picked into the draft (never typed) isn't drawn either.
    const picked = await bindForTest("decisions.jev-key", { picked: LEAK });
    assert.doesNotMatch(html(() => rows.TextRow({ field: picked })), new RegExp(LEAK));
    // What was typed is drawn, so the box shows the keys pressed (hidden by the password box).
    const typed = await bindForTest("decisions.jev-key", { typed: JEV_KEY });
    assert.equal(attr(html(() => rows.TextRow({ field: typed })), "input", "value"), JEV_KEY);
  });

  test("a secret that is also pinned draws only what was typed, never its value in force", async () => {
    // A secret part of a composite, pinned by its own read point (a part pins whenever its read point says overridden).
    const LEAK = "env_token_x";
    const GW = "public-links.gateway" as const;
    const spec: FormSpec<typeof GW> = {
      screen: "public-links",
      label: "Public links",
      save: "staged",
      settings: [GW],
      read: async () => ({ values: { [GW]: null }, inForce: { [GW]: { value: { token: LEAK }, why: "overridden", stored: null, from: "Set by SOVA_X." } } }) as never,
      write: async () => ({ ok: true, read: { values: { [GW]: null } } }) as never,
    };
    const form = createForm(spec, (async () => new Response("{}")) as Transport, plainCells, { outside: () => "self" });
    await form.load();
    const part = form.part(GW, { key: "token", label: "Token", kind: "text", secret: true, inForce: (w) => (w ? { ...w, value: (w.value as { token: string }).token, stored: undefined } : undefined) });
    assert.equal(part.disabled(), "Set by SOVA_X.", "pinned");
    assert.doesNotMatch(html(() => rows.TextRow({ field: part as never })), new RegExp(LEAK), "never its value in force");
    part.input("typed_1");
    assert.equal(attr(html(() => rows.TextRow({ field: part as never })), "input", "value"), "typed_1", "what was typed is drawn");
  });

  test("a setting with nothing of its own here shows the wider value it follows as its placeholder; else the page's", async () => {
    const inherited = () => ({ value: "atlas-host", why: "inherited", stored: undefined, from: "this host's id" });
    const follows = await bindForTest("mesh.host-name", { stored: null }, { inForce: inherited });
    assert.equal(attr(html(() => rows.TextRow({ field: follows, copy: { placeholder: "A name" } })), "input", "placeholder"), "atlas-host");
    const own = await bindForTest("mesh.host-name", { stored: null }, { inForce: () => ({ value: null, why: "default", stored: undefined }) });
    assert.equal(attr(html(() => rows.TextRow({ field: own, copy: { placeholder: "A name" } })), "input", "placeholder"), "A name");
  });

  test("an immediate text saves on its commit (Enter: commitText), never per key; a red or staged box commits nothing", async () => {
    const key = await bindForTest("decisions.jev-key", { stored: "" });
    key.input("j");
    key.input(JEV_KEY);
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(key.saved(), "", "typing saved nothing");
    assert.equal(key.form.saving(), false);
    const out = await rows.commitText(key);
    assert.equal(out?.status, "saved");
    assert.equal(ownerHolds(key), JEV_KEY, "the commit saved what was typed");
    assert.equal(key.saved(), "", "a key is never read back");
    assert.equal(rows.commitText(key), null, "nothing left to commit");
    const red = await bindForTest("decisions.jev-key", { stored: "", typed: "x" }, { problem: () => "That doesn't look like a Jev key." });
    assert.equal(rows.commitText(red), null, "a red box commits nothing");
    const staged = await bindForTest("mesh.host-name", { stored: "atlas", typed: "nebula" });
    assert.equal(rows.commitText(staged), null, "a staged box waits for Save Changes");
  });

  test("changed and disabled-with-why: the word Changed, and a disabled box with its reason", async () => {
    const changed = await bindForTest("mesh.host-name", { stored: "atlas", typed: "nebula" });
    const c = html(() => rows.TextRow({ field: changed }));
    assert.match(c, /Changed/);
    const dis = await bindForTest("mesh.host-name", { stored: "atlas" }, { disabled: () => "Can't be changed here." });
    const d = html(() => rows.TextRow({ field: dis }));
    assert.ok(hasDisabled(d, "input"));
    assert.match(d, /Can't be changed here\./);
  });

  test("a long text setting is a text area with its count (n / most)", async () => {
    const field = await bindForTest("overseer.notes", { stored: "Prefer small branches." });
    const out = html(() => rows.TextRow({ field, copy: { hint: "Read before every decision." } }));
    assert.match(out, /<textarea[^>]*class="input textarea /);
    assert.equal(attr(out, "textarea", "value"), "Prefer small branches.");
    assert.match(out, /<span class="field-hint text-num" id="setting-overseer\.notes-count">22 \/ 8,000<\/span>/);
    assert.match(out, /data-item="overseer\.notes#applies"/);
  });

  test("item 75: copy.hideLabel draws the label visually hidden, keeps the row's mark and the box's name; left out, the label shows", async () => {
    const field = await bindForTest("overseer.notes", { stored: "Prefer small branches." });
    const shown = html(() => rows.TextRow({ field, copy: { hint: "Read before every decision." } }));
    assert.match(shown, /<label class="field-label" for="setting-overseer\.notes">Standing notes<\/label>/);
    const hidden = html(() => rows.TextRow({ field, copy: { hint: "Read before every decision.", hideLabel: true } }));
    assert.match(hidden, /<label class="visually-hidden" for="setting-overseer\.notes">Standing notes<\/label>/, "the label is read aloud, tied to the box");
    assert.doesNotMatch(hidden, /class="[^"]*field-label/, "no visible label is drawn");
    assert.match(hidden, /<div class="row-text" data-item="overseer\.notes"/, "the row keeps its mark");
    assert.equal(attr(hidden, "textarea", "id"), "setting-overseer.notes", "the label names the box");
    const short = await bindForTest("mesh.host-name", { stored: "atlas" });
    const shortHidden = html(() => rows.TextRow({ field: short, copy: { hideLabel: true } }));
    assert.match(shortHidden, /<label class="visually-hidden" for="setting-mesh\.host-name">This host's name<\/label>/);
    assert.doesNotMatch(shortHidden, /class="[^"]*field-label/);
  });
});

describe("fact row", () => {
  const fact = (over: Record<string, () => unknown> = {}) => ({
    decl: howMemory,
    text: over.text ?? (() => "Kept per chat, in layers."),
    loading: over.loading ?? (() => false),
    error: over.error ?? (() => null),
  });

  test("default: the declaration's label and what it says now, with its parity mark", async () => {
    const out = html(() => factRow.FactRow({ fact: fact(), hint: "Read only." }));
    assert.match(out, /data-item="memory\.how-it-works"/);
    assert.match(out, /<span class="field-label">How memory works<\/span>/);
    assert.match(out, /<span class="fact-value">Kept per chat, in layers\.<\/span>/);
    assert.match(out, /Read only\./);
    assert.doesNotMatch(out, /Reading…|field-error/);
  });

  test("loading says Reading…, and an error says why", async () => {
    const loading = html(() => factRow.FactRow({ fact: fact({ loading: () => true, text: () => null }) }));
    assert.match(loading, /<span class="fact-value"><span class="field-hint row-loading">Reading…<\/span><\/span>/);
    assert.doesNotMatch(loading, /Kept per chat/);
    const failed = html(() => factRow.FactRow({ fact: fact({ error: () => "Couldn't read the notes.", text: () => null }) }));
    assert.match(failed, /<span class="fact-value"><span class="field-error" role="alert">Couldn't read the notes\.<\/span><\/span>/);
  });

  // A fact in a page (ReadingScope stands in for PageView), the page's form reading or not.
  const inPage = (reading: boolean, f: ReturnType<typeof fact>) =>
    html(() =>
      factRow.ReadingScope({
        screen: "memory",
        reading: () => reading,
        get children() {
          return factRow.FactRow({ fact: f, hint: "Read only." });
        },
      }),
    );
  const states = {
    "page and fact reading": inPage(true, fact({ loading: () => true, text: () => null })),
    "fact reading": inPage(false, fact({ loading: () => true, text: () => null })),
    "read": inPage(false, fact()),
    "nothing to say": inPage(false, fact({ text: () => null })),
    "read failed": inPage(false, fact({ error: () => "Couldn't read the notes.", text: () => null })),
  };
  const SLOT = /<span class="fact-value">((?:(?!<\/?span[\s>])[\s\S]|<span\b[^>]*>[^<]*<\/span>)*)<\/span>/;

  test("the row keeps its height: one value slot, never empty, in every state, and nothing else changes", async () => {
    const frames = new Set<string>();
    for (const [state, out] of Object.entries(states)) {
      assert.equal(out.split('class="fact-value"').length - 1, 1, `${state}: one value slot`);
      const slot = SLOT.exec(out);
      assert.ok(slot && slot[1]!.length > 0, `${state}: the value slot is empty: ${out}`);
      frames.add(out.replace(SLOT, "<slot>").replace(/\saria-busy="true"/, ""));
    }
    assert.equal(frames.size, 1, `the row's frame differs between states:\n${[...frames].join("\n")}`);
  });

  test("busy only while the fact's own read runs", async () => {
    for (const [state, out] of Object.entries(states)) {
      const busy = state === "page and fact reading" || state === "fact reading";
      assert.equal((out.match(/aria-busy="true"/g) ?? []).length, busy ? 1 : 0, `${state}: busy ${busy ? "once, on the row" : "nowhere"}`);
      if (busy) assert.match(out, /^<div[^>]*class="field row-fact"[^>]*\saria-busy="true"/);
    }
  });

  test("while the page's form reads but the fact has already read, the fact isn't busy and says its value", async () => {
    const out = inPage(true, fact());
    assert.doesNotMatch(out, /aria-busy/);
    assert.match(out, /<span class="fact-value">Kept per chat, in layers\.<\/span>/);
  });

  test("while the page's form also reads and the fact has nothing yet, only the page's line speaks; then its own Reading…", async () => {
    const both = states["page and fact reading"];
    assert.doesNotMatch(both, /Reading…|Not read yet/);
    assert.equal(SLOT.exec(both)?.[1], "\u00a0");
    assert.match(states["fact reading"], /Reading…/);
    // A fact that has its value says it, whatever the page does.
    assert.match(inPage(true, fact()), /<span class="fact-value">Kept per chat, in layers\.<\/span>/);
  });
});

describe("button row", () => {
  const action = (over: Record<string, () => unknown> = {}) => ({
    decl: checkNow,
    press: async () => ({ status: "saved", notes: [] }),
    running: over.running ?? (() => false),
    error: over.error ?? (() => null),
    disabled: over.disabled ?? (() => null),
    asking: over.asking ?? (() => null),
    typed: over.typed ?? (() => ""),
    input: () => {},
  });

  test("default: the declared label on a button with its parity mark, and its hint", async () => {
    const out = html(() => buttons.ButtonRow({ action: action(), hint: "Asks Sova about updates now." }));
    assert.match(out, /<div class="field row-button" data-row="general\.check-now" data-item="general\.check-now"[^>]*>/);
    assert.match(out, /<button[^>]*type="button"[^>]*class="button"[^>]*>Check Now<\/button>/);
    assert.doesNotMatch(out, /\sdisabled(?:=""|\s|>)/);
    assert.doesNotMatch(out, /aria-busy/);
    assert.match(out, /Asks Sova about updates now\./);
    assert.doesNotMatch(out, /field-error|confirm/);
  });

  test("running: the button waits, says it is busy, and is aria-disabled (not natively disabled) so focus stays (item 119)", async () => {
    const out = html(() => buttons.ButtonRow({ action: action({ running: () => true }) }));
    assert.equal(attr(out, "button", "aria-disabled"), "true");
    assert.ok(!hasDisabled(out, "button"), "no native disabled while its own press runs");
    assert.equal(attr(out, "button", "aria-busy"), "true");
  });

  test("a failed press's words are shown on the row", async () => {
    const out = html(() => buttons.ButtonRow({ action: action({ error: () => ({ message: "Couldn't check for updates. Nothing changed.", partial: false }) }) }));
    assert.match(out, /<span class="field-error" role="alert">Couldn't check for updates\. Nothing changed\.<\/span>/);
  });

  test("disabled with why: the button waits, its reason its accessible description only (no visible line, so no layout shift)", async () => {
    const out = html(() => buttons.ButtonRow({ action: action({ disabled: () => "Updates are off on this computer." }) }));
    assert.ok(hasDisabled(out, "button"));
    assert.equal(attr(out, "button", "aria-describedby"), "action-general.check-now-why");
    assert.match(out, /<span class="visually-hidden row-why" id="action-general\.check-now-why">Updates are off on this computer\.<\/span>/, "the reason is drawn for screen readers only");
    assert.doesNotMatch(out, /class="field-hint row-why"/, "no visible line");
    // A button held because another action runs: off, and its reason is the description alone.
    const held = html(() => buttons.ButtonRow({ action: action({ disabled: () => "Another action is running." }) }));
    assert.ok(hasDisabled(held, "button"));
    assert.equal(attr(held, "button", "aria-describedby"), "action-general.check-now-why");
    assert.match(held, /<span class="visually-hidden row-why" id="action-general\.check-now-why">Another action is running\.<\/span>/);
    assert.doesNotMatch(held, /class="field-hint row-why"/);
  });

  // While its page reads, an off button waits as a field row does (ReadingScope stands in for PageView).
  const inPage = (reading: boolean, a: ReturnType<typeof action>) =>
    html(() =>
      rows.ReadingScope({
        screen: "general",
        reading: () => reading,
        get children() {
          return buttons.ButtonRow({ action: a });
        },
      }),
    );

  test("while the page reads, an off button names the page's line, draws no why of its own, and its row is busy", async () => {
    const out = inPage(true, action({ disabled: () => "Updates are off on this computer." }));
    assert.ok(hasDisabled(out, "button"));
    assert.match(out, /^<div[^>]*class="field row-button"[^>]*\saria-busy="true"/);
    assert.equal(attr(out, "button", "aria-describedby"), "settings-general-not-read");
    assert.doesNotMatch(out, /row-why|Updates are off/);
  });

  test("once the read ends (or fails), nothing is busy and the button says its own why", async () => {
    const out = inPage(false, action({ disabled: () => "Updates are off on this computer." }));
    assert.doesNotMatch(out, /aria-busy/);
    assert.doesNotMatch(out, /not-read/);
    assert.match(out, /<span class="visually-hidden row-why" id="action-general\.check-now-why">Updates are off on this computer\.<\/span>/);
  });

  test("a button made with its screen's look: its busy words while it runs, and nothing drawn while it doesn't apply", async () => {
    const t: Transport = async () => Response.json({});
    let release!: () => void;
    let hidden = false;
    const made = createAction(
      SETTINGS["decisions.test"],
      () => new Promise((resolve) => (release = () => resolve({ status: "saved", notes: [] }))),
      t,
      plainCells,
      { busy: "Asking…", hidden: () => hidden },
    );
    assert.match(html(() => buttons.ButtonRow({ action: made })), />Test Decisions<\/button>/);
    const pressed = made.press(async () => true);
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(made.running(), true);
    const busy = html(() => buttons.ButtonRow({ action: made }));
    assert.match(busy, />Asking…<\/button>/);
    assert.doesNotMatch(busy, /Test Decisions<\/button>/);
    release();
    await pressed;
    hidden = true;
    assert.equal(html(() => buttons.ButtonRow({ action: made })), "", "left out: nothing drawn");
    // A button with no busy words keeps its label while it runs.
    assert.match(html(() => buttons.ButtonRow({ action: action({ running: () => true }) })), />Check Now<\/button>/);
  });

  test("a button that is on while the page reads doesn't wait", async () => {
    const out = inPage(true, action());
    assert.doesNotMatch(out, /aria-busy|aria-describedby|\sdisabled(?:=""|\s|>)/);
  });

  test("item 82: a per-placement label is the button's visible words and its accessible name (Manage office, Retry, Shortening 37 titles…)", async () => {
    const placed = html(() => buttons.ButtonRow({ action: action(), label: "Manage office" }));
    assert.match(placed, />Manage office<\/button>/);
    assert.equal(attr(placed, "button", "aria-label"), undefined, "the visible label is the name already");
    assert.doesNotMatch(placed, />Check Now<\/button>/);
    assert.match(placed, /<div class="field row-button" data-row="general\.check-now" data-item="general\.check-now"/, "the declaration's mark stays on the row root");
    assert.equal(attr(placed, "button", "data-item"), undefined, "the opener has no part mark by default");
    // A later render reads the label again (a view hands it the current words, e.g. "Shortening <n> titles…").
    assert.match(html(() => buttons.ButtonRow({ action: action(), label: "Shortening 37 titles…" })), />Shortening 37 titles…<\/button>/);
    // Label and busy words: the screen's busy word still wins while the action runs.
    const t: Transport = async () => Response.json({});
    let release!: () => void;
    const made = createAction(
      SETTINGS["decisions.test"],
      () => new Promise((resolve) => (release = () => resolve({ status: "saved", notes: [] }))),
      t,
      plainCells,
      { busy: "Asking…" },
    );
    const pressed = made.press(async () => true);
    await new Promise((r) => setTimeout(r, 0));
    assert.match(html(() => buttons.ButtonRow({ action: made, label: "Manage office" })), />Asking…<\/button>/);
    release();
    await pressed;
  });

  test("item 78: a per-row accessible name sets aria-label while the visible label stays the declaration's", async () => {
    const out = html(() => buttons.ButtonRow({ action: action(), name: "Remove Notes" }));
    assert.match(out, />Check Now<\/button>/);
    assert.equal(attr(out, "button", "aria-label"), "Remove Notes");
    // With a placement label too, the name still wins the accessible name.
    const both = html(() => buttons.ButtonRow({ action: action(), label: "Manage", name: "Manage office" }));
    assert.match(both, />Manage<\/button>/);
    assert.equal(attr(both, "button", "aria-label"), "Manage office");
  });

  test("item 90: look destructive and quiet draw only base.css's button-destructive and button-ghost classes", async () => {
    const plain = html(() => buttons.ButtonRow({ action: action() }));
    assert.equal(attr(plain, "button", "class"), "button");
    const destructive = html(() => buttons.ButtonRow({ action: action(), look: "destructive" }));
    assert.equal(attr(destructive, "button", "class"), "button button-destructive");
    const quiet = html(() => buttons.ButtonRow({ action: action(), look: "quiet" }));
    assert.equal(attr(quiet, "button", "class"), "button button-ghost");
    // The look leaves the mark, the label and the hint as they were.
    assert.match(destructive, /<div class="field row-button" data-row="general\.check-now" data-item="general\.check-now"/);
    assert.match(destructive, />Check Now<\/button>/);
  });

  test("item 95: a button's title is plain data, drawn as the button's title attribute", async () => {
    const out = html(() => buttons.ButtonRow({ action: action(), title: "Check which updates this source offers now" }));
    assert.equal(attr(out, "button", "title"), "Check which updates this source offers now");
    assert.match(out, /<div class="field row-button" data-row="general\.check-now" data-item="general\.check-now"/);
    // Its name stays its label: a tooltip is not a name.
    assert.equal(attr(out, "button", "aria-label"), undefined);
    assert.match(out, />Check Now<\/button>/);
  });
});

describe("confirm options", () => {
  const options = [
    { key: "delete-data", label: "Also delete its data", default: false },
    { key: "keep-copy", label: "Keep a copy", default: true },
  ];

  test("each option is a checkbox labelled with the declared words, inside label.confirm-option marked <id>#<key>, checked by default or the value given", async () => {
    const out = html(() => buttons.ConfirmOptions({ id: "extensions.remove", options, values: {}, onChange: () => {} }));
    const boxes = out.match(/<label class="confirm-option"[\s\S]*?<\/label>/g) ?? [];
    assert.equal(boxes.length, 2, `one label per option: ${out}`);
    assert.match(boxes[0]!, /^<label class="confirm-option" data-item="extensions\.remove#delete-data">/);
    assert.match(boxes[0]!, /<input[^>]*type="checkbox"/);
    assert.doesNotMatch(boxes[0]!, /checked/, "off unless its default or value says on");
    assert.match(boxes[0]!, /Also delete its data/);
    assert.match(boxes[1]!, /^<label class="confirm-option" data-item="extensions\.remove#keep-copy">/);
    assert.match(boxes[1]!, /checked/, "checked by its default");
    assert.match(boxes[1]!, /Keep a copy/);
    const changed = html(() => buttons.ConfirmOptions({ id: "extensions.remove", options, values: { "delete-data": true, "keep-copy": false }, onChange: () => {} }));
    assert.match(changed, /data-item="extensions\.remove#delete-data"><input[^>]*checked/, "the value given wins over the default");
    assert.doesNotMatch(changed.match(/<label class="confirm-option" data-item="extensions\.remove#keep-copy">[\s\S]*?<\/label>/)![0]!, /checked/, "and can turn a default off");
    const waiting = html(() => buttons.ConfirmOptions({ id: "extensions.remove", options, values: {}, onChange: () => {}, disabled: true }));
    const waitingBoxes = waiting.match(/<input\b[^>]*type="checkbox"[^>]*>/g) ?? [];
    assert.equal(waitingBoxes.length, 2, "busy: two option boxes");
    for (const box of waitingBoxes) {
      assert.match(box, /\saria-disabled="true"/, `busy: every box waits, drawn aria-disabled: ${box}`);
      assert.doesNotMatch(box, /\sdisabled(?=[\s/>])/, `busy: no native disabled (focus stays): ${box}`);
    }
    assert.equal(html(() => buttons.ConfirmOptions({ id: "extensions.remove", options: [], values: {}, onChange: () => {} })), "", "no options, no box");
  });

  test("item 116: each option is one whole-row label.confirm-option (the phone tap target) wrapping only its checkbox and its .confirm-option-label words, in that order", async () => {
    const out = html(() => buttons.ConfirmOptions({ id: "extensions.remove", options, values: {}, onChange: () => {} }));
    const boxes = out.match(/<label class="confirm-option"[\s\S]*?<\/label>/g) ?? [];
    assert.equal(boxes.length, 2, `one label per option: ${out}`);
    for (const [i, box] of boxes.entries()) {
      assert.match(box, new RegExp(`^<label class="confirm-option" data-item="extensions\\.remove#${options[i]!.key}">`), `each is a label.confirm-option marked <id>#<key>: ${box}`);
      const inner = box.replace(/^<label[^>]*>/, "").replace(/<\/label>$/, "");
      assert.match(
        inner,
        new RegExp(`^<input\\b[^>]*type="checkbox"[^>]*><span class="confirm-option-label">${options[i]!.label}</span>$`),
        `the label wraps only its checkbox and its .confirm-option-label words, so the whole row is the tap target: ${box}`,
      );
    }
  });

  test("a button row draws no option before its confirm asks", async () => {
    const probe = declareAction({
      id: "extensions.probe-confirm",
      label: "Remove",
      confirm: "Remove it?",
      confirmOptions: options,
      effects: [{ context: "extensions", when: "at-once", by: ["server/app.ts"] }],
    });
    const made = createAction(probe, async () => ({ status: "saved", notes: [] }), async () => Response.json({}), plainCells);
    const out = html(() => buttons.ButtonRow({ action: made }));
    assert.match(out, />Remove<\/button>/);
    assert.doesNotMatch(out, /confirm-option|Also delete its data|Keep a copy|class="confirm"/);
  });
});

describe("item 11: hints by state and unavailable", () => {
  test("a switch row draws the hint for its draft value under <id>#on / #off, in place of its hint; a state with no words keeps the hint", async () => {
    const sw = await bindForTest("alignment.visuals", { stored: false });
    const copy = { hint: "Plain hint.", byState: { on: "On words.", off: "Off words." } };
    const off = html(() => rows.SwitchRow({ field: sw, copy }));
    assert.match(off, /<span class="row-state" data-item="alignment\.visuals#off">Off words\.<\/span>/);
    assert.ok(!off.includes("Plain hint."), "the byState words stand in place of the hint");
    assert.doesNotMatch(off, /alignment\.visuals#applies/);
    sw.pick(true);
    const on = html(() => rows.SwitchRow({ field: sw, copy }));
    assert.match(on, /<span class="row-state" data-item="alignment\.visuals#on">On words\.<\/span>/);
    assert.ok(!on.includes("Off words."));
    const partial = html(() => rows.SwitchRow({ field: sw, copy: { hint: "Plain hint.", byState: { off: "Off words." } } }));
    assert.match(partial, /data-item="alignment\.visuals#applies"/);
    assert.ok(partial.includes("Plain hint."), "no words for this state: the row's hint still shows");
  });

  test("a choice row draws byState by the draft value's key (or its option's part), in place of its hint", async () => {
    const field = await bindForTest("mesh.subscriptions", { stored: "all", outside: (id) => (id === "mesh.sync-logins" || id === "mesh.on" ? true : undefined) });
    const copy = {
      hint: "Plain hint.",
      choices: { all: { label: "On", part: "on" }, "api-keys": { label: "Off", part: "off" } },
      byState: { on: "On words.", off: "Off words." },
    };
    const on = html(() => rows.ChoiceRow({ field, copy }));
    assert.match(on, /<span class="row-state" data-item="mesh\.subscriptions#on">On words\.<\/span>/);
    assert.ok(!on.includes("Plain hint."));
    field.pick("api-keys");
    const off = html(() => rows.ChoiceRow({ field, copy }));
    assert.match(off, /<span class="row-state" data-item="mesh\.subscriptions#off">Off words\.<\/span>/);
    assert.ok(!off.includes("On words."));
    const plain = await bindForTest("alignment.eagerness", { stored: "eager" });
    const eager = html(() => rows.ChoiceRow({ field: plain, copy: { ...eagerCopy, byState: { careful: "Careful chosen." } } }));
    assert.match(eager, /data-item="alignment\.eagerness#applies"/);
    assert.ok(eager.includes(eagerCopy.hint), "no words for the current key: the hint shows");
    plain.pick("careful");
    const careful = html(() => rows.ChoiceRow({ field: plain, copy: { ...eagerCopy, byState: { careful: "Careful chosen." } } }));
    assert.match(careful, /<span class="row-state" data-item="alignment\.eagerness#careful">Careful chosen\.<\/span>/);
  });

  test("a row unavailable on this computer says why in its why line marked <id>#unavailable", async () => {
    const field = await bindForTest("general.agent-cpu", { stored: 2, available: () => false });
    const out = html(() => rows.NumberRow({ field }));
    assert.equal(field.disabled(), "This computer can't limit the agents' CPU.");
    const line = out.match(/<span class="field-hint row-why"[^>]*data-item="general\.agent-cpu#unavailable"[^>]*>([\s\S]*?)<\/span>/);
    assert.ok(line, `its why line carries general.agent-cpu#unavailable: ${out}`);
    assert.ok(line![1]!.includes("This computer can"), line![1]);
    const ok = await bindForTest("general.agent-cpu", { stored: 2, available: () => true });
    const okOut = html(() => rows.NumberRow({ field: ok }));
    assert.doesNotMatch(okOut, /#unavailable|row-why/);
  });
});

describe("row tooltips (item 95)", () => {
  test("a switch, choice, number and text row draw copy.title as the title attribute of their marked element", async () => {
    const sw = await bindForTest("alignment.visuals", { stored: false });
    const swOut = html(() => rows.SwitchRow({ field: sw, copy: { title: "Draws a picture when it helps." } }));
    assert.match(swOut, /^<div class="field setrow row-switch" data-item="alignment\.visuals"[^>]*title="Draws a picture when it helps\."/);
    const ch = await bindForTest("alignment.eagerness", { stored: "eager" });
    const chOut = html(() => rows.ChoiceRow({ field: ch, copy: { ...eagerCopy, title: "When work begins." } }));
    assert.match(chOut, /^<fieldset[^>]*data-item="alignment\.eagerness"[^>]*title="When work begins\."/);
    const num = await bindForTest("general.recent-count", { stored: 10 });
    const numOut = html(() => rows.NumberRow({ field: num, copy: { title: "How many sessions Recent shows." } }));
    assert.match(numOut, /^<div class="row-number" data-item="general\.recent-count"[^>]*title="How many sessions Recent shows\."/);
    const txt = await bindForTest("mesh.host-name", { stored: "atlas" });
    const txtOut = html(() => rows.TextRow({ field: txt, copy: { title: "The name peers see." } }));
    assert.match(txtOut, /^<div class="row-text" data-item="mesh\.host-name"[^>]*title="The name peers see\."/);
    // Left out: no title attribute at all.
    assert.doesNotMatch(html(() => rows.SwitchRow({ field: sw })), /\stitle=/);
    assert.doesNotMatch(html(() => rows.TextRow({ field: txt, copy: {} })), /\stitle=/);
  });
});

describe("rows draw no copy of their own", () => {
  test("a row's text follows the binding on every render (nothing kept between renders)", async () => {
    const a = await bindForTest("mesh.host-name", { stored: "atlas" });
    const b = await bindForTest("mesh.host-name", { stored: "nebula" });
    assert.equal(attr(html(() => rows.TextRow({ field: a })), "input", "value"), "atlas");
    assert.equal(attr(html(() => rows.TextRow({ field: b })), "input", "value"), "nebula");
  });
});

describe("confirms (item 65, 101, 110)", () => {
  const noTransport: Transport = async () => {
    throw new Error("no transport");
  };
  const probe = (spec: {
    id: string;
    label: string;
    confirm?: string;
    confirmBy?: { module: string; name: string };
    confirmGate?: { label: string; word: string; field: string };
    confirmOptions?: { key: string; label: string; default?: boolean }[];
  }) => declareAction({ ...spec, effects: [{ context: "new-chats", when: "at-once", by: ["server/app.ts"] }] });

  test("item 65: an open confirm draws every question line inside its group (default parts #confirm/#now/#cancel, or confirmCopy.parts), its own button words, and a confirmAction as its own ButtonRow labelled from its declaration", async () => {
    const decl = probe({ id: "general.probe-confirm-lines", label: "Restart Sova", confirm: "ignored", confirmBy: { module: "src/lib/restart.ts", name: "restartConfirmText" } });
    const action = createAction(decl, async () => ({ status: "saved", notes: [] }), noTransport, plainCells, { question: () => ["First line.", "Second line."] });
    const confirmAction = createAction(SETTINGS["general.check-now"], async () => ({ status: "saved", notes: [] }), noTransport, plainCells);
    // A named state opens the confirm on the binding: press with an ask that waits.
    void action.press(() => new Promise<ConfirmAnswer>(() => {}));
    const plain = html(() => buttons.ButtonRow({ action }));
    assert.match(plain, /<div class="confirm" role="group" aria-label="Restart Sova\?" data-item="general\.probe-confirm-lines#confirm">/);
    assert.ok(plain.includes("<p>First line.</p><p>Second line.</p>"), "every line of the question is drawn inside the group");
    assert.match(plain, /data-item="general\.probe-confirm-lines#now"[^>]*>Restart Sova<\/button>/);
    assert.match(plain, /data-item="general\.probe-confirm-lines#cancel"[^>]*>Cancel<\/button>/);
    assert.doesNotMatch(plain, /check-now/);
    // confirmCopy: own button words and part names; confirmAction as its own ButtonRow inside the group.
    const out = html(() =>
      buttons.ButtonRow({ action, confirmCopy: { confirm: "Restart Now", cancel: "Dismiss", parts: { question: "confirm-back", yes: "back-now" } }, confirmAction }),
    );
    assert.match(out, /<div class="confirm" role="group" aria-label="Restart Sova\?" data-item="general\.probe-confirm-lines#confirm-back">/);
    assert.match(out, /data-item="general\.probe-confirm-lines#back-now"[^>]*>Restart Now<\/button>/);
    assert.match(out, /data-item="general\.probe-confirm-lines#cancel"[^>]*>Dismiss<\/button>/);
    assert.match(out, /<div class="field row-button" data-row="general\.check-now" data-item="general\.check-now"[^>]*>[\s\S]*?<button[^>]*>Check Now<\/button>/, "the confirmAction is drawn as its own ButtonRow labelled from its declaration");
    assert.equal([...out.matchAll(/<button\b/g)].length, 4, "trigger, yes, cancel and the confirmAction's own button");
    // Closed before any press: no confirm is drawn.
    const closed = createAction(decl, async () => ({ status: "saved", notes: [] }), noTransport, plainCells, { question: () => ["First line."] });
    assert.doesNotMatch(html(() => buttons.ButtonRow({ action: closed })), /class="confirm"/);
  });

  test("item 110: a gated confirm draws one labelled input marked <id>#input; the confirm button is off until the box is exactly the word (case-sensitive, untrimmed)", async () => {
    const decl = probe({ id: "general.probe-gate", label: "Unlink Number", confirm: "Unlinking logs this device out.", confirmGate: { label: "Type UNLINK to confirm", word: "UNLINK", field: "confirm" } });
    const action = createAction(decl, async () => ({ status: "saved", notes: [] }), noTransport, plainCells);
    void action.press(() => new Promise<ConfirmAnswer>(() => {}));
    const yesOf = (out: string) => /<button\b[^>]*data-item="general\.probe-gate#now"[^>]*>/.exec(out)?.[0] ?? "";
    let out = html(() => buttons.ButtonRow({ action }));
    assert.match(out, /<div data-item="general\.probe-gate#input">/);
    assert.match(out, /<div data-item="general\.probe-gate#input">[\s\S]*?<label[^>]*>Type UNLINK to confirm<\/label>/);
    assert.match(out, /<div data-item="general\.probe-gate#input">[\s\S]*?<input\b/);
    assert.match(yesOf(out), /\sdisabled/, "empty: the confirm button is off");
    for (const wrong of ["unlink", "UNLINK ", " UNLINK", "UNLINK!"]) {
      action.input(wrong);
      out = html(() => buttons.ButtonRow({ action }));
      assert.match(yesOf(out), /\sdisabled/, `"${wrong}" must keep the confirm button off`);
      assert.ok(out.includes(`value="${wrong}"`), `the box keeps what was typed: ${wrong}`);
    }
    action.input("UNLINK");
    out = html(() => buttons.ButtonRow({ action }));
    assert.doesNotMatch(yesOf(out), /\sdisabled/, "the exact word turns the confirm button on");
    assert.match(out, /data-item="general\.probe-gate#cancel"[^>]*>Cancel<\/button>/);
  });
});

describe("item 119: a control off while its own write runs keeps keyboard focus (aria-disabled, no native disabled)", () => {
  /** A staged form whose write hangs until released: its own save is in flight. */
  const inFlight = async () => {
    let release!: () => void;
    const hang = new Promise<void>((r) => (release = r));
    const spec: FormSpec<"alignment.visuals"> = {
      screen: "alignment",
      label: "Test",
      save: "staged",
      settings: ["alignment.visuals"],
      read: async () => ({ values: { "alignment.visuals": false } }),
      write: async () => {
        await hang;
        return { ok: true, read: { values: { "alignment.visuals": true } } };
      },
    };
    const form = createForm(spec, async () => new Response("{}"), plainCells);
    await form.load();
    form.field("alignment.visuals").pick(true);
    const save = form.save();
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(form.saving(), true, "the form's own write is in flight");
    return { form, field: form.field("alignment.visuals"), release, save };
  };

  test("switch: while its form saves it is aria-disabled without the native disabled attribute, ignores input, and works again once the save lands", async () => {
    const { field, release, save } = await inFlight();
    const out = html(() => rows.SwitchRow({ field } as never));
    assert.equal(attr(out, "input", "aria-disabled"), "true");
    assert.ok(!hasDisabled(out, "input"), "no native disabled while its own write runs, so focus stays on the switch");
    assert.equal(rows.controlOff(field as never).ignore, true, "a change while its own write runs is ignored");
    release();
    await save;
    const after = html(() => rows.SwitchRow({ field } as never));
    assert.equal(attr(after, "input", "aria-disabled"), undefined);
    assert.ok(!hasDisabled(after, "input"), "on again once the save landed");
    assert.equal(rows.controlOff(field as never).ignore, false);
    (field as never as { pick(v: boolean): void }).pick(false);
    assert.equal((field as never as { value(): unknown }).value(), false, "a second press works after the write lands");
  });

  test("item 133: while its own write runs, a text, number, secret or part box is readOnly and aria-disabled (no native disabled), and keeps its DOM value", async () => {
    let release!: () => void;
    let wait = new Promise<void>((r) => (release = r));
    // Text, number, secret: each in a staged form whose write hangs while another setting saves.
    const cases: { id: "mesh.host-name" | "general.worker-priority" | "public-links.account-token"; label: string; draw: (field: unknown) => unknown; initial: unknown; next: unknown }[] = [
      { id: "mesh.host-name", label: "text", draw: (field) => rows.TextRow({ field }), initial: "atlas", next: "borealis" },
      { id: "general.worker-priority", label: "number", draw: (field) => rows.NumberRow({ field }), initial: 10, next: 12 },
      { id: "public-links.account-token", label: "secret", draw: (field) => rows.TextRow({ field }), initial: "", next: "tok_0123456789abcdef" },
    ];
    for (const c of cases) {
      wait = new Promise<void>((r) => (release = r));
      const spec: FormSpec<any> = {
        screen: c.id.slice(0, c.id.indexOf(".")) as never,
        label: "Test",
        save: "staged",
        settings: [c.id],
        read: async () => ({ values: { [c.id]: c.initial } }),
        write: async () => {
          await wait;
          return { ok: true, read: { values: { [c.id]: c.next } } };
        },
      };
      const form = createForm(spec, async () => new Response("{}"), plainCells, { available: () => true, outside: () => "account" });
      await form.load();
      const field = form.field(c.id);
      if (c.label === "number") field.input("12");
      else field.input(String(c.next));
      const save = form.save();
      await new Promise((r) => setTimeout(r, 0));
      assert.equal(form.saving(), true, `${c.label}: write in flight`);
      const out = html(() => c.draw(field));
      const tag = /<(?:input|textarea)\b[^>]*>/.exec(out)?.[0] ?? "";
      assert.match(tag, /\saria-disabled="true"/, `${c.label}: aria-disabled while its own write runs`);
      assert.match(tag, /\sreadonly\b/i, `${c.label}: readOnly while held (blocks typing)`);
      assert.ok(!/\sdisabled(?:=""|\s|>)/.test(tag), `${c.label}: no native disabled`);
      release();
      await save;
      const after = html(() => c.draw(field));
      assert.doesNotMatch(after, /\saria-disabled="true"|\sreadonly\b/i, `${c.label}: editable again once settled`);
    }
    // Part input: a TextRow over a part of a composite while the form saves.
    const { elementsOf } = await import("./settings-kit/r1.test.helper");
    void elementsOf;
    wait = new Promise<void>((r) => (release = r));
    const pform = createForm(
      {
        screen: "public-links",
        label: "Public links",
        save: "staged",
        settings: ["public-links.gateway"],
        read: async () => ({ values: { "public-links.gateway": { publicUrl: "https://a.example.com", port: 4802 } } } as never),
        write: async () => {
          await wait;
          return { ok: true, read: { values: { "public-links.gateway": { publicUrl: "https://b.example.com", port: 4802 } } } as never };
        },
      },
      async () => new Response("{}"),
      plainCells,
      { outside: () => "self" },
    );
    await pform.load();
    const part = pform.part("public-links.gateway", { key: "publicUrl", label: "Public address", kind: "text", read: (w: unknown) => (w as { publicUrl?: string } | null)?.publicUrl, toValue: (w: unknown, v: unknown) => ({ ...((w as Record<string, unknown> | null) ?? {}), publicUrl: v }) } as never);
    (part as unknown as { input(raw: string): void }).input("https://b.example.com");
    const psave = pform.save();
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(pform.saving(), true);
    const partOut = html(() => rows.TextRow({ field: part as never }));
    const partTag = /<input\b[^>]*>/.exec(partOut)?.[0] ?? "";
    assert.match(partTag, /\sreadonly\b/i, "part input readOnly while held");
    assert.match(partTag, /\saria-disabled="true"/);
    assert.ok(!/\sdisabled(?:=""|\s|>)/.test(partTag));
    release();
    await psave;
    // The onInput guard restores the DOM value while held, and applies nothing.
    const kitForm = await importSsr(new URL("../components/form/index.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
    let applied = 0;
    const el = { value: "57" };
    assert.equal(kitForm.boxInput(el, true, "5", () => applied++), false, "held: not applied");
    assert.equal(el.value, "5", "held: the DOM value is put back to what the box showed");
    assert.equal(applied, 0, "held: nothing reaches the field");
    const el2 = { value: "12" };
    assert.equal(kitForm.boxInput(el2, false, "5", () => applied++), true, "not held: applied");
    assert.equal(applied, 1);
    // The confirm gate box is readOnly while the action runs.
    const { action: declareAction } = await import("../../shared/settings/declare");
    const gateDecl = declareAction({ id: "general.probe-gate-133", label: "Unlink Number", confirm: "Unlink it.", confirmGate: { label: "Type UNLINK to confirm", word: "UNLINK", field: "confirm" }, effects: [{ context: "new-chats", when: "at-once", by: ["server/app.ts"] }] } as never);
    const runningGate = {
      decl: gateDecl,
      press: async () => ({ status: "saved" as const, notes: [] }),
      running: () => true,
      error: () => null,
      disabled: () => null,
      asking: () => ({ question: "Unlink it.", options: [], gate: { label: "Type UNLINK to confirm", word: "UNLINK", field: "confirm" } }),
      typed: () => "",
      input: () => {},
    };
    const gateOut = html(() => buttons.ButtonRow({ action: runningGate as never }));
    const gateInput = /<input[^>]*id="general\.probe-gate-133-gate"[^>]*>/.exec(gateOut)?.[0] ?? "";
    assert.match(gateInput, /\sreadonly\b/i, "the gate box is readOnly while the action runs");
    assert.match(gateInput, /\saria-disabled="true"/, "the gate box is aria-disabled while the action runs");
  });

  test("item 122: ButtonRow over a confirmBy action whose builder answers null presses straight through and draws no confirm group", async () => {
    const decl = SETTINGS["outreach.reconnect"];
    let ran = 0;
    const action = createAction(decl, async () => (ran++, { status: "saved", notes: [] }), (async () => Response.json({})) as Transport, plainCells, { question: () => null });
    const before = html(() => buttons.ButtonRow({ action }));
    assert.match(before, />Reconnect Now<\/button>/);
    assert.doesNotMatch(before, /class="confirm"|role="group"/, "no confirm is drawn before the press");
    let asked = 0;
    const out = await action.press(async () => (asked++, true));
    assert.deepEqual(out, { status: "saved", notes: [] });
    assert.equal(asked, 0, "the builder answered null: nothing asked");
    assert.equal(ran, 1, "the press ran");
    const after = html(() => buttons.ButtonRow({ action }));
    assert.doesNotMatch(after, /class="confirm"|role="group"/, "no confirm was opened");
    assert.equal(action.asking(), null);
  });

  test("item 125: ButtonRow's root carries the action's mark around the opener and its inline confirm; the opener keeps a part mark or none", async () => {
    const { elementsOf, textOf } = await import("./settings-kit/r1.test.helper");
    const action = createAction(SETTINGS["outreach.unlink"], async () => ({ status: "saved", notes: [] }), (async () => new Response("{}")) as Transport, plainCells);
    void action.press(() => new Promise<ConfirmAnswer>(() => {}));
    const out = html(() => buttons.ButtonRow({ action }));
    const marked = elementsOf(out, "outreach.unlink");
    assert.equal(marked.length, 1, "the action's mark is drawn once, on the row root");
    assert.match(marked[0]!, /^<div\b[^>]*class="field row-button"[^>]*>/, "the root carries the action's mark");
    const inside = textOf(marked[0]!);
    assert.ok(inside.includes("Unlink Number"), "the opener's label sits inside the action mark");
    assert.ok(inside.includes("Unlinking logs this device out of WhatsApp"), "the confirm's question sits inside the same action mark (OUT-073)");
    const opener = /<button\b[^>]*>/.exec(marked[0]!)?.[0] ?? "";
    assert.doesNotMatch(opener, /data-item=/, "the opener has no mark of its own by default");
    const withPart = html(() => buttons.ButtonRow({ action, part: "open" }));
    assert.match(withPart, /<button[^>]*data-item="outreach\.unlink#open"[^>]*>Unlink Number<\/button>/);
    assert.equal(elementsOf(withPart, "outreach.unlink").length, 1, "the root keeps the action's mark");
  });

  test("item 128: a change on an ignored (aria-disabled) checkbox/switch snaps the box back to what it showed and applies nothing", async () => {
    let applied = 0;
    const box = { checked: true };
    assert.equal(rows.checkboxChange(box, false, true, () => applied++), false, "the ignored change reports not applied");
    assert.equal(box.checked, false, "the box is put back to its pre-event state so nothing visibly flips");
    assert.equal(applied, 0, "nothing is picked");
    const box2 = { checked: true };
    assert.equal(rows.checkboxChange(box2, false, false, () => applied++), true, "a change while on is applied");
    assert.equal(applied, 1);
    assert.equal(box2.checked, true, "the box keeps the change it made");
  });

  test("item 124: a secret box over a part keeps what was typed after an unrelated switch saves (the box draws the typed text, never the read)", async () => {
    const HOST = "decisions.jev-key" as const;
    const B = "general.summary-line" as const;
    const KEY = "jev_live_0123456789abcdef";
    const spec: FormSpec<typeof HOST | typeof B> = {
      screen: "decisions",
      label: "Test",
      save: "immediate",
      settings: [HOST, B],
      read: async () => ({ values: { [HOST]: "", [B]: true } }),
      write: async (_t, next) => ({ ok: true, read: { values: next } }),
    };
    const form = createForm(spec, async () => new Response("{}"), plainCells, { available: () => true });
    await form.load();
    const part = form.part(HOST, { key: "local", label: "Secret", kind: "text", secret: true, read: () => "", toValue: (w: unknown) => w ?? "" } as never);
    (part as unknown as { input(raw: string): void }).input(KEY);
    assert.equal(attr(html(() => rows.TextRow({ field: part as never })), "input", "value"), KEY, "the secret box shows what was typed");
    form.field(B).pick(false);
    assert.equal((await form.save()).status, "saved");
    assert.equal(attr(html(() => rows.TextRow({ field: part as never })), "input", "value"), KEY, "the unrelated save didn't empty the secret box");
  });

  test("item 94: two rows over parts of one composite: saving part A leaves part B drawing no result; a failure on B leaves A drawing none", async () => {
    const ID = "mcp-servers.servers" as const;
    let mode: "ok" | "fail" = "ok";
    const spec: FormSpec<typeof ID> = {
      screen: "mcp-servers",
      label: "Test",
      save: "immediate",
      settings: [ID],
      read: async () => ({ values: { [ID]: { a: false, b: false } } } as never),
      write: async (_t, next) => {
        if (mode === "fail") return { ok: false, outcome: "failed", message: "disk full", partial: false, status: 500 };
        return { ok: true, read: { values: next } as never };
      },
    };
    const form = createForm(spec, async () => new Response("{}"), plainCells);
    await form.load();
    const PART_A = { key: "a", label: "A", kind: "switch" as const, read: (w: unknown) => !!((w as { a?: boolean } | null)?.a), toValue: (w: unknown, v: boolean) => ({ ...((w as Record<string, unknown> | null) ?? {}), a: v }) };
    const PART_B = { key: "b", label: "B", kind: "switch" as const, read: (w: unknown) => !!((w as { b?: boolean } | null)?.b), toValue: (w: unknown, v: boolean) => ({ ...((w as Record<string, unknown> | null) ?? {}), b: v }) };
    const a = form.part(ID, PART_A as never);
    const b = form.part(ID, PART_B as never);
    a.pick(true);
    assert.equal((await form.save()).status, "saved");
    const aSaved = html(() => rows.SwitchRow({ field: a as never }));
    const bAfterA = html(() => rows.SwitchRow({ field: b as never }));
    assert.match(aSaved, /#a#failed|role="status">Saved\.</, "A drew its own saved result");
    assert.doesNotMatch(bAfterA, /#failed|role="status">Saved\.</, "B draws nothing for A's save");
    mode = "fail";
    b.pick(true);
    assert.equal((await form.save()).status, "failed");
    const aAfterB = html(() => rows.SwitchRow({ field: a as never }));
    const bFailed = html(() => rows.SwitchRow({ field: b as never }));
    assert.match(bFailed, /data-item="mcp-servers\.servers#b#failed"/, "B draws its own failure");
    assert.doesNotMatch(aAfterB, /#failed/, "A draws nothing for B's failed save");
  });

  test("choice, number and text rows: every control is aria-disabled (no native disabled) while the row's own form saves, on again once it lands", async () => {
    const hang = async <I extends "alignment.eagerness" | "general.worker-priority" | "mesh.host-name">(id: I, initial: unknown, next: unknown) => {
      let release!: () => void;
      const wait = new Promise<void>((r) => (release = r));
      const read = { values: { [id]: initial } } as never;
      const spec: FormSpec<I> = {
        screen: id.slice(0, id.indexOf(".")) as FormSpec<I>["screen"],
        label: "Test",
        save: "staged",
        settings: [id],
        read: async () => read,
        write: async () => {
          await wait;
          return { ok: true, read: { values: { [id]: next } } as never };
        },
      };
      const form = createForm(spec, async () => new Response("{}"), plainCells);
      await form.load();
      const field = form.field(id);
      if (field.decl.kind === "text" || field.decl.kind === "number") field.input("7");
      else if (field.decl.kind === "choice") field.pick((field.decl.choices as readonly unknown[]).find((c) => c !== initial) as never);
      const save = form.save();
      await new Promise((r) => setTimeout(r, 0));
      assert.equal(form.saving(), true);
      return { field, release, save };
    };
    const rowsToCheck: { id: "alignment.eagerness" | "general.worker-priority" | "mesh.host-name"; initial: unknown; next: unknown; draw: (field: unknown) => unknown }[] = [
      { id: "alignment.eagerness", initial: "eager", next: "careful", draw: (field) => rows.ChoiceRow({ field, copy: eagerCopy }) },
      { id: "general.worker-priority", initial: 10, next: 12, draw: (field) => rows.NumberRow({ field }) },
      { id: "mesh.host-name", initial: "atlas", next: "borealis", draw: (field) => rows.TextRow({ field }) },
    ];
    for (const r of rowsToCheck) {
      const { field, release, save } = await hang(r.id, r.initial, r.next);
      const out = html(() => r.draw(field));
      const controls = [...out.matchAll(/<(?:input|textarea|button)\b[^>]*>/g)].map((m) => m[0]).filter((tag) => !/type="checkbox"[^>]*\sdisabled/.test(tag));
      assert.ok(controls.length > 0, `${r.id}: a control is drawn`);
      for (const tag of controls) {
        assert.match(tag, /\saria-disabled="true"/, `${r.id}: ${tag} is aria-disabled while its own form saves`);
        assert.ok(!/\sdisabled(?:=""|\s|>)/.test(tag), `${r.id}: ${tag} keeps no native disabled (focus stays)`);
      }
      release();
      await save;
      const after = html(() => r.draw(field));
      assert.doesNotMatch(after, /aria-disabled="true"/, `${r.id}: on again once the save landed`);
      assert.doesNotMatch(after, /\sdisabled(?:=""|\s|>)/, `${r.id}: no native disabled once landed`);
    }
  });

  test("a declared reason keeps the native disabled attribute (not aria-disabled)", async () => {
    const field = await bindForTest("alignment.visuals", { stored: false }, { disabled: () => "Turn on Experimental first." });
    const out = html(() => rows.SwitchRow({ field } as never));
    assert.ok(hasDisabled(out, "input"));
    assert.equal(attr(out, "input", "aria-disabled"), undefined);
    assert.equal(rows.controlOff(field as never).disabled, true);
  });

  test("button: while the action runs it is aria-disabled without native disabled; a declared reason keeps native disabled", () => {
    const checkNow = SETTINGS["general.check-now"];
    const a = (over: { running?: () => boolean; disabled?: () => string | null }) => ({
      decl: checkNow,
      press: async () => ({ status: "saved" as const, notes: [] }),
      running: over.running ?? (() => false),
      error: () => null,
      disabled: over.disabled ?? (() => null),
      asking: () => null,
      typed: () => "",
      input: () => {},
    });
    const running = html(() => buttons.ButtonRow({ action: a({ running: () => true }) }));
    assert.equal(attr(running, "button", "aria-disabled"), "true");
    assert.ok(!hasDisabled(running, "button"), "no native disabled while its own press runs");
    const declared = html(() => buttons.ButtonRow({ action: a({ disabled: () => "Updates are off on this computer." }) }));
    assert.ok(hasDisabled(declared, "button"));
    assert.equal(attr(declared, "button", "aria-disabled"), undefined);
  });
});

describe("part action row (item 52)", () => {
  const withParts = declareAction({
    id: "general.check-now",
    label: "Check Now",
    effects: [{ context: "page", when: "at-once", by: ["src/x.ts"] }],
    parts: [{ key: "cancel", label: "Cancel" }, { key: "retry", label: "Try Again", confirm: "Try again?" }],
  });
  const noTransport: Transport = async () => Response.json({});

  test("ButtonRow over an ActionPartBinding: the part's mark <action id>#<key>, its declared label, busy word, disabled why and refusal", async () => {
    const part = createActionPart(withParts, "cancel", async () => ({ status: "refused", message: "Nothing was canceled.", partial: false }), noTransport, plainCells, { busy: "Canceling…" });
    const out = html(() => buttons.ButtonRow({ action: part } as never));
    assert.match(out, /<div class="field row-button" data-row="general\.check-now#cancel" data-item="general\.check-now#cancel"[^>]*>/);
    assert.match(out, /<button[^>]*type="button"[^>]*class="button"[^>]*>Cancel<\/button>/);
    assert.doesNotMatch(out, /\sdisabled(?:=""|\s|>)/);
    // A refused press draws the reason on the part's row, as for a declared action.
    await part.press(async () => true);
    assert.match(html(() => buttons.ButtonRow({ action: part } as never)), /<span class="field-error" role="alert">Nothing was canceled\.<\/span>/);
    // Disabled says why for screen readers only.
    const off = createActionPart(withParts, "cancel", async () => ({ status: "saved", notes: [] }), noTransport, plainCells, { disabled: () => "Already canceled." });
    const offOut = html(() => buttons.ButtonRow({ action: off } as never));
    assert.ok(hasDisabled(offOut, "button"));
    assert.match(offOut, /<span class="visually-hidden row-why" id="action-general\.check-now#cancel-why">Already canceled\.<\/span>/);
    // Running: its busy word, aria-busy and aria-disabled without native disabled (item 119).
    let release!: () => void;
    const hung = new Promise<void>((r) => (release = r));
    const running = createActionPart(withParts, "cancel", async () => {
      await hung;
      return { status: "saved", notes: [] };
    }, noTransport, plainCells, { busy: "Canceling…" });
    const p = running.press(async () => true);
    const busyOut = html(() => buttons.ButtonRow({ action: running } as never));
    assert.match(busyOut, /<button[^>]*aria-disabled="true"[^>]*aria-busy="true"[^>]*>Canceling…<\/button>/);
    assert.ok(!hasDisabled(busyOut, "button"), "no native disabled while its own press runs");
    release();
    await p;
    // A part with its own question draws its inline confirm with the part's marks (<base>#<key>#confirm/#now/#cancel).
    const retry = createActionPart(withParts, "retry", async () => ({ status: "saved", notes: [] }), noTransport, plainCells);
    void retry.press(() => new Promise<ConfirmAnswer>(() => {}));
    const confirmOut = html(() => buttons.ButtonRow({ action: retry } as never));
    assert.match(confirmOut, /<div class="confirm" role="group" aria-label="Try Again\?" data-item="general\.check-now#retry#confirm">/);
    assert.match(confirmOut, /<p>Try again\?<\/p>/);
    assert.match(confirmOut, /data-item="general\.check-now#retry#now"[^>]*>Try Again<\/button>/);
    assert.match(confirmOut, /data-item="general\.check-now#retry#cancel"[^>]*>Cancel<\/button>/);
  });
});
