/**
 * Settings kit (item 68 trim, item 151's drawer pattern): a page `reset` item's staged-defaults button, moved out of
 * the shared page chunk into its own module. A screen whose page draws a `reset` item (Alignment, Memory) imports
 * RESET_ITEM_DRAWER from here and passes it as PageView's `rowDrawers={{ reset: RESET_ITEM_DRAWER }}`; PageView throws
 * `PageView needs rowDrawers.reset for <item>` without it. No behaviour changed.
 *
 * A reset item has nothing to do when every setting it names already holds its default, with nothing half typed in
 * its box; its button is then off, as it is while any of them is. Off because its own form saves (no other declared
 * reason), it is aria-disabled and ignores presses, so focus stays on it (item 119).
 */
import { Show, type JSX } from "solid-js";
import type { ResetDrawerProps } from "../../../shared/settings-kit";
import { same } from "../../lib/settings-kit/form";
import { controlOff, readLineId, rowReading } from "./rows";
import { followBindings } from "./follow-field";

function allDefault(fields: ResetDrawerProps["fields"]): boolean {
  return fields.every((f) => f.problem() === null && f.value() !== undefined && same(f.value(), f.decl.default));
}

export function ResetButton(props: ResetDrawerProps): JSX.Element {
  return followBindings(props, (p) => [p.fields], ResetButtonFor);
}
function ResetButtonFor(props: ResetDrawerProps): JSX.Element {
  const fields = props.fields;
  const ownSaving = (): boolean => !allDefault(fields) && fields.some((f) => controlOff(f).ariaDisabled === "true");
  const nativeOff = (): boolean => allDefault(fields) || fields.some((f) => controlOff(f).disabled);
  return (
    <div class="cluster" data-item={props.part}>
      <button
        type="button"
        class={props.alone ? "button" : "button button-ghost"}
        disabled={nativeOff()}
        aria-disabled={nativeOff() || ownSaving() ? "true" : undefined}
        aria-describedby={fields.some(rowReading) ? readLineId(props.screen) : undefined}
        onClick={() => {
          if (nativeOff() || ownSaving()) return;
          fields.forEach((f) => f.toDefault());
        }}
      >
        {props.label}
      </button>
    </div>
  );
}

/** The reset-item drawer PageView calls for a page `reset` item (item 68 trim). */
export const RESET_ITEM_DRAWER = (props: ResetDrawerProps): unknown => ResetButton(props);
