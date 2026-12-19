import type { Page } from "../../../shared/settings-kit";

/**
 * Settings → its page (shared/settings-kit/page.ts): sections drafted from this screen's brief.
 * "spec" is a way in's address (src/lib/settings-nav.ts `SettingsSection`): today it opens the profile editor at its
 * Models part and brings the Spec writer's row into view, so it is an address on the editor, not a section. Keep it.
 */
export const PAGE = {
  screen: "profiles",
  sections: [{ id: "profiles", items: [{ editor: "profile-editor", settings: ["profiles.helpers"], addresses: ["spec"] }] }],
} as const satisfies Page<"profiles">;
