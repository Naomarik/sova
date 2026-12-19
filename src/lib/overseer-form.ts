/**
 * Settings → Overseer's pure form model: the limits and notes rules the screen's kit form, its views and the tests
 * share. DOM- and Solid-free (the form spec runs in the proof's in-process app and in the R2 suite).
 *
 * Copied from today's screen (src/lib/overseer-draft.ts) word for word where a user sees it: the defaults completed
 * for an older server's settings (OVR-005), the notes merge and its two refusals (OVR-008, OVR-046), the per-message
 * summary (OVR-022), the running-at-once line (OVR-021), the quick-action helpers (OVR-041…OVR-044) and the
 * explorer's option filter (OVR-048).
 */
import { CAP_MAX, CAP_KEYS, DEFAULT_CAPS, DEFAULT_PAIR_NOTES, QA_RULES, QUICK_ACTIONS_MAX, qaLabel } from "../../shared/overseer-limits";
import { check, type WholeRule } from "../../shared/form-rules";
import type { DelegateModelOption, OverseerCaps, OverseerQuickAction, OverseerSettings, WorkerChoice } from "../../shared/protocol";
import type { DelegateOptions } from "../../shared/protocol";
import type { BackendsInfo } from "./delegate-form";

/** A limit as its box holds it: the text typed (a half-typed or blank entry stays as typed, red,
    and Save waits), or a number (what a load or a test puts there). */
export type CapEntry = number | string;

/** The eight per-message limits, in page order (all caps but Running at once). */
export const PER_MESSAGE_CAP_KEYS = CAP_KEYS.filter((k) => k !== "concurrentSessions");

/** Each limit's setting id, by its key in the stored caps. */
export const CAP_SETTING = {
  "overseer.running-at-once": "concurrentSessions",
  "overseer.sessions-created": "createPerTurn",
  "overseer.prompts-sent": "promptsPerTurn",
  "overseer.sessions-archived": "archivesPerTurn",
  "overseer.ideas-explored": "explorePerTurn",
  "overseer.links-made": "linksPerTurn",
  "overseer.organization-changes": "orgWritesPerTurn",
  "overseer.gatherings-started": "gatherPerTurn",
  "overseer.extension-commands": "extRunsPerTurn",
} as const satisfies Record<string, keyof OverseerCaps>;

export type CapSettingId = keyof typeof CAP_SETTING;

const ANY_CAP: WholeRule = { kind: "whole", label: "A limit", min: 0, max: CAP_MAX };

/** A limit's value: a whole number from 0 to CAP_MAX, typed or stored; null when it isn't one. */
export function capOf(v: CapEntry | null | undefined): number | null {
  const r = check(ANY_CAP, v);
  return r.ok ? r.value : null;
}

/** Settings with every limit present: one missing (or not a number) takes `defaults`', else the form's own default. */
export function completeCaps(settings: OverseerSettings, defaults?: Partial<OverseerCaps>): OverseerSettings {
  const caps: Partial<OverseerCaps> = { ...((settings.caps as Partial<OverseerCaps> | undefined) ?? {}) };
  for (const k of CAP_KEYS) {
    if (typeof caps[k] === "number") continue;
    const d = defaults?.[k];
    caps[k] = typeof d === "number" ? d : DEFAULT_CAPS[k];
  }
  return { ...settings, caps: caps as OverseerCaps };
}

/**
 * The same, for a whole read of the settings: its defaults completed first. The notes each way per pairing likewise
 * (null is Unlimited and stays). OVR-005: a limit an older server didn't send is filled from the defaults.
 */
export function completeInfo<T extends { settings: OverseerSettings; defaults: { caps: OverseerCaps; pairNotesEachWay?: number } }>(info: T): T {
  const defaults = completeCaps({ caps: info.defaults?.caps ?? {} } as OverseerSettings).caps;
  const pairDefault = typeof info.defaults?.pairNotesEachWay === "number" ? info.defaults.pairNotesEachWay : DEFAULT_PAIR_NOTES;
  const settings = completeCaps(info.settings, defaults);
  const pair = settings.pairNotesEachWay;
  return {
    ...info,
    settings: { ...settings, pairNotesEachWay: pair === null || typeof pair === "number" ? pair : pairDefault },
    defaults: { ...info.defaults, caps: defaults, pairNotesEachWay: pairDefault },
  };
}

const trimEnd = (t: string) => t.replace(/\s*$/, "");

/**
 * The notes the user edited from `base`, onto the file's `fresh` notes. Untouched: the file's.
 * The file unchanged: the user's. The Overseer appended (sova_note append keeps the old text as a
 * prefix): the user's text with the appended lines after it. Anything else (sova_note replace):
 * null, a conflict the user has to settle. Pure. (OVR-008, OVR-056.)
 */
export function mergeNotes(mine: string, base: string, fresh: string): string | null {
  if (mine === base) return fresh;
  if (fresh === base || fresh === mine) return mine;
  const was = trimEnd(base);
  const now = trimEnd(fresh);
  if (!now.startsWith(was)) return null;
  const added = now.slice(was.length).trim();
  if (!added || trimEnd(mine).endsWith(added)) return mine;
  const head = trimEnd(mine);
  return `${head}${head ? "\n" : ""}${added}\n`;
}

export const NOTES_CONFLICT_MESSAGE =
  "The Overseer rewrote its standing notes while you were editing them, so your notes weren't saved. Your edit is still in the box: Save Changes again replaces the Overseer's version, and Cancel drops your edit, so the Overseer's version shows the next time you open Settings";

export const NOTES_TOO_LONG_MESSAGE =
  "The Overseer added to its standing notes while you were editing them, and together they're over 8,000 characters, so nothing was saved. Shorten the notes, then Save Changes again";

export const EXPLORER_NEEDS = "The idea explorer needs a model and an effort.";

/** How many of the per-message limits differ from their defaults (a cleared field counts). */
export function capsChangedFromDefault(caps: Partial<Record<keyof OverseerCaps, CapEntry>>, defaults: OverseerCaps): number {
  const same = (a: CapEntry | undefined, b: CapEntry | undefined) => Object.is(a, b) || (capOf(a) ?? Number.NaN) === (capOf(b) ?? Number.NaN);
  return PER_MESSAGE_CAP_KEYS.filter((k) => !same(caps[k], defaults[k])).length;
}

/** The folded Per-message limits group's head: "All at default", "2 changed from default". */
export const perMessageSummary = (changed: number): string => (changed === 0 ? "All at default" : `${changed} changed from default`);

/** Running at once's live line: the count now, of the number in the field, or of the saved limit while the field doesn't hold a valid one. */
export const runningNowLine = (running: number, field: CapEntry | null | undefined, saved: number): string => `Now: ${running} of ${capOf(field) ?? saved} running.`;

/** Add Quick Action stops at the most the server keeps. */
export const canAddQuickAction = (list: readonly OverseerQuickAction[]): boolean => list.length < QUICK_ACTIONS_MAX;

/** A fresh quick action: an id no other row has. */
export function newQuickAction(existing: readonly OverseerQuickAction[]): OverseerQuickAction {
  let n = existing.length + 1;
  const ids = new Set(existing.map((a) => a.id));
  while (ids.has(`custom-${n}`)) n++;
  return { id: `custom-${n}`, label: "", description: "", prompt: "" };
}

/** Moves row `i` by `delta` (−1 up, +1 down); out of range changes nothing. */
export function moveQuickAction<T>(list: readonly T[], i: number, delta: number): T[] {
  const j = i + delta;
  if (i < 0 || i >= list.length || j < 0 || j >= list.length) return [...list];
  const next = [...list];
  [next[i], next[j]] = [next[j]!, next[i]!];
  return next;
}

/** The three boxes' rules for one quick action: each sentence names it "Quick action {n}'s {field}". */
export function qaRule(n: number, field: keyof typeof QA_RULES) {
  return { ...QA_RULES[field], label: qaLabel(n, field) };
}

/** Claude Opus 5 — never offered for the explorer (plain or `[1m]`, bare or as a pi ref's id);
    Opus 5.5 (`claude-opus-5-5`) is a different id and stays. */
export const NEVER_EXPLORER_MODEL = /(^|\/)claude-opus-5(\[1m\])?$/;

/**
 * The exploratory agent row's model lists: Delegate's (for Claude Code, Sova's Claude catalog), minus
 * Claude Opus 5, plus the shipped default should a list not have it, offered with every effort its
 * backend takes. A backend that couldn't list its models stays unlisted (null).
 */
export function explorerOptions(options: DelegateOptions | undefined, info: BackendsInfo, shipped: WorkerChoice): DelegateOptions | undefined {
  if (!options) return undefined;
  return {
    backends: options.backends.map((b) => {
      if (b.models === null) return b;
      const models: DelegateModelOption[] = b.models.filter((m) => !NEVER_EXPLORER_MODEL.test(m.id));
      if (b.id === shipped.backend && !models.some((m) => m.id === shipped.model))
        models.unshift({ id: shipped.model, name: shipped.model, efforts: info.backends.find((x) => x.id === b.id)?.efforts ?? [shipped.effort] });
      return { ...b, models };
    }),
  };
}
