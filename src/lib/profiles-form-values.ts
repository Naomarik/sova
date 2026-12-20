// Settings → Profiles' form values: the draft ↔ the three settings' values (read by the form's read and its lazy
// write half; also the saved draft of a listing).
import { OFF_KEY, type ProfilesListing } from "../../shared/profiles";
import type { SettingIdsOf, Values } from "../../shared/settings-kit";
import { defaultFieldOf } from "./profiles-parts";
import { editableDraftOf, type ProfilesDraft } from "./profiles-settings";
import { profilesListingNow } from "./profiles-state";

type Ids = SettingIdsOf<"profiles">;

export const defaultKeyOf = (l: ProfilesListing): string => l.defaultProfile?.key ?? OFF_KEY;
/** The editor's saved draft: yours and the built-in profiles (a built-in's first change is an edit of its draft row). */
export const savedDraftOf = (l: ProfilesListing): ProfilesDraft => editableDraftOf(l.joined ?? [], defaultKeyOf(l));

/** The three settings' values from one draft: the session halves, the helper library, and the stored default's id. */
export function valuesOfDraft(d: ProfilesDraft, listing: ProfilesListing | null = profilesListingNow()): Values<Ids> {
  return {
    "profiles.yours": { rows: d.rows } as unknown as unknown[],
    "profiles.helpers": { library: d.library } as unknown as unknown[],
    "profiles.default": defaultFieldOf(d, listing),
  };
}
