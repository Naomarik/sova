/**
 * Settings kit (item 68 trim): a page `group` item's drawing — its legend (or a switch's own row heading it), where
 * tag, hint, optional fold and its items — moved out of the shared page chunk into its own module. A screen whose
 * page draws a `group` item imports GROUP_DRAWER from here and passes it as PageView's `rowDrawers={{ group:
 * GROUP_DRAWER }}`; PageView throws `PageView needs rowDrawers.group for <path>` without it. A folded group is the
 * fold drawer's (FOLD_DRAWER, item 68); only a plain group folds.
 */
import { createEffect, Show, type JSX } from "solid-js";
import type { FieldBinding, GroupDrawerProps, RowCopy } from "../../../shared/settings-kit";
import { foldView } from "./fold-view";
import { fieldOf } from "./page";
import { SwitchRow } from "./rows";

export function GroupView(props: GroupDrawerProps): JSX.Element {
  const view = props.view;
  const screen = view.page.screen;
  const switchId = typeof props.group === "object" && props.group !== null ? props.group.switch : undefined;
  if (props.fold) {
    if (switchId !== undefined) throw new Error(`settings kit: ${screen}'s group ${switchId} folds: only a plain group folds`);
    return foldView({
      view,
      id: props.path,
      sectionId: props.sectionId,
      kind: "group",
      fold: props.fold,
      group: { legend: props.group as string, hint: props.hint, items: props.items ?? [] },
      where: props.where,
      renderItems: props.renderItems,
      prefix: props.path,
    });
  }
  return (
    <fieldset class="field row-group">
      <Show
        when={switchId}
        fallback={
          <legend class="legend">
            {props.group as string} <Show when={props.where}>{(w) => <span class="scope">{w()}</span>}</Show>
          </legend>
        }
      >
        {(id) => (
          <legend class="legend">
            <SwitchRow field={fieldOf(view.forms, id() as never) as unknown as FieldBinding<never>} copy={props.copy as RowCopy<never>} />
            <Show when={props.where}>{(w) => <span class="scope">{w()}</span>}</Show>
          </legend>
        )}
      </Show>
      <Show when={props.hint}>{(h) => <p class="field-hint">{h()}</p>}</Show>
      <div class="rows">{props.renderItems(props.items ?? [], props.path) as unknown as JSX.Element}</div>
    </fieldset>
  );
}

/** The group drawer PageView calls for a page `group` item (item 68 trim). */
export const GROUP_DRAWER = (props: GroupDrawerProps): unknown => GroupView(props);
