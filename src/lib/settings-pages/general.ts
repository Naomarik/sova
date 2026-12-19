import type { Page } from "../../../shared/settings-kit";

/** Settings → its page (shared/settings-kit/page.ts): sections drafted from this screen's brief.
 * Its first section is a way in's address (src/lib/settings/address.ts): keep its id. */
export const PAGE = { screen: "general", sections: [{ id: "server", title: "Server · this machine", items: [] }] } as const satisfies Page<"general">;
