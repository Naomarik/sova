// R1 screen fixture for item 161 (src/lib/settings-kit-action-error-slot.test.ts): a view draws the slot-placed ButtonRow and its
// ActionErrorSlot over the declared general.check-now action; a named state fails that action so R1 reads the slot's
// mark and words. Its variants drop the slot (zero) or draw two (two), which R1 must refuse.
import { GENERAL } from "../../../shared/settings/general";
import { ActionErrorSlot } from "../../components/form/action-error-slot";
import { ButtonRow } from "../../components/form/button-row";
import { createAction } from "./actions";
import { plainCells } from "./cells";
import { TEST_GROUP_DRAWER, TEST_RESET_DRAWER } from "./r1-kit-drawers.test.helper";

export const SLOT_ERROR = "No resync recipe for Desk on This host.";
export const SLOT_ACTION = createAction(
  GENERAL["general.check-now"],
  async () => ({ status: "failed", message: SLOT_ERROR, partial: false }),
  async () => Response.json({}),
  plainCells,
);
export const SLOT_WORDS = { readFailed: "Couldn't read the alignment settings." };
export const SLOT_ACTIONS = { "general.check-now": SLOT_ACTION };
export const SLOT_DRAWERS = { reset: TEST_RESET_DRAWER, group: TEST_GROUP_DRAWER };
const line = <p data-item="alignment.eagerness#profiles">The profiles that override this computer's align mode are listed in Profiles.</p>;
export const SLOT_VIEWS = {
  connected: () => (
    <div>
      <ActionErrorSlot action={SLOT_ACTION} />
      <ButtonRow action={SLOT_ACTION} errorPlacement="slot" label="Check Now" />
      {line}
    </div>
  ),
};
export const SLOT_VIEWS_NOSLOT = {
  connected: () => (
    <div>
      <ButtonRow action={SLOT_ACTION} errorPlacement="slot" label="Check Now" />
      {line}
    </div>
  ),
};
export const SLOT_VIEWS_TWO = {
  connected: () => (
    <div>
      <ActionErrorSlot action={SLOT_ACTION} />
      <ActionErrorSlot action={SLOT_ACTION} />
      <ButtonRow action={SLOT_ACTION} errorPlacement="slot" label="Check Now" />
      {line}
    </div>
  ),
};
export const SLOT_STATES = {
  "slot-failed": {
    shows: [],
    enter: async () => {
      await SLOT_ACTION.press(async () => true);
      return {};
    },
  },
};
