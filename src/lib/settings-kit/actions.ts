/**
 * The one maker of an ActionBinding. A declared button does its work over the page's transport through
 * `run`, which answers a SaveOutcome (never throws for a refusal: it answers one). `press(ask)` asks the
 * declaration's question first when it has one — `decl.confirm`, or the words a screen builds for a
 * `confirmBy` declaration through `question` — with its `confirmOptions` beside it (empty when none),
 * then runs with each option's value (its default when the confirm wasn't asked or the answer left the
 * key out); while it runs, `running()` is true and a second press is skipped as busy. A refusal or
 * failure lands on `error()` in the same SaveFailure the forms use; a throw from `run` is a failure in
 * its own words.
 *
 * ActionBinding (shared/settings-kit/field.ts) carries no brand: the contract is frozen and belongs to
 * Kit's lead, so branding it would change shared/settings-kit; this is the one maker by convention.
 */
import type { ActionBinding, ConfirmAnswer, ConfirmOptionAsk, SaveFailure, SaveOutcome, Transport } from "../../../shared/settings-kit";
import type { Action } from "../../../shared/settings/declare";
import type { Cells } from "./cells";

/**
 * The button's work over the page's transport: an outcome, never a throw for a refusal. `chosen` holds each
 * declared confirm option's value by key (each default when the confirm wasn't asked or the answer left one out).
 */
export type ActionRun = (t: Transport, chosen: Readonly<Record<string, boolean>>) => Promise<SaveOutcome>;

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

/**
 * Kit-internal (item 92; desk 2's a and b): how each action clears its last error, keyed by its own binding — a WeakMap,
 * so nothing is kept in a growing list: a screen's actions are released with its page. `clearActionErrors(actions)`
 * clears only the actions the page was given (its items' and views' bindings), never another page's; declarations and
 * running state stay.
 */
const errorClearers = new WeakMap<ActionBinding, () => void>();
export function clearActionErrors(actions: readonly ActionBinding[] = []): void {
  for (const a of actions) errorClearers.get(a)?.();
}

/** A button's look, as its createAction options gave it; a binding made elsewhere (a test's) has the plain one. */
export const actionLook = (binding: ActionBinding): ActionLook => looks.get(binding) ?? plainLook;

export function createAction(decl: Action, run: ActionRun, transport: Transport, cells: Cells, opts: ActionOptions = {}): ActionBinding {
  if (decl.confirmBy && !opts.question) {
    throw new Error(`settings kit: ${decl.id}'s question is built by ${decl.confirmBy.module}#${decl.confirmBy.name}: pass question()`);
  }
  const running = cells.cell(false);
  const error = cells.cell<SaveFailure | null>(null);
  // What the ask offers beside the question, and what the run gets when no question is asked at all: each default.
  const options: readonly ConfirmOptionAsk[] = (decl.confirmOptions ?? []).map((o) => ({ key: o.key, label: o.label, default: o.default === true }));
  const defaults: Readonly<Record<string, boolean>> = Object.fromEntries(options.map((o) => [o.key, o.default]));
  const chosenFrom = (answer: ConfirmAnswer): Readonly<Record<string, boolean>> => {
    const given = typeof answer === "boolean" ? {} : answer.options;
    const chosen: Record<string, boolean> = {};
    for (const o of options) chosen[o.key] = typeof given[o.key] === "boolean" ? given[o.key]! : o.default;
    return chosen;
  };

  const binding: ActionBinding = {
    decl,
    async press(ask) {
      if (running.get()) return { status: "skipped", why: "busy" };
      const question = decl.confirmBy ? opts.question!() : decl.confirm;
      let chosen: Readonly<Record<string, boolean>> = defaults;
      if (question) {
        const answer = await ask(question, options);
        const yes = typeof answer === "boolean" ? answer : answer.yes;
        // Declined: nothing ran, so nothing changed (a skip, clean).
        if (!yes) return { status: "skipped", why: "clean" };
        chosen = chosenFrom(answer);
      }
      if (running.get()) return { status: "skipped", why: "busy" };
      running.set(true);
      error.set(null);
      try {
        const out = await run(transport, chosen);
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
  errorClearers.set(binding, () => error.set(null));
  return binding;
}
