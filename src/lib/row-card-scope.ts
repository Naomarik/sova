// Which session rows give way to the details card (components/RowHoverCard.tsx): the sidebar list's, under
// RowCardScope. While the card is on there, their small tooltips no longer pop up, since the card says the same;
// every other list that draws a SessionRow (a project's Sessions tab, the Agents board) keeps its titles.

import { createContext, useContext } from "solid-js";
import { rowCardOn } from "./row-hover-card";

/** True inside the sidebar's list. */
export const RowCardScope = createContext(false);

/** A row part's `title`, or none while the card says it instead (the switch on, a device that hovers, a sidebar row). */
export function useRowTip(): <T extends string | undefined>(text: T) => T | undefined {
  const inList = useContext(RowCardScope);
  return (text) => (inList && rowCardOn() ? undefined : text);
}
