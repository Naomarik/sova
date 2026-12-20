import type { OverseerAutonomy, OverseerSettingsInfo } from "../../shared/protocol";
import type { FormBinding, FormSpec, Transport } from "../../shared/settings-kit";
import { EXPLORER_NEEDS, NOTES_CONFLICT_MESSAGE, NOTES_TOO_LONG_MESSAGE } from "./overseer-form";
import type { OverseerSource } from "./overseer-screen";
import { pollEvery } from "./request-gate";
import type { Cells } from "./settings-kit/cells";
import { createForm } from "./settings-kit/form";
import { OVERSEER_FORM, type OverseerRead } from "./settings-forms/overseer";

/** The interval at which Running at once's live count is read again while the screen is open. */
export const OVERSEER_POLL_MS = 15_000;

/** What the screen's live wiring is given: the page passes its transport, cells and running-count read; tests pass stand-ins. */
export interface OverseerLiveOptions {
  transport: Transport;
  cells: Cells;
  /** GET /api/overseer/autonomy (the running count read on open and every 15 s). */
  readAutonomy(): Promise<OverseerAutonomy>;
  /** Schedules a periodic read, returning its stopper; defaults to the page's gated poll (15 s setInterval). */
  poll?(read: () => Promise<void> | void, ms: number): () => void;
}

/** Settings → Overseer's live wiring: its one staged form, the server signals its views read and the quick-action fold. */
export interface OverseerLive {
  form: FormBinding<any>;
  source: OverseerSource;
  /**
   * On open: start the 15 s poll and read the form's two files (settings and standing notes; the settings answer also
   * feeds the stored-in path and the reset summary) and the running count.
   */
  open(): Promise<void>;
  /** On close: stop the poll and forget the open quick-action rows (per-visit state). */
  close(): void;
  /** Read the running count once, as the poll does; unreadable holds none (no line). */
  readAutonomy(): Promise<void>;
  /** The quick-action rows open for editing (several may be open at once, as today). */
  quickActionsOpen(): ReadonlySet<string>;
  toggleQuickActionOpen(id: string, open: boolean): void;
}

/**
 * The screen's live wiring, made once for the page and over stand-ins in the screen's live tests: one staged form
 * over the settings and notes routes, the stored-in path and defaults from that same read (never a second GET), the
 * running count on open and every 15 s, and the open quick-action rows. The page passes Solid's cells and its real
 * API read; the live tests pass plain cells and stand-ins, so every read and action the page wires is driven by a
 * test. The explorer's worker row reads its own backends/options and the model+thinking row the model catalogue, as
 * the kit rows do.
 */
export function createOverseerLive(opts: OverseerLiveOptions): OverseerLive {
  const { transport, cells } = opts;
  const info = cells.cell<OverseerSettingsInfo | null>(null);
  const autonomy = cells.cell<OverseerAutonomy | null>(null);
  const quickActions = cells.cell<ReadonlySet<string>>(new Set());
  let stopPoll: (() => void) | null = null;

  // The form's read carries the info beside its values (one GET /api/settings/overseer for the form, the stored
  // path and the defaults); a failed read clears it so the stored-in line keeps "…"; a landed save's answer is the
  // server's new info (no extra GET).
  const spec: FormSpec<any> = {
    ...OVERSEER_FORM,
    read: async (t) => {
      try {
        const out = (await OVERSEER_FORM.read(t)) as OverseerRead;
        info.set(out.info);
        return out;
      } catch (err) {
        info.set(null);
        throw err;
      }
    },
    write: async (t, next, fresh) => {
      const out = await OVERSEER_FORM.write(t, next, fresh);
      if (out.ok) {
        const saved = (out.read as OverseerRead | undefined)?.info;
        if (saved) info.set(saved);
      }
      return out;
    },
  };
  const form = createForm(spec, transport, cells);

  const readAutonomy = async (): Promise<void> => {
    try {
      autonomy.set(await opts.readAutonomy());
    } catch {
      autonomy.set(null);
    }
  };

  /** Several rows may be open at once, as today (master:132-137 adds/removes each id in a set). */
  const toggleQuickActionOpen = (id: string, open: boolean): void => {
    const cur = quickActions.get();
    if (open) {
      if (cur.has(id)) return;
      const next = new Set(cur);
      next.add(id);
      quickActions.set(next);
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
    notesIssue: () => {
      const message = form.error()?.message;
      return message === NOTES_CONFLICT_MESSAGE ? "clash" : message === NOTES_TOO_LONG_MESSAGE ? "over-limit" : null;
    },
    explorerNeeds: () => (form.problem() ?? "").includes(EXPLORER_NEEDS),
    quickActionsOpen: () => quickActions.get(),
    toggleQuickActionOpen,
  };

  const poll = opts.poll ?? ((read, ms) => pollEvery(read, ms));
  const open = async (): Promise<void> => {
    // Opening or returning to the screen starts with every quick-action row closed: the open rows are per-visit state.
    quickActions.set(new Set());
    stopPoll?.();
    stopPoll = poll(() => readAutonomy(), OVERSEER_POLL_MS);
    await Promise.all([form.load(), readAutonomy()]);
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
    quickActionsOpen: () => quickActions.get(),
    toggleQuickActionOpen,
  };
}
