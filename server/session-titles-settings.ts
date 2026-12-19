import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { CLAUDE_EFFORTS, DELEGATE_BACKENDS, parseChoice, PI_EFFORTS, sameChoice } from "../pi-config/extensions/mode/delegate.ts";
import { latestClaude } from "../pi-config/extensions/claude-code/catalog.ts";
import type { SessionTitleSettings, SessionTitleSettingsInfo, WorkerChoice } from "../shared/protocol";
import { problemOf } from "../shared/form-rules";
import { TITLE_RULES } from "../shared/session-title-limits";
import { inForce } from "../shared/settings/in-force";
import type { InForceOf } from "../shared/settings-kit/read-point";
import { SUMMARIES } from "../shared/settings/summaries";
import { stateRoot } from "./state-root";
import { backgroundJobRefusal } from "../shared/antigravity";

// Settings → Summaries → Session titles (§app.settings-dialog/summaries, §app.session-list/auto-titles):
// `<stateRoot>/session-titles-settings.json`, Sova's own file — nothing outside Sova reads it, and
// each host has its own. Tolerant read (a missing file, or a field that doesn't parse, is that
// field's default), strict PUT, atomic write — the rules of decide-settings.ts.

export const sessionTitleSettingsFile = () => join(stateRoot(), "session-titles-settings.json");


const BACKEND_LABELS = { pi: "pi", "claude-code": "Claude Code" } as const;

/** On (a file that says `enabled: false` keeps it off); every 5 minutes after 5 quiet ones; pi deepseek-v4.1-flash, then Claude Code's current Sonnet at low. */
export function sessionTitleDefaults(): SessionTitleSettings {
  return {
    version: 1,
    enabled: true,
    intervalMinutes: 5,
    quietMinutes: 5,
    primary: { backend: "pi", model: "ollama-cloud/deepseek-v4.1-flash", effort: "off" },
    fallback: { backend: "claude-code", model: latestClaude("sonnet").id, effort: "low" },
  };
}

const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
/** Why a stored or sent minute field fails, in the form's words, or null. */
const why = (v: unknown, key: keyof typeof TITLE_RULES) => problemOf(TITLE_RULES[key], typeof v === "number" ? v : null);

const KEYS = ["version", "enabled", "intervalMinutes", "quietMinutes", "primary", "fallback"];

/** Strict: the whole shape, or the first reason it isn't one. */
export function parseSessionTitleSettings(value: unknown): SessionTitleSettings | { error: string } {
  if (!isRecord(value)) return { error: "Expected { version: 1, enabled, intervalMinutes, quietMinutes, primary, fallback }" };
  const extra = Object.keys(value).filter((k) => !KEYS.includes(k));
  if (extra.length) return { error: `Unknown field ${extra.map((k) => JSON.stringify(k)).join(", ")}` };
  if (value.version !== 1) return { error: "version must be 1" };
  if (typeof value.enabled !== "boolean") return { error: "enabled must be true or false" };
  const bad = why(value.intervalMinutes, "intervalMinutes") ?? why(value.quietMinutes, "quietMinutes");
  if (bad) return { error: bad };
  const primary = parseChoice(value.primary);
  if ("error" in primary) return { error: `primary: ${primary.error}` };
  const primaryRefused = backgroundJobRefusal(primary, "Primary");
  if (primaryRefused) return { error: primaryRefused };
  if (!("fallback" in value)) return { error: "fallback is required (null for none)" };
  let fallback: WorkerChoice | null = null;
  if (value.fallback !== null) {
    const parsed = parseChoice(value.fallback);
    if ("error" in parsed) return { error: `fallback: ${parsed.error} (or null for none)` };
    if (sameChoice(parsed, primary)) return { error: "The fallback is the same as the primary. Choose another model, or no fallback." };
    const fallbackRefused = backgroundJobRefusal(parsed, "Fallback");
    if (fallbackRefused) return { error: fallbackRefused };
    fallback = parsed;
  }
  return { version: 1, enabled: value.enabled, intervalMinutes: value.intervalMinutes as number, quietMinutes: value.quietMinutes as number, primary, fallback };
}

/** Tolerant: each field that doesn't parse takes its default; a missing/corrupt file is the defaults. */
export function normalizeSessionTitleSettings(value: unknown): SessionTitleSettings {
  const d = sessionTitleDefaults();
  if (!isRecord(value) || value.version !== 1) return d;
  const primary = parseChoice(value.primary);
  const out: SessionTitleSettings = {
    version: 1,
    enabled: typeof value.enabled === "boolean" ? value.enabled : d.enabled,
    intervalMinutes: why(value.intervalMinutes, "intervalMinutes") ? d.intervalMinutes : (value.intervalMinutes as number),
    quietMinutes: why(value.quietMinutes, "quietMinutes") ? d.quietMinutes : (value.quietMinutes as number),
    primary: "error" in primary ? d.primary : primary,
    fallback: d.fallback,
  };
  if (value.fallback === null) out.fallback = null;
  else if (value.fallback !== undefined) {
    const fb = parseChoice(value.fallback);
    if (!("error" in fb)) out.fallback = fb;
  }
  if (out.fallback && sameChoice(out.fallback, out.primary)) out.fallback = null;
  return out;
}

/** The file's document (parsed JSON), or undefined when there is none or it isn't JSON. */
function sessionDoc(file: string): unknown {
  try {
    return JSON.parse(readFileSync(file, "utf8")) as unknown;
  } catch {
    return undefined;
  }
}

/** A worker choice as the tolerant read takes it: a value that doesn't parse holds nothing. */
const choiceParse = (raw: unknown): WorkerChoice | undefined => {
  const r = parseChoice(raw);
  return "error" in r ? undefined : r;
};
/** The fallback slot: null is a stored value (none), a value that doesn't parse holds nothing. */
const fallbackParse = (raw: unknown): WorkerChoice | null | undefined => {
  if (raw === null) return null;
  const r = parseChoice(raw);
  return "error" in r ? undefined : r;
};

type Id =
  | "summaries.titles-on"
  | "summaries.titles-interval"
  | "summaries.titles-quiet"
  | "summaries.titles-primary"
  | "summaries.titles-fallback";

/** Settings → Summaries → Session titles' read point's answer: each of its five settings' value in force, what is stored and why. */
export type SessionTitlesInForce = InForceOf<Id>;

/**
 * The one read point of Settings → Summaries → Session titles (rule R3): each of `<stateRoot>/session-titles-settings.json`'s
 * five settings' value in force, what is stored and why, by the shared in-force rule over its declarations, read
 * afresh at every call. A missing, unreadable or other-shaped file holds nothing (every default); each field that
 * doesn't parse is its default; a fallback that is the primary in force is none. readSessionTitleSettings (the row's
 * read and the title sweep) and sessionTitleSettingsInfo answer through it.
 */
export function sessionTitleInForce(file = sessionTitleSettingsFile()): SessionTitlesInForce {
  const doc = sessionDoc(file);
  const primary = inForce(SUMMARIES["summaries.titles-primary"], { doc, parse: choiceParse });
  return {
    "summaries.titles-on": inForce(SUMMARIES["summaries.titles-on"], { doc }),
    "summaries.titles-interval": inForce(SUMMARIES["summaries.titles-interval"], { doc }),
    "summaries.titles-quiet": inForce(SUMMARIES["summaries.titles-quiet"], { doc }),
    "summaries.titles-primary": primary,
    "summaries.titles-fallback": inForce(SUMMARIES["summaries.titles-fallback"], {
      doc,
      parse: fallbackParse,
      adjust: (fb) => (fb && sameChoice(fb, primary.value) ? null : fb),
    }),
  };
}

/** The stored settings in their shape, through the read point; a missing or unreadable file is the defaults. */
export function readSessionTitleSettings(file = sessionTitleSettingsFile()): SessionTitleSettings {
  const p = sessionTitleInForce(file);
  return {
    version: 1,
    enabled: p["summaries.titles-on"].value,
    intervalMinutes: p["summaries.titles-interval"].value,
    quietMinutes: p["summaries.titles-quiet"].value,
    primary: p["summaries.titles-primary"].value,
    fallback: p["summaries.titles-fallback"].value,
  };
}

/** Whole and atomic (tmp + rename). */
export function writeSessionTitleSettings(settings: SessionTitleSettings, file = sessionTitleSettingsFile()): void {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(settings, null, 2)}\n`);
  renameSync(tmp, file);
}

/**
 * GET's answer: the settings, the defaults, each backend's efforts for the rows, and why each
 * configured model can't run right now (`usable`, server/session-autotitle.ts modelProblem).
 */
export async function sessionTitleSettingsInfo(
  usable: (choice: WorkerChoice) => Promise<string | null>,
  file = sessionTitleSettingsFile(),
): Promise<SessionTitleSettingsInfo> {
  const settings = readSessionTitleSettings(file);
  const [primary, fallback] = await Promise.all([usable(settings.primary), settings.fallback ? usable(settings.fallback) : Promise.resolve(null)]);
  return {
    settings,
    defaults: sessionTitleDefaults(),
    backends: DELEGATE_BACKENDS.map((id) => ({ id, label: BACKEND_LABELS[id], efforts: [...(id === "pi" ? PI_EFFORTS : CLAUDE_EFFORTS)] })),
    ...(primary || fallback ? { unusable: { ...(primary ? { primary } : {}), ...(fallback ? { fallback } : {}) } } : {}),
    file,
  };
}
