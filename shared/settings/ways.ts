/**
 * Every way into Settings today: the buttons and links that open a screen (some at a part of it), the addresses
 * (`#/settings/<tab>`, a project's queue, a provider's account) the page and the server's messages carry, the command
 * palette's and the keyboard's entry for each screen, and the Overseer's `settings:<tab>` targets. The rebuilt Settings
 * must keep each one opening what it opens today (Stage 2); shared/settings/ways.test.ts holds this list to the code
 * both ways (every opener call and every address in the code is a way listed here, and each way listed opens what it
 * says), and the parity gate maps each "Ways in" item of today's inventory to one of these (`way:<id>`).
 * Pure: the server, the app and the card toolkit all load it.
 */
import type { Screen } from "./declare";

/**
 * How a way opens Settings. `opener`: a button or link calling the page's opener (src/lib/settings-nav.ts openSettings,
 * openProfiles); `address`: a `#/settings/…` address the page follows (sent by a notification, a project page, a
 * message); `palette` and `key`: the command palette's and the keyboard's entries; `overseer`: a `settings:<tab>` target
 * the Overseer answers; `key-editor`: Change key…, which opens Keyboard recording one action's key.
 */
export const WAY_KINDS = ["opener", "address", "palette", "key", "overseer", "key-editor"] as const;
export type WayKind = (typeof WAY_KINDS)[number];

/**
 * The part of a screen a way opens at, when it opens at one: General's Server, the Overseer's Limits, a profile's Spec
 * writer row, a project's queue, a provider's account, a profile (with the chat it came from), an MCP server's row, an
 * action's key.
 */
export const WAY_PARTS = ["server", "overseer-limits", "spec", "project", "account", "profile", "row", "key"] as const;
export type WayPart = (typeof WAY_PARTS)[number];

export interface WayIn {
  /** Append only: lowercase words split by dots or hyphens. */
  id: string;
  kind: WayKind;
  /** What it is, in a few words. */
  label: string;
  /** The screens it opens; "any": the one it names (an address, an entry per screen). */
  opens: readonly (Screen | "any")[];
  at?: readonly WayPart[];
  /** The modules that hold it, by path from the repo root. */
  by: readonly string[];
}

const way = (w: WayIn): WayIn => w;

export const WAYS: readonly WayIn[] = [
  way({ id: "gear", kind: "opener", label: "The app's Settings gear", opens: ["general"], by: ["src/App.tsx"] }),
  way({ id: "keys.settings", kind: "key", label: "The Settings and Go to Settings keys", opens: ["general"], by: ["src/commands/app-keys.ts"] }),
  way({ id: "keys.tabs", kind: "key", label: "An assignable key per screen", opens: ["any"], by: ["src/commands/app-keys.ts", "src/commands/keys.ts"] }),
  way({ id: "palette.settings", kind: "palette", label: "The palette's Settings", opens: ["general"], by: ["src/components/CommandPalette.tsx"] }),
  way({ id: "palette.tabs", kind: "palette", label: "The palette's entry per screen", opens: ["any"], by: ["src/components/CommandPalette.tsx"] }),
  way({ id: "palette.change-key", kind: "key-editor", label: "The palette's Change key…", opens: ["keyboard"], at: ["key"], by: ["src/components/CommandPalette.tsx"] }),
  way({ id: "key-editor", kind: "key-editor", label: "Change key… from the shortcut sheet and the palette", opens: ["keyboard"], at: ["key"], by: ["src/lib/keyboard-sets.ts", "src/components/ShortcutSheet.tsx"] }),
  way({
    id: "address.tab",
    kind: "address",
    label: "#/settings/<tab>, from Needs you, links, notifications and project pages",
    opens: ["any"],
    by: ["src/App.tsx", "src/lib/settings-nav.ts", "src/lib/settings/address.ts", "server/outreach/health.ts", "server/project-settings.ts"],
  }),
  way({ id: "address.section", kind: "address", label: "#/settings/<tab>/section/<id>, a section of a screen", opens: ["any"], by: ["src/App.tsx", "src/lib/settings-nav.ts", "src/lib/settings/address.ts"] }),
  way({ id: "address.subagents", kind: "address", label: "The retired Subagents tab's address, Profiles now", opens: ["profiles"], by: ["src/lib/settings-nav.ts", "src/lib/settings/address.ts"] }),
  way({ id: "address.merge-queue-project", kind: "address", label: "#/settings/merge-queue/<project>", opens: ["merge-queue"], at: ["project"], by: ["src/lib/settings-nav.ts", "src/lib/settings/address.ts", "server/project-settings.ts"] }),
  way({ id: "address.accounts-provider", kind: "address", label: "#/settings/accounts/<provider>", opens: ["accounts"], at: ["account"], by: ["src/lib/settings-nav.ts", "src/lib/settings/address.ts", "src/components/ModelsSettings.tsx"] }),
  way({ id: "overseer.navigate", kind: "overseer", label: "The Overseer's settings:<tab> targets", opens: ["any"], at: ["spec"], by: ["src/lib/overseer.ts", "server/overseer-tools.ts"] }),
  way({ id: "owner-card.assistant", kind: "address", label: "An owner card's assistant link with no default model", opens: ["organizations"], by: ["src/components/OwnerCardAssistant.tsx"] }),
  way({ id: "provider-keys", kind: "opener", label: "Provider keys' links to Mesh and Models", opens: ["mesh", "models"], by: ["src/lib/accounts-key-row.tsx", "src/lib/accounts-part-fireworks.tsx"] }),
  way({ id: "merge-queue-summary", kind: "opener", label: "A project's queue summary", opens: ["merge-queue"], at: ["project"], by: ["src/components/settings/MergeQueueSummary.tsx"] }),
  way({ id: "connect-account", kind: "opener", label: "An account connection card", opens: ["accounts"], at: ["account"], by: ["src/components/ConnectAccountCard.tsx"] }),
  way({ id: "blocked-send", kind: "opener", label: "A chat's send blocked for its account", opens: ["accounts"], at: ["account"], by: ["src/components/ChatView.tsx"] }),
  way({ id: "opens-at", kind: "opener", label: "Sharing's setup and Off links", opens: ["public-links"], by: ["src/components/OpensAt.tsx"] }),
  way({ id: "links-banner", kind: "opener", label: "The broken links banner", opens: ["public-links"], by: ["src/components/LinksBanner.tsx"] }),
  way({ id: "overseer-card", kind: "opener", label: "An Overseer card", opens: ["overseer"], by: ["src/components/OverseerCards.tsx"] }),
  way({ id: "mcp-link", kind: "opener", label: "An MCP note's link to this computer's server", opens: ["mcp-servers"], at: ["row"], by: ["src/lib/mcp-link.ts"] }),
  way({ id: "fireworks", kind: "opener", label: "Fireworks' model list and key problems", opens: ["accounts", "models"], at: ["account"], by: ["src/components/FireworksModels.tsx", "src/lib/models-draft.ts"] }),
  way({ id: "composer.memory", kind: "opener", label: "The composer's memory status", opens: ["memory"], by: ["src/components/Composer.tsx"] }),
  way({ id: "overseer-limits", kind: "opener", label: "The composer's Overseer limits and the Overseer's About", opens: ["overseer"], at: ["overseer-limits"], by: ["src/components/Composer.tsx", "src/components/OverseerAbout.tsx"] }),
  way({ id: "profile-picker", kind: "opener", label: "The profile picker", opens: ["profiles"], at: ["profile"], by: ["src/components/ProfilePicker.tsx"] }),
  way({ id: "profile-chip", kind: "opener", label: "A session's profile chip", opens: ["profiles"], by: ["src/components/ProfileChip.tsx"] }),
  way({ id: "mode-menu", kind: "opener", label: "The mode menu's gears", opens: ["profiles"], at: ["profile", "spec"], by: ["src/components/ModeMenu.tsx"] }),
  way({ id: "subagent-limit", kind: "opener", label: "A helper limit row", opens: ["profiles"], at: ["profile"], by: ["src/components/SubagentLimitRow.tsx"] }),
  way({ id: "usage", kind: "opener", label: "The usage page", opens: ["accounts"], at: ["account"], by: ["src/components/UsageView.tsx"] }),
  way({ id: "composer-menu", kind: "opener", label: "The composer's login menu", opens: ["accounts"], at: ["account"], by: ["src/components/ComposerMenu.tsx"] }),
  way({ id: "mesh.login", kind: "opener", label: "The mesh's login status", opens: ["accounts"], at: ["account"], by: ["src/components/MeshView.tsx"] }),
  way({ id: "mesh.page", kind: "opener", label: "The Mesh page and a host's details", opens: ["mesh"], by: ["src/components/MeshView.tsx"] }),
  way({ id: "settings.update", kind: "opener", label: "Extensions' update action, to General's Server", opens: ["general"], at: ["server"], by: ["src/components/SettingsDialog.tsx"] }),
  way({ id: "extension-page", kind: "opener", label: "An extension page's empty action", opens: ["extensions"], by: ["src/components/ExtensionView.tsx"] }),
  way({ id: "send-on-whatsapp", kind: "opener", label: "Send on WhatsApp", opens: ["outreach"], by: ["src/components/SendOnWhatsApp.tsx"] }),
  way({ id: "baton-strip", kind: "opener", label: "The hand-off strip", opens: ["public-links"], by: ["src/components/BatonStrip.tsx"] }),
  way({ id: "share-sheet", kind: "opener", label: "The share sheet", opens: ["public-links"], by: ["src/components/ShareSheet.tsx"] }),
  way({ id: "share-page", kind: "opener", label: "The share page", opens: ["public-links"], by: ["src/components/SharePage.tsx"] }),
  way({ id: "experimental.account", kind: "opener", label: "Experimental's Antigravity Account link", opens: ["accounts"], at: ["account"], by: ["src/lib/experimental-account-link.ts"] }),
];

export const wayOf = (id: string): WayIn | undefined => WAYS.find((w) => w.id === id);
