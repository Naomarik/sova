/**
 * Each store's owner as the settings checks read it (server/settings-in-force.test.ts,
 * server/settings-stores.test.ts): how the owner reads a whole document of its store, how one setting's
 * value is picked out of what it read, and sample values for the kinds no edge list can generate. The
 * owners are today's (server/*-settings.ts, pi-config's parsers): nothing here reads a file the owner
 * doesn't, and nothing changes one.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { valueAt, type Setting, type SettingId, type StoreId } from "../shared/settings";
import { normalizeDecisionSettings } from "./decide-settings";
import { readBatonSettings } from "./baton-settings";
import { reconcileOn } from "../src/lib/decision-form";
import { RECONCILE_DEFAULT } from "../shared/decisions";
import { parseChoice } from "../pi-config/extensions/mode/delegate.ts";
import { normalizeMemorySettings } from "./memory/settings";
import { parseSettings, readNotes, readOverseerSettings } from "./overseer-store";
import type { OverseerCaps, OverseerSettings } from "../shared/protocol";
import { readSummarizerSettings } from "./topic-outline-settings";
import { normalizeSessionTitleSettings } from "./session-titles-settings";
import { sameChoice } from "../pi-config/extensions/mode/delegate.ts";
import { readWebSettings } from "./web-settings";
import { readModelPolicy } from "./model-policy";
import { agentRoot } from "./state-root";
import { parseProviderLimits } from "../pi-config/extensions/provider-limits/gate.ts";
import { parsePushSettings } from "./push-store";
import type { PushSettings } from "../shared/protocol";
import { stateRoot } from "./state-root";
import { eagernessOf, parseAlignSettings } from "../pi-config/extensions/mode/align-settings.ts";
import { parseTeamBriefing } from "../pi-config/extensions/subagents/briefing.ts";
import { parseAlignWorkerCard } from "../pi-config/extensions/mode/align-worker-card.ts";
import { readProfiles } from "./profiles-store";
import { parseSubagentProfiles } from "../pi-config/extensions/subagents/subagent-profiles.ts";
import { builtinHelpers } from "../pi-config/extensions/subagents/builtin-profiles.ts";
import { readDefaultProfileFile } from "./default-profile";
import { parseDefinition, type ProjectDef } from "../shared/project-contract";
import { QueueSwitch } from "./merge-queue/switch";
import { servedKey } from "./merge-queue/served-key";
import { projectKey } from "./merge-queue/store";
import { readOverride } from "./merge-queue/strategy";
import { readScanOverride } from "./merge-queue/scan-level";
import { readModels } from "./merge-queue/models";
import { normalizeRecentCount } from "../src/lib/recent";
import { parseCompressWork } from "../src/lib/work-compression";
import { parseShowSummaries } from "../src/lib/summary-line";
import { parseRowHoverCard } from "../src/lib/row-hover-card";
import { allowWithoutAsking, contextApprovalPath } from "./context-approval-setting";
import { AgentCpu } from "./agent-cpu";
import { parseSource, readUpdatesFile } from "./updates/state";
import { readAccounts } from "../pi-config/extensions/claude-code/accounts.ts";
import { emptyDoc, newPoolLogin, parseDoc } from "./claude-pool/doc";
import { initialAccountTab } from "../src/lib/provider-keys";
import { createHash } from "node:crypto";
import { readMcpFile } from "./mcp/config";
import { readRow } from "./mcp/store";
import { readSearchSettings } from "./web/local-service";
import { listedExtensions } from "./extensions";
import { readLinkTrustFile } from "./extension-link-trust";
import { readSavedMode } from "./mode-state";
import { defaultSelfId, readPeers } from "./mesh/peers";
import { effectivePublicLinks, readStoredPublicLinks } from "./public-links";
import { readVisitorLogging } from "./visitor-logging";
import { readOutreachState } from "./outreach/settings";
import { utimesSync } from "node:fs";
import { SHARE_PORT_DEFAULT } from "../shared/public-links";
import { loadDefaults } from "./web-defaults";
import { legacyProfile, loadSubagentProfiles, readProfilesDefault, resolveSubagents } from "../pi-config/extensions/subagents/subagent-profiles.ts";
import { parseStoredThemes } from "../src/lib/theme";
import { MONO_FONTS, TEXT_FONTS, parseTextSize, parseTypography } from "../src/lib/typography";
import { readKeyboardSets } from "./keybindings";
import { parseKeyboardPick } from "../shared/keyboard-sets";
import { readSettings as readVoiceSettings } from "./voice/settings";
import { CATALOG as VOICE_CATALOG } from "./voice/pins";

const dir = mkdtempSync(join(tmpdir(), "sova-settings-owners-"));
export const cleanupOwners = () => rmSync(dir, { recursive: true, force: true });
let n = 0;
/** Read a whole document through an owner that reads a file. */
const viaFile =
  <T>(read: (file: string) => T) =>
  (doc: unknown): T => {
    const file = join(dir, `${++n}.json`);
    writeFileSync(file, doc === undefined ? "" : JSON.stringify(doc));
    return read(file);
  };

/** A store's owner: how it reads a whole document, and a whole valid one to set values into. */
export interface StoreOwner {
  read: (doc: unknown) => unknown;
  base: Record<string, unknown>;
}
export const STORE_OWNERS: Partial<Record<StoreId, StoreOwner>> = {
  decisions: {
    read: normalizeDecisionSettings,
    base: { version: 1, jev: { enabled: true }, fallback: null, features: { attention: false, tags: false }, exclusions: [], neverSendTui: false },
  },
  baton: { read: viaFile(readBatonSettings), base: {} },
  overseer: { read: viaFile(readOverseerSettings), base: { version: 2 } },
  // A file of one value, read as its owner reads it: its raw text, never JSON.
  "overseer-notes": {
    read: (doc) => {
      const file = join(dir, `${++n}.md`);
      if (typeof doc === "string") writeFileSync(file, doc);
      return readNotes(file);
    },
    base: {},
  },
  // What the owner reads from the file is the chain it runs: kept here under the key it lives at.
  "topic-outline": { read: (doc) => ({ summarizers: viaFile(readSummarizerSettings)(doc).settings }), base: {} },
  "session-titles": { read: normalizeSessionTitleSettings, base: { version: 1 } },
  // Sova's settings.json is read from its one place (a path fixed when the module loads, under the scratch state dir);
  // only this file's keys come back: the plan hand-off and team briefing ride the same answer from files of their own.
  web: {
    read: (doc) => {
      const file = join(stateRoot(), "settings.json");
      mkdirSync(stateRoot(), { recursive: true });
      if (doc === undefined) rmSync(file, { force: true });
      else writeFileSync(file, JSON.stringify(doc));
      const r = readWebSettings();
      return { version: 1, experimental: { antigravity: r.experimental.antigravity }, alignment: r.alignment, storage: r.storage };
    },
    base: { version: 1 },
  },
  // The extension's whole-file strict read: one refused field and every field is its default.
  align: { read: (doc) => strictOr(parseAlignSettings, doc, { version: 1, style: "pm", visuals: false }), base: { version: 1, style: "pm", visuals: false } },
  "team-briefing": { read: (doc) => strictOr(parseTeamBriefing, doc, { version: 1, on: false, mode: "all" }), base: { version: 1, on: false } },
  "align-worker-card": { read: (doc) => strictOr(parseAlignWorkerCard, doc, { version: 1, on: false }), base: { version: 1 } },
  push: { read: (doc) => parsePushSettings(doc, false), base: { version: 1 } },
  // The policy file is read from its one place (fixed when the module loads, under the scratch agent dir); the old
  // Subagent models file it falls back to is never there.
  "model-policy": { read: (doc) => policyOf(doc), base: { version: 1, subagentDisabledModels: [] } },
  // The gate's whole-file strict read: a file it refuses is the defaults (limitsInEffect).
  "provider-limits": {
    read: (doc) => {
      const r = parseProviderLimits(doc);
      return { version: 1, limits: r.ok ? r.value.limits : { zai: 5, "ollama-cloud": 10 } };
    },
    base: { version: 1, limits: {} },
  },
  // Yours as the listings read the file: one profile it refuses and none of yours is listed.
  "session-profiles": { read: (doc) => ({ version: 1, profiles: mineOf(doc) ?? [] }), base: { version: 1, profiles: [] } },
  // The library as every reader reads it: absent or refused is an empty one (a refused one sends chats to the older
  // helper files instead, which no setting here keeps).
  // An absent library is empty (the built-ins apply); one that can't be read resolves from the older helper files.
  "subagent-profiles": { read: (doc) => ({ version: 1, profiles: resolvesFromLegacy(doc) ? legacyHelpers() : (libraryOf(doc) ?? []) }), base: { version: 1, profiles: [] } },
  // The chosen default: none while the file is missing or refused, or an older build's "off".
  "default-profile": { read: (doc) => ({ version: 1, profile: chosenDefault(doc) ?? null }), base: { version: 1, profile: "mine" } },
  // The definition read whole and strictly, as the queue reads the target's: refused is no definition.
  "merge-def": { read: (doc) => ({ version: 1, ...(defOf(doc) ?? {}) }), base: { version: 1 } },
  "merge-queue-switch": {
    read: (doc) => {
      const base = join(dir, `q${++n}`);
      const root = join(dir, `root${n}`);
      mkdirSync(root, { recursive: true });
      const file = join(base, projectKey(servedKey(root)), "switch.json");
      mkdirSync(join(file, ".."), { recursive: true });
      if (doc !== undefined) writeFileSync(file, JSON.stringify(doc));
      return { v: 1, on: new QueueSwitch(base).isOn(root) };
    },
    base: { v: 1 },
  },
  "merge-queue-strategy": { read: (doc) => ({ how: readOverride(inQueueDir("strategy.json", doc))?.how ?? null }), base: {} },
  "merge-queue-scan": { read: (doc) => ({ v: 1, level: readScanOverride(inQueueDir("scan.json", doc))?.level ?? null }), base: { v: 1 } },
  "merge-queue-models": { read: (doc) => readModels(inQueueDir("models.json", doc)), base: {} },
  // This browser's values, each one stored string read by its module's own parse (src/lib).
  "browser-recent-count": { read: (doc) => normalizeRecentCount(doc ?? null), base: {} },
  "browser-compress-work": { read: (doc) => parseCompressWork(typeof doc === "string" ? doc : null), base: {} },
  "browser-show-summaries": { read: (doc) => parseShowSummaries(typeof doc === "string" ? doc : null), base: {} },
  "browser-row-hover-card": { read: (doc) => parseRowHoverCard(typeof doc === "string" ? doc : null), base: {} },
  // Read from its one place under the scratch state dir: absent is on, anything unreadable asks first.
  "context-approval": {
    read: (doc) => {
      mkdirSync(stateRoot(), { recursive: true });
      if (doc === undefined) rmSync(contextApprovalPath(), { force: true });
      else writeFileSync(contextApprovalPath(), JSON.stringify(doc));
      return { allowWithoutAsking: allowWithoutAsking() };
    },
    base: {},
  },
  // The saved ceiling only (no cgroup, no command: what it reads from its file).
  "agent-cpu": {
    read: (doc) => {
      const file = join(dir, `cpu${++n}.json`);
      if (doc !== undefined) writeFileSync(file, JSON.stringify(doc));
      return { maxCores: new AgentCpu({ file: () => file, tree: {} as never, legacyBusy: () => false }).saved() };
    },
    base: {},
  },
  updates: {
    read: (doc) => {
      const file = join(dir, `u${++n}.json`);
      if (doc !== undefined) writeFileSync(file, JSON.stringify(doc));
      return readUpdatesFile(file);
    },
    base: {},
  },
  memory: { read: normalizeMemorySettings, base: { version: 1, summarizer: { primary: { backend: "claude-code", model: "claude-haiku-5-5", effort: "low" }, fallback: null } } },
  // The registry as every reader reads it: absent or malformed is no added login and no device entry.
  "claude-accounts": { read: (doc) => accountsOf(doc).value, base: { version: 1, logins: [], devices: {} } },
  // The pool document as the pool agent reads its file: one it refuses is the empty pool.
  "claude-pool": { read: (doc) => parseDoc(doc) ?? emptyDoc(), base: { version: 1, keeper: { value: "dev-a", at: 1, by: "dev-a" }, order: { value: [], at: 1, by: "dev-a" }, logins: {} } },
  // The tab last open, as Accounts opens on it with no link asking for one.
  "browser-accounts-tab": { read: (doc) => initialAccountTab(null, typeof doc === "string" ? doc : null), base: {} },
  "search-settings": { read: viaFile(readSearchSettings), base: { version: 1 } },
  // The manifest as every reader lists it, from its place under the scratch state dir: one it can't read lists none.
  extensions: { read: (doc) => ({ version: 1, extensions: extensionsOf(doc) ?? [] }), base: { version: 1, extensions: [] } },
  // The modes saved for new sessions, read from a file holding `doc` (no new user's starting modes beside it).
  "mode-default": { read: viaFile((file) => readSavedMode(file)), base: { version: 1, mode: "delegate", strict: true, minorModes: ["align"], shortcut: "alt+h", viewerShortcut: "alt+v", minorShortcuts: { align: "alt+a" } } },
  // The mesh's file as its owner reads it, whole and strictly: one it refuses is the runtime's empty config (the host named
  // by its host name, every category syncs, no front door).
  peers: { read: (doc) => peersOf(doc) ?? { self: { id: defaultSelfId(), label: defaultSelfId() }, sync: {}, frontDoor: null, peers: [] }, base: { version: 1, self: { id: "box", label: "Box" }, peers: [], sync: {}, frontDoor: null } },
  // The effective setting every reader reads, with no environment pin: no file is Free, one that can't be read is off.
  "public-links": { read: (doc) => publicLinksOf(doc).file, base: { version: 1, route: "quick" } },
  // The two switches read whole; each write gets a time of its own, as the owner re-reads by size and time.
  "visitor-logging": { read: (doc) => inStateStamped("visitor-logging.json", doc, readVisitorLogging), base: { version: 1, logVisitors: false, forwardIp: false } },
  // The file as every send reads it, strictly: one it can't use is off.
  outreach: { read: (doc) => outreachOf(doc).file, base: { version: 1, sender: "off", acceptFrom: [], paused: false } },
  "web-defaults": { read: viaFile((file) => loadDefaults(file)), base: { version: 1, model: "prov/model", thinking: "high" } },
  "subagent-profiles-default": {
    read: (doc) => {
      const agentDir = join(dir, `agent${++n}`);
      mkdirSync(agentDir, { recursive: true });
      if (doc !== undefined) writeFileSync(join(agentDir, "subagent-profiles-default.json"), JSON.stringify(doc));
      const r = readProfilesDefault(agentDir);
      return r.state === "ok" ? r.value : {};
    },
    base: { version: 1, default: "mine" },
  },
  // The link trusts as their owner reads them: one it can't read trusts none.
  "extension-link-trust": { read: (doc) => inState("extension-link-trust.json", doc, readLinkTrustFile), base: { version: 1, trusted: {} } },
  // The list as every reader reads it: one that can't be read, or has no mcpServers object, lists no server.
  "mcp-list": { read: (doc) => ({ mcpServers: mcpListOf(doc).entries }), base: { mcpServers: {} } },
  // A row as its owner reads it from its place under the scratch state dir: a field it can't use reads as its default.
  "mcp-rows": {
    read: (doc) => {
      const file = join(stateRoot(), "mcp", `${createHash("sha256").update("computer\0owners-row").digest("hex").slice(0, 32)}.json`);
      mkdirSync(join(stateRoot(), "mcp"), { recursive: true });
      if (doc === undefined) rmSync(file, { force: true });
      else writeFileSync(file, JSON.stringify(doc));
      return readRow({ kind: "computer" }, "owners-row");
    },
    base: { settings: { newChats: true, offTools: [] }, versions: [] },
  },
  // This browser's look: each record the stored text its owner parses (src/lib/theme.ts, src/lib/typography.ts).
  "browser-theme": { read: (doc) => themesOf(doc), base: { v: 2 } },
  "browser-typography": { read: (doc) => parseTypography(doc === undefined ? null : JSON.stringify(doc)), base: {} },
  "browser-text-size": { read: (doc) => parseTextSize(typeof doc === "string" ? doc : null), base: {} },
  // The sets as the server reads the file, with a release of no actions: freezing Sova's defaults into each set is the
  // owner's upkeep of every value alike, and would hide which value is in force.
  "keyboard-sets": { read: (doc) => keyboardSetsOf(doc), base: { version: 2, revision: 3, sets: [{ id: "default", name: "Default", defaults: {}, overrides: {} }] } },
  "browser-keyboard-set": { read: (doc) => parseKeyboardPick(typeof doc === "string" ? doc : null), base: {} },
  // The keys last in force, kept as the set in force's table is written (src/lib/keyboard-sets.ts putInForce): action ids.
  "browser-keyboard-keys": { read: (doc) => (doc !== null && typeof doc === "object" && !Array.isArray(doc) ? doc : {}), base: {} },
  "voice-settings": { read: (doc) => voiceOf(doc), base: { version: 1, models: {}, devices: {} } },
};

/** The voice file as its owner reads it: every field checked and defaulted. */
const voiceOf = viaFile(readVoiceSettings);

/** The keyboard sets file as the server reads it: its revision and sets. */
const keyboardSetsOf = viaFile((file) => {
  const a = readKeyboardSets(file, { ids: [], defaults: {} });
  return { revision: a.revision, sets: a.document.sets };
});
const SETS = [
  [{ id: "work", name: "Work", defaults: { "go.settings": "Alt+S" }, overrides: { "go.settings": null } }],
  [{ id: "default", name: "Default", defaults: {}, overrides: {} }, { id: "two", name: "Two", defaults: {}, overrides: { "go.agents": "Alt+G a" } }],
  [{ id: "Bad Id", name: "x", defaults: {}, overrides: {} }],
  [],
];

/** The theme record as its owner reads the stored text. */
const themesOf = (doc: unknown) => parseStoredThemes(doc === undefined ? null : JSON.stringify(doc)).record;
/** The single theme stored before there were two picks, as old records hold it: each becomes its base's pick, or nothing. */
const OLD_THEMES = [{ id: "solar", base: "light", tokens: { bg: "#fff" } }, { id: "nord", base: "dark", tokens: {} }, { id: "", base: "light" }, { id: "x", base: "dusk" }];
/** Every face the owner's catalogue has: a face the declaration doesn't list would read as the theme's own there and as the face here. */
const faces = (key: "text" | "mono", list: readonly { id: string }[]) => list.map((f) => ({ [key]: f.id }));

/** A store under the scratch state dir holding `doc` (none when undefined), read by its owner. */
function inState<T>(name: string, doc: unknown, read: () => T): T {
  const file = join(stateRoot(), name);
  mkdirSync(stateRoot(), { recursive: true });
  if (doc === undefined) rmSync(file, { force: true });
  else writeFileSync(file, JSON.stringify(doc));
  return read();
}
/** Each installed extension's entry as the manifest's readers list it; null when the manifest can't be read. */
const extensionsOf = (doc: unknown) => inState("extensions.json", doc, () => listedExtensions()?.map((l) => l.raw) ?? null);
/** The mesh's config read from a file holding `doc`, or null when its owner refuses it. */
function peersOf(doc: unknown) {
  const file = join(dir, `peers${++n}.json`);
  if (doc !== undefined) writeFileSync(file, JSON.stringify(doc));
  const r = readPeers(file);
  return r.ok ? r.config : null;
}
/** One value of the mesh's config, or undefined while its owner refuses the file. */
const meshed = (pick: (c: NonNullable<ReturnType<typeof peersOf>>) => unknown) => (_raw: unknown, doc: unknown) => {
  const c = peersOf(doc);
  return c ? pick(c) : undefined;
};
/** As inState, the file stamped with a time of its own (an owner that caches by size and time reads it anew). */
function inStateStamped<T>(name: string, doc: unknown, read: () => T): T {
  return inState(name, doc, () => {
    if (doc !== undefined) utimesSync(join(stateRoot(), name), 1_000_000 + ++n, 1_000_000 + n);
    return read();
  });
}
/** The public links setting as its readers read it, from its file under the scratch state dir, with no pin. */
const publicLinksOf = (doc: unknown) => inState("public-links.json", doc, () => ({ stored: readStoredPublicLinks(), ...effectivePublicLinks(readStoredPublicLinks(), {}) }));
/** One field of the effective file, or undefined while the stored file can't be read (it then reads as off). */
const linked = (pick: (f: ReturnType<typeof publicLinksOf>["file"]) => unknown) => (_raw: unknown, doc: unknown) => {
  const r = publicLinksOf(doc);
  return r.stored.kind === "ok" ? pick(r.file) : undefined;
};
/** One visitor switch, or undefined while the file isn't whole and usable. */
const visitors = (key: "logVisitors" | "forwardIp") => (_raw: unknown, doc: unknown) => {
  const v = doc as Record<string, unknown> | null;
  const usable = !!v && typeof v === "object" && v.version === 1 && typeof v.logVisitors === "boolean" && typeof v.forwardIp === "boolean" && Object.keys(v).length === 3;
  return usable ? inStateStamped("visitor-logging.json", doc, readVisitorLogging)[key] : undefined;
};
/** The outreach file as its owner reads it from its place under the scratch state dir. */
const outreachOf = (doc: unknown) => inState("outreach.json", doc, readOutreachState);
/** One value of the outreach file, or undefined while its owner ignores the file (no file, or a problem). */
const outreached = (pick: (f: ReturnType<typeof outreachOf>["file"]) => unknown) => (_raw: unknown, doc: unknown) => {
  const r = outreachOf(doc);
  return doc !== undefined && !r.problem ? pick(r.file) : undefined;
};
/** The MCP list read from a file holding `doc`, as its owner reads it. */
function mcpListOf(doc: unknown) {
  const file = join(dir, `mcp${++n}.json`);
  if (doc !== undefined) writeFileSync(file, JSON.stringify(doc));
  return readMcpFile(file, "computer");
}

/** The Claude registry read from a file holding `doc`, as its owner reads it. */
function accountsOf(doc: unknown) {
  const agentDir = join(dir, `agent${++n}`);
  mkdirSync(agentDir, { recursive: true });
  if (doc !== undefined) writeFileSync(join(agentDir, "claude-accounts.json"), JSON.stringify(doc));
  return readAccounts(agentDir);
}
/** One value of the registry, or undefined while the registry is absent or malformed (no added login, no device entry). */
const registry = (pick: (v: ReturnType<typeof accountsOf>["value"]) => unknown) => (_raw: unknown, doc: unknown) => {
  const r = accountsOf(doc);
  return r.state === "ok" ? pick(r.value) : undefined;
};
/** One value of the pool, or undefined while the document is refused (the empty pool). */
const pooled = (pick: (d: NonNullable<ReturnType<typeof parseDoc>>) => unknown) => (_raw: unknown, doc: unknown) => {
  const d = parseDoc(doc);
  return d ? pick(d) : undefined;
};
const POOL_LOGIN = newPoolLogin({ addedAt: 1, identity: null, label: "Work", enabled: true, device: "dev-a", now: 1 });

/** Your profiles as the listings read the file (server/profiles-store.ts), or undefined when it is refused. */
function mineOf(doc: unknown) {
  const r = viaFile(readProfiles)(doc);
  return r.ok ? r.file.profiles : undefined;
}
/** The helper library as its owner parses the file, or undefined when it is refused. */
function libraryOf(doc: unknown) {
  const r = parseSubagentProfiles(doc);
  return r.ok ? r.value.profiles : undefined;
}
/** What chats resolve their helpers from while the library can't be read: the older helper files, as one profile. */
const legacyHelpers = () => [legacyProfile(agentRoot())];
/** Whether the owner's own resolution falls to the older files for a library holding `doc` (a chat with no pick). */
function resolvesFromLegacy(doc: unknown): boolean {
  if (doc === undefined) return false;
  const agentDir = join(dir, `agent${++n}`);
  mkdirSync(agentDir, { recursive: true });
  writeFileSync(join(agentDir, "subagent-profiles.json"), JSON.stringify(doc));
  return resolveSubagents(agentDir, undefined, loadSubagentProfiles(agentDir), readProfilesDefault(agentDir), null).source === "legacy";
}
/** The default chosen in default-profile.json (server/default-profile.ts), or undefined when none is. */
function chosenDefault(doc: unknown) {
  const r = viaFile(readDefaultProfileFile)(doc);
  return r.state === "ok" && r.profile !== "off" ? r.profile : undefined;
}

/** A project's definition as the queue reads it (shared/project-contract.ts parseDefinition), or undefined when refused. */
function defOf(doc: unknown): ProjectDef | undefined {
  try {
    return parseDefinition(JSON.stringify(doc ?? null));
  } catch {
    return undefined;
  }
}
/** A queue records folder of its own holding `doc` as `name` (absent when undefined). */
function inQueueDir(name: string, doc: unknown): string {
  const q = join(dir, `qd${++n}`);
  mkdirSync(q, { recursive: true });
  if (doc !== undefined) writeFileSync(join(q, name), JSON.stringify(doc));
  return q;
}
/** One `merge` value of the definition: what the queue acts on, from the whole strict read. */
const mergeOwner = (pick: (m: NonNullable<ProjectDef["merge"]>) => unknown, more: Partial<Owner> = {}): Owner => ({
  store: "merge-def",
  pick: (s: ProjectDef) => pick(s.merge ?? {}),
  parse: (_raw, doc) => {
    const def = defOf(doc);
    return def ? pick(def.merge ?? {}) : undefined;
  },
  ...more,
});

/** One setting as its owner reads it. */
export interface Owner {
  store: StoreId;
  pick: (read: any) => unknown;
  /** Valid values of a model, list or editor kind, the first not its default. */
  samples?: unknown[];
  /** The owner's reading of one value, for a setting only its owner reads (`ownerParse`). */
  parse?: (raw: unknown, doc: unknown) => unknown;
  /** The owner's correction against another value of its store (a setting that `dependsOn` one). */
  adjust?: (value: any, doc: unknown) => unknown;
  /** What it inherits when nothing usable is stored (`resolves.inherited`), as its owner works it out from the document. */
  inherited?: (doc: unknown) => { value: unknown; from: string } | undefined;
  /** Whole documents beyond the generated edges, for the cases a dependency makes (the primary set to the default fallback). */
  docs?: unknown[];
  /**
   * The value written out by hand from the document, for a setting whose owner now reads through the in-force rule
   * itself: comparing the rule with that owner would compare it with itself, so both are held to this instead.
   */
  expect?: (doc: unknown) => unknown;
}

/** A worker choice as Decisions reads its fallback (pi-config's parser). */
const choiceOf = (raw: unknown) => {
  if (raw === null) return null;
  const r = parseChoice(raw);
  return "error" in r ? undefined : r;
};

type Dec = ReturnType<typeof normalizeDecisionSettings>;
type Baton = ReturnType<typeof readBatonSettings>;
type Mem = ReturnType<typeof normalizeMemorySettings>;
const mem = (pick: (s: Mem) => unknown, more: Partial<Owner> = {}): Owner => ({ store: "memory", pick, ...more });
const WORKERS = [{ backend: "pi", model: "prov/m", effort: "off" }, { backend: "claude-code", model: "claude-sonnet-4-5", effort: "low" }, { backend: "pi", model: "m", effort: "nope" }];
/** A whole-file strict parse, its defaults when it refuses. */
const strictOr = <T>(parse: (v: unknown) => T | { error: string }, doc: unknown, defaults: T): T => {
  const r = parse(doc);
  return r && typeof r === "object" && "error" in (r as object) ? defaults : (r as T);
};
/** One field of a whole-file strict parse: undefined when the file is refused (every field is then its default). */
const fieldOf =
  <T>(parse: (v: unknown) => T | { error: string }, pick: (v: T) => unknown) =>
  (_raw: unknown, doc: unknown) => {
    const r = parse(doc);
    return r && typeof r === "object" && "error" in (r as object) ? undefined : pick(r as T);
  };
const push = (pick: (s: PushSettings) => unknown, more: Partial<Owner> = {}): Owner => ({ store: "push", pick, ...more });
/**
 * The older helper settings file the owner reads while model-policy.json is missing: its bare lists meant "not for
 * workers". The scratch agent dir always holds one, so a missing policy is read from it.
 */
const LEGACY_POLICY = { version: 1, disabledProviders: ["legacy-provider"], disabledModels: ["legacy-provider/model"] };
/** The policy its owner reads from a document written in its place (none: the older file is read instead). */
function policyOf(doc: unknown) {
  const file = join(agentRoot(), "model-policy.json");
  mkdirSync(join(agentRoot(), "subagents"), { recursive: true });
  writeFileSync(join(agentRoot(), "subagents", "settings.json"), JSON.stringify(LEGACY_POLICY));
  if (doc === undefined) rmSync(file, { force: true });
  else writeFileSync(file, JSON.stringify(doc));
  return readModelPolicy();
}
type Policy = ReturnType<typeof readModelPolicy>;
const policy = (key: keyof Policy): Owner => ({
  store: "model-policy",
  pick: (s) => s[key],
  samples: [["openai"], ["z", "a", "A", " b "], ["no/slash"], [1], Array.from({ length: 201 }, (_, i) => `p${i}`)],
  // The whole document is read at once: its value of this list.
  parse: (_raw, doc) => policyOf(doc)[key],
  // Only while the file is missing does the older one count (a file that is there and unusable reads as nothing off).
  inherited: (doc) => (doc === undefined ? { value: policyOf(undefined)[key], from: "subagents/settings.json" } : undefined),
});
type Titles = ReturnType<typeof normalizeSessionTitleSettings>;
const titles = (pick: (s: Titles) => unknown, more: Partial<Owner> = {}): Owner => ({ store: "session-titles", pick, ...more });
type Ovr = OverseerSettings;
const ovr = (pick: (s: Ovr) => unknown, more: Partial<Owner> = {}): Owner => ({ store: "overseer", pick, ...more });
/** One overseer.json key as its owner's strict parse reads it alone (undefined: refused). */
const ovrStrict =
  <K extends keyof Ovr>(key: K) =>
  (raw: unknown) => {
    const r = parseSettings({ [key]: raw }, true);
    return "error" in r ? undefined : r[key];
  };
const capOf = (key: keyof OverseerCaps) => ovr((s) => s.caps[key]);

/** A worker choice as Memory reads its primary: one that doesn't parse leaves the default. */
const workerOf = (raw: unknown) => {
  const r = parseChoice(raw);
  return "error" in r ? undefined : r;
};
const dec = (pick: (s: Dec) => unknown, more: Partial<Owner> = {}): Owner => ({ store: "decisions", pick, ...more });
const baton = (pick: (s: Baton) => unknown, more: Partial<Owner> = {}): Owner => ({ store: "baton", pick, ...more });

/** Every declared setting but a secret, by id (a check fails for one missing here). */
export const OWNERS: Partial<Record<SettingId, Owner>> = {
  "decisions.jev": dec((s) => s.jev.enabled),
  "decisions.fallback": dec((s) => s.fallback, {
    samples: [{ backend: "pi", model: "prov/m", effort: "off" }, { backend: "claude-code", model: "claude-sonnet-4-5", effort: "low" }, { backend: "pi", model: "m", effort: "nope" }],
    parse: choiceOf,
  }),
  "decisions.attention": dec((s) => s.features.attention),
  // What the server acts on (server/reconcile.ts) and what the row shows (src/lib/decision-form.ts) must be one value.
  "decisions.reconcile": dec((s) => {
    const server = s.features.reconcile ?? RECONCILE_DEFAULT;
    if (server !== reconcileOn(s.features)) throw new Error("reconcile: the row and the server disagree");
    return server;
  }),
  "decisions.message-labels": dec((s) => s.features.messageLabels === true),
  "decisions.never-send-tui": dec((s) => s.neverSendTui),
  "decisions.exclusions": dec((s) => s.exclusions, { samples: [["/a", "~/b"], ["~"], ["/a", "x"], ["/a/", "/a", " ~/c "], Array.from({ length: 120 }, (_, i) => `/f${i}`)] }),
  "memory.summarizer": mem((s) => s.summarizer.primary, { samples: WORKERS, parse: workerOf }),
  "memory.fallback": mem((s) => s.summarizer.fallback, { samples: WORKERS, parse: choiceOf }),
  "memory.size-uniichat": mem((s) => s.sizes?.uniichat),
  "memory.size-zoomable": mem((s) => s.sizes?.zoomable),
  "memory.new-chats-type": mem((s) => s.default?.type ?? "uniichat"),
  "overseer.proactivity": ovr((s) => s.proactivity),
  "overseer.model": ovr((s) => s.model, { samples: ["prov/m", " prov/m ", "claude-code-cli/claude-sonnet-4-5", "no-slash"], parse: ovrStrict("model") }),
  "overseer.thinking": ovr((s) => s.thinking),
  "overseer.running-at-once": capOf("concurrentSessions"),
  "overseer.sessions-created": capOf("createPerTurn"),
  "overseer.prompts-sent": capOf("promptsPerTurn"),
  "overseer.sessions-archived": capOf("archivesPerTurn"),
  "overseer.ideas-explored": capOf("explorePerTurn"),
  "overseer.links-made": capOf("linksPerTurn"),
  "overseer.organization-changes": capOf("orgWritesPerTurn"),
  "overseer.gatherings-started": capOf("gatherPerTurn"),
  "overseer.extension-commands": capOf("extRunsPerTurn"),
  "overseer.pair-notes": ovr((s) => s.pairNotesEachWay),
  "overseer.quick-actions": ovr((s) => s.quickActions, {
    samples: [
      [{ id: "a", label: "A", description: "", prompt: "p" }],
      [{ label: " B ", description: "d", prompt: "q" }, { label: "", prompt: "dropped" }, "x"],
      [{ id: "same", label: "A", prompt: "p" }, { id: "same", label: "B", prompt: "q" }],
      Array.from({ length: 13 }, (_, i) => ({ label: `L${i}`, prompt: "p" })),
    ],
    // The tolerant read keeps every action that parses and drops the rest.
    parse: (raw) => (Array.isArray(raw) && raw.length <= 12 ? (parseSettings({ quickActions: raw }, false) as Ovr).quickActions : undefined),
  }),
  "overseer.notes": { store: "overseer-notes", pick: (s) => s },
  "overseer.explorer": ovr((s) => s.explorer, { samples: [...WORKERS, { backend: "claude-code", model: "claude-opus-5", effort: "medium" }], parse: ovrStrict("explorer") }),
  "overseer.extra-instructions": ovr((s) => s.extraSystemPrompt),
  "overseer.auto-resume": ovr((s) => s.autoResume !== false),
  "overseer.memory": ovr((s) => s.memory ?? null, { samples: [{ on: false, type: "zoomable" }, { on: true, type: "uniichat", size: 64 }, { on: true, type: "uniichat", size: 9999 }, { on: "yes", type: "uniichat" }] }),
  "summaries.line-models": {
    store: "topic-outline",
    pick: (s) => s.summarizers,
    samples: [
      [{ backend: "pi", model: "p/m" }],
      [{ backend: "claude-code", model: "claude-sonnet-4-5", timeoutMs: 1 }, { backend: "pi", model: "a/b" }, { backend: "pi", model: "c/d" }],
      [{ backend: "x", model: "y" }, { backend: "pi", model: "" }],
      [],
    ],
    // The chain the extension keeps (an entry it can't run skipped), or nothing when it keeps none.
    parse: (raw) => {
      const info = viaFile(readSummarizerSettings)({ summarizers: raw });
      return info.usingDefaults ? undefined : info.settings;
    },
  },
  "summaries.titles-on": titles((s) => s.enabled),
  "summaries.titles-interval": titles((s) => s.intervalMinutes),
  "summaries.titles-quiet": titles((s) => s.quietMinutes),
  "summaries.titles-primary": titles((s) => s.primary, { samples: WORKERS, parse: workerOf }),
  "summaries.titles-fallback": titles((s) => s.fallback, {
    samples: [...WORKERS, { backend: "pi", model: "ollama-cloud/deepseek-v4.1-flash", effort: "off" }],
    parse: choiceOf,
    // A fallback that is the same model as the primary in force is none (the primary is its own setting, proven apart).
    adjust: (fb, doc) => (fb && sameChoice(fb, normalizeSessionTitleSettings(doc).primary) ? null : fb),
    docs: [
      { version: 1, primary: normalizeSessionTitleSettings({ version: 1 }).fallback },
      { version: 1, primary: { backend: "pi", model: "a/b", effort: "off" }, fallback: { backend: "pi", model: "a/b", effort: "off" } },
      { version: 1, primary: { backend: "pi", model: "a/b", effort: "off" }, fallback: null },
    ],
  }),
  "alignment.eagerness": { store: "align", pick: (s) => eagernessOf(s), parse: fieldOf(parseAlignSettings, (v) => eagernessOf(v)) },
  "alignment.style": { store: "align", pick: (s) => s.style, parse: fieldOf(parseAlignSettings, (v) => v.style) },
  "alignment.visuals": { store: "align", pick: (s) => s.visuals, parse: fieldOf(parseAlignSettings, (v) => v.visuals) },
  "alignment.review": {
    store: "web",
    pick: (s) => s.alignment.review,
    // server/web-settings.ts reads it through inForce (reviewInForce). By hand: a version 1 file's alignment.review
    // when a boolean, else the older experimental.adversarialReview when true, else off.
    expect: (doc) => {
      const obj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
      if (!obj(doc) || doc.version !== 1) return false;
      if (obj(doc.alignment) && typeof doc.alignment.review === "boolean") return doc.alignment.review;
      return obj(doc.experimental) && doc.experimental.adversarialReview === true;
    },
    // Written out here, not generated from the declaration's oldKeys, so a declaration that loses the old key fails.
    docs: [
      { version: 1, experimental: { adversarialReview: true } },
      { version: 1, experimental: { adversarialReview: true }, alignment: { review: false } },
      { version: 1, experimental: { adversarialReview: true }, alignment: { review: "yes" } },
      { version: 1, experimental: { adversarialReview: "yes" } },
      { version: 2, alignment: { review: true } },
    ],
  },
  "experimental.antigravity": { store: "web", pick: (s) => s.experimental.antigravity },
  "experimental.team-briefing": { store: "team-briefing", pick: (s) => s.on, parse: fieldOf(parseTeamBriefing, (v) => v.on) },
  "experimental.briefing-mode": { store: "team-briefing", pick: (s) => s.mode, parse: fieldOf(parseTeamBriefing, (v) => v.mode) },
  "experimental.plan-to-workers": { store: "align-worker-card", pick: (s) => s.on, parse: fieldOf(parseAlignWorkerCard, (v) => v.on) },
  "notifications.enabled": push((s) => s.enabled),
  "notifications.contact": push((s) => s.contact),
  "notifications.needs-input": push((s) => s.kinds["needs-input"]),
  "notifications.open-questions": push((s) => s.kinds["open-questions"]),
  "notifications.error": push((s) => s.kinds["error"]),
  "notifications.baton": push((s) => s.kinds["baton-needs-you"]),
  "notifications.worker-error": push((s) => s.kinds["worker-error"]),
  "notifications.playbook-review": push((s) => s.kinds["playbook-review"]),
  "notifications.whatsapp-down": push((s) => s.kinds["whatsapp-down"]),
  "notifications.owner-outage": push((s) => s.kinds["owner-outage"]),
  "notifications.quiet-hours": push((s) => s.quietHours, { samples: [{ enabled: true, start: "23:00", end: "06:30" }, { enabled: true, start: "07:00", end: "07:00" }, { enabled: false, start: "9:00", end: "10:00" }, { enabled: "yes", start: "01:00", end: "02:00" }] }),
  "models.providers-off": policy("disabledProviders"),
  "models.models-off": { ...policy("disabledModels"), samples: [["openai/gpt"], ["z/b", "a/c", "A/C"], ["noslash"], [1]] },
  "models.subagent-providers-off": policy("subagentDisabledProviders"),
  "models.subagent-models-off": { ...policy("subagentDisabledModels"), samples: [["openai/gpt"], ["z/b", "a/c", "A/C"], ["noslash"], [1]] },
  "models.request-limits": {
    store: "provider-limits",
    pick: (s) => s.limits,
    samples: [{ openai: 3 }, { zai: 1, x: 999 }, { zai: 0 }, { "bad id!": 2 }, {}],
    parse: (_raw, doc) => {
      const r = parseProviderLimits(doc);
      return r.ok ? r.value.limits : undefined;
    },
  },
  "profiles.yours": {
    store: "session-profiles",
    pick: (s) => s.profiles,
    samples: [
      [{ id: "mine", label: "Mine", mode: "delegate", minorModes: ["align"], remove: ["web"], grant: ["sessions.read"], limits: { hops: 2 }, firstMessage: "hi", overseerMayStart: true }],
      [{ id: "a", label: "A" }, { id: "a", label: "B" }],
      [{ id: "default", label: "Mine" }],
      [{ id: "x", label: "X", minorModes: ["memory"] }],
      [{ id: "y", label: "Y", limits: { hops: 0 } }],
    ],
    parse: (_raw, doc) => mineOf(doc),
  },
  "profiles.helpers": {
    store: "subagent-profiles",
    pick: (s) => s.profiles,
    samples: [
      [{ ...builtinHelpers("claude"), id: "mine", name: "Mine" }],
      [{ ...builtinHelpers("openai"), id: "a", name: "A" }, { ...builtinHelpers("claude"), id: "a", name: "B" }],
      [{ id: "bad", name: "Bad" }],
    ],
    parse: (_raw, doc) => libraryOf(doc),
    // Only a library that is there and can't be read falls to the older files; an absent one is empty.
    inherited: (doc) => (doc !== undefined && libraryOf(doc) === undefined ? { value: legacyHelpers(), from: "the older helper files" } : undefined),
  },
  "profiles.default": { store: "default-profile", pick: (s) => s.profile, samples: ["mine", "off"], parse: (_raw, doc) => chosenDefault(doc) },
  "merge-queue.on": { store: "merge-queue-switch", pick: (s) => s.on },
  "merge-queue.land": mergeOwner((m) => m.land ?? "local"),
  "merge-queue.land-here": { store: "merge-queue-strategy", pick: (s) => s.how },
  "merge-queue.squash": mergeOwner((m) => m.squash === true),
  "merge-queue.push": mergeOwner((m) => m.push ?? null),
  "merge-queue.delete-branches": mergeOwner((m) => m.deleteBranches === true),
  "merge-queue.scan": mergeOwner((m) => m.scan ?? "names-and-secrets"),
  "merge-queue.scan-here": { store: "merge-queue-scan", pick: (s) => s.level },
  "merge-queue.checks": mergeOwner((m) => m.checks ?? null, {
    samples: [[{ id: "unit", run: ["bun", "test"], timeout: 600, rerun: true }], [{ id: "a", run: ["x"], optional: true }, { id: "b", run: ["y"], timeout: 1801 }], "none", [{ id: "bad id!", run: ["x"] }]],
  }),
  "merge-queue.reuse": mergeOwner((m) => m.reuse !== false),
  "merge-queue.review": mergeOwner((m) => m.review !== undefined, { samples: [".sova/playbook-config/review", "../outside", ""] }),
  "merge-queue.review-model": {
    store: "merge-queue-models",
    pick: (s) => s.review ?? null,
    samples: [{ model: "prov/m", thinking: "high" }, { model: "prov/m" }, { model: "no-slash" }, { model: "prov/m", thinking: "nope" }],
    parse: (_raw, doc) => readModels(inQueueDir("models.json", doc)).review,
  },
  "merge-queue.thread-model": {
    store: "merge-queue-models",
    pick: (s) => s.thread ?? null,
    samples: [{ model: "prov/m", thinking: "low" }, { model: "prov/m" }, { model: "x" }],
    parse: (_raw, doc) => readModels(inQueueDir("models.json", doc)).thread,
  },
  "general.recent-count": { store: "browser-recent-count", pick: (s) => s, samples: ["7", "3", "20", "50", "1", "7.5"], parse: (raw) => normalizeRecentCount(raw) },
  "general.compress-work": { store: "browser-compress-work", pick: (s) => s, samples: ["true", "false"] },
  "general.summary-line": { store: "browser-show-summaries", pick: (s) => s, samples: ["true", "false"] },
  "general.hover-details": { store: "browser-row-hover-card", pick: (s) => s, samples: ["true", "false"] },
  "general.chat-homes": { store: "web", pick: (s) => s.storage.chatHomes },
  "general.context-approval": {
    store: "context-approval",
    pick: (s) => s.allowWithoutAsking,
  },
  "general.agent-cpu": {
    store: "agent-cpu",
    pick: (s) => s.maxCores,
    samples: [4, 1, 0, 2.5, "4", null],
    parse: (raw) => (typeof raw === "number" && Number.isInteger(raw) && raw >= 1 ? raw : null),
  },
  "general.update-source": {
    store: "updates",
    pick: (s) => s.source,
    samples: [{ kind: "master" }, { kind: "branch", branch: "feat/x" }, { kind: "release", tag: "v1.2.3" }, { kind: "release", tag: "nope" }, { kind: "branch", branch: "" }],
    parse: (raw) => parseSource(raw) ?? undefined,
  },
  "general.auto-check": { store: "updates", pick: (s) => s.autoCheck },
  "general.auto-upgrade": { store: "updates", pick: (s) => s.autoUpgrade },
  "organizations.messages-max": baton((s) => s.messagesMax),
  "organizations.photos": baton((s) => s.photos.enabled),
  "organizations.photos-per-message": baton((s) => s.photos.perMessage),
  "organizations.photo-mb": baton((s) => s.photos.maxBytes),
  "organizations.photos-per-conversation": baton((s) => s.photos.perConversation),
  "organizations.file-mb": baton((s) => s.files.maxBytes),
  "organizations.assistant-model": baton((s) => s.assistant, { samples: [{ model: "prov/m" }, { model: "prov/m", thinking: "high" }] }),
  "accounts.tab": { store: "browser-accounts-tab", pick: (s) => s },
  "extensions.installed": {
    store: "extensions",
    pick: (s) => s.extensions,
    samples: [[{ id: "notes", title: "Notes", dist: "/x/dist" }], [{ id: "notes", title: "Notes", dist: "/x/dist", off: true }], ["bad"]],
    parse: (_raw, doc) => extensionsOf(doc) ?? undefined,
  },
  "extensions.link-trust": {
    store: "extension-link-trust",
    pick: (s) => s.trusted,
    samples: [{ notes: { approval: "v1", at: "2026-12-01T00:00:00Z" } }, []],
    parse: (raw, doc) => {
      const r = inState("extension-link-trust.json", doc, readLinkTrustFile);
      // The owner keeps the trusts only from a version 1 file whose `trusted` is an object.
      const usable = raw !== null && typeof raw === "object" && !Array.isArray(raw) && (doc as { version?: unknown }).version === 1;
      return usable ? r.trusted : undefined;
    },
  },
  // Unnamed, a host is called by its id; with no file it can read, by this computer's host name.
  "mesh.host-name": {
    store: "peers",
    pick: (s) => s.self.label,
    parse: meshed((c) => c.self.label),
    inherited: (doc) => ({ value: peersOf(doc)?.self.id ?? defaultSelfId(), from: "this host's id, else its host name" }),
  },
  "mesh.sync-settings": { store: "peers", pick: (s) => s.sync.settings ?? true, parse: meshed((c) => c.sync.settings) },
  "mesh.sync-themes": { store: "peers", pick: (s) => s.sync.themes ?? true, parse: meshed((c) => c.sync.themes) },
  "mesh.sync-extensions": { store: "peers", pick: (s) => s.sync.extensions ?? true, parse: meshed((c) => c.sync.extensions) },
  "mesh.sync-logins": { store: "peers", pick: (s) => s.sync.logins ?? true, parse: meshed((c) => c.sync.logins) },
  "mesh.subscriptions": { store: "peers", pick: (s) => s.loginKinds ?? "all", parse: meshed((c) => c.loginKinds) },
  "mesh.front-door": { store: "peers", pick: (s) => s.frontDoor, samples: ["https://sova.example.ts.net"], parse: meshed((c) => c.frontDoor) },
  "public-links.route": { store: "public-links", pick: (s) => s.route, samples: ["off", "self", { via: { nodeId: "n1" } }, "nope"], parse: linked((f) => f.route) },
  "public-links.gateway": { store: "public-links", pick: (s) => s.gateway ?? null, samples: [{ publicUrl: "https://gw.example.com", front: "caddy", sharePort: 4802, acceptFrom: "all" }, { publicUrl: "x" }], parse: linked((f) => f.gateway ?? null) },
  "public-links.account": { store: "public-links", pick: (s) => s.account ?? null, samples: [{ publicUrl: "https://share.example.com" }, { publicUrl: "x" }], parse: linked((f) => f.account ?? null) },
  "public-links.ingress-port": { store: "public-links", pick: (s) => s.ingressPort ?? SHARE_PORT_DEFAULT, parse: linked((f) => f.ingressPort ?? SHARE_PORT_DEFAULT) },
  "public-links.log-visitors": { store: "visitor-logging", pick: (s) => s.logVisitors, parse: visitors("logVisitors") },
  "public-links.forward-ip": { store: "visitor-logging", pick: (s) => s.forwardIp, parse: visitors("forwardIp") },
  "outreach.sender": { store: "outreach", pick: (s) => s.sender, samples: [{ local: {} }, "nope"], parse: outreached((f) => f.sender) },
  "outreach.numbers": { store: "outreach", pick: (s) => s.numbers ?? [], samples: [[{ id: "office", socket: "/run/office.sock" }], [{ id: "-bad", socket: "/x" }]], parse: outreached((f) => f.numbers ?? []) },
  "outreach.labels": { store: "outreach", pick: (s) => s.labels ?? {}, samples: [{ local: "Office" }, { local: 5 }], parse: outreached((f) => f.labels ?? {}) },
  "outreach.accept-from": { store: "outreach", pick: (s) => s.acceptFrom, samples: ["all", ["peer-a"], "some"], parse: outreached((f) => f.acceptFrom) },
  "outreach.paused": { store: "outreach", pick: (s) => s.paused, parse: outreached((f) => f.paused) },
  "outreach.org-senders": { store: "outreach", pick: (s) => s.orgs ?? {}, samples: [{ nOrg1: "local" }, { nOrg1: 5 }], parse: outreached((f) => f.orgs ?? {}) },
  "mcp-servers.servers": {
    store: "mcp-list",
    pick: (s) => s.mcpServers,
    samples: [{ fs: { command: "npx", args: ["-y", "fs-server"] } }, { web: { url: "https://example.com/mcp" } }, { bad: { type: "nope" } }],
    parse: (_raw, doc) => {
      const r = mcpListOf(doc);
      return r.file === "ok" ? r.entries : undefined;
    },
  },
  "search.local-service": { store: "search-settings", pick: (s) => s.localService },
  "mcp-servers.new-chats": { store: "mcp-rows", pick: (s) => s.settings.newChats },
  "mcp-servers.tools": { store: "mcp-rows", pick: (s) => s.settings.offTools, samples: [["search"], ["a", "a", "b"], ["a", 3]] },
  "accounts.claude-logins": {
    store: "claude-accounts",
    pick: (s) => s.logins,
    samples: [
      [{ id: "l-0000000a", label: "Work", addedAt: 1, enabled: false, device: "local", identity: null }],
      [{ id: "l-0000000a", addedAt: 1, enabled: true, device: null, identity: { email: "a@b.c" } }],
      [{ id: "bad", addedAt: 1, enabled: true, device: null, identity: null }],
    ],
    parse: registry((v) => v.logins),
  },
  "accounts.claude-order": {
    store: "claude-accounts",
    pick: (s) => s.devices,
    samples: [{ local: { order: ["default"], defaultEnabled: false } }, { local: { order: ["l-0000000a", "default"] } }, { "Bad Device": { order: [] } }],
    parse: registry((v) => v.devices),
  },
  "accounts.pool-keeper": { store: "claude-pool", pick: (s) => s.keeper.value, parse: pooled((d) => d.keeper.value) },
  "accounts.pool-order": { store: "claude-pool", pick: (s) => s.order.value, samples: [["l-0000000a", "l-0000000b"], ["bad"]], parse: pooled((d) => d.order.value) },
  "accounts.pool-logins": {
    store: "claude-pool",
    pick: (s) => s.logins,
    samples: [{ "l-0000000a": POOL_LOGIN }, { "l-0000000a": { ...POOL_LOGIN, pin: { value: "dev-b", at: 2, by: "dev-a" } } }, { bad: POOL_LOGIN }, { "l-0000000b": { addedAt: 1 } }],
    parse: pooled((d) => d.logins),
  },
  "themes.mode": { store: "browser-theme", pick: (s) => s.mode, parse: (_raw, doc) => themesOf(doc).mode, docs: OLD_THEMES },
  "themes.light": {
    store: "browser-theme",
    pick: (s) => s.light,
    samples: [{ id: "solar", base: "light", tokens: { bg: "#fff" } }, { id: "nord", base: "dark", tokens: {} }, { id: "" }],
    parse: (_raw, doc) => themesOf(doc).light,
    docs: OLD_THEMES,
  },
  "themes.dark": {
    store: "browser-theme",
    pick: (s) => s.dark,
    samples: [{ id: "nord", base: "dark", tokens: {} }, { id: "solar", base: "light", tokens: {} }, { id: "x", tokens: "no" }],
    parse: (_raw, doc) => themesOf(doc).dark,
    docs: OLD_THEMES,
  },
  "themes.text-font": { store: "browser-typography", pick: (s) => s.text, docs: faces("text", TEXT_FONTS) },
  "themes.code-font": { store: "browser-typography", pick: (s) => s.mono, docs: faces("mono", MONO_FONTS) },
  "themes.text-size": { store: "browser-text-size", pick: (s) => s },
  // Every model in the owner's catalogue: one the declaration doesn't list would be in force there and not here.
  "voice.model": { store: "voice-settings", pick: (s) => s.activeModel ?? "ggml-large-v3-turbo-q5_0", docs: VOICE_CATALOG.map((m) => ({ version: 1, models: {}, devices: {}, activeModel: m.id })) },
  "voice.device-settings": {
    store: "voice-settings",
    pick: (s) => s.devices,
    samples: [
      { "0123abcd-ef": { label: "Phone", app: true, lastSeenAt: 5, perModel: { "ggml-large-v3-turbo-q5_0": { settings: { beamSize: 4, prompt: "none" }, source: "chosen", updatedAt: 1, previous: null } } } },
      { "bad id!": { label: "x", perModel: {} } },
      { "abcdefgh": null, "abcdefgi": { label: 5, perModel: { m: { settings: { beamSize: 99 } } } } },
    ],
    parse: (_raw, doc) => voiceOf(doc).devices,
  },
  "keyboard.set": { store: "browser-keyboard-set", pick: (s) => s, samples: ['{"id":"work","name":"Work"}', '{"id":"work"}', "null", "[1]"] },
  "keyboard.sets": {
    store: "keyboard-sets",
    pick: (s) => s.sets,
    samples: SETS,
    parse: (_raw, doc) => keyboardSetsOf(doc).sets,
    // A version 1 file (never released): read as revision 0, its set in force Sova-wide ignored.
    docs: [{ version: 1, active: "work", sets: SETS[0] }, { version: 3, revision: 1, sets: SETS[0] }, { version: 2, revision: -1, sets: SETS[0] }],
  },
};

/** A valid value of a setting that isn't its default: the other switch state, the rule's far edge, another choice, its first sample. */
export function otherValue(d: Setting, o: Owner): unknown {
  const scale = d.scale ?? 1;
  switch (d.kind) {
    case "switch":
      // A switch kept as something else (a folder named for on) gives its on value as a sample.
      return o.samples?.length ? o.samples[0] : !d.default;
    case "number": {
      const r = d.rule?.kind === "whole" ? d.rule : null;
      if (!r) throw new Error(`${d.id}: a number with no whole rule`);
      return (d.default === r.max * scale ? r.min : r.max) * scale;
    }
    case "choice":
      return d.choices!.find((c) => c !== d.default);
    case "text":
      // A text its owner checks for a shape (an address) gives a valid one as a sample.
      return o.samples?.length ? o.samples[0] : d.default === "x" ? "y" : "x";
    default:
      if (!o.samples?.length) throw new Error(`${d.id}: a ${d.kind} needs a sample`);
      return o.samples[0];
  }
}

/** A copy of a document with one dotted key set. */
export const setAt = (doc: Record<string, unknown>, key: string, v: unknown): Record<string, unknown> => {
  const out = structuredClone(doc);
  const parts = key.split(".");
  let at: Record<string, unknown> = out;
  for (const p of parts.slice(0, -1)) at = (at[p] = typeof at[p] === "object" && at[p] !== null ? (at[p] as Record<string, unknown>) : {}) as Record<string, unknown>;
  at[parts[parts.length - 1]!] = v;
  return out;
};
/** A copy of a document without one dotted key. */
export const without = (doc: Record<string, unknown>, key: string): Record<string, unknown> => {
  const out = structuredClone(doc);
  const parts = key.split(".");
  const parent = parts.length === 1 ? out : (valueAt(out, parts.slice(0, -1).join(".")) as Record<string, unknown> | undefined);
  if (parent) delete parent[parts[parts.length - 1]!];
  return out;
};
