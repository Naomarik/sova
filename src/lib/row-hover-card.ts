// Settings → General's "Session details on hover": whether resting the pointer on a session row, or Tabbing to
// it, opens the row's details card beside the list (components/RowHoverCard.tsx). This browser's, like Summary
// line beside it: kept in localStorage, never on the server, applied the moment it is flipped. Off by default.

import { createSignal } from "solid-js";
import { readKey, writeKey } from "./storage-keys";

export const ROW_HOVER_CARD_KEY = "sova:row-hover-card";

/** On only when this browser stored exactly "true": missing, junk or unreadable is the default, off. */
export const parseRowHoverCard = (stored: string | null): boolean => stored === "true";

/** This browser's stored switch, read afresh from storage (never the signal): the form's read and a page's first load. */
export function readRowHoverCard(): boolean {
  try {
    return parseRowHoverCard(readKey(localStorage, ROW_HOVER_CARD_KEY));
  } catch {
    // No localStorage (a test, a locked-down browser): the default, never a broken boot.
    return false;
  }
}

const [rowHoverCard, setOn] = createSignal(readRowHoverCard());
/** Read by the sidebar (the card and the rows' tooltips); written only from Settings → General. */
export { rowHoverCard };

export function setRowHoverCard(on: boolean): void {
  setOn(on);
  try {
    writeKey(localStorage, ROW_HOVER_CARD_KEY, String(on));
  } catch {
    // Persistence is a convenience; the choice still holds for this page.
  }
}

/** The device has a mouse (or a trackpad): hover exists. A touch-only browser never gets the card. */
const FINE_HOVER = "(hover: hover) and (pointer: fine)";

const fineHover = (): boolean => {
  try {
    return typeof matchMedia === "function" && matchMedia(FINE_HOVER).matches;
  } catch {
    return false;
  }
};

const [hoverDevice, setHoverDevice] = createSignal(fineHover());
/** Whether the device can hover, as the media query last said (a test says it itself). */
export const noteHoverDevice = (on: boolean): void => void setHoverDevice(on);
if (typeof matchMedia === "function") {
  try {
    matchMedia(FINE_HOVER).addEventListener("change", () => noteHoverDevice(fineHover()));
  } catch {
    // An old browser without MediaQueryList events: the first reading stands.
  }
}

/** Whether the card stands in for the row's small tooltips: the switch is on and the device can hover. With it
    off, or on a touch-only device (where a long press reads a title), every title stays. */
export const rowCardOn = (): boolean => rowHoverCard() && hoverDevice();
