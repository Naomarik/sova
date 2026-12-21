/**
 * The settings checks' store and screen owners' shared readers and helpers, gathered per store and per screen by
 * server/settings-owners.test.helper.ts. The owners are today's (server/*-settings.ts, pi-config's parsers): nothing
 * here reads a file the owner doesn't, and nothing changes one.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { valueAt, type Setting, type SettingId, type StoreId } from "../../shared/settings";
import { normalizeDecisionSettings } from "../decide-settings";
import { readBatonSettings } from "../baton-settings";
import { reconcileOn } from "../../src/lib/decision-form";
import { RECONCILE_DEFAULT } from "../../shared/decisions";
import { storedExclusions } from "../../shared/decision-limits";
import { parseChoice } from "../../pi-config/extensions/mode/delegate.ts";
import { normalizeMemorySettings } from "../memory/settings";
import { parseSettings, readNotes, readOverseerSettings } from "../overseer-store";
import type { OverseerCaps, OverseerSettings } from "../../shared/protocol";
import { readSummarizerSettings } from "../topic-outline-settings";
import { normalizeSessionTitleSettings } from "../session-titles-settings";
import { sameChoice } from "../../pi-config/extensions/mode/delegate.ts";
import { readWebSettings } from "../web-settings";
import { readModelPolicy } from "../model-policy";
import { agentRoot } from "../state-root";
import { parseProviderLimits } from "../../pi-config/extensions/provider-limits/gate.ts";
import { parsePushSettings } from "../push-store";
import type { PushSettings } from "../../shared/protocol";
import { stateRoot } from "../state-root";
import { eagernessOf, parseAlignSettings } from "../../pi-config/extensions/mode/align-settings.ts";
import { parseTeamBriefing } from "../../pi-config/extensions/subagents/briefing.ts";
import { parseAlignWorkerCard } from "../../pi-config/extensions/mode/align-worker-card.ts";
import { readProfiles } from "../profiles-store";
import { parseSubagentProfiles } from "../../pi-config/extensions/subagents/subagent-profiles.ts";
import { builtinHelpers } from "../../pi-config/extensions/subagents/builtin-profiles.ts";
import { readDefaultProfileFile } from "../default-profile";
import { parseDefinition, type ProjectDef } from "../../shared/project-contract";
import { QueueSwitch } from "../merge-queue/switch";
import { servedKey } from "../merge-queue/served-key";
import { projectKey } from "../merge-queue/store";
import { readOverride } from "../merge-queue/strategy";
import { readScanOverride } from "../merge-queue/scan-level";
import { readModels } from "../merge-queue/models";
import { normalizeRecentCount } from "../../src/lib/recent";
import { parseCompressWork } from "../../src/lib/work-compression";
import { parseShowSummaries } from "../../src/lib/summary-line";
import { parseRowHoverCard } from "../../src/lib/row-hover-card";
import { allowWithoutAsking, contextApprovalPath } from "../context-approval-setting";
import { AgentCpu } from "../agent-cpu";
import { parseSource, readUpdatesFile } from "../updates/state";
import { readAccounts } from "../../pi-config/extensions/claude-code/accounts.ts";
import { emptyDoc, newPoolLogin, parseDoc } from "../claude-pool/doc";
import { initialAccountTab } from "../../src/lib/provider-keys";
import { createHash } from "node:crypto";
import { readMcpFile } from "../mcp/config";
import { readRow } from "../mcp/store";
import { readSearchSettings } from "../web/local-service";
import { listedExtensions } from "../extensions";
import { readLinkTrustFile } from "../extension-link-trust";
import { readSavedMode } from "../mode-state";
import { defaultSelfId, readPeers } from "../mesh/peers";
import { effectivePublicLinks, readStoredPublicLinks } from "../public-links";
import { readVisitorLogging } from "../visitor-logging";
import { readOutreachState } from "../outreach/settings";
import { utimesSync } from "node:fs";
import { SHARE_PORT_DEFAULT } from "../../shared/public-links";
import { loadDefaults } from "../web-defaults";
import { legacyProfile, loadSubagentProfiles, readProfilesDefault, resolveSubagents } from "../../pi-config/extensions/subagents/subagent-profiles.ts";
import { parseStoredThemes } from "../../src/lib/theme";
import { MONO_FONTS, TEXT_FONTS, parseTextSize, parseTypography } from "../../src/lib/typography";
import { readKeyboardSets } from "../keybindings";
import { parseKeyboardPick } from "../../shared/keyboard-sets";
import { readSettings as readVoiceSettings } from "../voice/settings";
import { CATALOG as VOICE_CATALOG } from "../voice/pins";

export const dir = mkdtempSync(join(tmpdir(), "sova-settings-owners-"));
export const cleanupOwners = () => rmSync(dir, { recursive: true, force: true });
let n = 0;
/** Next unique scratch file name number across every owner helper. */
export const nextN = () => ++n;
/** The number `nextN` last handed out. */
export const currentN = () => n;
/** Read a whole document through an owner that reads a file. */
export const viaFile =
  <T>(read: (file: string) => T) =>
  (doc: unknown): T => {
    const file = join(dir, `${nextN()}.json`);
    writeFileSync(file, doc === undefined ? "" : JSON.stringify(doc));
    return read(file);
  };

/** A store's owner: how it reads a whole document, and a whole valid one to set values into. */
export interface StoreOwner {
  read: (doc: unknown) => unknown;
  base: Record<string, unknown>;
  /**
   * An older file the owner reads while the store's own file is missing (model-policy's `subagents/settings.json`,
   * read by server/model-policy.ts readModelPolicy): the file under the agent dir, and the document written there
   * that makes the store's inherited reading (Owner.inherited) hold. Left out: the store reads its one file alone.
   */
  legacy?: { file: string; doc: unknown };
}


/** The voice file as its owner reads it: every field checked and defaulted. */
export const voiceOf = viaFile(readVoiceSettings);

/** The keyboard sets file as the server reads it: its revision and sets. */
export const keyboardSetsOf = viaFile((file) => {
  const a = readKeyboardSets(file, { ids: [], defaults: {} });
  return { revision: a.revision, sets: a.document.sets };
});
export const SETS = [
  [{ id: "work", name: "Work", defaults: { "go.settings": "Alt+S" }, overrides: { "go.settings": null } }],
  [{ id: "default", name: "Default", defaults: {}, overrides: {} }, { id: "two", name: "Two", defaults: {}, overrides: { "go.agents": "Alt+G a" } }],
  [{ id: "Bad Id", name: "x", defaults: {}, overrides: {} }],
  [],
];

/** The theme record as its owner reads the stored text. */
export const themesOf = (doc: unknown) => parseStoredThemes(doc === undefined ? null : JSON.stringify(doc)).record;
/** The single theme stored before there were two picks, as old records hold it: each becomes its base's pick, or nothing. */
export const OLD_THEMES = [{ id: "solar", base: "light", tokens: { bg: "#fff" } }, { id: "nord", base: "dark", tokens: {} }, { id: "", base: "light" }, { id: "x", base: "dusk" }];
/** Every face the owner's catalogue has: a face the declaration doesn't list would read as the theme's own there and as the face here. */
export const faces = (key: "text" | "mono", list: readonly { id: string }[]) => list.map((f) => ({ [key]: f.id }));

/** A store under the scratch state dir holding `doc` (none when undefined), read by its owner. */
export function inState<T>(name: string, doc: unknown, read: () => T): T {
  const file = join(stateRoot(), name);
  mkdirSync(stateRoot(), { recursive: true });
  if (doc === undefined) rmSync(file, { force: true });
  else writeFileSync(file, JSON.stringify(doc));
  return read();
}
/** Each installed extension's entry as the manifest's readers list it; null when the manifest can't be read. */
export const extensionsOf = (doc: unknown) => inState("extensions.json", doc, () => listedExtensions()?.map((l) => l.raw) ?? null);
/** The mesh's config read from a file holding `doc`, or null when its owner refuses it. */
export function peersOf(doc: unknown) {
  const file = join(dir, `peers${nextN()}.json`);
  if (doc !== undefined) writeFileSync(file, JSON.stringify(doc));
  const r = readPeers(file);
  return r.ok ? r.config : null;
}
/** One value of the mesh's config, or undefined while its owner refuses the file. */
export const meshed = (pick: (c: NonNullable<ReturnType<typeof peersOf>>) => unknown) => (_raw: unknown, doc: unknown) => {
  const c = peersOf(doc);
  return c ? pick(c) : undefined;
};
/** As inState, the file stamped with a time of its own (an owner that caches by size and time reads it anew). */
export function inStateStamped<T>(name: string, doc: unknown, read: () => T): T {
  return inState(name, doc, () => {
    if (doc !== undefined) utimesSync(join(stateRoot(), name), 1_000_000 + nextN(), 1_000_000 + currentN());
    return read();
  });
}
/** The public links setting as its readers read it, from its file under the scratch state dir, with no pin. */
export const publicLinksOf = (doc: unknown) => inState("public-links.json", doc, () => ({ stored: readStoredPublicLinks(), ...effectivePublicLinks(readStoredPublicLinks(), {}) }));
/** One field of the effective file, or undefined while the stored file can't be read (it then reads as off). */
export const linked = (pick: (f: ReturnType<typeof publicLinksOf>["file"]) => unknown) => (_raw: unknown, doc: unknown) => {
  const r = publicLinksOf(doc);
  return r.stored.kind === "ok" ? pick(r.file) : undefined;
};
/** One visitor switch, or undefined while the file isn't whole and usable. */
export const visitors = (key: "logVisitors" | "forwardIp") => (_raw: unknown, doc: unknown) => {
  const v = doc as Record<string, unknown> | null;
  const usable = !!v && typeof v === "object" && v.version === 1 && typeof v.logVisitors === "boolean" && typeof v.forwardIp === "boolean" && Object.keys(v).length === 3;
  return usable ? inStateStamped("visitor-logging.json", doc, readVisitorLogging)[key] : undefined;
};
/** The outreach file as its owner reads it from its place under the scratch state dir. */
export const outreachOf = (doc: unknown) => inState("outreach.json", doc, readOutreachState);
/** One value of the outreach file, or undefined while its owner ignores the file (no file, or a problem). */
export const outreached = (pick: (f: ReturnType<typeof outreachOf>["file"]) => unknown) => (_raw: unknown, doc: unknown) => {
  const r = outreachOf(doc);
  return doc !== undefined && !r.problem ? pick(r.file) : undefined;
};
/** The MCP list read from a file holding `doc`, as its owner reads it. */
export function mcpListOf(doc: unknown) {
  const file = join(dir, `mcp${nextN()}.json`);
  if (doc !== undefined) writeFileSync(file, JSON.stringify(doc));
  return readMcpFile(file, "computer");
}

/** The Claude registry read from a file holding `doc`, as its owner reads it. */
export function accountsOf(doc: unknown) {
  const agentDir = join(dir, `agent${nextN()}`);
  mkdirSync(agentDir, { recursive: true });
  if (doc !== undefined) writeFileSync(join(agentDir, "claude-accounts.json"), JSON.stringify(doc));
  return readAccounts(agentDir);
}
/** One value of the registry, or undefined while the registry is absent or malformed (no added login, no device entry). */
export const registry = (pick: (v: ReturnType<typeof accountsOf>["value"]) => unknown) => (_raw: unknown, doc: unknown) => {
  const r = accountsOf(doc);
  return r.state === "ok" ? pick(r.value) : undefined;
};
/** One value of the pool, or undefined while the document is refused (the empty pool). */
export const pooled = (pick: (d: NonNullable<ReturnType<typeof parseDoc>>) => unknown) => (_raw: unknown, doc: unknown) => {
  const d = parseDoc(doc);
  return d ? pick(d) : undefined;
};
export const POOL_LOGIN = newPoolLogin({ addedAt: 1, identity: null, label: "Work", enabled: true, device: "dev-a", now: 1 });

/** Your profiles as the listings read the file (server/profiles-store.ts), or undefined when it is refused. */
export function mineOf(doc: unknown) {
  const r = viaFile(readProfiles)(doc);
  return r.ok ? r.file.profiles : undefined;
}
/** The helper library as its owner parses the file, or undefined when it is refused. */
export function libraryOf(doc: unknown) {
  const r = parseSubagentProfiles(doc);
  return r.ok ? r.value.profiles : undefined;
}
/** What chats resolve their helpers from while the library can't be read: the older helper files, as one profile. */
export const legacyHelpers = () => [legacyProfile(agentRoot())];
/** Whether the owner's own resolution falls to the older files for a library holding `doc` (a chat with no pick). */
export function resolvesFromLegacy(doc: unknown): boolean {
  if (doc === undefined) return false;
  const agentDir = join(dir, `agent${nextN()}`);
  mkdirSync(agentDir, { recursive: true });
  writeFileSync(join(agentDir, "subagent-profiles.json"), JSON.stringify(doc));
  return resolveSubagents(agentDir, undefined, loadSubagentProfiles(agentDir), readProfilesDefault(agentDir), null).source === "legacy";
}
/** The default chosen in default-profile.json (server/default-profile.ts), or undefined when none is. */
export function chosenDefault(doc: unknown) {
  const r = viaFile(readDefaultProfileFile)(doc);
  return r.state === "ok" && r.profile !== "off" ? r.profile : undefined;
}

/** A project's definition as the queue reads it (shared/project-contract.ts parseDefinition), or undefined when refused. */
export function defOf(doc: unknown): ProjectDef | undefined {
  try {
    return parseDefinition(JSON.stringify(doc ?? null));
  } catch {
    return undefined;
  }
}
/** A queue records folder of its own holding `doc` as `name` (absent when undefined). */
export function inQueueDir(name: string, doc: unknown): string {
  const q = join(dir, `qd${nextN()}`);
  mkdirSync(q, { recursive: true });
  if (doc !== undefined) writeFileSync(join(q, name), JSON.stringify(doc));
  return q;
}
/** One `merge` value of the definition: what the queue acts on, from the whole strict read. */
export const mergeOwner = (pick: (m: NonNullable<ProjectDef["merge"]>) => unknown, more: Partial<Owner> = {}): Owner => ({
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
export const choiceOf = (raw: unknown) => {
  if (raw === null) return null;
  const r = parseChoice(raw);
  return "error" in r ? undefined : r;
};

export type Dec = ReturnType<typeof normalizeDecisionSettings>;
export type Baton = ReturnType<typeof readBatonSettings>;
export type Mem = ReturnType<typeof normalizeMemorySettings>;
/**
 * Settings → Memory's file read by hand, as its owner read it before it moved onto the in-force rule
 * (server/memory/settings.ts memoryInForce): each slot that doesn't parse takes its default alone, and an older file's
 * size saved beside its default type is that type's size while `sizes` names none for it. The owner now reads
 * through the rule, so the rule and the owner are both held to this (Owner.expect) instead of to each other.
 */
export function memoryByHand(value: unknown): Mem {
  const rec = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
  const size = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 8 && v <= 512; // MEMORY_SIZE_MIN, MEMORY_SIZE_MAX, written out
  const type = (v: unknown): v is "uniichat" | "zoomable" => v === "uniichat" || v === "zoomable";
  const out: Mem = { version: 1, summarizer: { primary: { backend: "claude-code", model: "claude-haiku-5-5", effort: "low" }, fallback: null }, sizes: { uniichat: 128, zoomable: 32 } };
  if (!rec(value)) return out;
  const s = rec(value.summarizer) ? value.summarizer : undefined;
  if (s) {
    const p = parseChoice(s.primary);
    if (!("error" in p)) out.summarizer.primary = p;
    if (s.fallback !== null && s.fallback !== undefined) {
      const f = parseChoice(s.fallback);
      if (!("error" in f)) out.summarizer.fallback = f;
    }
  }
  const sizes = rec(value.sizes) ? value.sizes : {};
  for (const t of ["uniichat", "zoomable"] as const) if (size(sizes[t])) out.sizes![t] = sizes[t];
  const d = rec(value.default) ? value.default : undefined;
  if (d && type(d.type)) {
    out.default = { type: d.type };
    if (size(d.size) && sizes[d.type] === undefined) out.sizes![d.type] = d.size;
  }
  return out;
}
export const mem = (pick: (s: Mem) => unknown, more: Partial<Owner> = {}): Owner => ({ store: "memory", pick, expect: (doc) => pick(memoryByHand(doc)), ...more });
export const WORKERS = [{ backend: "pi", model: "prov/m", effort: "off" }, { backend: "claude-code", model: "claude-sonnet-4-5", effort: "low" }, { backend: "pi", model: "m", effort: "nope" }];
/** A whole-file strict parse, its defaults when it refuses. */
export const strictOr = <T>(parse: (v: unknown) => T | { error: string }, doc: unknown, defaults: T): T => {
  const r = parse(doc);
  return r && typeof r === "object" && "error" in (r as object) ? defaults : (r as T);
};
/** One field of a whole-file strict parse: undefined when the file is refused (every field is then its default). */
export const fieldOf =
  <T>(parse: (v: unknown) => T | { error: string }, pick: (v: T) => unknown) =>
  (_raw: unknown, doc: unknown) => {
    const r = parse(doc);
    return r && typeof r === "object" && "error" in (r as object) ? undefined : pick(r as T);
  };
export const push = (pick: (s: PushSettings) => unknown, more: Partial<Owner> = {}): Owner => ({ store: "push", pick, ...more });
/**
 * The older helper settings file the owner reads while model-policy.json is missing: its bare lists meant "not for
 * workers". The store owner declares it as its legacy file (STORE_OWNER.legacy); a world seeds it only for the
 * inherited case — the store's own read never writes it.
 */
export const LEGACY_POLICY = { version: 1, disabledProviders: ["legacy-provider"], disabledModels: ["legacy-provider/model"] };
/** The policy its owner reads from a document written in its place (none: its file removed, so a legacy file present is read). */
export function policyOf(doc: unknown) {
  const file = join(agentRoot(), "model-policy.json");
  if (doc === undefined) rmSync(file, { force: true });
  else {
    mkdirSync(agentRoot(), { recursive: true });
    writeFileSync(file, JSON.stringify(doc));
  }
  return readModelPolicy();
}
export type Policy = ReturnType<typeof readModelPolicy>;
export const policy = (key: keyof Policy): Owner => ({
  store: "model-policy",
  pick: (s) => s[key],
  samples: [["openai"], ["z", "a", "A", " b "], ["no/slash"], [1], Array.from({ length: 201 }, (_, i) => `p${i}`)],
  // The whole document is read at once: its value of this list.
  parse: (_raw, doc) => policyOf(doc)[key],
  // Only while the file is missing does the older one count (a file that is there and unusable reads as nothing off).
  inherited: (doc) => (doc === undefined ? { value: policyOf(undefined)[key], from: "subagents/settings.json" } : undefined),
});
export type Titles = ReturnType<typeof normalizeSessionTitleSettings>;
export const titles = (pick: (s: Titles) => unknown, more: Partial<Owner> = {}): Owner => ({ store: "session-titles", pick, ...more });
export type Ovr = OverseerSettings;
export const ovr = (pick: (s: Ovr) => unknown, more: Partial<Owner> = {}): Owner => ({ store: "overseer", pick, ...more });
/** One overseer.json key as its owner's strict parse reads it alone (undefined: refused). */
export const ovrStrict =
  <K extends keyof Ovr>(key: K) =>
  (raw: unknown) => {
    const r = parseSettings({ [key]: raw }, true);
    return "error" in r ? undefined : r[key];
  };
export const capOf = (key: keyof OverseerCaps) => ovr((s) => s.caps[key]);

/** A worker choice as Memory reads its primary: one that doesn't parse leaves the default. */
export const workerOf = (raw: unknown) => {
  const r = parseChoice(raw);
  return "error" in r ? undefined : r;
};
/**
 * Settings → Decisions' file read by hand, as its owner read it before it moved onto the in-force rule
 * (server/decide-settings.ts decisionsInForce): a document of another version is the defaults, and each field that
 * doesn't hold a value is its default. The owner now reads through the rule, so the rule and the owner are both held
 * to this (Owner.expect) instead of to each other.
 */
export function decisionsByHand(value: unknown): Dec {
  const rec = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
  const d: Dec = { version: 1, jev: { enabled: true }, fallback: null, features: { attention: false, tags: false }, exclusions: [], neverSendTui: false };
  if (!rec(value) || value.version !== 1) return d;
  const f = rec(value.features) ? value.features : {};
  const fb = value.fallback === null || value.fallback === undefined ? null : parseChoice(value.fallback);
  return {
    version: 1,
    jev: { enabled: rec(value.jev) && typeof value.jev.enabled === "boolean" ? value.jev.enabled : true },
    fallback: fb && !("error" in fb) ? fb : null,
    features: {
      attention: f.attention === true,
      tags: f.tags === true,
      ...(typeof f.reconcile === "boolean" ? { reconcile: f.reconcile } : {}),
      ...(typeof f.messageLabels === "boolean" ? { messageLabels: f.messageLabels } : {}),
    },
    exclusions: storedExclusions(value.exclusions),
    neverSendTui: value.neverSendTui === true,
  };
}
export const dec = (pick: (s: Dec) => unknown, more: Partial<Owner> = {}): Owner => ({ store: "decisions", pick, expect: (doc) => pick(decisionsByHand(doc)), ...more });
export const baton = (pick: (s: Baton) => unknown, more: Partial<Owner> = {}): Owner => ({ store: "baton", pick, ...more });

/** Every declared setting but a secret, by id (a check fails for one missing here). */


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

export { mkdirSync, mkdtempSync, rmSync, writeFileSync, tmpdir, join, valueAt, normalizeDecisionSettings, readBatonSettings, reconcileOn, RECONCILE_DEFAULT, parseChoice, normalizeMemorySettings, parseSettings, readNotes, readOverseerSettings, readSummarizerSettings, normalizeSessionTitleSettings, sameChoice, readWebSettings, readModelPolicy, agentRoot, parseProviderLimits, parsePushSettings, stateRoot, eagernessOf, parseAlignSettings, parseTeamBriefing, parseAlignWorkerCard, readProfiles, parseSubagentProfiles, builtinHelpers, readDefaultProfileFile, parseDefinition, QueueSwitch, servedKey, projectKey, readOverride, readScanOverride, readModels, normalizeRecentCount, parseCompressWork, parseShowSummaries, parseRowHoverCard, allowWithoutAsking, contextApprovalPath, AgentCpu, parseSource, readUpdatesFile, readAccounts, emptyDoc, newPoolLogin, parseDoc, initialAccountTab, createHash, readMcpFile, readRow, readSearchSettings, listedExtensions, readLinkTrustFile, readSavedMode, defaultSelfId, readPeers, effectivePublicLinks, readStoredPublicLinks, readVisitorLogging, readOutreachState, utimesSync, SHARE_PORT_DEFAULT, loadDefaults, legacyProfile, loadSubagentProfiles, readProfilesDefault, resolveSubagents, parseStoredThemes, MONO_FONTS, TEXT_FONTS, parseTextSize, parseTypography, readKeyboardSets, parseKeyboardPick, readVoiceSettings, VOICE_CATALOG };
export type { Setting, SettingId, StoreId, OverseerCaps, OverseerSettings, PushSettings, ProjectDef };
