/**
 * Settings addresses: the hash forms that open a screen, and a section inside it.
 *
 * `#/settings/<tab>` opens a screen. `#/settings/<tab>/section/<id>` opens one of its sections: the
 * reserved word `section` after the tab keeps that shape apart from the two screen-qualified links
 * the app has always had, `#/settings/merge-queue/<prj_…>` and `#/settings/accounts/<provider>`,
 * neither of which is a section. The retired `subagents` id still opens Profiles, with or without a
 * section.
 *
 * Sections belong to a screen's page list, not to this module: the list is injected as a lookup, and
 * section ids are append-only, so an old link keeps naming the same section. A link to a section that
 * is hidden right now or is unavailable here still opens the owning screen, with the reason it
 * stopped there. A well-formed id that is not on its screen, or any other `/section…` tail that is
 * not a section id, opens the screen with a fixed reason that never repeats the link's text, so a
 * crafted link can't put its own words in Sova's notice. An unknown screen opens nothing.
 *
 * Pure, DOM- and Solid-free: the app, the server and the tests load it.
 */
import { SCREENS, type Screen } from "../../../shared/settings/declare";

/** One section of a screen, as its page list declares it. `id` is append-only. */
export interface SectionEntry {
  id: string;
  /** Hidden right now (its condition is off): a link to it opens the screen with the reason instead. */
  hidden?: boolean;
  /** Not on this computer (a program is missing, the platform can't): a link to it opens the screen instead. */
  unavailable?: boolean;
  /** What the screen says when a link to this section stops at the screen. */
  reason?: string;
}

/** One screen's sections, in page order: the screen's page list. */
export type SectionsOf = (screen: Screen) => readonly SectionEntry[];

/**
 * TEMPORARY, until Kit's pages (`src/lib/settings-pages/`) are in the trunk: the deep-link sections
 * today's openers already ask for (`openSettings`'s `SettingsSection`), by screen: `general/server`,
 * `overseer/overseer-limits`, `profiles/spec`. The page list is the one registry of sections; its
 * files carry these ids, and like every section id they are append-only, since old links name them.
 * When the page list lands, this table goes: the tests read the page list's sections instead.
 */
export const SEED_SECTIONS: Readonly<Partial<Record<Screen, readonly string[]>>> = {
  general: ["server"],
  overseer: ["overseer-limits"],
  profiles: ["spec"],
};

/** A screen id that is no longer a screen: Subagents' screen is Profiles now. */
const RETIRED_SCREENS: Readonly<Record<string, Screen>> = { subagents: "profiles" };

/** A screen by its id, the retired ones mapped to the screen that holds them now. */
function screenNamed(id: string): Screen | null {
  const mapped = RETIRED_SCREENS[id] ?? id;
  return (SCREENS as readonly string[]).includes(mapped) ? (mapped as Screen) : null;
}

/** A hash parsed into what it names, before sections are looked up. */
export interface ParsedSettingsAddress {
  screen: Screen;
  /** The section id after `/section/` (a lowercase hyphenated slug), or null for the screen alone. */
  section: string | null;
  /** Set when the link has a `/section…` tail whose section id is missing, extra or not a section id. */
  invalidSection?: true;
  /** The project of `#/settings/merge-queue/<prj_…>`, when the link named one. */
  project?: string;
  /** The provider tab of `#/settings/accounts/<provider>`, when the link named one. */
  account?: string;
}

/** A hash resolved against a screen's sections: `reason` is set when the link named a section that cannot open. */
export interface ResolvedSettingsAddress extends ParsedSettingsAddress {
  reason?: string;
}

export interface AddressOptions {
  /**
   * Accounts' provider tabs (`ACCOUNT_TABS`): `#/settings/accounts/<provider>` names a provider only
   * when it is one of these. Required, so a caller can't forget it and open Accounts on a provider
   * that doesn't exist: `#/settings/accounts/nope` names nothing, as it always has.
   */
  accounts: readonly string[];
}

/** A section id: lowercase words of letters and digits split by single hyphens (`overseer-limits`). */
const SECTION_ID = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
/** `#/settings/merge-queue/<project id>`: project ids are `prj_` and never the reserved word `section`. */
const PROJECT_ID = /^prj_[A-Za-z0-9_-]+$/;
/** The words a screen shows for a `/section…` tail that is not a section id: fixed, never the link's text. */
const INVALID_SECTION_REASON = "That section link isn't valid. This screen is open instead.";
/** The words a screen shows for a section id its page list does not have: fixed, never the link's text. */
const UNKNOWN_SECTION_REASON = "That section isn't on this screen. This screen is open instead.";

/**
 * Parse a Settings address. Returns null for anything that is not one: another hash, an unknown
 * screen, or other extra or missing segments. The old `#/settings/subagents` still names Profiles.
 * A `/section…` tail on a known screen whose id is not a section id parses to `invalidSection`, so
 * resolution opens the screen with a fixed reason instead of repeating the link's words.
 */
export function parseSettingsAddress(hash: string, opts: AddressOptions): ParsedSettingsAddress | null {
  if (!hash.startsWith("#/settings/")) return null;
  const parts = hash.slice("#/settings/".length).split("/");
  // #/settings/<tab>
  if (parts.length === 1) {
    const screen = screenNamed(parts[0]!);
    return screen ? { screen, section: null } : null;
  }
  // #/settings/<tab>/section[/<id>]: the reserved word wins over every screen-qualified second form.
  if (parts[1] === "section") {
    const screen = screenNamed(parts[0]!);
    if (!screen) return null;
    const id = parts[2];
    return parts.length === 3 && id !== undefined && SECTION_ID.test(id) ? { screen, section: id } : { screen, section: null, invalidSection: true };
  }
  // #/settings/merge-queue/<prj_…>
  if (parts.length === 2 && parts[0] === "merge-queue" && PROJECT_ID.test(parts[1]!)) {
    return { screen: "merge-queue", section: null, project: parts[1]! };
  }
  // #/settings/accounts/<provider>
  if (parts.length === 2 && parts[0] === "accounts" && opts.accounts.includes(parts[1]!)) {
    return { screen: "accounts", section: null, account: parts[1]! };
  }
  return null;
}

/** The address of a screen, or of one of its sections: `#/settings/<tab>[/section/<id>]`. */
export function formatSettingsAddress(screen: Screen, section?: string | null): string {
  return section ? `#/settings/${screen}/section/${section}` : `#/settings/${screen}`;
}

/**
 * Resolve a Settings address against the screens' sections. A section link opens its section when the
 * screen's page list has it and it is shown; when the section does not exist on that screen, is
 * hidden, or is unavailable, the owning screen opens instead and `reason` says why. A section id
 * that is not on the screen and a `/section…` tail that is not a section id open the screen with a
 * fixed reason that never repeats the link's text. An unknown screen resolves to null. Screen-qualified
 * project and account links resolve to their screen, with the project or provider kept; the sections
 * lookup is not asked about them.
 */
export function resolveSettingsAddress(hash: string, sections: SectionsOf, opts: AddressOptions): ResolvedSettingsAddress | null {
  const parsed = parseSettingsAddress(hash, opts);
  if (!parsed) return null;
  if (parsed.invalidSection) return { screen: parsed.screen, section: null, reason: INVALID_SECTION_REASON };
  if (parsed.section === null) return parsed;
  const entry = sections(parsed.screen).find((s) => s.id === parsed.section);
  const stop = (reason: string): ResolvedSettingsAddress => ({ screen: parsed.screen, section: null, reason });
  if (!entry) return stop(UNKNOWN_SECTION_REASON);
  if (entry.hidden) return stop(entry.reason ?? "That section is hidden right now.");
  if (entry.unavailable) return stop(entry.reason ?? "That section isn't available here.");
  return parsed;
}
