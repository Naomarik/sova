import { createSignal } from "solid-js";
import type { ProfilesListing } from "../../shared/profiles";
import type { SubagentProfilesInfo, TeamsSetting } from "../../shared/subagent-profiles";
import type { DelegateOptions, DelegateSettingsInfo, ModelInfo } from "../../shared/protocol";
import type { TeamDefaultsInfo } from "../../shared/team-defaults";
import type { ProfilesPart } from "./settings-nav";

/**
 * What Settings → Profiles reads and holds beside its one form's values: the profiles listing (written by the form's
 * own read and saves — no second GET), this computer's helper library, Delegate's offer, the legacy Delegate and team
 * files, the model list, whether Claude's table is last-known, whether adversarial review is on, the library's
 * replaced notice, and the screen's own temporary state (the open profile, its part, a built-in's draft copy, the
 * action-refused line, the rows opened in the Models editor, the focused Spec writer). R1 named states set an
 * override (ProfilesOverride) in place of the live signals, so the page and its named states draw each state. No DOM.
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
  teamsSeed?: TeamsSetting | null;
  restore?: ProfilesRestoreState;
  picked?: string | null;
  part?: ProfilesPart;
  copies?: Record<string, string>;
  actionError?: string | null;
  focusSpec?: boolean;
  openRows?: readonly string[];
  busy?: boolean;
  saving?: boolean;
  hideError?: string | null;
  approveError?: string | null;
}

const [listing, setListingSignal] = createSignal<ProfilesListing | null>(null);
const [libraryInfo, setLibraryInfoSignal] = createSignal<SubagentProfilesInfo | null>(null);
const [options, setOptionsSignal] = createSignal<DelegateOptions | undefined>(undefined);
const [optionsLoading, setOptionsLoadingSignal] = createSignal(false);
const [optionsError, setOptionsErrorSignal] = createSignal(false);
const [delegateSettings, setDelegateSettingsSignal] = createSignal<DelegateSettingsInfo | undefined>(undefined);
const [teamDefaults, setTeamDefaultsSignal] = createSignal<TeamDefaultsInfo | undefined>(undefined);
const [models, setModelsSignal] = createSignal<ModelInfo[] | null>(null);
const [claudeLastKnown, setClaudeLastKnownSignal] = createSignal(false);
const [adversarialReviewSignal, setAdversarialReviewSignal] = createSignal(false);
const [teamsSeed, setTeamsSeedSignal] = createSignal<TeamsSetting | null>(null);
const [restore, setRestoreSignal] = createSignal<ProfilesRestoreState>({});
const [picked, setPickedSignal] = createSignal<string | null>(null);
const [part, setPartSignal] = createSignal<ProfilesPart>("models");
const [copies, setCopiesSignal] = createSignal<Record<string, string>>({});
const [actionError, setActionErrorSignal] = createSignal<string | null>(null);
const [focusSpec, setFocusSpecSignal] = createSignal(false);
const [openRows, setOpenRowsSignal] = createSignal<readonly string[]>([]);
const [busy, setBusySignal] = createSignal(false);
const [saving, setSavingSignal] = createSignal(false);
const [hideError, setHideErrorSignal] = createSignal<string | null>(null);
const [approveError, setApproveErrorSignal] = createSignal<string | null>(null);

export const setProfilesListing = (next: ProfilesListing | null): void => void setListingSignal(next);
export const setProfilesLibraryInfo = (next: SubagentProfilesInfo | null): void => void setLibraryInfoSignal(next);
export const setProfilesOptions = (next: DelegateOptions | undefined): void => void setOptionsSignal(next);
export const setProfilesOptionsLoading = (next: boolean): void => void setOptionsLoadingSignal(next);
export const setProfilesOptionsError = (next: boolean): void => void setOptionsErrorSignal(next);
export const setProfilesDelegateSettings = (next: DelegateSettingsInfo | undefined): void => void setDelegateSettingsSignal(next);
export const setProfilesTeamDefaults = (next: TeamDefaultsInfo | undefined): void => void setTeamDefaultsSignal(next);
export const setProfilesModels = (next: ModelInfo[] | null): void => void setModelsSignal(next);
export const setProfilesClaudeLastKnown = (next: boolean): void => void setClaudeLastKnownSignal(next);
export const setProfilesAdversarialReview = (next: boolean): void => void setAdversarialReviewSignal(next);
export const setProfilesTeamsSeed = (next: TeamsSetting | null): void => void setTeamsSeedSignal(next);
export const setProfilesRestore = (next: ProfilesRestoreState): void => void setRestoreSignal(next);
export const setProfilesPicked = (next: string | null): void => void setPickedSignal(next);
export const setProfilesPart = (next: ProfilesPart): void => void setPartSignal(next);
export const setProfilesCopies = (next: Record<string, string>): void => void setCopiesSignal(next);
export const setProfilesActionError = (next: string | null): void => void setActionErrorSignal(next);
export const setProfilesFocusSpec = (next: boolean): void => void setFocusSpecSignal(next);
export const setProfilesOpenRows = (next: readonly string[]): void => void setOpenRowsSignal(next);
export const setProfilesBusy = (next: boolean): void => void setBusySignal(next);
export const setProfilesSaving = (next: boolean): void => void setSavingSignal(next);
export const setProfilesHideError = (next: string | null): void => void setHideErrorSignal(next);
export const setProfilesApproveError = (next: string | null): void => void setApproveErrorSignal(next);

/** The visit's temporary state, cleared when the screen is left or Settings closes. */
export function resetProfilesVisit(): void {
  setPickedSignal(null);
  setPartSignal("models");
  setCopiesSignal({});
  setActionErrorSignal(null);
  setFocusSpecSignal(false);
  setOpenRowsSignal([]);
  setRestoreSignal({});
}

const [override, setOverride] = createSignal<ProfilesOverride | null>(null);
export const profilesOverride = override;
export const setProfilesOverride = (next: ProfilesOverride | null): void => void setOverride(next);

/** One value from a named state's override when it sets it, else the live signal. */
export function snapshotProfiles<K extends keyof ProfilesOverride>(key: K, live: ProfilesOverride[K]): NonNullable<ProfilesOverride[K]> {
  const o = override();
  return (o && Object.hasOwn(o, key) ? o[key] : live) as NonNullable<ProfilesOverride[K]>;
}

export const profilesListingNow = (): ProfilesListing | null => snapshotProfiles("listing", listing());
export const profilesLibraryNow = (): SubagentProfilesInfo | null => snapshotProfiles("library", libraryInfo());
export const profilesOptionsNow = (): DelegateOptions | undefined => snapshotProfiles("options", options());
export const profilesOptionsLoadingNow = (): boolean => snapshotProfiles("optionsLoading", optionsLoading());
export const profilesOptionsErrorNow = (): boolean => snapshotProfiles("optionsError", optionsError());
export const profilesDelegateSettingsNow = (): DelegateSettingsInfo | undefined => snapshotProfiles("delegateSettings", delegateSettings());
export const profilesTeamDefaultsNow = (): TeamDefaultsInfo | undefined => snapshotProfiles("teamDefaults", teamDefaults());
export const profilesModelsNow = (live?: ModelInfo[] | null): ModelInfo[] | null => snapshotProfiles("models", live ?? models());
export const profilesClaudeLastKnownNow = (live?: boolean): boolean => snapshotProfiles("claudeLastKnown", live ?? claudeLastKnown());
export const profilesAdversarialReviewNow = (live?: boolean): boolean => snapshotProfiles("adversarialReview", live ?? adversarialReviewSignal());
export const profilesTeamsSeedNow = (live?: TeamsSetting | null): TeamsSetting | null => snapshotProfiles("teamsSeed", live ?? teamsSeed());
export const profilesRestoreNow = (live?: ProfilesRestoreState): ProfilesRestoreState => snapshotProfiles("restore", live ?? restore());
export const profilesPickedNow = (): string | null => snapshotProfiles("picked", picked());
export const profilesPartNow = (): ProfilesPart => snapshotProfiles("part", part());
export const profilesCopiesNow = (): Record<string, string> => snapshotProfiles("copies", copies());
export const profilesActionErrorNow = (): string | null => snapshotProfiles("actionError", actionError());
export const profilesFocusSpecNow = (): boolean => snapshotProfiles("focusSpec", focusSpec());
export const profilesOpenRowsNow = (): readonly string[] => snapshotProfiles("openRows", openRows());
export const profilesBusyNow = (): boolean => snapshotProfiles("busy", busy());
export const profilesSavingNow = (live?: boolean): boolean => snapshotProfiles("saving", live ?? saving());
export const profilesHideErrorNow = (): string | null => snapshotProfiles("hideError", hideError());
export const profilesApproveErrorNow = (): string | null => snapshotProfiles("approveError", approveError());
