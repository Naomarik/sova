// Run: pnpm test -- src/lib/memory-check-again.dom.test.ts
// Memory's couldn't-check banner and Check Again on the real rendered Summarizer section (PageView + Memory's page,
// row drawers and words, in the unit DOM shim): when the shared model-list read fails, one banner with today's
// words draws; pressing Check Again retries that read once and the banner clears when the read recovers (Kit 107/173,
// Memory M2).
import assert from "node:assert/strict";
import { test } from "node:test";
import type { DelegateOptions, MemorySettings, MemorySettingsInfo, WorkerChoice } from "../../shared/protocol";
import type { Transport } from "../../shared/settings-kit";
import { loadDelegateCatalog } from "../components/form/model-catalog";
import { MEMORY_FORM } from "./settings-forms/memory";
import { plainCells } from "./settings-kit/cells";
import { createForm } from "./settings-kit/form";
import { createMemoryLive } from "./memory-screen";
import { byMark, byText, createTestDom, createUniversalCompiler, findAll, installTestDom, makeNode, mouseClick } from "./test-dom-shim.test.helper";
import "./settings-kit/all-declarations.test.helper";

const HAIKU: WorkerChoice = { backend: "claude-code", model: "claude-haiku-5-5", effort: "low" };
const BACKENDS = [{ id: "claude-code" as const, label: "Claude Code", efforts: ["low", "medium", "high"] }];
const OPTIONS: DelegateOptions = {
  backends: [{ id: "claude-code", label: "Claude Code", models: [{ id: "claude-haiku-5-5", name: "Haiku 5.5", efforts: ["low", "medium", "high"] }] }],
};
const defaults = (): MemorySettings => ({ version: 1, summarizer: { primary: { ...HAIKU }, fallback: null }, sizes: { uniichat: 128, zoomable: 32 } });
const infoOf = (settings: MemorySettings): MemorySettingsInfo => ({ settings, defaults: defaults(), backends: BACKENDS, types: [], file: "/home/proof/mode-memory.json" });

async function tick(): Promise<void> {
  await new Promise((r) => setTimeout(r, 0));
  await new Promise((r) => setTimeout(r, 0));
}

async function until(ok: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 400; i++) {
    if (ok()) return;
    await new Promise((r) => setTimeout(r, 5));
  }
  throw new Error(`timed out waiting until ${what}`);
}

test("Memory's couldn't-check banner draws when the model list fails and Check Again retries once and clears it", async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.pathname : input.url;
    if (url === "/api/settings/delegate/options") return Response.json(OPTIONS);
    if (url === "/api/settings/delegate") return Response.json({ backends: BACKENDS });
    if (url === "/api/settings/models") return Response.json({ disabledProviders: [], disabledModels: [], subagentDisabledProviders: [], subagentDisabledModels: [] });
    if (url === "/api/models") return Response.json([]);
    return Response.json({});
  }) as typeof fetch;
  await loadDelegateCatalog(async () => OPTIONS, async () => ({ backends: BACKENDS }));
  const saved = defaults();
  const t: Transport = async (path) => (path === "/api/settings/memory" ? Response.json(infoOf(saved)) : new Response("no route", { status: 404 }));
  const form = createForm(MEMORY_FORM, t, plainCells);
  await form.load();
  const doc = createTestDom();
  const restore = installTestDom(doc);
  const compiler = createUniversalCompiler(process.cwd());
  const fixtureUrl = compiler.compile(new URL("./memory-fallback-fixture.test.helper.tsx", import.meta.url).pathname);
  const root = makeNode(doc, "root");
  doc.setRoot(root);
  try {
    const [fixture, shim, solid] = await Promise.all([import(fixtureUrl), import(compiler.shimUrl), import(new URL("./solid.js", import.meta.resolve("solid-js")).href) as Promise<typeof import("solid-js")>]);
    const [failed, setFailed] = solid.createSignal(false);
    let retries = 0;
    const live = createMemoryLive({
      form,
      home: () => "/home/proof",
      copyText: async () => true,
      modelList: {
        failed: () => failed(),
        retry: () => {
          retries++;
          setFailed(false);
        },
      },
    });
    const dispose = shim.render(() => solid.createComponent(fixture.SummarizerSection, { form, offer: live.offer }), root);
    await tick();
    const mark = "memory.summarizer#options-unchecked";
    assert.equal(byMark(root, mark).length, 0, "no banner while the model list is healthy");
    setFailed(true);
    await until(() => byMark(root, mark).length === 1, "a failed model-list read draws one couldn't-check banner");
    const banner = byMark(root, mark)[0]!;
    const text = findAll(banner, (n) => n.kind === "text").map((n) => n.text ?? "").join(" ");
    assert.ok(text.includes("Couldn't check which models are offered."), "the banner says today's title");
    assert.ok(text.includes("Your saved choices stay, marked not verified."), "and today's body");
    const button = byText(root, "button", "Check Again");
    assert.ok(button, "the banner offers Check Again");
    mouseClick(doc, button!);
    await until(() => byMark(root, mark).length === 0, "a successful Check Again clears the banner");
    assert.equal(retries, 1, "Check Again retried the model-list read once");
    dispose();
  } finally {
    compiler.dispose();
    restore();
    globalThis.fetch = realFetch;
  }
});
