import { createSignal } from "solid-js";
import type { DelegateOptions, SessionTitleSettingsInfo, SummarizerSettingsInfo } from "../../shared/protocol";
import type { ModelPolicy } from "./model-policy";

/**
 * What Settings → Summaries reads beside its two forms' values: the files' paths and details (the built-in note, the
 * "beyond" line, an unreadable file; the title models that can't run right now), Delegate's model offer (summary
 * line's model lists and their Check Again), and the Long titles count and Shorten press. The forms' own reads and
 * saves write the two infos (the routes answer with them), so nothing reads a store twice; the rest the page loads.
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
  shortenError?: string | null;
  policy?: ModelPolicy | null;
}

const [summariesInfo, setSummariesInfoSignal] = createSignal<SummarizerSettingsInfo | null>(null);
const [titlesInfo, setTitlesInfoSignal] = createSignal<SessionTitleSettingsInfo | null>(null);
const [options, setOptionsSignal] = createSignal<DelegateOptions | undefined>(undefined);
const [optionsLoading, setOptionsLoadingSignal] = createSignal(true);
const [optionsError, setOptionsErrorSignal] = createSignal(false);
const [longCount, setLongCountSignal] = createSignal<number | null>(null);
const [shortening, setShorteningSignal] = createSignal(0);
const [shortenDone, setShortenDoneSignal] = createSignal<string | null>(null);
const [shortenError, setShortenErrorSignal] = createSignal<string | null>(null);

export const setSummariesInfo = (next: SummarizerSettingsInfo | null): void => void setSummariesInfoSignal(next);
export const setTitlesInfo = (next: SessionTitleSettingsInfo | null): void => void setTitlesInfoSignal(next);
export const setDelegateOptions = (next: DelegateOptions | undefined): void => void setOptionsSignal(next);
export const setOptionsLoading = (next: boolean): void => void setOptionsLoadingSignal(next);
export const setOptionsError = (next: boolean): void => void setOptionsErrorSignal(next);
export const setLongCount = (next: number | null): void => void setLongCountSignal(next);
export const setShortening = (next: number): void => void setShorteningSignal(next);
export const setShortenDone = (next: string | null): void => void setShortenDoneSignal(next);
export const setShortenError = (next: string | null): void => void setShortenErrorSignal(next);

const [override, setOverride] = createSignal<SummariesOverride | null>(null);
export const summariesOverride = override;
export function setSummariesOverride(next: SummariesOverride | null): void {
  setOverride(next);
}

/** One value from a named state's override when it sets it, else the live signal (reactive in the page). */
export function snapshotSummaries<K extends keyof SummariesOverride>(key: K, live: SummariesOverride[K]): NonNullable<SummariesOverride[K]> {
  const o = override();
  return (o && Object.hasOwn(o, key) ? o[key] : live) as NonNullable<SummariesOverride[K]>;
}

export const summariesInfoNow = (): SummarizerSettingsInfo | null => snapshotSummaries("summariesInfo", summariesInfo());
export const titlesInfoNow = (): SessionTitleSettingsInfo | null => snapshotSummaries("titlesInfo", titlesInfo());
export const delegateOptionsNow = (): DelegateOptions | undefined => snapshotSummaries("options", options());
export const optionsLoadingNow = (): boolean => snapshotSummaries("optionsLoading", optionsLoading());
export const optionsErrorNow = (): boolean => snapshotSummaries("optionsError", optionsError());
export const longCountNow = (): number | null => snapshotSummaries("longCount", longCount());
export const shorteningNow = (): number => snapshotSummaries("shortening", shortening());
export const shortenDoneNow = (): string | null => snapshotSummaries("shortenDone", shortenDone());
export const shortenErrorNow = (): string | null => snapshotSummaries("shortenError", shortenError());
export const policyNow = (live: ModelPolicy | null): ModelPolicy | null => snapshotSummaries("policy", live);

/**
 * The state the live screen's readings beside its forms write and read: Delegate's offer and its loading and failure
 * flags, the Long titles count, the Shorten press's running count and done line. One port the live factory
 * (summaries-draft.ts createSummariesLive) takes: the page hands it these live signals; the tests hand it a fresh
 * plain object so each drives the factory's own code in isolation.
 */
export interface SummariesLiveState {
  setOptionsLoading(next: boolean): void;
  setOptionsError(next: boolean): void;
  setDelegateOptions(next: DelegateOptions | undefined): void;
  setLongCount(next: number | null): void;
  setShortening(next: number): void;
  setShortenDone(next: string | null): void;
  setShortenError(next: string | null): void;
  longCount(): number | null;
  shortenDone(): string | null;
}

/** The live screen's state port over the signals above. */
export const summariesLiveState: SummariesLiveState = {
  setOptionsLoading,
  setOptionsError,
  setDelegateOptions,
  setLongCount,
  setShortening,
  setShortenDone,
  setShortenError,
  longCount: longCountNow,
  shortenDone: shortenDoneNow,
};
