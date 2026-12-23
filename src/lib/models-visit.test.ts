// Run: pnpm test -- src/lib/models-visit.test.ts
// Settings → Models' visit end and page wiring: a failed save's reason is cleared by Kit's endVisit (the page's
// two declared actions handed alongside the forms), a failed action's reason in the screen's own state clears when
// the screen is left and reopened, and ModelsPanel hands both actions and the list row drawer to PageView.
// Time (R6): 0.7-3.2 s fresh at load 49-77 (under the 5 s ceiling); cause: importing Kit's PageView through the SSR
// compiler (align-card-ssr, no shared cache between processes) once per run; the live factory itself is plain cells
// and a fake server.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { FireworksCheckStatus, ModelCheckStatus, ModelInfo } from "../../shared/protocol";
import type { ProviderLimitsInfo } from "../../shared/provider-limits";
import type { Transport } from "../../shared/settings-kit";
import { createModelsLive } from "./models-live";
import { modelsLiveState, resetModelsState } from "./models-state";
import { plainCells } from "./settings-kit/cells";
import "./settings-kit/all-declarations.test.helper";

// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const { endVisit } = (await importSsr(new URL("../components/form/page.tsx", import.meta.url), (s: string) => import.meta.resolve(s))) as {
  endVisit(forms: readonly import("../../shared/settings-kit").FormBinding<any>[], actions?: readonly import("../../shared/settings-kit").PageAction[]): void;
};

const NOW = 1_700_000_000_000;
const MODEL: ModelInfo = { ref: "ollama-cloud/known", provider: "ollama-cloud", id: "known", favorite: false, thinkingLevels: ["off"] };
const POLICY = { disabledProviders: [], disabledModels: [], subagentDisabledProviders: [], subagentDisabledModels: [] };
const LIMITS: ProviderLimitsInfo = { limits: { zai: 5, "ollama-cloud": 10 }, defaults: { zai: 5, "ollama-cloud": 10 }, stored: false, lowered: {}, min: 1, max: 999, file: "/home/proof/limits.json" };
const CHECK: ModelCheckStatus = { provider: "ollama-cloud", enabled: true, checking: false, newModels: [] };
const FW: FireworksCheckStatus = { provider: "fireworks", enabled: true, checking: false, hasKey: true, models: [] };
const KEYS = { rows: [], others: [], revealAllowed: false, meshSharesLogins: false, signIns: { claude: true, openai: false } };
const CLAUDE = { device: { id: "local", label: "This device" }, logins: [], elsewhere: [], flow: null };

function fakeServer() {
  const s = { policyPutFail: null as string | null, checkPostFail: null as string | null, fireworksPostFail: null as string | null };
  const json = (body: unknown, status = 200) => Response.json(body, { status });
  const t: Transport = async (path, req) => {
    const method = req?.method ?? "GET";
    const body = req?.body ? (JSON.parse(String(req.body)) as unknown) : undefined;
    if (path === "/api/settings/models") return s.policyPutFail && method === "PUT" ? json({ error: s.policyPutFail }, 500) : json(method === "PUT" ? body : POLICY);
    if (path === "/api/settings/provider-limits") return json(LIMITS);
    if (path === "/api/settings/model-instructions") return json({ models: {} });
    if (path === "/api/models") return json([MODEL]);
    if (path === "/api/settings/models/check") return s.checkPostFail && method === "POST" ? json({ error: s.checkPostFail }, 500) : json(CHECK);
    if (path === "/api/settings/models/check/fireworks") return s.fireworksPostFail && method === "POST" ? json({ error: s.fireworksPostFail }, 500) : json(FW);
    if (path === "/api/settings/accounts/keys") return json(KEYS);
    if (path === "/api/claude/accounts") return json(CLAUDE);
    return json({ error: "no route" }, 404);
  };
  return { s, t };
}

test("visit end: Kit's endVisit with the page's actions clears a failed save's reason; leaving and reopening clears the screen's action reasons", async () => {
  resetModelsState();
  const { s, t } = fakeServer();
  const live = createModelsLive({ transport: t, cells: plainCells, join: () => {}, now: () => NOW, setTimer: () => 0, clearTimer: () => {} });
  await live.open();

  // A failed save's reason, and a failed action's reason in the screen's own state.
  live.policyForm.part("models.providers-off" as never, (await import("./models-parts")).providerOffSpec("zai") as never).pick(false);
  s.policyPutFail = "disk full";
  assert.equal((await live.policyForm.save()).status, "failed");
  assert.equal(live.policyForm.error()?.message, "disk full");
  s.checkPostFail = "ollama unreachable";
  await live.checkOllamaAction.press(() => Promise.resolve(false));
  assert.equal(modelsLiveState.checkError(), "ollama unreachable");
  s.fireworksPostFail = "Fireworks is down";
  await live.checkFireworksAction.press(() => Promise.resolve(false));
  assert.equal(modelsLiveState.fireworksAskError(), "Fireworks is down");

  // The visit ends as PageView ends it: the forms and the page's own actions (MODELS_ACTIONS holds both bindings).
  endVisit([live.policyForm, live.limitsForm], [live.checkOllamaAction, live.checkFireworksAction]);
  assert.equal(live.policyForm.error(), null, "the failed save's reason is cleared at the visit's end");
  assert.equal(live.checkOllamaAction.error(), null);
  assert.equal(live.checkOllamaAction.asking(), null);
  assert.equal(live.checkFireworksAction.error(), null);
  assert.equal(live.checkFireworksAction.asking(), null);
  assert.equal(live.policyForm.dirty(), true, "the draft and its Changed mark stay (item 92)");

  // Leaving and reopening (close + open) clears the screen's own action reasons before the next render.
  live.close();
  s.checkPostFail = null;
  s.fireworksPostFail = null;
  await live.open();
  assert.equal(modelsLiveState.checkError(), null);
  assert.equal(modelsLiveState.fireworksAskError(), null);
  assert.equal(modelsLiveState.fireworksLoadError(), null);
});

test("ModelsPanel hands PageView its actions and row drawers: the SSR render draws the loaded rows and actions, and its exports hold the live bindings", async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(typeof input === "string" ? input : input instanceof URL ? input.href : input.url).split("?")[0]!;
    const method = init?.method ?? "GET";
    if (url === "/api/settings/models") return Response.json(method === "PUT" ? JSON.parse(String(init?.body)) : POLICY);
    if (url === "/api/settings/provider-limits") return Response.json(LIMITS);
    if (url === "/api/settings/model-instructions") return Response.json({ models: {} });
    if (url === "/api/models") return Response.json([MODEL]);
    if (url === "/api/settings/models/check") return Response.json(CHECK);
    if (url === "/api/settings/models/check/fireworks") return Response.json(FW);
    if (url === "/api/settings/accounts/keys") return Response.json(KEYS);
    if (url === "/api/claude/accounts") return Response.json(CLAUDE);
    return new Response("no route", { status: 404 });
  }) as typeof fetch;
  try {
    const { modelsLive } = await import("./models-draft");
    await modelsLive.open();
    const { renderToString } = await import("solid-js/web");
    const mod = (await importSsr(new URL("../components/ModelsSettings.tsx", import.meta.url), (s: string) => import.meta.resolve(s))) as {
      ModelsPanel(): unknown;
      MODELS_ACTIONS: Record<string, unknown>;
      MODELS_ROW_DRAWERS: { list?: unknown };
    };
    assert.equal(mod.MODELS_ACTIONS["models.check-ollama"], modelsLive.checkOllamaAction, "the screen's actions map holds the live Ollama check binding");
    assert.equal(mod.MODELS_ACTIONS["models.check-fireworks"], modelsLive.checkFireworksAction, "the screen's actions map holds the live Fireworks check binding");
    assert.equal(typeof mod.MODELS_ROW_DRAWERS.list, "function", "the screen's row drawers map holds the list drawer");
    const out = renderToString((() => mod.ModelsPanel()) as never)
      .replace(/ data-hk="[^"]*"/g, "")
      .replace(/<!--[\s\S]*?-->/g, "");
    assert.ok(out.includes('data-item="frame:models#form"'), "the kit page is drawn");
    assert.ok(out.includes('data-item="models.list"'), "the provider list is drawn");
    assert.ok(out.includes('data-item="models.check-ollama"'), "the Ollama check row is drawn");
    assert.ok(out.includes('data-item="models.check-fireworks"'), "the Fireworks check row is drawn");
    // The props ModelsPanel hands PageView, scoped to its PageView element and resolved through the module's own
    // bindings to the live exported values (a dropped prop or a wrong map fails; no local name is pinned).
    const ts = (await import("typescript")).default;
    const { readFileSync } = await import("node:fs");
    const { fileURLToPath } = await import("node:url");
    const file = fileURLToPath(new URL("../components/ModelsSettings.tsx", import.meta.url));
    const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const topLevel = new Map<string, import("typescript").Expression | undefined>();
    for (const st of source.statements) {
      if (!ts.isVariableStatement(st)) continue;
      for (const d of st.declarationList.declarations) if (ts.isIdentifier(d.name)) topLevel.set(d.name.text, d.initializer);
    }
    const runtimeValueOf = (name: string): unknown => {
      const seen = new Set<string>();
      let cur: string | undefined = name;
      while (cur !== undefined && !seen.has(cur)) {
        seen.add(cur);
        if (Object.hasOwn(mod, cur)) return (mod as Record<string, unknown>)[cur];
        const init = topLevel.get(cur);
        cur = init && ts.isIdentifier(init) ? init.text : undefined;
      }
      return undefined;
    };
    const pageProps: Record<string, string> = {};
    const visit = (node: import("typescript").Node): void => {
      if ((ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) && ts.isIdentifier(node.tagName) && node.tagName.text === "PageView") {
        for (const a of node.attributes.properties) {
          if (!ts.isJsxAttribute(a) || !ts.isIdentifier(a.name) || !a.initializer || !ts.isJsxExpression(a.initializer)) continue;
          const expr = a.initializer.expression;
          if (expr && ts.isIdentifier(expr)) pageProps[a.name.text] = expr.text;
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
    assert.ok(pageProps.actions && runtimeValueOf(pageProps.actions) === mod.MODELS_ACTIONS, "PageView receives the actions map holding the live bindings");
    assert.ok(pageProps.rowDrawers && runtimeValueOf(pageProps.rowDrawers) === mod.MODELS_ROW_DRAWERS, "PageView receives the row drawers map holding the list drawer");
  } finally {
    globalThis.fetch = realFetch;
  }
});
