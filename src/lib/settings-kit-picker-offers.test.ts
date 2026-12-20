// Run: pnpm test -- src/lib/settings-kit-picker-offers.test.ts
// Model pickers over the shared row shell: ModelRefRow, ModelWorkerRow and ModelPickRow with their PageView drawers
// (item 158), and the worker picker split by offer so each screen loads only its own part — model-worker-overseer,
// model-worker-background, model-worker, model-none — with the combined ModelRow's dispatch pinned (item 182).
import assert from "node:assert/strict";
import { test } from "node:test";
import type { FormSpec, Transport, ModelWords, RowCopy } from "../../shared/settings-kit";
import { createForm } from "./settings-kit/form";
import { plainCells } from "./settings-kit/cells";
import { bindForTest } from "./settings-kit/testing.test.helper";
import "./settings-kit/all-declarations.test.helper";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import type { DelegateOptions } from "../../shared/protocol";
import { delegateBackends, loadDelegateCatalog } from "../components/form/model-catalog";
import { cacheModelPolicy, EMPTY_POLICY } from "./model-policy";
import { overseerCopyProblems } from "./settings-kit/r1.test.helper";

// ── item 158: the model pickers ──
{
// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const { renderToString } = await import("solid-js/web");
const ssr = (url: URL) => importSsr(url, (s: string) => import.meta.resolve(s));
const refMod = await ssr(new URL("../components/form/model-ref.tsx", import.meta.url));
const workerMod = await ssr(new URL("../components/form/model-worker.tsx", import.meta.url));
const pickMod = await ssr(new URL("../components/form/model-pick.tsx", import.meta.url));
const rowMod = await ssr(new URL("../components/form/model-row.tsx", import.meta.url));
const pageMod = await ssr(new URL("../components/form/page.tsx", import.meta.url));

const html = (f: () => unknown) =>
  renderToString(f as never)
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");
const noTransport: Transport = async () => Response.json({});

test("item 158: each picker module draws its own picker over the shared row shell; the combined ModelRow still draws all three", async () => {
  const field = await bindForTest("memory.fallback", { stored: null });
  const ref = html(() => refMod.ModelRefRow({ field, copy: { picker: "ref" } }));
  assert.match(ref, /data-item="memory\.fallback"/);
  assert.match(ref, /id="setting-memory\.fallback-model"/);
  const worker = html(() => workerMod.ModelWorkerRow({ field, copy: { picker: "worker" } }));
  assert.match(worker, /data-item="memory\.fallback"/);
  assert.match(worker, /id="setting-memory\.fallback-backend"/);
  const pick = html(() => pickMod.ModelPickRow({ field, copy: { picker: "pick" } }));
  assert.match(pick, /data-item="memory\.fallback"/);
  assert.match(pick, /id="setting-memory\.fallback-provider"/);
  // The combined entry dispatches to the same three rows.
  assert.match(html(() => rowMod.ModelRow({ field, copy: { picker: "worker" } })), /id="setting-memory\.fallback-backend"/);
  assert.match(html(() => rowMod.ModelRow({ field, copy: { picker: "pick" } })), /id="setting-memory\.fallback-provider"/);
  assert.match(html(() => rowMod.ModelRow({ field, copy: { picker: "ref" } })), /id="setting-memory\.fallback-model"/);
});

test("item 158: a slim row asked for another picker throws naming the drawer to pass", async () => {
  const field = await bindForTest("memory.fallback", { stored: null });
  assert.throws(() => html(() => refMod.ModelRefRow({ field, copy: { picker: "worker" } })), /memory\.fallback is a worker model row: pass MODEL_WORKER_ROW_DRAWER as rowDrawers\.modelWorker/);
  assert.throws(() => html(() => refMod.ModelRefRow({ field, copy: { picker: "pick" } })), /memory\.fallback is a pick model row: pass MODEL_PICK_ROW_DRAWER as rowDrawers\.modelPick/);
  assert.throws(() => html(() => workerMod.ModelWorkerRow({ field, copy: { picker: "ref" } })), /memory\.fallback is a ref model row: pass MODEL_REF_ROW_DRAWER as rowDrawers\.model/);
  assert.throws(() => html(() => pickMod.ModelPickRow({ field, copy: { picker: "worker" } })), /memory\.fallback is a worker model row: pass MODEL_WORKER_ROW_DRAWER as rowDrawers\.modelWorker/);
});

test("items 158/168: PageView routes model rows by copy.picker to modelWorker/modelPick/model drawers, and throws naming rowDrawers.model when none is given", async () => {
  const spec: FormSpec<any> = {
    screen: "memory",
    label: "Memory",
    save: "staged",
    settings: ["memory.fallback"],
    read: async () => ({ values: { "memory.fallback": null } }),
    write: async () => ({ ok: true, read: { values: { "memory.fallback": null } } }),
  };
  const form = createForm(spec, noTransport, plainCells);
  await form.load();
  const page = (picker: string) => ({ screen: "memory", sections: [{ id: "s", items: [{ row: "memory.fallback", copy: { picker } }] }] }) as never;
  const words = { readFailed: "Couldn't read." } as never;
  const workerOut = html(() => pageMod.PageView({ page: page("worker"), forms: [form], words, rowDrawers: { modelWorker: workerMod.MODEL_WORKER_ROW_DRAWER, model: refMod.MODEL_REF_ROW_DRAWER } } as never));
  assert.match(workerOut, /id="setting-memory\.fallback-backend"/);
  const pickOut = html(() => pageMod.PageView({ page: page("pick"), forms: [form], words, rowDrawers: { modelPick: pickMod.MODEL_PICK_ROW_DRAWER, model: refMod.MODEL_REF_ROW_DRAWER } } as never));
  assert.match(pickOut, /id="setting-memory\.fallback-provider"/);
  const refOut = html(() => pageMod.PageView({ page: page("ref"), forms: [form], words, rowDrawers: { model: refMod.MODEL_REF_ROW_DRAWER } } as never));
  assert.match(refOut, /id="setting-memory\.fallback-model"/);
  assert.throws(() => html(() => pageMod.PageView({ page: page("worker"), forms: [form], words } as never)), /PageView needs rowDrawers\.model for memory\.fallback/);
  // A ref-only drawer on a worker row throws inside the drawer naming the drawer prop to pass.
  assert.throws(
    () => html(() => pageMod.PageView({ page: page("worker"), forms: [form], words, rowDrawers: { model: refMod.MODEL_REF_ROW_DRAWER } } as never)),
    /memory\.fallback is a worker model row: pass MODEL_WORKER_ROW_DRAWER as rowDrawers\.modelWorker/,
  );
});
}

// ── item 182: the worker picker split by offer ──
{
const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const { renderToString } = await import("solid-js/web");
const offers = await importSsr(new URL("./settings-kit/model-worker-offers.test.helper.tsx", import.meta.url), (s: string) => import.meta.resolve(s));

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
        { id: "claude-opus-5", name: "Opus 5", efforts: ["low", "medium", "high"] },
      ],
    },
    { id: "pi", label: "pi", models: [{ id: "zai/glm-5.3", name: "zai/glm-5.3", efforts: ["off", "low", "high"] }, { id: "antigravity-cli/gemini-3", name: "gemini-3", efforts: ["high"] }] },
  ],
};
const seed = () => loadDelegateCatalog(async () => OPTIONS, async () => ({ backends: BACKENDS }));
const POLICY = { ...EMPTY_POLICY, disabledProviders: ["zai"], disabledModels: ["claude-code/claude-opus-5-5"], subagentDisabledModels: ["claude-sonnet-5-5"], subagentDisabledProviders: ["pi"] };
const BG_WORDS: ModelWords = { turnedOff: " — turned off", notVerified: " — not verified", notOffered: " — not offered", choose: "Choose a model", checking: "Checking…" };
const OVERSEER_WORDS: ModelWords = { loading: "Loading the backends…", failed: "Couldn't load the backends. Saved: {backend} · {model} · {effort}.", choose: "Choose a model", checking: "Checking…" };
const DELEGATE_WORDS: ModelWords = { offForSubagents: " — off for subagents", notVerified: " — not verified", notOffered: " — not offered", choose: "Choose a model", checking: "Checking…" };

const stored = { backend: "claude-code" as const, model: "claude-sonnet-5-5", effort: "high" };
const drawerProps = (field: unknown, copy: RowCopy<any>) => ({
  get field() {
    return field;
  },
  get copy() {
    return copy;
  },
  get values() {
    return undefined;
  },
});

test("item 182: each offer module draws its own offer; the combined ModelRow dispatches to the same drawing", async () => {
  await seed();
  cacheModelPolicy(POLICY as never);
  const field = await bindForTest("overseer.explorer", { stored });
  // Default delegate row (Memory, Decisions): Delegate's own options and subagent marks, Effort select, no offer mark.
  const delegateCopy: RowCopy<any> = { picker: "worker", words: DELEGATE_WORDS };
  const delegate = html(() => offers.ModelWorkerRow({ field, copy: delegateCopy }));
  assert.match(delegate, /setting-overseer\.explorer-backend/);
  assert.match(delegate, /setting-overseer\.explorer-effort/, "delegate keeps the Effort select");
  assert.match(delegate, /<option value="claude-opus-5"/, "delegate lists Opus 5");
  assert.match(delegate, /Opus 5\.5 — off for subagents/, "Delegate's subagent mark");
  assert.doesNotMatch(delegate, /turned off|Loading the backends/);
  // Background row (Summaries): no Effort, Antigravity dropped, global policy mark only (a pi row, where Antigravity sits).
  const piField = await bindForTest("overseer.explorer", { stored: { backend: "pi", model: "zai/glm-5.3", effort: "high" } });
  const bgCopy: RowCopy<any> = { picker: "worker", offer: "background", effort: false, words: BG_WORDS };
  const bg = html(() => offers.ModelWorkerBackgroundRow({ field: piField, copy: bgCopy }));
  assert.doesNotMatch(bg, /-effort"/, "background draws Backend + Model only");
  assert.match(bg, /value="zai\/glm-5\.3"[^>]*>zai\/glm-5\.3 — turned off/);
  assert.doesNotMatch(bg, /antigravity-cli\/gemini-3/, "a background job may not run on Antigravity");
  assert.doesNotMatch(bg, /off for subagents|Loading the backends/);
  // Overseer row: loading line and no picker while the backends load; then Opus 5 dropped, Antigravity kept, Effort kept.
  await loadDelegateCatalog(async () => OPTIONS, async () => ({ backends: undefined as never }));
  assert.equal(delegateBackends(), undefined);
  const ovCopy: RowCopy<any> = { picker: "worker", offer: "overseer", words: OVERSEER_WORDS };
  const loading = html(() => offers.ModelWorkerOverseerRow({ field, copy: ovCopy }));
  assert.match(loading, /data-item="overseer\.explorer#loading">Loading the backends…<\/p>/);
  assert.doesNotMatch(loading, /<select\b/, "B3: no picker while the backends load");
  await seed();
  const ov = html(() => offers.ModelWorkerOverseerRow({ field, copy: ovCopy }));
  assert.match(ov, /setting-overseer\.explorer-effort/, "the overseer offer keeps the Effort select");
  assert.doesNotMatch(ov, /<option value="claude-opus-5"/, "Opus 5 is never offered for the explorer");
  assert.doesNotMatch(ov, /turned off/);
  const ovPi = html(() => offers.ModelWorkerOverseerRow({ field: piField, copy: ovCopy }));
  assert.match(ovPi, /<option value="antigravity-cli\/gemini-3"/, "the overseer offer keeps Antigravity");
  assert.match(ovPi, /setting-overseer\.explorer-effort/);
  // The combined ModelRow dispatches by copy.offer to the same drawing.
  assert.equal(html(() => offers.ModelRow({ field, copy: delegateCopy })), delegate);
  assert.equal(html(() => offers.ModelRow({ field, copy: { ...delegateCopy, offer: "delegate" } })), delegate);
  assert.equal(html(() => offers.ModelRow({ field: piField, copy: bgCopy })), bg);
  assert.equal(html(() => offers.ModelRow({ field, copy: ovCopy })), ov);
  // Each drawer draws its own module's row over the page drawer props.
  assert.equal(html(() => offers.MODEL_WORKER_ROW_DRAWER(drawerProps(field, delegateCopy) as never) as unknown), delegate);
  assert.equal(html(() => offers.MODEL_WORKER_BACKGROUND_DRAWER(drawerProps(piField, bgCopy) as never) as unknown), bg);
  assert.equal(html(() => offers.MODEL_WORKER_OVERSEER_DRAWER(drawerProps(field, ovCopy) as never) as unknown), ov);
});

test("item 182: each offer's module graph reaches only its own part; the screens keep their own offer module", () => {
  const closureOf = (entry: string): string[] => {
    const seen = new Set<string>();
    const queue = [entry];
    while (queue.length) {
      const file = queue.pop()!;
      if (seen.has(file)) continue;
      seen.add(file);
      if (!/\.(tsx?|mjs|js)$/.test(file)) continue;
      const abs = join(ROOT, file);
      if (!existsSync(abs)) continue;
      const text = readFileSync(abs, "utf8");
      for (const m of text.matchAll(/^(?:import|export)\s+(?!type\b)[^;]*?from\s*["']([^"']+)["']/gm)) {
        const spec = m[1]!;
        if (!spec.startsWith(".")) continue;
        const base = join(dirname(abs), spec);
        for (const ext of ["", ".tsx", ".ts", ".mjs", ".js"]) {
          if (existsSync(base + ext)) {
            queue.push(relative(ROOT, base + ext).split("\\").join("/"));
            break;
          }
        }
      }
    }
    return [...seen].sort();
  };
  const core = "src/components/form/model-worker-core.tsx";
  const shell = "src/components/form/model-row-shell.tsx";
  const none = "src/components/form/model-none.tsx";
  const words = "src/components/form/model-worker-words.ts";
  const delegate = "src/components/form/model-worker.tsx";
  const background = "src/components/form/model-worker-background.tsx";
  const overseer = "src/components/form/model-worker-overseer.tsx";
  const overseerClosure = closureOf(overseer);
  assert.ok(overseerClosure.includes(core), "the overseer row draws over the shared worker core");
  assert.ok(overseerClosure.includes(shell), "the overseer row draws over the shared row shell");
  for (const forbidden of [none, background, delegate]) {
    assert.equal(overseerClosure.includes(forbidden), false, `the overseer row must not load ${forbidden} (closure: ${overseerClosure.join(", ")})`);
  }
  const delegateClosure = closureOf(delegate);
  assert.ok(delegateClosure.includes(core));
  assert.ok(delegateClosure.includes(none), "the delegate row supports copy.none (Memory, Decisions)");
  assert.ok(delegateClosure.includes(words));
  for (const forbidden of [background, overseer]) assert.equal(delegateClosure.includes(forbidden), false, `the delegate row must not load ${forbidden}`);
  const backgroundClosure = closureOf(background);
  assert.ok(backgroundClosure.includes(core));
  assert.ok(backgroundClosure.includes(none), "the background row supports Summaries' fallback switch");
  assert.ok(backgroundClosure.includes(words));
  for (const forbidden of [overseer, delegate]) assert.equal(backgroundClosure.includes(forbidden), false, `the background row must not load ${forbidden}`);
  // The screens: Overseer and Summaries import their offer's module (import line only); Memory and Decisions keep the delegate row.
  const overseerScreen = read("src/components/OverseerSettings.tsx");
  assert.match(overseerScreen, /import \{ MODEL_WORKER_OVERSEER_DRAWER as MODEL_WORKER_ROW_DRAWER \} from "\.\/form\/model-worker-overseer";/);
  assert.doesNotMatch(overseerScreen, /from "\.\/form\/model-worker"/);
  const summariesScreen = read("src/components/SummariesSettings.tsx");
  assert.match(
    summariesScreen,
    /import \{ ModelWorkerBackgroundRow as ModelWorkerRow, MODEL_WORKER_BACKGROUND_DRAWER as MODEL_WORKER_ROW_DRAWER \} from "\.\/form\/model-worker-background";/,
  );
  assert.doesNotMatch(summariesScreen, /from "\.\/form\/model-worker"/);
  assert.match(read("src/components/MemorySettings.tsx"), /import \{ MODEL_WORKER_ROW_DRAWER \} from "\.\/form\/model-worker";/);
  assert.match(read("src/components/DecisionSettings.tsx"), /import \{ ModelWorkerRow as ModelRow \} from "\.\/form\/model-worker";/);
  // Merge Queue's lazy click-only part draws only the pick picker: its chunk loads no worker offer code.
  const clickParts = read("src/components/MergeQueueClickParts.tsx");
  assert.match(clickParts, /import \{ ModelPickRow as ModelRow \} from "\.\/form\/model-pick";/);
  assert.doesNotMatch(clickParts, /from "\.\/form\/model-row"/);
  // The model worker's live read is still one per screen, in the core module every worker row loads.
  const coreSrc = read(core);
  assert.equal([...coreSrc.matchAll(/liveDelegateOptions\(\)/g)].length, 1, "one call, inside sharedRead's maker");
  assert.match(coreSrc, /sharedRead\(\(\) => liveDelegateOptions\(\)\)/);
});

test("item 182b: an overseer-offer row handed copy.none or copy.unusable fails closed at mount with a named error, and R1's page rule names it", async () => {
  await seed();
  const field = await bindForTest("overseer.explorer", { stored });
  const base = { picker: "worker", offer: "overseer", words: OVERSEER_WORDS } as const;
  const none = { form: "switch", label: "Fallback", offLine: "No fallback." } as const;
  const unusable = { title: "No model can run.", body: "Nothing." } as const;
  assert.throws(
    () => html(() => offers.ModelWorkerOverseerRow({ field, copy: { ...base, none } as never })),
    /model row overseer\.explorer: the overseer offer draws no copy\.none/,
  );
  assert.throws(
    () => html(() => offers.ModelWorkerOverseerRow({ field, copy: { ...base, unusable } as never })),
    /model row overseer\.explorer: the overseer offer draws no copy\.unusable/,
  );
  // The combined ModelRow dispatches offer: "overseer" to the same row and throws the same way.
  assert.throws(
    () => html(() => offers.ModelRow({ field, copy: { ...base, none } as never })),
    /model row overseer\.explorer: the overseer offer draws no copy\.none/,
  );
  // A page row routed through the overseer drawer (R1's render path) fails closed the same way.
  assert.throws(
    () => html(() => offers.MODEL_WORKER_OVERSEER_DRAWER(drawerProps(field, { ...base, unusable } as never) as never) as unknown),
    /model row overseer\.explorer: the overseer offer draws no copy\.unusable/,
  );
  // R1's page rule names the same error before any render.
  const page = (copy: unknown) => ({ screen: "overseer", sections: [{ id: "s", items: [{ row: "overseer.explorer", copy }] }] }) as never;
  assert.deepEqual(overseerCopyProblems("overseer", page(base)), []);
  assert.deepEqual(overseerCopyProblems("overseer", page({ ...base, none })), ["model row overseer.explorer: the overseer offer draws no copy.none"]);
  assert.deepEqual(overseerCopyProblems("overseer", page({ ...base, unusable })), ["model row overseer.explorer: the overseer offer draws no copy.unusable"]);
  // The delegate row keeps both (no throw).
  const delegate = html(() => offers.ModelWorkerRow({ field, copy: { picker: "worker", none, unusable } as never }));
  assert.match(delegate, /data-item="overseer\.explorer#none"/);
  assert.match(delegate, /#unusable/);
});
}
