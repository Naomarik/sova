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
export declare function parseAgreed(text: string): { chat: string | null; lines: AgreedLine[]; sections: AgreedSection[] };
export type Agreed =
  | { state: "none" }
  | { state: "unreadable"; why: string }
  | { state: "ok"; text: string; hash: string; chat: string | null; lines: AgreedLine[]; sections: AgreedSection[] };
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
export interface ListedDraft {
  name: string;
  dir: string;
  agreed: Exclude<Agreed, { state: "none" }>;
}
export declare function listedDrafts(root: string): ListedDraft[];
export declare function checkRequiredDrafts(root: string): string[];
export declare function agreedStamp(root: string): string;
