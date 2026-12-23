/**
 * Settings → Models' screen state beside its three forms: what the screen draws that is not a setting value — the
 * model list, both checks, the accounts' words, the request limits' file facts, and this visit's search and opened
 * groups. The page's live factory writes it (Solid's signals in the page, plain cells in tests); views and editors
 * read it through `modelsData`. R1's named states set a whole snapshot with `setModelsOverride`; nothing of that
 * ships in the screen (the test helper sets it).
 */
import { createSignal } from "solid-js";
import type { ClaudeAccountsInfo, FireworksCheckStatus, ModelCheckStatus, ModelInfo, ProviderKeysInfo } from "../../shared/protocol";
import type { ProviderLimitsInfo } from "../../shared/provider-limits";

/** Everything the screen draws beside the forms' values, as plain values. */
export interface ModelsSnapshot {
  /** GET /api/settings/provider-limits' last answer (its lowered limits, a file that can't be read), or null. */
  limits: ProviderLimitsInfo | null;
  /** GET /api/models' list (null before it lands). */
  models: readonly ModelInfo[] | null;
  /** The model list is being read now (the page's open or a check's reload): skeleton rows while the forms are in. */
  modelsLoading: boolean;
  /** Ollama Cloud's check line, or null before it lands. */
  check: ModelCheckStatus | null;
  /** Why the last Check Now press failed, as one sentence (drawn in the check line), or null. */
  checkError: string | null;
  /** A Check Now press of this page is in flight. */
  checking: boolean;
  /** Fireworks' check, or null before it lands. */
  fireworks: FireworksCheckStatus | null;
  /** Why Fireworks' check couldn't be read (Try Again shows instead of Check Now), or null. */
  fireworksLoadError: string | null;
  /** Why the last Fireworks Check Now press failed, or null. */
  fireworksAskError: string | null;
  /** A Fireworks Check Now press of this page is in flight. */
  fireworksChecking: boolean;
  /** Accounts' provider key rows (the provider groups' account words), or null before they land. */
  keys: ProviderKeysInfo | null;
  /** Accounts' Claude logins (the Claude Code group's account words), or null before they land. */
  claudeAccounts: ClaudeAccountsInfo | null;
  /** The clock the relative times ("Checked 5 minutes ago") are measured against. */
  now: number;
  /** The search box: what was typed. Kept for this visit only. */
  query: string;
  /** The provider groups the person opened (by provider id); a search opens its own. Kept for this visit only. */
  opened: readonly string[];
  /** The models whose Instructions are open (by ref), whatever the search lists. Kept for this visit only. */
  instructionsOpen: readonly string[];
}

/** What the views and editors read: `ModelsSnapshot`'s fields as accessors. */
export interface ModelsData {
  limits(): ProviderLimitsInfo | null;
  models(): readonly ModelInfo[] | null;
  modelsLoading(): boolean;
  check(): ModelCheckStatus | null;
  checkError(): string | null;
  checking(): boolean;
  fireworks(): FireworksCheckStatus | null;
  fireworksLoadError(): string | null;
  fireworksAskError(): string | null;
  fireworksChecking(): boolean;
  keys(): ProviderKeysInfo | null;
  claudeAccounts(): ClaudeAccountsInfo | null;
  now(): number;
  query(): string;
  opened(): readonly string[];
  instructionsOpen(): readonly string[];
}

/** The screen's state as the live factory writes it: the getters above plus one setter per field. */
export interface ModelsStatePort extends ModelsData {
  setLimits(v: ProviderLimitsInfo | null): void;
  setModels(v: readonly ModelInfo[] | null): void;
  setModelsLoading(v: boolean): void;
  setCheck(v: ModelCheckStatus | null): void;
  setCheckError(v: string | null): void;
  setChecking(v: boolean): void;
  setFireworks(v: FireworksCheckStatus | null): void;
  setFireworksLoadError(v: string | null): void;
  setFireworksAskError(v: string | null): void;
  setFireworksChecking(v: boolean): void;
  setKeys(v: ProviderKeysInfo | null): void;
  setClaudeAccounts(v: ClaudeAccountsInfo | null): void;
  setNow(v: number): void;
  setQuery(v: string): void;
  setOpened(v: readonly string[]): void;
  setInstructionsOpen(v: readonly string[]): void;
  /** The visit's own temporary state cleared: search empty, every group and every model's Instructions closed. */
  clearVisit(): void;
}

const [limits, setLimits] = createSignal<ProviderLimitsInfo | null>(null);
const [models, setModels] = createSignal<readonly ModelInfo[] | null>(null);
const [modelsLoading, setModelsLoading] = createSignal(false);
const [check, setCheck] = createSignal<ModelCheckStatus | null>(null);
const [checkError, setCheckError] = createSignal<string | null>(null);
const [checking, setChecking] = createSignal(false);
const [fireworks, setFireworks] = createSignal<FireworksCheckStatus | null>(null);
const [fireworksLoadError, setFireworksLoadError] = createSignal<string | null>(null);
const [fireworksAskError, setFireworksAskError] = createSignal<string | null>(null);
const [fireworksChecking, setFireworksChecking] = createSignal(false);
const [keys, setKeys] = createSignal<ProviderKeysInfo | null>(null);
const [claudeAccounts, setClaudeAccounts] = createSignal<ClaudeAccountsInfo | null>(null);
const [now, setNow] = createSignal(Date.now());
const [query, setQuery] = createSignal("");
const [opened, setOpened] = createSignal<readonly string[]>([]);
const [instructionsOpen, setInstructionsOpen] = createSignal<readonly string[]>([]);

/** The screen's live state (Solid's signals). */
export const modelsLiveState: ModelsStatePort = {
  limits,
  models,
  modelsLoading,
  check,
  checkError,
  checking,
  fireworks,
  fireworksLoadError,
  fireworksAskError,
  fireworksChecking,
  keys,
  claudeAccounts,
  now,
  query,
  opened,
  instructionsOpen,
  setLimits: (v) => void setLimits(v),
  setModels: (v) => void setModels(v),
  setModelsLoading: (v) => void setModelsLoading(v),
  setCheck: (v) => void setCheck(v),
  setCheckError: (v) => void setCheckError(v),
  setChecking: (v) => void setChecking(v),
  setFireworks: (v) => void setFireworks(v),
  setFireworksLoadError: (v) => void setFireworksLoadError(v),
  setFireworksAskError: (v) => void setFireworksAskError(v),
  setFireworksChecking: (v) => void setFireworksChecking(v),
  setKeys: (v) => void setKeys(v),
  setClaudeAccounts: (v) => void setClaudeAccounts(v),
  setNow: (v) => void setNow(v),
  setQuery: (v) => void setQuery(v),
  setOpened: (v) => void setOpened(v),
  setInstructionsOpen: (v) => void setInstructionsOpen(v),
  clearVisit() {
    setQuery("");
    setOpened([]);
    setInstructionsOpen([]);
  },
};

/** The snapshot a test or a named state starts from: nothing read yet. */
export const emptyModelsSnapshot = (over: Partial<ModelsSnapshot> = {}): ModelsSnapshot => ({
  limits: null,
  models: null,
  modelsLoading: false,
  check: null,
  checkError: null,
  checking: false,
  fireworks: null,
  fireworksLoadError: null,
  fireworksAskError: null,
  fireworksChecking: false,
  keys: null,
  claudeAccounts: null,
  now: 1_700_000_000_000,
  query: "",
  opened: [],
  instructionsOpen: [],
  ...over,
});

/** Puts the live state back to nothing read (tests; before a test's own reads). */
export function resetModelsState(): void {
  override = null;
  setLimits(null);
  setModels(null);
  setModelsLoading(false);
  setCheck(null);
  setCheckError(null);
  setChecking(false);
  setFireworks(null);
  setFireworksLoadError(null);
  setFireworksAskError(null);
  setFireworksChecking(false);
  setKeys(null);
  setClaudeAccounts(null);
  setNow(emptyModelsSnapshot().now);
  setQuery("");
  setOpened([]);
  setInstructionsOpen([]);
}

/** A named state's snapshot (R1): while set, the screen's views and editors read it instead of the live state. */
let override: ModelsSnapshot | null = null;

export function setModelsOverride(next: ModelsSnapshot | null): void {
  override = next;
}

/** The snapshot the screen reads now: the named state's when one is set, else the live signals. */
export const modelsSnapshot = (): ModelsSnapshot =>
  override ?? {
    limits: limits(),
    models: models(),
    modelsLoading: modelsLoading(),
    check: check(),
    checkError: checkError(),
    checking: checking(),
    fireworks: fireworks(),
    fireworksLoadError: fireworksLoadError(),
    fireworksAskError: fireworksAskError(),
    fireworksChecking: fireworksChecking(),
    keys: keys(),
    claudeAccounts: claudeAccounts(),
    now: now(),
    query: query(),
    opened: opened(),
    instructionsOpen: instructionsOpen(),
  };

/** The screen's data accessors (override-aware): what its exported views and editors read. */
export const modelsData: ModelsData = {
  limits: () => modelsSnapshot().limits,
  models: () => modelsSnapshot().models,
  modelsLoading: () => modelsSnapshot().modelsLoading,
  check: () => modelsSnapshot().check,
  checkError: () => modelsSnapshot().checkError,
  checking: () => modelsSnapshot().checking,
  fireworks: () => modelsSnapshot().fireworks,
  fireworksLoadError: () => modelsSnapshot().fireworksLoadError,
  fireworksAskError: () => modelsSnapshot().fireworksAskError,
  fireworksChecking: () => modelsSnapshot().fireworksChecking,
  keys: () => modelsSnapshot().keys,
  claudeAccounts: () => modelsSnapshot().claudeAccounts,
  now: () => modelsSnapshot().now,
  query: () => modelsSnapshot().query,
  opened: () => modelsSnapshot().opened,
  instructionsOpen: () => modelsSnapshot().instructionsOpen,
};
