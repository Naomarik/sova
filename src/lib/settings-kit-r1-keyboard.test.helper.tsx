/**
 * Settings → Keyboard's named states for rule R1's render check (src/lib/settings-kit-r1-keyboard.test.ts). Test-only:
 * the app imports nothing from here. It re-exports the screen's live words, views, editors and form options
 * (src/components/KeyboardSettings.tsx) and adds the states that draw what the kit's own states do not: the pick with
 * another set, a row with no key, a text-box note and Reset, moved defaults with Show Them, Show All Keys and the row
 * notes, the stale, damaged and fallback notices, a newer Sova's file, naming (new and rename), the delete confirm,
 * recording and a held first key, a refused key, a browser warning, a Mac reset warning, taken keys (swap and use it
 * here), standing clashes with Take It From, Reset All Keys' confirm, Undo, and the empty search.
 * Time (R6): compiled with the component by R1's SSR cache; each state renders the page once (about 0.1-0.3 s a state).
 */
import { KEY_DEFAULTS, type DefaultChord } from "../../shared/key-defaults";
import { defaultKeyboardSets, type KeyboardSet } from "../../shared/keyboard-sets";
import type { FormBinding } from "../../shared/settings-kit";
import { KEYBOARD_EDITORS, KEYBOARD_OPTIONS, KEYBOARD_VIEWS, KEYBOARD_WORDS } from "../components/KeyboardSettings";
import { activeSet, applyKeyboardSetsAnswer, forgetPick, setKeyboardNotice, STALE_LINE, offerResetUndo } from "./keyboard-sets";
import { dismissMoved, forgetDismissed } from "./keyboard-edits";
import { keyboardScreen, type KeyboardState } from "./keyboard-screen";
export { keyboardScreen };
export type { KeyboardState };
import { plainCells } from "./settings-kit/cells";
import { pageTransport } from "./settings-kit/solid";
import type { R1State } from "./settings-kit/r1.test.helper";
import { keyPlatform } from "./type-anywhere";

export { KEYBOARD_EDITORS, KEYBOARD_OPTIONS, KEYBOARD_VIEWS, KEYBOARD_WORDS };

let revision = 0;

/** Back to one default set, no notice, no pick, nothing dismissed, read-write, this system (not a Mac). */
function fresh(): void {
  keyPlatform.mac = false;
  setKeyboardNotice(null);
  applyKeyboardSetsAnswer({ state: "ok", revision: ++revision, document: defaultKeyboardSets() });
  forgetPick();
  forgetDismissed("default");
  forgetDismissed("laptop");
}

const setDefault = (over: Partial<KeyboardSet> = {}): KeyboardSet => ({ id: "default", name: "Default", defaults: {}, overrides: {}, ...over });
const laptop = (over: Partial<KeyboardSet> = {}): KeyboardSet => ({ id: "laptop", name: "Laptop", defaults: {}, overrides: { "session.new": "Alt+Y" }, ...over });
/** A set with Sova's defaults frozen in, one of them moved (New session is now Alt+N; this set holds Alt+J). */
const movedSet = (): KeyboardSet => ({ id: "default", name: "Default", defaults: { ...KEY_DEFAULTS, "session.new": "Alt+J" }, overrides: {} });

/** Put values into the R1 form: its write echoes them back (as its immediate save would settle on them). */
async function setForm(forms: readonly FormBinding<any>[], values: Record<string, unknown>): Promise<void> {
  const form = forms[0]!;
  (form.spec as unknown as { write: unknown }).write = async (_t: unknown, next: unknown) => ({ ok: true, read: { values: next } });
  for (const [id, v] of Object.entries(values)) (form.field(id as never) as unknown as { pick(v: unknown): void }).pick(v);
  await form.save();
}

/** The set in force of the values `setForm` just put into the form. */
const currentSet = (sets: KeyboardSet[], picked: string | null = null): KeyboardSet => activeSet({ sets }, picked);

function state(
  shows: readonly string[],
  enter: (forms: readonly FormBinding<any>[], sc: KeyboardState) => void | Promise<void> = () => {},
): R1State {
  return {
    shows,
    async enter({ forms }: { forms: readonly FormBinding<any>[] }) {
      fresh();
      const sc = keyboardScreen(forms as FormBinding<any>[], pageTransport, plainCells);
      await enter(forms, sc);
      return { actions: { ...sc.actions, ...sc.confirms } };
    },
  };
}

export const KEYBOARD_STATES: Readonly<Record<string, R1State>> = {
  "laptop set picked": state(["keyboard.set"], async (forms) => {
    await setForm(forms, { "keyboard.set": { id: "laptop", name: "Laptop" }, "keyboard.sets": [setDefault(), laptop()] });
  }),

  "no key row": state(["keyboard.sets#entry"], async (forms) => {
    await setForm(forms, { "keyboard.sets": [setDefault({ overrides: { "session.new": null } })] });
  }),

  "text box note and Reset": state(["keyboard.sets#text-box-note", "keyboard.sets#reset"], async (forms) => {
    await setForm(forms, { "keyboard.sets": [setDefault({ overrides: { "session.new": "Mod+ArrowLeft" } })] });
  }),

  "moved defaults": state(["keyboard.dismiss-moved#notice", "keyboard.sets#show-moved", "keyboard.dismiss-moved", "keyboard.dismiss-moved#row-notes", "keyboard.sets#reset"], async (forms) => {
    await setForm(forms, { "keyboard.sets": [movedSet()] });
  }),

  "show them": state(["keyboard.sets#show-all"], async (forms, sc) => {
    await setForm(forms, { "keyboard.sets": [movedSet()] });
    sc.showThem();
  }),

  "moved dismissed": state(["keyboard.dismiss-moved#row-notes", "keyboard.sets#reset"], async (forms) => {
    await setForm(forms, { "keyboard.sets": [movedSet()] });
    dismissMoved(currentSet([movedSet()]));
  }),

  "show all after the notice is gone": state(["keyboard.sets#show-all"], async (forms, sc) => {
    await setForm(forms, { "keyboard.sets": [movedSet()] });
    dismissMoved(currentSet([movedSet()]));
    sc.showThem();
  }),

  "stale notice": state(["keyboard.sets#stale", "keyboard.sets#dismiss-notice"], () => {
    setKeyboardNotice(STALE_LINE);
  }),

  "damaged notice": state(["keyboard.sets#damaged", "keyboard.sets#dismiss-notice"], () => {
    applyKeyboardSetsAnswer({ state: "damaged", revision: ++revision, document: defaultKeyboardSets() });
  }),

  "fallback notice": state(["keyboard.sets#dismiss-notice"], () => {
    setKeyboardNotice("Laptop was deleted in another window or on another device. Default is in force in this browser now.");
  }),

  "newer Sova's file": state(["keyboard.sets#newer"], () => {
    applyKeyboardSetsAnswer({ state: "newer", revision: 0, document: defaultKeyboardSets() });
  }),

  "naming a new set": state(["keyboard.new-set#input", "keyboard.new-set", "keyboard.new-set#cancel"], async (_forms, sc) => {
    sc.startNew();
  }),

  "renaming the set": state(["keyboard.new-set#input", "keyboard.new-set", "keyboard.new-set#cancel"], async (_forms, sc) => {
    sc.startRename();
  }),

  "delete confirm": state(["keyboard.delete-set#confirm", "keyboard.delete-set"], async (forms, sc) => {
    await setForm(forms, { "keyboard.set": { id: "laptop", name: "Laptop" }, "keyboard.sets": [setDefault(), laptop()] });
    sc.openDelete();
  }),

  "key row being edited": state(["keyboard.sets#no-key", "keyboard.sets#entry"], async (_forms, sc) => {
    sc.setRecording("session.new");
  }),

  "refused key": state(["keyboard.sets#refused"], async (_forms, sc) => {
    sc.judgeKey("session.new", "Mod+A");
  }),

  "browser warning": state(["keyboard.sets#confirm"], async (_forms, sc) => {
    sc.judgeKey("session.new", "Alt+D");
  }),

  "taken key, swap": state(["keyboard.sets#confirm", "keyboard.sets#swap"], async (forms, sc) => {
    await setForm(forms, { "keyboard.sets": [setDefault({ overrides: { "session.new": "Alt+Y" } })] });
    sc.judgeKey("session.new", "Alt+O");
  }),

  "taken key, use it here": state(["keyboard.sets#confirm", "keyboard.sets#swap"], async (forms, sc) => {
    await setForm(forms, { "keyboard.sets": [setDefault({ overrides: { "session.new": null } })] });
    sc.judgeKey("session.new", "Alt+O");
  }),

  "reset anyway": state(["keyboard.sets#confirm"], async (_forms, sc) => {
    sc.raiseJudged("session.new", { kind: "ok", chord: null, warn: "Alt+D moves to the address bar in browsers on Windows and Linux." } as never, true);
  }),

  "standing clash, take from one": state(["keyboard.sets#clashes", "keyboard.sets#take"], async (forms) => {
    await setForm(forms, { "keyboard.sets": [setDefault({ overrides: { "session.new": "Alt+J", "session.archive": "Alt+J" } })] });
  }),

  "standing clash, take from both": state(["keyboard.sets#clashes", "keyboard.sets#take"], async (forms) => {
    await setForm(forms, { "keyboard.sets": [setDefault({ overrides: { "session.new": "Alt+J", "session.archive": "Alt+J", "chat.focus": "Alt+J" } })] });
  }),

  "reset all confirm": state(["keyboard.reset-all#confirm"], async (forms, sc) => {
    await setForm(forms, { "keyboard.sets": [setDefault({ overrides: { "session.new": "Alt+Y" } })] });
    sc.openResetAll();
  }),

  "undo offered": state(["keyboard.reset-all#undo", "keyboard.reset-all"], async (forms) => {
    await setForm(forms, { "keyboard.sets": [setDefault({ overrides: { "session.new": "Alt+Y" } })] });
    offerResetUndo(currentSet([setDefault({ overrides: { "session.new": "Alt+Y" } })]));
  }),

  "empty search": state(["frame:keyboard#empty"], async (_forms, sc) => {
    sc.setQuery("zzzz");
  }),

  // Last, so the module state left behind for R1's later renders is the plain read one.
  reset: state([], () => {}),
};

void (undefined as unknown as DefaultChord);
