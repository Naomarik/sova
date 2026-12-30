// Types for porcelain.mjs, for hosts that import it from TypeScript.
export interface PorcelainEntry {
  status: string;
  path: string;
  from?: string;
}
export interface PorcelainOptions {
  /** `git status --porcelain -z` (NUL separated). */
  zero?: boolean;
  /** The work tree folder, used to inspect a folded untracked directory. */
  cwd?: string;
}
export declare function isKeptBesideRepoPath(rel: string): boolean;
export declare function parsePorcelain(stdout: string, opts?: PorcelainOptions): PorcelainEntry[];
export declare function entryIsKeptBeside(entry: PorcelainEntry, opts?: PorcelainOptions): boolean;
export declare function uncommittedEntries(stdout: string, opts?: PorcelainOptions): PorcelainEntry[];
export declare function countUncommitted(stdout: string, opts?: PorcelainOptions): number;
