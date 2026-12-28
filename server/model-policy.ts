import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { agentRoot } from "./state-root";
import type { ModelPolicy } from "../shared/protocol";
import { namedModel, providerWord } from "../shared/fireworks";
import { isModelRef } from "../shared/model-instructions";
import { inForce } from "../shared/settings/in-force";
import type { InForceOf } from "../shared/settings-kit/read-point";
import { MODELS } from "../shared/settings/models";

/**
 * The unified model policy: which providers and models may be
 * used at all, and which of the still-allowed ones subagents may be given.
 *
 * The FILE SHAPE is a contract with `pi-config/extensions/model-policy/policy.ts` (the TUI's
 * enforcement, the command palette, topic-outline, vision-delegate) and
 * `pi-config/extensions/subagents/policy.ts` (discovery and spawn), which read it per model change,
 * per turn and per spawn, in every session, TUI and webapp alike:
 *
 *     {"version":1, "disabledProviders":[], "disabledModels":[],
 *      "subagentDisabledProviders":[], "subagentDisabledModels":[]}
 *
 * The bare keys are the global prohibition; the `subagent*` keys narrow what is still allowed.
 * This module owns Sova's side: read tolerantly, write atomically and canonically (lowercase,
 * deduped, sorted), never importing the extension (server files stay pi-config-free except the
 * four documented imports).
 *
 * Migration: while the file does not exist, the policy is read out of the Subagent models tab's
 * old file, `subagents/settings.json`, whose two lists always meant "not for workers". They become
 * the subagent dimension and nothing becomes globally disabled — every model a user has today
 * keeps working, in every session, until they turn one off here. The old file is left where it is:
 * it is never written again, and the unified file wins from the first save.
 */
const FILE = join(agentRoot(), "model-policy.json");
const LEGACY_FILE = join(agentRoot(), "subagents", "settings.json");
/** A policy is a hand-curated list, not a log; past this it's a bug, not a preference. */
const MAX_ENTRIES = 200;

export const EMPTY_POLICY: ModelPolicy = {
  disabledProviders: [],
  disabledModels: [],
  subagentDisabledProviders: [],
  subagentDisabledModels: [],
};

const cleanList = (value: unknown, kind: "provider" | "model"): string[] | null => {
  if (value === undefined) return []; // an absent key disables nothing
  if (!Array.isArray(value)) return null;
  const out: string[] = [];
  for (const entry of value) {
    if (typeof entry !== "string") return null;
    const v = entry.trim().toLowerCase();
    if (!v) continue; // blank entries are nothing, not an error
    if (isModelRef(v) !== (kind === "model")) return null;
    if (!out.includes(v)) out.push(v);
  }
  if (out.length > MAX_ENTRIES) return null;
  return out.sort();
};

/** Tolerant parse of either file shape. A foreign shape reads as "nothing disabled", matching the
    extensions' own parse: a policy file nobody can understand must not take model use down. */
function parseDetailed(data: Record<string, unknown>): { policy: ModelPolicy; valid: boolean; unified: boolean } {
  if (data.version !== 1) return { policy: EMPTY_POLICY, valid: false, unified: false };
  // The legacy file carries the two bare keys and means them as subagent restrictions; the unified
  // file names its subagent lists, so its bare keys are the global ones.
  const unified = "subagentDisabledProviders" in data || "subagentDisabledModels" in data;
  const providers = cleanList(data.disabledProviders, "provider");
  const models = cleanList(data.disabledModels, "model");
  const subProviders = cleanList(data.subagentDisabledProviders, "provider");
  const subModels = cleanList(data.subagentDisabledModels, "model");
  if (!providers || !models || !subProviders || !subModels) return { policy: EMPTY_POLICY, valid: false, unified };
  const policy = unified
    ? { disabledProviders: providers, disabledModels: models, subagentDisabledProviders: subProviders, subagentDisabledModels: subModels }
    : { ...EMPTY_POLICY, subagentDisabledProviders: providers, subagentDisabledModels: models };
  return { policy, valid: true, unified };
}

function parse(data: Record<string, unknown>): ModelPolicy {
  return parseDetailed(data).policy;
}

function read(file: string): ModelPolicy | null {
  try {
    const data = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
    return typeof data === "object" && data !== null && !Array.isArray(data) ? parse(data) : EMPTY_POLICY;
  } catch {
    return null; // missing or corrupt
  }
}

/** Settings → Models' read point answer: the four policy lists in force, what is stored and why. */
export type ModelPolicyInForce = InForceOf<"models.providers-off" | "models.models-off" | "models.subagent-providers-off" | "models.subagent-models-off">;

/** The legacy file's label, as the inherited answer's `from` (its path under the agent dir; derived, never a literal). */
const LEGACY_FROM = relative(agentRoot(), LEGACY_FILE);
const isDoc = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** The file's parsed JSON, or present false when it is missing, unreadable or not JSON (the old reader fell back to the legacy file then). */
function readDoc(file: string): { present: false } | { present: true; doc: unknown } {
  try {
    return { present: true, doc: JSON.parse(readFileSync(file, "utf8")) };
  } catch {
    return { present: false };
  }
}

/** A parsed document's policy and whether the owner kept it whole (an object of another shape or a refused list is discarded whole; an old-shape file keeps only its subagent lists). */
const parsedOfDoc = (doc: unknown): { policy: ModelPolicy; valid: boolean; unified: boolean } =>
  isDoc(doc) ? parseDetailed(doc) : { policy: EMPTY_POLICY, valid: false, unified: false };

/**
 * The one read point of Settings → Models' policy (rule R3): the four lists in force — what is stored (canonicalized by
 * the owner's tolerant whole-document parse), and why — by the shared in-force rule over their declarations, read
 * afresh at every call. While model-policy.json is missing or isn't JSON, the older helper settings file
 * (subagents/settings.json) is read in its place: its bare lists become the subagent lists (inherited, from that file).
 * A file of another shape or version, a non-object document or a value the parse refuses reads as nothing off (the
 * defaults). readModelPolicy is rebuilt on this answer; every server reader uses it, and pi-config's own self-contained
 * extension readers of the contract file keep their own parsing (receiver tests prove them).
 */
export function modelPolicyInForce(file: string = FILE, legacyFile: string = LEGACY_FILE): ModelPolicyInForce {
  const primary = readDoc(file);
  const doc = primary.present ? primary.doc : undefined;
  const parsed = primary.present ? parsedOfDoc(primary.doc) : { policy: EMPTY_POLICY, valid: false, unified: false };
  const legacy = primary.present ? null : read(legacyFile);
  const inherited = (key: keyof ModelPolicy) => (legacy ? { inherited: { value: legacy[key], from: LEGACY_FROM } } : {});
  // A list the owner discarded is not stored: a refused value is discarded whole, and an old-shape file's bare
  // lists are only the subagent lists (its global lists are not stored).
  const stored = (key: keyof ModelPolicy, global: boolean): string[] | undefined => (parsed.valid && !(global && !parsed.unified) ? parsed.policy[key] : undefined);
  return {
    "models.providers-off": inForce(MODELS["models.providers-off"], { doc, parse: () => stored("disabledProviders", true), ...inherited("disabledProviders") }),
    "models.models-off": inForce(MODELS["models.models-off"], { doc, parse: () => stored("disabledModels", true), ...inherited("disabledModels") }),
    "models.subagent-providers-off": inForce(MODELS["models.subagent-providers-off"], { doc, parse: () => stored("subagentDisabledProviders", false), ...inherited("subagentDisabledProviders") }),
    "models.subagent-models-off": inForce(MODELS["models.subagent-models-off"], { doc, parse: () => stored("subagentDisabledModels", false), ...inherited("subagentDisabledModels") }),
  };
}

export function readModelPolicy(): ModelPolicy {
  const p = modelPolicyInForce();
  return {
    disabledProviders: p["models.providers-off"].value,
    disabledModels: p["models.models-off"].value,
    subagentDisabledProviders: p["models.subagent-providers-off"].value,
    subagentDisabledModels: p["models.subagent-models-off"].value,
  };
}

/** Validate, canonicalize and persist the whole policy (tmp + rename, like web-sessions.json). */
/** The policy a body asks for, checked as the save checks it, or why not. Writes nothing. */
export function parseModelPolicy(raw: unknown): ModelPolicy | { error: string } {
  const data = (raw ?? {}) as Record<string, unknown>;
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return { error: shapeError() };
  const providers = cleanList(data.disabledProviders, "provider");
  const models = cleanList(data.disabledModels, "model");
  const subProviders = cleanList(data.subagentDisabledProviders, "provider");
  const subModels = cleanList(data.subagentDisabledModels, "model");
  if (!providers || !models || !subProviders || !subModels) return { error: shapeError() };
  return { disabledProviders: providers, disabledModels: models, subagentDisabledProviders: subProviders, subagentDisabledModels: subModels };
}

export function writeModelPolicy(raw: unknown): ModelPolicy | { error: string } {
  const policy = parseModelPolicy(raw);
  if ("error" in policy) return policy;
  mkdirSync(dirname(FILE), { recursive: true });
  const tmp = `${FILE}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify({ version: 1, ...policy }, null, "\t")}\n`);
  renameSync(tmp, FILE);
  return policy;
}

const shapeError = () =>
  `Expected { disabledProviders, subagentDisabledProviders: string[] (no "/"), disabledModels, subagentDisabledModels: string[] ("provider/modelId") }, at most ${MAX_ENTRIES} entries each`;

const listed = (entries: string[], value: string) => entries.some((e) => e.toLowerCase() === value.toLowerCase());
const providerOf = (ref: string) => {
  const slash = ref.indexOf("/");
  return slash > 0 ? ref.slice(0, slash).toLowerCase() : "";
};

/** May this "provider/modelId" be used at all? An unparseable ref is nobody's business here: it
    fails the registry lookup it is on its way to, which says something more useful. */
export function modelAllowed(policy: ModelPolicy, ref: string): boolean {
  const provider = providerOf(ref);
  if (provider && listed(policy.disabledProviders, provider)) return false;
  return !listed(policy.disabledModels, ref);
}

/** Why this model can't be used, or null when it can. What the chat socket answers with, so it
    names the switch that has to move and never suggests one we'd pick for you. */
export function modelDenial(policy: ModelPolicy, ref: string): string | null {
  const provider = providerOf(ref);
  if (provider && listed(policy.disabledProviders, provider))
    return `Provider ${providerWord(provider)} is turned off in Settings → Models, so ${namedModel(ref)} can't be used. Pick a model from another provider, or turn the provider back on.`;
  if (listed(policy.disabledModels, ref))
    return `${namedModel(ref)} is turned off in Settings → Models and can't be used. Pick another model, or turn this one back on.`;
  return null;
}
