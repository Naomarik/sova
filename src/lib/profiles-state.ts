import { createSignal } from "solid-js";
import type { ProfilesListing } from "../../shared/profiles";
import type { SubagentProfilesInfo } from "../../shared/subagent-profiles";
import type { DelegateOptions, DelegateSettingsInfo, ModelInfo } from "../../shared/protocol";
import type { TeamDefaultsInfo } from "../../shared/team-defaults";
import type { ProfilesPart } from "./settings-nav";

/**
 * What Settings → Profiles reads and holds beside its one form's values: the profiles listing (written by the form's
 * own read and saves — no second GET), this computer's helper library, Delegate's offer, the legacy Delegate and team
 * files, the model list, whether adversarial review is on, the library's replaced notice, and the screen's own
 * temporary state (the open profile, its part, a built-in's draft copy, the action-refused line, the rows opened in
 * the Models editor, the focused Spec writer). R1 named states set an override (ProfilesOverride) in place of the live
 * values, so the page and its named states draw each state. No DOM.
 */
export interface ProfilesRestoreState {
  restoring?: boolean;
  error?: string | null;
  restoredFile?: string | null;
}

export interface ProfilesOverride {
  listing?: ProfilesListing | null;
  library?: SubagentProfilesInfo | null;
  options?: DelegateOptions | undefined;
  optionsLoading?: boolean;
  optionsError?: boolean;
  delegateSettings?: DelegateSettingsInfo | undefined;
  teamDefaults?: TeamDefaultsInfo | undefined;
  models?: ModelInfo[] | null;
  claudeLastKnown?: boolean;
  adversarialReview?: boolean;
  restore?: ProfilesRestoreState;
  picked?: string | null;
  part?: ProfilesPart;
  copies?: Record<string, string>;
  actionError?: string | null;
  focusSpec?: boolean;
  openRows?: readonly string[];
  moreOpen?: boolean;
  hideError?: string | null;
  approveError?: string | null;
}

interface LiveState {
  listing: ProfilesListing | null;
  libraryInfo: SubagentProfilesInfo | null;
  options: DelegateOptions | undefined;
  optionsLoading: boolean;
  optionsError: boolean;
  delegateSettings: DelegateSettingsInfo | undefined;
  teamDefaults: TeamDefaultsInfo | undefined;
  models: ModelInfo[] | null;
  adversarialReview: boolean;
  restore: ProfilesRestoreState;
  picked: string | null;
  part: ProfilesPart;
  copies: Record<string, string>;
  actionError: string | null;
  focusSpec: boolean;
  openRows: readonly string[];
  moreOpen: boolean;
}

const [live, setLive] = createSignal<LiveState>({
  listing: null,
  libraryInfo: null,
  options: undefined,
  optionsLoading: false,
  optionsError: false,
  delegateSettings: undefined,
  teamDefaults: undefined,
  models: null,
  adversarialReview: false,
  restore: {},
  picked: null,
  part: "models",
  copies: {},
  actionError: null,
  focusSpec: false,
  openRows: [],
  moreOpen: false,
});
const put = <K extends keyof LiveState>(k: K, v: LiveState[K]): void => void setLive((s) => ({ ...s, [k]: v }));

export const setProfilesListing = (next: ProfilesListing | null): void => put("listing", next);
export const setProfilesLibraryInfo = (next: SubagentProfilesInfo | null): void => put("libraryInfo", next);
export const setProfilesOptions = (next: DelegateOptions | undefined): void => put("options", next);
export const setProfilesOptionsLoading = (next: boolean): void => put("optionsLoading", next);
export const setProfilesOptionsError = (next: boolean): void => put("optionsError", next);
export const setProfilesDelegateSettings = (next: DelegateSettingsInfo | undefined): void => put("delegateSettings", next);
export const setProfilesTeamDefaults = (next: TeamDefaultsInfo | undefined): void => put("teamDefaults", next);
export const setProfilesModels = (next: ModelInfo[] | null): void => put("models", next);
export const setProfilesAdversarialReview = (next: boolean): void => put("adversarialReview", next);
export const setProfilesRestore = (next: ProfilesRestoreState): void => put("restore", next);
export const setProfilesPicked = (next: string | null): void => put("picked", next);
export const setProfilesPart = (next: ProfilesPart): void => put("part", next);
export const setProfilesCopies = (next: Record<string, string>): void => put("copies", next);
export const setProfilesActionError = (next: string | null): void => put("actionError", next);
export const setProfilesFocusSpec = (next: boolean): void => put("focusSpec", next);
export const setProfilesOpenRows = (next: readonly string[]): void => put("openRows", next);
export const setProfilesMoreOpen = (next: boolean): void => put("moreOpen", next);

/** The visit's temporary state, cleared when the screen is left or Settings closes. */
export function resetProfilesVisit(): void {
  setLive((s) => ({ ...s, picked: null, part: "models", copies: {}, actionError: null, focusSpec: false, openRows: [], moreOpen: false, restore: {} }));
}

const [override, setOverride] = createSignal<ProfilesOverride | null>(null);
export const profilesOverride = override;
export const setProfilesOverride = (next: ProfilesOverride | null): void => void setOverride(next);

/** One value from a named state's override when it sets it, else the live value. */
export function snapshotProfiles<K extends keyof ProfilesOverride>(key: K, liveValue: ProfilesOverride[K]): NonNullable<ProfilesOverride[K]> {
  const o = override();
  return (o && Object.hasOwn(o, key) ? o[key] : liveValue) as NonNullable<ProfilesOverride[K]>;
}
const overHas = (k: keyof ProfilesOverride): boolean => !!override() && Object.hasOwn(override()!, k);

export const profilesListingNow = (): ProfilesListing | null => snapshotProfiles("listing", live().listing);
export const profilesLibraryNow = (): SubagentProfilesInfo | null => snapshotProfiles("library", live().libraryInfo);
export const profilesOptionsNow = (): DelegateOptions | undefined => snapshotProfiles("options", live().options);
export const profilesOptionsLoadingNow = (): boolean => snapshotProfiles("optionsLoading", live().optionsLoading);
export const profilesOptionsErrorNow = (): boolean => snapshotProfiles("optionsError", live().optionsError);
export const profilesDelegateSettingsNow = (): DelegateSettingsInfo | undefined => snapshotProfiles("delegateSettings", live().delegateSettings);
export const profilesTeamDefaultsNow = (): TeamDefaultsInfo | undefined => snapshotProfiles("teamDefaults", live().teamDefaults);
export const profilesModelsNow = (liveModels?: ModelInfo[] | null): ModelInfo[] | null => snapshotProfiles("models", liveModels ?? live().models);
export const profilesClaudeLastKnownNow = (liveValue = false): boolean => (overHas("claudeLastKnown") ? override()!.claudeLastKnown! : liveValue);
export const profilesAdversarialReviewNow = (liveValue?: boolean): boolean => snapshotProfiles("adversarialReview", liveValue ?? live().adversarialReview);
export const profilesRestoreNow = (liveRestore?: ProfilesRestoreState): ProfilesRestoreState => snapshotProfiles("restore", liveRestore ?? live().restore);
export const profilesPickedNow = (): string | null => snapshotProfiles("picked", live().picked);
export const profilesPartNow = (): ProfilesPart => snapshotProfiles("part", live().part);
export const profilesCopiesNow = (): Record<string, string> => snapshotProfiles("copies", live().copies);
export const profilesActionErrorNow = (): string | null => snapshotProfiles("actionError", live().actionError);
export const profilesFocusSpecNow = (): boolean => snapshotProfiles("focusSpec", live().focusSpec);
export const profilesOpenRowsNow = (): readonly string[] => snapshotProfiles("openRows", live().openRows);
export const profilesMoreOpenNow = (): boolean => snapshotProfiles("moreOpen", live().moreOpen);
export const profilesHideErrorNow = (): string | null => (overHas("hideError") ? (override()!.hideError ?? null) : null);
export const profilesApproveErrorNow = (): string | null => (overHas("approveError") ? (override()!.approveError ?? null) : null);
