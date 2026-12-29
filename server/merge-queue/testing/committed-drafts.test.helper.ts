/**
 * Tests only. Spec drafts a project keeps in git (al_1 revision 2): what the committed-drafts scenario files share.
 * A branch commits its drafts; at Land Sova sets them aside on the branch (one commit, "Spec drafts set aside for
 * landing: <names>", the files kept in the folder, out of git), makes them official, and the target never gets a
 * draft path. Readers here assert on trees and files, never on Sova's messages.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { git, REPO_ROOT } from "./repo";
import type { Fixture } from "./repo";

export const DRAFTS = ".sova/spec/drafts";
export const SET_ASIDE = (names: string[]) => `Spec drafts set aside for landing: ${names.join(", ")}`;

export const ancestor = async (commit: string, ref: string, cwd: string) => spawnSync("git", ["merge-base", "--is-ancestor", commit, ref], { cwd }).status === 0;

/** The fixture's spec with no ignore rule for drafts anywhere (what every project outside Sova's own repo has). */
export async function specKeptInGit(fx: Fixture): Promise<void> {
  await fx.withSpec();
  writeFileSync(join(fx.project, ".gitignore"), ".setup-done\nnode_modules/\n.agent/\n");
  git(fx.project, ["rm", "-q", "--", ".sova/spec/.gitignore"]);
  git(fx.project, ["add", ".gitignore"]);
  git(fx.project, ["commit", "-q", "-m", "fixture: drafts are not ignored"]);
  if (fx.opts.remote !== false) git(fx.project, ["push", "-q", "origin", fx.target]);
  assert.equal(git(fx.project, ["check-ignore", "-q", "--no-index", `${DRAFTS}/x/draft.json`], { allowFail: true }), "");
}

/** What a chat keeps beside draft `name` in `cwd`: its agreed list, as it writes one. */
export function writeList(cwd: string, name: string): void {
  mkdirSync(join(cwd, DRAFTS, name), { recursive: true });
  writeFileSync(join(cwd, DRAFTS, name, "agreed.md"), "- A1. x\n");
}
/** What a chat's workers keep beside draft `name` in `cwd`: its reports directory, with the division and the check. */
export function writeReports(cwd: string, name: string): void {
  const dir = join(cwd, DRAFTS, name, "reports");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "worker.md"), "# Report: worker\n");
  writeFileSync(join(dir, "division.md"), "- A1: worker\n");
  writeFileSync(join(dir, "check.md"), "checked\n");
}

/** The draft tool's `first-wording NAME --write`: the promises as first written, and the list kept out of git. */
export function firstWording(cwd: string, name: string): void {
  const r = spawnSync(process.execPath, [join(REPO_ROOT, "pi-config/extensions/spec/core/sova-spec-draft.mjs"), "first-wording", name, "--write", "--root", cwd, "--json"], { cwd, encoding: "utf8" });
  assert.equal(r.status, 0, `${r.stdout}${r.stderr}`);
}

/** Commit every draft file in `cwd` (what a chat does when it commits its work). */
export function commitDrafts(cwd: string, message: string, more: string[] = []): string {
  git(cwd, ["add", "--", DRAFTS, ...more]);
  git(cwd, ["commit", "-q", "-m", message]);
  return git(cwd, ["rev-parse", "HEAD"]);
}

/** Every draft path in `ref`'s tree, with its blob (the target's must only ever be its old drafts). */
export const draftTree = (fx: Fixture, ref: string, repo = fx.project): string[] => git(repo, ["ls-tree", "-r", ref, "--", DRAFTS]).split("\n").filter(Boolean);
export const claimAt = (fx: Fixture, ref: string, name: string) => fx.fileAt(ref, `.sova/spec/claims/b/${name}.md`);
export const clean = (cwd: string) => git(cwd, ["status", "--porcelain", "--untracked-files=all"]);

/** A target that already carries a committed draft `legacy`, never made official (q1): committed before drafts on the
 *  main branch stayed out of commits, so forced past the main checkout's own ignore rule (q4). */
export function oldDraftOnTarget(fx: Fixture): string {
  fx.draft(fx.project, "legacy", "The legacy feature, drafted long ago.");
  git(fx.project, ["add", "-f", "--", `${DRAFTS}/legacy`]);
  git(fx.project, ["commit", "-q", "-m", "an old draft committed on the target"]);
  assert.equal(git(fx.project, ["ls-files", "--", `${DRAFTS}/.gitignore`]), "", "the main checkout's ignore rule is never committed");
  if (fx.opts.remote !== false) git(fx.project, ["push", "-q", "origin", fx.target]);
  return fx.head();
}

/** The files of draft `name` on disk in `checkout` (its kept copy), path → text; the set-aside ignore file left out. */
export function keptFiles(checkout: string, name: string, o: { receipt?: boolean } = {}): Record<string, string> {
  const dir = join(checkout, DRAFTS, name);
  const out: Record<string, string> = {};
  const walk = (d: string) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else out[relative(dir, p)] = readFileSync(p, "utf8");
    }
  };
  if (existsSync(dir)) walk(dir);
  delete out[".gitignore"];
  if (o.receipt === false) delete out["draft.json"];
  return out;
}

/** A plain catch-up in the branch folder (what a chat or a person runs): `git merge --no-edit <ref>`. */
export function catchUp(checkout: string, ref: string): { status: number | null; out: string } {
  const r = spawnSync("git", ["-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", "merge", "--no-edit", ref], {
    cwd: checkout,
    encoding: "utf8",
    env: { ...process.env, GIT_AUTHOR_NAME: "chat", GIT_AUTHOR_EMAIL: "chat@example.invalid", GIT_COMMITTER_NAME: "chat", GIT_COMMITTER_EMAIL: "chat@example.invalid" },
  });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
}

/**
 * The set-aside, as the branch folder shows it after Land (q6): a commit "Spec drafts set aside for landing: <names>"
 * on the branch since the chat's own `chatHead`, holding only those folders' removals; no path of them in HEAD's tree
 * or the real index; each folder's files still on disk, kept out of git by its own untracked ignore file; the folder
 * clean. Old drafts the target tracks are never the branch's: `others` stay tracked as they were.
 */
export function assertSetAside(checkout: string, branch: string, chatHead: string, names: string[], others: string[] = []): string {
  const log = git(checkout, ["log", "--format=%H %s", `${chatHead}..refs/heads/${branch}`]).split("\n").filter(Boolean);
  const mine = log.filter((l) => l.slice(41) === SET_ASIDE(names));
  assert.equal(mine.length, 1, `one set-aside commit on ${branch} since the chat's ${chatHead.slice(0, 7)}: ${JSON.stringify(log)}`);
  const sha = mine[0]!.slice(0, 40);
  const changed = git(checkout, ["diff", "--name-status", `${sha}^`, sha]).split("\n").filter(Boolean);
  assert.ok(changed.length > 0 && changed.every((l) => l.startsWith("D\t") && names.some((n) => l.slice(2).startsWith(`${DRAFTS}/${n}/`))), `the set-aside commit only takes the drafts out: ${JSON.stringify(changed)}`);
  for (const n of names) {
    assert.equal(git(checkout, ["ls-tree", "-r", "--name-only", "HEAD", "--", `${DRAFTS}/${n}`]), "", `${n}: no path in HEAD's tree`);
    assert.equal(git(checkout, ["ls-files", "--", `${DRAFTS}/${n}`]), "", `${n}: no path in the index`);
    assert.ok(existsSync(join(checkout, DRAFTS, n, "draft.json")), `${n}: the draft stays in the folder (q3)`);
    assert.match(readFileSync(join(checkout, DRAFTS, n, ".gitignore"), "utf8"), /^\*$/m, `${n}: its own ignore file keeps it out of git`);
  }
  for (const n of others) assert.notEqual(git(checkout, ["ls-tree", "-r", "--name-only", "HEAD", "--", `${DRAFTS}/${n}`]), "", `${n} (an old draft of the target) stays tracked`);
  assert.equal(clean(checkout), "", "the folder reads clean");
  return sha;
}

/**
 * A git hook that, once, does `chat` in `checkout` while Sova writes the set-aside's private index there (its read-tree,
 * between reading HEAD and moving it, t23; worktrees/set-aside.ts names that index `sova-set-aside-*`): the chat acting
 * in the same instant as Land. Returns the marker the hook leaves when it fired.
 */
export function raceInFolder(fx: Fixture, checkout: string, chat: string): string {
  const hooks = join(git(fx.project, ["rev-parse", "--path-format=absolute", "--git-common-dir"]), "hooks");
  const marker = join(fx.root, `race-${Date.now()}`);
  const real = git(checkout, ["rev-parse", "--path-format=absolute", "--git-path", "index"]);
  writeFileSync(
    join(hooks, "post-index-change"),
    `#!/bin/sh
case "$GIT_INDEX_FILE" in *sova-set-aside-*) ;; *) exit 0 ;; esac
# A path with its folder's symlinks resolved (/var -> /private/var on a Mac); POSIX only: BSD realpath has no -m.
canon() { d=$(cd "$(dirname -- "$1")" 2>/dev/null && pwd -P) && printf '%s/%s\n' "$d" "$(basename -- "$1")" || printf '%s\n' "$1"; }
top=$(git rev-parse --show-toplevel 2>/dev/null) || exit 0
[ "$(canon "$top")" = "$(canon "${checkout}")" ] || exit 0
[ "$(canon "$GIT_INDEX_FILE")" = "$(canon "${real}")" ] && exit 0
[ -e "${marker}" ] && exit 0
: > "${marker}"
(unset GIT_INDEX_FILE; cd "${checkout}" && export GIT_AUTHOR_NAME=chat GIT_AUTHOR_EMAIL=chat@example.invalid GIT_COMMITTER_NAME=chat GIT_COMMITTER_EMAIL=chat@example.invalid && ${chat}) >/dev/null 2>&1
exit 0
`,
    { mode: 0o755 },
  );
  return marker;
}
