// A project's coding sessions read the default through two steps: the default's row, then the mode it gives.
import type { Reader } from "../reader.test.helper";

export const READER: Reader[] = [
    { module: "default-profile", names: ["readDefaultProfileFile", "resolveDefaultProfile"] },
    { module: "coding-default-profile", names: ["codingDefaultProfile"] },
    { module: "project-coding-mode", names: ["hostDefaultMode", "checkedCodingModeChoice", "defaultProfileName"] },
  ];
