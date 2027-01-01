// Types for agreed.mjs, for hosts that import it from TypeScript.
export declare const AGREED_FILE: "agreed.md";
export declare const FIRST_WORDING_DIR: "first-wording";
export declare const REPORTS_DIR: "reports";
export interface AgreedLine {
  id: string;
  kind: "said" | "accepted" | null;
  /** The line exactly as written, continuation lines included. */
  text: string;
  /** The whole line is struck through. */
  replaced: boolean;
  /** The message ids it cites, in order, each once. */
  sources: string[];
  /** The chat named by the header above the line, or null before any header. */
  chat: string | null;
}
export interface AgreedSection {
  /** The chat named by the section's header, or null for lines before any header. */
  chat: string | null;
  lines: AgreedLine[];
}
/**
 * The list whole, in the file's order: the blocks' `text`, joined, gives back every line of the file that isn't blank.
 * `body` is the text without its head, "Left to us" or "Needs you".
 */
export type AgreedBlock =
  | { kind: "chat"; chat: string; text: string }
  | { kind: "line"; line: AgreedLine; text: string }
  | { kind: "left" | "needs"; text: string; body: string }
  | { kind: "added" | "text"; text: string };
export interface ParsedAgreed {
  chat: string | null;
  lines: AgreedLine[];
  sections: AgreedSection[];
  blocks: AgreedBlock[];
  /** Where a quote mark pairs with none: the number of its line or the head of its part, each once, with its row. */
  lone: { at: string; text: string }[];
  /** The numbers of the rows that open like a whole decision inside a quote over several rows: no lines of the list. */
  taken: string[];
}
export declare function parseAgreed(text: string): ParsedAgreed;
/** Why the list can't be gone through line by line, each a sentence: no numbered line, a number twice, a line in a quote. */
export declare function listFaults(list: Pick<ParsedAgreed, "lines" | "taken">): string[];
export declare function takenWords(ids: readonly string[]): string;
/** The Needs you entries that ask something, as written: one that is empty or only says none is left out. */
export declare function needsYou(blocks: readonly AgreedBlock[]): string[];
export type Agreed =
  | { state: "none" }
  | { state: "unreadable"; why: string }
  | ({ state: "ok"; text: string; hash: string } & ParsedAgreed);
export declare function readAgreed(draftDir: string): Agreed;
export interface ChangedPromise {
  id: string;
  title: string;
  state: "added" | "changed" | "removed";
  /** Its file in the spec, "claims/tools/spec.md". */
  file: string;
  /** Its words as the draft has them now, heading included; "" when removed. */
  text: string;
  hash: string;
  /** false: only its record changed. */
  prose: boolean;
}
export interface SpecProblem {
  file: string;
  why: string;
}
export declare function changedPromises(draftDir: string): { promises: ChangedPromise[]; problems: SpecProblem[] };
/**
 * A promise against the draft's first wording, as `reworded` says it. `unknown`: no first wording, or the draft deletes
 * the promise and its file isn't in the first wording.
 */
export interface RewordedPromise {
  id: string;
  title: string;
  file: string;
  state: "same" | "reworded" | "added" | "removed" | "unknown";
  why?: string;
  /**
   * Its words when the first wording was saved (the base's, for one the draft hadn't touched then; "" for one that
   * didn't exist), and its words now. Absent with no first wording.
   */
  from?: string;
  to?: string;
  /** The decisions its record gained since. */
  decisions?: unknown[];
}
/**
 * Each promise the draft or its first wording changes from the draft's base, against that first wording. `saved`: whether
 * `first-wording/` holds one. `only`: the files to read in each tree ("claims/tools/spec.md" and the .json beside it), for
 * a caller that wants a few promises: files whose size differs between base/ and spec/ are read with them, so a promise
 * that moved between files is told as it would be from the whole trees. Absent: the whole trees.
 */
export declare function rewordedPromises(draftDir: string, saved: boolean, options?: { only?: Iterable<string> }): { promises: RewordedPromise[]; problems: SpecProblem[] };
export interface ListedDraft {
  name: string;
  dir: string;
  agreed: Exclude<Agreed, { state: "none" }>;
}
export declare function listedDrafts(root: string): ListedDraft[];
/** Whether a draft's folder isn't official yet; one that changes nothing and never landed isn't. */
export declare function isOpenDraft(root: string, name: string): boolean;
export declare function agreedStamp(root: string): string;
