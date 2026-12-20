// Item 67: a choice row carrying `copy.choicesFrom` is drawn by the screen's choicesFrom drawer
// (`rowDrawers.choicesFrom`, CHOICE_FROM_DRAWER from src/components/form/choice-from.tsx) from a page view returning
// `readonly DynamicChoice[]`; without the drawer PageView throws naming the prop and the setting. A name the page
// draws as no view throws naming the screen and the view; a bound fact's name is refused. The form's `choicesNow`
// provider holds the live allowed picks: a live pick is taken, one outside the live list is refused in the field's own
// words, a stored value outside the list stays pickable, and a choicesFrom declaration without the provider throws.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { DynamicChoice, FormRead, FormSpec, Page, PartSpec, Transport, Values, WriteAnswer } from "../../shared/settings-kit";
import { createForm, type FormOptions } from "./settings-kit/form";
import { plainCells } from "./settings-kit/cells";
import { choicesFromDrawnProblems, drawNamedStates, loadR1Screen } from "./settings-kit/r1.test.helper";
import "./settings-kit/all-declarations.test.helper";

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
