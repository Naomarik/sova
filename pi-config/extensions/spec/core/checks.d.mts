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
/** One observation a trusted runner handed in: the test's identity to the project's runner, what it saw, the whole
    commit id it ran at and the UTC day (YYYY-MM-DD) it ran. Kept for good: one result per test, revision and day, a
    failure there beating a pass. */
export interface TestResult {
  test: string;
  state: "passing" | "failed";
  revision: string;
  day: string;
}
/** What a check file keeps for one promise beside its check: the tests it names and every observation of them a
    landing has shared, in one order (test, day, revision). `results` may hold observations of a test the promise no longer names. */
export interface NamedTests {
  named: string[];
  results: TestResult[];
}
/** One named test at the revision read. `revision` and `day` are the observation's; on `stale`, `observed` is what that
    other revision recorded and is never the state to show. `local` (only when local observations are passed in): the
    shared results read passing here but a local observation at this revision failed; never passing, never shared. */
export interface TestReading {
  test: string;
  state: "passing" | "failed" | "local" | "stale" | "missing";
  revision?: string;
  day?: string;
  observed?: "passing" | "failed";
}
/** What a promise's named tests say at the revision read; `none` is "no tests linked"; `local` is "a local failure
    stands against the shared passes": not all passing, and not a shared failure. */
export type PromiseTestState = "passing" | "failed" | "local" | "stale" | "missing" | "partial" | "none";
export interface PromiseTests {
  state: PromiseTestState;
  tests: TestReading[];
}
/** A runner's results as they are recorded: a list of observations (with `id`, for that promise only), or one run. */
export type TestRunResult = { test: string; state: "passing" | "failed"; id?: string; revision?: string; day?: string };
export type TestRun = readonly TestRunResult[] | { revision?: string; day?: string; results: readonly TestRunResult[] };
/** Why checks and named tests were not read: the spec or its checks folder is reached through a symbolic link or is not
    a folder (nothing was read), or one entry inside the checks folder is a link, can't be read or is not a JSON object
    (the rest was; its promises read unchecked).
    `path` is relative to the root: never an absolute path, never where a link points. */
export interface CheckDataProblem {
  code: "spec-not-a-directory" | "checks-not-a-directory" | "checks-link-not-read" | "checks-unreadable" | "checks-not-json";
  path: string;
  message: string;
}
/** An observation the trusted runner kept locally that no landing has shared yet: shown as local at the revision it
    ran, never as a shared result and never as the promise's current state. */
export interface LocalResult {
  test: string;
  state: "local";
  observed: "passing" | "failed";
  revision: string;
  day: string;
}
/** Why a local store of observations was not read or written; no path and none of the file's contents. */
export interface LocalStoreProblem {
  code: "observations-unreadable" | "observations-not-json";
  message: string;
}
export declare const OBSERVATIONS_FORMAT: "spec-observations-1";
export declare const CHECKS_DIR: "checks";
export declare const TESTS_KEY: "tests";
export declare const TEST_STATES: readonly PromiseTestState[];
export function checkFileOf(id: string, dirKinds?: string[]): string;
export function bindingOf(rec: unknown, words: string): { recordSha: string; recordShas: string[]; wordsSha256: string };
export function readCheckData(root: string, specRel?: string): { checks: Map<string, KeptCheck>; tests: Map<string, NamedTests>; problems: CheckDataProblem[] };
export function readChecks(root: string, specRel?: string): Map<string, KeptCheck>;
export function readNamedTests(root: string, specRel?: string): Map<string, NamedTests>;
export function withRecordTests(tests: ReadonlyMap<string, NamedTests>, records: ReadonlyMap<string, unknown> | Record<string, unknown>): Map<string, NamedTests>;
export function testNameOf(x: unknown): string | null;
export function revisionOf(x: unknown): string | null;
export function dayOf(x: unknown): string | null;
export function namedTestsOf(tests: Map<string, NamedTests> | undefined, id: string): NamedTests;
export function namedTestList(tests: Map<string, NamedTests> | undefined): string[];
export function resultsBetween(entry: Partial<NamedTests> | null | undefined, period?: { from?: string; before?: string }): TestResult[];
export function testStateAt(entry: Partial<NamedTests> | null | undefined, revision: string | null | undefined, local?: readonly TestResult[] | null): PromiseTests;
export function testsText(reading: PromiseTests | null | undefined): string;
export function observationsOf(list: unknown): TestResult[];
export function localResultsOf(entry: Partial<NamedTests> | null | undefined, local: readonly TestResult[] | null | undefined): LocalResult[];
export function readLocalObservations(file: string): { observations: TestResult[]; problem?: LocalStoreProblem };
export function keepLocalObservations(file: string, rows: readonly unknown[], options?: { max?: number; shared?: readonly TestResult[] }): { kept: number; added: number; ignored: number; dropped: number; problem?: LocalStoreProblem };
export declare const LOCAL_OBSERVATIONS_MAX: number;
export function observationsAt(observations: readonly TestResult[], revision: string | null | undefined): TestResult[];
export function shortRevision(revision: string): string;
export function resultProblems(run: unknown): { index: number; test: string | null; reason: string }[];
export function groupByCheckFile<T>(byId: Map<string, T> | Record<string, T>, dirKinds?: string[]): Map<string, Record<string, T>>;
export function nameTestsInCheckFile(existingText: string | undefined, namesById: Record<string, readonly string[]>): string;
export function recordResultsInCheckFile(existingText: string | undefined, run: TestRun): {
  text: string;
  recorded: { id: string; test: string; state: "passing" | "failed" }[];
  refused: { id: string | null; test: string | null; reason: string }[];
  matched: string[];
};
export function checkMarkOf(checks: Map<string, KeptCheck> | undefined, id: string, rec: unknown, words: string | undefined): CheckMark;
export function checkText(mark: CheckMark): string;
export function groupChecks(entries: readonly { id: string; dirKinds?: string[]; check: KeptCheck }[]): Map<string, Record<string, KeptCheck>>;
export function mergeCheckFile(existingText: string | undefined, updates: Record<string, KeptCheck>, removed?: readonly string[]): string;
export function readCheckFile(root: string, rel: string): Buffer | null;
export function writeCheckFile(root: string, rel: string, text: string): void;
