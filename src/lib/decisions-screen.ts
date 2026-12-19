import { createSignal, onCleanup, onMount } from "solid-js";
import type { DecisionProbeResult, DecisionSettingsInfo, DelegateOptions } from "../../shared/protocol";
import type { ActionBinding, FieldBinding, FormBinding, SaveFailure } from "../../shared/settings-kit";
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

/** The key area's own temporary state: whether a replacement is being typed, and the inline remove-confirm question. */
export interface KeyAreaState {
  editing: () => boolean;
  setEditing: (next: boolean) => void;
  confirm: () => { question: string; resolve: (yes: boolean) => void } | null;
  setConfirm: (next: { question: string; resolve: (yes: boolean) => void } | null) => void;
}

/**
 * The key area's per-mount state (a replacement box opened, the Remove Key confirm asked): it starts from the source's
 * named-state answer and clears when the screen is left (onCleanup), so a confirm or edit never outlives the visit.
 */
export function createKeyAreaState(source: DecisionSource): KeyAreaState {
  const firstConfirm = source.keyConfirm();
  const [editing, setEditing] = createSignal(source.keyEditing() === true);
  const [confirm, setConfirm] = createSignal<{ question: string; resolve: (yes: boolean) => void } | null>(
    firstConfirm ? { question: firstConfirm, resolve: () => {} } : null,
  );
  onCleanup(() => {
    setEditing(false);
    setConfirm(null);
  });
  return { editing, setEditing, confirm, setConfirm };
}

/**
 * The fallback model's None option as a switch over the same field binding (the interim control until Kit 47's choice
 * cards): on while the value is none; turning it on picks none (null). Turning it off while already none is a no-op —
 * a model is picked through the model row below it.
 */
export function fallbackNoneField(field: FieldBinding<any>): FieldBinding<boolean> {
  const f = field as unknown as { decl: FieldBinding<boolean>["decl"]; value(): unknown; saved(): unknown; pick(v: unknown): void };
  const isNone = () => {
    const v = f.value();
    return (v === undefined ? f.saved() : v) === null;
  };
  return {
    ...(field as unknown as FieldBinding<boolean>),
    decl: { ...(f.decl as unknown as Record<string, unknown>), id: "decisions.fallback#none", label: "None" } as never,
    value: () => isNone(),
    saved: () => (f.saved() === undefined ? undefined : f.saved() === null) as never,
    pick: (on: boolean) => {
      if (on) f.pick(null);
    },
  } as unknown as FieldBinding<boolean>;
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

/** The Remove Key confirm: pressing Remove asks, and a removal that lands closes the question; a failure leaves it open. */
export async function confirmAndRemoveKey(removeAction: ActionBinding, ui: KeyAreaState, ask: (question: string) => Promise<boolean>): Promise<void> {
  const out = await removeAction.press(ask);
  if (out.status === "saved") ui.setConfirm(null);
}

/** Cancel in the key box: the typed key is discarded and the box closes. */
export function cancelKeyEdit(keyForm: { discard(): void }, ui: KeyAreaState): void {
  keyForm.discard();
  ui.setEditing(false);
}

/** Check Again: reads the model list again through the source. */
export function checkAgainOptions(source: DecisionSource): void {
  void source.readOptions?.();
}
