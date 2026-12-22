// The Settings kit's composite rows — model rows (worker/pick/ref pickers, background/overseer offers, model parts),
// the editor host, composite choice and choicesFrom — rendered with Solid's SSR build and read through the shared SSR
// DOM-query helper: marks, legends, labels/options as nodes, roles, aria wiring, text and control state instead of
// markup strings. Real form bindings (bindForTest / createForm) and the mount shim for presses.
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import type { DelegateOptions, ModelInfo, SummarizerChoice, SummarizerSettings, WorkerChoice } from "../../shared/protocol";
import type { DynamicChoice, EditorProps, FormRead, FormSpec, ModelRefPick, ModelWords, PartSpec, Transport, Values, WriteAnswer } from "../../shared/settings-kit";
import { namedModel } from "../../shared/fireworks";
import { delegateBackends, delegateBackendsFailed, ensureDelegateCatalog, loadDelegateCatalog, checkAgain } from "../components/form/model-catalog";
import { dirtyForms, joinFooter } from "./settings-draft";
import { createAction } from "./settings-kit/actions";
import { SETTINGS } from "../../shared/settings/index";
import { cacheModelPolicy, EMPTY_POLICY } from "./model-policy";
import { loadModels } from "./models";
import { bindForTest, ownerHolds } from "./settings-kit/testing.test.helper";
import { createForm } from "./settings-kit/form";
import { plainCells } from "./settings-kit/cells";
import "./settings-kit/all-declarations.test.helper";
import { domOf, renderSsrHtml as html } from "./settings-rows-dom.test.helper";
import { createTestDom, createUniversalCompiler, findAll, fireBubble, installTestDom, makeNode } from "./test-dom-shim.test.helper";

// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const modelRow = await importSsr(new URL("../components/form/model-row.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
const host = await importSsr(new URL("../components/form/editor.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
const formRows = await importSsr(new URL("../components/form/rows.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
const cc = await importSsr(new URL("../components/form/composite-choice.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
const choiceFrom = await importSsr(new URL("../components/form/choice-from.tsx", import.meta.url), (s: string) => import.meta.resolve(s));

const selectOf = (d: ReturnType<typeof domOf>, id: string) => {
  const n = d.byId(id);
  assert.ok(n, `select #${id} is drawn`);
  assert.equal(n.tag, "select", `#${id} is a select`);
  return n;
};
const optionsOf = (d: ReturnType<typeof domOf>, id: string) => d.options(selectOf(d, id));
const optionOf = (d: ReturnType<typeof domOf>, id: string, value: string) => optionsOf(d, id).find((o) => o.value === value);

// ---- model-row catalogues ---------------------------------------------------------------------------------------
const MODELS_A: ModelInfo[] = [
  { ref: "openai/gpt-5.2", provider: "openai", id: "gpt-5.2", favorite: false, thinkingLevels: ["off", "low", "medium", "high"] },
  { ref: "zai/glm-5.3", provider: "zai", id: "glm-5.3", favorite: false, thinkingLevels: ["off", "low", "high"] },
  { ref: "zai/glm-4.6", provider: "zai", id: "glm-4.6", favorite: false, thinkingLevels: ["off"] },
];
const BACKENDS_A = [
  { id: "claude-code" as const, label: "Claude Code", efforts: ["low", "medium", "high", "max"] },
  { id: "pi" as const, label: "pi", efforts: ["off", "low", "medium", "high"] },
];
const OPTIONS_A: DelegateOptions = {
  backends: [
    { id: "claude-code", label: "Claude Code", models: [{ id: "claude-sonnet-5-5", name: "Claude Sonnet 5.5", efforts: ["low", "medium", "high", "max"] }] },
    { id: "pi", label: "pi", models: [{ id: "zai/glm-5.3", name: "zai/glm-5.3", efforts: ["off", "low", "high"] }] },
  ],
};
const haiku: WorkerChoice = { backend: "claude-code", model: "claude-haiku-5-5", effort: "low" };
const sonnet: WorkerChoice = { backend: "claude-code", model: "claude-sonnet-5-5", effort: "high" };
async function seedModel() {
  await loadModels(async () => MODELS_A);
  await loadDelegateCatalog(async () => OPTIONS_A, async () => ({ backends: BACKENDS_A }));
  cacheModelPolicy(EMPTY_POLICY);
}

describe("model row: worker picker (Backend, Model, Effort)", () => {
  beforeEach(seedModel);

  test("default: backend, model and effort selected from the declaration's value and Delegate's options, hint as #applies", async () => {
    const field = await bindForTest("memory.summarizer", { stored: sonnet });
    const d = domOf(() => modelRow.ModelRow({ field, copy: { picker: "worker", hint: "The model that writes memory's summaries." } }));
    const root = d.mark("memory.summarizer", "fieldset");
    assert.equal(d.text(d.legend(root)!), "Primary");
    assert.ok(d.byId("setting-memory.summarizer-backend"));
    assert.ok(d.byId("setting-memory.summarizer-model"));
    assert.ok(d.byId("setting-memory.summarizer-effort"));
    const backend = optionsOf(d, "setting-memory.summarizer-backend");
    assert.deepEqual(backend.map((o) => [o.value, o.text, o.selected]), [["claude-code", "Claude Code", true], ["pi", "pi", false]]);
    const model = optionOf(d, "setting-memory.summarizer-model", "claude-sonnet-5-5")!;
    assert.deepEqual([model.text, model.selected], ["Claude Sonnet 5.5", true]);
    const effort = optionsOf(d, "setting-memory.summarizer-effort");
    assert.deepEqual(effort.map((o) => [o.value, o.text]), [["low", "low"], ["medium", "medium"], ["high", "high"], ["max", "max"]]);
    assert.deepEqual(effort.filter((o) => o.selected).map((o) => o.value), ["high"]);
    assert.ok(d.text(d.mark("memory.summarizer#applies")).includes("The model that writes memory's summaries."));
    assert.ok(!d.text(root).includes("Changed"));
    assert.equal(d.byMark("memory.summarizer#problems").length, 0);
    assert.ok(d.byTag("select").every((s) => !d.disabled(s)));
  });

  test("a null fallback starts blank: backend first, Choose a model and Choose, Effort waits", async () => {
    const field = await bindForTest("memory.fallback", { stored: null });
    const d = domOf(() => modelRow.ModelRow({ field, copy: { picker: "worker" } }));
    assert.equal(d.text(d.legend(d.mark("memory.fallback", "fieldset"))!), "Fallback");
    const firstBackend = optionOf(d, "setting-memory.fallback-backend", "claude-code")!;
    assert.deepEqual([firstBackend.selected, firstBackend.text], [true, "Claude Code"]);
    const modelFirst = optionsOf(d, "setting-memory.fallback-model")[0]!;
    assert.deepEqual([modelFirst.value, modelFirst.text, modelFirst.selected, modelFirst.disabled], ["", "Choose a model", true, true]);
    const effortFirst = optionsOf(d, "setting-memory.fallback-effort")[0]!;
    assert.deepEqual([effortFirst.value, effortFirst.text, effortFirst.selected, effortFirst.disabled], ["", "Choose", true, true]);
    assert.equal(d.disabled(selectOf(d, "setting-memory.fallback-effort")), true);
  });

  test("item 165: copy.words.backends orders the Backend select in the screen's plain-data order and starts a blank row on its first backend; unlisted backends follow in the server's order", async () => {
    const piFirst = [
      { id: "pi" as const, label: "pi", efforts: ["off", "low", "high"] },
      { id: "claude-code" as const, label: "Claude Code", efforts: ["low", "medium", "high"] },
    ];
    await loadDelegateCatalog(async () => ({ backends: [...OPTIONS_A.backends].reverse() }), async () => ({ backends: piFirst }));
    try {
      const field = await bindForTest("memory.fallback", { stored: null });
      const backendOptions = (d: ReturnType<typeof domOf>) => optionsOf(d, "setting-memory.fallback-backend").map((o) => `${o.value}:${o.text}`);
      const plain = domOf(() => modelRow.ModelRow({ field, copy: { picker: "worker" } }));
      assert.deepEqual(backendOptions(plain).slice(0, 2), ["pi:pi", "claude-code:Claude Code"], "left out, the server's order (pi first)");
      const plainPi = optionOf(plain, "setting-memory.fallback-backend", "pi")!;
      assert.deepEqual([plainPi.selected, plainPi.text], [true, "pi"], "a blank row starts on the server's first backend");
      const ordered = domOf(() => modelRow.ModelRow({ field, copy: { picker: "worker", words: { backends: ["claude-code", "pi"] } } }));
      assert.deepEqual(backendOptions(ordered).slice(0, 2), ["claude-code:Claude Code", "pi:pi"], "copy.words.backends orders the Backend select");
      const orderedFirst = optionOf(ordered, "setting-memory.fallback-backend", "claude-code")!;
      assert.deepEqual([orderedFirst.selected, orderedFirst.text], [true, "Claude Code"], "a blank row starts on the screen's first backend");
      const one = domOf(() => modelRow.ModelRow({ field, copy: { picker: "worker", words: { backends: ["claude-code"] } } }));
      assert.deepEqual(backendOptions(one).slice(0, 2), ["claude-code:Claude Code", "pi:pi"], "a backend the screen doesn't list follows the listed ones in the server's order");
    } finally {
      await seedModel();
    }
  });

  test("changed, problem and disabled-with-why: Changed word, one sentence wired to the selects, all wait with the reason", async () => {
    const changedField = await bindForTest("memory.summarizer", { stored: haiku, picked: sonnet });
    assert.equal(changedField.dirty(), true);
    const changed = domOf(() => modelRow.ModelRow({ field: changedField, copy: { picker: "worker" } }));
    const changedRoot = changed.mark("memory.summarizer", "fieldset");
    assert.ok(changed.text(changedRoot).includes("Changed"));
    assert.equal(changed.text(changed.byId("setting-memory.summarizer-changed")!), "Changed");
    assert.ok(changed.byTag("select").some((s) => changed.describedBy(s).includes("setting-memory.summarizer-changed") && changed.describedBy(s).includes("setting-memory.summarizer-hint")));

    const badField = await bindForTest("memory.fallback", { stored: null }, { problem: () => "Choose a model." });
    const bad = domOf(() => modelRow.ModelRow({ field: badField, copy: { picker: "worker" } }));
    const problems = bad.byMark("memory.fallback#problems");
    assert.equal(problems.length, 1);
    assert.equal(bad.attr(problems[0]!, "id"), "setting-memory.fallback-error");
    assert.equal(bad.text(problems[0]!), "Choose a model.");
    const badSelects = bad.byTag("select");
    assert.equal(badSelects.length, 3);
    assert.ok(badSelects.every((s) => bad.aria(s, "invalid") === "true"), "each select");
    assert.ok(badSelects.some((s) => bad.describedBy(s).includes("setting-memory.fallback-error") && bad.describedBy(s).includes("setting-memory.fallback-hint")));

    const offField = await bindForTest("memory.summarizer", { stored: sonnet }, { disabled: () => "Saving…" });
    const off = domOf(() => modelRow.ModelRow({ field: offField, copy: { picker: "worker" } }));
    assert.ok(off.byTag("select").every((s) => off.disabled(s)), "all three wait");
    assert.equal(off.text(off.byId("setting-memory.summarizer-why")!), "Saving…");
  });

  test("hidden by visibleWhen: the row draws nothing", async () => {
    const field = await bindForTest("memory.summarizer", { stored: sonnet }, { shown: () => false });
    assert.equal(html(() => modelRow.ModelRow({ field, copy: { picker: "worker" } })), "");
  });
});

describe("model row: pick picker (Provider, Model, Thinking)", () => {
  beforeEach(seedModel);

  test("changing only the Provider stages nothing: Save keeps the saved default until a model is picked", async () => {
    const saved = { model: "zai/glm-5.3", thinking: "high" } as const;
    const field = await bindForTest("organizations.assistant-model", { stored: saved });
    assert.equal(modelRow.chooseProvider(field, "openai"), "openai", "the row browses openai's models");
    assert.equal(field.dirty(), false, "a provider alone is no edit");
    assert.deepEqual(field.value(), saved, "the draft keeps the saved default");
    const out = await field.form.save();
    assert.equal(out.status, "skipped", "nothing staged, nothing written");
    assert.deepEqual(ownerHolds(field), saved, "the saved default is intact");
    assert.equal(modelRow.chooseProvider(field, "zai"), null, "the saved model's own provider browses nothing");
  });

  test("default: provider and model from the value over the model list, thinking from the model's ladder", async () => {
    const field = await bindForTest("organizations.assistant-model", { stored: { model: "zai/glm-5.3", thinking: "high" } });
    const d = domOf(() => modelRow.ModelRow({ field, copy: { picker: "pick", hint: "Every organization uses it unless it picks its own." } }));
    const root = d.mark("organizations.assistant-model", "fieldset");
    assert.equal(d.text(d.legend(root)!), "Default model");
    const provider = optionsOf(d, "setting-organizations.assistant-model-provider");
    assert.deepEqual(provider.map((o) => [o.value, o.text, o.selected]), [["openai", "openai", false], ["zai", "zai", true]]);
    const model = optionOf(d, "setting-organizations.assistant-model-model", "zai/glm-5.3")!;
    assert.deepEqual([model.value, model.text, model.selected, model.title], ["zai/glm-5.3", "zai/glm-5.3", true, "zai/glm-5.3"]);
    assert.equal(optionOf(d, "setting-organizations.assistant-model-model", "openai/gpt-5.2"), undefined, "only the chosen provider's models");
    const thinking = optionsOf(d, "setting-organizations.assistant-model-thinking");
    assert.deepEqual([thinking[0]!.value, thinking[0]!.text], ["", "Model default"]);
    assert.deepEqual(
      thinking.filter((o) => ["off", "low", "medium", "high"].includes(o.value)).map((o) => [o.value, o.text, o.selected]),
      [["off", "off", false], ["low", "low", false], ["high", "high", true]],
      "each offered ladder level draws its own text, the stored one selected; medium is not on this model's ladder",
    );
    assert.equal(thinking.some((o) => o.value === "medium"), false, "not on this model's ladder");
    assert.ok(d.text(d.mark("organizations.assistant-model#applies")).includes("Every organization uses it unless it picks its own."));
  });

  test("parity marks: the Model select is <id>#value and the Thinking select <id>#thinking, each once", async () => {
    const field = await bindForTest("organizations.assistant-model", { stored: { model: "zai/glm-5.3", thinking: "high" } });
    const d = domOf(() => modelRow.ModelRow({ field, copy: { picker: "pick" } }));
    assert.equal(d.byMark("organizations.assistant-model#value", "select").length, 1, "one select marked #value");
    assert.equal(d.attr(d.mark("organizations.assistant-model#value", "select"), "id"), "setting-organizations.assistant-model-model", "#value is the Model select");
    assert.equal(d.byMark("organizations.assistant-model#thinking", "select").length, 1, "one select marked #thinking");
    assert.equal(d.attr(d.mark("organizations.assistant-model#thinking", "select"), "id"), "setting-organizations.assistant-model-thinking", "#thinking is the Thinking select");
  });

  test("null: choose a provider and a model, Thinking waits", async () => {
    const field = await bindForTest("organizations.assistant-model", { stored: null });
    const d = domOf(() => modelRow.ModelRow({ field, copy: { picker: "pick" } }));
    const providerFirst = optionsOf(d, "setting-organizations.assistant-model-provider")[0]!;
    assert.deepEqual([providerFirst.value, providerFirst.text, providerFirst.selected, providerFirst.disabled], ["", "Choose a provider", true, true]);
    const modelFirst = optionsOf(d, "setting-organizations.assistant-model-model")[0]!;
    assert.deepEqual([modelFirst.value, modelFirst.text, modelFirst.selected, modelFirst.disabled], ["", "Choose a model", true, true]);
    const thinkingSelect = selectOf(d, "setting-organizations.assistant-model-thinking");
    assert.equal(d.disabled(thinkingSelect), true);
    const thinkingFirst = d.options(thinkingSelect)[0]!;
    assert.deepEqual([thinkingFirst.value, thinkingFirst.text, thinkingFirst.selected], ["", "Model default", true]);
  });

  test("a model with one thinking level disables Thinking; a saved model the list doesn't hold stays shown", async () => {
    const flatField = await bindForTest("organizations.assistant-model", { stored: { model: "zai/glm-4.6" } });
    const flat = domOf(() => modelRow.ModelRow({ field: flatField, copy: { picker: "pick" } }));
    assert.equal(flat.disabled(selectOf(flat, "setting-organizations.assistant-model-thinking")), true);

    const goneField = await bindForTest("organizations.assistant-model", { stored: { model: "gone/model-x" } });
    const gone = domOf(() => modelRow.ModelRow({ field: goneField, copy: { picker: "pick" } }));
    const provider = optionOf(gone, "setting-organizations.assistant-model-provider", "gone")!;
    assert.deepEqual([provider.selected, provider.text], [true, "gone"]);
    const saved = optionOf(gone, "setting-organizations.assistant-model-model", "gone/model-x")!;
    assert.deepEqual([saved.selected, saved.text], [true, "gone/model-x — not available"]);
  });

  test("changed, problem and disabled-with-why", async () => {
    const changedField = await bindForTest("organizations.assistant-model", { stored: null, picked: { model: "zai/glm-5.3" } });
    assert.equal(changedField.dirty(), true);
    const changed = domOf(() => modelRow.ModelRow({ field: changedField, copy: { picker: "pick" } }));
    assert.ok(changed.text(changed.mark("organizations.assistant-model", "fieldset")).includes("Changed"));
    const badField = await bindForTest("organizations.assistant-model", { stored: { model: "zai/glm-5.3" } }, { problem: () => "Pick a model." });
    const bad = domOf(() => modelRow.ModelRow({ field: badField, copy: { picker: "pick" } }));
    const problems = bad.byMark("organizations.assistant-model#problems");
    assert.equal(problems.length, 1);
    assert.equal(bad.attr(problems[0]!, "id"), "setting-organizations.assistant-model-error");
    assert.equal(bad.text(problems[0]!), "Pick a model.");
    assert.ok(bad.byTag("select").every((s) => bad.aria(s, "invalid") === "true"));
    const offField = await bindForTest("organizations.assistant-model", { stored: { model: "zai/glm-5.3" } }, { disabled: () => "Saving…" });
    const off = domOf(() => modelRow.ModelRow({ field: offField, copy: { picker: "pick" } }));
    assert.ok(off.byTag("select").every((s) => off.disabled(s)));
    assert.ok(off.text(off.mark("organizations.assistant-model", "fieldset")).includes("Saving…"));
  });
});

describe("model row: a setting that may hold none (copy.none)", () => {
  beforeEach(seedModel);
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
    const switchCopyReading = { picker: "worker" as const, none: { form: "switch" as const, label: "Fallback", offLine: "No fallback." } };
    const cardsCopy = { picker: "worker" as const, none: { none: { label: "None" }, some: { label: "A model" } } };
    for (const [name, copy] of [["switch", switchCopyReading], ["cards", cardsCopy]] as const) {
      const reading = domOf(() => modelRow.ModelRow({ field: form.field("summaries.titles-fallback" as never), copy }));
      assert.equal(reading.byAttr("aria-busy", "true").length, 1, `${name}: the row is busy while its form reads`);
      assert.equal(reading.text(reading.legend(reading.mark("summaries.titles-fallback", "fieldset"))!), "Fallback", `${name}: the row's label may stay while reading`);
      assert.equal(reading.byAttr("type", "checkbox").length, 0, `${name}: NO none control (switch or cards) before the read lands`);
      assert.equal(reading.byAttr("type", "radio").length, 0, `${name}: NO none control before the read lands`);
      assert.equal(reading.role("switch").length, 0);
      assert.equal(reading.byMark("summaries.titles-fallback#none").length, 0, `${name}: no none control is marked`);
      assert.equal(reading.byMark("summaries.titles-fallback#model").length, 0, `${name}: no picker before the read lands`);
      assert.equal(reading.byTag("select").length, 0, `${name}: no picker select is drawn`);
    }
    release({ values: { "summaries.titles-fallback": { backend: "claude-code", model: "claude-sonnet-5-5", effort: "low" } } });
    await loading;
    const field = form.field("summaries.titles-fallback" as never);
    const loaded = domOf(() => modelRow.ModelRow({ field, copy: switchCopyReading }));
    const sw2 = loaded.byAttr("role", "switch")[0]!;
    assert.equal(loaded.attr(sw2, "type"), "checkbox");
    assert.equal(loaded.checked(sw2), true, "once read, a held model shows the switch on");
    assert.equal(loaded.byMark("summaries.titles-fallback#model").length, 1, "and the picker is drawn");
    const loadedCards = domOf(() => modelRow.ModelRow({ field, copy: cardsCopy }));
    assert.ok(loadedCards.role("radiogroup").length >= 1, "once read, the cards form draws its cards");
    assert.equal(loadedCards.checked(loadedCards.one("input", loadedCards.mark("summaries.titles-fallback#model", "label"))), true, "the held model checks A model");
    assert.equal(loadedCards.checked(loadedCards.one("input", loadedCards.mark("summaries.titles-fallback#none", "label"))), false);
    assert.ok(loadedCards.byMark("summaries.titles-fallback#model").length >= 1, "and its picker is drawn");
    assert.ok(loadedCards.byTag("select").length === 3, "the worker picker's three selects are drawn");
  });

  test("item 164: copy.hideLabel draws a model row's legend visually hidden for its name, so the none switch label is the one visible name; left out, the legend shows", async () => {
    const field = await bindForTest("summaries.titles-fallback", { stored: null });
    const copy = { picker: "worker" as const, none: { form: "switch" as const, label: "Fallback", offLine: "No fallback." } };
    const shown = domOf(() => modelRow.ModelRow({ field, copy }));
    const shownLegend = shown.legend(shown.mark("summaries.titles-fallback", "fieldset"))!;
    assert.equal(shown.text(shownLegend), "Fallback", "left out, the row's legend shows");
    assert.equal(shown.classes(shownLegend).includes("visually-hidden"), false, "left out, the legend is not hidden");
    assert.equal(shown.labelText(shown.one("input")), "Fallback");
    const hidden = domOf(() => modelRow.ModelRow({ field, copy: { ...copy, hideLabel: true } }));
    const hiddenLegend = hidden.legend(hidden.mark("summaries.titles-fallback", "fieldset"))!;
    assert.equal(hidden.text(hiddenLegend), "Fallback", "the legend is read aloud for the row's accessible name");
    assert.equal(hidden.classes(hiddenLegend).includes("visually-hidden"), true, "the legend is visually hidden (no visible legend is drawn)");
    assert.equal(hidden.labelText(hidden.one("input")), "Fallback", "the switch's label is the one visible name");
    assert.equal(hidden.byMark("summaries.titles-fallback#none").length, 1, "the row keeps its marks");
  });

  test("fallback switch off while none is held: the switch is <id>#none, unchecked, the off line is drawn, the picker hidden", async () => {
    const field = await bindForTest("memory.fallback", { stored: null });
    const d = domOf(() => modelRow.ModelRow({ field, copy: switchCopy }));
    const none = d.mark("memory.fallback#none", "label");
    const sw = d.one("input", none);
    assert.equal(d.attr(sw, "type"), "checkbox");
    assert.equal(d.attr(sw, "role"), "switch");
    assert.equal(d.checked(sw), false);
    assert.ok(d.text(d.mark("memory.fallback", "fieldset")).includes("No fallback: when the primary can't run, summaries wait until it can."));
    assert.equal(d.byTag("select").length, 0);
    assert.equal(d.byMark("memory.fallback#model").length, 0);
  });

  test("fallback switch on holding a model: checked, no off line, the picker drawn inside <id>#model", async () => {
    const field = await bindForTest("memory.fallback", { stored: sonnet });
    const d = domOf(() => modelRow.ModelRow({ field, copy: switchCopy }));
    const sw = d.one("input", d.mark("memory.fallback#none", "label"));
    assert.equal(d.checked(sw), true, "on when a model is held");
    const root = d.mark("memory.fallback", "fieldset");
    assert.ok(!d.text(root).includes("No fallback:"));
    const model = d.mark("memory.fallback#model", "div");
    assert.equal(d.byTag("input", model).length, 0);
    assert.ok(d.byTag("select", model).some((s) => d.attr(s, "id") === "setting-memory.fallback-backend"));
    assert.ok(d.byId("setting-memory.fallback-backend"));
  });

  test("chooseNone: off picks null (a change), on starts choosing with no half-made value, off at none stages nothing", async () => {
    const field = await bindForTest("memory.fallback", { stored: sonnet });
    let choosing = false;
    modelRow.chooseNone(field, "none", (v: boolean) => (choosing = v));
    assert.equal(choosing, false);
    assert.equal(field.value(), null, "off picks null");
    assert.equal(field.dirty(), true, "and stages it");
    field.form.discard();
    assert.deepEqual(field.value(), sonnet);
    const none = await bindForTest("memory.fallback", { stored: null });
    modelRow.chooseNone(none, "some", (v: boolean) => (choosing = v));
    assert.equal(choosing, true, "on starts choosing");
    assert.equal(none.value(), null, "with no half-made value: the value stays null");
    assert.equal(none.dirty(), false, "and nothing is staged");
    modelRow.chooseNone(none, "none", (v: boolean) => (choosing = v));
    assert.equal(choosing, false);
    assert.equal(none.dirty(), false, "off at none stages nothing");
  });

  test("item 163: chooseNone stages a switch seed on some; fillNoneSeed fills its templates or throws naming the seed field", async () => {
    const seeded = await bindForTest("memory.fallback", { stored: null });
    let choosing = false;
    modelRow.chooseNone(seeded, "some", (v: boolean) => (choosing = v), { backend: "claude-code", model: "", effort: "" });
    assert.equal(choosing, true);
    assert.deepEqual(seeded.value(), { backend: "claude-code", model: "", effort: "" });
    assert.equal(seeded.dirty(), true, "the seed is staged, not a half-made value");
    assert.deepEqual(modelRow.fillNoneSeed("memory.fallback", { backend: "{backend}" }, { backend: "claude-code" }), { backend: "claude-code", model: "", effort: "" });
    assert.deepEqual(modelRow.fillNoneSeed("memory.fallback", { backend: "pi", model: "{m}", effort: "high" }, { m: "zai/glm-5.3" }), { backend: "pi", model: "zai/glm-5.3", effort: "high" });
    assert.deepEqual(modelRow.fillNoneSeed("decisions.fallback", { backend: "claude-code" }, undefined), { backend: "claude-code", model: "", effort: "" }, "item 169: a literal seed needs no values map");
    assert.equal(modelRow.fillNoneSeed("memory.fallback", undefined, {}), undefined);
    assert.throws(() => modelRow.fillNoneSeed("memory.fallback", { backend: "{backend}" }, {}), /memory\.fallback's seed backend needs a value for \{backend\}/);
  });

  test("item 163: a switch seed renders on a worker picker and is refused on another picker", async () => {
    const field = await bindForTest("memory.fallback", { stored: null });
    const out = domOf(() => modelRow.ModelRow({ field, copy: { picker: "worker", none: { form: "switch", label: "Fallback", offLine: "No fallback.", seed: { backend: "{backend}" } } } }));
    assert.equal(out.byMark("memory.fallback#none").length, 1);
    assert.throws(
      () => modelRow.ModelRow({ field, copy: { picker: "ref", none: { form: "switch", label: "Fallback", offLine: "No fallback.", seed: { backend: "pi" } } } }),
      /memory\.fallback names a none seed but is a ref row: a seed is for a worker picker/,
    );
    // Item 169: the cards none carries the same seed and refuses another picker too.
    assert.throws(
      () => modelRow.ModelRow({ field, copy: { picker: "ref", none: { none: { label: "None" }, some: { label: "A model" }, seed: { backend: "pi" } } } }),
      /memory\.fallback names a none seed but is a ref row: a seed is for a worker picker/,
    );
  });

  test("none cards holding none: None (#none) and A model (#model) cards, None checked and the picker hidden", async () => {
    const field = await bindForTest("decisions.fallback", { stored: null });
    const d = domOf(() => modelRow.ModelRow({ field, copy: { picker: "worker", none: { none: { label: "None" }, some: { label: "A model" } } } }));
    const group = d.role("radiogroup");
    assert.equal(group.length, 1);
    assert.equal(d.aria(group[0]!, "label"), "Fallback model");
    const none = d.one("input", d.mark("decisions.fallback#none", "label"));
    const some = d.one("input", d.mark("decisions.fallback#model", "label"));
    assert.equal(d.attr(none, "type"), "radio");
    assert.equal(d.checked(none), true);
    assert.equal(d.checked(some), false);
    assert.ok(d.text(d.mark("decisions.fallback#none", "label")).includes("None"));
    assert.ok(d.text(d.mark("decisions.fallback#model", "label")).includes("A model"));
    assert.equal(d.byTag("select").length, 0);
  });

  test("none cards holding a model: A model is checked and the picker shows under its mark", async () => {
    const field = await bindForTest("decisions.fallback", { stored: sonnet });
    const d = domOf(() => modelRow.ModelRow({ field, copy: { picker: "worker", none: { none: { label: "None" }, some: { label: "A model" } } } }));
    assert.equal(d.checked(d.one("input", d.mark("decisions.fallback#model", "label"))), true);
    assert.equal(d.checked(d.one("input", d.mark("decisions.fallback#none", "label"))), false);
    const model = d.mark("decisions.fallback#model", "div");
    assert.ok(d.byTag("select", model).some((s) => d.attr(s, "id") === "setting-decisions.fallback-backend"));
  });
});

describe("model row: ref picker (a model ref over the model list)", () => {
  beforeEach(seedModel);

  test("default: model list grouped by provider, the saved ref selected, pi's default first", async () => {
    const field = await bindForTest("overseer.model", { stored: "zai/glm-5.3" });
    const d = domOf(() => modelRow.ModelRow({ field, copy: { picker: "ref" } }));
    const root = d.mark("overseer.model", "fieldset");
    assert.equal(d.text(d.legend(root)!), "Model");
    const sel = selectOf(d, "setting-overseer.model-model");
    const options = d.options(sel);
    assert.deepEqual([options[0]!.value, options[0]!.text], ["", "pi's default"]);
    assert.deepEqual(d.optgroups(sel), ["openai", "zai"]);
    const gpt = options.find((o) => o.value === "openai/gpt-5.2")!;
    assert.deepEqual([gpt.selected, gpt.title, gpt.text], [false, "openai/gpt-5.2", "openai/gpt-5.2"]);
    const zai = options.find((o) => o.value === "zai/glm-5.3")!;
    assert.deepEqual([zai.selected, zai.title, zai.text], [true, "zai/glm-5.3", "zai/glm-5.3"]);
    assert.ok(!d.text(root).includes("not available"));
  });

  test("null is pi's default; a saved ref the list doesn't hold stays listed (not available)", async () => {
    const noneField = await bindForTest("overseer.model", { stored: null });
    const none = domOf(() => modelRow.ModelRow({ field: noneField, copy: { picker: "ref" } }));
    const noneSel = selectOf(none, "setting-overseer.model-model");
    const first = none.options(noneSel)[0]!;
    assert.deepEqual([first.value, first.text, first.selected], ["", "pi's default", true]);
    const goneField = await bindForTest("overseer.model", { stored: "gone/model-x" });
    const gone = domOf(() => modelRow.ModelRow({ field: goneField, copy: { picker: "ref" } }));
    const goneSel = selectOf(gone, "setting-overseer.model-model");
    const saved = gone.options(goneSel).find((o) => o.value === "gone/model-x")!;
    assert.deepEqual([saved.selected, saved.text], [true, "gone/model-x (not available)"]);
    assert.ok(gone.optgroups(goneSel).includes("zai"));
  });

  test("changed, problem and disabled-with-why", async () => {
    const changedField = await bindForTest("overseer.model", { stored: null, picked: "zai/glm-5.3" });
    assert.equal(changedField.dirty(), true);
    const changed = domOf(() => modelRow.ModelRow({ field: changedField, copy: { picker: "ref" } }));
    assert.ok(changed.text(changed.mark("overseer.model", "fieldset")).includes("Changed"));
    const badField = await bindForTest("overseer.model", { stored: "zai/glm-5.3" }, { problem: () => "Pick a model." });
    const bad = domOf(() => modelRow.ModelRow({ field: badField, copy: { picker: "ref" } }));
    const problems = bad.byMark("overseer.model#problems");
    assert.equal(problems.length, 1);
    assert.equal(bad.attr(problems[0]!, "id"), "setting-overseer.model-error");
    assert.equal(bad.text(problems[0]!), "Pick a model.");
    assert.equal(bad.byTag("select").filter((s) => bad.aria(s, "invalid") === "true").length, 1);
    const offField = await bindForTest("overseer.model", { stored: "zai/glm-5.3" }, { disabled: () => "Saving…" });
    const off = domOf(() => modelRow.ModelRow({ field: offField, copy: { picker: "ref" } }));
    assert.equal(off.disabled(selectOf(off, "setting-overseer.model-model")), true);
    assert.ok(off.text(off.mark("overseer.model", "fieldset")).includes("Saving…"));
  });
});

describe("model row: picker is required", () => {
  beforeEach(seedModel);
  test("a model-kind row with no copy.picker throws (the page names one)", async () => {
    const field = await bindForTest("memory.fallback", { stored: null });
    assert.throws(() => modelRow.ModelRow({ field }), /memory\.fallback is a model row with no picker/);
  });
  test("item 95: copy.title is drawn as the title attribute of the marked model row", async () => {
    const field = await bindForTest("memory.summarizer", { stored: sonnet });
    const d = domOf(() => modelRow.ModelRow({ field, copy: { picker: "worker", title: "The model that writes memory's summaries." } }));
    assert.equal(d.attr(d.mark("memory.summarizer", "fieldset"), "title"), "The model that writes memory's summaries.");
    const plain = domOf(() => modelRow.ModelRow({ field, copy: { picker: "worker" } }));
    assert.equal(plain.attr(plain.mark("memory.summarizer", "fieldset"), "title"), undefined);
  });
});

describe("model row: its fieldset, legend and picker grid as drawn", () => {
  beforeEach(seedModel);
  test("the row draws a fieldset.row-model with its legend a row label and its three pickers inside one picker grid", async () => {
    const field = await bindForTest("memory.summarizer", { stored: sonnet });
    const d = domOf(() => modelRow.ModelRow({ field, copy: { picker: "worker" } }));
    const root = d.mark("memory.summarizer");
    assert.equal(root.tag, "fieldset");
    const legend = d.legend(root);
    assert.ok(legend);
    assert.equal(legend!.tag, "legend");
    assert.equal(d.text(legend!), "Primary");
    const selects = d.byTag("select", root);
    assert.equal(selects.length, 3);
    let grid = selects[0]!.parent;
    while (grid && !selects.every((s) => d.byTag("select", grid!).includes(s))) grid = grid.parent!;
    assert.ok(grid && grid !== root && grid !== d.root, "the three picks lie inside one picker grid");
    assert.equal(d.byTag("select", grid).length, 3);
  });
});

describe("model row: none, unchecked and refused (item 14)", () => {
  beforeEach(seedModel);
  const NONE = { none: { label: "None", hint: "No fallback: Jev alone checks." }, some: { label: "A model", hint: "A model answers when Jev can't." } };

  test("none with the value null: the two cards None and A model are drawn before the picker (None checked) and the picker stays hidden", async () => {
    const field = await bindForTest("decisions.fallback", { stored: null });
    const d = domOf(() => modelRow.ModelRow({ field, copy: { picker: "worker", none: NONE } }));
    const noneCard = d.mark("decisions.fallback#none", "label");
    const someCard = d.mark("decisions.fallback#model", "label");
    const none = d.one("input", noneCard);
    assert.equal(d.attr(none, "type"), "radio");
    assert.equal(d.attr(none, "name"), "setting-decisions.fallback-none");
    assert.equal(d.checked(none), true);
    assert.equal(d.attr(none, "aria-labelledby"), "setting-decisions.fallback-none-title");
    assert.equal(d.text(d.byId("setting-decisions.fallback-none-title")!), "None");
    assert.equal(d.text(d.byId("setting-decisions.fallback-none-desc")!), "No fallback: Jev alone checks.");
    const some = d.one("input", someCard);
    assert.equal(d.checked(some), false);
    assert.equal(d.attr(some, "aria-labelledby"), "setting-decisions.fallback-some-title");
    assert.equal(d.text(d.byId("setting-decisions.fallback-some-title")!), "A model");
    assert.equal(d.byAttr("data-disabled", "true").length, 0, "cards are on while the row is enabled");
    assert.equal(d.byTag("select").length, 0, "the picker is hidden while the value is none");
    const labels = d.byTag("label");
    assert.ok(labels.indexOf(noneCard) < labels.indexOf(someCard), "None first, then A model");
  });

  test("startChoosing opens the picker with nothing picked (value stays null, form clean): A model checked, the placeholders showing and Effort off", async () => {
    const field = await bindForTest("decisions.fallback", { stored: null });
    const d = domOf(() => modelRow.ModelRow({ field, copy: { picker: "worker", none: NONE }, startChoosing: true }));
    assert.equal(d.checked(d.one("input", d.mark("decisions.fallback#model", "label"))), true);
    assert.equal(d.checked(d.one("input", d.mark("decisions.fallback#none", "label"))), false);
    assert.equal(d.byTag("select").length, 3, "the picker is drawn");
    const firstModel = optionsOf(d, "setting-decisions.fallback-model")[0]!;
    assert.deepEqual([firstModel.value, firstModel.text, firstModel.selected, firstModel.disabled], ["", "Choose a model", true, true]);
    assert.equal(d.disabled(selectOf(d, "setting-decisions.fallback-effort")), true);
    assert.equal(field.value(), null, "nothing is picked until a whole choice is");
    assert.equal(field.dirty(), false, "a model row's start-choosing state is not an edit");
  });

  test("none with a model chosen: the picker shows and A model is the checked card", async () => {
    const field = await bindForTest("decisions.fallback", { stored: sonnet });
    const d = domOf(() => modelRow.ModelRow({ field, copy: { picker: "worker", none: NONE } }));
    assert.equal(d.checked(d.one("input", d.mark("decisions.fallback#model", "label"))), true);
    assert.equal(d.checked(d.one("input", d.mark("decisions.fallback#none", "label"))), false);
    assert.equal(d.byTag("select").length, 3);
    assert.ok(d.byId("setting-decisions.fallback-backend"));
    const pickedModel = optionOf(d, "setting-decisions.fallback-model", "claude-sonnet-5-5")!;
    assert.deepEqual([pickedModel.selected, pickedModel.text], [true, "Claude Sonnet 5.5"]);
    // Disabled with why: the cards are marked disabled with the selects.
    const off = await bindForTest("decisions.fallback", { stored: sonnet }, { disabled: () => "Saving…" });
    const offD = domOf(() => modelRow.ModelRow({ field: off, copy: { picker: "worker", none: NONE } }));
    const radios = offD.byAttr("type", "radio");
    assert.equal(radios.length, 2);
    assert.ok(radios.every((r) => offD.disabled(r)), "the cards are disabled with the selects");
  });

  test("OptionCopy.part names a card's mark: <id>#<part> overrides #none and #model", async () => {
    const field = await bindForTest("decisions.fallback", { stored: null });
    const copy = { picker: "worker" as const, none: { none: { label: "None", part: "off" }, some: { label: "A model", part: "on" } } };
    const d = domOf(() => modelRow.ModelRow({ field, copy }));
    assert.equal(d.byMark("decisions.fallback#off", "label").length, 1, "the None card under #off");
    assert.equal(d.byMark("decisions.fallback#on", "label").length, 1, "the A model card under #on");
    assert.equal(d.byMark("decisions.fallback#none").length, 0);
    assert.equal(d.byMark("decisions.fallback#model", "label").length, 0);
  });

  test("unchecked: the warn banner under <id>#options-unchecked with its title, body and retry, only while the options list failed and the value isn't none", async () => {
    const unchecked = { title: "Couldn't check which models are offered.", body: "Your saved choice stays, marked not verified.", retry: "Check Again" };
    const field = await bindForTest("decisions.fallback", { stored: sonnet });
    const out = html(() => modelRow.ModelRow({ field, copy: { picker: "worker", unchecked }, optionsFailed: true }));
    const d = domOf(out);
    const mark = d.mark("decisions.fallback#options-unchecked");
    assert.equal(d.role("status").some((s) => d.text(s).includes("Couldn't check which models are offered.")), true, "the banner's title");
    assert.ok(d.text(mark).includes("Your saved choice stays, marked not verified."), "the banner's body");
    assert.equal(d.text(d.one("button", mark)), "Check Again");
    assert.ok(out.indexOf('data-item="decisions.fallback#options-unchecked"') > out.indexOf('data-item="decisions.fallback#applies"'), "under the picker's lines");
    // Not while the list read fine.
    assert.equal(domOf(() => modelRow.ModelRow({ field, copy: { picker: "worker", unchecked } })).byMark("decisions.fallback#options-unchecked").length, 0);
    // Not while the value is none.
    const noneField = await bindForTest("decisions.fallback", { stored: null });
    assert.equal(domOf(() => modelRow.ModelRow({ field: noneField, copy: { picker: "worker", unchecked, none: NONE }, optionsFailed: true })).byMark("decisions.fallback#options-unchecked").length, 0);
    // No words, no banner.
    assert.equal(domOf(() => modelRow.ModelRow({ field, copy: { picker: "worker" }, optionsFailed: true })).byMark("decisions.fallback#options-unchecked").length, 0);
  });
});

describe("model row: none, unchecked and refused (item 14)", () => {
  beforeEach(seedModel);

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
    const d = domOf(() => modelRow.ModelRow({ field, copy }));
    const refused = d.mark("decisions.fallback#refused", "span");
    assert.equal(d.attr(refused, "role"), "alert");
    assert.equal(d.text(refused), "Fallback model: that model is off for subagents. Your saved fallback model is unchanged.");
    // The next edit clears the form's error: the line goes.
    field.pick(sonnet);
    assert.equal(domOf(() => modelRow.ModelRow({ field, copy })).byMark("decisions.fallback#refused").length, 0);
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
    assert.equal(domOf(() => modelRow.ModelRow({ field: otherForm.field("decisions.fallback"), copy })).byMark("decisions.fallback#refused").length, 0);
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
    const outA = domOf(() => modelRow.ModelRow({ field: a as never, copy }));
    const outB = domOf(() => modelRow.ModelRow({ field: b as never, copy }));
    const refused = outA.mark("public-links.gateway#a#refused", "span");
    assert.equal(outA.attr(refused, "role"), "alert");
    assert.equal(outA.text(refused), "That model is off for subagents. Your saved model is unchanged.");
    assert.equal(outB.byMark("public-links.gateway#b#refused").length, 0, "the part the refused save did not write draws no refused line");
    assert.equal(outB.byMark("public-links.gateway#a#refused").length, 0);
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
    const wout = domOf(() => modelRow.ModelRow({ field: wform.field("memory.fallback"), copy: { picker: "worker" } }));
    const effort = selectOf(wout, "setting-memory.fallback-effort");
    assert.equal(wout.ariaDisabled(effort), true, "Effort is aria-disabled while its own form saves");
    assert.equal(wout.disabled(effort), false, "Effort has no native disabled while its own form saves");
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
    const pout = domOf(() => modelRow.ModelRow({ field: pform.field("organizations.assistant-model"), copy: { picker: "pick" } }));
    const thinking = selectOf(pout, "setting-organizations.assistant-model-thinking");
    assert.equal(pout.ariaDisabled(thinking), true, "Thinking is aria-disabled while its own form saves");
    assert.equal(pout.disabled(thinking), false, "Thinking has no native disabled while its own form saves");
    release();
    await ps;
  });
});

describe("model row: neither model can run (SUM-019)", () => {
  beforeEach(seedModel);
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
    const out = domOf(() =>
      modelRow.ModelRow({
        field: fallbackField,
        copy: { picker: "worker", none: { form: "switch", label: "Fallback", offLine }, unusable: { ...alone!, of: "summaries.titles-primary" } },
      }),
    );
    const banner = out.mark("summaries.titles-primary#unusable");
    assert.ok(out.role("status").some((s) => s === banner || out.text(s) === out.text(banner)), "the banner is a status region");
    assert.ok(out.text(banner).includes(title));
    assert.ok(out.text(banner).includes("Primary: No Claude login here."));
    // Both models can't run: the body carries both reasons, plain data as given.
    const bothOut = domOf(() =>
      modelRow.ModelRow({
        field: fallbackField,
        copy: { picker: "worker", none: { form: "switch", label: "Fallback", offLine }, unusable: { ...both!, of: "summaries.titles-primary" } },
      }),
    );
    assert.ok(bothOut.text(bothOut.mark("summaries.titles-primary#unusable")).includes("Primary: No Claude login here. Fallback: The model is turned off."));
    // Without `of`, the banner is marked with the row's own setting: <id>#unusable.
    const primaryField = await bindForTest("summaries.titles-primary", { stored: sonnet });
    const own = domOf(() => modelRow.ModelRow({ field: primaryField, copy: { picker: "worker", unusable: both! } }));
    assert.ok(own.text(own.mark("summaries.titles-primary#unusable")).includes(title));
    // Left out (or the condition doesn't hold: the screen passes nothing): no banner at all.
    const none = domOf(() => modelRow.ModelRow({ field: fallbackField, copy: { picker: "worker", none: { form: "switch", label: "Fallback", offLine } } }));
    assert.equal(none.byMark("summaries.titles-fallback#unusable").length, 0);
    assert.equal(none.byMark("summaries.titles-primary#unusable").length, 0);
    assert.ok(!none.text(none.root).includes("Neither title model"));
    assert.equal(none.role("status").length, 0);
  });
});

// ---- model-offer (item 61): worker picker without Effort and the background offer --------------------------------
const BACKENDS_B = [
  { id: "claude-code" as const, label: "Claude Code", efforts: ["low", "medium", "high"] },
  { id: "pi" as const, label: "pi", efforts: ["off", "low", "high"] },
];
const OPTIONS_B: DelegateOptions = {
  backends: [
    {
      id: "claude-code",
      label: "Claude Code",
      models: [
        { id: "claude-sonnet-5-5", name: "Sonnet 5.5", efforts: ["low", "medium", "high"] },
        { id: "claude-opus-5-5", name: "Opus 5.5", efforts: ["low", "medium", "high"], denied: "This model is off for subagents." },
        { id: "claude-haiku-5-5", name: "Haiku 5.5", efforts: ["low"], denied: "This model is off for subagents." },
      ],
    },
    {
      id: "pi",
      label: "pi",
      models: [
        { id: "zai/glm-5.3", name: "zai/glm-5.3", efforts: ["off", "low", "high"] },
        { id: "ollama-cloud/deepseek-v4.1-flash", name: "ollama-cloud/deepseek-v4.1-flash", efforts: ["off", "low"] },
        { id: "antigravity-cli/gemini-3", name: "gemini-3", efforts: ["high"] },
      ],
    },
  ],
};
const SUMMARIES_WORDS: ModelWords = {
  turnedOff: " — turned off",
  notVerified: " — not verified",
  notOffered: " — not offered",
  choose: "Choose a model",
  checking: "Checking…",
};
const POLICY_B = {
  ...EMPTY_POLICY,
  disabledProviders: ["zai"],
  disabledModels: ["claude-code/claude-opus-5-5"],
  subagentDisabledModels: ["claude-sonnet-5-5"],
  subagentDisabledProviders: ["pi"],
};
type Line = "summaries.line-models";
const PRIMARY: PartSpec<SummarizerSettings, SummarizerChoice> = {
  key: "primary",
  label: "Primary",
  kind: "model",
  read: (whole) => whole?.primary ?? { backend: "pi", model: "" },
  toValue: (whole, primary) => ({ primary, fallback: whole?.fallback ?? null }),
};
const TRANSPORT = (async () => new Response("{}")) as Transport;
async function seedOffer() {
  await loadDelegateCatalog(async () => OPTIONS_B, async () => ({ backends: BACKENDS_B }));
  cacheModelPolicy(EMPTY_POLICY);
}
/** A staged form over Summaries' line-models composite with its primary row as a model part. */
async function primaryForm(primary: SummarizerChoice) {
  const state = { chain: { primary, fallback: null } as SummarizerSettings, writes: [] as unknown[] };
  const spec: FormSpec<Line> = {
    screen: "summaries",
    label: "Summaries",
    save: "staged",
    settings: ["summaries.line-models"],
    read: async () => ({ values: { "summaries.line-models": state.chain } as never }),
    async write(_t, next) {
      state.writes.push(next);
      state.chain = (next as Record<Line, SummarizerSettings>)["summaries.line-models"];
      return { ok: true, read: { values: { "summaries.line-models": state.chain } as never } };
    },
  };
  const form = createForm(spec, TRANSPORT, plainCells);
  await form.load();
  return { form, state, part: form.part("summaries.line-models", PRIMARY as PartSpec<SummarizerSettings, SummarizerChoice>) };
}

describe("model row: worker picker without Effort and the background offer (item 61)", () => {
  beforeEach(seedOffer);

  test("effort: false draws Backend + Model only, picks { backend, model } with no effort, and a backend change blanks the model", async () => {
    const { form, state, part } = await primaryForm({ backend: "claude-code", model: "" });
    const d = domOf(() => modelRow.ModelRow({ field: part, copy: { picker: "worker", effort: false, words: SUMMARIES_WORDS } }));
    assert.ok(d.byId("setting-summaries.line-models#primary-backend"));
    assert.ok(d.byId("setting-summaries.line-models#primary-model"));
    assert.equal(d.byTag("select").some((s) => (d.attr(s, "id") ?? "").endsWith("-effort")), false, "no Effort select on a worker picker with effort: false");
    const first = optionsOf(d, "setting-summaries.line-models#primary-model")[0]!;
    assert.deepEqual([first.value, first.text, first.selected, first.disabled], ["", "Choose a model", true, true]);

    // The row's own rules: a model pick carries { backend, model } only; with effort (left out) the pick is the
    // worker choice (withModel keeps the effort the new model takes, blanks one it doesn't).
    const modelPick = modelRow.workerModelPick({ backend: "claude-code", model: "", effort: "high" }, "claude-code", "claude-sonnet-5-5", OPTIONS_B, true);
    assert.deepEqual(modelPick, { backend: "claude-code", model: "claude-sonnet-5-5" });
    assert.equal(Object.hasOwn(modelPick, "effort"), false, "no effort key when effort: false");
    assert.deepEqual(modelRow.workerModelPick({ backend: "claude-code", model: "", effort: "high" }, "claude-code", "claude-sonnet-5-5", OPTIONS_B, false), {
      backend: "claude-code",
      model: "claude-sonnet-5-5",
      effort: "high",
    });
    assert.deepEqual(modelRow.workerModelPick({ backend: "claude-code", model: "", effort: "high" }, "claude-code", "claude-haiku-5-5", OPTIONS_B, false), {
      backend: "claude-code",
      model: "claude-haiku-5-5",
      effort: "",
    });
    // A backend change with effort: false stages { backend, model: "" } (the model blanks and Save waits); with
    // effort it only browses locally, nothing staged (today's worker picker).
    assert.deepEqual(modelRow.workerBackendPick("pi", true), { backend: "pi", model: "" });
    assert.equal(modelRow.workerBackendPick("pi", false), null);
    part.pick(modelRow.workerBackendPick("pi", true) as never);
    assert.deepEqual(part.value(), { backend: "pi", model: "" });
    assert.equal(part.dirty(), true);
    const blank = domOf(() => modelRow.ModelRow({ field: part, copy: { picker: "worker", effort: false, words: SUMMARIES_WORDS } }));
    const blankFirst = optionsOf(blank, "setting-summaries.line-models#primary-model")[0]!;
    assert.deepEqual([blankFirst.value, blankFirst.text, blankFirst.selected, blankFirst.disabled], ["", "Choose a model", true, true]);

    part.pick(modelPick as never);
    assert.deepEqual(part.value(), { backend: "claude-code", model: "claude-sonnet-5-5" });
    const picked = domOf(() => modelRow.ModelRow({ field: part, copy: { picker: "worker", effort: false, words: SUMMARIES_WORDS } }));
    const pickedOpt = optionOf(picked, "setting-summaries.line-models#primary-model", "claude-sonnet-5-5")!;
    assert.deepEqual([pickedOpt.selected, pickedOpt.text], [true, "Sonnet 5.5"]);
    assert.equal(picked.byTag("select").some((s) => (picked.attr(s, "id") ?? "").endsWith("-effort")), false);
    assert.deepEqual(state.writes, [], "nothing written before the save");
    assert.deepEqual(await form.save(), { status: "saved", notes: [] });
    assert.deepEqual(state.chain.primary, { backend: "claude-code", model: "claude-sonnet-5-5" });
  });

  test('offer: background marks by the global model policy only (" — turned off"), never Delegate\'s subagent marks, and drops models that take no background job', async () => {
    cacheModelPolicy(POLICY_B);
    const { part } = await primaryForm({ backend: "claude-code", model: "claude-sonnet-5-5" });
    const d = domOf(() => modelRow.ModelRow({ field: part, copy: { picker: "worker", effort: false, offer: "background", words: SUMMARIES_WORDS } }));
    assert.equal(d.byTag("select").some((s) => (d.attr(s, "id") ?? "").endsWith("-effort")), false);
    const modelSel = "setting-summaries.line-models#primary-model";
    // Global subagent switches do not mark anything here; the `denied` field Delegate carries is ignored.
    const sonnetOpt = optionOf(d, modelSel, "claude-sonnet-5-5")!;
    assert.deepEqual([sonnetOpt.selected, sonnetOpt.text], [true, "Sonnet 5.5"]);
    assert.equal(optionOf(d, modelSel, "claude-haiku-5-5")!.text, "Haiku 5.5", "off only for subagents: not marked");
    // Globally off: a disabled model is marked " — turned off".
    assert.equal(optionOf(d, modelSel, "claude-opus-5-5")!.text, "Opus 5.5 — turned off");
    assert.ok(!d.text(d.root).includes("off for subagents"), "never Delegate's subagent mark under a background offer");

    // The pi backend: a provider the global policy turned off is marked, the other models are not, and an
    // Antigravity model (no background job) isn't offered.
    const pi = await primaryForm({ backend: "pi", model: "ollama-cloud/deepseek-v4.1-flash" });
    const piD = domOf(() => modelRow.ModelRow({ field: pi.part, copy: { picker: "worker", effort: false, offer: "background", words: SUMMARIES_WORDS } }));
    assert.ok(optionOf(piD, modelSel, "zai/glm-5.3")!.text.endsWith(" — turned off"));
    const ollama = optionOf(piD, modelSel, "ollama-cloud/deepseek-v4.1-flash")!;
    assert.equal(ollama.selected, true, "pi's subagent switch does not mark it");
    assert.ok(!ollama.text.includes("— turned off"));
    assert.equal(optionOf(piD, modelSel, "antigravity-cli/gemini-3"), undefined, "a background job may not run on Antigravity models");

    // The screen's own words are used for every mark: turned off, not offered (a stored model the list lost), not
    // verified (a backend that couldn't list its models) and the empty option while the list isn't loaded yet.
    const CUSTOM_WORDS = { turnedOff: " — off now", notVerified: " — unseen", notOffered: " — gone", choose: "Pick a model", checking: "Loading the list…" };
    const custom = domOf(() => modelRow.ModelRow({ field: pi.part, copy: { picker: "worker", effort: false, offer: "background", words: CUSTOM_WORDS } }));
    assert.ok(optionOf(custom, modelSel, "zai/glm-5.3")!.text.endsWith(" — off now"));

    const gone = await primaryForm({ backend: "pi", model: "zai/gone" });
    const goneD = domOf(() => modelRow.ModelRow({ field: gone.part, copy: { picker: "worker", effort: false, offer: "background", words: SUMMARIES_WORDS } }));
    const goneOpt = optionOf(goneD, modelSel, "zai/gone")!;
    assert.deepEqual([goneOpt.selected, goneOpt.text], [true, "zai/gone — not offered"]);
    const goneCustomD = domOf(() => modelRow.ModelRow({ field: gone.part, copy: { picker: "worker", effort: false, offer: "background", words: CUSTOM_WORDS } }));
    assert.equal(optionOf(goneCustomD, modelSel, "zai/gone")!.text, "zai/gone — gone");

    // A backend that couldn't list its models: the stored pick reads not verified, never not offered.
    await loadDelegateCatalog(async () => ({ backends: [{ id: "pi", label: "pi", models: null }] }), async () => ({ backends: BACKENDS_B }));
    const unverifiedD = domOf(() => modelRow.ModelRow({ field: gone.part, copy: { picker: "worker", effort: false, offer: "background", words: SUMMARIES_WORDS } }));
    const unverifiedOpt = optionOf(unverifiedD, modelSel, "zai/gone")!;
    assert.deepEqual([unverifiedOpt.selected, unverifiedOpt.text], [true, "zai/gone — not verified"]);
    const unverifiedCustomD = domOf(() => modelRow.ModelRow({ field: gone.part, copy: { picker: "worker", effort: false, offer: "background", words: CUSTOM_WORDS } }));
    assert.equal(optionOf(unverifiedCustomD, modelSel, "zai/gone")!.text, "zai/gone — unseen");
    // The list not loaded yet: the screen's "Checking…" word.
    await loadDelegateCatalog(async () => undefined as never, async () => ({ backends: BACKENDS_B }));
    const empty = await primaryForm({ backend: "claude-code", model: "" });
    const checkingD = domOf(() => modelRow.ModelRow({ field: empty.part, copy: { picker: "worker", effort: false, offer: "background", words: SUMMARIES_WORDS } }));
    const checkingFirst = optionsOf(checkingD, modelSel)[0]!;
    assert.deepEqual([checkingFirst.value, checkingFirst.text, checkingFirst.selected, checkingFirst.disabled], ["", "Checking…", true, true]);
    const checkingCustomD = domOf(() => modelRow.ModelRow({ field: empty.part, copy: { picker: "worker", effort: false, offer: "background", words: CUSTOM_WORDS } }));
    const checkingCustomFirst = optionsOf(checkingCustomD, modelSel)[0]!;
    assert.deepEqual([checkingCustomFirst.value, checkingCustomFirst.text, checkingCustomFirst.selected, checkingCustomFirst.disabled], ["", "Loading the list…", true, true]);
    await seedOffer();
  });

  test("offer: delegate keeps Delegate's own options and subagent marks (and the Effort select); a background offer without its words throws", async () => {
    cacheModelPolicy(POLICY_B);
    const { part } = await primaryForm({ backend: "claude-code", model: "claude-sonnet-5-5" });
    const modelSel = "setting-summaries.line-models#primary-model";
    const del = domOf(() => modelRow.ModelRow({ field: part, copy: { picker: "worker", offer: "delegate", words: SUMMARIES_WORDS } }));
    assert.ok(del.byId("setting-summaries.line-models#primary-effort"), "delegate offer keeps the Effort select");
    assert.equal(optionOf(del, modelSel, "claude-opus-5-5")!.text, "Opus 5.5 — off for subagents", "delegate keeps Delegate's subagent mark");
    const sonnetOpt = optionOf(del, modelSel, "claude-sonnet-5-5")!;
    assert.deepEqual([sonnetOpt.selected, sonnetOpt.text], [true, "Sonnet 5.5"], "Delegate's denial field only, not the policy");
    // A plain effort: false row keeps Delegate's marks too (no background offer).
    const plain = domOf(() => modelRow.ModelRow({ field: part, copy: { picker: "worker", effort: false, words: SUMMARIES_WORDS } }));
    assert.ok(optionOf(plain, modelSel, "claude-opus-5-5")!.text.includes("Opus 5.5 — off for subagents"));
    assert.equal(plain.byTag("select").some((s) => (plain.attr(s, "id") ?? "").endsWith("-effort")), false);
    // The background offer's words are required (the screen's own sentence for each mark).
    assert.throws(
      () => modelRow.ModelRow({ field: part, copy: { picker: "worker", offer: "background" } }),
      /is a background model row with no copy\.words for turnedOff, notVerified, notOffered, choose, checking/,
    );
    assert.throws(
      () => modelRow.ModelRow({ field: part, copy: { picker: "worker", offer: "background", words: { turnedOff: " — turned off", choose: "Choose a model", checking: "Checking…" } } }),
      /missing|no copy\.words for notVerified, notOffered/,
    );
  });
});

// ---- model-overseer (item 73): worker picker offer "overseer" and its loading/failed words ----------------------
const BACKENDS_C = [
  { id: "claude-code" as const, label: "Claude Code", efforts: ["low", "medium", "high", "max"] },
  { id: "pi" as const, label: "pi", efforts: ["off", "low", "medium", "high"] },
];
const FIREWORKS_REF = "accounts/fireworks/models/glm-5p3-flash-us";
/** A Fireworks ref the list does not hold: the failed sentence's {model} falls back to namedModel. */
const UNLISTED_FIREWORKS_REF = "accounts/fireworks/models/glm-9-unknown";
const OPTIONS_C: DelegateOptions = {
  backends: [
    {
      id: "claude-code",
      label: "Claude Code",
      models: [
        { id: "claude-sonnet-5-5", name: "Sonnet 5.5", efforts: ["low", "medium", "high"] },
        { id: "claude-opus-5-5", name: "Opus 5.5", efforts: ["low", "medium", "high"], denied: "This model is off for subagents." },
        { id: "claude-opus-5", name: "Opus 5", efforts: ["low", "medium", "high"] },
        { id: "claude-opus-5[1m]", name: "Opus 5 (1M)", efforts: ["low", "medium", "high"] },
      ],
    },
    {
      id: "pi",
      label: "pi",
      models: [
        { id: "zai/glm-5.3", name: "zai/glm-5.3", efforts: ["off", "low", "high"] },
        { id: "anthropic/claude-opus-5", name: "claude-opus-5", efforts: ["off", "low", "high"] },
        { id: "antigravity-cli/gemini-3", name: "gemini-3", efforts: ["high"] },
        { id: FIREWORKS_REF, name: FIREWORKS_REF, efforts: ["off", "low", "high"] },
      ],
    },
  ],
};
const OVERSEER_WORDS: ModelWords = {
  loading: "Loading the backends…",
  failed: "Couldn't load the backends. Saved: {backend} · {model} · {effort}.",
  offForSubagents: " — off for subagents",
  notVerified: " — not verified",
  notOffered: " — not offered",
  choose: "Choose a model",
  checking: "Checking…",
};
const POLICY_C = {
  ...EMPTY_POLICY,
  disabledProviders: ["zai"],
  disabledModels: ["claude-code/claude-sonnet-5-5"],
  subagentDisabledModels: ["claude-sonnet-5-5"],
};
async function seedOverseer() {
  await loadDelegateCatalog(async () => OPTIONS_C, async () => ({ backends: BACKENDS_C }));
  cacheModelPolicy(EMPTY_POLICY);
}
/** A staged form over Overseer's explorer setting (a declared model setting: its row's mark is overseer.explorer). */
async function explorerForm(choice: WorkerChoice) {
  const state = { choice, writes: [] as unknown[] };
  const spec: FormSpec<"overseer.explorer"> = {
    screen: "overseer",
    label: "Overseer",
    save: "staged",
    settings: ["overseer.explorer"],
    read: async () => ({ values: { "overseer.explorer": state.choice } as never }),
    async write(_t, next) {
      state.writes.push(next);
      state.choice = (next as Record<"overseer.explorer", WorkerChoice>)["overseer.explorer"];
      return { ok: true, read: { values: { "overseer.explorer": state.choice } as never } };
    },
  };
  const form = createForm(spec, TRANSPORT, plainCells);
  await form.load();
  return { form, state, field: form.field("overseer.explorer") };
}
const sleep = (ms = 0) => new Promise((r) => setTimeout(r, ms));
async function until(what: string, ok: () => boolean): Promise<void> {
  for (let i = 0; i < 200; i++) {
    if (ok()) return;
    await sleep(1);
  }
  throw new Error(`timed out waiting until ${what}`);
}
/** Replace global fetch for one call; returns a restore function. */
function fakeFetch(answer: (url: string) => Promise<unknown>): () => void {
  const original = globalThis.fetch;
  globalThis.fetch = ((url: string | URL | Request) => answer(String(url))) as unknown as typeof fetch;
  return () => {
    globalThis.fetch = original;
  };
}
const okResponse = (body: unknown) =>
  Promise.resolve({ ok: true, status: 200, statusText: "OK", headers: new Headers(), body: null, json: async () => body });

describe("model row: worker picker offer overseer and its loading/failed words (item 73)", () => {
  beforeEach(seedOverseer);

  test("offer: overseer keeps Delegate's options and subagent marks (never the global policy), drops Claude Opus 5, and keeps the saved pick listed", async () => {
    cacheModelPolicy(POLICY_C);
    const { field } = await explorerForm({ backend: "claude-code", model: "claude-sonnet-5-5", effort: "high" });
    const d = domOf(() => modelRow.ModelRow({ field, copy: { picker: "worker", offer: "overseer", words: OVERSEER_WORDS } }));
    const modelSel = "setting-overseer.explorer-model";
    // Delegate's own shape: Backend + Model + Effort, with Delegate's subagent mark on the denied model.
    assert.ok(d.byId("setting-overseer.explorer-effort"), "the overseer offer keeps the Effort select");
    const sonnetOpt = optionOf(d, modelSel, "claude-sonnet-5-5")!;
    assert.deepEqual([sonnetOpt.selected, sonnetOpt.text], [true, "Sonnet 5.5"], "Delegate's denial only, never the global policy");
    assert.equal(optionOf(d, modelSel, "claude-opus-5-5")!.text, "Opus 5.5 — off for subagents", "Delegate's subagent mark");
    assert.ok(!d.text(d.root).includes("turned off"), "never the background offer's global-policy mark");
    // Claude Opus 5 — plain or [1m], never offered for the explorer; Opus 5.5 is a different id and stays.
    assert.equal(optionOf(d, modelSel, "claude-opus-5"), undefined, "plain Opus 5 is never offered");
    assert.equal(optionOf(d, modelSel, "claude-opus-5[1m]"), undefined, "Opus 5 [1m] is never offered");
    // The pi backend drops the pi ref's Opus 5 too, and keeps Antigravity models (this is not the background list).
    const pi = await explorerForm({ backend: "pi", model: "zai/glm-5.3", effort: "low" });
    const piD = domOf(() => modelRow.ModelRow({ field: pi.field, copy: { picker: "worker", offer: "overseer", words: OVERSEER_WORDS } }));
    assert.equal(optionOf(piD, modelSel, "anthropic/claude-opus-5"), undefined, "a pi ref's Opus 5 is never offered");
    const piZai = optionOf(piD, modelSel, "zai/glm-5.3")!;
    assert.deepEqual([piZai.selected, piZai.text], [true, "zai/glm-5.3"]);
    assert.ok(optionOf(piD, modelSel, "antigravity-cli/gemini-3"), "not the background offer's Antigravity filter");
    // The delegate offer keeps Opus 5 (the filter is only the overseer offer's).
    const del = await explorerForm({ backend: "claude-code", model: "claude-sonnet-5-5", effort: "high" });
    const delD = domOf(() => modelRow.ModelRow({ field: del.field, copy: { picker: "worker", offer: "delegate", words: OVERSEER_WORDS } }));
    assert.ok(optionOf(delD, modelSel, "claude-opus-5"), "a delegate offer still lists Opus 5");

    // The saved/current choice stays listed though the filter removed it (its backend lists models): named as today.
    const savedOpus = await explorerForm({ backend: "claude-code", model: "claude-opus-5", effort: "high" });
    const savedD = domOf(() => modelRow.ModelRow({ field: savedOpus.field, copy: { picker: "worker", offer: "overseer", words: OVERSEER_WORDS } }));
    const savedOpt = optionOf(savedD, modelSel, "claude-opus-5")!;
    assert.deepEqual([savedOpt.selected, savedOpt.text], [true, "Opus 5"], "the saved Opus 5 stays listed and selected");
    // An out-of-list stored pick stays listed and labelled by the screen's notOffered word.
    const gone = await explorerForm({ backend: "pi", model: "zai/gone", effort: "high" });
    const goneD = domOf(() => modelRow.ModelRow({ field: gone.field, copy: { picker: "worker", offer: "overseer", words: { ...OVERSEER_WORDS, notOffered: " — gone" } } }));
    const goneOpt = optionOf(goneD, modelSel, "zai/gone")!;
    assert.deepEqual([goneOpt.selected, goneOpt.text], [true, "zai/gone — gone"]);
    // A backend that couldn't list its models leaves the stored pick labelled notVerified, never notOffered.
    await loadDelegateCatalog(async () => ({ backends: [{ ...OPTIONS_C.backends[1]!, models: null }] }), async () => ({ backends: BACKENDS_C }));
    const unseenD = domOf(() => modelRow.ModelRow({ field: gone.field, copy: { picker: "worker", offer: "overseer", words: OVERSEER_WORDS } }));
    const unseenOpt = optionOf(unseenD, modelSel, "zai/gone")!;
    assert.deepEqual([unseenOpt.selected, unseenOpt.text], [true, "zai/gone — not verified"]);
    await seedOverseer();
  });

  test("loading and failed words draw one p.field-hint under the row marked <id>#loading: loading while the backends load, the filled failed sentence when they can't, nothing once loaded", async () => {
    cacheModelPolicy(POLICY_C);
    // Loading: the backends are not loaded yet (delegateBackends() undefined), not failed.
    await loadDelegateCatalog(async () => OPTIONS_C, async () => ({ backends: undefined as never }));
    assert.equal(delegateBackends(), undefined);
    assert.equal(delegateBackendsFailed(), false);
    const { field } = await explorerForm({ backend: "claude-code", model: "claude-sonnet-5-5", effort: "medium" });
    const loading = domOf(() => modelRow.ModelRow({ field, copy: { picker: "worker", offer: "overseer", words: OVERSEER_WORDS } }));
    const loadingMark = loading.mark("overseer.explorer#loading");
    assert.equal(loadingMark.tag, "p");
    assert.equal(loading.text(loadingMark), "Loading the backends…", "one p.field-hint marked <id>#loading");
    assert.equal(loading.byMark("overseer.explorer#loading").length, 1, "exactly one loading mark");
    assert.ok(!loading.text(loading.root).includes("Couldn't load the backends"));
    assert.equal(loading.byMark("overseer.explorer#options-unchecked").length, 0, "OVR-049's options-unchecked stays separate");
    // B3: while the backends load, ONLY the loading line is drawn — no Backend, Model or Effort selects.
    assert.equal(loading.byTag("select").length, 0, "the picker grid is not drawn while the backends load");

    // The backends' read fails: the row says the filled failed sentence from the draft value, naming the stored model
    // by master's namedModel (a raw id for Claude: "claude-sonnet-5-5"), and draws ONLY that line, no selects.
    const restoreFailing = fakeFetch(() => Promise.reject(new Error("offline")));
    ensureDelegateCatalog();
    await until("the backends' failure to be recorded", () => delegateBackendsFailed());
    assert.equal(delegateBackends(), undefined, "a failed read leaves the backends unloaded");
    const failed = domOf(() => modelRow.ModelRow({ field, copy: { picker: "worker", offer: "overseer", words: OVERSEER_WORDS } }));
    const failedMark = failed.mark("overseer.explorer#loading");
    assert.equal(failed.text(failedMark), "Couldn't load the backends. Saved: claude-code · claude-sonnet-5-5 · medium.");
    assert.ok(!failed.text(failedMark).includes("Saved: claude-code · Sonnet 5.5"), "the failed wording keeps the raw stored id, not the option label");
    assert.equal(failed.byTag("select").length, 0, "the picker grid is not drawn when the backends fail");
    assert.ok(!failed.text(failed.root).includes("Loading the backends…"));
    const gone = await explorerForm({ backend: "pi", model: "zai/gone", effort: "high" });
    const goneFailed = domOf(() => modelRow.ModelRow({ field: gone.field, copy: { picker: "worker", offer: "overseer", words: OVERSEER_WORDS } }));
    assert.ok(goneFailed.text(goneFailed.mark("overseer.explorer#loading")).includes("Saved: pi · zai/gone · high."), "an out-of-list stored model reads its stored id/ref");
    assert.equal(namedModel(UNLISTED_FIREWORKS_REF) === UNLISTED_FIREWORKS_REF, false, "the fixture ref has a readable name");
    const fireworks = await explorerForm({ backend: "pi", model: UNLISTED_FIREWORKS_REF, effort: "high" });
    const fwFailed = domOf(() => modelRow.ModelRow({ field: fireworks.field, copy: { picker: "worker", offer: "overseer", words: OVERSEER_WORDS } }));
    assert.ok(fwFailed.text(fwFailed.mark("overseer.explorer#loading")).includes(`Saved: pi · ${namedModel(UNLISTED_FIREWORKS_REF)} · high.`), "a stored ref the list doesn't hold falls back to namedModel");
    restoreFailing();

    // A retry clears the failure at once (loading again) and a successful read clears it: nothing once loaded.
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    const restoreHeld = fakeFetch(async () => {
      await held;
      return okResponse({ backends: BACKENDS_C });
    });
    ensureDelegateCatalog();
    assert.equal(delegateBackendsFailed(), false, "a retry clears the failed signal while it loads");
    const retrying = domOf(() => modelRow.ModelRow({ field, copy: { picker: "worker", offer: "overseer", words: OVERSEER_WORDS } }));
    assert.equal(retrying.text(retrying.mark("overseer.explorer#loading")), "Loading the backends…");
    assert.equal(retrying.byTag("select").length, 0, "no picker while the retry loads");
    release();
    await until("the backends' retry to load", () => delegateBackends() !== undefined);
    assert.equal(delegateBackendsFailed(), false);
    restoreHeld();
    const loaded = domOf(() => modelRow.ModelRow({ field, copy: { picker: "worker", offer: "overseer", words: OVERSEER_WORDS } }));
    assert.equal(loaded.byMark("overseer.explorer#loading").length, 0, "nothing once the backends loaded");
    assert.ok(!loaded.text(loaded.root).includes("Loading the backends…") && !loaded.text(loaded.root).includes("Couldn't load the backends"));
    assert.ok(loaded.byId("setting-overseer.explorer-backend"), "the picker draws once the backends loaded");
    await seedOverseer();
  });

  test("offer: overseer requires words.loading and words.failed (throwing at draw), and a failed template's unknown placeholder throws", async () => {
    const { field } = await explorerForm({ backend: "claude-code", model: "claude-sonnet-5-5", effort: "medium" });
    assert.throws(
      () => modelRow.ModelRow({ field, copy: { picker: "worker", offer: "overseer" } }),
      /settings kit: overseer\.explorer is an overseer model row with no copy\.words for loading, failed/,
    );
    assert.throws(
      () => modelRow.ModelRow({ field, copy: { picker: "worker", offer: "overseer", words: { loading: "Loading the backends…" } } }),
      /is an overseer model row with no copy\.words for failed/,
    );
    assert.throws(
      () => modelRow.ModelRow({ field, copy: { picker: "worker", offer: "overseer", words: { loading: "   ", failed: "Couldn't load the backends. Saved: {backend} · {model} · {effort}." } } }),
      /is an overseer model row with no copy\.words for loading/,
    );
    assert.ok(domOf(() => modelRow.ModelRow({ field, copy: { picker: "worker", offer: "overseer", words: OVERSEER_WORDS } })).byId("setting-overseer.explorer-model"), "with both words the row draws");
    // A failed template with a placeholder the row doesn't supply throws through fillTemplate (101's rule).
    await loadDelegateCatalog(async () => OPTIONS_C, async () => ({ backends: undefined as never }));
    const restore = fakeFetch(() => Promise.reject(new Error("offline")));
    ensureDelegateCatalog();
    await until("the backends' failure to be recorded", () => delegateBackendsFailed());
    assert.throws(
      () =>
        modelRow.ModelRow({
          field,
          copy: { picker: "worker", offer: "overseer", words: { ...OVERSEER_WORDS, failed: "Couldn't load the backends. Saved: {backend} · {nope}." } },
        }),
      /settings kit: overseer\.explorer's failed words needs a value for \{nope\}: pass values/,
    );
    restore();
    await seedOverseer();
  });
});

// ---- model-part (item 113): ModelRow over a PartBinding of a composite with a live choice list ----------------
const MODELS_D: ModelInfo[] = [
  { ref: "claude-code-cli/claude-sonnet-5-5", provider: "claude-code-cli", id: "claude-sonnet-5-5", favorite: false, thinkingLevels: ["low", "medium", "high", "max"] },
  { ref: "openai/gpt-5.2", provider: "openai", id: "gpt-5.2", favorite: false, thinkingLevels: ["off", "low", "medium", "high"] },
  { ref: "zai/glm-5.3", provider: "zai", id: "glm-5.3", favorite: false, thinkingLevels: ["off", "low", "high"] },
];
const BACKENDS_D = [
  { id: "claude-code" as const, label: "Claude Code", efforts: ["low", "medium", "high", "max"] },
  { id: "pi" as const, label: "pi", efforts: ["off", "low", "medium", "high"] },
];
const OPTIONS_D: DelegateOptions = {
  backends: [
    {
      id: "claude-code",
      label: "Claude Code",
      models: [
        { id: "claude-sonnet-5-5", name: "Sonnet 5.5", efforts: ["low", "medium", "high", "max"] },
        { id: "claude-opus-5-5", name: "Opus 5.5", efforts: ["low", "medium", "high", "max"], denied: "This model is off for subagents." },
      ],
    },
    { id: "pi", label: "pi", models: [{ id: "zai/glm-5.3", name: "zai/glm-5.3", efforts: ["off", "low", "high"] }] },
  ],
};
type Doc = { planning?: WorkerChoice; chat?: ModelRefPick };
const PH = "profiles.helpers" as const;
const PLANNING_PART: PartSpec<Doc, WorkerChoice> = {
  key: "planning",
  label: "Planning",
  kind: "model",
  read: (whole) => whole?.planning ?? { backend: "claude-code", model: "", effort: "" },
  toValue: (whole, planning) => ({ ...(whole ?? {}), planning }),
};
const CHAT_PART: PartSpec<Doc, ModelRefPick> = {
  key: "chat-model",
  label: "This chat model",
  kind: "model",
  read: (whole) => whole?.chat ?? { model: null, thinking: null },
  toValue: (whole, chat) => ({ ...(whole ?? {}), chat }),
};
const WORK_PART: PartSpec<unknown[], WorkerChoice> = {
  key: "w",
  label: "Routine",
  kind: "model",
  read: (whole) => (whole as { w?: WorkerChoice } | undefined)?.w,
  toValue: (_whole, w) => ({ w }) as unknown as unknown[],
};
/** A staged form over Profiles' helpers composite with a worker part and a chat ref part (both kind: model). */
async function helpersForm(doc: Doc) {
  const state = { doc, writes: [] as unknown[] };
  const spec: FormSpec<typeof PH> = {
    screen: "profiles",
    label: "Profiles",
    save: "staged",
    settings: [PH],
    read: async () => ({ values: { [PH]: state.doc } as never }),
    async write(_t, next) {
      state.writes.push(next);
      state.doc = (next as Record<typeof PH, Doc>)[PH];
      return { ok: true, read: { values: { [PH]: state.doc } as never } };
    },
  };
  const form = createForm(spec, TRANSPORT, plainCells);
  await form.load();
  return {
    form,
    state,
    planning: form.part(PH, PLANNING_PART as unknown as PartSpec<unknown[], WorkerChoice>),
    chat: form.part(PH, CHAT_PART as unknown as PartSpec<unknown[], ModelRefPick>),
  };
}
// Today's Profiles worker-row words (plain data; the kit's defaults are the same strings).
const WORKER_WORDS: ModelWords = {
  choose: "Choose a model",
  checking: "Checking…",
  chooseEffort: "Choose",
  offForSubagents: " — off for subagents",
  notVerified: " — not verified",
  notOffered: " — not offered",
};
// Today's Profiles "This chat" ref-row words (plain data; SubagentProfilesSettings.tsx:315-377).
const REF_WORDS: ModelWords = {
  keepOwn: "Keeps the chat's own model",
  claudeCode: " · Claude Code",
  effortDefault: "Its default",
  chooseEffort: "Choose",
  modelLabel: "This chat model",
  effortLabel: "This chat effort",
};
async function seedPart() {
  await loadModels(async () => MODELS_D);
  await loadDelegateCatalog(async () => OPTIONS_D, async () => ({ backends: BACKENDS_D }));
  cacheModelPolicy(EMPTY_POLICY);
}

describe("model row over a part (item 113)", () => {
  beforeEach(seedPart);

  test("a model part (PartSpec.kind: model) is picked whole, never typed; ModelRow draws the worker picker over the part and the form saves the pick", async () => {
    const { form, state, planning } = await helpersForm({ planning: { backend: "claude-code", model: "", effort: "" } });
    assert.equal(planning.decl.kind, "model");
    assert.equal(planning.decl.id, "profiles.helpers#planning", "a part's id is <composite>#<key>");
    assert.throws(() => planning.input("x"), /the part Planning is a model: it is picked, not typed/);
    assert.throws(() => planning.pick(7 as never), /profiles\.helpers#planning is a model: pick a model/);
    const d = domOf(() => modelRow.ModelRow({ field: planning, copy: { picker: "worker", words: WORKER_WORDS } }));
    const root = d.mark("profiles.helpers#planning", "fieldset");
    assert.equal(d.text(d.legend(root)!), "Planning");
    assert.ok(d.byId("setting-profiles.helpers#planning-backend"));
    assert.ok(d.byId("setting-profiles.helpers#planning-model"));
    assert.ok(d.byId("setting-profiles.helpers#planning-effort"));
    const modelSel = "setting-profiles.helpers#planning-model";
    const effortSel = "setting-profiles.helpers#planning-effort";
    const firstModel = optionsOf(d, modelSel)[0]!;
    assert.deepEqual([firstModel.value, firstModel.text, firstModel.selected, firstModel.disabled], ["", "Choose a model", true, true], "today's Profiles empty model option");
    const firstEffort = optionsOf(d, effortSel)[0]!;
    assert.deepEqual([firstEffort.value, firstEffort.text, firstEffort.selected, firstEffort.disabled], ["", "Choose", true, true], "today's Profiles empty effort option");
    assert.equal(optionOf(d, modelSel, "claude-opus-5-5")!.text, "Opus 5.5 — off for subagents", "today's Profiles denied suffix, still choosable");
    // A pick through the part updates the composite's draft; the staged form saves it.
    planning.pick(sonnet);
    assert.deepEqual(state.doc.planning, { backend: "claude-code", model: "", effort: "" }, "nothing written before the save");
    const picked = domOf(() => modelRow.ModelRow({ field: planning, copy: { picker: "worker", words: WORKER_WORDS } }));
    const pickedModel = optionOf(picked, modelSel, "claude-sonnet-5-5")!;
    assert.deepEqual([pickedModel.selected, pickedModel.text], [true, "Sonnet 5.5"]);
    const pickedEffort = optionOf(picked, effortSel, "high")!;
    assert.deepEqual([pickedEffort.selected, pickedEffort.text], [true, "high"]);
    assert.ok(picked.text(picked.mark("profiles.helpers#planning", "fieldset")).includes("Changed"));
    assert.deepEqual(await form.save(), { status: "saved", notes: [] });
    assert.deepEqual(state.doc.planning, sonnet, "the save wrote the composite with the part's pick");
  });

  test("worker rows take the screen's plain-data words: the kit's defaults are today's Profiles words, and other words render as given", async () => {
    const W = "profiles.helpers" as const;
    const spec: FormSpec<typeof W> = {
      screen: "profiles",
      label: "Profiles",
      save: "staged",
      settings: [W],
      read: async () => ({ values: { [W]: { w: haiku } } as never }),
      write: async () => ({ ok: true, read: { values: { [W]: { w: haiku } } as never } }),
    };
    const form = createForm(spec, TRANSPORT, plainCells);
    await form.load();
    const part = form.part(W, WORK_PART);
    const modelSel = "setting-profiles.helpers#w-model";
    // Defaults (no words): today's Delegate wording stays for every other worker row.
    const defaults = domOf(() => modelRow.ModelRow({ field: part, copy: { picker: "worker" } }));
    assert.equal(optionOf(defaults, modelSel, "claude-opus-5-5")!.text, "Opus 5.5 — off for subagents");
    // Profiles' words passed: identical to today's Profiles code.
    const today = domOf(() => modelRow.ModelRow({ field: part, copy: { picker: "worker", words: WORKER_WORDS } }));
    assert.equal(optionOf(today, modelSel, "claude-opus-5-5")!.text, "Opus 5.5 — off for subagents");
    // Other plain words: used, never a kit literal.
    const custom = domOf(() =>
      modelRow.ModelRow({
        field: part,
        copy: { picker: "worker", words: { choose: "Pick one", chooseEffort: "Pick an effort", offForSubagents: " — not for workers", notVerified: " — unverified", notOffered: " — gone" } },
      }),
    );
    assert.equal(optionOf(custom, modelSel, "claude-opus-5-5")!.text, "Opus 5.5 — not for workers");
    // A stored model the list doesn't hold: today's " — not offered" (pi's list is reliable), and " — not verified"
    // when the backend couldn't list its models; the saved pick stays shown.
    const goneSpec: FormSpec<typeof W> = { ...spec, read: async () => ({ values: { [W]: { w: { backend: "pi", model: "zai/gone", effort: "low" } } } as never }) };
    const goneForm = createForm(goneSpec, TRANSPORT, plainCells);
    await goneForm.load();
    const gonePart = goneForm.part(W, WORK_PART);
    const gone = domOf(() => modelRow.ModelRow({ field: gonePart, copy: { picker: "worker", words: WORKER_WORDS } }));
    const goneOpt = optionOf(gone, modelSel, "zai/gone")!;
    assert.deepEqual([goneOpt.selected, goneOpt.text], [true, "zai/gone — not offered"]);
    // A backend that couldn't list its models: saved pick reads " — not verified", never "not offered".
    const unverifiedOptions: DelegateOptions = { backends: [{ id: "pi", label: "pi", models: null }] };
    await loadDelegateCatalog(async () => unverifiedOptions, async () => ({ backends: BACKENDS_D }));
    const unverified = domOf(() => modelRow.ModelRow({ field: gonePart, copy: { picker: "worker", words: WORKER_WORDS } }));
    const unverifiedOpt = optionOf(unverified, modelSel, "zai/gone")!;
    assert.deepEqual([unverifiedOpt.selected, unverifiedOpt.text], [true, "zai/gone — not verified"]);
    // While the list is not loaded yet: "Checking…" (today's Profiles empty option).
    await loadDelegateCatalog(async () => undefined as never, async () => ({ backends: BACKENDS_D }));
    const emptyForm = createForm({ ...spec, read: async () => ({ values: { [W]: { w: { backend: "pi", model: "", effort: "" } } } as never }) }, TRANSPORT, plainCells);
    await emptyForm.load();
    const emptyPart = emptyForm.part(W, WORK_PART);
    const checking = domOf(() => modelRow.ModelRow({ field: emptyPart, copy: { picker: "worker", words: WORKER_WORDS } }));
    const checkingFirst = optionsOf(checking, modelSel)[0]!;
    assert.deepEqual([checkingFirst.value, checkingFirst.text, checkingFirst.selected, checkingFirst.disabled], ["", "Checking…", true, true]);
    await loadDelegateCatalog(async () => OPTIONS_D, async () => ({ backends: BACKENDS_D }));
    const ready = domOf(() => modelRow.ModelRow({ field: emptyPart, copy: { picker: "worker", words: WORKER_WORDS } }));
    const readyFirst = optionsOf(ready, modelSel)[0]!;
    assert.deepEqual([readyFirst.value, readyFirst.text, readyFirst.selected, readyFirst.disabled], ["", "Choose a model", true, true]);
  });

  test("the ref shape over a part holds the model and its effort: today's Profiles words, out-of-list saved value kept, effort rule", async () => {
    const { form, state, chat } = await helpersForm({ chat: { model: null, thinking: null } });
    const effortSel = "setting-profiles.helpers#chat-model-effort";
    const modelSelectOf = (d: ReturnType<typeof domOf>) => d.byTag("select").find((s) => d.attr(s, "id") !== effortSel)!;
    const out = domOf(() => modelRow.ModelRow({ field: chat, copy: { picker: "ref", words: REF_WORDS } }));
    const root = out.mark("profiles.helpers#chat-model", "fieldset");
    assert.equal(out.text(out.legend(root)!), "This chat model");
    // First option: today's Profiles words, not the kit's "pi's default".
    const first = out.options(modelSelectOf(out))[0]!;
    assert.deepEqual([first.value, first.text, first.selected], ["", "Keeps the chat's own model", true]);
    // A Claude Code model reads "<name> · Claude Code".
    assert.equal(out.options(modelSelectOf(out)).find((o) => o.value === "claude-code-cli/claude-sonnet-5-5")!.text, "Sonnet 5.5 · Claude Code");
    // The effort select: its plain-data label, "Its default" first, disabled until a model is chosen.
    const effortSelect = selectOf(out, effortSel);
    assert.equal(out.labelText(effortSelect), "This chat effort");
    assert.equal(out.disabled(effortSelect), true);
    const effortFirst = out.options(effortSelect)[0]!;
    assert.deepEqual([effortFirst.value, effortFirst.text, effortFirst.selected], ["default", "Its default", true]);
    assert.ok(!out.text(root).includes("pi's default"), "the kit's own ref words are replaced by the plain data");

    // With a model saved: the effort select is on, shows the model's thinking levels and the saved effort.
    chat.pick({ model: "claude-code-cli/claude-sonnet-5-5", thinking: "high" });
    const on = domOf(() => modelRow.ModelRow({ field: chat, copy: { picker: "ref", words: REF_WORDS } }));
    const onEffort = selectOf(on, effortSel);
    assert.equal(on.disabled(onEffort), false);
    assert.equal(on.options(onEffort).find((o) => o.value === "high")!.selected, true);
    assert.ok(on.options(onEffort).some((o) => o.value === "max"), "the chosen model's own thinking levels");
    assert.equal(on.options(onEffort).some((o) => o.value === "minimal"), false, "not the whole ladder when the model takes fewer levels");

    // A model change left the effort unset (""): "Choose", selected and disabled, today's Profiles words.
    chat.pick({ model: "claude-code-cli/claude-sonnet-5-5", thinking: "" });
    const unset = domOf(() => modelRow.ModelRow({ field: chat, copy: { picker: "ref", words: REF_WORDS } }));
    const unsetEffort = selectOf(unset, effortSel);
    const unsetFirst = unset.options(unsetEffort)[0]!;
    assert.deepEqual([unsetFirst.value, unsetFirst.text, unsetFirst.selected, unsetFirst.disabled], ["", "Choose", true, true]);
    assert.equal(unset.options(unsetEffort).find((o) => o.value === "default")!.selected, false);

    // Out-of-list saved value kept: shown, selected and labelled like today's Profiles (refLabel).
    chat.pick({ model: "fireworks/accounts/fireworks/routers/glm-5p3-flash-us", thinking: null });
    const kept = domOf(() => modelRow.ModelRow({ field: chat, copy: { picker: "ref", words: REF_WORDS } }));
    const keptOpt = kept.options(modelSelectOf(kept)).find((o) => o.value === "fireworks/accounts/fireworks/routers/glm-5p3-flash-us")!;
    assert.deepEqual([keptOpt.selected, keptOpt.text], [true, "GLM 5.3 Flash (US) · Fireworks"]);

    // The model change's effort rule (today's SubagentProfilesSettings.tsx:346-350): a level the new model takes is
    // kept; one it doesn't take goes to ""; an unknown model's levels keep it; clearing the model clears the effort.
    assert.equal(modelRow.nextChatEffort("claude-code-cli/claude-sonnet-5-5", "high", ["low", "high"]), "high");
    assert.equal(modelRow.nextChatEffort("zai/glm-4.6", "high", ["off"]), "");
    assert.equal(modelRow.nextChatEffort("gone/model-x", "high", undefined), "high");
    assert.equal(modelRow.nextChatEffort("", "high", undefined), null);
    assert.equal(modelRow.nextChatEffort("claude-code-cli/claude-sonnet-5-5", null, ["low", "high"]), null);
    assert.equal(modelRow.nextChatEffort("claude-code-cli/claude-sonnet-5-5", "", ["low", "high"]), "");

    // The pick goes into the composite's draft; an unknown model's effort offers pi's whole thinking ladder.
    chat.pick({ model: "gone/model-x", thinking: "high" });
    assert.deepEqual(chat.value(), { model: "gone/model-x", thinking: "high" });
    assert.deepEqual(state.doc.chat, { model: null, thinking: null }, "nothing written before the save");
    const unknown = domOf(() => modelRow.ModelRow({ field: chat, copy: { picker: "ref", words: REF_WORDS } }));
    const unknownEffort = unknown.options(selectOf(unknown, effortSel));
    assert.ok(unknownEffort.some((o) => o.value === "minimal"), "an unknown model keeps pi's whole thinking ladder");
    assert.equal(unknownEffort.find((o) => o.value === "high")!.selected, true);
    assert.deepEqual(await form.save(), { status: "saved", notes: [] });
    assert.deepEqual(state.doc.chat, { model: "gone/model-x", thinking: "high" }, "the save wrote the composite with the part's pick");
    chat.pick({ model: null, thinking: null });
    assert.deepEqual(chat.value(), { model: null, thinking: null }, "back to keeping the chat's own model, effort its default");
  });
});

// ---- editor host (src/components/form/editor.tsx) --------------------------------------------------------------
type Ids = "alignment.eagerness" | "alignment.review";
const values = (): FormRead<Ids> => ({ values: { "alignment.eagerness": "eager", "alignment.review": false } });
const spec: FormSpec<Ids> = {
  screen: "alignment",
  label: "Probe",
  save: "staged",
  settings: ["alignment.eagerness", "alignment.review"],
  read: async () => values(),
  write: async (_t, next) => ({ ok: true, read: { values: next } }),
};
const noTransport = async () => {
  throw new Error("no transport");
};
const eagernessCopy = {
  choices: {
    eager: { label: "Eager", hint: "Opens a card." },
    careful: { label: "Careful", hint: "Only when you ask." },
  },
};

describe("editor host", () => {
  test("builds EditorProps from the form and the item: one live binding per setting, the page's copy, and draws the named editor", async () => {
    const form = createForm(spec, noTransport, plainCells);
    await form.load();
    let seen: EditorProps<Ids> | undefined;
    const d = domOf(() =>
      host.Editor({
        item: {
          editor: "probe",
          settings: ["alignment.eagerness", "alignment.review"] as const,
          copy: { intro: "Bespoke words for this editor." },
        },
        forms: [form],
        editors: {
          probe: (p: EditorProps<Ids>) => {
            seen = p;
            return formRows.SwitchRow({ field: p.fields["alignment.review"], copy: { hint: p.copy?.intro } });
          },
        },
      }),
    );
    assert.ok(seen, "the named editor was drawn");
    assert.deepEqual(Object.keys(seen!.fields).sort(), ["alignment.eagerness", "alignment.review"]);
    assert.equal(seen!.fields["alignment.review"], form.field("alignment.review"), "the binding is the form's own");
    assert.equal(seen!.fields["alignment.eagerness"], form.field("alignment.eagerness"));
    assert.deepEqual(seen!.copy, { intro: "Bespoke words for this editor." });
    assert.ok(d.byMark("alignment.review").length === 1);
    assert.ok(d.text(d.root).includes("Adversarial review") || d.text(d.root).includes("Draw when it helps"));
    assert.ok(d.text(d.root).includes("Bespoke words for this editor."));
    assert.ok(!d.text(d.root).includes("Changed"));
  });

  test("an editor changes a value only through its fields: a pick reaches the form and the next draw shows it", async () => {
    const form = createForm(spec, noTransport, plainCells);
    await form.load();
    const draw = (p: EditorProps<Ids>) =>
      formRows.ChoiceRow({
        field: p.fields["alignment.eagerness"],
        copy: { ...eagernessCopy, hint: p.copy?.note },
      });
    const item = { editor: "probe", settings: ["alignment.eagerness"] as const, copy: { note: "Pick one." } };
    let seen!: EditorProps<Ids>;
    const editors = {
      probe: (p: EditorProps<Ids>) => {
        seen = p;
        return draw(p);
      },
    };
    const before = domOf(() => host.Editor({ item, forms: [form], editors }));
    assert.equal(before.checked(before.one("input", before.mark("alignment.eagerness#eager", "label"))), true);
    assert.ok(!before.text(before.mark("alignment.eagerness", "fieldset")).includes("Changed"));
    seen.fields["alignment.eagerness"].pick("careful");
    assert.equal(form.field("alignment.eagerness").value(), "careful");
    assert.equal(form.dirty(), true);
    const after = domOf(() => host.Editor({ item, forms: [form], editors }));
    assert.equal(after.checked(after.one("input", after.mark("alignment.eagerness#careful", "label"))), true);
    assert.ok(after.text(after.mark("alignment.eagerness", "fieldset")).includes("Changed"));
  });

  test("the host hands the editor the form's own part, so a composite's parts bind through it (item 56b)", async () => {
    type Gateway = Record<string, unknown> | null;
    const gwSpec: FormSpec<"public-links.gateway"> = {
      screen: "public-links",
      label: "Public links",
      save: "staged",
      settings: ["public-links.gateway"],
      read: async () => ({ values: { "public-links.gateway": { publicUrl: "https://share.example.com", port: 4802 } } }),
      write: async (_t, next) => ({ ok: true, read: { values: next } }),
    };
    const form = createForm(gwSpec, noTransport, plainCells, { outside: () => "self" });
    await form.load();
    const part: PartSpec<Gateway, number> = { key: "port", label: "Local port", kind: "number" };
    let seen!: EditorProps<"public-links.gateway">;
    const d = domOf(() =>
      host.Editor({
        item: { editor: "probe", settings: ["public-links.gateway"] as const },
        forms: [form],
        editors: {
          probe: (p: EditorProps<"public-links.gateway">) => {
            seen = p;
            return formRows.NumberRow({ field: p.part("public-links.gateway", part), copy: { hint: "The port it listens on." } });
          },
        },
      }),
    );
    assert.equal(seen.part("public-links.gateway", part), form.part("public-links.gateway", part), "the editor's part is the form's own binding");
    assert.equal(seen.part("public-links.gateway", part).decl.id, "public-links.gateway#port");
    assert.equal(d.byMark("public-links.gateway#port").length, 1);
    assert.ok(d.text(d.mark("public-links.gateway#port")).includes("The port it listens on."));
  });

  test("only the item's settings become fields; an editor key the screen doesn't supply throws", async () => {
    const form = createForm(spec, noTransport, plainCells);
    await form.load();
    let seen: EditorProps<Ids> | undefined;
    html(() =>
      host.Editor({
        item: { editor: "probe", settings: ["alignment.review"] as const },
        forms: [form],
        editors: {
          probe: (p: EditorProps<Ids>) => {
            seen = p;
            return formRows.SwitchRow({ field: p.fields["alignment.review"] });
          },
        },
      }),
    );
    assert.deepEqual(Object.keys(seen!.fields), ["alignment.review"]);
    assert.equal(seen!.copy, undefined);
    assert.throws(
      () =>
        host.Editor({
          item: { editor: "missing", settings: ["alignment.review"] as const },
          forms: [form],
          editors: {},
        }),
      /no editor "missing" on this screen/,
    );
  });

  test("item 104: ButtonRow renders inside a G3 editor over editor.actions, so a screen's editor buttons are kit rows (no raw <button>)", async () => {
    const fixture = await importSsr(new URL("./settings-kit/editor-button.test.helper.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
    const form = createForm(spec, noTransport, plainCells);
    await form.load();
    const action = createAction(SETTINGS["alignment.reset"], async () => ({ status: "saved", notes: [] as string[] }), noTransport, plainCells);
    const editors = {
      "button-editor": (p: EditorProps<Ids>) => fixture.EditorWithButton({ id: "alignment.eagerness", action, field: p.fields["alignment.review"] }),
    };
    const item = { editor: "button-editor", settings: ["alignment.eagerness", "alignment.review"] as const };
    const out = html(() => host.Editor({ item, forms: [form], editors }));
    const d = domOf(out);
    const root = d.mark("alignment.eagerness", "fieldset");
    const reset = d.byMark("alignment.reset", undefined, root);
    assert.equal(reset.length, 1, "ButtonRow's own kit row, inside the editor's root");
    assert.equal(d.attr(reset[0]!, "data-row"), "alignment.reset");
    const button = d.one("button", reset[0]!);
    assert.equal(d.attr(button, "type"), "button");
    assert.equal(d.text(button), "Reset Alignment to Defaults");
    assert.equal(d.byTag("button").length, 1, "the editor draws no other button");
    assert.equal(d.byMark("alignment.eagerness").length, 1, "the root is the editor's own mark");
    // R1's declared-drawn check: the action is drawn inside the editor's root; it passes when declared, and an
    // undeclared action inside an editor is red (so the editor lists it in editor.actions).
    const { declaredDrawnProblems } = await import("./settings-kit/r1.test.helper");
    assert.deepEqual(declaredDrawnProblems("alignment", [{ editor: "button-editor", settings: ["alignment.eagerness", "alignment.review"], actions: ["alignment.reset"] }], [out]), []);
    assert.deepEqual(declaredDrawnProblems("alignment", [{ editor: "button-editor", settings: ["alignment.eagerness", "alignment.review"] }], [out]), ["editor button-editor: draws action alignment.reset, which it doesn't declare (actions)"]);
  });

  test("item 98: an editor's settings may span several forms: each field is its form's, part(id) calls that form, and each form saves, fails and reverts on its own (the footer counts both)", async () => {
    type Ids2 = "public-links.gateway" | "public-links.log-visitors";
    const writeModes = { a: "fail" as "fail" | "ok", b: "ok" as "fail" | "ok" };
    const writes: Record<string, unknown>[] = [];
    const makeTransport = (which: "a" | "b"): Transport => async (_path, init) => {
      if (!init?.method) return Response.json({});
      if (writeModes[which] === "fail") return Response.json({ error: "Gateway couldn't be saved." }, { status: 400 });
      writes.push(JSON.parse(String(init.body)) as Record<string, unknown>);
      return Response.json({});
    };
    const specA: FormSpec<"public-links.gateway"> = {
      screen: "public-links",
      label: "Gateway",
      save: "staged",
      settings: ["public-links.gateway"],
      read: async () => ({ values: { "public-links.gateway": { publicUrl: "https://share.example.com", port: 4802 } } }),
      write: async (t, next) => {
        const r = await t("/api/gateway", { method: "PUT", body: JSON.stringify(next) });
        return r.ok ? { ok: true, read: { values: next } } : { ok: false, outcome: "refused", message: "Gateway couldn't be saved.", partial: false };
      },
    };
    const specB: FormSpec<"public-links.log-visitors"> = {
      screen: "public-links",
      label: "Visitor logging",
      save: "staged",
      settings: ["public-links.log-visitors"],
      read: async () => ({ values: { "public-links.log-visitors": false } }),
      write: async (t, next) => {
        const r = await t("/api/log", { method: "PUT", body: JSON.stringify(next) });
        return r.ok ? { ok: true, read: { values: next } } : { ok: false, outcome: "refused", message: "Couldn't save.", partial: false };
      },
    };
    const formA = createForm(specA, makeTransport("a"), plainCells, { outside: () => "self" });
    const formB = createForm(specB, makeTransport("b"), plainCells);
    await Promise.all([formA.load(), formB.load()]);
    const part: PartSpec<Record<string, unknown> | null, number> = { key: "port", label: "Local port", kind: "number" };
    let seen!: EditorProps<Ids2>;
    const d = domOf(() =>
      host.Editor({
        item: { editor: "probe", settings: ["public-links.gateway", "public-links.log-visitors"] as const },
        forms: [formA, formB],
        editors: {
          probe: (p: EditorProps<Ids2>) => {
            seen = p;
            return formRows.SwitchRow({ field: p.fields["public-links.log-visitors"] });
          },
        },
      }),
    );
    assert.equal(d.byMark("public-links.log-visitors").length, 1);
    assert.equal(seen.fields["public-links.gateway"], formA.field("public-links.gateway"), "each field is the form holding it");
    assert.equal(seen.fields["public-links.gateway"].form, formA);
    assert.equal(seen.fields["public-links.log-visitors"], formB.field("public-links.log-visitors"));
    assert.equal(seen.fields["public-links.log-visitors"].form, formB);
    assert.equal(seen.part("public-links.gateway", part), formA.part("public-links.gateway", part), "part(id, spec) calls the form holding the setting");
    // Both forms dirty: the footer counts both.
    seen.part("public-links.gateway", part).input("4900");
    seen.fields["public-links.log-visitors"].pick(true);
    const leaveA = joinFooter(formA);
    const leaveB = joinFooter(formB);
    try {
      assert.deepEqual(dirtyForms().map((f) => f.label).sort(), ["Gateway", "Visitor logging"], "the footer counts both forms");
      // One form's save fails, the other's lands: the landed one is saved, the failed one keeps its draft and says why.
      const [a, b] = await Promise.all([formA.save(), formB.save()]);
      assert.equal(a.status, "refused");
      assert.equal(b.status, "saved");
      assert.equal(formA.error()?.message, "Gateway couldn't be saved.");
      assert.equal(formB.error(), null);
      assert.deepEqual(seen.fields["public-links.gateway"].value(), { publicUrl: "https://share.example.com", port: 4900 }, "the failed form keeps its draft");
      assert.equal(formA.dirty(), true, "the failed form still waits");
      assert.equal(formB.dirty(), false, "the landed form is clean");
      assert.deepEqual(writes, [{ "public-links.log-visitors": true }], "only the landed form wrote");
      // The failed form reverts on its own, leaving the landed one as it is.
      formA.discard();
      assert.deepEqual(formA.field("public-links.gateway").value(), { publicUrl: "https://share.example.com", port: 4802 });
      assert.equal(formA.dirty(), false);
      assert.equal(formB.field("public-links.log-visitors").value(), true, "the other form keeps what landed");
    } finally {
      leaveA();
      leaveB();
    }
  });
});

test("item 107 (change 13): the Editor host wraps its drawing in a marker, passes the page's offer read, and draws its copy.unchecked banner (Check Again calls offer.retry once; a working read clears it)", async () => {
  const form = createForm(spec, noTransport, plainCells);
  await form.load();
  const unchecked = { title: "Couldn't check which models are offered.", body: "Your saved choices stay, marked not verified.", retry: "Check Again" };
  let seen!: EditorProps<Ids>;
  let retries = 0;
  let fails = true;
  const offer = { failed: () => fails, retry: () => void retries++ };
  const editors = {
    probe: (p: EditorProps<Ids>) => {
      seen = p;
      return formRows.SwitchRow({ field: p.fields["alignment.review"] });
    },
  };
  const item = { editor: "probe", settings: ["alignment.eagerness", "alignment.review"] as const, copy: { unchecked } };
  const draw = () => domOf(() => host.Editor({ item, forms: [form], editors, offer }));
  const out = draw();
  const marker = out.byAttr("data-editor", "probe");
  assert.equal(marker.length, 1);
  assert.equal(marker[0]!.tag, "div");
  const banner = out.mark("alignment.eagerness#options-unchecked");
  assert.ok(out.role("status").some((s) => s === banner || out.text(s) === out.text(banner)), "the banner is a status region");
  assert.ok(out.text(banner).includes("Couldn't check which models are offered."), "the banner's title from copy.unchecked");
  assert.ok(out.text(banner).includes("Your saved choices stay, marked not verified."), "the banner's body from copy.unchecked");
  assert.equal(out.text(out.one("button", banner)), "Check Again");
  assert.equal(seen.offer, offer, "the editor gets the page's offer read");
  // The banner is the editor's declared words, not literals in the host.
  const other = domOf(() =>
    host.Editor({ item: { ...item, copy: { unchecked: { ...unchecked, retry: "Check Once More" } } }, forms: [form], editors, offer }),
  );
  assert.equal(other.text(other.one("button", other.mark("alignment.eagerness#options-unchecked"))), "Check Once More");
  // Check Again calls the offer read's retry once per press; a failed re-read keeps the banner and a successful one clears it.
  checkAgain(offer.retry);
  assert.equal(retries, 1, "Check Again calls the offer read's retry exactly once");
  assert.equal(draw().byMark("alignment.eagerness#options-unchecked").length, 1, "a failed re-read keeps the editor's banner");
  fails = false;
  assert.equal(draw().byMark("alignment.eagerness#options-unchecked").length, 0, "a successful re-read clears the editor's banner");
  // No unchecked copy: no banner, even while the offer read failed.
  fails = true;
  const noCopy = domOf(() => host.Editor({ item: { editor: "probe", settings: ["alignment.eagerness", "alignment.review"] as const }, forms: [form], editors, offer }));
  assert.equal(noCopy.byMark("alignment.eagerness#options-unchecked").length, 0);
});

// ---- composite choice (item 47) ---------------------------------------------------------------------------------
const allNodes = (n: any): any[] => [n, ...(n.children ?? []).flatMap(allNodes)];

describe("composite choice (item 47)", () => {
  const route = () => bindForTest("public-links.route", { stored: "quick" });
  let opened = 0;
  const options = () => [
    { key: "quick", label: "Cloudflare Free", hint: "A tunnel you run.", badge: "Quick", is: (v: unknown) => v === "quick", value: "quick" },
    { key: "account", label: "Cloudflare Account", chip: () => "Ready", is: (v: unknown) => v === "account", value: "account" },
    { key: "through", label: "Through another computer", is: (v: unknown) => v === "through", opensSetup: () => void opened++ },
  ];

  test("a press on a card that only opens its setup leaves the chosen card marked; one that picks inside its setup is marked itself", async () => {
    const field = await route();
    const cards = [...options(), { key: "needs-setup", label: "Your Domain", is: (v: unknown) => v === "account", opensSetup: () => field.pick("account" as never) }];
    const radios = cc.compositeRadios(field);
    const inputs = cards.map((option) => {
      const el = { checked: option.is(field.value()) };
      radios.ref(() => option)(el);
      return el;
    });
    // The browser marks the pressed radio and unmarks the rest before the change event.
    const press = (i: number, ignore = false) => {
      inputs.forEach((el, n) => (el.checked = n === i));
      radios.press(inputs[i], cards[i], ignore);
      return inputs.map((el) => el.checked);
    };
    const before = opened;
    assert.deepEqual(press(2), [true, false, false, false], "the setup opened, and Cloudflare Free is still the one marked");
    assert.equal(opened, before + 1);
    assert.equal(field.value(), "quick", "nothing was picked");
    assert.deepEqual(press(3), [false, true, false, true], "its setup picked: every card says the new value");
  });

  test("string render: the root is the composite's editor root, each option a card <id>#<key>, its radio named by its title and described by its hint", async () => {
    const field = await route();
    const d = domOf(() => cc.CompositeChoice({ field, options: options() }));
    const root = d.mark("public-links.route", "fieldset");
    assert.equal(d.text(d.legend(root)!), "Where links open", "the declaration's label is the default legend");
    assert.equal(d.byTag("label").length, 3, "one card per option");
    for (const key of ["quick", "account", "through"]) assert.equal(d.byMark(`public-links.route#${key}`, "label").length, 1, `the ${key} card is marked <id>#${key}`);
    const quick = d.mark("public-links.route#quick", "label");
    const quickInput = d.one("input", quick);
    assert.equal(d.attr(quickInput, "type"), "radio");
    assert.equal(d.attr(quickInput, "name"), "setting-public-links.route-choice");
    assert.equal(d.attr(quickInput, "value"), "quick");
    assert.equal(d.checked(quickInput), true);
    assert.equal(d.attr(quickInput, "aria-labelledby"), "setting-public-links.route-option-0-title");
    assert.equal(d.text(d.byId("setting-public-links.route-option-0-title")!), "Cloudflare Free");
    assert.equal(d.attr(quickInput, "aria-describedby"), "setting-public-links.route-option-0-desc");
    assert.equal(d.text(d.byId("setting-public-links.route-option-0-desc")!), "A tunnel you run.");
    assert.ok(d.text(quick).includes("Quick"), "the badge shows beside the title");
    const account = d.mark("public-links.route#account", "label");
    const accountInput = d.one("input", account);
    assert.ok(d.text(account).includes("Ready"), "the state chip shows");
    assert.equal(d.checked(accountInput), false, "only the option whose is() says so is checked");
    assert.equal(d.describedBy(accountInput).includes("setting-public-links.route-option-1-desc"), false, "no hint, no description");
    assert.equal(d.checked(d.one("input", d.mark("public-links.route#through", "label"))), false);
    const custom = domOf(() => cc.CompositeChoice({ field, options: options(), legend: "Where links open now" }));
    assert.equal(custom.text(custom.legend(custom.mark("public-links.route", "fieldset"))!), "Where links open now");
  });

  test("reading, problem and changed: busy and off while reading, the problem under <id>#problems, the Changed word describing the root", async () => {
    const reading = await bindForTest("public-links.route", { stored: "quick", loaded: false });
    const readD = domOf(() => cc.CompositeChoice({ field: reading, options: options() }));
    const readRoot = readD.mark("public-links.route", "fieldset");
    assert.equal(readD.aria(readRoot, "busy"), "true");
    assert.ok(readD.describedBy(readRoot).includes("settings-public-links-not-read"));
    const readRadios = readD.byAttr("type", "radio");
    assert.equal(readRadios.length, 3);
    assert.ok(readRadios.every((r) => readD.disabled(r)), "the radios are off while the form reads");
    const bad = await bindForTest("public-links.route", { stored: "quick" }, { problem: () => "Pick a route." });
    const badD = domOf(() => cc.CompositeChoice({ field: bad, options: options() }));
    const problems = badD.byMark("public-links.route#problems");
    assert.equal(problems.length, 1);
    assert.equal(badD.attr(problems[0]!, "id"), "setting-public-links.route-error");
    assert.equal(badD.text(problems[0]!), "Pick a route.");
    const badRadios = badD.byAttr("type", "radio");
    assert.ok(badRadios.every((r) => badD.aria(r, "invalid") === "true"));
    assert.ok(badRadios.every((r) => badD.describedBy(r).includes("setting-public-links.route-error")), "each radio's description names the problem line");
    const changed = await bindForTest("public-links.route", { stored: "quick", picked: "account" });
    const changedD = domOf(() => cc.CompositeChoice({ field: changed, options: options() }));
    const changedRoot = changedD.mark("public-links.route", "fieldset");
    assert.equal(changedD.text(changedD.legend(changedRoot)!), "Where links open");
    assert.ok(changedD.text(changedRoot).includes("Changed"));
    assert.ok(changedD.describedBy(changedRoot).includes("setting-public-links.route-changed"));
    assert.equal(changedD.checked(changedD.one("input", changedD.mark("public-links.route#account", "label"))), true);
  });

  test("(a) labelledBy names the fieldset by the section's heading: no legend, legend ignored, and a dirty row still says Changed", async () => {
    const field = await route();
    const out = domOf(() => cc.CompositeChoice({ field, options: options(), labelledBy: "settings-public-links-route-title", legend: "Where links open" }));
    const root = out.mark("public-links.route", "fieldset");
    assert.equal(out.aria(root, "labelledby"), "settings-public-links-route-title");
    assert.equal(out.byTag("legend").length, 0);
    assert.ok(!out.text(out.root).includes("Where links open"), "the legend prop is ignored when labelledBy names the heading");
    assert.ok(!out.text(out.root).includes("Changed"), "a clean row says no Changed");
    const changed = await bindForTest("public-links.route", { stored: "quick", picked: "account" });
    const changedD = domOf(() => cc.CompositeChoice({ field: changed, options: options(), labelledBy: "settings-public-links-route-title" }));
    const changedRoot = changedD.mark("public-links.route", "fieldset");
    assert.equal(changedD.aria(changedRoot, "labelledby"), "settings-public-links-route-title");
    assert.equal(changedD.byTag("legend").length, 0);
    assert.equal(changedD.text(changedD.byId("setting-public-links.route-changed")!), "Changed", "the visually-hidden Changed word is drawn");
    assert.ok(changedD.describedBy(changedRoot).includes("setting-public-links.route-changed"), "the root is described by its visually-hidden Changed word");
    assert.ok(changedD.text(changedRoot).includes("Changed"));
  });

  test("(b) an option's note draws under its hint, is described with the hint, and options without a note are unchanged", async () => {
    const field = await route();
    const withNotes = () => [
      { key: "quick", label: "Free", hint: "A tunnel you run.", note: "Changes when this computer restarts.", is: (v: unknown) => v === "quick", value: "quick" },
      { key: "account", label: "Account", note: "Needs a domain.", is: (v: unknown) => v === "account", value: "account" },
      { key: "through", label: "Through another computer", is: (v: unknown) => v === "through", value: "through" },
    ];
    const out = domOf(() => cc.CompositeChoice({ field, options: withNotes() }));
    const quick = out.mark("public-links.route#quick", "label");
    const quickInput = out.one("input", quick);
    assert.deepEqual(out.describedBy(quickInput), ["setting-public-links.route-option-0-desc", "setting-public-links.route-option-0-note"]);
    const quickOutline = out.outline(quick);
    assert.ok(quickOutline.indexOf("setting-public-links.route-option-0-desc") < quickOutline.indexOf("setting-public-links.route-option-0-note"), "the note is drawn under the hint");
    assert.equal(out.text(out.byId("setting-public-links.route-option-0-note")!), "Changes when this computer restarts.");
    const account = out.mark("public-links.route#account", "label");
    const accountInput = out.one("input", account);
    assert.deepEqual(out.describedBy(accountInput), ["setting-public-links.route-option-1-note"]);
    assert.equal(out.text(out.byId("setting-public-links.route-option-1-note")!), "Needs a domain.");
    assert.equal(out.byId("setting-public-links.route-option-1-desc"), undefined);
    const bare = out.mark("public-links.route#through", "label");
    assert.deepEqual(out.describedBy(out.one("input", bare)), []);
    assert.equal(out.byId("setting-public-links.route-option-2-note"), undefined);
  });

  test("(c) options sharing a group draw under one titled role=group in order; ungrouped options stay flat cards in .choices", async () => {
    const field = await route();
    const grouped = () => [
      { key: "free", label: "Free", group: "Cloudflare", is: (v: unknown) => v === "free", value: "free" },
      { key: "account", label: "Account", group: "Cloudflare", is: (v: unknown) => v === "account", value: "account" },
      { key: "off", label: "Off", is: (v: unknown) => v === "off", value: "off" },
      { key: "funnel", label: "Funnel", group: "Tailscale", is: (v: unknown) => v === "funnel", value: "funnel" },
      { key: "through-gateway", label: "Through vps", group: "Tailscale", is: (v: unknown) => v === "via", value: "via" },
      { key: "web-server", label: "Your own web server", group: "Your own web server", is: (v: unknown) => v === "self", value: "self" },
    ];
    const out = domOf(() => cc.CompositeChoice({ field, options: grouped() }));
    const groups = out.role("group");
    assert.equal(groups.length, 3, "one group per contiguous run with a title");
    const titles = groups.map((g) => {
      const id = out.aria(g, "labelledby");
      assert.ok(id, "the group's aria-labelledby names its own title");
      const titleNode = out.byId(id!);
      assert.ok(titleNode, `aria-labelledby ${id} resolves`);
      return out.text(titleNode!);
    });
    assert.deepEqual(titles, ["Cloudflare", "Tailscale", "Your own web server"]);
    const cardsIn = (g: any) => out.byTag("label", g).map((l) => out.attr(l, "data-item"));
    assert.deepEqual(cardsIn(groups[0]!), ["public-links.route#free", "public-links.route#account"], "the Cloudflare group holds its two cards in order");
    assert.deepEqual(cardsIn(groups[1]!), ["public-links.route#funnel", "public-links.route#through-gateway"]);
    assert.deepEqual(cardsIn(groups[2]!), ["public-links.route#web-server"]);
    const outline = out.outline(out.root);
    const offAt = outline.indexOf('data-item="public-links.route#off"');
    const firstGroupAt = outline.indexOf('role="group"');
    const lastGroupAt = outline.lastIndexOf('role="group"');
    assert.ok(firstGroupAt >= 0 && firstGroupAt < offAt && offAt < lastGroupAt, "the ungrouped Off card stays between its neighbours in option order");
    assert.ok(!groups.some((g) => out.byMark("public-links.route#off", undefined, g).length > 0), "the ungrouped card is no group's child");
    assert.equal(out.byTag("label").length, 6, "every option draws one card");
  });

  test("(d) one DOM id per option instance, separate from the parity key: options sharing a key keep distinct ids and one mark", async () => {
    const field = await route();
    const dupes = () => [
      { key: "through-gateway", label: "Through vps", hint: "Links go to vps.", note: "vps must be on.", is: (v: unknown) => v === "via", value: "via" },
      { key: "through-gateway", label: "Through laptop", hint: "Links go to laptop.", is: (v: unknown) => v === "laptop", value: "laptop" },
    ];
    const out = domOf(() => cc.CompositeChoice({ field, options: dupes() }));
    const ids = allNodes(out.root).map((n) => n.attrs?.id).filter((id): id is string => typeof id === "string" && id.length > 0);
    assert.ok(ids.length > 0);
    assert.equal(new Set(ids).size, ids.length, `every id is unique: ${ids.join(", ")}`);
    const cards = out.byMark("public-links.route#through-gateway", "label");
    assert.equal(cards.length, 2, "both options keep the parity mark for their shared key");
    const first = out.one("input", cards[0]!);
    assert.equal(out.attr(first, "aria-labelledby"), "setting-public-links.route-option-0-title");
    assert.deepEqual(out.describedBy(first), ["setting-public-links.route-option-0-desc", "setting-public-links.route-option-0-note"]);
    const second = out.one("input", cards[1]!);
    assert.equal(out.attr(second, "aria-labelledby"), "setting-public-links.route-option-1-title");
    assert.deepEqual(out.describedBy(second), ["setting-public-links.route-option-1-desc"]);
  });

  test("exactly one of value and opensSetup: an option with neither or both throws", async () => {
    const field = await route();
    const withNone = () => cc.CompositeChoice({ field, options: [{ key: "x", label: "X", is: () => false }] });
    const withBoth = () => cc.CompositeChoice({ field, options: [{ key: "x", label: "X", is: () => false, value: "x", opensSetup: () => {} }] });
    assert.throws(() => html(withNone), /public-links\.route#x must give exactly one of value and opensSetup/);
    assert.throws(() => html(withBoth), /public-links\.route#x must give exactly one of value and opensSetup/);
  });

  test("an opensSetup option opens its setup and never picks (the field stays clean); a value option picks through the field", async () => {
    const field = await route();
    opened = 0;
    cc.chooseComposite(field, options()[2]!);
    assert.equal(opened, 1, "the setup opened");
    assert.equal(field.value(), "quick", "nothing was picked");
    assert.equal(field.dirty(), false, "the form stays clean");
    cc.chooseComposite(field, options()[1]!);
    assert.equal(field.value(), "account", "the value option picked its value");
    assert.equal(field.dirty(), true, "the form is now changed");
  });
});

// ---- choice-from (item 67): the choicesFrom drawer over a page view's DynamicChoice[] --------------------------
const OFFERS: readonly DynamicChoice[] = [
  { value: "pm", label: "Project manager", hint: "Plans as a project manager." },
  { value: "simplified", label: "Simplified" },
];
const views = (list: readonly DynamicChoice[]) => ({ offers: () => list });
/** A staged form over alignment.style whose live choices come from the provider (pm, simplified). */
function styleForm(stored: unknown = "pm", live: readonly string[] = ["pm", "simplified"]) {
  const s = { values: { "alignment.style": stored } as Record<string, unknown>, puts: [] as unknown[] };
  const t: Transport = async () => Response.json({});
  const read = async (): Promise<FormRead<any>> => ({ values: { ...s.values } });
  const spec: FormSpec<any> = {
    screen: "alignment",
    label: "Alignment",
    save: "staged",
    settings: ["alignment.style"],
    choicesFrom: ["alignment.style"],
    read,
    write: async (_t: Transport, next: Values<any>): Promise<WriteAnswer<any>> => {
      s.values = { ...(next as Record<string, unknown>) };
      s.puts.push(next);
      return { ok: true, read: { values: next } };
    },
  };
  const form = createForm(spec, t, plainCells, { choicesNow: (id) => (id === "alignment.style" ? live : undefined) });
  return { s, form };
}
const page = (forms: readonly unknown[], list: readonly DynamicChoice[] = OFFERS) => ({ forms, views: views(list) }) as never;

test("item 67: cards draw the view's DynamicChoice list: each choice marked <id>#<value>, labelled, with its hint as description; the stored one is checked", async () => {
  const { form } = styleForm("pm");
  await form.load();
  const field = form.field("alignment.style");
  const d = domOf(() => choiceFrom.ChoiceFromRow({ field, copy: { choicesFrom: "offers" }, page: page([form]) }));
  assert.equal(d.text(d.legend(d.mark("alignment.style", "fieldset"))!), "Writing style");
  const pm = d.mark("alignment.style#pm", "label");
  const pmInput = d.one("input", pm);
  assert.equal(d.attr(pmInput, "type"), "radio");
  assert.equal(d.attr(pmInput, "value"), "pm");
  assert.equal(d.checked(pmInput), true);
  assert.equal(d.text(d.byId("setting-alignment.style-pm-title")!), "Project manager");
  assert.equal(d.text(d.byId("setting-alignment.style-pm-desc")!), "Plans as a project manager.");
  const simplified = d.mark("alignment.style#simplified", "label");
  const simplifiedInput = d.one("input", simplified);
  assert.equal(d.attr(simplifiedInput, "value"), "simplified");
  assert.equal(d.checked(simplifiedInput), false, "the other choice isn't selected");
  assert.equal(d.byMark("alignment.style#outside").length, 0, "no outside option while the stored value is in the list");
});

test("item 67: a stored value outside the view's list adds one raw-text option <id>#outside, selected and kept; the list's choices still draw", async () => {
  const { form } = styleForm("legacy", ["pm", "simplified"]);
  await form.load();
  const field = form.field("alignment.style");
  const d = domOf(() => choiceFrom.ChoiceFromRow({ field, copy: { choicesFrom: "offers" }, page: page([form]) }));
  const outside = d.mark("alignment.style#outside", "label");
  const outsideInput = d.one("input", outside);
  assert.equal(d.attr(outsideInput, "value"), "legacy");
  assert.equal(d.checked(outsideInput), true);
  assert.equal(d.text(d.byId("setting-alignment.style-outside-title")!), "legacy", "the outside option is labelled by its own raw text");
  const pmInput = d.one("input", d.mark("alignment.style#pm", "label"));
  assert.equal(d.attr(pmInput, "value"), "pm");
  assert.equal(d.checked(pmInput), false, "the outside value is the selected one, not the list's pm");
  assert.equal(d.byMark("alignment.style#simplified", "label").length, 1, "the list's choices still draw");
});

test("item 67: a select row draws the view's choices as <option>s (marked, selected, chosen hint under the box); an empty list draws no options", async () => {
  const { form } = styleForm("pm");
  await form.load();
  const field = form.field("alignment.style");
  const copy = { choicesFrom: "offers", as: "select" } as const;
  const d = domOf(() => choiceFrom.ChoiceFromRow({ field, copy, page: page([form]) }));
  assert.equal(d.mark("alignment.style", "div").tag, "div");
  const options = d.options(d.one("select"));
  assert.deepEqual(
    options.map((o) => [o.value, o.mark, o.text, o.selected]),
    [["pm", "alignment.style#pm", "Project manager", true], ["simplified", "alignment.style#simplified", "Simplified", false]],
  );
  assert.ok(d.text(d.byId("setting-alignment.style-hint")!).includes("Plans as a project manager."), "the chosen option's hint is drawn under the box");
  // Outside stored value: one more option, raw text, selected.
  const outsideForm = styleForm("legacy").form;
  await outsideForm.load();
  const outsideD = domOf(() => choiceFrom.ChoiceFromRow({ field: outsideForm.field("alignment.style"), copy, page: page([outsideForm]) }));
  const outside = outsideD.options(outsideD.one("select")).find((o) => o.value === "legacy")!;
  assert.deepEqual([outside.mark, outside.text, outside.selected], ["alignment.style#outside", "legacy", true]);
  // An empty list with an unread row: only the blank an unread select shows, the row still drawn.
  const empty = styleForm("pm", []).form;
  const unloadedD = domOf(() => choiceFrom.ChoiceFromRow({ field: empty.field("alignment.style"), copy, page: page([empty], []) }));
  assert.ok(unloadedD.one("select"));
  assert.deepEqual(unloadedD.options(unloadedD.one("select")).map((o) => o.text), [""], "an empty list draws no options of its own");
  // Cards too: an empty list draws no card and the list's labels.
  const cardsD = domOf(() => choiceFrom.ChoiceFromRow({ field: empty.field("alignment.style"), copy: { choicesFrom: "offers" }, page: page([empty], []) }));
  assert.equal(cardsD.byTag("label").length, 0, "an empty list draws no cards");
  assert.equal(cardsD.text(cardsD.legend(cardsD.mark("alignment.style", "fieldset"))!), "Writing style", "the row still draws its legend");
});

test("item 67: a missing view throws naming the screen and view; a bound fact's name is refused naming it; a view not returning a list throws", async () => {
  const { form } = styleForm("pm");
  await form.load();
  const f = form.field("alignment.style");
  assert.throws(
    () => html(() => choiceFrom.ChoiceFromRow({ field: f, copy: { choicesFrom: "nope" }, page: { forms: [form], views: { offers: () => OFFERS } } })),
    /settings kit: alignment's page names the view nope for choicesFrom, which the screen doesn't draw/,
  );
  const fact = { decl: SETTINGS["general.version"], text: () => "x", loading: () => false, error: () => null };
  assert.throws(
    () => html(() => choiceFrom.ChoiceFromRow({ field: f, copy: { choicesFrom: "general.version" }, page: { forms: [form], views: {}, facts: { "general.version": fact } } })),
    /settings kit: alignment's choicesFrom general\.version is a fact, not a view returning DynamicChoice\[\]/,
  );
  assert.throws(
    () => html(() => choiceFrom.ChoiceFromRow({ field: f, copy: { choicesFrom: "offers" }, page: { forms: [form], views: { offers: () => "not a list" } } })),
    /settings kit: alignment's view offers for choicesFrom didn't return a list of choices/,
  );
});

function mountChoiceFixture() {
  const doc = createTestDom();
  const restore = installTestDom(doc);
  const compiler = createUniversalCompiler(process.cwd());
  const fixtureUrl = compiler.compile(new URL("./settings-kit/choice-from-fixture.test.helper.tsx", import.meta.url).pathname);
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

test("item 67: picking a card picks that live choice through the field binding; picking another releases an outside stored value", async () => {
  const fx = await mountChoiceFixture();
  const { root, fixture, shim, cleanup } = fx;
  try {
    const { form } = styleForm("legacy", ["pm", "simplified"]);
    await form.load();
    const field = form.field("alignment.style");
    const dispose = shim.render(() => fixture.DrawChoiceFrom({ field, copy: { choicesFrom: "offers" }, page: { forms: [form], views: views(OFFERS) } }), root);
    await new Promise((r) => setTimeout(r, 0));
    const radios = () => findAll(root, (n) => n.kind === "el" && n.tag === "input");
    const radio = (value: string) => radios().find((r) => r.props?.value === value)!;
    assert.ok(radio("legacy"), "the outside stored value draws a radio");
    assert.ok(radio("simplified"), "the live choice draws a radio");
    (radio("simplified") as unknown as { checked: boolean }).checked = true;
    fireBubble(radio("simplified"), ["onChange"], { type: "change" });
    assert.equal(field.value(), "simplified", "the picked card picks its live choice through the field binding");
    assert.ok(field.dirty(), "staged: the pick waits for Save");
    // The outside value was released by the pick; picking it again is the stored value, still allowed.
    field.pick("legacy" as never);
    assert.equal(field.value(), "legacy");
    dispose();
  } finally {
    cleanup();
  }
  // A select row picks its value through the field binding too.
  const fx2 = await mountChoiceFixture();
  try {
    const { form } = styleForm("pm");
    await form.load();
    const field = form.field("alignment.style");
    const dispose = fx2.shim.render(() => fx2.fixture.DrawChoiceFrom({ field, copy: { choicesFrom: "offers", as: "select" }, page: { forms: [form], views: views(OFFERS) } }), fx2.root);
    await new Promise((r) => setTimeout(r, 0));
    const select = findAll(fx2.root, (n) => n.kind === "el" && n.tag === "select")[0]!;
    select.value = "simplified";
    fireBubble(select, ["onChange"], { type: "change" });
    assert.equal(field.value(), "simplified", "the picked option picks its live choice through the field binding");
    dispose();
  } finally {
    fx2.cleanup();
  }
});

describe("item 119: a control off while its own write runs keeps keyboard focus (aria-disabled, no native disabled)", () => {
  test("item 94: two rows over parts of one composite: saving part A leaves part B drawing no result; a failure on B leaves A drawing none", async () => {
    const ID = "mcp-servers.servers" as const;
    let mode: "ok" | "fail" = "ok";
    const spec: FormSpec<typeof ID> = {
      screen: "mcp-servers",
      label: "Test",
      save: "immediate",
      settings: [ID],
      read: async () => ({ values: { [ID]: { a: false, b: false } } } as never),
      write: async (_t, next) => {
        if (mode === "fail") return { ok: false, outcome: "failed", message: "disk full", partial: false, status: 500 };
        return { ok: true, read: { values: next } as never };
      },
    };
    const form = createForm(spec, async () => new Response("{}"), plainCells);
    await form.load();
    const PART_A = { key: "a", label: "A", kind: "switch" as const, read: (w: unknown) => !!((w as { a?: boolean } | null)?.a), toValue: (w: unknown, v: boolean) => ({ ...((w as Record<string, unknown> | null) ?? {}), a: v }) };
    const PART_B = { key: "b", label: "B", kind: "switch" as const, read: (w: unknown) => !!((w as { b?: boolean } | null)?.b), toValue: (w: unknown, v: boolean) => ({ ...((w as Record<string, unknown> | null) ?? {}), b: v }) };
    const a = form.part(ID, PART_A as never);
    const b = form.part(ID, PART_B as never);
    a.pick(true);
    assert.equal((await form.save()).status, "saved");
    const aSaved = domOf(() => formRows.SwitchRow({ field: a as never }));
    const bAfterA = domOf(() => formRows.SwitchRow({ field: b as never }));
    assert.ok(aSaved.byMark("mcp-servers.servers#a#failed").length === 1 || aSaved.role("status").some((s) => aSaved.text(s) === "Saved."), "A drew its own saved result");
    assert.equal(bAfterA.byMark("mcp-servers.servers#b#failed").length, 0);
    assert.equal(bAfterA.role("status").some((s) => bAfterA.text(s) === "Saved."), false, "B draws nothing for A's save");
    mode = "fail";
    b.pick(true);
    assert.equal((await form.save()).status, "failed");
    const aAfterB = domOf(() => formRows.SwitchRow({ field: a as never }));
    const bFailed = domOf(() => formRows.SwitchRow({ field: b as never }));
    assert.equal(bFailed.byMark("mcp-servers.servers#b#failed").length, 1, "B draws its own failure");
    assert.equal(aAfterB.byMark("mcp-servers.servers#a#failed").length, 0);
    assert.equal(aAfterB.byMark("mcp-servers.servers#b#failed").length, 0, "A draws nothing for B's failed save");
  });
});
