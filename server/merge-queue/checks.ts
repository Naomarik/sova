/**
 * What a merge run checks, and running one check in the merge copy.
 *
 * The list comes from the TARGET's definition (never the branch's): its `merge.checks` (the required set; `optional`
 * ones only when the merge thread picks them), else its `test` command, else nothing ("unset": the queue accepts no
 * approval), or `"none"` declared (lands after a clean merge, labelled "No checks declared"). The merge thread can add
 * checks (picks), never drop one. A check with nothing to do exits 0 and writes `{skipped: "<why>"}` to SOVA_OUT.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import type { CheckPick, CheckSource, ChecksDeclared, RunStep } from "../../shared/merge-queue";
import type { Argv, MergeCheckDecl, ProjectDef } from "../../shared/project-contract";
import { portsFor, render } from "../../shared/project-contract";
import { inheritedEnv } from "../project-services/env-allow";
import { SPEC_CORE } from "../spec-runner";
import { STOP_GRACE_MS, type Proc } from "./copy";
import { limitWords, type LimitedProc, runInLimit } from "./cpu-limit";
import { looksLikeTap, parseTap, readDeclaredReport, type ReportDecl, reportOfCases, rootPathOf } from "./test-reports";

/** What the project declares for its checks. */
export function checksOf(def: ProjectDef | null): ChecksDeclared {
  if (def?.merge?.checks === "none") return "none";
  if (Array.isArray(def?.merge?.checks)) return "declared";
  if (def?.test) return "test-command";
  return "unset";
}

/** One check as the run runs it: its declaration and where it came from. */
export interface PlannedCheck {
  id: string;
  label: string;
  run: Argv;
  timeoutSec: number;
  rerun: boolean;
  requires: string[];
  source: CheckSource;
  why?: string;
  /** Selectors appended to `run` (a pick that narrows a check). */
  select?: string[];
  /** The merge thread picked it: it runs with SOVA_MERGE_PICKED=1, so a check that runs only when triggered runs. */
  picked?: true;
  /** A pick added after its run started (q9): when. */
  addedAt?: string;
  /** The folder it runs in, from the repository root (MergeCheckDecl.cwd); absent: the root. */
  cwd?: string;
  /** Its own variables (MergeCheckDecl.env), rendered with the templates. */
  env?: Record<string, string>;
  /** The test report its runner writes (MergeCheckDecl.report). */
  report?: ReportDecl;
  /** How to rerun one failing test by name (MergeCheckDecl.rerunTest). */
  rerunTest?: Argv;
}

const fromDecl = (c: MergeCheckDecl, source: CheckSource, why?: string, select?: string[]): PlannedCheck => ({
  id: c.id,
  label: c.label,
  run: c.run,
  timeoutSec: c.timeout,
  rerun: c.rerun,
  requires: c.requires,
  source,
  ...(why ? { why } : {}),
  ...(select?.length ? { select } : {}),
  ...(c.cwd && c.cwd !== "." ? { cwd: c.cwd } : {}),
  ...(c.env ? { env: c.env } : {}),
  ...(c.report ? { report: c.report } : {}),
  ...(c.rerunTest ? { rerunTest: c.rerunTest } : {}),
});

/**
 * The checks a run runs, in order: the required ones (declaration order), then each folder rule's trigger
 * (rules.ts ruleTriggers, source "trigger"), then each of the merge thread's picks. A trigger or pick naming a
 * required check with no selectors marks it (source and why shown; it runs even when its own script would skip); with
 * selectors it runs again narrowed; naming an optional check runs that check; naming nothing declared is dropped (the
 * thread can't add commands, nor drop one). One that asks for exactly what the list already runs (same check, same
 * selection) adds its reason to that one instead of a second run. `"none"` and `"unset"` give an empty list.
 */
export function planChecks(def: ProjectDef | null, picks: readonly CheckPick[] = [], releaseAll: readonly MergeCheckDecl[] = [], triggers: readonly CheckPick[] = [], scan?: import("../../shared/merge-queue-settings").ScanLevel): PlannedCheck[] {
  const declared = checksOf(def);
  if (declared === "unset") return [];
  // The project's scan setting off (scan-level.ts): its own leak scans (`leakScan`) are left out, as the built-in
  // step is: absent, never a skipped row. A pick or a rule naming one adds nothing either.
  const kept = (c: MergeCheckDecl) => scan !== "off" || !c.leakScan;
  const release = releaseAll.filter(kept);
  if (declared === "none") return withRelease([], release);
  const decls: MergeCheckDecl[] =
    declared === "declared"
      ? (def!.merge!.checks as MergeCheckDecl[]).filter(kept)
      : [{ id: "test", label: "Tests", run: def!.test!.run, timeout: def!.test!.timeout, rerun: true, requires: def!.test!.requires }];
  const out = decls.filter((c) => !c.optional).map((c) => fromDecl(c, "required"));
  const of = (c: PlannedCheck, id: string) => c.id === id || c.id.startsWith(`${id}+`);
  for (const p of [...triggers.map((t) => ({ ...t, source: "trigger" as const })), ...picks.map((x) => ({ ...x, source: "picked" as const }))]) {
    const d = decls.find((c) => c.id === p.id);
    if (!d) continue;
    const source = p.source;
    const select = (p.select ?? []).filter((s) => typeof s === "string" && s && !s.startsWith("-"));
    if (!d.optional && !select.length) {
      const req = out.find((c) => c.id === d.id)!;
      if (!req.picked) Object.assign(req, { source, picked: true as const, ...(p.why ? { why: p.why } : {}) });
      else if (p.why && req.why !== p.why) req.why = joinWhy(req.why, p.why);
      continue;
    }
    const same = out.find((c) => of(c, d.id) && c.picked && JSON.stringify(c.select ?? []) === JSON.stringify(select));
    if (same) {
      if (p.why && same.why !== p.why) same.why = joinWhy(same.why, p.why);
      continue;
    }
    const id = out.some((c) => c.id === d.id) ? `${d.id}+${out.filter((c) => of(c, d.id)).length}` : d.id;
    out.push({ ...fromDecl(d, source, p.why, select), picked: true, id, label: select.length ? `${d.label} (${select.length === 1 ? select[0] : `${select.length} selected`})` : d.label });
  }
  return withRelease(out, release);
}

const joinWhy = (a: string | undefined, b: string): string => {
  const s = a ? `${a}; ${b}` : b;
  return s.length > 300 ? `${s.slice(0, 299)}…` : s;
};

/** A release entry's gating checks (the release section's, resolved), after the merge set, in order; one the list
 *  already runs in full (a required merge check the release names again) runs once. */
function withRelease(out: PlannedCheck[], release: readonly MergeCheckDecl[]): PlannedCheck[] {
  for (const c of release) {
    const have = out.find((x) => x.id === c.id && !x.select);
    if (have) continue;
    out.push({ ...fromDecl(c, "release"), why: "a release gate", picked: true });
  }
  return out;
}

/** The CheckPick list the queue shows (hooks.checks). */
export const picksOf = (list: readonly PlannedCheck[]): CheckPick[] =>
  list.map((c) => ({ id: c.id, label: c.label, source: c.source, ...(c.why ? { why: c.why } : {}), ...(c.select ? { select: c.select } : {}), ...(c.addedAt ? { addedAt: c.addedAt } : {}) }));

// ---- environment ----------------------------------------------------------------------------------

/** What a check inherits from the server: the engine's own allow-list (no secret, no chat or repository variable;
 *  the XDG homes and mise's settings, so its mise is the server's), plus where the agent dir is. */
const CHECK_EXTRA = ["PI_CODING_AGENT_DIR", "SOVA_RUNTIME", "SOVA_BUN"];

/** The facts a run gives its processes and templates. */
export interface CopyScope {
  project: string;
  /** The project's id. */
  projectId: string;
  copy: string;
  /** The slot whose ports the copy's processes may use (above every copy's and conformance's). */
  slot: number;
  /** A folder of the run's own for data and SOVA_DATA (under the state root: records, never the copy). */
  data: string;
  target: string;
  base: string;
  tip?: string;
  /** The file listing the changed paths. */
  changedFile?: string;
  /** This project's private-names file for the leak scan (SOVA_LEAK_NAMES); absent: none set up. */
  leakNames?: string;
  /** The project's "Scan for private names and secrets" setting on this computer (SOVA_LEAK_SCAN): a project's own
   *  leak check skips itself when "off" and matches no names when "secrets-only". Absent: names and secrets. */
  leakScan?: import("../../shared/merge-queue-settings").ScanLevel;
  /** The run's id, naming each step's scope under the agents' CPU limit (cpu-limit.ts). */
  run?: string;
}

export function templateVarsOf(def: ProjectDef, s: CopyScope): Record<string, string> {
  const v: Record<string, string> = {
    slot: String(s.slot),
    instance: `merge-${s.projectId}`,
    project: s.project,
    checkout: s.copy,
    main: s.project,
    branch: "",
    data: s.data,
    "merge.base": s.base,
    "merge.tip": s.tip ?? "HEAD",
    "merge.target": s.target,
  };
  for (const d of def.data) v[`data.${d.name}`] = d.kind === "dir" && d.path ? join(s.copy, d.path) : join(s.data, d.name);
  for (const [svc, ps] of Object.entries(portsFor(def, s.slot))) for (const [k, n] of Object.entries(ps)) v[`ports.${svc}.${k}`] = String(n);
  for (const h of def.host) v[`host.${h}`] ??= "";
  return v;
}

/** The share of would-be-reused test files a landing's check re-runs anyway (at least one: the runner's rule). */
export const REUSE_SAMPLE = "0.05";

/**
 * Whether a check runs fresh (SOVA_FRESH=1: reuse nothing, still record its passes): a rerun on the tip or on the
 * target alone (each exists to get new evidence), every check of a release entry (its own gates and the merge set
 * alike), and every check when the project file turns reuse off (`merge.reuse: false`). Pure.
 */
export function freshOf(def: ProjectDef | null, o: { rerun?: boolean; release?: boolean }): boolean {
  return !!o.rerun || !!o.release || def?.merge?.reuse === false;
}

/** What a check's process is told about reuse: fresh, or the re-check share. Never for a setup or install step. */
export const reuseEnvOf = (fresh: boolean): Record<string, string> => (fresh ? { SOVA_FRESH: "1" } : { SOVA_REUSE_SAMPLE: REUSE_SAMPLE });

export function envOf(def: ProjectDef, s: CopyScope, extra: { step?: string; out?: string; picked?: boolean; fresh?: boolean } = {}): Record<string, string> {
  const e: Record<string, string> = inheritedEnv(process.env, CHECK_EXTRA);
  Object.assign(e, {
    // No optional git locks: a `git status` a step runs (a test server's own, say) never takes index.lock in the
    // merge copy, so one stopped mid-run can't leave it behind. A check's declared env may set it back.
    GIT_OPTIONAL_LOCKS: "0",
    SOVA_V: "1",
    // The running Sova's own spec tools (a check's spec step runs them), whatever the agent dir links to.
    SOVA_SPEC_CORE: SPEC_CORE,
    SOVA_PROJECT: s.project,
    SOVA_INSTANCE: `merge-${s.projectId}`,
    SOVA_SLOT: String(s.slot),
    SOVA_CHECKOUT: s.copy,
    SOVA_MAIN: s.project,
    SOVA_BRANCH: "",
    SOVA_DATA: s.data,
    SOVA_VERB: "merge",
    SOVA_MERGE_BASE: s.base,
    SOVA_MERGE_TIP: s.tip ?? "HEAD",
    SOVA_MERGE_TARGET: s.target,
    ...(s.changedFile ? { SOVA_MERGE_CHANGED: s.changedFile } : {}),
    // Each project's own names: never another project's, never the server's.
    SOVA_LEAK_NAMES: s.leakNames ?? join(s.data, "no-private-names.json"),
    SOVA_LEAK_SCAN: s.leakScan ?? "names-and-secrets",
    ...(extra.step ? { SOVA_STEP: extra.step } : {}),
    ...(extra.out ? { SOVA_OUT: extra.out } : {}),
    ...(extra.picked ? { SOVA_MERGE_PICKED: "1" } : {}),
    ...(extra.fresh !== undefined ? reuseEnvOf(extra.fresh) : {}),
  });
  for (const [svc, ps] of Object.entries(portsFor(def, s.slot))) for (const [k, n] of Object.entries(ps)) e[`SOVA_PORT_${svc.toUpperCase().replace(/[^A-Z0-9]/g, "_")}_${k.toUpperCase().replace(/[^A-Z0-9]/g, "_")}`] = String(n);
  return e;
}

// ---- a check's report -----------------------------------------------------------------------------

export interface CheckReport {
  passed: number | null;
  failed: number | null;
  skipped: number | null;
  /** Nothing to do: why. */
  skippedWhy?: string;
  failures: { name?: string; file?: string; message?: string }[];
  /** Every failing test file, when the runner names them (uncapped). */
  failingFiles: string[];
  /** Every failing test's name (uncapped, unique, as testKey reads it), for a runner that names tests but no file
   *  (Kaocha). */
  failingNames: string[];
  /** Every test that ran and passed, by name in failingNames' form, when the report names passing tests (a JUnit or
   *  TAP case, SOVA_OUT's `passedTests`); the proof a rerun by name ran the tests it named. */
  passedNames?: string[];
  /** Each failing test as a rerun by name takes it (`test` the runner's bare name: a JUnit case's `name`, a TAP point's
   *  description, a SOVA_OUT failure's `name`), with its file when known; from a report that names tests. */
  failingTests?: { test: string; file?: string }[];
  /** The test files the runner says it actually ran (`ranFiles`), when it says so; absent from a runner that doesn't. */
  ranFiles?: string[];
  /** Test files that already passed on identical code and weren't run again (SOVA_OUT `reused`), when any. */
  reused?: ReusedReport;
  /** Each test the runner says ran and passed, by its exact name under the file that ran it (SOVA_OUT's
   *  `passedByFile`, a JUnit or TAP case that names its file): never rewritten, and read by nothing that judges a run. */
  passedByFile?: Record<string, string[]>;
  /** Each test the runner says failed, by its exact name under its file, every one of them (SOVA_OUT's
   *  `failedByFile`, a JUnit or TAP case that names its file): `failures` above is cut at 50 for display, this is not.
   *  Never rewritten, and read by nothing that judges a run. */
  failedByFile?: Record<string, string[]>;
  notes: string[];
}

/** SOVA_OUT's `passedByFile` or `failedByFile`, read leniently within generous bounds; undefined when absent,
 *  unreadable or empty. */
function readNamesByFile(v: unknown, maxFiles: number, maxNames: number): Record<string, string[]> | undefined {
  if (!v || typeof v !== "object" || Array.isArray(v)) return undefined;
  const out: Record<string, string[]> = {};
  for (const [file, names] of Object.entries(v as Record<string, unknown>).slice(0, maxFiles)) {
    if (!file || file.length > 500 || !Array.isArray(names)) continue;
    const kept = [...new Set(names.filter((n): n is string => typeof n === "string" && !!n && n.length <= 500))].slice(0, maxNames);
    if (kept.length) out[file] = kept;
  }
  return Object.keys(out).length ? out : undefined;
}

/** SOVA_OUT's `reused`: `files` of the `of` selected weren't run (an earlier pass on identical code stands), `rechecked`
 *  more would have been and ran anyway (the random re-check); `at`/`from` the newest source; `list` each one's source. */
export interface ReusedReport {
  files: number;
  of: number;
  rechecked: number;
  at?: string;
  from?: string;
  list: { file: string; at?: string; from?: string; run?: string }[];
}

/** SOVA_OUT's `reused`, read leniently; null when absent or unreadable. */
function readReused(v: unknown): ReusedReport | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  const n = (x: unknown) => (typeof x === "number" && Number.isInteger(x) && x >= 0 ? x : null);
  const files = n(o.files);
  const of = n(o.of);
  if (files === null || of === null || files > of) return null;
  const str = (x: unknown, max = 200) => (typeof x === "string" && x ? x.slice(0, max) : undefined);
  const list: ReusedReport["list"] = [];
  for (const x of Array.isArray(o.list) ? o.list.slice(0, 5000) : []) {
    if (!x || typeof x !== "object") continue;
    const y = x as Record<string, unknown>;
    const file = str(y.file, 500);
    if (!file) continue;
    const at = str(y.at);
    const from = str(y.from);
    const run = str(y.run);
    list.push({ file, ...(at ? { at } : {}), ...(from ? { from } : {}), ...(run ? { run } : {}) });
  }
  const at = str(o.at);
  const from = str(o.from);
  return { files, of, rechecked: Math.min(n(o.rechecked) ?? 0, of - files), ...(at ? { at } : {}), ...(from ? { from } : {}), list };
}

/**
 * A passed check's detail when it reused passes: "412 ran, 568 already passed on identical code (28 re-checked)".
 * The two split the selection: "ran" the files with no pass on identical code, "already passed" every file with one,
 * the re-checked ones (which ran again) among them. Null when nothing was reused. Pure.
 */
export function reusedWords(r: Pick<ReusedReport, "files" | "of" | "rechecked">): string | null {
  if (r.files <= 0 && r.rechecked <= 0) return null;
  const ran = Math.max(0, r.of - r.files - r.rechecked);
  const hits = r.files + r.rechecked;
  return `${ran} ran, ${hits} already passed on identical code${r.rechecked ? ` (${r.rechecked} re-checked)` : ""}`;
}

/**
 * A failing test's name as compared across runs: the runner's verdict word and the file:line it points at dropped, so
 * the same test failing on the merge and on the target reads as one even when the branch moved its lines, and two
 * assertions of one test are one failure. "FAIL in (app.access-test/account-sign-in) (access_test.clj:74)" (Kaocha)
 * → "app.access-test/account-sign-in".
 */
export function testKey(name: string): string {
  let s = name.trim().replace(/^(?:FAIL(?:ED)?|ERROR|not ok \d+)\s*(?:in\b|-)?\s*/i, "");
  // A trailing location: " (file.ext:12)", " (file.ext:12:3)", or ":12" / ":12:3" glued to the name.
  s = s.replace(/\s*\([^()]*:\d+(?::\d+)?\)\s*$/, "").replace(/:\d+(?::\d+)?$/, "").trim();
  const wrapped = /^\(([^()]+)\)$/.exec(s);
  return (wrapped ? wrapped[1]!.trim() : s) || name.trim();
}

/** SOVA_OUT as a check wrote it; null when it wrote nothing readable. Lenient: a runner writes what it can. */
export function readCheckOut(file: string): CheckReport | null {
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const n = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : null);
  const str = (v: unknown, max: number) => (typeof v === "string" && v ? v.slice(0, max) : undefined);
  const failures: CheckReport["failures"] = [];
  for (const f of Array.isArray(o.failures) ? o.failures.slice(0, 50) : []) {
    if (!f || typeof f !== "object") continue;
    const x = f as Record<string, unknown>;
    const one = { ...(str(x.name, 500) ? { name: str(x.name, 500)! } : {}), ...(str(x.file, 500) ? { file: str(x.file, 500)! } : {}), ...(str(x.message, 2000) ? { message: str(x.message, 2000)! } : {}) };
    if (Object.keys(one).length) failures.push(one);
  }
  const listed = Array.isArray(o.failingFiles) ? o.failingFiles.filter((f): f is string => typeof f === "string" && !!f) : [];
  const failingFiles = [...new Set(listed.length ? listed : failures.flatMap((f) => (f.file ? [f.file] : [])))];
  const failingNames = [...new Set((Array.isArray(o.failures) ? o.failures : []).flatMap((f) => (f && typeof f === "object" && typeof (f as Record<string, unknown>).name === "string" && (f as Record<string, unknown>).name ? [testKey(String((f as Record<string, unknown>).name).slice(0, 500))] : [])).filter(Boolean))];
  const skippedWhy = typeof o.skipped === "string" && o.skipped ? o.skipped.slice(0, 300) : undefined;
  const ranFiles = Array.isArray(o.ranFiles) ? [...new Set(o.ranFiles.filter((f): f is string => typeof f === "string" && !!f))] : undefined;
  const passedNames = Array.isArray(o.passedTests) ? [...new Set(o.passedTests.filter((f): f is string => typeof f === "string" && !!f).map((f) => testKey(f.slice(0, 500))))] : undefined;
  const reused = readReused(o.reused);
  const passedByFile = readNamesByFile(o.passedByFile, 20_000, 5000);
  // Wide bounds on purpose: a bound that could drop a failure would hide it behind an earlier pass.
  const failedByFile = readNamesByFile(o.failedByFile, 5000, 20_000);
  return {
    passed: n(o.passed),
    failed: n(o.failed),
    // A string `skipped` is the why; the skipped-test count then rides in `skippedTests` (never lost).
    skipped: typeof o.skipped === "number" ? n(o.skipped) : n(o.skippedTests),
    ...(skippedWhy ? { skippedWhy } : {}),
    failures,
    failingFiles,
    failingNames,
    ...(failures.some((f) => f.name) ? { failingTests: failures.flatMap((f) => (f.name ? [{ test: f.name, ...(f.file ? { file: f.file } : {}) }] : [])) } : {}),
    ...(ranFiles ? { ranFiles } : {}),
    ...(passedNames ? { passedNames } : {}),
    ...(reused ? { reused } : {}),
    ...(passedByFile ? { passedByFile } : {}),
    ...(failedByFile ? { failedByFile } : {}),
    notes: Array.isArray(o.notes) ? o.notes.filter((x): x is string => typeof x === "string").map((x) => x.slice(0, 300)).slice(0, 10) : [],
  };
}

/** A test file a runner's own output names as failing, when it wrote no SOVA_OUT (node:test, run-tests' FAIL lines). */
export function failingFilesIn(output: string): string[] {
  const files = new Set<string>();
  const re = /(?:test at |✖ |not ok \d+ - |^\s*FAIL )(?:file:\/\/)?(\S+?\.test\.[cm]?[jt]sx?)\b/gm;
  for (const m of output.matchAll(re)) if (!m[1]!.startsWith("/")) files.add(m[1]!.replace(/^\.\//, ""));
  return [...files];
}

// ---- running one ----------------------------------------------------------------------------------

export interface CheckRun {
  /** Its `limit`: how it ran under the agents' CPU limit (cpu-limit.ts); absent with the limit off. */
  proc: LimitedProc;
  report: CheckReport | null;
  /** The files it names as failing (SOVA_OUT, else its output). */
  failingFiles: string[];
}

/**
 * The command that reruns `check` on named test files. A check that is the project's own test command (`test.run`,
 * found whole inside the check's command, after any wrapper such as `nice`) with selection flags after it is rerun as
 * that command alone with the files: the flags select files (Sova's `--integration --landing --base …` drops a group
 * file the change doesn't trigger, named or not), and a rerun asks for exactly the files that failed. Any other check
 * gets the files appended to its own command and selectors.
 */
export function rerunArgvOf(def: ProjectDef, check: Pick<PlannedCheck, "run" | "select">, rendered: readonly string[]): string[] {
  const test = def.test?.run ?? [];
  if (test.length && test.length < check.run.length) {
    for (let i = 0; i + test.length <= check.run.length; i++) {
      if (test.every((a, j) => check.run[i + j] === a)) return i + test.length < check.run.length ? rendered.slice(0, i + test.length) : [...rendered, ...(check.select ?? [])];
    }
  }
  return [...rendered, ...(check.select ?? [])];
}

/**
 * A test check: one whose command is the project's own test command (`test.run`, found whole inside the check's
 * command, after any wrapper such as `nice`, with any selection flags after it: the same reading rerunArgvOf makes).
 * Only such a check is ever "broken on the target" (it ran no test at all, everywhere): a build or typecheck that
 * fails on both sides keeps its own rules. A project with no `test.run` has no test check. Pure.
 */
export function isTestCheck(def: Pick<ProjectDef, "test"> | null, check: Pick<PlannedCheck, "run">): boolean {
  const test = def?.test?.run ?? [];
  if (!test.length || test.length > check.run.length) return false;
  for (let i = 0; i + test.length <= check.run.length; i++) if (test.every((a, j) => check.run[i + j] === a)) return true;
  return false;
}

/** A failed run that shows it ran no test: its report counts none and names no failing file or test. No report shows
 *  nothing (a crash midway, or a runner that writes none: real failures may be in there). */
export function ranNoTest(r: Pick<CheckRun, "failingFiles" | "report">): boolean {
  if (!r.report || r.failingFiles.length || r.report.failingNames.length || r.report.ranFiles?.length) return false;
  return (r.report.passed ?? 0) + (r.report.failed ?? 0) === 0;
}

/** The first line a run printed that isn't the runner's own framing (the log's `$ …` and `[…]` lines): its error. */
export function firstOutputLine(out: string): string | undefined {
  for (const raw of out.split("\n")) {
    const line = raw.trim();
    if (line && !line.startsWith("$ ") && !/^\[.*\]$/.test(line)) return line.slice(0, 200);
  }
  return undefined;
}

/** Run `check` (with `files` appended, for a rerun) in the copy, its output appended to `logFile`. */
export async function runCheck(o: {
  def: ProjectDef;
  scope: CopyScope;
  check: PlannedCheck;
  stepId: string;
  logFile: string;
  /** Test files to rerun (repository paths, as a report names them): given to the check from its own folder. */
  files?: string[];
  /** Failing tests to rerun by name (CheckReport.failingTests' `test`): the check's `rerunTest` appended once per
   *  name, `${test}` that name. Ignored for a check that declares no rerunTest. */
  tests?: string[];
  /** SOVA_FRESH=1 (freshOf); else SOVA_REUSE_SAMPLE. */
  fresh: boolean;
  signal?: AbortSignal;
}): Promise<CheckRun> {
  const vars = templateVarsOf(o.def, o.scope);
  const rendered = o.check.run.map((a) => render(a, vars));
  const cwdRel = o.check.cwd && o.check.cwd !== "." ? o.check.cwd : ".";
  const cwd = cwdRel === "." ? o.scope.copy : join(o.scope.copy, cwdRel);
  const local = (f: string) => (cwdRel === "." ? f : f.startsWith(`${cwdRel}/`) ? f.slice(cwdRel.length + 1) : relative(cwdRel, f));
  const files = (o.files ?? []).map(local);
  const byName = o.check.rerunTest && o.tests?.length ? o.tests.flatMap((t) => o.check.rerunTest!.map((a) => render(a, { ...vars, test: t }))) : [];
  const argv = files.length || byName.length ? [...rerunArgvOf(o.def, o.check, rendered), ...byName, ...files] : [...rendered, ...(o.check.select ?? [])];
  const out = `${o.logFile}.out.json`;
  rmSync(out, { force: true });
  mkdirSync(dirname(o.logFile), { recursive: true });
  const log = (s: string) => writeFileSync(o.logFile, s, { flag: "a" });
  log(`${cwdRel === "." ? "" : `[in ${cwdRel}/]\n`}$ ${argv.join(" ")}\n`);
  log(o.fresh ? "[fresh: every test file runs (SOVA_FRESH=1)]\n" : `[passes from identical code may stand; ${Number(REUSE_SAMPLE) * 100}% of them re-checked (SOVA_REUSE_SAMPLE=${REUSE_SAMPLE})]\n`);
  const env = envOf(o.def, o.scope, { step: o.stepId, out, picked: !!o.check.picked, fresh: o.fresh });
  for (const [k, v] of Object.entries(o.check.env ?? {})) env[k] = render(v, vars);
  const started = Date.now();
  const proc: LimitedProc = existsSync(cwd)
    ? await runInLimit(argv, { cwd, env, timeoutMs: o.check.timeoutSec * 1000, graceMs: STOP_GRACE_MS, ...(o.signal ? { signal: o.signal } : {}), log, label: o.scope.run ?? "check" })
    : missingFolder(cwdRel, log);
  log(`\n[exit ${proc.code}${proc.timedOut ? `, timed out after ${o.check.timeoutSec} s` : ""}${proc.aborted ? ", aborted" : ""}, ${Math.round(proc.ms / 1000)} s]\n`);
  if (proc.limit?.placed) log(`[ran under the agents' CPU limit (${proc.limit.cores} cores)${proc.limit.window ? `: ${limitWords(proc.limit.window)}` : ""}]\n`);
  const report = reportOf({ out, check: o.check, copy: o.scope.copy, cwd: cwdRel, since: started, output: proc.out });
  if (report && report.notes[0]?.startsWith("read from the ")) log(`[${report.notes[0]}: ${report.passed ?? 0} passed, ${report.failed ?? 0} failed${report.failingFiles.length ? `, failing files ${report.failingFiles.slice(0, 5).join(", ")}` : ""}]\n`);
  const failingFiles = report?.failingFiles.length ? report.failingFiles : proc.code !== 0 ? failingFilesIn(proc.out).map((f) => (cwdRel === "." ? f : rootPathOf(f, cwdRel, o.scope.copy) ?? f)) : [];
  return { proc, report, failingFiles };
}

/** A check whose folder the merged tree hasn't: it fails (exit 127) saying so, nothing run. */
function missingFolder(cwd: string, log: (s: string) => void): Proc {
  const why = `the check's folder ${cwd}/ isn't in the merged tree\n`;
  log(why);
  return { code: 127, timedOut: false, aborted: false, ms: 0, out: why };
}

/**
 * A check's report: its SOVA_OUT when it wrote one (its files read from its folder), else the test report it declares
 * (JUnit XML or TAP, test-reports.ts), else a TAP stream on its output that says so (`TAP version`); null when none.
 */
export function reportOf(o: { out: string; check: Pick<PlannedCheck, "report">; copy: string; cwd: string; since: number; output: string }): CheckReport | null {
  const own = readCheckOut(o.out);
  if (own) return o.cwd === "." ? own : rootedReport(own, o.cwd, o.copy);
  if (o.check.report) {
    const r = readDeclaredReport(o.check.report, { copy: o.copy, cwd: o.cwd, since: o.since, output: o.output });
    if (r) return r;
  }
  if (/^TAP version \d+\s*$/m.test(o.output) && looksLikeTap(o.output)) {
    const cases = parseTap(o.output);
    if (cases.length) return reportOfCases(cases, { cwd: o.cwd, copy: o.copy, format: "tap" });
  }
  return null;
}

/** A SOVA_OUT written from a check's own folder, every file in it made a repository path. */
function rootedReport(r: CheckReport, cwd: string, copy: string): CheckReport {
  const p = (f: string) => rootPathOf(f, cwd, copy) ?? f;
  return {
    ...r,
    failures: r.failures.map((f) => (f.file ? { ...f, file: p(f.file) } : f)),
    failingFiles: r.failingFiles.map(p),
    ...(r.failingTests ? { failingTests: r.failingTests.map((t) => (t.file ? { ...t, file: p(t.file) } : t)) } : {}),
    ...(r.ranFiles ? { ranFiles: r.ranFiles.map(p) } : {}),
    ...(r.reused ? { reused: { ...r.reused, list: r.reused.list.map((x) => ({ ...x, file: p(x.file) })) } } : {}),
    ...(r.passedByFile ? { passedByFile: Object.fromEntries(Object.entries(r.passedByFile).map(([f, names]) => [p(f), names])) } : {}),
    ...(r.failedByFile ? { failedByFile: Object.fromEntries(Object.entries(r.failedByFile).map(([f, names]) => [p(f), names])) } : {}),
  };
}

/** The step's counts as the run shows them. */
export const countsOf = (r: CheckReport | null): RunStep["counts"] => (r ? { passed: r.passed, failed: r.failed, skipped: r.skipped } : null);
