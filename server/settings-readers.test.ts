// Every module that reads a declared store through its owner is a place some declaration names (a follower's
// `by`), the owner itself, or on the short list below of modules that only show or save the settings. A scan,
// never a judgement of meaning: it finds a module that imports an owner's reader and calls it, so the next
// module that starts following a setting can't do it unseen by the declarations and their proof.
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, normalize, relative } from "node:path";
import { test } from "node:test";
import { STORES, STORE_IDS, isAction, isSetting, placesOf, settingsList, type Store, type StoreId } from "../shared/settings";

const ROOT = join(import.meta.dirname, "..");

/**
 * Each store's owner readers: the module (under server/, or a pi-config path), and the functions that hand its values
 * to the rest of Sova; or, for a document many features share and read as a parsed object (a project's definition),
 * the property reads of the declared keys themselves (`access`), so a module counts by the key it reads. An access
 * read naming its `key` is held to that key's own setting: a module that reads it is one of that setting's places,
 * not only some setting's of the same store (a module following one mesh switch is no host-name place for that).
 */
type Reader = { module: string; names: string[] } | { access: RegExp; key?: string };
const READERS: Partial<Record<StoreId, Reader[]>> = {
  decisions: [
    { module: "decide-settings", names: ["readDecisionSettings", "normalizeDecisionSettings", "maySend", "isExcluded"] },
    { module: "attention-signals", names: ["exclusionReason"] },
    { module: "decide-runtime", names: ["decisionSettings"] },
  ],
  baton: [
    { module: "baton-settings", names: ["readBatonSettings", "assistantDefault"] },
    { module: "baton-images", names: ["photosFor"] },
    { module: "baton-files", names: ["filesFor"] },
    { module: "project-assistant", names: ["assistantPhotoLimits"] },
  ],
  overseer: [{ module: "overseer-store", names: ["readOverseerSettings", "pairNotesSetting", "parseSettings", "patchOverseerSettings"] }],
  "topic-outline": [
    { module: "topic-outline-settings", names: ["readSummarizerSettings", "summarizerChainEntries"] },
    // The extension reads the file itself, at each session's start.
    { module: "pi-config/extensions/topic-outline/config", names: ["loadConfig"] },
  ],
  "session-titles": [{ module: "session-titles-settings", names: ["readSessionTitleSettings", "normalizeSessionTitleSettings", "sessionTitleSettingsInfo"] }],
  // A new chat's place is read through chat-homes/place.ts, which reads the chat homes switch itself.
  web: [
    { module: "web-settings", names: ["readWebSettings", "reviewSaved", "antigravityOn", "chatHomesOn"] },
    { module: "chat-homes/place", names: ["newChatPlace", "createNewChatFile", "newChatPlacer"] },
  ],
  "context-approval": [{ module: "context-approval-setting", names: ["allowWithoutAsking"] }],
  "agent-cpu": [{ module: "agent-cpu", names: ["agentCpu", "AgentCpu"] }],
  updates: [
    { module: "updates/state", names: ["readUpdatesFile"] },
    { module: "updates/routes", names: ["updates"] },
  ],
  "team-briefing": [{ module: "pi-config/extensions/subagents/briefing", names: ["readTeamBriefing", "teamBriefingOf", "teamBriefingOn", "briefingMode"] }],
  "align-worker-card": [{ module: "pi-config/extensions/mode/align-worker-card", names: ["readAlignWorkerCard", "alignWorkerCardOn"] }],
  push: [{ module: "push-store", names: ["readPushSettings", "parsePushSettings", "inQuietHours"] }],
  "push-devices": [{ module: "push-store", names: ["readDevices", "removeDevice", "upsertDevice"] }],
  "model-policy": [
    { module: "model-policy", names: ["readModelPolicy"] },
    { module: "pi-config/extensions/model-policy/policy", names: ["readPolicy"] },
    { module: "pi-config/extensions/subagents/policy", names: ["readPolicy"] },
  ],
  "provider-limits": [{ module: "pi-config/extensions/provider-limits/gate", names: ["readProviderLimits", "limitsInEffect", "effectiveLimit"] }],
  // A profile is read through the listings that join yours with the built-in, project and library ones.
  "session-profiles": [
    { module: "profiles-store", names: ["readProfiles", "parseProfilesFile"] },
    { module: "profile-sources", names: ["profileSources", "findProfile", "profileRefusedWhy"] },
    { module: "joined-profiles", names: ["joinedProfiles", "findJoined", "buildJoined"] },
    { module: "coding-default-profile", names: ["codingDefaultProfile", "namedCodingProfile"] },
    { module: "project-coding-mode", names: ["hostDefaultMode", "checkedCodingModeChoice", "withNamedProfile", "defaultProfileName"] },
  ],
  "subagent-profiles": [
    { module: "pi-config/extensions/subagents/subagent-profiles", names: ["loadSubagentProfiles", "readSubagentProfiles", "parseSubagentProfiles", "profilesReader", "resolveSubagents"] },
    { module: "joined-profiles", names: ["joinedProfiles", "findJoined", "buildJoined"] },
    { module: "subagent-profiles", names: ["subagentProfilesInfo", "restoreReplacedProfiles"] },
    { module: "coding-default-profile", names: ["codingDefaultProfile", "namedCodingProfile"] },
    { module: "project-coding-mode", names: ["hostDefaultMode", "checkedCodingModeChoice", "withNamedProfile", "profileWords"] },
  ],
  // A project's coding sessions read the default through two steps: the default's row, then the mode it gives.
  "default-profile": [
    { module: "default-profile", names: ["readDefaultProfileFile", "resolveDefaultProfile"] },
    { module: "coding-default-profile", names: ["codingDefaultProfile"] },
    { module: "project-coding-mode", names: ["hostDefaultMode", "checkedCodingModeChoice", "defaultProfileName"] },
  ],
  "profile-hidden": [{ module: "profile-sources", names: ["readHidden", "setHidden"] }],
  "profile-trust": [{ module: "profile-trust", names: ["readTrust", "approvalOf", "approve"] }],
  // A project's definition is read whole by many features; the queue's keys are read off its `merge` section.
  "merge-def": [{ access: /\.merge\??\.(?:push|review|land|reuse|deleteBranches|squash|scan|checks)(?![\w"'-])/ }],
  "merge-queue-switch": [{ module: "merge-queue/switch", names: ["queueSwitch", "QueueSwitch"] }],
  "merge-queue-strategy": [{ module: "merge-queue/strategy", names: ["readOverride", "effectiveHow", "landHowSetting"] }],
  "merge-queue-scan": [{ module: "merge-queue/scan-level", names: ["readScanOverride", "scanSetting", "scanLevelOf"] }],
  "merge-queue-models": [{ module: "merge-queue/models", names: ["readModels", "startingModel", "effectiveModel", "openingOf"] }],
  // The registry is read through its resolver, which every Claude spawn and every view of which login runs makes anew.
  "claude-accounts": [
    { module: "pi-config/extensions/claude-code/accounts", names: ["readAccounts", "ClaudeLogins", "hostLogins", "loginEnabled", "deviceEntry", "deviceOrder"] },
    { module: "pi-config/extensions/subagents/builtin-profiles", names: ["readAccountsAt"] },
  ],
  // The pool is read through its running agent (imported as ./claude-pool or ./claude-pool/index).
  "claude-pool": [
    { module: "claude-pool", names: ["poolAgent"] },
    { module: "claude-pool/index", names: ["poolAgent"] },
  ],
  // pi's credentials as Sova reads them itself (each chat's pi runtime reads the file on its own).
  auth: [
    { module: "harness/pi/sign-in", names: ["storedKeyOf", "piProviderKeys", "piProviderSignIn"] },
    { module: "auth-status", names: ["readAuthStatus", "readOpenAiSignIn"] },
  ],
  // The manifest is read anew on each use, through the listings.
  extensions: [
    {
      module: "extensions",
      names: ["readExtensions", "listedExtensions", "listedExtension", "listedIds", "readExtensionsWithOffers", "installedExtensionCommands", "overseerExtCommands", "installedIdsForKeys", "publishedExtensions", "findExtension"],
    },
  ],
  "extension-link-trust": [{ module: "extension-link-trust", names: ["linkTrusted", "readLinkTrustFile"] }],
  // The modes new sessions start in, a mirror of Profiles' default: read through the server's two readers and the engine's.
  "mode-default": [
    { module: "mode-state", names: ["readMode", "readSavedMode", "hasNewUserModes"] },
    { module: "pi-config/extensions/mode/state", names: ["loadState", "loadSavedState"] },
  ],
  // The other two older default files, mirrors of Profiles' default too.
  "web-defaults": [{ module: "web-defaults", names: ["loadDefaults"] }],
  "subagent-profiles-default": [
    { module: "pi-config/extensions/subagents/subagent-profiles", names: ["readProfilesDefault"] },
    { module: "subagent-profiles", names: ["subagentProfilesInfo"] },
  ],
  // The mesh's file: read whole by its owner, its settings handed on by the runtime; the front door also read off the
  // config the runtime hands out whole (meshApi.config()), so a module counts by that key.
  peers: [
    { module: "mesh/peers", names: ["readPeers"] },
    { module: "mesh", names: ["readMeshSettings", "meshSelf", "meshCardState"] },
    { module: "mesh/index", names: ["readMeshSettings", "meshSelf", "meshCardState"] },
    // Read off the config or the mesh's API object handed in (mesh.self().label, config.self.label, settings().loginKinds).
    { access: /\.frontDoor\b/, key: "frontDoor" },
    { access: /\bself(?:\(\))?\??\.label\b/, key: "self.label" },
    { access: /\.loginKinds\b/, key: "loginKinds" },
    { access: /\.sync\??\.settings\b/, key: "sync.settings" },
    { access: /\.sync\??\.themes\b/, key: "sync.themes" },
    { access: /\.sync\??\.extensions\b/, key: "sync.extensions" },
    { access: /\.sync\??\.logins\b/, key: "sync.logins" },
    // Whether the mesh shares logins, as the ChatGPT row's service decides it, handed on to the Keys tab.
    { module: "openai-login", names: ["defaultMeshSharesLogins"] },
  ],
  "public-links": [
    { module: "public-links", names: ["readPublicLinksSetting", "readPublicLinks", "readStoredPublicLinks", "effectivePublicLinks", "quickTunnelAllowed", "publicLinksFile"] },
    // The gateway block and the route as the share code hands them on, read afresh at each call.
    { module: "share/registry", names: ["gatewaySetting"] },
    { module: "share/gateway-client", names: ["routeSetting"] },
    // Read off the file a reader handed on (a dependency's `file`, a route setting's).
    { access: /\.ingressPort\b/, key: "ingressPort" },
    { access: /\.gateway\b/, key: "gateway" },
  ],
  "visitor-logging": [{ module: "visitor-logging", names: ["readVisitorLogging"] }],
  outreach: [{ module: "outreach/settings", names: ["readOutreach", "readOutreachState", "localSocket"] }],
  "search-settings": [{ module: "web/local-service", names: ["readSearchSettings", "localWebService"] }],
  // A chat's list and a server's start read the list, its row and its approvals from these modules.
  "mcp-list": [{ module: "mcp/config", names: ["readComputerList", "readMcpFile"] }],
  "mcp-rows": [{ module: "mcp/store", names: ["readRow"] }],
  "mcp-trust": [{ module: "mcp/trust", names: ["isApproved", "approvedVersions"] }],
  // This browser's look: the modules that open its localStorage keys (the page's own modules, read through no server reader).
  // The key's own definition, and every import of it (pi's theme has a THEME_KEY of its own, a symbol: not this one).
  "browser-theme": [{ access: /\bTHEME_KEY = "sova:theme"|import\s*\{[^}]*\bTHEME_KEY\b[^}]*\}\s*from\s*["'][^"']*\/theme(-prepaint)?["']/ }],
  "browser-typography": [{ access: /\bTYPOGRAPHY_KEY\b/ }],
  // The voice file: read through its owner's readers, and the model in use through the installer's.
  "voice-settings": [
    { module: "voice/settings", names: ["readSettings", "activeModelId", "updateSettings", "decodeFor"] },
    { module: "voice/install", names: ["activeModel"] },
  ],
  // The keys last in force in this browser, a mirror of the keyboard sets: the modules that open its key.
  "browser-keyboard-keys": [{ access: /\bREMEMBERED_KEY\b/ }],
  // The keyboard sets: GET and PUT read them through the owner's own routes alone.
  "keyboard-sets": [{ module: "keybindings", names: ["readKeyboardSets", "writeKeyboardSets", "parseKeyboardSetsFile", "keyboardSetsPath"] }],
  memory: [
    {
      module: "memory/settings",
      names: ["loadMemorySettings", "normalizeMemorySettings", "memorySettingsReader", "memorySizeFor", "choiceOf", "defaultMemoryChoice", "overseerMemoryOf", "memorySettingsInfo"],
    },
  ],
};

/**
 * Stores with one read point (rule R3): each setting's value in force comes from one exported function of the store's
 * owner, and the store's own generated test scans that only the owner opens the file and only its places, the row's
 * read or a show-only module call the read point. Such a store leaves READERS and NOT_PLACES.
 */
const READ_POINTS: Partial<Record<StoreId, string>> = { align: "server/settings-proof/read-point-align.test.ts" };

/**
 * Modules that read a store only to show or save it, or to hand it on to a place named elsewhere; each with
 * why. A module whose other code may grow into a real place (a composition root) is exempt only for the
 * exact uses in `only`: any other use of a reader in it still counts.
 */
const NOT_PLACES: Record<string, { why: string; only?: readonly string[] }> = {
  "server/decide-routes.ts": { why: "Settings → Decisions' own GET and PUT", only: ["settings: readDecisionSettings(),", "const stored = readDecisionSettings();"] },
  "server/sova-settings.ts": { why: "a Create chat's settings card reads and writes the file as the screen does" },
  "server/account-setup.ts": {
    why: "the Connect an account card counts a pooled login this device can borrow whatever its pin, name or Use (connected means signed in, the user's decision): no setting of the pool moves it, only a login leaving the pool (Remove Login's, declared there)",
    only: ["const pool = poolAgent()?.view();"],
  },
  "server/project-assistant-routes.ts": { why: "Settings → Organizations' own GET and the assistant default's route" },
  "server/app.ts": {
    why: "composition root: hands decisionSettings to alignment triage and worker checks, and the title settings to the title sweep and the versions' summaries, all declared; Settings → Summaries' own GET, Profiles' helper library GET (a chat's pick, read for the page) and its Restore Previous Library route; the mode menu's GET shows the memory choice new chats start on, and its Save as Default answers with the modes new chats then start in",
    only: [
      "{ settings: decisionSettings,",
      "modeInfo(readMode(), defaultMemoryChoice())",
      "settings: () => readSessionTitleSettings(),",
      "summaryFromChain(readSessionTitleSettings(), prompt, titleDeps())",
      "sessionTitleSettingsInfo(titleModelProblem)",
      'app.get("/api/settings/summarizer", (c) => c.json(readSummarizerSettings()));',
      "return c.json(subagentProfilesInfo(restorePick((await deps.extensionEntriesOf(path)) as Parameters<typeof restorePick>[0])));",
      "return c.json(subagentProfilesInfo());",
      "const result = restoreReplacedProfiles(file);",
      "return c.json({ ...modeInfo(readMode()), defaultProfile });",
    ],
  },
  "server/auth-hosts-wiring.ts": {
    why: "hands the mesh's names, the front door among them, to the auth gate (server/auth.ts setAuthHosts), which reads them at each request",
    only: ["own: [config?.self.serveUrl, config?.frontDoor]"],
  },
  "server/attention-signals-wiring.ts": { why: "hands decisionSettings to the attention signals and merge follow-ups, declared", only: ["settings: decisionSettings,"] },
  "server/message-labeller-wiring.ts": { why: "hands decisionSettings to the message labeller, declared", only: ["settings: decisionSettings,"] },
  "server/projects/runtime-routes.ts": {
    why: "a verb run's carry-on chat whose build recorded no mode starts in the host's coding default (playbookRunMode over hostDefaultMode, codingDefaultProfile): your profiles and the helper library reach it only as the default profile, so it is profiles.default's place, never theirs",
    only: ["playbookRunMode(hostDefaultMode())"],
  },
  "server/web-settings.ts": {
    why: "Settings → Experimental's GET and PUT: reads the team briefing's and the plan hand-off's own files for the screen",
    only: ["const read = readTeamBriefing(agentDir);", "alignWorkerCardOn(agentRoot())"],
  },
  "server/share/tunnel/manager.ts": {
    why: "reads only Turn On's consent (quickTunnelAllowed: its own file and SOVA_QUICK_TUNNEL), the place of public-links.turn-on's effect; the route reaches it through the wiring's shareMode, declared",
    only: ["quickAllowed: () => quickTunnelAllowed(env),"],
  },
  "server/push-routes.ts": { why: "Settings → Notifications' own GET", only: ["settings: readPushSettings(),"] },
  "server/provider-limits.ts": { why: "Settings → Models' At once GET and PUT", only: ["const stored = readProviderLimits(agentDir);"] },
  "server/testing/overseer-memory.ts": { why: "a test server's seam that turns the Overseer's memory off, writing the file as its switch does" },
  "server/profile-editor.ts": { why: "Settings → Profiles' editor: reads both halves and the default to write them" },
  "server/profile-editor-routes.ts": { why: "Settings → Profiles' save routes, and the mode menu's Save Current As Profile, Update and Make Default: they write the files" },
  "server/coding-default-profile.ts": { why: "hands the hidden marks into the joined list it reads the default from; a hidden profile is still listed and may be the default", only: ["hidden: readHidden(),"] },
  "server/merge-queue/settings.ts": { why: "Settings → Merge Queue's view: builds the values the screen shows, and where each comes from" },
  "server/merge-queue/settings-routes.ts": { why: "Settings → Merge Queue's own save routes: the project file's confirm and this computer's models" },
  "server/merge-queue/queue.ts": {
    why: "the queue's view hands the review's and merge thread's models to Settings → Merge Queue",
    only: ["const picks = readModels(this.store.dir);", "models: { review: await effectiveModel(picks.review, check), thread: await effectiveModel(picks.thread, check) },"],
  },
  "server/project-settings.ts": {
    why: "a project's settings page (the project overseer's) shows the queue's scan from the project file, and proposes changes as cards the user applies",
    only: ['const scan = (JSON.parse(text ?? "null") as { merge?: { scan?: unknown } } | null)?.merge?.scan;'],
  },
  "server/approvals-routes.ts": { why: "Settings → General's own GET and PUT of New context files and skills start on (its body's field has the switch's name)" },
  "server/claude-accounts.ts": { why: "Settings → Accounts' Claude logins service: shows the pool beside the registry, and writes a pooled login's name and Use switch through the pool agent" },
  "server/claude-pool/pool-test-fixtures.ts": { why: "the pool's test fixtures (a module the integration tests load), never run by Sova" },
  "server/mcp/view.ts": { why: "Settings → MCP Servers' list and a project page's: the rows the screens show (only server/mcp/routes.ts answers with them)" },
  "server/mcp/rows.ts": { why: "a server's row as Settings → MCP Servers and a project page show it: its switches, tools, approval and state" },
  "server/web/search-settings-routes.ts": { why: "Settings → Search's own GET and PUT, and its Try Again" },
  "server/extension-routes.ts": { why: "Settings → Extensions' own routes: the rows it shows (each extension's state and link trust) and its buttons" },
  "server/chat-manager.ts": { why: "a chat's mode starts as a placeholder read from mode.json, replaced by its own when it binds", only: ["modeState: ModeState = readMode();"] },
  "server/sova-mesh-settings.ts": { why: "a Create chat's mesh settings card reads and writes the file as Settings → Mesh does" },
  "server/share/share-state.ts": { why: "reads the linked computers' list for a via gateway's name, never this host's settings", only: ["const r = readPeers();"] },
  "server/public-links-routes.ts": { why: "Settings → Public links' own GET and PUT, its visitor switches, and its Turn On, Verify and Cancel" },
  "server/outreach/routes.ts": { why: "Settings → Outreach's own GET and PUT, an organization's sender pick, and the sender's buttons" },
  "server/mode.ts": { why: "the mode menu's answer: shows the memory choice new chats start on", only: ["readModeFile(), defaultMemoryChoice())"] },
  "server/voice/voice-devices-test-fixtures.ts": { why: "the voice tests' fixtures (a module the unit and integration tests load), never run by Sova" },
  "shared/settings/mesh.ts": { why: "the declarations themselves: a key's name is no read", only: ['key: "self.label",'] },
  "server/mesh/index.ts": {
    why: "the mesh's runtime handing its settings out (readMeshSettings, meshCardState, both declared readers; GET /api/mesh's front door, which the page's own followers read) and Settings → Mesh's own PUT; its own reads of a key stay places",
    only: [
      "const loginKinds = pinned ?? c.loginKinds;",
      "frontDoor: c.frontDoor,",
      "frontDoor: settings.frontDoor,",
      "typeof body.frontDoor === \"string\" && problemOf(FRONT_DOOR_RULE, body.frontDoor)",
      "if (body.loginKinds !== undefined && pinned && (body.loginKinds ?? \"all\") !== pinned)",
      "frontDoor: body.frontDoor !== undefined ? body.frontDoor : base.config.frontDoor,",
      "if (body.loginKinds !== undefined) next.loginKinds = body.loginKinds;",
    ],
  },
  "shared/settings/public-links.ts": { why: "the declarations themselves: a setting's id is no read", only: ['"public-links.gateway"'] },
  "src/components/MeshSettings.tsx": { why: "Settings → Mesh's own form: shows and saves the host's name, the sync switches, the login kinds and the front door" },
  "src/lib/mesh-draft.ts": { why: "Settings → Mesh's form's draft: what the footer saves" },
  "src/components/PublicLinksSettings.tsx": { why: "Settings → Public links' own form: shows and saves the route, the gateway and the ingress port" },
  "src/lib/public-links.ts": { why: "Settings → Public links' form's words and draft" },
  "src/lib/opens-at.ts": { why: "Settings → Public links' Opens at picker: the choices the form offers and the patch it saves" },
  "server/share/candidate.ts": { why: "Settings → Public links' save (server/public-links-routes.ts) checks a new address it hands in before keeping it" },
  "server/share/router.ts": {
    why: "the ports it reads are the registry's rows, the ingress port each routed host stated in its snapshot, never this host's setting (its gateway block is gatewaySetting's, declared)",
    only: ["hit.ingressPort", "s.ingressPort"],
  },
  "server/share/registry.ts": {
    why: "the ports it reads are the hosts' snapshot rows it keeps, never this host's setting",
    only: ["snap.ingressPort", "row.host.ingressPort", "h.ingressPort"],
  },
  "src/lib/typography.ts": { why: "names the fonts' key and parses it; src/lib/theme.ts, its owner, opens it", only: ['export const TYPOGRAPHY_KEY = "sova:typography";'] },
};

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (name === "node_modules" || name.startsWith(".")) return [];
    return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(name) && !/\.test\.|test\.helper/.test(name) ? [p] : [];
  });
}
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** An import's specifier written in `file`, as the repo path it names without its extension; a package's stays as written. */
const resolved = (file: string, spec: string) => (spec.startsWith(".") ? normalize(join(dirname(file), spec)).replace(/\.tsx?$/, "") : spec);

/** Each source's imports, parsed once: named or destructured (`{ a, b as c }` → a, b) and namespaces (`* as m`, `m = await import(…)`). */
const sources = ["server", "src", "shared", "pi-config/extensions"]
  .flatMap((d) => files(join(ROOT, d)))
  .map((p) => {
    const path = relative(ROOT, p);
    const text = readFileSync(p, "utf8");
    const named = [...text.matchAll(/import\s*\{([^}]*)\}\s*from\s*["']([^"']+)["']/g), ...text.matchAll(/\{([^{}]*)\}\s*=\s*await\s+import\(\s*["']([^"']+)["']/g)].map((m) => ({
      from: resolved(path, m[2]!),
      names: m[1]!.split(",").map((s) => s.trim().split(/\s*(?:as|:)\s+/)[0]!),
    }));
    const spaces = [...text.matchAll(/import\s*\*\s*as\s+(\w+)\s+from\s*["']([^"']+)["']/g), ...text.matchAll(/(\w+)\s*=\s*await\s+import\(\s*["']([^"']+)["']/g)].map((m) => ({ from: resolved(path, m[2]!), ns: m[1]! }));
    return { path, text, named, spaces };
  });

/**
 * The modules that import one of a store's readers from its module and use it: a named or destructured
 * import used beyond its import (called, or handed on), or a namespace whose member it reaches (`m.reader`).
 * A module's exempt uses (NOT_PLACES `only`) are taken out before counting, so any other use still counts.
 */
function readersOf(store: StoreId, exempt = false, key?: string): string[] {
  const found = new Set<string>();
  const strip = (f: (typeof sources)[number]) => (exempt ? (NOT_PLACES[f.path]?.only ?? []).reduce((t, use) => t.split(use).join(""), f.text) : f.text);
  for (const r of READERS[store] ?? []) {
    if (key !== undefined && !("access" in r && r.key === key)) continue;
    if ("access" in r) {
      for (const f of sources) if (r.access.test(strip(f))) found.add(f.path);
      continue;
    }
    const { module, names } = r;
    const target = module.startsWith("pi-config/") ? module : `server/${module}`;
    for (const f of sources) {
      const imported = f.named.filter((i) => i.from === target).flatMap((i) => i.names);
      const ns = f.spaces.filter((s) => s.from === target).map((s) => s.ns);
      if (!imported.length && !ns.length) continue;
      const text = strip(f);
      const uses = (n: string) => (text.match(new RegExp(`\\b${esc(n)}\\b`, "g")) ?? []).length >= 2;
      if (names.some((n) => (imported.includes(n) && uses(n)) || ns.some((m) => new RegExp(`\\b${m}\\.${esc(n)}\\b`).test(text)))) found.add(f.path);
    }
  }
  return [...found].sort();
}

const declaredStores = [...new Set(settingsList().flatMap((d) => (isSetting(d) ? [d.store] : isAction(d) && d.store ? [d.store] : [])))];

test("every store with declared settings has its readers listed here", () => {
  assert.deepEqual(declaredStores.filter((s) => !(STORES[s] as Store).single && !READERS[s] && !READ_POINTS[s]), []);
});

test("a store with one read point has its test and no rows here", () => {
  for (const [store, file] of Object.entries(READ_POINTS)) {
    assert.ok(statSync(join(ROOT, file!)).isFile(), `${store}: ${file} is its read point's test`);
    assert.equal(READERS[store as StoreId], undefined, `${store}: its read point's test scans its readers`);
  }
});

for (const store of declaredStores.filter((s) => READERS[s]))
  test(`each module that reads ${store} is a place a declaration names, or not a place`, () => {
    // A setting's places, and a button's that changes the store.
    const named = new Set(settingsList().filter((d) => (isSetting(d) || isAction(d)) && d.store === store).flatMap((d) => placesOf(d).flatMap((p) => p.by)));
    const owner = (STORES[store] as Store).owner;
    const beyondExempt = new Set(readersOf(store, true));
    const exempt = (m: string) => !!NOT_PLACES[m] && (!NOT_PLACES[m]!.only || !beyondExempt.has(m));
    const unplaced = readersOf(store).filter((m) => m !== owner && !named.has(m) && !exempt(m) && !(READERS[store] ?? []).some((r) => "module" in r && m === `${r.module.startsWith("pi-config/") ? "" : "server/"}${r.module}.ts`));
    assert.deepEqual(unplaced, [], `reads ${store} and no declaration names it: add it to a follower's by, or to NOT_PLACES with why`);
  });

// A key read off a parsed config or an API object: each module that reads it is a place of the setting kept there.
for (const store of declaredStores)
  for (const key of (READERS[store] ?? []).flatMap((r) => ("access" in r && r.key ? [r.key] : [])))
    test(`each module that reads ${store}'s ${key} is a place of the setting kept there, or not a place`, () => {
      const kept = settingsList().filter((d) => isSetting(d) && d.store === store && d.key === key);
      assert.ok(kept.length, `no setting is kept at ${store}'s ${key}`);
      const named = new Set(kept.flatMap((d) => placesOf(d).flatMap((p) => p.by)));
      const owner = (STORES[store] as Store).owner;
      const beyondExempt = new Set(readersOf(store, true, key));
      const exempt = (m: string) => !!NOT_PLACES[m] && (!NOT_PLACES[m]!.only || !beyondExempt.has(m));
      // Only the store's owner is exempt: a module that hands the store's readers out may still read the key itself.
      const unplaced = readersOf(store, false, key).filter((m) => m !== owner && !named.has(m) && !exempt(m));
      assert.deepEqual(unplaced, [], `reads ${store}'s ${key}: add it to ${kept.map((d) => d.id).join(", ")}'s places, or to NOT_PLACES with why`);
    });

// A mirror of a setting (STORES' `mirror`): each module that reads it is one of that setting's places.
for (const store of STORE_IDS.filter((s) => (STORES[s] as Store).mirror))
  test(`each module that reads ${store} is a place of the setting it mirrors, or not a place`, () => {
    const { mirror, owner } = STORES[store] as Store;
    const d = settingsList().find((x) => x.id === mirror!.of)!;
    const named = new Set([mirror!.by, ...placesOf(d).flatMap((p) => p.by)]);
    const beyondExempt = new Set(readersOf(store, true));
    const exempt = (m: string) => !!NOT_PLACES[m] && (!NOT_PLACES[m]!.only || !beyondExempt.has(m));
    const isReader = (m: string) => (READERS[store] ?? []).some((r) => "module" in r && m === `${r.module.startsWith("pi-config/") ? "" : "server/"}${r.module}.ts`);
    const unplaced = readersOf(store).filter((m) => m !== owner && !named.has(m) && !exempt(m) && !isReader(m));
    assert.deepEqual(unplaced, [], `reads ${store}, a mirror of ${mirror!.of}: add it to that setting's places, or to NOT_PLACES with why`);
  });

test("the scan itself finds the readers it should", () => {
  assert.ok(readersOf("decisions").includes("server/overseer.ts"));
  assert.ok(readersOf("baton").includes("server/baton.ts"));
  assert.ok(readersOf("baton").includes("server/owner-page.ts"), "a dynamic import counts");
  assert.ok(readersOf("default-profile").includes("server/projects/runtime-routes.ts"), "a dynamic import inside a function body counts");
  assert.ok(readersOf("decisions").includes("server/reconcile.ts"), "a namespace's member counts");
  assert.ok(readersOf("decisions").includes("server/message-labeller-wiring.ts"), "a reader handed on, not called, counts");
  assert.ok(!readersOf("decisions").includes("server/harness/boundary-scan.ts"), "its own isExcluded isn't Decisions'");
  assert.ok(readersOf("memory").includes("server/memory/chat.ts"), "an import beside its module (./settings) counts");
  assert.ok(readersOf("merge-def").includes("server/worktree-retire.ts"), "a read of a declared key off a parsed definition counts");
  assert.ok(readersOf("peers").includes("server/auth-hosts-wiring.ts"), "the front door read off the mesh's config counts");
  assert.ok(!readersOf("peers", false, "frontDoor").includes("server/mesh/details.ts"), "another key beginning frontDoor isn't the front door");
  assert.ok(readersOf("peers", false, "self.label").includes("server/claude-pool/index.ts"), "a key read off the mesh's API object handed in counts");
  assert.ok(!readersOf("peers", false, "self.label").includes("server/sync/logins.ts"), "a module reading another key of the same store isn't this key's reader");
  assert.ok(readersOf("public-links").includes("server/tour-routes.ts"), "a reader the share code hands on (routeSetting) counts");
  assert.ok(readersOf("peers").includes("server/create-settings-run.ts"), "the mesh's state as handed to a Create chat counts");
  assert.ok(readersOf("peers").includes("server/provider-keys.ts"), "the mesh's logins switch read through the ChatGPT row's service counts");
  assert.ok(!readersOf("merge-def").includes("src/card-toolkit/commands.gen.ts"), "a verb's name in a string isn't a read");
  assert.ok(!readersOf("memory").some((m) => m.startsWith("server/outreach/")), "another folder's ./settings isn't Memory's");
  assert.ok(!readersOf("decisions", true).includes("server/app.ts"), "a composition root's hand-on uses are exempt");
  assert.ok(readersOf("topic-outline").includes("pi-config/extensions/topic-outline/index.ts"), "a pi-config module's own reader counts");
  assert.ok(readersOf("mode-default").includes("server/modes/engine.ts"), "a mirror's readers are found like a store's");
});

test("an exempt use is one the module still has, so an exemption can't outlive the code it names", () => {
  const stale = Object.entries(NOT_PLACES).flatMap(([path, { only }]) => {
    const f = sources.find((s) => s.path === path);
    if (!f) return [`${path}: no such module`];
    return (only ?? []).filter((use) => !f.text.includes(use)).map((use) => `${path}: ${use}`);
  });
  assert.deepEqual(stale, []);
});

test("the scan itself: another use of a reader in an exempt composition root still counts", () => {
  const path = "server/app.ts";
  const f = sources.find((s) => s.path === path)!;
  const i = sources.indexOf(f);
  sources[i] = { ...f, text: `${f.text}\nconst x = decisionSettings();\n` };
  try {
    assert.ok(readersOf("decisions", true).includes(path));
  } finally {
    sources[i] = f;
  }
});
