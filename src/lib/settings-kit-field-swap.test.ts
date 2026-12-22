// Run: pnpm test -- src/lib/settings-kit-field-swap.test.ts
// Item 186 (desk 5 Profiles B1): a Kit row or drawer must follow the binding under it. A screen can swap the field
// under a mounted row (Profiles switching profile, New Profile, Duplicate; Overseer's quick actions; any per-item
// editor): the row must rebind its value, draft, typed text, DOM ids, parity marks and problem to the NEW binding, and
// typing or picking must change the NEW field, leaving the OLD one untouched. One DOM test swaps the field under every
// row kind and every drawer that takes a field, over props passed with getters as a screen and PageView do.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { DelegateOptions, ModelInfo, WorkerChoice } from "../../shared/protocol";
import type { DynamicChoice, FormSpec, ModelRefPick, PartSpec, ReorderCopy, RowCopy } from "../../shared/settings-kit";
import type { ModelPick } from "../../shared/powers";
import { SETTINGS } from "../../shared/settings/index";
import { createForm } from "./settings-kit/form";
import { optionsFromField } from "./settings-kit/options-from";
import "./settings-kit/all-declarations.test.helper";
import { createTestDom, createUniversalCompiler, findAll, fireBubble, installTestDom, makeNode, mouseClick, textOf as domText, typeText, type DomNode } from "./test-dom-shim.test.helper";

const tick = async () => {
  await new Promise((r) => setTimeout(r, 0));
  await new Promise((r) => setTimeout(r, 0));
};
async function until(ok: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 400; i++) {
    if (ok()) return;
    await new Promise((r) => setTimeout(r, 5));
  }
  throw new Error(`timed out waiting until ${what}`);
}

const MODELS: ModelInfo[] = [
  { ref: "openai/gpt-5.2", provider: "openai", id: "gpt-5.2", favorite: false, thinkingLevels: ["off", "low", "medium", "high"] },
  { ref: "zai/glm-5.3", provider: "zai", id: "glm-5.3", favorite: false, thinkingLevels: ["off", "low", "high"] },
  { ref: "zai/glm-4.6", provider: "zai", id: "glm-4.6", favorite: false, thinkingLevels: ["off"] },
];
const BACKENDS = [
  { id: "claude-code" as const, label: "Claude Code", efforts: ["low", "medium", "high", "max"] },
  { id: "pi" as const, label: "pi", efforts: ["off", "low", "high"] },
];
const OPTIONS: DelegateOptions = {
  backends: [
    { id: "claude-code", label: "Claude Code", models: [{ id: "claude-sonnet-5-5", name: "Claude Sonnet 5.5", efforts: ["low", "medium", "high", "max"] }] },
    { id: "pi", label: "pi", models: [{ id: "zai/glm-5.3", name: "zai/glm-5.3", efforts: ["off", "low", "high"] }] },
  ],
};
const realFetch = globalThis.fetch;
function mockFetch(): void {
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.pathname : input.url;
    if (url === "/api/settings/delegate/options") return Response.json(OPTIONS);
    if (url === "/api/settings/delegate") return Response.json({ backends: BACKENDS });
    if (url === "/api/models") return Response.json(MODELS);
    if (url === "/api/settings/models") return Response.json({ disabledProviders: [], disabledModels: [], subagentDisabledProviders: [], subagentDisabledModels: [] });
    return Response.json({});
  }) as typeof fetch;
}

type Boot = Awaited<ReturnType<typeof boot>>;
async function boot() {
  const doc = createTestDom();
  const restore = installTestDom(doc);
  const compiler = createUniversalCompiler(process.cwd());
  const solidUrl = new URL("./solid.js", import.meta.resolve("solid-js")).href;
  const fixtureUrl = compiler.compile(new URL("./settings-kit/field-swap-fixture.test.helper.tsx", import.meta.url).pathname);
  const [fixture, shim, solid] = await Promise.all([import(fixtureUrl), import(compiler.shimUrl), import(solidUrl) as Promise<typeof import("solid-js")>]);
  cells = {
    cell<T>(initial: T) {
      const [get, set] = solid.createSignal<T>(initial);
      return { get, set: (v: T) => void set(() => v) };
    },
    untracked: (fn) => fn(),
  };
  return { doc, restore, compiler, fixture: fixture as Record<string, any>, shim, solid };
}

let cells: { cell<T>(initial: T): { get(): T; set(v: T): void }; untracked<T>(fn: () => T): T };
const owners = new WeakMap<object, () => unknown>();
const ownerOf = (field: { form: object }): unknown => owners.get(field.form)?.();

/** A field binding made by a real form over Solid signals (the page's cells), so its changes redraw reactive rows. */
async function liveField(
  id: string,
  state: { stored?: unknown; typed?: string; picked?: unknown; loaded?: boolean } = {},
  over: Record<string, () => unknown> = {},
) {
  const decl = SETTINGS[id as keyof typeof SETTINGS] as any;
  if (!decl) throw new Error(`liveField: ${id} is not declared`);
  let stored = Object.hasOwn(state, "stored") ? state.stored : decl.default;
  const read = () => ({ values: { [id]: decl.secret === true ? decl.default : stored } });
  const spec = {
    screen: id.slice(0, id.indexOf(".")),
    label: "Test",
    save: decl.save,
    settings: [id],
    read: async () => read(),
    write: async (_t: unknown, next: Record<string, unknown>) => {
      stored = next[id];
      return { ok: true, read: read() };
    },
  };
  const opts: Record<string, unknown> = {};
  if (decl.visibleWhen || decl.enabledWhen) opts.outside = () => undefined;
  if (decl.available) opts.available = () => true;
  const form = createForm(spec as never, (async () => new Response("{}")) as never, cells as never, opts as never);
  owners.set(form as object, () => stored);
  if (state.loaded !== false) await form.load();
  const field = form.field(id as never) as any;
  if (state.typed !== undefined) field.input(state.typed);
  if (Object.hasOwn(state, "picked")) field.pick(state.picked);
  return (Object.keys(over).length ? { ...field, ...over } : field) as any;
}

function mount(b: Boot, component: unknown, props: () => Record<string, unknown>) {
  const root = makeNode(b.doc, "root");
  b.doc.setRoot(root);
  const dispose = b.shim.render(() => b.solid.createComponent(component as never, props() as never), root);
  return { root, dispose };
}

const marks = (root: DomNode, mark: string) => findAll(root, (n) => n.kind === "el" && n.props?.["data-item"] === mark);
const byId = (root: DomNode, id: string) => findAll(root, (n) => n.kind === "el" && n.id === id);
const inputs = (root: DomNode) => findAll(root, (n) => n.kind === "el" && (n.tag === "input" || n.tag === "textarea" || n.tag === "select"));
const attr = (node: DomNode | undefined, name: string) => (node ? node.props?.[name] : undefined);
const inputById = (root: DomNode, id: string) => byId(root, id).find((n) => n.tag === "input" || n.tag === "textarea" || n.tag === "select");
const optionsOf = (node: DomNode | undefined) => (node ? findAll(node, (n) => n.kind === "el" && n.tag === "option") : []);
const selectedOptionValue = (node: DomNode | undefined): string | undefined => {
  const picked = optionsOf(node).find((o) => o.props?.selected === true);
  return picked ? String(picked.props?.value ?? "") : node?.value;
};
const chooseSelect = (node: DomNode | undefined, value: string) => {
  assert.ok(node, "a select to change");
  (node as unknown as { value: string }).value = value;
  fireBubble(node!, ["onChange"], { type: "change" });
};
const pickRadio = (node: DomNode | undefined, checked = true) => {
  assert.ok(node, "a radio to pick");
  (node as unknown as { checked: boolean }).checked = checked;
  fireBubble(node!, ["onChange"], { type: "change" });
};
const pickSwitch = (node: DomNode | undefined, checked: boolean) => {
  assert.ok(node, "a checkbox to toggle");
  (node as unknown as { checked: boolean }).checked = checked;
  fireBubble(node!, ["onChange"], { type: "change" });
};
const buttonNamed = (root: DomNode, text: string) => findAll(root, (n) => n.kind === "el" && n.tag === "button" && domText(n).trim() === text)[0];

/** A staged form over one composite setting, in memory over plain cells (parts read/write its keys). */
async function compositeForm(setting: string, initial: Record<string, unknown>) {
  const state = { doc: { ...initial } };
  const spec = {
    screen: setting.slice(0, setting.indexOf(".")),
    label: "Test",
    save: "staged",
    settings: [setting],
    read: async () => ({ values: { [setting]: state.doc } }),
    write: async (_t: unknown, next: Record<string, unknown>) => {
      state.doc = (next[setting] as Record<string, unknown>) ?? {};
      return { ok: true, read: { values: { [setting]: state.doc } } };
    },
  };
  const form = createForm(spec as never, (async () => new Response("{}")) as never, cells as never, { outside: () => "self" });
  await form.load();
  return { form, state };
}

type PartExtra = Partial<PartSpec<any, any>>;
const keyPart = (key: string, label: string, kind: PartSpec<any, any>["kind"], extra: PartExtra = {}): PartSpec<any, any> => ({
  key,
  label,
  kind,
  read: (whole) => (whole as Record<string, unknown> | null)?.[key],
  toValue: (whole, value) => ({ ...((whole as Record<string, unknown> | null) ?? {}), [key]: value }),
  ...extra,
});

/** A choice form whose live values come from `choicesNow` (item 67). */
async function choicesFromForm(id: string, stored: unknown, live: readonly (string | number | null)[]) {
  const state = { stored };
  const spec: FormSpec<any> = {
    screen: id.slice(0, id.indexOf(".")) as FormSpec<any>["screen"],
    label: "Test",
    save: "staged",
    settings: [id],
    choicesFrom: [id],
    read: async () => ({ values: { [id]: state.stored } }),
    write: async (_t, next) => {
      state.stored = (next as Record<string, unknown>)[id];
      return { ok: true, read: { values: { [id]: state.stored } } };
    },
  };
  const form = createForm(spec, (async () => new Response("{}")) as never, cells as never, { choicesNow: (k) => (k === id ? live : undefined) });
  await form.load();
  return { form, state };
}

/** A Keyboard set-pick form (keyboard.set over keyboard.sets, item 142's optionsFrom). */
async function keyboardSetForm(setName: string) {
  const state = {
    values: {
      "keyboard.set": null as unknown,
      "keyboard.sets": [{ id: setName.toLowerCase(), name: setName, defaults: {}, overrides: {} }],
    } as Record<string, unknown>,
  };
  const spec: FormSpec<any> = {
    screen: "keyboard",
    label: "Keyboard",
    save: "immediate",
    settings: ["keyboard.set", "keyboard.sets"],
    optionsFrom: optionsFromField,
    read: async () => ({ values: { ...state.values } }),
    write: async (_t, next) => {
      state.values = { ...(next as Record<string, unknown>) };
      return { ok: true, read: { values: { ...state.values } } };
    },
  };
  const form = createForm(spec, (async () => new Response("{}")) as never, cells as never);
  await form.load();
  return { form, state, field: form.field("keyboard.set") };
}

test("item 186: every kit row and drawer follows a swapped field — the new field changes, the old one doesn't, and ids, marks and problems follow", async () => {
  mockFetch();
  const b = await boot();
  const fx = b.fixture;
  const failures: string[] = [];
  const run = async (name: string, fn: () => Promise<void>) => {
    try {
      await fn();
    } catch (err) {
      failures.push(`${name}: ${err instanceof Error ? err.message : String(err)}`);
    }
  };
  const each = async (fn: () => Promise<void>) => {
    const rootDoc = b.doc;
    void rootDoc;
    await tick();
    await fn();
  };

  try {
    await run("text", async () => {
      const A = await liveField("profiles.default", { stored: "default-a" });
      const B = await liveField("mesh.host-name", { stored: "host-b" });
      const [field, setField] = b.solid.createSignal<any>(A);
      const { root, dispose } = mount(b, fx.TextMount, () => ({ get field() { return field(); } }));
      await each(async () => {
        assert.ok(marks(root, "profiles.default").length > 0, "A's row is drawn");
        assert.equal(inputById(root, "setting-profiles.default")?.value, "default-a");
        setField(B);
        await tick();
        assert.equal(marks(root, "profiles.default").length, 0, "A's mark is gone");
        assert.ok(marks(root, "mesh.host-name").length > 0, "B's mark is drawn");
        const box = inputById(root, "setting-mesh.host-name");
        assert.ok(box, "the box's id follows B");
        assert.equal(box?.value, "host-b", "the box shows B's value");
        typeText(box!, "   ");
        await tick();
        assert.ok(marks(root, "mesh.host-name#problems").length > 0, "B's problem mark follows");
        assert.ok(byId(root, "setting-mesh.host-name-error").length > 0, "the problem's id follows B");
        assert.equal(A.value(), "default-a", "A was not changed by typing into B's box");
        typeText(box!, "renamed-b");
        await tick();
        assert.equal(B.value(), "renamed-b", "typing changes the new field");
        assert.equal(A.value(), "default-a", "the old field is unchanged");
        assert.equal(marks(root, "mesh.host-name#problems").length, 0, "the problem clears on B");
        assert.ok(marks(root, "mesh.host-name#problems").length === 0 && marks(root, "profiles.default#problems").length === 0);
      });
      dispose();
    });

    await run("number", async () => {
      const A = await liveField("general.worker-priority", { stored: 5 });
      const B = await liveField("overseer.running-at-once", { stored: 7 });
      const [field, setField] = b.solid.createSignal<any>(A);
      const { root, dispose } = mount(b, fx.NumberMount, () => ({ get field() { return field(); } }));
      await each(async () => {
        assert.equal(inputById(root, "setting-general.worker-priority")?.value, "5");
        setField(B);
        await tick();
        assert.equal(marks(root, "general.worker-priority").length, 0);
        assert.ok(marks(root, "overseer.running-at-once").length > 0);
        const box = inputById(root, "setting-overseer.running-at-once");
        assert.ok(box, "the number box's id follows B");
        assert.equal(box?.value, "7");
        typeText(box!, "nope");
        await tick();
        assert.ok(marks(root, "overseer.running-at-once#problems").length > 0, "B's problem follows");
        assert.ok(byId(root, "setting-overseer.running-at-once-error").length > 0, "the problem's id follows B");
        assert.equal(A.value(), 5, "A untouched");
        typeText(box!, "9");
        await tick();
        assert.equal(B.value(), 9);
        assert.equal(A.value(), 5);
      });
      dispose();
    });

    await run("number drawer (unlimited)", async () => {
      const A = await liveField("general.worker-priority", { stored: 5 });
      const B = await liveField("overseer.running-at-once", { stored: 7 });
      const copy = { unlimited: { label: "Unlimited" } } as RowCopy<any>;
      const [field, setField] = b.solid.createSignal<any>(A);
      const { root, dispose } = mount(b, fx.NumberDrawerMount, () => ({ get field() { return field(); }, copy }));
      await each(async () => {
        assert.ok(marks(root, "general.worker-priority#unlimited").length > 0);
        setField(B);
        await tick();
        assert.equal(marks(root, "general.worker-priority#unlimited").length, 0, "A's unlimited line is gone");
        assert.ok(marks(root, "overseer.running-at-once#unlimited").length > 0, "B's unlimited mark follows");
        const box = inputById(root, "setting-overseer.running-at-once");
        assert.ok(box, "the box's id follows B");
        typeText(box!, "12");
        await tick();
        assert.equal(B.value(), 12);
        assert.equal(A.value(), 5);
      });
      dispose();
    });

    await run("switch", async () => {
      const A = await liveField("alignment.visuals", { stored: false });
      const B = await liveField("alignment.review", { stored: true }, { problem: () => "Switch problem." });
      const [field, setField] = b.solid.createSignal<any>(A);
      const { root, dispose } = mount(b, fx.SwitchMount, () => ({ get field() { return field(); } }));
      await each(async () => {
        assert.equal(inputById(root, "setting-alignment.visuals")?.props?.checked, false);
        assert.equal(marks(root, "alignment.review").length, 0);
        setField(B);
        await tick();
        assert.equal(marks(root, "alignment.visuals").length, 0);
        assert.ok(marks(root, "alignment.review").length > 0);
        const toggle = inputById(root, "setting-alignment.review");
        assert.ok(toggle, "the switch's id follows B");
        assert.equal(toggle?.props?.checked, true, "the switch's checked follows B");
        assert.ok(marks(root, "alignment.review#problems").length > 0, "B's problem mark follows");
        assert.ok(byId(root, "setting-alignment.review-error").length > 0, "the problem's id follows B");
        pickSwitch(toggle, false);
        await tick();
        assert.equal(B.value(), false, "toggling changes the new field");
        assert.equal(A.value(), false, "the old field keeps its own value");
        assert.ok(byId(root, "setting-alignment.review-changed").length > 0, "Changed follows B");
      });
      dispose();
    });

    await run("choice cards", async () => {
      const A = await liveField("alignment.eagerness", { stored: "eager" });
      const B = await liveField("alignment.style", { stored: "pm" }, { problem: () => "Pick a style." });
      const copy = {
        choices: {
          eager: { label: "Eager" },
          careful: { label: "Careful" },
          pm: { label: "Project manager" },
          simplified: { label: "Simplified" },
          default: { label: "Technical" },
        },
      } as RowCopy<any>;
      const [field, setField] = b.solid.createSignal<any>(A);
      const { root, dispose } = mount(b, fx.ChoiceMount, () => ({ get field() { return field(); }, copy }));
      await each(async () => {
        assert.ok(marks(root, "alignment.eagerness#eager").length > 0);
        assert.ok(findAll(root, (n) => n.kind === "el" && n.props?.value === "eager" && n.props?.checked === true).length > 0);
        setField(B);
        await tick();
        assert.equal(marks(root, "alignment.eagerness#eager").length, 0, "A's option mark is gone");
        assert.ok(marks(root, "alignment.style#pm").length > 0, "B's option mark is drawn");
        assert.ok(marks(root, "alignment.style#problems").length > 0, "B's problem mark follows");
        assert.ok(byId(root, "setting-alignment.style-error").length > 0, "the problem's id follows B");
        const radios = findAll(root, (n) => n.kind === "el" && n.tag === "input" && n.props?.type === "radio");
        assert.ok(radios.some((r) => r.props?.value === "pm" && r.props?.checked === true), "B's choice is checked");
        assert.ok(radios.some((r) => r.props?.name === "setting-alignment.style"));
        pickRadio(radios.find((r) => r.props?.value === "simplified"));
        await tick();
        assert.equal(B.value(), "simplified", "picking a card changes the new field");
        assert.equal(A.value(), "eager", "the old field is unchanged");
      });
      dispose();
    });

    await run("choice select", async () => {
      const A = await liveField("alignment.eagerness", { stored: "careful" });
      const B = await liveField("alignment.style", { stored: "simplified" }, { problem: () => "Pick a style." });
      const copy = {
        as: "select",
        choices: {
          eager: { label: "Eager" },
          careful: { label: "Careful" },
          pm: { label: "Project manager" },
          simplified: { label: "Simplified" },
          default: { label: "Technical" },
        },
      } as RowCopy<any>;
      const [field, setField] = b.solid.createSignal<any>(A);
      const { root, dispose } = mount(b, fx.ChoiceSelectMount, () => ({ get field() { return field(); }, copy }));
      await each(async () => {
        assert.equal(inputById(root, "setting-alignment.eagerness")?.value, "careful");
        setField(B);
        await tick();
        assert.equal(marks(root, "alignment.eagerness").length, 0);
        assert.ok(marks(root, "alignment.style").length > 0);
        assert.ok(marks(root, "alignment.style#problems").length > 0, "B's problem mark follows");
        const select = inputById(root, "setting-alignment.style");
        assert.ok(select, "the select's id follows B");
        assert.equal(select?.value, "simplified", "the select shows B's value");
        chooseSelect(select, "default");
        await tick();
        assert.equal(B.value(), "default", "choosing changes the new field");
        assert.equal(A.value(), "careful", "the old field is unchanged");
      });
      dispose();
    });

    await run("choice cards drawer (optionsFrom/card path)", async () => {
      const A = await liveField("alignment.eagerness", { stored: "eager" });
      const B = await liveField("alignment.style", { stored: "pm" });
      const copy = { choices: { eager: { label: "Eager" }, careful: { label: "Careful" }, pm: { label: "PM" }, simplified: { label: "Simplified" }, default: { label: "Technical" } } } as RowCopy<any>;
      const [field, setField] = b.solid.createSignal<any>(A);
      const { root, dispose } = mount(b, fx.ChoiceCardsMount, () => ({ get field() { return field(); }, copy }));
      await each(async () => {
        assert.ok(marks(root, "alignment.eagerness#eager").length > 0);
        setField(B);
        await tick();
        assert.ok(marks(root, "alignment.style#pm").length > 0, "the cards row's mark follows B");
        assert.equal(marks(root, "alignment.eagerness#eager").length, 0);
        const radios = findAll(root, (n) => n.kind === "el" && n.tag === "input" && n.props?.type === "radio");
        pickRadio(radios.find((r) => r.props?.value === "default"));
        await tick();
        assert.equal(B.value(), "default");
        assert.equal(A.value(), "eager");
      });
      dispose();
    });

    await run("choice select drawer (outside path)", async () => {
      const A = await liveField("memory.size-uniichat", { stored: 96 as never });
      const B = await liveField("memory.size-zoomable", { stored: 96 as never });
      const copy = {
        as: "select",
        choices: { 16: { label: "16" }, 32: { label: "32" }, 64: { label: "64" }, 128: { label: "128" }, 256: { label: "256" } },
        outside: "{range}",
        outsideHint: "About {range}.",
      } as RowCopy<any>;
      const values = (v: unknown) => ({ range: `size ${String(v)}` });
      const [field, setField] = b.solid.createSignal<any>(A);
      const { root, dispose } = mount(b, fx.ChoiceOutsideMount, () => ({ get field() { return field(); }, copy, values }));
      await each(async () => {
        assert.ok(marks(root, "memory.size-uniichat#outside").length > 0, "A's outside option is drawn");
        setField(B);
        await tick();
        assert.equal(marks(root, "memory.size-uniichat#outside").length, 0, "A's mark is gone");
        assert.ok(marks(root, "memory.size-zoomable#outside").length > 0, "B's outside mark follows");
        assert.ok(marks(root, "memory.size-zoomable#64").length > 0, "B's declared choices follow");
        const select = inputById(root, "setting-memory.size-zoomable");
        assert.ok(select, "the select's id follows B");
        chooseSelect(select, "64");
        await tick();
        assert.equal(B.value(), 64);
        assert.equal(A.value(), 96, "the old field keeps its stored outside value");
      });
      dispose();
    });

    await run("choice select drawer (optionsFrom path)", async () => {
      const A = await keyboardSetForm("Set A");
      const B = await keyboardSetForm("Set B");
      const [field, setField] = b.solid.createSignal<any>(A.field);
      const copy = { as: "select" } as RowCopy<any>;
      const { root, dispose } = mount(b, fx.ChoiceOptionsFromMount, () => ({ get field() { return field(); }, copy }));
      const aOpt = (A.field.options() as readonly unknown[])[0] as { id: string; name: string };
      const bOpt = (B.field.options() as readonly unknown[])[0] as { id: string; name: string };
      await each(async () => {
        assert.ok(marks(root, `keyboard.set#${aOpt.id}`).length > 0, "A's source option is drawn");
        assert.equal(marks(root, `keyboard.set#${bOpt.id}`).length, 0);
        setField(B.field);
        await tick();
        assert.ok(marks(root, `keyboard.set#${bOpt.id}`).length > 0, "B's source options follow the new field");
        assert.equal(marks(root, `keyboard.set#${aOpt.id}`).length, 0, "A's source options are gone");
        const select = inputById(root, "setting-keyboard.set");
        assert.ok(select);
        chooseSelect(select, bOpt.id);
        await tick();
        await tick();
        assert.deepEqual(B.field.value(), bOpt, "picking changes the new field");
        assert.equal(A.field.value(), null, "the old field is unchanged");
      });
      dispose();
    });

    await run("choice-from drawer (cards and select)", async () => {
      for (const as of [undefined, "select"] as const) {
        const live = ["eager", "careful", "pm", "simplified", "default"];
        const A = await choicesFromForm("alignment.eagerness", "eager", live);
        const B = await choicesFromForm("alignment.style", "pm", live);
        const offers: readonly DynamicChoice[] = [
          { value: "eager", label: "Eager" },
          { value: "careful", label: "Careful" },
          { value: "pm", label: "Project manager" },
          { value: "simplified", label: "Simplified" },
          { value: "default", label: "Technical" },
        ];
        const page = { forms: [A.form], views: { offers: () => offers } };
        const copy = { choicesFrom: "offers", ...(as ? { as } : {}) } as RowCopy<any>;
        const [field, setField] = b.solid.createSignal<any>(A.form.field("alignment.eagerness"));
        const { root, dispose } = mount(b, fx.ChoiceFromMount, () => ({ get field() { return field(); }, copy, page }));
        await each(async () => {
          assert.ok(marks(root, "alignment.eagerness#eager").length > 0, `${as ?? "cards"}: A's option is drawn`);
          setField(B.form.field("alignment.style"));
          await tick();
          assert.ok(marks(root, "alignment.style#pm").length > 0, `${as ?? "cards"}: B's option mark follows`);
          assert.equal(marks(root, "alignment.eagerness#eager").length, 0, `${as ?? "cards"}: A's mark is gone`);
          if (as === "select") {
            const select = inputById(root, "setting-alignment.style");
            assert.ok(select, "the select's id follows B");
            chooseSelect(select, "default");
          } else {
            const radios = findAll(root, (n) => n.kind === "el" && n.tag === "input" && n.props?.type === "radio");
            pickRadio(radios.find((r) => r.props?.value === "default"));
          }
          await tick();
          assert.equal(B.form.field("alignment.style").value(), "default", `${as ?? "cards"}: picking changes the new field`);
          assert.equal(A.form.field("alignment.eagerness").value(), "eager", `${as ?? "cards"}: the old field is unchanged`);
        });
        dispose();
      }
    });

    await run("list row (items and lines)", async () => {
      for (const lines of [false, true]) {
        const A = await liveField("models.providers-off", { stored: ["a", "b"] });
        const B = await liveField("models.subagent-providers-off", { stored: ["x", "y"] });
        const copy = (lines ? { lines: { rows: 2 } } : undefined) as RowCopy<any> | undefined;
        const [field, setField] = b.solid.createSignal<any>(A);
        const { root, dispose } = mount(b, fx.ListMount, () => ({ get field() { return field(); }, copy }));
        await each(async () => {
          assert.ok(marks(root, "models.providers-off").length > 0);
          setField(B);
          await tick();
          assert.equal(marks(root, "models.providers-off").length, 0);
          assert.ok(marks(root, "models.subagent-providers-off").length > 0, "the list's mark follows B");
          if (lines) {
            const area = inputById(root, "setting-models.subagent-providers-off-lines");
            assert.ok(area, "the textarea's id follows B");
            typeText(area!, "q\nr");
          } else {
            const first = inputById(root, "setting-models.subagent-providers-off-0");
            assert.ok(first, "the item input's id follows B");
            assert.equal(first?.value, "x");
            typeText(first!, "changed");
          }
          await tick();
          assert.deepEqual(B.value(), lines ? ["q", "r"] : ["changed", "y"], "typing changes the new list field");
          assert.deepEqual(A.value(), ["a", "b"], "the old list field is unchanged");
        });
        dispose();
      }
    });

    await run("model row: ref", async () => {
      const { form } = await compositeForm("profiles.helpers", {
        refA: { model: "openai/gpt-5.2", thinking: null } satisfies ModelRefPick,
        refB: { model: "zai/glm-5.3", thinking: null } satisfies ModelRefPick,
      });
      const A = form.part("profiles.helpers", keyPart("refA", "Ref A", "model") as never) as any;
      const B = form.part("profiles.helpers", keyPart("refB", "Ref B", "model") as never) as any;
      const copy = { picker: "ref" } as RowCopy<any>;
      const [field, setField] = b.solid.createSignal<any>(A);
      const { root, dispose } = mount(b, fx.ModelRefMount, () => ({ get field() { return field(); }, copy }));
      await each(async () => {
        await until(() => marks(root, "profiles.helpers#refA#value").length > 0, "the ref row draws");
        setField(B);
        await tick();
        assert.equal(marks(root, "profiles.helpers#refA#value").length, 0, "A's model mark is gone");
        assert.ok(marks(root, "profiles.helpers#refB#value").length > 0, "B's model mark follows");
        const select = inputById(root, "setting-profiles.helpers#refB-model");
        assert.ok(select, "the model select's id follows B");
        assert.equal(selectedOptionValue(select), "zai/glm-5.3", "the select shows B's ref");
        await until(() => optionsOf(select).some((o) => o.props?.value === "zai/glm-4.6"), "models list loaded");
        chooseSelect(select, "zai/glm-4.6");
        await tick();
        assert.deepEqual(B.value(), { model: "zai/glm-4.6", thinking: null }, "picking changes the new field");
        assert.deepEqual(A.value(), { model: "openai/gpt-5.2", thinking: null }, "the old field is unchanged");
      });
      dispose();
    });

    await run("model row: pick", async () => {
      const { form } = await compositeForm("profiles.helpers", {
        pickA: { model: "openai/gpt-5.2" } satisfies ModelPick,
        pickB: { model: "zai/glm-5.3" } satisfies ModelPick,
      });
      const A = form.part("profiles.helpers", keyPart("pickA", "Pick A", "model") as never) as any;
      const B = form.part("profiles.helpers", keyPart("pickB", "Pick B", "model") as never) as any;
      const copy = { picker: "pick" } as RowCopy<any>;
      const [field, setField] = b.solid.createSignal<any>(A);
      const { root, dispose } = mount(b, fx.ModelPickMount, () => ({ get field() { return field(); }, copy }));
      await each(async () => {
        await until(() => marks(root, "profiles.helpers#pickA#value").length > 0, "the pick row draws");
        setField(B);
        await tick();
        assert.equal(marks(root, "profiles.helpers#pickA#value").length, 0);
        assert.ok(marks(root, "profiles.helpers#pickB#value").length > 0, "the pick row's mark follows B");
        const select = inputById(root, "setting-profiles.helpers#pickB-model");
        assert.ok(select, "the model select's id follows B");
        await until(() => optionsOf(select).some((o) => o.props?.value === "zai/glm-4.6"), "the pick models list loaded");
        chooseSelect(select, "zai/glm-4.6");
        await tick();
        assert.equal((B.value() as ModelPick).model, "zai/glm-4.6", "picking changes the new field");
        assert.equal((A.value() as ModelPick).model, "openai/gpt-5.2", "the old field is unchanged");
      });
      dispose();
    });

    await run("model row: worker offers (delegate, background, overseer)", async () => {
      const workerA: WorkerChoice = { backend: "claude-code", model: "claude-sonnet-5-5", effort: "low" };
      const workerB: WorkerChoice = { backend: "pi", model: "zai/glm-5.3", effort: "high" };
      for (const [which, component, copy] of [
        ["delegate", fx.ModelWorkerMount, { picker: "worker" }],
        ["background", fx.ModelWorkerBackgroundMount, { picker: "worker", offer: "background", words: { turnedOff: " — turned off", notVerified: " — not verified", notOffered: " — not offered", choose: "Choose a model", checking: "Checking…" } }],
        ["overseer", fx.ModelWorkerOverseerMount, { picker: "worker", offer: "overseer", words: { loading: "Loading the backends…", failed: "Couldn't load the backends. Saved: {backend} · {model} · {effort}." } }],
      ] as const) {
        const { form } = await compositeForm("profiles.helpers", { workerA, workerB });
        const A = form.part("profiles.helpers", keyPart("workerA", "Worker A", "model") as never) as any;
        const B = form.part("profiles.helpers", keyPart("workerB", "Worker B", "model") as never) as any;
        const [field, setField] = b.solid.createSignal<any>(A);
        const { root, dispose } = mount(b, component, () => ({ get field() { return field(); }, copy: copy as RowCopy<any> }));
        await each(async () => {
          await until(() => inputById(root, "setting-profiles.helpers#workerA-effort") !== undefined, `${which}: the row draws its selects`);
          await until(() => optionsOf(inputById(root, "setting-profiles.helpers#workerA-model")).some((o) => o.props?.value === "claude-sonnet-5-5"), `${which}: options loaded`);
          setField(B);
          await tick();
          assert.equal(marks(root, "profiles.helpers#workerA").length, 0, `${which}: A's row mark is gone`);
          assert.ok(marks(root, "profiles.helpers#workerB").length > 0, `${which}: B's row mark follows`);
          const modelSelect = inputById(root, "setting-profiles.helpers#workerB-model");
          assert.ok(modelSelect, `${which}: the model select's id follows B`);
          await until(() => optionsOf(inputById(root, "setting-profiles.helpers#workerB-effort")).some((o) => o.props?.value === "off"), `${which}: B's effort levels loaded`);
          chooseSelect(inputById(root, "setting-profiles.helpers#workerB-effort"), "off");
          await tick();
          assert.equal((B.value() as WorkerChoice).effort, "off", `${which}: picking changes the new field`);
          assert.deepEqual(A.value(), workerA, `${which}: the old field is unchanged`);
        });
        dispose();
      }
    });

    await run("model+thinking row", async () => {
      const A = await liveField("overseer.model", { stored: "openai/gpt-5.2" });
      const thinkingA = await liveField("overseer.thinking", { stored: "low" as never });
      const B = await liveField("summaries.titles-primary", { stored: "zai/glm-5.3" });
      const thinkingB = await liveField("profiles.default", { stored: null });
      const [model, setModel] = b.solid.createSignal<any>(A);
      const [thinking, setThinking] = b.solid.createSignal<any>(thinkingA);
      const { root, dispose } = mount(b, fx.ModelThinkingMount, () => ({ get model() { return model(); }, get thinking() { return thinking(); } }));
      await each(async () => {
        assert.ok(marks(root, "overseer.model").length > 0);
        assert.ok(marks(root, "overseer.thinking").length > 0);
        setModel(B);
        setThinking(thinkingB);
        await tick();
        assert.equal(marks(root, "overseer.model").length, 0, "A's model mark is gone");
        assert.equal(marks(root, "overseer.thinking").length, 0, "A's thinking mark is gone");
        assert.ok(marks(root, "summaries.titles-primary").length > 0, "B's model mark follows");
        assert.ok(marks(root, "profiles.default").length > 0, "B's thinking mark follows");
        const select = inputById(root, "setting-summaries.titles-primary");
        assert.ok(select, "the model select's id follows B");
        await until(() => optionsOf(select).some((o) => o.props?.value === "zai/glm-4.6"), "model options loaded");
        chooseSelect(select, "zai/glm-4.6");
        await tick();
        assert.equal(B.value(), "zai/glm-4.6", "picking changes the new model field");
        assert.equal(A.value(), "openai/gpt-5.2", "the old model field is unchanged");
        assert.equal(thinkingB.value(), null, "the new thinking field is its own");
      });
      dispose();
    });

    await run("part-pick button", async () => {
      const { form } = await compositeForm("public-links.gateway", { pickA: "old-a", pickB: "old-b" });
      const A = form.part("public-links.gateway", keyPart("pickA", "Pick A", "text") as never) as any;
      const B = form.part("public-links.gateway", keyPart("pickB", "Pick B", "text") as never) as any;
      const [field, setField] = b.solid.createSignal<any>(A);
      const { root, dispose } = mount(b, fx.PartPickMount, () => ({ get field() { return field(); }, part: "choose", value: "picked", label: "Use It" }));
      await each(async () => {
        assert.ok(marks(root, "public-links.gateway#pickA#choose").length > 0);
        setField(B);
        await tick();
        assert.equal(marks(root, "public-links.gateway#pickA#choose").length, 0, "A's button mark is gone");
        assert.ok(marks(root, "public-links.gateway#pickB#choose").length > 0, "B's button mark follows");
        assert.equal(attr(marks(root, "public-links.gateway#pickB#choose")[0], "data-part-pick"), "public-links.gateway#pickB");
        mouseClick(b.doc, marks(root, "public-links.gateway#pickB#choose")[0]!);
        await tick();
        assert.equal(B.value(), "picked", "the press changes the new field");
        assert.equal(A.value(), "old-a", "the old field is unchanged");
      });
      dispose();
    });

    await run("part-save button", async () => {
      const A = await liveField("profiles.default", { stored: "a" });
      const B = await liveField("mesh.host-name", { stored: "b", typed: "typed-b" });
      const [field, setField] = b.solid.createSignal<any>(A);
      const { root, dispose } = mount(b, fx.PartSaveMount, () => ({ get field() { return field(); }, label: "Save" }));
      await each(async () => {
        assert.equal(attr(findAll(root, (n) => n.kind === "el" && n.tag === "button")[0], "data-part-save"), "profiles.default");
        assert.equal(findAll(root, (n) => n.kind === "el" && n.tag === "button")[0]?.props?.disabled, true, "A is clean: off");
        setField(B);
        await tick();
        const button = findAll(root, (n) => n.kind === "el" && n.tag === "button")[0];
        assert.equal(attr(button, "data-part-save"), "mesh.host-name", "the button's binding mark follows B");
        assert.equal(button?.props?.disabled, false, "B is dirty: on");
        mouseClick(b.doc, button!);
        await tick();
        await tick();
        assert.equal(ownerOf(B), "typed-b", "the press saves the new field's form");
        assert.equal(ownerOf(A), "a", "the old field's form is untouched");
      });
      dispose();
    });

    await run("reorder controls", async () => {
      const A = await liveField("models.providers-off", { stored: ["a", "b", "c"] });
      const B = await liveField("models.subagent-providers-off", { stored: ["x", "y", "z"] });
      const copy: ReorderCopy = { up: "Up", down: "Down", upName: "Move {item} up", downName: "Move {item} down" };
      const [field, setField] = b.solid.createSignal<any>(A);
      const { root, dispose } = mount(b, fx.ReorderMount, () => ({ get field() { return field(); }, index: 1, count: 3, item: "Item", copy, part: "order" }));
      await each(async () => {
        assert.ok(marks(root, "models.providers-off#order").length > 0);
        setField(B);
        await tick();
        assert.equal(marks(root, "models.providers-off#order").length, 0, "A's reorder mark is gone");
        assert.ok(marks(root, "models.subagent-providers-off#order").length > 0, "B's reorder mark follows");
        const wrapper = findAll(root, (n) => n.kind === "el" && n.props?.class === "cluster reorder")[0];
        assert.equal(attr(wrapper, "data-reorder"), "models.subagent-providers-off", "the wrapper's field id follows B");
        const down = findAll(root, (n) => n.kind === "el" && n.tag === "button" && n.props?.["data-reorder-by"] === "down")[0];
        mouseClick(b.doc, down!);
        await tick();
        assert.deepEqual(B.value(), ["x", "z", "y"], "the press moves the new field's list");
        assert.deepEqual(A.value(), ["a", "b", "c"], "the old field's list is unchanged");
      });
      dispose();
    });

    await run("key recorder row", async () => {
      const { form } = await compositeForm("public-links.gateway", { chordA: "a", chordB: "b" });
      const A = form.part("public-links.gateway", keyPart("chordA", "New session", "text") as never) as any;
      const B = form.part("public-links.gateway", keyPart("chordB", "Other session", "text") as never) as any;
      const [field, setField] = b.solid.createSignal<any>(A);
      const { root, dispose } = mount(b, fx.KeyRecorderMount, () => ({ get field() { return field(); } }));
      const priorWindow = (globalThis as Record<string, unknown>).window;
      const listeners: ((e: any) => void)[] = [];
      (globalThis as Record<string, unknown>).window = {
        addEventListener: (type: string, fn: (e: any) => void) => {
          if (type === "keydown") listeners.push(fn);
        },
        removeEventListener: (type: string, fn: (e: any) => void) => {
          const i = listeners.indexOf(fn);
          if (i >= 0) listeners.splice(i, 1);
        },
      };
      try {
        await each(async () => {
          assert.ok(marks(root, "public-links.gateway#chordA").length > 0);
          assert.match(domText(marks(root, "public-links.gateway#chordA")[0]!), /New session/);
          setField(B);
          await tick();
          await tick();
          assert.equal(marks(root, "public-links.gateway#chordA").length, 0, "A's row mark is gone");
          assert.ok(marks(root, "public-links.gateway#chordB").length > 0, "B's row mark follows");
          assert.match(domText(marks(root, "public-links.gateway#chordB")[0]!), /Other session/, "the label follows B");
          const button = findAll(root, (n) => n.kind === "el" && n.tag === "button")[0]!;
          assert.equal(domText(button), "b", "the button shows B's chord");
          assert.match(String(attr(button, "aria-label")), /Other session/, "the button's name follows B");
          mouseClick(b.doc, button);
          await tick();
          await tick();
          assert.ok(listeners.length > 0, "the recorder listens for a keydown on the window");
          for (const fn of [...listeners]) fn({ key: "c", code: "KeyC", altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, repeat: false, isComposing: false, preventDefault() {}, stopImmediatePropagation() {} });
          await tick();
          mouseClick(b.doc, button);
          await tick();
          await tick();
          assert.equal(B.value(), "c", "recording changes the new field");
          assert.equal(A.value(), "a", "the old field is unchanged");
        });
      } finally {
        (globalThis as Record<string, unknown>).window = priorWindow;
        dispose();
      }
    });

    await run("composite choice", async () => {
      const A = await liveField("alignment.eagerness", { stored: "eager" });
      const B = await liveField("alignment.style", { stored: "pm" }, { problem: () => "Style problem." });
      const options = ["eager", "careful", "pm", "simplified", "default"].map((v) => ({
        key: v,
        label: v.toUpperCase(),
        value: v,
        is: (x: unknown) => x === v,
      }));
      const [field, setField] = b.solid.createSignal<any>(A);
      const { root, dispose } = mount(b, fx.CompositeChoiceMount, () => ({ get field() { return field(); }, options }));
      await each(async () => {
        assert.ok(marks(root, "alignment.eagerness#eager").length > 0);
        setField(B);
        await tick();
        assert.equal(marks(root, "alignment.eagerness#eager").length, 0, "A's option mark is gone");
        assert.ok(marks(root, "alignment.style#pm").length > 0, "B's option marks follow");
        assert.ok(marks(root, "alignment.style#problems").length > 0, "B's problem mark follows");
        const radios = findAll(root, (n) => n.kind === "el" && n.tag === "input" && n.props?.type === "radio");
        assert.ok(radios.some((r) => r.props?.value === "pm" && r.props?.checked === true), "B's option is checked");
        pickRadio(radios.find((r) => r.props?.value === "default"));
        await tick();
        assert.equal(B.value(), "default", "picking changes the new field");
        assert.equal(A.value(), "eager", "the old field is unchanged");
      });
      dispose();
    });

    await run("composite choice whose options are built anew on every pick (Public Links' route)", async () => {
      const field = await liveField("alignment.style", { stored: "pm" });
      // One option is offered only while it is chosen, so the cards after it change places.
      const options = () =>
        ["default", ...(field.value() === "pm" ? ["pm"] : []), "simplified"].map((v) => ({ key: v, label: v.toUpperCase(), hint: `${v}, now ${field.value()}`, group: v === "default" ? "One" : "Two", value: v, is: (x: unknown) => x === v }));
      const { root, dispose } = mount(b, fx.CompositeChoiceMount, () => ({ field, get options() { return options(); } }));
      const radio = (v: string) => findAll(root, (n) => n.kind === "el" && n.tag === "input" && n.props?.value === v)[0]!;
      const pressed = radio("simplified");
      pressed.focus!();
      pickRadio(pressed);
      await tick();
      assert.equal(field.value(), "simplified");
      assert.ok(radio("pm") === undefined, "the option offered only while chosen is gone");
      assert.ok(radio("simplified") === pressed, "the pressed radio is still the same element");
      assert.ok(b.doc.activeElement === pressed, "and keeps the focus");
      assert.ok(domText(marks(root, "alignment.style#simplified")[0]!).includes("now simplified"), "its words are the new options'");
      dispose();
    });

    await run("composite grid", async () => {
      const A = await liveField("alignment.eagerness", { stored: "eager" });
      const B = await liveField("alignment.style", { stored: "pm" });
      const options = ["eager", "careful", "pm", "simplified", "default"].map((v) => ({ key: v, label: v.toUpperCase(), value: v, is: (x: unknown) => x === v }));
      const [field, setField] = b.solid.createSignal<any>(A);
      const { root, dispose } = mount(b, fx.CompositeGridMount, () => ({ get field() { return field(); }, options, label: "Pick" }));
      await each(async () => {
        assert.ok(marks(root, "alignment.eagerness#eager").length > 0);
        setField(B);
        await tick();
        assert.equal(marks(root, "alignment.eagerness#eager").length, 0, "A's option mark is gone");
        assert.ok(marks(root, "alignment.style#pm").length > 0, "B's grid option marks follow");
        const grid = findAll(root, (n) => n.kind === "el" && n.props?.role === "radiogroup")[0];
        assert.equal(attr(grid, "data-grid-choice"), "alignment.style", "the grid's field id follows B");
        assert.ok(byId(root, "setting-alignment.style-option-3").length > 0, "the radio ids follow B");
        const radios = findAll(root, (n) => n.kind === "el" && n.tag === "input" && n.props?.type === "radio");
        pickRadio(radios.find((r) => r.props?.value === "default"));
        await tick();
        assert.equal(B.value(), "default", "picking changes the new field");
        assert.equal(A.value(), "eager", "the old field is unchanged");
      });
      dispose();
    });

    await run("composite edit button", async () => {
      const A = await liveField("profiles.yours", { stored: { rows: [], library: {} } as never });
      const B = await liveField("profiles.helpers", { stored: { rows: [], library: {} } as never });
      const stage = (whole: Readonly<Record<string, unknown>>) => {
        const key = Object.keys(whole)[0]!;
        return { [key]: { staged: key } };
      };
      const [field, setField] = b.solid.createSignal<any>(A);
      const [part, setPart] = b.solid.createSignal<any>("new");
      const { root, dispose } = mount(b, fx.CompositeEditMount, () => ({ get field() { return field(); }, get part() { return part(); }, stage }));
      await each(async () => {
        assert.ok(marks(root, "profiles.yours#new").length > 0, "A's edit button is drawn");
        b.solid.batch(() => {
          setPart("choose-helpers");
          setField(B);
        });
        await tick();
        assert.equal(marks(root, "profiles.yours#new").length, 0, "A's edit mark is gone");
        assert.ok(marks(root, "profiles.helpers#choose-helpers").length > 0, "B's edit mark follows");
        const button = marks(root, "profiles.helpers#choose-helpers")[0]!;
        assert.equal(attr(button, "data-edit-part"), "profiles.helpers", "the edit part's field id follows B");
        mouseClick(b.doc, button);
        await tick();
        await tick();
        await tick();
        assert.deepEqual(B.value(), { staged: "profiles.helpers" }, "the press stages the new field");
        assert.deepEqual(A.value(), { rows: [], library: {} }, "the old field is unchanged");
      });
      dispose();
    });

    await run("reset button (fields array)", async () => {
      const A = await liveField("profiles.default");
      const B = await liveField("alignment.visuals", { stored: true });
      const defaultB = B.decl.default;
      const [fields, setFields] = b.solid.createSignal<any[]>([A]);
      const { root, dispose } = mount(b, fx.ResetMount, () => ({ get fields() { return fields(); }, label: "Reset", part: "reset", screen: "alignment" }));
      await each(async () => {
        const button = () => findAll(root, (n) => n.kind === "el" && n.tag === "button")[0]!;
        assert.equal(button().props?.disabled, true, "A is at its default: off");
        setFields([B]);
        await tick();
        assert.equal(button().props?.disabled, false, "B is off its default: on (the fields array follows)");
        mouseClick(b.doc, button());
        await tick();
        assert.equal(B.value(), defaultB, "the press resets the new field");
        assert.equal(A.value(), null, "the old field is unchanged");
      });
      dispose();
    });
  } finally {
    globalThis.fetch = realFetch;
    b.restore();
    b.compiler.dispose();
  }
  assert.deepEqual(failures, [], `row kinds that kept the old binding:\n${failures.join("\n")}`);
});
