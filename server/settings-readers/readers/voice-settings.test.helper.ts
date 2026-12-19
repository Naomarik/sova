// The voice file: read through its owner's readers, and the model in use through the installer's.
import type { Reader } from "../reader.test.helper";

export const READER: Reader[] = [
    { module: "voice/settings", names: ["readSettings", "activeModelId", "updateSettings", "decodeFor"] },
    { module: "voice/install", names: ["activeModel"] },
  ];
