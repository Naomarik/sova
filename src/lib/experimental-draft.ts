import type { ExperimentalSettings, SlimTools } from "../../shared/protocol";
import { putWebSettings } from "./api";
import { createDraftStore } from "./settings-draft";

/** What an older server, or a settings answer without it, reads as: Slim tools off. */
export const EXPERIMENTAL_DEFAULTS: ExperimentalSettings = { slimTools: "off" };

/** The Slim tools toggle's hint (Settings → Experimental): what turning it on changes, and when. */
export const SLIM_TOOLS_HINT = "Chats get shorter tool descriptions, with rarely needed rules a lookup away. Applies to each chat at its next start or reload.";

/**
 * Settings → Experimental's unsaved edits (settings-draft.ts: module state, held on close, forgotten once closed).
 * Sova's own settings file: Save Changes sends only `experimental`, so the server keeps every other key.
 */
const store = createDraftStore<SlimTools, ExperimentalSettings>({
  tab: "experimental",
  label: "Experimental",
  toDraft: (s) => s.slimTools,
  same: (d, s) => d === s.slimTools,
  write: async (d) => {
    const next = await putWebSettings({ experimental: { slimTools: d } });
    const saved = next.experimental ?? { ...EXPERIMENTAL_DEFAULTS, slimTools: d };
    return { saved, result: saved };
  },
});

export const slimToolsDraft = store.draft;
export const setSlimToolsDraft = store.setDraft;
export const setExperimentalSaved = store.setSaved;
export const experimentalSaving = store.saving;
export const experimentalSaveError = store.error;
