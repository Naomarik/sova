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
  for (const key of ["by", "recordedBy", "ask", "statement", "chosenOption", "reason"]) {
    for (const local of ["ag_42", "al_1", "~/private", "/home/example/notes", "one\ntwo", first.id.slice(4), "pi-session:secret"]) {
      assert.ok(decisionsProblem(rec({ ...first, [key]: local })), `${key}: ${local}`);
    }
  }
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
  assert.deepEqual(core("read", C, "--spec", draftSpec).items[0].decisions, history);
  const refs = history.map(({ id, basis, at }) => ({ id, basis, at }));
  for (const r of [core("toc", C, "--dir", "out", "--spec", draftSpec).seed,
    core("toc", A, "--dir", "down", "--spec", draftSpec).lines.find((r) => r.id === C), core("where", "build.js", "--spec", draftSpec).lines.find((r) => r.id === C)]) assert.deepEqual(r?.decisions, refs);
});

test("a long decision history cannot crowd out a short promise", (t) => {
  const decisions = Array.from({ length: 64 }, (_, i) => ({ ...first, id: `${first.id.slice(0, -2)}${String(i).padStart(2, "0")}`, statement: `${i}: ${"x".repeat(768)}` }));
  const { core } = project(t, { ...original, [B]: { ...original[B], decisions } });
  const read = core("read", B);
  assert.equal(read.exit, 0);
  const passage = read.items[0];
  assert.ok(passage.fragment.complete);
  assert.equal(passage.decisions.at(-1).statement, decisions.at(-1).statement);
  assert.equal(passage.decisionsOmitted, `${decisions.length - passage.decisions.length} earlier decisions not shown`);
  for (const item of [core("toc", B, "--dir", "out").seed, core("where", "build.js").lines.find((r) => r.id === B)]) {
    assert.equal(item.decisions.at(-1).id, decisions.at(-1).id);
    assert.ok(item.decisions.every((d) => !Object.hasOwn(d, "statement")));
    assert.ok(item.decisionsOmitted);
  }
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

for (const [change, before, after] of [
  ["replace", "Follow the release train.", "Save compute time."],
  ["remove", "Follow the release train.", undefined],
  ["backfill", undefined, "Save compute time."],
]) test(`fresh evidence cannot ${change} a reason under a decision's existing id`, (t) => {
  const withReason = (reason) => ({ ...original, [B]: { ...original[B], decisions: [{ ...first, reason }] } });
  const { put, read, draft, note, land } = project(t, withReason(before));
  const current = read(`${spec}/${records}`);
  put(`${draftSpec}/${records}`, withReason(after));
  note(B);
  const r = draft(...land);
  const refusal = r.findings.find((f) => f.code === "decision-rewritten");
  assert.ok(refusal?.message.includes(first.id) && refusal.message.includes("reason"), JSON.stringify(r));
  assert.equal(r.exit, 1);
  assert.equal(read(`${spec}/${records}`), current);
});

test("a mixed landing in one file replaces only the behavioral check; evidence still binds every decision fact", (t) => {
  const { root, put, git, read, run, draft, core, note, land } = project(t);
  const md = `${draftSpec}/${prose}`, path = `${draftSpec}/${records}`, kept = `${spec}/checks/g/dep.json`;
  const testA = "touch never-run", testB = "build.test.js";
  const row = { test: testA, state: "passing", revision: git("rev-parse", "HEAD"), day: "2026-03-10" };
  const results = [row, { ...row, test: testB, state: "failed" }];
  put(md, words("Second surface.", "Second build."));
  note(A, "--test", testA); note(B, "--test", testB);
  run(...land);
  // A previous runner saw these results. A draft can only name a test, never report an observation.
  const prior = JSON.parse(read(kept));
  for (const [i, id] of [A, B].entries()) {
    assert.deepEqual(prior.tests[id].named, [results[i].test]);
    assert.equal(prior.tests[id].results?.length ?? 0, 0);
    prior.tests[id].results = [results[i]];
  }
  put(kept, prior);
  const oldChecks = readChecks(root), oldTests = readNamedTests(root);
  assert.deepEqual(oldTests.get(A).results, [row]); assert.deepEqual(oldTests.get(B).results, [results[1]]);
  assert.equal(existsSync(join(root, "never-run")), false);
  const a = run(...fromAlign(A, A, A, { ...first, reason: "Follow the release train." })).decision;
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
  // Both promises changed relative to the original draft base, but only B changes this time.
  put(md, words("Second surface.", "Fourth build.")); note(B);
  assert.deepEqual(run(...land).checks.map((c) => c.id), [B]);
  assert.deepEqual(readChecks(root).get(A), oldChecks.get(A));
  const keep = read(kept);
  const replacement = run(...decide(A, { ...direct, statement: a.statement, reason: "Save compute time.", supersedes: a.id })).decision;
  note(A);
  assert.deepEqual(run(...land).checks, []);
  const passage = core("read", A).items[0];
  assert.deepEqual(passage.decisions, [a, replacement]);
  assert.equal(passage.marks.check, "checked");
  assert.equal(read(kept), keep);
  assert.equal(run(...land).nothingToLand, true);
  assert.equal(read(kept), keep);
});

function sharing(t) {
  const p = project(t), { git, tmp, land, put, note } = p;
  const grandparent = git("rev-parse", "HEAD");
  git("commit", "--allow-empty", "-qm", "prior target head");
  const revision = git("rev-parse", "HEAD"), file = join(tmp, "observations.json"), kept = `${spec}/checks/g/dep.json`;
  git("commit", "--allow-empty", "-qm", "landing");
  put(`${draftSpec}/${prose}`, words("Second surface.", "Second build."));
  const share = [...land, "--share-results", file, "--prior", revision];
  const row = { test: "build.test.js", state: "passing", revision, day: "2026-03-10" };
  const batch = (...rows) => writeFileSync(file, JSON.stringify(rows));
  note(A, "--test", row.test); note(B, "--test", row.test);
  return { ...p, revision, grandparent, file, kept, share, row, batch };
}

test("land refuses a whole batch unless every observation is at the exact carried target head", (t) => {
  const { root, tmp, put, git, read, draft, land, revision, grandparent, file, kept, share, row, batch } = sharing(t);
  const rejected = (args = share) => {
    const r = draft(...args);
    assert.equal(r.exit, 1, JSON.stringify(r));
    assert.match(JSON.stringify(r), /results-not-carried/);
    assert.equal(read(`${spec}/${prose}`), initial);
    assert.equal(existsSync(join(root, kept)), false);
  };
  batch(row); rejected(share.slice(0, -2)); // --prior is required, never inferred from the batch
  const head = git("rev-parse", "HEAD"), unrelated = git("commit-tree", "HEAD^{tree}", "-m", "unrelated");
  for (const rev of [head, unrelated]) {
    batch({ ...row, revision: rev });
    rejected([...share.slice(0, -1), rev]);
  }
  for (const patch of [{ day: "2026-02-30" }, { test: "" }, { state: "ok" }, { revision: grandparent }, { id: B }, { source: "invalid" }]) {
    batch(row, { ...row, ...patch }); rejected();
  }
  for (const rev of [grandparent, unrelated, "0".repeat(40), revision.slice(0, 12), "HEAD"]) { batch({ ...row, revision: rev }); rejected(); }
  batch(row);
  rejected(share.map((arg) => arg === "HEAD" ? grandparent : arg)); // Ancestor of HEAD but not of --commit.
  const link = join(tmp, "link"), local = join(root, "untrusted");
  batch(row); symlinkSync(file, link); put("untrusted", [row]);
  for (const path of [link, local]) rejected([...land, "--share-results", path, "--prior", revision]);
});

test("a result-only landing shares an observation for a record-only name without dropping a saved name", (t) => {
  const { root, read, put, run, land, share, row, batch } = sharing(t);
  run(...land);
  rmSync(join(root, spec, "drafts"), { recursive: true });
  const current = JSON.parse(read(`${spec}/${records}`));
  const added = { ...row, test: "another.test.js" };
  current[A].tests = [added.test];
  put(`${spec}/${records}`, current);
  const checks = readChecks(root);
  batch(added);
  const out = run(...share);
  assert.equal(out.sharedResults, 1);
  assert.deepEqual(out.checks, []);
  assert.deepEqual(readChecks(root), checks);
  assert.deepEqual(readNamedTests(root).get(A), { named: [added.test, row.test], results: [added] });
  assert.deepEqual(readNamedTests(root).get(B), { named: [row.test], results: [] });
});

test("a landing shares the immediate base's observations for existing and newly named tests, without certifying the new tip", (t) => {
  const { root, read, run, land, kept, share, row, batch } = sharing(t);
  batch(row, { ...row, test: "unmatched" }, { ...row, test: "unknown" });
  const preview = run(...share.filter((s) => s !== "--write"));
  assert.equal(preview.sharedResults, 2);
  assert.equal(read(`${spec}/${prose}`), initial);
  const first = run(...share);
  assert.deepEqual(first.unmatchedTests, ["unknown", "unmatched"]);
  assert.equal(first.sharedResults, 2);
  for (const id of [A, B]) assert.deepEqual(readNamedTests(root).get(id).results, [row]);
  const oldChecks = readChecks(root), oldRecords = read(`${spec}/${records}`), oldProse = read(`${spec}/${prose}`);
  rmSync(join(root, spec, "drafts"), { recursive: true });
  const failed = { ...row, state: "failed" }, later = { ...row, day: "2026-03-11" };
  batch(failed, row, later);
  const only = run(...share);
  assert.deepEqual(only.paths, [kept]);
  assert.deepEqual(only.checks, []);
  assert.equal(only.drafts.length, 0);
  assert.equal(only.sharedResults, 4);
  assert.equal(read(`${spec}/${records}`), oldRecords);
  assert.equal(read(`${spec}/${prose}`), oldProse);
  assert.deepEqual(readChecks(root), oldChecks);
  for (const id of [A, B]) assert.deepEqual(readNamedTests(root).get(id).results, [failed, later]);
  const unchanged = read(kept);
  batch(row); // A pass never replaces an earlier failure with this exact observation key.
  assert.equal(run(...share).nothingToLand, true);
  assert.equal(read(kept), unchanged);
  assert.equal(run(...land).nothingToLand, true);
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
