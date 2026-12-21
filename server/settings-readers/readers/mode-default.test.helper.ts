// The modes new sessions start in, a mirror of Profiles' default: read through the server's two readers and the engine's.
import type { Reader } from "../reader.test.helper";

export const READER: Reader[] = [
    { module: "mode-state", names: ["readMode", "readSavedMode", "hasNewUserModes"] },
    { module: "pi-config/extensions/mode/state", names: ["loadState", "loadSavedState"] },
  ];
