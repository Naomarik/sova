import { createSignal } from "solid-js";

/**
 * Which Settings tab is open, app-wide; null = the dialog is closed. A module signal rather than
 * App state so a control deep in a pane — the mode menu's "Configure Delegate" — can open Settings
 * straight at the screen it's about, without threading a callback through every pane between.
 */
export const SETTINGS_TABS = ["general", "models", "accounts", "mcp-servers", "search", "extensions", "alignment", "profiles", "overseer", "notifications", "decisions", "summaries", "memory", "organizations", "merge-queue", "themes", "keyboard", "mesh", "public-links", "outreach", "voice", "experimental"] as const;
export type SettingsTab = (typeof SETTINGS_TABS)[number];
/** Each tab's name as the rail says it (SettingsDialog's TABS; settings-nav.test.ts holds the two
    together): for places that list Settings' tabs without loading the dialog, as the command palette. */
export const SETTINGS_TAB_LABEL: Record<SettingsTab, string> = {
  general: "General",
  models: "Models",
  accounts: "Accounts",
  "mcp-servers": "MCP Servers",
  search: "Search",
  extensions: "Extensions",
  alignment: "Alignment",
  profiles: "Profiles",
  overseer: "Overseer",
  notifications: "Notifications",
  decisions: "Decisions",
  summaries: "Summaries",
  memory: "Memory",
  organizations: "Organizations",
  "merge-queue": "Merge Queue",
  themes: "Themes",
  keyboard: "Keyboard",
  mesh: "Mesh",
  "public-links": "Public links",
  outreach: "Outreach",
  voice: "Voice",
  experimental: "Experimental",
};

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

/** A section inside a tab to bring into view once it renders ("spec": Profiles → Models → Spec writer;
    "overseer-limits": Overseer → Limits; "server": General → Server · this machine); null = the tab's top. */
export type SettingsSection = "spec" | "overseer-limits" | "server";
const [section, setSection] = createSignal<SettingsSection | null>(null);

/** The section the last openSettings asked for, until that section has scrolled itself into view. */
export const settingsSection = section;
export const clearSettingsSection = (): void => {
  setSection(null);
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
export function openSettings(tab: SettingsTab = "general", at: SettingsSection | null = null, opts: { project?: string; account?: AccountTab } = {}): void {
  setSection(at);
  setProject(opts.project ?? null);
  setAccountTab(opts.account ?? null);
  setOpenTab(tab);
  setTabAsk({ tab });
}

/** `#/settings/<tab>` (a Needs you row of no session, a phone notification's tap): the tab it names, else null. */
export function settingsTabFromHash(hash: string): SettingsTab | null {
  const m = /^#\/settings\/([a-z-]+)$/.exec(hash);
  if (!m && settingsProjectFromHash(hash)) return "merge-queue";
  if (!m && settingsAccountFromHash(hash)) return "accounts";
  return tabNamed(m?.[1]);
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
  setSubagentPath(undefined);
  setChatKey(undefined);
  setProfileAsk(null);
  setProject(null);
  setAccountTab(null);
  setOpenTab(null);
}
