import { noteOutreachInfo, setLastRead } from "./outreach";
import { joinFooter } from "./settings-draft";
import { followOutreachAnswers, OUTREACH_FORM, OUTREACH_PAUSED_FORM } from "./settings-forms/outreach";
import { createForm } from "./settings-kit/form";
import { pageTransport, solidCells } from "./settings-kit/solid";

/**
 * Settings → Outreach's two forms (§app.settings-dialog/outreach), made by the Settings kit from their FormSpecs
 * (src/lib/settings-forms/outreach.ts): default sender, added numbers, labels and accept-from at the footer (staged),
 * and Pause all sending from this host at once (immediate). Only the staged form joins the footer. Only the screen
 * imports this module: the app's first load never carries the Settings draft registry.
 */
export const outreachForm = createForm(OUTREACH_FORM, pageTransport, solidCells);
export const outreachPausedForm = createForm(OUTREACH_PAUSED_FORM, pageTransport, solidCells);
joinFooter(outreachForm);

// Every answer of the route (a form's read or save) is what the screen knows now: the sender's live state, peers,
// protected paths, warnings and the default selection.
followOutreachAnswers((info) => {
  noteOutreachInfo(info);
  setLastRead(new Date().toTimeString().slice(0, 8));
});
