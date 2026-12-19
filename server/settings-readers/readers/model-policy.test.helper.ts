import type { Reader } from "../reader.test.helper";

export const READER: Reader[] = [
    { module: "model-policy", names: ["readModelPolicy"] },
    { module: "pi-config/extensions/model-policy/policy", names: ["readPolicy"] },
    { module: "pi-config/extensions/subagents/policy", names: ["readPolicy"] },
  ];
