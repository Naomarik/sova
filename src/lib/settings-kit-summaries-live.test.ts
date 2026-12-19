// Run: pnpm test -- src/lib/settings-kit-summaries-live.test.ts
// Settings → Summaries' live screen factory (src/lib/summaries-draft.ts createSummariesLive), the one code the page
// uses: its two forms and their footer join, the reads on open, the model-policy read, Delegate's offer, the Long
// titles fact, the Shorten action and its press, and the unreadable-file lock. Driven over a fake server and a fresh
// state port (plain cells, no Solid, no SSR), so breaking any live read, action or state write turns a test red
// (desk 2 V4, the Notifications N3 pattern). Time (R6): under 0.2 s warm.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { AutoTitleOutcome, DelegateOptions, SessionTitleSettings, SessionTitleSettingsInfo, SummarizerSettings, SummarizerSettingsInfo } from "../../shared/protocol";
import type { Transport } from "../../shared/settings-kit";
import { createSummariesLive, SUMMARIES_FORM_OPTIONS } from "./summaries-draft";
import { setSummariesInfo, type SummariesLiveState } from "./summaries-state";
import { SESSION_TITLES_FORM, SUMMARY_LINE_FORM } from "./settings-forms/summaries";
import { plainCells } from "./settings-kit/cells";
import "./settings-kit/all-declarations.test.helper";

const DEEPSEEK = { backend: "pi" as const, model: "ollama-cloud/deepseek-v4.1-flash" };
const SONNET = { backend: "claude-code" as const, model: "claude-sonnet-5-5" };

const OPTIONS: DelegateOptions = {
  backends: [
    { id: "claude-code", label: "Claude Code", models: [{ id: "claude-sonnet-5-5", name: "Sonnet 5.5", efforts: ["low"] }] },
    { id: "pi", label: "pi", models: [{ id: "a/b", name: "a/b", efforts: ["off"] }] },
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

/** A fresh stand-in for the screen's state port, plus a view of what was written. */
function freshState() {
  let optionsLoading = true;
  let optionsError = false;
  let options: DelegateOptions | undefined;
  let longCount: number | null = null;
  let shortening = 0;
  let shortenDone: string | null = null;
  let shortenError: string | null = null;
  const state: SummariesLiveState = {
    setOptionsLoading: (v) => void (optionsLoading = v),
    setOptionsError: (v) => void (optionsError = v),
    setDelegateOptions: (v) => void (options = v),
    setLongCount: (v) => void (longCount = v),
    setShortening: (v) => void (shortening = v),
    setShortenDone: (v) => void (shortenDone = v),
    setShortenError: (v) => void (shortenError = v),
    longCount: () => longCount,
    shortenDone: () => shortenDone,
  };
  return { state, seen: () => ({ optionsLoading, optionsError, options, longCount, shortening, shortenDone, shortenError }) };
}

interface Call {
  method: string;
  path: string;
  body: unknown;
}

/** A fake server of the screen's three routes, recording every call; the press can be held open mid-flight. */
function fakeServer(init: { dry?: AutoTitleOutcome[] | (() => AutoTitleOutcome[]); press?: AutoTitleOutcome[] } = {}) {
  const calls: Call[] = [];
  const s = {
    calls,
    dry: (init.dry ?? []) as AutoTitleOutcome[] | (() => AutoTitleOutcome[]),
    press: init.press as AutoTitleOutcome[] | undefined,
    dryFail: null as null | { status: number; error: string },
    pressFail: null as null | { status: number; error: string },
    putFail: null as null | { status: number; error: string },
    pressGate: null as null | { promise: Promise<void>; onEnter?: () => void },
  };
  const t: Transport = async (path, req) => {
    const method = req?.method ?? "GET";
    const body = req?.body ? (JSON.parse(String(req.body)) as unknown) : undefined;
    calls.push({ method, path, body });
    if (path === "/api/settings/summarizer") return Response.json(summarizerInfo());
    if (path === "/api/settings/session-titles") {
      if (method === "PUT" && s.putFail) return Response.json({ error: s.putFail.error }, { status: s.putFail.status });
      return Response.json(titlesInfo());
    }
    if (path === "/api/sessions/shorten-titles" && method === "POST") {
      if ((body as { dryRun?: boolean } | undefined)?.dryRun === true) {
        if (s.dryFail) return Response.json({ error: s.dryFail.error }, { status: s.dryFail.status });
        const results = typeof s.dry === "function" ? s.dry() : s.dry;
        return Response.json({ results });
      }
      if (s.pressGate) {
        s.pressGate.onEnter?.();
        await s.pressGate.promise;
      }
      if (s.pressFail) return Response.json({ error: s.pressFail.error }, { status: s.pressFail.status });
      return Response.json({ results: s.press ?? [] });
    }
    return new Response("no route", { status: 404 });
  };
  return { s, t };
}

/** Wait until a fact (which starts its read when made) has settled. */
async function settle(loading: () => boolean): Promise<void> {
  for (let i = 0; i < 200 && loading(); i++) await new Promise((r) => setTimeout(r, 1));
  assert.equal(loading(), false, "the fact's read settled");
}

/** Wait for a condition the fake transport's calls show. */
async function until(cond: () => boolean): Promise<void> {
  for (let i = 0; i < 200 && !cond(); i++) await new Promise((r) => setTimeout(r, 1));
  assert.ok(cond(), "the condition came true");
}

const pressCalls = (s: { calls: Call[] }) => s.calls.filter((c) => c.path === "/api/sessions/shorten-titles" && !(typeof c.body === "object" && c.body !== null && (c.body as { dryRun?: boolean }).dryRun === true));

test("live factory: open reads both forms, Delegate's offer and the model policy, joins both forms to the footer, and clears a named state", async () => {
  const { state, seen } = freshState();
  const { s, t } = fakeServer();
  const joined: string[] = [];
  let delegateReads = 0;
  let policyReads = 0;
  let resets = 0;
  const live = createSummariesLive({
    transport: t,
    cells: plainCells,
    state,
    readDelegateOptions: async () => (delegateReads++, OPTIONS),
    readPolicy: async () => (policyReads++, null),
    join: (f) => joined.push(f.label),
    reset: () => void resets++,
  });
  s.calls.length = 0; // the fact's own dry run at construction is proven below
  await live.open();
  assert.deepEqual(joined, ["Summaries", "Session titles"], "both staged forms join the footer");
  assert.equal(resets, 1, "opening clears a named state's override");
  assert.equal(delegateReads, 1, "Delegate's offer is read on open");
  assert.equal(policyReads, 1, "the model policy is read on open");
  assert.deepEqual(
    s.calls.map((c) => `${c.method} ${c.path}`).sort(),
    ["GET /api/settings/session-titles", "GET /api/settings/summarizer", "POST /api/sessions/shorten-titles"],
    "opening reads both forms' routes and the long-titles count",
  );
  assert.equal(live.summariesForm.loaded(), true);
  assert.equal(live.titlesForm.loaded(), true);
  assert.equal(live.summariesForm.label, "Summaries");
  assert.equal(live.titlesForm.label, "Session titles");
  assert.equal(seen().options, OPTIONS, "Delegate's answer lands in the state the pickers read");
  assert.equal(seen().optionsLoading, false);
  assert.equal(seen().optionsError, false);

  // A failed policy read never stops the forms or the offer from loading.
  const { state: state2, seen: seen2 } = freshState();
  const live2 = createSummariesLive({
    transport: t,
    cells: plainCells,
    state: state2,
    readDelegateOptions: async () => OPTIONS,
    readPolicy: async () => {
      throw new Error("the policy route failed");
    },
  });
  await live2.open();
  assert.equal(live2.summariesForm.loaded(), true);
  assert.equal(live2.titlesForm.loaded(), true);
  assert.equal(seen2().options, OPTIONS);
});

test("live factory: Delegate's offer reads into state, and a failed read sets the unchecked flag and keeps no server text", async () => {
  const { state, seen } = freshState();
  const { t } = fakeServer();
  let mode: "fail" | "ok" = "fail";
  const live = createSummariesLive({
    transport: t,
    cells: plainCells,
    state,
    readDelegateOptions: async () => {
      if (mode === "fail") throw new Error("The server said boom.");
      return OPTIONS;
    },
  });
  await live.loadDelegateOptions();
  assert.equal(seen().optionsError, true, "the offer is marked unchecked");
  assert.equal(seen().optionsLoading, false);
  assert.equal(seen().options, undefined);
  assert.doesNotMatch(JSON.stringify(seen()), /boom|server said/i, "the server's text is never kept for drawing");
  mode = "ok";
  await live.loadDelegateOptions();
  assert.equal(seen().options, OPTIONS);
  assert.equal(seen().optionsError, false);
  assert.equal(seen().optionsLoading, false);
});

test("live factory: the Long titles fact counts long titles, adds the press's done line, and leaves the count unknown when the dry run can't answer", async () => {
  const { state, seen } = freshState();
  const { s, t } = fakeServer({ dry: [{ path: "/a", outcome: "would-name" }, { path: "/b", outcome: "would-name" }] });
  const live = createSummariesLive({ transport: t, cells: plainCells, state });
  await settle(() => live.longTitlesFact.loading());
  assert.equal(live.longTitlesFact.text(), "2 titles are longer than 36 characters.");
  assert.equal(seen().longCount, 2);
  assert.equal(live.longTitlesFact.error(), null);
  assert.deepEqual(s.calls.at(-1), { method: "POST", path: "/api/sessions/shorten-titles", body: { dryRun: true } });
  assert.equal(s.calls.some((c) => c.path === "/api/sessions/shorten-titles" && c.body === undefined), false, "no press is sent by the count");

  state.setShortenDone("Shortened 1 of 2 titles. 1 couldn't be shortened.");
  s.dry = [];
  await live.longTitlesFact.reload();
  assert.equal(live.longTitlesFact.text(), "Shortened 1 of 2 titles. 1 couldn't be shortened. No title is longer than 36 characters.");
  assert.equal(seen().longCount, 0);

  state.setLongCount(null);
  s.dryFail = { status: 500, error: "The model couldn't answer." };
  await live.longTitlesFact.reload();
  assert.equal(live.longTitlesFact.text(), null, "a dry run that can't answer claims no line");
  assert.equal(live.longTitlesFact.error(), null, "and no failure line of its own");
  assert.equal(live.longTitlesFact.reason(), null);
  assert.equal(seen().longCount, null, "the count stays unknown");
});

test("live factory: opening the tab clears the last visit's Shorten result, running count, failure and stale offer, and re-reads the count", async () => {
  const { state, seen } = freshState();
  const { s, t } = fakeServer({
    dry: [{ path: "/a", outcome: "would-name" }, { path: "/b", outcome: "would-name" }],
    press: [{ path: "/a", outcome: "named", title: "A" }, { path: "/b", outcome: "skipped", reason: "short" }],
  });
  let offerFails = false;
  const live = createSummariesLive({
    transport: t,
    cells: plainCells,
    state,
    readDelegateOptions: async () => {
      if (offerFails) throw new Error("The server said boom.");
      return OPTIONS;
    },
  });
  await live.open();
  assert.equal(seen().longCount, 2);
  assert.equal(live.longTitlesFact.text(), "2 titles are longer than 36 characters.");
  await live.pressShorten();
  assert.equal(seen().shortenDone, "Shortened 1 of 2 titles. 1 couldn't be shortened.", "the press left its result line");
  assert.equal(seen().options, OPTIONS);

  // Closing Settings and opening it again (a fresh mount calls open): the done line and count are gone, the count
  // is read afresh, and a stale running count is cleared.
  s.dry = [{ path: "/a", outcome: "would-name" }, { path: "/b", outcome: "would-name" }, { path: "/c", outcome: "would-name" }];
  state.setShortening(3);
  await live.open();
  assert.equal(seen().shortenDone, null, "the done line doesn't survive the reopening");
  assert.equal(seen().shortening, 0, "no busy count survives the reopening");
  assert.equal(seen().shortenError, null);
  assert.equal(seen().longCount, 3, "the count is read again");
  assert.equal(live.longTitlesFact.text(), "3 titles are longer than 36 characters.", "the line is the new count alone, never the old done line");

  // A failed press's banner is gone when the tab opens again; a stale offer is cleared before the next read fails.
  s.pressFail = { status: 422, error: "The model couldn't answer." };
  await live.pressShorten();
  assert.equal(seen().shortenError, "The model couldn't answer.", "the failed press left the screen's error state");
  offerFails = true;
  s.dryFail = { status: 500, error: "The model couldn't answer." };
  await live.open();
  assert.equal(seen().shortenError, null, "the failure banner doesn't survive the reopening");
  assert.equal(seen().shortenDone, null);
  assert.equal(seen().options, undefined, "no stale Delegate offer survives the reopening");
  assert.equal(seen().optionsError, true);
  assert.equal(seen().longCount, null, "a count that can't be read leaves nothing stale behind");
  assert.equal(live.longTitlesFact.text(), null);
});

test("live factory: a save error on a form is gone after leaving and reopening, and the unsaved edit stays (Kit item 92)", async () => {
  const { state, seen } = freshState();
  const { s, t } = fakeServer();
  const live = createSummariesLive({ transport: t, cells: plainCells, state, readDelegateOptions: async () => OPTIONS });
  await live.open();
  live.titlesForm.field("summaries.titles-on").pick(false as never);
  s.putFail = { status: 500, error: "The server said no." };
  assert.equal((await live.titlesForm.save()).status, "failed");
  assert.equal(live.titlesForm.error()?.message, "The server said no.");
  assert.ok(live.titlesForm.dirty(), "the edit waits");
  // Settings is closed and opened again: the successful load clears the save error; the draft and its edit stay.
  s.putFail = null;
  await live.open();
  assert.equal(live.titlesForm.error(), null, "a successful load clears the prior save error");
  assert.equal(live.titlesForm.field("summaries.titles-on").value(), false, "the unsaved edit stays");
  assert.ok(live.titlesForm.dirty(), "and is still waiting to be saved");
  assert.equal(seen().optionsError, false);
});

test("live factory: pressShorten counts while it runs, posts the press once, records its done line and reloads the count; no long titles sends nothing", async () => {
  const { state, seen } = freshState();
  const { s, t } = fakeServer({
    dry: [{ path: "/a", outcome: "would-name" }, { path: "/b", outcome: "would-name" }, { path: "/c", outcome: "would-name" }],
    press: [{ path: "/a", outcome: "named", title: "A" }, { path: "/b", outcome: "skipped", reason: "short" }],
  });
  const live = createSummariesLive({ transport: t, cells: plainCells, state });
  await settle(() => live.longTitlesFact.loading());
  assert.equal(seen().longCount, 3);
  s.calls.length = 0;
  let during: number | null = null;
  let release!: () => void;
  const promise = new Promise<void>((resolve) => (release = resolve));
  s.pressGate = { promise, onEnter: () => (during = seen().shortening) };
  s.dry = [];
  const press = live.pressShorten();
  await until(() => pressCalls(s).length === 1);
  assert.equal(during, 3, "the running count is the number about to be shortened");
  assert.equal(live.shortenAction.running(), true);
  assert.equal(seen().shortening, 3);
  release();
  await press;
  assert.equal(seen().shortening, 0, "the running count clears after the press");
  assert.equal(seen().shortenDone, "Shortened 1 of 2 titles. 1 couldn't be shortened.");
  assert.deepEqual(pressCalls(s), [{ method: "POST", path: "/api/sessions/shorten-titles", body: {} }], "the press sends no body");
  assert.equal(seen().longCount, 0, "the press reloads the count");
  assert.equal(live.longTitlesFact.text(), "Shortened 1 of 2 titles. 1 couldn't be shortened. No title is longer than 36 characters.");
  assert.equal(live.shortenAction.error(), null);

  // No title long here: the press sends nothing.
  s.calls.length = 0;
  await live.pressShorten();
  assert.deepEqual(s.calls, [], "no title long: no press and no count");
});

test("live factory: a refused press says the server's reason on the action and still ends its running count", async () => {
  const { state, seen } = freshState();
  const { s, t } = fakeServer({ dry: [{ path: "/a", outcome: "would-name" }] });
  const live = createSummariesLive({ transport: t, cells: plainCells, state });
  await settle(() => live.longTitlesFact.loading());
  s.calls.length = 0;
  s.pressFail = { status: 422, error: "The model couldn't answer." };
  await live.pressShorten();
  assert.equal(live.shortenAction.error()?.message, "The model couldn't answer.", "SUM-030's reason is the server's sentence");
  assert.equal(seen().shortenError, "The model couldn't answer.", "the screen's error state the view reads");
  assert.equal(seen().shortening, 0);
  assert.equal(seen().shortenDone, null, "a refused press records no done line");
  assert.equal(s.calls.some((c) => c.method === "POST" && c.body && (c.body as { dryRun?: boolean }).dryRun === true), false, "a refused press reloads no count");
});

test("live factory: a press still in flight when the tab reopens writes nothing to the new mount's state", async () => {
  const { state, seen } = freshState();
  const { s, t } = fakeServer({ dry: [{ path: "/a", outcome: "would-name" }], press: [{ path: "/a", outcome: "named", title: "A" }] });
  const live = createSummariesLive({ transport: t, cells: plainCells, state });
  await live.open();
  let release!: () => void;
  const promise = new Promise<void>((resolve) => (release = resolve));
  s.pressGate = { promise };
  const press = live.pressShorten();
  await until(() => pressCalls(s).length === 1);
  // The tab is left (Settings closed) and opened again while the old press is still answering.
  s.pressGate = null;
  s.dry = [{ path: "/a", outcome: "would-name" }, { path: "/b", outcome: "would-name" }];
  await live.open();
  release();
  await press;
  assert.equal(seen().shortenDone, null, "the old press's done line never lands on the new mount");
  assert.equal(seen().shortening, 0);
  assert.equal(seen().longCount, 2, "the new mount's own count stands");
  assert.equal(live.longTitlesFact.text(), "2 titles are longer than 36 characters.", "the old press did not reload its stale done line");
});

test("live factory wiring: SUMMARIES_FORM_OPTIONS locks the Summary line while its file can't be read, never Session titles", () => {
  setSummariesInfo(null);
  try {
    const line = SUMMARIES_FORM_OPTIONS(SUMMARY_LINE_FORM, () => []);
    const titles = SUMMARIES_FORM_OPTIONS(SESSION_TITLES_FORM, () => []);
    assert.equal(line.locked?.(), null, "a readable file locks nothing");
    assert.equal(titles.locked, undefined, "Session titles has no lock");
    setSummariesInfo({ ...summarizerInfo(), unreadable: "/home/proof/.pi/agent/topic-outline.json isn't valid JSON" });
    assert.equal(line.locked?.(), "Summaries can't be saved: its file can't be read.", "SUM-006: the unreadable file holds Save in today's sentence");
    assert.equal(titles.locked, undefined);
  } finally {
    setSummariesInfo(null);
  }
});
