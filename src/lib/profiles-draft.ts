import type { FormBinding } from "../../shared/settings-kit";
import { PROFILES_FORM } from "./settings-forms/profiles";
import { createForm, type ScreenFormOptions } from "./settings-kit/form";
import { pageTransport, solidCells } from "./settings-kit/solid";
import { joinFooter } from "./settings-draft";
import { createProfilesLive } from "./profiles-live";

/** Settings → Profiles' form options (none today: the staged form is never locked by the server). */
export const PROFILES_FORM_OPTIONS: ScreenFormOptions = () => ({});

let forms: readonly FormBinding<any>[] = [];
/** Settings → Profiles' one staged form, made once for the page (the footer counts it). */
export const profilesForm = createForm(PROFILES_FORM, pageTransport, solidCells, PROFILES_FORM_OPTIONS(PROFILES_FORM, () => forms));
forms = [profilesForm];
joinFooter(profilesForm);

/** The screen's one live source over the page's form, its fetch and Solid's cells. */
export const profilesLive = createProfilesLive({ form: profilesForm, transport: pageTransport, cells: solidCells });

export { notesFor } from "./profiles-settings";
