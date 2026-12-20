// Item 67: the choicesFrom drawer (src/components/form/choice-from.tsx): a choice row's options from a page view's
// DynamicChoice[] at render time — radio cards (or the native select with copy.as: "select"), each under `<id>#<key>`
// with its label (and hint), an empty list drawing none, and a stored value outside the list labelled by its raw text
// and selected. Rendered with Solid's SSR build over real form bindings (createForm) and mounted in the DOM shim for
// picks.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { DynamicChoice, FormRead, FormSpec, Transport, Values, WriteAnswer } from "../../shared/settings-kit";
import { createForm } from "./settings-kit/form";
import { plainCells } from "./settings-kit/cells";
import "./settings-kit/all-declarations.test.helper";
import { createTestDom, createUniversalCompiler, findAll, fireBubble, installTestDom, makeNode } from "./test-dom-shim.test.helper";

// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const { renderToString } = await import("solid-js/web");
const choiceFrom = await importSsr(new URL("../components/form/choice-from.tsx", import.meta.url), (s: string) => import.meta.resolve(s));

const html = (f: () => unknown) =>
  renderToString(f as never)
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");
const attr = (out: string, tag: string, name: string) => new RegExp(`<${tag}[^>]*\\s${name}="([^"]*)"`).exec(out)?.[1];

const OFFERS: readonly DynamicChoice[] = [
  { value: "pm", label: "Project manager", hint: "Plans as a project manager." },
  { value: "simplified", label: "Simplified" },
];
const views = (list: readonly DynamicChoice[]) => ({ offers: () => list });

/** A staged form over alignment.style whose live choices come from the provider (pm, simplified). */
function styleForm(stored: unknown = "pm", live: readonly string[] = ["pm", "simplified"]) {
  const s = { values: { "alignment.style": stored } as Record<string, unknown>, puts: [] as unknown[] };
  const t: Transport = async () => Response.json({});
  const read = async (): Promise<FormRead<any>> => ({ values: { ...s.values } });
  const spec: FormSpec<any> = {
    screen: "alignment",
    label: "Alignment",
    save: "staged",
    settings: ["alignment.style"],
    choicesFrom: ["alignment.style"],
    read,
    write: async (_t: Transport, next: Values<any>): Promise<WriteAnswer<any>> => {
      s.values = { ...(next as Record<string, unknown>) };
      s.puts.push(next);
      return { ok: true, read: { values: next } };
    },
  };
  const form = createForm(spec, t, plainCells, { choicesNow: (id) => (id === "alignment.style" ? live : undefined) });
  return { s, form };
}

const page = (forms: readonly unknown[], list: readonly DynamicChoice[] = OFFERS) => ({ forms, views: views(list) }) as never;

test("item 67: cards draw the view's DynamicChoice list: each choice marked <id>#<value>, labelled, with its hint as description; the stored one is checked", async () => {
  const { form } = styleForm("pm");
  await form.load();
  const field = form.field("alignment.style");
  const out = html(() => choiceFrom.ChoiceFromRow({ field, copy: { choicesFrom: "offers" }, page: page([form]) }));
  assert.match(out, /<fieldset class="field row-choice" data-item="alignment\.style"/);
  assert.match(out, /<legend class="field-label">Writing style<\/legend>/);
  assert.match(out, /<label class="choice" data-item="alignment\.style#pm"><input type="radio"[^>]*value="pm" checked/);
  assert.match(out, /data-item="alignment\.style#pm">[\s\S]*?<span class="choice-title" id="setting-alignment\.style-pm-title">Project manager<\/span>/);
  assert.match(out, /<span class="choice-desc" id="setting-alignment\.style-pm-desc">Plans as a project manager\.<\/span>/);
  assert.match(out, /<label class="choice" data-item="alignment\.style#simplified"><input type="radio"[^>]*value="simplified"/);
  assert.doesNotMatch(out, /alignment\.style#simplified"><input type="radio"[^>]*checked/, "the other choice isn't selected");
  assert.doesNotMatch(out, /alignment\.style#outside/, "no outside option while the stored value is in the list");
});

test("item 67: a stored value outside the view's list adds one raw-text option <id>#outside, selected and kept; the list's choices still draw", async () => {
  const { form } = styleForm("legacy", ["pm", "simplified"]);
  await form.load();
  const field = form.field("alignment.style");
  const out = html(() => choiceFrom.ChoiceFromRow({ field, copy: { choicesFrom: "offers" }, page: page([form]) }));
  assert.match(out, /<label class="choice" data-item="alignment\.style#outside"><input type="radio"[^>]*value="legacy" checked/);
  assert.match(out, /data-item="alignment\.style#outside">[\s\S]*?<span class="choice-title" id="setting-alignment\.style-outside-title">legacy<\/span>/, "the outside option is labelled by its own raw text");
  assert.match(out, /<label class="choice" data-item="alignment\.style#pm"><input type="radio"[^>]*value="pm"/);
  assert.match(out, /data-item="alignment\.style#simplified">/, "the list's choices still draw");
  const pmCard = /<label class="choice" data-item="alignment\.style#pm">[\s\S]*?<\/label>/.exec(out)?.[0] ?? "";
  assert.doesNotMatch(pmCard, /checked/, "the outside value is the selected one, not the list's pm");
});

test("item 67: a select row draws the view's choices as <option>s (marked, selected, chosen hint under the box); an empty list draws no options", async () => {
  const { form } = styleForm("pm");
  await form.load();
  const field = form.field("alignment.style");
  const copy = { choicesFrom: "offers", as: "select" } as const;
  const out = html(() => choiceFrom.ChoiceFromRow({ field, copy, page: page([form]) }));
  assert.match(out, /<fieldset class="field row-choice row-select" data-item="alignment\.style"/);
  assert.match(out, /<option value="pm" data-item="alignment\.style#pm" selected>Project manager<\/option>/);
  assert.match(out, /<option value="simplified" data-item="alignment\.style#simplified">Simplified<\/option>/);
  assert.match(out, /id="setting-alignment\.style-hint"[^>]*>[\s\S]*?Plans as a project manager\./, "the chosen option's hint is drawn under the box");
  // Outside stored value: one more option, raw text, selected.
  const outsideForm = styleForm("legacy").form;
  await outsideForm.load();
  const outsideOut = html(() => choiceFrom.ChoiceFromRow({ field: outsideForm.field("alignment.style"), copy, page: page([outsideForm]) }));
  assert.match(outsideOut, /<option value="legacy" data-item="alignment\.style#outside" selected>legacy<\/option>/);
  // An empty list with an unread row: no option at all, the row still drawn.
  const empty = styleForm("pm", []).form;
  const unloadedOut = html(() => choiceFrom.ChoiceFromRow({ field: empty.field("alignment.style"), copy, page: page([empty], []) }));
  assert.match(unloadedOut, /<select class="select"/);
  assert.doesNotMatch(unloadedOut, /<option/, "an empty list draws no options");
  // Cards too: an empty list draws no card and the list's labels.
  const cardsOut = html(() => choiceFrom.ChoiceFromRow({ field: empty.field("alignment.style"), copy: { choicesFrom: "offers" }, page: page([empty], []) }));
  assert.doesNotMatch(cardsOut, /<label class="choice"/, "an empty list draws no cards");
  assert.match(cardsOut, /<legend class="field-label">Writing style<\/legend>/, "the row still draws its legend");
});

test("item 67: a missing view throws naming the screen and view; a bound fact's name is refused naming it; a view not returning a list throws", async () => {
  const { form } = styleForm("pm");
  await form.load();
  const f = form.field("alignment.style");
  assert.throws(
    () => html(() => choiceFrom.ChoiceFromRow({ field: f, copy: { choicesFrom: "nope" }, page: { forms: [form], views: { offers: () => OFFERS } } })),
    /settings kit: alignment's page names the view nope for choicesFrom, which the screen doesn't draw/,
  );
  const { SETTINGS } = await import("../../shared/settings/index");
  const fact = { decl: SETTINGS["general.version"], text: () => "x", loading: () => false, error: () => null };
  assert.throws(
    () => html(() => choiceFrom.ChoiceFromRow({ field: f, copy: { choicesFrom: "general.version" }, page: { forms: [form], views: {}, facts: { "general.version": fact } } })),
    /settings kit: alignment's choicesFrom general\.version is a fact, not a view returning DynamicChoice\[\]/,
  );
  assert.throws(
    () => html(() => choiceFrom.ChoiceFromRow({ field: f, copy: { choicesFrom: "offers" }, page: { forms: [form], views: { offers: () => "not a list" } } })),
    /settings kit: alignment's view offers for choicesFrom didn't return a list of choices/,
  );
});

function mountFixture() {
  const doc = createTestDom();
  const restore = installTestDom(doc);
  const compiler = createUniversalCompiler(process.cwd());
  const fixtureUrl = compiler.compile(new URL("./settings-kit/choice-from-fixture.test.helper.tsx", import.meta.url).pathname);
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

test("item 67: picking a card picks that live choice through the field binding; picking another releases an outside stored value", async () => {
  const fx = await mountFixture();
  const { root, fixture, shim, cleanup } = fx;
  try {
    const { form } = styleForm("legacy", ["pm", "simplified"]);
    await form.load();
    const field = form.field("alignment.style");
    const dispose = shim.render(() => fixture.DrawChoiceFrom({ field, copy: { choicesFrom: "offers" }, page: { forms: [form], views: views(OFFERS) } }), root);
    await new Promise((r) => setTimeout(r, 0));
    const radios = () => findAll(root, (n) => n.kind === "el" && n.tag === "input");
    const radio = (value: string) => radios().find((r) => r.props?.value === value)!;
    assert.ok(radio("legacy"), "the outside stored value draws a radio");
    assert.ok(radio("simplified"), "the live choice draws a radio");
    (radio("simplified") as unknown as { checked: boolean }).checked = true;
    fireBubble(radio("simplified"), ["onChange"], { type: "change" });
    assert.equal(field.value(), "simplified", "the picked card picks its live choice through the field binding");
    assert.ok(field.dirty(), "staged: the pick waits for Save");
    // The outside value was released by the pick; picking it again is the stored value, still allowed.
    field.pick("legacy" as never);
    assert.equal(field.value(), "legacy");
    dispose();
  } finally {
    cleanup();
  }
  // A select row picks its value through the field binding too.
  const fx2 = await mountFixture();
  try {
    const { form } = styleForm("pm");
    await form.load();
    const field = form.field("alignment.style");
    const dispose = fx2.shim.render(() => fx2.fixture.DrawChoiceFrom({ field, copy: { choicesFrom: "offers", as: "select" }, page: { forms: [form], views: views(OFFERS) } }), fx2.root);
    await new Promise((r) => setTimeout(r, 0));
    const select = findAll(fx2.root, (n) => n.kind === "el" && n.tag === "select")[0]!;
    select.value = "simplified";
    fireBubble(select, ["onChange"], { type: "change" });
    assert.equal(field.value(), "simplified", "the picked option picks its live choice through the field binding");
    dispose();
  } finally {
    fx2.cleanup();
  }
});
