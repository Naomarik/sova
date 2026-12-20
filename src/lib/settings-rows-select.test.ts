// Run: pnpm test -- src/lib/settings-rows-select.test.ts
// Item 24: a choice row drawn as a native select (`RowCopy.as: "select"`): its options carry `<id>#<choice key>` marks
// (the cards' parity marks), the chosen option's OptionCopy.hint is drawn under the box (falling back to the row's
// static hint), and a stored value outside the declared choices is listed and named by the plain-data templates
// `RowCopy.outside` / `RowCopy.outsideHint` filled from PageView's `values[id](value)` (a prop function; wording
// stays data). MEM-015: each declared size's hint, and an outside size's label and hint (96 and 90), equal today's
// memory-ui sizeLabel and memory-help SIZE_LINES.uniichat exactly.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { FormSpec, RowCopy, Transport } from "../../shared/settings-kit";
import { SIZE_LINES, uniichatTokens } from "./memory-help";
import { sizeLabel } from "./memory-ui";
import { plainCells } from "./settings-kit/cells";
import { createForm } from "./settings-kit/form";
import "./settings-kit/all-declarations.test.helper";

// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const { renderToString } = await import("solid-js/web");
const rows = await importSsr(new URL("../components/form/rows.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
const buttons = await importSsr(new URL("../components/form/button-row.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
const selectRow = await importSsr(new URL("../components/form/choice-outside.tsx", import.meta.url), (s: string) => import.meta.resolve(s));

const html = (f: () => unknown) =>
  renderToString(f as never)
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");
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

const ok: Transport = async () => Response.json({});
async function formWith(stored: number) {
  const spec: FormSpec<any> = {
    screen: "memory",
    label: "Memory",
    save: "staged",
    settings: [ID],
    read: async () => ({ values: { [ID]: stored } }),
    write: async () => ({ ok: true, read: { values: { [ID]: stored } } }),
  };
  const form = createForm(spec as never, ok, plainCells);
  await form.load();
  return form;
}
const hintOf = (out: string): string => {
  const m = /<span class="field-hint row-hint"[^>]*>([\s\S]*?)<\/span>\s*(?:<span class="field-hint row-why"|<\/fieldset>|<\/div>)/.exec(out);
  return (m?.[1] ?? "").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
};
const optionMarks = (out: string): { mark: string; label: string; selected: boolean }[] =>
  [...out.matchAll(/<option\b([^>]*)>([^<]*)<\/option>/g)].map((m) => ({
    mark: /\sdata-item="([^"]*)"/.exec(m[1]!)?.[1] ?? "",
    label: m[2]!,
    selected: /\sselected(?:=""|\s|>)/.test(m[0]!),
  }));

test("item 24: a choice row drawn as a select lists its choices as <option>s marked <id>#<key> and draws the chosen option's hint under the box", async () => {
  const form = await formWith(128);
  const field = form.field(ID) as never;
  const out = html(() => selectRow.ChoiceOutsideRow({ field, copy: memoryCopy(), values: VALUES[ID] }));
  assert.match(out, /<fieldset class="field row-choice row-select" data-item="memory\.size-uniichat"/);
  assert.ok(!out.includes('type="radio"'), "a select row draws no radio cards");
  const options = optionMarks(out);
  assert.deepEqual(
    options.map((o) => [o.mark, o.label, o.selected]),
    SIZES.map((n) => [`${ID}#${n}`, `${sizeLabel("uniichat", n)}${n === 128 ? " (default)" : ""}`, n === 128]),
    "every declared choice is an <option> marked <id>#<key>, labelled by its OptionCopy.label, the draft one selected",
  );
  assert.equal(hintOf(out), SIZE_LINES.uniichat(128), "the chosen option's plain-data hint is drawn under the box");
  // Picking another choice changes the chosen option and the hint that follows it.
  (form.field(ID) as { pick(v: unknown): void }).pick(64);
  const after = html(() => selectRow.ChoiceOutsideRow({ field, copy: memoryCopy(), values: VALUES[ID] }));
  assert.deepEqual(
    optionMarks(after).filter((o) => o.selected).map((o) => o.mark),
    [`${ID}#64`],
  );
  assert.equal(hintOf(after), SIZE_LINES.uniichat(64), "the hint follows the picked value");
  // A chosen option with no hint falls back to the row's static hint.
  const bare = { as: "select" as const, hint: "Static line.", choices: { "16": { label: "Small" }, "32": { label: "Big" } } };
  const plain = await formWith(32);
  assert.equal(hintOf(html(() => selectRow.ChoiceOutsideRow({ field: plain.field(ID) as never, copy: { ...bare, choices: { 16: { label: "Small" }, 32: { label: "Big" } } } as never }))), "Static line.");
});

test("item 24 (MEM-015): each declared size's hint, and the outside size's label and hint (96 and 90), equal today's sizeLabel and SIZE_LINES.uniichat exactly", async () => {
  for (const n of SIZES) {
    const form = await formWith(n);
    const copy = memoryCopy();
    assert.equal((copy.choices as Record<string, { hint?: string }>)[String(n)]!.hint, SIZE_LINES.uniichat(n), `${n}: declared choice hint equals today's SIZE_LINES.uniichat`);
    const out = html(() => selectRow.ChoiceOutsideRow({ field: form.field(ID) as never, copy, values: VALUES[ID] }));
    assert.equal(hintOf(out), SIZE_LINES.uniichat(n), `${n}: drawn hint equals today's sentence`);
  }
  for (const n of [96, 90]) {
    const form = await formWith(n);
    const out = html(() => selectRow.ChoiceOutsideRow({ field: form.field(ID) as never, copy: memoryCopy(), values: VALUES[ID] }));
    const options = optionMarks(out);
    const outside = options.find((o) => o.mark === `${ID}#outside`);
    assert.ok(outside, `${n}: an outside stored size is listed as its own option`);
    assert.equal(outside!.label, sizeLabel("uniichat", n), `${n}: its label is today's sizeLabel (range)`);
    assert.equal(outside!.selected, true, `${n}: the outside stored size stays selected`);
    assert.equal(
      options.filter((o) => o.selected).length,
      1,
      `${n}: only the outside option is selected (no declared size is)`,
    );
    assert.equal(hintOf(out), SIZE_LINES.uniichat(n), `${n}: its hint equals today's SIZE_LINES.uniichat sentence exactly`);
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
  assert.equal(hintOf(html(() => selectRow.ChoiceOutsideRow({ field, copy: noHint, values: VALUES[ID] }))), "Static line.");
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
  const out = html(() => screen.PageView({ page, forms: [form], words: screen.words, values: screen.values, rowDrawers: screen.rowDrawers } as never));
  assert.ok(out.includes(`data-item="${ID}#outside"`), "the outside option is drawn");
  assert.ok(out.includes(sizeLabel("uniichat", 96)), "its label is filled from the screen's values");
  assert.ok(out.includes("48–96 KB is about 12,000–24,000 tokens"), "its hint is filled from the screen's values");
  // Without the values prop the outside hint's placeholders throw, naming the setting and placeholder.
  assert.throws(
    () => html(() => screen.PageView({ page, forms: [form], words: screen.words, rowDrawers: screen.rowDrawers } as never)),
    /settings kit: memory\.size-uniichat's outside label needs a value for \{range\}: pass values/,
  );
});


test('item 144: copy.outsideOrder: "numeric" places a stored outside value in numeric order among the declared choices, keeping its #outside mark and label; default appends it', async () => {
  const marksOf = (out: string) => optionMarks(out).map((o) => o.mark);
  const numeric: RowCopy<number> = { ...memoryCopy(), outsideOrder: "numeric" };
  // 96 and 90 sit between 64 and 128: the outside option is drawn there, selected, labelled by the screen's outside template.
  for (const n of [96, 90]) {
    const form = await formWith(n);
    const out = html(() => selectRow.ChoiceOutsideRow({ field: form.field(ID) as never, copy: numeric, values: VALUES[ID] }));
    assert.deepEqual(
      marksOf(out),
      ["16", "32", "64", "outside", "128", "256"].map((k) => `${ID}#${k}`),
      `${n}: the outside option is placed numerically between 64 and 128`,
    );
    const outside = optionMarks(out).find((o) => o.mark === `${ID}#outside`);
    assert.ok(outside, `${n}: the outside option keeps its #outside mark`);
    assert.equal(outside!.label, sizeLabel("uniichat", n), `${n}: its label is the screen's outside template`);
    assert.equal(outside!.selected, true, `${n}: it stays selected`);
    assert.equal(optionMarks(out).filter((o) => o.selected).length, 1, `${n}: only the outside option is selected`);
  }
  // 300 sorts after the last declared choice (256).
  const last = await formWith(300);
  assert.deepEqual(
    marksOf(html(() => selectRow.ChoiceOutsideRow({ field: last.field(ID) as never, copy: numeric, values: VALUES[ID] }))),
    ["16", "32", "64", "128", "256", "outside"].map((k) => `${ID}#${k}`),
    "300 sorts last",
  );
  // No outsideOrder (the default): the declared choices in declaration order, then the outside option (item 24 as before).
  const plain = await formWith(96);
  assert.deepEqual(
    marksOf(html(() => selectRow.ChoiceOutsideRow({ field: plain.field(ID) as never, copy: memoryCopy(), values: VALUES[ID] }))),
    ["16", "32", "64", "128", "256", "outside"].map((k) => `${ID}#${k}`),
    "default appends the outside option",
  );
  // A declared stored value: the declared choices in their order, with no outside option, even with outsideOrder numeric.
  const declared = await formWith(128);
  assert.deepEqual(
    marksOf(html(() => selectRow.ChoiceOutsideRow({ field: declared.field(ID) as never, copy: numeric, values: VALUES[ID] }))),
    SIZES.map((n) => `${ID}#${n}`),
    "declared 128: declared order only",
  );
});
