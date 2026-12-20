import { createSignal } from "solid-js";
import type { DelegateOptions, SessionTitleSettingsInfo, SummarizerSettingsInfo } from "../../shared/protocol";
import type { ActionBinding } from "../../shared/settings-kit";
import type { ModelPolicy } from "./model-policy";
import { setTitlesUnusableCopy } from "./settings-pages/summaries";

/**
 * What Settings → Summaries reads beside its two forms' values: the files' paths and details (the built-in note, the
 * "beyond" line, an unreadable file; the title models that can't run right now), Delegate's model offer (the one shared
 * list the picker rows and the couldn't-check banners follow), and the Long titles count and Shorten press. The
 * forms' own reads and saves write the two infos (the routes answer with them), so nothing reads a store twice; the
 * rest the page loads.
 *
 * R1 named states set an override (SummariesOverride) in place of the live signals, so the page and its named states
 * draw each state; the live page has none (override null → the live signals). No DOM.
 */
export interface SummariesOverride {
  summariesInfo?: SummarizerSettingsInfo | null;
  titlesInfo?: SessionTitleSettingsInfo | null;
  options?: DelegateOptions | undefined;
  optionsLoading?: boolean;
  optionsError?: boolean;
  longCount?: number | null;
  shortening?: number;
  shortenDone?: string | null;
  /** The Shorten action binding a named state draws (running or failed); left out, the live action. */
  shortenAction?: ActionBinding;
  policy?: ModelPolicy | null;
}

/**
 * The model-list read the picker rows and the couldn't-check banners follow (desk 6 M2): one shared read for the
 * whole page (src/lib/claude-catalog.ts liveDelegateOptions), handed in by the screen's component so the rows the
 * kit draws and this screen's own offer read the same list and Check Again re-reads that same list.
 */
export interface SummariesModelList {
  /** Delegate's options now, undefined until the read answers (or after it failed). */
  options(): DelegateOptions | undefined;
  loading(): boolean;
  failed(): boolean;
  /** Read the list again: Check Again, and Try Again when the list's read failed. */
  retry(): void;
}

const [summariesInfo, setSummariesInfoSignal] = createSignal<SummarizerSettingsInfo | null>(null);
const [titlesInfo, setTitlesInfoSignal] = createSignal<SessionTitleSettingsInfo | null>(null);
const [longCount, setLongCountSignal] = createSignal<number | null>(null);
const [shortening, setShorteningSignal] = createSignal(0);
const [shortenDone, setShortenDoneSignal] = createSignal<string | null>(null);

export const setSummariesInfo = (next: SummarizerSettingsInfo | null): void => void setSummariesInfoSignal(next);
export const setTitlesInfo = (next: SessionTitleSettingsInfo | null): void => void setTitlesInfoSignal(next);
export const setLongCount = (next: number | null): void => void setLongCountSignal(next);
export const setShortening = (next: number): void => void setShorteningSignal(next);
export const setShortenDone = (next: string | null): void => void setShortenDoneSignal(next);

/** The page's live model list, set by the screen's component while its tab is mounted. */
let currentModelList: SummariesModelList | null = null;
export function setSummariesModelList(next: SummariesModelList | null): void {
  currentModelList = next;
}

/** The live model list as the live factory reads it (forwards to what the mounted component set). */
export const summariesModelList: SummariesModelList = {
  options: () => currentModelList?.options(),
  loading: () => currentModelList?.loading() ?? false,
  failed: () => currentModelList?.failed() ?? false,
  retry: () => currentModelList?.retry(),
};

const [override, setOverride] = createSignal<SummariesOverride | null>(null);
export const summariesOverride = override;
export function setSummariesOverride(next: SummariesOverride | null): void {
  setOverride(next);
}

/** One value from a named state's override when it sets it, else the live value (reactive in the page). */
export function snapshotSummaries<K extends keyof SummariesOverride>(key: K, live: SummariesOverride[K]): NonNullable<SummariesOverride[K]> {
  const o = override();
  return (o && Object.hasOwn(o, key) ? o[key] : live) as NonNullable<SummariesOverride[K]>;
}

export const summariesInfoNow = (): SummarizerSettingsInfo | null => snapshotSummaries("summariesInfo", summariesInfo());
export const titlesInfoNow = (): SessionTitleSettingsInfo | null => snapshotSummaries("titlesInfo", titlesInfo());
export const delegateOptionsNow = (): DelegateOptions | undefined => snapshotSummaries("options", currentModelList?.options());
export const optionsLoadingNow = (): boolean => snapshotSummaries("optionsLoading", currentModelList?.loading() ?? false);
export const optionsErrorNow = (): boolean => snapshotSummaries("optionsError", currentModelList?.failed() ?? false);
export const longCountNow = (): number | null => snapshotSummaries("longCount", longCount());
export const shorteningNow = (): number => snapshotSummaries("shortening", shortening());
export const shortenDoneNow = (): string | null => snapshotSummaries("shortenDone", shortenDone());
export const policyNow = (live: ModelPolicy | null): ModelPolicy | null => snapshotSummaries("policy", live);
/** The Shorten action binding drawn in the view: a named state's own, else the live one. */
export const shortenActionNow = (live: ActionBinding): ActionBinding => snapshotSummaries("shortenAction", live);

/**
 * The state the live screen's readings beside its forms write and read: the Long titles count, and the Shorten
 * press's running count and done line. One port the live factory (summaries-draft.ts createSummariesLive) takes:
 * the page hands it these live signals; the tests hand it a fresh plain object so each drives the factory's own code
 * in isolation.
 */
export interface SummariesLiveState {
  setLongCount(next: number | null): void;
  setShortening(next: number): void;
  setShortenDone(next: string | null): void;
  longCount(): number | null;
  shortenDone(): string | null;
}

/** The live screen's state port over the signals above. */
export const summariesLiveState: SummariesLiveState = {
  setLongCount,
  setShortening,
  setShortenDone,
  longCount: longCountNow,
  shortenDone: shortenDoneNow,
};

// SUM-019's warning copy: today's condition and words (SessionTitleSettings.tsx:50-55, :89), read from the titles info.
setTitlesUnusableCopy(() => {
  const info = titlesInfoNow();
  const u = info?.unusable;
  if (!info || !u?.primary || (info.settings.fallback && !u.fallback)) return undefined;
  const body = [`Primary: ${u.primary}.`, ...(u.fallback ? [`Fallback: ${u.fallback}.`] : [])].join(" ");
  return { title: "Neither title model can run right now.", body, of: "summaries.titles-primary" };
});
