// The Settings kit's field rows (switch, choice, number, text, fact rows, plus the select/number-row extras and the
// reading line), rendered with Solid's SSR build and read through the shared SSR DOM-query helper: marks, roles, aria
// wiring, labels, text and control state instead of markup strings. Field bindings come from the real kit
// (bindForTest / createForm) and presses/blur drives mount the real rows in the universal-renderer shim.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { action as declareAction } from "../../shared/settings/declare";
import { SETTINGS } from "../../shared/settings/index";
import type { FormRead, FormSpec, PartSpec, RowCopy, Transport, Values, WriteAnswer } from "../../shared/settings-kit";
import { SIZE_LINES, uniichatTokens } from "./memory-help";
import { sizeLabel } from "./memory-ui";
import { createForm } from "./settings-kit/form";
import { plainCells } from "./settings-kit/cells";
import { bindForTest, ownerHolds } from "./settings-kit/testing.test.helper";
import { announcement, unannounce } from "./ui-state";
import "./settings-kit/all-declarations.test.helper";
import { domOf, renderSsrHtml as html } from "./settings-rows-dom.test.helper";
import { click, createTestDom, createUniversalCompiler, findAll, installTestDom, makeNode, typeText } from "./test-dom-shim.test.helper";

// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const rows = await importSsr(new URL("./settings-kit/rows-and-buttons.test.helper.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
const factRow = await importSsr(new URL("./settings-kit/page-rows.test.helper.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
const selectRow = await importSsr(new URL("../components/form/choice-outside.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
const choiceSelect = await importSsr(new URL("../components/form/choice-select.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
const numberRow = await importSsr(new URL("../components/form/number-row.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
const listRow = await importSsr(new URL("../components/form/list-row.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
const cc = await importSsr(new URL("../components/form/composite-choice.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
const modelRow = await importSsr(new URL("../components/form/model-row.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
const keyRecorder = await importSsr(new URL("../components/form/key-recorder.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
const partPick = await importSsr(new URL("../components/form/part-pick.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
const partSave = await importSsr(new URL("../components/form/part-save.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
const kitForm = await importSsr(new URL("../components/form/index.tsx", import.meta.url), (s: string) => import.meta.resolve(s));

const howMemory = SETTINGS["memory.how-it-works"];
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
      const failedD = domOf(() => draw(fieldFailed));
      const line = failedD.mark(`${id}#failed`, "span");
      assert.equal(failedD.attr(line, "role"), "alert");
      assert.equal(failedD.text(line), "Summary lines are off on this host.");
      assert.ok(failedD.describedBy(failedD.one("input")).includes(`setting-${id}-failed`));
      const status = failedD.role("status");
      assert.equal(status.length, 1, "the status box is there");
      assert.equal(failedD.text(status[0]!), "", "the status box is empty");
      const fieldSaved = await bindForTest(id, {}, { atOnce: saved });
      const savedD = domOf(() => draw(fieldSaved));
      const savedStatus = savedD.role("status");
      assert.equal(savedStatus.length, 1);
      assert.equal(savedD.text(savedStatus[0]!), "Saved.");
      assert.equal(savedD.byMark(`${id}#failed`).length, 0);
    });
  }
  test("a staged row draws neither the failure nor the status", async () => {
    const staged = await bindForTest("alignment.visuals", {}, { atOnce: failed });
    const d = domOf(() => rows.SwitchRow({ field: staged }));
    assert.equal(d.byMark("alignment.visuals#failed").length, 0);
    assert.equal(d.role("status").length, 0);
  });
});

describe("every field row while the screen reads", () => {
  // The page says "Not read yet." once; a row draws no line of its own (it keeps its final height), its control is
  // off, and its root is busy for screen readers only.
  const cases = [
    ["switch", "alignment.visuals", () => bindForTest("alignment.visuals", { loaded: false }), (field: any) => rows.SwitchRow({ field })],
    ["choice", "alignment.eagerness", () => bindForTest("alignment.eagerness", { loaded: false }), (field: any) => rows.ChoiceRow({ field, copy: eagerCopy })],
    ["number", "general.recent-count", () => bindForTest("general.recent-count", { loaded: false }), (field: any) => rows.NumberRow({ field })],
    ["text", "mesh.host-name", () => bindForTest("mesh.host-name", { loaded: false }), (field: any) => rows.TextRow({ field })],
  ] as const;
  for (const [kind, id, bind, draw] of cases) {
    test(`${kind}: busy, off, and no line of its own`, async () => {
      const field = await bind();
      assert.equal(field.disabled(), "Not read yet.");
      const d = domOf(() => draw(field));
      const root = d.mark(id);
      assert.equal(d.aria(root, "busy"), "true", "the row's root is busy");
      assert.ok(!d.text(d.root).includes("Not read yet"), "no line of its own");
      const controls = d.controls();
      assert.ok(controls.length > 0, "controls are drawn");
      assert.ok(controls.every((c) => d.disabled(c)), "every control is off");
      const line = `settings-${field.form.screen}-not-read`;
      assert.ok(controls.every((c) => d.describedBy(c)[0] === line), `every control names #${line} first`);
      assert.ok(controls.every((c) => !d.describedBy(c).some((x) => x.endsWith("-why"))), "no why line of its own");
    });
  }
});

describe("a value that isn't read is never drawn", () => {
  // A switch's neither-on-nor-off look is a DOM property, so the browser holds it, with every other control of whole
  // screens (server/forms-dialog-frame-browser.integration.test.ts, "a read that hasn't landed…").
  const kinds = [
    ["choice", "alignment.eagerness", (field: any) => rows.ChoiceRow({ field, copy: eagerCopy })],
    ["select", "memory.size-uniichat", (field: any) => choiceSelect.ChoiceSelectRow({ field, copy: { as: "select" } })],
  ] as const;
  /** What the control claims now: a chosen card, or the option a select shows, which is its first when none is selected. */
  const claims = (d: ReturnType<typeof domOf>): string[] => [
    ...d.byAttr("type", "radio").filter((c) => d.checked(c)).map((c) => `checked ${d.attr(c, "value") ?? ""}`),
    ...d.byTag("select").map((s) => (d.options(s).find((o) => o.selected) ?? d.options(s)[0]!).text).filter((text) => text !== ""),
  ];
  for (const [kind, id, draw] of kinds) {
    test(`${kind}: nothing while reading or after a failed read, and off; its value once read`, async () => {
      const form = createForm(
        { screen: id.split(".")[0], label: "Test", save: SETTINGS[id].save, settings: [id], read: async () => { throw new Error("no"); }, write: async () => ({ ok: true }) } as unknown as FormSpec<any>,
        async () => Response.json({}),
        plainCells,
      );
      const drawn = () => domOf(() => draw(form.field(id as never)));
      const unread = drawn();
      assert.deepEqual(claims(unread), [], "while it reads");
      await form.load();
      assert.notEqual(form.loadError(), null, "the read failed");
      const failed = drawn();
      assert.deepEqual(claims(failed), [], "after a failed read");
      for (const d of [unread, failed]) assert.ok(d.controls().every((c) => d.disabled(c)), "and off");
      const read = await bindForTest(id, { stored: SETTINGS[id].default });
      assert.equal(claims(domOf(() => draw(read))).length, 1, "once read, its value shows");
    });
  }
});

describe("switch row", () => {
  test("default: label, switch off, hint as #applies with the when placeholder, no changed word", async () => {
    const field = await bindForTest("alignment.visuals", { stored: false });
    const d = domOf(() => rows.SwitchRow({ field, copy: { hint: "Draws a picture when it helps." } }));
    const root = d.mark("alignment.visuals");
    assert.equal(root.tag, "div");
    assert.ok(d.text(root).includes("Draw when it helps"), "the declaration's label is drawn");
    const input = d.one("input");
    assert.equal(d.attr(input, "type"), "checkbox");
    assert.equal(d.attr(input, "role"), "switch");
    assert.equal(d.checked(input), false);
    assert.equal(d.disabled(input), false);
    assert.ok(!d.text(root).includes("Changed"));
    assert.equal(d.byMark("alignment.visuals#problems").length, 0);
    const applies = d.mark("alignment.visuals#applies");
    assert.ok(d.text(applies).includes("Draws a picture when it helps."));
    assert.equal(d.byAttr("data-when", "alignment.visuals").length, 1, "the hint carries the when placeholder");
    assert.deepEqual(d.describedBy(input), ["setting-alignment.visuals-hint"]);
    assert.equal(d.text(d.byId("setting-alignment.visuals-hint")!), "Draws a picture when it helps.");
  });

  test("changed: on, and the word Changed (no bar, no underline)", async () => {
    const field = await bindForTest("alignment.visuals", { stored: false, picked: true });
    const d = domOf(() => rows.SwitchRow({ field }));
    const input = d.one("input");
    assert.equal(d.checked(input), true);
    assert.ok(d.text(d.mark("alignment.visuals")).includes("Changed"));
    assert.equal(d.text(d.byId("setting-alignment.visuals-changed")!), "Changed");
    // The word describes the switch and stays out of its name (the label).
    assert.deepEqual(d.describedBy(input), ["setting-alignment.visuals-changed", "setting-alignment.visuals-hint"]);
  });

  test("problem: one sentence under the row, wired to the switch", async () => {
    const field = await bindForTest("alignment.visuals", { stored: false }, { problem: () => "This can't be changed here." });
    const d = domOf(() => rows.SwitchRow({ field }));
    const input = d.one("input");
    assert.equal(d.aria(input, "invalid"), "true");
    assert.deepEqual(d.describedBy(input), ["setting-alignment.visuals-error", "setting-alignment.visuals-hint"]);
    const problems = d.byMark("alignment.visuals#problems");
    assert.equal(problems.length, 1);
    assert.equal(d.text(problems[0]!), "This can't be changed here.");
    assert.equal(d.attr(problems[0]!, "id"), "setting-alignment.visuals-error");
  });

  test("disabled with why: the switch is disabled and the reason is written on the row", async () => {
    const field = await bindForTest("alignment.visuals", { stored: false }, { disabled: () => "Turn on Experimental first." });
    const d = domOf(() => rows.SwitchRow({ field }));
    const input = d.one("input");
    assert.equal(d.disabled(input), true);
    const why = d.byId("setting-alignment.visuals-why")!;
    assert.equal(d.text(why), "Turn on Experimental first.");
    assert.deepEqual(d.describedBy(input), ["setting-alignment.visuals-why", "setting-alignment.visuals-hint"]);
  });

  test("hidden by visibleWhen: the row draws nothing", async () => {
    const field = await bindForTest("alignment.visuals", { stored: false }, { shown: () => false });
    assert.equal(html(() => rows.SwitchRow({ field })), "");
  });

  test("item 114: form checkbox draws today's Profiles checkbox look and name (no switch track, no role=switch); the default stays a switch, and R1 still finds the row's mark and name", async () => {
    const field = await bindForTest("alignment.visuals", { stored: false });
    const out = html(() => rows.SwitchRow({ field, copy: { form: "checkbox", hint: "Draws a picture when it helps." } }));
    const d = domOf(out);
    const input = d.one("input");
    assert.equal(d.attr(input, "type"), "checkbox");
    assert.equal(d.attr(input, "role"), undefined, "no role=switch on the form checkbox");
    assert.equal(d.role("switch").length, 0);
    assert.equal(d.labelText(input), "Draw when it helps");
    assert.equal(d.attr(input, "id"), "setting-alignment.visuals");
    assert.deepEqual(d.describedBy(input), ["setting-alignment.visuals-hint"]);
    assert.equal(d.disabled(input), false);
    // Changed, problem and why work as on the switch: the Changed word describes the control, not its name.
    const picked = await bindForTest("alignment.visuals", { stored: false, picked: true });
    const changed = html(() => rows.SwitchRow({ field: picked, copy: { form: "checkbox" } }));
    const changedD = domOf(changed);
    const changedInput = changedD.one("input");
    assert.equal(changedInput.tag, "input");
    assert.equal(changedD.checked(changedInput), true);
    assert.ok(changedD.describedBy(changedInput).includes("setting-alignment.visuals-changed"));
    assert.ok(changedD.text(changedD.mark("alignment.visuals")).includes("Changed"));
    // R1 still finds the row's mark and its name is the declaration's label (the Changed chip and hidden word are hidden).
    const { elementsOf, rowNameOf, marksOf } = await import("./settings-kit/r1.test.helper");
    assert.ok(marksOf(changed).has("alignment.visuals"), "R1 finds the row's data-item mark");
    assert.equal(rowNameOf(elementsOf(changed, "alignment.visuals")[0]!, changed), "Draw when it helps");
    // Left out, the row is still a switch.
    const plain = domOf(() => rows.SwitchRow({ field, copy: { hint: "Draws a picture when it helps." } }));
    assert.equal(plain.attr(plain.one("input"), "type"), "checkbox");
    assert.equal(plain.attr(plain.one("input"), "role"), "switch");
  });
});

describe("choice row", () => {
  test("default: round-radio choice cards from the declaration's choices, words from the page, #applies", async () => {
    const field = await bindForTest("alignment.eagerness", { stored: "eager" });
    const d = domOf(() => rows.ChoiceRow({ field, copy: eagerCopy }));
    const root = d.mark("alignment.eagerness", "fieldset");
    assert.equal(d.text(d.legend(root)!), "Eagerness");
    const eager = d.mark("alignment.eagerness#eager", "label");
    const careful = d.mark("alignment.eagerness#careful", "label");
    const eagerRadio = d.one("input", eager);
    assert.equal(d.attr(eagerRadio, "type"), "radio");
    assert.equal(d.attr(eagerRadio, "value"), "eager");
    assert.equal(d.checked(eagerRadio), true);
    assert.equal(d.text(d.byId("setting-alignment.eagerness-eager-title")!), "Eager");
    assert.equal(d.text(d.byId("setting-alignment.eagerness-eager-desc")!), "Opens an alignment card for any request that implies work.");
    assert.equal(d.attr(eagerRadio, "aria-labelledby"), "setting-alignment.eagerness-eager-title");
    assert.equal(d.attr(eagerRadio, "aria-describedby"), "setting-alignment.eagerness-eager-desc");
    assert.equal(d.text(d.byId("setting-alignment.eagerness-careful-title")!), "Careful");
    assert.equal(d.checked(d.one("input", careful)), false);
    assert.equal(d.checked(d.byTag("input")[0]!) && d.byTag("input").filter((r) => d.checked(r)).length === 1, true, "exactly one radio is checked");
    assert.ok(!d.text(root).includes("Changed"));
  });

  test("default: exactly one radio is checked, the current value", async () => {
    const field = await bindForTest("alignment.eagerness", { stored: "careful" });
    const d = domOf(() => rows.ChoiceRow({ field, copy: eagerCopy }));
    assert.equal(d.checked(d.one("input", d.mark("alignment.eagerness#careful"))), true);
    assert.equal(d.checked(d.one("input", d.mark("alignment.eagerness#eager"))), false);
    assert.equal(d.text(d.byId("setting-alignment.eagerness-careful-desc")!), "Opens one when you want something changed.");
    assert.equal(d.byMark("alignment.eagerness#applies").length, 1);
    assert.ok(d.text(d.mark("alignment.eagerness")).includes("Either way, nothing is built until you confirm a card."));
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
    const d = domOf(() => rows.ChoiceRow({ field, copy }));
    const radio = d.one("input", d.mark("alignment.style#technical"));
    assert.equal(d.attr(radio, "type"), "radio");
    assert.equal(d.attr(radio, "value"), "default");
    assert.equal(d.checked(radio), true);
    assert.equal(d.byMark("alignment.style#default").length, 0);
  });

  test("changed: the row says Changed and the new option is checked", async () => {
    const field = await bindForTest("alignment.eagerness", { stored: "eager", picked: "careful" });
    const d = domOf(() => rows.ChoiceRow({ field, copy: eagerCopy }));
    const root = d.mark("alignment.eagerness", "fieldset");
    assert.ok(d.text(root).includes("Changed"));
    assert.equal(d.text(d.byId("setting-alignment.eagerness-changed")!), "Changed");
    assert.ok(d.describedBy(root).includes("setting-alignment.eagerness-changed"));
    assert.ok(d.describedBy(root).includes("setting-alignment.eagerness-hint"));
    assert.equal(d.checked(d.one("input", d.mark("alignment.eagerness#careful"))), true);
  });

  test("problem: no option checked, the field's own sentence shown and wired", async () => {
    const field = await bindForTest(
      "alignment.eagerness",
      { stored: "eager" },
      { value: () => undefined, problem: () => "Pick one of the options." },
    );
    const d = domOf(() => rows.ChoiceRow({ field, copy: eagerCopy }));
    const radios = d.byTag("input");
    assert.equal(radios.length, 2);
    assert.ok(radios.every((r) => !d.checked(r)), "no option checked");
    assert.ok(radios.every((r) => d.aria(r, "invalid") === "true"), "every radio is invalid");
    assert.ok(radios.every((r) => d.describedBy(r).includes("setting-alignment.eagerness-error")), "each radio's description names the problem line");
    const problems = d.byMark("alignment.eagerness#problems");
    assert.equal(problems.length, 1);
    assert.equal(d.text(problems[0]!), "Pick one of the options.");
    assert.equal(d.attr(problems[0]!, "id"), "setting-alignment.eagerness-error");
  });

  test("disabled with why: every radio waits, each card is marked disabled, and the reason is written", async () => {
    const field = await bindForTest("alignment.eagerness", { stored: "eager" }, { disabled: () => "Read the settings first." });
    const d = domOf(() => rows.ChoiceRow({ field, copy: eagerCopy }));
    const radios = d.byTag("input");
    assert.equal(radios.length, 2);
    assert.ok(radios.every((r) => d.disabled(r)), "every radio waits");
    for (const key of ["eager", "careful"]) {
      assert.equal(d.attr(d.mark(`alignment.eagerness#${key}`, "label"), "data-disabled"), "true", "each disabled card says so on its own element");
    }
    assert.ok(d.text(d.mark("alignment.eagerness")).includes("Read the settings first."));
    // A card that can be picked carries no disabled marking.
    const live = await bindForTest("alignment.eagerness", { stored: "eager" });
    const liveD = domOf(() => rows.ChoiceRow({ field: live, copy: eagerCopy }));
    assert.equal(liveD.byAttr("data-disabled", "true").length, 0);
  });

  test("pinned while overridden: the value in force is checked, every radio waits, and the read point's words are under #pinned", async () => {
    const from = "Set by SOVA_SYNC_LOGIN_KINDS on this host.";
    const pinned = { value: "api-keys", why: "overridden", stored: "all", from };
    const field = await bindForTest("mesh.subscriptions", { stored: "all", outside: (id) => (id === "mesh.sync-logins" || id === "mesh.on" ? true : undefined) }, { inForce: () => pinned, disabled: () => from });
    const copy = { choices: { all: { label: "All" }, "api-keys": { label: "API keys only" } } };
    const d = domOf(() => rows.ChoiceRow({ field, copy }));
    const radios = d.byTag("input");
    const picked = radios.find((r) => d.attr(r, "value") === "api-keys")!;
    assert.equal(d.checked(picked), true, "the value in force, never the stored one");
    assert.equal(d.checked(radios.find((r) => d.attr(r, "value") === "all")!), false);
    assert.ok(radios.every((r) => d.disabled(r)), "every radio waits");
    const pinnedLine = d.mark("mesh.subscriptions#pinned");
    assert.equal(d.text(pinnedLine), from);
    assert.equal(d.attr(pinnedLine, "id"), "setting-mesh.subscriptions-why");
    // Overridden by a profile (not pinned): its own value, no #pinned line.
    const own = await bindForTest("alignment.eagerness", { stored: "eager" }, { inForce: () => ({ value: "careful", why: "overridden", stored: "eager", from: "Its profile." }) });
    const ownD = domOf(() => rows.ChoiceRow({ field: own, copy: eagerCopy }));
    assert.equal(ownD.checked(ownD.byTag("input").find((r) => ownD.attr(r, "value") === "eager")!), true);
    assert.equal(ownD.byMark("mesh.subscriptions#pinned").length, 0);
    assert.equal(ownD.attr(ownD.mark("alignment.eagerness", "fieldset"), "data-item"), "alignment.eagerness");
    assert.equal(ownD.byMark("alignment.eagerness#pinned").length, 0);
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
    const d = domOf(() => rows.TextRow({ field: part as never }));
    const input = d.one("input");
    assert.equal(d.aria(input, "invalid"), "true");
    assert.ok(d.describedBy(input).includes("setting-public-links.gateway#url-error"));
    const problems = d.byMark("public-links.gateway#url#problems");
    assert.equal(problems.length, 1);
    assert.equal(d.attr(problems[0]!, "id"), "setting-public-links.gateway#url-error");
    assert.equal(d.text(problems[0]!), "Public address can be at most 10 characters.");
  });

  test("a choice part's problem: every radio is aria-invalid and described by the part's problem line", async () => {
    const { form, GW } = await gatewayForm();
    const part = form.part(GW, { key: "accept", label: "Accept links from", kind: "choice", choices: ["all", "some"] });
    const bad = { ...part, problem: () => "Pick who may send links." } as never;
    const d = domOf(() => rows.ChoiceRow({ field: bad, copy: { choices: { all: { label: "All hosts" }, some: { label: "These hosts" } } } as never }));
    const radios = d.byTag("input");
    assert.equal(radios.length, 2);
    assert.ok(radios.every((r) => d.aria(r, "invalid") === "true"));
    assert.ok(radios.every((r) => d.describedBy(r).includes("setting-public-links.gateway#accept-error")));
    const problems = d.byMark("public-links.gateway#accept#problems");
    assert.equal(problems.length, 1);
    assert.equal(d.attr(problems[0]!, "id"), "setting-public-links.gateway#accept-error");
    assert.equal(d.text(problems[0]!), "Pick who may send links.");
  });

  test("Outreach bug: a changed part row's label is the label alone; Changed stays separate visible text and R1 names the part row by its label", async () => {
    const { form, GW } = await gatewayForm();
    const part = form.part(GW, { key: "url", label: "Public address", kind: "text" }) as unknown as { input(raw: string): void };
    part.input("https://example.com");
    const out = html(() => rows.TextRow({ field: part as never }));
    const d = domOf(out);
    const input = d.one("input");
    const label = d.labelFor(input)!;
    assert.equal(d.attr(label, "for"), d.attr(input, "id"), "the label's for names the box's rendered id");
    assert.equal(d.text(label), "Public address", "the label is the label alone");
    assert.equal(d.labelText(input), "Public address", "the box's accessible name is the label alone");
    const changed = d.byId("setting-public-links.gateway#url-changed")!;
    assert.equal(d.text(changed), "Changed", "Changed stays drawn as separate text");
    assert.ok(d.describedBy(input).includes("setting-public-links.gateway#url-changed"));
    const inside = (root: unknown, node: unknown): boolean => root === node || ((root as { children?: unknown[] }).children ?? []).some((c) => inside(c, node));
    assert.equal(inside(label, changed), false, "Changed stays outside the label");
    assert.equal(label.children.every((c) => c.tag === "#text"), true, "the label carries its words alone");
    const { rowNameOf } = await import("./settings-kit/r1.test.helper");
    assert.equal(rowNameOf(out, out), "Public address", "R1 names the part row by its label alone");
    // R1 pins it: if Changed leaked into the label's words, R1's name check is red. The negative fixture mutates the
    // render through the resolved label text only (no markup or class pattern).
    const labelWords = d.text(label);
    const leaked = out.replace(labelWords, `${labelWords} Changed Changed`);
    assert.notEqual(leaked, out, "the negative fixture changes the render");
    assert.equal(rowNameOf(leaked, leaked), "Public address Changed Changed", "R1 names the leak when Changed sits inside the label");
  });
});

describe("number row", () => {
  test("default: the box is text with numeric input, its unit beside it, hint as #applies", async () => {
    const field = await bindForTest("general.recent-count", { stored: 5 });
    const d = domOf(() => rows.NumberRow({ field, copy: { hint: "The top of the sidebar.", unit: "sessions" } }));
    const root = d.mark("general.recent-count");
    assert.equal(root.tag, "div");
    const input = d.one("input");
    assert.equal(d.labelText(input), "Sessions in Recent");
    assert.equal(d.attr(input, "value"), "5");
    assert.equal(d.attr(input, "type"), "text");
    assert.equal(d.attr(input, "inputmode"), "numeric");
    assert.equal(d.aria(input, "invalid"), undefined);
    assert.ok(d.text(root).includes("sessions"), "the unit sits beside the box");
    assert.ok(d.text(d.mark("general.recent-count#applies")).includes("The top of the sidebar."));
    assert.ok(!d.text(root).includes("Changed"));
  });

  test("half-typed stays as typed, red, with the rule's one sentence under the box", async () => {
    const field = await bindForTest("general.recent-count", { stored: 5, typed: "1e" });
    assert.equal(field.text(), "1e");
    assert.equal(field.value(), undefined);
    assert.equal(field.problem(), "Sessions in Recent must be a whole number from 3 to 20.");
    const d = domOf(() => rows.NumberRow({ field }));
    const input = d.one("input");
    assert.equal(d.attr(input, "value"), "1e");
    assert.equal(d.aria(input, "invalid"), "true");
    // Typed differs from the saved: it changed, so its Changed word describes the box too.
    assert.deepEqual(d.describedBy(input), ["setting-general.recent-count-changed", "setting-general.recent-count-hint", "setting-general.recent-count-error"]);
    const problems = d.byMark("general.recent-count#problems");
    assert.equal(problems.length, 1);
    assert.equal(d.attr(problems[0]!, "id"), "setting-general.recent-count-error");
    assert.equal(d.text(problems[0]!), "Sessions in Recent must be a whole number from 3 to 20.");
  });

  test("changed: the typed value is drawn and the row says Changed", async () => {
    const field = await bindForTest("general.recent-count", { stored: 5, typed: "7" });
    assert.equal(field.dirty(), true);
    const d = domOf(() => rows.NumberRow({ field }));
    assert.equal(d.attr(d.one("input"), "value"), "7");
    assert.ok(d.text(d.mark("general.recent-count")).includes("Changed"));
  });

  test("disabled with why: the box waits and the reason is written", async () => {
    const field = await bindForTest("general.recent-count", { stored: 5 }, { disabled: () => "Saving…" });
    const d = domOf(() => rows.NumberRow({ field }));
    assert.equal(d.disabled(d.one("input")), true);
    assert.equal(d.text(d.byId("setting-general.recent-count-why")!), "Saving…");
  });
});

describe("text row", () => {
  test("default: one line, label, value, hint as #applies", async () => {
    const field = await bindForTest("mesh.host-name", { stored: "atlas" });
    const d = domOf(() => rows.TextRow({ field, copy: { hint: "The name other computers see." } }));
    const root = d.mark("mesh.host-name");
    assert.equal(root.tag, "div");
    const input = d.one("input");
    assert.equal(d.labelText(input), "This host's name");
    assert.equal(d.attr(input, "value"), "atlas");
    assert.ok(d.text(d.mark("mesh.host-name#applies")).includes("The name other computers see."));
    assert.ok(!d.text(root).includes("Changed"));
  });

  test("problem: blank required text is red with its own sentence", async () => {
    const field = await bindForTest("mesh.host-name", { stored: "atlas", typed: "" });
    assert.equal(field.problem(), "This host needs a name.");
    const d = domOf(() => rows.TextRow({ field }));
    const input = d.one("input");
    assert.equal(d.aria(input, "invalid"), "true");
    const problems = d.byMark("mesh.host-name#problems");
    assert.equal(problems.length, 1);
    assert.equal(d.attr(problems[0]!, "id"), "setting-mesh.host-name-error");
    assert.equal(d.text(problems[0]!), "This host needs a name.");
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
      const d = domOf(() => rows.TextRow({ field }));
      const row = d.mark("decisions.jev-key", "div");
      const input = d.one("input", row);
      assert.equal(d.aria(input, "invalid"), "true");
      assert.ok(d.describedBy(input).includes("setting-decisions.jev-key-error"));
      const problems = d.byMark("decisions.jev-key#problems", undefined, row);
      assert.equal(problems.length, 1, "one sentence under the box, inside the key's row");
      assert.equal(d.attr(problems[0]!, "id"), "setting-decisions.jev-key-error");
      assert.equal(d.text(problems[0]!), sentence);
    }
    // A key the rule takes carries no problem and no invalid mark; the box never echoes a stored key.
    const good = await bindForTest("decisions.jev-key", { typed: JEV_KEY });
    assert.equal(good.problem(), null);
    const d = domOf(() => rows.TextRow({ field: good }));
    assert.equal(d.byMark("decisions.jev-key#problems").length, 0);
    const input = d.one("input");
    assert.equal(d.aria(input, "invalid"), undefined);
    assert.equal(d.attr(input, "value"), JEV_KEY, "what was typed shows in the password box (hidden)");
  });

  test("a box nobody typed in isn't red, though its rule needs a value once typed (a setting that holds none)", async () => {
    const field = await bindForTest("mesh.host-name", { stored: null });
    const one = await bindForTest("mesh.host-name", { typed: "v" });
    assert.equal(field.problem(), null);
    const d = domOf(() => rows.TextRow({ field }));
    const input = d.one("input");
    assert.equal(d.attr(input, "value"), "");
    assert.equal(d.aria(input, "invalid"), undefined);
    assert.equal(d.byMark("mesh.host-name#problems").length, 0);
    assert.ok(!d.text(d.root).includes("needs a name"));
    assert.ok(!d.text(d.root).includes("/ 80"), "an empty box has nothing to count");
    const typed = domOf(() => rows.TextRow({ field: one }));
    assert.ok(typed.text(typed.mark("mesh.host-name")).includes("1 / 80"), "the count is there from the first character");
  });

  test("a secret's box hides what was typed, never spellchecked or filled in; any other box is plain text", async () => {
    const key = await bindForTest("decisions.jev-key", { typed: JEV_KEY });
    const d = domOf(() => rows.TextRow({ field: key }));
    const input = d.one("input");
    assert.equal(d.attr(input, "type"), "password");
    assert.equal(d.attr(input, "autocomplete"), "off");
    assert.equal(d.attr(input, "spellcheck"), "false");
    const host = await bindForTest("mesh.host-name", { stored: "atlas" });
    const plainD = domOf(() => rows.TextRow({ field: host }));
    const plainInput = plainD.one("input");
    assert.notEqual(plainD.attr(plainInput, "type"), "password");
    assert.equal(plainD.attr(plainInput, "spellcheck"), undefined);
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
    assert.ok(!out.includes(LEAK), "the whole render never carries the secret");
    const d = domOf(out);
    const input = d.one("input");
    assert.equal(d.attr(input, "value"), "");
    assert.equal(d.attr(input, "placeholder"), "Paste a key", "its placeholder is the page's, never the key it follows");
    // A key its owner holds is never read back, so never drawn.
    const stored = await bindForTest("decisions.jev-key", { stored: LEAK });
    assert.ok(!html(() => rows.TextRow({ field: stored })).includes(LEAK));
    // A value picked into the draft (never typed) isn't drawn either.
    const picked = await bindForTest("decisions.jev-key", { picked: LEAK });
    assert.ok(!html(() => rows.TextRow({ field: picked })).includes(LEAK));
    // What was typed is drawn, so the box shows the keys pressed (hidden by the password box).
    const typed = await bindForTest("decisions.jev-key", { typed: JEV_KEY });
    const typedD = domOf(() => rows.TextRow({ field: typed }));
    assert.equal(typedD.attr(typedD.one("input"), "value"), JEV_KEY);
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
    assert.ok(!html(() => rows.TextRow({ field: part as never })).includes(LEAK), "never its value in force");
    part.input("typed_1");
    const d = domOf(() => rows.TextRow({ field: part as never }));
    assert.equal(d.attr(d.one("input"), "value"), "typed_1", "what was typed is drawn");
  });

  test("a setting with nothing of its own here shows the wider value it follows as its placeholder; else the page's", async () => {
    const inherited = () => ({ value: "atlas-host", why: "inherited", stored: undefined, from: "this host's id" });
    const follows = await bindForTest("mesh.host-name", { stored: null }, { inForce: inherited });
    const followsD = domOf(() => rows.TextRow({ field: follows, copy: { placeholder: "A name" } }));
    assert.equal(followsD.attr(followsD.one("input"), "placeholder"), "atlas-host");
    const own = await bindForTest("mesh.host-name", { stored: null }, { inForce: () => ({ value: null, why: "default", stored: undefined }) });
    const ownD = domOf(() => rows.TextRow({ field: own, copy: { placeholder: "A name" } }));
    assert.equal(ownD.attr(ownD.one("input"), "placeholder"), "A name");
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
    const changedD = domOf(() => rows.TextRow({ field: changed }));
    assert.ok(changedD.text(changedD.mark("mesh.host-name")).includes("Changed"));
    const dis = await bindForTest("mesh.host-name", { stored: "atlas" }, { disabled: () => "Can't be changed here." });
    const d = domOf(() => rows.TextRow({ field: dis }));
    assert.equal(d.disabled(d.one("input")), true);
    assert.ok(d.text(d.mark("mesh.host-name")).includes("Can't be changed here."));
  });

  test("a long text setting is a text area with its count (n / most)", async () => {
    const field = await bindForTest("overseer.notes", { stored: "Prefer small branches." });
    const d = domOf(() => rows.TextRow({ field, copy: { hint: "Read before every decision." } }));
    const area = d.one("textarea");
    assert.equal(d.attr(area, "value"), "Prefer small branches.");
    assert.equal(d.text(d.byId("setting-overseer.notes-count")!), "22 / 8,000");
    assert.equal(d.byMark("overseer.notes#applies").length, 1);
  });

  test("item 75: copy.hideLabel draws the label visually hidden, keeps the row's mark and the box's name; left out, the label shows", async () => {
    const field = await bindForTest("overseer.notes", { stored: "Prefer small branches." });
    const shownD = domOf(() => rows.TextRow({ field, copy: { hint: "Read before every decision." } }));
    assert.equal(shownD.labelText(shownD.one("textarea")), "Standing notes");
    const shownLabel = shownD.labelFor(shownD.one("textarea"))!;
    assert.equal(shownD.classes(shownLabel).includes("visually-hidden"), false, "left out, the label shows");
    const hiddenD = domOf(() => rows.TextRow({ field, copy: { hint: "Read before every decision.", hideLabel: true } }));
    const area = hiddenD.one("textarea");
    assert.equal(hiddenD.labelText(area), "Standing notes", "the label is read aloud, tied to the box");
    const hiddenLabel = hiddenD.labelFor(area)!;
    assert.equal(hiddenD.classes(hiddenLabel).includes("visually-hidden"), true, "the label is visually hidden (no visible label is drawn)");
    assert.equal(hiddenD.mark("overseer.notes").tag, "div", "the row keeps its mark");
    assert.equal(hiddenD.attr(area, "id"), "setting-overseer.notes", "the label names the box");
    const short = await bindForTest("mesh.host-name", { stored: "atlas" });
    const shortD = domOf(() => rows.TextRow({ field: short, copy: { hideLabel: true } }));
    const shortInput = shortD.one("input");
    assert.equal(shortD.labelText(shortInput), "This host's name");
    assert.equal(shortD.classes(shortD.labelFor(shortInput)!).includes("visually-hidden"), true);
  });
});

describe("fact row", () => {
  const fact = (over: Record<string, () => unknown> = {}) => ({
    decl: howMemory,
    text: over.text ?? (() => "Kept per chat, in layers."),
    loading: over.loading ?? (() => false),
    error: over.error ?? (() => null),
  });
  // The value slot is structural: the fact row draws its words (label, optional hint), then its control cell holding
  // the one value slot, in every state; the height check compares the row frame around that slot.
  const valueSlot = (d: ReturnType<typeof domOf>) => {
    const row = d.mark("memory.how-it-works");
    const elements = row.children.filter((c) => c.tag !== "#text");
    const slot = elements[elements.length - 1]!.children.filter((c) => c.tag !== "#text")[0]!;
    assert.equal(slot.tag, "span", "the value slot is a span");
    return slot;
  };

  test("default: the declaration's label and what it says now, with its parity mark", async () => {
    const d = domOf(() => factRow.FactRow({ fact: fact(), hint: "Read only." }));
    const root = d.mark("memory.how-it-works");
    assert.equal(d.text(root).includes("How memory works"), true);
    assert.equal(d.text(valueSlot(d)), "Kept per chat, in layers.");
    assert.ok(d.text(root).includes("Read only."));
    assert.ok(!d.text(root).includes("Reading…"));
    assert.equal(d.role("alert").length, 0);
  });

  test("loading says Reading…, and an error says why", async () => {
    const loading = domOf(() => factRow.FactRow({ fact: fact({ loading: () => true, text: () => null }) }));
    assert.equal(loading.text(valueSlot(loading)), "Reading…");
    assert.ok(!loading.text(loading.root).includes("Kept per chat"));
    const failed = domOf(() => factRow.FactRow({ fact: fact({ error: () => "Couldn't read the notes.", text: () => null }) }));
    const alert = failed.role("alert");
    assert.equal(alert.length, 1);
    assert.equal(failed.text(alert[0]!), "Couldn't read the notes.");
    assert.ok(failed.text(valueSlot(failed)).includes("Couldn't read the notes."));
  });

  // A fact in a page (ReadingScope stands in for PageView), the page's form reading or not.
  const inPage = (reading: boolean, f: ReturnType<typeof fact>) =>
    domOf(() =>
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

  test("the row keeps its height: one value slot, never empty, in every state, and nothing else changes", async () => {
    const frames = new Set<string>();
    for (const [state, d] of Object.entries(states)) {
      const slot = valueSlot(d);
      assert.ok(d.raw(slot).length > 0, `${state}: the value slot is not empty`);
      const rootEl = d.root.children.find((c) => c.tag !== "#text")!;
      frames.add(d.outline(rootEl, { blank: [slot], dropAttrs: ["aria-busy"] }));
    }
    assert.equal(frames.size, 1, `the row's frame differs between states:\n${[...frames].join("\n")}`);
  });

  test("busy only while the fact's own read runs", async () => {
    for (const [state, d] of Object.entries(states)) {
      const busy = state === "page and fact reading" || state === "fact reading";
      assert.equal(d.byAttr("aria-busy", "true").length, busy ? 1 : 0, `${state}: busy ${busy ? "once, on the row" : "nowhere"}`);
      if (busy) {
        const rootEl = d.root.children.find((c) => c.tag !== "#text")!;
        assert.equal(d.attr(rootEl, "aria-busy"), "true", `${state}: the row root is busy`);
      }
    }
  });

  test("while the page's form reads but the fact has already read, the fact isn't busy and says its value", async () => {
    const d = inPage(true, fact());
    assert.equal(d.byAttr("aria-busy", "true").length, 0);
    assert.equal(d.text(valueSlot(d)), "Kept per chat, in layers.");
  });

  test("while the page's form also reads and the fact has nothing yet, only the page's line speaks; then its own Reading…", async () => {
    const both = states["page and fact reading"];
    assert.ok(!both.text(both.root).includes("Reading…") && !both.text(both.root).includes("Not read yet"));
    assert.equal(both.raw(valueSlot(both)), "\u00a0");
    assert.equal(states["fact reading"].text(valueSlot(states["fact reading"])), "Reading…");
    // A fact that has its value says it, whatever the page does.
    const withValue = inPage(true, fact());
    assert.equal(withValue.text(valueSlot(withValue)), "Kept per chat, in layers.");
  });
});

describe("item 11: hints by state and unavailable", () => {
  test("a switch row draws the hint for its draft value under <id>#on / #off, in place of its hint; a state with no words keeps the hint", async () => {
    const sw = await bindForTest("alignment.visuals", { stored: false });
    const copy = { hint: "Plain hint.", byState: { on: "On words.", off: "Off words." } };
    const off = domOf(() => rows.SwitchRow({ field: sw, copy }));
    assert.equal(off.text(off.mark("alignment.visuals#off")), "Off words.");
    assert.ok(!off.text(off.mark("alignment.visuals")).includes("Plain hint."), "the byState words stand in place of the hint");
    assert.equal(off.byMark("alignment.visuals#applies").length, 0);
    sw.pick(true);
    const on = domOf(() => rows.SwitchRow({ field: sw, copy }));
    assert.equal(on.text(on.mark("alignment.visuals#on")), "On words.");
    assert.ok(!on.text(on.mark("alignment.visuals")).includes("Off words."));
    const partial = domOf(() => rows.SwitchRow({ field: sw, copy: { hint: "Plain hint.", byState: { off: "Off words." } } }));
    assert.equal(partial.byMark("alignment.visuals#applies").length, 1);
    assert.ok(partial.text(partial.mark("alignment.visuals")).includes("Plain hint."), "no words for this state: the row's hint still shows");
  });

  test("a choice row draws byState by the draft value's key (or its option's part), in place of its hint", async () => {
    const field = await bindForTest("mesh.subscriptions", { stored: "all", outside: (id) => (id === "mesh.sync-logins" || id === "mesh.on" ? true : undefined) });
    const copy = {
      hint: "Plain hint.",
      choices: { all: { label: "On", part: "on" }, "api-keys": { label: "Off", part: "off" } },
      byState: { on: "On words.", off: "Off words." },
    };
    const stateWords = (d: ReturnType<typeof domOf>, mark: string, words: string) => {
      const nodes = d.byMark(mark).filter((n) => d.text(n) === words);
      assert.equal(nodes.length, 1, `the state words ${JSON.stringify(words)} are drawn once under ${mark}`);
      return nodes[0]!;
    };
    const on = domOf(() => rows.ChoiceRow({ field, copy }));
    assert.equal(stateWords(on, "mesh.subscriptions#on", "On words.").tag, "span");
    assert.ok(!on.text(on.mark("mesh.subscriptions")).includes("Plain hint."));
    assert.equal(on.byMark("mesh.subscriptions#applies").length, 0);
    field.pick("api-keys");
    const off = domOf(() => rows.ChoiceRow({ field, copy }));
    assert.equal(stateWords(off, "mesh.subscriptions#off", "Off words.").tag, "span");
    assert.ok(!off.text(off.mark("mesh.subscriptions")).includes("On words."));
    const plain = await bindForTest("alignment.eagerness", { stored: "eager" });
    const eager = domOf(() => rows.ChoiceRow({ field: plain, copy: { ...eagerCopy, byState: { careful: "Careful chosen." } } }));
    assert.equal(eager.byMark("alignment.eagerness#applies").length, 1);
    assert.ok(eager.text(eager.mark("alignment.eagerness")).includes(eagerCopy.hint), "no words for the current key: the hint shows");
    plain.pick("careful");
    const careful = domOf(() => rows.ChoiceRow({ field: plain, copy: { ...eagerCopy, byState: { careful: "Careful chosen." } } }));
    assert.equal(stateWords(careful, "alignment.eagerness#careful", "Careful chosen.").tag, "span");
  });

  test("a row unavailable on this computer says why in its why line marked <id>#unavailable", async () => {
    const field = await bindForTest("general.agent-cpu", { stored: 2, available: () => false });
    const d = domOf(() => rows.NumberRow({ field }));
    assert.equal(field.disabled(), "This computer can't limit the agents' CPU.");
    const line = d.mark("general.agent-cpu#unavailable");
    assert.ok(d.text(line).includes("This computer can"), d.text(line));
    const ok = await bindForTest("general.agent-cpu", { stored: 2, available: () => true });
    const okD = domOf(() => rows.NumberRow({ field: ok }));
    assert.equal(okD.byMark("general.agent-cpu#unavailable").length, 0);
  });
});

describe("row tooltips (item 95)", () => {
  test("a switch, choice, number and text row draw copy.title as the title attribute of their marked element", async () => {
    const sw = await bindForTest("alignment.visuals", { stored: false });
    assert.equal(domOf(() => rows.SwitchRow({ field: sw, copy: { title: "Draws a picture when it helps." } })).attr(domOf(() => rows.SwitchRow({ field: sw, copy: { title: "Draws a picture when it helps." } })).mark("alignment.visuals"), "title"), "Draws a picture when it helps.");
    const ch = await bindForTest("alignment.eagerness", { stored: "eager" });
    const chD = domOf(() => rows.ChoiceRow({ field: ch, copy: { ...eagerCopy, title: "When work begins." } }));
    assert.equal(chD.attr(chD.mark("alignment.eagerness"), "title"), "When work begins.");
    const num = await bindForTest("general.recent-count", { stored: 10 });
    const numD = domOf(() => rows.NumberRow({ field: num, copy: { title: "How many sessions Recent shows." } }));
    assert.equal(numD.attr(numD.mark("general.recent-count"), "title"), "How many sessions Recent shows.");
    const txt = await bindForTest("mesh.host-name", { stored: "atlas" });
    const txtD = domOf(() => rows.TextRow({ field: txt, copy: { title: "The name peers see." } }));
    assert.equal(txtD.attr(txtD.mark("mesh.host-name"), "title"), "The name peers see.");
    // Left out: no title attribute at all.
    const plainSw = domOf(() => rows.SwitchRow({ field: sw }));
    assert.equal(plainSw.attr(plainSw.mark("alignment.visuals"), "title"), undefined);
    const plainTxt = domOf(() => rows.TextRow({ field: txt, copy: {} }));
    assert.equal(plainTxt.attr(plainTxt.mark("mesh.host-name"), "title"), undefined);
  });
});

describe("rows draw no copy of their own", () => {
  test("a row's text follows the binding on every render (nothing kept between renders)", async () => {
    const a = await bindForTest("mesh.host-name", { stored: "atlas" });
    const b = await bindForTest("mesh.host-name", { stored: "nebula" });
    const aD = domOf(() => rows.TextRow({ field: a }));
    const bD = domOf(() => rows.TextRow({ field: b }));
    assert.equal(aD.attr(aD.one("input"), "value"), "atlas");
    assert.equal(bD.attr(bD.one("input"), "value"), "nebula");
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
    const out = domOf(() => rows.SwitchRow({ field } as never));
    const input = out.one("input");
    assert.equal(out.ariaDisabled(input), true);
    assert.equal(out.disabled(input), false, "no native disabled while its own write runs, so focus stays on the switch");
    assert.equal(rows.controlOff(field as never).ignore, true, "a change while its own write runs is ignored");
    release();
    await save;
    const after = domOf(() => rows.SwitchRow({ field } as never));
    const afterInput = after.one("input");
    assert.equal(after.ariaDisabled(afterInput), false);
    assert.equal(after.disabled(afterInput), false, "on again once the save landed");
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
      const d = domOf(() => c.draw(field));
      const tag = d.controls()[0]!;
      assert.equal(d.ariaDisabled(tag), true, `${c.label}: aria-disabled while its own write runs`);
      assert.equal(d.readOnly(tag), true, `${c.label}: readOnly while held (blocks typing)`);
      assert.equal(d.disabled(tag), false, `${c.label}: no native disabled`);
      release();
      await save;
      const after = domOf(() => c.draw(field));
      const afterTag = after.controls()[0]!;
      assert.equal(after.ariaDisabled(afterTag), false, `${c.label}: editable again once settled`);
      assert.equal(after.readOnly(afterTag), false, `${c.label}: not readOnly once settled`);
    }
    // Part input: a TextRow over a part of a composite while the form saves.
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
    const partD = domOf(() => rows.TextRow({ field: part as never }));
    const partTag = partD.one("input");
    assert.equal(partD.readOnly(partTag), true, "part input readOnly while held");
    assert.equal(partD.ariaDisabled(partTag), true);
    assert.equal(partD.disabled(partTag), false);
    release();
    await psave;
    // The onInput guard restores the DOM value while held, and applies nothing.
    let applied = 0;
    const el = { value: "57" };
    assert.equal(kitForm.boxInput(el, true, "5", () => applied++), false, "held: not applied");
    assert.equal(el.value, "5", "held: the DOM value is put back to what the box showed");
    assert.equal(applied, 0, "held: nothing reaches the field");
    const el2 = { value: "12" };
    assert.equal(kitForm.boxInput(el2, false, "5", () => applied++), true, "not held: applied");
    assert.equal(applied, 1);
    // The confirm gate box is readOnly while the action runs.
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
    const gateD = domOf(() => rows.ButtonRow({ action: runningGate as never }));
    const gateInput = gateD.one("input", gateD.mark("general.probe-gate-133#input"));
    assert.equal(gateD.readOnly(gateInput), true, "the gate box is readOnly while the action runs");
    assert.equal(gateD.ariaDisabled(gateInput), true, "the gate box is aria-disabled while the action runs");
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
      const d = domOf(() => r.draw(field));
      const controls = d.controls();
      assert.ok(controls.length > 0, `${r.id}: a control is drawn`);
      for (const c of controls) {
        assert.equal(d.ariaDisabled(c), true, `${r.id}: <${c.tag}> is aria-disabled while its own form saves`);
        assert.equal(d.disabled(c), false, `${r.id}: <${c.tag}> keeps no native disabled (focus stays)`);
      }
      release();
      await save;
      const after = domOf(() => r.draw(field));
      assert.ok(after.controls().every((c) => !after.ariaDisabled(c)), `${r.id}: on again once the save landed`);
      assert.ok(after.controls().every((c) => !after.disabled(c)), `${r.id}: no native disabled once landed`);
    }
  });

  test("a declared reason keeps the native disabled attribute (not aria-disabled)", async () => {
    const field = await bindForTest("alignment.visuals", { stored: false }, { disabled: () => "Turn on Experimental first." });
    const out = domOf(() => rows.SwitchRow({ field } as never));
    const input = out.one("input");
    assert.equal(out.disabled(input), true);
    assert.equal(out.ariaDisabled(input), false);
    assert.equal(rows.controlOff(field as never).disabled, true);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Select row (item 24): ChoiceOutsideRow over Memory's size setting.
// ---------------------------------------------------------------------------------------------------------------

const ID = "memory.size-uniichat";
const SIZES = [16, 32, 64, 128, 256];
/** Memory's today's sentence, in a plain-data template filled from the screen's values (MEM-015). */
const OUTSIDE_HINT = "How much summary the model reads each message. Bigger keeps more of the chat in fine detail but costs more each message ({range} is about {tokens} tokens); smaller merges older lines sooner and leans on the model opening them.";
const VALUES = { [ID]: (value: unknown) => ({ range: sizeLabel("uniichat", Number(value)), tokens: uniichatTokens(Number(value)) }) };

/** Memory's declared-size copy: each choice carries today's full hint as plain data (MEM-015), plus the outside templates. */
function memoryCopy(): RowCopy<number> {
  return {
    as: "select",
    hint: "How much summary the model reads each message.",
    choices: Object.fromEntries(
      SIZES.map((n) => [String(n), { label: `${sizeLabel("uniichat", n)}${n === 128 ? " (default)" : ""}`, hint: SIZE_LINES.uniichat(n) }]),
    ) as never,
    outside: "{range}",
    outsideHint: OUTSIDE_HINT,
  };
}

const okTransport: Transport = async () => Response.json({});
async function formWith(stored: number) {
  const spec: FormSpec<any> = {
    screen: "memory",
    label: "Memory",
    save: "staged",
    settings: [ID],
    read: async () => ({ values: { [ID]: stored } }),
    write: async () => ({ ok: true, read: { values: { [ID]: stored } } }),
  };
  const form = createForm(spec as never, okTransport, plainCells);
  await form.load();
  return form;
}
const optionList = (d: ReturnType<typeof domOf>) => d.options(d.one("select"));
const marksOfSelect = (d: ReturnType<typeof domOf>) => optionList(d).map((o) => o.mark);
const hintOfSelect = (d: ReturnType<typeof domOf>): string => {
  const hint = d.byId(`setting-${ID}-hint`);
  return hint ? d.text(hint) : "";
};

test("item 24: a choice row drawn as a select lists its choices as <option>s marked <id>#<key> and draws the chosen option's hint under the box", async () => {
  const form = await formWith(128);
  const field = form.field(ID) as never;
  const d = domOf(() => selectRow.ChoiceOutsideRow({ field, copy: memoryCopy(), values: VALUES[ID] }));
  const root = d.mark(ID, "div");
  assert.equal(d.attr(root, "data-item"), ID);
  assert.equal(d.byAttr("type", "radio").length, 0, "a select row draws no radio cards");
  const options = optionList(d);
  assert.deepEqual(
    options.map((o) => [o.mark, o.text, o.selected]),
    SIZES.map((n) => [`${ID}#${n}`, `${sizeLabel("uniichat", n)}${n === 128 ? " (default)" : ""}`, n === 128]),
    "every declared choice is an <option> marked <id>#<key>, labelled by its OptionCopy.label, the draft one selected",
  );
  assert.equal(hintOfSelect(d), SIZE_LINES.uniichat(128), "the chosen option's plain-data hint is drawn under the box");
  // Picking another choice changes the chosen option and the hint that follows it.
  (form.field(ID) as { pick(v: unknown): void }).pick(64);
  const after = domOf(() => selectRow.ChoiceOutsideRow({ field, copy: memoryCopy(), values: VALUES[ID] }));
  assert.deepEqual(optionList(after).filter((o) => o.selected).map((o) => o.mark), [`${ID}#64`]);
  assert.equal(hintOfSelect(after), SIZE_LINES.uniichat(64), "the hint follows the picked value");
  // A chosen option with no hint falls back to the row's static hint.
  const bare = { as: "select" as const, hint: "Static line.", choices: { "16": { label: "Small" }, "32": { label: "Big" } } };
  const plain = await formWith(32);
  const fallback = domOf(() => selectRow.ChoiceOutsideRow({ field: plain.field(ID) as never, copy: { ...bare, choices: { 16: { label: "Small" }, 32: { label: "Big" } } } as never }));
  assert.equal(fallback.text(fallback.byId(`setting-${ID}-hint`)!), "Static line.");
});

test("item 24 (MEM-015): each declared size's hint, and the outside size's label and hint (96 and 90), equal today's sizeLabel and SIZE_LINES.uniichat exactly", async () => {
  for (const n of SIZES) {
    const form = await formWith(n);
    const copy = memoryCopy();
    assert.equal((copy.choices as Record<string, { hint?: string }>)[String(n)]!.hint, SIZE_LINES.uniichat(n), `${n}: declared choice hint equals today's SIZE_LINES.uniichat`);
    const d = domOf(() => selectRow.ChoiceOutsideRow({ field: form.field(ID) as never, copy, values: VALUES[ID] }));
    assert.equal(hintOfSelect(d), SIZE_LINES.uniichat(n), `${n}: drawn hint equals today's sentence`);
  }
  for (const n of [96, 90]) {
    const form = await formWith(n);
    const d = domOf(() => selectRow.ChoiceOutsideRow({ field: form.field(ID) as never, copy: memoryCopy(), values: VALUES[ID] }));
    const options = optionList(d);
    const outside = options.find((o) => o.mark === `${ID}#outside`);
    assert.ok(outside, `${n}: an outside stored size is listed as its own option`);
    assert.equal(outside!.text, sizeLabel("uniichat", n), `${n}: its label is today's sizeLabel (range)`);
    assert.equal(outside!.selected, true, `${n}: the outside stored size stays selected`);
    assert.equal(options.filter((o) => o.selected).length, 1, `${n}: only the outside option is selected (no declared size is)`);
    assert.equal(hintOfSelect(d), SIZE_LINES.uniichat(n), `${n}: its hint equals today's SIZE_LINES.uniichat sentence exactly`);
  }
});

test("item 24: pick() accepts the value already stored when it lies outside the choices (re-picking the outside option), and refuses any other outside value", async () => {
  const form = await formWith(96);
  const field = form.field(ID) as never as { pick(v: unknown): void; value(): unknown };
  assert.doesNotThrow(() => field.pick(96), "re-picking the stored outside value is accepted");
  assert.equal(field.value(), 96);
  assert.throws(() => field.pick(97), /memory\.size-uniichat has no choice 97/);
  field.pick(32);
  assert.equal(field.value(), 32, "picking a declared choice still works");
});

test("item 24: a missing template value throws naming the setting and placeholder; an outside value with no copy.outside throws naming the copy", async () => {
  const form = await formWith(96);
  const field = form.field(ID) as never;
  const copy = { ...memoryCopy(), outsideHint: "About {range} in {tokens} tokens ({missing})." };
  assert.throws(
    () => html(() => selectRow.ChoiceOutsideRow({ field, copy, values: VALUES[ID] })),
    /settings kit: memory\.size-uniichat's outside hint needs a value for \{missing\}: pass values/,
  );
  const noOutside = { as: "select" as const, choices: memoryCopy().choices } as RowCopy<number>;
  assert.throws(() => html(() => selectRow.ChoiceOutsideRow({ field, copy: noOutside })), /memory\.size-uniichat has a stored value outside its choices: give copy\.outside/);
  // No outsideHint template: the row's static hint is drawn for the outside value.
  const noHint = { ...memoryCopy(), outsideHint: undefined, hint: "Static line." } as RowCopy<number>;
  const d = domOf(() => selectRow.ChoiceOutsideRow({ field, copy: noHint, values: VALUES[ID] }));
  assert.equal(d.text(d.byId(`setting-${ID}-hint`)!), "Static line.");
});

test("item 24: R1 reads the screen's values export by name (R1Parts.values) and PageView passes it to a select row's outside templates", async () => {
  const r1 = await import("./settings-kit/r1.test.helper");
  const helper = new URL("./settings-kit/r1-drawers.test.helper.tsx", import.meta.url);
  const screen = await r1.loadR1Screen("memory", { component: helper, words: "ROW_WORDS", values: "ROW_VALUES", rowDrawers: "ROW_DRAWERS" });
  assert.equal(typeof screen.values?.[ID], "function", "R1 reads the screen's values export");
  await assert.rejects(
    () => r1.loadR1Screen("memory", { component: helper, words: "ROW_WORDS", values: "NO_SUCH_VALUES" }),
    /exports no row values "NO_SUCH_VALUES"/,
  );
  const form = await formWith(96);
  const page = { screen: "memory", sections: [{ id: "sizes", items: [{ row: ID, copy: memoryCopy() }] }] } as never;
  // The values prop is handed through to the row's outside templates: the option and hint name 96 as today's code does.
  const d = domOf(() => screen.PageView({ page, forms: [form], words: screen.words, values: screen.values, rowDrawers: screen.rowDrawers } as never));
  const outside = optionList(d).find((o) => o.mark === `${ID}#outside`);
  assert.ok(outside, "the outside option is drawn");
  assert.equal(outside!.text, sizeLabel("uniichat", 96), "its label is filled from the screen's values");
  assert.ok(d.text(d.byId(`setting-${ID}-hint`)!).includes("48–96 KB is about 12,000–24,000 tokens"), "its hint is filled from the screen's values");
  // Without the values prop the outside hint's placeholders throw, naming the setting and placeholder.
  assert.throws(
    () => html(() => screen.PageView({ page, forms: [form], words: screen.words, rowDrawers: screen.rowDrawers } as never)),
    /settings kit: memory\.size-uniichat's outside (?:label|hint) needs a value for \{range\}: pass values/,
  );
});

test('item 144: copy.outsideOrder: "numeric" places a stored outside value in numeric order among the declared choices, keeping its #outside mark and label; default appends it', async () => {
  const numeric: RowCopy<number> = { ...memoryCopy(), outsideOrder: "numeric" };
  // 96 and 90 sit between 64 and 128: the outside option is drawn there, selected, labelled by the screen's outside template.
  for (const n of [96, 90]) {
    const form = await formWith(n);
    const d = domOf(() => selectRow.ChoiceOutsideRow({ field: form.field(ID) as never, copy: numeric, values: VALUES[ID] }));
    assert.deepEqual(marksOfSelect(d), ["16", "32", "64", "outside", "128", "256"].map((k) => `${ID}#${k}`), `${n}: the outside option is placed numerically between 64 and 128`);
    const outside = optionList(d).find((o) => o.mark === `${ID}#outside`);
    assert.ok(outside, `${n}: the outside option keeps its #outside mark`);
    assert.equal(outside!.text, sizeLabel("uniichat", n), `${n}: its label is the screen's outside template`);
    assert.equal(outside!.selected, true, `${n}: it stays selected`);
    assert.equal(optionList(d).filter((o) => o.selected).length, 1, `${n}: only the outside option is selected`);
  }
  // 300 sorts after the last declared choice (256).
  const last = await formWith(300);
  const lastD = domOf(() => selectRow.ChoiceOutsideRow({ field: last.field(ID) as never, copy: numeric, values: VALUES[ID] }));
  assert.deepEqual(marksOfSelect(lastD), ["16", "32", "64", "128", "256", "outside"].map((k) => `${ID}#${k}`), "300 sorts last");
  // No outsideOrder (the default): the declared choices in declaration order, then the outside option (item 24 as before).
  const plain = await formWith(96);
  const plainD = domOf(() => selectRow.ChoiceOutsideRow({ field: plain.field(ID) as never, copy: memoryCopy(), values: VALUES[ID] }));
  assert.deepEqual(marksOfSelect(plainD), ["16", "32", "64", "128", "256", "outside"].map((k) => `${ID}#${k}`), "default appends the outside option");
  // A declared stored value: the declared choices in their order, with no outside option, even with outsideOrder numeric.
  const declared = await formWith(128);
  const declaredD = domOf(() => selectRow.ChoiceOutsideRow({ field: declared.field(ID) as never, copy: numeric, values: VALUES[ID] }));
  assert.deepEqual(marksOfSelect(declaredD), SIZES.map((n) => `${ID}#${n}`), "declared 128: declared order only");
});

// ---------------------------------------------------------------------------------------------------------------
// Number-row extras: item 70's ∞ Unlimited press, item 71's after slot, item 66's repair on blur.
// ---------------------------------------------------------------------------------------------------------------

const UNLIMITED = { label: "Unlimited: Notes each way, per pairing" };

/** A form over overseer.pair-notes for the DOM and page tests (staged, memory transport, plain cells). */
function pairForm(stored: number | null) {
  const s = { values: { "overseer.pair-notes": stored } as Record<string, unknown>, puts: [] as string[] };
  const t: Transport = async (path, init) => {
    if (init?.method) {
      s.values = JSON.parse(String(init.body));
      s.puts.push(`${path} ${JSON.stringify(s.values)}`);
    }
    return Response.json({ settings: s.values, file: "overseer.json" });
  };
  const read = async (): Promise<FormRead<"overseer.pair-notes">> => ({ values: { "overseer.pair-notes": s.values["overseer.pair-notes"] } as never });
  const spec: FormSpec<"overseer.pair-notes"> = {
    screen: "overseer",
    label: "Overseer",
    save: "staged",
    settings: ["overseer.pair-notes"],
    read,
    write: async (_t, next): Promise<WriteAnswer<"overseer.pair-notes">> => {
      s.values = { ...next } as Record<string, unknown>;
      return { ok: true, read: { values: next as Values<"overseer.pair-notes"> } };
    },
  };
  return { s, spec };
}

function mountFixture() {
  const doc = createTestDom();
  const restore = installTestDom(doc);
  const compiler = createUniversalCompiler(process.cwd());
  const fixtureUrl = compiler.compile(new URL("./settings-kit/number-row-fixture.test.helper.tsx", import.meta.url).pathname);
  const fixture = import(fixtureUrl);
  const shim = import(compiler.shimUrl);
  const root = makeNode(doc, "root");
  doc.setRoot(root);
  return Promise.all([fixture, shim]).then(([fx, sh]) => ({
    doc,
    root,
    fixture: fx,
    shim: sh,
    cleanup: () => {
      restore();
      compiler.dispose();
    },
  }));
}

test("item 70: ∞ Unlimited beside the box, marked <id>#unlimited with the box; pressed while null, the box is off and reads No limit", async () => {
  const field = await bindForTest("overseer.pair-notes", { stored: 80 });
  const d = domOf(() => numberRow.UnlimitedNumberRow({ field, copy: { unlimited: UNLIMITED } }));
  const root = d.mark("overseer.pair-notes", "div");
  const unlimited = d.mark("overseer.pair-notes#unlimited");
  assert.equal(d.byTag("input", unlimited).length, 1, "the unlimited mark wraps the box and its button");
  const input = d.one("input", unlimited);
  assert.equal(d.attr(input, "value"), "80");
  assert.equal(d.attr(input, "placeholder"), undefined, "no No limit placeholder while a number is held");
  assert.equal(d.disabled(input), false, "the box stays usable while a number is held");
  const button = d.one("button", unlimited);
  assert.equal(d.attr(button, "type"), "button");
  assert.equal(d.attr(button, "aria-pressed"), "false", "the ∞ button is not pressed");
  assert.equal(d.attr(button, "title"), "Unlimited");
  assert.ok(d.text(button).includes("∞"), "visible ∞");
  assert.equal(d.name(button), "Unlimited: Notes each way, per pairing", "accessible name is the screen's label");
  // Stored null (Unlimited): the box is disabled with "No limit", the button is pressed.
  const nullField = await bindForTest("overseer.pair-notes", { stored: null });
  const nullD = domOf(() => numberRow.UnlimitedNumberRow({ field: nullField, copy: { unlimited: UNLIMITED } }));
  const nullInput = nullD.one("input");
  assert.equal(nullD.attr(nullInput, "placeholder"), "No limit", "the box reads No limit");
  assert.equal(nullD.disabled(nullInput), true, "the box is disabled while Unlimited holds");
  assert.equal(nullD.attr(nullD.one("button"), "aria-pressed"), "true", "the button shows pressed while null");
  assert.equal(nullD.attr(nullInput, "value"), "", "no number in the box while null");
  assert.equal(nullD.byMark("overseer.pair-notes#problems").length, 0, "null is no problem: Save does not wait");
  assert.equal(root.tag, "div");
});

test("item 70: R1's quote check finds every word of Overseer's OVR-034 inside the #unlimited mark (∞, the name, the tooltip, No limit)", async () => {
  const parity = JSON.parse((await import("node:fs")).readFileSync(new URL("../../shared/settings/parity/overseer.json", import.meta.url), "utf8")) as { items: Record<string, { text: string; to: string }> };
  const ovr034 = parity.items["OVR-034"]!;
  assert.equal(ovr034.to, "overseer.pair-notes#unlimited");
  const field = await bindForTest("overseer.pair-notes", { stored: null });
  const out = html(() => numberRow.UnlimitedNumberRow({ field, copy: { unlimited: UNLIMITED } }));
  const { textsOfMark, saysQuote } = await import("./settings-kit/r1.test.helper");
  const texts = textsOfMark("overseer.pair-notes#unlimited", out, []);
  const words = [...ovr034.text.split(" — ")[0]!.matchAll(/"([^"]+)"/g)].map((m) => m[1]!);
  assert.ok(words.includes("∞") && words.includes("Unlimited: Notes each way, per pairing") && words.includes("Unlimited") && words.includes("No limit"), `the parity text still quotes all four words: ${words}`);
  for (const q of words) assert.ok(saysQuote(q, texts), `the quote "${q}" is found inside ${ovr034.to}`);
});

test("item 70: pressing ∞ picks null through the field binding; pressing again restores the last valid number, else the default; typing picks a number again", async () => {
  const fx = await mountFixture();
  const { root, fixture, shim, cleanup } = fx;
  try {
    const { spec } = pairForm(25);
    const form = createForm(spec, (async () => Response.json({})) as never, plainCells);
    await form.load();
    const field = form.field("overseer.pair-notes");
    const dispose = shim.render(() => fixture.DrawNumber({ field, copy: { unlimited: UNLIMITED } }), root);
    await new Promise((r) => setTimeout(r, 0));
    const btn = () => findAll(root, (n) => n.kind === "el" && n.tag === "button")[0]!;
    assert.ok(btn(), "the ∞ button is drawn");
    click(btn());
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(field.value(), null, "pressing ∞ picks null through the field binding");
    assert.equal(field.problem(), null, "null is no problem");
    assert.ok(field.dirty(), "staged: a picked null is an edit waiting for Save");
    // Desk 6 B2: a staged draft of null (Unlimited) wins over the saved number: the box is blank and reads No limit.
    assert.equal(field.text(), "", "a staged null draft's text is blank, never the saved 25");
    const nullD = domOf(() => numberRow.UnlimitedNumberRow({ field, copy: { unlimited: UNLIMITED } }));
    assert.equal(nullD.attr(nullD.one("input"), "value"), "", "the box draws no number while the draft is null");
    assert.equal(nullD.attr(nullD.one("input"), "placeholder"), "No limit", "the box reads No limit while the draft is null");
    assert.equal(nullD.disabled(nullD.one("input")), true, "the box is off while the draft is null");
    click(btn());
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(field.value(), 25, "released: the last valid number comes back");
    // Type an invalid text, press ∞, release: the default comes back (no last valid number kept).
    field.input("1e");
    assert.equal(field.value(), undefined, "half-typed text is no value");
    click(btn());
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(field.value(), null, "pressing ∞ from invalid text picks null");
    click(btn());
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(field.value(), 80, "released: the declaration's default comes back");
    // Typing a number picks that number again and turns ∞ off.
    field.input("30");
    assert.equal(field.value(), 30, "typing a number picks that number again");
    const d = domOf(() => numberRow.UnlimitedNumberRow({ field, copy: { unlimited: UNLIMITED } }));
    assert.equal(d.attr(d.one("button"), "aria-pressed"), "false", "a picked number turns ∞ off");
    assert.equal(d.attr(d.one("input"), "value"), "30");
    dispose();
  } finally {
    cleanup();
  }
});

test("item 71: a number row's after slot draws the named view's text (or a bound fact's, marked by its id) inside <id>#after; a missing name throws", async () => {
  const field = await bindForTest("overseer.running-at-once", { stored: 10 });
  const forms = [field.form];
  const d = domOf(() => numberRow.UnlimitedNumberRow({ field, copy: { after: "running-now" }, page: { forms, views: { "running-now": () => "Now: 3 of 10 running." } } }));
  const after = d.mark("overseer.running-at-once#after");
  assert.equal(d.text(after), "Now: 3 of 10 running.", "the view's text is drawn in the after slot under its mark");
  const input = d.one("input");
  assert.equal(after.parent, input.parent, "the after line sits beside the box");
  assert.equal(d.byTag("button").length, 0, "no ∞ button without copy.unlimited");
  // A bound fact draws its text under the fact's own mark inside the after slot; an unreadable fact draws nothing.
  const fact = { decl: SETTINGS["overseer.running-now"], text: () => "3 running.", loading: () => false, error: () => null };
  const factD = domOf(() => numberRow.UnlimitedNumberRow({ field, copy: { after: "overseer.running-now" }, page: { forms, facts: { "overseer.running-now": fact } } }));
  const factAfter = factD.mark("overseer.running-at-once#after");
  assert.equal(factD.byMark("overseer.running-now", undefined, factAfter).length, 1);
  assert.equal(factD.text(factD.mark("overseer.running-now")), "3 running.");
  const quietD = domOf(() => numberRow.UnlimitedNumberRow({ field, copy: { after: "overseer.running-now" }, page: { forms, facts: { "overseer.running-now": { ...fact, text: () => null } } } }));
  const quietAfter = quietD.mark("overseer.running-at-once#after");
  assert.equal(quietD.text(quietAfter), "", "an unreadable fact draws no line");
  assert.equal(quietAfter.children.length, 0);
  assert.throws(
    () => html(() => numberRow.UnlimitedNumberRow({ field, copy: { after: "nope" }, page: { forms, views: {} } })),
    /settings kit: overseer's page names the view nope, which the screen doesn't draw/,
    "a name the page draws neither throws naming it",
  );
});

// ---- Item 66: repair on blur + the live sentence --------------------------------------------------------------------

const ANNOUNCE = "Recent shows {n} sessions.";
const REPAIR = { repairOnBlur: { announce: ANNOUNCE } };

/** A form over one number setting: its stored value, the puts it sent, and a read/write through a memory transport. */
function numberForm(id: "general.recent-count" | "general.worker-priority", stored: number, save: "immediate" | "staged") {
  const s = { values: { [id]: stored } as Record<string, unknown>, puts: [] as string[] };
  const t: Transport = async (path, init) => {
    if (init?.method) {
      s.values = { ...(JSON.parse(String(init.body)) as Record<string, unknown>) };
      s.puts.push(`${path} ${JSON.stringify(s.values)}`);
    }
    return Response.json({ settings: s.values, file: "general.json" });
  };
  const read = async (): Promise<FormRead<any>> => ({ values: { [id]: s.values[id] } });
  const spec: FormSpec<any> = {
    screen: "general",
    label: "Sidebar and transcript",
    save,
    settings: [id],
    read,
    write: async (_t: Transport, next: Values<any>): Promise<WriteAnswer<any>> => {
      s.values = { ...(next as Record<string, unknown>) };
      s.puts.push(`/api/settings ${JSON.stringify(s.values)}`);
      return { ok: true, read: { values: next } };
    },
  };
  return { s, spec, t };
}

test("item 66: a number row with copy.repairOnBlur draws its repair mark around the box; a row without it draws no repair mark", async () => {
  const field = await bindForTest("general.recent-count", { stored: 5 });
  const d = domOf(() => numberRow.UnlimitedNumberRow({ field, copy: REPAIR }));
  const repair = d.mark("general.recent-count#repair");
  assert.equal(d.byTag("input", repair).length, 1, "the repair mark wraps the row and its box");
  const input = d.one("input", repair);
  assert.equal(d.attr(input, "id"), "setting-general.recent-count", "the box is inside the repair mark");
  assert.equal(d.attr(input, "value"), "5");
  assert.equal(d.byMark("general.recent-count", "div").length, 1);
  const plain = domOf(() => numberRow.UnlimitedNumberRow({ field, copy: {} }));
  assert.equal(plain.byMark("general.recent-count#repair").length, 0, "no repair mark without copy.repairOnBlur");
  assert.equal(plain.byMark("general.recent-count", "div").length, 1);
});

test("item 66: leaving the box with invalid text repairs it to the nearest count (or the default), through the field, and announces the sentence; valid text is untouched", async () => {
  const fx = await mountFixture();
  const { root, fixture, shim, cleanup } = fx;
  try {
    unannounce(announcement());
    const { s, spec, t } = numberForm("general.recent-count", 5, "immediate");
    const form = createForm(spec, t, plainCells);
    await form.load();
    const field = form.field("general.recent-count");
    const dispose = shim.render(() => fixture.DrawNumber({ field, copy: REPAIR }), root);
    await new Promise((r) => setTimeout(r, 0));
    const input = () => findAll(root, (n) => n.kind === "el" && n.tag === "input")[0]!;
    const leave = () => makeNode(fx.doc, "div").focus?.();
    const box = () => {
      const d = domOf(() => numberRow.UnlimitedNumberRow({ field, copy: REPAIR }));
      return d.attr(d.one("input"), "value");
    };
    assert.equal(announcement(), "", "nothing announced before leaving the box");
    // Out of range: 999 clamps to 20, saved at once through the immediate form.
    input().focus?.();
    typeText(input(), "999");
    assert.equal(field.text(), "999", "the invalid text stays while typing");
    assert.equal(s.puts.length, 0, "typing an invalid count writes nothing");
    leave();
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(field.text(), "20", "leaving the box repairs 999 to the most (20)");
    assert.equal(box(), "20", "the box draws the repaired count");
    assert.equal(announcement(), "Recent shows 20 sessions.", "the screen's sentence says the repaired count");
    assert.equal(field.problem(), null, "the repaired value passes its rule");
    assert.equal(s.puts.length, 1, "an immediate form saves the repaired value at once");
    assert.equal(s.puts[0], '/api/settings {"general.recent-count":20}');
    unannounce(announcement());
    // A fraction rounds: 7.5 -> 8.
    input().focus?.();
    typeText(input(), "7.5");
    leave();
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(field.text(), "8");
    assert.equal(box(), "8");
    assert.equal(announcement(), "Recent shows 8 sessions.");
    unannounce(announcement());
    // Text with no number means the declaration's default: 5.
    input().focus?.();
    typeText(input(), "abc");
    leave();
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(field.text(), "5");
    assert.equal(box(), "5");
    assert.equal(announcement(), "Recent shows 5 sessions.");
    unannounce(announcement());
    // A valid count is left exactly as typed and says nothing.
    input().focus?.();
    typeText(input(), "4");
    leave();
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(field.text(), "4");
    assert.equal(box(), "4");
    assert.equal(announcement(), "", "a valid count announces nothing");
    assert.equal(s.puts.length, 4, "the valid count saves as typed, as the earlier repairs each did");
    assert.equal(s.puts[3], '/api/settings {"general.recent-count":4}');
    dispose();
  } finally {
    cleanup();
  }
});

test("item 66: without copy.repairOnBlur leaving the box keeps the raw text and announces nothing; a staged form stages the repair", async () => {
  const fx = await mountFixture();
  const { root, fixture, shim, cleanup } = fx;
  try {
    // No repairOnBlur: raw text and its problem stay on leaving the box.
    unannounce(announcement());
    const plain = numberForm("general.recent-count", 5, "immediate");
    const plainForm = createForm(plain.spec, plain.t, plainCells);
    await plainForm.load();
    const plainField = plainForm.field("general.recent-count");
    const disposePlain = shim.render(() => fixture.DrawNumber({ field: plainField, copy: {} }), root);
    await new Promise((r) => setTimeout(r, 0));
    const input = () => findAll(root, (n) => n.kind === "el" && n.tag === "input")[0]!;
    input().focus?.();
    typeText(input(), "999");
    makeNode(fx.doc, "div").focus?.();
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(plainField.text(), "999", "without repairOnBlur the raw text stays");
    assert.match(plainField.problem() ?? "", /Sessions in Recent must be a whole number from 3 to 20/);
    assert.equal(announcement(), "", "nothing is announced without repairOnBlur");
    assert.deepEqual(plain.s.puts, []);
    disposePlain();
  } finally {
    cleanup();
  }
  // A staged form stages the repaired value; nothing is written until Save.
  const fx2 = await mountFixture();
  const root2 = fx2.root, fixture2 = fx2.fixture, shim2 = fx2.shim;
  try {
    const staged = numberForm("general.worker-priority", 10, "staged");
    const form = createForm(staged.spec, staged.t, plainCells);
    await form.load();
    const field = form.field("general.worker-priority");
    const copy = { repairOnBlur: { announce: "Worker priority now {n}." } };
    const dispose = shim2.render(() => fixture2.DrawNumber({ field, copy }), root2);
    await new Promise((r) => setTimeout(r, 0));
    const input = () => findAll(root2, (n) => n.kind === "el" && n.tag === "input")[0]!;
    input().focus?.();
    typeText(input(), "999");
    makeNode(fx2.doc, "div").focus?.();
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(field.text(), "19", "999 clamps to the rule's most (19)");
    assert.equal(field.value(), 19, "the repaired count is the draft's");
    const d = domOf(() => numberRow.UnlimitedNumberRow({ field, copy }));
    assert.equal(d.attr(d.one("input"), "value"), "19", "the box draws the staged repaired count");
    assert.equal(form.saving(), false);
    assert.deepEqual(staged.s.puts, [], "a staged form writes nothing on the repair");
    assert.equal(announcement(), "Worker priority now 19.");
    unannounce(announcement());
    dispose();
  } finally {
    fx2.cleanup();
  }
});

// ---------------------------------------------------------------------------------------------------------------
// Reading line (item 141): every control off while a form reads names the page's "Not read yet." line.
// ---------------------------------------------------------------------------------------------------------------

/** Every control drawn off while reading must name the page's "Not read yet." line. */
function assertOffNamed(d: ReturnType<typeof domOf>, line: string, what: string): void {
  const off = d.controls().filter((c) => d.disabled(c));
  assert.ok(off.length > 0, `${what}: at least one control is off while reading (got: ${d.html.slice(0, 200)})`);
  for (const c of off) {
    assert.ok(d.describedBy(c).includes(line), `${what}: <${c.tag}> names the reading line (describedBy: ${d.describedBy(c).join(" ")})`);
  }
}

test("item 141: a choice row drawn as a select names the page's 'Not read yet.' line while its form reads (and its cards do too)", async () => {
  const field = await bindForTest("memory.size-uniichat", { stored: 128, loaded: false });
  const copy = {
    as: "select" as const,
    choices: { "16": { label: "8–16 KB" }, "32": { label: "16–32 KB" }, "64": { label: "32–64 KB" }, "128": { label: "64–128 KB" }, "256": { label: "128–256 KB" } },
  };
  const out = domOf(() => choiceSelect.ChoiceSelectRow({ field: field as never, copy: copy as never }));
  assert.equal(out.disabled(out.one("select")), true);
  assertOffNamed(out, "settings-memory-not-read", "select choice row");
  // The radio-card form of the same row names it on every radio.
  const cardField = await bindForTest("alignment.eagerness", { stored: "eager", loaded: false });
  const cards = domOf(() =>
    rows.ChoiceRow({
      field: cardField as never,
      copy: { choices: { eager: { label: "Eager" }, careful: { label: "Careful" } } } as never,
    }),
  );
  assertOffNamed(cards, "settings-alignment-not-read", "choice cards");
});

test("item 141: switch, number, text and list rows (line inputs and textarea) name the reading line while their forms read", async () => {
  const sw = await bindForTest("general.summary-line", { stored: true, loaded: false });
  assertOffNamed(domOf(() => rows.SwitchRow({ field: sw as never })), "settings-general-not-read", "switch row");
  const num = await bindForTest("general.recent-count", { stored: 10, loaded: false });
  assertOffNamed(domOf(() => rows.NumberRow({ field: num as never })), "settings-general-not-read", "number row");
  const text = await bindForTest("decisions.jev-key", { stored: "", loaded: false });
  assertOffNamed(domOf(() => rows.TextRow({ field: text as never })), "settings-decisions-not-read", "text row");
  const list = await bindForTest("decisions.exclusions", { stored: [], loaded: false });
  assertOffNamed(domOf(() => listRow.ListRow({ field: list as never })), "settings-decisions-not-read", "list row lines");
  assertOffNamed(
    domOf(() => listRow.ListRow({ field: list as never, copy: { lines: { rows: 3 } } as never })),
    "settings-decisions-not-read",
    "list row textarea",
  );
});

test("item 141/170b: a composite choice names the reading line on every control off while reading; a model row with none cards draws no control at all while reading", async () => {
  const route = await bindForTest("public-links.route", { stored: "quick", loaded: false });
  const options = [
    { key: "quick", label: "Cloudflare Free", hint: "A tunnel you run.", is: (v: unknown) => v === "quick", value: "quick" },
    { key: "account", label: "Cloudflare Account", is: (v: unknown) => v === "account", value: "account" },
  ];
  assertOffNamed(domOf(() => cc.CompositeChoice({ field: route as never, options })), "settings-public-links-not-read", "composite choice");
  // Item 170b: until the read lands a row that may hold none draws no none control (cards) and no picker; the row
  // stays drawn, busy, like master's surrounding layout (SummarizerSettings.tsx:139, SessionTitleSettings.tsx:99).
  const model = await bindForTest("organizations.assistant-model", { stored: null, loaded: false });
  const none = { none: { label: "No model" }, some: { label: "A model" } };
  const readingModel = domOf(() => modelRow.ModelRow({ field: model as never, copy: { picker: "pick", none } as never }));
  const root = readingModel.mark("organizations.assistant-model", "fieldset");
  assert.equal(readingModel.aria(root, "busy"), "true", "the row stays drawn and busy while its form reads");
  assert.equal(readingModel.controls().length, 0, "item 170b: no none cards and no picker while the form reads");
});

test("item 141: the key-recorder row and the part-pick/part-save buttons name the reading line while their form reads", async () => {
  type Whole = { chord?: string | null } | null;
  const CHORD: PartSpec<Whole, string | null> = {
    key: "session.new",
    label: "New session",
    kind: "text",
    read: (whole) => whole?.chord ?? null,
    toValue: (whole, part) => ({ ...(whole ?? {}), chord: part }),
  };
  const spec: FormSpec<"voice.device-settings"> = {
    screen: "voice",
    label: "This device's settings",
    save: "immediate",
    settings: ["voice.device-settings"],
    read: async () => ({ values: { "voice.device-settings": { chord: null } } }),
    write: async () => ({ ok: true, read: { values: { "voice.device-settings": { chord: null } } } }),
  };
  const rec = createForm(spec as never, okTransport, plainCells);
  const part = rec.part("voice.device-settings", CHORD as never);
  assertOffNamed(domOf(() => keyRecorder.KeyRecorderRow({ field: part })), "settings-voice-not-read", "key-recorder row");
  const choiceField = await bindForTest("alignment.eagerness", { stored: "eager", loaded: false });
  assertOffNamed(
    domOf(() => partPick.PartPickButton({ field: choiceField as never, part: "choose", value: "careful", label: "Use This" })),
    "settings-alignment-not-read",
    "part-pick button",
  );
  const saveField = await bindForTest("alignment.visuals", { stored: false, loaded: false });
  assertOffNamed(domOf(() => partSave.PartSaveButton({ field: saveField as never, label: "Save Name" })), "settings-alignment-not-read", "part-save button");
});

describe("item 119: a control off while its own write runs keeps keyboard focus (aria-disabled, no native disabled)", () => {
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
    const before = domOf(() => rows.TextRow({ field: part as never }));
    assert.equal(before.attr(before.one("input"), "value"), KEY, "the secret box shows what was typed");
    form.field(B).pick(false);
    assert.equal((await form.save()).status, "saved");
    const after = domOf(() => rows.TextRow({ field: part as never }));
    assert.equal(after.attr(after.one("input"), "value"), KEY, "the unrelated save didn't empty the secret box");
  });
});
