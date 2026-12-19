// Settings and buttons whose places/effects are proven in several test files, for this screen. The outreach places
// (sends, the relay) and the screen's buttons are part 0 (outreach.test.ts); the overseer's places (sova_whatsapp, the
// file guard) are part 1 (outreach-overseer.test.ts), so each file stays smaller (R6). A button sits in exactly one
// part: all its effect contexts are listed in that part's list and the other parts' lists are empty.
import type { Context } from "../../../shared/settings";

export const PARTS: Readonly<Record<string, readonly (readonly Context[])[]>> = {
  "outreach.sender": [["outreach"], ["overseer"]],
  "outreach.numbers": [["outreach"], ["overseer"]],
  "outreach.labels": [["outreach"], ["overseer"]],
  "outreach.paused": [["outreach"], ["overseer"]],
  "outreach.org-senders": [["outreach"], ["overseer"]],
  "outreach.reconnect": [["outreach"], []],
  "outreach.pause-sender": [["outreach"], []],
  "outreach.start-sender": [["outreach"], []],
  "outreach.check": [["outreach"], []],
  "outreach.link-phone": [["outreach"], []],
  "outreach.unlink": [["outreach"], []],
};
