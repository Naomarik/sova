// Run: pnpm test -- src/lib/settings-rows-model.test.ts
// The Settings kit's model row (src/components/form/model-row.tsx), rendered with Solid's SSR build
// (src/lib/align-card-ssr.mjs): one row over the field binding, switching on copy.picker —
// worker (Backend/Model/Effort over Delegate's options, delegate-form.ts),
// pick (Provider/Model/Thinking over the model list, models.ts + model-pick.ts),
// ref (a model ref over the model list), for every state (default, null, changed, problem,
// disabled-with-why, hidden, a saved model the list doesn't hold, a missing picker throws).
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { DelegateOptions, ModelInfo } from "../../shared/protocol";
import { SETTINGS } from "../../shared/settings/index";
import { loadDelegateCatalog } from "../components/form/model-catalog";
import { loadModels } from "./models";

// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const { renderToString } = await import("solid-js/web");
const rows = await importSsr(new URL("../components/form/model-row.tsx", import.meta.url), (s: string) => import.meta.resolve(s));

const html = (f: () => unknown) =>
  renderToString(f as never)
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");
const attr = (out: string, tag: string, name: string) => new RegExp(`<${tag}[^>]*\\s${name}="([^"]*)"`).exec(out)?.[1];
const count = (out: string, piece: RegExp | string) => (typeof piece === "string" ? out.split(piece).length - 1 : (out.match(piece)?.length ?? 0));
const hasDisabled = (out: string, tag: string) => new RegExp(`<${tag}[^>]*\\sdisabled(?:=""|\\s|>)`).test(out);

function bind(decl: unknown, over: Record<string, () => unknown> = {}) {
  const d = decl as { default: unknown };
  const value = () => (over.value ? over.value() : d.default);
  return {
    decl,
    form: {},
    text: over.text ?? (() => String(value() ?? "")),
    value,
    saved: over.saved ?? (() => d.default),
    inForce: over.inForce ?? (() => undefined),
    problem: over.problem ?? (() => null),
    dirty: over.dirty ?? (() => false),
    shown: over.shown ?? (() => true),
    disabled: over.disabled ?? (() => null),
    input: () => {},
    pick: () => {},
    toDefault: () => {},
  };
}

// The catalogues the app's model pickers read, seeded through the same loaders they use.
const MODELS: ModelInfo[] = [
  { ref: "openai/gpt-5.2", provider: "openai", id: "gpt-5.2", favorite: false, thinkingLevels: ["off", "low", "medium", "high"] },
  { ref: "zai/glm-5.3", provider: "zai", id: "glm-5.3", favorite: false, thinkingLevels: ["off", "low", "high"] },
  { ref: "zai/glm-4.6", provider: "zai", id: "glm-4.6", favorite: false, thinkingLevels: ["off"] },
];
await loadModels(async () => MODELS);

const BACKENDS = [
  { id: "claude-code" as const, label: "Claude Code", efforts: ["low", "medium", "high", "max"] },
  { id: "pi" as const, label: "pi", efforts: ["off", "low", "medium", "high"] },
];
const OPTIONS: DelegateOptions = {
  backends: [
    { id: "claude-code", label: "Claude Code", models: [{ id: "claude-sonnet-5-5", name: "Claude Sonnet 5.5", efforts: ["low", "medium", "high", "max"] }] },
    { id: "pi", label: "pi", models: [{ id: "zai/glm-5.3", name: "zai/glm-5.3", efforts: ["off", "low", "high"] }] },
  ],
};
await loadDelegateCatalog(async () => OPTIONS, async () => ({ backends: BACKENDS }));

const summarizer = SETTINGS["memory.summarizer"];
const fallback = SETTINGS["memory.fallback"];
const assistant = SETTINGS["organizations.assistant-model"];
const overseerModel = SETTINGS["overseer.model"];

describe("model row: worker picker (Backend, Model, Effort)", () => {
  const choice = { backend: "claude-code", model: "claude-sonnet-5-5", effort: "high" };

  test("default: backend, model and effort selected from the declaration's value and Delegate's options, hint as #applies", () => {
    const out = html(() =>
      rows.ModelRow({
        field: bind(summarizer, { value: () => choice }),
        copy: { picker: "worker", hint: "The model that writes memory's summaries." },
      }),
    );
    assert.match(out, /<fieldset class="field picker row-model" data-item="memory\.summarizer">/);
    assert.match(out, /<legend class="field-label">Primary/);
    assert.match(out, /<select[^>]*id="setting-memory\.summarizer-backend"/);
    assert.match(out, /<select[^>]*id="setting-memory\.summarizer-model"/);
    assert.match(out, /<select[^>]*id="setting-memory\.summarizer-effort"/);
    assert.match(out, /<option value="claude-code" selected>Claude Code<\/option>/);
    assert.match(out, /<option value="pi">pi<\/option>/);
    assert.match(out, /<option value="claude-sonnet-5-5"[^>]*selected[^>]*>Claude Sonnet 5\.5<\/option>/);
    assert.match(out, /<option value="high" selected>high<\/option>/);
    for (const e of ["low", "medium", "max"]) assert.match(out, new RegExp(`<option value="${e}">${e}</option>`));
    assert.match(out, /data-item="memory\.summarizer#applies"/);
    assert.match(out, /The model that writes memory's summaries\./);
    assert.doesNotMatch(out, /Changed|field-error|disabled/);
  });

  test("a null fallback starts blank: backend first, Choose a model and Choose, Effort waits", () => {
    const out = html(() => rows.ModelRow({ field: bind(fallback, { value: () => null }), copy: { picker: "worker" } }));
    assert.match(out, /<legend class="field-label">Fallback/);
    assert.match(out, /<option value="claude-code" selected>Claude Code<\/option>/);
    assert.match(out, /<option value selected disabled>Choose a model<\/option>/);
    assert.match(out, /<option value selected disabled>Choose<\/option>/);
    assert.match(out, /<select[^>]*\sdisabled[^>]*id="setting-memory\.fallback-effort"/);
  });

  test("changed, problem and disabled-with-why: Changed word, one sentence wired to the selects, all wait with the reason", () => {
    const changed = html(() => rows.ModelRow({ field: bind(summarizer, { value: () => choice, dirty: () => true }), copy: { picker: "worker" } }));
    assert.match(changed, /<span class="chip row-changed"><i class="chip-dot" aria-hidden="true"><\/i>Changed<\/span>/);

    const problem = "Choose a model.";
    const bad = html(() =>
      rows.ModelRow({ field: bind(fallback, { value: () => null, problem: () => problem }), copy: { picker: "worker" } }),
    );
    assert.equal(count(bad, /class="field-error"/g), 1);
    assert.match(bad, /<span class="field-error" id="setting-memory\.fallback-error">Choose a model\.<\/span>/);
    assert.equal(count(bad, /aria-invalid="true"/g), 3, "each select");
    assert.match(bad, /aria-describedby="setting-memory\.fallback-error setting-memory\.fallback-hint"/);

    const off = html(() =>
      rows.ModelRow({ field: bind(summarizer, { value: () => choice, disabled: () => "Saving…" }), copy: { picker: "worker" } }),
    );
    assert.equal(count(off, /<select[^>]*\sdisabled/g), 3);
    assert.match(off, /<span class="field-hint row-why" id="setting-memory\.summarizer-why">Saving…<\/span>/);
  });

  test("hidden by visibleWhen: the row draws nothing", () => {
    const out = html(() => rows.ModelRow({ field: bind(summarizer, { value: () => choice, shown: () => false }), copy: { picker: "worker" } }));
    assert.doesNotMatch(out, /data-item|Primary/);
  });
});

describe("model row: pick picker (Provider, Model, Thinking)", () => {
  test("default: provider and model from the value over the model list, thinking from the model's ladder", () => {
    const out = html(() =>
      rows.ModelRow({
        field: bind(assistant, { value: () => ({ model: "zai/glm-5.3", thinking: "high" }) }),
        copy: { picker: "pick", hint: "Every organization uses it unless it picks its own." },
      }),
    );
    assert.match(out, /<fieldset class="field picker row-model" data-item="organizations\.assistant-model">/);
    assert.match(out, /<legend class="field-label">Default model/);
    assert.match(out, /<select[^>]*id="setting-organizations\.assistant-model-provider"/);
    assert.match(out, /<option value="openai">openai<\/option>/);
    assert.match(out, /<option value="zai" selected>zai<\/option>/);
    assert.match(out, /<select[^>]*id="setting-organizations\.assistant-model-model"/);
    assert.match(out, /<option value="zai\/glm-5\.3"[^>]*selected[^>]*title="zai\/glm-5\.3"/);
    assert.doesNotMatch(out, /<option value="openai\/gpt-5\.2"/, "only the chosen provider's models");
    assert.match(out, /<select[^>]*id="setting-organizations\.assistant-model-thinking"/);
    assert.match(out, /<option value>Model default<\/option>/);
    for (const l of ["off", "low"]) assert.match(out, new RegExp(`<option value="${l}">${l}</option>`));
    assert.match(out, /<option value="high" selected>high<\/option>/);
    assert.doesNotMatch(out, /<option value="medium"/, "not on this model's ladder");
    assert.match(out, /data-item="organizations\.assistant-model#applies"/);
    assert.match(out, /Every organization uses it unless it picks its own\./);
  });

  test("null: choose a provider and a model, Thinking waits", () => {
    const out = html(() => rows.ModelRow({ field: bind(assistant, { value: () => null }), copy: { picker: "pick" } }));
    assert.match(out, /<option value selected disabled>Choose a provider<\/option>/);
    assert.match(out, /<option value selected disabled>Choose a model<\/option>/);
    assert.match(out, /<select[^>]*\sdisabled[^>]*id="setting-organizations\.assistant-model-thinking"/);
    assert.match(out, /<option value selected>Model default<\/option>/);
  });

  test("a model with one thinking level disables Thinking; a saved model the list doesn't hold stays shown", () => {
    const flat = html(() => rows.ModelRow({ field: bind(assistant, { value: () => ({ model: "zai/glm-4.6" }) }), copy: { picker: "pick" } }));
    assert.match(flat, /<select[^>]*\sdisabled[^>]*id="setting-organizations\.assistant-model-thinking"/);

    const gone = html(() => rows.ModelRow({ field: bind(assistant, { value: () => ({ model: "gone/model-x" }) }), copy: { picker: "pick" } }));
    assert.match(gone, /<option value="gone" selected>gone<\/option>/);
    assert.match(gone, /<option value="gone\/model-x"[^>]*selected[^>]*>gone\/model-x — not available<\/option>/);
  });

  test("changed, problem and disabled-with-why", () => {
    const value = () => ({ model: "zai/glm-5.3" });
    const changed = html(() => rows.ModelRow({ field: bind(assistant, { value, dirty: () => true }), copy: { picker: "pick" } }));
    assert.match(changed, /Changed/);
    const bad = html(() => rows.ModelRow({ field: bind(assistant, { value, problem: () => "Pick a model." }), copy: { picker: "pick" } }));
    assert.equal(count(bad, /class="field-error"/g), 1);
    assert.match(bad, /Pick a model\./);
    assert.equal(count(bad, /aria-invalid="true"/g), 3);
    const off = html(() => rows.ModelRow({ field: bind(assistant, { value, disabled: () => "Saving…" }), copy: { picker: "pick" } }));
    assert.equal(count(off, /<select[^>]*\sdisabled/g), 3);
    assert.match(off, /Saving…/);
  });
});

describe("model row: ref picker (a model ref over the model list)", () => {
  test("default: model list grouped by provider, the saved ref selected, pi's default first", () => {
    const out = html(() => rows.ModelRow({ field: bind(overseerModel, { value: () => "zai/glm-5.3" }), copy: { picker: "ref" } }));
    assert.match(out, /<fieldset class="field picker row-model" data-item="overseer\.model">/);
    assert.match(out, /<legend class="field-label">Model/);
    assert.match(out, /<select[^>]*id="setting-overseer\.model-model"/);
    assert.match(out, /<option value[^>]*>pi(?:&#39;|')s default<\/option>/);
    assert.match(out, /<optgroup label="openai">/);
    assert.match(out, /<option value="openai\/gpt-5\.2"[^>]*title="openai\/gpt-5\.2">openai\/gpt-5\.2<\/option>/);
    assert.match(out, /<optgroup label="zai">/);
    assert.match(out, /<option value="zai\/glm-5\.3"[^>]*selected[^>]*title="zai\/glm-5\.3">zai\/glm-5\.3<\/option>/);
    assert.doesNotMatch(out, /not available/);
  });

  test("null is pi's default; a saved ref the list doesn't hold stays listed (not available)", () => {
    const none = html(() => rows.ModelRow({ field: bind(overseerModel, { value: () => null }), copy: { picker: "ref" } }));
    assert.match(none, /<option value selected>pi(?:&#39;|')s default<\/option>/);
    const gone = html(() => rows.ModelRow({ field: bind(overseerModel, { value: () => "gone/model-x" }), copy: { picker: "ref" } }));
    assert.match(gone, /<option value="gone\/model-x"[^>]*selected[^>]*>gone\/model-x \(not available\)<\/option>/);
    assert.match(gone, /<optgroup label="zai">/);
  });

  test("changed, problem and disabled-with-why", () => {
    const value = () => "zai/glm-5.3";
    const changed = html(() => rows.ModelRow({ field: bind(overseerModel, { value, dirty: () => true }), copy: { picker: "ref" } }));
    assert.match(changed, /Changed/);
    const bad = html(() => rows.ModelRow({ field: bind(overseerModel, { value, problem: () => "Pick a model." }), copy: { picker: "ref" } }));
    assert.equal(count(bad, /class="field-error"/g), 1);
    assert.equal(count(bad, /aria-invalid="true"/g), 1);
    const off = html(() => rows.ModelRow({ field: bind(overseerModel, { value, disabled: () => "Saving…" }), copy: { picker: "ref" } }));
    assert.ok(hasDisabled(off, "select"));
    assert.match(off, /Saving…/);
  });
});

describe("model row: picker is required", () => {
  test("a model-kind row with no copy.picker throws (the page names one)", () => {
    assert.throws(() => rows.ModelRow({ field: bind(summarizer, { value: () => null }) }), /memory\.summarizer is a model row with no picker/);
    assert.throws(() => rows.ModelRow({ field: bind(summarizer), copy: { picker: "nope" } }), /no picker/);
  });
});
