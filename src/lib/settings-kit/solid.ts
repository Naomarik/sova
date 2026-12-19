/**
 * The page's side of the Settings kit: Solid's signals as the form's cells, so a row redraws as its form changes,
 * and the page's transport. The form's code (src/lib/settings-kit/form.ts) is the proof's; only these differ.
 */
import { createSignal, untrack } from "solid-js";
import type { Transport } from "../../../shared/settings-kit";
import { withJsonType } from "../api";
import type { Cells } from "./cells";

export const solidCells: Cells = {
  cell<T>(initial: T) {
    const [get, set] = createSignal<T>(initial);
    return { get, set: (v: T) => void set(() => v) };
  },
  untracked: untrack,
};

/** The page's own requests: same origin, a JSON body labelled as JSON. */
export const pageTransport: Transport = (path, init) => fetch(path, withJsonType(init));
