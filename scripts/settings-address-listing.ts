/** The Settings screens' openable addresses, from the same sources the frame's router uses: Kit's pages
    (`src/lib/settings-pages/index.ts`, through `pageSections`, the resolver's own lookup) and the router's own
    `screenQualifiedAddresses` (account provider tabs, the merge-queue project form). Shared by the size guard and the
    generated user-action proof writer, so both list the same addresses. */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { SETTINGS_TABS as SCREENS, type SettingsTab as Screen } from "../shared/settings-screen-names";
import { formatSettingsAddress, parseSettingsAddress, resolveSettingsAddress, type SectionsOf, type ScreenQualifiedAddress, type SectionEntry } from "../src/lib/settings/address";
import { EVERY_ITEM_SHOWN, pageSections } from "../src/lib/settings/page-sections";

export const KIT_PAGES_FILE = "src/lib/settings-pages/index.ts";
export { SCREENS };

/** One openable address of a screen: the plain screen open, a section or item address from Kit's page, an account
    provider tab, or the merge-queue project form. */
export interface ScreenAddress {
  address: string;
  kind: "screen" | "section" | "account" | "project";
  id?: string;
  pattern?: boolean;
}

let pagesImportSeq = 0;

/** Kit's pages, loaded from the source root so a fixture's own pages are read instead of the repo's. Throws (fails
    closed) when it is missing, cannot be loaded or exports no PAGES object. */
export async function loadKitPages(sourceRoot: string, screens: readonly string[]): Promise<Record<string, unknown>> {
  const file = join(sourceRoot, KIT_PAGES_FILE);
  if (!existsSync(file)) {
    throw new Error(`cannot list the openable addresses of screen "${screens[0]}": ${KIT_PAGES_FILE} is missing under the source root (the guard reads the same page list the frame's address resolver does)`);
  }
  let mod: unknown;
  try {
    const spec = pathToFileURL(file).href + "?v=" + ++pagesImportSeq;
    mod = await import(spec);
  } catch (err) {
    throw new Error(`cannot list the openable addresses of screens (${screens.join(", ")}): ${KIT_PAGES_FILE} could not be loaded: ${err instanceof Error ? err.message : String(err)}`);
  }
  const pages = (mod as { PAGES?: unknown } | null)?.PAGES;
  if (!pages || typeof pages !== "object" || Array.isArray(pages)) {
    throw new Error(`cannot list the openable addresses of screens (${screens.join(", ")}): ${KIT_PAGES_FILE} exports no PAGES object`);
  }
  return pages as Record<string, unknown>;
}

/** Every openable address of one screen, in order: its plain address, its sections and item addresses from Kit's
    pages as `pageSections` lists them (the frame's resolver's own lookup), then the screen-qualified forms the router
    opens (account provider tabs, the merge-queue project form). Every address is checked with the router's own
    parser and resolver; an unknown route form or an unresolvable part throws (fails closed), never silently skips. */
export function openableAddressesOf(screen: string, pages: Record<string, unknown>, qualified: readonly ScreenQualifiedAddress[], opts: { accounts: readonly string[] }): ScreenAddress[] {
  const out: ScreenAddress[] = [];
  const plain = formatSettingsAddress(screen as Screen);
  const plainAt = parseSettingsAddress(plain, opts);
  if (!plainAt || plainAt.screen !== screen || plainAt.section !== null || plainAt.invalidSection || plainAt.project || plainAt.account) {
    throw new Error(`cannot list the openable addresses of screen "${screen}": "${plain}" is not a route the frame opens (unknown screen name or route form)`);
  }
  out.push({ address: plain, kind: "screen" });
  const rawPage = pages[screen];
  if (!rawPage || typeof rawPage !== "object" || Array.isArray(rawPage)) {
    throw new Error(`cannot list the openable addresses of screen "${screen}": ${KIT_PAGES_FILE} has no page for it`);
  }
  const page = rawPage as { screen?: unknown; sections?: unknown };
  if (page.screen !== screen) {
    throw new Error(`cannot list the openable addresses of screen "${screen}": its page in ${KIT_PAGES_FILE} says it is ${JSON.stringify(page.screen)}'s`);
  }
  if (!Array.isArray(page.sections)) {
    throw new Error(`cannot list the openable addresses of screen "${screen}": its page in ${KIT_PAGES_FILE} has no sections list`);
  }
  const sections: SectionsOf = (s) => {
    const p = pages[s];
    return p && typeof p === "object" ? pageSections(p as never, EVERY_ITEM_SHOWN) : [];
  };
  let entries: readonly SectionEntry[];
  try {
    entries = pageSections(rawPage as never, EVERY_ITEM_SHOWN);
  } catch (err) {
    throw new Error(`cannot list the openable addresses of screen "${screen}": its page could not be read: ${err instanceof Error ? err.message : String(err)}`);
  }
  const seen = new Set<string>();
  for (const entry of entries) {
    if (seen.has(entry.id)) throw new Error(`cannot list the openable addresses of screen "${screen}": its page lists the section address "${entry.id}" more than once`);
    seen.add(entry.id);
    const hash = formatSettingsAddress(screen as Screen, entry.id);
    const parsed = parseSettingsAddress(hash, opts);
    if (!parsed || parsed.screen !== screen || parsed.section !== entry.id || parsed.invalidSection) {
      throw new Error(`cannot list the openable addresses of screen "${screen}": the page address "${entry.id}" ("${hash}") is not a route the frame opens (unknown route form: a section id is lowercase words joined by hyphens)`);
    }
    const resolved = resolveSettingsAddress(hash, sections, opts);
    if (!resolved || resolved.screen !== screen || resolved.section !== entry.id || resolved.reason) {
      throw new Error(`cannot list the openable addresses of screen "${screen}": the page address "${hash}" does not resolve to a section of its page (unresolvable part${resolved?.reason ? `: ${resolved.reason}` : ""})`);
    }
    out.push({ address: hash, kind: "section", id: entry.id });
  }
  for (const q of qualified) {
    if (q.screen !== screen) continue;
    const parsed = parseSettingsAddress(q.example, opts);
    if (!parsed || parsed.screen !== screen) {
      throw new Error(`cannot list the openable addresses of screen "${screen}": "${q.form}" is not a route the frame opens (unknown route form)`);
    }
    out.push({ address: q.form, kind: q.kind, ...(q.id ? { id: q.id } : {}), ...(q.pattern ? { pattern: true } : {}) });
  }
  return out;
}

/** Every screen's openable addresses for the screens named, from the repo's own sources. */
export async function addressesForScreens(sourceRoot: string, screens: readonly string[], qualified: readonly ScreenQualifiedAddress[], opts: { accounts: readonly string[] }): Promise<Map<string, ScreenAddress[]>> {
  const pages = await loadKitPages(sourceRoot, screens);
  const out = new Map<string, ScreenAddress[]>();
  for (const screen of screens) out.set(screen, openableAddressesOf(screen, pages, qualified, opts));
  return out;
}

/** Screens that have a Kit page in the source root (for generator diagnostics). */
export async function pagesScreens(sourceRoot: string): Promise<string[]> {
  const pages = await loadKitPages(sourceRoot, [...SCREENS]);
  return Object.keys(pages).filter((screen) => (SCREENS as readonly string[]).includes(screen));
}
