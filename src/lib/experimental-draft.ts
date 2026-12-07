import type { ExperimentalSettings } from "../../shared/protocol";
import { putWebSettings } from "./api";
import { loadModels } from "./models";
import { noteAntigravitySwitch } from "./antigravity-switch";
import { createDraftStore } from "./settings-draft";

/** What an older server, or a settings answer without it, reads as: Antigravity off. */
export const EXPERIMENTAL_DEFAULTS: ExperimentalSettings = { antigravity: false };

/** The Antigravity (Google) switch's hint: what it does, then its risk (Settings → Experimental). */
export const ANTIGRAVITY_HINT =
  "Run chats, workers and team members on your Google AI plan through Google's Antigravity program (agy), installed and signed in on this computer. Sova never reads the sign-in.";
export const ANTIGRAVITY_RISK =
  "Google can suspend Antigravity access for uses its terms forbid. Sova keeps to them as it reads them, which Google hasn't confirmed: agy runs every reply itself and never retries one, and no background job runs on it.";

/**
 * Settings → Experimental's unsaved edits (settings-draft.ts: module state, held on close, forgotten once closed).
 * Sova's own settings file: Save Changes sends only `experimental`, so the server keeps every other key.
 */
const store = createDraftStore<boolean, ExperimentalSettings>({
  tab: "experimental",
  label: "Experimental",
  toDraft: (s) => s.antigravity,
  same: (d, s) => d === s.antigravity,
  write: async (d) => {
    const before = store.saved()?.antigravity;
    const next = await putWebSettings({ experimental: { antigravity: d } });
    const saved: ExperimentalSettings = { antigravity: next.experimental?.antigravity ?? d };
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

export const antigravityDraft = store.draft;
export const setAntigravityDraft = (antigravity: boolean): void => store.setDraft(antigravity);
export const setExperimentalSaved = store.setSaved;
export const experimentalSaving = store.saving;
export const experimentalSaveError = store.error;
