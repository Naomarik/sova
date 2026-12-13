// Decisions are history, never verification. Exercise the real draft and landing boundary on
// disposable projects. The runner input is data, including when a test name looks like a command.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { decisionsOf, decisionsProblem } from "../core/fields.mjs";
import { readSpecFs } from "../core/layout.mjs";
import { checkMarkOf, readChecks, readNamedTests } from "../core/checks.mjs";
import { writeSpec } from "./spec-fixture.mjs";

const A = "§g/dep", B = "§g.dep/build", N = "§g.dep/note";
const first = { id: "dec_153e3df9-1323-4c62-9882-833d10928381", statement: "Build weekly", ask: "When?", chosenOption: "Weekly", by: "M", recordedBy: "agent", basis: "stated", at: "2026-02-01T00:00:00Z" };
const direct = { statement: "Use stable inputs", recordedBy: "writer" };
const code = ["build.js"];
const original = { [A]: { kind: "surface", authority: "accepted", code, requires: [B] }, [B]: { kind: "behavior", authority: "accepted", code, requires: [] }, [N]: { kind: "note", authority: "accepted" } };
const words = (a, b) => `# ${A} — Dependency\n\n${a}\n\n## ${B} — Build\n\n${b}\n\n## ${N} — Note\n\nA note.\n`;
const initial = words("First surface.", "First build.");
const spec = ".sova/spec", draftSpec = `${spec}/drafts/d/spec`, records = "claims/g/dep.json", prose = "claims/g/dep.md";
function project(t, claims = original) {
  const tmp = mkdtempSync(join(tmpdir(), "decision-")), root = join(tmp, "root");
  t.after(() => rmSync(tmp, { recursive: true, force: true }));
  mkdirSync(root);
  const env = { HOME: tmp, PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: "1" };
  const git = (...args) => execFileSync("git", ["-c", "user.name=test", "-c", "user.email=test@example.test", ...args], { cwd: root, env, encoding: "utf8" }).trim();
  const put = (rel, text) => writeFileSync(join(root, rel), typeof text === "string" ? text : JSON.stringify(text, null, 2) + "\n");
  const read = (rel) => readFileSync(join(root, rel), "utf8");
  const invoke = (script, args) => {
    const path = fileURLToPath(new URL(`../core/${script}.mjs`, import.meta.url));
    const r = spawnSync(process.execPath, [path, ...args, "--root", root, "--json"], { cwd: root, env, encoding: "utf8" });
    assert.ok(r.stdout, r.stderr);
    const j = JSON.parse(r.stdout);
    assert.equal(r.status, j.exit, r.stderr);
    return j;
  };
  const draft = (...args) => invoke("sova-spec-draft", args);
  const run = (...args) => { const result = draft(...args); assert.equal(result.exit, 0, JSON.stringify(result)); return result; };
  const core = (...args) => invoke("sova-spec", args);
  const note = (id, ...more) => run("evidence", "d", "--id", id, "--note", "--by", "writer", "--verification", "read", "--write", ...more);
  const land = ["land", "--commit", "HEAD", "--by", "runner", "--verification", "verified", "--write"];
  writeSpec(root, { layout: 2, records: claims, claims: { "g/dep.md": initial } });
  put("build.js", "");
  git("init", "-q"); git("add", "."); git("commit", "-qm", "base");
  run("new", "d", "--write");
  return { root, tmp, git, put, read, run, draft, core, note, land };
}
const decide = (id, d) => ["decision", "d", "--id", id, "--decision", JSON.stringify(d), "--write"];
const fromAlign = (id, spec, target, d = first) => ["decision", "d", "--id", id, "--from-align", JSON.stringify({ spec, decision: { ...d, target } }), "--write"];

test("a missing basis reads unknown; no invented field, hidden identifier, non-text value or unsupported basis", () => {
  const rec = (d) => ({ kind: "behavior", decisions: [d] });
  const { basis, ...old } = first;
  assert.deepEqual(decisionsOf(rec(old)), { decisions: [{ ...old, basis: "unknown" }] });
  assert.deepEqual(decisionsOf(original[A]), {});
  for (const key of ["source", "target", "sessionId", "entryId", "alignmentId", "quote", "transcript", "extra"]) assert.deepEqual(decisionsOf(rec({ ...old, [key]: "private" })), {});
  for (const patch of [{ basis: "automatic" }, { basis: "inferred" }, { rule: "no basis" }, { id: "q1" }, { at: "2026-02-30" }, { recordedBy: "" }, { reason: {} }, { supersedes: first.id }]) assert.ok(decisionsProblem(rec({ ...old, ...patch })));
  assert.equal(decisionsProblem(rec({ ...old, basis: "automatic", rule: "follow policy" })), null);
});

test("only the exact proposed record receives an export; retries, replacements and direct writing use one list", (t) => {
  const { read, put, draft, run, core } = project(t);
  const path = `${draftSpec}/${records}`, md = `${draftSpec}/${prose}`, saved = read(path);
  const unlinked = (...args) => {
    const before = read(path), r = draft(...args);
    assert.equal(r.exit, 1, JSON.stringify(r));
    assert.match(JSON.stringify(r), /decision-unlinked/);
    assert.equal(read(path), before);
  };
  for (const [id, question, target] of [[A], [A, B, A], [A, A, B], [A, B, B], [N, N, N]]) unlinked(...fromAlign(id, question, target));
  const C = "§g.dep/new";
  unlinked(...fromAlign(C, C, C));
  put(path, { [A]: { ...original[A], requires: [] }, [N]: original[N] });
  put(md, initial.replace(/## §g.dep\/build[^]*?(?=## )/, ""));
  unlinked(...fromAlign(B, B, B)); // exists only in base
  put(path, saved); put(md, initial + `\n## ${B} — Ambiguous\n`);
  unlinked(...fromAlign(B, B, B));
  put(path, { ...original, [C]: original[B] }); put(md, initial + `\n## ${C} — New\n\nFresh.\n`);
  const args = fromAlign(C, C, C, { ...first, supersedes: "dec_153e3df9-1323-4c62-9882-833d10928382" });
  assert.equal(run(...args).warnings[0].code, "decision-prior-unlinked");
  assert.equal(run(...args).unchanged, true);
  assert.deepEqual(JSON.parse(read(path))[C].decisions, [first]);
  unlinked(...fromAlign(B, B, B)); // globally unique even across records
  unlinked(...decide(C, { ...direct, basis: "automatic" }));
  const second = run(...decide(C, { ...direct, supersedes: first.id })).decision;
  assert.match(second.id, /^dec_/); assert.ok(Number.isFinite(Date.parse(second.at)));
  assert.deepEqual(second, { id: second.id, at: second.at, ...direct, supersedes: first.id, basis: "unknown" });
  const history = [first, second];
  for (const r of [core("read", C, "--spec", draftSpec).items[0], core("toc", C, "--dir", "out", "--spec", draftSpec).seed,
    core("toc", A, "--dir", "down", "--spec", draftSpec).lines.find((r) => r.id === C), core("where", "build.js", "--spec", draftSpec).lines.find((r) => r.id === C)]) assert.deepEqual(r?.decisions, history);
});

test("an old id cannot move or change historical facts at promotion", (t) => {
  const { put, draft } = project(t, { ...original, [B]: { ...original[B], decisions: [first] } });
  const path = `${draftSpec}/${records}`;
  const refuses = (key) => {
    const r = draft("promote", "d", "--all");
    const refusal = r.refusals.find((x) => x.code === "decision-rewritten");
    assert.ok(refusal?.message.includes(first.id) && refusal.message.includes(key), JSON.stringify(r));
  };
  for (const [key, value] of Object.entries({ statement: "Daily", by: "someone else", basis: "unknown", ask: "New?", recordedBy: "human", at: "2025-01-01", chosenOption: "Daily" })) {
    put(path, { ...original, [B]: { ...original[B], decisions: [{ ...first, [key]: value }] } });
    refuses(key);
  }
  put(path, { [A]: { ...original[A], requires: [], decisions: [first] }, [N]: original[N] });
  put(`${draftSpec}/${prose}`, initial.replace(/## §g.dep\/build[^]*?(?=## )/, ""));
  refuses("record");
});

test("a mixed landing in one file replaces only the behavioral check; evidence still binds every decision fact", (t) => {
  const { root, tmp, put, git, read, run, draft, core, note, land } = project(t);
  const md = `${draftSpec}/${prose}`, path = `${draftSpec}/${records}`, resultPath = join(tmp, "results.json");
  const testA = "touch never-run", testB = "build.test.js";
  const row = { test: testA, state: "passing", revision: git("rev-parse", "HEAD"), day: "2026-03-10" };
  const results = [row, { ...row, test: testB, state: "failed" }, { ...row, test: "not linked" }];
  writeFileSync(resultPath, JSON.stringify(results));
  const withResults = [...land, "--test-results", resultPath];
  put(md, words("Second surface.", "Second build."));
  note(A, "--test", testA); note(B, "--test", testB);
  const r = run(...withResults);
  assert.deepEqual(r.unmatchedTests, { count: 1, examples: ["not linked"] });
  const oldChecks = readChecks(root), oldTests = readNamedTests(root);
  assert.deepEqual(oldTests.get(A).results, [row]); assert.deepEqual(oldTests.get(B).results, [results[1]]);
  assert.equal(existsSync(join(root, "never-run")), false);
  const a = run(...fromAlign(A, A, A)).decision;
  const proposed = JSON.parse(read(path));
  note(A);
  for (const patch of [{ reason: "Changed" }, { basis: "unknown" }, { at: "2026-02-02" }]) {
    put(path, { ...proposed, [A]: { ...proposed[A], decisions: [{ ...a, ...patch }] } });
    assert.ok(draft(...land).findings.some((f) => f.code === "verification-stale"));
    assert.equal(checkMarkOf(oldChecks, A, JSON.parse(read(path))[A], core("read", A).items[0].text).check, "checked");
  }
  put(path, proposed); put(md, words("Second surface.", "Third build."));
  run(...decide(B, direct));
  note(B, "--test", "another test");
  const mixed = run(...land);
  assert.deepEqual(mixed.checks.map((c) => c.id), [B]);
  assert.deepEqual(readChecks(root).get(A), oldChecks.get(A));
  assert.notDeepEqual(readChecks(root).get(B), oldChecks.get(B));
  for (const id of [A, B]) {
    const passage = core("read", id).items[0];
    assert.equal(passage.marks.check, "checked");
    assert.equal(passage.decisions.length, 1);
    assert.deepEqual(readNamedTests(root).get(id).results, oldTests.get(id).results);
  }
  assert.deepEqual(readNamedTests(root).get(B).named, ["another test", testB]);
  const keep = readChecks(root);
  writeFileSync(resultPath, JSON.stringify([{ ...row, day: "2026-03-11", state: "failed" }]));
  const resultsOnly = run(...withResults);
  assert.deepEqual(resultsOnly.checks, []);
  assert.deepEqual(readChecks(root), keep);
  assert.equal(readNamedTests(root).get(A).results.length, 2);
  assert.deepEqual(readNamedTests(root).get(B).results, [results[1]]);
});

test("runner input is all-or-nothing, regular and outside the project", (t) => {
  const { root, tmp, git, put, read, draft, note, land } = project(t);
  const good = { test: "a", state: "passing", revision: git("rev-parse", "HEAD"), day: "2026-02-28" };
  put(`${draftSpec}/${prose}`, words("Change.", "First build.")); note(A, "--test", good.test);
  const external = join(tmp, "external"), link = join(tmp, "link"), local = join(root, "inside");
  const refused = (p) => {
    const r = draft(...land, "--test-results", p);
    assert.equal(r.exit, 1, JSON.stringify(r)); assert.match(JSON.stringify(r), /test-results-invalid/);
    assert.equal(read(`${spec}/${prose}`), initial);
    assert.equal(readChecks(root).size + readNamedTests(root).size, 0);
  };
  for (const patch of [{ day: "2026-02-29" }, { state: "passed" }, { revision: "1234567" }, { revision: "A".repeat(40) }, { command: "unexpected" }, { test: "" }]) {
    writeFileSync(external, JSON.stringify([good, { ...good, ...patch }])); refused(external);
  }
  writeFileSync(external, JSON.stringify([good])); symlinkSync(external, link); refused(link);
  writeFileSync(local, JSON.stringify([good])); refused(local);
});

test("a symlink at a walk root never exposes another spec", (t) => {
  const { tmp, root } = project(t);
  for (const [i, part] of [".sova", spec, `${spec}/claims`].entries()) {
    const other = join(tmp, `other-${i}`);
    mkdirSync(join(other, part, ".."), { recursive: true });
    if (i === 2) writeFileSync(join(other, spec, "manifest.json"), readFileSync(join(root, spec, "manifest.json")));
    symlinkSync(join(root, part), join(other, part));
    const s = readSpecFs(other, spec, { withProse: true });
    assert.equal(s.problems[0].code, i === 2 ? "claims-not-a-directory" : "spec-not-a-directory");
    assert.deepEqual(s.records, {});
    assert.ok(!s.claimBodies?.size);
  }
});
