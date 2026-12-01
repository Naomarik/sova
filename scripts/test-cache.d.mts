type Env = Record<string, string | undefined>;
export interface RunBy {
  branch: string;
  worktree: string;
}
export interface FileCounts {
  pass: number;
  skip?: number;
  fail?: number;
  ms?: number;
}
export interface Hit {
  at: string;
  by: RunBy | null;
  runId: string;
  sources: string[];
  pass: number;
  skip: number;
  ms: number;
}
export type MissReason = "settings differ" | "code changed" | "not passed before";

export const STORE_VERSION: string;
export const SPEC_EXCLUDED: string[];
export const RUN_UNSTABLE_ENV: string[];
export const CREDENTIAL_ENV: RegExp;
export function isExcluded(p: string): boolean;
export function fingerprintEntries(root: string, opts?: { git?: string }): Map<string, string>;
export function treeFingerprint(root: string, opts?: { git?: string }): { hash: string; entries: number; ms: number };
export function packagesHash(root: string): string | null;
export function toolVersions(opts?: { env?: Env; bun?: string }): { bun: string; node: string; git: string; python: string; platform: NodeJS.Platform; arch: string };
export function systemdReachable(env?: Env): boolean;
export function keyedEnv(env?: Env): Record<string, string>;
export function contextHash(o: { tier: string; pass?: string; flags?: string[]; env?: Env; tools: Record<string, unknown>; packages: string | null; facts?: Record<string, unknown> }): string;
export function storeDir(root: string): string | null;
export function newRunId(): string;
export function runBy(root: string, env?: Env): RunBy;
export function lookup(o: { store: string | null; context: string; tree: string; files: string[] }): { hits: Map<string, Hit>; misses: Map<string, MissReason> };
export function record(o: { store: string | null; context: string; tree: string; runId: string; by?: RunBy | null; files: Record<string, FileCounts>; at?: string }): string | null;
export function dropRuns(o: { store: string | null; runIds: string[] }): number;
export function prune(o: { store: string | null; now?: number; maxAgeDays?: number; maxBytes?: number; force?: boolean }): { ran: boolean; deleted: number; bytes: number };
export function sample<T>(items: T[], opts: { seed: string; fraction?: number; min?: number }): T[];
export function createTreeWatch(
  root: string,
  opts?: { intervalMs?: number; fingerprint?: () => string },
): { start: string; samples: { at: number; hash: string }[]; sample: () => void; stop: () => void; cleanBetween: (startMs: number, endMs: number) => boolean };
export function reuseRefusal(o: { env?: Env; runtime?: string; files?: string[]; root?: string }): string | null;
export function whenOf(at: string, now?: Date): string;
export function sourceOf(by: RunBy | null | undefined): string;
export function hitWording(hit: { at: string; by: RunBy | null | undefined }, now?: Date): string;
