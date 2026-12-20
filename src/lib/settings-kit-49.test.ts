// Run: pnpm test -- src/lib/settings-kit-49.test.ts
// Item 49(1): a secret's stored line — FormRead.stored says a secret is stored without its value (refused whole on a
// non-secret or a non-true marker), FieldBinding.stored(), and TextRow draws RowCopy.stored under the box marked
// <id>#stored while stored and clean, hidden while typing and once saved. R1 named states patch a form's read.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { FormRead, FormSpec, Transport } from "../../shared/settings-kit";
import { createForm } from "./settings-kit/form";
import { plainCells } from "./settings-kit/cells";
import { drawNamedStates, formsOver, loadR1Screen, textsOfMark } from "./settings-kit/r1.test.helper";
import "./settings-kit/all-declarations.test.helper";

// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const { renderToString } = await import("solid-js/web");
const rows = await importSsr(new URL("../components/form/rows.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
const buttons = await importSsr(new URL("../components/form/button-row.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
const html = (f: () => unknown) =>
  renderToString(f as never)
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");
const noTransport: Transport = async () => Response.json({});

const ID = "mcp-servers.secrets";
const STORED_LINE = "Saved on this computer.";

function formSpec(read: () => Promise<FormRead<any>>, write?: FormSpec<any>["write"]): FormSpec<any> {
  return {
    screen: "mcp-servers",
    label: "MCP servers",
    save: "immediate",
    settings: [ID],
    read,
    // The server never hands a secret back: its answer read keeps the default value and says stored or not.
    write: write ?? (async () => ({ ok: true, read: await read() })),
  };
}

test("item 49(1): a read saying a secret is stored sets field.stored() without its value; a save whose answer has none clears it", async () => {
  let answer: FormRead<any> = { values: { [ID]: "" }, stored: { [ID]: true } };
  const form = createForm(formSpec(async () => answer), noTransport, plainCells);
  await form.load();
  assert.equal(form.field(ID).stored(), true, "the read says a value is stored");
  assert.equal(form.field(ID).value(), "", "the stored value is never handed to the page");
  assert.equal(form.field(ID).dirty(), false, "a stored secret is not an edit");
  // Typing a new value hides the stored line (dirty), without saving; the save lands an answer with no stored.
  answer = { values: { [ID]: "" } };
  form.field(ID).input("sk-new-secret");
  assert.equal(form.field(ID).dirty(), true, "typing is an edit");
  assert.equal(form.field(ID).stored(), true, "still stored until the save answers");
  const outcome = await form.save();
  assert.equal(outcome.status, "saved");
  assert.equal(form.field(ID).stored(), false, "the answer's read carries no stored: the stored line goes");
  assert.equal(form.field(ID).dirty(), false);
});

test("item 49(1): a read saying stored for a non-secret, an unknown setting or a non-true marker is refused whole", async () => {
  const cases: [FormRead<any>, RegExp][] = [
    [{ values: { "mcp-servers.secrets": "" }, stored: { "mcp-servers.tools": true } as never }, /mcp-servers\.tools isn't a secret of this form: its read may not say it is stored/],
    [{ values: { [ID]: "" }, stored: { [ID]: 1 } as never }, /mcp-servers\.secrets's stored marker must be true/],
    [{ values: { [ID]: "" }, stored: { "general.summary-line": true } as never }, /general\.summary-line isn't a secret of this form/],
  ];
  for (const [read, expected] of cases) {
    const form = createForm(formSpec(async () => read), noTransport, plainCells);
    await form.load();
    assert.match(form.loadError() ?? "", expected);
  }
  // The secret's value still may not be handed back beside its stored marker.
  const leaky = createForm(formSpec(async () => ({ values: { [ID]: "the-real-key" }, stored: { [ID]: true } })), noTransport, plainCells);
  await leaky.load();
  assert.match(leaky.loadError() ?? "", /mcp-servers\.secrets is a secret: its read hands back its default, never what is stored/);
});

test("item 49(1): TextRow draws the stored line under a secret's box (<id>#stored) while stored and clean; hidden while typing and once saved, never on a non-secret", async () => {
  let answer: FormRead<any> = { values: { [ID]: "" }, stored: { [ID]: true } };
  const form = createForm(formSpec(async () => answer), noTransport, plainCells);
  await form.load();
  const field = form.field(ID);
  const copy = { stored: STORED_LINE };
  const storedOut = html(() => rows.TextRow({ field, copy }));
  assert.match(storedOut, new RegExp(`<span class="field-hint row-stored" data-item="${ID.replace(".", "\\.")}#stored">${STORED_LINE}</span>`), "the screen's stored line is drawn under the box with its mark");
  assert.match(storedOut, /<input[^>]*type="password"/, "the secret's box stays a password box");
  assert.doesNotMatch(storedOut, /the-real-key/);
  // Typing a new value hides it while the stored value still stands.
  field.input("sk-new-secret");
  assert.doesNotMatch(html(() => rows.TextRow({ field, copy })), /#stored|Saved on this computer/, "hidden while the person types a new value");
  // Once saved (the answer carries no stored), it stays hidden.
  answer = { values: { [ID]: "" } };
  const saved = await form.save();
  assert.equal(saved.status, "saved");
  assert.equal(field.stored(), false);
  assert.doesNotMatch(html(() => rows.TextRow({ field, copy })), /#stored/, "hidden once saved and no longer stored");
  // No stored line while the read says no value is stored.
  const empty = createForm(formSpec(async () => ({ values: { [ID]: "" } })), noTransport, plainCells);
  await empty.load();
  assert.doesNotMatch(html(() => rows.TextRow({ field: empty.field(ID), copy })), /#stored/);
  // A non-secret row never draws it, even if its copy carries the line.
  const plain = formsOver([{ screen: "alignment", label: "Align", save: "staged", settings: ["alignment.style"], read: async () => ({}), write: async () => ({ ok: true, read: { values: {} } }) } as never])[0]!;
  await plain.load();
  assert.doesNotMatch(html(() => rows.TextRow({ field: plain.field("alignment.style" as never), copy })), /#stored/);
});

test("item 49(1): R1 named states patch a form's read (reads) so the stored state draws <id>#stored and its quote", async () => {
  const loaded = await loadR1Screen("alignment", {
    component: new URL("./settings-kit/r1-options.test.helper.tsx", import.meta.url),
    words: "OWN_WORDS",
    states: "STORED_STATES",
  });
  const specs: FormSpec<any>[] = [formSpec(async () => ({ values: { [ID]: "" } }))];
  const page = { screen: "mcp-servers", sections: [{ id: "a", items: [{ row: ID, copy: { stored: STORED_LINE } }] }] };
  const named = await drawNamedStates(loaded, page as never, specs, html);
  const out = named[0]!.out;
  assert.match(out, new RegExp(`data-item="${ID.replace(".", "\\.")}#stored"[^>]*>${STORED_LINE}<`), "the named state's read says stored, so TextRow draws the line");
  assert.deepEqual(textsOfMark(`${ID}#stored`, out, []), [STORED_LINE], "R1's quote lookup finds the stored line inside the mark");
});
