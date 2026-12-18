import type { BriefingMode, WebSettings, WebSettingsPatch } from "../../shared/protocol";
import { ApiError, putWebSettings } from "./api";
import { loadModels } from "./models";
import { noteAntigravitySwitch } from "./antigravity-switch";
import { createDraftStore, SaveFailed } from "./settings-draft";

/**
 * Settings → Experimental as one form: the Antigravity (Google) switch and Hand a chat's plan to its workers (Sova's own
 * settings file, and the plan switch's own file beside it, §chat.alignment/worker-handoff), then the Team briefing switch
 * with its mode (§app/team-briefing, its own file at the agent dir root — the extension reads it at a team).
 */
export interface ExperimentalForm {
  antigravity: boolean;
  alignWorkerCard: boolean;
  teamBriefing: boolean;
  briefingMode: BriefingMode;
}

/** What an older server, or an answer without the part, reads as: every switch off, the briefing mode all at once. */
export const EXPERIMENTAL_DEFAULTS: ExperimentalForm = { antigravity: false, alignWorkerCard: false, teamBriefing: false, briefingMode: "all" };

/** The form from the server's answer: every part, with the defaults standing in for what an older server omits. */
export function experimentalFormOf(settings: Partial<WebSettings> | undefined): ExperimentalForm {
  return {
    antigravity: settings?.experimental?.antigravity === true,
    alignWorkerCard: settings?.experimental?.alignWorkerCard === true,
    teamBriefing: settings?.teamBriefing?.on === true,
    briefingMode: settings?.teamBriefing?.mode === "one" ? "one" : "all",
  };
}

/** What Save Changes sends for the form (PUT /api/settings): the two switches of the settings file, the team briefing pair. */
export const experimentalBody = (d: ExperimentalForm): WebSettingsPatch => ({
  experimental: { antigravity: d.antigravity, alignWorkerCard: d.alignWorkerCard },
  teamBriefing: { on: d.teamBriefing, mode: d.briefingMode },
});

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
 * Save Changes sends the whole form: Antigravity and Hand a chat's plan to the settings file and the plan's own file (one
 * `experimental` part), the team briefing pair to the extension's own file, through the one PUT the screen has.
 */
const store = createDraftStore<ExperimentalForm, ExperimentalForm>({
  tab: "experimental",
  label: "Experimental",
  toDraft: (s) => ({ ...s }),
  same: (d, s) => d.antigravity === s.antigravity && d.alignWorkerCard === s.alignWorkerCard && d.teamBriefing === s.teamBriefing && d.briefingMode === s.briefingMode,
  write: async (d) => {
    const before = store.saved()?.antigravity;
    let next: Awaited<ReturnType<typeof putWebSettings>>;
    try {
      next = await putWebSettings(experimentalBody(d));
    } catch (err) {
      // Part of it landed (the plan switch's file refused its key): say that, not "unchanged".
      throw partialOf(err) ?? err;
    }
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
/** One switch's or the mode's edit, the rest as the draft has it. */
export function setAntigravityDraft(antigravity: boolean): void {
  const d = store.draft();
  if (d) store.setDraft({ ...d, antigravity });
}
export function setAlignWorkerCardDraft(alignWorkerCard: boolean): void {
  const d = store.draft();
  if (d) store.setDraft({ ...d, alignWorkerCard });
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
