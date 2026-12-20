import { createSignal, onCleanup, onMount } from "solid-js";
import type { DecisionProbeResult, DecisionSettingsInfo, DelegateOptions } from "../../shared/protocol";
import type { ActionBinding, FormBinding, SaveFailure } from "../../shared/settings-kit";
import type { PlacedWarnings } from "./decision-form";

/**
 * What Settings → Decisions' views and editors read: the screen's forms, what the server last said about the key, the
 * chain and the model lists, the staged form's last save notes and error, and its declared actions. The live page
 * reads the live source (decisions-draft.ts `liveDecisionSource`); a named state draws the same views and editors
 * over a stand-in source of its own. No DOM.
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
  /** The key editor's own state when it opens: typing a replacement. */
  keyEditing: () => boolean;
  /** Moves the replacement state (live source, per visit); named-state stand-ins answer from their snapshot. */
  setKeyEditing?: (next: boolean) => void;
  /** Read the model list again (the fallback's Check Again). */
  readOptions?: () => Promise<void>;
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

/** The key area's own temporary state: whether a replacement is being typed. */
export interface KeyAreaState {
  editing: () => boolean;
  setEditing: (next: boolean) => void;
}

/**
 * The key area's per-mount state (a replacement box opened): it starts from the source's named-state answer and
 * clears when the screen is left (onCleanup), so an edit never outlives the visit. The Remove Key confirm is Kit's
 * (item 65, on the action binding), cleared when the visit ends.
 */
export function createKeyAreaState(source: DecisionSource): KeyAreaState {
  // The live source owns the replacement state (so a successful key save closes the box, master :114); a named
  // state's stand-in source has no setter and gets the per-mount signal, cleared when the screen is left.
  if (source.setKeyEditing) {
    const setEditing = (next: boolean) => source.setKeyEditing!(next);
    onCleanup(() => setEditing(false));
    return { editing: () => source.keyEditing(), setEditing };
  }
  const [editing, setEditing] = createSignal(source.keyEditing() === true);
  onCleanup(() => {
    setEditing(false);
  });
  return { editing, setEditing };
}

/** The live wiring a screen mounts: open on mount, close on leaving, and the forms the page draws. */
export interface DecisionScreenLive {
  forms: readonly FormBinding<any>[];
  open(): Promise<void>;
  close(): void;
}
export function createDecisionScreenWiring(live: DecisionScreenLive): { forms: readonly FormBinding<any>[] } {
  onMount(() => void live.open());
  onCleanup(() => live.close());
  return { forms: live.forms };
}

/** Cancel in the key box: the typed key is discarded and the box closes. */
export function cancelKeyEdit(keyForm: { discard(): void }, ui: KeyAreaState): void {
  keyForm.discard();
  ui.setEditing(false);
}

/** Replace Key: anything typed is discarded and the box opens (DEC-019). */
export function replaceKeyEdit(keyForm: { discard(): void }, ui: KeyAreaState): void {
  keyForm.discard();
  ui.setEditing(true);
}

/** Check Again: reads the model list again through the source. */
export function checkAgainOptions(source: DecisionSource): void {
  void source.readOptions?.();
}
