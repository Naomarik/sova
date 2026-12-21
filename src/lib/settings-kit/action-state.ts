/**
 * Kit-internal action state (item 147, split out of actions.ts so the shared page chunk never pulls the
 * createAction/createActionPart makers): the looks, error and confirm reset hooks and item 101 values of a binding,
 * kept beside it in weak maps (a screen's bindings are released with its page), the template filler and the visit-end
 * clears. PageView and the rows import only this module; actions.ts and row-confirm.ts register their bindings here.
 * No DOM, no Solid.
 */
import type { ButtonBinding, PageAction, RowConfirmBinding } from "../../../shared/settings-kit";

/**
 * What a request that got no answer says: Sova's own sentence, as the app's api (src/lib/api.ts `send`) words it.
 * A browser's fetch rejects with a TypeError in its own words ("Failed to fetch", "NetworkError when attempting to
 * fetch resource.", "Load failed"), which never reach a banner.
 */
export const UNREACHABLE = "The Sova server isn't reachable.";

/** A reason as one sentence: closed with a period unless it already ends in one (or "?"). */
export const sentence = (text: string): string => (/[.?!]$/.test(text) ? text : `${text}.`);

/** Item 184 (q14): the sentence every partial save says after its reason — the kit's own, for every form; no form
 * sets its own (the old per-form savePartial opt-in is retired). */
export const PARTIAL_SAVE_SENTENCE = "Your other changes were saved.";

/** Whether a reason already ends by saying the rest was saved (a server's own similar words, or the q14 sentence). */
const saysOthersSaved = (s: string): boolean =>
  /(?:(?:your |the )?other (?:changes|edits|settings) were saved|the rest (?:of this save )?w(?:as|ere) (?:written|saved))$/i.test(
    s.replace(/[.?!]+$/, "").trim(),
  );

/** A partial save's words: the reason (one sentence, its own full stop kept), then the kit's q14 sentence unless the
 * reason already ends saying the rest was saved — never doubled. */
export function partialSaveWords(reason: string): string {
  const s = sentence(reason);
  return saysOthersSaved(s) ? s : `${s} ${PARTIAL_SAVE_SENTENCE}`;
}

/** How a button's row draws it beyond its declaration: its words while it runs, and whether it is left out now. */
export interface ActionLook {
  busy?: string;
  hidden(): boolean;
}

/** The looks of the bindings createAction/createActionPart made: ButtonRow reads them here, never from the binding. */
const looks = new WeakMap<ButtonBinding, ActionLook>();
const plainLook: ActionLook = { hidden: () => false };

/** A button's look, as its options gave it; a binding made elsewhere (a test's) has the plain one. */
export const actionLook = (binding: ButtonBinding): ActionLook => looks.get(binding) ?? plainLook;

/** Sets a binding's look (createAction/createActionPart; row-confirm registrations use the plain one). */
export function setActionLook(binding: ButtonBinding, look: ActionLook): void {
  looks.set(binding, look);
}

/** How each action clears its last error (item 92), keyed by its binding. */
const errorClearers = new WeakMap<object, () => void>();
/** `clearActionErrors(actions)` clears only the actions the page was given, never another page's; running state stays. */
export function clearActionErrors(actions: readonly PageAction[] = []): void {
  for (const a of actions) errorClearers.get(a)?.();
}
export function setActionErrorClearer(binding: object, clear: () => void): void {
  errorClearers.set(binding, clear);
}

/** How each action closes an open confirm and clears its typed-word gate text (items 65, 110, 92), keyed by binding. */
const confirmResets = new WeakMap<object, () => void>();
/** `clearActionConfirms(actions)` runs at the visit's end for the page's own actions. */
export function clearActionConfirms(actions: readonly PageAction[] = []): void {
  for (const a of actions) confirmResets.get(a)?.();
}
export function setActionConfirmReset(binding: object, clear: () => void): void {
  confirmResets.set(binding, clear);
}

/**
 * Fill a declared confirm's (or its name's, or a template's) `{…}` placeholders from plain data (item 101). A
 * placeholder with no value throws naming the declaration and the placeholder; values with no placeholder are ignored.
 */
export function fillTemplate(id: string, words: string, values: Readonly<Record<string, string>> | undefined, what = "confirm"): string {
  let missing: string | undefined;
  const filled = words.replace(/\{([^{}]+)\}/g, (whole, key: string) => {
    const value = values?.[key];
    if (typeof value !== "string") {
      missing ??= key;
      return whole;
    }
    return value;
  });
  if (missing !== undefined) throw new Error(`settings kit: ${id}'s ${what} needs a value for {${missing}}: pass values`);
  return filled;
}

/** The plain-data values each binding was made with (item 101), for a placement's own confirm group name (item 131). */
const actionValues = new WeakMap<object, Readonly<Record<string, string>> | undefined>();
export function setActionValues(binding: ButtonBinding | RowConfirmBinding, values: Readonly<Record<string, string>> | undefined): void {
  actionValues.set(binding, values);
}

/**
 * Fills a placement's confirm group name template (`confirmCopy.name`, item 131; RowConfirmCopy.name too) from the
 * action's item 101 values. A template without placeholders is returned as it is, so a screen may build the words itself.
 */
export function fillConfirmName(binding: ButtonBinding | RowConfirmBinding, template: string): string {
  return /\{[^{}]+\}/.test(template) ? fillTemplate(binding.decl.id, template, actionValues.get(binding), "confirm name") : template;
}
