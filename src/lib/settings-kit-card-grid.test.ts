// Run: pnpm test -- src/lib/settings-kit-card-grid.test.ts
// Item 146: Themes' card grid — CompositeChoice's grid mode (CompositeGrid, own module): a body slot for each option's
// visual body; nested marks (the option element `<field id>#<key>`, the declared keys/body/broken marks, and a
// sub-mark inside the body wrapper); a disabled option with a reason (plain-data template with {error}, filled through
// 101's values) that stays listed, is never picked and is skipped by the keyboard; the grid keyboard as today's Themes
// does it (bffc7920f:src/components/ThemesSettings.tsx:34-45, 117-121, 143-181) with DOM-free index math; R1 checking
// the marks, sub-marks, reasons and roving tab stop.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { setting, type Setting } from "../../shared/settings/declare";
import type { CompositeGridCopy, FieldBinding, FormSpec, Transport } from "../../shared/settings-kit";
import { plainCells } from "./settings-kit/cells";
import { knowDeclarations } from "./settings-kit/declarations";
import { createForm } from "./settings-kit/form";
import { columnsFromTops, gridNextIndex, gridTabStop } from "./settings-kit/grid-keyboard";
import { elementsOf, gridProblems, textOf } from "./settings-kit/r1.test.helper";

// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const { renderToString } = await import("solid-js/web");
const grid = await importSsr(new URL("../components/form/composite-grid.tsx", import.meta.url), (s: string) => import.meta.resolve(s));

const html = (f: () => unknown) =>
  renderToString(f as never)
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");
const attr = (out: string, tag: string, name: string) => new RegExp(`<${tag}[^>]*\\s${name}="([^"]*)"`).exec(out)?.[1];

const followers = [{ context: "decisions", when: "at-once", by: ["server/x.ts"] }] as const;
const GRID_ID = "organizations.r146-grid";
const GRID: Setting<{ id: string }> = setting<{ id: string }>({
  id: GRID_ID,
  kind: "composite",
  label: "Theme",
  default: { id: "dark" },
  store: "baton",
  key: "r146Grid",
  save: "staged",
  followers,
});
knowDeclarations({ [GRID_ID]: GRID });

const COPY: CompositeGridCopy = {
  marks: { keys: "themes.files#keys", body: "themes.files#swatches", broken: "themes.files#broken" },
  disabled: { reason: "We couldn't read this theme. {error}", spoken: ", can't be used" },
  subMarks: ["themes.files#built-in", "themes.files#user-file"],
};
const noTransport: Transport = async () => Response.json({});

async function formOf(initial = { id: "dark" }): Promise<FieldBinding<{ id: string }>> {
  const spec = {
    screen: "organizations",
    label: "Theme",
    save: "staged",
    settings: [GRID_ID],
    read: async () => ({ values: { [GRID_ID]: initial } }),
    write: async (_t: unknown, next: unknown) => ({ ok: true, read: { values: next } }),
  } as unknown as FormSpec<any>;
  const form = createForm(spec, noTransport, plainCells);
  await form.load();
  return form.field(GRID_ID as never) as unknown as FieldBinding<{ id: string }>;
}

const options = (field: FieldBinding<{ id: string }>) => [
  { key: "dark", label: "Default Dark", mark: "themes.files#built-in", value: { id: "dark" }, is: (v: { id: string } | undefined) => v?.id === "dark" },
  {
    key: "mine",
    label: "Mine",
    mark: "themes.files#user-file",
    value: { id: "mine" },
    is: (v: { id: string } | undefined) => v?.id === "mine",
    title: "/home/u/.sova/themes/mine.json",
  },
  { key: "bad", label: "broken.json", error: "Unexpected token", is: () => false },
];
// A plain string body stands in for the theme's swatches/sample (the screen's own render function, item 146 (1)).
const body = (o: { key: string; error?: string }) => (o.error !== undefined ? "" : `Aa 0x1F ${o.key}`);
const render = (field: FieldBinding<{ id: string }>, opts: { copy?: CompositeGridCopy; options?: ReturnType<typeof options> } = {}) =>
  html(() =>
    grid.CompositeGrid({
      field,
      options: opts.options ?? options(field),
      label: "Dark theme",
      copy: opts.copy ?? COPY,
      body,
      legend: "Dark themes",
    }),
  );

describe("item 146(4): the grid keyboard, DOM-free index math (today's Themes behaviour)", () => {
  test("gridTabStop: the checked usable option, else the first usable, else none (one tab stop per list)", () => {
    assert.equal(gridTabStop(3, 1), 1, "checked usable option is the tab stop");
    assert.equal(gridTabStop(3, -1), 0, "no checked option: the first usable");
    assert.equal(gridTabStop(0, -1), -1, "no usable option: no tab stop");
    assert.equal(gridTabStop(2, 5), 0, "a checked index outside the usable list falls back to the first");
  });

  test("gridNextIndex: Left/Right wrap over usable options; Up/Down step one rendered row and stop at the edges; Home/End ends; disabled options are not counted", () => {
    // Three usable options in two columns (rendered row width 2): 0 1 / 2.
    assert.equal(gridNextIndex("ArrowRight", 0, 3, 2), 1, "Right: one card on");
    assert.equal(gridNextIndex("ArrowRight", 2, 3, 2), 0, "Right wraps at the end");
    assert.equal(gridNextIndex("ArrowLeft", 0, 3, 2), 2, "Left wraps at the start");
    assert.equal(gridNextIndex("ArrowDown", 0, 3, 2), 2, "Down: one row on");
    assert.equal(gridNextIndex("ArrowDown", 1, 3, 2), null, "Down at the bottom row stops (stays)");
    assert.equal(gridNextIndex("ArrowDown", 2, 3, 2), null, "Down at the edge stops, never wraps to another column");
    assert.equal(gridNextIndex("ArrowUp", 2, 3, 2), 0, "Up: one row back");
    assert.equal(gridNextIndex("ArrowUp", 0, 3, 2), null, "Up at the top row stops");
    assert.equal(gridNextIndex("ArrowUp", 1, 3, 2), null, "Up from the first row's second card stops");
    assert.equal(gridNextIndex("Home", 2, 3, 2), 0, "Home: first usable");
    assert.equal(gridNextIndex("End", 0, 3, 2), 2, "End: last usable");
    assert.equal(gridNextIndex("ArrowRight", 0, 1, 2), 0, "one usable option: Right stays on it");
    assert.equal(gridNextIndex("ArrowDown", 0, 1, 2), null, "one usable option: Down stops");
    assert.equal(gridNextIndex("Tab", 1, 3, 2), null, "any other key moves nothing");
    assert.equal(gridNextIndex("ArrowRight", 0, 0, 2), null, "no usable options: nothing moves");
  });

  test("columnsFromTops: how many usable cards share the first card's row (today's columnsOf), 1 with no cards, the count on a server render", () => {
    assert.equal(columnsFromTops([10, 10, 10, 50, 50]), 3, "three cards on the first row");
    assert.equal(columnsFromTops([10, 50, 10]), 1, "one card on the first row");
    assert.equal(columnsFromTops([]), 1, "nothing rendered: 1, so Up/Down still mean something");
    assert.equal(columnsFromTops([undefined, undefined, undefined]), 3, "server render: every top is undefined and equal, as today's columnsOf read it");
  });
});

describe("item 146(1)(2)(3): the card grid's options, body slot, nested marks and disabled reason", () => {
  test("renders one radio per usable option, the option element marked <field id>#<key>, the body slot inside the declared body mark with the option's sub-mark, and the broken option listed but disabled with its filled reason", async () => {
    const field = await formOf();
    const out = render(field);
    // The root and the options list: the declared keys mark, a labelled radiogroup.
    assert.match(out, new RegExp(`^<fieldset class="field row-group composite-grid" data-item="${GRID_ID.replace(/\./g, "\\.")}"`));
    assert.match(out, /<div class="choices composite-grid-list" role="radiogroup" aria-label="Dark theme" data-grid-choice="organizations\.r146-grid" data-item="themes\.files#keys">/);
    // The option element carries <field id>#<key>.
    assert.match(out, /<label class="choice composite-grid-card" data-item="organizations\.r146-grid#dark" data-grid-option="dark"/);
    assert.match(out, /<label class="choice composite-grid-card" data-item="organizations\.r146-grid#mine" data-grid-option="mine" title="\/home\/u\/\.sova\/themes\/mine\.json"/);
    // Body slot inside the declared body mark (#swatches), with the option's declared sub-mark (#built-in / #user-file).
    const darkCard = elementsOf(out, "organizations.r146-grid#dark")[0] ?? "";
    const swatches = elementsOf(darkCard, "themes.files#swatches")[0] ?? "";
    assert.ok(swatches.length > 0, "the body wrapper carries the declared swatches mark");
    assert.ok(swatches.includes('data-item="themes.files#built-in"'), "the built-in sub-mark is inside the swatches wrapper");
    assert.ok(textOf(swatches).includes("Aa 0x1F dark"), "the body slot's own drawing is inside the wrapper");
    const mineCard = elementsOf(out, "organizations.r146-grid#mine")[0] ?? "";
    assert.ok((elementsOf(mineCard, "themes.files#swatches")[0] ?? "").includes('data-item="themes.files#user-file"'));
    // Roving tab stop: the checked option's radio has tabindex 0, the other usable radio -1.
    const darkRadio = /<input\b[^>]*type="radio"[^>]*>/.exec(darkCard)![0];
    const mineRadio = /<input\b[^>]*type="radio"[^>]*>/.exec(mineCard)![0];
    assert.equal(attr(darkRadio, "input", "tabindex"), "0");
    assert.equal(attr(mineRadio, "input", "tabindex"), "-1");
    assert.match(darkRadio, /\schecked(?:=""|\s|\/|>)/);
    // The broken option stays listed: its option element carries its mark, the declared broken mark contains the
    // reason words (the template filled with its error) and the spoken suffix, and it has no radio.
    const broken = elementsOf(out, "organizations.r146-grid#bad")[0] ?? "";
    assert.ok(broken.length > 0, "the broken option is still listed");
    assert.match(broken, /data-grid-option="bad"/);
    const brokenMark = elementsOf(broken, "themes.files#broken")[0] ?? "";
    assert.ok(brokenMark.length > 0, "the broken content carries the declared broken mark");
    assert.ok(textOf(brokenMark).includes("We couldn't read this theme. Unexpected token"), `the reason is the declared template filled: ${textOf(brokenMark)}`);
    assert.ok(textOf(broken).includes(", can't be used"), "the spoken suffix is drawn (visually hidden today)");
    assert.ok(!/<input\b[^>]*type="radio"/.test(broken), "a disabled option has no radio (skipped by the keyboard)");
    // Picking another option moves the check and the one tab stop.
    field.pick({ id: "mine" });
    const out2 = render(field);
    const card = elementsOf(out2, "organizations.r146-grid#mine")[0] ?? "";
    assert.equal(attr(/<input\b[^>]*type="radio"[^>]*>/.exec(card)![0], "input", "tabindex"), "0");
    assert.ok(textOf(elementsOf(out2, "organizations.r146-grid#dark")[0] ?? "").includes("Default Dark"));
  });

  test("a disabled option's reason is filled through 101's values: a missing placeholder throws naming the option and placeholder; no declared reason throws", async () => {
    const field = await formOf();
    const badCopy: CompositeGridCopy = { ...COPY, disabled: { reason: "Broken: {error} ({where})" } };
    assert.throws(() => render(field, { copy: badCopy }), /organizations\.r146-grid#bad's disabled reason needs a value for \{where\}: pass values/);
    const withValues = options(field);
    (withValues[2] as { reasonValues?: Record<string, string> }).reasonValues = { where: "on disk" };
    assert.ok(textOf(render(field, { copy: badCopy, options: withValues })).includes("Broken: Unexpected token (on disk)"));
    assert.throws(() => render(field, { copy: { ...COPY, disabled: undefined } }), /organizations\.r146-grid#bad is disabled and the grid names no reason copy/);
  });
});

describe("item 146: R1 checks the grid's marks, sub-marks, disabled reasons and roving tab stop", () => {
  const page = {
    screen: "themes",
    sections: [
      {
        id: "dark-themes",
        title: "Dark themes",
        items: [{ editor: "dark-themes", settings: [GRID_ID], copy: { grid: COPY } }],
      },
    ],
  } as never;
  const region = (out: string) => `<div data-editor="dark-themes">${out}</div>`;
  test("a sound grid passes; a wrong option mark, a missing body mark, an undeclared sub-mark, a missing broken mark, wrong reason words, two tab stops, no declared copy and an undrawn sub-mark are each red", async () => {
    const field = await formOf();
    const good = render(field);
    assert.deepEqual(gridProblems("themes", page, [region(good)]), []);
    // Wrong option element mark.
    const wrongMark = good.replace('data-item="organizations.r146-grid#dark"', 'data-item="whatever"');
    assert.ok(gridProblems("themes", page, [region(wrongMark)]).some((p) => p.includes('organizations.r146-grid#dark: its option element carries "whatever"')));
    // Missing declared body mark.
    const noBody = good.replace(' data-item="themes.files#swatches"', "");
    assert.ok(gridProblems("themes", page, [region(noBody)]).some((p) => p.includes("no declared body mark themes.files#swatches")));
    // Undeclared sub-mark inside the body wrapper.
    const undeclaredSub = good.replace('data-item="themes.files#built-in"', 'data-item="themes.files#surprise"');
    assert.ok(gridProblems("themes", page, [region(undeclaredSub)]).some((p) => p.includes('its body carries "themes.files#surprise", which the declared sub-marks')));
    // Missing broken mark.
    const noBroken = good.replace(' data-item="themes.files#broken"', "");
    assert.ok(gridProblems("themes", page, [region(noBroken)]).some((p) => p.includes("no declared broken mark themes.files#broken")));
    // Wrong disabled reason words.
    const wrongReason = good.replace("We couldn&#39;t read this theme. Unexpected token", "Boom").replace("We couldn't read this theme. Unexpected token", "Boom");
    assert.ok(gridProblems("themes", page, [region(wrongReason)]).some((p) => p.includes("its disabled reason isn't the declared words")));
    // Two tab stops.
    const twoStops = good.replace('tabindex="-1"', 'tabindex="0"');
    assert.ok(gridProblems("themes", page, [region(twoStops)]).some((p) => p.includes("2 of its 2 usable radios are tab stops")));
    // No declared copy in the page editor.
    const bare = { screen: "themes", sections: [{ id: "dark-themes", items: [{ editor: "dark-themes", settings: [GRID_ID] }] }] } as never;
    assert.ok(gridProblems("themes", bare, [region(good)]).some((p) => p.includes("declares no grid copy (copy.grid)")));
    // A declared sub-mark drawn in no option body.
    const extraSub = { screen: "themes", sections: [{ id: "dark-themes", items: [{ editor: "dark-themes", settings: [GRID_ID], copy: { grid: { ...COPY, subMarks: [...COPY.subMarks!, "themes.files#never"] } } }] }] } as never;
    assert.ok(gridProblems("themes", extraSub, [region(good)]).some((p) => p.includes("the declared sub-mark themes.files#never is drawn in no option body")));
  });
});

describe("item 149: the grid's keydown prevents the native radio move at every edge (THM-011)", () => {
  // A keydown as the grid's handler gets it: the key, the focused radio's data-grid-index and preventDefault().
  const ev = (k: string, index: number) => {
    let prevented = 0;
    const e = { key: k, target: { dataset: { gridIndex: String(index) } }, preventDefault: () => void prevented++ };
    return { e, prevented: () => prevented > 0 };
  };
  const press = (k: string, index: number, count = 3, columns = 2) => {
    const x = ev(k, index);
    const to = grid.gridKeyDown(x.e, count, columns);
    return { to, prevented: x.prevented() };
  };
  test("top and bottom edges: Up/Down stop (to null) AND preventDefault, so the native radio group does not move the pick", () => {
    assert.deepEqual(press("ArrowUp", 0), { to: null, prevented: true }, "top row, first card");
    assert.deepEqual(press("ArrowUp", 1), { to: null, prevented: true }, "top row, second card");
    assert.deepEqual(press("ArrowDown", 2), { to: null, prevented: true }, "bottom row");
    assert.deepEqual(press("ArrowDown", 1), { to: null, prevented: true }, "top row's right card: Down would pass the 3 options");
    assert.deepEqual(press("ArrowDown", 0, 1), { to: null, prevented: true }, "one option: Down stays and is prevented");
    assert.deepEqual(press("ArrowUp", 0, 1), { to: null, prevented: true }, "one option: Up stays and is prevented");
  });
  test("left and right ends: Left/Right wrap as 146 says and are prevented too (no native fallthrough anywhere)", () => {
    assert.deepEqual(press("ArrowLeft", 0), { to: 2, prevented: true }, "left end wraps to the last");
    assert.deepEqual(press("ArrowRight", 2), { to: 0, prevented: true }, "right end wraps to the first");
    assert.deepEqual(press("ArrowLeft", 0, 1), { to: 0, prevented: true }, "one option: Left stays and is prevented");
    assert.deepEqual(press("ArrowRight", 0, 1), { to: 0, prevented: true }, "one option: Right stays and is prevented");
    assert.deepEqual(press("ArrowLeft", 2), { to: 1, prevented: true }, "Left steps one and prevents");
    assert.deepEqual(press("ArrowRight", 0), { to: 1, prevented: true }, "Right steps one and prevents");
  });
  test("every other key is left alone: Tab and letters never preventDefault; Home/End move and prevent; no usable option still prevents arrows", () => {
    assert.deepEqual(press("Tab", 1), { to: null, prevented: false }, "Tab moves focus natively");
    assert.deepEqual(press("a", 1), { to: null, prevented: false }, "a letter is no grid key");
    assert.deepEqual(press("Home", 2), { to: 0, prevented: true });
    assert.deepEqual(press("End", 0), { to: 2, prevented: true });
    assert.deepEqual(press("ArrowUp", 0, 0), { to: null, prevented: true }, "no usable options: Up prevented");
    assert.deepEqual(press("ArrowLeft", 0, 0), { to: null, prevented: true }, "no usable options: Left prevented");
    // A key event whose target is not a grid radio (no data-grid-index) is not touched.
    let prevented = 0;
    assert.equal(grid.gridKeyDown({ key: "ArrowUp", target: null, preventDefault: () => void prevented++ }, 3, 2), null);
    assert.equal(prevented, 0);
  });
});
