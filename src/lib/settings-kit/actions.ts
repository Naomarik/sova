/**
 * The one maker of an ActionBinding and an ActionPartBinding. A declared button does its work over the page's
 * transport through `run`, which answers a SaveOutcome (never throws for a refusal: it answers one). `press(ask)`
 * asks the declaration's question first when it has one — `decl.confirm` (its `{…}` placeholders filled from the
 * plain-data `values` map, item 101), or the words a screen builds for a `confirmBy` declaration through
 * `question` (one string or lines, item 65) — with its `confirmOptions` beside it (empty when none) and its
 * `confirmGate` (item 110), then runs with each option's value (its default when the confirm wasn't asked or the
 * answer left the key out) and a gate's typed text under the gate's field. While it asks, `asking()` holds the open
 * confirm (cleared by the answer, a cancel and the visit's end); while it runs, `running()` is true and a second
 * press is skipped as busy. A refusal or failure lands on `error()` in the same SaveFailure the forms use; a throw
 * from `run` is a failure in its own words.
 *
 * Item 52: `createActionPart(decl, key, run, transport, cells, opts)` makes the binding of one button that is a
 * part of a declared action or composite setting: the declaration's `parts` entry names its key and plain-data
 * words (a key the declaration doesn't list throws), its mark is `<decl id>#<key>` (`decl.of` names the declaration
 * it belongs to), and its press, question, refusal and error are the same as createAction's.
 *
 * ActionBinding (shared/settings-kit/field.ts) carries no brand: the contract is frozen and belongs to
 * Kit's lead, so branding it would change shared/settings-kit; this is the one maker by convention.
 */
import type {
  ActionBinding,
  ActionPartBinding,
  ActionPartDecl,
  ButtonBinding,
  ConfirmAnswer,
  ConfirmAsk,
  ConfirmOptionAsk,
  ConfirmQuestion,
  PageAction,
  RowConfirmBinding,
  SaveFailure,
  SaveOutcome,
  Transport,
} from "../../../shared/settings-kit";
import type { Action, ActionPartSpec, ConfirmGate, ConfirmOption, Setting } from "../../../shared/settings/declare";
import type { Cells } from "./cells";

/**
 * What a button's run receives: each declared confirm option's value by key (boolean; each default when the confirm
 * wasn't asked or the answer left one out), and for a gated confirm (item 110) the typed text under its gate's field
 * (string).
 */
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

/** How a button's row draws it beyond its declaration: its words while it runs, and whether it is left out now. */
export interface ActionLook {
  busy?: string;
  hidden(): boolean;
}

/**
 * The looks of the bindings createAction/createActionPart made, kept beside them: ActionBinding is the frozen
 * contract's, so its row (ButtonRow) reads them here, never from new fields on the binding.
 */
const looks = new WeakMap<ButtonBinding, ActionLook>();
const plainLook: ActionLook = { hidden: () => false };

/**
 * Kit-internal (item 92; desk 2's a and b): how each action clears its last error, keyed by its own binding — a WeakMap,
 * so nothing is kept in a growing list: a screen's actions are released with its page. `clearActionErrors(actions)`
 * clears only the actions the page was given (its items' and views' bindings), never another page's; declarations and
 * running state stay.
 */
const errorClearers = new WeakMap<object, () => void>();
export function clearActionErrors(actions: readonly PageAction[] = []): void {
  for (const a of actions) errorClearers.get(a)?.();
}

/**
 * Kit-internal (item 65 / 110; item 92's visit end): how each action closes an open confirm and clears its typed-word
 * gate text, keyed by its binding (a WeakMap, released with the binding). `clearActionConfirms(actions)` runs at the
 * visit's end for the page's own actions.
 */
const confirmResets = new WeakMap<object, () => void>();
export function clearActionConfirms(actions: readonly PageAction[] = []): void {
  for (const a of actions) confirmResets.get(a)?.();
}

/** A button's look, as its createAction/createActionPart options gave it; a binding made elsewhere (a test's) has the plain one. */
export const actionLook = (binding: ButtonBinding): ActionLook => looks.get(binding) ?? plainLook;

/**
 * Fill a declared confirm's (or its name's) `{…}` placeholders from plain data (item 101). A placeholder with no value
 * throws naming the action and the placeholder; values with no placeholder are ignored.
 */
export function fillTemplate(id: string, words: string, values: Readonly<Record<string, string>> | undefined, what = "confirm"): string {
  const missing: string[] = [];
  const filled = words.replace(/\{([^{}]+)\}/g, (whole, key: string) => {
    const value = values?.[key];
    if (typeof value !== "string") {
      missing.push(key);
      return whole;
    }
    return value;
  });
  if (missing.length > 0) throw new Error(`settings kit: ${id}'s ${what} needs a value for {${missing[0]}}: pass values`);
  return filled;
}

/** The plain-data values each binding was made with (item 101), for a placement's own confirm group name (item 131). */
const actionValues = new WeakMap<object, Readonly<Record<string, string>> | undefined>();

/**
 * Fills a placement's confirm group name template (`confirmCopy.name`, item 131; RowConfirmCopy.name too) from the
 * action's item 101 values. A template without placeholders is returned as it is, so a screen may build the words itself.
 */
export function fillConfirmName(binding: ButtonBinding | RowConfirmBinding, template: string): string {
  return /\{[^{}]+\}/.test(template) ? fillTemplate(binding.decl.id, template, actionValues.get(binding), "confirm name") : template;
}

/** What the maker needs of a declaration or declared part: its id, words and question. */
interface ActionShape {
  id: string;
  confirm?: string;
  confirmName?: string;
  confirmBy?: Action["confirmBy"];
  confirmOptions?: readonly ConfirmOption[];
  confirmGate?: ConfirmGate;
}

/** An ActionBinding without its declaration: the press and the state a part binding shares. */
type ActionCore = Omit<ActionBinding, "decl">;

/** Makes the press and state cells over one transport, registering the look and visit-end resets on the binding built. */
function made<B extends ButtonBinding>(shape: ActionShape, run: ActionRun, transport: Transport, cells: Cells, opts: ActionOptions, attach: (core: ActionCore) => B): B {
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
  actionValues.set(binding, opts.values);
  looks.set(binding, { ...(opts.busy ? { busy: opts.busy } : {}), hidden: () => opts.hidden?.() ?? false });
  errorClearers.set(binding, () => error.set(null));
  confirmResets.set(binding, () => {
    asking.set(null);
    typed.set("");
  });
  return binding;
}

export function createAction(decl: Action, run: ActionRun, transport: Transport, cells: Cells, opts: ActionOptions = {}): ActionBinding {
  return made(decl, run, transport, cells, opts, (core) => ({ decl, ...core }));
}

/**
 * Makes a part action's binding (item 52): another button of a declared action or composite setting, its words
 * from the declaration's `parts` entry for `key` (a key the declaration doesn't list throws), its mark
 * `<decl id>#<key>` and `decl.of` the declaration it belongs to. Its own question is the part's `confirm` (its
 * `{…}` placeholders filled from `opts.values`), or `opts.question` when given; press, refusal and error are as
 * createAction's.
 */
/** The templates in a part's label and variants, and whether `values` fills every one of its placeholders. */
function fillableTemplate(template: string, values: Readonly<Record<string, string>> | undefined): boolean {
  for (const m of template.matchAll(/\{([^{}]+)\}/g)) if (typeof values?.[m[1]!] !== "string") return false;
  return true;
}

/**
 * A part's label for this binding (item 142): a plain-data template filled from `values` (101's map), or a declared
 * variant. The first placeholder-bearing template of the label and its variants that `values` fills is shown; with none
 * filled, the first without placeholders ("Reset" beside "Back to {default}", "Take It From Both" beside
 * "Take It From {action}"); if neither exists, fillTemplate throws naming the missing placeholder.
 */
function partLabel(id: string, part: ActionPartSpec, values: Readonly<Record<string, string>> | undefined): string {
  const templates = [part.label, ...(part.variants ?? [])];
  const hasPlaceholder = (t: string) => /\{[^{}]+\}/.test(t);
  const chosen = templates.filter(hasPlaceholder).find((t) => fillableTemplate(t, values)) ?? templates.find((t) => !hasPlaceholder(t));
  return fillTemplate(id, chosen ?? part.label, values, "label");
}

export function createActionPart(decl: Action | Setting, key: string, run: ActionRun, transport: Transport, cells: Cells, opts: ActionOptions = {}): ActionPartBinding {
  const part = (decl.parts ?? []).find((p) => p.key === key);
  if (!part) throw new Error(`settings kit: ${decl.id}#${key} is not a declared part of ${decl.id}: declare it in its parts`);
  const id = `${decl.id}#${key}` as const;
  const partDecl: ActionPartDecl = {
    id,
    label: partLabel(id, part, opts.values),
    of: decl,
    ...(part.confirm !== undefined ? { confirm: part.confirm } : {}),
    ...(part.icon !== undefined ? { icon: part.icon } : {}),
    ...(part.iconSmall !== undefined ? { iconSmall: part.iconSmall } : {}),
    ...(part.size !== undefined ? { size: part.size } : {}),
    ...(part.look !== undefined ? { look: part.look } : {}),
  };
  const shape: ActionShape = { id, ...(part.confirm !== undefined ? { confirm: part.confirm } : {}) };
  return made(shape, run, transport, cells, opts, (core) => ({ decl: partDecl, ...core }));
}


export interface RowConfirmOptions {
  /** Plain-data values for the declaration's `confirmName` template (item 101). */
  values?: Readonly<Record<string, string>>;
}

/**
 * Makes a declared confirm with no opener (item 142: keyboard.sets' judged key confirm, raised by KeyRecorderRow from
 * the declaration's `confirmBy`). The declaration must ask a question (`confirm` or `confirmBy`); its `confirmOptions`,
 * `confirmGate` and `confirmName` (filled from `opts.values`) are the same a button's inline confirm carries. `ask`
 * raises it with the screen's words (the declaration's confirmBy builder's output, as createAction's `question`), one at
 * a time: a second raise while one is open answers `false` (ask-once). `answer` settles the open ask; the visit's end
 * (`clearActionConfirms`) cancels it.
 */
export function createRowConfirm(decl: Action | Setting, cells: Cells, opts: RowConfirmOptions = {}): RowConfirmBinding {
  if (!decl.confirm?.trim() && !decl.confirmBy) throw new Error(`settings kit: ${decl.id} asks no question: give it confirm or confirmBy to raise its confirm`);
  const shape = decl as { confirmOptions?: readonly ConfirmOption[]; confirmGate?: ConfirmGate };
  const options: readonly ConfirmOptionAsk[] = (shape.confirmOptions ?? []).map((o) => ({ key: o.key, label: o.label, default: o.default === true }));
  const gate = shape.confirmGate;
  const declaredName: string | undefined = decl.confirmName === undefined ? undefined : fillTemplate(decl.id, decl.confirmName, opts.values, "confirm name");
  const asking = cells.cell<ConfirmAsk | null>(null);
  const typed = cells.cell("");
  let settle: ((reply: ConfirmAnswer) => void) | null = null;
  const settleWith = (reply: ConfirmAnswer) => {
    const resolve = settle;
    settle = null;
    asking.set(null);
    typed.set("");
    resolve?.(reply);
  };
  const binding: RowConfirmBinding = {
    decl,
    asking: () => asking.get(),
    typed: () => typed.get(),
    input: (raw: string) => typed.set(raw),
    ask(question: ConfirmQuestion) {
      if (asking.get() !== null) return Promise.resolve(false);
      asking.set({ question, options, ...(gate ? { gate } : {}), ...(declaredName !== undefined ? { name: declaredName } : {}) });
      typed.set("");
      return new Promise<ConfirmAnswer>((resolve) => {
        settle = resolve;
      });
    },
    answer(reply: ConfirmAnswer) {
      if (asking.get() === null) return;
      settleWith(reply);
    },
    cancel() {
      if (asking.get() === null) return;
      settleWith(false);
    },
  };
  actionValues.set(binding, opts.values);
  confirmResets.set(binding, () => {
    if (asking.get() !== null) settleWith(false);
    else typed.set("");
  });
  return binding;
}
