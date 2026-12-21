/**
 * Settings' screens and the one name each goes by, for the page and the server alike: the rail, every
 * screen's title, and every "Settings → Name" a screen, a message or the Overseer prints come from
 * this table, so a rename is one line. Pure and import-free: the server imports it.
 *
 * The ids are the screens' addresses (`#/settings/<id>`) and never change; the order is the ids'
 * own (shared/settings/declare.ts SCREENS is the same list), not the rail's, which groups them
 * (src/lib/settings/pages).
 */
export const SETTINGS_TABS = ["general", "models", "accounts", "mcp-servers", "search", "extensions", "alignment", "profiles", "overseer", "notifications", "decisions", "summaries", "memory", "organizations", "merge-queue", "themes", "keyboard", "mesh", "public-links", "outreach", "voice", "experimental"] as const;
export type SettingsTab = (typeof SETTINGS_TABS)[number];

/** Each screen's name, as the rail, its title and every "Settings → Name" say it. */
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
  organizations: "Hand-off defaults",
  "merge-queue": "Merge Queue",
  themes: "Themes",
  keyboard: "Keyboard",
  mesh: "Mesh",
  "public-links": "Public links",
  outreach: "Outreach",
  voice: "Voice",
  experimental: "Experimental",
};

/** "Settings → <the screen's name>": the one way any text names a Settings screen. */
export const settingsPath = (tab: SettingsTab): string => `Settings → ${SETTINGS_TAB_LABEL[tab]}`;
