/**
 * Settings → Keyboard's five declared actions as the screen binds them (R5): the one maker both the live factory
 * (src/lib/keyboard-screen.tsx) and the proof bindings (server/settings-proof/bindings/keyboard.test.helper.ts)
 * call, so a dead or changed action run reaches the proof red. Each run saves through the screen's own immediate
 * form (src/lib/settings-forms/keyboard.ts) and announces only when the save landed; a failed save's reason is kept
 * by the form (one sentence drawn under keyboard.sets#failed), so the binding says no second raw reason.
 */
import type { ActionBinding, FieldBinding, FormBinding, SaveOutcome, Transport } from "../../shared/settings-kit";
import { defaultKeyboardSets, type KeyboardSet, type KeyboardSetPick, type KeyboardSets } from "../../shared/keyboard-sets";
import { KEYBOARD } from "../../shared/settings/keyboard";
import { addSet, canResetAll, deleteQuestion, deleteRefusal, deleteSet, dismissMoved, forgetDismissed, renameSet, resetAllKeys, resetAllQuestion } from "./keyboard-edits";
import { activeSet, confirmedSets, keysReadOnly, NEWER_LINE, offerResetUndo, pickSet } from "./keyboard-sets";
import { clearActionConfirms, createAction, type ActionRun } from "./settings-kit/actions";
import type { Cells } from "./settings-kit/cells";
import { same } from "./settings-kit/form";
import { keyPlatform } from "./type-anywhere";
import { announce } from "./ui-state";

export type Naming = { mode: "new" | "rename"; text: string; error: string | null };

/** What the screen's action runs read and set: its form, naming state, reset flag and failure slot. */
export interface KeyboardActionArgs {
  form: FormBinding<any>;
  transport: Transport;
  cells: Cells;
  overrides?: Partial<Record<string, ActionBinding>>;
  naming(): Naming | null;
  setNaming(v: Naming | null): void;
  resetting(): boolean;
  setResetting(v: boolean): void;
  setJudged(v: null): void;
  setActionFailure(v: string | null): void;
  told(): boolean;
  focusId(id: string): void;
  /** Close any open judged-key row confirm (Keyboard's screen passes its row confirms; the proof leaves it out). */
  clearKeyConfirms?(): void;
}

const done: SaveOutcome = { status: "saved", notes: [] };
const skipped: SaveOutcome = { status: "skipped", why: "clean" };

/** The screen's five declared action bindings (the screen and the proof share these runs). */
export function makeKeyboardActions(args: KeyboardActionArgs): Record<string, ActionBinding> {
  const { form, transport, cells, overrides, naming, setNaming, resetting, setResetting, setJudged, setActionFailure, told, focusId, clearKeyConfirms } = args;
  const setsField = (): FieldBinding<KeyboardSet[]> => form.field("keyboard.sets" as never) as unknown as FieldBinding<KeyboardSet[]>;
  const pickField = (): FieldBinding<KeyboardSetPick | null> => form.field("keyboard.set" as never) as unknown as FieldBinding<KeyboardSetPick | null>;
  const doc = (): KeyboardSets => ({ sets: setsField().value() ?? defaultKeyboardSets().sets });
  const pickId = (): string | null => pickField().value()?.id ?? null;
  const set = (): KeyboardSet => activeSet(doc(), pickId());
  const mac = keyPlatform.mac;

  const actions: Record<string, ActionBinding> = {};
  const act = (id: keyof typeof KEYBOARD, run: ActionRun, opts: { hidden?: () => boolean } = {}): ActionBinding => {
    if (overrides?.[id]) return overrides[id]!;
    const values: Readonly<Record<string, string>> | undefined =
      id === "keyboard.delete-set" ? { "the set and the keys you chose in it": "" } : id === "keyboard.reset-all" ? { "what goes to Sova's defaults": "" } : undefined;
    // Kit 101 fills a declared template at creation; the question option gives the same words from live values at ask
    // time. Opening one confirm closes the other items (naming, the other confirm, a judged warning), as today.
    const question =
      id === "keyboard.delete-set"
        ? () => {
            clearActionConfirms([actions["keyboard.reset-all"]!]);
            clearKeyConfirms?.();
            setNaming(null);
            setJudged(null);
            return deleteQuestion(set());
          }
        : id === "keyboard.reset-all"
          ? () => {
              clearActionConfirms([actions["keyboard.delete-set"]!]);
              clearKeyConfirms?.();
              setNaming(null);
              setJudged(null);
              return resetAllQuestion(set(), mac);
            }
          : undefined;
    return createAction(KEYBOARD[id] as never, run, transport, cells, {
      disabled: () => {
        if (!form.loaded()) return form.loadError() === null ? "Not read yet." : "Your keyboard sets couldn't be read.";
        if (keysReadOnly()) return NEWER_LINE;
        if (id === "keyboard.delete-set") {
          const why = deleteRefusal(doc());
          if (why) return why;
        }
        if (id === "keyboard.reset-all" && !canResetAll(set())) return `Every key in ${set().name} is Sova's default, on every system.`;
        return null;
      },
      ...(question ? { question } : {}),
      ...(values ? { values } : {}),
      ...(opts.hidden ? { hidden: opts.hidden } : {}),
    });
  };
  const newSetRun: ActionRun = async () => {
    setActionFailure(null);
    const n = naming();
    const d = doc();
    const s = set();
    if (!n || !d || !s) return skipped;
    const r = addSet(d, n.text, s);
    if ("error" in r) {
      setNaming({ ...n, error: r.error });
      return { status: "skipped", why: "invalid" };
    }
    const id = r.id!;
    setsField().pick(r.doc.sets);
    const out = await form.save();
    if (out.status === "refused" || out.status === "failed") {
      if (form.error()) {
        setActionFailure(form.error()!.message);
        return skipped;
      }
      return out;
    }
    const c = confirmedSets();
    const landed = !!c && same(c.document.sets, r.doc.sets);
    if (!landed) {
      if (keysReadOnly()) setNaming(null);
      return skipped;
    }
    forgetDismissed(id);
    const made = pickSet(id);
    if (made) {
      pickField().pick({ id: made.id, name: made.name });
      await form.save();
      announce(`Made the set ${made.name}; it's in force in this browser now.`);
    }
    setNaming(null);
    return done;
  };
  const renameSetRun: ActionRun = async () => {
    setActionFailure(null);
    const n = naming();
    const d = doc();
    const s = set();
    if (!n || !d || !s) return skipped;
    const r = renameSet(d, s.id, n.text);
    if ("error" in r) {
      setNaming({ ...n, error: r.error });
      return { status: "skipped", why: "invalid" };
    }
    setsField().pick(r.doc.sets);
    // Renaming the picked set updates this browser's pick name with it, so keyboard.set stays a listed option.
    if (pickId() === s.id) pickField().pick({ id: s.id, name: activeSet(r.doc, s.id).name });
    const out = await form.save();
    if (out.status === "refused" || out.status === "failed") {
      if (form.error()) {
        setActionFailure(form.error()!.message);
        return skipped;
      }
      return out;
    }
    const c = confirmedSets();
    if (!c || !same(c.document.sets, r.doc.sets)) return skipped;
    announce(`Renamed the set to ${activeSet(r.doc, pickId()).name}.`);
    setNaming(null);
    return done;
  };
  const deleteSetRun: ActionRun = async () => {
    setActionFailure(null);
    const d = doc();
    const s = set();
    if (!d || !s) return skipped;
    const r = deleteSet(d, s.id);
    if ("error" in r) return { status: "refused", message: r.error, partial: false };
    const pickedDeleted = pickId() === s.id;
    setsField().pick(r.doc.sets);
    // Removing the picked set clears the pick in this form too (the draft option is gone); a failed save reverts both.
    if (pickedDeleted) pickField().pick(null);
    const out = await form.save();
    const c = confirmedSets();
    const landed = out.status === "saved" && !!c && same(c.document.sets, r.doc.sets);
    if (!landed) {
      // Restore this browser's prior pick through the client source only: the form's failed save keeps its error line.
      if (c?.document.sets.some((x) => x.id === s.id)) pickSet(s.id);
      if (out.status === "refused" || out.status === "failed") {
        if (form.error()) {
          setActionFailure(form.error()!.message);
          return skipped;
        }
        return out;
      }
      return skipped;
    }
    const now = activeSet(c!.document, pickId());
    announce(`Deleted the set ${s.name}. ${now.name} is in force in this browser now.`);
    return done;
  };
  const resetAllRun: ActionRun = async () => {
    setActionFailure(null);
    const d = doc();
    const s = set();
    if (!d || !s || resetting()) return { status: "skipped", why: "busy" };
    setResetting(true);
    setJudged(null);
    try {
      const next = resetAllKeys(d, s.id).sets;
      setsField().pick(next);
      const out = await form.save();
      if (out.status === "refused" || out.status === "failed") {
        if (form.error()) {
          setActionFailure(form.error()!.message);
          return skipped;
        }
        return out;
      }
      const c = confirmedSets();
      if (!c || !same(c.document.sets, next)) return skipped; // stale or newer: its notice says what happened
      offerResetUndo(s);
      announce(`Every key in ${s.name} is on Sova's defaults now.`);
      return done;
    } finally {
      setResetting(false);
    }
  };
  const dismissRun: ActionRun = async () => {
    const s = set();
    if (s) dismissMoved(s);
    announce("Hidden in this browser until Sova's defaults change again.");
    focusId("kb-set");
    return done;
  };
  actions["keyboard.new-set"] = act("keyboard.new-set", newSetRun);
  actions["keyboard.rename-set"] = act("keyboard.rename-set", renameSetRun);
  actions["keyboard.delete-set"] = act("keyboard.delete-set", deleteSetRun);
  actions["keyboard.reset-all"] = act("keyboard.reset-all", resetAllRun);
  actions["keyboard.dismiss-moved"] = act("keyboard.dismiss-moved", dismissRun, { hidden: () => !told() });
  return actions;
}
