import { createSignal } from "solid-js";
import { getWebSettings } from "./api";

/**
 * Settings → Experimental's Antigravity (Google) switch as this browser last read it: null until read (asked once,
 * on first use), then true or false. A save in Settings sets it at once (experimental-draft.ts). Only this
 * computer's: a chat on another host is never told its switch is off from here.
 */
const [enabled, setEnabled] = createSignal<boolean | null>(null);
let asked = false;

export function antigravityEnabled(): boolean | null {
  if (!asked) {
    asked = true;
    void getWebSettings().then(
      (s) => setEnabled(s.experimental?.antigravity === true),
      () => {
        asked = false; // unreadable now: ask again on the next use, and say nothing meanwhile
      },
    );
  }
  return enabled();
}

/** The switch as just saved (or read) in Settings. */
export const noteAntigravitySwitch = (on: boolean): void => {
  asked = true;
  setEnabled(on);
};
