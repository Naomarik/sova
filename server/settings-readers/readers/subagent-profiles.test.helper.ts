import type { Reader } from "../reader.test.helper";

export const READER: Reader[] = [
    { module: "pi-config/extensions/subagents/subagent-profiles", names: ["loadSubagentProfiles", "readSubagentProfiles", "parseSubagentProfiles", "profilesReader", "resolveSubagents"] },
    { module: "joined-profiles", names: ["joinedProfiles", "findJoined", "buildJoined"] },
    { module: "subagent-profiles", names: ["subagentProfilesInfo", "restoreReplacedProfiles"] },
    { module: "coding-default-profile", names: ["codingDefaultProfile", "namedCodingProfile"] },
    { module: "project-coding-mode", names: ["hostDefaultMode", "checkedCodingModeChoice", "withNamedProfile", "profileWords"] },
  ];
