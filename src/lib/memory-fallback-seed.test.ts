// Run: pnpm test -- src/lib/memory-fallback-seed.test.ts
// Kit 169: turning Memory's Fallback switch on starts the fallback on the primary's backend with model and effort blank —
// master's fallbackFor(primary, on) (src/components/MemorySettings.tsx:121, src/lib/delegate-form.ts:212-213) — not on
// the first Delegate backend. Driven through the real rendered Summarizer section (PageView + the page's rows + the
// kit's ModelRow, in the unit DOM shim) with the server's backend order pi-first: toggling on stages fallbackFor(primary)
// for primary Claude Code and for primary pi, and the picker's Backend reads the primary's backend. RED until the Kit
// 169 lines land (this test is the named proof for the fix).
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { sharedConfig } from "solid-js";
import type { DelegateOptions, MemorySettings, MemorySettingsInfo, WorkerChoice } from "../../shared/protocol";
import { loadDelegateCatalog } from "../components/form/model-catalog";
import { EMPTY_POLICY } from "./model-policy";
import {
  byMark,
  createTestDom,
  createUniversalCompiler,
  findAll,
  fireBubble,
  handlerNames,
  installTestDom,
  makeNode,
} from "./test-dom-shim.test.helper";
import "./settings-kit/all-declarations.test.helper";

const realFetch = globalThis.fetch;
const serverContext = sharedConfig.context;
(sharedConfig as { context?: { id: string; count: number; async: boolean; resources: Record<string, unknown> } }).context = { id: "m169", count: 0, async: false, resources: {} };
afterEach(() => {
  globalThis.fetch = realFetch;
  (sharedConfig as { context?: unknown }).context = serverContext;
});

const CLAUDE: WorkerChoice = { backend: "claude-code", model: "claude-sonnet-5-5", effort: "low" };
const PI: WorkerChoice = { backend: "pi", model: "ollama-cloud/deepseek-v4.1-flash", effort: "off" };
// The server's backend order (pi first): a picker that defaults to the first backend would start the fallback on pi.
const BACKENDS = [
  { id: "pi" as const, label: "pi", efforts: ["off", "low", "high"] },
  { id: "claude-code" as const, label: "Claude Code", efforts: ["low", "medium", "high"] },
];
const OPTIONS: DelegateOptions = {
  backends: [
    { id: "pi", label: "pi", models: [{ id: "ollama-cloud/deepseek-v4.1-flash", name: "DeepSeek", efforts: ["off", "low"] }, { id: "zai/glm-5.3", name: "zai/glm-5.3", efforts: ["off", "low"] }] },
    {
      id: "claude-code",
      label: "Claude Code",
      models: [
        { id: "claude-sonnet-5-5", name: "Sonnet 5.5", efforts: ["low", "medium", "high"] },
        { id: "claude-haiku-5-5", name: "Haiku 5.5", efforts: ["low"] },
      ],
    },
  ],
};

const defaults = (): MemorySettings => ({ version: 1, summarizer: { primary: { ...PI }, fallback: null }, sizes: { uniichat: 128, zoomable: 32 } });
const infoOf = (settings: MemorySettings): MemorySettingsInfo => ({ settings, defaults: defaults(), backends: BACKENDS, types: [], file: "/home/proof/mode-memory.json" });

function mountFixture() {
  const doc = createTestDom();
  const restore = installTestDom(doc);
  const compiler = createUniversalCompiler(process.cwd());
  const fixtureUrl = compiler.compile(new URL("./memory-fallback-fixture.test.helper.tsx", import.meta.url).pathname);
  const fixture = import(fixtureUrl);
  const shim = import(compiler.shimUrl);
  const solid = import(new URL("./solid.js", import.meta.resolve("solid-js")).href) as Promise<typeof import("solid-js")>;
  const root = makeNode(doc, "root");
  doc.setRoot(root);
  return Promise.all([fixture, shim, solid]).then(([fx, sh, so]) => ({
    doc,
    root,
    fixture: fx,
    shim: sh,
    solid: so,
    cleanup: () => {
      restore();
      compiler.dispose();
    },
  }));
}

const tick = async () => {
  await new Promise((r) => setTimeout(r, 0));
  await new Promise((r) => setTimeout(r, 0));
};

test("Kit 169: Memory's Fallback switch stages fallbackFor(primary), for primary Claude Code and primary pi", async () => {
  await loadDelegateCatalog(async () => OPTIONS, async () => ({ backends: BACKENDS }));
  let saved: MemorySettings = defaults();
  let puts: MemorySettings[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url === "/api/settings/memory") {
      if ((init?.method ?? "GET").toUpperCase() === "PUT") {
        const body = JSON.parse(String(init?.body)) as MemorySettings;
        puts.push(body);
        saved = { version: 1, summarizer: body.summarizer, sizes: body.sizes };
        return Response.json({ ...infoOf(saved), warnings: [] });
      }
      return Response.json(infoOf(saved));
    }
    if (url === "/api/settings/delegate/options") return Response.json(OPTIONS);
    if (url === "/api/settings/delegate") return Response.json({ backends: BACKENDS });
    if (url === "/api/settings/models") return Response.json(EMPTY_POLICY);
    return Response.json({ results: [] });
  }) as typeof fetch;
  const fx = await mountFixture();
  const { root, fixture, shim, solid, cleanup } = fx;
  try {
    const { memoryForm: form } = await import("./memory-draft");
    for (const [label, primary, pick] of [
      ["Claude Code", CLAUDE, { backend: "claude-code" as const, model: "claude-haiku-5-5", effort: "low" }],
      ["pi", PI, { backend: "pi" as const, model: "zai/glm-5.3", effort: "low" }],
    ] as const) {
      saved = { ...defaults(), summarizer: { primary: { ...primary }, fallback: null } };
      puts = [];
      await form.load();
      const dispose = shim.render(() => solid.createComponent(fixture.SummarizerSection, { form }), root);
      await tick();
      const row = byMark(root, "memory.fallback#none")[0];
      assert.ok(row, `${label}: the Fallback switch row is drawn`);
      const sw = findAll(row, (n) => n.tag === "input")[0]!;
      assert.ok(sw, `${label}: the Fallback switch is drawn`);
      const box = sw as unknown as { checked?: boolean };
      // Off -> on.
      box.checked = true;
      fireBubble(sw, handlerNames("onChange"), { type: "change" });
      await tick();
      assert.deepEqual(
        form.field("memory.fallback").value(),
        { backend: primary.backend, model: "", effort: "" },
        `${label}: toggling Fallback on stages fallbackFor(primary) (master MemorySettings.tsx:121, delegate-form.ts:212-213)`,
      );
      const backendSelect = findAll(root, (n) => n.tag === "select" && n.id === "setting-memory.fallback-backend")[0];
      assert.equal(backendSelect?.value ?? (backendSelect?.props?.value as string | undefined), primary.backend, `${label}: the fallback picker's Backend shows the primary's backend (server order is pi-first)`);
      // Off -> on again, choose the fallback model and effort, save: master's body with the primary's backend.
      form.field("memory.fallback").pick(pick as never);
      assert.equal(form.problem(), null, `${label}: a complete fallback holds Save`);
      assert.deepEqual(await form.save(), { status: "saved", notes: [] });
      assert.deepEqual(puts, [
        {
          version: 1,
          summarizer: { primary: { ...primary }, fallback: { ...pick } },
          sizes: { uniichat: 128, zoomable: 32 },
        },
      ], `${label}: the save body carries the fallback on the primary's backend`);
      dispose();
      await tick();
    }
  } finally {
    cleanup();
  }
});
