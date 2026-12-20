/**
 * Settings kit (item 161): the body banner slot for a ButtonRow placed with `errorPlacement: "slot"`. Takes the same
 * binding the ButtonRow takes (an ActionBinding or a declared action part) and draws its failure where the screen
 * places it — as today's MeshResyncSheet body banner does inside `.modal-body` — as a `.banner.banner-error`
 * (role="alert") with the action's own failure words as its title, marked `<id>#error`. Nothing is drawn while the
 * action has no error, so the slot adds no empty node. Own module, not the shared page chunk: only a screen placing a
 * failure in a body slot imports it (Public links' resync sheet).
 */
import { Show, type JSX } from "solid-js";
import type { ButtonBinding } from "../../../shared/settings-kit";
import { Banner } from "../ui";

export interface ActionErrorSlotProps {
  /** The same binding the slot-placed ButtonRow drew; its failure words are the banner's title. */
  action: ButtonBinding;
  /** The mark's part after the action's id; left out, "error" (`<id>#error`). Plain data. */
  part?: string;
}

export function ActionErrorSlot(props: ActionErrorSlotProps): JSX.Element {
  const id = props.action.decl.id;
  return (
    <Show when={props.action.error()}>
      {(err) => (
        <div data-item={`${id}#${props.part ?? "error"}`}>
          <Banner tone="error" title={err().message} />
        </div>
      )}
    </Show>
  );
}

/** The slot component a sheet places inside its body (a plain import, no drawer prop). */
export const ACTION_ERROR_SLOT = ActionErrorSlot;
