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
    Promise.all([import("../GeneralSettings"), import("../../../shared/settings/general")]).then(([m, d]) => ({ view: () => <m.GeneralPanel />, decls: own(d.GENERAL) })),
  models: () =>
    Promise.all([import("../ModelsSettings"), import("../../../shared/settings/models")]).then(([m, d]) => ({ view: () => <m.ModelsPanel />, decls: own(d.MODELS) })),
  // The logins and their standing are read when it opens, and closing Settings cancels a sign-in still waiting for its code.
  accounts: () =>
    Promise.all([import("./AccountsScreen"), import("../../../shared/settings/accounts"), import("../../lib/settings-pages/accounts")]).then(([m, d, p]) => ({
      view: () => <m.AccountsScreen />,
      decls: own(d.ACCOUNTS),
      ...(kitDraws("accounts") ? { placed: placedSettings(p.PAGE) } : {}),
    })),
  // It reads its servers while it shows, and saves on its own.
  "mcp-servers": () =>
    Promise.all([import("../McpSettings"), import("../../../shared/settings/mcp-servers")]).then(([m, d]) => ({ view: () => <m.McpSettingsSection />, decls: own(d.MCP_SERVERS) })),
  // It reads the search standing while it shows, and saves on its own.
  search: () =>
    Promise.all([import("../SearchSettings"), import("../../../shared/settings/search")]).then(([m, d]) => ({ view: () => <m.SearchSettingsSection />, decls: own(d.SEARCH) })),
  // The same: it reads its list while it shows, and saves on its own.
  extensions: () =>
    Promise.all([import("../ExtensionsSettings"), import("../../../shared/settings/extensions")]).then(([m, d]) => ({
      view: (ctx) => <m.ExtensionsSettingsSection onOpenServer={ctx.openGeneralServer} />,
      decls: own(d.EXTENSIONS),
    })),
  // Both of its stores are read when it opens. Its page rides with the chunk, placing its settings for the head.
  alignment: () =>
    Promise.all([import("../AlignmentSettings"), import("../../../shared/settings/alignment"), import("../../lib/settings-pages/alignment")]).then(([m, d, p]) => ({
      view: () => <m.AlignmentSettings />,
      decls: own(d.ALIGNMENT),
      ...(kitDraws("alignment") ? { placed: placedSettings(p.PAGE) } : {}),
    })),
  // The backend discovery (a Claude Code CLI call) for its Models part runs when the tab opens, not with the dialog.
  profiles: () =>
    Promise.all([import("../ProfilesSettings"), import("../../../shared/settings/profiles")]).then(([m, d]) => ({
      view: (ctx) => <m.ProfilesSettingsSection cwd={ctx.cwd} chatPath={ctx.chatPath} />,
      decls: own(d.PROFILES),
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
    Promise.all([import("../PushSettings"), import("../../../shared/settings/notifications")]).then(([m, d]) => ({ view: () => <m.PushSettingsSection />, decls: own(d.NOTIFICATIONS) })),
  // Like Profiles: it asks the same backend discovery.
  decisions: () =>
    Promise.all([import("../DecisionSettings"), import("../../../shared/settings/decisions")]).then(([m, d]) => ({ view: () => <m.DecisionSettingsSection />, decls: own(d.DECISIONS) })),
  summaries: () =>
    Promise.all([import("../SummarizerSettings"), import("../SessionTitleSettings"), import("../../../shared/settings/summaries")]).then(([m, t, d]) => ({
      view: () => (
        <>
          <m.SummarizerSettingsSection />
          <t.SessionTitleSettingsSection />
        </>
      ),
      decls: own(d.SUMMARIES),
    })),
  memory: () =>
    Promise.all([import("../MemorySettings"), import("../../../shared/settings/memory")]).then(([m, d]) => ({ view: () => <m.MemorySettingsSection />, decls: own(d.MEMORY) })),
  organizations: () =>
    Promise.all([import("../BatonSettings"), import("../../../shared/settings/organizations")]).then(([m, d]) => ({ view: () => <m.BatonSettingsSection />, decls: own(d.ORGANIZATIONS) })),
  // The project's queue is read when it opens.
  "merge-queue": () =>
    Promise.all([import("./MergeQueueSettings"), import("../../../shared/settings/merge-queue")]).then(([m, d]) => ({
      view: () => <m.MergeQueueSettingsSection project={settingsProject()} />,
      decls: own(d.MERGE_QUEUE),
    })),
  // The themes poll starts when this tab opens and stops with it, the lifecycle the settings dialog spec asks for.
  themes: () =>
    Promise.all([import("../ThemesSettings"), import("../../../shared/settings/themes")]).then(([m, d]) => ({ view: () => <m.ThemesPanel />, decls: own(d.THEMES) })),
  // The keyboard sets are read again when it opens (lib/keyboard-sets).
  keyboard: () =>
    Promise.all([import("../KeyboardSettings"), import("../../../shared/settings/keyboard")]).then(([m, d]) => ({ view: () => <m.KeyboardSettingsSection />, decls: own(d.KEYBOARD) })),
  // The mesh settings are read when the tab opens.
  mesh: () =>
    Promise.all([import("../MeshSettings"), import("../../../shared/settings/mesh"), import("../../lib/settings-pages/mesh")]).then(([m, d, p]) => ({
      view: () => <m.MeshSettingsSection />,
      decls: own(d.MESH),
      ...(kitDraws("mesh") ? { placed: placedSettings(p.PAGE) } : {}),
    })),
  // The setting is read when the tab opens. Not a mesh tab: a host that is its own gateway works with the mesh off.
  "public-links": () =>
    Promise.all([import("../PublicLinksSettings"), import("../../../shared/settings/public-links")]).then(([m, d]) => ({
      view: () => <m.PublicLinksSettingsSection />,
      decls: own(d.PUBLIC_LINKS),
    })),
  outreach: () =>
    Promise.all([import("../OutreachSettings"), import("../../../shared/settings/outreach")]).then(([m, d]) => ({ view: () => <m.OutreachSettingsSection />, decls: own(d.OUTREACH) })),
  // The voice status polls while it's open (every second while setup runs), and stops with it.
  voice: () =>
    Promise.all([import("../VoiceSetup"), import("../../../shared/settings/voice")]).then(([m, d]) => ({ view: () => <m.VoiceSettingsSection />, decls: own(d.VOICE) })),
  // The settings are read when the tab opens.
  experimental: () =>
    Promise.all([import("../ExperimentalSettings"), import("../../../shared/settings/experimental")]).then(([m, d]) => ({ view: () => <m.ExperimentalPanel />, decls: own(d.EXPERIMENTAL) })),
};

/** The screens' chunks, each loaded once; a failed one loads afresh on the next ask (Try Again, a hover). */
export const screenChunks = chunkCache(SCREEN_CHUNKS);
