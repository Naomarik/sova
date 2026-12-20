import type { ProfilesListing } from "../../../shared/profiles";
import type { FormRead, FormSpec, ScreenForm, SettingIdsOf, Transport, Values, WriteAnswer } from "../../../shared/settings-kit";
import { PROFILES } from "../../../shared/settings/profiles";
import { knowDeclarations } from "../settings-kit/declarations";
import { readRoute } from "../settings-kit/http";
import { firstIssue } from "../../../shared/form-rules";
import { profilesDraftFields } from "../profiles-settings";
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

/** Every profile's checks in list order (master's draft-store fields): names, This chat's effort, limit boxes and each library half's rows. */
function check(next: Values<Ids>): string | null {
  const d = mergedDraft(next["profiles.yours"], next["profiles.helpers"], next["profiles.default"] as string | null);
  const listing = profilesListingNow();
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
