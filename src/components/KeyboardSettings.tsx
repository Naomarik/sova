import { createEffect, on, onCleanup, onMount } from "solid-js";
import { PAGE } from "../lib/settings-pages/keyboard";
import { KEYBOARD_OPTIONS, makeKeyboardForm } from "../lib/settings-forms/keyboard";
import { KEYBOARD_EDITORS, KEYBOARD_VIEWS, keyboardScreen } from "../lib/keyboard-screen";
import { activeSetId, keyChangeRequest, keyboardSets, keysReadOnly, undoableReset } from "../lib/keyboard-sets";
import { pageTransport, solidCells } from "../lib/settings-kit/solid";
import { PageView } from "./form/page";
import "./KeyboardSettings.css";

/** The words Keyboard's form banners say: the read-failed title and today's sentences (KEY-010, KEY-008). */
const _form = makeKeyboardForm(pageTransport, solidCells);
const LIVE = keyboardScreen([_form], pageTransport, solidCells);
const ALL_ACTIONS = { ...LIVE.actions, ...LIVE.confirms };

/** The words Keyboard's form banners say. */
export const KEYBOARD_WORDS = LIVE.words;
/** Keyboard's own parts that save nothing, by the page's view names. */
export { KEYBOARD_OPTIONS, KEYBOARD_VIEWS, KEYBOARD_EDITORS };

/**
 * Settings → Keyboard (§app.settings-dialog/keyboard): the keyboard sets and every key Sova's table lets the person
 * change, drawn by the Settings kit from its page (src/lib/settings-pages/keyboard.ts) over its one immediate form
 * (src/lib/settings-forms/keyboard.ts). Everything saves at once; there is no footer form. The sets are read when the
 * tab opens (the panel is mounted only while its tab is): a failed read keeps the keys in force and offers Try Again.
 * The screen's own parts (the pick, the notices, the set actions, the key rows and Reset all keys) and every handler
 * are its one factory, src/lib/keyboard-screen.tsx; this component mounts the form, follows the module's sets and
 * pick when another window or tab changes them, takes the palette's "Change key…" request, and clears the per-item
 * state when the screen is left or Settings closes.
 */
export function KeyboardSettingsSection() {
  const sync = () => {
    LIVE.syncSet();
    if (_form.loaded() && !_form.dirty() && !_form.saving()) void _form.load();
  };
  onMount(() => {
    LIVE.reset();
    void _form.load().then(() => {
      if (keyChangeRequest()) LIVE.pursueKeyChange();
    });
  });
  // Another window or device saved (or a tab picked another set, or the file became a newer Sova's): follow it.
  createEffect(on(keyboardSets, sync, { defer: true }));
  createEffect(on(activeSetId, sync, { defer: true }));
  createEffect(on(keysReadOnly, sync, { defer: true }));
  // "Change key…" from the palette: the requested action starts listening (also when this tab is already open).
  createEffect(() => {
    if (keyChangeRequest() && _form.loaded()) LIVE.pursueKeyChange();
  });
  // Reset All Keys' kit confirm focus moves (KEY-040): opening focuses the confirm (with today's id/tabindex and
  // described-by question, set on the kit's group), Cancel returns focus to its opener, and a landed reset focuses
  // Undo.
  let wasAskingReset = false;
  createEffect(() => {
    const a = LIVE.actions["keyboard.reset-all"]!;
    const asking = a.asking() !== null;
    if (asking && !wasAskingReset && typeof document !== "undefined") {
      queueMicrotask(() => {
        const group = document.querySelector('[data-item="keyboard.reset-all#confirm"]') as HTMLElement | null;
        if (!group) return;
        group.id = "kb-reset-all";
        group.setAttribute("tabindex", "-1");
        const q = group.querySelector("p");
        if (q && !q.id) {
          q.id = "kb-reset-all-why";
          group.setAttribute("aria-describedby", q.id);
        }
        group.focus?.();
      });
    }
    if (wasAskingReset && !asking && !a.running() && typeof document !== "undefined") {
      queueMicrotask(() => (document.querySelector('[data-item="keyboard.reset-all"] button') as HTMLElement | null)?.focus?.());
    }
    wasAskingReset = asking;
  });
  createEffect(() => {
    const before = undoableReset();
    if (before && before.id === activeSetId() && typeof document !== "undefined") {
      queueMicrotask(() => (document.querySelector('[data-item="keyboard.reset-all#undo"] button') as HTMLElement | null)?.focus?.());
    }
  });
  onCleanup(() => {
    LIVE.reset();
    _form.reset();
  });
  return <PageView page={PAGE} forms={[_form]} words={KEYBOARD_WORDS} views={KEYBOARD_VIEWS} editors={KEYBOARD_EDITORS} actions={ALL_ACTIONS} />;
}
