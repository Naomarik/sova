import type { Reader } from "../reader.test.helper";

export const READER: Reader[] = [
    { module: "topic-outline-settings", names: ["readSummarizerSettings", "summarizerChainEntries"] },
    // The extension reads the file itself, at each session's start.
    { module: "pi-config/extensions/topic-outline/config", names: ["loadConfig"] },
  ];
