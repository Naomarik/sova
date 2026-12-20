// Run: pnpm test -- src/lib/settings-rows-model-overseer.test.ts
// Item 73: the worker picker's "overseer" offer (Overseer's Idea explorer row, OVR-048/049/050): Delegate's live
// options with Delegate's subagent marks, minus Claude Opus 5 (plain or [1m], bare or as a pi ref's id; today's
// explorerOptions filter, src/lib/overseer-draft.ts), keeping the saved/current choice listed; the backends'
// loading/failed words drawn as one p.field-hint under the row marked <id>#loading, the failed word a 101 template
// filled with {backend}/{model}/{effort} from the row's draft value. The backends-failed signal lives in
// model-catalog (delegateBackends() undefined = loading; ensureDelegateCatalog records failure; success/retry clears).
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { DelegateOptions, WorkerChoice } from "../../shared/protocol";
import type { FormSpec, ModelWords, Transport } from "../../shared/settings-kit";
import { namedModel } from "../../shared/fireworks";
import { delegateBackends, delegateBackendsFailed, ensureDelegateCatalog, loadDelegateCatalog } from "../components/form/model-catalog";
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
  { id: "claude-code" as const, label: "Claude Code", efforts: ["low", "medium", "high", "max"] },
  { id: "pi" as const, label: "pi", efforts: ["off", "low", "medium", "high"] },
];
const FIREWORKS_REF = "accounts/fireworks/models/glm-5p3-flash-us";
/** A Fireworks ref the list does not hold: the failed sentence's {model} falls back to namedModel. */
const UNLISTED_FIREWORKS_REF = "accounts/fireworks/models/glm-9-unknown";
const OPTIONS: DelegateOptions = {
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
const seedCatalog = () => loadDelegateCatalog(async () => OPTIONS, async () => ({ backends: BACKENDS }));
await seedCatalog();

// Today's Overseer explorer-row words: loading plain; failed a 101 template; notOffered for an out-of-list stored pick.
const OVERSEER_WORDS: ModelWords = {
  loading: "Loading the backends…",
  failed: "Couldn't load the backends. Saved: {backend} · {model} · {effort}.",
  offForSubagents: " — off for subagents",
  notVerified: " — not verified",
  notOffered: " — not offered",
  choose: "Choose a model",
  checking: "Checking…",
};

// The global model policy turns Sonnet and zai off; under the overseer offer it must never mark anything (that is
// the background offer's policy marking, item 61), and subagent switches are Delegate's own marks.
const POLICY = {
  ...EMPTY_POLICY,
  disabledProviders: ["zai"],
  disabledModels: ["claude-code/claude-sonnet-5-5"],
  subagentDisabledModels: ["claude-sonnet-5-5"],
};

type Line = "overseer.explorer";
const TRANSPORT = (async () => new Response("{}")) as Transport;

/** A staged form over Overseer's explorer setting (a declared model setting: its row's mark is overseer.explorer). */
async function explorerForm(choice: WorkerChoice) {
  const state = { choice, writes: [] as unknown[] };
  const spec: FormSpec<Line> = {
    screen: "overseer",
    label: "Overseer",
    save: "staged",
    settings: ["overseer.explorer"],
    read: async () => ({ values: { "overseer.explorer": state.choice } as never }),
    async write(_t, next) {
      state.writes.push(next);
      state.choice = (next as Record<Line, WorkerChoice>)["overseer.explorer"];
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
  test("offer: overseer keeps Delegate's options and subagent marks (never the global policy), drops Claude Opus 5, and keeps the saved pick listed", async () => {
    await seedCatalog();
    cacheModelPolicy(POLICY as never);
    const { field } = await explorerForm({ backend: "claude-code", model: "claude-sonnet-5-5", effort: "high" });
    const out = html(() =>
      rows.ModelRow({ field, copy: { picker: "worker", offer: "overseer", words: OVERSEER_WORDS } }),
    );
    // Delegate's own shape: Backend + Model + Effort, with Delegate's subagent mark on the denied model.
    assert.match(out, /-effort"/, "the overseer offer keeps the Effort select");
    assert.match(out, /<option value="claude-sonnet-5-5"[^>]*selected[^>]*>Sonnet 5\.5<\/option>/, "Delegate's denial only, never the global policy");
    assert.match(out, /<option value="claude-opus-5-5"[^>]*>Opus 5\.5 — off for subagents<\/option>/, "Delegate's subagent mark");
    assert.doesNotMatch(out, /turned off/, "never the background offer's global-policy mark");
    // Claude Opus 5 — plain or [1m], never offered for the explorer; Opus 5.5 is a different id and stays.
    assert.doesNotMatch(out, /<option value="claude-opus-5"/, "plain Opus 5 is never offered");
    assert.doesNotMatch(out, /<option value="claude-opus-5\[1m\]"/, "Opus 5 [1m] is never offered");
    // The pi backend drops the pi ref's Opus 5 too, and keeps Antigravity models (this is not the background list).
    const pi = await explorerForm({ backend: "pi", model: "zai/glm-5.3", effort: "low" });
    const piOut = html(() =>
      rows.ModelRow({ field: pi.field, copy: { picker: "worker", offer: "overseer", words: OVERSEER_WORDS } }),
    );
    assert.doesNotMatch(piOut, /anthropic\/claude-opus-5"/, "a pi ref's Opus 5 is never offered");
    assert.match(piOut, /<option value="zai\/glm-5\.3"[^>]*selected/);
    assert.match(piOut, /<option value="antigravity-cli\/gemini-3"/, "not the background offer's Antigravity filter");
    // The delegate offer keeps Opus 5 (the filter is only the overseer offer's).
    const del = await explorerForm({ backend: "claude-code", model: "claude-sonnet-5-5", effort: "high" });
    const delOut = html(() =>
      rows.ModelRow({ field: del.field, copy: { picker: "worker", offer: "delegate", words: OVERSEER_WORDS } }),
    );
    assert.match(delOut, /<option value="claude-opus-5"/, "a delegate offer still lists Opus 5");

    // The saved/current choice stays listed though the filter removed it (its backend lists models): named as today.
    const savedOpus = await explorerForm({ backend: "claude-code", model: "claude-opus-5", effort: "high" });
    const savedOut = html(() =>
      rows.ModelRow({ field: savedOpus.field, copy: { picker: "worker", offer: "overseer", words: OVERSEER_WORDS } }),
    );
    assert.match(savedOut, /<option value="claude-opus-5"[^>]*selected[^>]*>Opus 5<\/option>/, "the saved Opus 5 stays listed and selected");
    // An out-of-list stored pick stays listed and labelled by the screen's notOffered word.
    const gone = await explorerForm({ backend: "pi", model: "zai/gone", effort: "high" });
    const goneOut = html(() =>
      rows.ModelRow({
        field: gone.field,
        copy: { picker: "worker", offer: "overseer", words: { ...OVERSEER_WORDS, notOffered: " — gone" } },
      }),
    );
    assert.match(goneOut, /<option value="zai\/gone"[^>]*selected[^>]*>zai\/gone — gone<\/option>/);
    // A backend that couldn't list its models leaves the stored pick labelled notVerified, never notOffered.
    await loadDelegateCatalog(async () => ({ backends: [{ ...OPTIONS.backends[1]!, models: null }] }), async () => ({ backends: BACKENDS }));
    const unseenOut = html(() =>
      rows.ModelRow({ field: gone.field, copy: { picker: "worker", offer: "overseer", words: OVERSEER_WORDS } }),
    );
    assert.match(unseenOut, /<option value="zai\/gone"[^>]*selected[^>]*>zai\/gone — not verified<\/option>/);
    await seedCatalog();
  });

  test("loading and failed words draw one p.field-hint under the row marked <id>#loading: loading while the backends load, the filled failed sentence when they can't, nothing once loaded", async () => {
    await seedCatalog();
    cacheModelPolicy(POLICY as never);
    // Loading: the backends are not loaded yet (delegateBackends() undefined), not failed.
    await loadDelegateCatalog(async () => OPTIONS, async () => ({ backends: undefined as never }));
    assert.equal(delegateBackends(), undefined);
    assert.equal(delegateBackendsFailed(), false);
    const { field } = await explorerForm({ backend: "claude-code", model: "claude-sonnet-5-5", effort: "medium" });
    const loading = html(() =>
      rows.ModelRow({ field, copy: { picker: "worker", offer: "overseer", words: OVERSEER_WORDS } }),
    );
    assert.match(loading, /<p class="field-hint" data-item="overseer\.explorer#loading">Loading the backends…<\/p>/, "one p.field-hint marked <id>#loading");
    assert.equal((loading.match(/data-item="overseer\.explorer#loading"/g) ?? []).length, 1, "exactly one loading mark");
    assert.doesNotMatch(loading, /Couldn't load the backends/);
    assert.doesNotMatch(loading, /overseer\.explorer#options-unchecked/, "OVR-049's options-unchecked stays separate");
    // B3: while the backends load, ONLY the loading line is drawn — no Backend, Model or Effort selects.
    assert.doesNotMatch(loading, /setting-overseer\.explorer-(backend|model|effort)/, "no select is drawn while the backends load");
    assert.doesNotMatch(loading, /<select\b/, "the picker grid is not drawn while the backends load");

    // The backends' read fails: the row says the filled failed sentence from the draft value, naming the stored model
    // by master's namedModel (a raw id for Claude: "claude-sonnet-5-5"), and draws ONLY that line, no selects.
    const restoreFailing = fakeFetch(() => Promise.reject(new Error("offline")));
    ensureDelegateCatalog();
    await until("the backends' failure to be recorded", () => delegateBackendsFailed());
    assert.equal(delegateBackends(), undefined, "a failed read leaves the backends unloaded");
    const failed = html(() =>
      rows.ModelRow({ field, copy: { picker: "worker", offer: "overseer", words: OVERSEER_WORDS } }),
    );
    assert.match(failed, /<p class="field-hint" data-item="overseer\.explorer#loading">Couldn't load the backends\. Saved: claude-code · claude-sonnet-5-5 · medium\.<\/p>/);
    assert.doesNotMatch(failed, /Saved: claude-code · Sonnet 5\.5/, "the failed wording keeps the raw stored id, not the option label");
    assert.doesNotMatch(failed, /setting-overseer\.explorer-(backend|model|effort)/, "no select is drawn when the backends fail");
    assert.doesNotMatch(failed, /<select\b/, "the picker grid is not drawn when the backends fail");
    assert.doesNotMatch(failed, /Loading the backends…/);
    const gone = await explorerForm({ backend: "pi", model: "zai/gone", effort: "high" });
    const goneFailed = html(() =>
      rows.ModelRow({ field: gone.field, copy: { picker: "worker", offer: "overseer", words: OVERSEER_WORDS } }),
    );
    assert.match(goneFailed, /Saved: pi · zai\/gone · high\./, "an out-of-list stored model reads its stored id/ref");
    assert.equal(namedModel(UNLISTED_FIREWORKS_REF) === UNLISTED_FIREWORKS_REF, false, "the fixture ref has a readable name");
    const fireworks = await explorerForm({ backend: "pi", model: UNLISTED_FIREWORKS_REF, effort: "high" });
    const fwFailed = html(() =>
      rows.ModelRow({ field: fireworks.field, copy: { picker: "worker", offer: "overseer", words: OVERSEER_WORDS } }),
    );
    assert.ok(fwFailed.includes(`Saved: pi · ${namedModel(UNLISTED_FIREWORKS_REF)} · high.`), "a stored ref the list doesn't hold falls back to namedModel");
    restoreFailing();

    // A retry clears the failure at once (loading again) and a successful read clears it: nothing once loaded.
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    const restoreHeld = fakeFetch(async () => {
      await held;
      return okResponse({ backends: BACKENDS });
    });
    ensureDelegateCatalog();
    assert.equal(delegateBackendsFailed(), false, "a retry clears the failed signal while it loads");
    const retrying = html(() =>
      rows.ModelRow({ field, copy: { picker: "worker", offer: "overseer", words: OVERSEER_WORDS } }),
    );
    assert.match(retrying, /Loading the backends…/);
    assert.doesNotMatch(retrying, /<select\b/, "no picker while the retry loads");
    release();
    await until("the backends' retry to load", () => delegateBackends() !== undefined);
    assert.equal(delegateBackendsFailed(), false);
    restoreHeld();
    const loaded = html(() =>
      rows.ModelRow({ field, copy: { picker: "worker", offer: "overseer", words: OVERSEER_WORDS } }),
    );
    assert.equal(loaded.includes("overseer.explorer#loading"), false, "nothing once the backends loaded");
    assert.doesNotMatch(loaded, /Loading the backends…|Couldn't load the backends/);
    assert.match(loaded, /<select[^>]*id="setting-overseer\.explorer-backend"/, "the picker draws once the backends loaded");
    await seedCatalog();
  });

  test("offer: overseer requires words.loading and words.failed (throwing at draw), and a failed template's unknown placeholder throws", async () => {
    await seedCatalog();
    const { field } = await explorerForm({ backend: "claude-code", model: "claude-sonnet-5-5", effort: "medium" });
    assert.throws(
      () => rows.ModelRow({ field, copy: { picker: "worker", offer: "overseer" } }),
      /settings kit: overseer\.explorer is an overseer model row with no copy\.words for loading, failed/,
    );
    assert.throws(
      () => rows.ModelRow({ field, copy: { picker: "worker", offer: "overseer", words: { loading: "Loading the backends…" } } }),
      /is an overseer model row with no copy\.words for failed/,
    );
    assert.throws(
      () => rows.ModelRow({ field, copy: { picker: "worker", offer: "overseer", words: { loading: "   ", failed: "Couldn't load the backends. Saved: {backend} · {model} · {effort}." } } }),
      /is an overseer model row with no copy\.words for loading/,
    );
    assert.ok(
      html(() => rows.ModelRow({ field, copy: { picker: "worker", offer: "overseer", words: OVERSEER_WORDS } })).includes("setting-overseer.explorer-model"),
      "with both words the row draws",
    );
    // A failed template with a placeholder the row doesn't supply throws through fillTemplate (101's rule).
    await loadDelegateCatalog(async () => OPTIONS, async () => ({ backends: undefined as never }));
    const restore = fakeFetch(() => Promise.reject(new Error("offline")));
    ensureDelegateCatalog();
    await until("the backends' failure to be recorded", () => delegateBackendsFailed());
    assert.throws(
      () =>
        rows.ModelRow({
          field,
          copy: { picker: "worker", offer: "overseer", words: { ...OVERSEER_WORDS, failed: "Couldn't load the backends. Saved: {backend} · {nope}." } },
        }),
      /settings kit: overseer\.explorer's failed words needs a value for \{nope\}: pass values/,
    );
    restore();
    await loadDelegateCatalog(async () => OPTIONS, async () => ({ backends: BACKENDS }));
    await seedCatalog();
  });
});
