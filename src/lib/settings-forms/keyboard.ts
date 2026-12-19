/**
 * Settings → Keyboard's one immediate form (shared/settings-kit/field.ts `FormSpec`): everything saves at once, so
 * there is no footer form and no staged draft. The settings:
 * - `keyboard.sets` (This host, `keyboard-sets` store): the whole sets document, replaced at the revision last read
 *   through PUT /api/settings/keybindings. The read goes to the owner's read point through the route
 *   (server/keybindings.ts keyboardSetsInForce answers GET), and every answer is taken through the client source
 *   (src/lib/keyboard-sets.ts applyKeyboardSetsAnswer): the sets shown, the pick fallback, read-only, the damaged
 *   notice, the keys put in force and remembered. A stale or newer 409 applies the server's answer with today's
 *   notice (a stale save shows the reloaded keys; a newer file reads as Sova's defaults and changes are off); a
 *   refused or failed write restores the confirmed keys and answers the form's failure, which the editor says under
 *   `keyboard.sets#failed` as "Couldn't save that." <reason> "Nothing changed.".
 * - `keyboard.set` (This browser): which set is in force here. Its write stores the pick in this browser alone
 *   (never sent to the server, as today), so a pick change sends no request at all.
 *
 * The pre-write fresh read: this store saves the whole document with the revision it was read at, so the kit's fresh
 * read before a save is answered from the last confirmed answer without a request (`makeKeyboardForm` tells the read
 * whether the form is saving), and a save is one PUT, as today. A load or a reload reads the route once.
 * A failed read throws the screen's own words, never the server's text: the reason is "The Sova server isn't
 * reachable." or "Sova couldn't read the keyboard sets file right now.".
 */
import { defaultKeyboardSets, type KeyboardSet, type KeyboardSetPick, type KeyboardSets, type KeyboardSetsAnswer, type KeyboardSetsRefusal } from "../../../shared/keyboard-sets";
import type { FormBinding, FormRead, FormSpec, ScreenForm, SettingIdsOf, Transport, Values, WriteAnswer } from "../../../shared/settings-kit";
import { KEYBOARD } from "../../../shared/settings/keyboard";
import { currentPick, applyKeyboardSetsAnswer, confirmedSets, keysReadOnly, noteSetsSaveStarted, restoreConfirmed, setKeyboardNotice, writePickChoice, STALE_LINE, NEWER_LINE } from "../keyboard-sets";
import { announce } from "../ui-state";
import type { Cells } from "../settings-kit/cells";
import { knowDeclarations } from "../settings-kit/declarations";
import { same, createForm } from "../settings-kit/form";
import { optionsFromField, optionsFromProblem } from "../settings-kit/options-from";
import { UNREACHABLE } from "../settings-kit/http";

// This screen's declarations, from its own file (never shared/settings/index: a screen's chunk carries only its own).
knowDeclarations(KEYBOARD);

type Ids = SettingIdsOf<"keyboard">;

const PATH = "/api/settings/keybindings";

/** What the client source holds now: this browser's pick, and the sets last confirmed (the defaults before any read). */
function valuesNow(): Values<Ids> {
  return {
    "keyboard.set": currentPick(),
    "keyboard.sets": confirmedSets()?.document.sets ?? defaultKeyboardSets().sets,
  };
}

const samePick = (a: unknown, b: unknown): boolean => (a === null || a === undefined ? b === null || b === undefined : JSON.stringify(a) === JSON.stringify(b));

/** A read answer from the route: the owner's read point over GET; a failure says only the screen's own words. */
async function fetchAnswer(t: Transport): Promise<KeyboardSetsAnswer> {
  let res: Response;
  try {
    res = await t(PATH);
  } catch {
    throw new Error(UNREACHABLE);
  }
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  if (res.ok && body && typeof body === "object") return body as KeyboardSetsAnswer;
  throw new Error("Sova couldn't read the keyboard sets file right now.");
}

type PutAnswer = { ok: true; answer: KeyboardSetsAnswer } | { ok: false; refusal: KeyboardSetsRefusal } | { ok: false; outcome: "refused" | "failed"; message: string };

/** Replace the sets document at `revision`; a 409 carries the saved (stale) or default (newer) document. */
async function putSets(t: Transport, revision: number, sets: KeyboardSets["sets"]): Promise<PutAnswer> {
  let res: Response;
  try {
    res = await t(PATH, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ revision, document: { sets } }) });
  } catch {
    return { ok: false, outcome: "failed", message: UNREACHABLE };
  }
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  if (res.ok && body && typeof body === "object") return { ok: true, answer: body as KeyboardSetsAnswer };
  if (res.status === 409) {
    const r = body as Partial<KeyboardSetsRefusal> | null;
    if (r && (r.code === "stale" || r.code === "newer") && r.document) return { ok: false, refusal: r as KeyboardSetsRefusal };
  }
  const said = body && typeof body === "object" && typeof (body as { error?: unknown }).error === "string" ? (body as { error: string }).error : "";
  const message = said.trim() ? said : `${res.status} ${res.statusText}`.trim();
  return { ok: false, outcome: res.status >= 400 && res.status < 500 ? "refused" : "failed", message };
}

/**
 * The form's read. `state` tells a load (read the route once, then take the answer) from the kit's fresh read before
 * a save (answer the last confirmed values: the store is saved whole with its revision) and a reload (`loaded`: the
 * module's latest answer, already read).
 */
async function readKeyboardForm(t: Transport, state: () => { saving: boolean; loaded: boolean }): Promise<FormRead<Ids>> {
  const s = state();
  if (s.saving) return { values: valuesNow() };
  if (s.loaded) return { values: valuesNow() };
  applyKeyboardSetsAnswer(await fetchAnswer(t));
  return { values: valuesNow() };
}

/**
 * The form's write. A pick change writes this browser's pick only (no request). A sets change sends one PUT at the
 * revision last confirmed: a 200 takes the answer; a 409 stale or newer takes the server's document and says so in
 * today's notice (the save is not an error: the page shows the keys now in force); any other refusal or failure
 * restores the confirmed keys and answers the form's failure.
 */
async function writeKeyboardForm(t: Transport, next: Values<Ids>, fresh: FormRead<Ids>): Promise<WriteAnswer<Ids>> {
  const was = fresh.values;
  const nextPick = next["keyboard.set"];
  const nextSets = next["keyboard.sets"];
  const pickChanged = !samePick(nextPick, was["keyboard.set"]);
  const setsChanged = !same(nextSets, was["keyboard.sets"]);
  if (!pickChanged && !setsChanged) return { ok: true, read: { values: valuesNow() } };
  const base = confirmedSets();
  if (setsChanged && !base) return { ok: false, outcome: "refused", message: "Your keyboard sets are still loading. Try again in a moment.", partial: false };
  // Kit 142: the pick must be a set in the document (optionsFrom keyboard.sets); anything else is the field's own sentence.
  if (nextPick !== null && !nextSets.some((x) => !!x && typeof x === "object" && (x as KeyboardSet).id === (nextPick as KeyboardSetPick).id && (x as KeyboardSet).name === (nextPick as KeyboardSetPick).name)) {
    return { ok: false, outcome: "refused", message: optionsFromProblem(KEYBOARD["keyboard.set"]), setting: "keyboard.set", partial: false };
  }
  if (pickChanged) writePickChoice(nextPick);
  if (!setsChanged) return { ok: true, read: { values: valuesNow() } };
  const finish = noteSetsSaveStarted();
  let res: PutAnswer;
  try {
    res = await putSets(t, base!.revision, nextSets);
  } finally {
    finish();
  }
  if (res.ok) {
    applyKeyboardSetsAnswer(res.answer);
    return { ok: true, read: { values: valuesNow() } };
  }
  if ("refusal" in res) {
    const refusal = res.refusal;
    if (refusal.code === "stale") {
      applyKeyboardSetsAnswer({ state: "ok", revision: refusal.revision, document: refusal.document });
      setKeyboardNotice(STALE_LINE);
      announce(STALE_LINE);
    } else {
      applyKeyboardSetsAnswer({ state: "newer", revision: refusal.revision, document: refusal.document });
      announce(NEWER_LINE);
    }
    return { ok: true, read: { values: valuesNow() } };
  }
  restoreConfirmed();
  return { ok: false, outcome: res.outcome, message: res.message, partial: false };
}

/** Keyboard's one immediate form, typed by its settings. The static spec (for the page and forms rules) always reads. */
export const KEYBOARD_FORM: FormSpec<Ids> & { readonly screen: "keyboard" } = {
  screen: "keyboard",
  label: "Keyboard",
  save: "immediate",
  settings: ["keyboard.set", "keyboard.sets"],
  // Kit 147: keyboard.set's optionsFrom field model (its options come from keyboard.sets' live value).
  optionsFrom: optionsFromField,
  // KEY-008: an edit made while a failed write is in flight is dropped with it (Kit item 112), as today.
  dropLaterEditsOnFailure: true,
  read: (t) => readKeyboardForm(t, () => ({ saving: false, loaded: false })),
  write: writeKeyboardForm,
};

/** Settings → Keyboard's forms (shared/settings-kit/field.ts `ScreenForm`). */
export const FORMS: readonly ScreenForm<"keyboard">[] = [KEYBOARD_FORM];

/**
 * The page's form: its read knows whether the kit is making its fresh read before a save (the last confirmed answer,
 * no request) and whether the form was already read (a reload follows the module's latest answer). The component
 * makes its form with Solid's cells and the page transport; a test or the proof with plain cells and its own.
 */
export function makeKeyboardForm(t: Transport, cells: Cells): FormBinding<Ids> {
  let self: FormBinding<Ids> | null = null;
  const spec: FormSpec<Ids> = {
    ...KEYBOARD_FORM,
    read: (tr) => readKeyboardForm(tr, () => ({ saving: self?.saving() ?? false, loaded: self?.loaded() ?? false })),
  };
  self = createForm(spec, t, cells, { locked: () => (keysReadOnly() ? NEWER_LINE : null) });
  return self;
}

/** Options the screen's form is made with, as the render check (R1) makes them: a newer Sova's file locks every change. */
export const KEYBOARD_OPTIONS = () => ({ locked: () => (keysReadOnly() ? NEWER_LINE : null) });
