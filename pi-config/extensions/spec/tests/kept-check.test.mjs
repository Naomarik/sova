// The kept check (§tools.spec/kept-check): a landing keeps its note as a fact beside the record — who, when, at which
// commit, the record's and the words' fingerprints, each file's state and the note — and a draft made from current
// carries none of them, so a proposal can never show an old check beside new words.
// Node stdlib only; the fixtures use the git CLI.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const CORE = resolve(HERE, "../core/sova-spec.mjs");
const DRAFT = resolve(HERE, "../core/sova-spec-draft.mjs");
const roots = [];
process.on("exit", () => { for (const r of roots) rmSync(r, { recursive: true, force: true }); });
const fixtureEnv = (root) => ({ ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_") && !k.startsWith("SPEC_AGREE"))), HOME: join(root, "home"), XDG_CONFIG_HOME: join(root, "home") });
const sha = (s) => createHash("sha256").update(s).digest("hex");
const put = (root, rel, text) => { const p = join(root, rel); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, text); };
const read = (root, rel) => readFileSync(join(root, rel), "utf8");
function git(root, ...a) {
  const r = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", "-c", "init.defaultBranch=main", "-C", root, ...a], { encoding: "utf8", env: fixtureEnv(root) });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim();
}
function tool(file, root, args) {
  const r = spawnSync(process.execPath, [file, ...args, "--root", root, "--json"], { cwd: root, encoding: "utf8", env: fixtureEnv(root) });
  let j;
  try { j = JSON.parse(r.stdout); } catch { assert.fail(`non-JSON stdout (status ${r.status}): ${r.stdout}\n${r.stderr}`); }
  assert.equal(r.status, j.exit, `process status equals JSON exit (${file})`);
  return j;
}
const core = (root, ...a) => tool(CORE, root, a);
const draft = (root, ...a) => tool(DRAFT, root, a);

/** Every file of a spec tree, relative to the root, outside its claims: what a reader may add beside the records. */
function besideRecords(root, spec = ".sova/spec") {
  const out = [];
  const walk = (dir) => {
    for (const n of readdirSync(dir)) {
      const p = join(dir, n), rel = p.slice(root.length + 1);
      if (statSync(p).isDirectory()) walk(p);
      else if (!rel.startsWith(`${spec}/claims/`) && n.endsWith(".json") && rel !== `${spec}/manifest.json`) out.push(rel);
    }
  };
  if (existsSync(join(root, spec))) walk(join(root, spec));
  return out;
}
/** The kept check a spec tree holds for `id`, with the file it lives in. */
function keptCheck(root, id, spec = ".sova/spec") {
  const hits = besideRecords(root, spec).map((rel) => ({ rel, j: JSON.parse(read(root, rel)) })).filter((x) => x.j[id] !== undefined);
  assert.equal(hits.length, 1, `exactly one file beside the records holds ${id}'s check: ${hits.map((h) => h.rel).join(", ")}`);
  return hits[0];
}
/** A record's canonical text, as the tools bind it: keys sorted at every level, no whitespace. */
const canon = (v) => JSON.stringify(v === undefined ? null : (function sort(x) {
  return Array.isArray(x) ? x.map(sort) : x && typeof x === "object" ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, sort(x[k])])) : x;
})(v));

const RECORDS = {
  "§g/dep": { kind: "surface", authority: "accepted" },
  "§g.dep/build": { kind: "behavior", authority: "accepted", requires: [], code: ["src/build.ts"], evidence: "reviewed" },
};
const PROSE = (line) => `# §g/dep — Dependency\n\nThe dependency area.\n\n## §g.dep/build — Build\n\n${line}\n`;
const ID = "§g.dep/build";

/** A committed project whose one behavior promise maps src/build.ts. */
function project() {
  const root = mkdtempSync(join(tmpdir(), "spec-kept-check-"));
  roots.push(root);
  put(root, ".sova/spec/manifest.json", JSON.stringify({ formatVersion: 1, claims: RECORDS }, null, 2) + "\n");
  put(root, ".sova/spec/claims/g/dep.md", PROSE("A build runs once per commit."));
  put(root, ".sova/spec/.gitignore", "/drafts/\n");
  put(root, "src/build.ts", "export const build = 1;\n");
  git(root, "init", "-q");
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", "the promise and its code");
  return { root, head: git(root, "rev-parse", "HEAD") };
}
/** A draft that rewords the promise and records the chat's note on it. */
function reworded(root, name, line) {
  assert.equal(draft(root, "new", name, "--write").exit, 0);
  put(root, `.sova/spec/drafts/${name}/spec/claims/g/dep.md`, PROSE(line));
  const e = draft(root, "evidence", name, "--id", ID, "--by", "chat", "--verification", "read the passage against the file", "--note", "--write");
  assert.equal(e.exit, 0, JSON.stringify(e.findings));
}

test("kept-check: a landing keeps the check it makes, and the delivered record rebinds to it", () => {
  const { root, head } = project();
  reworded(root, "one", "A build runs once per commit, and reports what it built.");
  const w = draft(root, "land", "--commit", head, "--by", "checker", "--verification", "landed for the test", "--write");
  assert.equal(w.exit, 0, JSON.stringify(w.findings));
  assert.equal(w.written, true);
  assert.ok(w.paths.some((p) => /(^|\/)checks\//.test(p)), `the landing names the check files it wrote: ${w.paths.join(", ")}`);
  assert.deepEqual(w.checks.map((c) => [c.id, c.checked]), [[ID, `checked ${new Date().toISOString().slice(0, 10)} by checker at ${head.slice(0, 7)}`]], "its answer names the check it wrote");

  // The label spot: checked, with the day and who — never "unchecked" once a check matches.
  const r = core(root, "read", ID);
  const mark = r.items[0].marks;
  assert.equal(mark.check, "checked");
  assert.equal(mark.by, "checker");
  assert.match(mark.at, /^\d{4}-\d{2}-\d{2}$/);
  assert.match(spawnSync(process.execPath, [CORE, "read", ID, "--root", root], { encoding: "utf8", env: fixtureEnv(root) }).stdout, /checked \d{4}-\d{2}-\d{2} by checker/, "read says it in words");

  // The binding: recomputed from the delivered record and the delivered words, it is the check's own.
  const kept = keptCheck(root, ID);
  const delivered = core(root, "records").records[ID];
  assert.equal(kept.j[ID].recordSha, sha(canon(delivered)), "the record's fingerprint, as the delivered record computes it");
  assert.equal(kept.j[ID].wordsSha256, sha(r.items[0].text), "the words' fingerprint, over exactly the passage read returns");
  assert.equal(kept.j[ID].by, "checker");
  assert.equal(kept.j[ID].commit, head, "the commit it was checked at");
  assert.match(kept.j[ID].note, /read the passage against the file/, "the note's own text");
  assert.deepEqual(kept.j[ID].files.map((f) => [f.path, f.state]), [["src/build.ts", "present"]], "each code file's state at that commit");

  // The check lives outside the records: the record layout never reads it as a record.
  assert.ok(kept.rel.startsWith(".sova/spec/"), kept.rel);
  assert.ok(!kept.rel.startsWith(".sova/spec/claims/"), "never under the claims tree");
  assert.equal(core(root, "check").checks.checked, 1, "check counts the promise that reads checked");
  assert.equal(core(root, "check").checks.unbacked, 0, "its label and its check agree");

  // A promise already labelled verified with no check behind it is counted, and left exactly as it is.
  const before = read(root, ".sova/spec/claims/g/dep.md");
  const manifest = JSON.parse(read(root, ".sova/spec/manifest.json"));
  manifest.claims["§g.dep/build"] = { ...manifest.claims["§g.dep/build"], evidence: "verified" };
  put(root, ".sova/spec/manifest.json", JSON.stringify(manifest, null, 2) + "\n");
  const unbacked = core(root, "check");
  assert.equal(unbacked.checks.unbacked, 1, "a verified label with no matching check is counted");
  assert.equal(read(root, ".sova/spec/claims/g/dep.md"), before, "and its prose is not rewritten for it");
});

test("kept-check: a draft made from current carries no check, so a proposal never shows an old check beside new words", () => {
  const { root, head } = project();
  reworded(root, "one", "A build runs once per commit, and reports what it built.");
  assert.equal(draft(root, "land", "--commit", head, "--by", "checker", "--verification", "landed for the test", "--write").exit, 0);
  assert.equal(core(root, "read", ID).items[0].marks.check, "checked", "current carries the check the landing kept");

  // A fresh draft of a prose-only edit: no stamp in its tree, and its promise reads unchecked.
  assert.equal(draft(root, "new", "prose", "--write").exit, 0);
  const spec = ".sova/spec/drafts/prose/spec";
  assert.deepEqual(besideRecords(root, spec), [], "a draft made from current carries none of current's checks");
  put(root, `${spec}/claims/g/dep.md`, PROSE("A build runs twice per commit."));
  const j = core(root, "read", ID, "--spec", spec);
  assert.equal(j.items[0].marks.check, "unchecked", "a draft's promise has no check of its own yet");
  assert.equal(j.items[0].marks.freshness, "unknown", "its words are held by no commit");
  // The proposed record is the chat's own, with nothing stamped into it.
  const proposed = JSON.parse(read(root, `${spec}/manifest.json`)).claims[ID];
  assert.deepEqual(proposed, JSON.parse(read(root, ".sova/spec/manifest.json")).claims[ID], "the record is untouched by the check");
  assert.deepEqual(Object.keys(proposed).sort(), ["authority", "code", "evidence", "kind", "requires"], "no field was added to carry a check");
});
