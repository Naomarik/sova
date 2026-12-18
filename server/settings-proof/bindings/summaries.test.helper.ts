/**
 * Settings → Summaries, proven (shared/settings/summaries.ts). Session titles are saved the way the screen
 * saves them: the settings as loaded, one field changed, through PUT /api/settings/session-titles. The places:
 * - titles: the server's title sweep (server/session-autotitle.ts AutoTitleSweep, built by the app and re-armed
 *   by a titles save, which runs it at once while it is on) naming a quiet session that has a summary line;
 *   the model it asks is the outer port: pi's model runtime's completion, recorded, answering a title.
 * Product modules are imported when a place first acts, after the test file set the scratch agent dir.
 */
import { mkdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { mock } from "node:test";
import type { SessionTitleSettings } from "../../../shared/protocol";
import type { ActionBinding, ProofEnv, SettingBinding } from "../engine.test.helper";
import { json, PROOF_PI_MODEL, PROOF_PI_OTHER } from "../harness.test.helper";

/** Save one field of the Session titles form as Save does: the settings as loaded, that field changed. */
async function saveTitles(env: ProofEnv, change: (s: SessionTitleSettings) => void): Promise<Response> {
  const info = (await (await env.request("/api/settings/session-titles")).json()) as { settings: SessionTitleSettings };
  const s = structuredClone(info.settings);
  change(s);
  return env.request("/api/settings/session-titles", json("PUT", s));
}

/** What pi's model runtime was asked to complete, by model ("provider/id"): the title models' outer port, answering a title. */
const asked: string[] = [];
/** The prompts it was asked with, in order. */
const prompts: string[] = [];
/** The reasoning each was asked with ("off" when none). */
const efforts: string[] = [];
/** How often each branch-summary prompt has been asked. */
const bulletAsks = new Map<string, number>();
let recording = false;
async function recordCompletions(): Promise<void> {
  if (recording) return;
  const rt = (await (await import("../../harness/pi/open")).getModelRuntime()) as unknown as {
    completeSimple(model: { provider: string; id: string }, ctx: unknown, opts?: unknown): Promise<unknown>;
  };
  rt.completeSimple = async (model, ctx, opts) => {
    asked.push(`${model.provider}/${model.id}`);
    prompts.push(JSON.stringify(ctx));
    efforts.push((opts as { reasoning?: string } | undefined)?.reasoning ?? "off");
    // A title for a title's request, a summary for a version's; a branch's bullets only from the second model a
    // branch summary asks (the first answers nothing usable, so its chain goes on to the next).
    const text = JSON.stringify(ctx);
    const branch = text.includes("what a code branch does");
    const answer = branch
      ? (bulletAsks.set(text, (bulletAsks.get(text) ?? 0) + 1).get(text)! > 1 ? { bullets: ["Makes the header smaller."] } : {})
      : text.includes("business owner")
        ? { summary: "The header is smaller." }
        : { title: "Proof Titled Session" };
    return { content: [{ type: "text", text: JSON.stringify(answer) }], stopReason: "stop", usage: { input: 1, output: 1 } };
  };
  // Each run the app's title sweep starts, kept so the proof can wait for the sweep itself to end.
  const { AutoTitleSweep } = await import("../../session-autotitle");
  const run = AutoTitleSweep.prototype.run;
  AutoTitleSweep.prototype.run = function (this: InstanceType<typeof AutoTitleSweep>) {
    const p = run.call(this);
    sweeps.push(p);
    return p;
  };
  recording = true;
}
/** The sweep's runs started and not yet waited for. */
const sweeps: Promise<number>[] = [];
/** Until every run the sweep started has ended (one may start another meanwhile). */
async function sweepsEnded(): Promise<void> {
  while (sweeps.length) await Promise.allSettled(sweeps.splice(0));
}

let made = 0;
/**
 * A session the sweep may name: untitled, with a summary line (its topic outline's state entry), and quiet
 * for `quietMinutes` and more (its file last written that long ago).
 */
function aQuietSession(env: ProofEnv, quietMinutes: number, words?: string): string {
  const dir = join(env.agentDir, "sessions", "--proof-titles--");
  mkdirSync(dir, { recursive: true });
  const id = `proof-title-${++made}`;
  words ??= `make the header smaller ${id}`;
  const path = join(dir, `2026-12-18T00-00-00-000Z_${id}.jsonl`);
  // Last active that long ago: its entries' times and its file's.
  const ms = Date.now() - (quietMinutes + 1) * 60_000;
  const at = new Date(ms).toISOString();
  const lines = [
    { type: "session", version: 3, id, timestamp: at, cwd: dir },
    { type: "message", id: "u1", parentId: null, timestamp: at, message: { role: "user", timestamp: ms, content: [{ type: "text", text: words }] } },
    { type: "custom", customType: "topic-outline", id: "o1", parentId: "u1", timestamp: at, data: { version: 2, now: "Shrinking the header", overall: "Making the page header smaller", state: "fresh", generatedAt: 1, topics: [] } },
  ];
  writeFileSync(path, lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
  utimesSync(path, ms / 1000, ms / 1000);
  wordsOf.set(path, words);
  made_.push(path);
  return path;
}
/**
 * A window lists the sessions, the new ones among them (the sweep picks from the last listing's rows): told
 * first that sessions changed, as the server's watch of the sessions folder tells it.
 */
async function listedAfresh(): Promise<void> {
  (await import("../../list-generation")).sessionsChanged();
  await (await import("../../sessions-index")).listSessions();
}
/** Whether the sweep, run as a titles save runs it, asks its title model about the session at `path`. */
async function sweptAfterSave(env: ProofEnv, path: string): Promise<boolean> {
  await recordCompletions();
  await sweepsEnded();
  await listedAfresh();
  // The screen saving its settings unchanged re-arms the sweep, which runs at once while it is on.
  const info = (await (await env.request("/api/settings/session-titles")).json()) as { settings: SessionTitleSettings };
  await env.request("/api/settings/session-titles", json("PUT", info.settings));
  await sweepsEnded();
  dropMade();
  return prompts.some((p) => p.includes(wordsOf.get(path) ?? "\u0000"));
}
/** Each session's own words, by its path. */
const wordsOf = new Map<string, string>();
/** Sessions made and not yet let go. */
const made_: string[] = [];
/**
 * Every session an observation made goes once it has been read: one the sweep left unnamed would be named by
 * a later sweep under another value, and take one of its at most 10 picks.
 */
function dropMade(): void {
  for (const p of made_.splice(0)) rmSync(p, { force: true });
}

/** The model and effort last asked with a prompt holding `marker`, or null when none was. */
function askedWith(marker: string, since = 0): { model: string; effort: string } | null {
  for (let i = prompts.length - 1; i >= since; i--) if (prompts[i]!.includes(marker)) return { model: asked[i]!, effort: efforts[i]! };
  return null;
}
/**
 * The title model a sweep asks about a quiet session, from when it was made (the save's own sweep may name one
 * made before it), once a titles save has run the sweep.
 */
async function titleModelAsked(env: ProofEnv, q: { path: string; since: number }): Promise<{ model: string; effort: string } | null> {
  await sweptAfterSave(env, q.path);
  return askedWith(wordsOf.get(q.path)!, q.since);
}
const aTitleable = (env: ProofEnv) => ({ since: prompts.length, path: aQuietSession(env, 10) });
let versions = 0;
/** A version of a placed project whose summary the owner's page wants written (one fix copy, not the current one). */
const aVersion = () => ({ current: false, rec: { id: `proof-version-${++versions}`, checkout: `/proof/checkout/${versions}` } });
/** The model the Project Assistant's version summaries ask (server/version-summaries.ts refreshSummary, the app's writer), stand-in git facts. */
async function summaryModelAsked(v: ReturnType<typeof aVersion>): Promise<{ model: string; effort: string } | null> {
  await recordCompletions();
  const vs = await import("../../version-summaries");
  const head = `proof-head-${++versions}`;
  vs.setBranchFactsForTest(async () => ({ head, subjects: [`Make the header smaller ${head}`], files: ["src/Header.tsx"] }));
  const since = prompts.length;
  try {
    await vs.refreshSummary("proof-org", "proof-project", v as never);
  } finally {
    vs.setBranchFactsForTest(null);
  }
  return askedWith(head, since);
}
/** A pick this world can run: the proof's own pi models (the shipped defaults name a provider with no key here, or Claude Code, absent). */
const runs = (v: { backend: string; model: string; effort?: string } | null): { model: string; effort: string } | null =>
  v && v.backend === "pi" && v.model.startsWith("proof-pi/") ? { model: v.model, effort: v.effort ?? "off" } : null;
const UNKEYED = { backend: "pi" as const, model: "ollama-cloud/deepseek-v4.1-flash", effort: "off" };
function titleModelBinding(slot: "primary" | "fallback", prepare: (env: ProofEnv) => Promise<void>, values: unknown[]): SettingBinding {
  return {
    prepare,
    values,
    save: (v, env) => saveTitles(env, (s) => ((s as unknown as Record<string, unknown>)[slot] = v)),
    places: {
      titles: {
        seam: `server/session-autotitle.ts AutoTitleSweep.run → nameSession → titleFromChain (${slot}) → the model asked`,
        observe: async (env) => titleModelAsked(env, aTitleable(env)),
        expect: runs,
        opened: { take: async (env) => aTitleable(env), observe: (h, env) => titleModelAsked(env, h as { path: string; since: number }) },
      },
      "project-assistant": {
        seam: `server/version-summaries.ts refreshSummary → the app's writer, summaryFromChain (${slot}) → the model asked`,
        observe: () => summaryModelAsked(aVersion()),
        expect: runs,
        // A version listed before the save is summarized with the new model at its next request.
        opened: { take: async () => aVersion(), observe: (h) => summaryModelAsked(h as ReturnType<typeof aVersion>) },
      },
    },
  };
}

// ---- the summary line: what a session's topic outline asks --------------------------------------------------

/**
 * A session as pi starts one, with the topic-outline extension (pi-config/extensions/topic-outline/index.ts)
 * registered on a stand-in host: its session_start reads the summary-line models then (config.ts loadConfig) and
 * builds the chain it keeps. The chain's model calls are the outer port: the session's model registry, recorded,
 * answering an outline (so the chain stops at the model it asked first, and never reaches a `claude` run).
 */
interface OutlineSession {
  fire(event: string): Promise<void>;
  asked: string[];
  /** Completions answered in the current run: the first one refuses, as a primary that can't answer. */
  answered: number;
}
let outlined = 0;
async function anOutlineSession(env: ProofEnv): Promise<OutlineSession> {
  const { default: topicOutline } = await import("../../../pi-config/extensions/topic-outline/index.ts");
  const { HEADLESS_FLAG } = await import("../../../pi-config/extensions/topic-outline/policy.ts");
  const handlers = new Map<string, ((event: unknown, ctx: unknown) => unknown)[]>();
  const pi = {
    on: (event: string, fn: (event: unknown, ctx: unknown) => unknown) => void handlers.set(event, [...(handlers.get(event) ?? []), fn]),
    registerFlag: () => {},
    registerCommand: () => {},
    registerShortcut: () => {},
    events: { on: () => () => {}, emit: () => {} },
    getFlag: (name: string) => name === HEADLESS_FLAG,
    appendEntry: () => {},
  };
  topicOutline(pi as never);
  const id = `proof-outline-${++outlined}`;
  const at = new Date().toISOString();
  const say = (n: number, role: "user" | "assistant", text: string) => ({ type: "message", id: `e${n}`, parentId: n ? `e${n - 1}` : null, timestamp: at, message: { role, content: [{ type: "text", text }], timestamp: Date.now() } });
  const entries = [say(0, "user", "make the header smaller"), say(1, "assistant", "Done: the header is 48px now."), say(2, "user", "and the footer"), say(3, "assistant", "The footer is 40px.")];
  const asked: string[] = [];
  const ctx = {
    cwd: join(env.agentDir, "proof-cwd"),
    mode: "rpc",
    hasUI: false,
    isProjectTrusted: () => false,
    ui: { setStatus: () => {}, notify: () => {} },
    sessionManager: { getBranch: () => entries, buildContextEntries: () => entries, getLeafId: () => "e3", getSessionId: () => id, getSessionFile: () => undefined },
    modelRegistry: {
      find: (provider: string, model: string) => (asked.push(`${provider}/${model}`), { provider, id: model }),
      hasConfiguredAuth: () => true,
      // The first model a run asks can't answer, so the chain goes on to the next; any later one answers an outline.
      complete: async () =>
        session.answered++ === 0
          ? { content: [], stopReason: "error", errorMessage: "the provider refused (settings proof)" }
          : { content: [{ type: "text", text: JSON.stringify({ now: "Resizing the header and footer", overall: "Smaller header and footer" }) }], stopReason: "stop" },
    },
  };
  const fire = async (event: string) => {
    for (const fn of handlers.get(event) ?? []) await fn({}, ctx);
  };
  const session: OutlineSession = { fire, asked, answered: 0 };
  await fire("session_start");
  return session;
}
/**
 * A turn of that session settles: its outline's next run (after the extension's debounce, on mock timers). The
 * models its chain asked, in order: the first refuses, so a fallback is asked too.
 */
async function outlineAsks(s: OutlineSession): Promise<string[]> {
  const before = s.asked.length;
  s.answered = 0;
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    await s.fire("agent_settled");
    mock.timers.tick(60_000);
  } finally {
    mock.timers.reset();
  }
  // The run's model calls resolve at once: a few turns of the event loop let it reach the end of its chain.
  for (let i = 0; i < 50; i++) await new Promise((r) => setImmediate(r));
  return s.asked.slice(before);
}
/** In this proof's world Claude Code is turned off (Settings → Models), so a chain's Claude Code step is refused at its gate and never runs `claude`. */
function claudeCodeOff(env: ProofEnv): void {
  writeFileSync(join(env.agentDir, "model-policy.json"), JSON.stringify({ version: 1, disabledProviders: ["claude-code"], disabledModels: [], subagentDisabledProviders: [], subagentDisabledModels: [] }));
}
type Line = { primary: { backend: string; model: string }; fallback: { backend: string; model: string } | null };

/** The merge queue's branch-summary writer, as the app installs it (server/merge-queue/branch-summaries.ts summaryLineWriter). */
async function theBranchWriter(): Promise<(prompt: string, project: string) => Promise<unknown>> {
  await recordCompletions();
  const w = (await import("../../merge-queue/branch-summaries")).branchBulletWriter();
  if (!w) throw new Error("the app installed no branch-summary writer");
  return w;
}
let branches = 0;
/** One branch summary written through that writer: the models it asked, in order (a model this world can't run is skipped unasked). */
async function branchSummaryAsks(writer: (prompt: string, project: string) => Promise<unknown>): Promise<string[]> {
  const marker = `proof-branch-${++branches}`;
  const since = prompts.length;
  await writer(`Branch ${marker}: makes the header smaller.`, "proof-project");
  return prompts.flatMap((p, i) => (i >= since && p.includes(marker) ? [asked[i]!] : []));
}
/** The chain's models this world can run, in order: the proof's own pi models (an unkeyed provider and Claude Code are skipped). */
const runnableChain = (v: Line): string[] => [v.primary, ...(v.fallback ? [v.fallback] : [])].filter((m) => m.backend === "pi" && m.model.startsWith("proof-pi/")).map((m) => m.model);

/** Sessions quiet this many minutes, from under a minute to longer than the longest quiet time allowed. */
const QUIET_AGES = [0.5, 3, 10, 60, 2000];
/** One of each of those, made now: their mark. */
function quietSet(env: ProofEnv): string {
  const mark = `q${++made}`;
  QUIET_AGES.forEach((age) => aQuietSession(env, age - 1, `make the header smaller ${mark}-${age}m`));
  return mark;
}
/**
 * Which of a set the sweep names, by their quiet minutes: the ones its title model is asked about, once a sweep a
 * titles save runs has ended.
 */
async function quietOnesNamed(env: ProofEnv, mark: string): Promise<number[]> {
  await recordCompletions();
  await listedAfresh();
  const info = (await (await env.request("/api/settings/session-titles")).json()) as { settings: SessionTitleSettings };
  await env.request("/api/settings/session-titles", json("PUT", info.settings));
  await sweepsEnded();
  dropMade();
  return QUIET_AGES.filter((age) => prompts.some((p) => p.includes(`${mark}-${age}m`)));
}
/** A fresh set, after the sweep the save itself started has ended (a run started meanwhile joins it). */
async function freshSetNamed(env: ProofEnv): Promise<number[]> {
  await recordCompletions();
  await sweepsEnded();
  return quietOnesNamed(env, quietSet(env));
}

/**
 * Minutes from a titles save until the sweep runs again by its own timer (it runs once at the save itself): the
 * save re-arms it (AutoTitleSweep.reschedule → arm, on mock timers), then the clock moves a minute at a time.
 */
async function minutesToNextSweep(env: ProofEnv): Promise<number | null> {
  await recordCompletions();
  await sweepsEnded();
  const info = (await (await env.request("/api/settings/session-titles")).json()) as { settings: SessionTitleSettings };
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    await env.request("/api/settings/session-titles", json("PUT", info.settings));
    await sweepsEnded();
    for (let minute = 1; minute <= 1500; minute++) {
      mock.timers.tick(60_000);
      if (sweeps.length) return minute;
    }
    return null;
  } finally {
    mock.timers.reset();
    await sweepsEnded();
  }
}

/** The title models in this world: the proof's own pi model first (the defaults name models it can't run here). */
async function titleModelsHere(env: ProofEnv): Promise<void> {
  await saveTitles(env, (s) => {
    s.primary = { backend: "pi", model: PROOF_PI_MODEL, effort: "off" };
    s.fallback = null;
    s.enabled = true;
  });
  // One sweep first, so the model runtime and the session list are built before any sweep is timed.
  if (!warm) warm = await sweptAfterSave(env, aQuietSession(env, 10));
}
let warm = false;

// ---- Shorten Long Titles ---------------------------------------------------------------------------------

/** Longer than a sidebar label (36), within what a stored title keeps (80). */
const LONG_TITLE = "Making the page header smaller and reworking the footer spacing";
/** A session whose stored title, set by the Overseer, is too long for the sidebar: one Shorten Long Titles renames. Its id. */
async function aLongTitledSession(env: ProofEnv): Promise<string> {
  const path = aQuietSession(env, 10);
  const id = path.split("_").pop()!.replace(/\.jsonl$/, "");
  (await import("../../session-titles")).setSessionTitle(id, LONG_TITLE, "overseer");
  await listedAfresh();
  return id;
}
/** That session's stored title now (server/session-titles.ts, what the sidebar shows). */
async function storedTitle(id: string): Promise<string | null> {
  return (await import("../../session-titles")).readSessionTitleRecords()[id]?.title ?? null;
}

/** Shorten Long Titles: the long titles this host's namer, the Overseer or an older Sova set, renamed with the saved models. */
const SHORTEN_TITLES: ActionBinding = {
  prepare: titleModelsHere,
  press: (env) => env.request("/api/sessions/shorten-titles", json("POST", {})),
  places: {
    titles: {
      seam: "POST /api/sessions/shorten-titles → server/session-autotitle.ts shortenable, nameSession (shorten) with the saved title models",
      arrange: aLongTitledSession,
      observe: (h) => storedTitle(h as string),
      before: LONG_TITLE,
      after: "Proof Titled Session",
    },
  },
  refusals: [{ what: "a dryRun that isn't true or false", send: (env) => env.request("/api/sessions/shorten-titles", json("POST", { dryRun: "yes" })), error: "dryRun must be true or false" }],
};

const SUMMARIES_SETTINGS = {
  "summaries.titles-on": {
    prepare: titleModelsHere,
    save: (v, env) => saveTitles(env, (s) => (s.enabled = v)),
    places: {
      titles: {
        seam: "server/session-autotitle.ts AutoTitleSweep.run (re-armed by the titles save) → nameSession → the title model",
        observe: async (env) => sweptAfterSave(env, aQuietSession(env, 10)),
        expect: (v: boolean) => v,
        // A quiet session that was there before the save is named by the next sweep while it is on.
        opened: { take: async (env) => aQuietSession(env, 10), observe: (h, env) => sweptAfterSave(env, h as string) },
      },
    },
  },
  "summaries.titles-quiet": {
    prepare: titleModelsHere,
    values: [5, 30],
    save: (v, env) => saveTitles(env, (s) => (s.quietMinutes = v)),
    places: {
      titles: {
        seam: "server/session-autotitle.ts AutoTitleSweep.run (sweepEligible: quiet long enough) → nameSession",
        observe: freshSetNamed,
        expect: (v: number) => QUIET_AGES.filter((age) => age >= v),
        // Sessions already quiet before the save are weighed by the new quiet time at the next sweep.
        opened: { take: async (env) => quietSet(env), observe: (h, env) => quietOnesNamed(env, h as string) },
      },
    },
  },
  "summaries.titles-primary": titleModelBinding("primary", titleModelsHere, [
    { backend: "pi", model: PROOF_PI_MODEL, effort: "off" },
    { backend: "pi", model: PROOF_PI_OTHER, effort: "low" },
  ]),
  // The fallback answers when the primary can't: a primary with no key here.
  "summaries.titles-fallback": titleModelBinding(
    "fallback",
    async (env) => {
      await titleModelsHere(env);
      await saveTitles(env, (s) => (s.primary = UNKEYED));
    },
    [{ backend: "pi", model: PROOF_PI_MODEL, effort: "off" }, { backend: "pi", model: PROOF_PI_OTHER, effort: "low" }, null],
  ),
  "summaries.titles-interval": {
    prepare: titleModelsHere,
    values: [5, 30],
    save: (v, env) => saveTitles(env, (s) => (s.intervalMinutes = v)),
    places: {
      titles: {
        seam: "server/session-autotitle.ts AutoTitleSweep.reschedule → arm (its timer) → run",
        observe: minutesToNextSweep,
        expect: (v: number) => v,
        // The sweep the app built at its start is re-armed with the new interval.
        opened: { take: async () => null, observe: (_h, env) => minutesToNextSweep(env) },
      },
    },
  },
  "summaries.line-models": {
    values: [
      { primary: { backend: "pi", model: PROOF_PI_MODEL }, fallback: null },
      { primary: { backend: "pi", model: PROOF_PI_OTHER }, fallback: { backend: "pi", model: PROOF_PI_MODEL } },
      { primary: { backend: "pi", model: PROOF_PI_MODEL }, fallback: { backend: "pi", model: PROOF_PI_OTHER } },
    ],
    prepare: async (env) => claudeCodeOff(env),
    save: (v, env) => env.request("/api/settings/summarizer", json("PUT", v)),
    places: {
      summaries: {
        seam: "pi-config/extensions/topic-outline/index.ts session_start (config.ts loadConfig → its chain) → the models a summary run asks",
        observe: async (env) => outlineAsks(await anOutlineSession(env)),
        // The primary, then the fallback (a Claude Code one is refused at the gate here, so it asks no model).
        expect: (v: Line) => [v.primary.model, ...(v.fallback?.backend === "pi" ? [v.fallback.model] : [])],
        // A session started before the save keeps the chain it started with.
        opened: { take: anOutlineSession, observe: (h) => outlineAsks(h as OutlineSession) },
      },
      "merge-queue": {
        seam: "server/merge-queue/branch-summaries.ts summaryLineWriter (the app's branch-summary writer) → summaryLineChain → the models asked",
        observe: async () => branchSummaryAsks(await theBranchWriter()),
        expect: runnableChain,
        // The writer the app installed at its start reads the chain at each summary.
        opened: { take: theBranchWriter, observe: (h) => branchSummaryAsks(h as (prompt: string, project: string) => Promise<unknown>) },
      },
    },
  },
} satisfies Record<string, SettingBinding>;

export const SUMMARIES_BINDINGS = { ...SUMMARIES_SETTINGS, "summaries.shorten-titles": SHORTEN_TITLES };
