import type { JSX } from "solid-js";
import type { Decl } from "../../../shared/settings/declare";
import { settingsProject, type SettingsTab } from "../../lib/settings-nav";
import { chunkCache } from "../../lib/settings/chunk-cache";
import { kitDraws } from "../../lib/settings/kit-drawn";
import { placedSettings } from "../../lib/settings/screen-scope";

/** What a screen's panel may need from the dialog around it. */
export interface ScreenContext {
  /** The open session's folder: Profiles lists its project's. */
  cwd: string | null;
  /** The open session on this computer: Profiles marks its profile This chat. */
  chatPath: string | null;
  /** Extensions' link to General → Server. */
  openGeneralServer(): void;
}

/** One screen's chunk: its panel, and its own declarations, which the head's where-and-save words read. */
export interface ScreenChunk {
  view(ctx: ScreenContext): JSX.Element;
  decls: readonly Decl[];
  /** The setting ids its page places, for a screen the kit draws (the head speaks only for the settings the screen
      draws); absent when the screen is still drawn by hand, whose page places nothing. */
  placed?: ReadonlySet<string>;
}

const own = (declared: Record<string, Decl>): readonly Decl[] => Object.values(declared);

/**
 * Each screen's panel as a chunk of its own, loaded when its tab first opens (or its rail row is hovered or
 * focused, or it is the open tab's neighbour), with the screen's own declarations (shared/settings/<screen>.ts,
 * never the index: a screen's chunk carries only its own). Each panel is mounted only while its tab is open;
 * each comment says what that starts.
 */
export const SCREEN_CHUNKS: Readonly<Record<SettingsTab, () => Promise<ScreenChunk>>> = {
  general: () =>
    Promise.all([import("../GeneralSettings"), import("../../../shared/settings/general"), import("../../lib/settings-pages/general")]).then(([m, d, p]) => ({ view: () => <m.GeneralPanel />, decls: own(d.GENERAL), ...(kitDraws("general") ? { placed: placedSettings(p.PAGE) } : {}) })),
  models: () =>
    Promise.all([import("../ModelsSettings"), import("../../../shared/settings/models"), import("../../lib/settings-pages/models")]).then(([m, d, p]) => ({ view: () => <m.ModelsPanel />, decls: own(d.MODELS), ...(kitDraws("models") ? { placed: placedSettings(p.PAGE) } : {}) })),
  // The logins and their standing are read when it opens, and closing Settings cancels a sign-in still waiting for its code.
  accounts: () =>
    Promise.all([import("./AccountsScreen"), import("../../../shared/settings/accounts"), import("../../lib/settings-pages/accounts")]).then(([m, d, p]) => ({
      view: () => <m.AccountsScreen />,
      decls: own(d.ACCOUNTS),
      ...(kitDraws("accounts") ? { placed: placedSettings(p.PAGE) } : {}),
    })),
  // It reads its servers while it shows, and saves on its own.
  "mcp-servers": () =>
    Promise.all([import("../McpSettings"), import("../../../shared/settings/mcp-servers"), import("../../lib/settings-pages/mcp-servers")]).then(([m, d, p]) => ({ view: () => <m.McpSettingsSection />, decls: own(d.MCP_SERVERS), ...(kitDraws("mcp-servers") ? { placed: placedSettings(p.PAGE) } : {}) })),
  // It reads the search standing while it shows, and saves on its own.
  search: () =>
    Promise.all([import("../SearchSettings"), import("../../../shared/settings/search"), import("../../lib/settings-pages/search")]).then(([m, d, p]) => ({ view: () => <m.SearchSettings />, decls: own(d.SEARCH), ...(kitDraws("search") ? { placed: placedSettings(p.PAGE) } : {}) })),
  // The same: it reads its list while it shows, and saves on its own.
  extensions: () =>
    Promise.all([import("../ExtensionsSettings"), import("../../../shared/settings/extensions"), import("../../lib/settings-pages/extensions")]).then(([m, d, p]) => ({
      view: (ctx) => <m.ExtensionsSettingsSection onOpenServer={ctx.openGeneralServer} />,
      decls: own(d.EXTENSIONS), ...(kitDraws("extensions") ? { placed: placedSettings(p.PAGE) } : {}) })),
  // Both of its stores are read when it opens. Its page rides with the chunk, placing its settings for the head.
  alignment: () =>
    Promise.all([import("../AlignmentSettings"), import("../../../shared/settings/alignment"), import("../../lib/settings-pages/alignment")]).then(([m, d, p]) => ({
      view: () => <m.AlignmentSettings />,
      decls: own(d.ALIGNMENT),
      ...(kitDraws("alignment") ? { placed: placedSettings(p.PAGE) } : {}),
    })),
  // The backend discovery (a Claude Code CLI call) for its Models part runs when the tab opens, not with the dialog.
  profiles: () =>
    Promise.all([import("../ProfilesSettings"), import("../../../shared/settings/profiles"), import("../../lib/settings-pages/profiles")]).then(([m, d, p]) => ({
      view: (ctx) => <m.ProfilesSettingsSection cwd={ctx.cwd} chatPath={ctx.chatPath} />,
      decls: own(d.PROFILES),
      ...(kitDraws("profiles") ? { placed: placedSettings(p.PAGE) } : {}),
    })),
  // Its page rides with the chunk (placeholder while drawn by hand): once the kit draws Overseer, the head reads what the page places.
  overseer: () =>
    Promise.all([import("../OverseerSettings"), import("../../../shared/settings/overseer"), import("../../lib/settings-pages/overseer")]).then(([m, d, p]) => ({
      view: () => <m.OverseerSettingsSection />,
      decls: own(d.OVERSEER),
      ...(kitDraws("overseer") ? { placed: placedSettings(p.PAGE) } : {}),
    })),
  // The devices and settings are read when it opens.
  notifications: () =>
    Promise.all([import("../NotificationsSettings"), import("../../../shared/settings/notifications"), import("../../lib/settings-pages/notifications")]).then(([m, d, p]) => ({ view: () => <m.NotificationsSettings />, decls: own(d.NOTIFICATIONS), ...(kitDraws("notifications") ? { placed: placedSettings(p.PAGE) } : {}) })),
  // Like Profiles: it asks the same backend discovery.
  decisions: () =>
    Promise.all([import("../DecisionSettings"), import("../../../shared/settings/decisions"), import("../../lib/settings-pages/decisions")]).then(([m, d, p]) => ({ view: () => <m.DecisionSettingsSection />, decls: own(d.DECISIONS), ...(kitDraws("decisions") ? { placed: placedSettings(p.PAGE) } : {}) })),
  // Both of its stores are read when it opens.
  summaries: () =>
    Promise.all([import("../SummariesSettings"), import("../../../shared/settings/summaries"), import("../../lib/settings-pages/summaries")]).then(([m, d, p]) => ({ view: () => <m.SummariesSettings />, decls: own(d.SUMMARIES), ...(kitDraws("summaries") ? { placed: placedSettings(p.PAGE) } : {}) })),
  memory: () =>
    Promise.all([import("../MemorySettings"), import("../../../shared/settings/memory"), import("../../lib/settings-pages/memory")]).then(([m, d, p]) => ({ view: () => <m.MemorySettings />, decls: own(d.MEMORY), ...(kitDraws("memory") ? { placed: placedSettings(p.PAGE) } : {}) })),
  organizations: () =>
    Promise.all([import("../BatonSettings"), import("../../../shared/settings/organizations"), import("../../lib/settings-pages/organizations")]).then(([m, d, p]) => ({ view: () => <m.BatonSettingsSection />, decls: own(d.ORGANIZATIONS), ...(kitDraws("organizations") ? { placed: placedSettings(p.PAGE) } : {}) })),
  // The project's queue is read when it opens.
  "merge-queue": () =>
    Promise.all([import("../MergeQueueSettings"), import("../../../shared/settings/merge-queue"), import("../../lib/settings-pages/merge-queue")]).then(([m, d, p]) => ({
      view: () => <m.MergeQueueSettingsSection project={settingsProject()} />,
      decls: own(d.MERGE_QUEUE), ...(kitDraws("merge-queue") ? { placed: placedSettings(p.PAGE) } : {}) })),
  // The themes poll starts when this tab opens and stops with it, the lifecycle the settings dialog spec asks for.
  themes: () =>
    Promise.all([import("../ThemesSettings"), import("../../../shared/settings/themes"), import("../../lib/settings-pages/themes")]).then(([m, d, p]) => ({ view: () => <m.ThemesPanel />, decls: own(d.THEMES), ...(kitDraws("themes") ? { placed: placedSettings(p.PAGE) } : {}) })),
  // The keyboard sets are read again when it opens (lib/keyboard-sets).
  keyboard: () =>
    Promise.all([import("../KeyboardSettings"), import("../../../shared/settings/keyboard"), import("../../lib/settings-pages/keyboard")]).then(([m, d, p]) => ({ view: () => <m.KeyboardSettingsSection />, decls: own(d.KEYBOARD), ...(kitDraws("keyboard") ? { placed: placedSettings(p.PAGE) } : {}) })),
  // The mesh settings are read when the tab opens.
  mesh: () =>
    Promise.all([import("../MeshSettings"), import("../../../shared/settings/mesh"), import("../../lib/settings-pages/mesh")]).then(([m, d, p]) => ({ view: () => <m.MeshSettingsSection />, decls: own(d.MESH), ...(kitDraws("mesh") ? { placed: placedSettings(p.PAGE) } : {}) })),
  // The setting is read when the tab opens. Not a mesh tab: a host that is its own gateway works with the mesh off.
  "public-links": () =>
    Promise.all([import("../PublicLinksSettings"), import("../../../shared/settings/public-links"), import("../../lib/settings-pages/public-links")]).then(([m, d, p]) => ({
      view: () => <m.PublicLinksSettingsSection />,
      decls: own(d.PUBLIC_LINKS), ...(kitDraws("public-links") ? { placed: placedSettings(p.PAGE) } : {}) })),
  outreach: () =>
    Promise.all([import("../OutreachSettings"), import("../../../shared/settings/outreach"), import("../../lib/settings-pages/outreach")]).then(([m, d, p]) => ({ view: () => <m.OutreachSettingsSection />, decls: own(d.OUTREACH), ...(kitDraws("outreach") ? { placed: placedSettings(p.PAGE) } : {}) })),
  // The voice status polls while it's open (every second while setup runs), and stops with it.
  voice: () =>
    Promise.all([import("../VoiceSetup"), import("../../../shared/settings/voice"), import("../../lib/settings-pages/voice")]).then(([m, d, p]) => ({ view: () => <m.VoiceSettingsSection />, decls: own(d.VOICE), ...(kitDraws("voice") ? { placed: placedSettings(p.PAGE) } : {}) })),
  // The settings are read when the tab opens.
  experimental: () =>
    Promise.all([import("../ExperimentalSettings"), import("../../../shared/settings/experimental"), import("../../lib/settings-pages/experimental")]).then(([m, d, p]) => ({ view: () => <m.ExperimentalSettings />, decls: own(d.EXPERIMENTAL), ...(kitDraws("experimental") ? { placed: placedSettings(p.PAGE) } : {}) })),
};

/** The screens' chunks, each loaded once; a failed one loads afresh on the next ask (Try Again, a hover). */
export const screenChunks = chunkCache(SCREEN_CHUNKS);
