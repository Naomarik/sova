// Run: pnpm test -- src/lib/settings-rows.test.ts
// The Settings kit's rows (src/components/form/rows.tsx), rendered with Solid's SSR build
// (src/lib/align-card-ssr.mjs): each row draws the declaration's label, the page's copy, the field
// binding's typed text, value, problem, changed word and disabled reason, and its parity marks, for
// every state (default, changed, problem, disabled-with-why; fact and button: loading, error, running).
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { SETTINGS } from "../../shared/settings/index";

// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const { renderToString } = await import("solid-js/web");
const rows = await importSsr(new URL("../components/form/rows.tsx", import.meta.url), (s: string) => import.meta.resolve(s));

const html = (f: () => unknown) =>
  renderToString(f as never)
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");
const attr = (out: string, tag: string, name: string) => new RegExp(`<${tag}[^>]*\\s${name}="([^"]*)"`).exec(out)?.[1];
const hasDisabled = (out: string, tag: string) => new RegExp(`<${tag}[^>]*\\sdisabled(?:=""|\\s|>)`).test(out);
const count = (out: string, piece: RegExp | string) => (typeof piece === "string" ? out.split(piece).length - 1 : (out.match(piece)?.length ?? 0));

/** A hand-made field binding over a real declaration (the real model is the lead's src/lib/settings-kit). */
function bind(decl: unknown, over: Record<string, () => unknown> = {}) {
  const d = decl as { default: unknown };
  const value = () => (over.value ? over.value() : d.default);
  return {
    decl,
    form: {},
    text: over.text ?? (() => String(value() ?? "")),
    value,
    saved: over.saved ?? (() => d.default),
    inForce: over.inForce ?? (() => undefined),
    problem: over.problem ?? (() => null),
    dirty: over.dirty ?? (() => false),
    shown: over.shown ?? (() => true),
    disabled: over.disabled ?? (() => null),
    input: () => {},
    pick: () => {},
    toDefault: () => {},
  };
}

const visuals = SETTINGS["alignment.visuals"];
const eagerness = SETTINGS["alignment.eagerness"];
const style = SETTINGS["alignment.style"];
const recent = SETTINGS["general.recent-count"];
const hostName = SETTINGS["mesh.host-name"];
const notes = SETTINGS["overseer.notes"];
const howMemory = SETTINGS["memory.how-it-works"];
const checkNow = SETTINGS["general.check-now"];

const eagerCopy = {
  hint: "Either way, nothing is built until you confirm a card.",
  choices: {
    eager: { label: "Eager", hint: "Opens an alignment card for any request that implies work." },
    careful: { label: "Careful", hint: "Opens one when you want something changed." },
  },
};

describe("switch row", () => {
  test("default: label, switch off, hint as #applies with the when placeholder, no changed word", () => {
    const out = html(() => rows.SwitchRow({ field: bind(visuals, { value: () => false }), copy: { hint: "Draws a picture when it helps." } }));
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

  test("changed: on, and the word Changed (no bar, no underline)", () => {
    const out = html(() => rows.SwitchRow({ field: bind(visuals, { value: () => true, dirty: () => true }) }));
    assert.match(out, /<input[^>]*\schecked[\s>]/);
    assert.match(out, /<span class="chip row-changed"><i class="chip-dot" aria-hidden="true"><\/i>Changed<\/span>/);
    assert.doesNotMatch(out, /is-changed|underline/);
  });

  test("problem: one sentence under the row, wired to the switch", () => {
    const out = html(() => rows.SwitchRow({ field: bind(visuals, { problem: () => "This can't be changed here." }) }));
    assert.equal(attr(out, "input", "aria-invalid"), "true");
    assert.equal(attr(out, "input", "aria-describedby"), "setting-alignment.visuals-error setting-alignment.visuals-hint");
    assert.equal(count(out, /class="field-error"/g), 1);
    assert.match(out, /<span class="field-error" id="setting-alignment\.visuals-error">This can't be changed here\.<\/span>/);
  });

  test("disabled with why: the switch is disabled and the reason is written on the row", () => {
    const out = html(() => rows.SwitchRow({ field: bind(visuals, { disabled: () => "Turn on Experimental first." }) }));
    assert.ok(hasDisabled(out, "input"));
    assert.match(out, /<span class="field-hint row-why" id="setting-alignment\.visuals-why">Turn on Experimental first\.<\/span>/);
    assert.equal(attr(out, "input", "aria-describedby"), "setting-alignment.visuals-why setting-alignment.visuals-hint");
  });

  test("hidden by visibleWhen: the row draws nothing", () => {
    const out = html(() => rows.SwitchRow({ field: bind(visuals, { shown: () => false }) }));
    assert.doesNotMatch(out, /data-item|Draw when it helps/);
  });
});

describe("choice row", () => {
  test("default: round-radio choice cards from the declaration's choices, words from the page, #applies", () => {
    const out = html(() => rows.ChoiceRow({ field: bind(eagerness, { value: () => "eager" }), copy: eagerCopy }));
    assert.match(out, /<fieldset class="field row-choice" data-item="alignment\.eagerness"/);
    assert.match(out, /<legend class="field-label">Eagerness/);
    assert.equal(count(out, /<label class="choice" data-item="alignment\.eagerness#/g), 2);
    assert.match(out, /data-item="alignment\.eagerness#eager"><input[^>]*type="radio"[^>]*checked/);
    assert.match(out, /data-item="alignment\.eagerness#careful"><input[^>]*type="radio"/);
    assert.match(out, /<span class="choice-title">Eager<\/span>/);
    assert.match(out, /<span class="choice-desc">Opens an alignment card for any request that implies work\.<\/span>/);
    assert.match(out, /<span class="choice-title">Careful<\/span>/);
    assert.equal(count(out, /<input[^>]*type="radio"[^>]*checked/g), 1, "exactly one radio is checked");
  });

  test("default: exactly one radio is checked, the current value", () => {
    const out = html(() => rows.ChoiceRow({ field: bind(eagerness, { value: () => "careful" }), copy: eagerCopy }));
    assert.match(out, /data-item="alignment\.eagerness#careful"><input[^>]*checked/);
    assert.doesNotMatch(out, /data-item="alignment\.eagerness#eager"><input[^>]*checked/);
    assert.match(out, /<span class="choice-desc">Opens one when you want something changed\.<\/span>/);
    assert.match(out, /data-item="alignment\.eagerness#applies"/);
    assert.match(out, /Either way, nothing is built until you confirm a card\./);
  });

  test("an option's parity part can differ from its stored value (technical for default)", () => {
    const copy = {
      choices: {
        pm: { label: "Project manager" },
        simplified: { label: "Simplified" },
        default: { label: "Technical", part: "technical" },
      },
    };
    const out = html(() => rows.ChoiceRow({ field: bind(style, { value: () => "default" }), copy }));
    assert.match(out, /data-item="alignment\.style#technical"><input[^>]*type="radio"[^>]*value="default"[^>]*checked/);
    assert.doesNotMatch(out, /data-item="alignment\.style#default"/);
  });

  test("changed: the row says Changed and the new option is checked", () => {
    const out = html(() => rows.ChoiceRow({ field: bind(eagerness, { value: () => "careful", dirty: () => true }), copy: eagerCopy }));
    assert.match(out, /Changed/);
    assert.match(out, /<span class="chip row-changed">/);
    assert.match(out, /data-item="alignment\.eagerness#careful"><input[^>]*checked/);
  });

  test("problem: no option checked, the field's own sentence shown and wired", () => {
    const out = html(() => rows.ChoiceRow({ field: bind(eagerness, { value: () => undefined, problem: () => "Pick one of the options." }), copy: eagerCopy }));
    assert.doesNotMatch(out, /checked/);
    assert.match(out, /aria-invalid="true"/);
    assert.equal(count(out, /class="field-error"/g), 1);
    assert.match(out, /Pick one of the options\./);
  });

  test("disabled with why: every radio waits and the reason is written", () => {
    const out = html(() => rows.ChoiceRow({ field: bind(eagerness, { disabled: () => "Read the settings first." }), copy: eagerCopy }));
    assert.equal(count(out, /<input[^>]*type="radio"[^>]*disabled/g), 2);
    assert.match(out, /Read the settings first\./);
  });
});

describe("number row", () => {
  test("default: the box is text with numeric input, its unit beside it, hint as #applies", () => {
    const out = html(() => rows.NumberRow({ field: bind(recent, { value: () => 5, text: () => "5" }), copy: { hint: "The top of the sidebar.", unit: "sessions" } }));
    assert.match(out, /data-item="general\.recent-count"/);
    assert.match(out, /<label class="field-label" for="setting-general\.recent-count">Sessions in Recent/);
    assert.equal(attr(out, "input", "value"), "5");
    assert.equal(attr(out, "input", "type"), "text");
    assert.equal(attr(out, "input", "inputmode"), "numeric");
    assert.equal(attr(out, "input", "aria-invalid"), undefined);
    assert.match(out, /<div class="num-line">[\s\S]*<span class="field-hint">sessions<\/span>/);
    assert.match(out, /data-item="general\.recent-count#applies"/);
    assert.match(out, /The top of the sidebar\./);
  });

  test("half-typed stays as typed, red, with the rule's one sentence under the box", () => {
    const problem = "Sessions in Recent must be a whole number from 3 to 20.";
    const out = html(() => rows.NumberRow({ field: bind(recent, { text: () => "1e", value: () => undefined, problem: () => problem }) }));
    assert.equal(attr(out, "input", "value"), "1e");
    assert.equal(attr(out, "input", "aria-invalid"), "true");
    assert.equal(attr(out, "input", "aria-describedby"), "setting-general.recent-count-hint setting-general.recent-count-error");
    assert.equal(count(out, /class="field-error"/g), 1);
    assert.match(out, /<span class="field-error" id="setting-general\.recent-count-error">Sessions in Recent must be a whole number from 3 to 20\.<\/span>/);
  });

  test("changed: the typed value is drawn and the row says Changed", () => {
    const out = html(() => rows.NumberRow({ field: bind(recent, { text: () => "7", value: () => 7, dirty: () => true }) }));
    assert.equal(attr(out, "input", "value"), "7");
    assert.match(out, /Changed/);
  });

  test("disabled with why: the box waits and the reason is written", () => {
    const out = html(() => rows.NumberRow({ field: bind(recent, { disabled: () => "Saving…" }) }));
    assert.ok(hasDisabled(out, "input"));
    assert.match(out, /<span class="field-hint row-why" id="setting-general\.recent-count-why">Saving…<\/span>/);
  });
});

describe("text row", () => {
  test("default: one line, label, value, hint as #applies", () => {
    const out = html(() => rows.TextRow({ field: bind(hostName, { value: () => "atlas", text: () => "atlas" }), copy: { hint: "The name other computers see." } }));
    assert.match(out, /data-item="mesh\.host-name"/);
    assert.match(out, /<label class="field-label" for="setting-mesh\.host-name">This host's name/);
    assert.match(out, /<input[^>]*class="input\s*"/);
    assert.equal(attr(out, "input", "value"), "atlas");
    assert.match(out, /data-item="mesh\.host-name#applies"/);
    assert.match(out, /The name other computers see\./);
  });

  test("problem: blank required text is red with its own sentence", () => {
    const out = html(() => rows.TextRow({ field: bind(hostName, { value: () => undefined, text: () => "", problem: () => "This host needs a name." }) }));
    assert.equal(attr(out, "input", "aria-invalid"), "true");
    assert.equal(count(out, /class="field-error"/g), 1);
    assert.match(out, /This host needs a name\./);
  });

  test("changed and disabled-with-why: the word Changed, and a disabled box with its reason", () => {
    const changed = html(() => rows.TextRow({ field: bind(hostName, { value: () => "nebula", text: () => "nebula", dirty: () => true }) }));
    assert.match(changed, /Changed/);
    const dis = html(() => rows.TextRow({ field: bind(hostName, { disabled: () => "Can't be changed here." }) }));
    assert.ok(hasDisabled(dis, "input"));
    assert.match(dis, /Can't be changed here\./);
  });

  test("a long text setting is a text area with its count (n / most)", () => {
    const out = html(() => rows.TextRow({ field: bind(notes, { value: () => "Prefer small branches.", text: () => "Prefer small branches." }), copy: { hint: "Read before every decision." } }));
    assert.match(out, /<textarea[^>]*class="input textarea /);
    assert.equal(attr(out, "textarea", "value"), "Prefer small branches.");
    assert.match(out, /<span class="field-hint text-num" id="setting-overseer\.notes-count">22 \/ 8,000<\/span>/);
    assert.match(out, /data-item="overseer\.notes#applies"/);
  });
});

describe("fact row", () => {
  const fact = (over: Record<string, () => unknown> = {}) => ({
    decl: howMemory,
    text: over.text ?? (() => "Kept per chat, in layers."),
    loading: over.loading ?? (() => false),
    error: over.error ?? (() => null),
  });

  test("default: the declaration's label and what it says now, with its parity mark", () => {
    const out = html(() => rows.FactRow({ fact: fact(), hint: "Read only." }));
    assert.match(out, /data-item="memory\.how-it-works"/);
    assert.match(out, /<span class="field-label">How memory works<\/span>/);
    assert.match(out, /<span class="fact-value">Kept per chat, in layers\.<\/span>/);
    assert.match(out, /Read only\./);
    assert.doesNotMatch(out, /Reading…|field-error/);
  });

  test("loading says Reading…, and an error says why", () => {
    const loading = html(() => rows.FactRow({ fact: fact({ loading: () => true }) }));
    assert.match(loading, /<span class="field-hint row-loading" aria-busy="true">Reading…<\/span>/);
    assert.doesNotMatch(loading, /Kept per chat/);
    const failed = html(() => rows.FactRow({ fact: fact({ error: () => "Couldn't read the notes." }) }));
    assert.match(failed, /<span class="field-error" role="alert">Couldn't read the notes\.<\/span>/);
  });
});

describe("button row", () => {
  const action = (over: Record<string, () => unknown> = {}) => ({
    decl: checkNow,
    press: async () => ({ status: "saved", notes: [] }),
    running: over.running ?? (() => false),
    error: over.error ?? (() => null),
    disabled: over.disabled ?? (() => null),
  });

  test("default: the declared label on a button with its parity mark, and its hint", () => {
    const out = html(() => rows.ButtonRow({ action: action(), hint: "Asks Sova about updates now." }));
    assert.match(out, /<button[^>]*type="button"[^>]*class="button"[^>]*data-item="general\.check-now"[^>]*>Check Now<\/button>/);
    assert.doesNotMatch(out, /\sdisabled(?:=""|\s|>)/);
    assert.doesNotMatch(out, /aria-busy/);
    assert.match(out, /Asks Sova about updates now\./);
    assert.doesNotMatch(out, /field-error|confirm/);
  });

  test("running: the button waits and says it is busy", () => {
    const out = html(() => rows.ButtonRow({ action: action({ running: () => true }) }));
    assert.ok(hasDisabled(out, "button"));
    assert.equal(attr(out, "button", "aria-busy"), "true");
  });

  test("a failed press's words are shown on the row", () => {
    const out = html(() => rows.ButtonRow({ action: action({ error: () => ({ message: "Couldn't check for updates. Nothing changed.", partial: false }) }) }));
    assert.match(out, /<span class="field-error" role="alert">Couldn't check for updates\. Nothing changed\.<\/span>/);
  });

  test("disabled with why: the button waits and the reason is written", () => {
    const out = html(() => rows.ButtonRow({ action: action({ disabled: () => "Updates are off on this computer." }) }));
    assert.ok(hasDisabled(out, "button"));
    assert.match(out, /<span class="field-hint row-why">Updates are off on this computer\.<\/span>/);
  });
});

describe("rows draw no copy of their own", () => {
  test("a row's text follows the binding on every render (nothing kept between renders)", () => {
    const a = bind(hostName, { value: () => "atlas", text: () => "atlas" });
    const b = bind(hostName, { value: () => "nebula", text: () => "nebula" });
    assert.equal(attr(html(() => rows.TextRow({ field: a })), "input", "value"), "atlas");
    assert.equal(attr(html(() => rows.TextRow({ field: b })), "input", "value"), "nebula");
  });
});
