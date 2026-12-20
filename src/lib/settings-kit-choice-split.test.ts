// Run: pnpm test -- src/lib/settings-kit-choice-split.test.ts
// Item 158 choice-select split: choice-select.tsx is the select-only core; cards (choice-cards.tsx), optionsFrom
// (choice-options-from.tsx) and outside (choice-outside.tsx) live in their own drawer modules, and a row asked of a
// drawer that isn't its path throws naming the drawer to pass as rowDrawers.select (so R1 fails on a missing drawer).
import assert from "node:assert/strict";
import { test } from "node:test";
import type { FormSpec, Transport } from "../../shared/settings-kit";
import { createForm } from "./settings-kit/form";
import { plainCells } from "./settings-kit/cells";
import { bindForTest } from "./settings-kit/testing.test.helper";
import { optionsFromField } from "./settings-kit/options-from";
import "./settings-kit/all-declarations.test.helper";

// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const { renderToString } = await import("solid-js/web");
const ssr = (url: URL) => importSsr(url, (s: string) => import.meta.resolve(s));
const core = await ssr(new URL("../components/form/choice-select.tsx", import.meta.url));
const outside = await ssr(new URL("../components/form/choice-outside.tsx", import.meta.url));
const optionsFrom = await ssr(new URL("../components/form/choice-options-from.tsx", import.meta.url));
const cards = await ssr(new URL("../components/form/choice-cards.tsx", import.meta.url));
const pageViewModule = await ssr(new URL("../components/form/page.tsx", import.meta.url));

const html = (f: () => unknown) =>
  renderToString(f as never)
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");
const noTransport: Transport = async () => Response.json({});
const ofSpec: FormSpec<any> = {
  screen: "keyboard",
  label: "Test",
  save: "immediate",
  settings: ["keyboard.set", "keyboard.sets"],
  optionsFrom: optionsFromField,
  read: async () => ({ values: { "keyboard.set": null, "keyboard.sets": [{ id: "one", name: "One" }] } as never }),
  write: async () => ({ ok: true, read: { values: { "keyboard.set": null, "keyboard.sets": [] } as never } }),
};
async function ofForm() {
  const form = createForm(ofSpec, noTransport, plainCells);
  await form.load();
  return form;
}

test("item 158: each choice-select path lives in its own module and refuses a row of another path naming the drawer to pass", async () => {
  const plain = await bindForTest("memory.size-uniichat", { stored: 128 });
  const outsideCopy = { as: "select", choices: { "128": { label: "128" } }, outside: "{range}" } as never;
  assert.throws(() => html(() => core.ChoiceSelectRow({ field: plain, copy: outsideCopy } as never)), /memory\.size-uniichat is an outside select row: pass CHOICE_OUTSIDE_DRAWER as rowDrawers\.select/);
  assert.match(html(() => outside.ChoiceOutsideRow({ field: plain, copy: outsideCopy, values: () => ({ range: "128" }) } as never)), /<fieldset class="field row-choice row-select"/);
  // optionsFrom select: only the optionsFrom module draws it; outside/core/cards name the right drawer.
  const form = await ofForm();
  const setsField = form.field("keyboard.set" as never) as never;
  const ofCopy = { as: "select" } as never;
  assert.throws(() => html(() => core.ChoiceSelectRow({ field: setsField, copy: ofCopy } as never)), /keyboard\.set is an optionsFrom row: pass CHOICE_OPTIONS_FROM_DRAWER as rowDrawers\.select/);
  assert.throws(() => html(() => outside.ChoiceOutsideRow({ field: setsField, copy: ofCopy } as never)), /keyboard\.set is an optionsFrom row: pass CHOICE_OPTIONS_FROM_DRAWER as rowDrawers\.select/);
  assert.throws(() => html(() => optionsFrom.ChoiceOptionsFromRow({ field: setsField, copy: { hint: "Cards." } } as never)), /keyboard\.set is an optionsFrom row drawn as cards: pass CHOICE_CARDS_DRAWER as rowDrawers\.select/);
  assert.match(html(() => cards.ChoiceCardsRow({ field: setsField, copy: { hint: "Cards." } } as never)), /<div class="choices">/);
  // A plain select row is not an optionsFrom row.
  assert.throws(() => html(() => optionsFrom.ChoiceOptionsFromRow({ field: plain, copy: { as: "select" } } as never)), /memory\.size-uniichat is not an optionsFrom row: pass CHOICE_SELECT_DRAWER as rowDrawers\.select/);
});

test("item 158: PageView throws naming rowDrawers.select with no drawer, and draws an optionsFrom row through its drawer", async () => {
  const form = await ofForm();
  const page = { screen: "keyboard", sections: [{ id: "s", items: [{ row: "keyboard.set", copy: { as: "select" } }] }] } as never;
  const words = { readFailed: "Couldn't read." } as never;
  assert.throws(() => html(() => pageViewModule.PageView({ page, forms: [form], words } as never)), /PageView needs rowDrawers\.select for keyboard\.set/);
  const out = html(() => pageViewModule.PageView({ page, forms: [form], words, rowDrawers: { select: optionsFrom.CHOICE_OPTIONS_FROM_DRAWER } } as never));
  assert.match(out, /<select class="select" id="setting-keyboard\.set"/);
  assert.match(out, /<option value="one" data-item="keyboard\.set#one">One<\/option>/);
});
