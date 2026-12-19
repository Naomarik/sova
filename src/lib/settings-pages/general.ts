import type { Page } from "../../../shared/settings-kit";

/** Settings → its page (shared/settings-kit/page.ts): sections drafted from this screen's brief.
 * Its first section is a way in's address (src/lib/settings-nav.ts `SettingsSection`): keep its id. A title names
 * what the section holds, never where it is kept (that is drawn from the declarations). */
export const PAGE = { screen: "general", sections: [{ id: "server", title: "Server", items: [] }] } as const satisfies Page<"general">;
