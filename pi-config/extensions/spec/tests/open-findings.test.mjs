// The list of differences still open on a promise or an area (`openFindings` on its record): what the reading commands
// say of it, that no wording does, and how it goes through drafts, landings and merges by its ids alone. Black-box
// through the two CLIs, in both record layouts. Node stdlib only; each fixture in its own temp dir.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { areaPathOf, writeSpec } from "./spec-fixture.mjs";
import { changedPromises, rewordedPromises } from "../core/agreed.mjs";
import { mergeOpenIds } from "../core/layout.mjs";

const HERE = dirname(fileURLToPath(import.meta.url)), CORE = resolve(HERE, "../core/sova-spec.mjs"), DRAFT = resolve(HERE, "../core/sova-spec-draft.mjs");
const roots = [];
process.on("exit", () => { for (const r of roots) rmSync(r, { recursive: true, force: true }); });
const env = (root) => ({ ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(GIT_|SPEC_AGREE)/.test(k))), HOME: join(root, "home"), XDG_CONFIG_HOME: join(root, "home") });
const put = (root, rel, text) => { mkdirSync(dirname(join(root, rel)), { recursive: true }); writeFileSync(join(root, rel), text); };
const read = (root, rel) => readFileSync(join(root, rel), "utf8");
function git(root, ...a) {
  const r = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "init.defaultBranch=main", "-C", root, ...a], { encoding: "utf8", env: env(root) });
  assert.equal(r.status, 0, `${a.join(" ")}: ${r.stdout}${r.stderr}`);
  return r.stdout.trim();
}
const tool = (file) => (root, ...a) => {
  const r = spawnSync(process.execPath, [file, ...a, "--root", root, "--json"], { encoding: "utf8", cwd: root, env: env(root) });
  let j;
  try { j = JSON.parse(r.stdout); } catch { assert.fail(`${a.join(" ")}: ${r.stdout}\n${r.stderr}`); }
  assert.equal(r.status, j.exit, a.join(" "));
  return j;
};
const core = tool(CORE), draft = tool(DRAFT);
const words = (root, ...a) => spawnSync(process.execPath, [CORE, ...a, "--root", root], { encoding: "utf8", cwd: root, env: env(root) }).stdout;

const F = (n) => `find_00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const P = "§a.top/one", TOP = "§a/top";
const PROSE = (one = "One does X.", top = "The area.") => `# §a/top — Top\n\n${top}\n\n## §a.top/one — One\n\n${one}\n\n## §a.top/two — Two\n\nTwo does Y.\n`;
const rec = (extra = {}) => ({ kind: "behavior", authority: "accepted", requires: [], code: ["lib/a.txt"], ...extra });
const RECORDS = (one = {}) => ({ [TOP]: rec({ kind: "surface" }), [P]: rec(one), "§a.top/two": rec() });
function project(layout, one) {
  const root = mkdtempSync(join(tmpdir(), "sova-open-findings-"));
  roots.push(root);
  writeSpec(root, { layout, records: RECORDS(one), claims: { "a/top.md": PROSE() } });
  put(root, ".sova/spec/.gitignore", "/drafts/\n");
  put(root, "lib/a.txt", "a\n");
  put(root, ".gitignore", "/home/\n/twin/\n");
  git(root, "init", "-q"); git(root, "add", "-A"); git(root, "commit", "-qm", "base");
  return root;
}
const specOf = (name) => (name ? `.sova/spec/drafts/${name}/spec` : ".sova/spec");
/** The record of `id` in a draft, or in the current spec; `change` edits it in place. */
function record(root, name, id, change) {
  const v1 = !existsSync(join(root, specOf(name), "claims", `${areaPathOf(id)}.json`)), rel = `${specOf(name)}/${v1 ? "manifest.json" : `claims/${areaPathOf(id)}.json`}`;
  const j = JSON.parse(read(root, rel)), records = v1 ? j.claims : j;
  if (change) { change(records[id]); put(root, rel, JSON.stringify(j, null, 2) + "\n"); }
  return records[id];
}
const opens = (root, name, id = P) => record(root, name, id).openFindings;
const list = (root, name, ids, id = P) => record(root, name, id, (r) => { if (ids.length) r.openFindings = ids; else delete r.openFindings; });
const say = (root, name, one, top) => put(root, `${specOf(name)}/claims/a/top.md`, PROSE(one, top));
const start = (root, name) => assert.equal(draft(root, "new", name, "--write").exit, 0);
const note = (root, name, ...ids) => { for (const id of ids) assert.equal(draft(root, "evidence", name, "--id", id, "--by", "chat", "--verification", "read it", "--note", "--write").exit, 0, id); };
const land = (root, name, ...more) => draft(root, "land", "--commit", "HEAD", "--by", "queue", "--verification", "landed", "--draft", name, "--write", ...more);
const lands = (root, name) => { const j = land(root, name); assert.equal(j.exit, 0, JSON.stringify(j.findings)); assert.equal(j.written, true); git(root, "add", "-A"); git(root, "commit", "-qm", `land ${name}`); return j; };
const mark = (root) => core(root, "read", P).items[0].marks.check;

test("both sides' additions stay, and an id goes only when a side took it off", () => {
  for (const [base, ours, theirs, want] of [[[], [1], [2], [1, 2]], [[1], [1, 2], [1, 3], [1, 2, 3]], [[1], [], [1, 2], [2]], [[1], [1, 2], [], [2]], [[1, 2], [2], [1], []], [[1], [], [], []], [[], [1], [1], [1]], [[1], [1], [1], [1]]])
    assert.deepEqual(mergeOpenIds(base.map(F), ours.map(F), theirs.map(F)), want.map(F), JSON.stringify([base, ours, theirs]));
});

for (const layout of [1, 2]) {
  const L = `layout ${layout}:`;

  test(`${L} the reading commands say how many differences are open, and only the record says it`, () => {
    const root = mkdtempSync(join(tmpdir(), "sova-open-findings-"));
    roots.push(root);
    const SAID = "It was agreed that PDF; this is not settled yet.", agreed = { by: "Ana", at: "2026-10-05", source: "issue:1" };
    writeSpec(root, { layout, records: {
      "§a/top": rec({ kind: "surface", openFindings: [F(3)] }), "§a.top/one": rec({ agreed, openFindings: [F(1), F(2)] }), "§a.top/quotes": rec({ agreed }), "§a.top/said": rec({ agreed }), "§a.top/none": rec({ agreed, openFindings: [] }), "§b/other": rec({ kind: "surface", requires: ["§a.top/one"] }),
    }, claims: { "a/top.md": `# §a/top — Top\n\nThe area.\n\n## §a.top/one — One\n\nOne makes a PNG.\n\n## §a.top/quotes — Quotes\n\nChats once wrote \`${SAID}\` here.\n\n## §a.top/said — Said\n\nIt makes a PNG. ${SAID}\n\n## §a.top/none — None\n\nPlain.\n`, "b/other.md": "# §b/other — Other\n\nOther reads §a.top/one.\n" } });
    put(root, "lib/a.txt", "a\n");
    const told = (e) => [e.open, e.agreed?.older], want = { "§a/top": [1, undefined], "§a.top/one": [2, true], "§a.top/quotes": [undefined, undefined], "§a.top/said": [undefined, undefined], "§a.top/none": [undefined, undefined] };
    const area = core(root, "map", "§a/top"), down = core(root, "toc", "§a/top", "--dir", "down");
    assert.deepEqual(Object.fromEntries(area.lines.filter((l) => l.type === "claim").map((l) => [l.id, told(l)])), want);
    assert.deepEqual(Object.fromEntries([down.seed, ...down.lines].map((l) => [l.id, told(l)])), want);
    for (const id of Object.keys(want)) assert.deepEqual(told(core(root, "read", id).items[0]), want[id], id);
    assert.equal(core(root, "toc", "§b/other", "--dir", "out").lines[0].open, 2);
    assert.deepEqual([core(root, "map").counts.differing, area.counts.differing, core(root, "map", "b").counts.differing], [2, 2, undefined]);
    assert.match(words(root, "map"), /^differs from what was agreed: 2 claim\(s\) with a difference open$/m);
    assert.doesNotMatch(words(root, "map", "b"), /differ/);
    const line = / · agreed \(decision\) 2026-10-05 by Ana, not built · older than the text · 2 differences open$/m;
    for (const a of [["map", "§a/top"], ["toc", "§a/top", "--dir", "down"], ["read", "§a.top/one"]]) assert.match(words(root, ...a), line, a.join(" "));
    assert.match(words(root, "read", "§a/top"), /^── §a\/top — Top .* · 1 difference open$/m);
    assert.doesNotMatch(words(root, "read", "§a.top/said"), /older|open/);
    assert.deepEqual(JSON.stringify([area, down]).match(/find_/g), null, "a view never says which");
  });

  test(`${L} check refuses a list of any other shape`, () => {
    for (const bad of ["one", F(1), 1, null, {}, ["one"], [1], ["find_1"], [`${F(1)} `], [F(1), F(1)], [F(1).toUpperCase()], ["dec_00000000-0000-4000-8000-000000000001"]]) {
      const root = mkdtempSync(join(tmpdir(), "sova-open-findings-"));
      roots.push(root);
      writeSpec(root, { layout, records: RECORDS({ openFindings: bad }), claims: { "a/top.md": PROSE() } });
      put(root, "lib/a.txt", "a\n");
      const j = core(root, "check");
      assert.deepEqual([j.exit, j.findings.filter((f) => f.severity === "error").map((f) => [f.code, f.id])], [2, [["record-invalid", P]]], JSON.stringify(bad));
    }
  });

  test(`${L} two branches each add an id: refresh, promotion and a landing keep both, and one nobody here knows`, () => {
    const root = project(layout, { openFindings: [F(9)] });
    start(root, "mine"); start(root, "yours");
    say(root, "mine", "One does X, mine.");
    list(root, "mine", [F(1), F(9)]);
    list(root, "yours", [F(2), F(9)]);
    note(root, "mine", P); note(root, "yours", P);
    lands(root, "yours");
    assert.deepEqual(opens(root), [F(2), F(9)]);
    const preview = draft(root, "refresh", "mine");
    assert.deepEqual([preview.exit, preview.conflicts], [0, []], "the lists alone never clash");
    const whole = draft(root, "land", "--commit", "HEAD", "--by", "queue", "--verification", "landed", "--draft", "mine");
    assert.deepEqual(whole.findings, [], "it lands without a refresh");
    const twin = join(root, ".sova/spec/drafts/mine"), copy = join(root, "twin");
    spawnSync("cp", ["-r", twin, copy]);
    lands(root, "mine");
    assert.deepEqual([opens(root), record(root, null, P).kind], [[F(1), F(2), F(9)], "behavior"]);
    // The same with a refresh first.
    git(root, "revert", "--no-edit", "HEAD");
    rmSync(twin, { recursive: true }); spawnSync("cp", ["-r", copy, twin]); rmSync(copy, { recursive: true });
    assert.equal(draft(root, "refresh", "mine", "--write").exit, 0);
    assert.deepEqual(opens(root, "mine"), [F(1), F(2), F(9)]);
    note(root, "mine", P);
    lands(root, "mine");
    assert.deepEqual(opens(root), [F(1), F(2), F(9)]);
  });

  test(`${L} a removal and an addition both stand; a real clash stays one, with the lists merged`, () => {
    const root = project(layout, { openFindings: [F(1), F(2)] });
    start(root, "off"); start(root, "on"); start(root, "clash");
    list(root, "off", [F(2)]); list(root, "on", [F(1), F(2), F(3)]);
    record(root, "clash", P, (r) => { r.authority = "migrated"; r.openFindings = [F(1), F(2), F(4)]; });
    for (const n of ["off", "on", "clash"]) note(root, n, P);
    lands(root, "off"); lands(root, "on");
    assert.deepEqual(opens(root), [F(2), F(3)]);
    record(root, null, P, (r) => { r.requires = ["§a.top/two"]; });
    const j = draft(root, "refresh", "clash", "--write");
    assert.deepEqual([j.exit, j.conflicts.map((c) => [c.id, c.kind])], [1, [[P, "record"]]]);
    assert.deepEqual([record(root, "clash", P).authority, opens(root, "clash")], ["migrated", [F(2), F(3), F(4)]], "the draft's record, but for its list");
  });

  test(`${L} work that lands with a difference open, settles it in the same draft and lands again takes it off, and only it`, () => {
    const root = project(layout);
    start(root, "work"); start(root, "other");
    say(root, "work", "One does X, as built."); list(root, "work", [F(1)]);
    note(root, "work", P);
    const first = lands(root, "work");
    assert.deepEqual([first.checks.length, opens(root), mark(root)], [1, [F(1)], "checked"]);
    list(root, "other", [F(2)]); note(root, "other", P); lands(root, "other");
    assert.deepEqual([opens(root), mark(root)], [[F(1), F(2)], "checked"], "an id more leaves the check as it was");
    // Nothing of the first landing is left to land, though another's id came since.
    assert.deepEqual(draft(root, "drafts").drafts.map((d) => [d.name, d.pending, d.conflict]), [["other", [], []], ["work", [], []]]);
    list(root, "work", []);
    assert.deepEqual(draft(root, "drafts").drafts.map((d) => [d.name, d.official]), [["other", true], ["work", false]], "the id taken off is still to land");
    note(root, "work", P);
    const again = lands(root, "work");
    assert.deepEqual([opens(root), again.checks, mark(root)], [[F(2)], [], "checked"], "no check written, none replaced");
    assert.deepEqual([land(root, "work").nothingToLand, draft(root, "drafts").drafts.map((d) => d.official)], [true, [true, true]]);
  });

  test(`${L} the list before the note leaves the note good; the list alone is no change to a promise`, () => {
    const root = project(layout, { openFindings: [F(7)] });
    start(root, "work");
    list(root, "work", [F(5)], TOP);
    const at = join(root, ".sova/spec/drafts/work");
    assert.deepEqual(changedPromises(at).promises, []);
    assert.deepEqual([draft(root, "first-wording", "work").exit, draft(root, "status", "work").ids.map((i) => i.id)], [1, [TOP]], "nothing to save, and still something to land");
    say(root, "work", "One does X, reworded.");
    assert.equal(draft(root, "first-wording", "work", "--write").exit, 0);
    list(root, "work", [F(6), F(7)]);
    assert.deepEqual(changedPromises(at).promises.map((p) => [p.id, p.state]), [[P, "changed"]]);
    assert.deepEqual(rewordedPromises(at, true).promises.map((p) => [p.id, p.state]), [[P, "same"]]);
    note(root, "work", P, TOP);
    assert.deepEqual(draft(root, "land", "--commit", "HEAD", "--by", "q", "--verification", "v").findings, []);
    list(root, "work", [F(7)]);
    assert.deepEqual(draft(root, "land", "--commit", "HEAD", "--by", "q", "--verification", "v").findings.map((f) => [f.code, f.id]), [["verification-stale", P]], "a note binds the whole record");
    list(root, "work", [F(6), F(7)]);
    const j = lands(root, "work");
    assert.deepEqual([opens(root), opens(root, null, TOP), j.checks.map((c) => c.id)], [[F(6), F(7)], [F(5)], [P]], "a heading whose list alone changed gets no check");
  });

  test(`${L} a draft isn't official while its own id didn't come, and is when it stands beside another's`, () => {
    const root = project(layout);
    start(root, "work"); start(root, "later");
    say(root, "work", "One does X, as built."); list(root, "work", [F(1)]);
    const official = () => draft(root, "drafts").drafts.find((d) => d.name === "work").official;
    say(root, null, "One does X, as built.");
    assert.equal(official(), false, "its words are there, its id isn't");
    list(root, null, [F(1), F(3)]);
    assert.equal(official(), true, "beside another's");
  });

  test(`${L} a landed draft stays official whatever becomes of its list; before it lands, and once it is changed, it isn't`, () => {
    for (const [words, had] of [["One does X, as built.", []], ["One does X.", []], ["One does X.", [F(9)]]]) {
      const root = project(layout, had.length ? { openFindings: had } : {}), at = JSON.stringify([words, had]);
      const official = () => draft(root, "drafts").drafts.find((d) => d.name === "work").official;
      start(root, "work");
      say(root, "work", words); list(root, "work", [...had, F(1)]); note(root, "work", P);
      assert.equal(official(), false, `${at} nothing landed`);
      lands(root, "work");
      assert.equal(official(), true, at);
      // Settled by other work, here or elsewhere; then another's was found.
      for (const ids of [had, [], [F(2)]]) { list(root, null, ids); assert.equal(official(), true, `${at} then ${JSON.stringify(ids)}`); }
      // The rest of the record is no part of the list.
      list(root, null, had);
      record(root, null, P, (r) => { r.code = ["lib/b.txt"]; });
      assert.equal(official(), true, `${at} another's change beside it`);
      record(root, null, P, (r) => { r.code = ["lib/a.txt"]; });
      list(root, "work", [...had, F(1), F(3)]);
      assert.equal(official(), false, `${at} one more listed since it landed`);
    }
  });

  test(`${L} a record put back to what it was after the draft landed it isn't official, its list apart`, () => {
    const root = project(layout), official = () => draft(root, "drafts").drafts[0].official;
    start(root, "work");
    record(root, "work", P, (r) => { r.requires = ["§a.top/two"]; }); list(root, "work", [F(1)]); note(root, "work", P); lands(root, "work");
    list(root, null, []);
    assert.equal(official(), true);
    record(root, null, P, (r) => { r.requires = []; });
    assert.equal(official(), false);
  });

  test(`${L} a merge of two branches in Git keeps both lists`, () => {
    const root = project(layout, { openFindings: [F(1)] });
    git(root, "checkout", "-qb", "side");
    list(root, null, [F(1), F(2)]); git(root, "commit", "-qam", "side");
    git(root, "checkout", "-q", "main");
    list(root, null, [F(3)]); git(root, "commit", "-qam", "main");
    const m = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-C", root, "merge", "side"], { encoding: "utf8", env: env(root) });
    assert.notEqual(m.status, 0, "Git alone sees a clash");
    const j = draft(root, "merge-manifest", "--write");
    assert.deepEqual([j.exit, j.conflicts, opens(root)], [0, [], [F(2), F(3)]]);
  });
}

test("a new draft has its work's own id, another one each time", () => {
  const root = project(1), id = (name) => { start(root, name); return JSON.parse(read(root, `.sova/spec/drafts/${name}/draft.json`)).work; };
  const [a, b] = [id("one"), id("two")];
  assert.match(a, /^wk_[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/);
  assert.notEqual(a, b);
});

test("a record with no authority label lands a change of its list alone, still with a note; any other change to it still asks for the label", () => {
  for (const layout of [1, 2]) for (const id of [TOP, P]) {
    const root = project(layout), bare = (r) => { delete r.authority; };
    record(root, "", id, bare);
    git(root, "commit", "-qam", "no label");
    const land = (name) => draft(root, "land", "--draft", name, "--commit", "HEAD", "--by", "chat", "--verification", "looked", "--write");
    const note = (name) => draft(root, "evidence", name, "--id", id, "--by", "chat", "--verification", "looked", "--note", "--write");
    const codes = (r) => (r.findings ?? []).map((f) => f.code);
    draft(root, "new", "d", "--write");
    list(root, "d", [F(1)], id);
    assert.deepEqual(codes(land("d")), ["verification-missing"]);
    note("d");
    const r = land("d");
    assert.equal(r.exit, 0, `layout ${layout} ${id}: ${JSON.stringify(r.findings)}`);
    assert.deepEqual(opens(root, "", id), [F(1)]);
    assert.equal(record(root, "", id).authority, undefined, "nobody gave it a label");
    git(root, "add", "-A"); git(root, "commit", "-qm", "landed");
    draft(root, "new", "more", "--write");
    list(root, "more", [], id);
    record(root, "more", id, (x) => { x.requires = ["§a.top/two"]; });
    note("more");
    assert.deepEqual(codes(land("more")), ["authority-missing"], "another field moved with it");
    draft(root, "new", "candidate", "--write");
    list(root, "candidate", [], id);
    record(root, "candidate", id, (x) => { x.authority = "candidate"; });
    note("candidate");
    assert.notEqual(opens(root, "", id), undefined);
    land("candidate");
    assert.deepEqual(opens(root, "", id), [F(1)], "a proposal still never lands");
  }
});

test("a list changed in a draft lands on a record that gained a decision meanwhile, and keeps it", () => {
  for (const layout of [1, 2]) {
    const root = project(layout), note = (name) => draft(root, "evidence", name, "--id", P, "--by", "chat", "--verification", "looked", "--note", "--write");
    for (const name of ["slow", "quick"]) draft(root, "new", name, "--write");
    list(root, "slow", [F(1)]);
    draft(root, "decision", "quick", "--id", P, "--decision", JSON.stringify({ statement: "X it is.", basis: "stated", by: "user", recordedBy: "chat" }), "--write");
    for (const name of ["quick", "slow"]) {
      note(name);
      const r = draft(root, "land", "--draft", name, "--commit", "HEAD", "--by", "chat", "--verification", "looked", "--write");
      assert.equal(r.exit, 0, `layout ${layout} ${name}: ${JSON.stringify(r.findings)}`);
      git(root, "add", "-A"); git(root, "commit", "-qm", name);
    }
    assert.deepEqual([record(root, "", P).decisions.length, opens(root, "")], [1, [F(1)]]);
  }
});

test("reworded and listed in one draft, a record with no label lands with the label a rewording gives it", () => {
  for (const layout of [1, 2]) {
    const root = project(layout);
    record(root, "", P, (r) => { delete r.authority; });
    git(root, "commit", "-qam", "no label");
    draft(root, "new", "d", "--write");
    put(root, ".sova/spec/drafts/d/spec/claims/a/top.md", PROSE("One does Z."));
    list(root, "d", [F(1)]);
    draft(root, "evidence", "d", "--id", P, "--by", "chat", "--verification", "looked", "--note", "--write");
    const r = draft(root, "land", "--draft", "d", "--commit", "HEAD", "--by", "chat", "--verification", "looked", "--write");
    assert.equal(r.exit, 0, JSON.stringify(r.findings));
    assert.deepEqual([record(root, "", P).authority, opens(root, "")], ["accepted", [F(1)]]);
  }
});
