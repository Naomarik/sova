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
// The screen list from the import-free name table (the same 22 as declare.ts SCREENS), so a link is parsed on the
// app's first load without the declarations.
import { SETTINGS_TABS as SCREENS, type SettingsTab as Screen } from "../../../shared/settings-screen-names";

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
/** The screen a project's queue link opens, its hash prefix, its form and a concrete example id. */
const PROJECT_SCREEN: Screen = "merge-queue";
const PROJECT_PREFIX = `#/settings/${PROJECT_SCREEN}/`;
const PROJECT_FORM = `${PROJECT_PREFIX}<prj_…>`;
const PROJECT_EXAMPLE_ID = "prj_0";
/** The screen an account provider's tab opens and its hash prefix: `#/settings/accounts/<provider>`. */
const ACCOUNT_SCREEN: Screen = "accounts";
const ACCOUNT_PREFIX = `#/settings/${ACCOUNT_SCREEN}/`;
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
  if (parts.length === 2 && parts[0] === PROJECT_SCREEN && PROJECT_ID.test(parts[1]!)) {
    return { screen: PROJECT_SCREEN, section: null, project: parts[1]! };
  }
  // #/settings/accounts/<provider>
  if (parts.length === 2 && parts[0] === ACCOUNT_SCREEN && opts.accounts.includes(parts[1]!)) {
    return { screen: ACCOUNT_SCREEN, section: null, account: parts[1]! };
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

/** One screen-qualified address the router opens besides a plain screen and its sections, with a concrete example hash
    the parser opens. `form` is how the size guard names it: a project id varies, so its form carries a placeholder. */
export interface ScreenQualifiedAddress {
  screen: Screen;
  kind: "account" | "project";
  /** The address as listed and registered: the account tab's hash, or the project form with a placeholder. */
  form: string;
  /** A concrete hash the router's own parser must open as this screen's part. */
  example: string;
  /** The provider tab an account form names; absent for the project form. */
  id?: string;
  /** True when `form` carries a placeholder segment (the project id) rather than one exact hash. */
  pattern: boolean;
}

/**
 * The screen-qualified address forms the router opens besides a plain screen and its sections: each of the caller's
 * account provider tabs (`#/settings/accounts/<provider>`) and a project's queue (`#/settings/merge-queue/<prj_…>`).
 * Each is checked with `parseSettingsAddress`, the router's own parser, so a form the parser stops opening throws here
 * instead of going missing from the size guard's address list.
 */
export function screenQualifiedAddresses(opts: AddressOptions): ScreenQualifiedAddress[] {
  const out: ScreenQualifiedAddress[] = [];
  const project = `${PROJECT_PREFIX}${PROJECT_EXAMPLE_ID}`;
  const at = parseSettingsAddress(project, opts);
  if (at?.screen !== PROJECT_SCREEN || at.project !== PROJECT_EXAMPLE_ID) {
    throw new Error(`the project route form "${PROJECT_FORM}" is not a route parseSettingsAddress opens: fix the router or the screen-address list`);
  }
  out.push({ screen: PROJECT_SCREEN, kind: "project", form: PROJECT_FORM, example: project, pattern: true });
  for (const account of opts.accounts) {
    const hash = `${ACCOUNT_PREFIX}${account}`;
    const opened = parseSettingsAddress(hash, opts);
    if (opened?.screen !== ACCOUNT_SCREEN || opened.account !== account) {
      throw new Error(`the account route "${hash}" is not a route parseSettingsAddress opens: fix the router or the screen-address list`);
    }
    out.push({ screen: ACCOUNT_SCREEN, kind: "account", form: hash, example: hash, id: account, pattern: false });
  }
  return out;
}
