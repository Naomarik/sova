import { noteEndReviewChanged } from "./end-review-change";
import { joinFooter } from "./settings-draft";
import { AGENT_CPU_FORM, BROWSER_FORM, CHAT_HOMES_FORM, CONTEXT_FORM, END_REVIEW_FORM, GENERAL_FORM_OPTIONS, TEAM_BRIEFING_FORM, UPDATES_FORM } from "./settings-forms/general";
import { createForm } from "./settings-kit/form";
import { pageTransport, solidCells } from "./settings-kit/solid";

/**
 * Settings → General's forms (§app.settings-dialog/general), made by the Settings kit from their FormSpecs
 * (src/lib/settings-forms/general.ts): this browser's four preferences, Chat homes, Context files and skills and
 * Agents' CPU save immediately and never join the footer; Updates ("Updates" in the footer) and How the coordinator
 * briefs ("How the coordinator briefs") are staged forms, so they join the footer and the close-hold here. Only the
 * screen imports this module: the app's first load never carries the Settings draft registry.
 */
export const browserForm = createForm(BROWSER_FORM, pageTransport, solidCells);
export const chatHomesForm = createForm(CHAT_HOMES_FORM, pageTransport, solidCells);
export const contextForm = createForm(CONTEXT_FORM, pageTransport, solidCells);
export const agentCpuForm = createForm(AGENT_CPU_FORM, pageTransport, solidCells, GENERAL_FORM_OPTIONS(AGENT_CPU_FORM, () => []));
export const updatesForm = createForm(UPDATES_FORM, pageTransport, solidCells, GENERAL_FORM_OPTIONS(UPDATES_FORM, () => []));
joinFooter(updatesForm);
export const teamBriefingForm = createForm(TEAM_BRIEFING_FORM, pageTransport, solidCells);
joinFooter(teamBriefingForm);
export const endReviewForm = createForm({
  ...END_REVIEW_FORM,
  async write(...ask: Parameters<typeof END_REVIEW_FORM.write>) {
    const out = await END_REVIEW_FORM.write(...ask);
    if (out.ok) noteEndReviewChanged();
    return out;
  },
}, pageTransport, solidCells);
joinFooter(endReviewForm);
