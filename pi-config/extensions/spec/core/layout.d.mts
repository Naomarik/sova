// Types for layout.mjs, the one reader and writer of a spec's records (so TypeScript callers typecheck).
export type SpecRecord = { kind?: string; code?: string[]; requires?: string[]; [key: string]: unknown };
export type Records = Record<string, SpecRecord>;
export type Manifest = { formatVersion?: unknown; grammar?: { claimsRoot?: string; directoryKinds?: string[]; [k: string]: unknown }; claims?: unknown; [key: string]: unknown };
export type Problem = { code: string; message: string; file?: string; id?: string };
export type Layout = 1 | 2;
export type Assembled = {
  layout: Layout;
  manifest: (Manifest & { claims: Records }) | null;
  meta: Record<string, unknown>;
  records: Records;
  fileOf: Map<string, string> | null;
  recordFiles: string[];
  problems: Problem[];
};
export type SpecRead =
  | { state: "absent" }
  | { state: "error"; message: string }
  | (Assembled & { state: "present"; rootText: string; claimFiles: string[]; claimBodies?: Map<string, string> });

export declare const ROOT_FILE: "manifest.json";
export declare const CLAIMS_POINTER: string;
export declare const DEFAULT_SPEC: ".sova/spec";
export declare function canonRecord(v: unknown): string | null;
/** The record as a kept check and a review bind it: without its decisions, its test names and its open differences. */
export declare function canonBehavior(rec: SpecRecord | undefined): string | null;
/** The differences open on a record (`openFindings`), by their ids. */
export declare function openIdsOf(rec: SpecRecord | undefined): string[];
/** The record with exactly these open: sorted, each once, no list when there are none. */
export declare function withOpenIds(rec: SpecRecord, ids: readonly string[]): SpecRecord;
/** Two sides' lists since `base`: what either added stays, and one goes only when a side took it off. */
export declare function mergeOpenIds(base: readonly string[], ours: readonly string[], theirs: readonly string[]): string[];
export declare function canonRecords(records: Records | Iterable<[string, SpecRecord]>): string;
export declare function layoutOf(rootObj: unknown): Layout;
export declare function claimsRootOf(rootObj: unknown): string | null;
export declare function dirKindsOf(rootObj: unknown): string[];
export declare function claimFileOf(id: string, dirKinds?: string[]): string;
/** The records a parsed record file or a format 1 manifest holds, by § id. */
export declare function recordsIn(j: unknown): Records;
export declare function recordFileOf(id: string, dirKinds?: string[]): string;
export declare function isRecordFile(rel: string, claimsRoot?: string): boolean;
export declare function mixedFix(where?: { root?: string; draft?: string; merging?: boolean }): string;
export declare function withNewRecords<T>(claims: Record<string, T>, added: Record<string, T>): Record<string, T>;
export declare function assemble(rootObj: Manifest, recordTexts?: Map<string, string>, claimFiles?: Set<string>, options?: { fix?: string | (() => string); specRel?: string }): Assembled;
export declare function serialize(layout: Layout, manifest: Manifest, options?: { prevRecordFiles?: string[] }): Map<string, string | null>;
export declare function recordFileText(records: Records): string;
export declare function split(manifest: Manifest, prevRecordFiles?: string[]): Map<string, string | null>;
export declare function join1(manifest: Manifest, prevRecordFiles?: string[]): Map<string, string | null>;
export declare function hasSpec(dir: string, specRel?: string): boolean;
export declare function isMerging(root: string): boolean;
export declare function fixFor(root: string, specRel?: string): () => string;
export declare function readSpecFs(root: string, specRel?: string, options?: { withProse?: boolean; read?: (rel: string) => string }): SpecRead;
export declare function gitBlobs(root: string, specs: string[]): Map<string, string | null> | { error: string };
export declare function readSpecGit(root: string, commit: string, options?: { prefix?: string; specRel?: string; withProse?: boolean; blobs?: typeof gitBlobs }): SpecRead;
/** The `merge.target` the project's file names as committed at `rev`; null: none, or unreadable. */
export declare function declaredTarget(root: string, rev: string): string | null;
/** The branch this project's work lands onto: the queue's target, else the committed merge.target, else origin's HEAD, master, main. */
export declare function landsOn(root: string, queueTarget?: string | null): { name: string; commit: string } | null;
export declare function readRecords(root: string, options?: { specRel?: string; at?: string; prefix?: string }): { layout: Layout; meta: Record<string, unknown>; records: Records } | null;
/** What a chat keeps beside a draft, in its folder: never read by a landing (agreed.mjs). */
export declare const AGREED_FILE: "agreed.md";
export declare const FIRST_WORDING_DIR: "first-wording";
export declare const REPORTS_DIR: "reports";
/** A draft's folder where those and their ignore file are all there is: not a draft. */
export declare function onlyKeptBeside(dir: string): boolean;
