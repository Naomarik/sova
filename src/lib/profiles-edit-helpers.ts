// Settings → Profiles' click/Save-only helpers (Kit lazy splits): new, duplicate, reset, delete and Set All To draft
// changes, typed draft numbers and save notes. Imported by profiles-edits (first edit-button press), profiles-write
// (at Save) and the Set All To pick (profiles-lazy), never by the screen's open chunk.
import type { DelegateBackendId, WorkerChoice } from "../../shared/protocol";
import type { FormBinding } from "../../shared/settings-kit";
import { check } from "../../shared/form-rules";
import { TEAM_NUMBERS, TEAM_RULES, type TeamNumberField } from "../../shared/subagent-limits";
import { LIMIT_KEYS } from "../../shared/profiles";
import { canonical, deleteRefusal, helpersOf, startsOf, plainStarts, LIMIT_RULES, type DraftRow, type Helpers, type JoinedRowWire, type ProfilesDraft, type Starts, CLAUDE_PROVIDER } from "./profiles-settings";
import { mergedDraft, setRowsAndLibrary } from "./profiles-parts";
import { modelEfforts } from "./delegate-form";
import { profilesModelsNow, profilesOptionsNow } from "./profiles-state";
import { modelList } from "./models";

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

export { isNewKey } from "./profiles-settings";

/**
 * A built-in profile's first change in the editor (§app.settings-dialog/profiles): the change goes into a copy of it
 * under Yours, both parts, under the built-in's own name, so once saved it takes the built-in's place (a profile of
 * yours named like a built-in replaces it) and is frozen as yours. Saved with Save Changes, like New Profile. Answers
 * the new draft and the new row's key; `d` unchanged when one of yours already has that name.
 */
export function withMadeYours(d: ProfilesDraft, w: Pick<JoinedRowWire, "name" | "session" | "library">): { draft: ProfilesDraft; key: string | null } {
  if (d.rows.some((r) => r.name.toLowerCase() === w.name.toLowerCase())) return { draft: d, key: null };
  return withNewProfile(
    d,
    {
      model: w.session?.model ?? null,
      thinking: w.session?.thinking ?? null,
      helpers: w.library ? helpersOf(w.library) : null,
      starts: w.session ? startsOf(w.session) : null,
      name: w.name,
    },
    null,
  );
}

/**
 * Where an edit of `key` in the editor goes (§app.settings-dialog/profiles): a row of yours, as it is; a built-in
 * one's first change makes the copy of yours in its place (withMadeYours) and records it in `copies` (built-in key →
 * the copy's draft key), so later changes go to that copy. Pure: answers the draft and copies to keep.
 */
export function editTarget(
  d: ProfilesDraft,
  copies: Readonly<Record<string, string>>,
  wire: readonly JoinedRowWire[],
  key: string,
): { to: string; draft: ProfilesDraft; copies: Record<string, string> } {
  const w = wire.find((x) => x.key === key);
  if (!w || w.group !== "builtin") return { to: key, draft: d, copies: { ...copies } };
  const had = copies[key];
  if (had && d.rows.some((r) => r.key === had)) return { to: had, draft: d, copies: { ...copies } };
  const out = withMadeYours(d, w);
  if (!out.key) return { to: key, draft: d, copies: { ...copies } };
  return { to: out.key, draft: out.draft, copies: { ...copies, [key]: out.key } };
}

export function withReset(d: ProfilesDraft, key: string): ProfilesDraft {
  const next = clone(d);
  const row = next.rows.find((r) => r.key === key);
  next.rows = next.rows.filter((r) => r.key !== key);
  if (row?.lib && !next.rows.some((r) => r.lib === row.lib)) delete next.library[row.lib];
  return next;
}


/** A helper's pick as the chat's own model ref: a Claude Code model runs under its provider, a pi model is its ref. */
export const chatRefOf = (backend: DelegateBackendId, model: string): string => (backend === "claude-code" ? `${CLAUDE_PROVIDER}/${model}` : model);
/** The chat's own model ref as a helper's pick. */
export function choiceOfRef(ref: string): { backend: DelegateBackendId; model: string } {
  return ref.startsWith(`${CLAUDE_PROVIDER}/`) ? { backend: "claude-code", model: ref.slice(CLAUDE_PROVIDER.length + 1) } : { backend: "pi", model: ref };
}

/** What Set All To needs to know: the efforts a helper's model takes and the chat's thinking ladder for a ref (null: can't say, keeps it). */
export interface SetAllLookup {
  efforts(backend: DelegateBackendId, model: string): readonly string[] | null;
  levels(ref: string): readonly string[] | null;
}

/**
 * Set All To (§app.settings-dialog/profile-set-all): every model row of `key`'s Models part, This
 * chat included, to `pick`, on the model's own backend; each row keeps its effort where the new
 * model takes it and is left blank otherwise (so Save waits, as one row's model change does). A
 * row that holds no model (a spec writer that is off, the team roles on the default model) stays as it is: it has nothing to change. Fallbacks stay.
 */
export function setAllTo(d: ProfilesDraft, key: string, pick: { backend: DelegateBackendId; model: string }, look: SetAllLookup): ProfilesDraft {
  const next = clone(d);
  const row = next.rows.find((r) => r.key === key);
  if (!row) return d;
  const ref = chatRefOf(pick.backend, pick.model);
  const levels = look.levels(ref);
  row.model = ref;
  // As a helper row's: an effort the new model doesn't take is left blank, and Save waits for one.
  if (row.thinking && levels !== null && !levels.includes(row.thinking)) row.thinking = "";
  if (row.starts === null) row.starts = plainStarts();
  const h = row.lib ? next.library[row.lib] : undefined;
  if (h) {
    const efforts = look.efforts(pick.backend, pick.model);
    const to = (c: { backend: DelegateBackendId; model: string; effort?: string }) => {
      const effort = c.effort ?? "";
      c.backend = pick.backend;
      c.model = pick.model;
      c.effort = efforts === null || efforts.includes(effort) ? effort : "";
    };
    for (const k of Object.keys(h.delegate) as (keyof Helpers["delegate"])[]) to(h.delegate[k].primary);
    if (h.teams) {
      to(h.teams.coordinator.primary as WorkerChoice);
      to(h.teams.monitor.primary as WorkerChoice);
    }
    if (h.specWriter) to(h.specWriter.primary);
    if (h.reviewer) to(h.reviewer.primary);
  }
  return next;
}


/** "New profile", then "New profile 2", … — the first one no profile of yours has. */
export function newProfileName(d: ProfilesDraft, base = "New profile"): string {
  const taken = new Set(d.rows.map((r) => r.name.toLowerCase()));
  if (!taken.has(base.toLowerCase())) return base;
  for (let n = 2; ; n++) if (!taken.has(`${base} ${n}`.toLowerCase())) return `${base} ${n}`;
}
let seq = 0;
const newKey = () => `new:${Date.now().toString(36)}${(seq++).toString(36)}`;

/**
 * New Profile (§app.settings-dialog/profiles): under Yours, named "New profile", with the models of
 * `from` (the profile open in the editor, or the default's when Off is) and plain When a Chat Starts;
 * both halves, linked, saved with Save Changes. `fallbackHelpers` is the library's template, for a
 * source with no helpers. Answers the new draft and the new row's key.
 */
export function withNewProfile(
  d: ProfilesDraft,
  from: { model: string | null; thinking: DraftRow["thinking"]; helpers: Helpers | null; starts?: Starts | null; name?: string } | null,
  fallbackHelpers: Helpers | null,
): { draft: ProfilesDraft; key: string } {
  const next = clone(d);
  const key = newKey();
  const helpers = from?.helpers ?? fallbackHelpers;
  const lib = helpers ? key : null;
  if (lib && helpers) next.library[lib] = { ...clone(helpers), members: null };
  next.rows.push({ key, name: newProfileName(d, from?.name ?? "New profile"), starts: from?.starts ? clone(from.starts) : plainStarts(), model: from?.model ?? null, thinking: from?.thinking ?? null, lib });
  return { draft: next, key };
}

/** Duplicate: "{name} copy", both halves copied (its own library half, never shared with the original). */
export function withDuplicate(d: ProfilesDraft, key: string, fallbackHelpers: Helpers | null): { draft: ProfilesDraft; key: string } {
  const row = d.rows.find((r) => r.key === key);
  if (!row) return { draft: d, key };
  return withNewProfile(d, { model: row.model, thinking: row.thinking, helpers: row.lib ? (d.library[row.lib] ?? null) : null, starts: row.starts, name: `${row.name} copy` }, row.lib ? fallbackHelpers : null);
}


/** Delete: refused for the default (deleteRefusal); a library half another profile still links stays. */
export function withDeleted(d: ProfilesDraft, key: string, derivedDefault: string | null = null): ProfilesDraft | string {
  const refused = deleteRefusal(d, key, derivedDefault);
  if (refused) return refused;
  const next = clone(d);
  const row = next.rows.find((r) => r.key === key);
  next.rows = next.rows.filter((r) => r.key !== key);
  if (row?.lib && !next.rows.some((r) => r.lib === row.lib)) delete next.library[row.lib];
  return next;
}


/** Each team number box's typed text as its number, so a draft compares and saves as the file holds it. */
export function typedHelpers(h: Helpers): Helpers {
  const out = clone(h);
  for (const f of Object.keys(TEAM_RULES) as TeamNumberField[]) {
    const path = TEAM_NUMBERS[f].path;
    const parent = path.slice(0, -1).reduce<any>((o, k) => o?.[k], out.teams);
    const r = parent ? check(TEAM_RULES[f], parent[path.at(-1)!]) : null;
    if (r?.ok) parent[path.at(-1)!] = r.value;
  }
  return out;
}
/** Each limit box's typed text as its number. */
function typedStarts(s: Starts | null): Starts | null {
  if (!s) return s;
  const out = clone(s);
  for (const k of LIMIT_KEYS) {
    const r = check(LIMIT_RULES[k], (out.limits as unknown as Record<string, unknown>)[k]);
    if (r.ok) out.limits[k] = r.value as number;
  }
  return out;
}
export const typedDraft = (d: ProfilesDraft): ProfilesDraft => ({
  ...d,
  rows: d.rows.map((r) => ({ ...r, starts: typedStarts(r.starts) })),
  library: Object.fromEntries(Object.entries(d.library).map(([k, h]) => [k, typedHelpers(h)])),
});


/** The library writer's notes that are about what this save touched (a note names its slot "{profile}: {slot}"). */
export function notesFor(notes: readonly string[], touched: ReadonlySet<string>): string[] {
  const names = [...touched].filter(Boolean);
  return notes.filter((n) => names.some((name) => n.includes(`${name}: `)));
}


/** Set All To over the page's form: every model row of `key`'s Models part, This chat included, to `pick`. */
export function setAllProfile(form: FormBinding<any>, key: string, pick: { backend: DelegateBackendId; model: string }): void {
  const d = mergedDraft(form.field("profiles.yours" as never).value(), form.field("profiles.helpers" as never).value(), form.field("profiles.default" as never).value() as string | null);
  const options = profilesOptionsNow();
  const models = profilesModelsNow() ?? modelList();
  const next = setAllTo(d, key, pick, {
    efforts: (b, m) => modelEfforts(options, b, m),
    levels: (ref) => models?.find((x) => x.ref === ref)?.thinkingLevels ?? null,
  });
  setRowsAndLibrary(form, next.rows, next.library);
}
