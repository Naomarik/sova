// Run: pnpm test -- src/lib/settings-rows-model-offer.test.ts
// Item 61: a worker picker without Effort (`copy.effort: false`, Summaries' summary line SUM-010) and its background
// offer (`copy.offer: "background"`, SUM-032): the models a background job may run on (Antigravity excluded), marked
// " — turned off" by the global model policy only — never Delegate's subagent denial — in the screen's plain-data
// words (today's Summaries words: src/lib/summarizer-form.ts summarizerModelOptions).
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { DelegateOptions, SummarizerChoice, SummarizerSettings } from "../../shared/protocol";
import type { FormSpec, ModelWords, PartSpec, Transport } from "../../shared/settings-kit";
import { loadDelegateCatalog } from "../components/form/model-catalog";
import { cacheModelPolicy, EMPTY_POLICY } from "./model-policy";
import { plainCells } from "./settings-kit/cells";
import { createForm } from "./settings-kit/form";
import "./settings-kit/all-declarations.test.helper";

// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const { renderToString } = await import("solid-js/web");
const rows = await importSsr(new URL("../components/form/model-row.tsx", import.meta.url), (s: string) => import.meta.resolve(s));

const html = (f: () => unknown) =>
  renderToString(f as never)
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");

const BACKENDS = [
  { id: "claude-code" as const, label: "Claude Code", efforts: ["low", "medium", "high"] },
  { id: "pi" as const, label: "pi", efforts: ["off", "low", "high"] },
];
const OPTIONS: DelegateOptions = {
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
const seedCatalog = () => loadDelegateCatalog(async () => OPTIONS, async () => ({ backends: BACKENDS }));
await seedCatalog();

// Today's Summaries words (src/lib/summarizer-form.ts summarizerModelOptions + SlotRow).
const SUMMARIES_WORDS: ModelWords = {
  turnedOff: " — turned off",
  notVerified: " — not verified",
  notOffered: " — not offered",
  choose: "Choose a model",
  checking: "Checking…",
};

// The global model policy: zai off globally, Claude Opus off by ref; subagent switches name Sonnet and pi, which
// must NOT mark anything under a background offer (SUM-032).
const POLICY = {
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
  test("effort: false draws Backend + Model only, picks { backend, model } with no effort, and a backend change blanks the model", async () => {
    const { form, state, part } = await primaryForm({ backend: "claude-code", model: "" });
    const out = html(() => rows.ModelRow({ field: part, copy: { picker: "worker", effort: false, words: SUMMARIES_WORDS } }));
    assert.match(out, /<select[^>]*id="setting-summaries\.line-models#primary-backend"/);
    assert.match(out, /<select[^>]*id="setting-summaries\.line-models#primary-model"/);
    assert.doesNotMatch(out, /-effort"/, "no Effort select on a worker picker with effort: false");
    assert.match(out, /<option value(?:=""|\s)selected disabled>Choose a model<\/option>/);

    // The row's own rules: a model pick carries { backend, model } only; with effort (left out) the pick is the
    // worker choice (withModel keeps the effort the new model takes, blanks one it doesn't).
    const modelPick = rows.workerModelPick({ backend: "claude-code", model: "", effort: "high" }, "claude-code", "claude-sonnet-5-5", OPTIONS, true);
    assert.deepEqual(modelPick, { backend: "claude-code", model: "claude-sonnet-5-5" });
    assert.equal(Object.hasOwn(modelPick, "effort"), false, "no effort key when effort: false");
    assert.deepEqual(rows.workerModelPick({ backend: "claude-code", model: "", effort: "high" }, "claude-code", "claude-sonnet-5-5", OPTIONS, false), {
      backend: "claude-code",
      model: "claude-sonnet-5-5",
      effort: "high",
    });
    assert.deepEqual(rows.workerModelPick({ backend: "claude-code", model: "", effort: "high" }, "claude-code", "claude-haiku-5-5", OPTIONS, false), {
      backend: "claude-code",
      model: "claude-haiku-5-5",
      effort: "",
    });
    // A backend change with effort: false stages { backend, model: "" } (the model blanks and Save waits); with
    // effort it only browses locally, nothing staged (today's worker picker).
    assert.deepEqual(rows.workerBackendPick("pi", true), { backend: "pi", model: "" });
    assert.equal(rows.workerBackendPick("pi", false), null);
    part.pick(rows.workerBackendPick("pi", true) as never);
    assert.deepEqual(part.value(), { backend: "pi", model: "" });
    assert.equal(part.dirty(), true);
    const blank = html(() => rows.ModelRow({ field: part, copy: { picker: "worker", effort: false, words: SUMMARIES_WORDS } }));
    assert.match(blank, /<option value(?:=""|\s)selected disabled>Choose a model<\/option>/);

    part.pick(modelPick as never);
    assert.deepEqual(part.value(), { backend: "claude-code", model: "claude-sonnet-5-5" });
    const picked = html(() => rows.ModelRow({ field: part, copy: { picker: "worker", effort: false, words: SUMMARIES_WORDS } }));
    assert.match(picked, /<option value="claude-sonnet-5-5"[^>]*selected[^>]*>Sonnet 5\.5<\/option>/);
    assert.doesNotMatch(picked, /-effort"/);
    assert.deepEqual(state.writes, [], "nothing written before the save");
    assert.deepEqual(await form.save(), { status: "saved", notes: [] });
    assert.deepEqual(state.chain.primary, { backend: "claude-code", model: "claude-sonnet-5-5" });
  });

  test("offer: background marks by the global model policy only (\" — turned off\"), never Delegate's subagent marks, and drops models that take no background job", async () => {
    await seedCatalog();
    cacheModelPolicy(POLICY as never);
    const { part } = await primaryForm({ backend: "claude-code", model: "claude-sonnet-5-5" });
    const out = html(() =>
      rows.ModelRow({ field: part, copy: { picker: "worker", effort: false, offer: "background", words: SUMMARIES_WORDS } }),
    );
    assert.doesNotMatch(out, /-effort"/);
    // Global subagent switches do not mark anything here; the `denied` field Delegate carries is ignored.
    assert.match(out, /<option value="claude-sonnet-5-5"[^>]*selected[^>]*>Sonnet 5\.5<\/option>/);
    assert.match(out, /<option value="claude-haiku-5-5"[^>]*>Haiku 5\.5<\/option>/, "off only for subagents: not marked");
    // Globally off: a disabled model is marked " — turned off".
    assert.match(out, /<option value="claude-opus-5-5"[^>]*>Opus 5\.5 — turned off<\/option>/);
    assert.doesNotMatch(out, /off for subagents/, "never Delegate's subagent mark under a background offer");

    // The pi backend: a provider the global policy turned off is marked, the other models are not, and an
    // Antigravity model (no background job) isn't offered.
    const pi = await primaryForm({ backend: "pi", model: "ollama-cloud/deepseek-v4.1-flash" });
    const piOut = html(() =>
      rows.ModelRow({ field: pi.part, copy: { picker: "worker", effort: false, offer: "background", words: SUMMARIES_WORDS } }),
    );
    assert.match(piOut, /<option value="zai\/glm-5\.3"[^>]*>[^<]* — turned off<\/option>/);
    assert.match(piOut, /<option value="ollama-cloud\/deepseek-v4\.1-flash"[^>]*selected[^>]*>[^<]*<\/option>/, "pi's subagent switch does not mark it");
    assert.doesNotMatch(piOut, /antigravity-cli\/gemini-3/, "a background job may not run on Antigravity models");

    // The screen's own words are used for every mark: turned off, not offered (a stored model the list lost), not
    // verified (a backend that couldn't list its models) and the empty option while the list isn't loaded yet.
    const custom = html(() =>
      rows.ModelRow({
        field: pi.part,
        copy: {
          picker: "worker",
          effort: false,
          offer: "background",
          words: { turnedOff: " — off now", notVerified: " — unseen", notOffered: " — gone", choose: "Pick a model", checking: "Loading the list…" },
        },
      }),
    );
    assert.match(custom, /zai\/glm-5\.3">[^<]* — off now/);

    const gone = await primaryForm({ backend: "pi", model: "zai/gone" });
    const goneOut = html(() =>
      rows.ModelRow({ field: gone.part, copy: { picker: "worker", effort: false, offer: "background", words: SUMMARIES_WORDS } }),
    );
    assert.match(goneOut, /<option value="zai\/gone"[^>]*selected[^>]*>zai\/gone — not offered<\/option>/);
    const goneCustom = html(() =>
      rows.ModelRow({
        field: gone.part,
        copy: { picker: "worker", effort: false, offer: "background", words: { turnedOff: " — off now", notVerified: " — unseen", notOffered: " — gone", choose: "Pick a model", checking: "Loading the list…" } },
      }),
    );
    assert.match(goneCustom, /zai\/gone — gone/);

    // A backend that couldn't list its models: the stored pick reads not verified, never not offered.
    await loadDelegateCatalog(async () => ({ backends: [{ id: "pi", label: "pi", models: null }] }), async () => ({ backends: BACKENDS }));
    const unverified = html(() =>
      rows.ModelRow({ field: gone.part, copy: { picker: "worker", effort: false, offer: "background", words: SUMMARIES_WORDS } }),
    );
    assert.match(unverified, /<option value="zai\/gone"[^>]*selected[^>]*>zai\/gone — not verified<\/option>/);
    const unverifiedCustom = html(() =>
      rows.ModelRow({
        field: gone.part,
        copy: { picker: "worker", effort: false, offer: "background", words: { turnedOff: " — off now", notVerified: " — unseen", notOffered: " — gone", choose: "Pick a model", checking: "Loading the list…" } },
      }),
    );
    assert.match(unverifiedCustom, /zai\/gone — unseen/);
    // The list not loaded yet: the screen's "Checking…" word.
    await loadDelegateCatalog(async () => undefined as never, async () => ({ backends: BACKENDS }));
    const empty = await primaryForm({ backend: "claude-code", model: "" });
    const checking = html(() =>
      rows.ModelRow({ field: empty.part, copy: { picker: "worker", effort: false, offer: "background", words: SUMMARIES_WORDS } }),
    );
    assert.match(checking, /<option value(?:=""|\s)selected disabled>Checking…<\/option>/);
    const checkingCustom = html(() =>
      rows.ModelRow({
        field: empty.part,
        copy: { picker: "worker", effort: false, offer: "background", words: { turnedOff: " — off now", notVerified: " — unseen", notOffered: " — gone", choose: "Pick a model", checking: "Loading the list…" } },
      }),
    );
    assert.match(checkingCustom, /<option value(?:=""|\s)selected disabled>Loading the list…<\/option>/);
    await seedCatalog();
  });

  test("offer: delegate keeps Delegate's own options and subagent marks (and the Effort select); a background offer without its words throws", async () => {
    await seedCatalog();
    cacheModelPolicy(POLICY as never);
    const { part } = await primaryForm({ backend: "claude-code", model: "claude-sonnet-5-5" });
    const del = html(() => rows.ModelRow({ field: part, copy: { picker: "worker", offer: "delegate", words: SUMMARIES_WORDS } }));
    assert.match(del, /-effort"/, "delegate offer keeps the Effort select");
    assert.match(del, /<option value="claude-opus-5-5"[^>]*>Opus 5\.5 — off for subagents<\/option>/, "delegate keeps Delegate's subagent mark");
    assert.match(del, /<option value="claude-sonnet-5-5"[^>]*selected[^>]*>Sonnet 5\.5<\/option>/, "Delegate's denial field only, not the policy");
    // A plain effort: false row keeps Delegate's marks too (no background offer).
    const plain = html(() => rows.ModelRow({ field: part, copy: { picker: "worker", effort: false, words: SUMMARIES_WORDS } }));
    assert.match(plain, /Opus 5\.5 — off for subagents/);
    assert.doesNotMatch(plain, /-effort"/);
    // The background offer's words are required (the screen's own sentence for each mark).
    assert.throws(
      () => rows.ModelRow({ field: part, copy: { picker: "worker", offer: "background" } }),
      /is a background model row with no copy\.words for turnedOff, notVerified, notOffered, choose, checking/,
    );
    assert.throws(
      () => rows.ModelRow({ field: part, copy: { picker: "worker", offer: "background", words: { turnedOff: " — turned off", choose: "Choose a model", checking: "Checking…" } } }),
      /missing|no copy\.words for notVerified, notOffered/,
    );
  });
});
