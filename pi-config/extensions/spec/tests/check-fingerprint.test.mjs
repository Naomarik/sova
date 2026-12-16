// The kept check's record fingerprint covers a record's behavior and leaves out only its decision history, while a
// draft's evidence still binds the whole record. The two are different fingerprints on purpose: recording, replacing or
// re-arguing a decision moves the evidence and never the check; a behavior edit moves both. And a landing that writes a
// check for one promise keeps every other promise's check, named tests and observed results as they were.
// Node stdlib only; the fixtures use the git CLI on throwaway projects.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { canonBehavior, canonRecord } from "../core/layout.mjs";
import { bindingOf, checkMarkOf, readCheckFile, readChecks, readNamedTests, recordResultsInCheckFile, testStateAt, writeCheckFile } from "../core/checks.mjs";
import { writeSpec } from "./spec-fixture.mjs";

const sha = (s) => createHash("sha256").update(s).digest("hex");
const decision = (n, more = {}) => ({ id: `dec_153e3df9-1323-4c62-9882-83000000000${n}`, statement: `Decision ${n}`, recordedBy: "writer", at: "2026-12-04", ...more });

// ---------------------------------------------------------------- the fingerprint itself

const REC = { kind: "behavior", authority: "accepted", requires: ["§g/dep"], code: ["src/build.ts"], evidence: "reviewed" };
const WORDS = "A build runs once per commit.";
// What a tool from before `decisions` existed wrote for REC and WORDS: the sha256 of the record's JSON with its keys
// sorted, and of the words. Literals, so no function under test can agree with itself.
const OLD_RECORD_SHA = "60fc842be78dfec4591091a314ff188709350baa9ba0b1c04d297c6465492c97";
const OLD_WORDS_SHA = "659d29fbe947aa0517ec62c49842e0a681723325ed28950ff420e2f6d585ca44";
const OLD_CHECK = { by: "checker", at: "2026-11-02T08:00:00.000Z", commit: "c".repeat(40), recordSha: OLD_RECORD_SHA, wordsSha256: OLD_WORDS_SHA, files: [{ path: "src/build.ts", state: "present", sha256: "a".repeat(64) }], note: "read it" };
const markOf = (rec, words = WORDS) => checkMarkOf(new Map([["§g.dep/build", OLD_CHECK]]), "§g.dep/build", rec, words);
const CHECKED = { check: "checked", at: "2026-11-02", by: "checker" };

test("check-fingerprint: a record with no decisions fingerprints byte for byte as the whole record, so no kept check moves", () => {
  const records = [
    REC,
    { kind: "surface", authority: "accepted" },
    { kind: "behavior", authority: "migrated", code: [], requires: [], agreed: { by: "M", at: "2026-01-01", source: "ref" }, embeds: ["§g/dep"], evidence: "verified" },
    { kind: "note", about: ["§g/dep"], nested: { decisions: [decision(1)], z: 1, a: [{ decisions: "kept" }] } },
    {}, null, undefined,
  ];
  for (const rec of records) assert.equal(canonBehavior(rec), canonRecord(rec), JSON.stringify(rec));
  assert.equal(sha(canonBehavior(REC)), OLD_RECORD_SHA, "the bytes an older tool hashed");
  assert.deepEqual(bindingOf(REC, WORDS), { recordSha: OLD_RECORD_SHA, recordShas: [OLD_RECORD_SHA, OLD_RECORD_SHA], wordsSha256: OLD_WORDS_SHA });
  // The two differ only when the record carries `decisions`, and then by exactly that field.
  for (const rec of records.filter((r) => r && typeof r === "object")) {
    const decided = { ...rec, decisions: [decision(1)] };
    assert.notEqual(canonBehavior(decided), canonRecord(decided), "the whole-record text still covers the decisions");
    assert.equal(canonBehavior(decided), canonRecord(rec), "the behavior text is the record without them");
  }
  // Only the record's own list is left out: a field that merely contains the word is behavior like any other.
  const inner = { kind: "note", nested: { decisions: [decision(1)] } };
  assert.notEqual(canonBehavior(inner), canonBehavior({ kind: "note", nested: { decisions: [decision(2)] } }));
});

test("check-fingerprint: only the kept behavior ignores top-level tests and decisions", () => {
  const rec = { ...REC, decisions: [decision(1)], tests: ["a", "b"] };
  for (const edit of [{ tests: ["b", "a"] }, { tests: ["a"] }, { decisions: [decision(2)] }]) {
    const changed = { ...rec, ...edit };
    assert.notEqual(canonRecord(changed), canonRecord(rec));
    assert.equal(canonBehavior(changed), canonRecord(REC));
    assert.deepEqual(markOf(changed), CHECKED);
  }
  assert.notEqual(canonBehavior({ ...rec, nested: { tests: [] } }), canonBehavior({ ...rec, nested: {} }));
});

test("check-fingerprint: whole-record checks with and without tests require matching behavior, decisions and words", () => {
  const decided = { ...REC, decisions: [decision(1)] };
  for (const rec of [decided, { ...decided, tests: ["a"] }]) {
    const recordSha = sha(canonRecord(rec));
    const check = { ...OLD_CHECK, recordSha };
    const mark = (record, words = WORDS, entry = check) => checkMarkOf(new Map([[B, entry]]), B, record, words);
    assert.deepEqual(bindingOf(rec, WORDS).recordShas, [OLD_RECORD_SHA, recordSha]);
    assert.deepEqual(mark(rec), CHECKED);
    for (const edit of [{ tests: ["a", "b"] }, { decisions: [decision(2)] }, { code: [] }])
      assert.equal(mark({ ...rec, ...edit }).check, "unchecked");
    assert.equal(mark(rec, WORDS + "!").check, "unchecked");
    assert.equal(mark(rec, WORDS, { ...check, recordSha: sha("forged") }).check, "unchecked");
    if (rec.tests) for (const field of ["decisions", "tests"]) {
      const partial = { ...rec };
      delete partial[field];
      assert.equal(mark(rec, WORDS, { ...check, recordSha: sha(canonRecord(partial)) }).check, "unchecked", `omitting only ${field}`);
    }
  }
});

test("check-fingerprint: a check written before decisions existed still binds the same record and words", () => {
  assert.deepEqual(markOf(REC), CHECKED);
  // Recording a decision, replacing it and re-arguing it: the check binds through all three.
  const first = decision(1, { ask: "How often?", chosenOption: "Once", basis: "stated", by: "M" });
  const replaced = [first, decision(2, { supersedes: first.id, reason: "Twice was wasteful." })];
  const reargued = [first, { ...replaced[1], reason: "Once is enough: the build is deterministic." }];
  for (const decisions of [[first], replaced, reargued]) {
    const rec = { ...REC, decisions };
    assert.deepEqual(markOf(rec), CHECKED, JSON.stringify(decisions.map((d) => d.id)));
    assert.equal(bindingOf(rec, WORDS).recordSha, OLD_RECORD_SHA);
  }
  // Key order is not behavior either.
  assert.deepEqual(markOf(Object.fromEntries(Object.entries({ ...REC, decisions: [first] }).reverse())), CHECKED);
});

test("check-fingerprint: a behavior edit changes the fingerprint — each field, the code, the links, the labels and the words", () => {
  const edits = {
    kind: { ...REC, kind: "surface" },
    "label (authority)": { ...REC, authority: "migrated" },
    "label (evidence)": { ...REC, evidence: "verified" },
    "links (requires)": { ...REC, requires: ["§g/dep", "§g/other"] },
    "links removed": { ...REC, requires: [] },
    code: { ...REC, code: ["src/build.ts", "src/cache.ts"] },
    "another field (agreed)": { ...REC, agreed: { by: "M", at: "2026-12-01", source: "ref" } },
    "another field (embeds)": { ...REC, embeds: ["§g/dep"] },
    "a field dropped": (({ evidence: _e, ...rest }) => rest)(REC),
  };
  const seen = new Set([OLD_RECORD_SHA]);
  for (const [what, rec] of Object.entries(edits)) {
    const fp = bindingOf(rec, WORDS).recordSha;
    assert.ok(!seen.has(fp), `${what}: a fingerprint of its own`);
    seen.add(fp);
    assert.deepEqual(markOf(rec), { check: "unchecked" }, what);
    // A decision recorded with the edit does not hide it.
    assert.equal(bindingOf({ ...rec, decisions: [decision(1)] }, WORDS).recordSha, fp, `${what}: the same with a decision beside it`);
    assert.deepEqual(markOf({ ...rec, decisions: [decision(1)] }), { check: "unchecked" }, what);
  }
  assert.deepEqual(markOf(REC, "A build runs twice per commit."), { check: "unchecked" }, "the words");
  assert.notEqual(bindingOf(REC, "A build runs twice per commit.").wordsSha256, OLD_WORDS_SHA);
  // All of it in one edit, decisions included: unchecked, and the fingerprint is the bundled record's own.
  const bundled = { kind: "behavior", authority: "accepted", requires: [], code: ["src/build.ts", "src/cache.ts"], evidence: "verified", embeds: ["§g/dep"], decisions: [decision(1)] };
  assert.deepEqual(markOf(bundled, "A build runs once per commit and caches its output."), { check: "unchecked" });
  assert.ok(!seen.has(bindingOf(bundled, WORDS).recordSha));
});

// ---------------------------------------------------------------- at the draft and landing boundary

const A = "§g/dep", B = "§g.dep/build";
const SPEC = ".sova/spec", DRAFT = `${SPEC}/drafts/d/spec`, RECORDS = "claims/g/dep.json", PROSE = "claims/g/dep.md", CHECKS = `${SPEC}/checks/g/dep.json`;
const ORIGINAL = { [A]: { kind: "surface", authority: "accepted", code: ["build.js"], requires: [B] }, [B]: { kind: "behavior", authority: "accepted", code: ["build.js"], requires: [] } };
const words = (a, b) => `# ${A} — Dependency\n\n${a}\n\n## ${B} — Build\n\n${b}\n`;
const TEST_A = "tests/dep.test.js", TEST_B = "tests/build.test.js > runs once";

/** A committed project with two promises in one record file, a draft `d`, and the two tools run on it. */
function project(t) {
  const tmp = mkdtempSync(join(tmpdir(), "spec-check-fingerprint-")), root = join(tmp, "root");
  t.after(() => rmSync(tmp, { recursive: true, force: true }));
  mkdirSync(root);
  const env = { HOME: tmp, XDG_CONFIG_HOME: tmp, PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: "1" };
  const git = (...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.test", "-c", "commit.gpgsign=false", ...args], { cwd: root, env, encoding: "utf8" }).trim();
  const put = (rel, text) => writeFileSync(join(root, rel), typeof text === "string" ? text : JSON.stringify(text, null, 2) + "\n");
  const read = (rel) => readFileSync(join(root, rel), "utf8");
  const invoke = (script, args) => {
    const r = spawnSync(process.execPath, [fileURLToPath(new URL(`../core/${script}.mjs`, import.meta.url)), ...args, "--root", root, "--json"], { cwd: root, env, encoding: "utf8" });
    assert.ok(r.stdout, r.stderr);
    const j = JSON.parse(r.stdout);
    assert.equal(r.status, j.exit, r.stderr);
    return j;
  };
  const draft = (...args) => invoke("sova-spec-draft", args);
  const run = (...args) => { const r = draft(...args); assert.equal(r.exit, 0, JSON.stringify(r.findings ?? r)); return r; };
  const core = (...args) => invoke("sova-spec", args);
  const note = (id, ...more) => run("evidence", "d", "--id", id, "--note", "--by", "writer", "--verification", "read it against the file", "--write", ...more);
  const decide = (id, d) => run("decision", "d", "--id", id, "--decision", JSON.stringify(d), "--write").decision;
  const LAND = ["land", "--commit", "HEAD", "--by", "checker", "--verification", "landed for the test"];
  writeSpec(root, { layout: 2, records: ORIGINAL, claims: { "g/dep.md": words("First surface.", "First build.") } });
  put("build.js", "");
  git("init", "-q"); git("add", "."); git("commit", "-qm", "base");
  run("new", "d", "--write");
  const head = git("rev-parse", "HEAD");
  /** Both promises reworded, noted with a named test each, and landed; then a result observed for each, put in the
      check file the way the trusted runner's record is: through the recording function, never by a draft or a note. */
  const landedWithResults = () => {
    put(`${DRAFT}/${PROSE}`, words("Second surface.", "Second build."));
    note(A, "--test", TEST_A); note(B, "--test", TEST_B);
    assert.deepEqual(run(...LAND, "--write").checks.map((c) => c.id).sort(), [B, A].sort());
    const observed = recordResultsInCheckFile(readCheckFile(root, CHECKS).toString("utf8"), { revision: head, day: "2026-12-10", results: [{ test: TEST_A, state: "passing" }, { test: TEST_B, state: "failed" }] });
    assert.deepEqual(observed.recorded.map((r) => r.id), [A, B]);
    writeCheckFile(root, CHECKS, observed.text);
    return { checks: readChecks(root), tests: readNamedTests(root), bytes: read(CHECKS) };
  };
  const stale = (r) => (r.findings ?? []).filter((f) => f.code === "verification-stale").map((f) => f.id ?? /§\S+/.exec(f.message)?.[0]);
  return { root, head, put, read, draft, run, core, note, decide, LAND, landedWithResults, stale };
}

test("check-fingerprint: changing only a decision's reason after its note invalidates the evidence while the kept check still binds", (t) => {
  const { root, put, read, draft, core, note, decide, LAND, landedWithResults, stale } = project(t);
  const kept = landedWithResults();
  const recorded = decide(A, { statement: "Ship the dependency weekly", recordedBy: "writer", reason: "Weekly matches the release train." });
  note(A);
  const path = `${DRAFT}/${RECORDS}`, proposed = JSON.parse(read(path)), text = core("read", A).items[0].text;
  // Before the tamper both hold: the evidence is current, and the check binds the record with its new decision.
  assert.deepEqual(stale(draft(...LAND)), [], "the note binds the record it was recorded on");
  assert.equal(checkMarkOf(kept.checks, A, proposed[A], text).check, "checked");
  // The tamper: one decision's reason, nothing else.
  const tampered = { ...proposed, [A]: { ...proposed[A], decisions: [{ ...recorded, reason: "Weekly is what we always did." }] } };
  put(path, tampered);
  assert.equal(canonBehavior(tampered[A]), canonBehavior(proposed[A]), "no behavior of the record changed");
  // One moves…
  const refused = draft(...LAND, "--write");
  assert.notEqual(refused.exit, 0);
  assert.deepEqual(stale(refused), [A], "the evidence no longer binds: it covers the whole record, the reason included");
  assert.equal(read(CHECKS), kept.bytes, "and the refused landing wrote nothing beside the records");
  // …and the other does not.
  assert.equal(checkMarkOf(kept.checks, A, tampered[A], text).check, "checked", "the kept check binds the behavior, which the reason is not");
  assert.equal(bindingOf(tampered[A], text).recordSha, kept.checks.get(A).recordSha);
  assert.deepEqual(readNamedTests(root).get(A), kept.tests.get(A), "its named test and observed result are where they were");
  // A behavior edit to the same record moves both, so the check's stillness above is not blindness.
  const edited = { ...proposed, [A]: { ...proposed[A], requires: [] } };
  put(path, edited);
  assert.deepEqual(stale(draft(...LAND)), [A]);
  assert.equal(checkMarkOf(kept.checks, A, edited[A], text).check, "unchecked");
});

test("check-fingerprint: a mixed landing in one file — the decision-only promise keeps its check and results, the changed one gets a fresh check and keeps its results", (t) => {
  const { root, head, put, read, run, core, note, decide, LAND, landedWithResults } = project(t);
  const kept = landedWithResults();
  // A: a decision and nothing else. B: new words (a behavior change) with a decision beside them.
  decide(A, { statement: "Ship the dependency weekly", recordedBy: "writer" });
  put(`${DRAFT}/${PROSE}`, words("Second surface.", "Third build."));
  decide(B, { statement: "Build a third way", recordedBy: "writer" });
  note(A); note(B);
  const landed = run(...LAND, "--write");
  assert.deepEqual(landed.checks.map((c) => c.id), [B], "only the promise whose behavior changed is checked again");
  const now = readChecks(root), tests = readNamedTests(root);
  assert.deepEqual(now.get(A), kept.checks.get(A), "the decision-only promise keeps the check it had, field for field");
  assert.notDeepEqual(now.get(B), kept.checks.get(B));
  assert.notEqual(now.get(B).wordsSha256, kept.checks.get(B).wordsSha256, "the changed promise's check binds its new words");
  for (const id of [A, B]) {
    const passage = core("read", id).items[0];
    assert.equal(passage.marks.check, "checked", `${id} reads checked`);
    assert.equal(passage.decisions.length, 1, `${id} carries its decision`);
    assert.deepEqual(tests.get(id), kept.tests.get(id), `${id}: named tests and every observed result as they were`);
  }
  assert.equal(testStateAt(tests.get(A), head).state, "passing");
  assert.equal(testStateAt(tests.get(B), head).state, "failed", "the fresh check did not clear the failure observed before it");
  assert.deepEqual(JSON.parse(read(CHECKS)).tests, JSON.parse(kept.bytes).tests);
});

test("check-fingerprint: a decision-only promotion writes no check and leaves the check file byte for byte", (t) => {
  const { root, read, run, core, note, decide, LAND, landedWithResults } = project(t);
  const kept = landedWithResults();
  const first = decide(A, { statement: "Ship the dependency weekly", recordedBy: "writer" });
  note(A);
  assert.deepEqual(run(...LAND, "--write").checks, [], "a decision is history: nothing was verified, so no check is written");
  assert.equal(read(CHECKS), kept.bytes);
  // Replacing the decision later is the same.
  decide(A, { statement: "Ship the dependency daily", recordedBy: "writer", supersedes: first.id, reason: "Weekly was too slow." });
  note(A);
  assert.deepEqual(run(...LAND, "--write").checks, []);
  assert.equal(read(CHECKS), kept.bytes);
  const passage = core("read", A).items[0];
  assert.deepEqual([passage.decisions.length, passage.decisionsReplaced], [1, 1], "the read gives the decision that stands and counts the other");
  assert.equal(core("read", A, "--history").items[0].decisions.length, 2, "both decisions are official, the replaced one still listed");
  assert.equal(passage.marks.check, "checked", "and the promise still reads checked by its old check");
  assert.deepEqual(readNamedTests(root), kept.tests);
});

test("check-fingerprint: a tests-only promotion keeps a whole-record check byte for byte, not re-certified", (t) => {
  const { put, read, core, draft, run, note, LAND } = project(t);
  const records = { ...ORIGINAL, [A]: { ...ORIGINAL[A], decisions: [decision(1)], tests: [TEST_A] } };
  put(`${DRAFT}/${RECORDS}`, records);
  put(`${DRAFT}/${PROSE}`, words("Second surface.", "First build."));
  note(A);
  run(...LAND, "--write");
  // The earlier writer checked the whole record, including its lists, and wrote no named-test key.
  const check = { ...JSON.parse(read(CHECKS))[A], recordSha: sha(canonRecord(records[A])) };
  put(CHECKS, { [A]: check });
  const before = read(CHECKS);
  assert.equal(core("read", A).items[0].marks.check, "checked");
  records[A].tests.push(TEST_B);
  put(`${DRAFT}/${RECORDS}`, records);
  const refused = draft("evidence", "d", "--id", A, "--by", "writer", "--verification", "names only", "--doc-only", "--write");
  assert.equal(refused.findings[0].code, "doc-only-refused");
  assert.equal(read(CHECKS), before);
  note(A);
  assert.deepEqual(run(...LAND, "--write").checks, []);
  assert.equal(read(CHECKS), before);
  assert.deepEqual(JSON.parse(read(`${SPEC}/${RECORDS}`))[A].tests, [TEST_A, TEST_B]);
  assert.equal(core("read", A).items[0].marks.check, "unchecked");
});

test("check-fingerprint: a landing keeps the record's tests and adds them to both saved and note names", (t) => {
  const { root, put, read, run, note, LAND, landedWithResults } = project(t);
  const kept = landedWithResults();
  const rec = { ...ORIGINAL[A], tests: [TEST_B, "record"] };
  put(`${DRAFT}/${RECORDS}`, { ...ORIGINAL, [A]: rec });
  put(`${DRAFT}/${PROSE}`, words("Another surface.", "Second build."));
  note(A, "--test", TEST_B, "--test", "note");
  assert.deepEqual(run(...LAND, "--write").checks.map((c) => c.id), [A]);
  assert.deepEqual(JSON.parse(read(`${SPEC}/${RECORDS}`))[A].tests, rec.tests);
  assert.deepEqual(readNamedTests(root).get(A), { named: ["note", "record", TEST_A, TEST_B].sort(), results: kept.tests.get(A).results });
  assert.equal(readChecks(root).get(A).recordSha, sha(canonBehavior(rec)));
});

test("check-fingerprint: a checks-only landing keeps every named test and observed result in the file", (t) => {
  const { root, head, put, read, run, note, LAND, landedWithResults } = project(t);
  const kept = landedWithResults();
  // Only B's words change: the landing writes B's check and has nothing to say about tests.
  put(`${DRAFT}/${PROSE}`, words("Second surface.", "Fourth build."));
  note(B);
  assert.deepEqual(run(...LAND, "--write").checks.map((c) => c.id), [B], "the landing wrote B's check and no other");
  assert.notEqual(readChecks(root).get(B).wordsSha256, kept.checks.get(B).wordsSha256, "a check for the new words");
  assert.deepEqual(readChecks(root).get(A), kept.checks.get(A), "the neighbour in the same file keeps the check it had");
  assert.deepEqual(readNamedTests(root), kept.tests, "names and results of both promises survive the new check");
  assert.deepEqual(JSON.parse(read(CHECKS)).tests, JSON.parse(kept.bytes).tests);
  assert.equal(testStateAt(readNamedTests(root).get(B), head).state, "failed", "a new check is not a new result");
});
