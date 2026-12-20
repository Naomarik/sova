import type { OverseerCaps, OverseerSaveResult, OverseerSettings, OverseerSettingsInfo } from "../../../shared/protocol";
import type { FormRead, FormSpec, ScreenForm, SettingIdsOf, Transport, Values, WriteAnswer } from "../../../shared/settings-kit";
import { DEFAULT_PAIR_NOTES, NOTES_MAX, NOTES_RULE, QUICK_ACTIONS_MAX, TOO_MANY_QUICK_ACTIONS, qaLabel, QA_RULES } from "../../../shared/overseer-limits";
import { problemOf } from "../../../shared/form-rules";
import { OVERSEER } from "../../../shared/settings/overseer";
import { knowDeclarations } from "../settings-kit/declarations";
import { readRoute, route } from "../settings-kit/http";
import { CAP_SETTING, EXPLORER_NEEDS, NOTES_CONFLICT_MESSAGE, NOTES_TOO_LONG_MESSAGE, completeInfo, mergeNotes } from "../overseer-form";

// This screen's declarations, from its own file (never shared/settings/index: a screen's chunk carries only its own).
knowDeclarations(OVERSEER);

/** Settings → Overseer's two routes: the settings file (GET/PUT) and the standing notes (GET/PUT with `base`). */
export const SETTINGS_ROUTE = "/api/settings/overseer";
export const NOTES_ROUTE = "/api/overseer/notes";

/** The settings the screen draws: every staged setting of the Overseer store (its memory switch is set from its chat). */
type Ids = Exclude<SettingIdsOf<"overseer">, "overseer.memory">;

export const OVERSEER_IDS = [
  "overseer.proactivity",
  "overseer.model",
  "overseer.thinking",
  "overseer.running-at-once",
  "overseer.sessions-created",
  "overseer.prompts-sent",
  "overseer.sessions-archived",
  "overseer.ideas-explored",
  "overseer.links-made",
  "overseer.organization-changes",
  "overseer.gatherings-started",
  "overseer.extension-commands",
  "overseer.pair-notes",
  "overseer.quick-actions",
  "overseer.notes",
  "overseer.explorer",
  "overseer.extra-instructions",
  "overseer.auto-resume",
] as const satisfies readonly Ids[];

export const OVERSEER_SETTING_IDS = OVERSEER_IDS.filter((id) => id !== "overseer.notes") as readonly Exclude<Ids, "overseer.notes">[];

/** Structural equality of two stored values (JSON-shaped), as the form's rebase compares them. */
function same(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  return ka.length === kb.length && ka.every((k) => Object.hasOwn(b, k) && same((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

/**
 * A read of the settings and the notes, with what the screen's views need (the file's path, the raw settings): the
 * one read feeds the form, the stored-in path, the notes merge and the reset summary (the live factory takes its
 * info from here, never a second GET).
 */
export interface OverseerRead extends FormRead<Ids> {
  readonly info: OverseerSettingsInfo;
  readonly notes: string;
}

/** The form's values from a settings file and the notes file (the defaults completed for an older server). */
export function overseerValues(settings: OverseerSettings, notes: string): Values<Ids> {
  const pair = settings.pairNotesEachWay;
  return {
    "overseer.proactivity": settings.proactivity,
    "overseer.model": settings.model,
    "overseer.thinking": settings.thinking,
    "overseer.running-at-once": settings.caps.concurrentSessions,
    "overseer.sessions-created": settings.caps.createPerTurn,
    "overseer.prompts-sent": settings.caps.promptsPerTurn,
    "overseer.sessions-archived": settings.caps.archivesPerTurn,
    "overseer.ideas-explored": settings.caps.explorePerTurn,
    "overseer.links-made": settings.caps.linksPerTurn,
    "overseer.organization-changes": settings.caps.orgWritesPerTurn,
    "overseer.gatherings-started": settings.caps.gatherPerTurn,
    "overseer.extension-commands": settings.caps.extRunsPerTurn,
    "overseer.pair-notes": pair === null || typeof pair === "number" ? pair : DEFAULT_PAIR_NOTES,
    "overseer.quick-actions": settings.quickActions.map((a) => ({ ...a })),
    "overseer.notes": notes,
    "overseer.explorer": { ...settings.explorer },
    "overseer.extra-instructions": settings.extraSystemPrompt,
    "overseer.auto-resume": settings.autoResume !== false,
  };
}

/** The settings file's whole shape from the form's values (its memory switch is kept by the server's PUT). */
function settingsBody(next: Values<Ids>): OverseerSettings {
  const caps = Object.fromEntries(Object.entries(CAP_SETTING).map(([id, key]) => [key, next[id as keyof typeof CAP_SETTING]])) as unknown as OverseerCaps;
  return {
    version: 2,
    model: next["overseer.model"],
    thinking: next["overseer.thinking"],
    extraSystemPrompt: next["overseer.extra-instructions"],
    proactivity: next["overseer.proactivity"],
    quickActions: next["overseer.quick-actions"].map((a) => ({ ...a })),
    caps,
    explorer: { ...next["overseer.explorer"] },
    autoResume: next["overseer.auto-resume"],
    pairNotesEachWay: next["overseer.pair-notes"],
  };
}

/**
 * The notes each form's draft was edited from, by transport (as Summaries does for its chain): each read shifts the
 * latest notes to the prior one, so the fresh read a save makes leaves the base before it in `priorNotes`.
 */
const priorNotes = new WeakMap<Transport, string>();
const latestNotes = new WeakMap<Transport, string>();

/** Both files, read afresh on every call (OVR-004): a failed read of either fails the form's load (Try Again reads both). */
async function read(t: Transport): Promise<OverseerRead> {
  const [rawInfo, notes] = await Promise.all([
    readRoute<OverseerSettingsInfo>(t, SETTINGS_ROUTE),
    readRoute<{ text: string }>(t, NOTES_ROUTE),
  ]);
  const info = completeInfo(rawInfo);
  const text = typeof notes?.text === "string" ? notes.text : "";
  const prev = latestNotes.get(t);
  if (prev !== undefined) priorNotes.set(t, prev);
  latestNotes.set(t, text);
  return { values: overseerValues(info.settings, text), info, notes: text };
}

/**
 * One staged form over two stores, as today (OVR-002, OVR-056): Save writes the settings file (the whole shape, on top
 * of the fresh read so a model the composer switched to meanwhile keeps its value) and the standing notes through
 * their own route with the fresh text as `base`, merging what the Overseer appended meanwhile (OVR-008). A clash or a
 * merged text over the limit refuses before anything is written; a settings write that lands before the notes write
 * fails answers partial (OVR-007). A file whose content would not change is not written.
 */
async function write(t: Transport, next: Values<Ids>, fresh: FormRead<Ids>): Promise<WriteAnswer<Ids>> {
  const f = fresh as OverseerRead;
  const freshNotes = f.notes;
  const freshSettings = f.info.settings;
  const baseNotes = priorNotes.get(t) ?? freshNotes;
  // The notes box's own rule refuses a typed value past 8,000 in the rule's own words, as the server's PUT does;
  // the merged-too-long refusal below is only for a text of the user's that passed and grew past the limit by an append.
  const ownNotesProblem = problemOf(NOTES_RULE, next["overseer.notes"]);
  if (ownNotesProblem) return { ok: false, outcome: "refused", message: ownNotesProblem, partial: false };
  const merged = mergeNotes(next["overseer.notes"], baseNotes, freshNotes);
  if (merged === null) return { ok: false, outcome: "refused", message: NOTES_CONFLICT_MESSAGE, partial: false };
  if (merged.length > NOTES_MAX) return { ok: false, outcome: "refused", message: NOTES_TOO_LONG_MESSAGE, partial: false };
  let info = f.info;
  let warnings: string[] = [];
  let settingsLanded = false;
  if (!OVERSEER_SETTING_IDS.every((id) => same(next[id], fresh.values[id]))) {
    const a = await route<OverseerSaveResult>(t, SETTINGS_ROUTE, { method: "PUT", body: settingsBody(next) });
    if (!a.ok) return { ok: false, outcome: a.outcome, message: a.message, partial: false, ...(a.status ? { status: a.status } : {}) };
    info = completeInfo(a.body);
    warnings = a.body.warnings ?? [];
    settingsLanded = true;
  }
  let savedNotes = freshNotes;
  if (merged !== freshNotes) {
    const n = await route<{ text: string }>(t, NOTES_ROUTE, { method: "PUT", body: { text: merged, base: freshNotes } });
    if (!n.ok) {
      const conflict = n.status === 409;
      return {
        ok: false,
        outcome: conflict ? "refused" : n.outcome,
        message: conflict ? NOTES_CONFLICT_MESSAGE : n.message,
        partial: settingsLanded,
        ...(n.status ? { status: n.status } : {}),
      };
    }
    savedNotes = typeof n.body?.text === "string" ? n.body.text : merged;
  }
  const settingsNow = settingsLanded ? info.settings : freshSettings;
  const answer: OverseerRead = { values: overseerValues(settingsNow, savedNotes), info: { ...info, settings: settingsNow }, notes: savedNotes };
  latestNotes.set(t, savedNotes);
  return { ok: true, read: answer, ...(warnings.length ? { notes: warnings } : {}) };
}

/**
 * Problems across fields, in page order, each in today's words (OVR-038…OVR-044, OVR-051): over 12 quick actions;
 * each quick action's three boxes (named "Quick action {n}'s label"); the idea explorer's missing model or effort.
 */
function check(next: Values<Ids>): string | null {
  const actions = next["overseer.quick-actions"];
  if (actions.length > QUICK_ACTIONS_MAX) return TOO_MANY_QUICK_ACTIONS;
  for (let i = 0; i < actions.length; i++) {
    const a = actions[i]!;
    for (const k of ["label", "description", "prompt"] as const) {
      const why = problemOf(QA_RULES[k], a[k], qaLabel(i + 1, k));
      if (why) return why;
    }
  }
  const explorer = next["overseer.explorer"];
  if (!explorer.model || !explorer.effort) return EXPLORER_NEEDS;
  return null;
}

/** Overseer's one staged form, typed by its settings (the screen makes it from this). */
export const OVERSEER_FORM: FormSpec<Ids> & { readonly screen: "overseer" } = {
  screen: "overseer",
  label: "Overseer",
  save: "staged",
  settings: OVERSEER_IDS,
  read,
  write,
  check,
  // Desk 6 S4: master refreshes both files after any failed save (src/lib/overseer-draft.ts:242-249), so a plain
  // failed save keeps master's request count (GET, GET, PUT, GET, GET) and untouched fields follow the re-read.
  rereadAfterFailedSave: true,
};

/** Settings → Overseer's forms (shared/settings-kit/field.ts `ScreenForm`). */
export const FORMS: readonly ScreenForm<"overseer">[] = [OVERSEER_FORM];
