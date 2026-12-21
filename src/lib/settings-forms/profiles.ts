import type { ProfilesListing } from "../../../shared/profiles";
import type { FormRead, FormSpec, ScreenForm, SettingIdsOf, Transport, Values, WriteAnswer } from "../../../shared/settings-kit";
import { PROFILES } from "../../../shared/settings/profiles";
import { knowDeclarations } from "../settings-kit/declarations";
import { readRoute } from "../settings-kit/http";
import { firstIssue } from "../../../shared/form-rules";
import { nameIssue, profilesDraftFields, type ProfilesDraft } from "../profiles-settings";
import { mergedDraft } from "../profiles-parts";
import { savedDraftOf, valuesOfDraft } from "../profiles-form-values";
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

let writeLoaded = false;
/** Whether the save half (./profiles-write) has loaded yet (the unit DOM test checks it loads on Save only). */
export const profilesWriteLoadedNow = (): boolean => writeLoaded;

const listingPath = (): string => {
  const q = new URLSearchParams();
  if (query.cwd) q.set("cwd", query.cwd);
  if (query.path) q.set("path", query.path);
  const s = q.toString();
  return s ? `${PROFILES_ROUTE}?${s}` : PROFILES_ROUTE;
};

async function read(t: Transport): Promise<FormRead<Ids>> {
  const listing = await readRoute<ProfilesListing>(t, listingPath());
  setProfilesListing(listing);
  return { values: valuesOfDraft(savedDraftOf(listing), listing) };
}

/**
 * Settings → Profiles' one staged form (PRF-002): your profiles' session halves (session-profiles.json), the helper
 * library (subagent-profiles.json) and this computer's default (default-profile.json, with its older mirror files
 * written to match by the server). The save half loads on Save (./profiles-write via user-action import); a failure
 * after some landed is partial: the kit says so and re-reads what landed.
 */

/**
 * An unfinished helper slot's sentence, in master slotIssue's words exactly (master src/lib/delegate-form.ts:177-178:
 * "Choose a model." then "Choose an effort."): Add Fallback starts a blank fallback, and Save waits for it.
 */
function helperSlotProblem(d: ProfilesDraft): string | null {
  const seen = new Set<string>();
  for (const row of d.rows) {
    if (!row.lib || seen.has(row.lib)) continue;
    const h = d.library[row.lib];
    if (!h) continue;
    seen.add(row.lib);
    const slots: (({ model?: string; effort?: string } | null | undefined))[] = [];
    for (const k of ["planning", "investigation", "routine", "complex"] as const) if (h.delegate[k]) slots.push(h.delegate[k].primary, h.delegate[k].fallback);
    if (h.teams) for (const k of ["coordinator", "monitor"] as const) slots.push(h.teams[k].primary as never, h.teams[k].fallback as never);
    if (h.specWriter) slots.push(h.specWriter.primary, h.specWriter.fallback);
    if (h.reviewer) slots.push(h.reviewer.primary, h.reviewer.fallback);
    for (const c of slots) {
      if (!c) continue;
      if (!c.model) return "Choose a model.";
      if (!c.effort) return "Choose an effort.";
    }
  }
  return null;
}

/** Every profile's checks in list order: names, This chat's effort, each library half's unfinished helper slots, then master's draft-store fields. */
function check(next: Values<Ids>): string | null {
  const d = mergedDraft(next["profiles.yours"], next["profiles.helpers"], next["profiles.default"] as string | null);
  const listing = profilesListingNow();
  for (const row of d.rows) {
    const issue = nameIssue(d, row.key);
    if (issue) return issue;
    if (row.model && row.thinking === "") return `${row.name}'s This chat rows each need a model and an effort.`;
  }
  const slot = helperSlotProblem(d);
  if (slot) return slot;
  return firstIssue(profilesDraftFields(d, listing ? savedDraftOf(listing) : null))?.message ?? null;
}

/** Settings → Profiles' one staged form, typed by its settings (the screen makes it from this). */
export const PROFILES_FORM: FormSpec<Ids> & { readonly screen: "profiles" } = {
  screen: "profiles",
  label: "Profiles",
  save: "staged",
  settings: ["profiles.yours", "profiles.helpers", "profiles.default"],
  read,
  async write(t: Transport, next: Values<Ids>, fresh: FormRead<Ids>): Promise<WriteAnswer<Ids>> {
    const m = await import(/* user-action */ "../profiles-write");
    writeLoaded = true;
    return m.writeProfiles(t, next, fresh, query.cwd ?? undefined);
  },
  check,
};

/** Settings → Profiles' forms (shared/settings-kit/field.ts `ScreenForm`). */
export const FORMS: readonly ScreenForm<"profiles">[] = [PROFILES_FORM];
