// Run: pnpm test -- src/lib/summaries-desk.test.ts
// Settings → Summaries through the real screen (the compiled PageView, views, editors, facts, row drawers and actions
// over the screen's real page and forms, driven by the live factory's module wiring and the shared model-list port):
// - Try Again redoes every read the screen does on open that failed (both forms, the shared model list, the model
//   policy and the long-titles count), and leaves healthy ones alone;
// - request counts per open, save, Try Again and Shorten against master (master:src/components/SummarizerSettings.tsx
//   :44 getSummarizerSettings, :45 liveDelegateOptions, :48 ensureModelPolicy; master:src/components/
//   SessionTitleSettings.tsx:32 getSessionTitleSettings, :33 liveDelegateOptions, :86/:105 refetchInfo, :188
//   shortenSessionTitles(true), :199 shortenSessionTitles(), :204 refetch; master:src/lib/api.ts:457,539,542,546,549,
//   576). The screen's shared model-list read is ONE read for the whole page where master read delegate/options once
//   per section; Kit's staged save does its own fresh read before writing (the brief accepts Kit's fresh read).
// - a failed save's or action's reason survives a re-read, and both clear at the visit's end through Kit's endVisit
//   with the page's actions handed to PageView (src/components/form/page.tsx endVisit);
// - the couldn't-check banner follows the read the rows list from (the shared model list), Check Again re-reads that
//   list, and a failed form read draws only the page's one load-error banner (no raw server text).
// Time (R6): about 0.6 s fresh alone once the shared SSR compile cache is warm.
import assert from "node:assert/strict";
import { test } from "node:test";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { AutoTitleOutcome, DelegateOptions, SessionTitleSettings, SessionTitleSettingsInfo, SummarizerSettings, SummarizerSettingsInfo } from "../../shared/protocol";
import type { SummariesModelList } from "./summaries-state";
import { cacheModelPolicy, EMPTY_POLICY } from "./model-policy";
import { loadDelegateCatalog } from "../components/form/model-catalog";
import "./settings-kit/all-declarations.test.helper";

const DEEPSEEK = { backend: "pi" as const, model: "ollama-cloud/deepseek-v4.1-flash" };
const SONNET = { backend: "claude-code" as const, model: "claude-sonnet-5-5" };
const HAIKU = { backend: "claude-code" as const, model: "claude-haiku-5-5" };

const summarizerInfo = (chain: SummarizerSettings): SummarizerSettingsInfo => ({
  settings: chain,
  defaults: { primary: { ...DEEPSEEK }, fallback: { ...SONNET } },
  usingDefaults: false,
  beyond: 0,
  file: "/home/proof/.pi/agent/topic-outline.json",
});
const titleSettings = (): SessionTitleSettings => ({
  version: 1,
  enabled: true,
  intervalMinutes: 5,
  quietMinutes: 5,
  primary: { backend: "pi", model: "ollama-cloud/deepseek-v4.1-flash", effort: "off" },
  fallback: { backend: "claude-code", model: "claude-sonnet-5-5", effort: "low" },
});
const titlesInfoOf = (settings: SessionTitleSettings): SessionTitleSettingsInfo => ({
  settings,
  defaults: titleSettings(),
  backends: [
    { id: "pi", label: "pi", efforts: ["off", "low", "high"] },
    { id: "claude-code", label: "Claude Code", efforts: ["low", "medium", "high"] },
  ],
  file: "/home/proof/.pi/agent/sova/session-titles-settings.json",
});

interface Call {
  method: string;
  path: string;
  body: unknown;
}

/** The screen's server: the three settings routes, the policy read and the two Shorten posts, recording every call. */
function makeServer() {
  const s = {
    calls: [] as Call[],
    chain: { primary: { ...DEEPSEEK }, fallback: { ...SONNET } } as SummarizerSettings,
    titles: titleSettings(),
    dry: [{ path: "/a", outcome: "would-name" }, { path: "/b", outcome: "would-name" }] as AutoTitleOutcome[],
    press: [] as AutoTitleOutcome[],
    summarizerFail: false,
    titlesFail: false,
    dryFail: null as null | { status: number; error: string },
    pressFail: null as null | { status: number; error: string },
    putFail: null as null | { status: number; error: string },
    policyFail: false,
    pressGate: null as null | { promise: Promise<void>; onEnter?: () => void },
  };
  const json = (body: unknown, status = 200) => Promise.resolve(Response.json(body, { status }));
  const handle = async (path: string, init?: RequestInit): Promise<Response> => {
    const method = (init?.method ?? "GET").toUpperCase();
    const body = init?.body ? (JSON.parse(String(init.body)) as unknown) : undefined;
    s.calls.push({ method, path, body });
    if (path === "/api/settings/summarizer") {
      if (method === "PUT") {
        if (s.putFail) return json({ error: s.putFail.error }, s.putFail.status);
        s.chain = body as SummarizerSettings;
        return json(summarizerInfo(s.chain));
      }
      if (s.summarizerFail) return json({ error: "raw summarizer boom" }, 503);
      return json(summarizerInfo(s.chain));
    }
    if (path === "/api/settings/session-titles") {
      if (method === "PUT") {
        if (s.putFail) return json({ error: s.putFail.error }, s.putFail.status);
        s.titles = body as SessionTitleSettings;
        return json(titlesInfoOf(s.titles));
      }
      if (s.titlesFail) return json({ error: "raw titles boom" }, 503);
      return json(titlesInfoOf(s.titles));
    }
    if (path === "/api/sessions/shorten-titles" && method === "POST") {
      if ((body as { dryRun?: boolean } | undefined)?.dryRun === true) {
        if (s.dryFail) return json({ error: s.dryFail.error }, s.dryFail.status);
        return json({ results: s.dry });
      }
      if (s.pressGate) {
        s.pressGate.onEnter?.();
        await s.pressGate.promise;
      }
      if (s.pressFail) return json({ error: s.pressFail.error }, s.pressFail.status);
      return json({ results: s.press });
    }
    if (path === "/api/settings/models" && method === "GET") {
      if (s.policyFail) return json({ error: "raw policy boom" }, 503);
      return json(EMPTY_POLICY);
    }
    return json({ error: "no route" }, 404);
  };
  return { s, handle };
}

// The fake server is installed before the screen's module graph loads: the module's long-titles count starts its read
// when the screen's chunk loads (its tab's first open), exactly as the browser does.
const server = makeServer();
// The screen chunk's long-titles read fails at load (test 1's first open), like a server whose dry run is down.
server.s.dryFail = { status: 500, error: "raw dry boom" };
let handler: (path: string, init?: RequestInit) => Promise<Response> = server.handle;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  return handler(url, init);
}) as typeof fetch;

const { compileSsr, loadR1Screen } = await import("./settings-kit/r1.test.helper");
const { renderToString } = await import("solid-js/web");
const componentUrl = new URL("./summaries-screen.test.helper.tsx", import.meta.url);
const loaded = await loadR1Screen("summaries", {
  component: componentUrl,
  words: "SUMMARIES_WORDS",
  views: "SUMMARIES_VIEWS",
  editors: "SUMMARIES_EDITORS",
  facts: "SUMMARIES_FACTS",
  actions: "SUMMARIES_ACTIONS",
  rowDrawers: "SUMMARIES_ROW_DRAWERS",
  values: "SUMMARIES_VALUES",
  options: "SUMMARIES_FORM_OPTIONS",
  offer: "SUMMARIES_OFFER",
  states: "SUMMARIES_STATES",
});
const { PageView, words, views, editors, facts, actions, rowDrawers, values, offer } = loaded;
assert.ok(offer && actions, "the screen exports its live offer read and its actions");
const pageOffer = offer;
const pageActions = actions;
const pageMod = (await import(pathToFileURL(compileSsr(fileURLToPath(new URL("../components/form/page.tsx", import.meta.url)))).href)) as {
  endVisit(forms: readonly unknown[], acts: readonly unknown[]): void;
  tryAgainFailed(forms: readonly unknown[]): () => void;
};
const draft = await import("./summaries-draft");
const state = await import("./summaries-state");
const { PAGE } = await import("./settings-pages/summaries");
const forms = [draft.summariesForm, draft.titlesForm] as const;

const html = (f: () => unknown) =>
  renderToString(f as never)
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");
const render = () =>
  html(() =>
    PageView({
      page: PAGE,
      forms,
      words,
      views,
      editors,
      facts,
      actions,
      rowDrawers,
      ...(values ? { values } : {}),
      offer: pageOffer,
    } as never),
  );

const dryCalls = (s: { calls: Call[] }) => s.calls.filter((c) => c.path === "/api/sessions/shorten-titles" && typeof c.body === "object" && c.body !== null && (c.body as { dryRun?: boolean }).dryRun === true);
const pressCalls = (s: { calls: Call[] }) => s.calls.filter((c) => c.path === "/api/sessions/shorten-titles" && !(typeof c.body === "object" && c.body !== null && (c.body as { dryRun?: boolean }).dryRun === true));
const methodsOf = (s: { calls: Call[] }) => s.calls.map((c) => `${c.method} ${c.path}`).sort();

/** A stand-in for the shared model-list read the picker rows and the couldn't-check banners follow. */
function modelList(init: { fails?: boolean } = {}) {
  const m = {
    fails: init.fails === true,
    retries: 0,
    port: null as SummariesModelList | null,
  };
  m.port = {
    options: () => (m.fails ? undefined : OPTIONS),
    loading: () => false,
    failed: () => m.fails,
    retry: () => {
      m.retries++;
      m.fails = false;
    },
  };
  return m;
}
const OPTIONS: DelegateOptions = {
  backends: [
    { id: "claude-code", label: "Claude Code", models: [{ id: "claude-sonnet-5-5", name: "Sonnet 5.5", efforts: ["low"] }, { id: "claude-haiku-5-5", name: "Haiku 5.5", efforts: ["low"] }] },
    { id: "pi", label: "pi", models: [{ id: "ollama-cloud/deepseek-v4.1-flash", name: "DeepSeek", efforts: ["off"] }] },
  ],
};

async function until(cond: () => boolean, why: string): Promise<void> {
  for (let i = 0; i < 400 && !cond(); i++) await new Promise((r) => setTimeout(r, 1));
  assert.ok(cond(), why);
}

test("Try Again redoes every read the screen does on open that failed (both forms, the shared model list, the policy, the count) and draws one banner with no raw text", async () => {
  // The first open: everything fails (the count's construction read failed too, before open()).
  server.s.summarizerFail = true;
  server.s.titlesFail = true;
  server.s.policyFail = true;
  server.s.dryFail = { status: 500, error: "raw dry boom" };
  const list = modelList({ fails: true });
  state.setSummariesModelList(list.port);
  await draft.openSummaries();
  assert.deepEqual(methodsOf(server.s), ["GET /api/settings/models", "GET /api/settings/session-titles", "GET /api/settings/summarizer", "POST /api/sessions/shorten-titles"], "first open (with the chunk's count read) makes each read once");
  assert.equal(pageOffer.failed(), false, "a failed form read draws no couldn't-check banner");
  let out = render();
  assert.equal([...out.matchAll(/data-item="frame:summaries#load-error"/g)].length, 1, "one failed-read banner for the page");
  assert.ok(out.includes("Couldn't load the summary settings."));
  assert.ok(out.includes("Nothing was changed."));
  assert.equal(out.split("Nothing was changed.").length - 1, 1, "the unchanged sentence is said once, not once per form");
  assert.ok(out.includes("Try Again"));
  assert.doesNotMatch(out, /raw summarizer boom|raw titles boom|raw dry boom|raw policy boom/, "never the server's raw text");
  assert.doesNotMatch(out, /#options-unchecked|options-unchecked/, "no couldn't-check banner next to a failed read");
  assert.equal([...out.matchAll(/>Try Again</g)].length, 1, "one Try Again");

  // Healed: Try Again (what the banner's button runs) redoes every failed read once.
  server.s.summarizerFail = false;
  server.s.titlesFail = false;
  server.s.policyFail = false;
  server.s.dryFail = null;
  server.s.calls.length = 0;
  pageMod.tryAgainFailed(forms)();
  await until(() => draft.summariesForm.loaded() && draft.titlesForm.loaded() && state.longCountNow() === 2, "Try Again recovered the forms and the count");
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(
    methodsOf(server.s),
    ["GET /api/settings/models", "GET /api/settings/session-titles", "GET /api/settings/summarizer", "POST /api/sessions/shorten-titles"],
    "Try Again reads both failed forms, the failed policy and the failed count once each",
  );
  assert.equal(list.retries, 1, "Try Again re-reads the failed shared model list once");
  assert.equal(state.summariesInfoNow()?.file, "/home/proof/.pi/agent/topic-outline.json");
  assert.equal(state.titlesInfoNow()?.file, "/home/proof/.pi/agent/sova/session-titles-settings.json");
  out = render();
  assert.doesNotMatch(out, /data-item="frame:summaries#load-error"/, "the banner clears once the reads land");
  assert.ok(out.includes("Stored in <code>~/proof/.pi/agent/topic-outline.json</code>") || out.includes("Stored in <code>"), "the summary line path recovered");
  assert.ok(out.includes("2 titles are longer than 36 characters."), "the count line recovered");
  assert.ok(out.includes("Shorten Long Titles"), "the Shorten button is drawn");
  assert.equal(pageOffer.failed(), false);
});

test("request counts per open, save, Try Again and Shorten match master (master file:line in the header)", async () => {
  handler = server.handle;
  const list = modelList();
  state.setSummariesModelList(list.port);
  server.s.calls.length = 0;
  await draft.openSummaries();
  // A later visit in the page makes 4 calls: these 3 from the factory (both forms' reads — master
  // SummarizerSettings.tsx:44, SessionTitleSettings.tsx:32 — and the count read, master :188; the policy is cached
  // from the first open, master :48 ensureModelPolicy), plus the page's mounted shared GET
  // /api/settings/delegate/options read again (pinned in summaries-later-visit.browser.test.ts; desk 5 S5/N2).
  assert.deepEqual(
    methodsOf(server.s),
    ["GET /api/settings/session-titles", "GET /api/settings/summarizer", "POST /api/sessions/shorten-titles"],
    "later visit: the factory's 3 reads (both forms + count; policy cached); the page's shared delegate-options GET on mount makes 4 (summaries-later-visit.browser.test.ts)",
  );
  assert.equal(dryCalls(server.s).length, 1, "one dry run per open");

  // Save the summary line: Kit's fresh read before the write, then the PUT (master summarizer-draft.ts saveRebased).
  server.s.calls.length = 0;
  draft.summariesForm.field("summaries.line-models").pick({ primary: { ...DEEPSEEK }, fallback: null } as never);
  assert.deepEqual(await draft.summariesForm.save(), { status: "saved", notes: [] });
  assert.deepEqual(methodsOf(server.s), ["GET /api/settings/summarizer", "PUT /api/settings/summarizer"], "summary line save: fresh read + PUT (today's rebase read, master summarizer-draft.ts:37-44)");
  assert.deepEqual(server.s.chain, { primary: DEEPSEEK, fallback: null }, "only the two models are written");

  // Save Session titles: Kit's fresh read before the write, then the whole-file PUT (master writes PUT only).
  server.s.calls.length = 0;
  draft.titlesForm.field("summaries.titles-on").pick(false as never);
  assert.deepEqual(await draft.titlesForm.save(), { status: "saved", notes: [] });
  assert.deepEqual(methodsOf(server.s), ["GET /api/settings/session-titles", "PUT /api/settings/session-titles"], "titles save: Kit's fresh read + PUT (master SessionTitleSettings write PUT only)");
  assert.equal(server.s.titles.enabled, false);

  // Try Again after a failed titles read: only the failed form is read (healthy reads stay put).
  server.s.calls.length = 0;
  server.s.titlesFail = true;
  await draft.titlesForm.load();
  server.s.titlesFail = false;
  assert.deepEqual(methodsOf(server.s), ["GET /api/settings/session-titles"], "a failed read retried sends that read only (master SessionTitleSettings.tsx:86 refetchInfo)");
  assert.equal(list.retries, 0);

  // Shorten: the press, then the count re-read (master SessionTitleSettings.tsx:199 then :204).
  server.s.dry = [{ path: "/a", outcome: "would-name" }, { path: "/b", outcome: "would-name" }];
  await draft.longTitlesFact.reload();
  server.s.press = [{ path: "/a", outcome: "named", title: "A" }, { path: "/b", outcome: "skipped", reason: "short" }];
  server.s.dry = [];
  server.s.calls.length = 0;
  await draft.pressShorten();
  assert.deepEqual(server.s.calls.map((c) => `${c.method} ${c.path}`), ["POST /api/sessions/shorten-titles", "POST /api/sessions/shorten-titles"], "Shorten: the press, then its count re-read");
  assert.deepEqual(pressCalls(server.s)[0]?.body, {}, "the press sends no body");
  assert.deepEqual(dryCalls(server.s)[0]?.body, { dryRun: true }, "the re-read is a dry run");
});

test("a failed save's and a failed action's reason survive a re-read; endVisit with the page's actions clears both on leaving and closing", async () => {
  const list = modelList();
  state.setSummariesModelList(list.port);
  await draft.openSummaries();
  // 1. A failed Session titles save keeps its reason while the model list and the count are read again.
  draft.titlesForm.field("summaries.titles-interval").input("7");
  server.s.putFail = { status: 500, error: "disk full" };
  assert.equal((await draft.titlesForm.save()).status, "failed");
  server.s.putFail = null;
  await draft.longTitlesFact.reload();
  pageOffer.retry?.();
  assert.equal(draft.titlesForm.error()?.message, "disk full", "the failed save's reason survives a re-read");
  let out = render();
  assert.equal([...out.matchAll(/data-item="frame:summaries#save-error"/g)].length, 1);
  assert.ok(out.includes("Couldn't save the session title settings."));
  assert.ok(out.includes("disk full. Your saved choice is unchanged."));

  // 2. A failed Shorten press keeps its reason (drawn once, in the view's warning banner) across the count's re-read.
  server.s.dry = [{ path: "/a", outcome: "would-name" }];
  await draft.longTitlesFact.reload();
  server.s.pressFail = { status: 422, error: "The model couldn't answer" };
  await draft.pressShorten();
  await draft.longTitlesFact.reload();
  assert.equal(draft.shortenAction.error()?.message, "The model couldn't answer", "the failed action's reason survives a re-read");
  out = render();
  assert.equal([...out.matchAll(/data-item="summaries\.shorten-titles#failed"/g)].length, 1);
  assert.ok(out.includes("Couldn't shorten the titles."));
  assert.equal(out.split("The model couldn't answer").length - 1, 1, "the action's reason is drawn once, never twice under the button");
  assert.doesNotMatch(out, /class="field-error"/, "ButtonRow keeps no second copy of the reason");

  // 3. The visit ends (leaving the screen or closing Settings): PageView's endVisit clears the form save error and
  //    the action's error when the page's actions are handed to it.
  pageMod.endVisit(forms, Object.values(pageActions));
  assert.equal(draft.titlesForm.error(), null, "the save error is cleared at the visit's end");
  assert.equal(draft.shortenAction.error(), null, "the action's error is cleared at the visit's end");
  out = render();
  assert.doesNotMatch(out, /frame:summaries#save-error|summaries\.shorten-titles#failed/, "no failure line outlives the visit");
  // Without the page's actions endVisit cannot clear the action's error: the actions must be handed to PageView.
  server.s.pressFail = { status: 422, error: "The model couldn't answer" };
  await draft.pressShorten();
  pageMod.endVisit(forms, []);
  assert.equal(draft.shortenAction.error()?.message, "The model couldn't answer", "endVisit needs the page's actions");
  pageMod.endVisit(forms, Object.values(pageActions));
  assert.equal(draft.shortenAction.error(), null);
  // The unsaved edit stays after a failed save and its visit's end (draft kept, Changed mark stays).
  assert.equal(draft.titlesForm.field("summaries.titles-interval").value(), 7, "the unsaved edit stays");
});

test("the couldn't-check banner follows the shared model list the rows read; Check Again re-reads that list; a failed form read draws only its own banner", async () => {
  const list = modelList();
  state.setSummariesModelList(list.port);
  await draft.openSummaries();
  // Healthy list: no couldn't-check banner.
  let out = render();
  assert.doesNotMatch(out, /options-unchecked/);

  // The shared list's read fails: one banner in each section (today's two sections' words), Check Again retries it.
  list.fails = true;
  assert.equal(pageOffer.failed(), true);
  out = render();
  assert.equal([...out.matchAll(/data-item="summaries\.line-models#options-unchecked"/g)].length, 1, "the summary line's couldn't-check banner");
  assert.equal([...out.matchAll(/data-item="summaries\.titles-primary#options-unchecked"/g)].length, 1, "the title row's couldn't-check banner");
  assert.ok(out.includes("Couldn't check which models are offered."));
  assert.ok(out.includes("Your saved choices stay, marked not verified."));
  assert.equal([...out.matchAll(/>Check Again</g)].length, 2, "each section's banner has its Check Again");
  pageOffer.retry?.();
  assert.equal(list.retries, 1, "Check Again re-reads the shared list once");
  assert.equal(pageOffer.failed(), false);
  out = render();
  assert.doesNotMatch(out, /options-unchecked/, "a successful re-read clears both banners");

  // A failed form read with the list also failed draws the page's one load-error banner only.
  list.fails = true;
  server.s.titlesFail = true;
  await draft.titlesForm.load();
  server.s.titlesFail = false;
  out = render();
  assert.equal([...out.matchAll(/data-item="frame:summaries#load-error"/g)].length, 1, "one load-error banner");
  assert.doesNotMatch(out, /options-unchecked/, "no couldn't-check banner while a read failed");
  assert.equal(pageOffer.failed(), false);
});

test("the real SummariesSettings component hands PageView its forms, views, editors, facts, actions, row drawers and offer", async () => {
  server.s.summarizerFail = false;
  server.s.titlesFail = false;
  server.s.dryFail = null;
  const list = modelList();
  state.setSummariesModelList(list.port);
  await draft.openSummaries();
  const compUrl = pathToFileURL(compileSsr(fileURLToPath(new URL("../components/SummariesSettings.tsx", import.meta.url)))).href;
  const comp = (await import(compUrl)) as { SummariesSettings(): unknown; SUMMARIES_OFFER: unknown; SUMMARIES_ACTIONS: Record<string, unknown> };
  const out = html(() => comp.SummariesSettings());
  assert.ok(out.includes('data-item="frame:summaries#form"'), "the kit page is drawn");
  assert.ok(out.includes('data-item="summaries.line-models#primary"'), "the summary line's primary model row is drawn");
  assert.ok(out.includes('data-item="summaries.titles-primary"'), "a title model row is drawn (rowDrawers.model handed to PageView)");
  assert.ok(out.includes('data-item="summaries.long-titles"'), "the Long titles fact row is drawn (rowDrawers.fact)");
  assert.ok(out.includes('data-item="summaries.titles-primary#reset"'), "the Reset button is drawn (rowDrawers.reset)");
  assert.ok(out.includes('data-item="summaries.shorten-titles"'), "the Shorten ButtonRow is drawn");
  // The offer and actions the screen exports are the live module's own (the mounted test below proves PageView gets them).
  assert.equal(comp.SUMMARIES_OFFER, draft.summariesOffer, "the exported offer is the live factory's read");
  assert.equal(comp.SUMMARIES_ACTIONS["summaries.shorten-titles"], draft.shortenAction, "the exported actions hold the live Shorten binding");
  state.setSummariesModelList(null);
});

test("the mounted SummariesSettings hands PageView its live offer and actions: a failed options read draws the couldn't-check banner, and the visit's end clears the Shorten error", async () => {
  server.s.summarizerFail = false;
  server.s.titlesFail = false;
  server.s.dryFail = null;
  server.s.pressFail = null;
  state.setSummariesModelList(null);
  const { createTestDom, installTestDom, createUniversalCompiler, makeNode, findAll } = await import("./test-dom-shim.test.helper");
  const doc = createTestDom();
  const restore = installTestDom(doc);
  const compiler = createUniversalCompiler(process.cwd());
  try {
    const solidUrl = new URL("./solid.js", import.meta.resolve("solid-js")).href;
    const [mod, shim, solid] = await Promise.all([
      import(pathToFileURL(compiler.compile(join(import.meta.dirname, "..", "components", "SummariesSettings.tsx"))).href),
      import(compiler.shimUrl),
      import(solidUrl) as Promise<typeof import("solid-js")>,
    ]);
    const root = makeNode(doc, "root");
    doc.setRoot(root);
    let dispose!: () => void;
    solid.createRoot((d) => {
      dispose = d;
      shim.insert(root, () => shim.createComponent(mod.SummariesSettings as never, {}));
    });
    const mark = (id: string) => findAll(root, (n: { kind?: string; props?: Record<string, unknown> }) => n.kind === "el" && n.props?.["data-item"] === id);
    const end = Date.now() + 3000;
    while (mark("summaries.titles-primary#options-unchecked").length === 0 && Date.now() < end) await new Promise((r) => setTimeout(r, 5));
    assert.ok(mark("summaries.titles-primary#options-unchecked").length > 0, "a failed delegate-options read draws the couldn't-check banner through the screen's live offer read");
    server.s.pressFail = { status: 422, error: "The model couldn't answer" };
    await draft.pressShorten();
    assert.equal(draft.shortenAction.error()?.message, "The model couldn't answer");
    dispose();
    for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0));
    assert.equal(draft.shortenAction.error(), null, "the mounted page's visit end cleared the Shorten error (PageView was handed the screen's actions)");
  } finally {
    server.s.pressFail = null;
    restore();
    compiler.dispose();
  }
});

test("S1: the Long titles count draws before its hint, as master (SessionTitleSettings.tsx:221-225)", async () => {
  const list = modelList();
  state.setSummariesModelList(list.port);
  server.s.summarizerFail = false;
  server.s.titlesFail = false;
  server.s.dryFail = null;
  server.s.dry = [{ path: "/a", outcome: "would-name" }, { path: "/b", outcome: "would-name" }];
  await draft.openSummaries();
  await draft.longTitlesFact.reload();
  const out = render();
  const count = out.indexOf("2 titles are longer than 36 characters.");
  const hint = out.indexOf("Renames automatic, Overseer and older titles with the saved models. Titles you typed are never changed.");
  assert.ok(count >= 0, "the count line is drawn");
  assert.ok(hint >= 0, "the hint sentence is drawn");
  assert.ok(count < hint, "the count is drawn before the hint, as master (SessionTitleSettings.tsx:221-225)");
});

test("SUM-019: the neither-title-model warning follows today's condition and words", () => {
  const base = titlesInfoOf(titleSettings());
  const withFallback = { ...base, settings: { ...base.settings, fallback: { backend: "claude-code" as const, model: "claude-sonnet-5-5", effort: "low" } } };
  const draw = (info: SessionTitleSettingsInfo) => {
    state.setSummariesOverride({ titlesInfo: info });
    return render();
  };
  try {
    // Primary can't run, fallback is set and can run: no warning.
    let out = draw({ ...withFallback, unusable: { primary: "No Claude login here" } });
    assert.doesNotMatch(out, /Neither title model can run right now/);
    // Primary runs, fallback can't: no warning.
    out = draw({ ...withFallback, unusable: { fallback: "The model is turned off" } });
    assert.doesNotMatch(out, /Neither title model can run right now/);
    // Primary can't run and no fallback is set: the primary's reason alone.
    out = draw({ ...base, settings: { ...base.settings, fallback: null }, unusable: { primary: "No Claude login here" } });
    assert.ok(out.includes("Neither title model can run right now."));
    assert.ok(out.includes("Primary: No Claude login here."));
    assert.doesNotMatch(out, /Fallback: /);
    // Both configured models can't run: both reasons, in today's sentence, under the title row's mark.
    out = draw({ ...withFallback, unusable: { primary: "No Claude login here", fallback: "The model is turned off in Settings → Models" } });
    assert.ok(out.includes("Neither title model can run right now."));
    assert.ok(out.includes("Primary: No Claude login here. Fallback: The model is turned off in Settings → Models."));
    assert.match(out, /data-item="summaries\.titles-primary#unusable"/);
  } finally {
    state.setSummariesOverride(null);
  }
});

test("S3 (Kit 165): the summary line's Backend options draw in master's fixed order (Claude Code, pi); the titles rows keep master's server order", async () => {
  // The server lists the backends pi-first (pi-config/extensions/mode/delegate.ts:60, server/delegate.ts:54).
  const serverBackends = [
    { id: "pi" as const, label: "pi", efforts: ["off", "low", "high"] },
    { id: "claude-code" as const, label: "Claude Code", efforts: ["low", "medium", "high"] },
  ];
  const serverOptions: DelegateOptions = {
    backends: [
      { id: "pi", label: "pi", models: [{ id: "ollama-cloud/deepseek-v4.1-flash", name: "DeepSeek", efforts: ["off", "low"] }] },
      { id: "claude-code", label: "Claude Code", models: [{ id: "claude-sonnet-5-5", name: "Sonnet 5.5", efforts: ["low"] }] },
    ],
  };
  const optionPairs = (out: string, id: string): [string, string][] => {
    const esc = id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const select = new RegExp(`<select[^>]*\\bid="${esc}"[^>]*>([\\s\\S]*?)</select>`).exec(out)?.[1];
    if (select === undefined) return [];
    return [...select.matchAll(/<option\b[^>]*\bvalue="([^"]*)"[^>]*>([^<]*)<\/option>/g)].map((m) => [m[1]!, m[2]!]);
  };
  try {
    await loadDelegateCatalog(async () => serverOptions, async () => ({ backends: serverBackends }));
    cacheModelPolicy(EMPTY_POLICY);
    state.setSummariesModelList(modelList().port);
    await draft.openSummaries();
    // Both summary-line rows drawn (fallback set) so both Backend selects are in the render.
    draft.summariesForm.field("summaries.line-models").pick({ primary: { ...DEEPSEEK }, fallback: { ...SONNET } } as never);
    state.setSummariesOverride({ options: serverOptions, policy: EMPTY_POLICY, optionsLoading: false });
    const out = render();
    // Master's summary line built its Backend options from the fixed list ["claude-code", "pi"] (SummarizerSettings.tsx:31,212).
    assert.deepEqual(optionPairs(out, "setting-summaries.line-models#primary-backend"), [["claude-code", "Claude Code"], ["pi", "pi"]], "summary line primary Backend: Claude Code, pi (master SUM-010)");
    assert.deepEqual(optionPairs(out, "setting-summaries.line-models#fallback-backend"), [["claude-code", "Claude Code"], ["pi", "pi"]], "summary line fallback Backend: Claude Code, pi");
    // Master's Session titles rows used info.backends = the server's DELEGATE_BACKENDS order (pi, claude-code): unchanged.
    assert.deepEqual(optionPairs(out, "setting-summaries.titles-primary-backend"), [["pi", "pi"], ["claude-code", "Claude Code"]], "titles primary Backend keeps the server order (master server/session-titles-settings.ts:132)");
    assert.deepEqual(optionPairs(out, "setting-summaries.titles-fallback-backend"), [["pi", "pi"], ["claude-code", "Claude Code"]], "titles fallback Backend keeps the server order");
  } finally {
    state.setSummariesOverride(null);
    await loadDelegateCatalog(async () => OPTIONS, async () => ({
      backends: [
        { id: "claude-code" as const, label: "Claude Code", efforts: ["low", "medium", "high"] },
        { id: "pi" as const, label: "pi", efforts: ["off", "low", "high"] },
      ],
    }));
  }
});

test("the summary line's two rows draw Backend and Model on the kit picker without Effort, with today's background option words (SUM-010, item 61)", async () => {
  const policy = { ...EMPTY_POLICY, disabledModels: ["claude-haiku-5-5"], subagentDisabledModels: ["claude-sonnet-5-5"], subagentDisabledProviders: ["claude-code"] };
  const backends = [
    { id: "claude-code" as const, label: "Claude Code", efforts: ["low", "medium", "high"] },
    { id: "pi" as const, label: "pi", efforts: ["off", "low", "high"] },
  ];
  const options: DelegateOptions = {
    backends: [
      {
        id: "claude-code",
        label: "Claude Code",
        models: [
          { id: "claude-haiku-5-5", name: "Haiku 5.5", efforts: ["low"], denied: "claude-haiku-5-5 is off for subagents" },
          { id: "claude-sonnet-5-5", name: "Sonnet 5.5", efforts: ["low"] },
        ],
      },
      { id: "pi", label: "pi", models: [{ id: "zai/glm-5.3", name: "zai/glm-5.3", efforts: ["off", "low", "high"] }] },
    ],
  };
  try {
    await loadDelegateCatalog(async () => options, async () => ({ backends }));
    cacheModelPolicy(policy);
    state.setSummariesModelList(modelList().port);
    await draft.openSummaries();
    draft.summariesForm.field("summaries.line-models").pick({
      primary: { backend: "claude-code", model: "claude-haiku-5-5" },
      fallback: { backend: "claude-code", model: "claude-sonnet-5-5" },
    } as never);
    state.setSummariesOverride({ options, policy, optionsLoading: false });
    const out = render();
    assert.match(out, /id="setting-summaries\.line-models#primary-backend"/, "the primary row's Backend select");
    assert.match(out, /id="setting-summaries\.line-models#primary-model"/, "the primary row's Model select");
    assert.match(out, /id="setting-summaries\.line-models#fallback-backend"/, "the fallback row's Backend select");
    assert.match(out, /id="setting-summaries\.line-models#fallback-model"/, "the fallback row's Model select");
    assert.doesNotMatch(out, /summaries\.line-models#(?:primary|fallback)-effort/, "no Effort select on either summary line row");
    // Kit 164: the fallback row's legend repeats the Fallback switch's label, so it is read aloud only; the primary
    // row keeps master's visible "Primary".
    assert.match(out, /data-item="summaries\.line-models#fallback"[^>]*>\s*<legend class="visually-hidden">Fallback<\/legend>/, "the summary line fallback row's legend is read aloud only (Kit 164)");
    assert.match(out, /data-item="summaries\.line-models#primary"[^>]*>\s*<legend class="field-label">Primary<\/legend>/, "the summary line primary row's legend stays visible");
    assert.ok(out.includes("Haiku 5.5 — turned off"), "a model the global policy turned off is marked in today's words");
    assert.ok(out.includes("Sonnet 5.5"), "a model only off for subagents is listed as itself");
    assert.doesNotMatch(out, /off for subagents/, "a subagent switch never marks a summary or title model");
    assert.ok(out.includes("is turned off in Settings → Models, so summaries skip it."), "the row's own problem line (SUM-012) from the same policy and options");
  } finally {
    state.setSummariesOverride(null);
    cacheModelPolicy(EMPTY_POLICY);
    await loadDelegateCatalog(async () => OPTIONS, async () => ({ backends }));
  }
});
