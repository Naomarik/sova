// Freshness (§tools.spec/freshness): each promise dated by its own words and its own code, never by its claim file.
// The class this rules out: a file date, which would make an untouched promise beside an edited one read fresh.
// Node stdlib only; the fixtures use the git CLI.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { areaPathOf, writeSpec } from "./spec-fixture.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const CORE = resolve(HERE, "../core/sova-spec.mjs");
const roots = [];
process.on("exit", () => { for (const r of roots) rmSync(r, { recursive: true, force: true }); });
const fixtureEnv = (root) => ({ ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_"))), HOME: join(root, "home"), XDG_CONFIG_HOME: join(root, "home") });
const put = (root, rel, text) => { const p = join(root, rel); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, text); };
function git(root, ...a) {
  const r = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", "-c", "init.defaultBranch=main", "-C", root, ...a], { encoding: "utf8", env: fixtureEnv(root) });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim();
}
function run(root, args) {
  const r = spawnSync(process.execPath, [CORE, ...args, "--root", root], { cwd: root, encoding: "utf8", env: fixtureEnv(root) });
  assert.equal(r.error, undefined);
  return r;
}
const json = (root, args) => { const r = run(root, [...args, "--json"]); const j = JSON.parse(r.stdout); assert.equal(r.status, j.exit, "process status equals JSON exit"); return j; };
const claimLine = (lines, id) => lines.find((l) => l.id === id);

// Two promises in ONE claim file, each mapping its own code file. Both files were written before either promise's
// words, so the only thing that keeps them apart is the promise's own text, never the file's date.
const PROSE = (a, b) => `# §g/dep — Dependency\n\nThe dependency area.\n\n## §g.dep/a — Alpha\n\n${a}\n\n## §g.dep/b — Beta\n\n${b}\n`;
const RECORDS = {
  "§g/dep": { kind: "surface", authority: "accepted" },
  "§g.dep/a": { kind: "behavior", authority: "accepted", requires: [], code: ["src/a.ts"] },
  "§g.dep/b": { kind: "behavior", authority: "accepted", requires: [], code: ["src/b.ts"] },
};
/** A committed project: code and spec at c1, both code files changed at c2, then only §g.dep/a's words edited at c3. */
function project() {
  const root = mkdtempSync(join(tmpdir(), "spec-freshness-"));
  roots.push(root);
  put(root, ".sova/spec/manifest.json", JSON.stringify({ formatVersion: 1, claims: RECORDS }, null, 2) + "\n");
  put(root, ".sova/spec/claims/g/dep.md", PROSE("Alpha does one thing.", "Beta does another thing."));
  put(root, "src/a.ts", "export const a = 1;\n");
  put(root, "src/b.ts", "export const b = 1;\n");
  git(root, "init", "-q");
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", "c1: the spec and its code");
  put(root, "src/a.ts", "export const a = 2;\n");
  put(root, "src/b.ts", "export const b = 2;\n");
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", "c2: both code files move");
  // c3 touches the claim file that holds BOTH promises, changing only one of them: a file date reads both as new.
  put(root, ".sova/spec/claims/g/dep.md", PROSE("Alpha does one thing, now said differently.", "Beta does another thing."));
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", "c3: only Alpha's words");
  return root;
}
/** The same tree with no .git: a project whose history nobody can walk. */
function withoutGit(root) {
  const copy = mkdtempSync(join(tmpdir(), "spec-freshness-nogit-"));
  roots.push(copy);
  for (const name of readdirSync(root)) if (name !== ".git") cpSync(join(root, name), join(copy, name), { recursive: true });
  return copy;
}

test("freshness: two promises in one claim file keep their own dates, so the untouched sibling still reads out of date", () => {
  const root = project();
  const c = json(root, ["check"]);
  assert.ok(c.freshness, "check states the freshness reading");
  const f = c.freshness;
  assert.equal(f.counts.outOfDate, 1, "one promise is out of date, not two and not none");
  assert.equal(f.counts.unknown, 0, "a committed tree is dated");
  assert.equal(f.counts.current, 2, "the area and §g.dep/a are current: §g.dep/a's words changed at or after its code");
  assert.deepEqual(f.worst.map((w) => w.id), ["§g.dep/b"], "the promise whose words did not follow its code");
  assert.equal(f.worst[0].reason, "code moved");
  assert.equal(f.worst[0].commits, 1, "one commit changed its code since its words last changed");
  // check's own exit is what the findings make it, never the reading: this spec has none.
  assert.equal(run(root, ["check"]).status, 0, "an out-of-date promise is a reading, never an error");

  // Both promises live in ONE claim file, which the last commit changed: a date for the file would make B fresh.
  const area = json(root, ["map", "§g/dep"]);
  const claims = area.lines.filter((l) => l.type === "claim");
  assert.deepEqual(claims.map((l) => l.id), ["§g/dep", "§g.dep/a", "§g.dep/b"], "both promises share the area's claim file");
  assert.equal(claimLine(claims, "§g.dep/a").marks?.freshness, undefined, "a current promise carries no freshness mark");
  assert.equal(claimLine(claims, "§g.dep/b").marks.freshness, "out of date");
  assert.equal(claimLine(claims, "§g.dep/b").marks.check, "unchecked", "no landing has kept a check here");
  assert.deepEqual(json(root, ["records"]).records["§g.dep/b"].code, ["src/b.ts"], "its record lists its own file");

  // The overview counts the same and names the same few.
  const map = json(root, ["map"]);
  assert.deepEqual(map.counts.freshness.counts, f.counts);
  assert.deepEqual(map.counts.freshness.worst.map((w) => w.id), ["§g.dep/b"]);

  // The contents view and where say it in their own label spots, both marks with it.
  const toc = json(root, ["toc", "§g.dep/b", "--dir", "out"]);
  assert.equal(toc.seed.marks.freshness, "out of date");
  assert.equal(toc.seed.marks.check, "unchecked");
  const where = json(root, ["where", "src/b.ts"]);
  assert.equal(where.lines.find((l) => l.id === "§g.dep/b").marks.freshness, "out of date");
  assert.match(run(root, ["where", "src/b.ts"]).stdout, /unchecked · out of date/, "the text says both");

  // read says its reading in the label spot too.
  assert.equal(json(root, ["read", "§g.dep/b"]).items[0].marks.freshness, "out of date");
  assert.equal(json(root, ["read", "§g.dep/a"]).items[0].marks.freshness, undefined);
  assert.match(run(root, ["read", "§g.dep/b"]).stdout, /out of date/, "the text says it");
});

test("freshness: the same tree without .git answers unknown at exit 0, never fresh", () => {
  const root = withoutGit(project());
  const c = json(root, ["check"]);
  assert.equal(c.exit, 0, "unknown is a reading, not a failure");
  assert.deepEqual(c.freshness.counts, { current: 0, outOfDate: 0, unknown: 3 }, "every promise is unknown: none is fresh");
  assert.deepEqual(c.freshness.worst, [], "nothing is ranked out of date");
  assert.equal(run(root, ["check"]).status, 0);
  assert.match(run(root, ["check"]).stdout, /0 current · 0 out of date · 3 unknown/, "the text counts them");
  const map = json(root, ["map"]);
  assert.equal(map.exit, 0, "map's exit is not moved either");
  assert.deepEqual(map.counts.freshness.counts, { current: 0, outOfDate: 0, unknown: 3 });
  assert.equal(claimLine(json(root, ["map", "§g/dep"]).lines, "§g.dep/b").marks.freshness, "unknown");
});

/** The record file `id`'s record lives in, and that record's `code` list set to `paths` (either record layout). */
function setCode(root, layout, id, paths) {
  if (layout === 1) {
    const m = JSON.parse(readFileSync(join(root, ".sova/spec/manifest.json"), "utf8"));
    m.claims[id] = { ...m.claims[id], code: paths };
    writeFileSync(join(root, ".sova/spec/manifest.json"), JSON.stringify(m, null, 2) + "\n");
    return;
  }
  const file = join(root, `.sova/spec/claims/${areaPathOf(id)}.json`);
  const recs = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
  recs[id] = { ...recs[id], code: paths };
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(Object.fromEntries(Object.keys(recs).sort().map((k) => [k, recs[k]])), null, 2) + "\n");
}

test("freshness: a code list re-pointed with no code byte and no word moved is out of date, in either record layout", () => {
  for (const layout of [1, 2]) {
    const root = mkdtempSync(join(tmpdir(), `spec-freshness-repoint-${layout}-`));
    roots.push(root);
    writeSpec(root, {
      layout,
      records: { "§g/dep": { kind: "surface", authority: "accepted" }, "§g.dep/a": { kind: "behavior", authority: "accepted", requires: [], code: ["src/a.ts"] } },
      claims: { "g/dep.md": `# §g/dep — Dependency\n\nThe dependency area.\n\n## §g.dep/a — Alpha\n\nAlpha does one thing.\n` },
    });
    for (const f of ["a", "b", "c"]) put(root, `src/${f}.ts`, `export const ${f} = 1;\n`);
    git(root, "init", "-q");
    git(root, "add", "-A");
    git(root, "commit", "-q", "-m", "c1: the promise, its code, and the files it may point at");

    // c2: the record points at another file. No code byte moved and the promise's words are untouched.
    setCode(root, layout, "§g.dep/a", ["src/b.ts"]);
    git(root, "add", "-A");
    git(root, "commit", "-q", "-m", "c2: the code list is re-pointed");
    const one = json(root, ["check"]).freshness;
    assert.deepEqual(one.worst, [{ id: "§g.dep/a", reason: "code list re-pointed", commits: 1 }], `layout ${layout}: one re-point, nothing else`);
    assert.equal(one.counts.outOfDate, 1, `layout ${layout}: and only this promise`);
    assert.equal(one.counts.current, 1, `layout ${layout}: the area's own words still read current`);

    // c3: re-pointed again. Both commits count, and only they do.
    setCode(root, layout, "§g.dep/a", ["src/c.ts"]);
    git(root, "add", "-A");
    git(root, "commit", "-q", "-m", "c3: re-pointed once more");
    assert.deepEqual(json(root, ["check"]).freshness.worst, [{ id: "§g.dep/a", reason: "code list re-pointed", commits: 2 }], `layout ${layout}: two re-points`);
  }
});
