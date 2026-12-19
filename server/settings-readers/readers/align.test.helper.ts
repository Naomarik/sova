import type { Reader } from "../reader.test.helper";

export const READER: Reader[] = [
    { module: "align-settings", names: ["alignSettingsInfo", "alignNow", "alignForPick"] },
    { module: "pi-config/extensions/mode/align-settings", names: ["loadAlignSettings", "alignSettingsReader"] },
  ];
