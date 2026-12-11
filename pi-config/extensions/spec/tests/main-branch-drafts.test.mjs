// q4 of al_1: a chat working on the main branch itself. The draft tool keeps the drafts it makes in the repository's
// main checkout, while that checkout is on the default branch, out of git there (a self-ignoring rule never committed),
// so they stay uncommitted and `land --commit HEAD` makes them official before the last commit. A linked worktree's
// drafts are ordinary files of its branch; drafts the main branch already tracks stay tracked. Asserted on git output.
// Node stdlib only; Git fixtures use the git CLI.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { writeSpec } from "./spec-fixture.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const CLI = resolve(HERE, "../core/sova-spec-draft.mjs");
const DRAFTS = ".sova/spec/drafts";
const fixtureEnv = (root) => ({ ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_") && !k.startsWith("SPEC_AGREE"))), HOME: join(root, "home"), XDG_CONFIG_HOME: join(root, "home") });
const roots = [];
process.on("exit", () => { for (const r of roots) rmSync(r, { recursive: true, force: true }); });

const put = (root, rel, text) => { const p = join(root, rel); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, text); };
let envRoot = "";
function git(cwd, ...a) {
  const r = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", "-C", cwd, ...a], { encoding: "utf8", env: fixtureEnv(envRoot) });
  assert.equal(r.status, 0, `git ${a.join(" ")}: ${r.stderr}`);
  return r.stdout.trim();
}
const ignored = (cwd, rel) => spawnSync("git", ["-C", cwd, "check-ignore", "-q", rel], { env: fixtureEnv(envRoot) }).status === 0;
/** Porcelain status, its leading status columns intact. */
const status = (cwd) => spawnSync("git", ["-C", cwd, "status", "--porcelain", "--untracked-files=all"], { encoding: "utf8", env: fixtureEnv(envRoot) }).stdout.trimEnd();
const draftLines = (cwd) => status(cwd).split("\n").filter((l) => l.includes(DRAFTS));
const draftTree = (cwd, ref) => git(cwd, "ls-tree", "-r", "--name-only", ref, "--", DRAFTS).split("\n").filter(Boolean);
function tool(cwd, ...args) {
  const r = spawnSync(process.execPath, [CLI, ...args, "--root", cwd, "--json"], { encoding: "utf8", cwd, env: fixtureEnv(envRoot) });
  try { return JSON.parse(r.stdout); } catch { assert.fail(`non-JSON stdout (status ${r.status}): ${r.stdout}\n${r.stderr}`); }
}

/** A Git project on `branch` with a spec (one claim) and NO ignore rule for drafts, committed. → its main checkout */
function project(branch = "master") {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "sova-main-drafts-")));
  roots.push(root);
  envRoot = root;
  const main = join(root, "repo");
  mkdirSync(main);
  writeSpec(main, { layout: 1, records: { "§a/top": { kind: "behavior", authority: "accepted", requires: [], code: ["lib/top.txt"] } }, claims: { "a/top.md": "# §a/top\n\nThe top does X.\n" } });
  put(main, "lib/top.txt", "top v1\n");
  git(main, "init", "-q", "-b", branch);
  git(main, "add", "-A");
  git(main, "commit", "-q", "-m", "base");
  assert.ok(!ignored(main, `${DRAFTS}/x/draft.json`), "the project ignores no draft");
  return { root, main };
}

/** Draft `name` adding §b/<name> (mapping lib/<name>.txt), with its chat's note. */
function draft(cwd, name, { made = false } = {}) {
  if (!made) assert.equal(tool(cwd, "new", name, "--write").exit, 0);
  const spec = join(cwd, DRAFTS, name, "spec");
  const m = JSON.parse(readFileSync(join(spec, "manifest.json"), "utf8"));
  m.claims[`§b/${name}`] = { kind: "behavior", authority: "accepted", requires: [], code: [`lib/${name}.txt`] };
  writeFileSync(join(spec, "manifest.json"), JSON.stringify(m, null, 2) + "\n");
  put(spec, `claims/b/${name}.md`, `# §b/${name}\n\nThe ${name} feature does its one thing.\n`);
  put(cwd, `lib/${name}.txt`, `${name} v1\n`);
  const ev = tool(cwd, "evidence", name, "--id", `§b/${name}`, "--by", "chat", "--verification", "checked by hand", "--note", "--write");
  assert.equal(ev.exit, 0, JSON.stringify(ev));
}

for (const branch of ["master", "main"]) {
  test(`a draft made in the main checkout on ${branch} stays out of git status and out of every commit; land makes it official before the last one`, () => {
    const { main } = project(branch);
    const made = tool(main, "new", "mainline", "--write");
    assert.equal(made.exit, 0, JSON.stringify(made));
    draft(main, "mainline", { made: true });
    assert.deepEqual(draftLines(main), [], "no draft path in git status, the rule's own file included");
    assert.ok(ignored(main, `${DRAFTS}/mainline/draft.json`), "git ignores the draft there");
    // The chat's work: the code committed (add -A), then the drafts made official at it, then the spec files.
    git(main, "add", "-A");
    git(main, "commit", "-q", "-m", "mainline: the feature");
    assert.deepEqual(draftTree(main, "HEAD"), [], "the code commit holds no draft path");
    const land = tool(main, "land", "--commit", "HEAD", "--by", "chat", "--verification", `made official on ${branch}`, "--write");
    assert.equal(land.exit, 0, JSON.stringify(land));
    git(main, "add", "-A");
    git(main, "commit", "-q", "-m", "mainline: its docs official");
    assert.deepEqual(draftTree(main, "HEAD"), [], "the docs commit holds no draft path");
    assert.equal(git(main, "ls-files", "--", ".gitignore", ".sova/spec/.gitignore", `${DRAFTS}/.gitignore`), "", "no ignore file added to the project");
    assert.match(git(main, "show", "HEAD:.sova/spec/claims/b/mainline.md"), /does its one thing/, "the docs are committed");
    assert.equal(git(main, "show", "HEAD:lib/mainline.txt"), "mainline v1");
    assert.ok(existsSync(join(main, DRAFTS, "mainline", "draft.json")), "the draft stays, uncommitted");
    assert.equal(status(main), "");
  });
}

test("the rule is written once: a second draft in the main checkout writes none again", () => {
  const { main } = project();
  const first = tool(main, "new", "one", "--write");
  assert.equal(first.exit, 0, JSON.stringify(first));
  assert.equal(first.localRule, `${DRAFTS}/.gitignore`, "the first new says it wrote the rule");
  const second = tool(main, "new", "two", "--write");
  assert.equal(second.exit, 0, JSON.stringify(second));
  assert.equal(second.localRule, undefined, "the second writes none");
  assert.deepEqual(draftLines(main), []);
});

test("no rule where Git already ignores the drafts (.sova/spec/.gitignore /drafts/)", () => {
  const { main } = project();
  put(main, ".sova/spec/.gitignore", "/drafts/\n");
  git(main, "add", ".sova/spec/.gitignore");
  git(main, "commit", "-q", "-m", "drafts ignored by the project");
  const made = tool(main, "new", "one", "--write");
  assert.equal(made.exit, 0, JSON.stringify(made));
  assert.equal(made.localRule, undefined);
  assert.ok(!existsSync(join(main, DRAFTS, ".gitignore")), "no rule of its own");
  assert.deepEqual(draftLines(main), []);
});

test("a linked worktree's draft is still visible and committable; the main checkout's rule reaches no other worktree", () => {
  const { root, main } = project();
  draft(main, "mainline");
  assert.deepEqual(draftLines(main), []);
  const side = join(root, "side");
  git(main, "worktree", "add", "-q", "-b", "feat/side", side, "master");
  draft(side, "side");
  assert.ok(!ignored(side, `${DRAFTS}/side/draft.json`), "not ignored in a linked worktree");
  assert.ok(!existsSync(join(side, DRAFTS, ".gitignore")), "no rule written in a linked worktree");
  assert.ok(draftLines(side).some((l) => l.startsWith(`?? ${DRAFTS}/side/`)), `the draft shows as untracked: ${status(side)}`);
  git(side, "add", "-A");
  git(side, "commit", "-q", "-m", "side: its draft committed on the branch");
  const tree = draftTree(side, "HEAD");
  assert.ok(tree.includes(`${DRAFTS}/side/draft.json`), "committed on the branch");
  assert.ok(!tree.includes(`${DRAFTS}/.gitignore`), "the rule never rides along");
});

test("the main checkout on another branch keeps its drafts visible", () => {
  const { main } = project();
  git(main, "checkout", "-q", "-b", "feat/here");
  draft(main, "here");
  assert.ok(!ignored(main, `${DRAFTS}/here/draft.json`), "not on the default branch: not ignored");
  assert.ok(draftLines(main).some((l) => l.startsWith(`?? ${DRAFTS}/here/`)), status(main));
});

test("drafts the main branch already tracks stay tracked, and an edit to one still shows", () => {
  const { main } = project();
  // Committed on master before Sova kept main-branch drafts out of git: no rule existed yet.
  draft(main, "old");
  rmSync(join(main, DRAFTS, ".gitignore"), { force: true });
  git(main, "add", "--", `${DRAFTS}/old`);
  git(main, "commit", "-q", "-m", "an old draft committed on master");
  draft(main, "newer");
  assert.deepEqual(draftLines(main), [], "the new draft stays out of status");
  put(join(main, DRAFTS, "old", "spec"), "claims/b/old.md", "# §b/old\n\nThe old feature, edited.\n");
  assert.deepEqual(draftLines(main), [` M ${DRAFTS}/old/spec/claims/b/old.md`], "the tracked draft's edit shows");
  const add = spawnSync("git", ["-C", main, "add", "--", `${DRAFTS}/old/spec/claims/b/old.md`], { encoding: "utf8", env: fixtureEnv(envRoot) });
  assert.equal(add.status, 0, `git add of a tracked old draft file works as ever: ${add.stderr}`);
  assert.deepEqual(draftLines(main), [`M  ${DRAFTS}/old/spec/claims/b/old.md`], "staged");
  assert.ok(git(main, "ls-files", "--", `${DRAFTS}/old`).split("\n").includes(`${DRAFTS}/old/draft.json`), "still tracked");
});

test("a kept draft (set aside: untracked, its own `*` ignore file) put back in Git with `git add -f` loses the ignore file at its next write, so its new files show", () => {
  const { root, main } = project();
  const wt = join(root, "wt");
  git(main, "worktree", "add", "-q", "-b", "feat/kept", wt);
  draft(wt, "kept");
  put(wt, `${DRAFTS}/kept/.gitignore`, "*\n"); // as the set-aside at Land leaves it
  assert.deepEqual(draftLines(wt), [], "kept out of Git");
  // Before any re-add, a write keeps it.
  const ev = tool(wt, "evidence", "kept", "--id", "§b/kept", "--by", "chat", "--verification", "again", "--note", "--write");
  assert.equal(ev.exit, 0, JSON.stringify(ev));
  assert.ok(existsSync(join(wt, DRAFTS, "kept", ".gitignore")), "untracked: the ignore file stays");
  git(wt, "add", "-f", "--", `${DRAFTS}/kept`);
  const re = tool(wt, "evidence", "kept", "--id", "§b/kept", "--by", "chat", "--verification", "re-added", "--note", "--write");
  assert.equal(re.exit, 0, JSON.stringify(re));
  assert.ok(re.findings.some((f) => f.code === "kept-draft-tracked"), JSON.stringify(re.findings));
  assert.ok(!existsSync(join(wt, DRAFTS, "kept", ".gitignore")), "tracked again: the ignore file is gone");
  put(wt, `${DRAFTS}/kept/spec/claims/b/more.md`, "# §b/more\n\nMore.\n");
  assert.ok(draftLines(wt).some((l) => l.endsWith("claims/b/more.md")), "a new file in it shows to Git");
  git(wt, "add", "-A");
  assert.ok(!git(wt, "ls-files", "--", `${DRAFTS}/kept`).split("\n").includes(`${DRAFTS}/kept/.gitignore`), "the staged ignore file's deletion is staged with the rest");
});
