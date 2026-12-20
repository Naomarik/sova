/**
 * Settings kit (item 68): FOLD_DRAWER, the fold drawer PageView calls for a folded section or group. It adds the
 * screen's section-ask watch (Frame's settingsSectionAsk: a link or find pick naming the section opens its fold) to
 * the shared fold drawing in fold-view.tsx; group.tsx imports fold-view.tsx directly, so a screen with only groups
 * never loads settings-nav.
 */
import { type JSX } from "solid-js";
import type { FoldDrawerProps } from "../../../shared/settings-kit";
import { settingsSectionAsk } from "../../lib/settings-nav";
import { foldView } from "./fold-view";

export function FOLD_DRAWER(props: FoldDrawerProps): unknown {
  return foldView({ ...props, ask: () => settingsSectionAsk() }) as unknown as JSX.Element;
}
