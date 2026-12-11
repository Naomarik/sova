// Types for checks.mjs, the kept check a landing writes beside a record (§tools.spec/kept-check), for hosts that
// import the rule from TypeScript.
/** One code file as a check kept it: its state at the checked commit, its bytes' sha256 and its object id. */
export interface CheckedFile {
  path: string;
  state: "present" | "absent" | "refused";
  sha256?: string;
  oid?: string;
}
/** A promise's kept check: who checked it, when, at which commit, the two fingerprints it binds, each file's state and
    the note's own text. */
export interface KeptCheck {
  by: string;
  at: string;
  commit: string;
  recordSha: string;
  wordsSha256: string;
  files: CheckedFile[];
  note?: string;
}
/** What a promise's label spot reads: checked with its day and who, else unchecked. */
export type CheckMark = { check: "unchecked" } | { check: "checked"; at: string; by: string };
export function checkFileOf(id: string, dirKinds?: string[]): string;
export function bindingOf(rec: unknown, words: string): { recordSha: string; wordsSha256: string };
export function readChecks(root: string, specRel?: string): Map<string, KeptCheck>;
export function checkMarkOf(checks: Map<string, KeptCheck> | undefined, id: string, rec: unknown, words: string | undefined): CheckMark;
export function checkText(mark: CheckMark): string;
export function groupChecks(entries: readonly { id: string; dirKinds?: string[]; check: KeptCheck }[]): Map<string, Record<string, KeptCheck>>;
export function mergeCheckFile(existingText: string | undefined, updates: Record<string, KeptCheck>, removed?: readonly string[]): string;
export function readCheckFile(root: string, rel: string): Buffer | null;
export function writeCheckFile(root: string, rel: string, text: string): void;
