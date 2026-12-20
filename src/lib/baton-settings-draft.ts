import { joinFooter } from "./settings-draft";
import { ORGANIZATIONS_FORM } from "./settings-forms/organizations";
import { createForm } from "./settings-kit/form";
import { pageTransport, solidCells } from "./settings-kit/solid";

/**
 * Settings → Hand-off defaults' one form (§app.settings-dialog/organizations), made by the Settings kit from its
 * FormSpec (src/lib/settings-forms/organizations.ts): the message limit new hand-off sessions start with, photos and
 * files in gathering chats, and the Project Assistant's default model, all host state. It saves with the footer
 * (staged), so it joins the footer and the close-hold once, here.
 */
export const organizationsForm = createForm(ORGANIZATIONS_FORM, pageTransport, solidCells);
joinFooter(organizationsForm);
