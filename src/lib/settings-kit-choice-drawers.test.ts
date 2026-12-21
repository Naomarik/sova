// Run: pnpm test -- src/lib/settings-kit-choice-drawers.test.ts
// Choice rows that leave the shared page chunk: copy.choicesFrom over the screen's CHOICE_FROM_DRAWER and the
// form's live choicesNow provider (item 67), the select and optionsFrom drawers plus the shared page chunk's 17 KB
// budget check (item 147), and item 183's review pins — ChoiceFromRow's select/cards drawings matching the kit and
// General's update-from helpers living in General's forms module.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { DynamicChoice, FormRead, FormSpec, Page, PartSpec, Transport, Values, WriteAnswer, FieldBinding, FormBinding } from "../../shared/settings-kit";
import { createForm, type FormOptions } from "./settings-kit/form";
import { plainCells } from "./settings-kit/cells";
import { choicesFromDrawnProblems, drawNamedStates, loadR1Screen } from "./settings-kit/r1.test.helper";
import "./settings-kit/all-declarations.test.helper";
import { randomBytes } from "node:crypto";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setting, type Setting } from "../../shared/settings/declare";
import { knowDeclarations } from "./settings-kit/declarations";
import { sharedPageBudgetCheck, sharedPageBudgetProblem, sharedPageChunk, sharedPageSourceModules, SHARED_PAGE_BUDGET_BYTES, SHARED_PAGE_MODULE } from "./settings-kit/page-budget";
import { optionsFromField } from "./settings-kit/options-from";
import { fileURLToPath } from "node:url";
import type { View } from "../components/form/page";
import { bindForTest } from "./settings-kit/testing.test.helper";

// ── item 67: copy.choicesFrom ──
{
const { renderToString } = await import("solid-js/web");
const html = (f: () => unknown) =>
  renderToString(f as never)
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");

const fixture = new URL("./settings-kit/choice-from-fixture.test.helper.tsx", import.meta.url);
const row = await loadR1Screen("alignment", {
  component: fixture,
  words: "FROM_WORDS",
  views: "FROM_VIEWS",
  rowDrawers: "FROM_DRAWERS",
  options: "FROM_OPTIONS",
  states: "FROM_STATES",
});
const noTransport: Transport = async () => Response.json({});

/** A staged form spec over alignment.style (or one setting) with its live choices provided by `choicesNow`. */
function styleSpec(withProvider = true): FormSpec<"alignment.style"> {
  const spec: FormSpec<"alignment.style"> = {
    screen: "alignment",
    label: "Alignment",
    save: "staged",
    settings: ["alignment.style"],
    choicesFrom: ["alignment.style"],
    read: async (): Promise<FormRead<"alignment.style">> => ({ values: { "alignment.style": "pm" } }),
    write: async (_t: Transport, next: Values<"alignment.style">): Promise<WriteAnswer<"alignment.style">> => ({ ok: true, read: { values: next } }),
  };
  return spec;
}

const liveOptions = (live: readonly (string | number | null)[] | undefined): FormOptions => ({ choicesNow: (id) => (id === "alignment.style" ? live : undefined) });

test("item 67: PageView routes a choice row with copy.choicesFrom to rowDrawers.choicesFrom; a missing drawer throws naming the prop and the setting", async () => {
  const spec = styleSpec();
  const form = createForm(spec, noTransport, plainCells, row.options!(spec as FormSpec<any>, () => []));
  await form.load();
  const page = { screen: "alignment", sections: [{ id: "x", items: [{ row: "alignment.style", copy: { choicesFrom: "offers" } }] }] } as unknown as Page<"alignment">;
  assert.throws(
    () => html(() => row.PageView({ page, forms: [form], words: row.words, views: row.views })),
    /PageView needs rowDrawers\.choicesFrom for alignment\.style/,
    "no silent cards for a row asking its choices from a view: the missing drawer names the prop and the setting",
  );
  const out = html(() => row.PageView({ page, forms: [form], words: row.words, views: row.views, rowDrawers: row.rowDrawers }));
  assert.match(out, /<label class="choice" data-item="alignment\.style#pm">/, "the pm card is drawn from the view's list");
  assert.match(out, /data-item="alignment\.style#simplified">/, "the simplified card is drawn from the view's list");
  assert.match(out, /Project manager/);
  assert.match(out, /Plans as a project manager\./, "the DynamicChoice's hint is the card's description");
});

test("item 67: a choicesFrom name the page draws as no view throws naming screen and name; a bound fact's name is refused", async () => {
  const spec = styleSpec();
  const form = createForm(spec, noTransport, plainCells, row.options!(spec as FormSpec<any>, () => []));
  await form.load();
  const page = (name: string) => ({ screen: "alignment", sections: [{ id: "x", items: [{ row: "alignment.style", copy: { choicesFrom: name } }] }] }) as unknown as Page<"alignment">;
  assert.throws(
    () => html(() => row.PageView({ page: page("nope"), forms: [form], words: row.words, views: row.views, rowDrawers: row.rowDrawers })),
    /settings kit: alignment's page names the view nope for choicesFrom, which the screen doesn't draw/,
  );
  const { SETTINGS } = await import("../../shared/settings/index");
  // A fact binding is not a view: its name is refused, naming it, never read as a choice list.
  const realFact = { decl: SETTINGS["general.version"], text: () => "v0.19.0", loading: () => false, error: () => null };
  assert.throws(
    () => html(() => row.PageView({ page: page("general.version"), forms: [form], words: row.words, views: row.views, facts: { "general.version": realFact }, rowDrawers: row.rowDrawers })),
    /settings kit: alignment's choicesFrom general\.version is a fact, not a view returning DynamicChoice\[\]/,
  );
});

test("item 67: named states draw the view's list labels, an empty list draws none, and a stored outside value shows its raw text selected; R1's check passes on each state", async () => {
  const spec = styleSpec();
  const page = { screen: "alignment", sections: [{ id: "x", items: [{ row: "alignment.style", copy: { choicesFrom: "offers" } }] }] } as unknown as Page<"alignment">;
  const named = await drawNamedStates(row, page, [spec], html);
  const byName = (n: string) => named.find((s) => s.name === n)!;
  const sourceOf = (viewsOf: typeof row.views) => (name: string): readonly DynamicChoice[] | null => {
    const draw = viewsOf?.[name] as (() => unknown) | undefined;
    const v = draw?.();
    return Array.isArray(v) ? (v as readonly DynamicChoice[]) : null;
  };
  const targetOf = (value: unknown) => [{ id: "alignment.style", name: "offers", value }];
  // Loading/empty: no list label is drawn; the stored "pm" is outside the empty list, shown raw and selected.
  const loading = byName("loading");
  assert.doesNotMatch(loading.out, /Project manager|Simplified/, "an empty list draws none of the view's labels");
  assert.match(loading.out, /data-item="alignment\.style#outside"/);
  assert.match(loading.out, /data-item="alignment\.style#outside">[\s\S]*?<span class="choice-title"[^>]*>pm<\/span>/, "the stored value outside the list is labelled by its raw text");
  assert.match(loading.out, /data-item="alignment\.style#outside">[\s\S]*?<input[^>]*checked/);
  assert.deepEqual(choicesFromDrawnProblems(targetOf("pm"), loading.out, sourceOf(loading.views ?? row.views)), []);
  // Outside value: the list's "Simplified" is drawn and the stored "pm" sits beside it, raw and selected.
  const outside = byName("outside value");
  assert.match(outside.out, /data-item="alignment\.style#simplified">[\s\S]*?Simplified/);
  assert.match(outside.out, /data-item="alignment\.style#outside">[\s\S]*?choice-title"[^>]*>pm<\/span>/);
  assert.match(outside.out, /data-item="alignment\.style#outside">[\s\S]*?<input[^>]*checked/);
  assert.match(outside.out, /data-item="alignment\.style#simplified">[\s\S]*?<input(?![^>]*checked)/, "the list option isn't selected");
  assert.deepEqual(choicesFromDrawnProblems(targetOf("pm"), outside.out, sourceOf(outside.views ?? row.views)), []);
});

test("item 67: the form's choicesNow provider holds a choicesFrom setting's live picks: a live pick is taken, outside is refused in the field's words, saved outside stays pickable", async () => {
  const spec = styleSpec();
  const form = createForm(spec, noTransport, plainCells, liveOptions(["simplified", "default"]));
  await form.load();
  const field = form.field("alignment.style");
  field.pick("simplified");
  assert.equal(field.value(), "simplified", "a live value is picked");
  assert.ok(field.dirty());
  assert.throws(() => field.pick("bogus" as never), /alignment\.style has no choice "bogus"/, "a value outside the live list is refused in the field's own words");
  // The stored value outside the live list stays pickable (a select showing an outside stored value can re-pick it).
  field.pick("pm");
  assert.equal(field.value(), "pm", "the saved value is kept even outside the live list");
});

test("item 67: a choicesFrom declaration without the provider throws when the form is made or the part is bound; a provider that answers none at pick time fails closed", async () => {
  for (const [settings, bad] of [
    [["alignment.style", "alignment.visuals"], "alignment.visuals"],
    [["alignment.style"], "alignment.nope"],
  ] as const) {
    assert.throws(
      () => createForm({ ...styleSpec(), settings, choicesFrom: [bad] } as never, noTransport, plainCells, liveOptions(["simplified"])),
      new RegExp(`${bad.replace(/\./g, "\\.")}: not a choice`),
      `${bad}: a choicesFrom entry that isn't a choice setting of the form is refused`,
    );
  }
  const spec = styleSpec(false);
  assert.throws(() => createForm(spec, noTransport, plainCells), /alignment\.style: choicesNow/);
  const missing = createForm(styleSpec(), noTransport, plainCells, { choicesNow: () => undefined });
  await missing.load();
  assert.throws(() => missing.field("alignment.style").pick("simplified"), /alignment\.style has no choice "simplified"/);
});

test("item 67: createForm refuses a choicesFrom entry that isn't a choice setting of that form", () => {
  const nonChoice: FormSpec<"alignment.style" | "alignment.visuals"> = {
    screen: "alignment",
    label: "Alignment",
    save: "staged",
    settings: ["alignment.style", "alignment.visuals"],
    choicesFrom: ["alignment.style", "alignment.visuals"],
    read: async () => ({ values: { "alignment.style": "pm", "alignment.visuals": false } }),
    write: async (_t, next) => ({ ok: true, read: { values: next } }),
  };
  assert.throws(
    () => createForm(nonChoice, noTransport, plainCells, liveOptions(["simplified"])),
    /alignment\.visuals: not a choice/,
    "a non-choice setting of the form is refused at createForm, never silently accepted",
  );
  // An id that isn't a setting of the form at all is refused the same way.
  const stranger = { ...styleSpec(), choicesFrom: ["alignment.nope"] } as never;
  assert.throws(() => createForm(stranger, noTransport, plainCells, liveOptions(["simplified"])), /alignment\.nope: not a choice/);
  // A choice setting of the form is accepted.
  assert.doesNotThrow(() => createForm(styleSpec(), noTransport, plainCells, liveOptions(["simplified"])));
});

test("item 67: a choice part declared choicesFrom takes its live picks from the form's choicesNow; saving writes the picked value", async () => {
  const TAG: PartSpec<{ kind: string; tag?: string }, string> = {
    key: "tag",
    label: "Release",
    kind: "choice",
    choices: [],
    choicesFrom: "offers",
    read: (w) => (w?.kind === "release" ? (w.tag ?? "") : ""),
    toValue: (_, tag) => ({ kind: "release", tag }),
  };
  const writes: unknown[] = [];
  let stored: Record<string, unknown> = { "general.update-source": { kind: "release", tag: "v0.19.0" } };
  const spec: FormSpec<"general.update-source"> = {
    screen: "general",
    label: "Updates",
    save: "staged",
    settings: ["general.update-source"],
    read: async () => ({ values: { ...stored } as never }),
    write: async (_t, next) => {
      writes.push(next["general.update-source"]);
      stored = { ...(next as Record<string, unknown>) };
      return { ok: true, read: { values: next } };
    },
  };
  let live = ["v0.19.0", "v0.18.2"];
  const form = createForm(spec, noTransport, plainCells, { choicesNow: (id) => (id === "general.update-source#tag" ? live : undefined) });
  await form.load();
  const tag = form.part("general.update-source", TAG);
  assert.equal(tag.decl.id, "general.update-source#tag");
  assert.equal(tag.decl.choicesFrom, "offers", "the part's handle says which view its choices come from");
  assert.equal(tag.value(), "v0.19.0");
  tag.pick("v0.18.2");
  assert.equal(tag.value(), "v0.18.2", "a live pick is taken");
  assert.throws(() => tag.pick("v0.10.0"), /general\.update-source#tag has no choice "v0\.10\.0"/, "a pick outside the live list is refused in the field's own words");
  const saved = await form.save();
  assert.equal(saved.status, "saved");
  assert.deepEqual(writes, [{ kind: "release", tag: "v0.18.2" }], "Save writes the picked live value");
  assert.deepEqual(stored["general.update-source"], { kind: "release", tag: "v0.18.2" });
  // The live list moves on: a value no longer live is refused, while the stored one stays pickable.
  live = ["v0.20.0"];
  assert.throws(() => tag.pick("v0.19.0"), /has no choice "v0\.19\.0"/, "a value that dropped out of the live list is refused");
  tag.pick("v0.18.2");
  assert.equal(tag.value(), "v0.18.2", "the stored value is kept");
  // A stored value outside the live list stays pickable.
  stored = { "general.update-source": { kind: "release", tag: "v0.16.0" } };
  await form.load();
  tag.pick("v0.16.0");
  assert.equal(tag.value(), "v0.16.0", "a stored value outside the live list is kept pickable");
  // Without the provider, binding the part throws naming the part and its view.
  const bare = createForm(spec, noTransport, plainCells);
  await bare.load();
  assert.throws(() => bare.part("general.update-source", TAG), /general\.update-source#tag: choicesNow/);
});
}

// ── item 147: select drawer and page budget ──
{
// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const { renderToString } = await import("solid-js/web");
const ssr = (url: URL) => importSsr(url, (s: string) => import.meta.resolve(s));
const rows = await ssr(new URL("../components/form/rows.tsx", import.meta.url));
const buttons = await ssr(new URL("../components/form/button-row.tsx", import.meta.url));
const selectRow = await ssr(new URL("../components/form/choice-select.tsx", import.meta.url));
const optionsFromRow = await ssr(new URL("../components/form/choice-options-from.tsx", import.meta.url));
const cardsRow = await ssr(new URL("../components/form/choice-cards.tsx", import.meta.url));
const pageViewMod = await ssr(new URL("../components/form/page.tsx", import.meta.url));

const html = (f: () => unknown) =>
  renderToString(f as never)
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");
const noTransport: Transport = async () => Response.json({});
const followers = [{ context: "decisions", when: "at-once", by: ["server/x.ts"] }] as const;

const CHOICE_ID = "organizations.r147-choice";
const SETS_ID = "organizations.r147-sets";
const PICK_ID = "organizations.r147-pick";
const CHOICE: Setting<"a" | "b"> = setting<"a" | "b">({ id: CHOICE_ID, kind: "choice", label: "Pick", choices: ["a", "b"], default: "a", store: "baton", key: "r147Choice", save: "staged", followers });
const SETS: Setting<{ id: string; name: string }[]> = setting<{ id: string; name: string }[]>({
  id: SETS_ID,
  kind: "composite",
  label: "Sets",
  default: [{ id: "one", name: "One" }],
  store: "baton",
  key: "r147Sets",
  save: "staged",
  followers,
});
const PICK: Setting<{ id: string; name: string } | null> = setting<{ id: string; name: string } | null>({
  id: PICK_ID,
  kind: "choice",
  label: "Set",
  optionsFrom: { setting: SETS_ID, key: "id", label: "name" },
  default: null,
  store: "baton",
  key: "r147Pick",
  save: "staged",
  followers,
});
knowDeclarations({ [CHOICE_ID]: CHOICE, [SETS_ID]: SETS, [PICK_ID]: PICK });

async function formOf(ids: readonly string[], values: Record<string, unknown>): Promise<FormBinding<any>> {
  const spec = {
    screen: "organizations",
    label: "Test",
    save: "staged",
    settings: ids,
    ...(ids.includes(PICK_ID) ? { optionsFrom: optionsFromField } : {}),
    read: async () => ({ values }),
    write: async (_t: unknown, next: unknown) => ({ ok: true, read: { values: next } }),
  } as unknown as FormSpec<any>;
  const form = createForm(spec, noTransport, plainCells);
  await form.load();
  return form;
}
const WORDS = { readFailed: "Couldn't read the test settings." } as never;

test("item 147: a page select choice row without rowDrawers.select throws naming the prop; with CHOICE_SELECT_DRAWER it draws the select and its outside option from values", async () => {
  const form = await formOf([CHOICE_ID], { [CHOICE_ID]: "a" });
  const page = { screen: "organizations", sections: [{ id: "x", items: [{ row: CHOICE_ID, copy: { as: "select", hint: "Static.", choices: { a: { label: "Ay" }, b: { label: "Bee" } } } }] }] } as never;
  assert.throws(() => html(() => pageViewMod.PageView({ page, forms: [form], words: WORDS } as never)), /PageView needs rowDrawers\.select for organizations\.r147-choice/);
  const out = html(() => pageViewMod.PageView({ page, forms: [form], words: WORDS, rowDrawers: { select: selectRow.CHOICE_SELECT_DRAWER } } as never));
  assert.match(out, /<select class="select" id="setting-organizations\.r147-choice"/);
  assert.match(out, /<option value="a" data-item="organizations\.r147-choice#a" selected>Ay<\/option>/);
  assert.match(out, /<option value="b" data-item="organizations\.r147-choice#b">Bee<\/option>/);
});

test("item 147: a page optionsFrom choice row needs rowDrawers.select too (throws without it) and draws the source's options through CHOICE_SELECT_DRAWER", async () => {
  const form = await formOf([SETS_ID, PICK_ID], { [SETS_ID]: [{ id: "one", name: "One" }, { id: "two", name: "Two" }], [PICK_ID]: null });
  const page = { screen: "organizations", sections: [{ id: "x", items: [{ row: PICK_ID, copy: { as: "select", hint: "Pick a set." } }] }] } as never;
  assert.throws(() => html(() => pageViewMod.PageView({ page, forms: [form], words: WORDS } as never)), /PageView needs rowDrawers\.select for organizations\.r147-pick/);
  const out = html(() => pageViewMod.PageView({ page, forms: [form], words: WORDS, rowDrawers: { select: optionsFromRow.CHOICE_OPTIONS_FROM_DRAWER } } as never));
  assert.match(out, /<option value="one" data-item="organizations\.r147-pick#one">One<\/option>/);
  assert.match(out, /<option value="two" data-item="organizations\.r147-pick#two">Two<\/option>/);
});

test("item 147: ChoiceRow itself draws static cards only and throws (no silent fallback) when asked for a select or an optionsFrom row", async () => {
  const form = await formOf([SETS_ID, PICK_ID], { [SETS_ID]: [{ id: "one", name: "One" }], [PICK_ID]: null });
  const field = form.field(PICK_ID as never) as unknown as FieldBinding<{ id: string; name: string } | null>;
  assert.throws(() => html(() => rows.ChoiceRow({ field, copy: { as: "select" } } as never)), /is a choice-select row: pass CHOICE_SELECT_DRAWER/);
  assert.throws(() => html(() => rows.ChoiceRow({ field, copy: { hint: "Card." } } as never)), /is a choice-select row: pass CHOICE_SELECT_DRAWER/);
  // The drawer's card path draws the same source options as cards.
  const cards = html(() => cardsRow.ChoiceCardsRow({ field, copy: { hint: "Card." } } as never));
  assert.match(cards, /<label class="choice" data-item="organizations\.r147-pick#one"/);
});

test("item 147: the shared page closure's 17 KB budget is recorded in one place and its check warns, naming each chunk and its size, when over (report-only)", () => {
  assert.equal(SHARED_PAGE_BUDGET_BYTES, 17 * 1024);
  const graph = {
    "/assets/index.js": { module: "index.html" },
    "/assets/page-abc.js": { module: null, modules: ["src/components/form/rows.tsx", SHARED_PAGE_MODULE] },
    "/assets/other.js": { module: "src/x.ts", modules: ["src/x.ts"] },
  };
  assert.deepEqual(sharedPageChunk(graph), { file: "/assets/page-abc.js", modules: ["src/components/form/rows.tsx", SHARED_PAGE_MODULE] });
  assert.equal(sharedPageChunk({ "/assets/a.js": { module: "src/x.ts" } }), null, "an old manifest without modules finds none");
  assert.equal(sharedPageBudgetProblem([{ file: "/assets/page-abc.js", gzipBytes: 15_500 }]), null, "under budget passes");
  assert.equal(sharedPageBudgetProblem([{ file: "/assets/page-abc.js", gzipBytes: SHARED_PAGE_BUDGET_BYTES }]), null, "at the budget passes");
  const msg = sharedPageBudgetProblem([{ file: "/assets/page-abc.js", gzipBytes: 17_451 }]) ?? "";
  assert.ok(msg.includes("/assets/page-abc.js 17.04 KB (17451 bytes)"), `names the chunk and its size: ${msg}`);
  assert.ok(msg.includes("17.04 KB gzipped (17451 bytes)"), `names the total: ${msg}`);
  assert.ok(msg.includes("17 KB"), `names the budget: ${msg}`);
  // The check on a scratch dist: over-budget warns and passes (report-only), under-budget passes, a manifest with no modules is not measured.
  const dir = mkdtempSync(join(tmpdir(), "kit-147-"));
  try {
    mkdirSync(join(dir, "assets"), { recursive: true });
    writeFileSync(join(dir, "assets", "page-big.js"), randomBytes(40_000));
    writeFileSync(join(dir, "assets", "sova-chunks.json"), JSON.stringify({ graph: { "/assets/page-big.js": { module: null, modules: sharedPageSourceModules() } } }));
    const warnings: string[] = [];
    const originalWarn = console.warn;
    console.warn = (...args: unknown[]) => warnings.push(args.map(String).join(" "));
    try {
      assert.equal(sharedPageBudgetCheck(dir), true, "a big shared page chunk warns (report-only) and passes");
    } finally {
      console.warn = originalWarn;
    }
    const warning = warnings.join("\n");
    assert.match(warning, /warning \(report-only by the user's ruling\)/, `prints a warning line: ${warning}`);
    assert.ok(warning.includes("/assets/page-big.js"), `keeps the printed figures: ${warning}`);
    assert.ok(warning.includes("17 KB"), `names the budget: ${warning}`);
    writeFileSync(join(dir, "assets", "page-big.js"), "x");
    assert.equal(sharedPageBudgetCheck(dir), true, "a small one passes");
    writeFileSync(join(dir, "assets", "sova-chunks.json"), JSON.stringify({ graph: { "/assets/page-big.js": { module: "src/x.ts" } } }));
    assert.equal(sharedPageBudgetCheck(dir), false, "a manifest listing no modules fails closed (the guard can't find the page chunk)");
    writeFileSync(join(dir, "assets", "sova-chunks.json"), JSON.stringify({ graph: { "/assets/page-big.js": { module: null, modules: ["src/x.ts"] } } }));
    assert.equal(sharedPageBudgetCheck(dir), false, "a manifest whose chunks hold no shared page module fails closed");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
}

// ── item 183: choice-from review pins ──
{
const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const { renderToString } = await import("solid-js/web");
const parity = await importSsr(new URL("./settings-kit/choice-from-parity.test.helper.tsx", import.meta.url), (s: string) => import.meta.resolve(s));

const html = (f: () => unknown) =>
  renderToString(f as never)
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");

const keyOf = (value: unknown): string => (value === null ? "null" : String(value));
const OFFERS: readonly DynamicChoice[] = [
  { value: "pm", label: "Project manager", hint: "Plans as a project manager." },
  { value: "simplified", label: "Simplified" },
];

// A widened View admits a choicesFrom view's DynamicChoice[] answer (page.tsx's View type).
const choicesFromView: View = () => OFFERS;

/** ChoiceSelectSurface's drawing of the same view list ChoiceFromRow selects over (the parity reference). */
function reference(field: any, copy: any, offers: readonly DynamicChoice[]) {
  const offered = () => {
    const list: { choice: DynamicChoice; outside: boolean }[] = offers.map((choice) => ({ choice, outside: false }));
    const v = field.value();
    if (v !== undefined && !list.some((o) => Object.is(o.choice.value, v))) list.push({ choice: { value: v, label: keyOf(v) }, outside: true });
    return list;
  };
  return html(() =>
    parity.ChoiceSelectSurface({
      field,
      copy,
      options: () =>
        offered().map((o) => ({
          key: keyOf(o.choice.value),
          mark: `alignment.style#${o.outside ? "outside" : keyOf(o.choice.value)}`,
          label: o.choice.label,
          selected: Object.is(field.value(), o.choice.value),
        })),
      onPick: () => {},
      hint: () => offered().find((o) => Object.is(o.choice.value, field.value()))?.choice.hint ?? copy?.hint,
      stateKey: () => (field.value() === undefined ? undefined : keyOf(field.value())),
    } as never),
  );
}

test("item 183 review: ChoiceFromRow's inlined select path draws exactly what ChoiceSelectSurface draws over the same field, list, hint and marks", async () => {
  for (const stored of ["pm", "legacy"]) {
    const field = await bindForTest("alignment.style", { stored: stored as never });
    const copy = { choicesFrom: "offers", as: "select", hint: "Pick the style." } as const;
    const page = { forms: [field.form], views: { offers: () => OFFERS } } as never;
    const out = html(() => parity.ChoiceFromRow({ field, copy: copy as never, page }));
    assert.equal(out, reference(field, { as: "select", hint: "Pick the style." }, OFFERS), `stored ${stored}: the select path matches choice-select's drawing`);
    assert.equal(out.includes("alignment.style#outside"), stored === "legacy", `stored ${stored}: the outside option is marked only when the stored value is outside the list`);
  }
  // A row with a problem draws the same error mark and description through both.
  const field = await bindForTest("alignment.style", { stored: "pm" });
  const bad = { ...field, problem: () => "Pick a style." } as never;
  const copy = { choicesFrom: "offers", as: "select" } as const;
  const page = { forms: [field.form], views: { offers: () => OFFERS } } as never;
  assert.equal(html(() => parity.ChoiceFromRow({ field: bad, copy: copy as never, page })), reference(bad, { as: "select" }, OFFERS));
});

test("item 183: a choicesFrom row declaring byState fails closed at mount with a named error (cards and select)", async () => {
  const field = await bindForTest("alignment.style", { stored: "pm" });
  const page = { forms: [field.form], views: { offers: () => OFFERS } } as never;
  const byState = { pm: "Project manager" };
  assert.throws(
    () => html(() => parity.ChoiceFromRow({ field, copy: { choicesFrom: "offers", byState } as never, page })),
    /alignment: alignment\.style is a choicesFrom row; byState isn't supported/,
  );
  assert.throws(
    () => html(() => parity.ChoiceFromRow({ field, copy: { choicesFrom: "offers", as: "select", byState } as never, page })),
    /alignment: alignment\.style is a choicesFrom row; byState isn't supported/,
  );
});

test("item 183 review: the cards path draws through the kit's ChoiceRow, and choice-from pulls no choice-select chunk", async () => {
  const src = read("src/components/form/choice-from.tsx");
  assert.doesNotMatch(src, /from "\.\/choice-select"/, "choice-from no longer pulls choice-select (its select path is inlined)");
  assert.match(src, /import \{[^}]*\bChoiceRow\b[^}]*\} from "\.\/rows"/, "the cards path draws through the kit's ChoiceRow");
  assert.match(src, /import \{[^}]*\bRowTail\b[^}]*\} from "\.\/rows"/, "the row tail is shared through RowTail");
  const rows = read("src/components/form/rows.tsx");
  assert.match(rows, /export const keyOf = /, "rows exports keyOf");
  assert.match(rows, /export function RowTail\(props: \{[^}]*hint\?: \(\) => string \| undefined/, "RowTail is exported and takes the chosen hint");
  assert.match(rows, /export function ChoiceRow<T>\(props: RowProps<T> & \{ choices\?: readonly T\[\] \}\)/, "ChoiceRow takes an optional live choices list");
  assert.match(read("src/components/form/page.tsx"), /export type View = \(ctx: ViewContext\) => unknown;/, "page's View admits a choicesFrom view's DynamicChoice[] answer");
  assert.deepEqual(choicesFromView({ forms: [], reading: () => false }), OFFERS);
});

test("item 183: General's update-from helpers live in General's forms module, not first-load updates.ts", () => {
  const updates = read("src/lib/updates.ts");
  for (const name of ["BRANCH_PART", "TAG_PART", "releaseTagChoices", "updatesBodyOf"]) {
    assert.doesNotMatch(updates, new RegExp(`export (?:const|function) ${name}\\b`), `first-load updates.ts does not define ${name}`);
  }
  assert.doesNotMatch(updates, /PartSpec/, "updates.ts imports no PartSpec (the parts moved to General's forms module)");
  const general = read("src/lib/settings-forms/general.ts");
  for (const name of ["BRANCH_PART", "TAG_PART", "releaseTagChoices", "updatesBodyOf"]) {
    assert.match(general, new RegExp(`export (?:const|function) ${name}\\b`), `General's forms module defines ${name}`);
  }
  assert.doesNotMatch(general, /export \{ BRANCH_PART, TAG_PART \} from "\.\.\/updates"/, "General's forms module no longer re-exports the helpers from first-load updates.ts");
  const screen = read("src/components/GeneralSettings.tsx");
  assert.match(screen, /import \{ BRANCH_PART, GENERAL_FORM_OPTIONS, GENERAL_WORDS, releaseTagChoices, TAG_PART \} from "\.\.\/lib\/settings-forms\/general";/);
  const updatesImport = /import \{([^}]*)\} from "\.\.\/lib\/updates";/.exec(screen)?.[1] ?? "";
  assert.doesNotMatch(updatesImport, /\bBRANCH_PART\b|\bTAG_PART\b|\breleaseTagChoices\b|\bupdatesBodyOf\b/, "GeneralSettings takes no update-from helper from updates.ts");
});
}
