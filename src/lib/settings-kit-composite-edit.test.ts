// Run: pnpm test -- src/lib/settings-kit-composite-edit.test.ts
// Item 156: composite edit actions — buttons in a G3 composite editor that stage a draft change through the
// composite's field binding (no server write; the form's Save writes the staged value), declared as parts of the
// composite setting with what they stage and any declared server effect (route + body) run at save only.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { action, setting } from "../../shared/settings/declare";
import type { FormBinding, FormSpec, Transport } from "../../shared/settings-kit";
import { plainCells } from "./settings-kit/cells";
import { createForm } from "./settings-kit/form";
import { knowDeclarations } from "./settings-kit/declarations";
import { clearEditEffects, createEditPart, editEffects, editPartDecl } from "./settings-kit/composite-edit";
import "./settings-kit/all-declarations.test.helper";

// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const { renderToString } = await import("solid-js/web");
const ce = await importSsr(new URL("../components/form/composite-edit.tsx", import.meta.url), (s: string) => import.meta.resolve(s));

const html = (f: () => unknown) =>
  renderToString(f as never)
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");

const followers = [{ context: "new-chats", when: "at-once", by: ["server/x.ts"] }] as const;

type Doc = { rows: { id: string; name: string }[]; library: Record<string, { id: string }> };
const DOC = "organizations.r2-comp-edit" as const;
const COMP = setting<Doc>({
  id: DOC,
  kind: "composite",
  label: "R2 edit comp",
  default: { rows: [], library: {} },
  store: "baton",
  key: "r2CompEdit",
  save: "staged",
  followers,
  parts: [
    { key: "new", label: "New Profile", edit: { stages: ["rows", "library"] } },
    {
      key: "fallback",
      label: "Add Fallback",
      edit: { stages: ["library"] },
      editVariants: [
        { id: "add", label: "Add Fallback", edit: { stages: ["library"] } },
        { id: "remove", label: "Remove Fallback", edit: { stages: ["library"] } },
      ],
    },
    { key: "use", label: "Use {name}", variants: ["Use Default"], edit: { stages: ["rows"] } },
    {
      key: "reset",
      label: "Reset to Defaults",
      look: "destructive",
      edit: { stages: ["rows"], effect: { route: "/api/r2/delete", body: { key: "{key}", reset: true } } },
    },
  ],
});
// A second composite the same form holds (a press that stages both: Profiles' Choose Helpers).
const OTHER = "organizations.r2-comp-other" as const;
const COMP2 = setting<{ rows: { id: string }[] }>({
  id: OTHER,
  kind: "composite",
  label: "R2 other comp",
  default: { rows: [] },
  store: "baton",
  key: "r2CompOther",
  save: "staged",
  followers,
});

knowDeclarations({ [COMP.id]: COMP, [COMP2.id]: COMP2 });

type Ids = typeof DOC | typeof OTHER;
void (0 as unknown as Ids);
interface Request {
  method: string;
  route: string;
  body?: unknown;
}

/** A staged form over both composites, its write sending the staged edits' declared effects at save, recording requests. */
async function editForm(initial: Doc, other: { rows: { id: string }[] } = { rows: [] }) {
  const state = { doc: initial, other, requests: [] as Request[] };
  const transport: Transport = async (path, init) => {
    const method = (init?.method ?? "GET").toUpperCase();
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
    state.requests.push({ method, route: path, ...(body !== undefined ? { body } : {}) });
    return new Response("{}");
  };
  const spec: FormSpec<any> = {
    screen: "organizations",
    label: "R2 edit",
    save: "staged",
    settings: [DOC, OTHER],
    read: async () => ({ values: { [DOC]: state.doc, [OTHER]: state.other } as never }),
    async write(t, next) {
      // Item 156: the declared effects of staged edits whose staged value is still the draft, sent at save and only then.
      for (const e of editEffects(next as Record<string, unknown>)) {
        await t(e.route, { method: e.method, ...(e.body !== undefined ? { body: JSON.stringify(e.body) } : {}) });
      }
      state.doc = (next as Record<string, Doc>)[DOC]!;
      state.other = (next as Record<string, { rows: { id: string }[] }>)[OTHER]!;
      return { ok: true, read: { values: { [DOC]: state.doc, [OTHER]: state.other } as never } };
    },
  };
  const form = createForm(spec, transport, plainCells) as unknown as FormBinding<any>;
  await form.load();
  return { form, state };
}

const start: Doc = { rows: [{ id: "a", name: "A" }, { id: "b", name: "B" }], library: { b: { id: "b" } } };

describe("composite edit actions (item 156)", () => {
  test("declarations: edit parts only on a composite setting's parts, with stages and a valid route/body effect", () => {
    const base = { store: "baton" as const, key: "r2Bad", save: "staged" as const, followers };
    // A plain setting's part has no edit: edit parts belong to a composite setting (refused at declaration).
    assert.throws(() => setting<string>({ id: "organizations.r2-edit-text", kind: "text", label: "T", default: "", ...base, parts: [{ key: "p", label: "P", edit: { stages: ["rows"] } }] }), /has an edit part but is a text: edit parts belong to a composite setting/);
    assert.throws(
      () => action({ id: "organizations.r2-edit-action", label: "A", words: ["a"], effects: followers, parts: [{ key: "p", label: "P", edit: { stages: ["rows"] } }] }),
      /is an action: edit parts belong to a composite setting/,
    );
    const comp = (part: Record<string, unknown>) =>
      setting<Record<string, unknown>>({ id: "organizations.r2-edit-comp", kind: "composite", label: "C", default: {}, ...base, parts: [part as never] });
    assert.throws(() => comp({ key: "p", label: "P", edit: { stages: [] } }), /edit part "p" names no stages/);
    assert.throws(() => comp({ key: "p", label: "P", edit: { stages: [" rows"] } }), /edit part "p" stages " rows"/);
    assert.throws(() => comp({ key: "p", label: "P", edit: { stages: ["rows"], effect: { route: "profiles/mine" } } }), /effect route "profiles\/mine" needs a path starting with \//);
    assert.throws(() => comp({ key: "p", label: "P", edit: { stages: ["rows"], effect: { route: "/x", method: "DELETE" } } }), /effect method "DELETE": only POST or PUT is allowed/);
    assert.throws(() => comp({ key: "p", label: "P", edit: { stages: ["rows"], effect: { route: "/x", body: { f: () => 1 } } } }), /effect body "f" must be plain data/);
    // Item 160: an edit part's declared variants each have their own id, label and declared change.
    assert.throws(() => comp({ key: "p", label: "P", edit: { stages: ["rows"] }, editVariants: [{ id: "bogus", label: "B", edit: { stages: ["rows"] } }] }), /variant id "bogus" isn't one of add, remove/);
    assert.throws(
      () =>
        comp({
          key: "p",
          label: "P",
          edit: { stages: ["rows"] },
          editVariants: [
            { id: "add", label: "A", edit: { stages: ["rows"] } },
            { id: "add", label: "B", edit: { stages: ["rows"] } },
          ],
        }),
      /names variant "add" twice/,
    );
    assert.throws(() => comp({ key: "p", label: "P", edit: { stages: ["rows"] }, editVariants: [{ id: "add", label: " ", edit: { stages: ["rows"] } }] }), /variant "add" has no label/);
    assert.throws(() => comp({ key: "p", label: "P", edit: { stages: ["rows"] }, editVariants: [{ id: "add", label: "A", edit: { stages: [] } }] }), /edit part "p" variant "add" names no stages/);
    assert.throws(() => comp({ key: "p", label: "P", editVariants: [{ id: "add", label: "A", edit: { stages: ["rows"] } }] }), /declares editVariants but no edit/);
  });

  test("string render: the button carries <setting>#<part>, data-edit-part, the declared label or a filled variant, its look and its disabled reason", async () => {
    const { form } = await editForm(start);
    const field = form.field(DOC as never);
    const stage = (whole: Readonly<Record<string, unknown>>) => whole;
    const out = html(() => ce.CompositeEditButton({ field, part: "new", stage }));
    assert.match(out, /^<button type="button" class="button button-sm" data-item="organizations\.r2-comp-edit#new" data-edit-part="organizations\.r2-comp-edit"[^>]*>New Profile<\/button>/);
    // A declared variant (Add/Remove Fallback, one flipping button): the label or the variant is the declared word.
    assert.match(html(() => ce.CompositeEditButton({ field, part: "fallback", stage })), />Add Fallback<\/button>/);
    // Item 160: a declared variant draws its own label and marks which variant it is; an undeclared variant throws.
    const remove = html(() => ce.CompositeEditButton({ field, part: "fallback", variant: "remove", stage }));
    assert.match(remove, /data-item="organizations\.r2-comp-edit#fallback"/);
    assert.match(remove, /data-edit-variant="remove"/);
    assert.match(remove, />Remove Fallback<\/button>/);
    assert.match(html(() => ce.CompositeEditButton({ field, part: "fallback", variant: "add", stage })), />Add Fallback<\/button>/);
    assert.throws(() => ce.CompositeEditButton({ field, part: "fallback", variant: "bogus", stage }), /organizations\.r2-comp-edit#fallback has no declared variant "bogus" \(declared: add, remove\)/);
    assert.throws(() => ce.CompositeEditButton({ field, part: "new", variant: "remove", stage }), /organizations\.r2-comp-edit#new has no declared variant "remove" \(it declares no variants\)/);
    // A template label: filled from the plain-data values; unfilled, the placeholder-free variant is shown.
    assert.match(html(() => ce.CompositeEditButton({ field, part: "use", stage, values: { name: "Mine" } })), />Use Mine<\/button>/);
    assert.match(html(() => ce.CompositeEditButton({ field, part: "use", stage })), />Use Default<\/button>/);
    // Its look (destructive) is the declared one.
    assert.match(html(() => ce.CompositeEditButton({ field, part: "reset", stage, values: { key: "user:a" } })), /class="button button-sm button-destructive"/);
    // The screen's own reason it can't be pressed now: native disabled and named for screen readers only.
    const off = html(() => ce.CompositeEditButton({ field, part: "new", stage, disabled: "Make another profile the default first." }));
    assert.match(off, /<button[^>]*disabled[^>]*>New Profile<\/button>/);
    assert.match(off, /<span class="visually-hidden row-why"[^>]*>Make another profile the default first\.<\/span>/);
    // Undeclared or non-edit parts throw naming the setting and key; a missing template value throws naming it.
    assert.throws(() => ce.CompositeEditButton({ field, part: "nope", stage }), /settings kit: organizations\.r2-comp-edit#nope is not a declared part of organizations\.r2-comp-edit/);
    assert.throws(() => editPartDecl(COMP as never, "nope"), /is not a declared part/);
    assert.throws(() => ce.CompositeEditButton({ field, part: "reset", stage, values: {} }), /organizations\.r2-comp-edit#reset's effect body needs a value for \{key\}/);
  });

  test("item 160: each declared variant is its own binding with its own label and declared change", async () => {
    clearEditEffects();
    const { form, state } = await editForm(start);
    const field = form.field(DOC as never);
    assert.equal(editPartDecl(COMP as never, "fallback", undefined, "remove").label, "Remove Fallback");
    assert.equal(editPartDecl(COMP as never, "fallback", undefined, "remove").variant, "remove");
    const remove = createEditPart(field, "fallback", {
      variant: "remove",
      stage: (whole) => {
        const doc = whole[DOC] as Doc;
        return { [DOC]: { ...doc, library: {} } };
      },
    });
    assert.equal(remove.decl.label, "Remove Fallback");
    assert.equal(remove.decl.variant, "remove");
    assert.deepEqual(remove.decl.edit, { stages: ["library"] });
    assert.equal(remove.decl.id, `${DOC}#fallback`);
    await remove.press();
    assert.deepEqual((field.value() as Doc).library, {});
    assert.deepEqual(state.requests, [], "the variant's press stages through the field binding and sends nothing");
  });

  test("a press stages its declared change through the field binding(s) and sends nothing; the declared effect runs at save only", async () => {
    clearEditEffects();
    const { form, state } = await editForm(start);
    const field = form.field(DOC as never);
    const other = form.field(OTHER as never);
    // New Profile: appends a row and a library half, staging both parts through their field bindings.
    const add = createEditPart(field, "new", {
      stage: (whole) => {
        const doc = whole[DOC] as Doc;
        return { [DOC]: { rows: [...doc.rows, { id: "new", name: "New profile" }], library: { ...doc.library, new: { id: "new" } } } };
      },
    });
    assert.equal(add.decl.id, `${DOC}#new`);
    await add.press();
    assert.deepEqual(field.value(), { rows: [...start.rows, { id: "new", name: "New profile" }], library: { ...start.library, new: { id: "new" } } });
    assert.equal(field.dirty(), true);
    assert.deepEqual(state.requests, [], "nothing is sent at the press: the form's Save writes the staged value");
    assert.deepEqual(await form.save(), { status: "saved", notes: [] });
    assert.deepEqual(state.doc.rows.map((r) => r.id), ["a", "b", "new"]);
    // Reset to Defaults on a saved copy: the stage removes the row; the declared effect (route + body, {key} filled) is
    // carried by the staged edit and sent once at save, with its reset flag.
    const reset = createEditPart(field, "reset", {
      stage: (whole) => {
        const doc = whole[DOC] as Doc;
        return { [DOC]: { ...doc, rows: doc.rows.filter((r) => r.id !== "a") } };
      },
      values: { key: "user:a" },
    });
    await reset.press();
    assert.deepEqual(state.requests, [], "the declared effect never runs at the press");
    assert.equal((await form.save()).status, "saved");
    assert.deepEqual(state.requests, [{ method: "POST", route: "/api/r2/delete", body: { key: "user:a", reset: true } }]);
    assert.deepEqual((field.value() as Doc | undefined)?.rows.map((r) => r.id), ["b", "new"]);
    // Reset on an UNSAVED copy: the stage removes a row not saved, so the draft is clean again: nothing staged, no
    // effect, and no request at save.
    state.requests.length = 0;
    const unsavedReset = createEditPart(field, "reset", {
      stage: (whole) => {
        const doc = whole[DOC] as Doc;
        return doc.rows.some((r) => r.id === "x") ? { [DOC]: { ...doc, rows: doc.rows.filter((r) => r.id !== "x") } } : {};
      },
      values: { key: "user:x" },
    });
    await unsavedReset.press();
    assert.deepEqual(await form.save(), { status: "skipped", why: "clean" });
    assert.deepEqual(state.requests, [], "a press that staged nothing carries no effect");
    // A staged edit discarded before save carries no effect either.
    clearEditEffects();
    const discardReset = createEditPart(field, "reset", {
      stage: (whole) => {
        const doc = whole[DOC] as Doc;
        return { [DOC]: { ...doc, rows: doc.rows.filter((r) => r.id !== "b") } };
      },
      values: { key: "user:b" },
    });
    await discardReset.press();
    form.discard();
    assert.deepEqual(await form.save(), { status: "skipped", why: "clean" });
    assert.deepEqual(state.requests, [], "a discarded staged edit sends no effect");
    // A later edit that replaces the staged value drops the earlier effect (editEffects only carries live staged edits).
    clearEditEffects();
    const liveReset = createEditPart(field, "reset", {
      stage: (whole) => {
        const doc = whole[DOC] as Doc;
        return { [DOC]: { ...doc, rows: doc.rows.filter((r) => r.id !== "b") } };
      },
      values: { key: "user:b" },
    });
    await liveReset.press();
    const later = createEditPart(field, "new", {
      stage: (whole) => {
        const doc = whole[DOC] as Doc;
        return { [DOC]: { ...doc, rows: [...doc.rows, { id: "c", name: "C" }] } };
      },
    });
    await later.press();
    assert.equal((await form.save()).status, "saved");
    assert.deepEqual(state.requests, [], "the replaced edit's effect is no longer carried");
    // A press may change two composite fields of the form (Choose Helpers): each picks through its own binding; the
    // declared part stays the owning field's.
    clearEditEffects();
    const multi = createEditPart(field, "new", {
      fields: [other],
      stage: () => ({ [DOC]: { ...(field.value() as Doc), rows: [...(field.value() as Doc).rows, { id: "m", name: "M" }] }, [OTHER]: { rows: [{ id: "m" }] } }),
    });
    assert.deepEqual(other.value(), { rows: [] });
    await multi.press();
    assert.equal((field.value() as Doc).rows.some((r) => r.id === "m"), true);
    assert.deepEqual(other.value(), { rows: [{ id: "m" }] });
    assert.equal(multi.decl.id, `${DOC}#new`);
    // The screen's own reason (Delete's refusal) and the field's off state ignore the press.
    const refused = createEditPart(field, "new", { stage: () => ({ [DOC]: start }), disabled: "Make another profile the default first." });
    const before = field.value();
    await refused.press();
    assert.deepEqual(field.value(), before, "a refused edit stages nothing");
    assert.equal(refused.disabled(), "Make another profile the default first.");
  });
});
