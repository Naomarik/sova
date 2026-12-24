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
import { inTitledSection, SwitchRow } from "./rows";

export function GroupView(props: GroupDrawerProps): JSX.Element {
  const view = props.view;
  const screen = view.page.screen;
  const repeatsSection = inTitledSection();
  const switchId = typeof props.group === "object" && props.group !== null ? props.group.switch : undefined;
  if (props.fold) {
    if (props.end) throw new Error(`settings kit: ${screen}'s group ${props.path} folds: a folded group takes no reset`);
    if (switchId !== undefined) throw new Error(`settings kit: ${screen}'s group ${switchId} folds: only a plain group folds`);
    // Item 173: getters keep the group drawer's reactive props (the where words) when they reach foldView.
    return foldView({
      get view() {
        return view;
      },
      get id() {
        return props.path;
      },
      get sectionId() {
        return props.sectionId;
      },
      get kind() {
        return "group" as const;
      },
      get fold() {
        return props.fold!;
      },
      get group() {
        return { legend: props.group as string, hint: props.hint, items: props.items ?? [] };
      },
      get where() {
        return props.where;
      },
      get renderItems() {
        return props.renderItems;
      },
      get prefix() {
        return props.path;
      },
    });
  }
  return (
    <fieldset class={`field row-group${switchId ? " row-group-switch" : ""}`}>
      <Show
        when={switchId}
        fallback={
          <legend class={`form-legend${repeatsSection(props.group) ? " visually-hidden" : ""}`}>
            {props.group as string} <Show when={props.where}>{(w) => <span class="settings-scope">{w()}</span>}</Show>
          </legend>
        }
      >
        {(id) => (
          <legend class="form-legend">
            <SwitchRow
              field={fieldOf(view.forms, id() as never) as unknown as FieldBinding<never>}
              copy={props.copy as RowCopy<never>}
              tag={<Show when={props.where}>{(w) => <span class="settings-scope">{w()}</span>}</Show>}
            />
          </legend>
        )}
      </Show>
      {/* Beside the legend, not in it: the button is no part of the group's name. */}
      <Show when={props.end}>{(end) => <span class="form-group-end">{end()() as JSX.Element}</span>}</Show>
      <Show when={props.hint}>{(h) => <p class="field-hint">{h()}</p>}</Show>
      <div class="form-stack">{props.renderItems(props.items ?? [], props.path) as unknown as JSX.Element}</div>
    </fieldset>
  );
}

/** The group drawer PageView calls for a page `group` item (item 68 trim). */
export const GROUP_DRAWER = (props: GroupDrawerProps): unknown => GroupView(props);
