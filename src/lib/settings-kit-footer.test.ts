// A Settings kit form that saves with the footer joins Settings' footer and close-hold (src/lib/settings-draft.ts
// joinFooter), over Solid's cells (src/lib/settings-kit/solid.ts): Save Changes writes it, waits while it is invalid,
// Discard reverts it, and the dialog's close forgets it. Also: a page section's shown and available state comes from
// its items' declarations (src/lib/settings-kit/section.ts).
import assert from "node:assert/strict";
import { test } from "node:test";
import type { FormSpec, Section, Transport } from "../../shared/settings-kit";
import { createForm } from "./settings-kit/form";
import { route, readRoute } from "./settings-kit/http";
import { sectionIds, sectionState } from "./settings-kit/section";
import { solidCells } from "./settings-kit/solid";
import { dirtyForms, discardAllDrafts, invalidForms, joinFooter, resetAllDrafts, saveAllDrafts } from "./settings-draft";
import "./settings-kit/all-declarations.test.helper";

type Ids = "overseer.running-at-once" | "overseer.sessions-created";
const IDS: readonly Ids[] = ["overseer.running-at-once", "overseer.sessions-created"];

function setup() {
  const state = { doc: { "overseer.running-at-once": 10, "overseer.sessions-created": 5 } as Record<string, unknown>, writes: 0 };
  const t: Transport = async (_path, init) => {
    if (init?.method) {
      state.doc = JSON.parse(String(init.body));
      state.writes++;
    }
    return Response.json(state.doc);
  };
  const spec: FormSpec<Ids> = {
    screen: "overseer",
    label: "Kit test limits",
    save: "staged",
    settings: IDS,
    read: async (tr) => ({ values: (await readRoute(tr, "/api/x")) as never }),
    async write(tr, next) {
      const a = await route<Record<string, unknown>>(tr, "/api/x", { method: "PUT", body: next });
      return a.ok ? { ok: true, read: { values: a.body as never } } : { ok: false, outcome: a.outcome, message: a.message, partial: false };
    },
  };
  return { state, form: createForm(spec, t, solidCells) };
}

test("a staged kit form joins the footer: Save Changes writes it, waits while it's invalid, and Discard and close forget it", async () => {
  const { state, form } = setup();
  joinFooter(form);
  await form.load();
  const f = form.field("overseer.running-at-once");
  assert.equal(dirtyForms().some((g) => g.label === "Kit test limits"), false);
  f.input("1e");
  assert.deepEqual(invalidForms().map((g) => g.label), ["Kit test limits"], "Save waits for it");
  assert.deepEqual(await saveAllDrafts(), { saved: [], failed: [] });
  assert.equal(state.writes, 0);
  f.input("12");
  const out = await saveAllDrafts();
  assert.deepEqual(out.saved.map((g) => g.label), ["Kit test limits"]);
  assert.equal(state.doc["overseer.running-at-once"], 12);
  f.input("13");
  discardAllDrafts();
  assert.equal(f.text(), "12");
  resetAllDrafts();
  assert.equal(form.loaded(), false, "the dialog's close forgets the read too");
});

test("a joined kit form whose save fails offers keepFailure: the read that opens its screen keeps the failure, a later read clears it", async () => {
  const { form } = setup();
  const leave = joinFooter(form);
  await form.load();
  const failing: Transport = async (_path, init) => (init?.method ? Response.json({ error: "Injected failure" }, { status: 500 }) : Response.json({ "overseer.running-at-once": 10, "overseer.sessions-created": 5 }));
  const failingSpec: FormSpec<Ids> = {
    screen: "overseer",
    label: "Kit test failing",
    save: "staged",
    settings: IDS,
    read: async (tr) => ({ values: (await readRoute(tr, "/api/y")) as never }),
    async write(tr, next) {
      const a = await route<Record<string, unknown>>(tr, "/api/y", { method: "PUT", body: next });
      return a.ok ? { ok: true, read: { values: a.body as never } } : { ok: false, outcome: a.outcome, message: a.message, partial: false };
    },
  };
  const failed = createForm(failingSpec, failing, solidCells);
  const leaveFailed = joinFooter(failed);
  await failed.load();
  failed.field("overseer.running-at-once").input("11");
  const out = await saveAllDrafts();
  assert.deepEqual(out.failed.map((g) => g.label), ["Kit test failing"]);
  assert.equal(typeof out.failed[0]!.keepFailure, "function", "a kit form offers the keep");
  out.failed[0]!.keepFailure!();
  await failed.load();
  assert.ok(failed.error() !== null, "the opening read keeps the failure");
  await failed.load();
  assert.equal(failed.error(), null, "a later read clears it");
  leaveFailed();
  leave();
  resetAllDrafts();
});

test("only a form that saves with the footer can join it", () => {
  const { form } = setup();
  const immediate = { ...form, saves: "immediate" as const };
  assert.throws(() => joinFooter(immediate), /saves immediate, not with the footer/);
});

test("a section is hidden only when every item it draws is, and unavailable only when every one is, in the first one's words", () => {
  const section: Section<"organizations"> = {
    id: "photos",
    items: [{ row: "organizations.photos" }, { group: "Limits", items: [{ row: "organizations.photo-mb" }] }, { view: "sample", parts: [] }],
  };
  assert.deepEqual(sectionIds(section.items), ["organizations.photos", "organizations.photo-mb"]);
  // A reset whose part is a declared action's own id places that action in its section; a setting's part does not.
  assert.deepEqual(sectionIds([{ reset: ["alignment.eagerness"], label: "Reset Alignment to Defaults", part: "alignment.reset" }] as never), ["alignment.reset"]);
  assert.deepEqual(sectionIds([{ reset: ["organizations.photos"], label: "Reset", part: "organizations.photos#reset" }] as never), []);
  // Item 80: an editor's declared actions and a view's declared facts are placed in their section too.
  assert.deepEqual(sectionIds([{ editor: "e", settings: ["general.summary-line"], actions: ["general.check-now"] }] as never), ["general.summary-line", "general.check-now"]);
  // Item 99: an editor's declared facts are placed in its section too.
  assert.deepEqual(sectionIds([{ editor: "e", settings: ["general.summary-line"], actions: ["general.check-now"], facts: ["general.version"] }] as never), ["general.summary-line", "general.check-now", "general.version"]);
  assert.deepEqual(sectionIds([{ view: "v", parts: [], facts: ["general.version"] }] as never), ["general.version"]);
  // Item 80's addition: a view's declared actions are placed in its section too (Summaries' shorten titles).
  assert.deepEqual(sectionIds([{ view: "v", parts: [], actions: ["general.check-now"] }] as never), ["general.check-now"]);
  assert.deepEqual(sectionIds([{ view: "v", parts: [], facts: ["general.version"], actions: ["general.check-now"] }] as never), ["general.version", "general.check-now"]);
  const all = { shown: () => true, unavailable: () => null };
  assert.deepEqual(sectionState(section, all), {});
  assert.deepEqual(sectionState(section, { ...all, shown: (id) => id !== "organizations.photos" }), {}, "one shown item shows the section");
  assert.deepEqual(sectionState(section, { ...all, shown: () => false }), { hidden: { because: "Not shown now." } });
  assert.deepEqual(sectionState(section, { ...all, unavailable: (id) => `${id} needs a GPU.` }), { unavailable: { because: "organizations.photos needs a GPU." } });
  assert.deepEqual(sectionState(section, { ...all, unavailable: (id) => (id === "organizations.photos" ? "No." : null) }), {});
  assert.deepEqual(sectionState({ id: "v", items: [{ view: "x", parts: [] }] } as Section<"organizations">, { ...all, shown: () => false }), {}, "a section of views alone is always shown");
});
