// What a test run observed for the tests a project's promises name, kept at once on this machine: the trusted
// runner's local store of named-test results.
//
// The trusted runners are the merge queue's check runs and the project's own test run. Each hands in the report its
// runner wrote; this module turns that report into observations — one named test, the full revision the tree was at,
// the UTC day, passing or failed — and keeps them in one file per project under the server's state, never in the
// project and never committed. The Spec tab shows them as local; the next ordinary landing that carries the revision
// shares that revision's rows into the spec's check files (run.ts), and nothing else ever writes a result there.
//
// Nothing is guessed. A pass needs the runner to have named the passed test under its file; an exit code alone, a file
// the run reused from an earlier pass, a tree with a tracked file modified, or a tree whose revision moved while the
// tests ran yields nothing. A name is compared as the runner wrote it: never trimmed, rewritten or matched nearly.
// No command from a spec, a record or a note is run here: a result exists only because a runner already ran.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { keepLocalObservations, namedTestList, observationsAt, readCheckData, readLocalObservations, withRecordTests, type LocalStoreProblem, type TestResult } from "../pi-config/extensions/spec/core/checks.mjs";
import { readSpecGit } from "../pi-config/extensions/spec/core/layout.mjs";
import { stateRoot } from "./state-root";
import { execGit, type GitRunner } from "./worktrees";
import { countUncommitted } from "../pi-config/extensions/spec/core/porcelain.mjs";

/** A test inside its file, as a promise names it: the file as a repository path, this separator, the runner's exact
 *  name. Fixed and documented; an identity is only ever built with it and compared whole, never split back. */
export const TEST_IN_FILE = " > ";
export const testInFile = (file: string, name: string): string => `${file}${TEST_IN_FILE}${name}`;

/** What a run's report says, as far as an observation needs it (a merge check's report, or a test verb's SOVA_OUT). */
export interface RunFacts {
  /** The files the runner says it ran, when it says so. */
  ranFiles?: readonly string[];
  failingFiles: readonly string[];
  failures: readonly { name?: string; file?: string }[];
  /** Each passed test's exact name under the file that ran it. */
  passedByFile?: Readonly<Record<string, readonly string[]>>;
  /** Each failed test's exact name under its file, every one; absent from a report that keeps only `failures`. */
  failedByFile?: Readonly<Record<string, readonly string[]>>;
  /** Files whose earlier pass stood and that did not run. */
  reused?: { list: readonly { file: string }[] };
}

/** The store of one project: `<state>/spec-observations/<project id>.json`. The id is only ever a file name: one that
 *  is not a plain name (a project the queue knows by its folder, whose id is that path) is named by its digest, so no
 *  id can point the store anywhere else. Null only for no id at all. */
export function observationStoreOf(projectId: string): string | null {
  if (typeof projectId !== "string" || !projectId) return null;
  const name = /^[A-Za-z0-9][A-Za-z0-9._-]{0,120}$/.test(projectId) ? projectId : `by-${createHash("sha256").update(projectId).digest("hex").slice(0, 40)}`;
  return join(stateRoot(), "spec-observations", `${name}.json`);
}

/** The UTC day of an instant, as an observation keeps it. */
export const utcDayOf = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

/**
 * The observations one run yields for the tests `named`, at `revision` on `day`. Pure.
 * - `<file> > <name>` failed: the report names that test as failed under that file: in `failedByFile`, which names
 *   every failure, when the report has it; else in `failures`, which a report may have cut short.
 * - `<file> > <name>` passing: the report names that test as passed under that file, and that file ran clean: the
 *   report says it ran it, lists it neither as failing nor as reused, and no failure names it. A passed name under a
 *   file that did not run, was reused, or failed is no observation.
 * - `<file>` failed: the report lists the file as failing.
 * - `<file>` passing: that same clean file, with at least one passed test named in it, in a run that exited 0.
 *   Otherwise nothing: an exit code is no pass, and neither is a count.
 * A test nobody names yields nothing, and a name that differs by a character is another test.
 * A report without `failedByFile` (an older runner) names at most the failures it kept: a failing test it left out
 * yields no result of its own (never a pass: its file is failing, and a failing file's passes are no observation).
 */
export function observationsFromReport(report: RunFacts | null, o: { exit: number | null; revision: string; day: string; named: readonly string[] }): TestResult[] {
  if (!report || !o.named.length) return [];
  const wanted = new Set(o.named);
  const out = new Map<string, "passing" | "failed">();
  const fail = (test: string) => { if (wanted.has(test)) out.set(test, "failed"); };
  const pass = (test: string) => { if (wanted.has(test) && !out.has(test)) out.set(test, "passing"); };
  const failingFiles = new Set(report.failingFiles);
  const reused = new Set((report.reused?.list ?? []).map((x) => x.file));
  const failedIn = new Set<string>();
  for (const f of report.failures) {
    if (!f.file) continue;
    failedIn.add(f.file);
    if (f.name && !report.failedByFile) fail(testInFile(f.file, f.name));
  }
  for (const [file, names] of Object.entries(report.failedByFile ?? {})) {
    if (!names.length) continue;
    failedIn.add(file);
    for (const name of names) fail(testInFile(file, name));
  }
  for (const file of failingFiles) fail(file);
  for (const file of report.ranFiles ?? []) {
    if (failingFiles.has(file) || failedIn.has(file) || reused.has(file)) continue;
    const names = report.passedByFile?.[file] ?? [];
    for (const name of names) pass(testInFile(file, name));
    if (names.length && o.exit === 0) pass(file);
  }
  return [...out].map(([test, state]) => ({ test, state, revision: o.revision, day: o.day }));
}

/** A test verb's SOVA_OUT as RunFacts, read leniently; null when the runner wrote nothing readable. */
export function readRunFacts(file: string): RunFacts | null {
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && !!x && x.length <= 500) : []);
  const failures: { name?: string; file?: string }[] = [];
  for (const f of Array.isArray(o.failures) ? o.failures : []) {
    if (!f || typeof f !== "object") continue;
    const x = f as Record<string, unknown>;
    const name = typeof x.name === "string" && x.name && x.name.length <= 500 ? x.name : undefined;
    const at = typeof x.file === "string" && x.file && x.file.length <= 500 ? x.file : undefined;
    if (name || at) failures.push({ ...(name ? { name } : {}), ...(at ? { file: at } : {}) });
  }
  const namesByFile = (v: unknown, maxFiles: number, maxNames: number): Record<string, string[]> => {
    const out: Record<string, string[]> = {};
    if (!v || typeof v !== "object" || Array.isArray(v)) return out;
    for (const [f, names] of Object.entries(v as Record<string, unknown>).slice(0, maxFiles)) {
      const kept = strings(names).slice(0, maxNames);
      if (f && f.length <= 500 && kept.length) out[f] = kept;
    }
    return out;
  };
  const passedByFile = namesByFile(o.passedByFile, 20_000, 5000);
  // Wide bounds on purpose: a bound that could drop a failure would hide it behind an earlier pass.
  const failedByFile = namesByFile(o.failedByFile, 5000, 20_000);
  const listed = strings(o.failingFiles);
  const reusedList = o.reused && typeof o.reused === "object" && Array.isArray((o.reused as { list?: unknown }).list) ? ((o.reused as { list: unknown[] }).list.flatMap((x) => (x && typeof x === "object" && typeof (x as { file?: unknown }).file === "string" ? [{ file: (x as { file: string }).file }] : []))) : null;
  return {
    ...(Array.isArray(o.ranFiles) ? { ranFiles: strings(o.ranFiles) } : {}),
    failingFiles: listed.length ? listed : [...new Set(failures.flatMap((f) => (f.file ? [f.file] : [])))],
    failures,
    ...(Object.keys(passedByFile).length ? { passedByFile } : {}),
    ...(Object.keys(failedByFile).length ? { failedByFile } : {}),
    ...(reusedList ? { reused: { list: reusedList } } : {}),
  };
}

/** The full revision a checkout is at when no tracked file is modified, staged or unmerged; else null (a run in a
 *  rewritten tree is at no revision). Untracked files don't count: they are in no revision either way. */
export async function cleanRevisionOf(checkout: string, git: GitRunner = execGit): Promise<string | null> {
  try {
    const head = await git(["rev-parse", "--verify", "HEAD^{commit}"], { cwd: checkout });
    const sha = head.code === 0 ? head.stdout.trim() : "";
    if (!/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(sha)) return null;
    const status = await git(["status", "--porcelain", "--untracked-files=no"], { cwd: checkout });
    return status.code === 0 && countUncommitted(status.stdout, { cwd: checkout }) === 0 ? sha : null;
  } catch {
    return null;
  }
}

/** The records a checkout's spec holds at `revision`, read from that commit and never from the folder, so a file no
 *  revision holds names nothing and no link is read through. None when the spec isn't there or isn't readable whole. */
async function recordsAt(checkout: string, revision: string, git: GitRunner = execGit): Promise<Record<string, unknown>> {
  const at = await git(["rev-parse", "--show-prefix"], { cwd: checkout });
  if (at.code !== 0) return {};
  const spec = readSpecGit(checkout, revision, { prefix: at.stdout.trim().replace(/\/$/, "") });
  return spec.state === "present" && !spec.problems.length ? spec.records : {};
}

/**
 * Run `fn` (a test run in `checkout`) and keep what it observed, at once. The revision is read before the run and
 * again after it: a tree with a tracked file modified at either end, or whose revision moved meanwhile, is at no
 * revision and keeps nothing. Only tests the checkout names are kept: the names its promises' records give at that
 * revision and the names its check data keeps, as one list. Never throws for the store's sake: a run's result is the
 * caller's whatever happens here.
 */
export async function observed<T>(
  o: { projectId: string | null | undefined; checkout: string; eligible?: boolean; factsOf: (result: T) => { report: RunFacts | null; exit: number | null }; now?: () => number; git?: GitRunner; store?: string },
  fn: () => Promise<T>,
): Promise<T> {
  const file = o.store ?? (o.projectId ? observationStoreOf(o.projectId) : null);
  const before = file && o.eligible !== false ? await cleanRevisionOf(o.checkout, o.git) : null;
  const result = await fn();
  if (!file || !before) return result;
  try {
    const { report, exit } = o.factsOf(result);
    if (!report) return result;
    if ((await cleanRevisionOf(o.checkout, o.git)) !== before) return result;
    const data = readCheckData(o.checkout);
    const named = namedTestList(withRecordTests(data.tests, await recordsAt(o.checkout, before, o.git)));
    if (!named.length) return result;
    const rows = observationsFromReport(report, { exit, revision: before, day: utcDayOf((o.now ?? Date.now)()), named });
    if (rows.length) keepLocalObservations(file, rows, { shared: [...data.tests.values()].flatMap((e) => e.results) });
  } catch {
    /* an observation that could not be kept is not kept; the run stands */
  }
  return result;
}

/** A project's local observations, for a reader that shows them as local. */
export function localObservationsOf(projectId: string): { observations: TestResult[]; problem?: LocalStoreProblem } {
  const file = observationStoreOf(projectId);
  return file ? readLocalObservations(file) : { observations: [] };
}

/** The rows a landing that builds on `revision` may share: what ran at exactly that revision, nothing else. */
export function observationsToShare(projectId: string, revision: string, store?: string): TestResult[] {
  const file = store ?? observationStoreOf(projectId);
  if (!file) return [];
  const { observations, problem } = readLocalObservations(file);
  return problem ? [] : observationsAt(observations, revision);
}
