// Fixture for item 161 (src/lib/settings-kit-action-error-slot.test.ts): a sheet shaped like Public links' MeshResyncSheet — the
// body holds the ActionErrorSlot, the foot holds the slot-placed ButtonRow over the same binding (master's markup:
// the .banner-error inside .modal-body, the Resync button in .modal-foot).
import type { ButtonBinding } from "../../../shared/settings-kit";
import { ActionErrorSlot } from "../../components/form/action-error-slot";
import { ButtonRow } from "../../components/form/button-row";

export function SheetFixture(props: { action: ButtonBinding }) {
  return (
    <div class="modal mesh-resync" role="dialog" aria-modal="true">
      <div class="modal-body mesh-resync-body">
        <p id="mesh-resync-what">Resync Desk?</p>
        <ActionErrorSlot action={props.action} />
      </div>
      <div class="modal-foot">
        <ButtonRow action={props.action} errorPlacement="slot" label="Resync Desk" look="primary" />
      </div>
    </div>
  );
}

/** Only the foot's slot-placed button: no slot anywhere (the rule's zero case). */
export function SheetNoSlot(props: { action: ButtonBinding }) {
  return (
    <div class="modal mesh-resync" role="dialog" aria-modal="true">
      <div class="modal-body mesh-resync-body">
        <p id="mesh-resync-what">Resync Desk?</p>
      </div>
      <div class="modal-foot">
        <ButtonRow action={props.action} errorPlacement="slot" label="Resync Desk" look="primary" />
      </div>
    </div>
  );
}

/** Two slots for the same binding (the rule's two case). */
export function SheetTwoSlots(props: { action: ButtonBinding }) {
  return (
    <div class="modal mesh-resync" role="dialog" aria-modal="true">
      <div class="modal-body mesh-resync-body">
        <ActionErrorSlot action={props.action} />
        <ActionErrorSlot action={props.action} />
      </div>
      <div class="modal-foot">
        <ButtonRow action={props.action} errorPlacement="slot" label="Resync Desk" look="primary" />
      </div>
    </div>
  );
}
