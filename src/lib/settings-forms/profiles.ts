import type { ProfileSaveRequest, ProfilesListing, ProfileWriteAnswer } from "../../../shared/profiles";
import { OFF_KEY } from "../../../shared/profiles";
import type { FormRead, FormSpec, ScreenForm, SettingIdsOf, Transport, Values, WriteAnswer } from "../../../shared/settings-kit";
import { PROFILES } from "../../../shared/settings/profiles";
import { knowDeclarations } from "../settings-kit/declarations";
import { readRoute, route, type RouteAnswer } from "../settings-kit/http";
import { canonical, draftOf, isNewKey, nameIssue, type ProfilesDraft } from "../profiles-settings";
import { mergedDraft } from "../profiles-parts";
import { profilesListingNow, setProfilesListing } from "../profiles-state";

// This screen's declarations, from its own file (never shared/settings/index: a screen's chunk carries only its own).
knowDeclarations(PROFILES);

type Ids = SettingIdsOf<"profiles">;

/** The profiles listing route, with the open chat's folder and path when known. */
export const PROFILES_ROUTE = "/api/profiles";

let query: { cwd: string | null; path: string | null } = { cwd: null, path: null };
/** The folder and chat path the page reads Profiles for (the open session's folder; the chat Settings opened from). */
export const setProfilesQuery = (next: { cwd?: string | null; path?: string | null }): void => {
  query = { cwd: next.cwd ?? null, path: next.path ?? null };
};

const listingPath = (): string => {
  const q = new URLSearchParams();
  if (query.cwd) q.set("cwd", query.cwd);
  if (query.path) q.set("path", query.path);
  const s = q.toString();
  return s ? `${PROFILES_ROUTE}?${s}` : PROFILES_ROUTE;
};

export const defaultKeyOf = (l: ProfilesListing): string => l.defaultProfile?.key ?? OFF_KEY;
export const savedDraftOf = (l: ProfilesListing): ProfilesDraft => draftOf(l.joined ?? [], defaultKeyOf(l));

/** The three settings' values from one draft: the session halves, the helper library, and the default key. */
export function valuesOfDraft(d: ProfilesDraft): Values<Ids> {
  return {
    "profiles.yours": { rows: d.rows } as unknown as unknown[],
    "profiles.helpers": { library: d.library } as unknown as unknown[],
    "profiles.default": d.default,
  };
}

async function read(t: Transport): Promise<FormRead<Ids>> {
  const listing = await readRoute<ProfilesListing>(t, listingPath());
  setProfilesListing(listing);
  return { values: valuesOfDraft(savedDraftOf(listing)) };
}

/** A reason as the server says it: no trailing full stop, so the kit's sentence adds one. */
const reasonOf = (message: string): string => message.replace(/\.$/, "");

/** The library writer's notes that are about what this save touched. */
function notesFor(notes: readonly string[], touched: ReadonlySet<string>): string[] {
  const names = [...touched].filter(Boolean);
  return notes.filter((n) => names.some((name) => n.includes(`${name}: `)));
}

/** `d` with each written new profile under its saved key, and its library half under the saved one's id. */
function remapped(d: ProfilesDraft, keys: ReadonlyMap<string, string>, saved: ProfilesDraft): ProfilesDraft {
  const next: ProfilesDraft = JSON.parse(JSON.stringify(d)) as ProfilesDraft;
  for (const row of next.rows) {
    const to = keys.get(row.key);
    if (!to) continue;
    const lib = saved.rows.find((r) => r.key === to)?.lib ?? null;
    if (row.lib && lib && row.lib !== lib) {
      next.library[lib] = next.library[row.lib]!;
      delete next.library[row.lib];
    }
    if (next.default === row.key) next.default = to;
    row.key = to;
    row.lib = lib ?? row.lib;
  }
  return next;
}

/**
 * One staged form over the three stores (PRF-002): your profiles' session halves (session-profiles.json), the
 * helper library (subagent-profiles.json) and this computer's default (default-profile.json, with its older mirror
 * files written to match by the server). Save sends each removed profile's delete or reset, each changed profile's
 * halves (a shared library half once), then the default, last. A failure after some landed is partial: the kit says
 * so and re-reads what landed.
 */
async function write(t: Transport, next: Values<Ids>, fresh: FormRead<Ids>): Promise<WriteAnswer<Ids>> {
  const d = mergedDraft(next["profiles.yours"], next["profiles.helpers"], next["profiles.default"] as string | null);
  const base = mergedDraft(fresh.values["profiles.yours"], fresh.values["profiles.helpers"], fresh.values["profiles.default"] as string | null);
  // The listing the fresh read (the kit's own, just before this write) wrote is the base for deletes and edited built-ins.
  const freshListing = listingSnapshot();
  const joined = freshListing?.joined ?? [];
  const edited = new Set(joined.filter((j) => j.group === "yours" && j.replaces).map((j) => j.key));
  const cwd = query.cwd ?? undefined;

  let last: ProfilesListing | null = null;
  let wrote = false;
  const notes: string[] = [];
  const touched = new Set<string>();
  const keys = new Map<string, string>();
  type StepAnswer = { ok: true; body: ProfileWriteAnswer } | { ok: false; outcome: "refused" | "failed"; message: string; status?: number };
  const step = async (fn: () => Promise<RouteAnswer<ProfileWriteAnswer>>): Promise<StepAnswer | { partial: true; failure: Extract<RouteAnswer<unknown>, { ok: false }> }> => {
    const a = await fn();
    if (!a.ok) {
      if (!wrote || !last) return a;
      // Part of it landed: keep what did, so the kit's re-read takes it, and say the form is partial.
      setProfilesListing(last);
      return { partial: true, failure: a };
    }
    last = a.body;
    wrote = true;
    for (const n of (a.body as ProfileWriteAnswer & { warnings?: string[] }).warnings ?? []) if (!notes.includes(n)) notes.push(n);
    return a;
  };

  // Deletes first, so a new profile may take a removed one's name; the old default's last, after the default moved off it.
  const gone = base.rows.filter((r) => !d.rows.some((x) => x.key === r.key)).map((r) => r.key);
  const remove = (key: string) => (edited.has(key) ? { key, reset: true, ...(cwd ? { cwd } : {}) } : { key, ...(cwd ? { cwd } : {}) });
  for (const key of gone) {
    if (key !== base.default || edited.has(key)) {
      const a = await step(() => route<ProfileWriteAnswer>(t, "/api/profiles/mine/delete", { method: "POST", body: remove(key) }));
      if ("partial" in a) return { ok: false, outcome: a.failure.outcome, message: reasonOf(a.failure.message), partial: true, ...(a.failure.status ? { status: a.failure.status } : {}) };
      if (!a.ok) return { ok: false, outcome: a.outcome, message: reasonOf(a.message), partial: false, ...(a.status ? { status: a.status } : {}) };
    }
  }
  const sent = new Set<string>();
  const touchedNames = touched;
  for (const r of d.rows) {
    const body = requestOf(d, base, r.key, sent, cwd);
    if (!body) continue;
    touchedNames.add(r.name);
    const before = base.rows.find((x) => x.key === r.key);
    if (before) touchedNames.add(before.name);
    const a = await step(() => route<ProfileWriteAnswer>(t, "/api/profiles/mine", { method: "POST", body: body as ProfileSaveRequest }));
    if ("partial" in a) return { ok: false, outcome: a.failure.outcome, message: reasonOf(a.failure.message), partial: true, ...(a.failure.status ? { status: a.failure.status } : {}) };
    if (!a.ok) return { ok: false, outcome: a.outcome, message: reasonOf(a.message), partial: false, ...(a.status ? { status: a.status } : {}) };
    if (isNewKey(r.key) && a.body.savedKey) keys.set(r.key, a.body.savedKey);
  }
  if (d.default !== base.default) {
    const key = keys.get(d.default) ?? d.default;
    const a = await step(() => route<ProfileWriteAnswer>(t, "/api/profiles/default", { method: "PUT", body: { key, ...(cwd ? { cwd } : {}) } }));
    if ("partial" in a) return { ok: false, outcome: a.failure.outcome, message: reasonOf(a.failure.message), partial: true, ...(a.failure.status ? { status: a.failure.status } : {}) };
    if (!a.ok) return { ok: false, outcome: a.outcome, message: reasonOf(a.message), partial: false, ...(a.status ? { status: a.status } : {}) };
  }
  if (gone.includes(base.default) && !edited.has(base.default)) {
    const a = await step(() => route<ProfileWriteAnswer>(t, "/api/profiles/mine/delete", { method: "POST", body: { key: base.default, ...(cwd ? { cwd } : {}) } }));
    if ("partial" in a) return { ok: false, outcome: a.failure.outcome, message: reasonOf(a.failure.message), partial: true, ...(a.failure.status ? { status: a.failure.status } : {}) };
    if (!a.ok) return { ok: false, outcome: a.outcome, message: reasonOf(a.message), partial: false, ...(a.status ? { status: a.status } : {}) };
  }
  if (!last) return { ok: true, read: { values: valuesOfDraft(remapped(d, keys, base)) }, notes: [] };
  const answer = last as ProfilesListing;
  setProfilesListing(answer);
  const saved = savedDraftOf(answer);
  const warnings = notesFor(notes, touched);
  return { ok: true, read: { values: valuesOfDraft(saved) }, ...(warnings.length ? { notes: warnings } : {}) };
}

/** The listing the form's most recent read or save wrote (profiles-state): the base for a save's deletes. */
function listingSnapshot(): ProfilesListing | null {
  return profilesListingNow();
}

/** The halves of `row` that changed since `base`, as the save request says them; null when nothing did. */
function requestOf(d: ProfilesDraft, base: ProfilesDraft, key: string, sentLibs: Set<string>, cwd: string | undefined): ProfileSaveRequest | null {
  const row = d.rows.find((r) => r.key === key)!;
  const before = base.rows.find((r) => r.key === key);
  const body: ProfileSaveRequest = { name: row.name, ...(cwd ? { cwd } : {}) };
  let changed = !before || before.name !== row.name;
  if (!isNewKey(key)) body.key = key;
  if (row.starts && (!before || canonical(row.starts) !== canonical(before.starts))) {
    body.starts = row.starts;
    changed = true;
  }
  if (before ? row.model !== before.model : row.model !== null) {
    body.model = row.model;
    changed = true;
  }
  if (before ? row.thinking !== before.thinking : row.thinking !== null) {
    body.thinking = row.thinking || null;
    changed = true;
  }
  const h = row.lib ? d.library[row.lib] : undefined;
  if (h && row.lib && !sentLibs.has(row.lib) && (!before || before.lib !== row.lib || canonical(h) !== canonical(base.library[row.lib] ?? null))) {
    body.helpers = h;
    sentLibs.add(row.lib);
    changed = true;
  }
  return changed ? body : null;
}

/** Every profile's checks in list order: its name (Off, taken) and its This chat rows' effort. */
function check(next: Values<Ids>): string | null {
  const d = mergedDraft(next["profiles.yours"], next["profiles.helpers"], next["profiles.default"] as string | null);
  for (const row of d.rows) {
    const issue = nameIssue(d, row.key);
    if (issue) return issue;
    if (row.model && row.thinking === "") return `${row.name}'s This chat rows each need a model and an effort.`;
  }
  return null;
}

/** Settings → Profiles' one staged form, typed by its settings (the screen makes it from this). */
export const PROFILES_FORM: FormSpec<Ids> & { readonly screen: "profiles" } = {
  screen: "profiles",
  label: "Profiles",
  save: "staged",
  settings: ["profiles.yours", "profiles.helpers", "profiles.default"],
  read,
  write,
  check,
};

/** Settings → Profiles' forms (shared/settings-kit/field.ts `ScreenForm`). */
export const FORMS: readonly ScreenForm<"profiles">[] = [PROFILES_FORM];
