import type { Reader } from "../reader.test.helper";

export const READER: Reader[] = [
    { module: "updates/state", names: ["readUpdatesFile"] },
    { module: "updates/routes", names: ["updates"] },
  ];
