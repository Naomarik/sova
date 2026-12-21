/**
 * Settings → MCP Servers: this computer's servers (a project's own are on its project page).
 * - The list: `<agent dir>/mcp.json` in pi's shape (`mcpServers`), so a server added from a terminal shows too.
 *   Add and Check, and Save and Check, write an entry and check it; Remove takes it out.
 * - Each server's row file (`<state>/mcp/<row key>.json`): its New Chats switch and its tools switched off, saved at once.
 *   A chat takes its list at its first message and keeps that copy, so both reach chats started after.
 * - Saved secrets (`<state>/secrets/mcp/`, one file per value) and sign-ins (pi's `mcp-auth.json`): never shown
 *   again, read at each start of the server.
 * - Approvals (`<state>/mcp-trust.json`): a server runs nothing until its version is approved.
 */
import { action, screen, setting } from "./decl-runtime";
import type { Followers } from "./declare";

/** Where a chat takes its servers: its list at its first message, and the setup card that shows it. */
const CHAT_LIST: Followers = [
  { context: "new-chats", when: "next-new-chat", note: "the servers and tools a chat lists from its first message, and its setup card's rows", by: ["server/mcp/chat.ts", "server/mcp/list.ts", "server/mcp/folder.ts"] },
];
/** Where a server starts: each start reads its entry, approval and values as they stand. */
const STARTS: Followers = [
  { context: "open-chats", when: "at-once", note: "a chat's next start of the server runs what stands now; an entry gone or changed stops its tools", by: ["server/harness/pi/mcp.ts", "server/mcp/resolve.ts"] },
  { context: "mcp", when: "next-check", note: "a Check runs the server as it stands", by: ["server/mcp/check.ts"] },
];

export const MCP_SERVERS = screen("mcp-servers", {
  "mcp-servers.servers": setting<unknown[]>({
    id: "mcp-servers.servers",
    kind: "composite",
    label: "Servers",
    words: ["Add Server", "Edit", "Name", "Address", "Command", "Paste from Another Tool", "Secret's Name", "Values", "How to add it"],
    // No list: no servers. A list that can't be read is none too, and is shown as broken.
    default: [],
    ownerParse: true,
    store: "mcp-list",
    key: "mcpServers",
    save: "immediate",
    followers: [CHAT_LIST[0], ...STARTS],
  }),
  "mcp-servers.new-chats": setting<boolean>({
    id: "mcp-servers.new-chats",
    kind: "switch",
    label: "New Chats",
    words: ["on for new chats", "server"],
    // A value that isn't true or false reads as on (server/mcp/store.ts readRow).
    default: true,
    store: "mcp-rows",
    key: "settings.newChats",
    save: "immediate",
    followers: CHAT_LIST,
  }),
  "mcp-servers.tools": setting<string[]>({
    id: "mcp-servers.tools",
    kind: "list",
    label: "Use tool",
    words: ["Tools", "tool", "switch off"],
    // Every tool the last Check found is on; a value that isn't a list of names reads as that too.
    default: [],
    parse: (raw) => (Array.isArray(raw) && raw.every((t) => typeof t === "string") ? (raw as string[]) : undefined),
    store: "mcp-rows",
    key: "settings.offTools",
    save: "immediate",
    followers: CHAT_LIST,
  }),
  "mcp-servers.secrets": setting<string>({
    id: "mcp-servers.secrets",
    kind: "text",
    label: "Secret",
    words: ["Value of", "Save Secret", "Replace", "Saved on this computer"],
    secret: true,
    parts: [{ key: "save", label: "Save Secret", find: false }],
    // None saved: the server's value comes from the environment, or it won't start.
    default: "",
    store: "mcp-secrets",
    key: "",
    save: "immediate",
    followers: STARTS,
  }),
  "mcp-servers.sign-ins": setting<string>({
    id: "mcp-servers.sign-ins",
    kind: "text",
    label: "Sign in to a server",
    words: ["Sign In", "Address from the browser", "Open Sign-in Page", "Finish Sign-In"],
    secret: true,
    parts: [
      { key: "cancel", label: "Cancel", find: false },
      { key: "open-page", label: "Open Sign-in Page", find: false },
      { key: "finish", label: "Finish Sign-In", find: false },
    ],
    // Not signed in: a server that needs it reports Needs Sign-in.
    default: "",
    store: "mcp-auth",
    key: "",
    save: "immediate",
    followers: [
      { context: "open-chats", when: "at-once", note: "a chat's next connection to the server signs in with it", by: ["server/harness/pi/mcp.ts"] },
      { context: "mcp", when: "next-check", note: "a Check connects signed in", by: ["server/mcp/check.ts"] },
    ],
  }),
  "mcp-servers.add-server": action({
    id: "mcp-servers.add-server",
    label: "Add and Check",
    words: ["Add Server", "new server"],
    store: "mcp-list",
    effects: [{ context: "mcp", when: "at-once", note: "the entry is written to this computer's list and checked; it runs nothing until approved", by: ["server/mcp/routes.ts", "server/mcp/check.ts"] }],
  }),
  "mcp-servers.edit-server": action({
    id: "mcp-servers.edit-server",
    label: "Save and Check",
    words: ["Edit"],
    store: "mcp-list",
    effects: [{ context: "mcp", when: "at-once", note: "the entry is written and checked; a changed version needs approval again", by: ["server/mcp/routes.ts", "server/mcp/check.ts"] }],
  }),
  "mcp-servers.remove-server": action({
    id: "mcp-servers.remove-server",
    label: "Remove",
    words: ["Keep", "approval, secrets and sign-in go with it"],
    confirm: "Remove {name}? Its approval, secrets and sign-in go with it.",
    store: "mcp-list",
    effects: [
      { context: "open-chats", when: "at-once", note: "chats that listed it stop running it", by: ["server/harness/pi/mcp.ts"] },
      { context: "mcp", when: "at-once", note: "its approval, row, secrets and sign-in go with it", by: ["server/mcp/routes.ts", "server/mcp/forget-sign-in.ts"] },
    ],
  }),
  "mcp-servers.approve": action({
    id: "mcp-servers.approve",
    label: "Approve",
    words: ["Waiting for You", "needs your approval again"],
    // The row asks before anything runs: Approve is the answer.
    confirm: "This server runs nothing until you approve it. (One changed since it was approved: This server changed, so it needs your approval again.)",
    confirmBy: { module: "src/lib/mcp.ts", name: "waitingLine" },
    store: "mcp-trust",
    effects: [
      { context: "open-chats", when: "at-once", note: "the approved version may start", by: ["server/mcp/resolve.ts"] },
      { context: "new-chats", when: "next-new-chat", note: "an approved server is listed for chats started after", by: ["server/mcp/list.ts"] },
    ],
  }),
  "mcp-servers.check": action({
    id: "mcp-servers.check",
    label: "Check Again",
    words: ["Checking…", "Last Error Lines", "Connected", "Failed"],
    effects: [{ context: "mcp", when: "at-once", note: "runs the server now and records its tools and errors", by: ["server/mcp/check.ts"] }],
  }),
  "mcp-servers.remove-secret": action({
    id: "mcp-servers.remove-secret",
    label: "Remove secret",
    words: ["Remove", "Secrets"],
    store: "mcp-secrets",
    effects: [{ context: "open-chats", when: "at-once", note: "the server's next start has no saved value for it", by: ["server/mcp/resolve.ts"] }],
  }),
});
