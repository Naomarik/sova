import { createSignal } from "solid-js";
import type { PushInfo } from "../../shared/protocol";
import { joinFooter } from "./settings-draft";
import { followNotificationsAnswers, NOTIFICATIONS_FORM } from "./settings-forms/notifications";
import { createForm } from "./settings-kit/form";
import { pageTransport, solidCells } from "./settings-kit/solid";

/**
 * Settings → Notifications' one form (§app.push/settings), made by the Settings kit from its FormSpec
 * (src/lib/settings-forms/notifications.ts): the switch, the contact address, the eight kinds and quiet hours, all
 * staged in push.json. It saves with the footer, so it joins the footer and the close-hold once, here. Only the
 * screen imports this module: the app's first load never carries the Settings draft registry.
 */
export const notificationsForm = createForm(NOTIFICATIONS_FORM, pageTransport, solidCells);
joinFooter(notificationsForm);

/** The last PushInfo the screen's route answered (its read, a save's): the devices and the stored contact the views draw. */
const [info, setInfo] = createSignal<PushInfo | null>(null);
export const pushInfo = info;
followNotificationsAnswers(setInfo);
