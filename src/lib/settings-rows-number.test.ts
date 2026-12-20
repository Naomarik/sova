// Items 70 + 71: the number-row drawer (src/components/form/number-row.tsx NUMBER_ROW_DRAWER): the ∞ Unlimited button
// on a number that may hold null (RowCopy.unlimited) and the live after-slot from a page view or fact (RowCopy.after).
// Rendered with Solid's SSR build over real form bindings (bindForTest) and mounted in the DOM shim for presses.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { FormRead, FormSpec, Transport, Values, WriteAnswer } from "../../shared/settings-kit";
import { createForm } from "./settings-kit/form";
import { plainCells } from "./settings-kit/cells";
import { bindForTest } from "./settings-kit/testing.test.helper";
import { saysQuote, textsOfMark } from "./settings-kit/r1.test.helper";
import "./settings-kit/all-declarations.test.helper";
import { click, createTestDom, createUniversalCompiler, findAll, installTestDom, makeNode } from "./test-dom-shim.test.helper";

// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const { renderToString } = await import("solid-js/web");
const numberRow = await importSsr(new URL("../components/form/number-row.tsx", import.meta.url), (s: string) => import.meta.resolve(s));

const html = (f: () => unknown) =>
  renderToString(f as never)
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");
const attr = (out: string, tag: string, name: string) => new RegExp(`<${tag}[^>]*\\s${name}="([^"]*)"`).exec(out)?.[1];
const hasDisabled = (out: string, tag: string) => new RegExp(`<${tag}[^>]*\\sdisabled(?:=""|\\s|>)`).test(out);

const UNLIMITED = { label: "Unlimited: Notes each way, per pairing" };

test("item 70: ∞ Unlimited beside the box, marked <id>#unlimited with the box; pressed while null, the box is off and reads No limit", async () => {
  const field = await bindForTest("overseer.pair-notes", { stored: 80 });
  const out = html(() => numberRow.UnlimitedNumberRow({ field, copy: { unlimited: UNLIMITED } }));
  assert.match(out, /<div class="row-number" data-item="overseer\.pair-notes"/);
  assert.match(out, /<div class="num-line" data-item="overseer\.pair-notes#unlimited">/, "the unlimited mark wraps the box and its button");
  assert.equal(attr(out, "input", "value"), "80");
  assert.equal(attr(out, "input", "placeholder"), undefined, "no No limit placeholder while a number is held");
  assert.doesNotMatch(out, /disabled/, "the box stays usable while a number is held");
  assert.match(out, /<button type="button" class="button limit-inf" aria-pressed="false" title="Unlimited"/, "the ∞ button is not pressed");
  assert.match(out, /<span aria-hidden="true">∞<\/span><span class="visually-hidden">Unlimited: Notes each way, per pairing<\/span>/, "visible ∞, accessible name the screen's label");
  // Stored null (Unlimited): the box is disabled with "No limit", the button is pressed.
  const nullField = await bindForTest("overseer.pair-notes", { stored: null });
  const nullOut = html(() => numberRow.UnlimitedNumberRow({ field: nullField, copy: { unlimited: UNLIMITED } }));
  assert.equal(attr(nullOut, "input", "placeholder"), "No limit", "the box reads No limit");
  assert.ok(hasDisabled(nullOut, "input"), "the box is disabled while Unlimited holds");
  assert.equal(attr(nullOut, "button", "aria-pressed"), "true", "the button shows pressed while null");
  assert.equal(attr(nullOut, "input", "value"), "", "no number in the box while null");
  assert.doesNotMatch(nullOut, /field-error/, "null is no problem: Save does not wait");
});

test("item 70: R1's quote check finds every word of Overseer's OVR-034 inside the #unlimited mark (∞, the name, the tooltip, No limit)", async () => {
  const parity = JSON.parse(readFileSync(new URL("../../shared/settings/parity/overseer.json", import.meta.url), "utf8")) as { items: Record<string, { text: string; to: string }> };
  const ovr034 = parity.items["OVR-034"]!;
  assert.equal(ovr034.to, "overseer.pair-notes#unlimited");
  const field = await bindForTest("overseer.pair-notes", { stored: null });
  const out = html(() => numberRow.UnlimitedNumberRow({ field, copy: { unlimited: UNLIMITED } }));
  const texts = textsOfMark("overseer.pair-notes#unlimited", out, []);
  const words = [...ovr034.text.split(" — ")[0]!.matchAll(/"([^"]+)"/g)].map((m) => m[1]!);
  assert.ok(words.includes("∞") && words.includes("Unlimited: Notes each way, per pairing") && words.includes("Unlimited") && words.includes("No limit"), `the parity text still quotes all four words: ${words}`);
  for (const q of words) assert.ok(saysQuote(q, texts), `the quote "${q}" is found inside ${ovr034.to}`);
});

// A form over overseer.pair-notes for the DOM and page tests (staged, memory transport, plain cells).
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
    const out = html(() => numberRow.UnlimitedNumberRow({ field, copy: { unlimited: UNLIMITED } }));
    assert.equal(attr(out, "button", "aria-pressed"), "false", "a picked number turns ∞ off");
    assert.equal(attr(out, "input", "value"), "30");
    dispose();
  } finally {
    cleanup();
  }
});

test("item 71: a number row's after slot draws the named view's text (or a bound fact's, marked by its id) inside <id>#after; a missing name throws", async () => {
  const field = await bindForTest("overseer.running-at-once", { stored: 10 });
  const forms = [field.form];
  const out = html(() => numberRow.UnlimitedNumberRow({ field, copy: { after: "running-now" }, page: { forms, views: { "running-now": () => `Now: 3 of 10 running.` } } }));
  assert.match(out, /<span class="row-after" data-item="overseer\.running-at-once#after">Now: 3 of 10 running\.<\/span>/, "the view's text is drawn in the after slot under its mark");
  assert.match(out, /<div class="num-line"><input[^>]*><span class="row-after"/, "the after line sits beside the box in the num-line");
  assert.equal(attr(out, "button", "class"), undefined, "no ∞ button without copy.unlimited");
  // A bound fact draws its text under the fact's own mark inside the after slot; an unreadable fact draws nothing.
  const { SETTINGS } = await import("../../shared/settings/index");
  const fact = { decl: SETTINGS["overseer.running-now"], text: () => "3 running.", loading: () => false, error: () => null };
  const factOut = html(() => numberRow.UnlimitedNumberRow({ field, copy: { after: "overseer.running-now" }, page: { forms, facts: { "overseer.running-now": fact } } }));
  assert.match(factOut, /data-item="overseer\.running-at-once#after"><span data-item="overseer\.running-now">3 running\.<\/span><\/span>/);
  const quietOut = html(() => numberRow.UnlimitedNumberRow({ field, copy: { after: "overseer.running-now" }, page: { forms, facts: { "overseer.running-now": { ...fact, text: () => null } } } }));
  assert.match(quietOut, /data-item="overseer\.running-at-once#after"><\/span>/, "an unreadable fact draws no line");
  assert.throws(
    () => html(() => numberRow.UnlimitedNumberRow({ field, copy: { after: "nope" }, page: { forms, views: {} } })),
    /settings kit: overseer's page names the view nope, which the screen doesn't draw/,
    "a name the page draws neither throws naming it",
  );
});
