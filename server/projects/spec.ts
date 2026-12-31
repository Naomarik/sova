import { spawn, type ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { CHECKS_DIR, checkFileOf, checkMarkOf, localResultsOf, namedTestsOf, readCheckData, testStateAt, withRecordTests, type CheckDataProblem, type KeptCheck, type TestResult } from "../../pi-config/extensions/spec/core/checks.mjs";
import { decisionsOf } from "../../pi-config/extensions/spec/core/fields.mjs";
import { DEFAULT_SPEC, ROOT_FILE, claimsRootOf, dirKindsOf, openIdsOf, readSpecFs, readSpecGit, type SpecRecord } from "../../pi-config/extensions/spec/core/layout.mjs";
import { declarationSpans } from "../../pi-config/extensions/spec/core/sova-spec.mjs";
import type { SpecActivityAnswer, SpecActivityPromise, SpecLocalDecisions, SpecRecordedDecision } from "../../shared/spec-activity";
import type { SpecCount, SpecDecision, SpecDetailAnswer, SpecInterval, SpecPromise, SpecTest, SpecUnlinkedDecision, SpecUnlinkedReason, SpecView } from "../../shared/spec-view";
import { OrgError } from "../org-error";
import { readSpecActivity } from "../spec-activity";
import { localObservationsOf } from "../spec-observations";
import { execGit, type GitRunner } from "../worktrees";
import { activityMetrics } from "./spec-metrics";
import { mappedSince } from "./spec-updates";

const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);
// Keep a calendar day at day precision. Offset timestamps are compared and returned in UTC.
const utc = (s: string) => s.length === 10 ? s : new Date(s).toISOString();
const recordedTime = (s: unknown) => typeof s === "string" && Number.isFinite(Date.parse(s)) ? utc(s) : undefined;
const validDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(Date.parse(s)) && day(Date.parse(s)) === s;

export function specInterval(since?: string, until?: string, now = Date.now()): SpecInterval {
  if (since === undefined && until === undefined) {
    since = day(now - 29 * 86_400_000);
    until = day(now + 86_400_000);
  }
  if (!since || !until || !validDay(since) || !validDay(until) || since >= until) {
    throw new OrgError("Choose 2 UTC dates in YYYY-MM-DD format. The end must be after the start.");
  }
  return { since, until, bounds: "[)" };
}

const inPeriod = ({ since, until }: SpecInterval, date: string) => since <= date && date < until;
const unreadable = () => new OrgError("Couldn't read this project's spec. Check its files and try again.", 409);

// The layout reader skips links within the claims tree. Refuse links in the paths leading to
// the readers' roots too: a project's spec or checks must never point into another project.
function refuseLinks(root: string, relative: string) {
  let path = root;
  for (const name of relative.split("/")) {
    path = join(path, name);
    if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink()) {
      throw new OrgError("This project's spec and checks must be inside the project, not links.", 409);
    }
  }
}

function fromFolder(root: string) {
  const file = `${DEFAULT_SPEC}/${ROOT_FILE}`;
  return readSpecFs(root, DEFAULT_SPEC, {
    withProse: true,
    read: (rel) => {
      const text = readFileSync(join(root, rel), "utf8");
      if (rel === file) {
        const claims = claimsRootOf(JSON.parse(text));
        if (!claims) throw unreadable();
        refuseLinks(root, `${DEFAULT_SPEC}/${claims}`);
      }
      return text;
    },
  });
}

interface Source {
  revision: string | null;
  records: Record<string, SpecRecord> | null;
  declarations: Map<string, { file: string; text: string; title: string }>;
  checks: ReturnType<typeof readCheckData>["checks"];
  checkRead: SpecView["checks"];
  /** Each promise's tests: the names its record and its check data give, as one list; results only from check data. */
  named: ReturnType<typeof readCheckData>["tests"];
  /** Whether the promise's own check file wasn't read: its results are then unknown, never absent. */
  unread(id: string): boolean;
  /** The Git tree at the revision read and the exact blob digests movement compares against; absent without Git. */
  tree?: MovementTree;
}

interface TreeEntry {
  /** Git object type at the revision read: `blob` for a file (or link), `tree` for a folder. */
  type: string;
  oid: string;
}

interface MovementTree {
  /** Project-relative paths at the revision read: never the working tree. */
  entries: Map<string, TreeEntry>;
  /** Blob oid → SHA-256 of its exact bytes at that revision; null when the bytes couldn't be read. */
  digests: Map<string, string | null>;
}

const READ_TIMEOUT_MS = 15_000;
/** Oids per `cat-file --batch` process. */
const BLOB_CHUNK = 256;
/** Successful blob digests by repository root and object id; content-addressed, so immutable; bounded so memory stays small.
    Scoped to the repository so a missing or unreadable object in another copy is never answered from here. Git
    reads run with GIT_NO_REPLACE_OBJECTS, so a replace ref can neither poison nor spoof a cached digest. */
const blobShaCache = new Map<string, string>();
const BLOB_SHA_CACHE_MAX = 4096;
const blobCacheKey = (cwd: string, oid: string) => `${cwd}\0${oid}`;

/** Git's environment for a raw read: never a repo from the caller's environment, no optional locks. */
function gitReadEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, GIT_OPTIONAL_LOCKS: "0", GIT_TERMINAL_PROMPT: "0", GIT_NO_LAZY_FETCH: "1", GIT_NO_REPLACE_OBJECTS: "1", LC_ALL: "C" };
  for (const k of ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_OBJECT_DIRECTORY", "GIT_ALTERNATE_OBJECT_DIRECTORIES", "GIT_COMMON_DIR"]) delete env[k];
  return env;
}

/** One chunk of blob oids through `git cat-file --batch`, streamed so any size works and bytes stay raw
    (never decoded as text). An oid whose object is missing, not a blob or cut short stays null: unreadable
    content is never an empty digest or an absent file. */
function digestChunk(cwd: string, oids: string[]): Promise<Map<string, string | null>> {
  return new Promise((done) => {
    const result = new Map<string, string | null>(oids.map((oid) => [oid, null]));
    if (!oids.length) { done(result); return; }
    let child: ChildProcess;
    try {
      child = spawn("git", ["-c", "core.fsmonitor=false", "--no-optional-locks", "cat-file", "--batch"], {
        cwd, env: gitReadEnv(), stdio: ["pipe", "pipe", "pipe"],
      });
    } catch {
      done(result);
      return;
    }
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const finish = () => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      try { child.kill("SIGKILL"); } catch { /* already gone */ }
      done(result);
    };
    timer = setTimeout(finish, READ_TIMEOUT_MS);
    let buf: Buffer = Buffer.alloc(0);
    let index = 0;
    let state: "header" | "body" | "newline" = "header";
    let need = 0;
    let hash: ReturnType<typeof createHash> | undefined;
    let current = "";
    const advance = () => {
      index++;
      state = "header";
      need = 0;
      hash = undefined;
      current = "";
    };
    const feed = (chunk: Buffer) => {
      buf = buf.length ? Buffer.concat([buf, chunk]) : chunk;
      for (;;) {
        if (state === "header") {
          const nl = buf.indexOf(10);
          if (nl < 0) return;
          const head = buf.subarray(0, nl).toString("utf8").split(" ");
          buf = buf.subarray(nl + 1);
          if (index >= oids.length) return finish();
          const expected = oids[index]!;
          // Git answers in input order; anything else is a desync, so the rest stays unreadable.
          if (head[0] !== expected) return finish();
          if (head[1] === "missing" || head.length < 3 || head[1] !== "blob") { advance(); continue; }
          const size = Number(head[2]);
          if (!Number.isSafeInteger(size) || size < 0) { advance(); continue; }
          current = expected;
          need = size;
          hash = createHash("sha256");
          state = need === 0 ? "newline" : "body";
          continue;
        }
        if (state === "body") {
          if (!buf.length) return;
          const take = Math.min(need, buf.length);
          hash!.update(buf.subarray(0, take));
          buf = buf.subarray(take);
          need -= take;
          if (need > 0) return;
          state = "newline";
          continue;
        }
        if (!buf.length) return;
        if (buf[0] !== 10) return finish();
        buf = buf.subarray(1);
        result.set(current, hash!.digest("hex"));
        advance();
      }
    };
    child.stdout!.on("data", (chunk: Buffer) => { if (!settled) feed(chunk); });
    child.stderr!.on("data", () => {});
    child.on("error", () => finish());
    child.on("close", () => finish());
    child.stdin!.on("error", () => {});
    child.stdin!.end(`${oids.join("\n")}\n`);
  });
}

/** SHA-256 of the exact bytes of each wanted blob, in batches by oid (cached by repository and oid): oids only
    from the tree listing, never paths from check files and never the working tree. */
async function blobDigests(cwd: string, oids: readonly string[]): Promise<Map<string, string | null>> {
  const out = new Map<string, string | null>();
  const missing: string[] = [];
  for (const oid of oids) {
    const hit = blobShaCache.get(blobCacheKey(cwd, oid));
    if (hit !== undefined) out.set(oid, hit);
    else missing.push(oid);
  }
  for (let i = 0; i < missing.length; i += BLOB_CHUNK) {
    for (const [oid, digest] of await digestChunk(cwd, missing.slice(i, i + BLOB_CHUNK))) {
      out.set(oid, digest);
      if (digest) {
        blobShaCache.set(blobCacheKey(cwd, oid), digest);
        if (blobShaCache.size > BLOB_SHA_CACHE_MAX) blobShaCache.delete(blobShaCache.keys().next().value!);
      }
    }
  }
  return out;
}

// One tree at the revision read, never one subprocess per promise or file. The file names
// from checks are only map keys, never arguments to git or paths to open.
async function codeTree(cwd: string, revision: string, git: GitRunner): Promise<Map<string, TreeEntry> | undefined> {
  const result = await git(["ls-tree", "-rz", "-t", revision, "--", "."], { cwd, env: { GIT_NO_LAZY_FETCH: "1", GIT_NO_REPLACE_OBJECTS: "1" } });
  if (result.code !== 0) return undefined;
  const entries = new Map<string, TreeEntry>();
  for (const line of result.stdout.split("\0")) {
    const tab = line.indexOf("\t");
    if (tab < 0) continue;
    const [mode, type, oid] = line.slice(0, tab).split(" ");
    const path = line.slice(tab + 1);
    // The subtree entry for the project folder itself (only with -t from a subfolder) is not a path.
    if (!mode || !type || !oid || !path || path === "." || path === "./" || path.endsWith("/")) continue;
    entries.set(path, { type, oid });
  }
  return entries;
}

async function movementTree(root: string, revision: string, checks: Source["checks"], git: GitRunner, only?: string): Promise<MovementTree | undefined> {
  const entries = await codeTree(root, revision, git);
  if (!entries) return undefined;
  const want = new Set<string>();
  const wanted = only === undefined ? checks.values() : [checks.get(only)].filter((c): c is KeptCheck => c !== undefined);
  for (const check of wanted) {
    const files = (check as { files?: unknown })?.files;
    if (!Array.isArray(files)) continue;
    for (const raw of files) {
      if (!raw || typeof raw !== "object") continue;
      const f = raw as { path?: unknown; state?: unknown; sha256?: unknown };
      if (f.state !== "present" || typeof f.path !== "string" || typeof f.sha256 !== "string" || !f.sha256) continue;
      const entry = entries.get(f.path);
      if (entry?.type === "blob") want.add(entry.oid);
    }
  }
  return { entries, digests: await blobDigests(root, [...want]) };
}

/** Whether the check's recorded code differs from the revision read. A known difference (a file changed,
    appeared or disappeared, or is no longer a blob) wins over an unreadable file; all known matches, absent
    paths included, are unchanged; any other gap is unknown. Wording freshness is kept in the check binding. */
function movement(check: KeptCheck | undefined, tree: MovementTree | undefined): SpecPromise["codeMoved"] {
  if (!check) return "no-check";
  if (!tree) return "unknown";
  const files = (check as { files?: unknown }).files;
  // A check that recorded no code files proves no file matches: never "unchanged".
  if (!Array.isArray(files) || !files.length) return "unknown";
  let unknown = false;
  for (const raw of files) {
    if (!raw || typeof raw !== "object") { unknown = true; continue; }
    const f = raw as { path?: unknown; state?: unknown; sha256?: unknown; oid?: unknown };
    if (typeof f.path !== "string" || !f.path) { unknown = true; continue; }
    const now = tree.entries.get(f.path);
    if (f.state === "absent") {
      if (now) return "moved";
      continue;
    }
    if (f.state !== "present") { unknown = true; continue; }
    if (!now) return "moved";
    if (now.type !== "blob") return "moved";
    const sha = typeof f.sha256 === "string" && f.sha256 ? f.sha256 : undefined;
    const oid = typeof f.oid === "string" && f.oid ? f.oid : undefined;
    if (sha) {
      // Compare the digest of the exact bytes at the revision read; unreadable bytes stay unknown.
      const digest = tree.digests.get(now.oid);
      if (!digest) { unknown = true; continue; }
      if (digest !== sha) return "moved";
    } else if (oid) {
      if (now.oid !== oid) return "moved";
    } else unknown = true;
  }
  return unknown ? "unknown" : "not-moved";
}

function checksStatus(problems: CheckDataProblem[]): SpecView["checks"] {
  const messages: Record<CheckDataProblem["code"], string> = {
    "spec-not-a-directory": "The spec isn't a readable folder inside this project.",
    "checks-not-a-directory": "The checks aren't in a readable folder inside this project.",
    "checks-link-not-read": "A link inside the checks folder was skipped.",
    "checks-unreadable": "A check file or folder couldn't be read.",
    "checks-not-json": "A check file doesn't contain a JSON object.",
  };
  const unavailable = problems.find((p) => p.code === "spec-not-a-directory" || p.code === "checks-not-a-directory" || p.path === `${DEFAULT_SPEC}/${CHECKS_DIR}`);
  const [first, ...rest] = problems.map(({ code }) => ({ code, message: messages[code] }));
  if (!first) return { read: "ok", problems: [] };
  return unavailable
    ? { read: "not-read", why: messages[unavailable.code], problems: [first, ...rest] }
    : { read: "partial", problems: [first, ...rest] };
}

async function source(root: string, git: GitRunner, withMovement = true, only?: string): Promise<Source> {
  try {
    if (!lstatSync(root).isDirectory()) throw unreadable();
    const { checks, tests: named, problems } = readCheckData(root);
    const checkRead = checksStatus(problems);
    if (problems.some((p) => p.code === "spec-not-a-directory")) throw new OrgError("This project's spec isn't a readable folder inside the project. Check its location and permissions.", 409);
    refuseLinks(root, `${DEFAULT_SPEC}/${ROOT_FILE}`);
    const head = await git(["rev-parse", "--show-prefix", "--verify", "HEAD"], { cwd: root, env: { GIT_NO_LAZY_FETCH: "1", GIT_NO_REPLACE_OBJECTS: "1" } });
    const [subdir, sha] = head.stdout.split("\n");
    const revision = head.code === 0 && sha ? sha : null;
    const prefix = subdir?.replace(/\/$/, "");
    const spec = revision ? readSpecGit(root, revision, { prefix, withProse: true }) : fromFolder(root);
    if (spec.state === "error" || (spec.state === "present" && spec.problems.length)) throw unreadable();
    const declarations: Source["declarations"] = new Map();
    if (spec.state === "absent") return { revision, records: null, declarations, checkRead, checks: new Map(), named: new Map(), unread: () => false };
    for (const [path, body] of spec.claimBodies ?? []) {
      const file = revision ? path : `${DEFAULT_SPEC}/${path}`;
      const lines = body.split(/\r?\n/);
      for (const { id, lines: [a, b] } of declarationSpans(body)) {
        if (declarations.has(id)) throw unreadable();
        const heading = lines[a - 1]!;
        const title = heading.slice(heading.indexOf(id) + id.length).replace(/^\s*[—–-]?\s*/, "");
        declarations.set(id, { file, title, text: lines.slice(a - 1, b).join("\n") + "\n" });
      }
    }
    for (const [id, record] of Object.entries(spec.records)) {
      if (isPromise(record) && !declarations.has(id)) throw unreadable();
    }
    const tree = withMovement && revision && checks.size ? await movementTree(root, revision, checks, git, only) : undefined;
    // A problem names the file or folder that wasn't read: a promise's check file at it or below it wasn't read.
    const dirKinds = dirKindsOf(spec.manifest);
    const unread = (id: string) => {
      const file = `${DEFAULT_SPEC}/${checkFileOf(id, dirKinds)}`;
      return problems.some((p) => file === p.path || file.startsWith(`${p.path}/`));
    };
    return { revision, records: spec.records, declarations, checkRead, checks, named: withRecordTests(named, spec.records), unread, tree };
  } catch (error) {
    if (error instanceof OrgError) throw error;
    throw unreadable();
  }
}

function promiseAt(source: Source, id: string, interval: SpecInterval, observations: TestResult[] = []) {
  const record = source.records?.[id];
  const declaration = source.declarations.get(id);
  if (!record || !declaration || typeof record.kind !== "string") throw unreadable();
  const { title, file, text } = declaration;
  const check = source.checks.get(id);
  const mark = checkMarkOf(source.checks, id, record, text).check;
  const decisions: SpecDecision[] = (decisionsOf(record).decisions ?? []).map((d) => ({
    ...d, at: utc(d.at), promise: id, inPeriod: inPeriod(interval, day(Date.parse(d.at))),
  }));
  const named = namedTestsOf(source.named, id);
  const notRead = source.unread(id);
  const reading = testStateAt(named, source.revision, named.named.length ? observations : undefined);
  const local = named.named.length && observations.length ? localResultsOf(named, observations) : [];
  // Its check file wasn't read: the names its record gives still show, each with no result and no state drawn from one.
  const tests: SpecTest[] = notRead ? named.named.map((test) => ({ id: JSON.stringify([id, test]), promise: id, name: test, state: "not-read", results: [] })) : reading.tests.map(({ test, state }) => ({
    id: JSON.stringify([id, test]), promise: id, name: test, state,
    ...(local.some((r) => r.test === test) && { local: local.filter((r) => r.test === test).map(({ state, observed, revision, day }) => ({ state, observed, revision, day })) }),
    results: named.results.filter((r) => r.test === test).sort((a, b) => b.day.localeCompare(a.day)).map((r, index) => ({
      id: JSON.stringify([id, test, index]), outcome: r.state, revision: r.revision, day: r.day,
      atRevisionRead: r.revision === source.revision, inPeriod: inPeriod(interval, r.day),
    })),
  }));
  const agreed = record.agreed as { by?: unknown; at?: unknown } | undefined;
  const agreedAt = recordedTime(agreed?.at), open = openIdsOf(record).length;
  const promise: SpecPromise = {
    id, title, file, kind: record.kind, text,
    labels: {
      authority: typeof record.authority === "string" ? record.authority : undefined,
      evidence: typeof record.evidence === "string" ? record.evidence : undefined,
    },
    agreed: typeof agreed?.by === "string" && agreedAt ? { by: agreed.by, at: agreedAt, ...(open ? { older: true as const } : {}) } : undefined,
    ...(open ? { open } : {}),
    // Its check file wasn't read: whether a check is kept is unknown, so it reads neither checked nor unchecked.
    check: notRead ? { mark: "not-read", binding: "no-check" } : {
      mark, binding: !check ? "no-check" : mark === "checked" ? "matches" : "changed",
      by: typeof check?.by === "string" ? check.by : undefined,
      at: recordedTime(check?.at),
      revision: typeof check?.commit === "string" ? check.commit : undefined,
    },
    codeMoved: notRead ? "unknown" : movement(check, source.tree), decisionIds: decisions.map((d) => d.id),
    testState: notRead ? "not-read" : reading.state === "none" ? "none-linked" : reading.state,
  };
  return { promise, text, decisions, tests };
}

/** Link targets for the session tab, using exactly the same source and promise filter as project detail. */
export async function currentPromiseTitles(root: string): Promise<Map<string, string>> {
  const data = await source(root, execGit, false);
  const titles = new Map<string, string>();
  for (const [id, declaration] of data.declarations) {
    if (isPromise(data.records?.[id])) titles.set(id, declaration.title);
  }
  return titles;
}

function readFailure(error: unknown) {
  return { state: "unreadable" as const, why: error instanceof OrgError ? error.message : unreadable().message };
}

export async function readSpecDetail(root: string, id: string, interval: SpecInterval, localProjectId?: string): Promise<SpecDetailAnswer> {
  const data = await source(root, execGit, true, id).catch(readFailure);
  if ("state" in data) return data;
  if (!isPromise(data.records?.[id])) throw new OrgError("This promise isn't in the current spec.", 404);
  const { promise, text } = promiseAt(data, id, interval, localProjectId ? localObservationsOf(localProjectId).observations : undefined);
  // The detail route carries the passage once at the top level; its promise copy omits the same text.
  const { text: _same, ...withoutText } = promise;
  return { promise: withoutText, text, checks: data.checkRead };
}

const ids = (rows: { id: string }[]) => rows.map((r) => r.id);
function snapshot(promises: SpecPromise[], tests: SpecTest[]): SpecCount[] {
  const naming = new Set(tests.map((t) => t.promise));
  const count = (id: SpecCount["id"], label: string, definition: string, matches: SpecPromise[]): SpecCount => ({
    id, label, definition, denominator: promises.length, denominatorLabel: "current promises", of: "promises",
    rows: ids(matches), ...(!matches.length && { why: promises.length ? "No current promise matches." : "No current promises." }),
  });
  return [
    count("promises", "Promises", "Behavior and surface records in the current spec.", promises),
    count("checked", "Checked", "Promises whose check still matches the record and its words.", promises.filter((p) => p.check.mark === "checked")),
    count("with-decisions", "With decisions", "Promises with at least one recorded decision.", promises.filter((p) => p.decisionIds.length)),
    count("with-tests", "With tests", "Promises that name at least one test, whether or not it ran.", promises.filter((p) => naming.has(p.id))),
  ];
}

const isPromise = (record?: SpecRecord) => record?.kind === "behavior" || record?.kind === "surface";

/** Headings that carry an open difference: something agreed that no promise covers. Never promises, so in no count. */
function openHeadings(data: Source): NonNullable<SpecView["headings"]> {
  return Object.entries(data.records ?? {}).flatMap(([id, record]) => {
    const open = isPromise(record) ? 0 : openIdsOf(record).length, declared = data.declarations.get(id);
    return open ? [{ id, title: declared?.title ?? "", text: declared?.text ?? "", open }] : [];
  }).sort((a, b) => (a.id < b.id ? -1 : 1));
}

function targetGap(data: Source, d: SpecRecordedDecision): SpecUnlinkedReason | "already-on-the-record" {
  if (!d.promise) return "no-target";
  if (!data.records || !Object.hasOwn(data.records, d.promise)) return "target-absent-from-spec";
  const record = data.records[d.promise];
  if (record?.kind === "note") return "target-a-note";
  if (!isPromise(record)) return "target-not-a-promise";
  return decisionsOf(record).decisions?.some((entry) => entry.id === d.durableId) ? "already-on-the-record" : "export-missing";
}

// Join on the exact promise and durable decision first. Mint presentation keys only for the
// rows the page can actually open; neither provider keys nor target ids go on the wire.
function unlinkedIn(data: Source, local: SpecLocalDecisions, interval: SpecInterval): SpecView["unlinked"] {
  if (local.read === "not-read") return local;
  const keys = new Map<string, string>();
  const seenDurable = new Set<string>();
  let hasOutsidePeriod = false;
  const rows = local.decisions.flatMap((d) => {
    const unlinked = targetGap(data, d);
    if (unlinked === "already-on-the-record") return [];
    // A stable durable id is one decision, however many sessions recorded it. Entries without one
    // (legacy) and unrelated decisions are never merged by wording, and org decisions are not read here.
    if (d.durableId && seenDurable.has(d.durableId)) return [];
    if (!inPeriod(interval, day(Date.parse(d.at)))) { hasOutsidePeriod = true; return []; }
    if (d.durableId) seenDurable.add(d.durableId);
    const id = `d${keys.size + 1}`;
    keys.set(d.id, id);
    return [{ id, d, unlinked }];
  });
  const decisions = rows.map(({ id, d, unlinked }): SpecUnlinkedDecision => ({
    id, unlinked, promise: null, inPeriod: true, at: utc(d.at), basis: d.basis,
    ...(d.statementGap ? { statementGap: d.statementGap } : {
      statement: d.statement, by: d.by, recordedBy: d.recordedBy, reason: d.reason, rule: d.rule,
      ...(d.reasonBy ? { reasonBy: d.reasonBy } : {}),
      ...(d.recommendation ? { recommendation: d.recommendation } : {}),
      ...(d.rationale ? { rationale: d.rationale } : {}),
      ...(d.recommendedBy ? { recommendedBy: d.recommendedBy } : {}),
      ...(d.decidedByModel ? { decidedByModel: d.decidedByModel } : {}),
      ...(d.recordedByModel ? { recordedByModel: d.recordedByModel } : {}),
    }),
    supersedes: d.supersedes ? keys.get(d.supersedes) : undefined,
  }));
  return { read: "ok", decisions, hasOutsidePeriod };
}

function events(decisions: SpecDecision[], tests: SpecTest[], activity: SpecView["activity"], unlinked: SpecView["unlinked"]): SpecCount[] {
  const event = (id: SpecCount["id"], label: string, definition: string, of: SpecCount["of"], denominatorLabel: string,
    all: { id: string; inPeriod?: boolean }[], notRead?: string): SpecCount => {
    const fields = { id, label, definition, denominatorLabel, of };
    if (notRead !== undefined) return { ...fields, rows: null, denominator: null, why: notRead };
    const rows = ids(all.filter((r) => r.inPeriod !== false));
    const why = !all.length ? `No ${denominatorLabel}.` : !rows.length ? "All records fall outside this period." : undefined;
    return { ...fields, denominator: all.length, rows, why };
  };
  return [
    event("decisions", "Decisions", "Decisions on current promises dated in this period.", "decisions", "decisions on current promises", decisions),
    event("unlinked", "Unlinked decisions", "Local decisions dated in this period not held on their named promise.", "unlinked", "unlinked decisions in readable sessions in this period",
      unlinked.read === "ok" ? unlinked.decisions : [], unlinked.read === "not-read" ? unlinked.why : undefined),
    event("results", "Test results", "Results for named tests run in this period.", "results", "recorded test results", tests.flatMap((t) => t.results)),
    event("edits", "First mapped edits", "First edit in this period of a file mapped by a promise, once per actor and promise.", "activity", "observed actor and promise pairs with mapped edits in this period", activity.rows, activity.read === "not-read" ? activity.why : undefined),
  ];
}

function unavailable(interval: SpecInterval, why: string): SpecActivityAnswer {
  return {
    activity: { read: "not-read", why, interval, adoption: [], rows: [], unread: [], mappingGaps: [], actors: [], use: { read: "not-read", why } },
    decisions: { read: "not-read", why },
  };
}

export async function readSpecView(project: { id: string; root: string }, interval: SpecInterval, local: boolean, sessions = readSpecActivity): Promise<SpecView> {
  const data = await source(project.root, execGit).catch(readFailure);
  if ("state" in data) {
    const { activity } = unavailable(interval, data.why);
    const unlinked = { read: "not-read" as const, why: data.why };
    const notRead = (count: SpecCount) => ({ ...count, rows: null, denominator: null, why: data.why });
    return {
      ...data, interval, revisionRead: null, activity, unlinked, metrics: activityMetrics(activity),
      checks: { read: "not-read", why: data.why, problems: [{ code: "spec-unreadable", message: data.why }] },
      promises: [], tests: [], decisions: [],
      snapshot: snapshot([], []).map(notRead), events: events([], [], activity, unlinked).map(notRead),
    };
  }
  const promises: SpecPromise[] = [], decisions: SpecDecision[] = [], tests: SpecTest[] = [], mappings: SpecActivityPromise[] = [];
  const history = local && data.records ? await mappedSince(project.root).catch(() => undefined) : undefined;
  const store = local && data.records ? localObservationsOf(project.id) : undefined;
  if (store?.problem && data.checkRead.read !== "not-read") {
    const { code, message } = store.problem;
    data.checkRead = { read: "partial", problems: [{ code, message }, ...data.checkRead.problems] };
  }
  for (const id of Object.keys(data.records ?? {}).sort()) {
    if (!isPromise(data.records?.[id])) continue;
    const row = promiseAt(data, id, interval, store?.observations);
    promises.push(row.promise);
    decisions.push(...row.decisions);
    tests.push(...row.tests);
    const files = data.records![id]!.code;
    mappings.push({ id, title: row.promise.title, mappedSince: history?.get(id),
      code: Array.isArray(files) ? files.filter((p) => typeof p === "string") : [] });
  }
  const answer = local
    ? await sessions({ projectId: project.id, projectRoot: project.root, promises: mappings, since: interval.since, until: interval.until })
      .catch(() => unavailable(interval, "Couldn't read this project's local sessions."))
    : unavailable(interval, "This request was relayed. Open the project on its own host to see local sessions.");
  const { activity } = answer, headings = openHeadings(data);
  const unlinked = unlinkedIn(data, answer.decisions, interval);
  const withChecks = (count: SpecCount): SpecCount => data.checkRead.read === "not-read" && ["checked", "with-tests", "results"].includes(count.id)
    ? { ...count, rows: null, denominator: null, why: data.checkRead.why }
    : count;
  return {
    state: !data.records ? "no-spec" : promises.length ? "ok" : "no-records", revisionRead: data.revision, interval,
    snapshot: snapshot(promises, tests).map(withChecks), events: events(decisions, tests, activity, unlinked).map(withChecks),
    checks: data.checkRead, promises, ...(headings.length ? { headings } : {}), tests, activity, decisions, unlinked, metrics: activityMetrics(activity),
  };
}
