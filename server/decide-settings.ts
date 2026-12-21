import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { parseChoice } from "../pi-config/extensions/mode/delegate.ts";
import { latestClaude } from "../pi-config/extensions/claude-code/catalog.ts";
import type { DecisionSettings, WorkerChoice } from "../shared/protocol";
import { EXCLUSIONS_RULE, MAX_EXCLUSIONS, cleanExclusion, storedExclusions } from "../shared/decision-limits";
import { problemOf } from "../shared/form-rules";
import { DECISIONS } from "../shared/settings/decisions";
import { inForce, valueAt } from "../shared/settings/in-force";
import type { InForceOf } from "../shared/settings-kit/read-point";
import { stateRoot } from "./state-root";
import { sessionsChanged } from "./list-generation";
import { attentionChanged } from "./attention-memo";

// Settings → Decisions: `<stateRoot>/decisions.json`. Nothing outside Sova reads it. Tolerant read
// (a broken file reads as the defaults: everything off), strict PUT, atomic write.
//
// This module is the store's one read point: decisionsInForce answers each setting's value in force, what is stored
// and why, read afresh from the file at every call (no cache). readDecisionSettings is the same read in the file's
// own shape, as the row's GET and every check (decide-runtime.ts, the attention signals, the labeller, reconcile, the
// session list, the Overseer, Time Spent and usage) use it; nothing else opens the file.

export const decisionsFile = () => join(stateRoot(), "decisions.json");

export { MAX_EXCLUSIONS } from "../shared/decision-limits";

/** Both features off, no fallback (nothing is picked for the user), Jev's own switch on. */
export function decisionDefaults(): DecisionSettings {
  return { version: 1, jev: { enabled: true }, fallback: null, features: { attention: false, tags: false }, exclusions: [], neverSendTui: false };
}

/** Shown beside the fallback row as hints, never pre-selected. */
export function decisionSuggestions(): WorkerChoice[] {
  return [
    { backend: "claude-code", model: latestClaude("sonnet").id, effort: "low" },
    { backend: "pi", model: "ollama-cloud/deepseek-v4.1-flash", effort: "off" },
  ];
}

const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);

/** One exclusion: absolute or `~/`-relative, no trailing slash. Null when unusable. */
const cleanPrefix = cleanExclusion;

/** Strict: the whole shape, or the first reason it isn't one. */
export function parseDecisionSettings(value: unknown): DecisionSettings | { error: string } {
  if (!isRecord(value)) return { error: "expected a decisions settings object" };
  if (value.version !== 1) return { error: "version must be 1" };
  if (!isRecord(value.jev) || typeof value.jev.enabled !== "boolean") return { error: "jev.enabled must be a boolean" };
  let fallback: WorkerChoice | null = null;
  if (value.fallback !== null) {
    const parsed = parseChoice(value.fallback);
    if ("error" in parsed) return { error: `fallback: ${parsed.error}` };
    fallback = parsed;
  }
  if (!isRecord(value.features) || typeof value.features.attention !== "boolean" || typeof value.features.tags !== "boolean")
    return { error: "features.attention and features.tags must be booleans" };
  if (value.features.reconcile !== undefined && typeof value.features.reconcile !== "boolean") return { error: "features.reconcile must be a boolean" };
  if (value.features.messageLabels !== undefined && typeof value.features.messageLabels !== "boolean") return { error: "features.messageLabels must be a boolean" };
  if (!Array.isArray(value.exclusions) || value.exclusions.some((e) => typeof e !== "string")) return { error: "exclusions must be a list of folders" };
  const why = problemOf(EXCLUSIONS_RULE, value.exclusions.join("\n"));
  if (why) return { error: why };
  const exclusions: string[] = [];
  for (const e of value.exclusions) {
    const p = cleanPrefix(e);
    if (!p) return { error: `excluded folder ${JSON.stringify(e).slice(0, 80)} must be an absolute path or start with ~/` };
    if (!exclusions.includes(p)) exclusions.push(p);
  }
  if (typeof value.neverSendTui !== "boolean") return { error: "neverSendTui must be a boolean" };
  return {
    version: 1,
    jev: { enabled: value.jev.enabled },
    fallback,
    features: {
      attention: value.features.attention,
      tags: value.features.tags,
      ...(typeof value.features.reconcile === "boolean" ? { reconcile: value.features.reconcile } : {}),
      ...(typeof value.features.messageLabels === "boolean" ? { messageLabels: value.features.messageLabels } : {}),
    },
    exclusions,
    neverSendTui: value.neverSendTui,
  };
}

/** Each Decisions setting kept in the file: its value in force, what is stored and why (the kit's read point shape). */
export type DecisionsInForce = InForceOf<
  "decisions.jev" | "decisions.fallback" | "decisions.attention" | "decisions.reconcile" | "decisions.message-labels" | "decisions.never-send-tui" | "decisions.exclusions"
>;

/** The fallback model as only this owner reads it: null stored is "none", a choice the delegate's parse refuses holds nothing. */
const fallbackOf = (raw: unknown): WorkerChoice | null | undefined => {
  if (raw === null) return null;
  const parsed = parseChoice(raw);
  return "error" in parsed ? undefined : parsed;
};

/** The settings in force over one document (pure): the shared in-force rule over each declaration. */
function decisionsIn(doc: unknown): DecisionsInForce {
  return {
    "decisions.jev": inForce(DECISIONS["decisions.jev"], { doc }),
    "decisions.fallback": inForce(DECISIONS["decisions.fallback"], { doc, parse: fallbackOf }),
    "decisions.attention": inForce(DECISIONS["decisions.attention"], { doc }),
    "decisions.reconcile": inForce(DECISIONS["decisions.reconcile"], { doc }),
    "decisions.message-labels": inForce(DECISIONS["decisions.message-labels"], { doc }),
    "decisions.never-send-tui": inForce(DECISIONS["decisions.never-send-tui"], { doc }),
    "decisions.exclusions": inForce(DECISIONS["decisions.exclusions"], { doc }),
  };
}

/** The file's document as stored (parsed JSON), or undefined when there is none or it isn't JSON. */
function decisionsDoc(file: string): unknown {
  try {
    return JSON.parse(readFileSync(file, "utf8")) as unknown;
  } catch {
    return undefined;
  }
}

/**
 * The one read point of Settings → Decisions' file: for each of its settings the value in force, by the shared
 * in-force rule (shared/settings/in-force.ts) over the declaration (a document of another version holds nothing).
 * Read afresh at every call: no cache.
 */
export function decisionsInForce(file = decisionsFile()): DecisionsInForce {
  return decisionsIn(decisionsDoc(file));
}

/**
 * The values in force in the file's own shape, over one document: what the row's GET answers and every check reads.
 * Reconcile and message labels appear only when stored (an absent one is its default to every reader), and the
 * retired tags switch is kept as stored, so a save of what the row read writes it back unchanged.
 */
function shapeOf(r: DecisionsInForce, doc: unknown): DecisionSettings {
  const reconcile = r["decisions.reconcile"];
  const labels = r["decisions.message-labels"];
  return {
    version: 1,
    jev: { enabled: r["decisions.jev"].value },
    fallback: r["decisions.fallback"].value,
    features: {
      attention: r["decisions.attention"].value,
      tags: valueAt(doc, "version") === 1 && valueAt(doc, "features.tags") === true,
      ...(reconcile.why === "stored" ? { reconcile: reconcile.value } : {}),
      ...(labels.why === "stored" ? { messageLabels: labels.value } : {}),
    },
    exclusions: [...r["decisions.exclusions"].value],
    neverSendTui: r["decisions.never-send-tui"].value,
  };
}

/** Tolerant, over a document: each field that doesn't hold a value takes its default; no document is the defaults. */
export function normalizeDecisionSettings(value: unknown): DecisionSettings {
  return shapeOf(decisionsIn(value), value);
}

/** The settings in force, in the file's shape (decisionsInForce over one read of the file). Read afresh at every call. */
export function readDecisionSettings(file = decisionsFile()): DecisionSettings {
  const doc = decisionsDoc(file);
  return shapeOf(decisionsIn(doc), doc);
}

const settingsListeners = new Set<() => void>();
/** Hear each write of the Decisions settings (a feature switched on: the background passes catch up then). */
export function onDecisionSettingsWritten(fn: () => void): () => void {
  settingsListeners.add(fn);
  return () => settingsListeners.delete(fn);
}

export function writeDecisionSettings(settings: DecisionSettings, file = decisionsFile()): void {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(settings, null, 2)}\n`);
  renameSync(tmp, file);
  sessionsChanged();
  // The attention switch gates what the attention digest lists (its stalled teams; the list's signals): every writer
  // drops its ~3 s memo here, so the next read follows what was written.
  attentionChanged();
  for (const fn of settingsListeners) {
    try {
      fn();
    } catch (err) {
      console.error("[decide-settings] a listener failed", err);
    }
  }
}

const expand = (p: string, home: string) => (p === "~" ? home : p.startsWith("~/") ? join(home, p.slice(2)) : p);

/** The cwd is one of the excluded folders or inside one (path-boundary match, `~` expanded). */
export function isExcluded(settings: Pick<DecisionSettings, "exclusions">, cwd: string, home = homedir()): boolean {
  const c = cwd.length > 1 && cwd.endsWith("/") ? cwd.slice(0, -1) : cwd;
  return settings.exclusions.some((e) => {
    const p = expand(e, home);
    return c === p || c.startsWith(p === "/" ? "/" : `${p}/`);
  });
}

/** The features that send a session's text out. Not `tags`: automatic tags are retired, and a stored value gates nothing. */
export type DecisionFeature = "attention" | "messageLabels";

/**
 * A terminal session, for `neverSendTui`: open in a TUI right now, OR started outside Sova
 * (origin "external") and not hosted by this server — so a TUI session is still held back after
 * the terminal closes. A web-started session, or one this server hosts, is not one.
 */
export function terminalSession(row: { live: unknown; origin: "web" | "external" }, hostedHere = false): boolean {
  return !!row.live || (row.origin !== "web" && !hostedHere);
}

/**
 * May this session's text leave the machine for this feature? The ONE gate both features call
 * before building a state: the feature is on, the folder is not excluded, and — with
 * `neverSendTui` — it is not a terminal session (pass `terminalSession(row, hostedHere)`).
 * Provider availability is the chain's.
 */
export function maySend(
  settings: DecisionSettings,
  feature: DecisionFeature,
  session: { cwd: string; terminal: boolean },
  home = homedir(),
): { ok: true } | { ok: false; reason: "feature-off" | "excluded" | "tui" } {
  if (!settings.features[feature]) return { ok: false, reason: "feature-off" };
  if (isExcluded(settings, session.cwd, home)) return { ok: false, reason: "excluded" };
  if (settings.neverSendTui && session.terminal) return { ok: false, reason: "tui" };
  return { ok: true };
}
