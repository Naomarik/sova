// Run: pnpm test -- src/lib/settings-kit-model-none-seed.test.ts
// Item 169: RowCopy.none on the CARDS form gains the same ModelNoneSeed as 163's switch form: plain-data 101
// templates filled from the row's values map (literal seeds too), staged when "A model" is chosen, before the picker
// opens. Decisions' case: master starts fallbackOn(true) = { backend: "claude-code", model: "", effort: "" }, not
// the first server backend (pi first).
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { sharedConfig } from "solid-js";
import type { DelegateOptions, WorkerChoice } from "../../shared/protocol";
import type { FormSpec, Transport } from "../../shared/settings-kit";
import { loadDelegateCatalog } from "../components/form/model-catalog";
import { createForm } from "./settings-kit/form";
import { plainCells } from "./settings-kit/cells";
import { byMark, createTestDom, createUniversalCompiler, findAll, fireBubble, handlerNames, installTestDom, makeNode } from "./test-dom-shim.test.helper";
import "./settings-kit/all-declarations.test.helper";

const realFetch = globalThis.fetch;
const serverContext = sharedConfig.context;
(sharedConfig as { context?: { id: string; count: number; async: boolean; resources: Record<string, unknown> } }).context = { id: "i169", count: 0, async: false, resources: {} };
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
    { id: "pi", label: "pi", models: [{ id: "zai/glm-5.3", name: "zai/glm-5.3", efforts: ["off", "low"] }] },
    { id: "claude-code", label: "Claude Code", models: [{ id: "claude-sonnet-5-5", name: "Sonnet 5.5", efforts: ["low", "medium", "high"] }] },
  ],
};
const noTransport: Transport = async () => Response.json({});
const tick = async () => {
  await new Promise((r) => setTimeout(r, 0));
  await new Promise((r) => setTimeout(r, 0));
};

test("item 169: a cards none seed fills (literal too) and stages on A model before the picker opens; decisions.fallback starts on claude-code, not pi", async () => {
  await loadDelegateCatalog(async () => OPTIONS, async () => ({ backends: BACKENDS }));
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url === "/api/settings/delegate/options") return Response.json(OPTIONS);
    if (url === "/api/settings/delegate") return Response.json({ backends: BACKENDS });
    if (url === "/api/settings/models") return Response.json({ disabledProviders: [], disabledModels: [] });
    return Response.json({ results: [] });
  }) as typeof fetch;
  const spec: FormSpec<any> = {
    screen: "decisions",
    label: "Decisions",
    save: "staged",
    settings: ["decisions.fallback"],
    read: async () => ({ values: { "decisions.fallback": null } }),
    write: async (_t, next) => ({ ok: true, read: { values: next } }),
  };
  const form = createForm(spec, noTransport, plainCells);
  await form.load();
  const doc = createTestDom();
  const restore = installTestDom(doc);
  const compiler = createUniversalCompiler(process.cwd());
  const root = makeNode(doc, "root");
  doc.setRoot(root);
  try {
    const fixture = await import(compiler.compile(new URL("./settings-kit-169-fixture.test.helper.tsx", import.meta.url).pathname));
    const shim = await import(compiler.shimUrl);
    const solid = await import(new URL("./solid.js", import.meta.resolve("solid-js")).href);
    const dispose = shim.render(() => solid.createComponent(fixture.FallbackRow, { form }), root);
    await tick();
    const row = byMark(root, "decisions.fallback#model")[0];
    assert.ok(row, "the A model card's radio is drawn");
    const radio = findAll(row, (n) => n.tag === "input")[0]!;
    const box = radio as unknown as { checked?: boolean };
    box.checked = true;
    fireBubble(radio, handlerNames("onChange"), { type: "change" });
    await tick();
    assert.deepEqual(form.field("decisions.fallback").value(), { backend: "claude-code", model: "", effort: "" } as WorkerChoice, "A model stages the literal seed before the picker opens");
    const backendSelect = findAll(root, (n) => n.tag === "select" && n.id === "setting-decisions.fallback-backend")[0];
    assert.equal(backendSelect?.value ?? (backendSelect?.props?.value as string | undefined), "claude-code", "the picker's Backend shows claude-code, not the server's first backend pi");
    dispose();
  } finally {
    restore();
    compiler.dispose();
  }
});
