// Run: pnpm test -- src/lib/settings-kit-183.test.ts
// Item 183: review of the 5d1ba1b58 Kit hunks (choice-from's inlined select path, rows' exported keyOf/RowTail and
// ChoiceRow's live choices list, page's widened View) and General's update-from helpers leaving first-load
// updates.ts for General's forms module. Pins the select path against ChoiceSelectSurface's drawing and the helpers'
// home; the existing item 67 / General suites hold the rest.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import type { DynamicChoice } from "../../shared/settings-kit";
import type { View } from "../components/form/page";
import { bindForTest } from "./settings-kit/testing.test.helper";
import "./settings-kit/all-declarations.test.helper";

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
