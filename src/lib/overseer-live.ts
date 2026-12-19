import type { DelegateSettingsInfo, OverseerAutonomy, OverseerSettingsInfo } from "../../shared/protocol";
import type { FormBinding, Transport } from "../../shared/settings-kit";
import { EXPLORER_NEEDS, NOTES_CONFLICT_MESSAGE, NOTES_TOO_LONG_MESSAGE } from "./overseer-form";
import type { OverseerSource } from "./overseer-screen";
import { pollEvery } from "./request-gate";
import type { Cells } from "./settings-kit/cells";
import { createForm } from "./settings-kit/form";
import { OVERSEER_FORM } from "./settings-forms/overseer";

/** The interval at which Running at once's live count is read again while the screen is open. */
export const OVERSEER_POLL_MS = 15_000;

/** The live screen's worker model options: whether the last read failed, and a read again (Check Again). */
export interface OverseerOptionsSource {
  failed(): boolean;
  refetch(): void;
}

/** What the screen's live wiring is given: the page passes its transport, cells and reads; tests pass stand-ins. */
export interface OverseerLiveOptions {
  transport: Transport;
  cells: Cells;
  /** GET /api/settings/overseer (the file's path, beside the form's own read). */
  readInfo(): Promise<OverseerSettingsInfo>;
  /** GET /api/overseer/autonomy (the running count read on open and every 15 s). */
  readAutonomy(): Promise<OverseerAutonomy>;
  /** GET /api/settings/delegate (the explorer's backends, read on open). */
  readBackends(): Promise<DelegateSettingsInfo>;
  /** Schedules a periodic read, returning its stopper; defaults to the page's gated poll (15 s setInterval). */
  poll?(read: () => Promise<void> | void, ms: number): () => void;
}

/** Settings → Overseer's live wiring: its one staged form, the server signals its views read and the quick-action fold. */
export interface OverseerLive {
  form: FormBinding<any>;
  source: OverseerSource;
  /** On open: start the 15 s poll and read the form, the file's info, the running count and the explorer's backends. */
  open(): Promise<void>;
  /** On close: stop the poll. */
  close(): void;
  /** Read the running count once, as the poll does; unreadable holds none (no line). */
  readAutonomy(): Promise<void>;
  /** Read the explorer's backends once: loading while it reads, failed when it can't. */
  refreshBackends(): Promise<void>;
  /** The page's worker model options resource (its error drives the unchecked banner; Check Again refetches it). */
  setOptionsSource(source: OverseerOptionsSource | null): void;
  /** The quick-action rows open for editing. */
  quickActionsOpen(): ReadonlySet<string>;
  toggleQuickActionOpen(id: string, open: boolean): void;
}

/**
 * The screen's live wiring, made once for the page and over stand-ins in the screen's live tests: one staged form
 * over the settings and notes routes, the stored-in path and live running count, the explorer's backend and worker
 * option states, and the open quick-action rows. The page passes Solid's cells and its real reads; the live tests
 * pass plain cells and stand-ins, so every read and action the page wires is driven by a test.
 */
export function createOverseerLive(opts: OverseerLiveOptions): OverseerLive {
  const { transport, cells } = opts;
  const form = createForm(OVERSEER_FORM, transport, cells);
  const info = cells.cell<OverseerSettingsInfo | null>(null);
  const autonomy = cells.cell<OverseerAutonomy | null>(null);
  const backendsLoading = cells.cell(true);
  const backendsFailed = cells.cell(false);
  const quickActions = cells.cell<ReadonlySet<string>>(new Set());
  let options: OverseerOptionsSource | null = null;
  let stopPoll: (() => void) | null = null;

  const readInfo = async (): Promise<void> => {
    try {
      info.set(await opts.readInfo());
    } catch {
      // The form's own read fails beside it and PageView's load-error banner says so; the stored-in line keeps "…".
    }
  };

  const readAutonomy = async (): Promise<void> => {
    try {
      autonomy.set(await opts.readAutonomy());
    } catch {
      autonomy.set(null);
    }
  };

  const refreshBackends = async (): Promise<void> => {
    backendsLoading.set(true);
    backendsFailed.set(false);
    try {
      await opts.readBackends();
    } catch {
      backendsFailed.set(true);
    } finally {
      backendsLoading.set(false);
    }
  };

  /** One row opens at a time: switching to another row closes the one before it (per-item temporary state). */
  const toggleQuickActionOpen = (id: string, open: boolean): void => {
    const cur = quickActions.get();
    if (open) {
      if (cur.size === 1 && cur.has(id)) return;
      quickActions.set(new Set([id]));
      return;
    }
    if (!cur.has(id)) return;
    const next = new Set(cur);
    next.delete(id);
    quickActions.set(next);
  };

  const source: OverseerSource = {
    form: () => form,
    info: () => info.get(),
    autonomy: () => autonomy.get(),
    delegateLoading: () => backendsLoading.get(),
    delegateFailed: () => backendsFailed.get(),
    optionsFailed: () => options?.failed() ?? false,
    notesIssue: () => {
      const message = form.error()?.message;
      return message === NOTES_CONFLICT_MESSAGE ? "clash" : message === NOTES_TOO_LONG_MESSAGE ? "over-limit" : null;
    },
    explorerLoading: () => (backendsFailed.get() ? "failed" : backendsLoading.get() ? "loading" : null),
    explorerUnchecked: () => options?.failed() ?? false,
    explorerNeeds: () => (form.problem() ?? "").includes(EXPLORER_NEEDS),
    quickActionsOpen: () => quickActions.get(),
    toggleQuickActionOpen,
    retryOptions: () => options?.refetch(),
  };

  const poll = opts.poll ?? ((read, ms) => pollEvery(read, ms));
  const open = async (): Promise<void> => {
    // Opening or returning to the screen starts with every quick-action row closed: the open rows are per-visit state.
    quickActions.set(new Set());
    stopPoll?.();
    stopPoll = poll(() => readAutonomy(), OVERSEER_POLL_MS);
    await Promise.all([form.load(), readInfo(), readAutonomy(), refreshBackends()]);
  };
  const close = (): void => {
    // Leaving the screen (another tab, or Settings closed) drops its per-visit state with the poll.
    stopPoll?.();
    stopPoll = null;
    quickActions.set(new Set());
  };

  return {
    form,
    source,
    open,
    close,
    readAutonomy,
    refreshBackends,
    setOptionsSource: (next) => void (options = next),
    quickActionsOpen: () => quickActions.get(),
    toggleQuickActionOpen,
  };
}
