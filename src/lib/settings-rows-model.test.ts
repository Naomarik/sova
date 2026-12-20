// Run: pnpm test -- src/lib/settings-rows-model.test.ts
// The Settings kit's model row (src/components/form/model-row.tsx), rendered with Solid's SSR build
// (src/lib/align-card-ssr.mjs): one row over the field binding, switching on copy.picker —
// worker (Backend/Model/Effort over Delegate's options, delegate-form.ts),
// pick (Provider/Model/Thinking over the model list, models.ts + model-pick.ts),
// ref (a model ref over the model list), for every state (default, null, changed, problem,
// disabled-with-why, hidden, a saved model the list doesn't hold, a missing picker throws).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import type { DelegateOptions, ModelInfo, WorkerChoice } from "../../shared/protocol";
import type { FormSpec, Transport } from "../../shared/settings-kit";
import { loadDelegateCatalog } from "../components/form/model-catalog";
import { bindForTest, ownerHolds } from "./settings-kit/testing.test.helper";
import { plainCells } from "./settings-kit/cells";
import { createForm } from "./settings-kit/form";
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

const haiku: WorkerChoice = { backend: "claude-code", model: "claude-haiku-5-5", effort: "low" };
const sonnet: WorkerChoice = { backend: "claude-code", model: "claude-sonnet-5-5", effort: "high" };

describe("model row: worker picker (Backend, Model, Effort)", () => {
  test("default: backend, model and effort selected from the declaration's value and Delegate's options, hint as #applies", async () => {
    const field = await bindForTest("memory.summarizer", { stored: sonnet });
    const out = html(() =>
      rows.ModelRow({
        field,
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

  test("a null fallback starts blank: backend first, Choose a model and Choose, Effort waits", async () => {
    const field = await bindForTest("memory.fallback", { stored: null });
    const out = html(() => rows.ModelRow({ field, copy: { picker: "worker" } }));
    assert.match(out, /<legend class="field-label">Fallback/);
    assert.match(out, /<option value="claude-code" selected>Claude Code<\/option>/);
    assert.match(out, /<option value selected disabled>Choose a model<\/option>/);
    assert.match(out, /<option value selected disabled>Choose<\/option>/);
    assert.match(out, /<select[^>]*\sdisabled[^>]*id="setting-memory\.fallback-effort"/);
  });

  test("item 165: copy.words.backends orders the Backend select in the screen's plain-data order and starts a blank row on its first backend; unlisted backends follow in the server's order", async () => {
    const piFirst = [
      { id: "pi" as const, label: "pi", efforts: ["off", "low", "high"] },
      { id: "claude-code" as const, label: "Claude Code", efforts: ["low", "medium", "high"] },
    ];
    await loadDelegateCatalog(async () => ({ backends: [...OPTIONS.backends].reverse() }), async () => ({ backends: piFirst }));
    try {
      const field = await bindForTest("memory.fallback", { stored: null });
      const backendOptions = (out: string) => [...out.matchAll(/<option value="([^"]+)"[^>]*>([^<]*)<\/option>/g)].map((m) => `${m[1]}:${m[2]}`);
      const plain = html(() => rows.ModelRow({ field, copy: { picker: "worker" } }));
      assert.deepEqual(backendOptions(plain).slice(0, 2), ["pi:pi", "claude-code:Claude Code"], "left out, the server's order (pi first)");
      assert.match(plain, /<option value="pi" selected>pi<\/option>/, "a blank row starts on the server's first backend");
      const ordered = html(() => rows.ModelRow({ field, copy: { picker: "worker", words: { backends: ["claude-code", "pi"] } } }));
      assert.deepEqual(backendOptions(ordered).slice(0, 2), ["claude-code:Claude Code", "pi:pi"], "copy.words.backends orders the Backend select (master's summary line [claude-code, pi])");
      assert.match(ordered, /<option value="claude-code" selected>Claude Code<\/option>/, "a blank row starts on the screen's first backend");
      const one = html(() => rows.ModelRow({ field, copy: { picker: "worker", words: { backends: ["claude-code"] } } }));
      assert.deepEqual(backendOptions(one).slice(0, 2), ["claude-code:Claude Code", "pi:pi"], "a backend the screen doesn't list follows the listed ones in the server's order");
    } finally {
      await loadDelegateCatalog(async () => OPTIONS, async () => ({ backends: BACKENDS }));
    }
  });

  test("changed, problem and disabled-with-why: Changed word, one sentence wired to the selects, all wait with the reason", async () => {
    const changedField = await bindForTest("memory.summarizer", { stored: haiku, picked: sonnet });
    assert.equal(changedField.dirty(), true);
    const changed = html(() => rows.ModelRow({ field: changedField, copy: { picker: "worker" } }));
    assert.match(changed, /<span class="chip row-changed" aria-hidden="true"><i class="chip-dot" aria-hidden="true"><\/i>Changed<\/span><span class="visually-hidden" id="setting-memory\.summarizer-changed" aria-hidden="true">Changed<\/span>/);
    assert.match(changed, /aria-describedby="setting-memory\.summarizer-changed setting-memory\.summarizer-hint"/);

    const problem = "Choose a model.";
    const badField = await bindForTest("memory.fallback", { stored: null }, { problem: () => problem });
    const bad = html(() =>
      rows.ModelRow({ field: badField, copy: { picker: "worker" } }),
    );
    assert.equal(count(bad, /class="field-error"/g), 1);
    assert.match(bad, /<span class="field-error" id="setting-memory\.fallback-error" data-item="memory\.fallback#problems">Choose a model\.<\/span>/);
    assert.equal(count(bad, /aria-invalid="true"/g), 3, "each select");
    assert.match(bad, /aria-describedby="setting-memory\.fallback-error setting-memory\.fallback-hint"/);

    const offField = await bindForTest("memory.summarizer", { stored: sonnet }, { disabled: () => "Saving…" });
    const off = html(() => rows.ModelRow({ field: offField, copy: { picker: "worker" } }));
    assert.equal(count(off, /<select[^>]*\sdisabled/g), 3);
    assert.match(off, /<span class="field-hint row-why" id="setting-memory\.summarizer-why">Saving…<\/span>/);
  });

  test("hidden by visibleWhen: the row draws nothing", async () => {
    const field = await bindForTest("memory.summarizer", { stored: sonnet }, { shown: () => false });
    const out = html(() => rows.ModelRow({ field, copy: { picker: "worker" } }));
    assert.doesNotMatch(out, /data-item|Primary/);
  });
});

describe("model row: a setting that may hold none (copy.none)", () => {
  const switchCopy = {
    picker: "worker" as const,
    none: { form: "switch" as const, label: "Fallback", offLine: "No fallback: when the primary can't run, summaries wait until it can." },
  };

  test("item 170/170b: until the read lands a none row draws NO none control (no switch or cards) and NO picker; it draws the read value once the read lands", async () => {
    let release!: (read: { values: Record<string, unknown> }) => void;
    const spec: FormSpec<any> = {
      screen: "summaries",
      label: "Summaries",
      save: "staged",
      settings: ["summaries.titles-fallback"],
      read: () => new Promise((r) => (release = r)),
      write: async (_t, next) => ({ ok: true, read: { values: next } }),
    };
    const form = createForm(spec, (async () => new Response("{}")) as Transport, plainCells);
    const loading = form.load();
    const switchCopy = { picker: "worker" as const, none: { form: "switch" as const, label: "Fallback", offLine: "No fallback." } };
    const cardsCopy = { picker: "worker" as const, none: { none: { label: "None" }, some: { label: "A model" } } };
    for (const [name, copy] of [["switch", switchCopy], ["cards", cardsCopy]] as const) {
      const reading = html(() => rows.ModelRow({ field: form.field("summaries.titles-fallback" as never), copy }));
      assert.match(reading, /aria-busy="true"/, `${name}: the row is busy while its form reads`);
      assert.match(reading, /<legend class="field-label">Fallback<\/legend>/, `${name}: the row's label may stay while reading`);
      assert.doesNotMatch(reading, /role="switch"|type="checkbox"|type="radio"/, `${name}: NO none control (switch or cards) before the read lands`);
      assert.doesNotMatch(reading, /#none"/, `${name}: no none control is marked`);
      assert.doesNotMatch(reading, /data-item="summaries\.titles-fallback#model"/, `${name}: no picker before the read lands`);
      assert.doesNotMatch(reading, /<select/, `${name}: no picker select is drawn`);
    }
    release({ values: { "summaries.titles-fallback": { backend: "claude-code", model: "claude-sonnet-5-5", effort: "low" } } });
    await loading;
    const field = form.field("summaries.titles-fallback" as never);
    const loaded = html(() => rows.ModelRow({ field, copy: switchCopy }));
    const sw2 = /<input[^>]*type="checkbox"[^>]*role="switch"[^>]*>/.exec(loaded)?.[0] ?? "";
    assert.match(sw2, /\schecked/, "once read, a held model shows the switch on");
    assert.match(loaded, /data-item="summaries\.titles-fallback#model"/, "and the picker is drawn");
    const loadedCards = html(() => rows.ModelRow({ field, copy: cardsCopy }));
    assert.match(loadedCards, /role="radiogroup"/, "once read, the cards form draws its cards");
    assert.match(loadedCards, /data-item="summaries\.titles-fallback#model"/, "and its picker is drawn");
  });

  test("item 164: copy.hideLabel draws a model row's legend visually hidden for its name, so the none switch label is the one visible name; left out, the legend shows", async () => {
    const field = await bindForTest("summaries.titles-fallback", { stored: null });
    const copy = { picker: "worker" as const, none: { form: "switch" as const, label: "Fallback", offLine: "No fallback." } };
    const shown = html(() => rows.ModelRow({ field, copy }));
    assert.match(shown, /<legend class="field-label">Fallback<\/legend>/, "left out, the row's legend shows");
    assert.match(shown, /<span class="toggle-title">Fallback<\/span>/);
    const hidden = html(() => rows.ModelRow({ field, copy: { ...copy, hideLabel: true } }));
    assert.match(hidden, /<legend class="visually-hidden">Fallback<\/legend>/, "the legend is read aloud for the row's accessible name");
    assert.doesNotMatch(hidden, /<legend class="field-label"/, "no visible legend is drawn");
    assert.match(hidden, /<span class="toggle-title">Fallback<\/span>/, "the switch's label is the one visible name");
    assert.match(hidden, /data-item="summaries\.titles-fallback#none"/, "the row keeps its marks");
  });

  test("fallback switch off while none is held: the switch is <id>#none, unchecked, the off line is drawn, the picker hidden", async () => {
    const field = await bindForTest("memory.fallback", { stored: null });
    const out = html(() => rows.ModelRow({ field, copy: switchCopy }));
    assert.match(out, /<label class="toggle toggle-switch spread" data-item="memory\.fallback#none">/);
    const sw = /<input[^>]*type="checkbox"[^>]*role="switch"[^>]*>/.exec(out)?.[0] ?? "";
    assert.ok(sw, `the switch's checkbox is drawn: ${out}`);
    assert.doesNotMatch(sw, /\schecked/);
    assert.match(out, /No fallback: when the primary can't run, summaries wait until it can\./);
    assert.doesNotMatch(out, /<select/);
    assert.doesNotMatch(out, /data-item="memory\.fallback#model"/);
  });

  test("fallback switch on holding a model: checked, no off line, the picker drawn inside <id>#model", async () => {
    const field = await bindForTest("memory.fallback", { stored: sonnet });
    const out = html(() => rows.ModelRow({ field, copy: switchCopy }));
    const sw = /<input[^>]*type="checkbox"[^>]*role="switch"[^>]*>/.exec(out)?.[0] ?? "";
    assert.match(sw, /\schecked/, "on when a model is held");
    assert.doesNotMatch(out, /No fallback:/);
    assert.match(out, /<div class="picker-grid" data-item="memory\.fallback#model">/);
    assert.match(out, /<select[^>]*id="setting-memory\.fallback-backend"/);
  });

  test("chooseNone: off picks null (a change), on starts choosing with no half-made value, off at none stages nothing", async () => {
    const field = await bindForTest("memory.fallback", { stored: sonnet });
    let choosing = false;
    rows.chooseNone(field, "none", (v: boolean) => (choosing = v));
    assert.equal(choosing, false);
    assert.equal(field.value(), null, "off picks null");
    assert.equal(field.dirty(), true, "and stages it");
    field.form.discard();
    assert.deepEqual(field.value(), sonnet);
    const none = await bindForTest("memory.fallback", { stored: null });
    rows.chooseNone(none, "some", (v: boolean) => (choosing = v));
    assert.equal(choosing, true, "on starts choosing");
    assert.equal(none.value(), null, "with no half-made value: the value stays null");
    assert.equal(none.dirty(), false, "and nothing is staged");
    rows.chooseNone(none, "none", (v: boolean) => (choosing = v));
    assert.equal(choosing, false);
    assert.equal(none.dirty(), false, "off at none stages nothing");
  });

  test("item 163: chooseNone stages a switch seed on some; fillNoneSeed fills its templates or throws naming the seed field", async () => {
    const seeded = await bindForTest("memory.fallback", { stored: null });
    let choosing = false;
    rows.chooseNone(seeded, "some", (v: boolean) => (choosing = v), { backend: "claude-code", model: "", effort: "" });
    assert.equal(choosing, true);
    assert.deepEqual(seeded.value(), { backend: "claude-code", model: "", effort: "" });
    assert.equal(seeded.dirty(), true, "the seed is staged, not a half-made value");
    assert.deepEqual(rows.fillNoneSeed("memory.fallback", { backend: "{backend}" }, { backend: "claude-code" }), { backend: "claude-code", model: "", effort: "" });
    assert.deepEqual(rows.fillNoneSeed("memory.fallback", { backend: "pi", model: "{m}", effort: "high" }, { m: "zai/glm-5.3" }), { backend: "pi", model: "zai/glm-5.3", effort: "high" });
    assert.deepEqual(rows.fillNoneSeed("decisions.fallback", { backend: "claude-code" }, undefined), { backend: "claude-code", model: "", effort: "" }, "item 169: a literal seed needs no values map");
    assert.equal(rows.fillNoneSeed("memory.fallback", undefined, {}), undefined);
    assert.throws(() => rows.fillNoneSeed("memory.fallback", { backend: "{backend}" }, {}), /memory\.fallback's seed backend needs a value for \{backend\}/);
  });

  test("item 163: a switch seed renders on a worker picker and is refused on another picker", async () => {
    const field = await bindForTest("memory.fallback", { stored: null });
    const out = html(() =>
      rows.ModelRow({ field, copy: { picker: "worker", none: { form: "switch", label: "Fallback", offLine: "No fallback.", seed: { backend: "{backend}" } } } }),
    );
    assert.match(out, /data-item="memory\.fallback#none"/);
    assert.throws(
      () => rows.ModelRow({ field, copy: { picker: "ref", none: { form: "switch", label: "Fallback", offLine: "No fallback.", seed: { backend: "pi" } } } }),
      /memory\.fallback names a none seed but is a ref row: a seed is for a worker picker/,
    );
    // Item 169: the cards none carries the same seed and refuses another picker too.
    assert.throws(
      () => rows.ModelRow({ field, copy: { picker: "ref", none: { none: { label: "None" }, some: { label: "A model" }, seed: { backend: "pi" } } } }),
      /memory\.fallback names a none seed but is a ref row: a seed is for a worker picker/,
    );
  });

  test("none cards holding none: None (#none) and A model (#model) cards, None checked and the picker hidden", async () => {
    const field = await bindForTest("decisions.fallback", { stored: null });
    const out = html(() => rows.ModelRow({ field, copy: { picker: "worker", none: { none: { label: "None" }, some: { label: "A model" } } } }));
    assert.match(out, /<div class="choices row-none" role="radiogroup" aria-label="Fallback model">/);
    assert.match(out, /<label class="choice" data-item="decisions\.fallback#none"><input[^>]*type="radio"[^>]*checked/);
    assert.match(out, /<label class="choice" data-item="decisions\.fallback#model"><input[^>]*type="radio"/);
    assert.doesNotMatch(out, /decisions\.fallback#model"><input[^>]*type="radio"[^>]*checked/);
    assert.match(out, />None</);
    assert.match(out, />A model</);
    assert.doesNotMatch(out, /<select/);
  });

  test("none cards holding a model: A model is checked and the picker shows under its mark", async () => {
    const field = await bindForTest("decisions.fallback", { stored: sonnet });
    const out = html(() => rows.ModelRow({ field, copy: { picker: "worker", none: { none: { label: "None" }, some: { label: "A model" } } } }));
    assert.match(out, /<label class="choice" data-item="decisions\.fallback#model"><input[^>]*type="radio"[^>]*checked/);
    assert.match(out, /<label class="choice" data-item="decisions\.fallback#none"><input[^>]*type="radio"(?![^>]*checked)/);
    assert.match(out, /<div class="picker-grid" data-item="decisions\.fallback#model">/);
    assert.match(out, /<select[^>]*id="setting-decisions\.fallback-backend"/);
  });
});

describe("model row: pick picker (Provider, Model, Thinking)", () => {
  test("changing only the Provider stages nothing: Save keeps the saved default until a model is picked", async () => {
    const saved = { model: "zai/glm-5.3", thinking: "high" } as const;
    const field = await bindForTest("organizations.assistant-model", { stored: saved });
    // The Provider select's change, as the row makes it: another provider, then back to the saved one's.
    assert.equal(rows.chooseProvider(field, "openai"), "openai", "the row browses openai's models");
    assert.equal(field.dirty(), false, "a provider alone is no edit");
    assert.deepEqual(field.value(), saved, "the draft keeps the saved default");
    const out = await field.form.save();
    assert.equal(out.status, "skipped", "nothing staged, nothing written");
    assert.deepEqual(ownerHolds(field), saved, "the saved default is intact");
    assert.equal(rows.chooseProvider(field, "zai"), null, "the saved model's own provider browses nothing");
  });

  test("default: provider and model from the value over the model list, thinking from the model's ladder", async () => {
    const field = await bindForTest("organizations.assistant-model", { stored: { model: "zai/glm-5.3", thinking: "high" } });
    const out = html(() =>
      rows.ModelRow({
        field,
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

  test("parity marks: the Model select is <id>#value and the Thinking select <id>#thinking, each once", async () => {
    const field = await bindForTest("organizations.assistant-model", { stored: { model: "zai/glm-5.3", thinking: "high" } });
    const out = html(() => rows.ModelRow({ field, copy: { picker: "pick" } }));
    const marked = (mark: string) => [...out.matchAll(new RegExp(`<select\\b[^>]*data-item="${mark.replace(/\./g, "\\.")}"[^>]*>`, "g"))].map((m) => m[0]);
    const value = marked("organizations.assistant-model#value");
    const thinking = marked("organizations.assistant-model#thinking");
    assert.equal(value.length, 1, "one select marked #value");
    assert.match(value[0]!, /id="setting-organizations\.assistant-model-model"/, "#value is the Model select");
    assert.equal(thinking.length, 1, "one select marked #thinking");
    assert.match(thinking[0]!, /id="setting-organizations\.assistant-model-thinking"/, "#thinking is the Thinking select");
  });

  test("null: choose a provider and a model, Thinking waits", async () => {
    const field = await bindForTest("organizations.assistant-model", { stored: null });
    const out = html(() => rows.ModelRow({ field, copy: { picker: "pick" } }));
    assert.match(out, /<option value selected disabled>Choose a provider<\/option>/);
    assert.match(out, /<option value selected disabled>Choose a model<\/option>/);
    assert.match(out, /<select[^>]*\sdisabled[^>]*id="setting-organizations\.assistant-model-thinking"/);
    assert.match(out, /<option value selected>Model default<\/option>/);
  });

  test("a model with one thinking level disables Thinking; a saved model the list doesn't hold stays shown", async () => {
    const flatField = await bindForTest("organizations.assistant-model", { stored: { model: "zai/glm-4.6" } });
    const flat = html(() => rows.ModelRow({ field: flatField, copy: { picker: "pick" } }));
    assert.match(flat, /<select[^>]*\sdisabled[^>]*id="setting-organizations\.assistant-model-thinking"/);

    const goneField = await bindForTest("organizations.assistant-model", { stored: { model: "gone/model-x" } });
    const gone = html(() => rows.ModelRow({ field: goneField, copy: { picker: "pick" } }));
    assert.match(gone, /<option value="gone" selected>gone<\/option>/);
    assert.match(gone, /<option value="gone\/model-x"[^>]*selected[^>]*>gone\/model-x — not available<\/option>/);
  });

  test("changed, problem and disabled-with-why", async () => {
    const changedField = await bindForTest("organizations.assistant-model", { stored: null, picked: { model: "zai/glm-5.3" } });
    assert.equal(changedField.dirty(), true);
    const changed = html(() => rows.ModelRow({ field: changedField, copy: { picker: "pick" } }));
    assert.match(changed, /Changed/);
    const badField = await bindForTest("organizations.assistant-model", { stored: { model: "zai/glm-5.3" } }, { problem: () => "Pick a model." });
    const bad = html(() => rows.ModelRow({ field: badField, copy: { picker: "pick" } }));
    assert.equal(count(bad, /class="field-error"/g), 1);
    assert.match(bad, /<span class="field-error" id="setting-organizations\.assistant-model-error" data-item="organizations\.assistant-model#problems">Pick a model\.<\/span>/);
    assert.equal(count(bad, /aria-invalid="true"/g), 3);
    const offField = await bindForTest("organizations.assistant-model", { stored: { model: "zai/glm-5.3" } }, { disabled: () => "Saving…" });
    const off = html(() => rows.ModelRow({ field: offField, copy: { picker: "pick" } }));
    assert.equal(count(off, /<select[^>]*\sdisabled/g), 3);
    assert.match(off, /Saving…/);
  });
});

describe("model row: ref picker (a model ref over the model list)", () => {
  test("default: model list grouped by provider, the saved ref selected, pi's default first", async () => {
    const field = await bindForTest("overseer.model", { stored: "zai/glm-5.3" });
    const out = html(() => rows.ModelRow({ field, copy: { picker: "ref" } }));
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

  test("null is pi's default; a saved ref the list doesn't hold stays listed (not available)", async () => {
    const noneField = await bindForTest("overseer.model", { stored: null });
    const none = html(() => rows.ModelRow({ field: noneField, copy: { picker: "ref" } }));
    assert.match(none, /<option value selected>pi(?:&#39;|')s default<\/option>/);
    const goneField = await bindForTest("overseer.model", { stored: "gone/model-x" });
    const gone = html(() => rows.ModelRow({ field: goneField, copy: { picker: "ref" } }));
    assert.match(gone, /<option value="gone\/model-x"[^>]*selected[^>]*>gone\/model-x \(not available\)<\/option>/);
    assert.match(gone, /<optgroup label="zai">/);
  });

  test("changed, problem and disabled-with-why", async () => {
    const changedField = await bindForTest("overseer.model", { stored: null, picked: "zai/glm-5.3" });
    assert.equal(changedField.dirty(), true);
    const changed = html(() => rows.ModelRow({ field: changedField, copy: { picker: "ref" } }));
    assert.match(changed, /Changed/);
    const badField = await bindForTest("overseer.model", { stored: "zai/glm-5.3" }, { problem: () => "Pick a model." });
    const bad = html(() => rows.ModelRow({ field: badField, copy: { picker: "ref" } }));
    assert.equal(count(bad, /class="field-error"/g), 1);
    assert.match(bad, /<span class="field-error" id="setting-overseer\.model-error" data-item="overseer\.model#problems">Pick a model\.<\/span>/);
    assert.equal(count(bad, /aria-invalid="true"/g), 1);
    const offField = await bindForTest("overseer.model", { stored: "zai/glm-5.3" }, { disabled: () => "Saving…" });
    const off = html(() => rows.ModelRow({ field: offField, copy: { picker: "ref" } }));
    assert.ok(hasDisabled(off, "select"));
    assert.match(off, /Saving…/);
  });
});

describe("model row: picker is required", () => {
  test("a model-kind row with no copy.picker throws (the page names one)", async () => {
    const field = await bindForTest("memory.fallback", { stored: null });
    assert.throws(() => rows.ModelRow({ field }), /memory\.fallback is a model row with no picker/);
  });
  test("item 95: copy.title is drawn as the title attribute of the marked model row", async () => {
    const field = await bindForTest("memory.summarizer", { stored: sonnet });
    const out = html(() => rows.ModelRow({ field, copy: { picker: "worker", title: "The model that writes memory's summaries." } }));
    assert.match(out, /^<fieldset class="field picker row-model" data-item="memory\.summarizer"[^>]*title="The model that writes memory's summaries\."/);
    assert.doesNotMatch(html(() => rows.ModelRow({ field, copy: { picker: "worker" } })), /<fieldset[^>]*\stitle=/);
  });
});

describe("model row: the dialog's stylesheet draws it (src/components/SettingsDialog.css)", () => {
  /** A selector list split at its own commas, never inside `:is(...)`, `:where(...)` or `:has(...)` (`( … )` depth). */
  const splitSelectors = (list: string): string[] => {
    const out: string[] = [];
    let depth = 0;
    let start = 0;
    for (let i = 0; i < list.length; i++) {
      const ch = list[i]!;
      if (ch === "(") depth++;
      else if (ch === ")") depth--;
      else if (ch === "," && depth === 0) {
        out.push(list.slice(start, i));
        start = i + 1;
      }
    }
    out.push(list.slice(start));
    return out.map((s) => s.trim().replace(/\s+/g, " ")).filter(Boolean);
  };
  /** The stylesheet's rules, comments out: each one's selectors, its declarations, and the @container it sits in, if any. */
  const rulesOf = (css: string): { selectors: string[]; decls: Record<string, string>; container: string | null }[] => {
    const out: { selectors: string[]; decls: Record<string, string>; container: string | null }[] = [];
    const text = css.replace(/\/\*[\s\S]*?\*\//g, "");
    const block = (body: string, container: string | null) => {
      for (const m of body.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        const decls: Record<string, string> = {};
        for (const d of m[2]!.split(";")) {
          const at = d.indexOf(":");
          if (at > 0) decls[d.slice(0, at).trim()] = d.slice(at + 1).trim();
        }
        out.push({ selectors: splitSelectors(m[1]!), decls, container });
      }
    };
    let rest = text;
    for (let at = rest.search(/@container\b/); at >= 0; at = rest.search(/@container\b/)) {
      const open = rest.indexOf("{", at);
      let depth = 0;
      let end = open;
      for (; end < rest.length; end++) {
        if (rest[end] === "{") depth++;
        else if (rest[end] === "}" && --depth === 0) break;
      }
      block(rest.slice(0, at), null);
      block(rest.slice(open + 1, end), rest.slice(at, open).trim());
      rest = rest.slice(end + 1);
    }
    block(rest, null);
    return out;
  };
  const rules = rulesOf(readFileSync(new URL("../components/SettingsDialog.css", import.meta.url), "utf8"));
  const ruleFor = (selector: string, container: string | null = null) => rules.filter((r) => r.selectors.includes(selector) && (container === null ? r.container === null : r.container?.includes(container)));

  test("its fieldset is reset like the other fieldset rows, its legend is a row label, and its pickers sit in one grid: one column, three side by side in a wide panel", async () => {
    // The row as drawn: a fieldset.row-model, its legend a .field-label, the selects inside its .picker-grid.
    const field = await bindForTest("memory.summarizer", { stored: sonnet });
    const out = html(() => rows.ModelRow({ field, copy: { picker: "worker" } }));
    assert.match(out, /^<fieldset class="field picker row-model"[^>]*><legend class="field-label">/);
    const grid = /<div class="picker-grid">([\s\S]*)<\/div>/.exec(out)?.[1] ?? "";
    assert.equal(count(grid, /<select\b/g), 3, "the three selects aren't in the picker grid");
    // The fieldset reset: no border, margin or padding. The trunk's stylesheet names the fieldset rows in one :is()
    // rule (row-choice, row-group, row-model, a composite editor's); Kit's earlier one had a rule per fieldset. Either
    // way row-model is in a reset rule, and the :is() list is one selector, not split at its commas.
    const resetSelectors = [
      ".settings-modal :is(fieldset.row-choice, fieldset.row-group, fieldset.row-model, fieldset.editor)",
      ".settings-modal fieldset.row-model",
    ];
    assert.ok(
      resetSelectors.flatMap((s) => ruleFor(s)).some((r) => r.decls.border === "0" && r.decls.margin === "0" && r.decls.padding === "0"),
      "fieldset.row-model isn't in the fieldset rows' reset",
    );
    assert.ok(ruleFor(".settings-modal .row-model > .field-label").some((r) => r.decls.display === "block"), "its legend isn't drawn as a row label");
    // The pickers: a grid of one column, three once the panel (a container) is wide enough.
    assert.ok(ruleFor(".settings-modal .settings-panel").some((r) => /^settings-panel\s*\/\s*inline-size$/.test(r.decls.container ?? "")), "the panel isn't a size container");
    const one = ruleFor(".settings-modal .row-model .picker-grid");
    assert.ok(one.some((r) => r.decls.display === "grid" && r.decls["grid-template-columns"] === "minmax(0, 1fr)"), ".picker-grid isn't a one-column grid");
    const wide = ruleFor(".settings-modal .row-model .picker-grid", "settings-panel");
    assert.equal(wide.length, 1, "no container query for the wide panel");
    assert.equal((wide[0]!.decls["grid-template-columns"] ?? "").split(/\)\s+minmax/).length, 3, "the wide panel doesn't put the three pickers side by side");
  });
});

describe("model row: none, unchecked and refused (item 14)", () => {
  const NONE = { none: { label: "None", hint: "No fallback: Jev alone checks." }, some: { label: "A model", hint: "A model answers when Jev can't." } };
  const cardOf = (out: string, mark: string) => new RegExp(`<label class="choice" data-item="${mark.replace(/\./g, "\\.")}"[^>]*>[\\s\\S]*?</label>`).exec(out)?.[0] ?? "";
  const plain = (html: string) =>
    html
      .replace(/<[^>]*>/g, " ")
      .replace(/&#39;/g, "'")
      .replace(/&quot;/g, '"')
      .replace(/&amp;/g, "&")
      .replace(/\s+/g, " ")
      .trim();
  test("none with the value null: the two cards None and A model are drawn before the picker (None checked) and the picker stays hidden", async () => {
    const field = await bindForTest("decisions.fallback", { stored: null });
    const out = html(() => rows.ModelRow({ field, copy: { picker: "worker", none: NONE } }));
    const none = cardOf(out, "decisions.fallback#none");
    const some = cardOf(out, "decisions.fallback#model");
    assert.ok(none && some, "both cards are drawn, marked <id>#none and <id>#model");
    assert.match(none, /<input type="radio" name="setting-decisions\.fallback-none" checked/);
    assert.match(none, /aria-labelledby="setting-decisions\.fallback-none-title"/);
    assert.match(none, /<span class="choice-title" id="setting-decisions\.fallback-none-title">None<\/span>/);
    assert.match(none, /<span class="choice-desc" id="setting-decisions\.fallback-none-desc">No fallback: Jev alone checks\.<\/span>/);
    assert.doesNotMatch(some, /\schecked/);
    assert.match(some, /aria-labelledby="setting-decisions\.fallback-some-title"/);
    assert.match(some, /<span class="choice-title" id="setting-decisions\.fallback-some-title">A model<\/span>/);
    assert.doesNotMatch(out, /data-disabled/, "cards are on while the row is enabled");
    assert.equal(count(out, /<select/g), 0, "the picker is hidden while the value is none");
    assert.ok(out.indexOf('data-item="decisions.fallback#none"') < out.indexOf('data-item="decisions.fallback#model"'), "None first, then A model");
  });

  test("startChoosing opens the picker with nothing picked (value stays null, form clean): A model checked, the placeholders showing and Effort off", async () => {
    const field = await bindForTest("decisions.fallback", { stored: null });
    const out = html(() => rows.ModelRow({ field, copy: { picker: "worker", none: NONE }, startChoosing: true }));
    assert.match(cardOf(out, "decisions.fallback#model"), /\schecked/);
    assert.doesNotMatch(cardOf(out, "decisions.fallback#none"), /\schecked/);
    assert.equal(count(out, /<select/g), 3, "the picker is drawn");
    assert.match(out, /<option value selected disabled>Choose a model<\/option>/);
    assert.match(out, /<select[^>]*\sdisabled[^>]*id="setting-decisions\.fallback-effort"/);
    assert.equal(field.value(), null, "nothing is picked until a whole choice is");
    assert.equal(field.dirty(), false, "a model row's start-choosing state is not an edit");
  });

  test("none with a model chosen: the picker shows and A model is the checked card", async () => {
    const field = await bindForTest("decisions.fallback", { stored: sonnet });
    const out = html(() => rows.ModelRow({ field, copy: { picker: "worker", none: NONE } }));
    assert.match(cardOf(out, "decisions.fallback#model"), /\schecked/);
    assert.doesNotMatch(cardOf(out, "decisions.fallback#none"), /\schecked/);
    assert.equal(count(out, /<select/g), 3);
    assert.match(out, /<select[^>]*id="setting-decisions\.fallback-backend"/);
    assert.match(out, /<option value="claude-sonnet-5-5"[^>]*selected/);
    // Disabled with why: the cards are marked disabled with the selects.
    const off = await bindForTest("decisions.fallback", { stored: sonnet }, { disabled: () => "Saving…" });
    const offOut = html(() => rows.ModelRow({ field: off, copy: { picker: "worker", none: NONE } }));
    assert.equal(count(offOut, /<input[^>]*type="radio"[^>]*\sdisabled/g), 2);
  });

  test("OptionCopy.part names a card's mark: <id>#<part> overrides #none and #model", async () => {
    const field = await bindForTest("decisions.fallback", { stored: null });
    const copy = { picker: "worker" as const, none: { none: { label: "None", part: "off" }, some: { label: "A model", part: "on" } } };
    const out = html(() => rows.ModelRow({ field, copy }));
    assert.ok(cardOf(out, "decisions.fallback#off"), "the None card under #off");
    assert.ok(cardOf(out, "decisions.fallback#on"), "the A model card under #on");
    assert.equal(cardOf(out, "decisions.fallback#none"), "");
  });

  test("unchecked: the warn banner under <id>#options-unchecked with its title, body and retry, only while the options list failed and the value isn't none", async () => {
    const unchecked = { title: "Couldn't check which models are offered.", body: "Your saved choice stays, marked not verified.", retry: "Check Again" };
    const field = await bindForTest("decisions.fallback", { stored: sonnet });
    const out = html(() => rows.ModelRow({ field, copy: { picker: "worker", unchecked }, optionsFailed: true }));
    assert.match(out, /<div data-item="decisions\.fallback#options-unchecked"><div class="banner banner-warn" role="status">/);
    const words = plain(out);
    assert.ok(words.includes("Couldn't check which models are offered."), "the banner's title");
    assert.ok(words.includes("Your saved choice stays, marked not verified."), "the banner's body");
    assert.match(out, /<button type="button" class="button button-sm"[^>]*>Check Again<\/button>/);
    assert.ok(out.indexOf('data-item="decisions.fallback#options-unchecked"') > out.indexOf('data-item="decisions.fallback#applies"'), "under the picker's lines");
    // Not while the list read fine.
    assert.doesNotMatch(html(() => rows.ModelRow({ field, copy: { picker: "worker", unchecked } })), /#options-unchecked/);
    // Not while the value is none.
    const noneField = await bindForTest("decisions.fallback", { stored: null });
    assert.doesNotMatch(html(() => rows.ModelRow({ field: noneField, copy: { picker: "worker", unchecked, none: NONE }, optionsFailed: true })), /#options-unchecked/);
    // No words, no banner.
    assert.doesNotMatch(html(() => rows.ModelRow({ field, copy: { picker: "worker" }, optionsFailed: true })), /#options-unchecked/);
  });

  test("refused: a save refused naming the row draws <reason sentence> <refused> under <id>#refused with role alert, until the next edit", async () => {
    const spec: FormSpec<"decisions.fallback"> = {
      screen: "decisions",
      label: "Decisions",
      save: "staged",
      settings: ["decisions.fallback"],
      read: async () => ({ values: { "decisions.fallback": sonnet } }),
      write: async (_t, next) =>
        next["decisions.fallback"] === null
          ? { ok: false, outcome: "refused", message: "Fallback model: that model is off for subagents", partial: false, setting: "decisions.fallback" }
          : { ok: true, read: { values: { "decisions.fallback": sonnet } } },
    };
    const form = createForm(spec, (async () => new Response("{}")) as Transport, plainCells);
    await form.load();
    const field = form.field("decisions.fallback");
    field.pick(null);
    await form.save();
    assert.equal(field.form.error()?.setting, "decisions.fallback");
    const copy = { picker: "worker" as const, refused: "Your saved fallback model is unchanged." };
    const out = html(() => rows.ModelRow({ field, copy }));
    assert.match(out, /<span class="field-error row-refused" role="alert" data-item="decisions\.fallback#refused">Fallback model: that model is off for subagents\. Your saved fallback model is unchanged\.<\/span>/);
    // The next edit clears the form's error: the line goes.
    field.pick(sonnet);
    assert.doesNotMatch(html(() => rows.ModelRow({ field, copy })), /#refused/);
    // A refusal naming another setting of the form draws no refused line on this row.
    const other: FormSpec<"decisions.fallback" | "decisions.attention"> = {
      screen: "decisions",
      label: "Decisions",
      save: "staged",
      settings: ["decisions.fallback", "decisions.attention"],
      read: async () => ({ values: { "decisions.fallback": sonnet, "decisions.attention": false } }),
      write: async () => ({ ok: false, outcome: "refused", message: "Decisions: something else", partial: false, setting: "decisions.attention" }),
    };
    const otherForm = createForm(other, (async () => new Response("{}")) as Transport, plainCells);
    await otherForm.load();
    otherForm.field("decisions.fallback").pick(null);
    await otherForm.save();
    assert.equal(otherForm.error()?.setting, "decisions.attention");
    assert.doesNotMatch(html(() => rows.ModelRow({ field: otherForm.field("decisions.fallback"), copy })), /#refused/);
  });

  test("item 94: a part row's refused line belongs only to the part the refused save wrote", async () => {
    const ID = "public-links.gateway" as const;
    const spec: FormSpec<typeof ID> = {
      screen: "public-links",
      label: "Public links",
      save: "staged",
      settings: [ID],
      read: async () => ({ values: { [ID]: { a: null, b: null } } } as never),
      write: async () => ({ ok: false, outcome: "refused", message: "That model is off for subagents", partial: false, setting: ID }),
    };
    const form = createForm(spec, (async () => new Response("{}")) as Transport, plainCells, { outside: () => "self" });
    await form.load();
    const part = (key: string) =>
      form.part(ID, {
        key,
        label: key.toUpperCase(),
        kind: "choice",
        choices: [null, "claude-sonnet-5-5"],
        read: (w: unknown) => (w as Record<string, string | null> | null)?.[key] ?? null,
        toValue: (w: unknown, v: unknown) => ({ ...((w as Record<string, unknown> | null) ?? {}), [key]: v }),
      } as never);
    const a = part("a");
    const b = part("b");
    (a as unknown as { pick(v: unknown): void }).pick("claude-sonnet-5-5");
    assert.equal((await form.save()).status, "refused");
    const copy = { picker: "ref" as const, refused: "Your saved model is unchanged." };
    const outA = html(() => rows.ModelRow({ field: a as never, copy }));
    const outB = html(() => rows.ModelRow({ field: b as never, copy }));
    assert.match(outA, /<span class="field-error row-refused" role="alert" data-item="public-links\.gateway#a#refused">That model is off for subagents\. Your saved model is unchanged\.<\/span>/);
    assert.doesNotMatch(outB, /#refused/, "the part the refused save did not write draws no refused line");
  });

  test("item 130: while the row's own form saves, Effort and Thinking are aria-disabled, never natively disabled", async () => {
    let release!: () => void;
    let wait = new Promise<void>((r) => (release = r));
    // Worker: Fallback holds no model yet; the form saves Summarizer.
    const wspec: FormSpec<"memory.summarizer" | "memory.fallback"> = {
      screen: "memory",
      label: "Memory",
      save: "staged",
      settings: ["memory.summarizer", "memory.fallback"],
      read: async () => ({ values: { "memory.summarizer": sonnet, "memory.fallback": null } }),
      write: async () => {
        await wait;
        return { ok: true, read: { values: { "memory.summarizer": haiku, "memory.fallback": null } } };
      },
    };
    const wform = createForm(wspec, (async () => new Response("{}")) as Transport, plainCells);
    await wform.load();
    wform.field("memory.summarizer").pick(haiku as never);
    const ws = wform.save();
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(wform.saving(), true);
    const wout = html(() => rows.ModelRow({ field: wform.field("memory.fallback"), copy: { picker: "worker" } }));
    const effort = /<select[^>]*id="setting-memory\.fallback-effort"[^>]*>/.exec(wout)?.[0] ?? "";
    assert.match(effort, /aria-disabled="true"/, "Effort is aria-disabled while its own form saves");
    assert.ok(!/\sdisabled(?:=""|\s|>)/.test(effort), "Effort has no native disabled while its own form saves");
    release();
    await ws;
    // Pick: the saved model has one thinking level, so Thinking waits; the form saves Photos instead.
    wait = new Promise<void>((r) => (release = r));
    const pspec: FormSpec<"organizations.assistant-model" | "organizations.photos"> = {
      screen: "organizations",
      label: "Organizations",
      save: "staged",
      settings: ["organizations.assistant-model", "organizations.photos"],
      read: async () => ({ values: { "organizations.assistant-model": { model: "zai/glm-4.6" }, "organizations.photos": true } }),
      write: async () => {
        await wait;
        return { ok: true, read: { values: { "organizations.assistant-model": { model: "zai/glm-4.6" }, "organizations.photos": false } } };
      },
    };
    const pform = createForm(pspec, (async () => new Response("{}")) as Transport, plainCells);
    await pform.load();
    pform.field("organizations.photos").pick(false);
    const ps = pform.save();
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(pform.saving(), true);
    const pout = html(() => rows.ModelRow({ field: pform.field("organizations.assistant-model"), copy: { picker: "pick" } }));
    const thinking = /<select[^>]*id="setting-organizations\.assistant-model-thinking"[^>]*>/.exec(pout)?.[0] ?? "";
    assert.match(thinking, /aria-disabled="true"/, "Thinking is aria-disabled while its own form saves");
    assert.ok(!/\sdisabled(?:=""|\s|>)/.test(thinking), "Thinking has no native disabled while its own form saves");
    release();
    await ps;
  });
});

describe("model row: neither model can run (SUM-019)", () => {
  /** Today's Summaries words and condition (src/components/SessionTitleSettings.tsx:50-55, :89): shown when the primary
   * can't run and the fallback is unset or can't run either; "Primary: <why>." then "Fallback: <why>." when it is set. */
  const todayNeither = (u: { primary?: string; fallback?: string }, fallbackSet: boolean): { title: string; body: string } | null => {
    if (!u.primary || (fallbackSet && !u.fallback)) return null;
    return { title: "Neither title model can run right now.", body: [`Primary: ${u.primary}.`, ...(u.fallback ? [`Fallback: ${u.fallback}.`] : [])].join(" ") };
  };

  test("copy.unusable draws a warning banner under the row with the screen's plain words, marked <of>#unusable or its own <id>#unusable; left out, none is drawn", async () => {
    const title = "Neither title model can run right now.";
    // Today's condition, case by case: primary can't run and no fallback set -> Primary alone.
    const alone = todayNeither({ primary: "No Claude login here" }, false);
    assert.deepEqual(alone, { title, body: "Primary: No Claude login here." });
    // Primary can't run, fallback is set and can run: no warning.
    assert.equal(todayNeither({ primary: "No Claude login here" }, true), null);
    // Primary runs: no warning.
    assert.equal(todayNeither({ fallback: "The model is turned off" }, true), null);
    // Both configured models can't run: both reasons, today's sentence.
    const both = todayNeither({ primary: "No Claude login here", fallback: "The model is turned off" }, true);
    assert.deepEqual(both, { title, body: "Primary: No Claude login here. Fallback: The model is turned off." });

    // Drawn on the fallback model row (its switch is off with no fallback): the parity mark names the primary setting
    // whose state it is, via `of` (summaries.titles-primary#unusable).
    const fallbackField = await bindForTest("summaries.titles-fallback", { stored: null });
    const offLine = "No fallback: when the primary can't run, sessions keep their titles until it can.";
    const out = html(() =>
      rows.ModelRow({
        field: fallbackField,
        copy: { picker: "worker", none: { form: "switch", label: "Fallback", offLine }, unusable: { ...alone!, of: "summaries.titles-primary" } },
      }),
    );
    assert.match(out, /<div data-item="summaries\.titles-primary#unusable"><div class="banner banner-warn" role="status">/);
    assert.match(out, /<p class="banner-title">Neither title model can run right now\.<\/p>/);
    assert.match(out, /<p class="banner-body">Primary: No Claude login here\.<\/p>/);
    // Both models can't run: the body carries both reasons, plain data as given.
    const bothOut = html(() =>
      rows.ModelRow({
        field: fallbackField,
        copy: { picker: "worker", none: { form: "switch", label: "Fallback", offLine }, unusable: { ...both!, of: "summaries.titles-primary" } },
      }),
    );
    assert.match(bothOut, /<p class="banner-body">Primary: No Claude login here\. Fallback: The model is turned off\.<\/p>/);
    // Without `of`, the banner is marked with the row's own setting: <id>#unusable.
    const primaryField = await bindForTest("summaries.titles-primary", { stored: sonnet });
    const own = html(() => rows.ModelRow({ field: primaryField, copy: { picker: "worker", unusable: both! } }));
    assert.match(own, /<div data-item="summaries\.titles-primary#unusable"><div class="banner banner-warn" role="status">/);
    // Left out (or the condition doesn't hold: the screen passes nothing): no banner at all.
    const none = html(() => rows.ModelRow({ field: fallbackField, copy: { picker: "worker", none: { form: "switch", label: "Fallback", offLine } } }));
    assert.doesNotMatch(none, /unusable|Neither title model|banner/);
  });
});
