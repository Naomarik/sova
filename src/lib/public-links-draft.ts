import { acceptPublicLinksInfo, otherRead } from "./public-links";
import { joinFooter } from "./settings-draft";
import { followLinksAnswers, PUBLIC_LINKS_FORM, VISITOR_LOGGING_FORM } from "./settings-forms/public-links";
import { createForm } from "./settings-kit/form";
import { pageTransport, solidCells } from "./settings-kit/solid";

/**
 * Settings → Public links' two forms (§mesh.public/panel), made by the Settings kit from their FormSpecs
 * (src/lib/settings-forms/public-links.ts): where links open with the chosen route's fields, and the visitor switches,
 * each its own draft (PUB-053). Both save with the footer (staged), so they join the footer and the close-hold once,
 * here. Only the screen imports this module: the app's first load never carries the Settings draft registry.
 */
export const publicLinksForm = createForm(PUBLIC_LINKS_FORM, pageTransport, solidCells);
export const visitorLoggingForm = createForm(VISITOR_LOGGING_FORM, pageTransport, solidCells);
joinFooter(publicLinksForm);
joinFooter(visitorLoggingForm);

// Each answer of the setting's route (the form's read, a save's) is what the app knows of public links now: the Mesh
// card's chip, Sharing-off and the screen's address and state all follow it.
followLinksAnswers(acceptPublicLinksInfo);
// The setting read outside the forms (the app's start, a feed gap, the page event public_links_changed): an open
// form reads it again, keeping its edits; one never read stays unread until its tab opens.
otherRead.form = () => {
  if (publicLinksForm.loaded() && !publicLinksForm.saving()) void publicLinksForm.load();
};
