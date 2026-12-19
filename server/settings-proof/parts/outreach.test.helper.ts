// Settings whose places are proven in several test files, for this screen. The outreach places (sends, the relay) are
// part 0 with the screen's buttons; the overseer's places (sova_whatsapp, the file guard) are part 1 in
// outreach-overseer.test.ts, so each file stays smaller (R6).
import type { Context } from "../../../shared/settings";

export const PARTS: Readonly<Record<string, readonly (readonly Context[])[]>> = {
  "outreach.sender": [["outreach"], ["overseer"]],
  "outreach.numbers": [["outreach"], ["overseer"]],
  "outreach.labels": [["outreach"], ["overseer"]],
  "outreach.paused": [["outreach"], ["overseer"]],
  "outreach.org-senders": [["outreach"], ["overseer"]],
};
