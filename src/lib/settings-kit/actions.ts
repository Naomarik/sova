/**
 * The one maker of an ActionBinding. A declared button does its work over the page's transport through
 * `run`, which answers a SaveOutcome (never throws for a refusal: it answers one). `press(ask)` asks the
 * declaration's question first when it has one — `decl.confirm`, or the words a screen builds for a
 * `confirmBy` declaration through `question` — then runs; while it runs, `running()` is true and a
 * second press is skipped as busy. A refusal or failure lands on `error()` in the same SaveFailure the
 * forms use; a throw from `run` is a failure in its own words.
 *
 * ActionBinding (shared/settings-kit/field.ts) carries no brand: the contract is frozen and belongs to
 * Kit's lead, so branding it would change shared/settings-kit; this is the one maker by convention.
 */
import type { ActionBinding, SaveFailure, SaveOutcome, Transport } from "../../../shared/settings-kit";
import type { Action } from "../../../shared/settings/declare";
import type { Cells } from "./cells";

/** The button's work over the page's transport: an outcome, never a throw for a refusal. */
export type ActionRun = (t: Transport) => Promise<SaveOutcome>;

export interface ActionOptions {
  /**
   * The question to ask, for a `confirmBy` declaration whose words are built from the screen's own data
   * (its `confirmBy` names the pure function). Required when the declaration has `confirmBy`.
   */
  question?: () => string | undefined | null;
  /** Why the button can't be pressed now (a condition of this computer), or null. */
  disabled?: () => string | null;
  /** What the button says while it runs, in the screen's words ("Asking…"); its label otherwise. */
  busy?: string;
  /** True while the button doesn't apply, so its row draws nothing (Replace and Remove while Remove's question is open). */
  hidden?: () => boolean;
}

/** How a button's row draws it beyond its declaration: its words while it runs, and whether it is left out now. */
export interface ActionLook {
  busy?: string;
  hidden(): boolean;
}

/**
 * The looks of the bindings createAction made, kept beside them: ActionBinding is the frozen contract's, so its row
 * (ButtonRow) reads them here, never from new fields on the binding.
 */
const looks = new WeakMap<ActionBinding, ActionLook>();
const plainLook: ActionLook = { hidden: () => false };

/** A button's look, as its createAction options gave it; a binding made elsewhere (a test's) has the plain one. */
export const actionLook = (binding: ActionBinding): ActionLook => looks.get(binding) ?? plainLook;

export function createAction(decl: Action, run: ActionRun, transport: Transport, cells: Cells, opts: ActionOptions = {}): ActionBinding {
  if (decl.confirmBy && !opts.question) {
    throw new Error(`settings kit: ${decl.id}'s question is built by ${decl.confirmBy.module}#${decl.confirmBy.name}: pass question()`);
  }
  const running = cells.cell(false);
  const error = cells.cell<SaveFailure | null>(null);

  const binding: ActionBinding = {
    decl,
    async press(ask) {
      if (running.get()) return { status: "skipped", why: "busy" };
      const question = decl.confirmBy ? opts.question!() : decl.confirm;
      if (question) {
        const yes = await ask(question);
        // Declined: nothing ran, so nothing changed (a skip, clean).
        if (!yes) return { status: "skipped", why: "clean" };
      }
      if (running.get()) return { status: "skipped", why: "busy" };
      running.set(true);
      error.set(null);
      try {
        const out = await run(transport);
        if (out.status === "refused" || out.status === "failed") {
          error.set({ message: out.message, partial: out.partial, ...(out.setting ? { setting: out.setting } : {}) });
        }
        return out;
      } catch (err) {
        const message = (err instanceof Error ? err.message : String(err)).replace(/\.$/, "");
        error.set({ message, partial: false });
        return { status: "failed", message, partial: false };
      } finally {
        running.set(false);
      }
    },
    running: () => running.get(),
    error: () => error.get(),
    disabled: () => opts.disabled?.() ?? null,
  };
  looks.set(binding, { ...(opts.busy ? { busy: opts.busy } : {}), hidden: () => opts.hidden?.() ?? false });
  return binding;
}
