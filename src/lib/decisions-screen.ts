import type { DecisionProbeResult, DecisionSettingsInfo, DelegateOptions } from "../../shared/protocol";
import type { ActionBinding, FormBinding, SaveFailure } from "../../shared/settings-kit";
import type { PlacedWarnings } from "./decision-form";

/**
 * What Settings → Decisions' views and editors read: the screen's forms, what the server last said about the key, the
 * chain and the model lists, the staged form's last save notes and error, and its declared actions. The live page
 * reads the live source (decisions-draft.ts `liveDecisionSource`); a named state draws the same views and editors
 * over a stand-in source of its own. DOM- and Solid-free.
 */
export interface DecisionSource {
  /** The screen's forms, in page order (staged first, the key's own second). */
  forms: () => readonly FormBinding<any>[];
  info: () => DecisionSettingsInfo | null;
  options: () => DelegateOptions | undefined;
  optionsFailed: () => boolean;
  probe: () => DecisionProbeResult | null;
  probeError: () => string | null;
  /** The staged form's last save notes by section (DEC-030, DEC-037). */
  notes: () => PlacedWarnings | null;
  formError: () => SaveFailure | null;
  actions: () => { readonly test: ActionBinding; readonly saveKey: ActionBinding; readonly removeKey: ActionBinding };
  /** The key editor's own state when it opens: typing a replacement, or the inline remove confirm's question. */
  keyEditing: () => boolean;
  keyConfirm: () => string | null;
}

/** A form's own source, when it is drawn over a named state's stand-in; the live page binds none. */
const formSources = new WeakMap<object, DecisionSource>();

/** Binds a form to the source it is drawn over (R1's named states; the live page's forms read the live source). */
export function setFormSource(form: object, source: DecisionSource): void {
  formSources.set(form, source);
}

/** The source an editor draws from: the one its form was bound to, else the live source. */
export function sourceOfForm(form: object | undefined, live: DecisionSource): DecisionSource {
  return (form && formSources.get(form)) || live;
}
