/**
 * Where Settings' values are kept: every store a declaration names (shared/settings/declare.ts), with its
 * file, the one module that opens it (its owner), and the sync document that carries it to other
 * computers, if one does. Where a setting lives on screen ("This computer", "Project file", …) is its
 * store's `place`, never typed on the setting itself. Today's stores and formats are kept exactly as
 * they are: this list describes them, it opens nothing.
 *
 * `internal` names the keys an owner keeps for itself (a file's `version`), neither a setting nor retired.
 * Pure: the server, the app and the card toolkit all load it.
 */
import type { SyncCategory } from "../protocol";

/**
 * Where a store lives. `browser`: this browser only; `computer`: this computer, shared by every browser
 * that opens Sova here; `host`: this Sova host (a computer that may be one of several in a mesh);
 * `project-file`: a project's own committed file; `per-project`: kept by Sova for one project.
 */
export const PLACES = {
  browser: "This browser",
  computer: "This computer",
  host: "This host",
  "project-file": "Project file",
  "per-project": "Per project",
} as const;
export type Place = keyof typeof PLACES;
export type { SyncCategory };

export interface Store {
  /** The file, under the agent dir (`~a/`), Sova's state dir (`~s/`), a project (`<project>/`), or a browser key (`browser:`). */
  file: string;
  place: Place;
  /** The module that reads and writes it: the only code that opens it. */
  owner: string;
  /** What carries it to other computers: Mesh's sync category (Settings → Mesh, Keep in sync) and its document; none: it stays here. */
  sync?: { category: SyncCategory; doc: string };
  /** Keys the owner keeps for itself, never a setting (a format version). */
  internal?: readonly string[];
  /** A shared file's keys that are the person's own and that Settings doesn't show (an extension's other settings): kept byte for byte, never a setting. */
  foreign?: readonly string[];
  /** It holds one value, not a document of keys: its one setting's key is "" (a secret file). */
  single?: true;
  /**
   * Not a store of settings: a file written only to match a declared setting (an older default file kept equal to the
   * chosen default), by the module named. Its keys are these, and every module that reads it is one of that
   * setting's places (server/settings-readers.test.ts), so a new key or a new reader is caught all the same.
   */
  mirror?: { of: string; keys: readonly string[]; by: string; write: string };
  /**
   * Kept here for every browser that opens Sova, and acted on only by those pages (the keyboard sets: each page puts
   * its keys in force): why. Only such a store's settings may name this browser's page as their only place
   * (shared/settings/declare.ts); every other store kept off the browser names what in Sova acts on it.
   */
  pagesOnly?: string;
  /** Values the whole document must hold to be read at all (`version: 1`); otherwise every setting in it reads as unset. */
  requires?: Readonly<Record<string, unknown>>;
}

const s = (store: Store): Store => store;

export const STORES = {
  decisions: s({ file: "~s/decisions.json", place: "host", owner: "server/decide-settings.ts", internal: ["version"], requires: { version: 1 } }),
  "decisions-key": s({ file: "~s/secrets/jev-key", place: "host", owner: "server/decide-secret.ts", single: true }),
  baton: s({ file: "~s/baton-settings.json", place: "host", owner: "server/baton-settings.ts" }),
  web: s({ file: "~s/settings.json", place: "host", owner: "server/web-settings.ts", sync: { category: "settings", doc: "settings:sova/settings.json" }, internal: ["version"], requires: { version: 1 } }),
  overseer: s({ file: "~s/overseer.json", place: "host", owner: "server/overseer-store.ts", internal: ["version"] }),
  "overseer-notes": s({ file: "~s/overseer-notes.md", place: "host", owner: "server/overseer-store.ts", single: true }),
  // pi-config's topic-outline extension's file, shared with pi in the terminal: Settings writes only `summarizers`;
  // the extension's other keys (and each entry's timeout and budget) are the person's, kept exactly as they are.
  "topic-outline": s({ file: "~a/topic-outline.json", place: "computer", owner: "pi-config/extensions/topic-outline/config.ts", foreign: ["trigger", "limits", "claudeBin", "shareWithSessions", "shareLastHeading"] }),
  "session-titles": s({ file: "~s/session-titles-settings.json", place: "host", owner: "server/session-titles-settings.ts", internal: ["version"], requires: { version: 1 } }),
  align: s({ file: "~a/mode-align.json", place: "computer", owner: "server/align-settings.ts", sync: { category: "settings", doc: "settings:mode-align.json" }, internal: ["version"], requires: { version: 1 } }),
  "team-briefing": s({ file: "~a/team-briefing.json", place: "computer", owner: "pi-config/extensions/subagents/briefing.ts", internal: ["version"], requires: { version: 1 } }),
  "align-worker-card": s({ file: "~a/align-worker-card.json", place: "computer", owner: "pi-config/extensions/mode/align-worker-card.ts", internal: ["version"], requires: { version: 1 } }),
  push: s({ file: "~s/push.json", place: "host", owner: "server/push-store.ts", internal: ["version"] }),
  "push-devices": s({ file: "~s/push-subscriptions.json", place: "host", owner: "server/push-store.ts" }),
  "model-policy": s({ file: "~a/model-policy.json", place: "computer", owner: "server/model-policy.ts", sync: { category: "settings", doc: "settings:model-policy.json" }, internal: ["version"], requires: { version: 1 } }),
  "provider-limits": s({ file: "~a/provider-limits.json", place: "computer", owner: "pi-config/extensions/provider-limits/gate.ts", sync: { category: "settings", doc: "settings:provider-limits.json" }, internal: ["version"], requires: { version: 1 } }),
  memory: s({ file: "~a/mode-memory.json", place: "computer", owner: "server/memory/settings.ts", internal: ["version"] }),
  "project-overseer": s({ file: "<workspace>/projects/<project>/overseer/overseer.json", place: "per-project", owner: "server/project-overseer-store.ts" }),
  // Your profiles' session half ("Yours"), synced whole only with peers also granted sessions (a first message runs there).
  "session-profiles": s({ file: "~s/session-profiles.json", place: "host", owner: "server/profiles-store.ts", sync: { category: "settings", doc: "settings:sova/session-profiles.json" }, internal: ["version"], requires: { version: 1 } }),
  // The helper library, pi-config's subagents extension's file, merged profile by profile by Mesh.
  "subagent-profiles": s({ file: "~a/subagent-profiles.json", place: "computer", owner: "pi-config/extensions/subagents/subagent-profiles.ts", sync: { category: "settings", doc: "settings:subagent-profiles.json" }, internal: ["version"], requires: { version: 1 } }),
  // This computer's default profile, never synced; choosing one also keeps the older default files written to match.
  "default-profile": s({ file: "~s/default-profile.json", place: "host", owner: "server/default-profile.ts", internal: ["version"], requires: { version: 1 } }),
  "profile-hidden": s({ file: "~s/profile-hidden.json", place: "host", owner: "server/profile-sources.ts", internal: ["version"], requires: { version: 1 } }),
  // A project's own definition, read from its target branch's head (never the working tree), whole and strictly: one
  // value it refuses and the queue reads no definition. Settings → Merge Queue keeps a few of its `merge` keys; every
  // other key is the project's own, shown at most as a fact.
  "merge-def": s({
    file: "<project>/.sova/project.json",
    place: "project-file",
    owner: "shared/project-contract.ts",
    internal: ["version"],
    requires: { version: 1 },
    foreign: ["slots", "host", "setup", "data", "services", "open", "hooks", "test", "share", "deploy", "sources", "release", "merge.target", "merge.install", "merge.request", "merge.rules", "merge.remote", "merge.reviewFixes", "merge.regenerate"],
  }),
  // This computer's own choices for one project's queue, beside its records (`<project key>`: the main checkout's).
  "merge-queue-switch": s({ file: "~s/merge-queue/<project key>/switch.json", place: "host", owner: "server/merge-queue/switch.ts", internal: ["v", "at"], requires: { v: 1 } }),
  "merge-queue-strategy": s({ file: "~s/merge-queue/<project key>/strategy.json", place: "host", owner: "server/merge-queue/strategy.ts", internal: ["at"] }),
  "merge-queue-scan": s({ file: "~s/merge-queue/<project key>/scan.json", place: "host", owner: "server/merge-queue/scan-level.ts", internal: ["v", "at"], requires: { v: 1 } }),
  "merge-queue-models": s({ file: "~s/merge-queue/<project key>/models.json", place: "host", owner: "server/merge-queue/models.ts" }),
  // This browser's preferences: one localStorage value each, the text "true"/"false" or a number.
  "browser-recent-count": s({ file: "browser:sova:recent-count", place: "browser", owner: "src/lib/recent.ts", single: true }),
  "browser-compress-work": s({ file: "browser:sova:compress-work", place: "browser", owner: "src/lib/work-compression.ts", single: true }),
  "browser-show-summaries": s({ file: "browser:sova:show-summaries", place: "browser", owner: "src/lib/summary-line.ts", single: true }),
  "browser-row-hover-card": s({ file: "browser:sova:row-hover-card", place: "browser", owner: "src/lib/row-hover-card.ts", single: true }),
  // No file: on. One that can't be read, or holds no switch, fails closed: asking first.
  "context-approval": s({ file: "~s/context-approval.json", place: "host", owner: "server/context-approval-setting.ts" }),
  "agent-cpu": s({ file: "~s/agent-cpu.json", place: "host", owner: "server/agent-cpu.ts" }),
  updates: s({ file: "~s/updates.json", place: "host", owner: "server/updates/state.ts", internal: ["lastCheck", "lastUpgrade", "releases", "holdAfter"] }),
  // Claude logins: pi-config's claude-code registry, each added login and each device's order. Absent or malformed: only
  // Claude Code's own login, and a malformed one is never written over.
  "claude-accounts": s({ file: "~a/claude-accounts.json", place: "computer", owner: "pi-config/extensions/claude-code/accounts.ts", internal: ["version"], requires: { version: 1 } }),
  // The pool of Claude logins while the mesh is on: one document every device keeps, merged field by field by the pool
  // agent with linked devices' (not Mesh's sync); each value beside when and by which device it was last set.
  "claude-pool": s({ file: "~s/claude-pool.json", place: "host", owner: "server/claude-pool/agent.ts", internal: ["version", "keeper.at", "keeper.by", "order.at", "order.by"], requires: { version: 1 } }),
  // pi's credentials, one per provider (an API key, or a sign-in such as OpenAI's), written only through pi's own login
  // and logout under its lock; login sync carries it to the mesh computers that get logins. One secret value to Settings.
  auth: s({ file: "~a/auth.json", place: "computer", owner: "server/harness/pi/sign-in.ts", sync: { category: "logins", doc: "logins:pi (server/sync/logins.ts)" }, single: true }),
  "browser-accounts-tab": s({ file: "browser:sova.settings.accountsTab", place: "browser", owner: "src/lib/provider-keys.ts", single: true }),
  // This computer's MCP servers, in pi's shape so a terminal's servers show too: Settings writes only `mcpServers`.
  "mcp-list": s({ file: "~a/mcp.json", place: "computer", owner: "server/mcp/config.ts" }),
  // Each server's row: its switches beside its Check records (`<row key>`: the server's owner and name, hashed).
  "mcp-rows": s({ file: "~s/mcp/<row key>.json", place: "host", owner: "server/mcp/store.ts", internal: ["versions", "last"] }),
  // One file per saved value, the whole file the value; never synced.
  "mcp-secrets": s({ file: "~s/secrets/mcp/<row prefix>.<name>", place: "host", owner: "server/mcp/saved-values.ts", single: true }),
  // pi's sign-ins to MCP servers, which pi reads and writes itself.
  "mcp-auth": s({ file: "~a/mcp-auth.json", place: "computer", owner: "server/mcp/forget-sign-in.ts", single: true }),
  // The versions of each server approved to run.
  "mcp-trust": s({ file: "~s/mcp-trust.json", place: "host", owner: "server/mcp/trust.ts" }),
  // The local search service's switch; a newer version or an unreadable file reads as off.
  "search-settings": s({ file: "~s/search-settings.json", place: "host", owner: "server/web/local-service.ts", internal: ["version"], requires: { version: 1 } }),
  // The extensions installed on this host, each entry with its `off`; the mesh only lists a peer's, never writes this.
  extensions: s({ file: "~s/extensions.json", place: "host", owner: "server/extensions.ts", internal: ["version"], requires: { version: 1 } }),
  // Which extensions may link computers without asking, each tied to the approval it was given under.
  "extension-link-trust": s({ file: "~s/extension-link-trust.json", place: "host", owner: "server/extension-link-trust.ts", internal: ["version"], requires: { version: 1 } }),
  // The modes new sessions start in. Settings never writes it as a value of its own: choosing a default profile (or saving
  // into it) writes it to match (server/default-profile.ts writeOlderDefaults); the mode menu writes it outside Settings.
  // The shortcuts are the terminal's, set by hand.
  "mode-default": s({
    file: "~a/mode.json",
    place: "computer",
    owner: "server/mode-state.ts",
    sync: { category: "settings", doc: "settings:mode.json" },
    internal: ["version"],
    foreign: ["shortcut", "viewerShortcut", "minorShortcuts"],
    mirror: { of: "profiles.default", keys: ["mode", "strict", "minorModes"], by: "server/default-profile.ts", write: "writeMode" },
  }),
  // The model and effort a new session with no messages opens on. Choosing a default profile writes them to match; a model
  // or effort changed in a session still new writes them outside Settings.
  "web-defaults": s({
    file: "~s/defaults.json",
    place: "host",
    owner: "server/web-defaults.ts",
    sync: { category: "settings", doc: "settings:sova/defaults.json" },
    internal: ["version"],
    mirror: { of: "profiles.default", keys: ["model", "thinking"], by: "server/default-profile.ts", write: "saveDefaults" },
  }),
  // This computer's default helper profile, the older file the helpers read while no default profile is chosen. Choosing a
  // default profile writes it to match; the mode menu's helper default writes it outside Settings. Never synced.
  "subagent-profiles-default": s({
    file: "~a/subagent-profiles-default.json",
    place: "computer",
    owner: "pi-config/extensions/subagents/subagent-profiles.ts",
    internal: ["version"],
    mirror: { of: "profiles.default", keys: ["default"], by: "server/default-profile.ts", write: "writeProfilesDefault" },
  }),
  // This host's mesh: its name, sync switches and front door (Settings → Mesh), beside the linked computers and what the
  // Mesh page keeps for itself (this host's browser address and access, its relay, the front door's order).
  peers: s({
    file: "~s/peers.json",
    place: "host",
    owner: "server/mesh/peers.ts",
    internal: ["version", "peers", "self.id", "self.labelAt", "self.browserAccessAt"],
    foreign: ["self.serveUrl", "self.browserAccess", "self.relay", "self.home", "frontDoorOrder", "frontDoorExclude"],
  }),
  // Where this computer's links open. Read strictly, as an effective setting: no file is Cloudflare Free, a file that
  // can't be read is off; the server writes its own verify and address stamps.
  "public-links": s({ file: "~s/public-links.json", place: "host", owner: "server/public-links.ts", internal: ["version", "lastKnownUrl", "verifiedAt", "offChosenAt"], requires: { version: 1 } }),
  // The Cloudflare Account's connector token, 0600, never echoed back.
  "share-account-token": s({ file: "~s/tunnels/account-token.env", place: "host", owner: "server/share/tunnel/account-token.ts", single: true }),
  // The two visitor switches, read whole: one unusable value and both are off.
  "visitor-logging": s({ file: "~s/visitor-logging.json", place: "host", owner: "server/visitor-logging.ts", internal: ["version"], requires: { version: 1 } }),
  // How this host sends gathering links on WhatsApp: read strictly (one problem and nothing is sent). The local sender's
  // own auth folder, when set by hand, is the person's; the one it reports is Sova's record.
  outreach: s({ file: "~s/outreach.json", place: "host", owner: "server/outreach/settings.ts", internal: ["version", "senderAuthDir"], foreign: ["authDir"] }),
  // What a project's profile may do, as approved here.
  "profile-trust": s({ file: "~s/profile-trust.json", place: "host", owner: "server/profile-trust.ts" }),
  // This browser's look (Settings → Themes): the mode and each base's pick, one record whose picks carry the theme's
  // resolved tokens so the pre-paint script can wear it before the list arrives; a record without `v` is the single theme
  // stored before there were two picks, read as its base's pick. The fonts, one record; the text size, one value.
  "browser-theme": s({ file: "browser:sova:theme", place: "browser", owner: "src/lib/theme.ts", internal: ["v"] }),
  "browser-typography": s({ file: "browser:sova:typography", place: "browser", owner: "src/lib/theme.ts" }),
  "browser-text-size": s({ file: "browser:sova:text-size", place: "browser", owner: "src/lib/theme.ts", single: true }),
  // Settings → Keyboard: the keyboard sets, one document every device on this server shows (a version 1 file, never
  // released, also held the set in force Sova-wide); which set is in force is each browser's own pick; and the changed
  // defaults this browser was told of and dismissed.
  "keyboard-sets": s({
    file: "~s/keyboard-sets.json",
    place: "host",
    owner: "server/keybindings.ts",
    internal: ["version", "revision"],
    pagesOnly: "the keys are the page's own: each open page puts its set's keys in force, and nothing on the server acts on a key",
  }),
  "browser-keyboard-set": s({ file: "browser:sova:keyboard-set", place: "browser", owner: "src/lib/keyboard-sets.ts", single: true }),
  // The keys last in force in this browser, in force again from the moment a page opens until the sets arrive: a second
  // copy of the keyboard sets' value in force, written whole by the set in force (its keys are action ids).
  "browser-keyboard-keys": s({
    file: "browser:sova:keyboard-keys",
    place: "browser",
    owner: "src/lib/keyboard-sets.ts",
    single: true,
    mirror: { of: "keyboard.sets", keys: [], by: "src/lib/keyboard-sets.ts", write: "putInForce" },
  }),
  "browser-keyboard-dismissed": s({ file: "browser:sova:keyboard-defaults-dismissed", place: "browser", owner: "src/lib/keyboard-edits.ts", single: true }),
  // Settings → Voice: the model this host dictates with, and each device's decoding settings per model, beside each
  // downloaded model's self-test record (the owner's own). A missing or unreadable file is the defaults.
  "voice-settings": s({ file: "~s/voice/settings.json", place: "host", owner: "server/voice/settings.ts", internal: ["version", "models"], requires: { version: 1 } }),
} as const satisfies Record<string, Store>;

export type StoreId = keyof typeof STORES;
export const STORE_IDS = Object.keys(STORES) as readonly StoreId[];
export const storeOf = (id: StoreId): Store => STORES[id];

/**
 * Where a store's values live, as a setting's row says it: the store's place, and whether it is shared with
 * other computers right now, which is Mesh's live sync switch for its category, never the store's
 * declaration alone ("This host" when sync of Settings is off, though the store can be synced).
 */
export function whereKept(id: StoreId, syncing: (category: SyncCategory) => boolean): { place: Place; label: string; synced: boolean } {
  const store: Store = STORES[id];
  const synced = !!store.sync && syncing(store.sync.category);
  return { place: store.place, label: PLACES[store.place], synced };
}
