/**
 * The screens the kit draws: their panel renders Kit's PageView over the screen's own page (src/lib/settings-pages/).
 * Only these screens answer every section and address their page names, so only their pages place settings in
 * sections and name sections for the find box and for links (page-sections.ts). Any other screen is still drawn by
 * hand, and of its page only the placeholders count: the sections and addresses that draw nothing, which name what
 * the hand-drawn screen answers itself (Overseer's Limits, General's Server, Profiles' spec writer).
 * Held to the screens' own source by kit-drawn.test.ts, both ways, so it can't go stale. Pure, DOM- and Solid-free.
 */
import type { Screen } from "../../../shared/settings/declare";

export const KIT_DRAWN: ReadonlySet<Screen> = new Set<Screen>(["accounts","alignment","merge-queue","organizations","search","notifications","extensions","mesh","mcp-servers","public-links","general","experimental","decisions","voice","models","memory","keyboard","themes","outreach","summaries","overseer","profiles"]);

export const kitDraws = (screen: Screen): boolean => KIT_DRAWN.has(screen);
