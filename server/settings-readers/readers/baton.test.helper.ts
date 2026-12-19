import type { Reader } from "../reader.test.helper";

export const READER: Reader[] = [
    { module: "baton-settings", names: ["readBatonSettings", "assistantDefault"] },
    { module: "baton-images", names: ["photosFor"] },
    { module: "baton-files", names: ["filesFor"] },
    { module: "project-assistant", names: ["assistantPhotoLimits"] },
  ];
