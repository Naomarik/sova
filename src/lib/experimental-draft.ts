import type { BriefingMode, WebSettings } from "../../shared/protocol";
import { putWebSettings } from "./api";
import { loadModels } from "./models";
import { noteAntigravitySwitch } from "./antigravity-switch";
import { createDraftStore } from "./settings-draft";

/**
 * Settings → Experimental as one form: the Antigravity (Google) switch (Sova's own settings file) and the Team briefing
 * switch with its mode (§app/team-briefing, its own file at the agent dir root — the extension reads it at a team).
 */
export interface ExperimentalForm {
  antigravity: boolean;
  teamBriefing: boolean;
  briefingMode: BriefingMode;
}

/** What an older server, or an answer without the part, reads as: Antigravity off, team briefing off and all at once. */
export const EXPERIMENTAL_DEFAULTS: ExperimentalForm = { antigravity: false, teamBriefing: false, briefingMode: "all" };

/** The form from the server's answer: every part, with the defaults standing in for what an older server omits. */
export function experimentalFormOf(settings: Partial<WebSettings> | undefined): ExperimentalForm {
  return {
    antigravity: settings?.experimental?.antigravity === true,
    teamBriefing: settings?.teamBriefing?.on === true,
    briefingMode: settings?.teamBriefing?.mode === "one" ? "one" : "all",
  };
}

/** The Antigravity (Google) switch's hint: what it does, then its risk (Settings → Experimental). */
export const ANTIGRAVITY_HINT =
  "Run chats, workers and team members on your Google AI plan through Google's Antigravity program (agy), installed and signed in on this computer. Sova never reads the sign-in.";
export const ANTIGRAVITY_RISK =
  "Google can suspend Antigravity access for uses its terms forbid. Sova keeps to them as it reads them, which Google hasn't confirmed: agy runs every reply itself and never retries one, and no background job runs on it.";

/** Settings → Experimental's Team briefing switch (§app/team-briefing/switch). */
export const TEAM_BRIEFING_HINT =
  "A new team's members start with their role and nothing to do. Its coordinator writes each brief and starts it, instead of the chat writing every member's prompt. Off, a team is created as today: the chat writes each member's task.";

/** How a coordinator briefs, in the mode setting's own words, in menu order (the first is the default). */
export const BRIEFING_MODE_OPTIONS: readonly { value: BriefingMode; label: string }[] = [
  { value: "all", label: "All at once" },
  { value: "one", label: "One at a time" },
];

export const BRIEFING_MODE_HINT: Record<BriefingMode, string> = {
  all: "The coordinator writes every member's brief in its first turn, so the team starts together.",
  one: "It writes a member's brief when the work needs one, so a later member can wait a while.",
};

/**
 * Settings → Experimental's unsaved edits (settings-draft.ts: module state, held on close, forgotten once closed).
 * Save Changes sends the whole form: Antigravity to Sova's settings file, the team briefing pair to the extension's own
 * file, through the one PUT the screen has.
 */
const store = createDraftStore<ExperimentalForm, ExperimentalForm>({
  tab: "experimental",
  label: "Experimental",
  toDraft: (s) => ({ ...s }),
  same: (d, s) => d.antigravity === s.antigravity && d.teamBriefing === s.teamBriefing && d.briefingMode === s.briefingMode,
  write: async (d) => {
    const before = store.saved()?.antigravity;
    const next = await putWebSettings({ experimental: { antigravity: d.antigravity }, teamBriefing: { on: d.teamBriefing, mode: d.briefingMode } });
    const saved: ExperimentalForm = experimentalFormOf(next);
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

/** The whole form while it is loaded: null until the server's answer seeds it (the panel renders nothing then). */
export const experimentalDraft = store.draft;
export const antigravityDraft = (): boolean | null => store.draft()?.antigravity ?? null;
export const teamBriefingDraft = (): boolean | null => store.draft()?.teamBriefing ?? null;
export const briefingModeDraft = (): BriefingMode | null => store.draft()?.briefingMode ?? null;
export function setAntigravityDraft(antigravity: boolean): void {
  const d = store.draft();
  if (d) store.setDraft({ ...d, antigravity });
}
export function setTeamBriefingDraft(teamBriefing: boolean): void {
  const d = store.draft();
  if (d) store.setDraft({ ...d, teamBriefing });
}
export function setBriefingModeDraft(briefingMode: BriefingMode): void {
  const d = store.draft();
  if (d) store.setDraft({ ...d, briefingMode });
}
export const setExperimentalSaved = store.setSaved;
export const experimentalSaving = store.saving;
export const experimentalSaveError = store.error;
