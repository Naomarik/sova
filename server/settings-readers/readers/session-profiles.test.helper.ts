// A profile is read through the listings that join yours with the built-in, project and library ones.
import type { Reader } from "../reader.test.helper";

export const READER: Reader[] = [
    { module: "profiles-store", names: ["readProfiles", "parseProfilesFile"] },
    { module: "profile-sources", names: ["profileSources", "findProfile", "profileRefusedWhy"] },
    { module: "joined-profiles", names: ["joinedProfiles", "findJoined", "buildJoined"] },
    { module: "coding-default-profile", names: ["codingDefaultProfile", "namedCodingProfile"] },
    { module: "project-coding-mode", names: ["hostDefaultMode", "checkedCodingModeChoice", "withNamedProfile", "defaultProfileName"] },
  ];
