/**
 * Settings → Overseer's screen state beside its kit form: the settings file's info (its path, for the stored-in line),
 * the running count the form's live line reads, the notes' clash/over-limit warnings and the quick-action rows open
 * for editing. The live screen has no override; R1's named states set one snapshot in its place, so every state a
 * parity item shows in is drawn by the same views and editor.
 */
import { createSignal } from "solid-js";
import type { DelegateOptions, OverseerAutonomy, OverseerSettingsInfo } from "../../shared/protocol";

export interface OverseerOverride {
  info?: OverseerSettingsInfo | null;
  autonomy?: OverseerAutonomy | null;
  /** The notes warning a refused save left: clash (OVR-008) or over-limit (OVR-046). */
  notesIssue?: "clash" | "over-limit" | null;
  /** The explorer's loading/failed state (OVR-050). */
  explorerLoading?: "loading" | "failed" | null;
  /** The worker options couldn't be checked (OVR-049). */
  explorerUnchecked?: boolean;
  /** The explorer lacks a model or effort (OVR-051). */
  explorerNeeds?: boolean;
  /** The quick-action rows open in a named state (ids); null/absent leaves the live open set. */
  quickActionsOpen?: readonly string[] | null;
  /** The saved explorer choice the failure line names while the backends didn't load. */
  explorerSaved?: { backend: string; model: string; effort: string } | null;
  delegateOptions?: DelegateOptions | undefined;
  delegateOptionsFailed?: boolean;
  delegateFailed?: boolean;
  delegateLoading?: boolean;
}

const [overseerInfo, setOverseerInfoSignal] = createSignal<OverseerSettingsInfo | null>(null);
const [autonomy, setAutonomySignal] = createSignal<OverseerAutonomy | null>(null);
const [delegateOptions, setDelegateOptionsSignal] = createSignal<DelegateOptions | undefined>(undefined);
const [delegateOptionsFailed, setDelegateOptionsFailedSignal] = createSignal(false);
const [delegateFailed, setDelegateFailedSignal] = createSignal(false);
const [delegateLoading, setDelegateLoadingSignal] = createSignal(true);
const [liveOpen, setLiveOpen] = createSignal<ReadonlySet<string>>(new Set());

export const setOverseerInfo = (next: OverseerSettingsInfo | null): void => void setOverseerInfoSignal(next);
export const setOverseerAutonomy = (next: OverseerAutonomy | null): void => void setAutonomySignal(next);
export const setOverseerDelegateOptions = (next: DelegateOptions | undefined): void => void setDelegateOptionsSignal(next);
export const setOverseerDelegateOptionsFailed = (next: boolean): void => void setDelegateOptionsFailedSignal(next);
export const setOverseerDelegateFailed = (next: boolean): void => void setDelegateFailedSignal(next);
export const setOverseerDelegateLoading = (next: boolean): void => void setDelegateLoadingSignal(next);

/** The Check Again action on the options-unchecked banner (the live screen's refetch). */
let optionsRetry: (() => void) | null = null;
export function setOverseerOptionsRetry(fn: (() => void) | null): void {
  optionsRetry = fn;
}
export function retryOverseerOptions(): void {
  optionsRetry?.();
}

export const toggleQuickActionOpen = (id: string, open: boolean): void =>
  void setLiveOpen((cur) => {
    if (cur.has(id) === open) return cur;
    const next = new Set(cur);
    if (open) next.add(id);
    else next.delete(id);
    return next;
  });

const [override, setOverride] = createSignal<OverseerOverride | null>(null);
export const overseerOverride = override;
export function setOverseerOverride(next: OverseerOverride | null): void {
  setOverride(next);
}

/** One value from a named state's override when it sets it, else the live signal (reactive in the page). */
export function snapshotOverseer<K extends keyof OverseerOverride>(key: K, live: OverseerOverride[K]): NonNullable<OverseerOverride[K]> {
  const o = override();
  return (o && Object.hasOwn(o, key) ? o[key] : live) as NonNullable<OverseerOverride[K]>;
}

export const overseerInfoNow = (): OverseerSettingsInfo | null => snapshotOverseer("info", overseerInfo());
export const overseerAutonomyNow = (): OverseerAutonomy | null => snapshotOverseer("autonomy", autonomy());
export const overseerDelegateOptionsNow = (): DelegateOptions | undefined => snapshotOverseer("delegateOptions", delegateOptions());
export const overseerDelegateOptionsFailedNow = (): boolean => snapshotOverseer("delegateOptionsFailed", delegateOptionsFailed());
export const overseerDelegateFailedNow = (): boolean => snapshotOverseer("delegateFailed", delegateFailed());
export const overseerDelegateLoadingNow = (): boolean => snapshotOverseer("delegateLoading", delegateLoading());
export const overseerQuickActionsOpenNow = (): ReadonlySet<string> => {
  const o = override();
  if (o && o.quickActionsOpen != null) return new Set(o.quickActionsOpen);
  return liveOpen();
};
