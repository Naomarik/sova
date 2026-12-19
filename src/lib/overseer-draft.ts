/**
 * Settings → Overseer's one form (§app.settings-dialog/overseer), made by the Settings kit from its FormSpec
 * (src/lib/settings-forms/overseer.ts): the settings file and the standing notes, saved together through the
 * footer's Save Changes (two writes). It joins the footer and the close-hold once, here.
 */
import { getOverseerSettings } from "./api";
import { joinFooter } from "./settings-draft";
import { OVERSEER_FORM } from "./settings-forms/overseer";
import { createForm } from "./settings-kit/form";
import { pageTransport, solidCells } from "./settings-kit/solid";
import { setOverseerInfo } from "./overseer-state";

export const overseerForm = createForm(OVERSEER_FORM, pageTransport, solidCells);
joinFooter(overseerForm);

/**
 * What the screen reads beside its form's values: the settings file's path for the stored-in line (OVR-010). The
 * form's own read shows the load-error banner; the path line stays blank until the next open if this fails.
 */
export async function loadOverseerInfo(): Promise<void> {
  try {
    setOverseerInfo(await getOverseerSettings());
  } catch {
    // The form's read shows the load-error banner; the stored-in line shows its placeholder.
  }
}
