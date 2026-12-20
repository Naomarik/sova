import type { OverseerAutonomy, OverseerSettingsInfo } from "../../shared/protocol";
import type { FormBinding } from "../../shared/settings-kit";

/** What the notes box's last refusal was: the Overseer rewrote the notes, or the merged text is over 8,000. */
export type OverseerNotesIssue = "clash" | "over-limit" | null;

/**
 * What Settings → Overseer's views and its Quick actions editor read: the screen's one form, what the server last
 * said (the settings file's info and the running count), the notes and explorer lines the form decides, and the
 * quick-action rows open for editing. The live page reads the live source (overseer-draft.ts `overseerSource`); R1's
 * named states and the screen's page tests draw the same views and editor over a stand-in source of their own
 * (overseer-states.test.helper.tsx). DOM- and Solid-free.
 */
export interface OverseerSource {
  /** The screen's one staged form. */
  form(): FormBinding<any>;
  /** The settings file's info from the form's one read: the stored-in path and the defaults the reset summary reads. */
  info(): OverseerSettingsInfo | null;
  /** GET /api/overseer/autonomy's answer: the live count beside Running at once. */
  autonomy(): OverseerAutonomy | null;
  /** The notes refusal the form's last save reported. */
  notesIssue(): OverseerNotesIssue;
  /** The explorer needs a model and an effort: the form's own problem. */
  explorerNeeds(): boolean;
  /** The quick-action rows open for editing. */
  quickActionsOpen(): ReadonlySet<string>;
  toggleQuickActionOpen(id: string, open: boolean): void;
}

/** A form's own source, when it is drawn over a named state's stand-in; the live page binds none. */
const formSources = new WeakMap<object, OverseerSource>();

/** Binds a form to the source it is drawn over (R1's named states; the live page's form reads the live source). */
export function setOverseerSource(form: object, source: OverseerSource): void {
  formSources.set(form, source);
}

/** The source an editor draws from: the one its form was bound to, else the live source. */
export function overseerSourceOfForm(form: object | undefined, live: OverseerSource): OverseerSource {
  return (form && formSources.get(form)) || live;
}
