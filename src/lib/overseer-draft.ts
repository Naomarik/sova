/**
 * Settings → Overseer's one live wiring (§app.settings-dialog/overseer): the kit form over its FormSpec
 * (src/lib/settings-forms/overseer.ts) for the settings file and the standing notes, saved together through the
 * footer's Save Changes (two writes), and the screen's reads (the stored-in path, the live running count, the
 * explorer's backends). It joins the footer and the close-hold once, here.
 */
import { getDelegateSettings, getOverseerAutonomy, getOverseerSettings } from "./api";
import { createOverseerLive } from "./overseer-live";
import { joinFooter } from "./settings-draft";
import { pageTransport, solidCells } from "./settings-kit/solid";

export const overseerLive = createOverseerLive({
  transport: pageTransport,
  cells: solidCells,
  readInfo: getOverseerSettings,
  readAutonomy: getOverseerAutonomy,
  readBackends: getDelegateSettings,
});

export const overseerForm = overseerLive.form;
/** What the page's views, running-now fact and quick-action editor read. */
export const overseerSource = overseerLive.source;
joinFooter(overseerForm);
