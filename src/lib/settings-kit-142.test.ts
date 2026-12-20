// Run: pnpm test -- src/lib/settings-kit-142.test.ts
// Item 142: Keyboard's six kit parts — (1) declarations (keyboard.sets' No Key / Reset / Take It From parts, and
// keyboard.reset-all's Undo, find: false where they show only in a passing state; find rows regenerated);
// (2) part labels as plain-data templates filled from createActionPart's values (101's map) or declared variants, R1
// checking the drawn name is a filled template, placement labels unable to override it; (3) a confirm with no opener
// raised by a row (createRowConfirm over keyboard.sets' confirmBy, RowConfirm, KeyRecorderRow's confirm prop, ask-once,
// R1 confirmProblems); (4) an opt-in focusable declared-disabled ButtonRow; (5) optionsFrom (a choice's options from
// another setting's live value: field options/problem, ChoiceRow, R1's option check); (6) look "primary".
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { action, setting, type Setting } from "../../shared/settings/declare";
import { declOf } from "../../shared/settings/index";
import { KEYBOARD } from "../../shared/settings/keyboard";
import type { FormSpec, PartSpec, RowConfirmBinding, Transport } from "../../shared/settings-kit";
import { createAction, createActionPart, clearActionConfirms } from "./settings-kit/actions";
import { createRowConfirm } from "./settings-kit/row-confirm";
import { plainCells } from "./settings-kit/cells";
import { createForm } from "./settings-kit/form";
import { optionsFromField, optionsFromProblem } from "./settings-kit/options-from";
import { choiceCardProblems, confirmProblems, elementsOf, partLabelProblems, textOf } from "./settings-kit/r1.test.helper";
import { rowsOf } from "./settings/search";
import "./settings-kit/all-declarations.test.helper";

// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const { renderToString } = await import("solid-js/web");
const ssr = (url: URL) => importSsr(url, (s: string) => import.meta.resolve(s));
const rows = await ssr(new URL("../components/form/rows.tsx", import.meta.url));
const buttons = await ssr(new URL("../components/form/button-row.tsx", import.meta.url));
const optionsFromRow = await ssr(new URL("../components/form/choice-options-from.tsx", import.meta.url));
const cardsRow = await ssr(new URL("../components/form/choice-cards.tsx", import.meta.url));
const rowConfirm = await ssr(new URL("../components/form/row-confirm.tsx", import.meta.url));
const keyRecorder = await ssr(new URL("../components/form/key-recorder.tsx", import.meta.url));

const html = (f: () => unknown) =>
  renderToString(f as never)
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");
const attr = (out: string, tag: string, name: string) => new RegExp(`<${tag}[^>]*\\s${name}="([^"]*)"`).exec(out)?.[1];
const hasDisabled = (out: string, tag: string) => new RegExp(`<${tag}[^>]*\\sdisabled(?:=""|\\s|>)`).test(out);
const noTransport: Transport = async () => Response.json({});
const saved = async () => ({ status: "saved" as const, notes: [] });

const followers = [{ context: "decisions", when: "at-once", by: ["server/x.ts"] }] as const;
const partAction = (parts: Parameters<typeof action>[0]["parts"]) => action({ id: "decisions.part-probe", label: "Probe", effects: followers, parts });
const DECISIONS_BASE = {
  id: "decisions.probe",
  kind: "composite" as const,
  label: "Probe",
  default: {},
  store: "decisions" as const,
  key: "probe",
  save: "staged" as const,
  followers: [{ context: "decisions", when: "at-once", by: ["server/x.ts"] }] as const,
};

describe("item 142(1): Keyboard's declarations and find rows", () => {
  test("keyboard.sets declares No Key (find: false), Reset (variants) and Take It From (templated); keyboard.reset-all declares Undo (find: false)", () => {
    const sets = KEYBOARD["keyboard.sets"];
    assert.deepEqual(sets.parts?.map((p) => p.key), ["no-key", "reset", "take"]);
    assert.deepEqual(sets.parts?.[0], { key: "no-key", label: "No Key", size: "sm", find: false });
    assert.equal(sets.parts?.[1]?.label, "Reset");
    assert.deepEqual(sets.parts?.[1]?.variants, ["Back to {default}"]);
    assert.equal(sets.parts?.[1]?.icon, "undo");
    assert.equal(sets.parts?.[2]?.label, "Take It From {action}");
    assert.deepEqual(sets.parts?.[2]?.variants, ["Take It From Both", "Take It From All {count}"]);
    assert.deepEqual(KEYBOARD["keyboard.reset-all"].parts, [{ key: "undo", label: "Undo", icon: "undo", iconSmall: true, size: "sm", find: false }]);
    assert.deepEqual(KEYBOARD["keyboard.set"].optionsFrom, { setting: "keyboard.sets", key: "id", label: "name" });
    assert.equal(KEYBOARD["keyboard.set"].kind, "choice");
    // The find rows: find: false parts have none; Reset and Take It From are findable; keyboard.set is a choice row now.
    const rows = rowsOf([KEYBOARD["keyboard.sets"], KEYBOARD["keyboard.set"], KEYBOARD["keyboard.reset-all"]]).map((r) => [r[0], r[1], r[2]]);
    assert.deepEqual(rows, [
      ["keyboard.sets", "composite", "Keys"],
      ["keyboard.sets#reset", "composite", "Reset"],
      ["keyboard.sets#take", "composite", "Take It From {action}"],
      ["keyboard.set", "choice", "Keyboard set"],
      ["keyboard.reset-all", "action", "Reset All Keys"],
    ]);
  });

  test("the generated find table holds the same rows (regenerated after the declarations changed)", async () => {
    const { FIND_ROWS } = await import("./settings/find-table.generated");
    const ids = FIND_ROWS.map((r) => r[0]).filter((id) => id.startsWith("keyboard."));
    assert.ok(ids.includes("keyboard.sets#reset"));
    assert.ok(ids.includes("keyboard.sets#take"));
    assert.ok(!ids.includes("keyboard.sets#no-key"));
    assert.ok(!ids.includes("keyboard.reset-all#undo"));
    assert.equal(FIND_ROWS.find((r) => r[0] === "keyboard.set")?.[1], "choice");
  });
});

describe("item 142(2): part labels as plain-data templates and declared variants", () => {
  const make = (def: ReturnType<typeof action> | Setting<any>, key: string, values?: Readonly<Record<string, string>>) =>
    createActionPart(def, key, saved, noTransport, plainCells, values ? { values } : {});

  test("createActionPart fills the label template from 101's values, or shows a declared variant; missing values throw naming the placeholder", () => {
    assert.equal(make(KEYBOARD["keyboard.sets"], "reset").decl.label, "Reset");
    assert.equal(make(KEYBOARD["keyboard.sets"], "reset", { default: "Alt+N" }).decl.label, "Back to Alt+N");
    assert.equal(make(KEYBOARD["keyboard.sets"], "reset", { default: "No Key" }).decl.label, "Back to No Key");
    assert.equal(make(KEYBOARD["keyboard.sets"], "take", { action: "Session Archive" }).decl.label, "Take It From Session Archive");
    assert.equal(make(KEYBOARD["keyboard.sets"], "take", { count: "3" }).decl.label, "Take It From All 3");
    assert.equal(make(KEYBOARD["keyboard.sets"], "take").decl.label, "Take It From Both");
    // A template with no placeholder-less variant throws naming the part and the placeholder (101's rule).
    const solo = partAction([{ key: "go", label: "Go to {place}" }]);
    assert.throws(() => make(solo, "go"), /decisions\.part-probe#go's label needs a value for \{place\}: pass values/);
    assert.equal(make(solo, "go", { place: "Archive" }).decl.label, "Go to Archive");
    // The filled words are drawn by ButtonRow, icon and small look from the part copy too.
    const reset = make(KEYBOARD["keyboard.sets"], "reset", { default: "Alt+N" });
    const out = html(() => buttons.ButtonRow({ action: reset }));
    assert.match(out, /<button[^>]*class="button button-sm"[^>]*>/);
    assert.match(out, /> ?Back to Alt\+N<\/button>/);
    assert.match(out, /<span class="icon icon-sm"[^>]*aria-hidden="true"/);
    assert.match(html(() => buttons.ButtonRow({ action: make(KEYBOARD["keyboard.sets"], "reset") })), /> ?Reset<\/button>/);
  });

  test("R1 checks the drawn name equals the filled template or a declared variant, and a placement label can't override it", () => {
    const decls = [KEYBOARD["keyboard.sets"]];
    const btn = (mark: string, label: string) =>
      `<div class="field row-button" data-row="${mark}" data-item="${mark}"><div class="cluster"><button type="button" class="button">${label}</button></div></div>`;
    for (const [mark, label] of [
      ["keyboard.sets#reset", "Reset"],
      ["keyboard.sets#reset", "Back to Alt+N"],
      ["keyboard.sets#take", "Take It From Session Archive"],
      ["keyboard.sets#take", "Take It From Both"],
      ["keyboard.sets#take", "Take It From All 3"],
    ] as const) {
      assert.deepEqual(partLabelProblems("keyboard", [btn(mark, label)], decls), [], `${mark}: "${label}" is a filled declared template`);
    }
    // A placement's own label that isn't a filled declared template is red: it can't override the declaration's words.
    assert.deepEqual(partLabelProblems("keyboard", [btn("keyboard.sets#reset", "Whatever")], decls), [
      'keyboard.sets#reset: named "Whatever", not the declared part label "Reset" (or a declared variant: Back to {default})',
    ]);
    // The raw template itself (unfilled) is not a filled instance.
    assert.equal(partLabelProblems("keyboard", [btn("keyboard.sets#reset", "Back to {default}")], decls).length, 1);
    // A binding's filled label (createActionPart's values) passes the check.
    const filled = make(KEYBOARD["keyboard.sets"], "reset", { default: "Alt+N" });
    assert.deepEqual(partLabelProblems("keyboard", [btn("keyboard.sets#reset", "Back to Alt+N")], decls, [filled]), []);
  });
});

describe("item 142(3): a confirm with no opener, raised by a row", () => {
  test("createRowConfirm over keyboard.sets' confirmBy: asks once, answers, cancels, clears at the visit's end", async () => {
    const confirm = createRowConfirm(KEYBOARD["keyboard.sets"], plainCells);
    assert.equal(confirm.asking(), null);
    const p1 = confirm.ask("Alt+D moves to the address bar in browsers on Windows and Linux.");
    assert.equal(confirm.asking()?.question, "Alt+D moves to the address bar in browsers on Windows and Linux.");
    // ask-once: a second raise while one is open answers false and leaves the open ask alone.
    assert.equal(await confirm.ask("Another question?"), false);
    assert.equal(confirm.asking()?.question, "Alt+D moves to the address bar in browsers on Windows and Linux.");
    confirm.answer({ yes: true, options: {} });
    assert.deepEqual(await p1, { yes: true, options: {} });
    assert.equal(confirm.asking(), null);
    const p2 = confirm.ask("Reset anyway?");
    confirm.cancel();
    assert.equal(await p2, false);
    const p3 = confirm.ask("Open at the visit's end?");
    clearActionConfirms([confirm]);
    assert.equal(await p3, false);
    assert.equal(confirm.asking(), null);
    // A declaration that asks no question is refused.
    assert.throws(() => createRowConfirm(setting(DECISIONS_BASE), plainCells), /decisions\.probe asks no question: give it confirm or confirmBy to raise its confirm/);
  });

  test("RowConfirm draws the kit confirm while asking — group #confirm, the question lines, yes #now, cancel #cancel, an optional #swap actions wrapper — and R1 confirmProblems checks it", async () => {
    const confirm = createRowConfirm(KEYBOARD["keyboard.sets"], plainCells);
    assert.equal(html(() => rowConfirm.RowConfirm({ binding: confirm, confirmLabel: "Swap Keys" })), "", "nothing is drawn while no confirm asks");
    void confirm.ask(["Swap, and Archive takes Alt+Y.", "Use it here, and Archive loses its key."]);
    const out = html(() => rowConfirm.RowConfirm({ binding: confirm, confirmLabel: "Swap Keys" }));
    assert.match(out, /<div class="confirm" role="group" aria-label="Keys\?" data-item="keyboard\.sets#confirm">/);
    assert.match(out, /<p>Swap, and Archive takes Alt\+Y\.<\/p><p>Use it here, and Archive loses its key\.<\/p>/);
    assert.match(out, /data-item="keyboard\.sets#now"[^>]*>Swap Keys<\/button>/);
    assert.match(out, /data-item="keyboard\.sets#cancel"[^>]*>Cancel<\/button>/);
    // The taken-key confirm marks its buttons' wrapper #swap (KEY-034): "Swap Keys" and "Cancel" live inside it.
    const clash = html(() => rowConfirm.RowConfirm({ binding: confirm, confirmLabel: "Swap Keys", copy: { parts: { actions: "swap" } } }));
    const swap = elementsOf(clash, "keyboard.sets#swap")[0] ?? "";
    assert.ok(textOf(swap).includes("Swap Keys") && textOf(swap).includes("Cancel"), "the #swap wrapper holds the yes button and Cancel");
    assert.deepEqual(confirmProblems("keyboard", clash, [confirm]), []);
    const wrong = `<div class="confirm" role="group" data-item="keyboard.sets#confirm"><p>Something else</p><button type="button" data-item="keyboard.sets#now">Swap Keys</button><button type="button" data-item="keyboard.sets#cancel">Cancel</button></div>`;
    assert.equal(confirmProblems("keyboard", wrong, [confirm]).length, 2, "both missing question lines are red");
    confirm.answer(false);
  });

  test("KeyRecorderRow carries the judged confirm (its ask-once raise, yes to the screen, cancel back) and draws none while nothing asks", async () => {
    const confirm = createRowConfirm(KEYBOARD["keyboard.sets"], plainCells);
    const spec: PartSpec<{ chord?: string | null } | null, string | null> = {
      key: "session.new",
      label: "New session",
      kind: "text",
      read: (whole) => whole?.chord ?? null,
      toValue: (whole, part) => ({ ...(whole ?? {}), chord: part }),
    };
    const formSpec: FormSpec<"public-links.gateway"> = {
      screen: "public-links",
      label: "Public links",
      save: "staged",
      settings: ["public-links.gateway"],
      read: async () => ({ values: { "public-links.gateway": { chord: null } } }) as never,
      write: async () => ({ ok: true, read: { values: { "public-links.gateway": { chord: null } } } }) as never,
    };
    const form = createForm(formSpec, noTransport, plainCells, { outside: () => "self" });
    await form.load();
    const part = form.part("public-links.gateway", spec);
    const spec1 = { question: "Swap, and Archive takes Alt+Y.", yes: "Swap Keys", parts: { actions: "swap" as const } };
    let confirmed: string[] = [];
    let cancelled = 0;
    const c = { binding: confirm, ask: () => spec1, onConfirmed: (chord: string) => confirmed.push(chord), onCancel: () => cancelled++ };
    // The row takes the confirm prop and draws no confirm while nothing asks.
    const resting = html(() => keyRecorder.KeyRecorderRow({ field: part, confirm: c }));
    assert.ok(!resting.includes("keyboard.sets#confirm"));
    // Raising asks once: a second record while one is open asks nothing again.
    assert.equal(keyRecorder.raiseRecordedConfirm(c, spec1, () => c.onConfirmed?.("Alt+O")), true);
    assert.equal(confirm.asking()?.question, spec1.question);
    assert.equal(keyRecorder.raiseRecordedConfirm(c, spec1, () => c.onConfirmed?.("Alt+O")), false, "ask-once: one question at a time");
    confirm.answer({ yes: true, options: {} });
    await new Promise((r) => setTimeout(r, 0));
    assert.deepEqual(confirmed, ["Alt+O"]);
    // Cancel answers no and tells the screen.
    assert.equal(keyRecorder.raiseRecordedConfirm(c, spec1, () => {}), true);
    confirm.cancel();
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(cancelled, 1);
  });
});

describe("item 142(4): an opt-in focusable declared-disabled ButtonRow", () => {
  test("focusableWhenDisabled: aria-disabled without native disabled, its reason in aria-describedby; left out, native disabled as today", async () => {
    const decl = action({ id: "decisions.part-disabled", label: "Delete Set", effects: followers });
    let presses = 0;
    const off = createAction(decl, async () => {
      presses++;
      return { status: "saved", notes: [] };
    }, noTransport, plainCells, { disabled: () => "Only set left: it can't be deleted." });
    // Left out: the native disabled attribute as before.
    const native = html(() => buttons.ButtonRow({ action: off }));
    assert.ok(hasDisabled(native, "button"));
    assert.equal(attr(native, "button", "aria-disabled"), undefined);
    // Opt-in: focusable — no native disabled, aria-disabled, the declared reason described.
    const focusable = html(() => buttons.ButtonRow({ action: off, focusableWhenDisabled: true }));
    assert.ok(!hasDisabled(focusable, "button"), "stays focusable: no native disabled");
    assert.equal(attr(focusable, "button", "aria-disabled"), "true");
    assert.equal(attr(focusable, "button", "aria-describedby"), `action-${decl.id}-why`);
    assert.match(focusable, new RegExp(`<span class="visually-hidden row-why" id="action-${decl.id.replace(/\./g, "\\.")}-why">Only set left: it can't be deleted\\.<\\/span>`));
    // No confirm is opened for a disabled button's press: ButtonRow's handler ignores it while disabled (as item 119).
    assert.equal(off.asking(), null);
    assert.equal(presses, 0);
  });
});

describe("item 142(5): optionsFrom — a choice's options from another setting's live value", () => {
  const SETS = [
    { id: "default", name: "Default", defaults: {}, overrides: {} },
    { id: "laptop", name: "Laptop", defaults: {}, overrides: {} },
  ];
  const KEYBOARD_SET = KEYBOARD["keyboard.set"];
  /** A keyboard form over keyboard.sets/keyboard.set: the server refuses a pick not in the source in the field's own words. */
  async function pickForm(initial: { sets?: unknown; set?: unknown } = {}) {
    let sets: unknown = initial.sets ?? SETS;
    let pick: unknown = initial.set ?? null;
    const writes: unknown[] = [];
    const spec: FormSpec<"keyboard.set" | "keyboard.sets"> = {
      screen: "keyboard",
      label: "Keyboard",
      save: "immediate",
      settings: ["keyboard.set", "keyboard.sets"],
      optionsFrom: optionsFromField,
      read: async () => ({ values: { "keyboard.set": pick, "keyboard.sets": sets } }) as never,
      write: async (_t, next) => {
        writes.push(next);
        const chosen = (next as { "keyboard.set": { id?: unknown; name?: unknown } | null })["keyboard.set"];
        const source = Array.isArray(sets) ? (sets as { id?: unknown; name?: unknown }[]) : [];
        if (chosen !== null && !source.some((s) => s.id === chosen.id && s.name === chosen.name)) {
          return { ok: false as const, outcome: "refused" as const, message: optionsFromProblem(KEYBOARD_SET), setting: "keyboard.set" as const, partial: false };
        }
        pick = chosen;
        sets = (next as { "keyboard.sets": unknown })["keyboard.sets"];
        return { ok: true as const, read: { values: { "keyboard.set": pick, "keyboard.sets": sets } } as never };
      },
    };
    const form = createForm(spec, noTransport, plainCells);
    await form.load();
    return { form, field: form.field("keyboard.set"), writes };
  }

  test("the field's options are the source's live elements; picking writes the { key, label } pick; a value not in the source is the field's own sentence and blocks the save", async () => {
    const { form, field, writes } = await pickForm();
    assert.deepEqual(field.options(), [
      { id: "default", name: "Default" },
      { id: "laptop", name: "Laptop" },
    ]);
    assert.equal(field.problem(), null, "the default (none) is allowed");
    field.pick({ id: "laptop", name: "Laptop" });
    assert.equal(field.problem(), null);
    await form.save();
    assert.equal(form.error(), null);
    assert.deepEqual(writes.at(-1), { "keyboard.set": { id: "laptop", name: "Laptop" }, "keyboard.sets": SETS });
    // A value the source doesn't hold: the field's problem sentence; save waits and sends nothing.
    const picks = writes.length;
    field.pick({ id: "gone", name: "Gone" });
    assert.equal(field.problem(), "Keyboard set must be one of the listed options.");
    assert.ok((form.problem() ?? "").includes("Keyboard set must be one of the listed options."));
    const out = await form.save();
    assert.deepEqual(out, { status: "skipped", why: "invalid" });
    assert.equal(writes.length, picks, "an invalid pick sends nothing");
    assert.equal(form.error(), null);
    // The source's live value drives the options: another setting's edit changes them at once.
    form.field("keyboard.sets").pick([...SETS, { id: "desk", name: "Desk", defaults: {}, overrides: {} }]);
    assert.deepEqual(field.options().map((o) => (o as { id: string }).id), ["default", "laptop", "desk"]);
  });

  test("createForm refuses an optionsFrom naming a setting outside its form", () => {
    const spec: FormSpec<"keyboard.set"> = {
      screen: "keyboard",
      label: "Keyboard",
      save: "immediate",
      settings: ["keyboard.set"],
      optionsFrom: optionsFromField,
      read: async () => ({ values: { "keyboard.set": null } }) as never,
      write: async () => ({ ok: true, read: { values: { "keyboard.set": null } } }) as never,
    };
    assert.throws(() => createForm(spec, noTransport, plainCells), /keyboard\.set's optionsFrom names keyboard\.sets, which isn't in its form Keyboard/);
    assert.throws(() => createForm({ ...spec, optionsFrom: undefined } as never, noTransport, plainCells), /keyboard\.set has optionsFrom: give its form optionsFrom/);
  });

  test("ChoiceRow draws the source options as a select (labels from the source, the chosen pick written) or as cards", async () => {
    const { field } = await pickForm();
    const select = html(() => optionsFromRow.ChoiceOptionsFromRow({ field, copy: { as: "select", hint: "Sets are shared by every device; the one you pick is in force in this browser." } } as never));
    assert.match(select, /<option value="default" data-item="keyboard\.set#default">Default<\/option>/);
    assert.match(select, /<option value="laptop" data-item="keyboard\.set#laptop">Laptop<\/option>/);
    assert.match(select, /Sets are shared by every device; the one you pick is in force in this browser\./);
    const cards = html(() => cardsRow.ChoiceCardsRow({ field, copy: { hint: "Pick one." } } as never));
    assert.match(cards, /<label class="choice" data-item="keyboard\.set#default"/);
    assert.match(cards, /<span class="choice-title" id="setting-keyboard\.set-default-title">Default<\/span>/);
    assert.match(cards, /<label class="choice" data-item="keyboard\.set#laptop"/);
    assert.match(cards, /<span class="choice-title" id="setting-keyboard\.set-laptop-title">Laptop<\/span>/);
  });

  test("R1 checks the drawn options against the source setting's live value (missing, extra and mislabelled options are red)", async () => {
    const { form, field } = await pickForm();
    const page = {
      screen: "keyboard",
      sections: [{ id: "set", items: [{ row: "keyboard.set", copy: { as: "select" } }] }],
    } as never;
    const ready = html(() => optionsFromRow.ChoiceOptionsFromRow({ field, copy: { as: "select" } } as never));
    const source = (sets: readonly unknown[]) => () => sets;
    assert.deepEqual(choiceCardProblems("keyboard", page, ready, source(SETS)), []);
    // The source lacks one drawn option: red.
    assert.deepEqual(choiceCardProblems("keyboard", page, ready, source([SETS[0]!])), ["keyboard.set#laptop: draws an option the source keyboard.sets doesn't hold"]);
    // The source holds an option nothing draws: red.
    assert.equal(choiceCardProblems("keyboard", page, ready, source([...SETS, { id: "desk", name: "Desk" }])).length, 1);
    // The source labels it differently: red.
    assert.equal(choiceCardProblems("keyboard", page, ready, source([SETS[0]!, { id: "laptop", name: "Work Laptop" }])).length, 1);
    void form;
  });
});

describe("item 142(6): look \"primary\" on a ButtonRow and a part's copy", () => {
  test("ButtonRow look primary draws button-primary beside button and its size; a part's declared look applies and a placement's overrides it", async () => {
    const actionBinding = createAction(KEYBOARD["keyboard.new-set"], saved, noTransport, plainCells);
    const out = html(() => buttons.ButtonRow({ action: actionBinding, label: "Create Set", look: "primary", size: "sm" }));
    assert.match(out, /<button[^>]*class="button button-primary button-sm"[^>]*>Create Set<\/button>/);
    const part = createActionPart(partAction([{ key: "go", label: "Go", look: "primary" }]), "go", saved, noTransport, plainCells);
    assert.match(html(() => buttons.ButtonRow({ action: part })), /<button[^>]*class="button button-primary"[^>]*>Go<\/button>/);
    assert.match(html(() => buttons.ButtonRow({ action: part, look: "quiet" })), /<button[^>]*class="button button-ghost"[^>]*>Go<\/button>/);
  });
});

void declOf;
void DECISIONS_BASE;
