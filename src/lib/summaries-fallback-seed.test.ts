// Run: pnpm test -- src/lib/summaries-fallback-seed.test.ts
// B1 (desk 5; Kit 163): turning Session titles' Fallback switch on starts the fallback on the primary's backend with
// model and effort blank — master's fallbackFor(primary, on) (src/components/SessionTitleSettings.tsx:149,
// src/lib/delegate-form.ts:212-213) — not on the first Delegate backend. Driven through the real rendered screen
// (PageView + the page's Session titles section + the kit's ModelRow, in the unit DOM shim) with the server's backend
// order pi-first (pi-config/extensions/mode/delegate.ts:60): toggling on stages fallbackFor(primary) for primary
// Claude Code and for primary pi, the picker's Backend reads the primary's backend, toggling off picks null, and the
// saved body matches master's toTitleSettings. RED until Kit 163 lands (this test is the named proof for the fix).
// Time (R6): under 0.3 s after the universal compile of the screen's .tsx graph (about 1 s once).
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { sharedConfig } from "solid-js";
import type { DelegateOptions, SessionTitleSettings, SessionTitleSettingsInfo, WorkerChoice } from "../../shared/protocol";
import type { Transport } from "../../shared/settings-kit";
import { loadDelegateCatalog } from "../components/form/model-catalog";
import { EMPTY_POLICY } from "./model-policy";
import { SESSION_TITLES_FORM } from "./settings-forms/summaries";
import { plainCells } from "./settings-kit/cells";
import { createForm } from "./settings-kit/form";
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
// The screen's .ts modules resolve to Solid's server build in the unit process (the .tsx graph is compiled for the
// universal renderer); a server context lets the kit's live delegate-options resource be created without a fetch.
const serverContext = sharedConfig.context;
(sharedConfig as { context?: { id: string; count: number; async: boolean; resources: Record<string, unknown> } }).context = { id: "b1", count: 0, async: false, resources: {} };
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
const defaults = (): SessionTitleSettings => ({ version: 1, enabled: true, intervalMinutes: 5, quietMinutes: 5, primary: { ...PI }, fallback: { ...CLAUDE } });

/** A titles form whose stored settings are the given primary and fallback; records PUT bodies. */
async function titlesForm(primary: WorkerChoice, fallback: WorkerChoice | null) {
  const settings: SessionTitleSettings = { ...defaults(), primary: { ...primary }, fallback: fallback ? { ...fallback } : null };
  const puts: SessionTitleSettings[] = [];
  const info = (s: SessionTitleSettings): SessionTitleSettingsInfo => ({ settings: s, defaults: defaults(), backends: BACKENDS, file: "/home/proof/.pi/agent/sova/session-titles-settings.json" });
  const t: Transport = async (path, req) => {
    if (path !== "/api/settings/session-titles") return Response.json({ error: "no route" }, { status: 404 });
    if (req?.method === "PUT") {
      const body = JSON.parse(String(req.body)) as SessionTitleSettings;
      puts.push(body);
      return Response.json(info(body));
    }
    return Response.json(info(settings));
  };
  const form = createForm(SESSION_TITLES_FORM, t, plainCells);
  await form.load();
  return { form, puts };
}

function mountFixture() {
  const doc = createTestDom();
  const restore = installTestDom(doc);
  const compiler = createUniversalCompiler(process.cwd());
  const fixtureUrl = compiler.compile(new URL("./summaries-fallback-fixture.test.helper.tsx", import.meta.url).pathname);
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

test("B1 (Kit 163): Session titles' Fallback switch stages fallbackFor(primary), for primary Claude Code and primary pi", async () => {
  // The worker rows' catalogue: the server's pi-first backend order, and the policy cached so no fetch is made.
  await loadDelegateCatalog(async () => OPTIONS, async () => ({ backends: BACKENDS }));
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url === "/api/settings/delegate/options") return Response.json(OPTIONS);
    if (url === "/api/settings/delegate") return Response.json({ backends: BACKENDS });
    if (url === "/api/settings/models") return Response.json(EMPTY_POLICY);
    return Response.json({ results: [] });
  }) as typeof fetch;
  const fx = await mountFixture();
  const { root, fixture, shim, solid, cleanup } = fx;
  try {
    for (const [label, primary, pick] of [
      ["Claude Code", CLAUDE, { backend: "claude-code" as const, model: "claude-haiku-5-5", effort: "low" }],
      ["pi", PI, { backend: "pi" as const, model: "zai/glm-5.3", effort: "low" }],
    ] as const) {
      const { form, puts } = await titlesForm(primary, null);
      const dispose = shim.render(() => solid.createComponent(fixture.TitlesSection, { form }), root);
      await tick();
      const row = byMark(root, "summaries.titles-fallback#none")[0];
      assert.ok(row, `${label}: the Fallback switch row is drawn`);
      const sw = findAll(row, (n) => n.tag === "input")[0]!;
      assert.ok(sw, `${label}: the Fallback switch is drawn`);
      const box = sw as unknown as { checked?: boolean };
      // Off -> on.
      box.checked = true;
      fireBubble(sw, handlerNames("onChange"), { type: "change" });
      await tick();
      assert.deepEqual(
        form.field("summaries.titles-fallback").value(),
        { backend: primary.backend, model: "", effort: "" },
        `${label}: toggling Fallback on stages fallbackFor(primary) (master SessionTitleSettings.tsx:149, delegate-form.ts:212-213)`,
      );
      const backendSelect = findAll(root, (n) => n.tag === "select" && n.id === "setting-summaries.titles-fallback-backend")[0];
      assert.equal(backendSelect?.value ?? (backendSelect?.props?.value as string | undefined), primary.backend, `${label}: the fallback picker's Backend shows the primary's backend (server order is pi-first)`);
      // On -> off gives null.
      box.checked = false;
      fireBubble(sw, handlerNames("onChange"), { type: "change" });
      await tick();
      assert.equal(form.field("summaries.titles-fallback").value(), null, `${label}: toggling Fallback off picks null`);
      // Off -> on again, choose the fallback model and effort, save: master's body with the primary's backend.
      box.checked = true;
      fireBubble(sw, handlerNames("onChange"), { type: "change" });
      await tick();
      form.field("summaries.titles-fallback").pick(pick as never);
      assert.equal(form.problem(), null, `${label}: a complete fallback holds Save`);
      assert.deepEqual(await form.save(), { status: "saved", notes: [] });
      assert.deepEqual(puts, [
        {
          version: 1,
          enabled: true,
          intervalMinutes: 5,
          quietMinutes: 5,
          primary: { ...primary },
          fallback: { ...pick },
        },
      ], `${label}: the save body matches master's toTitleSettings (fallback on the primary's backend)`);
      dispose();
      await tick();
    }
  } finally {
    cleanup();
  }
});
