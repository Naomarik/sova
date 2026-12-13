// Named tests (§tools.spec/named-tests): the tests a promise names, the results a trusted runner observed for them at a
// revision, and the one derivation every reader shares of what those results say at the revision being read.
//
// A name is the test's identity to the project's own runner and nothing more: naming one says what shows the behavior,
// not that it ran. A result holds only that identity, passing or failed, the revision it ran at and the day it ran. It
// is handed in by the trusted runner (the landing and its checks, or the merge queue's test run); nothing here runs a
// test, a name or any other text: this module is pure (no file, no shell, no child process) and every name is an inert
// string. Results are evidence of what ran, never a kept check: nothing in checks.mjs's binding reads them.
//
// Both live in the promise's check file under one reserved key that no § id can spell:
//   { "tests": { "§a.b/c": { "named": [name, …], "results": [{ test, state, revision, day }, …] } }, "§a.b/c": { …check… } }
// Node standard library only (nothing is imported at all).

/** The check file's reserved key for named tests: never a § id, so no reader takes it for a check. */
export const TESTS_KEY = "tests";
/** What a promise's named tests read as at a revision, in the order the rule decides them. */
export const TEST_STATES = ["none", "failed", "missing", "partial", "stale", "passing"];

const obj = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const byCodePoint = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const OUTCOMES = new Set(["passing", "failed"]);
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const NAME_MAX = 500;
const REVISION_MAX = 200;
// A single printable line: no control character, line break or separator a reader could take for a second line.
const ONE_LINE = /^[^\u0000-\u001f\u007f-\u009f\u2028\u2029]+$/;

/** A test's name as it is kept: one printable line, trimmed, at most 500 characters; anything else is no name (null). */
export function testNameOf(x) {
  if (typeof x !== "string") return null;
  const s = x.trim();
  return s && s.length <= NAME_MAX && ONE_LINE.test(s) ? s : null;
}
/** A revision as it is kept and compared: one printable token (a commit id in a Git project), else null. */
export function revisionOf(x) {
  if (typeof x !== "string") return null;
  const s = x.trim();
  return s && s.length <= REVISION_MAX && ONE_LINE.test(s) && !/\s/.test(s) ? s : null;
}
const dayOf = (x) => {
  if (typeof x !== "string" || !DAY_RE.test(x)) return null;
  const t = Date.parse(`${x}T00:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === x ? x : null;
};
const namesOf = (list) => [...new Set((Array.isArray(list) ? list : []).map(testNameOf).filter((n) => n !== null))].sort(byCodePoint);

/** One promise's entry as a reader may trust it: its names (deduped, code-point order) and, for those names only, one
    well-formed result each. Anything malformed is dropped, never repaired: a broken result reads as no result. */
export function cleanEntry(raw) {
  if (!obj(raw)) return { named: [], results: [] };
  const named = namesOf(raw.named);
  const keep = new Set(named), byTest = new Map();
  for (const r of Array.isArray(raw.results) ? raw.results : []) {
    if (!obj(r)) continue;
    const test = testNameOf(r.test), revision = revisionOf(r.revision), day = dayOf(r.day);
    if (test === null || test !== r.test || !keep.has(test) || !OUTCOMES.has(r.state) || revision === null || revision !== r.revision || day === null) continue;
    byTest.set(test, { test, state: r.state, revision, day });
  }
  return { named, results: named.filter((n) => byTest.has(n)).map((n) => byTest.get(n)) };
}

/** Every promise's named tests one parsed check file keeps. → [[id, {named, results}], …], only § ids that name a test. */
export function testsIn(parsed) {
  const t = obj(parsed) ? parsed[TESTS_KEY] : undefined;
  if (!obj(t)) return [];
  const out = [];
  for (const id of Object.keys(t).sort(byCodePoint)) {
    if (!id.startsWith("§")) continue;
    const e = cleanEntry(t[id]);
    if (e.named.length) out.push([id, e]);
  }
  return out;
}

/** A promise's named tests and their kept results, from the map `readNamedTests` returns: always an object. */
export function namedTestsOf(tests, id) {
  const e = tests?.get?.(id);
  return e ? cleanEntry(e) : { named: [], results: [] };
}

/** What a promise's named tests say at the revision being read: the one derivation the CLI and a host both call.
    Per test: a result at this revision reads `passing` or `failed`; a result at any other revision reads `stale` and
    says which revision it ran at (with `observed`, what it recorded there: never the state to show); no result reads
    `missing`. For the promise, in this order: no named test → `none` (no tests linked); any failure at this revision →
    `failed`; no named test has a result → `missing`; some have and some don't → `partial`; every one has a result but
    any is at another revision → `stale`; otherwise `passing`. A missing or stale result never reads passing, and an
    unknown revision (null) makes every result stale.
    → { state, tests: [{ test, state, revision?, day?, observed? }] } */
export function testStateAt(entry, revision) {
  const { named, results } = cleanEntry(entry);
  const at = revisionOf(revision), byTest = new Map(results.map((r) => [r.test, r]));
  const tests = named.map((test) => {
    const r = byTest.get(test);
    if (!r) return { test, state: "missing" };
    if (at !== null && r.revision === at) return { test, state: r.state, revision: r.revision, day: r.day };
    return { test, state: "stale", revision: r.revision, day: r.day, observed: r.state };
  });
  const has = (s) => tests.some((t) => t.state === s);
  const state = !tests.length ? "none"
    : has("failed") ? "failed"
    : tests.every((t) => t.state === "missing") ? "missing"
    : has("missing") ? "partial"
    : has("stale") ? "stale"
    : "passing";
  return { state, tests };
}

/** That reading as a line prints it: "tests passing", "tests failed", "tests stale (ran at 1a2b3c4)", "tests missing",
    "tests partial", "no tests linked". A stale reading names each revision its results ran at, shortened. */
export function testsText(reading) {
  const state = reading?.state ?? "none";
  if (state === "none") return "no tests linked";
  if (state !== "stale") return `tests ${state}`;
  const revs = [...new Set(reading.tests.filter((t) => t.state === "stale").map((t) => shortRevision(t.revision)))];
  return `tests stale (ran at ${revs.join(", ")})`;
}
/** A revision shortened for a line: a commit id's first seven characters, anything else whole. */
export const shortRevision = (r) => (/^[0-9a-f]{12,}$/.test(String(r)) ? String(r).slice(0, 7) : String(r));

// ---------------------------------------------------------------- writing (on a parsed check file; checks.mjs serializes)

const entriesOf = (parsed) => new Map(testsIn(parsed));
const put = (parsed, entries) => {
  const kept = [...entries].filter(([, e]) => e.named.length).sort(([a], [b]) => byCodePoint(a, b));
  if (kept.length) parsed[TESTS_KEY] = Object.fromEntries(kept.map(([id, e]) => [id, e.results.length ? { named: e.named, results: e.results } : { named: e.named }]));
  else delete parsed[TESTS_KEY];
  return parsed;
};

/** Name tests in a parsed check file: each id's list becomes exactly these names (an empty list names none and drops
    the entry). A result is kept while its test is still named and dropped with its name. No check is read or changed. */
export function nameTests(parsed, namesById) {
  const entries = entriesOf(parsed);
  for (const [id, list] of Object.entries(obj(namesById) ? namesById : {})) {
    if (!id.startsWith("§")) continue;
    const named = namesOf(list), keep = new Set(named);
    entries.set(id, { named, results: (entries.get(id)?.results ?? []).filter((r) => keep.has(r.test)) });
  }
  return put(parsed, entries);
}

/** Record what a trusted runner observed, in a parsed check file: `{ revision, day, results: [{ id, test, state }] }`.
    Only a named test takes a result (one per test, the newest replacing the last); a result for a test the promise does
    not name, with a state that is not passing or failed, or under a revision or day that is not one, is refused and
    reported, never stored. No check is read or changed. → { recorded: [{id, test, state}], refused: [{id, test, reason}] } */
export function recordResults(parsed, run) {
  const recorded = [], refused = [];
  const revision = revisionOf(run?.revision), day = dayOf(run?.day);
  const entries = entriesOf(parsed);
  for (const r of Array.isArray(run?.results) ? run.results : []) {
    const id = obj(r) && typeof r.id === "string" ? r.id : null, test = obj(r) ? testNameOf(r.test) : null;
    const refuse = (reason) => refused.push({ id, test: obj(r) && typeof r.test === "string" ? r.test : null, reason });
    if (revision === null) { refuse("no revision"); continue; }
    if (day === null) { refuse("no day"); continue; }
    if (id === null || test === null) { refuse("malformed"); continue; }
    if (!OUTCOMES.has(r.state)) { refuse("not passing or failed"); continue; }
    const e = entries.get(id);
    if (!e || !e.named.includes(test)) { refuse("not named"); continue; }
    e.results = [...e.results.filter((x) => x.test !== test), { test, state: r.state, revision, day }].sort((a, b) => byCodePoint(a.test, b.test));
    recorded.push({ id, test, state: r.state });
  }
  put(parsed, entries);
  return { recorded, refused };
}

/** Drop these ids' named tests from a parsed check file: a promise that is gone names nothing. */
export function dropTests(parsed, ids) {
  const entries = entriesOf(parsed);
  for (const id of ids ?? []) entries.delete(id);
  return put(parsed, entries);
}
