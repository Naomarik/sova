// Modules that read a store only to show or save it, or hand it on to a place named elsewhere, for this screen's modules.
export const NOT_PLACES: Record<string, { why: string; only?: readonly string[] }> = {
  "server/projects/runtime-routes.ts": {
    why: "a verb run's carry-on chat whose build recorded no mode starts in the host's coding default (playbookRunMode over hostDefaultMode, codingDefaultProfile): your profiles and the helper library reach it only as the default profile, so it is profiles.default's place, never theirs",
    only: ["playbookRunMode(hostDefaultMode())"],
  },
  "server/profile-editor.ts": { why: "Settings → Profiles' editor: reads both halves and the default to write them" },
  "server/profile-editor-routes.ts": { why: "Settings → Profiles' save routes, and the mode menu's Save Current As Profile, Update and Make Default: they write the files" },
  "server/coding-default-profile.ts": { why: "hands the hidden marks into the joined list it reads the default from; a hidden profile is still listed and may be the default", only: ["hidden: readHidden(),"] },
  "server/chat-manager.ts": { why: "a chat's mode starts as a placeholder read from mode.json, replaced by its own when it binds", only: ["modeState: ModeState = readMode();"] },
};
