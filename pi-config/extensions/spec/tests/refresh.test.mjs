// Black-box tests for `sova-spec-draft.mjs refresh` (al_4): a draft moved onto the current spec. Its base/ becomes
// current; its spec/ is the per-declaration three-way merge promote computes; a declaration changed on both sides is
// written into the draft's spec/ with both texts in one marked block for the chat to rewrite. Both record layouts.
// Node stdlib only; Git fixtures use the git CLI.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { areaPathOf, writeSpec } from "./spec-fixture.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const CLI = resolve(HERE, "../core/sova-spec-draft.mjs");
const fixtureEnv = (root) => ({ ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_") && !k.startsWith("SPEC_AGREE"))), HOME: join(root, "home"), XDG_CONFIG_HOME: join(root, "home") });
const sha = (b) => createHash("sha256").update(b).digest("hex");
const roots = [];
process.on("exit", () => { for (const r of roots) rmSync(r, { recursive: true, force: true }); });

const put = (root, rel, text) => { const p = join(root, rel); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, text); };
const read = (root, rel) => readFileSync(join(root, rel), "utf8");
function git(root, ...a) {
  const r = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", "-c", "init.defaultBranch=main", "-C", root, ...a], { encoding: "utf8", env: fixtureEnv(root) });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim();
}
function run(root, ...args) {
  const r = spawnSync(process.execPath, [CLI, ...args, "--root", root, "--json"], { encoding: "utf8", cwd: root, env: fixtureEnv(root) });
  let j;
  try { j = JSON.parse(r.stdout); } catch { assert.fail(`non-JSON stdout (status ${r.status}): ${r.stdout}\n${r.stderr}`); }
  assert.equal(r.status, j.exit, "process status equals JSON exit");
  return j;
}
/** Files under `dir` (relative path → sha256), skipping `skip` path prefixes. */
function files(dir, skip = []) {
  const out = {};
  const walk = (d, rel) => { for (const e of readdirSync(d, { withFileTypes: true })) { const r = rel ? `${rel}/${e.name}` : e.name; if (skip.some((s) => r === s || r.startsWith(`${s}/`))) continue; e.isDirectory() ? walk(join(d, e.name), r) : (out[r] = sha(readFileSync(join(d, e.name)))); } };
  if (existsSync(dir)) walk(dir, "");
  return out;
}
const official = (root) => files(join(root, ".sova/spec"), ["drafts", ".gitignore"]);

const BASE = { "§a/top": { kind: "behavior", authority: "accepted", requires: [], code: ["lib/top.txt"] } };
const TOP = "# §a/top\n\nThe top does X.\n";
function project(layout) {
  const root = mkdtempSync(join(tmpdir(), "sova-refresh-test-"));
  roots.push(root);
  writeSpec(root, { layout, records: BASE, claims: { "a/top.md": TOP } });
  put(root, ".sova/spec/.gitignore", "/drafts/\n");
  put(root, "lib/top.txt", "top v1\n");
  put(root, "lib/new.txt", "new v1\n");
  git(root, "init", "-q");
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", "base");
  return root;
}
const D = (name, rel = "") => `.sova/spec/drafts/${name}/spec${rel ? `/${rel}` : ""}`;
const B = (name) => `.sova/spec/drafts/${name}/base`;
function addRecord(root, name, layout, id, rec, prose) {
  const spec = join(root, D(name));
  if (layout === 1) {
    const m = JSON.parse(readFileSync(join(spec, "manifest.json"), "utf8"));
    m.claims[id] = rec;
    writeFileSync(join(spec, "manifest.json"), JSON.stringify(m, null, 2) + "\n");
  } else put(spec, `claims/${areaPathOf(id)}.json`, JSON.stringify({ [id]: rec }, null, 2) + "\n");
  put(spec, `claims/${areaPathOf(id)}.md`, prose);
}
/** The current spec without the checks a landing keeps beside it, which no draft has. */
const claimsOf = (root) => files(join(root, ".sova/spec"), ["drafts", ".gitignore", "checks"]);
/** One more promise in the current spec, and one a draft takes out. */
const OLD = { kind: "behavior", authority: "accepted", requires: [], code: ["lib/top.txt"] };
function addOfficial(root, layout, id, prose) {
  const at = join(root, ".sova/spec");
  if (layout === 1) { const m = JSON.parse(readFileSync(join(at, "manifest.json"), "utf8")); m.claims[id] = OLD; writeFileSync(join(at, "manifest.json"), JSON.stringify(m, null, 2) + "\n"); }
  else put(at, `claims/${areaPathOf(id)}.json`, JSON.stringify({ [id]: OLD }, null, 2) + "\n");
  put(at, `claims/${areaPathOf(id)}.md`, prose);
}
function drop(root, name, layout, id) {
  const at = join(root, D(name));
  if (layout === 1) { const m = JSON.parse(readFileSync(join(at, "manifest.json"), "utf8")); delete m.claims[id]; writeFileSync(join(at, "manifest.json"), JSON.stringify(m, null, 2) + "\n"); }
  else rmSync(join(at, `claims/${areaPathOf(id)}.json`));
  rmSync(join(at, `claims/${areaPathOf(id)}.md`));
}
const note = (root, name, id) => assert.equal(run(root, "evidence", name, "--id", id, "--by", "chat", "--verification", "checked", "--note", "--write").exit, 0);
const land = (root, ...more) => run(root, "land", "--commit", "HEAD", "--by", "land-it", "--verification", "refresh test", ...more);
const changedIds = (root, name) => run(root, "status", name).ids.map((i) => i.id).sort();
/** Master's docs move §a/top on: a commit on the current spec, as another branch's landing would make. */
const masterMoves = (root, text) => { put(root, ".sova/spec/claims/a/top.md", `# §a/top\n\n${text}\n`); git(root, "commit", "-q", "-am", "another landing: §a/top"); };

for (const layout of [1, 2]) {
  const L = `layout ${layout}:`;

  test(`${L} refresh with no overlap: base/ becomes current byte for byte, the draft keeps only its own change, its note still holds, and it lands`, () => {
    const root = project(layout);
    assert.equal(run(root, "new", "feat", "--write").exit, 0);
    addRecord(root, "feat", layout, "§b/new", { kind: "behavior", authority: "accepted", requires: [], code: ["lib/new.txt"] }, "# §b/new\n\nNew does one thing.\n");
    note(root, "feat", "§b/new");
    masterMoves(root, "The top does X, and Z since another landing.");
    const draftBefore = files(join(root, ".sova/spec/drafts/feat"));

    const pv = run(root, "refresh", "feat");
    assert.equal(pv.exit, 0, JSON.stringify(pv.findings));
    assert.equal(pv.written, false);
    assert.deepEqual(files(join(root, ".sova/spec/drafts/feat")), draftBefore, "the preview writes nothing");

    const w = run(root, "refresh", "feat", "--write");
    assert.equal(w.exit, 0, JSON.stringify(w.findings));
    assert.equal(w.written, true);
    assert.equal(w.rebased, true);
    assert.deepEqual(w.conflicts, []);
    assert.deepEqual(files(join(root, B("feat"))), official(root), "base/ is current, file for file");
    const baseFiles = JSON.parse(read(root, ".sova/spec/drafts/feat/draft.json")).base.files;
    assert.deepEqual(Object.fromEntries(Object.entries(baseFiles).sort()), Object.fromEntries(Object.entries(official(root)).sort()), "draft.json's base hashes follow");
    assert.equal(read(root, D("feat", "claims/a/top.md")), read(root, ".sova/spec/claims/a/top.md"), "master's §a/top taken into spec/");
    assert.equal(read(root, D("feat", `claims/${areaPathOf("§b/new")}.md`)), "# §b/new\n\nNew does one thing.\n", "the draft's own change kept");
    assert.deepEqual(changedIds(root, "feat"), ["§b/new"], "the draft changes only its own record now");
    const before = official(root);
    const l = land(root, "--write");
    assert.equal(l.exit, 0, `the note recorded before the refresh still covers §b/new: ${JSON.stringify(l.findings)}`);
    assert.notDeepEqual(official(root), before);
    assert.match(read(root, ".sova/spec/claims/a/top.md"), /Z since another landing/, "master's text survives the landing");
  });

  test(`${L} what only this folder has official, by the draft's own landing, stays its own change: added, reworded and removed; it lands on the default branch and is forgotten then`, () => {
    const root = project(layout);
    addOfficial(root, layout, "§c/old", "# §c/old\n\nOld goes.\n");
    addOfficial(root, layout, "§d/two", "# §d/two\n\nTwo is here.\n");
    git(root, "add", "-A"); git(root, "commit", "-qm", "more"); git(root, "checkout", "-q", "-b", "feat");
    assert.equal(run(root, "new", "feat", "--write").exit, 0);
    const draft = ".sova/spec/drafts/feat", spec = join(root, D("feat"));
    addRecord(root, "feat", layout, "§b/new", { kind: "behavior", authority: "accepted", requires: [], code: ["lib/new.txt"] }, "# §b/new\n\nNew does one thing.\n");
    put(spec, "claims/a/top.md", "# §a/top\n\nThe top does X and Y.\n");
    drop(root, "feat", layout, "§c/old");
    const mine = ["§a/top", "§b/new", "§c/old"];
    for (const id of mine) note(root, "feat", id);
    const was = files(join(root, draft), ["draft.json"]), before = JSON.parse(read(root, `${B("feat")}/manifest.json`));
    assert.equal(land(root, "--write").exit, 0);
    git(root, "add", "-A"); git(root, "commit", "-qm", "official here");
    // Other work of this branch, which this draft had no part in.
    put(root, ".sova/spec/claims/d/two.md", "# §d/two\n\nTwo is here, as others say.\n");
    git(root, "commit", "-qam", "other");
    const w = run(root, "refresh", "feat", "--write");
    assert.deepEqual([w.exit, w.kept, w.merged], [0, mine, ["§d/two"]]);
    assert.match(w.keptWhy, /default branch's spec doesn't have it yet/);
    assert.deepEqual(changedIds(root, "feat"), mine);
    for (const f of Object.keys(was).filter((f) => !/d\/two|manifest/.test(f))) assert.equal(files(join(root, draft))[f], was[f], `${f} as it was`);
    assert.deepEqual(Object.entries(JSON.parse(read(root, `${B("feat")}/manifest.json`)).claims).sort(), Object.entries(before.claims).sort(), "its records too");
    assert.match(read(root, `${B("feat")}/claims/d/two.md`), /as others say/, "the rest of the base is current");
    const again = run(root, "refresh", "feat", "--write");
    assert.deepEqual([again.kept, again.rebased], [mine, false], "a second one moves nothing");
    assert.equal(run(root, "check", "feat").exit, 0);
    // The default branch gets it from this very draft, as a landing there does.
    const kept = files(join(root, draft)), copy = mkdtempSync(join(tmpdir(), "sova-refresh-copy-"));
    roots.push(copy);
    cpSync(join(root, draft), join(copy, "feat"), { recursive: true });
    git(root, "checkout", "-q", "main");
    cpSync(join(copy, "feat"), join(root, draft), { recursive: true });
    assert.deepEqual(files(join(root, draft)), kept);
    const l = land(root, "--write");
    assert.equal(l.exit, 0, JSON.stringify(l.findings));
    assert.match(read(root, ".sova/spec/claims/a/top.md"), /X and Y/);
    assert.equal(existsSync(join(root, ".sova/spec/claims/c/old.md")), false);
    git(root, "add", "-A"); git(root, "commit", "-qm", "landed");
    const last = run(root, "refresh", "feat", "--write");
    assert.deepEqual([last.exit, last.kept], [0, undefined]);
    assert.deepEqual(files(join(root, B("feat"))), claimsOf(root));
    assert.deepEqual(changedIds(root, "feat"), []);
  });

  test(`${L} where no default branch can be told its base is current as before; reworded since its own landing, a draft's base is the default branch's text`, () => {
    for (const how of ["no default branch", "reworded since"]) {
      const root = project(layout);
      git(root, "checkout", "-q", "-b", "feat");
      assert.equal(run(root, "new", "feat", "--write").exit, 0);
      put(join(root, D("feat")), "claims/a/top.md", "# §a/top\n\nThe top does X and Y.\n");
      note(root, "feat", "§a/top");
      assert.equal(land(root, "--write").exit, 0);
      git(root, "add", "-A"); git(root, "commit", "-qm", "official here");
      if (how === "no default branch") git(root, "branch", "-q", "-D", "main");
      else put(join(root, D("feat")), "claims/a/top.md", "# §a/top\n\nThe top does Z.\n");
      const w = run(root, "refresh", "feat", "--write");
      assert.deepEqual([w.exit, w.kept], [0, how === "reworded since" ? ["§a/top"] : undefined], how);
      if (how === "reworded since") assert.equal(read(root, `${B("feat")}/claims/a/top.md`), TOP);
      else assert.deepEqual(files(join(root, B("feat"))), claimsOf(root), how);
      assert.deepEqual(changedIds(root, "feat"), how === "reworded since" ? ["§a/top"] : []);
    }
  });

  const SAYS = (...ps) => `# §a/top\n\n${ps.join("\n\n")}\n`, OFFICIAL = ".sova/spec/claims/a/top.md", MINE = "The top does X and Y.", OTHERS = "Other work says Z.";
  /** Made official in its own branch, and the default branch says `words` of the same promise. */
  const ownAndOthers = (words) => {
    const root = project(layout);
    git(root, "checkout", "-q", "-b", "feat");
    assert.equal(run(root, "new", "feat", "--write").exit, 0);
    put(join(root, D("feat")), "claims/a/top.md", SAYS(MINE));
    note(root, "feat", "§a/top");
    assert.equal(land(root, "--write").exit, 0);
    git(root, "commit", "-qam", "official here");
    if (words) { git(root, "checkout", "-q", "main"); put(root, OFFICIAL, words); git(root, "commit", "-qam", "other work"); git(root, "checkout", "-q", "feat"); }
    return root;
  };
  const catchUp = (root, words) => { spawnSync("git", ["-C", root, "-c", "user.name=t", "-c", "user.email=t@t", "merge", "-q", "--no-commit", "main"]); put(root, OFFICIAL, words); git(root, "add", OFFICIAL); git(root, "commit", "-qm", "catch up"); };

  test(`${L} official in this folder only, and other work on the same promise is merged in: what this branch adds to it stays the draft's own change, whoever wrote the two together`, () => {
    for (const first of [false, true]) {
      const root = ownAndOthers(SAYS("The top does X.", OTHERS)), both = SAYS(MINE, OTHERS);
      catchUp(root, both);
      if (first) put(join(root, D("feat")), "claims/a/top.md", both);
      const w = run(root, "refresh", "feat", "--write");
      assert.deepEqual([w.exit, w.kept, w.conflicts.map((c) => c.id)], first ? [0, ["§a/top"], []] : [1, ["§a/top"], ["§a/top"]]);
      put(join(root, D("feat")), "claims/a/top.md", both);
      assert.equal(read(root, `${B("feat")}/claims/a/top.md`), SAYS("The top does X.", OTHERS), "its base is what the default branch says");
      assert.deepEqual(changedIds(root, "feat"), ["§a/top"]);
      const again = run(root, "refresh", "feat", "--write");
      assert.deepEqual([again.exit, again.rebased, changedIds(root, "feat")], [0, false, ["§a/top"]]);
      // On the default branch it is forgotten.
      git(root, "checkout", "-q", "main"); git(root, "merge", "-q", "feat"); git(root, "checkout", "-q", "feat");
      assert.deepEqual([run(root, "refresh", "feat", "--write").kept, changedIds(root, "feat")], [undefined, []]);
    }
  });

  test(`${L} landed on the default branch and changed there since, by other work or put back on purpose: a folder that hasn't that yet proposes nothing against it, and takes it once it is merged in`, () => {
    for (const since of [SAYS("The top does Z."), TOP]) {
      const root = ownAndOthers();
      git(root, "checkout", "-q", "main"); git(root, "merge", "-q", "--no-ff", "feat", "-m", "landed");
      put(root, OFFICIAL, since); git(root, "commit", "-qam", "since"); git(root, "checkout", "-q", "feat");
      const w = run(root, "refresh", "feat", "--write");
      assert.deepEqual([w.exit, w.kept, changedIds(root, "feat")], [0, undefined, []]);
      git(root, "merge", "-q", "main");
      const then = run(root, "refresh", "feat", "--write");
      assert.deepEqual([then.exit, then.kept, changedIds(root, "feat"), read(root, `${D("feat")}/claims/a/top.md`)], [0, undefined, [], since]);
    }
  });

  test(`${L} put back in this folder on purpose before it landed: it stays put back, and is no change`, () => {
    const root = ownAndOthers();
    put(root, OFFICIAL, TOP); git(root, "commit", "-qam", "put back"); put(join(root, D("feat")), "claims/a/top.md", TOP);
    const w = run(root, "refresh", "feat", "--write");
    assert.deepEqual([w.exit, w.kept, changedIds(root, "feat"), read(root, `${D("feat")}/claims/a/top.md`), read(root, OFFICIAL)], [0, undefined, [], TOP, TOP]);
  });

  test(`${L} refresh where master changed the same declaration: both texts in one marked block in spec/, base/ current; land refuses until the chat rewrites it`, () => {
    const root = project(layout);
    assert.equal(run(root, "new", "edit", "--write").exit, 0);
    put(join(root, D("edit")), "claims/a/top.md", "# §a/top\n\nThe top does X, and Y on the branch.\n");
    note(root, "edit", "§a/top");
    masterMoves(root, "The top does X, and Z on master.");
    const officialBefore = official(root);
    assert.equal(land(root).exit, 1, "before the refresh the landing refuses: a clash");
    const draftBefore = files(join(root, ".sova/spec/drafts/edit"));
    const pv = run(root, "refresh", "edit");
    assert.equal(pv.exit, 1);
    assert.equal(pv.written, false);
    assert.deepEqual(pv.conflicts, [{ id: "§a/top", file: "claims/a/top.md", kind: "prose" }]);
    assert.deepEqual(files(join(root, ".sova/spec/drafts/edit")), draftBefore, "the preview writes nothing");

    const w = run(root, "refresh", "edit", "--write");
    assert.equal(w.written, true, JSON.stringify(w));
    assert.equal(w.exit, 1, "a conflict to rewrite is something to act on");
    assert.deepEqual(w.conflicts, [{ id: "§a/top", file: "claims/a/top.md", kind: "prose" }]);
    assert.deepEqual(official(root), officialBefore, "refresh never writes the current spec");
    assert.deepEqual(files(join(root, B("edit"))), official(root), "base/ is current");
    const block = read(root, D("edit", "claims/a/top.md"));
    assert.ok(block.includes("and Y on the branch") && block.includes("and Z on master"), `both texts:\n${block}`);
    assert.equal(block.split("and Y on the branch").length, 2, "the draft's text once");
    assert.equal(block.split("and Z on master").length, 2, "current's text once");
    const lines = block.split("\n");
    const at = (l) => lines.indexOf(l);
    const open = at("<<<<<<< current: §a/top changed here since the draft was made"), mid = at("======="), close = at(">>>>>>> draft");
    assert.ok(open >= 0 && open < mid && mid < close, `one marked block, markers exactly as specified:\n${block}`);
    const cur = lines.slice(open + 1, mid).join("\n"), mine = lines.slice(mid + 1, close).join("\n");
    assert.ok(cur.includes("and Z on master") && !cur.includes("and Y on the branch"), "current's text above the divider");
    assert.ok(mine.includes("and Y on the branch") && !mine.includes("and Z on master"), "the draft's text below it");

    // The block itself never lands as prose.
    const held = land(root, "--write");
    assert.equal(held.exit, 1, `a marked block doesn't land: ${JSON.stringify(held)}`);
    assert.ok(held.findings.some((f) => f.draft === "edit" && f.id === "§a/top" && f.code === "conflict-markers"), JSON.stringify(held.findings));
    assert.ok(run(root, "promote", "edit", "--id", "§a/top").exit !== 0, "a manual promote refuses the block too");
    assert.deepEqual(official(root), officialBefore);

    // The chat rewrites it into one text and checks it again: no clash any more (base is current), and it lands.
    put(join(root, D("edit")), "claims/a/top.md", "# §a/top\n\nThe top does X, Y and Z.\n");
    note(root, "edit", "§a/top");
    const ok = land(root, "--write");
    assert.equal(ok.exit, 0, JSON.stringify(ok.findings));
    assert.equal(read(root, ".sova/spec/claims/a/top.md"), "# §a/top\n\nThe top does X, Y and Z.\n");
  });
}
