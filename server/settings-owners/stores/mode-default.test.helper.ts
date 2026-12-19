// The modes saved for new sessions, read from a file holding `doc` (no new user's starting modes beside it).
import { readSavedMode, viaFile } from "../helpers.test.helper";
import type { StoreOwner } from "../helpers.test.helper";

export const STORE_OWNER: StoreOwner = { read: viaFile((file) => readSavedMode(file)), base: { version: 1, mode: "delegate", strict: true, minorModes: ["align"], shortcut: "alt+h", viewerShortcut: "alt+v", minorShortcuts: { align: "alt+a" } } };
