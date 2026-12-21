// Run: pnpm test -- src/lib/decisions-fallback-seed.test.ts
// Kit 169: choosing "A model" in Decisions' Fallback row stages the literal seed { backend: "claude-code", model: "",
// effort: "" } — master's fallbackOn(true) (src/lib/decision-form.ts:77) — not the first Delegate backend or an
// empty value. Driven through the real rendered Fallback section (PageView + the page's own editor and the kit's
// ModelRow, in the unit DOM shim) with the server's backend order pi-first. RED until the Kit 169 line lands (this
// test is the named proof for the fix).
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { sharedConfig } from "solid-js";
import type { DecisionSettings, DecisionSettingsInfo, DelegateOptions, WorkerChoice } from "../../shared/protocol";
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
(sharedConfig as { context?: { id: string; count: number; async: boolean; resources: Record<string, unknown> } }).context = { id: "d169", count: 0, async: false, resources: {} };
afterEach(() => {
  globalThis.fetch = realFetch;
  (sharedConfig as { context?: unknown }).context = serverContext;
});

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
const defaults = (): DecisionSettings => ({
  version: 1,
  jev: { enabled: true },
  fallback: null,
  features: { attention: false, tags: false, reconcile: true },
  exclusions: [],
  neverSendTui: false,
});
const infoOf = (settings: DecisionSettings): DecisionSettingsInfo => ({
  settings,
  defaults: defaults(),
  key: { present: false, status: "absent" },
  chain: { ready: false, providers: [] },
  suggestions: [],
  backends: BACKENDS,
  file: "/home/proof/.pi/agent/sova/decisions.json",
});

function mountFixture() {
  const doc = createTestDom();
  const restore = installTestDom(doc);
  const compiler = createUniversalCompiler(process.cwd());
  const fixtureUrl = compiler.compile(new URL("./decisions-fallback-fixture.test.helper.tsx", import.meta.url).pathname);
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

test("Kit 169: Decisions' A model card stages fallbackOn(true) = claude-code, not the server's first backend pi", async () => {
  await loadDelegateCatalog(async () => OPTIONS, async () => ({ backends: BACKENDS }));
  let saved = defaults();
  let puts: DecisionSettings[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url === "/api/settings/decisions") {
      if ((init?.method ?? "GET").toUpperCase() === "PUT") {
        const body = JSON.parse(String(init?.body)) as DecisionSettings;
        puts.push(body);
        saved = body;
        return Response.json({ ...infoOf(saved), warnings: [] });
      }
      return Response.json(infoOf(saved));
    }
    if (url === "/api/settings/decisions/options") return Response.json(OPTIONS);
    if (url === "/api/settings/delegate/options") return Response.json(OPTIONS);
    if (url === "/api/settings/delegate") return Response.json({ backends: BACKENDS });
    if (url === "/api/settings/models") return Response.json(EMPTY_POLICY);
    return Response.json({ results: [] });
  }) as typeof fetch;
  const fx = await mountFixture();
  const { root, fixture, shim, solid, cleanup } = fx;
  try {
    const { decisionsForm: form } = await import("./decisions-draft");
    saved = defaults();
    puts = [];
    await form.load();
    const dispose = shim.render(() => solid.createComponent(fixture.FallbackSection, { form }), root);
    await tick();
    const row = byMark(root, "decisions.fallback#model")[0];
    assert.ok(row, "the A model card's radio is drawn");
    const radio = findAll(row, (n) => n.tag === "input")[0]!;
    const box = radio as unknown as { checked?: boolean };
    box.checked = true;
    fireBubble(radio, handlerNames("onChange"), { type: "change" });
    await tick();
    assert.deepEqual(
      form.field("decisions.fallback").value(),
      { backend: "claude-code", model: "", effort: "" } as WorkerChoice,
      "A model stages fallbackOn(true) = claude-code (master decision-form.ts:77), not pi or null",
    );
    const backendSelect = findAll(root, (n) => n.tag === "select" && n.id === "setting-decisions.fallback-backend")[0];
    assert.equal(backendSelect?.value ?? (backendSelect?.props?.value as string | undefined), "claude-code", "the picker's Backend shows claude-code, not the server's first backend pi");
    dispose();
  } finally {
    cleanup();
  }
});
