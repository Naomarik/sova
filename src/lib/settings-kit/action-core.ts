/**
 * Settings kit (split by item 158): the shared core of the action makers (createAction in actions.ts,
 * createActionPart in action-part.ts): the button's plain-data options and run, its press/asking/running/error cells
 * and visit-end hooks, and the maker both share. Own module, never the shared page chunk.
 */
import type { ActionBinding, ActionPartBinding, ButtonBinding, ConfirmAnswer, ConfirmAsk, ConfirmOptionAsk, ConfirmQuestion, SaveFailure, SaveOutcome, Transport } from "../../../shared/settings-kit";
import type { Action, ConfirmGate, ConfirmOption } from "../../../shared/settings/declare";
import { fillTemplate, setActionConfirmReset, setActionErrorClearer, setActionLook, setActionValues } from "./action-state";
import type { Cells } from "./cells";

export type ActionChosen = Readonly<Record<string, boolean | string>>;

/** The button's work over the page's transport: an outcome, never a throw for a refusal. */
export type ActionRun = (t: Transport, chosen: ActionChosen) => Promise<SaveOutcome>;

export interface ActionOptions {
  /**
   * The question to ask, for a `confirmBy` declaration whose words are built from the screen's own data
   * (its `confirmBy` names the pure function). Required when the declaration has `confirmBy`. May answer one
   * string or several lines (item 65).
   */
  question?: () => ConfirmQuestion | undefined | null;
  /**
   * Plain-data values for a declared `confirm`'s `{…}` placeholders (item 101): keyed by the placeholder's exact
   * text ("{the set and the keys you chose in it}" → "the set and the keys you chose in it"). A missing key throws
   * when the binding is made, naming the action and placeholder; extra keys are ignored. A `confirmBy` declaration
   * builds its own words through `question()`, so its values are ignored.
   */
  values?: Readonly<Record<string, string>>;
  /** Why the button can't be pressed now (a condition of this computer), or null. */
  disabled?: () => string | null;
  /** What the button says while it runs, in the screen's words ("Asking…"); its label otherwise. */
  busy?: string;
  /** True while the button doesn't apply, so its row draws nothing (Replace and Remove while Remove's question is open). */
  hidden?: () => boolean;
}

/** What the maker needs of a declaration or declared part: its id, words and question. */
export interface ActionShape {
  id: string;
  confirm?: string;
  confirmName?: string;
  confirmBy?: Action["confirmBy"];
  confirmOptions?: readonly ConfirmOption[];
  confirmGate?: ConfirmGate;
}

/** An ActionBinding without its declaration: the press and the state a part binding shares. */
export type ActionCore = Omit<ActionBinding, "decl">;

/** Makes the press and state cells over one transport, registering the look and visit-end resets on the binding built. */
export function made<B extends ButtonBinding>(shape: ActionShape, run: ActionRun, transport: Transport, cells: Cells, opts: ActionOptions, attach: (core: ActionCore) => B): B {
  if (shape.confirmBy && !opts.question) {
    throw new Error(`settings kit: ${shape.id}'s question is built by ${shape.confirmBy.module}#${shape.confirmBy.name}: pass question()`);
  }
  // A declared confirm without a builder: its template filled from the plain-data values map (item 101).
  const declaredQuestion: ConfirmQuestion | undefined = shape.confirmBy || shape.confirm === undefined ? undefined : fillTemplate(shape.id, shape.confirm, opts.values);
  // Its confirm group's accessible name (item 131), filled from the same values map when it has placeholders.
  const declaredName: string | undefined = shape.confirmName === undefined ? undefined : fillTemplate(shape.id, shape.confirmName, opts.values, "confirm name");
  const gate: ConfirmGate | undefined = shape.confirmGate;
  const running = cells.cell(false);
  const error = cells.cell<SaveFailure | null>(null);
  const asking = cells.cell<ConfirmAsk | null>(null);
  const typed = cells.cell("");
  // What the ask offers beside the question, and what the run gets when no question is asked at all: each default.
  const options: readonly ConfirmOptionAsk[] = (shape.confirmOptions ?? []).map((o) => ({ key: o.key, label: o.label, default: o.default === true }));
  const defaults: Readonly<Record<string, boolean>> = Object.fromEntries(options.map((o) => [o.key, o.default]));
  const chosenFrom = (answer: ConfirmAnswer): Record<string, boolean> => {
    const given = typeof answer === "boolean" ? {} : answer.options;
    const chosen: Record<string, boolean> = {};
    for (const o of options) chosen[o.key] = typeof given[o.key] === "boolean" ? given[o.key]! : o.default;
    return chosen;
  };
  const core: ActionCore = {
    async press(ask) {
      if (running.get() || asking.get() !== null) return { status: "skipped", why: "busy" };
      const question = shape.confirmBy ? opts.question!() : opts.question ? opts.question() : declaredQuestion;
      let chosen: ActionChosen = { ...defaults };
      if (question) {
        asking.set({ question, options, ...(gate ? { gate } : {}), ...(declaredName !== undefined ? { name: declaredName } : {}) });
        typed.set("");
        let answer!: ConfirmAnswer;
        try {
          answer = await ask(question, options, gate);
        } finally {
          asking.set(null);
          typed.set("");
        }
        const yes = typeof answer === "boolean" ? answer : answer.yes;
        // Declined: nothing ran, so nothing changed (a skip, clean).
        if (!yes) return { status: "skipped", why: "clean" };
        if (gate) {
          const text = typeof answer === "boolean" ? "" : (answer.typed ?? "");
          // The typed word must be exactly the declared word: case-sensitive, no trimming (item 110).
          if (text !== gate.word) return { status: "skipped", why: "invalid" };
          chosen = { ...chosenFrom(answer), [gate.field]: text };
        } else {
          chosen = chosenFrom(answer);
        }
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
    asking: () => asking.get(),
    typed: () => typed.get(),
    input: (raw: string) => typed.set(raw),
  };
  const binding = attach(core);
  setActionValues(binding, opts.values);
  setActionLook(binding, { ...(opts.busy ? { busy: opts.busy } : {}), hidden: () => opts.hidden?.() ?? false });
  setActionErrorClearer(binding, () => error.set(null));
  setActionConfirmReset(binding, () => {
    asking.set(null);
    typed.set("");
  });
  return binding;
}

