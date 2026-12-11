import type { ExperimentalSettings } from "../../shared/protocol";
import { ApiError, putWebSettings } from "./api";
import { loadModels } from "./models";
import { noteAntigravitySwitch } from "./antigravity-switch";
import { createDraftStore, SaveFailed } from "./settings-draft";

/** What an older server, or a settings answer without it, reads as: both switches off. */
export const EXPERIMENTAL_DEFAULTS: ExperimentalSettings = { antigravity: false, alignWorkerCard: false };

/** The Experimental tab's two switches, as the form stages them: an edit of what is saved. */
export interface ExperimentalDraft {
  antigravity: boolean;
  alignWorkerCard: boolean;
}

/** The Antigravity (Google) switch's hint: what it does, then its risk (Settings → Experimental). */
export const ANTIGRAVITY_HINT =
  "Run chats, workers and team members on your Google AI plan through Google's Antigravity program (agy), installed and signed in on this computer. Sova never reads the sign-in.";
export const ANTIGRAVITY_RISK =
  "Google can suspend Antigravity access for uses its terms forbid. Sova keeps to them as it reads them, which Google hasn't confirmed: agy runs every reply itself and never retries one, and no background job runs on it.";

/** Hand a chat's plan to its workers' hint (Settings → Experimental, §design.copy-deck/settings-experimental). */
export const ALIGN_WORKER_CARD_HINT =
  "A chat that is building a plan you agreed to hands it to each worker it starts, so the chat doesn't retype it. A worker's row says which plan it started from. Off, a worker gets its brief alone.";

/**
 * A save the server answered with a refusal that says what it did write (`partial`): the plan hand-off's
 * own file refused its key after the other switches were saved. The form says so instead of "your saved
 * choice is unchanged", which would be false.
 */
export const partialOf = (err: unknown): SaveFailed | undefined => {
  if (!(err instanceof ApiError) || typeof err.body !== "object" || err.body === null) return undefined;
  return (err.body as { partial?: unknown }).partial === true ? new SaveFailed(err.message, true) : undefined;
};

/**
 * Settings → Experimental's unsaved edits (settings-draft.ts: module state, held on close, forgotten once closed).
 * Sova's own settings file: Save Changes sends only `experimental`, so the server keeps every other key. Each switch
 * is written where it lives (Antigravity in the settings file, Hand a chat's plan in its own), and the one PUT
 * carries both.
 */
const store = createDraftStore<ExperimentalDraft, ExperimentalSettings>({
  tab: "experimental",
  label: "Experimental",
  toDraft: (s) => ({ antigravity: s.antigravity, alignWorkerCard: s.alignWorkerCard }),
  same: (d, s) => d.antigravity === s.antigravity && d.alignWorkerCard === s.alignWorkerCard,
  write: async (d) => {
    const before = store.saved()?.antigravity;
    let next: Awaited<ReturnType<typeof putWebSettings>>;
    try {
      next = await putWebSettings({ experimental: { antigravity: d.antigravity, alignWorkerCard: d.alignWorkerCard } });
    } catch (err) {
      // Part of it landed (the plan switch's file refused its key): say that, not "unchanged".
      throw partialOf(err) ?? err;
    }
    const saved: ExperimentalSettings = {
      antigravity: next.experimental?.antigravity ?? d.antigravity,
      alignWorkerCard: next.experimental?.alignWorkerCard ?? d.alignWorkerCard,
    };
    // Antigravity's models join or leave the model menu: off drops them at once; on lists them once agy has answered
    // the server's check (a few seconds), so the list is read now and again shortly.
    noteAntigravitySwitch(saved.antigravity);
    if (saved.antigravity !== before) {
      void loadModels().catch(() => {});
      if (saved.antigravity) setTimeout(() => void loadModels().catch(() => {}), 5_000);
    }
    return { saved, result: saved };
  },
});

/** The form's draft: null until the tab was opened once. */
export const experimentalDraft = store.draft;
/** One switch's edit, the other as the draft has it. */
export const setAntigravityDraft = (antigravity: boolean): void => {
  const draft = store.draft() ?? EXPERIMENTAL_DEFAULTS;
  store.setDraft({ ...draft, antigravity });
};
export const setAlignWorkerCardDraft = (alignWorkerCard: boolean): void => {
  const draft = store.draft() ?? EXPERIMENTAL_DEFAULTS;
  store.setDraft({ ...draft, alignWorkerCard });
};
export const setExperimentalSaved = store.setSaved;
export const experimentalSaving = store.saving;
export const experimentalSaveError = store.error;
