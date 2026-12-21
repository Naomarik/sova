// Run: pnpm test -- src/lib/summaries-later-visit.browser.test.ts
// S5 (desk 5 N2): a later visit to Summaries makes 4 requests in the page: both forms' reads, the on-open count read
// and the shared GET /api/settings/delegate/options again (the shared resource is disposed with its last owner and the
// next mount reads afresh — src/lib/claude-catalog.browser.test.ts). The policy GET (cached by ensureModelPolicy,
// master src/components/SummarizerSettings.tsx:48) and Kit's GET /api/settings/delegate (the worker rows' backend
// labels, cached per app session) are 0 on a later visit. Master's later visit made 5: two delegate/options reads
// (SummarizerSettings.tsx:45, SessionTitleSettings.tsx:33), both form reads (SummarizerSettings.tsx:44,
// SessionTitleSettings.tsx:32) and the count (SessionTitleSettings.tsx:188).
// Time (R6): under 0.3 s; fetch is stubbed and no server runs.
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { createRoot } from "solid-js";
import type { AutoTitleOutcome, DelegateOptions, SessionTitleSettings, SessionTitleSettingsInfo, SummarizerSettings, SummarizerSettingsInfo } from "../../shared/protocol";
import { EMPTY_POLICY } from "./model-policy";
import type { SummariesModelList } from "./summaries-state";

if (!import.meta.resolve("solid-js").endsWith("/dist/solid.js")) throw new Error("run with --conditions=browser");

const DEEPSEEK = { backend: "pi" as const, model: "ollama-cloud/deepseek-v4.1-flash" };
const SONNET = { backend: "claude-code" as const, model: "claude-sonnet-5-5" };
const OPTIONS: DelegateOptions = {
  backends: [
    { id: "pi", label: "pi", models: [{ id: "ollama-cloud/deepseek-v4.1-flash", name: "DeepSeek", efforts: ["off"] }] },
    { id: "claude-code", label: "Claude Code", models: [{ id: "claude-sonnet-5-5", name: "Sonnet 5.5", efforts: ["low"] }] },
  ],
};
const summarizerInfo = (): SummarizerSettingsInfo => ({
  settings: { primary: { ...DEEPSEEK }, fallback: { ...SONNET } } satisfies SummarizerSettings,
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
const titlesInfo = (): SessionTitleSettingsInfo => ({
  settings: titleSettings(),
  defaults: titleSettings(),
  backends: [
    { id: "pi", label: "pi", efforts: ["off", "low", "high"] },
    { id: "claude-code", label: "Claude Code", efforts: ["low", "medium", "high"] },
  ],
  file: "/home/proof/.pi/agent/sova/session-titles-settings.json",
});

let calls: { method: string; path: string }[] = [];
let dry: AutoTitleOutcome[] = [{ path: "/a", outcome: "would-name" }, { path: "/b", outcome: "would-name" }];
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  const method = (init?.method ?? "GET").toUpperCase();
  calls.push({ method, path: url });
  if (url === "/api/settings/delegate/options") return Response.json(OPTIONS);
  if (url === "/api/settings/models") return Response.json(EMPTY_POLICY);
  if (url === "/api/settings/summarizer") return Response.json(summarizerInfo());
  if (url === "/api/settings/session-titles") return Response.json(titlesInfo());
  if (url === "/api/sessions/shorten-titles" && method === "POST") return Response.json({ results: dry });
  return Response.json({ error: "no route" }, { status: 404 });
}) as typeof fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

// The screen's module graph loads when its tab first opens: the long-titles count starts its read here.
const draft = await import("./summaries-draft");
const state = await import("./summaries-state");
const { liveDelegateOptions } = await import("./claude-catalog");

let dispose: (() => void) | undefined;
/** The page's mount: its shared delegate-options resource, handed to the screen's model-list port. */
function mount() {
  let resource: ReturnType<typeof liveDelegateOptions> | undefined;
  createRoot((d) => {
    dispose = d;
    resource = liveDelegateOptions();
    const [options, { refetch }] = resource;
    const port: SummariesModelList = {
      options: () => (options.error !== undefined ? undefined : options()),
      loading: () => options.loading,
      failed: () => options.error !== undefined,
      retry: () => void refetch(),
    };
    state.setSummariesModelList(port);
  });
  return resource!;
}
async function until(cond: () => boolean, why: string): Promise<void> {
  for (let i = 0; i < 400 && !cond(); i++) await new Promise((r) => setTimeout(r, 1));
  assert.ok(cond(), why);
}

test("a later visit makes 4 requests: both forms, the count and the shared delegate-options list read again", async () => {
  // First visit: the shared list and the policy are read once, with the forms and the chunk's own count read.
  const first = mount();
  await draft.openSummaries();
  await until(() => first[0].state === "ready", "the first mount's shared list read settled");
  assert.ok(calls.some((c) => c.path === "/api/settings/delegate/options"), "the first visit reads the shared delegate-options list");
  assert.ok(calls.some((c) => c.path === "/api/settings/models"), "the first visit reads the model policy");
  dispose!();
  dispose = undefined;
  state.setSummariesModelList(null);
  await new Promise((r) => setTimeout(r, 0));

  // Later visit (Settings closed and opened again): the shared list is read again; policy and Kit's /delegate stay cached.
  calls = [];
  dry = [{ path: "/a", outcome: "would-name" }, { path: "/b", outcome: "would-name" }];
  const again = mount();
  await draft.openSummaries();
  await until(() => again[0].state === "ready", "the later mount's shared list read settled");
  await until(() => state.longCountNow() === 2, "the later visit's count landed");
  assert.deepEqual(
    calls.map((c) => `${c.method} ${c.path}`).sort(),
    ["GET /api/settings/delegate/options", "GET /api/settings/session-titles", "GET /api/settings/summarizer", "POST /api/sessions/shorten-titles"],
    "a later visit: 4 calls, with the shared delegate-options list read again (desk 5 S5/N2)",
  );
  assert.equal(calls.filter((c) => c.path === "/api/settings/models").length, 0, "the policy stays cached across visits");
  dispose!();
  dispose = undefined;
  state.setSummariesModelList(null);
});
