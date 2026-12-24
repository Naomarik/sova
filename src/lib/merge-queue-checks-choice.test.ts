// Settings → Merge Queue's when-it-runs control (src/components/MergeQueueFieldEditors.tsx): Kit's select row over the
// check's declared `when` part, not a hand-drawn choice or a screen-owned pick. String-rendered over a real form and
// the real editor: its option marks are the parity targets, it shows the part's value, and picking through the part
// moves the selected option and stages the check's optional flag. Also the Keep it destination choice (MergeQueueKeepItChoice),
// a Kit ChoiceRow over view-only local state with the panel's option marks.
import assert from "node:assert/strict";
import { test } from "node:test";
import { MERGE_QUEUE_PROJECT_FORM } from "./settings-forms/merge-queue";
import { setMergeQueueOverride } from "./merge-queue-state";
import { elementsOf, formsOver, textOf } from "./settings-kit/r1.test.helper";
import "./settings-kit/all-declarations.test.helper";

// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const { renderToString } = await import("solid-js/web");
const html = (f: () => unknown) =>
  renderToString(f as never)
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");

const CHECK = (id: string, optional: boolean) => ({ id, label: id[0]!.toUpperCase() + id.slice(1), timeoutSec: 600, rerun: false, optional });
const CHECKS = [CHECK("unit", false), CHECK("e2e", true)];
const selectedOf = (el: string): boolean => /^<option\b[^>]*\sselected(?:=""|\s|\/|>)/.test(el);
const checkedOf = (el: string): boolean => /<input\b[^>]*\schecked(?:=""|\s|\/|>)/.test(el);

test("checks' when-it-runs choice is a select over the check's when part: its parity marks, labels and selected option follow the part, and picking stages optional", async () => {
  const mod = (await importSsr(new URL("../components/MergeQueueFieldEditors.tsx", import.meta.url), (s: string) => import.meta.resolve(s))) as {
    makeFieldEditors: (Save: unknown) => { MergeQueueChecksEditor: (props: unknown) => unknown };
    mergeQueueCheckParts: typeof import("./merge-queue-form").checkParts & ((field: unknown, row: unknown) => ReturnType<typeof import("./merge-queue-form").checkParts>);
  };
  const form = formsOver([MERGE_QUEUE_PROJECT_FORM])[0]! as unknown as {
    load(): Promise<void>;
    field(id: string): { value(): unknown; pick(v: unknown): void; dirty(): boolean };
    part(id: string, spec: unknown): { value(): unknown; pick(v: unknown): void; dirty(): boolean };
  };
  await form.load();
  const field = form.field("merge-queue.checks");
  field.pick(CHECKS);
  setMergeQueueOverride({ view: {} as never });
  try {
    const editor = mod.makeFieldEditors(() => null).MergeQueueChecksEditor;
    const draw = () =>
      html(() =>
        editor({
          fields: { "merge-queue.checks": field },
          part: (id: string, spec: unknown) => form.part(id, spec),
        }),
      );
    const first = draw();
    const everyUnit = elementsOf(first, "merge-queue.checks#check-unit-when#every-time")[0];
    const pickedUnit = elementsOf(first, "merge-queue.checks#check-unit-when#only-when-picked")[0];
    assert.match(first, /<div class="form-table-row mq-check" role="group" aria-label="Unit" data-check="unit"><span class="form-row-label cluster"><span>Unit<\/span>/, "each check's row says its name");
    assert.ok(everyUnit, "the unit check draws Every time marked merge-queue.checks#check-unit-when#every-time");
    assert.ok(pickedUnit, "the unit check draws Only when picked marked merge-queue.checks#check-unit-when#only-when-picked");
    assert.match(textOf(everyUnit!), /Every time/);
    assert.match(textOf(pickedUnit!), /Only when picked/);
    assert.equal(selectedOf(everyUnit!), true, "required check: Every time is selected");
    assert.equal(selectedOf(pickedUnit!), false);
    const e2e = elementsOf(first, "merge-queue.checks#check-e2e-when#only-when-picked")[0];
    assert.equal(selectedOf(e2e ?? ""), true, "optional check: Only when picked is selected");
    // Pick through the same when part the editor bound: the draft changes and the render follows.
    const parts = mod.mergeQueueCheckParts(field, CHECKS[0]!);
    const when = form.part("merge-queue.checks", parts.when);
    assert.equal(when.value(), "always");
    when.pick("picked");
    assert.equal((field.value() as { optional: boolean }[])[0]!.optional, true, "picking stages the check's optional flag through the part");
    assert.equal(form.field("merge-queue.checks").dirty(), true);
    const second = draw();
    assert.equal(selectedOf(elementsOf(second, "merge-queue.checks#check-unit-when#every-time")[0] ?? ""), false);
    assert.equal(selectedOf(elementsOf(second, "merge-queue.checks#check-unit-when#only-when-picked")[0] ?? ""), true, "the drawn select follows the part's value");
  } finally {
    setMergeQueueOverride(null);
  }
});

test("Keep it draws through Kit's ChoiceRow over view-only local state: option marks, labels, hints and checked radio follow the source", async () => {
  const mod = (await importSsr(new URL("../components/MergeQueueKeepItChoice.tsx", import.meta.url), (s: string) => import.meta.resolve(s))) as {
    MergeQueueKeepItChoice: (props: {
      fieldId: "merge-queue.land-here" | "merge-queue.scan-here";
      label: string;
      source: { value(): "computer" | "project"; change(v: "computer" | "project"): void };
      options: readonly { value: "computer" | "project"; label: string; hint: string }[];
      disabled?: boolean;
    }) => unknown;
  };
  const options = [
    { value: "computer" as const, label: "This computer only", hint: "Applies at once and wins over the project file. Nothing is committed." },
    { value: "project" as const, label: "Project file", hint: "Shared with everyone who runs Sova on this repo." },
  ];
  const draw = (value: "computer" | "project") =>
    html(() => mod.MergeQueueKeepItChoice({ fieldId: "merge-queue.land-here", label: "Keep it", source: { value: () => value, change: () => {} }, options }));
  const computer = draw("computer");
  const thisOne = elementsOf(computer, "merge-queue.land-here#this-computer")[0]!;
  const project = elementsOf(computer, "merge-queue.land-here#project-file")[0]!;
  assert.match(textOf(thisOne), /This computer only/);
  assert.match(textOf(project), /Project file/);
  assert.equal(checkedOf(thisOne), true);
  assert.equal(checkedOf(project), false);
  const chosen = draw("project");
  assert.equal(checkedOf(elementsOf(chosen, "merge-queue.land-here#this-computer")[0] ?? ""), false);
  assert.equal(checkedOf(elementsOf(chosen, "merge-queue.land-here#project-file")[0] ?? ""), true);
});

test("a project is said to have no origin only once it is read and has none", async () => {
  const { MERGE_QUEUE_EDITORS } = (await importSsr(new URL("../components/MergeQueueSettings.tsx", import.meta.url), (s: string) => import.meta.resolve(s))) as {
    MERGE_QUEUE_EDITORS: Record<string, (props: unknown) => unknown>;
  };
  const form = formsOver([MERGE_QUEUE_PROJECT_FORM])[0]! as unknown as { load(): Promise<void>; field(id: string): unknown };
  await form.load();
  const ids = ["merge-queue.squash", "merge-queue.push", "merge-queue.delete-branches"];
  const draw = (view: unknown) => {
    setMergeQueueOverride({ view: view as never });
    return textOf(html(() => MERGE_QUEUE_EDITORS["landing-rows"]!({ fields: Object.fromEntries(ids.map((id) => [id, form.field(id)])) })));
  };
  try {
    assert.match(draw({ target: "master", heads: { hasOrigin: false } }), /This project has no origin, so nothing is pushed\./);
    assert.doesNotMatch(draw({ target: "master", heads: { hasOrigin: true } }), /no origin/);
    const reading = draw(null);
    assert.match(reading, /Push after each landing/, "the row is drawn");
    assert.doesNotMatch(reading, /no origin/, "not read yet: nothing is known about its origin");
  } finally {
    setMergeQueueOverride(null);
  }
});
