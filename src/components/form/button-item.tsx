/**
 * Settings kit (item 147 trim, item 151's drawer pattern): a page `button` item's row, moved out of the shared page
 * chunk into its own module. A screen whose page draws a `button` item imports BUTTON_ITEM_DRAWER from here and passes
 * it as PageView's `rowDrawers={{ button: BUTTON_ITEM_DRAWER }}`; PageView throws `PageView needs rowDrawers.button for
 * <id>` without it. It draws the kit's ButtonRow over the screen's action binding (moved here so PageView's chunk does
 * not pull ButtonRow when no page it serves draws a button row).
 */
import type { JSX } from "solid-js";
import type { ButtonItemDrawerProps } from "../../../shared/settings-kit";
import { ButtonRow } from "./button-row";

export function ButtonItem(props: ButtonItemDrawerProps): JSX.Element {
  return <ButtonRow action={props.action} hint={props.hint} />;
}

/** The button-item drawer PageView calls for a page `button` item (item 147 trim). */
export const BUTTON_ITEM_DRAWER = (props: ButtonItemDrawerProps): unknown => ButtonItem(props);
