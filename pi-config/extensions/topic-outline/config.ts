/** Config loading for topic-outline: the agent dir's file, project override only when trusted. */

import { randomBytes } from "node:crypto";
import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

import { canonicalClaudeId, latestClaude } from "../claude-code/catalog.ts";
import type { OutlineConfig, SummarizerSpec } from "./types.ts";

export function defaultConfig(): OutlineConfig {
  return {
    summarizers: [
      { backend: "pi", model: "ollama-cloud/deepseek-v4.1-flash", timeoutMs: 60_000 },
      { backend: "claude-code", model: latestClaude("sonnet").id, timeoutMs: 45_000, maxBudgetUsd: 0.05 },
    ],
    trigger: { debounceMs: 3_000, minNewMessages: 2 },
    shareWithSessions: "now-only",
    shareLastHeading: true,
    limits: { maxTopics: 40, maxBullets: 3 },
  };
}

function readJson(path: string): Record<string, unknown> | undefined {
  try {
    if (!existsSync(path)) return undefined;
    const value: unknown = JSON.parse(readFileSync(path, "utf8"));
    return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
}

function usableSummarizers(value: unknown): Record<string, unknown>[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const out: Record<string, unknown>[] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const raw = entry as Record<string, unknown>;
    if ((raw.backend !== "claude-code" && raw.backend !== "pi") || typeof raw.model !== "string" || !raw.model) continue;
    out.push(raw);
  }
  return out.length ? out : undefined;
}

function sanitizeSummarizers(value: unknown): SummarizerSpec[] | undefined {
  const listed = usableSummarizers(value);
  if (!listed) return undefined;
  return listed.map((raw) => {
    const spec: SummarizerSpec = {
      backend: raw.backend as SummarizerSpec["backend"],
      // An old Claude id reads as its catalog model (§app.claude-code-provider/legacy-ids).
      model: raw.backend === "claude-code" ? canonicalClaudeId(raw.model as string) : (raw.model as string),
    };
    if (typeof raw.timeoutMs === "number" && raw.timeoutMs > 0) spec.timeoutMs = raw.timeoutMs;
    if (typeof raw.maxBudgetUsd === "number" && raw.maxBudgetUsd > 0) spec.maxBudgetUsd = raw.maxBudgetUsd;
    return spec;
  });
}

function merge(raw: Record<string, unknown> | undefined, base: OutlineConfig): OutlineConfig {
  if (!raw) return base;
  const config: OutlineConfig = {
    ...base,
    trigger: { ...base.trigger },
    limits: { ...base.limits },
    summarizers: sanitizeSummarizers(raw.summarizers) ?? base.summarizers,
  };
  if (raw.shareWithSessions === "off" || raw.shareWithSessions === "now-only" || raw.shareWithSessions === "summary") {
    config.shareWithSessions = raw.shareWithSessions;
  }
  if (typeof raw.shareLastHeading === "boolean") config.shareLastHeading = raw.shareLastHeading;
  if (typeof raw.claudeBin === "string" && raw.claudeBin) config.claudeBin = raw.claudeBin;
  const trigger = raw.trigger as Partial<OutlineConfig["trigger"]> | undefined;
  if (trigger) {
    if (typeof trigger.debounceMs === "number" && trigger.debounceMs >= 0) config.trigger.debounceMs = trigger.debounceMs;
    if (typeof trigger.minNewMessages === "number" && trigger.minNewMessages >= 0) config.trigger.minNewMessages = trigger.minNewMessages;
  }
  const limits = raw.limits as Partial<OutlineConfig["limits"]> | undefined;
  if (limits) {
    if (typeof limits.maxTopics === "number" && limits.maxTopics > 0) config.limits.maxTopics = limits.maxTopics;
    if (typeof limits.maxBullets === "number" && limits.maxBullets > 0) config.limits.maxBullets = limits.maxBullets;
  }
  return config;
}

/** The agent dir pi runs with: PI_CODING_AGENT_DIR (a leading ~ expanded), else ~/.pi/agent. */
export function agentDir(env: NodeJS.ProcessEnv = process.env): string {
  const dir = env.PI_CODING_AGENT_DIR?.trim();
  if (!dir) return join(homedir(), ".pi/agent");
  if (dir === "~") return homedir();
  return dir.startsWith("~/") ? join(homedir(), dir.slice(2)) : dir;
}

/**
 * The agent dir's topic-outline.json always applies (~/.pi/agent on the live server; a hermetic
 * server's own dir, never the user's). Project-local .pi/topic-outline.json applies only when the
 * project is trusted.
 */
/** The file of one agent or project dir: `topic-outline.json`, the store Settings writes only `summarizers` to. */
export const topicOutlinePath = (dir: string = agentDir()): string => join(dir, "topic-outline.json");

export function loadConfig(cwd: string, projectTrusted: boolean, configDir?: string): OutlineConfig {
  const globalDir = configDir ?? agentDir();
  let config = merge(readJson(topicOutlinePath(globalDir)), defaultConfig());
  if (projectTrusted && cwd) {
    config = merge(readJson(topicOutlinePath(join(cwd, ".pi"))), config);
  }
  return config;
}

// ---- Settings → Summaries' Summary line: the file's one read point (rule R3) and its helpers ----------------

/**
 * One setting of the file as Sova's settings kit reads it (its read point's shape, written here so this module
 * imports nothing of Sova's): the value in force, what is stored (undefined: nothing, or a file the parse refuses) and
 * why.
 */
export interface FileSettingInForce<T> {
  value: T;
  why: "stored" | "default";
  stored: T | undefined;
}

/** One model of the summary line, as Settings names it: its backend and model, and its own timeoutMs and maxBudgetUsd when set (the composite's members, item 76). */
export interface SummarizerChoice {
  backend: "claude-code" | "pi";
  model: string;
  timeoutMs?: number;
  maxBudgetUsd?: number;
}

/** The summary line as Settings names it: the primary kept entry and the fallback (none: null). */
export interface SummarizerSettings {
  primary: SummarizerChoice;
  fallback: SummarizerChoice | null;
}

/** Settings → Summaries' Summary line this file keeps, by its id in Sova's declarations. */
export type LineModelsInForce = { "summaries.line-models": FileSettingInForce<SummarizerSettings> };

/** The two models a chain runs: its first kept entry, and its second or none, each with its own limits when the entry has them. */
export function lineModelsOfChain(chain: readonly SummarizerSpec[]): SummarizerSettings {
  const choice = (s: SummarizerSpec): SummarizerChoice => ({
    backend: s.backend,
    model: s.model,
    ...(s.timeoutMs !== undefined ? { timeoutMs: s.timeoutMs } : {}),
    ...(s.maxBudgetUsd !== undefined ? { maxBudgetUsd: s.maxBudgetUsd } : {}),
  });
  return { primary: choice(chain[0]!), fallback: chain[1] ? choice(chain[1]) : null };
}

/** The built-in chain's choices: what Settings shows when the file names none the extension can run. */
export const defaultLineModels = (): SummarizerSettings => lineModelsOfChain(defaultConfig().summarizers);

/** A stored `summarizers` value as the setting's value, or undefined when the extension would keep none of it. */
export function parseLineModels(raw: unknown): SummarizerSettings | undefined {
  const listed = sanitizeSummarizers(raw);
  return listed ? lineModelsOfChain(listed) : undefined;
}

/** A document's Summary line in force: the settings its kept summarizers name, else the defaults. */
export function lineModelsOfDoc(doc: unknown): SummarizerSettings {
  const listed = doc && typeof doc === "object" && !Array.isArray(doc) ? sanitizeSummarizers((doc as Record<string, unknown>).summarizers) : undefined;
  return listed ? lineModelsOfChain(listed) : defaultLineModels();
}

type OutlineRead =
  | { state: "absent"; file: string }
  | { state: "unreadable"; file: string; reason: string }
  | { state: "ok"; file: string; data: Record<string, unknown> };

/** The global file, read afresh: absent, unreadable (with the screen's wording for why) or its parsed object. */
function readOutline(configDir: string): OutlineRead {
  const file = topicOutlinePath(configDir);
  if (!existsSync(file)) return { state: "absent", file };
  let data: unknown;
  try {
    data = JSON.parse(readFileSync(file, "utf8"));
  } catch (err) {
    return { state: "unreadable", file, reason: `${file} isn't valid JSON (${err instanceof Error ? err.message : String(err)})` };
  }
  return data && typeof data === "object" && !Array.isArray(data) ? { state: "ok", file, data: data as Record<string, unknown> } : { state: "unreadable", file, reason: `${file} doesn't hold a JSON object` };
}

/** The chain the extension would run from a document: its kept summarizers, else the defaults. */
function effectiveChain(data: Record<string, unknown> | undefined): { chain: SummarizerSpec[]; usingDefaults: boolean } {
  const listed = data ? sanitizeSummarizers(data.summarizers) : undefined;
  return listed ? { chain: listed, usingDefaults: false } : { chain: defaultConfig().summarizers, usingDefaults: true };
}

/**
 * The one read point of Settings → Summaries' Summary line (rule R3): the global `topic-outline.json`'s summarizers as
 * the extension would run them — its first kept entry as primary, its second as fallback or none — what is stored and
 * why, read afresh at every call. A missing, unreadable or other-shaped file, or one whose entries it can't run, is
 * the extension's defaults (why "default"). `loadConfig` (a session's chain), Sova's screen (readOutlineSummarizers)
 * and the merge queue's branch summaries (summarizerChain) answer through the same parse, `sanitizeSummarizers`.
 */
export function lineModelsInForce(configDir: string = agentDir()): LineModelsInForce {
  const read = readOutline(configDir);
  const listed = read.state === "ok" ? sanitizeSummarizers(read.data.summarizers) : undefined;
  const stored = listed ? lineModelsOfChain(listed) : undefined;
  const value = stored ?? defaultLineModels();
  return { "summaries.line-models": stored === undefined ? { value, why: "default", stored: undefined } : { value, why: "stored", stored } };
}

/** What the global file holds for Sova's Summary line screen: its state, its effective chain (with each entry's limits) and whether that chain is the defaults. */
export interface OutlineSummarizers {
  state: "absent" | "ok" | "unreadable";
  file: string;
  reason?: string;
  chain: SummarizerSpec[];
  usingDefaults: boolean;
}

export function readOutlineSummarizers(configDir: string = agentDir()): OutlineSummarizers {
  const read = readOutline(configDir);
  if (read.state !== "ok") {
    return { state: read.state, file: read.file, ...(read.state === "unreadable" ? { reason: read.reason } : {}), chain: defaultConfig().summarizers, usingDefaults: true };
  }
  const { chain, usingDefaults } = effectiveChain(read.data);
  return { state: "ok", file: read.file, chain, usingDefaults };
}

/** The summary-line chain the extension would run for the global file: its kept entries with their limits, else the defaults. */
export function summarizerChain(configDir: string = agentDir()): SummarizerSpec[] {
  return readOutlineSummarizers(configDir).chain;
}

/**
 * Save the summary line's chain: primary (+ fallback) and nothing else of the file. Re-reads first, so keys another
 * writer or the user's editor changed survive, and an entry whose backend and model are kept keeps every other field
 * it had (its timeout, its budget, anything unknown); a model that isn't kept is written as the default entry when it
 * is one of the defaults, else bare. Atomic via tmp + rename. Returns the refusal's reason when the file can't be read
 * (it is never overwritten), else null.
 */
export function saveSummarizerChain(parsed: SummarizerSettings, configDir: string = agentDir()): string | null {
  const read = readOutline(configDir);
  if (read.state === "unreadable") return read.reason;
  const stored = read.state === "ok" ? read.data : undefined;
  const defaults = defaultConfig().summarizers;
  const current: Record<string, unknown>[] = usableSummarizers(stored?.summarizers) ?? (defaults as unknown as Record<string, unknown>[]);
  const used = new Set<Record<string, unknown>>();
  const modelOf = (e: Record<string, unknown>): string => (e.backend === "claude-code" ? canonicalClaudeId(e.model as string) : (e.model as string));
  const match = (e: Record<string, unknown>, choice: SummarizerChoice) => e.backend === choice.backend && modelOf(e) === choice.model;
  const limits = (m: SummarizerChoice): Record<string, unknown> => ({
    ...(m.timeoutMs !== undefined ? { timeoutMs: m.timeoutMs } : {}),
    ...(m.maxBudgetUsd !== undefined ? { maxBudgetUsd: m.maxBudgetUsd } : {}),
  });
  const entryFor = (choice: SummarizerChoice): Record<string, unknown> => {
    const kept = current.find((e) => !used.has(e) && match(e, choice));
    if (kept) {
      used.add(kept);
      // A kept entry keeps its own limits and fields unless the saved value sets a limit itself (the model screen sends none).
      return { ...kept, model: choice.model, ...limits(choice) };
    }
    // A default model picked back (Reset to Defaults, or by hand) comes back as the default entry.
    const builtIn = defaults.find((e) => match(e as unknown as Record<string, unknown>, choice));
    return builtIn ? { ...builtIn, ...limits(choice) } : { backend: choice.backend, model: choice.model, ...limits(choice) };
  };
  const summarizers = [entryFor(parsed.primary)];
  if (parsed.fallback) summarizers.push(entryFor(parsed.fallback));
  const base = stored ?? {};
  const next = { ...base, summarizers };
  writeOutlineFile(topicOutlinePath(configDir), `${JSON.stringify(next, null, 2)}\n`);
  return null;
}

/**
 * Write the file atomically and durably (as Sova's own writer did for the Create card before the owner moved here):
 * an exclusive temp beside it, default mode 0666 (umask: 0644, as a Settings save always left the file), fsynced,
 * renamed over it, and its folder fsynced best-effort.
 */
function writeOutlineFile(file: string, text: string): void {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
  const fd = openSync(tmp, "wx", 0o666);
  try {
    const bytes = Buffer.from(text, "utf8");
    for (let off = 0; off < bytes.length; ) off += writeSync(fd, bytes, off, bytes.length - off);
    fsyncSync(fd);
  } catch (err) {
    closeSync(fd);
    rmSync(tmp, { force: true });
    throw err;
  }
  closeSync(fd);
  try {
    renameSync(tmp, file);
  } catch (err) {
    rmSync(tmp, { force: true });
    throw err;
  }
  try {
    const dirFd = openSync(dirname(file), "r");
    try {
      fsyncSync(dirFd);
    } finally {
      closeSync(dirFd);
    }
  } catch {
    // best effort: some platforms can't fsync a folder; the rename already happened
  }
}

// ---- The summary line's limits: the members of summaries.line-models the Create chat's card lists and saves --------

/** One summarizer's limits, as the Create chat's card (summaries.limits) names them: the members timeoutMs and maxBudgetUsd of a model. */
export interface SummaryLineLimit {
  timeoutMs?: number;
  maxBudgetUsd?: number;
}

/** The limits listing the card reads: whether the file holds a summarizers array, and one entry per entry in it. */
export interface SummaryLineLimits {
  present: boolean;
  entries: SummaryLineLimit[];
}

/**
 * Every summarizer's limits as the file holds them, for the Create chat's card: one entry per raw `summarizers` element
 * in order, its timeoutMs / maxBudgetUsd as written (a limit of 0 or a wrong type included); a non-object element is
 * {}. No file, an unreadable one or no summarizers array: present false, no entries. Answers through the same read as
 * lineModelsInForce (readOutline).
 */
export function readSummaryLineLimits(configDir: string = agentDir()): SummaryLineLimits {
  const read = readOutline(configDir);
  if (read.state !== "ok" || !Array.isArray(read.data.summarizers)) return { present: false, entries: [] };
  return {
    present: true,
    entries: read.data.summarizers.map((e) =>
      isRecord(e) ? (Object.fromEntries(Object.entries(e).filter(([k]) => k === "timeoutMs" || k === "maxBudgetUsd")) as SummaryLineLimit) : {},
    ),
  };
}

/**
 * Save each summarizer's timeoutMs / maxBudgetUsd (the members of summaries.line-models), every entry in the file in
 * order as the card lists them — an entry the extension can't run gets its limits too, and entries past two as well:
 * an older limit the value leaves out is removed, the entry's other fields and the file's other keys stay as they are,
 * and a non-object entry is left untouched. Atomic via tmp + rename. Returns the refusal's reason when the file can't
 * be read (never overwritten), else null.
 */
export function saveSummaryLineLimits(limits: readonly SummaryLineLimit[], configDir: string = agentDir()): string | null {
  const read = readOutline(configDir);
  if (read.state === "unreadable") return read.reason;
  if (read.state !== "ok") return null; // no file: no chain to limit
  const list = Array.isArray(read.data.summarizers) ? read.data.summarizers : [];
  const summarizers = list.map((e, i) => {
    if (!isRecord(e)) return e;
    const { timeoutMs: _t, maxBudgetUsd: _b, ...rest } = e;
    return { ...rest, ...(limits[i] ?? {}) };
  });
  const next = { ...read.data, summarizers };
  writeOutlineFile(topicOutlinePath(configDir), `${JSON.stringify(next, null, 2)}\n`);
  return null;
}

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
