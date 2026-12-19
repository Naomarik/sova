import type { Reader } from "../reader.test.helper";

export const READER: Reader[] = [
    { module: "decide-settings", names: ["readDecisionSettings", "normalizeDecisionSettings", "maySend", "isExcluded"] },
    { module: "attention-signals", names: ["exclusionReason"] },
    { module: "decide-runtime", names: ["decisionSettings"] },
  ];
