// The kept check (§tools.spec/kept-check): a landing's verification note kept as a fact a reader can recheck — who,
// when, at which commit, the record's and the words' fingerprints, each code file's state and the note itself.
//
// It lives in <spec>/checks/<path>.json, beside <spec>/claims/<path>.json, and never under the claims tree: the record
// layout reads only manifest.json and the claims tree, so no reader ever takes a check for a record, and a record's own
// fingerprint (sha of its canonical bytes) never covers it. A check can therefore never certify itself.
//
// The same file keeps, under one reserved key no § id can spell, the tests a promise names and the results a trusted
// runner observed for them (§tools.spec/named-tests, named-tests.mjs). They are evidence beside the check, never part of
// it: no binding reads them, so a passing test never makes a promise checked and a failing one never makes a check
// stale; and writing a check never discards them.
// Node standard library only; the check files are written by the draft tool's landing, never by the read-only core.
import { createHash } from "node:crypto";
import { lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join } from "node:path";
import { canonBehavior, canonRecord, recordFileOf } from "./layout.mjs";
import { TESTS_KEY, testsIn, nameTests, recordResults, dropTests, observationsOf, revisionOf } from "./named-tests.mjs";

export { TESTS_KEY, TEST_STATES, testNameOf, revisionOf, dayOf, withRecordTests, namedTestsOf, namedTestList, resultsBetween, resultProblems, observationsOf, localResultsOf, testStateAt, testsText, shortRevision } from "./named-tests.mjs";

export const CHECKS_DIR = "checks";
const sha = (text) => createHash("sha256").update(text).digest("hex");
const obj = (x) => !!x && typeof x === "object" && !Array.isArray(x);

/** The file a promise's check is kept in, relative to the spec directory: the record's own path, in checks/. */
export const checkFileOf = (id, dirKinds = ["section"]) => `${CHECKS_DIR}/${recordFileOf(id, dirKinds)}`;

/** New checks fingerprint behavior. An older whole-record check still counts only on an exact match,
    including decisions and tests. Both require the same words. Only recordSha is written. */
export function bindingOf(rec, words) {
  const recordSha = sha(canonBehavior(rec));
  return { recordSha, recordShas: [recordSha, sha(canonRecord(rec))], wordsSha256: sha(String(words)) };
}

/** Whether a check still binds the record and the words it reads now. */
const binds = (c, binding) => obj(c) && typeof c.by === "string" && typeof c.at === "string" &&
  binding.recordShas.includes(c.recordSha) && c.wordsSha256 === binding.wordsSha256;

// A path below the root, one component at a time, never through a symbolic link: a link could point into another
// project and serve its checks under this one's ids. → "absent" | "directory" | "file" | {refused: <the component>}
function walkDown(root, rel) {
  let p = root, at = "";
  const parts = String(rel).split(/[\\/]+/).filter((x) => x && x !== ".");
  for (let i = 0; i < parts.length; i++) {
    p = join(p, parts[i]); at = at ? `${at}/${parts[i]}` : parts[i];
    let st;
    try { st = lstatSync(p); } catch (e) { if (e?.code === "ENOENT") return "absent"; return { refused: at }; }
    const last = i === parts.length - 1;
    if (st.isSymbolicLink() || parts[i] === ".." || (!last && !st.isDirectory())) return { refused: at };
    if (last) return st.isDirectory() ? "directory" : st.isFile() ? "file" : { refused: at };
  }
  return "directory";
}

/** Everything a spec's check files keep: every .json file under <spec>/checks, each an object of id → check, plus the named tests
    under its reserved key. A file that isn't one keeps nothing (a check is evidence beside the spec, never a record: a
    malformed one is reported as unchecked, not refused) and is named in `problems` (`checks-not-json`), by its path
    and never its contents. A symbolic link is never followed, at any depth: when the
    spec directory, a folder above it below the root, or its checks folder is a link or not a folder, nothing is read
    from it and `problems` says so in its own words, so "no checks" is never the answer for a tree that was not read.
    Inside the checks folder the same holds entry by entry: a link (`checks-link-not-read`) and a folder or file that
    can't be read (`checks-unreadable`) are named in `problems`, and everything beside them is still read. A problem
    carries a path relative to the root, never an absolute path or where a link points.
    → { checks: Map(id → check), tests: Map(id → {named, results}), problems: [{ code, path, message }] } */
export function readCheckData(root, specRel = ".sova/spec") {
  const checks = new Map(), tests = new Map(), problems = [];
  const spec = walkDown(root, specRel);
  if (spec === "absent") return { checks, tests, problems };
  if (spec !== "directory") {
    const path = spec === "file" ? String(specRel) : spec.refused;
    problems.push({ code: "spec-not-a-directory", path, message: `${path} is a symbolic link or not a folder: nothing is read through it, so this spec's checks and named tests were not read` });
    return { checks, tests, problems };
  }
  const dir = join(root, specRel, CHECKS_DIR), rel = `${String(specRel).replace(/[\\/]+$/, "")}/${CHECKS_DIR}`;
  const unreadable = (path) => problems.push({ code: "checks-unreadable", path, message: `${path} can't be read: the checks and named tests it keeps were not read` });
  let top;
  try { top = lstatSync(dir); } catch (e) { if (e?.code !== "ENOENT") unreadable(rel); return { checks, tests, problems }; }
  if (top.isSymbolicLink() || !top.isDirectory()) {
    problems.push({ code: "checks-not-a-directory", path: rel, message: `${rel} is a symbolic link or not a folder: nothing is read through it, so this spec's checks and named tests were not read` });
    return { checks, tests, problems };
  }
  const walk = (d, at) => {
    let names;
    try { names = readdirSync(d).sort(); } catch { unreadable(at); return; }
    for (const n of names) {
      const p = join(d, n), here = `${at}/${n}`;
      let st;
      try { st = lstatSync(p); } catch { unreadable(here); continue; }
      if (st.isSymbolicLink()) { problems.push({ code: "checks-link-not-read", path: here, message: `${here} is a symbolic link: nothing is read through it, so any checks and named tests behind it were not read` }); continue; }
      if (st.isDirectory()) { walk(p, here); continue; }
      if (!st.isFile() || !n.endsWith(".json")) continue;
      let text;
      try { text = readFileSync(p, "utf8"); } catch { unreadable(here); continue; }
      let j;
      try { j = JSON.parse(text); } catch { j = undefined; }
      if (!obj(j)) { problems.push({ code: "checks-not-json", path: here, message: `${here} is not a JSON object: it keeps no check and no named test, and whatever it held was not read` }); continue; }
      for (const [id, c] of Object.entries(j)) if (id.startsWith("§") && obj(c) && !checks.has(id)) checks.set(id, c);
      for (const [id, e] of testsIn(j)) if (!tests.has(id)) tests.set(id, e);
    }
  };
  walk(dir, rel);
  return { checks, tests, problems };
}
/** Every check a spec keeps, by id. */
export const readChecks = (root, specRel = ".sova/spec") => readCheckData(root, specRel).checks;
/** Check-file names and results by id. Combine with the records via withRecordTests for a promise's full list. */
export const readNamedTests = (root, specRel = ".sova/spec") => readCheckData(root, specRel).tests;

/** A promise's reading in the label spot: checked with its day and who, else unchecked — a check that no longer binds
    the record and the words it reads now reads unchecked, never as a check. */
export function checkMarkOf(checks, id, rec, words) {
  const c = checks?.get(id);
  if (!c) return { check: "unchecked" };
  const binding = bindingOf(rec, words);
  return binds(c, binding) ? { check: "checked", at: String(c.at).slice(0, 10), by: c.by } : { check: "unchecked" };
}

/** The label spot's words: "checked 2026-12-11 by naomarik" or "unchecked". */
export const checkText = (m) => (m.check === "checked" ? `checked ${m.at} by ${m.by}` : "unchecked");

/** A promise's whole label spot, beside its declared labels: its kept check, and — only when it reads out of date or
    unknown — its freshness (§tools.spec/freshness). A current promise carries no freshness mark. */
export function marksOf(ctx, id, reading) {
  const mark = checkMarkOf(ctx.checks, id, ctx.claims.get(id), ctx.decls.get(id)?.text);
  const state = reading?.byId.get(id)?.state;
  return { ...mark, ...(state === "out of date" || state === "unknown" ? { freshness: state } : {}) };
}

/** Those marks as a line prints them: " · checked 2026-12-11 by naomarik · out of date", or " · unchecked". */
export const marksText = (m) => (m ? ` · ${checkText(m)}${m.freshness ? ` · ${m.freshness}` : ""}` : "");

/** Values by id, grouped by the check file each id's data lives in. → Map(rel → {id: value}), rel under the spec. */
export function groupByCheckFile(byId, dirKinds = ["section"]) {
  const out = new Map();
  for (const [id, v] of byId instanceof Map ? byId : Object.entries(byId ?? {})) {
    const rel = checkFileOf(id, dirKinds);
    if (!out.has(rel)) out.set(rel, {});
    out.get(rel)[id] = v;
  }
  return out;
}

/** The checks one landing writes: id → check, grouped by the file each lives in. → Map(rel → {id: check}). */
export function groupChecks(entries) {
  const out = new Map();
  for (const { id, dirKinds, check } of entries) {
    const rel = checkFileOf(id, dirKinds);
    if (!out.has(rel)) out.set(rel, {});
    out.get(rel)[id] = check;
  }
  return out;
}

const parseCheckFile = (text) => {
  if (typeof text === "string") { try { const j = JSON.parse(text); if (obj(j)) return j; } catch { /* rewritten by the caller */ } }
  return {};
};
/** A check file's text: keys in code-point order, 2-space indent, trailing newline; an empty named-tests key is left out. */
const serializeCheckFile = (cur) => {
  dropTests(cur, []);
  const sorted = Object.fromEntries(Object.keys(cur).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)).map((k) => [k, cur[k]]));
  return JSON.stringify(sorted, null, 2) + "\n";
};

/** A check file's text with these checks merged in (ids in code-point order, 2-space indent, trailing newline). Only a
    promise's id is written or removed, so the named tests and their results the file keeps are never discarded by a check; a
    removed promise's named tests go with its check. */
export function mergeCheckFile(existingText, updates, removed = []) {
  const cur = parseCheckFile(existingText);
  const gone = [...removed].filter((id) => typeof id === "string" && id.startsWith("§"));
  for (const id of gone) delete cur[id];
  if (gone.length) dropTests(cur, gone);
  for (const [id, check] of Object.entries(updates ?? {})) if (id.startsWith("§")) cur[id] = check;
  return serializeCheckFile(cur);
}

/** A check file's text with these promises' named tests set: `{ id: [name, …] }`, each list replacing that id's names
    (an empty list names none). A result is kept while its test stays named. No check changes. */
export function nameTestsInCheckFile(existingText, namesById) {
  return serializeCheckFile(nameTests(parseCheckFile(existingText), namesById));
}

/** A check file's text with a trusted runner's observations added: `[{ test, state, revision, day, id? }]`, or
    `{ revision, day, results: [{ test, state, id? }] }` for one run. Each is added to the history of every promise in
    the file that names its test (with `id`, that promise only); nothing kept is replaced or dropped and the same
    observation twice is kept once, so recording is the same in any order. The rest are refused and reported. No check
    changes. → { text, recorded: [{id, test, state}], refused: [{id, test, reason}], matched: [test, …] } */
export function recordResultsInCheckFile(existingText, run) {
  const cur = parseCheckFile(existingText);
  const { recorded, refused, matched } = recordResults(cur, run);
  return { text: serializeCheckFile(cur), recorded, refused, matched };
}

/** The refusal a check file's reader and writer share: its path runs through a symbolic link or something that is not
    a folder, or the file itself is not a regular file. */
function refuseLink(rel, at) {
  const e = new Error(`${at} is a symbolic link or not a ${at === rel ? "regular file" : "folder"}: a check file is never read or written through it`);
  e.code = "checks-not-a-directory"; e.path = at;
  return e;
}

/** Read one check file's bytes (null when absent): what a landing keeps to put back if it fails. Throws (code
    `checks-not-a-directory`) rather than read through a symbolic link. */
export const readCheckFile = (root, rel) => {
  const at = walkDown(root, rel);
  if (at === "absent") return null;
  if (at !== "file") throw refuseLink(String(rel), at === "directory" ? String(rel) : at.refused);
  return readFileSync(join(root, rel));
};

/** Write one check file, making its folders one at a time. Throws (code `checks-not-a-directory`) rather than write
    through a symbolic link, over one, or over anything that is not a regular file; it never creates a link. */
export function writeCheckFile(root, rel, text) {
  const parts = String(rel).split(/[\\/]+/).filter((x) => x && x !== ".");
  if (!parts.length || parts.includes("..")) throw refuseLink(String(rel), String(rel));
  let p = root, at = "";
  for (let i = 0; i < parts.length - 1; i++) {
    p = join(p, parts[i]); at = at ? `${at}/${parts[i]}` : parts[i];
    let st = null;
    try { st = lstatSync(p); } catch (e) { if (e?.code !== "ENOENT") throw e; }
    if (st === null) { try { mkdirSync(p); } catch (e) { if (e?.code !== "EEXIST") throw e; } st = lstatSync(p); }
    if (st.isSymbolicLink() || !st.isDirectory()) throw refuseLink(String(rel), at);
  }
  const file = join(p, parts.at(-1));
  let st = null;
  try { st = lstatSync(file); } catch (e) { if (e?.code !== "ENOENT") throw e; }
  if (st && (st.isSymbolicLink() || !st.isFile())) throw refuseLink(String(rel), String(rel));
  writeFileSync(file, text);
}

// ---------------------------------------------------------------- the trusted runner's local store
// Where a trusted runner keeps each observation at once, at the revision it ran, before any landing: one JSON file the
// host chooses, outside the shared spec and never committed with it. A landing later shares one revision's
// observations into the check files; until then a reader shows them as local. The file holds observations only:
//   { "format": "spec-observations-1", "observations": [{ test, state, revision, day }, …] }

export const OBSERVATIONS_FORMAT = "spec-observations-1";
/** How many observations a local store holds before the oldest already shared ones are let go. */
export const LOCAL_OBSERVATIONS_MAX = 20000;

/** A local store's observations (one per test, revision and day, a failure beating a pass). An absent file holds none;
    one that can't be read, is a link or is not such a store holds none and says so in `problem` (a code and words,
    never the path or the file's contents). → { observations, problem? } */
export function readLocalObservations(file) {
  const none = (code, message) => ({ observations: [], problem: { code, message } });
  if (typeof file !== "string" || !isAbsolute(file)) return none("observations-unreadable", "the local store of test results has no absolute path");
  let st;
  try { st = lstatSync(file); } catch (e) { return e?.code === "ENOENT" ? { observations: [] } : none("observations-unreadable", "the local store of test results can't be read"); }
  if (st.isSymbolicLink() || !st.isFile()) return none("observations-unreadable", "the local store of test results is a symbolic link or not a file: it was not read");
  let j;
  try { j = JSON.parse(readFileSync(file, "utf8")); } catch (e) { return none(e instanceof SyntaxError ? "observations-not-json" : "observations-unreadable", e instanceof SyntaxError ? "the local store of test results is not JSON: it was not read" : "the local store of test results can't be read"); }
  if (!obj(j) || j.format !== OBSERVATIONS_FORMAT || !Array.isArray(j.observations)) return none("observations-not-json", "the local store of test results is not one: it was not read");
  return { observations: observationsOf(j.observations) };
}

/** Keep a trusted runner's observations in its local store: `[{ test, state, revision, day }]`, merged into what the
    file holds (nothing kept is dropped; one result per test, revision and day; a failure replaces a pass). What is not
    an observation is left out and counted. The file is replaced whole (written beside itself, then renamed), its
    folder made if absent; a store that is a link, or can't be read as one, is refused and left as it is.
    The store is bounded at `max` rows by dropping the oldest ones a landing has already shared (`shared`: the results
    the spec's check files hold): a shared row lives on in the check file, while an unshared one is the only copy there
    is, so an unshared row is never dropped, whatever the bound. Shared means identical: the same test, revision, day
    and outcome. A local failure where the check file holds a pass at that key is not that row and is never dropped.
    → { kept: <observations the store now holds>, added: <new or changed>, ignored: <rows that were none>,
        dropped: <shared rows let go for the bound>, problem? } */
export function keepLocalObservations(file, rows, { max = LOCAL_OBSERVATIONS_MAX, shared = [] } = {}) {
  const now = readLocalObservations(file);
  if (now.problem) return { kept: 0, added: 0, ignored: 0, dropped: 0, problem: now.problem };
  const list = Array.isArray(rows) ? rows : [], valid = observationsOf(list);
  const keyOf = (r) => JSON.stringify([r.test, r.day, r.revision]);
  let next = observationsOf([...now.observations, ...valid]);
  const before = new Map(now.observations.map((r) => [keyOf(r), r.state]));
  const added = next.filter((r) => before.get(keyOf(r)) !== r.state).length;
  const ignored = list.length - list.filter((r) => observationsOf([r]).length).length;
  let dropped = 0;
  if (next.length > max) {
    const isShared = new Map(observationsOf(shared).map((r) => [keyOf(r), r.state]));
    const oldestShared = next.filter((r) => isShared.get(keyOf(r)) === r.state).sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0)).slice(0, next.length - max);
    const go = new Set(oldestShared.map(keyOf));
    dropped = go.size;
    next = next.filter((r) => !go.has(keyOf(r)));
  }
  if (added || dropped) {
    mkdirSync(dirname(file), { recursive: true });
    const tmp = join(dirname(file), `.${basename(file)}.${process.pid}.tmp`);
    try { writeFileSync(tmp, JSON.stringify({ format: OBSERVATIONS_FORMAT, observations: next }, null, 2) + "\n", { flag: "wx" }); renameSync(tmp, file); }
    catch (e) { rmSync(tmp, { force: true }); return { kept: now.observations.length, added: 0, ignored, dropped: 0, problem: { code: "observations-unreadable", message: "the local store of test results can't be written" } }; }
  }
  return { kept: next.length, added, ignored, dropped };
}

/** The observations that ran at exactly one revision: what a landing that carries that revision may share. A revision
    that is not a whole commit id selects none. */
export function observationsAt(observations, revision) {
  const at = revisionOf(revision);
  return at === null ? [] : observationsOf(observations).filter((r) => r.revision === at);
}
