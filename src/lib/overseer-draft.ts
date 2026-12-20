/**
 * Settings → Overseer's one live wiring (§app.settings-dialog/overseer): the kit form over its FormSpec
 * (src/lib/settings-forms/overseer.ts) for the settings file and the standing notes, saved together through the
 * footer's Save Changes (two writes), and the screen's live running count read (the stored-in path and defaults come
 * from the form's own settings read). It joins the footer and the close-hold once, here.
 */
import { getOverseerAutonomy } from "./api";
import { createOverseerLive } from "./overseer-live";
import { joinFooter } from "./settings-draft";
import { pageTransport, solidCells } from "./settings-kit/solid";

export const overseerLive = createOverseerLive({
  transport: pageTransport,
  cells: solidCells,
  readAutonomy: getOverseerAutonomy,
});

export const overseerForm = overseerLive.form;
/** What the page's views, running-now line and quick-action editor read. */
export const overseerSource = overseerLive.source;
joinFooter(overseerForm);
