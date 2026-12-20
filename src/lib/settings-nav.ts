import { createSignal } from "solid-js";
import { SETTINGS_TABS, type SettingsTab } from "../../shared/settings-screen-names";
import type { Pages } from "../../shared/settings-kit";
import { parseSettingsAddress, resolveSettingsAddress, type ResolvedSettingsAddress, type SectionsOf } from "./settings/address";
import type { SettingsFacts } from "./settings/find-world";

/**
 * Which Settings tab is open, app-wide; null = the dialog is closed. A module signal rather than
 * App state so a control deep in a pane — the mode menu's "Configure Delegate" — can open Settings
 * straight at the screen it's about, without threading a callback through every pane between.
 */

/** The screens and their names: one table, shared with the server (shared/settings-screen-names.ts). */
export { SETTINGS_TABS, SETTINGS_TAB_LABEL, settingsPath, type SettingsTab } from "../../shared/settings-screen-names";

/** The tabs that need a look, each with why. */
export type SettingsAttention = Partial<Record<SettingsTab, string>>;

/** The tabs that need a look, each with why: General while an update can be installed. Pure, so the
    gear, the tab rail, the Updates heading and tests share one answer; `lib/updates.ts` binds it to
    the live signal. */
export function attentionFor(updateAvailable: boolean): SettingsAttention {
  return updateAvailable ? { general: "update available" } : {};
}

/** The Settings buttons' name: "Settings", or "Settings · <why>" naming each distinct reason once. Pure. */
export function settingsName(attention: SettingsAttention): string {
  const why = [...new Set(Object.values(attention).filter((w): w is string => !!w))];
  return why.length ? `Settings · ${why.join(", ")}` : "Settings";
}

/** A Settings tab's name while it needs a look ("General · update available"), else none: its label names it. Pure. */
export function tabName(label: string, why: string | undefined): string | undefined {
  return why ? `${label} · ${why}` : undefined;
}

/** Accounts' provider tabs, in order (§app.provider-keys/tabs): `#/settings/accounts/<tab>`. */
/** Accounts' provider tabs, in order. `antigravity` is listed only while Settings → Experimental's switch is on. */
export const ACCOUNT_TABS = ["claude", "openai", "antigravity", "ollama-cloud", "deepseek", "zai", "fireworks", "other"] as const;
export type AccountTab = (typeof ACCOUNT_TABS)[number];
const [accountTab, setAccountTab] = createSignal<AccountTab | null>(null);
/** The provider tab the last openSettings asked Accounts for; null = the one last open in this browser. */
export const accountTabRequest = accountTab;

const [openTab, setOpenTab] = createSignal<SettingsTab | null>(null);
/** Settings → Profiles' view of "current": the chat the mode menu or the limit row opened it for,
    so the editor opens on that chat's profile. Cleared on close: a reopened dialog is nobody's chat. */
const [subagentPath, setSubagentPath] = createSignal<string | undefined>();
export const subagentSettingsPath = subagentPath;
export const setSubagentSettingsPath = setSubagentPath;
/** The joined key of the profile in effect for that chat, as its own `chat_profile` says (the "This
    chat" chip), when the opener knows it. Cleared with the path. */
const [chatKey, setChatKey] = createSignal<string | undefined>();
export const subagentSettingsChat = chatKey;

/** A section inside a tab to bring into view once it renders, by its id in the screen's page list ("spec":
    Profiles → Models → Spec writer; "overseer-limits": Overseer → Limits; "server": General → Server · this
    machine); null = the tab's top. Section ids are append-only: an old link names the same section. */
export type SettingsSection = string;
/** One ask to bring a section of one screen into view: a fresh object per ask, so asking again for the same section
    scrolls again, and an answer or a give-up clears only its own ask. `item` names a declaration inside the section (a
    find-box hit): the scroller brings that row into view and focuses it instead of the section's heading. */
export interface SectionAsk {
  tab: SettingsTab;
  id: SettingsSection;
  item?: string;
}
const [sectionAsk, setSectionAsk] = createSignal<SectionAsk | null>(null);

/** The open ask, until its screen brings the section into view (SettingsDialog's panel) or is left. */
export const settingsSectionAsk = sectionAsk;
/** The section the last openSettings asked for, until that section has scrolled itself into view. */
export const settingsSection = (): SettingsSection | null => sectionAsk()?.id ?? null;
/** Drop the ask: `ask` given, only while it is still the open one. */
export const clearSettingsSection = (ask?: SectionAsk): void => {
  if (!ask || sectionAsk() === ask) setSectionAsk(null);
};
/** Inside an open dialog (a find-box pick): bring one of a screen's sections into view, and the row `item` names
    when the pick was a declaration hit, not a section. */
export const showSettingsSection = (tab: SettingsTab, id: SettingsSection, item?: string): void => {
  setSectionAsk({ tab, id, ...(item ? { item } : {}) });
};

/** Why the last address opened its screen rather than the section it named, for that screen; null = nothing to say. */
const [notice, setNotice] = createSignal<{ tab: SettingsTab; text: string } | null>(null);
export const settingsNotice = notice;
export const clearSettingsNotice = (): void => {
  setNotice(null);
};

/** The tab Settings is open at, or null when it's closed. */
export const settingsOpenAt = openTab;

/** Each openSettings call's tab, a fresh object every call: an open dialog moves to it even when the
    tab asked for is the one it was opened at (the user has since clicked another). */
const [tabAsk, setTabAsk] = createSignal<{ tab: SettingsTab } | null>(null);
export const settingsTabRequest = tabAsk;

/** The project a project-scoped tab (Merge Queue) opens on: the one whose page opened it. Cleared
    on close: a dialog opened from the gear or a command starts on its own picker's choice. */
const [project, setProject] = createSignal<string | null>(null);
export const settingsProject = project;

/** Which part of a profile's editor (§app.settings-dialog/profile-editor) Profiles opens at. */
export type ProfilesPart = "models" | "start";
/** The profile Profiles is asked to open: a joined key or id, else the chat at `subagentSettingsPath`'s, else the default. */
const [profileAsk, setProfileAsk] = createSignal<{ profile?: string; part: ProfilesPart } | null>(null);
export const profilesRequest = profileAsk;
export const clearProfilesRequest = (): void => {
  setProfileAsk(null);
};

/**
 * Open Settings → Profiles on one profile, at its Models part unless `part` says otherwise
 * (§chat.subagent-profiles/settings): the mode menu's gears and Manage Profiles…, the limit row.
 * `profile` is a joined key or id; without it, the chat at `path`'s profile; without either, the
 * default. `chat` is the joined key of the profile in effect for the chat at `path`, when known.
 * `section` "spec" brings the Spec writer's row into view.
 */
export function openProfiles(opts: { profile?: string; path?: string; chat?: string; part?: ProfilesPart; section?: "spec" } = {}): void {
  setSubagentPath(opts.path);
  setChatKey(opts.path ? opts.chat : undefined);
  setProfileAsk({ ...(opts.profile ? { profile: opts.profile } : {}), part: opts.part ?? "models" });
  openSettings("profiles", opts.section ?? null);
}

/** Open Settings at `tab` (General by default), optionally at one of its sections, and for a
    project-scoped tab on one project (its id). Opening it changes nothing else — no mode switch. */
export function openSettings(tab: SettingsTab = "general", at: SettingsSection | null = null, opts: { project?: string; account?: AccountTab; notice?: string } = {}): void {
  setSectionAsk(at === null ? null : { tab, id: at });
  setNotice(opts.notice ? { tab, text: opts.notice } : null);
  setProject(opts.project ?? null);
  setAccountTab(opts.account ?? null);
  setOpenTab(tab);
  setTabAsk({ tab });
}

/**
 * Each screen's sections, as a link may name them: Kit's pages (src/lib/settings-pages/), each hidden or unavailable
 * by Kit's sectionState under the facts the server answers now (lib/settings/read-settings-facts.ts), so a link to a section
 * not shown here opens its screen and says why. The pages carry every declaration, so they stay off the app's first
 * load: they are read, and the facts read again, each time a link names a section (loadSettingsSections), and asking
 * before the first is a mistake. `pages`/`drawn`/`facts` stand in for Kit's pages, kit-drawn.ts and the server's answers in tests.
 */
let pageSections: SectionsOf | null = null;
export async function loadSettingsSections(opts: { pages?: Pages; drawn?: (screen: SettingsTab) => boolean; facts?: SettingsFacts } = {}): Promise<SectionsOf> {
  const [{ PAGES }, { linkSectionsOf }] = await Promise.all([import("./settings-pages"), import("./settings/page-sections")]);
  const facts = opts.facts ?? (await (await import("./settings/read-settings-facts")).readSettingsFacts());
  pageSections = linkSectionsOf(opts.pages ?? PAGES, facts, opts.drawn);
  return pageSections;
}
export const settingsSections: SectionsOf = (screen) => {
  if (!pageSections) throw new Error("Settings sections asked for before loadSettingsSections()");
  return pageSections(screen);
};
/** Whether a hash names a section, so its screen's sections must be read before it can be resolved. */
export const settingsHashNamesSection = (hash: string): boolean => {
  const at = parseSettingsAddress(hash, { accounts: ACCOUNT_TABS });
  return !!at && at.section !== null;
};

/**
 * A Settings address, resolved: `#/settings/<tab>`, `#/settings/<tab>/section/<id>`, a project's queue or a
 * provider's account (lib/settings/address.ts). A section the screen doesn't have opens the screen, with `reason`.
 * A hash that names a section needs loadSettingsSections() first (settingsHashNamesSection).
 */
export function settingsAddressFromHash(hash: string): SettingsAddress | null {
  const at: ResolvedSettingsAddress | null = resolveSettingsAddress(hash, settingsSections, { accounts: ACCOUNT_TABS });
  const tab = tabNamed(at?.screen);
  if (!at || !tab) return null;
  const account = ACCOUNT_TABS.find((t) => t === at.account);
  return { tab, section: at.section, ...(at.project ? { project: at.project } : {}), ...(account ? { account } : {}), ...(at.reason ? { reason: at.reason } : {}) };
}
/**
 * Open Settings where a resolved address points, saying its reason on the screen. Profiles' "spec" goes through
 * openProfiles, as Configure Spec does, since the profile editor answers it only from a profile request.
 */
export function openSettingsAddress(at: SettingsAddress): void {
  if (at.tab === "profiles" && at.section === "spec") {
    openProfiles({ section: "spec" });
    return;
  }
  openSettings(at.tab, at.section, { ...(at.project ? { project: at.project } : {}), ...(at.account ? { account: at.account } : {}), ...(at.reason ? { notice: at.reason } : {}) });
}
/** What a Settings address opens: its tab, a section in it, a project's queue or a provider's account, and why a section link stopped at the screen. */
export interface SettingsAddress {
  tab: SettingsTab;
  section: SettingsSection | null;
  project?: string;
  account?: AccountTab;
  reason?: string;
}

/** `#/settings/<tab>` (a Needs you row of no session, a phone notification's tap), a section in it, a project's
    queue or a provider's account: the tab it opens, else null. */
export function settingsTabFromHash(hash: string): SettingsTab | null {
  return tabNamed(parseSettingsAddress(hash, { accounts: ACCOUNT_TABS })?.screen);
}

/** A tab by its id, the retired Subagents tab's id included: its screen is Profiles now. */
export const tabNamed = (id: string | undefined): SettingsTab | null => (id === "subagents" ? "profiles" : (SETTINGS_TABS.find((t) => t === id) ?? null));

/** `#/settings/merge-queue/<project id>` (the project Settings tab's All settings row): that project, else null. */
export function settingsProjectFromHash(hash: string): string | null {
  return /^#\/settings\/merge-queue\/(prj_[A-Za-z0-9_-]+)$/.exec(hash)?.[1] ?? null;
}

/** `#/settings/accounts/<provider>` (§app.provider-keys/tabs): that provider tab, else null. */
export function settingsAccountFromHash(hash: string): AccountTab | null {
  const m = /^#\/settings\/accounts\/([a-z-]+)$/.exec(hash);
  return ACCOUNT_TABS.find((t) => t === m?.[1]) ?? null;
}

export function closeSettings(): void {
  setTabAsk(null);
  setNotice(null);
  setSubagentPath(undefined);
  setChatKey(undefined);
  setProfileAsk(null);
  setProject(null);
  setAccountTab(null);
  setOpenTab(null);
}
