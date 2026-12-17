// The Fireworks models the key in use can call, as the server's last check left them (§app.fireworks-provider/
// key-binding): one file, written by the server alone and read by every chat and worker process. It names the key
// by a fingerprint, never the key; a reader whose own key has another fingerprint uses none of it.
import { statSync } from "node:fs";
import { join } from "node:path";
import { readStore, type StoreParse, writeJsonStore } from "../state-file";
import { chatStateRoot, stateRoot } from "../state-root";
import type { FireworksApi, FireworksHost } from "./hosts";
import type { FireworksKind } from "./ids";

export interface FireworksMeta {
  api: FireworksApi;
  contextWindow: number;
  maxTokens: number;
  input: ("text" | "image")[];
  reasoning: boolean;
  thinkingLevelMap?: Record<string, string | null>;
  compat?: Record<string, unknown>;
  inputLimits?: Record<string, unknown>;
  cost: { input: number; output: number; cacheRead: number; cacheWrite: number };
}
export interface FireworksModel {
  id: string;
  name: string;
  kind: FireworksKind;
  /** unknown: no answer yet with this key. Only usable ones without `twin` are offered. */
  state: "usable" | "refused" | "unknown";
  /** Usable, but its standard version is too: offered and named nowhere; a chat already on it carries on. */
  twin?: true;
  /** refused: Fireworks' words, an earlier check's when `kept`. unknown: why there was no answer. */
  reason?: string;
  /** The last check got no answer for it: its state is an earlier check's. */
  kept?: true;
  /** When it joined the list, for the New mark. Absent for what a key's first successful check found. */
  firstSeenAt?: number;
  meta: FireworksMeta;
}
export interface FireworksAttempt {
  at: number;
  ok: boolean;
  error?: string;
  /** When the server asks again before the daily check: after a failure, or with models left unanswered. */
  retryAt?: number;
  key?: { result: "accepted" | "refused" | "unreachable"; reason?: string };
}
export interface FireworksListFile {
  version: 1;
  /** Which key all of this belongs to (server/key-fingerprint.ts). */
  fp: string;
  host: FireworksHost;
  /** The last successful check with this key; absent = Not checked yet. */
  checkedAt?: number;
  last: FireworksAttempt;
  /** What Fireworks last said of the key, when `last` reached nobody. Absent: nothing yet, or saved by an older Sova. */
  keySaid?: FireworksKeyWord;
  models: FireworksModel[];
}
/** Whether Fireworks knew the key, and when it said so. */
export interface FireworksKeyWord {
  at: number;
  result: "accepted" | "refused";
}
/** Fireworks' last word on the list's key: the last check's, or an earlier one's when that reached nobody. */
export function keyWord({ last, keySaid }: FireworksListFile): FireworksKeyWord | undefined {
  return last.key && last.key.result !== "unreachable" ? { at: last.at, result: last.key.result } : keySaid;
}

export const FIREWORKS_FILE = "fireworks-models.json";
/** The server's file; a chat process reads its server's, also when it runs on another agent dir. */
export const fireworksFile = (): string => join(chatStateRoot(), FIREWORKS_FILE);

const record = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const model = (v: unknown): v is FireworksModel =>
  record(v) && typeof v.id === "string" && typeof v.name === "string" && (v.kind === "standard" || v.kind === "fast") && (v.state === "usable" || v.state === "refused" || v.state === "unknown")
  && record(v.meta) && (v.meta.api === "openai-completions" || v.meta.api === "anthropic-messages") && typeof v.meta.contextWindow === "number" && typeof v.meta.maxTokens === "number" && Array.isArray(v.meta.input) && record(v.meta.cost);

export function parseFireworksList(raw: unknown): StoreParse<FireworksListFile> {
  if (!record(raw)) return { ok: false, why: "not an object" };
  if (typeof raw.version === "number" && raw.version > 1) return { ok: false, why: `version ${raw.version}`, newer: true };
  if (raw.version !== 1 || typeof raw.fp !== "string" || !raw.fp || (raw.host !== "standard" && raw.host !== "us") || !record(raw.last) || typeof raw.last.at !== "number" || typeof raw.last.ok !== "boolean" || !Array.isArray(raw.models)) return { ok: false, why: "not a Fireworks model list" };
  const models = raw.models.filter(model);
  return { ok: true, value: { ...(raw as unknown as FireworksListFile), models }, dropped: raw.models.length - models.length };
}

let cached: { file: string; stamp: string; value: FireworksListFile | null } | null = null;

/** The file as it is now, read again only when it changed. Null when there is none this code can use. */
export function readFireworksFile(file: string = fireworksFile()): FireworksListFile | null {
  let stamp = "";
  try {
    const s = statSync(file);
    stamp = `${s.mtimeMs}:${s.size}:${s.ino}`;
  } catch {
    return null;
  }
  if (cached?.file === file && cached.stamp === stamp) return cached.value;
  // Only the server sets a damaged file aside: a chat process leaves its server's files where they are.
  const read = readStore(file, parseFireworksList, { label: "Fireworks models", quarantine: file === join(stateRoot(), FIREWORKS_FILE) && !process.env.SOVA_CHAT_STATE_ROOT });
  const value = read.state === "ok" ? read.value : null;
  cached = { file, stamp, value };
  return value;
}

/** The list's entry for a Fireworks id: every model in it is Fireworks', so the id alone names one. */
export const fireworksEntry = (list: FireworksListFile | null, id: string): FireworksModel | undefined => list?.models.find((m) => m.id === id);

/** The server's write, after a check. */
export function writeFireworksFile(value: FireworksListFile, file: string = join(stateRoot(), FIREWORKS_FILE)): void {
  writeJsonStore(file, value, { mode: 0o600, pretty: true });
}
