// Named tests: the tests a promise names, every result a trusted runner observed for them, and the one derivation every
// reader shares of what those observations say at the revision being read.
//
// A name is the test's identity to the project's own runner and nothing more: naming one says what shows the behavior,
// not that it ran. A result is an observation, never a current value: it holds only that identity, passing or failed,
// the revision it ran at and the UTC day it ran, and it is kept for good, so a later run never erases an earlier one.
// One test at one revision on one day is one result, and a failure there beats a pass, in any order. It
// is handed in by the trusted runner (the landing and its checks, the merge queue's test run, or the project's own test
// run), which keeps it locally at once; a landing later shares it into the check file. Nothing here runs a
// test, a name or any other text: this module is pure (no file, no shell, no child process) and every name is an inert
// string. Results are evidence of what ran, never a kept check: nothing in checks.mjs's binding reads them.
//
// A record can name tests too. The shared results live only in the check file, beside its own names:
//   { "tests": { "<id>": { "named": [name, …], "results": [{ test, state, revision, day }, …] } }, "<id>": { …check… } }
// `results` holds one observation per test, day and revision, in that order, so the same observations read, derive and
// serialize the same whatever order they were recorded in.
// Node standard library only (nothing is imported at all).

/** The check file's reserved key for named tests: never a promise's id, so no reader takes it for a check. */
export const TESTS_KEY = "tests";
/** What a promise's named tests read as at a revision, in the order the rule decides them. */
export const TEST_STATES = ["none", "failed", "local", "missing", "partial", "stale", "passing"];

const obj = (x) => !!x && typeof x === "object" && !Array.isArray(x);
// UTF-16 comparison would put supplementary characters before some of the BMP.
function byCodePoint(a, b) {
  for (let i = 0; i < a.length && i < b.length;) {
    const x = a.codePointAt(i), y = b.codePointAt(i);
    if (x !== y) return x - y;
    i += x > 0xffff ? 2 : 1;
  }
  return a.length - b.length;
}
const OUTCOMES = new Set(["passing", "failed"]);
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const NAME_MAX = 500;
const REVISION_RE = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
// A single printable line: no control character, line break or separator a reader could take for a second line.
const ONE_LINE = /^[^\u0000-\u001f\u007f-\u009f\u2028\u2029]+$/;

/** A test's name as it is kept and matched: exactly the string given, when it is one printable line of at most 500
    characters with no space around it; anything else is no name (null). A name is never trimmed, folded or otherwise
    made to agree with another: two that differ by one character, a trailing space included, are two tests. */
export function testNameOf(x) {
  return typeof x === "string" && x.length > 0 && x.length <= NAME_MAX && ONE_LINE.test(x) && x === x.trim() ? x : null;
}
/** A revision as it is kept and compared: a whole commit id (40 or 64 lowercase hex characters), else null. A short or
    upper-case id is no revision: two spellings of one commit would never compare equal. */
export const revisionOf = (x) => (typeof x === "string" && REVISION_RE.test(x) ? x : null);
/** A UTC day as it is kept: a real calendar date written YYYY-MM-DD, else null. */
export function dayOf(x) {
  if (typeof x !== "string" || !DAY_RE.test(x)) return null;
  const t = Date.parse(`${x}T00:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === x ? x : null;
}
const namesOf = (list) => [...new Set((Array.isArray(list) ? list : []).map(testNameOf).filter((n) => n !== null))].sort(byCodePoint);
const keyOf = (r) => JSON.stringify([r.test, r.day, r.revision]);
const byObservation = (a, b) => byCodePoint(a.test, b.test) || byCodePoint(a.day, b.day) || byCodePoint(a.revision, b.revision);
/** One well-formed observation, or null: exactly a kept name, passing or failed, a revision and a day. */
function observationOf(r) {
  if (!obj(r)) return null;
  const test = testNameOf(r.test), revision = revisionOf(r.revision), day = dayOf(r.day);
  if (test === null || !OUTCOMES.has(r.state) || revision === null || day === null) return null;
  return { test, state: r.state, revision, day };
}
/** Observations in canonical order, one per test, revision and day: the same three twice is one result, and a failure
    there beats a pass whichever came first. Anything that is not an observation is left out. */
export function observationsOf(list) {
  const seen = new Map();
  for (const raw of Array.isArray(list) ? list : []) {
    const r = observationOf(raw);
    if (!r) continue;
    const had = seen.get(keyOf(r));
    if (!had || (had.state === "passing" && r.state === "failed")) seen.set(keyOf(r), r);
  }
  return [...seen.values()].sort(byObservation);
}

/** A promise's local observations: those its named tests have in the trusted runner's local store that no landing has
    shared into its check file yet. Each reads `local` at the revision it ran, with what it observed there; it is never
    a shared result and never the promise's current state, whatever revision is being read. Only a row the check file
    holds identically (the same test, revision, day and outcome) is already shared and left out: a local failure where
    the check file holds a pass at that key, or the reverse, is a different fact and stays, as local.
    → [{ test, state: "local", observed, revision, day }], in canonical order */
export function localResultsOf(entry, local) {
  const { named, results } = cleanEntry(entry);
  const names = new Set(named), shared = new Map(results.map((r) => [keyOf(r), r.state]));
  return observationsOf(local).filter((r) => names.has(r.test) && shared.get(keyOf(r)) !== r.state)
    .map((r) => ({ test: r.test, state: "local", observed: r.state, revision: r.revision, day: r.day }));
}

/** One promise's entry as a reader may trust it: its names (deduped, code-point order) and every well-formed
    observation it keeps, each once, in canonical order. An observation of a test the promise no longer names is still
    history and stays. Anything malformed is dropped, never repaired: a broken result reads as no result. */
export function cleanEntry(raw) {
  return obj(raw) ? { named: namesOf(raw.named), results: observationsOf(raw.results) } : { named: [], results: [] };
}

/** Every promise's named tests one parsed check file keeps. → [[id, {named, results}], …]: each id that names a test
    or keeps an observation. */
export function testsIn(parsed) {
  const t = obj(parsed) ? parsed[TESTS_KEY] : undefined;
  if (!obj(t)) return [];
  const out = [];
  for (const id of Object.keys(t).sort(byCodePoint)) {
    if (!id.startsWith("§")) continue;
    const e = cleanEntry(t[id]);
    if (e.named.length || e.results.length) out.push([id, e]);
  }
  return out;
}

/** Read each promise's record and check-file names together. Never derive a result from a record,
    nor change the names or results in the check-file map. */
export function withRecordTests(tests, records) {
  const out = new Map();
  for (const [id, { named, results }] of tests) out.set(id, { named: namesOf(named), results });
  for (const [id, rec] of records instanceof Map ? records : Object.entries(records ?? {})) {
    if (!Array.isArray(rec?.tests) || !rec.tests.length) continue;
    const entry = out.get(id);
    const named = namesOf([...(entry?.named ?? []), ...rec.tests]);
    if (named.length) out.set(id, { named, results: entry?.results ?? [] });
  }
  return out;
}

/** A promise's named tests and every observation kept for it: always an object. */
export function namedTestsOf(tests, id) {
  const e = tests?.get?.(id);
  return e ? cleanEntry(e) : { named: [], results: [] };
}

/** Every test a spec's promises name, each once, in code-point order: what a project's runner is asked to run. */
export function namedTestList(tests) {
  const out = new Set();
  for (const e of tests?.values?.() ?? []) for (const n of cleanEntry(e).named) out.add(n);
  return [...out].sort(byCodePoint);
}

/** A promise's observations dated inside a period of UTC days: `from` on (inclusive), before `before` (exclusive);
    either bound may be left out. A day that isn't one bounds nothing. → the observations, in canonical order. */
export function resultsBetween(entry, { from, before } = {}) {
  const lo = dayOf(from), hi = dayOf(before);
  return cleanEntry(entry).results.filter((r) => (lo === null || r.day >= lo) && (hi === null || r.day < hi));
}

// What one test's observations at one revision say: failed when any day's result there failed, whatever order they
// were recorded in; its day is the newest day that outcome was seen.
function outcomeAt(observations) {
  const failed = observations.filter((r) => r.state === "failed");
  const of = failed.length ? failed : observations;
  return { state: failed.length ? "failed" : "passing", day: of.map((r) => r.day).sort(byCodePoint).at(-1) };
}

/** What a promise's named tests say at the revision being read: the one derivation the CLI and a host both call.
    Per test: observations at this revision read `failed` when any of them failed, else `passing`; with none at this
    revision but some at another, the test reads `stale` and names the revision of its newest observation (with
    `observed`, what that revision's observations say by the same rule: never the state to show); with none at all it
    reads `missing`. Days order observations, not revisions: when the newest day holds runs at more than one revision,
    one that failed is named, else the first in code-point order, so the answer never depends on recording order.
    For the promise, in this order: no named test → `none` (no tests linked); any failure at this revision → `failed`;
    no named test has an observation → `missing`; some have and some don't → `partial`; every one has but any only at
    another revision → `stale`; otherwise `passing`. A missing or stale result never reads passing, and an unknown
    revision (null) makes every observation stale.
    `local` (optional): the trusted runner's local observations. They never make a test passing, failed, stale or
    present: what is shared decides those. But a failure beats a pass across the two stores as within one: where the
    shared results read passing at this revision and a local observation at this same revision failed, the test reads
    `local` (with `observed: "failed"`), never passing, and the promise reads `local` after `failed` in the order
    above: its tests are not all passing, and the failure is still only a local one.
    → { state, tests: [{ test, state, revision?, day?, observed? }] } */
export function testStateAt(entry, revision, local) {
  const { named, results } = cleanEntry(entry);
  const at = revisionOf(revision);
  const unshared = at === null || !local ? [] : observationsOf(local).filter((r) => r.revision === at && r.state === "failed");
  const tests = named.map((test) => {
    const mine = results.filter((r) => r.test === test);
    if (!mine.length) return { test, state: "missing" };
    const here = at === null ? [] : mine.filter((r) => r.revision === at);
    if (here.length) {
      const o = outcomeAt(here);
      const localFailure = o.state === "passing" ? unshared.filter((r) => r.test === test).map((r) => r.day).sort(byCodePoint).at(-1) : undefined;
      if (localFailure) return { test, state: "local", revision: at, day: localFailure, observed: "failed" };
      return { test, state: o.state, revision: at, day: o.day };
    }
    const newest = mine.map((r) => r.day).sort(byCodePoint).at(-1);
    const candidates = [...new Set(mine.filter((r) => r.day === newest).map((r) => r.revision))].sort(byCodePoint)
      .map((rev) => ({ rev, ...outcomeAt(mine.filter((r) => r.revision === rev)) }));
    const pick = candidates.find((c) => c.state === "failed") ?? candidates[0];
    return { test, state: "stale", revision: pick.rev, day: newest, observed: pick.state };
  });
  const has = (s) => tests.some((t) => t.state === s);
  const state = !tests.length ? "none"
    : has("failed") ? "failed"
    : has("local") ? "local"
    : tests.every((t) => t.state === "missing") ? "missing"
    : has("missing") ? "partial"
    : has("stale") ? "stale"
    : "passing";
  return { state, tests };
}

/** That reading as a line prints it: "tests passing", "tests failed", "tests stale (ran at 1a2b3c4)", "tests missing",
    "tests partial", "no tests linked", "tests failed locally (not shared)". A stale reading names each revision its
    results ran at, shortened. */
export function testsText(reading) {
  const state = reading?.state ?? "none";
  if (state === "none") return "no tests linked";
  if (state === "local") return "tests failed locally (not shared)";
  if (state !== "stale") return `tests ${state}`;
  const revs = [...new Set((reading.tests ?? []).filter((t) => t.state === "stale").map((t) => shortRevision(t.revision)))];
  return `tests stale (ran at ${revs.join(", ")})`;
}
/** A revision shortened for a line: its first seven characters. */
export const shortRevision = (r) => String(r).slice(0, 7);

// ---------------------------------------------------------------- writing (on a parsed check file; checks.mjs serializes)

const entriesOf = (parsed) => new Map(testsIn(parsed));
const put = (parsed, entries) => {
  const kept = [...entries].filter(([, e]) => e.named.length || e.results.length).sort(([a], [b]) => byCodePoint(a, b));
  if (kept.length) parsed[TESTS_KEY] = Object.fromEntries(kept.map(([id, e]) => [id, e.results.length ? { named: e.named, results: e.results } : { named: e.named }]));
  else delete parsed[TESTS_KEY];
  return parsed;
};

/** Name tests in a parsed check file: each id's list becomes exactly these names (an empty list names none). Every
    observation already kept stays, a no longer named test's included: naming changes what is shown, never what ran.
    No check is read or changed. */
export function nameTests(parsed, namesById) {
  const entries = entriesOf(parsed);
  for (const [id, list] of Object.entries(obj(namesById) ? namesById : {})) {
    if (!id.startsWith("§")) continue;
    entries.set(id, { named: namesOf(list), results: entries.get(id)?.results ?? [] });
  }
  return put(parsed, entries);
}

/** Record what a trusted runner observed, in a parsed check file: `[{ test, state, revision, day, id? }]`, or one run
    as `{ revision, day, results: [{ test, state, id? }] }` (a result's own revision or day wins over the run's).
    Each result is added to the history of every promise in the file that names its test (with `id`, of that promise
    only); nothing already kept is dropped, the same test, revision and day twice is one result, and a failure there
    replaces a pass (never the reverse). A result with `id`
    whose promise does not name the test, with a state that is not passing or failed, or under a revision or day that
    is not one, is refused and reported, never stored. No check is read or changed.
    → { recorded: [{id, test, state}] (each new observation), refused: [{id, test, reason}], matched: [test, …] } */
export function recordResults(parsed, run) {
  const recorded = [], refused = [], matched = new Set();
  const entries = entriesOf(parsed);
  for (const r of Array.isArray(run) ? run : Array.isArray(run?.results) ? run.results : []) {
    const revision = revisionOf(obj(r) && r.revision !== undefined ? r.revision : run?.revision), day = dayOf(obj(r) && r.day !== undefined ? r.day : run?.day);
    const hasId = obj(r) && r.id !== undefined && r.id !== null;
    const id = hasId && typeof r.id === "string" && r.id.startsWith("§") ? r.id : null, test = obj(r) ? testNameOf(r.test) : null;
    const refuse = (reason) => refused.push({ id: hasId && typeof r.id === "string" ? r.id : null, test: obj(r) && typeof r.test === "string" ? r.test : null, reason });
    if (revision === null) { refuse("no revision"); continue; }
    if (day === null) { refuse("no day"); continue; }
    if (test === null || (hasId && id === null)) { refuse("malformed"); continue; }
    if (!OUTCOMES.has(r.state)) { refuse("not passing or failed"); continue; }
    const targets = id !== null ? (entries.get(id)?.named.includes(test) ? [id] : []) : [...entries].filter(([, e]) => e.named.includes(test)).map(([k]) => k);
    if (id !== null && !targets.length) { refuse("not named"); continue; }
    for (const target of targets) {
      matched.add(test);
      const e = entries.get(target), next = observationsOf([...e.results, { test, state: r.state, revision, day }]);
      if (JSON.stringify(next) === JSON.stringify(e.results)) continue;
      e.results = next;
      recorded.push({ id: target, test, state: r.state });
    }
  }
  put(parsed, entries);
  return { recorded, refused, matched: [...matched].sort(byCodePoint) };
}

/** Why a runner's batch can't be recorded as it stands, entry by entry: `[{ index, test, reason }]`, empty when every
    entry is one observation (an exact test name, passing or failed, a whole revision, a real day). A caller that must
    take a batch whole or not at all asks this before it writes anything. Whether a promise names the test is not
    asked here: a test nobody names is reported by the recording (`matched`), never an error. */
export function resultProblems(run) {
  const list = Array.isArray(run) ? run : Array.isArray(run?.results) ? run.results : null;
  if (list === null) return [{ index: -1, test: null, reason: "not a list of results" }];
  const out = [];
  list.forEach((r, index) => {
    const test = obj(r) && typeof r.test === "string" ? r.test : null;
    const bad = (reason) => out.push({ index, test, reason });
    if (!obj(r)) return bad("malformed");
    if (test === null || testNameOf(test) !== test) return bad("no exact test name");
    if (!OUTCOMES.has(r.state)) return bad("not passing or failed");
    if (revisionOf(r.revision !== undefined ? r.revision : run?.revision) === null) return bad("no revision");
    if (dayOf(r.day !== undefined ? r.day : run?.day) === null) return bad("no day");
    if (r.id !== undefined && r.id !== null && !(typeof r.id === "string" && r.id.startsWith("§"))) return bad("malformed");
  });
  return out;
}

/** Drop these ids' named tests and observations from a parsed check file: a promise that is gone keeps nothing. */
export function dropTests(parsed, ids) {
  const entries = entriesOf(parsed);
  for (const id of ids ?? []) entries.delete(id);
  return put(parsed, entries);
}
