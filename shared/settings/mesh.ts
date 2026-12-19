/**
 * Settings → Mesh: this host's name, what it keeps in sync with its peers, and the front door's address, all in Sova's
 * peers.json beside the list of linked computers (which the Mesh page changes, never this screen), saved with the form.
 * The mesh runtime reads the file again after each save, so every place follows at once.
 */
import { FRONT_DOOR_RULE, HOST_LABEL_RULE } from "../mesh-limits";
import { fact, screen, setting, type Followers } from "./declare";

/**
 * What syncing one category with peers reaches: the sync of its documents, both ways, what a Create chat is told, and its
 * line in this host's sync status (server/sync/index.ts's status lines, handed on by the mesh's runtime and this host's
 * details). Logins' details have a follower of their own, so their status line there is that one's.
 */
const syncs = (what: string, statusBy: readonly string[] = ["server/mesh/index.ts", "server/mesh/details.ts"]): Followers => [
  { context: "mesh", when: "at-once", note: `${what} sent to and taken from peers`, by: ["server/sync/index.ts"] },
  { context: "open-chats", when: "at-once", note: "whether it syncs, as a Create chat is told when it asks for the settings", by: ["server/create-settings-run.ts"] },
  {
    context: "mesh",
    when: "at-once",
    note: statusBy.includes("server/mesh/details.ts")
      ? "its sync status line says off exactly while it is off: on the Mesh page here, and in this host's details for a peer's Mesh page"
      : "its sync status line on the Mesh page here says off exactly while it is off",
    by: statusBy,
  },
];
const category = (id: string, label: string, key: string, what: string, words: readonly string[]) =>
  setting<boolean>({ id, kind: "switch", label, words: ["keep in sync", "peers", ...words], default: true, ownerParse: true, store: "peers", key, save: "staged", followers: syncs(what) });

export const MESH = screen("mesh", {
  /** Whether the mesh is on, as the screen reads it from /api/mesh (item 11): the sync rows' own condition. */
  "mesh.on": fact({ id: "mesh.on", label: "The mesh is on", words: ["peers", "sync", "linked computers"], source: "probe" }),
  "mesh.host-name": setting<string | null>({
    id: "mesh.host-name",
    kind: "text",
    label: "This host's name",
    words: ["host", "name", "New Session's Host"],
    rule: HOST_LABEL_RULE,
    // None saved: the host's id; with no mesh file it can read, this computer's host name (its first label), or "sova".
    default: null,
    ownerParse: true,
    resolves: { inherited: "none saved: this host's id, else this computer's host name" },
    store: "peers",
    key: "self.label",
    save: "staged",
    followers: [
      { context: "mesh", when: "at-once", note: "the name peers are told in each hello: beside this host's sessions on every host, and in New Session's Host field", by: ["server/mesh/hello.ts", "server/mesh/index.ts"] },
      { context: "mesh", when: "at-once", note: "the host a refusal of a peer's sync on another host-to-host number names", by: ["server/sync/index.ts"] },
      { context: "mesh", when: "at-once", note: "the device a kept settings copy names when the copy that replaced it was this host's own (a peer's copy names that peer by its own name); read by server/sync/index.ts's deviceName, whose module the sync refusal's follower holds", by: ["server/sync/docs.ts"] },
      { context: "mesh", when: "at-once", note: "the host a refusal of a peer's link on another host-to-host number names", by: ["server/mesh/links-routes.ts"] },
      { context: "mesh", when: "at-once", note: "the name this host's details give a peer's Mesh page", by: ["server/mesh/details.ts"] },
      { context: "mesh", when: "at-once", note: "the name the front door's failover order lists this host by", by: ["server/mesh/front-door.ts"] },
      { context: "mesh", when: "at-once", note: "the name the Update hosts sheet gives this host", by: ["server/mesh/resync.ts"] },
      { context: "mesh", when: "at-once", note: "the name a link's member on this host is listed under", by: ["server/mesh/links.ts"] },
      { context: "accounts", when: "at-once", note: "the name Settings → Accounts gives this device", by: ["server/claude-accounts.ts"] },
      { context: "accounts", when: "at-once", note: "the name the Claude pool gives this device", by: ["server/claude-pool/index.ts"] },
      { context: "open-chats", when: "at-once", note: "the host a refusal to write here names", by: ["server/wire-gate.ts"] },
      { context: "open-chats", when: "at-once", note: "the name a Create chat is told this computer goes by when it asks for the settings", by: ["server/create-settings-run.ts"] },
      { context: "server", when: "at-once", note: "the Transport agent names this device by it", by: ["server/transport/agent-wire.ts"] },
      { context: "server", when: "at-once", note: "the name a transport sent from here gives its destination as its source", by: ["server/transport/routes.ts"] },
      { context: "page", when: "at-once", note: "the name the page gives this host wherever it names it: New Session's Host, the Agents board, the Mesh card, Shares", by: ["src/lib/mesh.ts"] },
      { context: "page", when: "at-once", note: "the Mesh page's own name for this host: Served by, and this host's row", by: ["src/components/MeshView.tsx"] },
      { context: "page", when: "at-once", note: "the host menu's name for this host", by: ["src/components/MeshHostMenu.tsx"] },
      { context: "page", when: "at-once", note: "the host a page reached through the front door says served it", by: ["src/App.tsx"] },
      { context: "page", when: "at-once", note: "the name a linked agent on this host is shown under", by: ["src/lib/links.ts"] },
      { context: "page", when: "at-once", note: "the Update hosts sheet's words naming this host", by: ["src/lib/mesh-resync.ts"] },
    ],
  }),
  "mesh.sync-settings": category("mesh.sync-settings", "Settings", "sync.settings", "Sova's settings, the model policy and the mode defaults", ["model policy", "mode defaults"]),
  "mesh.sync-themes": category("mesh.sync-themes", "Themes", "sync.themes", "the themes folder", ["themes folder"]),
  "mesh.sync-extensions": category("mesh.sync-extensions", "Extensions", "sync.extensions", "the installed extensions' listing", ["manifest"]),
  "mesh.sync-logins": setting<boolean>({
    id: "mesh.sync-logins",
    kind: "switch",
    label: "Logins",
    words: ["keep in sync", "peers", "sign-ins", "API keys", "Claude Code login"],
    default: true,
    ownerParse: true,
    store: "peers",
    key: "sync.logins",
    save: "staged",
    // Shown only while the mesh is on (item 11); the fact is read through the form's outside answer (/api/mesh).
    visibleWhen: { setting: "mesh.on", equals: true, because: "Turn on the mesh first." },
    followers: [
      ...syncs("provider sign-ins and API keys", ["server/mesh/index.ts"]),
      { context: "accounts", when: "at-once", note: "whether the ChatGPT sign-in saved here is shared with the computers that get logins", by: ["server/openai-login.ts"] },
      { context: "accounts", when: "at-once", note: "whether the Keys tab's Remove asks to remove a key here and on the computers that get logins", by: ["server/provider-keys.ts"] },
      { context: "mesh", when: "at-once", note: "whether this host's details list the logins it syncs, and their sync status line says off exactly while it is off, for a peer's Mesh page", by: ["server/mesh/details.ts"] },
    ] as unknown as Followers,
  }),
  "mesh.subscriptions": setting<string>({
    id: "mesh.subscriptions",
    kind: "choice",
    label: "Sync subscriptions to this host",
    words: ["API keys only", "subscription", "Claude Code", "ChatGPT"],
    choices: ["all", "api-keys"],
    // Absent: every login, subscriptions too.
    default: "all",
    ownerParse: true,
    resolves: { overridden: "SOVA_SYNC_LOGIN_KINDS on this host pins it" },
    // Pinned there, the row is read-only and says so in the read point's words (MSH-015).
    pinnedWhenOverridden: true,
    store: "peers",
    key: "loginKinds",
    save: "staged",
    // Shown only while Logins syncs (which itself shows only while the mesh is on, transitive, item 11).
    visibleWhen: { setting: "mesh.sync-logins", equals: true, because: "Turn on Logins first." },
    followers: [
      { context: "mesh", when: "at-once", note: "subscription sign-ins sent to and taken by this host, or API keys only", by: ["server/sync/logins.ts", "server/sync/index.ts"] },
      { context: "accounts", when: "at-once", note: "a keys-only host keeps its ChatGPT sign-in to itself", by: ["server/openai-login.ts"] },
      { context: "mesh", when: "at-once", note: "a keys-only host never keeps a pooled Claude login given back to it", by: ["server/claude-pool/index.ts"] },
      { context: "mesh", when: "at-once", note: "a keys-only host never borrows a pooled Claude login, nor takes one pinned to it", by: ["server/claude-pool/agent.ts"] },
      { context: "accounts", when: "at-once", note: "account setup counts a pooled Claude login this host can borrow as signed in, never on a keys-only host", by: ["server/account-setup.ts"] },
      { context: "page", when: "at-once", note: "the Claude pool's banner in Settings → Accounts that this host syncs API keys only", by: ["src/components/AccountsSettings.tsx", "src/lib/claude-pool.ts"] },
    ],
  }),
  "mesh.front-door": setting<string | null>({
    id: "mesh.front-door",
    kind: "text",
    label: "Front door",
    words: ["address", "https", "tailscale", "one address for every host"],
    rule: FRONT_DOOR_RULE,
    default: null,
    ownerParse: true,
    store: "peers",
    key: "frontDoor",
    save: "staged",
    followers: [
      { context: "mesh", when: "at-once", note: "the front door's configuration warns of a host whose upstream is the front door's own address", by: ["server/mesh/front-door.ts"] },
      { context: "server", when: "at-once", note: "the access gate answers requests addressed to the front door's host", by: ["server/auth.ts"] },
      { context: "open-chats", when: "at-once", note: "the front door a Create chat is told when it asks for the settings", by: ["server/create-settings-run.ts"] },
      { context: "page", when: "at-once", note: "the address the Mesh page's Front door card names as yours", by: ["src/components/MeshView.tsx", "src/lib/mesh-front-door.ts"] },
      { context: "page", when: "at-once", note: "the Front door row of a host's details on the Mesh page", by: ["src/lib/mesh-details.ts"] },
    ],
  }),
});
