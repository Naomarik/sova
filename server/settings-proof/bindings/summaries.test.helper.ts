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
import type { SessionTitleSettings } from "../../../shared/protocol";
import type { ProofEnv, SettingBinding } from "../engine.test.helper";
import { json, PROOF_PI_MODEL } from "../harness.test.helper";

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
let recording = false;
async function recordCompletions(): Promise<void> {
  if (recording) return;
  const rt = (await (await import("../../harness/pi/open")).getModelRuntime()) as unknown as {
    completeSimple(model: { provider: string; id: string }, ctx: unknown, opts?: unknown): Promise<unknown>;
  };
  rt.completeSimple = async (model, ctx) => {
    asked.push(`${model.provider}/${model.id}`);
    prompts.push(JSON.stringify(ctx));
    return { content: [{ type: "text", text: JSON.stringify({ title: "Proof Titled Session" }) }], stopReason: "stop", usage: { input: 1, output: 1 } };
  };
  recording = true;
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
  await settled(SETTLE_MS);
  await listedAfresh();
  // The screen saving its settings unchanged re-arms the sweep, which runs at once while it is on.
  const info = (await (await env.request("/api/settings/session-titles")).json()) as { settings: SessionTitleSettings };
  await env.request("/api/settings/session-titles", json("PUT", info.settings));
  await settled(SETTLE_MS);
  dropMade();
  return prompts.some((p) => p.includes(wordsOf.get(path) ?? "\u0000"));
}
/** How long the title model must have been asked nothing new for a sweep to count as ended. */
const SETTLE_MS = 60;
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

/** Until the title model has been asked nothing new for `ms`. */
async function settled(ms: number): Promise<void> {
  let seen = asked.length;
  for (let still = 0; still < ms; ) {
    await new Promise((r) => setTimeout(r, 15));
    still = asked.length === seen ? still + 15 : 0;
    seen = asked.length;
  }
}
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
  await settled(SETTLE_MS);
  dropMade();
  return QUIET_AGES.filter((age) => prompts.some((p) => p.includes(`${mark}-${age}m`)));
}
/** A fresh set, after the sweep the save itself started has ended (a run started meanwhile joins it). */
async function freshSetNamed(env: ProofEnv): Promise<number[]> {
  await recordCompletions();
  await settled(SETTLE_MS);
  return quietOnesNamed(env, quietSet(env));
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

export const SUMMARIES_BINDINGS = {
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
} satisfies Record<string, SettingBinding>;
