import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { EffectiveModel, ModelChoice } from "../../shared/merge-queue-settings";
import { THINKING_LEVELS } from "../../shared/profiles";
import { namedModel } from "../../shared/fireworks";
import { inForce } from "../../shared/settings/in-force";
import { MERGE_QUEUE } from "../../shared/settings/merge-queue";
import type { InForceOf } from "../../shared/settings-kit/read-point";
import { loadDefaults } from "../web-defaults";

/**
 * The review's and the merge thread's model for one project, kept on this computer (§app.merge-queue/settings):
 * `<state>/merge-queue/<project key>/models.json` = `{v: 1, review?: ModelChoice, thread?: ModelChoice}`. Unset: Same
 * as new chats (the new-chat default, read when each chat starts). A pick applies from the next reviewer or the next
 * fresh thread; a chat already running keeps its model. A pick that can't be used now (turned off in Settings →
 * Models, not signed in) starts the chat on the new-chat default instead, and says why.
 */

export type ModelRole = "review" | "thread";
export interface ProjectModels {
  review?: ModelChoice;
  thread?: ModelChoice;
}

export const modelsFile = (queueDir: string): string => join(queueDir, "models.json");

const REF = /^[^/\s]+\/\S+$/;

/** A choice from a body or the file, checked; null: cleared. Throws a sentence on a bad one. Pure. */
export function parseChoice(v: unknown, what: string): ModelChoice | null {
  if (v === null) return null;
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error(`${what} is {model: "provider/model", thinking?} or null`);
  const o = v as Record<string, unknown>;
  if (typeof o.model !== "string" || !REF.test(o.model) || o.model.length > 200) throw new Error(`${what}.model is "provider/model"`);
  if (o.thinking !== undefined && o.thinking !== null && !(THINKING_LEVELS as readonly unknown[]).includes(o.thinking)) throw new Error(`${what}.thinking is one of ${THINKING_LEVELS.join(", ")}`);
  return { model: o.model, ...(typeof o.thinking === "string" ? { thinking: o.thinking } : {}) };
}

/** The file's picks; a missing or broken file is none. */
export function readModels(queueDir: string): ProjectModels {
  const point = modelsInForce(queueDir);
  const out: ProjectModels = {};
  const review = point["merge-queue.review-model"].value;
  const thread = point["merge-queue.thread-model"].value;
  if (review) out.review = review;
  if (thread) out.thread = thread;
  return out;
}

/** Settings → Merge Queue's read point answer for this project's model picks: each value, what is stored and why. */
export type MergeQueueModelsInForce = InForceOf<"merge-queue.review-model" | "merge-queue.thread-model">;

/** A stored pick as the owner reads it: null is a stored none; a choice the parse refuses holds nothing. */
const parseRole = (role: ModelRole) => (raw: unknown): { model: string; thinking?: string } | null | undefined => {
  if (raw === null) return null;
  try {
    const c = parseChoice(raw, role);
    return c ? { model: c.model, ...(typeof c.thinking === "string" ? { thinking: c.thinking } : {}) } : undefined;
  } catch {
    return undefined;
  }
};

/**
 * The one read point of Settings → Merge Queue's review and merge-thread models (rule R3): merge-queue.review-model
 * and merge-queue.thread-model from this computer's models file (models.json beside the queue's records), read afresh
 * at every call through the shared in-force rule and the owner's pick parse. A stored pick is stored; a null pick is a
 * stored none; a missing/unreadable file or a pick that doesn't parse holds the default null. readModels and
 * startingModel answer through the same read.
 */
export function modelsInForce(queueDir: string): MergeQueueModelsInForce {
  let doc: unknown;
  try {
    doc = JSON.parse(readFileSync(modelsFile(queueDir), "utf8"));
  } catch {
    doc = undefined;
  }
  return {
    "merge-queue.review-model": inForce(MERGE_QUEUE["merge-queue.review-model"], { doc, parse: parseRole("review") }),
    "merge-queue.thread-model": inForce(MERGE_QUEUE["merge-queue.thread-model"], { doc, parse: parseRole("thread") }),
  };
}

/** Set or clear (null) each role the patch names; the others stay. Atomic. */
export function writeModels(queueDir: string, patch: { review?: ModelChoice | null; thread?: ModelChoice | null }): ProjectModels {
  const next = readModels(queueDir);
  for (const role of ["review", "thread"] as const) {
    if (!(role in patch)) continue;
    const c = patch[role];
    if (c) next[role] = c;
    else delete next[role];
  }
  const file = modelsFile(queueDir);
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify({ v: 1, ...next }, null, 2)}\n`);
  renameSync(tmp, file);
  return next;
}

export interface ModelCheck {
  /** The new-chat default (web-defaults.ts loadDefaults). */
  defaults: () => { model?: string; thinking?: string };
  /** Why `ref` can't be used: turned off (model-policy.ts modelDenial), or not signed in; null: usable. */
  denial: (ref: string) => string | null | Promise<string | null>;
}

/** What the next chat of `role` starts on. */
export async function effectiveModel(picked: ModelChoice | undefined, check: ModelCheck): Promise<EffectiveModel> {
  const d = check.defaults();
  const fallback: ModelChoice = { model: d.model ?? "", ...(d.thinking ? { thinking: d.thinking } : {}) };
  if (!picked) return { picked: null, effective: fallback };
  const why = await check.denial(picked.model);
  if (why) return { picked, effective: fallback, fallbackWhy: why };
  return { picked, effective: picked };
}

/** The opening choice a chat start carries (POST /api/sessions model/thinking): only a usable pick; else none (the default). */
export async function openingOf(picked: ModelChoice | undefined, check: ModelCheck): Promise<ModelChoice | null> {
  if (!picked) return null;
  return (await check.denial(picked.model)) ? null : picked;
}

/** The live check: Settings → Models' policy, and the models with configured auth. */
export function liveModelCheck(): ModelCheck {
  return {
    defaults: () => loadDefaults(),
    async denial(ref) {
      const [{ modelDenial, readModelPolicy }, { listModels }] = await Promise.all([import("../model-policy"), import("../models")]);
      const off = modelDenial(readModelPolicy(), ref);
      if (off) return off;
      const known = await listModels().catch(() => null);
      if (known && !known.some((m) => m.ref === ref)) return `${namedModel(ref)} isn't signed in on this computer`;
      return null;
    },
  };
}

/** The queue folder of `root` under the live state root. */
async function liveQueueDir(root: string): Promise<string> {
  const [{ stateRoot }, { projectKey }] = await Promise.all([import("../state-root"), import("./store")]);
  return join(stateRoot(), "merge-queue", projectKey(root));
}

/** The opening choice the next `role` chat of `root` starts with (null: the new-chat default). Never throws. */
export async function startingModel(root: string, role: ModelRole, opts: { queueDir?: string; check?: ModelCheck } = {}): Promise<ModelChoice | null> {
  try {
    const dir = opts.queueDir ?? (await liveQueueDir(root));
    return await openingOf(readModels(dir)[role], opts.check ?? liveModelCheck());
  } catch {
    return null;
  }
}
