/**
 * Settings → Accounts' shared types: the live factory's state, the per-provider slice contract the screen hands the
 * provider parts, and the runtime the slices work over. Type-only (erased); no runtime code lives here.
 */
import type { createSignal, JSX } from "solid-js";
import type { Action } from "../../shared/settings/declare";
import type {
  ClaudeLoginFlowState,
  FireworksCheckStatus,
  OpenAiLoginFlow,
  ProviderKeyRow,
  UsageProvider,
} from "../../shared/protocol";
import type { ActionBinding, ActionPartBinding, EditorProps, FactBinding, FormBinding, PartBinding, PartSpec, SaveOutcome, Transport } from "../../shared/settings-kit";
import type { EditorDraw } from "../components/form/editor";
import type { Cells } from "./settings-kit/cells";
import type { FactHandle } from "./settings-kit/facts";
import type { AccountPart, AccountsLive } from "./settings-forms/accounts";

/** Today's intervals, all overridable in tests so a polling step is proven in milliseconds (defaults are today's). */
export interface AccountsTiming {
  pollMs: number;
  usageTryMs: number;
  usageTries: number;
  antiRereadMs: number;
  revealMs: number;
  copyMs: number;
  fireworksPollMs: number;
  fireworksIdleMs: number;
}

/** The Fireworks check line's state in the live factory (today: createFireworksStatus's signals, read over the screen's transport). */
export interface FireworksUi {
  status: FireworksCheckStatus | undefined;
  loadError: string | null;
  askError: string | null;
  /** When this visit began waiting for the saved key's first check (awaitingFirstCheck's window). */
  due: number;
}

/** Per-visit flags the provider slices read and write (one object per screen instance). */
export interface AccountsFlags {
  usageAsked: boolean;
  antiSectionRead: boolean;
  fireworksAsked: boolean;
  firstChecked: Set<string>;
}

export interface AccountsState {
  /** The part open now (one at a time, as today's tabs); null: all closed. */
  openPart: () => AccountPart | null;
  setOpen(part: AccountPart | null): void;
  /** The part a link asked for (opened and scrolled into view). */
  request(part: AccountPart | null): void;
  /** The part to scroll into view once drawn (the component's DOM effect reads and clears it). */
  scrollTo: () => AccountPart | null;
  clearScroll(): void;
  /** Per-item state reset: switching/leaving/closing clears temporary flows' UI, shown keys and errors. */
  reset(): void;
  /** A fresh read of a part's own endpoints (the component's mesh follows call it through the form). */
  invalidate(scope: "claude" | "keys" | "openai" | "antigravity"): void;
  /** The live state (tests set it to draw a state). */
  live: AccountsLive;
  cliFact: FactBinding;
  /** Read the Claude Code CLI line again (the component calls it when accountSetup's claude.program changes). */
  reloadCli(): void;
  /** The row actions the editor draws, by their target (R1's named states open a confirm through them). */
  bindings: {
    login(id: string, pooled: boolean, opts?: { signInAgain?: boolean }): { clear: ActionBinding; remove: ActionBinding; signInAgain: ActionBinding; ret: ActionBinding };
    key(provider: string): { remove: ActionBinding; test: ActionBinding };
    takeBack(id: string): ActionBinding;
    addLogin: ActionBinding;
    addLoginCancel: ActionPartBinding;
    openaiSignIn: ActionBinding;
    openaiSignOut: ActionBinding;
    openaiCancel: ActionPartBinding;
    antiCheck: ActionBinding;
  };
  /** Close every confirm and clear every action error this factory made (a visit's end / a named state's start). */
  clearConfirms(): void;
  /** The key row's reveal/copy toggles (what the row's Show, Copy and Hide buttons run). */
  keyRow: { show(provider: string): Promise<void>; copy(provider: string): Promise<void>; hide(provider: string): void };
  /** Cancel the sign-ins in progress (the sign-in panels' Cancel buttons and closing Settings, ACC-054). */
  cancelClaude(): Promise<void>;
  cancelOpenai(): Promise<void>;
  /** Closing Settings: cancels a sign-in still waiting for its code, then resets the factory (ACC-054). */
  closeVisit(): Promise<void>;
  /** Test/R1 hooks: the UI signals a state sets. */
  ui: {
    claudeFlow: ReturnType<typeof createSignal<ClaudeLoginFlowState | null>>;
    claudeCode: ReturnType<typeof createSignal<string>>;
    claudeCopied: ReturnType<typeof createSignal<boolean>>;
    claudeBusy: ReturnType<typeof createSignal<boolean>>;
    flowTarget: ReturnType<typeof createSignal<string | null>>;
    openaiFlow: ReturnType<typeof createSignal<OpenAiLoginFlow | null>>;
    openaiAnswer: ReturnType<typeof createSignal<string>>;
    openaiCopied: ReturnType<typeof createSignal<boolean>>;
    openaiAnswering: ReturnType<typeof createSignal<boolean>>;
    usage: ReturnType<typeof createSignal<UsageProvider | undefined>>;
    keyShown: ReturnType<typeof createSignal<Record<string, string | null>>>;
    keyRefused: ReturnType<typeof createSignal<Record<string, string | null>>>;
    keyError: ReturnType<typeof createSignal<Record<string, string | null>>>;
    keyBusy: ReturnType<typeof createSignal<Record<string, string | null>>>;
    keyReplacing: ReturnType<typeof createSignal<Record<string, boolean>>>;
    keyCopied: ReturnType<typeof createSignal<Record<string, boolean>>>;
    keyCopyFailed: ReturnType<typeof createSignal<Record<string, string | null>>>;
    antiBusy: ReturnType<typeof createSignal<boolean>>;
    antiError: ReturnType<typeof createSignal<string | null>>;
    actionError: ReturnType<typeof createSignal<string | null>>;
    fireworks: ReturnType<typeof createSignal<FireworksUi>>;
    /** The login whose rename box is open, by id (R1's named state opens it; the row's own press sets it). */
    renaming: ReturnType<typeof createSignal<string | null>>;
    /** R1 fixture override for the Claude Code CLI fact line (null: the real read speaks). */
    cli: ReturnType<typeof createSignal<{ loading: boolean; text: string | null; error: string | null } | null>>;
    now: ReturnType<typeof createSignal<number>>;
    open: ReturnType<typeof createSignal<AccountPart | null>>;
    scroll: ReturnType<typeof createSignal<AccountPart | null>>;
  };
}

export interface AccountsScreen {
  editors: Record<string, EditorDraw<any>>;
  actions: Record<string, ActionBinding>;
  facts: Record<string, FactBinding>;
  state: AccountsState;
}

/** What the provider slices do over one screen's runtime. Each provider module exports the subset it owns. */
export interface PartSlice {
  onOpen?(rt: AccountsRuntime): void;
  keyChanged?(rt: AccountsRuntime): void;
  // Claude
  ensureCli?(rt: AccountsRuntime): void;
  loginAction?(rt: AccountsRuntime, id: string, pooled: boolean, opts?: { signInAgain?: boolean }): { clear: ActionBinding; remove: ActionBinding; signInAgain: ActionBinding; ret: ActionBinding };
  takeBackFor?(rt: AccountsRuntime, id: string): ActionBinding;
  addLoginDisabled?(rt: AccountsRuntime): string | null;
  addLoginCancel?(rt: AccountsRuntime): ActionPartBinding;
  addLoginRun?(rt: AccountsRuntime, tr: Transport): Promise<SaveOutcome>;
  clearRun?(rt: AccountsRuntime, id: string, tr: Transport): Promise<SaveOutcome>;
  removeRun?(rt: AccountsRuntime, id: string, tr: Transport): Promise<SaveOutcome>;
  signInAgainRun?(rt: AccountsRuntime, id: string, tr: Transport): Promise<SaveOutcome>;
  returnRun?(rt: AccountsRuntime, id: string, tr: Transport): Promise<SaveOutcome>;
  takeBackRun?(rt: AccountsRuntime, id: string, tr: Transport): Promise<SaveOutcome>;
  movePool?(rt: AccountsRuntime, ids: string[]): void;
  moveLocal?(rt: AccountsRuntime, ids: string[]): void;
  copyClaudeUrl?(rt: AccountsRuntime, url: string): Promise<void>;
  // OpenAI
  openaiSignInDisabled?(rt: AccountsRuntime): string | null;
  openaiSignOutQuestion?(rt: AccountsRuntime): string;
  openaiCancel?(rt: AccountsRuntime): ActionPartBinding;
  openaiSignInRun?(rt: AccountsRuntime, tr: Transport): Promise<SaveOutcome>;
  openaiSignOutRun?(rt: AccountsRuntime, tr: Transport): Promise<SaveOutcome>;
  copyOpenaiUrl?(rt: AccountsRuntime, url: string): Promise<void>;
  // Antigravity
  antiCheckDisabled?(rt: AccountsRuntime): string | null;
  antiCheckRun?(rt: AccountsRuntime, tr: Transport): Promise<SaveOutcome>;
  // Keys (re-exported by every key-showing part's slice)
  keyActionFor?(rt: AccountsRuntime, provider: string): { remove: ActionBinding; test: ActionBinding };
  maybeFirstOpenKey?(rt: AccountsRuntime, provider: string): void;
  keyTestRun?(rt: AccountsRuntime, provider: string, tr: Transport): Promise<SaveOutcome>;
  keyRemoveRun?(rt: AccountsRuntime, provider: string, tr: Transport): Promise<SaveOutcome>;
  keyShowRun?(rt: AccountsRuntime, provider: string): Promise<void>;
  keyCopyRun?(rt: AccountsRuntime, provider: string): Promise<void>;
  // Fireworks
  readFireworks?(rt: AccountsRuntime): Promise<void>;
  scheduleFireworks?(rt: AccountsRuntime): void;
}

/** What the slices and the editor parts work over: one screen's live state, signals, timers and loaders. */
export interface AccountsRuntime {
  live: AccountsLive;
  form: FormBinding<any>;
  t: Transport;
  cells: Cells;
  ui: AccountsState["ui"];
  flags: AccountsFlags;
  timing: AccountsTiming;
  open: () => AccountPart | null;
  setOpenPart: (part: AccountPart | null) => void;
  arm(key: string, ms: number, fn: () => void): void;
  clearTimer(key: string): void;
  reloadModels(): Promise<unknown>;
  setCliHandle(h: FactHandle | null): void;
  cliHandle(): FactHandle | null;
  refetchClaude(): void;
  claudeFailure(message: string): SaveOutcome;
  keyUrl(provider: string, tail?: string): string;
  slice<Q extends PartSlice = PartSlice>(part: AccountPart): Promise<Q>;
  sliceNow<Q extends PartSlice = PartSlice>(part: AccountPart): Q | undefined;
  cancelClaudeFlow(): Promise<void>;
  cancelOpenAiFlow(): Promise<void>;
  loginActions: Map<string, { clear: ActionBinding; remove: ActionBinding; signInAgain: ActionBinding; ret: ActionBinding }>;
  keyActions: Map<string, { remove: ActionBinding; test: ActionBinding }>;
  takeBacks: Map<string, ActionBinding>;
}

/** What the screen's editor (the panel and its provider parts) gets from its factory. */
export interface AccountsEditorCtx extends AccountsRuntime {
  cliFact: FactBinding;
  claudeBusyNow: () => boolean;
  addLogin: ActionBinding;
  openaiSignIn: ActionBinding;
  openaiSignOut: ActionBinding;
  antiCheck: ActionBinding;
  keyRow: { show(provider: string): Promise<void>; copy(provider: string): Promise<void>; hide(provider: string): void };
}

export interface AccountsOverrides {
  actions?: Record<string, ActionBinding>;
  facts?: Record<string, FactBinding>;
  /** The screen's editor over its factory context (the page hands a lazy-loaded one; R1's helper a static one). */
  editor?: (props: EditorProps<any>, ctx: AccountsEditorCtx) => JSX.Element;
  /** Test hooks: shorter intervals, a stand-in model-list reload. */
  timing?: Partial<AccountsTiming>;
  reloadModels?: () => Promise<unknown>;
  /** The provider slices: the app loads each with its part; the tests hand the modules directly. */
  slices?: Partial<Record<AccountPart, PartSlice>>;
  loadSlice?: (part: AccountPart) => Promise<PartSlice>;
}

export type { Action, ActionBinding, EditorProps, FactBinding, PartBinding, PartSpec };
export type { AccountPart } from "./settings-forms/accounts";
