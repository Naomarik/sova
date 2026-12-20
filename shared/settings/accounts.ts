/**
 * Settings → Accounts: the sign-ins and keys chats use, one tab per provider (the tab last open is this
 * browser's). Nothing waits for Save Changes: every change saves or acts at once.
 * - Claude logins: pi-config's claude-code registry (claude-accounts.json): each added login's name and Use
 *   switch, and each device's order and whether Claude Code's own login is used. Every Claude process takes
 *   the first ready login in its device's order, read again at each spawn.
 * - With the mesh on, the pool (Sova's claude-pool.json, exchanged with linked devices by the pool agent): the
 *   keeper, the order the keeper lends in, and each pooled login's pin, name and Use switch.
 * - API keys and the OpenAI sign-in: pi's auth.json, one credential per provider, written only through pi's own
 *   login and logout (server/harness/pi/sign-in.ts). Login sync carries it to the mesh computers that get logins.
 * - Antigravity's status is asked of its own program; nothing here keeps it.
 */
import { action, fact, screen, setting } from "./decl-runtime";
import type { Followers } from "./declare";

/** Where a Claude login's registry is read again: each Claude process, and what shows which login runs. */
const CLAUDE: Followers = [
  {
    context: "open-chats",
    when: "next-process",
    // A Claude process keeps its login for its life; one starting again keeps it too while it is usable
    // (pi-config/extensions/claude-code/provider/session-bridge.ts chooseLogin, at each child start only).
    note: "the login a chat's Claude process takes when it starts: the first ready, enabled login in this device's order, and failover to the next; a running chat keeps its login while it is usable",
    by: ["pi-config/extensions/claude-code/provider/index.ts", "pi-config/extensions/claude-code/provider/session-bridge.ts"],
  },
  {
    context: "workers",
    when: "next-process",
    note: "a worker's Claude process, in its own pi process on the same registry, takes it when it starts; a running worker keeps its login while it is usable",
    by: ["pi-config/extensions/claude-code/provider/index.ts"],
  },
  { context: "open-chats", when: "at-once", note: "a chat's login chip, the name its notices give a login, and whether its picked login is reserved elsewhere", by: ["server/claude-login-state.ts", "server/claude-login-names.ts"] },
  { context: "project-sessions", when: "at-once", note: "the logins a project's or an organization's Claude login picker offers, and which it may be given", by: ["server/claude-login-known.ts"] },
  { context: "search", when: "next-request", note: "a researched answer's Claude helper", by: ["server/web/depth.ts"] },
  { context: "summaries", when: "next-request", note: "a summary or a chat's memory made with the Claude Code CLI", by: ["pi-config/extensions/topic-outline/summarizers/claude-cli.ts"] },
  { context: "usage", when: "next-check", note: "the usage view's Claude logins, in this order, and which one is in use", by: ["pi-config/extensions/usage-status/index.ts", "pi-config/extensions/usage-status/fetch.ts"] },
  { context: "server", when: "at-once", note: "the Transport agent's check that a Claude login can run here", by: ["server/transport/agent-wire.ts"] },
  { context: "mesh", when: "at-once", note: "the pool agent mirrors the registry into the pool and back, and a login moved to a linked Sova is taken back from it", by: ["server/claude-pool/agent.ts", "server/claude-handover.ts"] },
];

/**
 * Where "Claude is connected" follows: a login signed in here, whatever its Use switch (connected means signed in, the
 * user's decision), so Add Login's sign-in and Remove Login's sign-out move it, and no login's Use, name or order does.
 */
const CONNECTED = (verb: string, pooled = ""): Followers => [
  { context: "accounts", when: "at-once", note: `the Connect an account card says Claude is signed in while a login here is signed in${pooled}, whatever its Use: ${verb}`, by: ["server/account-setup.ts"] },
  { context: "new-chats", when: "next-new-chat", note: `the built-in Claude profile a chat with no profile named is offered while a login here is signed in, whatever its Use: ${verb}`, by: ["pi-config/extensions/subagents/builtin-profiles.ts"] },
];

export const ACCOUNTS = screen("accounts", {
  "accounts.tab": setting<string>({
    id: "accounts.tab",
    kind: "choice",
    label: "Provider",
    words: ["Claude", "OpenAI", "Antigravity", "Ollama Cloud", "DeepSeek", "Z.ai", "Fireworks", "Other provider", "tab"],
    choices: ["claude", "openai", "antigravity", "ollama-cloud", "deepseek", "zai", "fireworks", "other"],
    // A link's tab first; else the one last open here; else Claude.
    default: "claude",
    store: "browser-accounts-tab",
    key: "",
    save: "immediate",
    followers: [{ context: "page", when: "at-once", note: "the tab Accounts opens on when no link names one", by: ["src/lib/settings-forms/accounts.ts", "src/lib/accounts-parts.tsx", "src/lib/accounts-screen.tsx"] }],
  }),
  "accounts.claude-logins": setting<unknown[]>({
    id: "accounts.claude-logins",
    kind: "composite",
    label: "Claude Logins",
    words: ["login", "Use", "Rename", "name", "subscription", "Claude Code"],
    // No registry: only Claude Code's own login. A malformed one reads the same, and is never written over.
    default: [],
    ownerParse: true,
    store: "claude-accounts",
    key: "logins",
    save: "immediate",
    followers: CLAUDE,
  }),
  "accounts.claude-order": setting<Record<string, unknown>>({
    id: "accounts.claude-order",
    kind: "composite",
    label: "Login order",
    words: ["Up", "Down", "order", "this device's own login", "Claude Code's own login", "Use"],
    // No entry for this device: its logins by age, then Claude Code's own, which is used.
    default: {},
    ownerParse: true,
    store: "claude-accounts",
    key: "devices",
    save: "immediate",
    followers: CLAUDE,
  }),
  "accounts.pool-keeper": setting<string | null>({
    id: "accounts.pool-keeper",
    kind: "text",
    label: "Keeper",
    words: ["pool", "mesh", "device", "lend", "borrow"],
    // None chosen: no device lends.
    default: null,
    ownerParse: true,
    store: "claude-pool",
    key: "keeper.value",
    save: "immediate",
    followers: [
      { context: "mesh", when: "at-once", note: "which device keeps the free logins and lends them, and takes logins given back", by: ["server/claude-pool/agent.ts"] },
      { context: "accounts", when: "next-pass", note: "the logins kept free on this device leave for the new keeper", by: ["server/claude-pool/agent.ts"] },
    ],
  }),
  "accounts.pool-order": setting<string[]>({
    id: "accounts.pool-order",
    kind: "list",
    label: "Pool order",
    words: ["Up", "Down", "account", "order"],
    // Logins not listed follow by age.
    default: [],
    ownerParse: true,
    store: "claude-pool",
    key: "order.value",
    save: "immediate",
    followers: [
      { context: "mesh", when: "at-once", note: "the order the keeper lends in", by: ["server/claude-pool/agent.ts"] },
      { context: "accounts", when: "next-pass", note: "this device's own login order follows it, for the pool's logins it has", by: ["server/claude-pool/agent.ts"] },
    ],
  }),
  "accounts.pool-logins": setting<Record<string, unknown>>({
    id: "accounts.pool-logins",
    kind: "composite",
    label: "Always give to",
    words: ["pin", "No pin", "Pin to", "pool", "login"],
    // An empty pool. Each pooled login keeps its pin, name and Use switch beside what the pool agent records of it
    // (who holds it, its standing, its usage, a Return asked for).
    default: {},
    ownerParse: true,
    store: "claude-pool",
    key: "logins",
    save: "immediate",
    followers: [
      { context: "mesh", when: "at-once", note: "a pinned login is lent to its device first; a login that isn't used is never lent; its name on every device; a login moved to a linked Sova leaves the pool and comes back to it", by: ["server/claude-pool/agent.ts", "server/claude-handover.ts"] },
      { context: "open-chats", when: "next-pass", note: "a chat's login chip and whether its picked login can be asked for", by: ["server/claude-login-state.ts"] },
      { context: "project-sessions", when: "at-once", note: "a pooled login may be given to a project or an organization", by: ["server/claude-login-known.ts"] },
    ],
  }),
  "accounts.api-keys": setting<Record<string, unknown>>({
    id: "accounts.api-keys",
    kind: "composite",
    label: "API key",
    words: ["Paste the key", "Anthropic API key", "OpenAI API key", "Ollama Cloud", "DeepSeek", "Z.ai", "Fireworks", "Other provider", "pay-as-you-go", "Show", "Replace", "Save"],
    secret: true,
    // No key saved: the provider's environment variable serves it, if set.
    default: {},
    ownerParse: true,
    resolves: { inherited: "no key saved here: the provider's environment variable (ANTHROPIC_API_KEY, OPENAI_API_KEY, …) or a key in models.json" },
    store: "auth",
    key: "",
    save: "immediate",
    followers: [
      { context: "open-chats", when: "next-request", note: "a chat on the provider's models sends with the key in use (pi reads it at each request)", by: ["server/harness/pi/open.ts"] },
      { context: "workers", when: "next-request", note: "a worker on the provider's models: its own pi process on the same agent dir", by: ["pi-config/extensions/subagents/index.ts"] },
      { context: "models", when: "at-once", note: "the provider's models join or leave the model menu; Fireworks' models are checked with the new key", by: ["server/provider-keys.ts", "server/harness/pi/fireworks.ts"] },
      { context: "new-chats", when: "next-new-chat", note: "the built-in profile the connected accounts give", by: ["pi-config/extensions/subagents/builtin-profiles.ts"] },
      { context: "decisions", when: "at-once", note: "whether Decisions' model has a key or a sign-in", by: ["server/decide-availability.ts"] },
      { context: "usage", when: "next-check", note: "each provider's standing and usage in the usage view", by: ["server/insights.ts", "server/auth-status.ts", "pi-config/extensions/usage-status/fetch.ts"] },
      { context: "mesh", when: "at-once", note: "login sync carries a save as a login and a removal as a logout to the computers that get logins", by: ["server/sync/logins.ts", "server/sync/logins-stores.ts"] },
    ],
  }),
  "accounts.add-login": action({
    id: "accounts.add-login",
    label: "Add Login",
    words: ["sign in", "Claude subscription", "Finish Sign-In", "code", "Copy Link", "Copy Command"],
    parts: [{ key: "cancel", label: "Cancel", find: false }],
    store: "claude-accounts",
    effects: [
      { context: "accounts", when: "at-once", note: "the new login joins this device's order, or the pool, and Claude processes may run on it", by: ["server/claude-accounts.ts"] },
      { context: "mesh", when: "at-once", note: "a login added with the mesh on starts on this device and joins the pool", by: ["server/claude-pool/agent.ts"] },
      ...CONNECTED("the new login, signed in, counts"),
    ],
  }),
  "accounts.sign-in-again": action({
    id: "accounts.sign-in-again",
    label: "Sign In Again",
    words: ["stuck", "sign-in failed"],
    store: "claude-accounts",
    effects: [{ context: "accounts", when: "at-once", note: "the login's new sign-in replaces its old one, here", by: ["server/claude-accounts.ts"] }],
  }),
  "accounts.clear-login": action({
    id: "accounts.clear-login",
    label: "Clear",
    words: ["limit", "sign in again", "Limited until"],
    effects: [{ context: "accounts", when: "at-once", note: "the login's limit or sign-in mark goes, so the next Claude process may choose it", by: ["server/claude-accounts.ts"] }],
  }),
  "accounts.remove-login": action({
    id: "accounts.remove-login",
    label: "Remove Login",
    words: ["Remove", "signs out", "leaves the pool"],
    confirm: "Sova signs <login> out of Claude Code and deletes its directory. Its sessions' transcripts stay; work on it moves to the next login. (A pooled login leaves the pool on every device instead; whoever uses it goes back to No preference.)",
    confirmBy: { module: "src/lib/claude-pool.ts", name: "removeLoginQuestion" },
    store: "claude-accounts",
    effects: [
      { context: "accounts", when: "at-once", note: "the login is signed out and gone; projects and organizations that used it go back to No preference", by: ["server/claude-accounts.ts"] },
      { context: "mesh", when: "at-once", note: "a pooled login leaves the pool on every device; the device that has it stops its Claude processes on it", by: ["server/claude-pool/agent.ts"] },
      ...CONNECTED("the last one signed out, or the last pooled one this device could borrow gone, it no longer is", ", or the pool has one this device can borrow"),
    ],
  }),
  "accounts.return-login": action({
    id: "accounts.return-login",
    label: "Return",
    words: ["keeper", "after its current turn"],
    store: "claude-pool",
    effects: [{ context: "mesh", when: "at-once", note: "the device holding it returns it to the keeper after its current turn", by: ["server/claude-pool/agent.ts"] }],
  }),
  "accounts.take-back": action({
    id: "accounts.take-back",
    label: "Take Back",
    words: ["Logins moved to another Sova", "linked"],
    effects: [{ context: "mesh", when: "at-once", note: "asks the linked Sova for the login back, after a reply on it there finishes", by: ["server/claude-handover.ts"] }],
  }),
  "accounts.remove-key": action({
    id: "accounts.remove-key",
    label: "Remove Key",
    words: ["Remove", "API key"],
    confirm: "Remove the <provider> key from this computer? (Here and on your mesh computers, when the mesh shares logins.) Then whether its models leave the model menu.",
    confirmBy: { module: "src/lib/provider-keys.ts", name: "removeConfirmText" },
    store: "auth",
    effects: [
      { context: "models", when: "at-once", note: "the provider's models leave the model menu, unless its environment variable still serves it", by: ["server/provider-keys.ts"] },
      { context: "mesh", when: "at-once", note: "login sync carries the removal as a logout to the computers that get logins", by: ["server/sync/logins.ts"] },
    ],
  }),
  "accounts.test-key": action({
    id: "accounts.test-key",
    label: "Test",
    words: ["check", "accepted", "refused"],
    effects: [
      { context: "accounts", when: "at-once", note: "checks the key in use with its provider now: the key's row reads Connected, Key refused, or Not checked yet when the provider couldn't be reached", by: ["server/provider-keys.ts"] },
      { context: "models", when: "at-once", note: "Ollama Cloud's Test is Settings → Models' model list check: its models' levels follow the round", by: ["server/provider-keys.ts", "server/harness/pi/model-sync.ts"] },
      { context: "decisions", when: "at-once", note: "the check's record is a write the decision providers' watch hears: a provider held out by a failure is tried again and what waited on one runs again (the result doesn't change which providers Decisions may use)", by: ["server/provider-keys.ts", "server/decide-availability.ts"] },
    ],
  }),
  "accounts.openai-sign-in": action({
    id: "accounts.openai-sign-in",
    label: "Sign In",
    words: ["OpenAI", "ChatGPT subscription", "code", "Finish Sign-In", "Address after signing in"],
    parts: [{ key: "cancel", label: "Cancel", find: false }],
    store: "auth",
    effects: [
      { context: "open-chats", when: "next-message", note: "chats on ChatGPT models use the sign-in from their next message", by: ["server/openai-login.ts", "server/harness/pi/open.ts"] },
      { context: "models", when: "at-once", note: "the ChatGPT models join the model menu", by: ["server/models.ts"] },
    ],
  }),
  "accounts.openai-sign-out": action({
    id: "accounts.openai-sign-out",
    label: "Sign Out of OpenAI",
    words: ["Sign Out", "ChatGPT"],
    confirm: "Sova signs <email | OpenAI> out on this device (or here and on the other devices that share sign-ins). Chats on ChatGPT models stop until a sign-in; the Codex app's sign-in and other providers' stay.",
    confirmBy: { module: "src/lib/openai-login.ts", name: "signOutText" },
    store: "auth",
    effects: [
      { context: "open-chats", when: "next-message", note: "chats on ChatGPT models stop until a sign-in", by: ["server/openai-login.ts"] },
      { context: "models", when: "at-once", note: "the ChatGPT models leave the model menu", by: ["server/models.ts"] },
      { context: "mesh", when: "at-once", note: "signed out on the other devices that share sign-ins too", by: ["server/sync/logins.ts"] },
    ],
  }),
  "accounts.antigravity-check": action({
    id: "accounts.antigravity-check",
    label: "Check Again",
    words: ["Antigravity", "agy", "signed in"],
    effects: [{ context: "models", when: "at-once", note: "asks agy now; Antigravity's models join or leave the model menu", by: ["server/antigravity/status.ts"] }],
  }),
  "accounts.claude-cli": fact({ id: "accounts.claude-cli", label: "Claude Code CLI", words: ["version", "models in the picker"], source: "probe" }),
  "accounts.openai": fact({ id: "accounts.openai", label: "OpenAI", words: ["ChatGPT subscription", "Signed in", "Sign-in renews"], source: "probe" }),
  "accounts.antigravity": fact({ id: "accounts.antigravity", label: "Antigravity", words: ["Google's Antigravity program", "agy", "Usage limits"], source: "probe" }),
});
