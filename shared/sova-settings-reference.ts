/**
 * The Sova-wide settings a Create chat's card can hold (§chat.create-mode/settings-cards): every setting Sova keeps
 * for itself or for this computer, with its own reader and the writer its screen uses, or the file's own parser when
 * it has no screen. `sova_settings reference {setting}` gives one entry; server/sova-settings.ts holds the readers and
 * writers, and a test fails when an entry has none, or when `sync` isn't a document sync carries.
 * Pure, imported by the server and the web app. Credentials are not settings here: no entry holds one.
 *
 * A view of Settings' declarations (shared/settings/) where it holds what they declare: such an entry names the
 * declared settings it carries (`settings`), or the declared store it is (`store`: a mirror, or a store's part no
 * screen has), and its file and sync come from that store, never typed again. shared/settings/references.test.ts holds
 * the carried settings to their stores (a whole store's entry carries every one of its settings, none of them secret)
 * and what a chat reads here to today's words.
 */
import { STORES, declOf, isSetting, type Store, type StoreId } from "./settings";

export const SOVA_SETTING_IDS = [
  "models.policy",
  "models.limits",
  "models.instructions",
  "models.default",
  "models.providers",
  "models.image-fallback",
  "models.pi-defaults",
  "remote.targets",
  "sandbox.policy",
  "workers.priority",
  "agents.cpu-ceiling",
  "workers.profiles",
  "workers.default-profile",
  "alignment.style",
  "alignment.review",
  "memory",
  "summaries.model",
  "summaries.limits",
  "summaries.titles",
  "decisions",
  "overseer.global",
  "assistant.default",
  "notifications",
  "outreach",
  "modes.default",
  "models.favorites",
  "mesh.settings",
  "mesh.peers",
  "mesh.peer-add",
  "mesh.access",
  "mesh.browser-access",
  "mesh.resync",
  "mesh.resync-recipe",
  "mesh.relay",
  "mesh.pairing",
] as const;

export type SovaSettingId = (typeof SOVA_SETTING_IDS)[number];

export interface SovaSettingEntry {
  id: SovaSettingId;
  label: string;
  /** Where it is kept, relative to the agent dir (`~a`) or Sova's state dir (`~s`). */
  file: string;
  summary: string;
  /** What `value` holds in `{setting: "sova", id, value}`. */
  value: string;
  /** What makes a change of it a grant, or null: never one. */
  grant: string | null;
  /** The sync document that carries it to other computers, or null: it stays on this one. */
  sync: string | null;
  /** When a change shows, in an entry's words. */
  live: string;
  /** Where the person changes it by hand, or null: no screen has it. */
  screen: string | null;
  /** The declared settings it carries (shared/settings/), all of one store; `file` and `sync` are that store's. */
  settings?: readonly string[];
  /** Carries only these of its store's settings (the store has others), not the whole store. */
  part?: true;
  /** The declared store it is, when it carries no declared setting (a mirror, a part no screen has). */
  store?: StoreId;
}

/** Where it is kept: typed, or a declared store's (with the key named when it is one part of a shared file). */
type Kept = { file: string; sync: string | null } | { settings: readonly string[]; part?: true; at?: string } | { store: StoreId };
type Spec = Omit<SovaSettingEntry, "file" | "sync" | "settings" | "part" | "store"> & Kept;

/** The one store of the declared settings an entry carries; refused when one isn't declared or they span stores. */
function storeOfSettings(id: string, ids: readonly string[]): StoreId {
  const stores = new Set(
    ids.map((s) => {
      const d = declOf(s);
      if (!d || !isSetting(d)) throw new Error(`sova settings reference: ${id} carries ${s}, which isn't a declared setting`);
      return d.store;
    }),
  );
  if (stores.size !== 1) throw new Error(`sova settings reference: ${id} carries settings of ${stores.size} stores`);
  return [...stores][0]!;
}

const e = (spec: Spec): SovaSettingEntry => {
  if ("file" in spec) return spec;
  const { at, ...rest } = spec as Spec & { at?: string };
  const id = "store" in spec ? spec.store : storeOfSettings(spec.id, spec.settings);
  const store: Store = STORES[id];
  return { ...rest, file: `${store.file}${at ? ` (${at})` : ""}`, sync: store.sync?.doc ?? null, ...("store" in spec ? {} : { store: id }) };
};

export const SOVA_SETTINGS: Record<SovaSettingId, SovaSettingEntry> = {
  "models.policy": e({ id: "models.policy", label: "Models turned off", settings: ["models.providers-off", "models.models-off", "models.subagent-providers-off", "models.subagent-models-off"], summary: "Which models and providers may be used at all, and which workers may be given.", value: "{disabledProviders: [], disabledModels: [], subagentDisabledProviders: [], subagentDisabledModels: []}, each provider a name and each model \"provider/modelId\"", grant: "Models turned back on.", live: "next turn or spawn", screen: "Settings → Models" }),
  "models.limits": e({ id: "models.limits", label: "Requests at once", settings: ["models.request-limits"], summary: "How many of each provider's requests may run at once on each device.", value: "{limits: {<provider>: <whole number>}}", grant: null, live: "next request", screen: "Settings → Models (At once)" }),
  "models.instructions": e({ id: "models.instructions", label: "Model instructions", settings: ["models.instructions"], summary: "The person's own standing instructions for a model: Main chat for the chats they talk to on it, Workers for the subagents and team members that run on it.", value: "{models: {\"provider/modelId\": {main?: text, subagents?: text}}}, only the models and texts that change: each at most 8,000 characters, \"\" removes one, and what is left out stays as it is", grant: "It changes what chats and workers on a model are told.", live: "open chats' next turn; workers started or resumed after", screen: "Settings → Models (Instructions)" }),
  "models.default": e({ id: "models.default", label: "What new chats start on", store: "web-defaults", summary: "The model and thinking level of a new chat.", value: "{model?: \"provider/model\", thinking?: level}", grant: null, live: "next new chat", screen: "the model menu of a chat with no messages yet" }),
  "models.providers": e({ id: "models.providers", label: "Custom providers", file: "~a/models.json", summary: "Extra endpoints and models. A key is never set here: name its environment variable as $NAME (a bare name is read as the key itself), and the person sets it the supported way.", value: "the whole file: {providers: {<name>: {baseUrl, api, apiKey: \"$ENV_VAR_NAME\", models: [...]}}}", grant: "It sends chats to that endpoint.", sync: null, live: "after Sova restarts", screen: null }),
  "models.image-fallback": e({ id: "models.image-fallback", label: "Image fallback", file: "~a/vision-delegate.json", summary: "Which models look at images for a model that can't.", value: "{fallbacks: [\"provider/modelId\", …], exhaustedAbovePct: 1–100, contextChars: <whole number>}", grant: null, sync: null, live: "a new chat", screen: null }),
  "models.pi-defaults": e({ id: "models.pi-defaults", label: "pi's defaults", file: "~a/settings.json", summary: "pi's own default provider, model and thinking level. Packages and add-ons in that file stay out of a card.", value: "{defaultProvider?, defaultModel?, defaultThinkingLevel?}", grant: null, sync: null, live: "a new chat", screen: null }),
  "remote.targets": e({ id: "remote.targets", label: "Remote targets", file: "~a/targets.json", summary: "The machines chats can run on over SSH, SSM, Docker or Incus.", value: "the whole list: [{name, kind, …}]", grant: "Chats can run on that machine.", sync: null, live: "a new chat", screen: null }),
  "sandbox.policy": e({ id: "sandbox.policy", label: "Sandbox policy", file: "~a/sandbox-policy/<platform>/policy.json", summary: "What a sandboxed chat may read, write and reach on this computer.", value: "the whole file", grant: "It changes what every sandboxed chat may touch.", sync: null, live: "next tool call of every chat", screen: null }),
  "workers.priority": e({ id: "workers.priority", label: "Worker priority", file: "~s/settings.json (workerNice)", summary: "How far workers are lowered so they don't starve the machine: 0 is not at all, 19 the lowest. SOVA_WORKER_NICE wins when it is set.", value: "a whole number, 0–19", grant: null, sync: "settings:sova/settings.json", live: "next worker", screen: null }),
  "agents.cpu-ceiling": e({ id: "agents.cpu-ceiling", label: "Agents' CPU ceiling", settings: ["general.agent-cpu"], summary: "At most how many of this computer's cores all agents together may use: chats, their background jobs, project services and the merge queue's and releases' checks (with the page build after a landing). Linux and macOS, and only when Sova runs as its installed service; elsewhere the setting can't be changed.", value: "a whole number of cores, 1 to this computer's count, or null for no ceiling", grant: null, live: "at once", screen: "Settings → General (Agents' CPU)" }),
  "workers.profiles": e({ id: "workers.profiles", label: "Subagent profiles", settings: ["profiles.helpers"], summary: "The named sets of worker models, and their routing, team and reviewer sections.", value: "the whole library, as settings.subagents.get shows it", grant: null, live: "each chat on that profile, from its next turn", screen: "Settings → Profiles (a profile's Models part)" }),
  "workers.default-profile": e({ id: "workers.default-profile", label: "Default subagent profile", store: "subagent-profiles-default", summary: "Which subagent profile new chats on this device start with.", value: "a profile's id", grant: null, live: "next new chat", screen: "Settings → Profiles (Make Default)" }),
  "alignment.style": e({ id: "alignment.style", label: "Alignment", settings: ["alignment.eagerness", "alignment.style", "alignment.visuals"], summary: "How readily align plans, in what voice, and whether it draws.", value: "{version: 1, style, visuals, eagerness?}", grant: null, live: "open chats' next message; Visuals in chats started after", screen: "Settings → Alignment" }),
  "alignment.review": e({ id: "alignment.review", label: "Adversarial review", settings: ["alignment.review"], part: true, at: "alignment.review", summary: "A read-only reviewer on risky plans.", value: "true or false", grant: null, live: "chats started after", screen: "Settings → Alignment" }),
  memory: e({ id: "memory", label: "Memory", settings: ["memory.summarizer", "memory.fallback", "memory.size-uniichat", "memory.size-zoomable", "memory.new-chats-type"], summary: "Which small model summarizes, and how much summary a chat keeps.", value: "{version: 1, summarizer, sizes?, default?}", grant: null, live: "next summary", screen: "Settings → Memory" }),
  "summaries.model": e({ id: "summaries.model", label: "Summary line's model", settings: ["summaries.line-models"], summary: "Which model writes the sidebar summary, and its fallback.", value: "{primary: {backend, model}, fallback: {backend, model} | null}", grant: null, live: "chats started after", screen: "Settings → Summaries" }),
  "summaries.limits": e({ id: "summaries.limits", label: "Summary time and budget limits", store: "topic-outline", summary: "Each summarizer's timeout and spending limit, in the order of the chain.", value: "[{timeoutMs?, maxBudgetUsd?}, …], one per summarizer", grant: null, live: "chats started after", screen: null }),
  "summaries.titles": e({ id: "summaries.titles", label: "Session titles", settings: ["summaries.titles-on", "summaries.titles-interval", "summaries.titles-quiet", "summaries.titles-primary", "summaries.titles-fallback"], summary: "Whether Sova names sessions, how often, and with which model.", value: "{version: 1, enabled, intervalMinutes, quietMinutes, primary, fallback}", grant: null, live: "the sweep's next run", screen: "Settings → Summaries" }),
  decisions: e({ id: "decisions", label: "Decisions", settings: ["decisions.jev", "decisions.fallback", "decisions.attention", "decisions.reconcile", "decisions.message-labels", "decisions.never-send-tui", "decisions.exclusions"], summary: "The opt-in classifier that flags sessions needing you. Its key is never on a card: it stays on Settings → Decisions.", value: "{version: 1, jev, fallback, features, exclusions, neverSendTui}", grant: "It sends session content to a provider.", live: "next check", screen: "Settings → Decisions" }),
  "overseer.global": e({ id: "overseer.global", label: "The Overseer", settings: ["overseer.proactivity", "overseer.model", "overseer.thinking", "overseer.running-at-once", "overseer.sessions-created", "overseer.prompts-sent", "overseer.sessions-archived", "overseer.ideas-explored", "overseer.links-made", "overseer.organization-changes", "overseer.gatherings-started", "overseer.extension-commands", "overseer.pair-notes", "overseer.quick-actions", "overseer.explorer", "overseer.extra-instructions", "overseer.auto-resume", "overseer.memory"], summary: "The Overseer's model, extra instructions, proactivity, quick actions, limits and explorer.", value: "{version: 1, model, thinking, extraSystemPrompt, proactivity, quickActions, caps, explorer}", grant: "It changes what the Overseer is told and may do.", live: "its next turn", screen: "Settings → Overseer" }),
  "assistant.default": e({ id: "assistant.default", label: "The Project Assistant's default model", settings: ["organizations.assistant-model"], part: true, summary: "The model every organization's Project Assistant uses unless it picks its own.", value: "{model: \"provider/model\", thinking?} or null", grant: null, live: "its next session", screen: "Settings" }),
  notifications: e({ id: "notifications", label: "Phone notifications", settings: ["notifications.enabled", "notifications.contact", "notifications.needs-input", "notifications.open-questions", "notifications.error", "notifications.baton", "notifications.worker-error", "notifications.playbook-review", "notifications.whatsapp-down", "notifications.owner-outage", "notifications.quiet-hours"], summary: "Whether Sova notifies at all, its contact address, one switch per kind, and quiet hours. Each device still turns them on in its own browser.", value: "{enabled, contact, kinds: {<kind>: true|false}, quietHours}, as Settings → Notifications shows it", grant: null, live: "next notification", screen: "Settings → Notifications" }),
  outreach: e({ id: "outreach", label: "Outreach", settings: ["outreach.sender", "outreach.numbers", "outreach.labels", "outreach.accept-from", "outreach.paused"], part: true, summary: "Which number sends, the numbers and their labels, which computers may send through it, and whether it is paused. Pairing a phone stays on the screen.", value: "{sender, acceptFrom, paused, numbers?, labels?, authDir?}", grant: "It changes which number sends, or who may send through it.", live: "next send", screen: "Settings → Outreach" }),
  "modes.default": e({ id: "modes.default", label: "What new chats start in", store: "mode-default", summary: "The mode, strict flag and minor modes new chats start with. Normal or Delegate: Create is chosen in each chat, so no default holds it.", value: "{mode: \"normal\"|\"delegate\", strict, minorModes: [...]}, all three", grant: null, live: "next new chat", screen: "a chat's mode menu (Make {name} the Default)" }),
  "models.favorites": e({ id: "models.favorites", label: "Favourite models", file: "~a/model-favorites.json", summary: "The starred models every picker shows first.", value: "the whole list: [\"provider/id\", …]", grant: null, sync: "settings:model-favorites.json", live: "at once", screen: "the star in the model picker" }),
  "mesh.settings": e({ id: "mesh.settings", label: "Mesh settings", settings: ["mesh.host-name", "mesh.sync-settings", "mesh.sync-themes", "mesh.sync-extensions", "mesh.sync-logins", "mesh.subscriptions", "mesh.front-door"], summary: "This computer's name in the mesh, what syncs, and its front door.", value: "any of {hostLabel, sync: {<category>: true|false}, frontDoor, frontDoorOrder, frontDoorExclude, serveUrl, loginKinds}", grant: "More reaches your other computers.", live: "at once", screen: "Settings → Mesh" }),
  "mesh.peers": e({ id: "mesh.peers", label: "Linked computers", store: "peers", summary: "The computers already linked: their names, order and addresses, or removing one, which ends its access at once. A computer keeps its identity; adding one is mesh.peer-add.", value: "the whole list: [{id, label?, priority?, url?, serveUrl?}]", grant: null, live: "at once", screen: "the Mesh page, Hosts" }),
  "mesh.peer-add": e({ id: "mesh.peer-add", label: "Link a computer", store: "peers", summary: "Link a computer on this tailnet. It starts the mesh if this is the first one. The other computer must link this one too, from its own Sova.", value: "{name: its tailnet name, id?, label?, preset: \"none\"|\"presence\"|\"sessions\"|\"full\"}", grant: "That computer gets the access shown here.", live: "at once", screen: "the Mesh page, Hosts" }),
  "mesh.access": e({ id: "mesh.access", label: "What a computer may do here", file: "~s/mesh-access.json", summary: "One linked computer's access to this one. `sessions` is shell-level: it can run anything here.", value: "{peer: its id, grant: {preset, caps?, logins?} | null}", grant: "That computer gets more reach into this one.", sync: null, live: "its next request", screen: "the Mesh page, Hosts" }),
  "mesh.browser-access": e({ id: "mesh.browser-access", label: "Browser access", store: "peers", summary: "Whether a computer in the mesh has a browser address. It runs on this computer, or on a linked one that lets this one change its settings.", value: "{host: a computer's id, on: true|false}", grant: "That computer can be opened in a browser.", live: "at once", screen: "the Mesh page, Mesh Details, Browser access" }),
  "mesh.resync": e({ id: "mesh.resync", label: "Resync", file: "~s/mesh-resync.json", summary: "Start the recipe kept for a linked computer, to bring it up to this build. Its recipe is mesh.resync-recipe.", value: "{peer: its id}", grant: "It runs that computer's resync recipe.", sync: null, live: "at once, as a job on Settings → Mesh", screen: "the session pane's host menu, Resync" }),
  "mesh.resync-recipe": e({ id: "mesh.resync-recipe", label: "Resync recipe", file: "~s/mesh-resync.json", summary: "How a build reaches one linked computer: a kind and its arguments, never a shell command. Only this file: a recipe derived from a deploy script's local.env stays as it is, and a card neither reads nor shows that file.", value: "{peer, recipe: {kind: \"vps\"|\"termux\", ssh?, sshPort?, args?: [...]} | null} (null removes it from the file)", grant: "It changes how a build reaches that computer.", sync: null, live: "next resync", screen: null }),
  "mesh.relay": e({ id: "mesh.relay", label: "This computer as a relay", store: "peers", summary: "Where this computer listens for computers that dial out to it, on the local network. An internet relay stays on its screen.", value: "{host: one of this computer's addresses, port} or null", grant: "Paired computers can reach this one there.", live: "at once", screen: "the Mesh page, Dial-out pairings" }),
  "mesh.pairing": e({ id: "mesh.pairing", label: "Pair a computer", store: "peers", summary: "Pair a computer that isn't on the tailnet. The person types its fingerprint into the card's own field: it never goes through this chat, so never ask for it and never put it in value. Each computer does its half, in its own Sova.", value: "{id, label?, role: \"dial\"|\"accept\", host?, port?, preset} (role dial: its relay's host and port)", grant: "That computer gets the access shown here.", live: "at once", screen: "the Mesh page, Dial-out pairings" }),
};

/**
 * What stays on its own screen (§chat.create-mode/settings-cards): the words a card that names one is refused with,
 * so a chat is never at a dead end. An edit may name one as its `setting`, or as a Sova-wide `id`.
 */
export const SCREEN_ONLY_SETTINGS: Record<string, string> = {
  "public-links": "Public links stay on their own screen, so no card holds them. Name it for the person: Settings → Public Links, Where links open.",
  voice: "Voice stays on its own screen, so no card holds it. Name it for the person: Settings → Voice, Set Up Voice.",
  updates: "Updates stay on their own screen, so no card holds them. Name it for the person: Settings → General, Update from.",
  "mesh.links": "Links between computers stay on their own screen: they are conversations and file offers, not settings. Name it for the person: the session pane's Agents tab, Remotely linked agents.",
  "mesh.login-claim": "Claiming a login stays on its own screen: Create doesn't handle sign-ins or keys. Name it for the person: the Mesh page, Sync, Logins.",
  "mesh.internet-relay": "An internet relay stays on its own screen: it needs an accept process installed by hand. Name it for the person: the Mesh page, Dial-out pairings.",
};

export const isSovaSettingId = (v: unknown): v is SovaSettingId => typeof v === "string" && (SOVA_SETTING_IDS as readonly string[]).includes(v);

/** The short index `get` carries: one line per setting. */
export const sovaSettingsIndex = (): string =>
  SOVA_SETTING_IDS.map((id) => {
    const s = SOVA_SETTINGS[id];
    return `- ${id}: ${s.label}.${s.grant ? ` Grant: ${s.grant}` : ""}${s.sync ? " Spreads by sync." : ""}`;
  }).join("\n");

/** One entry in full, for `sova_settings reference`. */
export function sovaReferenceText(id: SovaSettingId): string {
  const s = SOVA_SETTINGS[id];
  return [
    `${s.label} (${id}): ${s.summary}`,
    `Where: ${s.file} (~a is this chat's own agent folder, ~s Sova's folder in it; a card names the setting, never a path). Changed at: ${s.screen ?? "no screen: only a card, or the file"}.`,
    `Propose: {setting: "sova", id: "${id}", value: ${s.value}}`,
    `Needs the person's approval: ${s.grant ?? "never"}`,
    `Shows: ${s.live}.`,
    `Spreads: ${s.sync ? "to the person's other computers, when sync is on" : "no, it stays on this computer"}.`,
  ].join("\n");
}
