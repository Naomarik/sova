import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DRAFTS_DIR } from "../../pi-config/extensions/worktrees/own-drafts.ts";
import { draftsToSetAside, type GitEnvRun, SET_ASIDE_SUBJECT, setAsideDrafts, trackedDraftFolders } from "../../pi-config/extensions/worktrees/set-aside.ts";
import { NO_BACKGROUND_CLEANUP, noBackgroundCleanupEnv } from "../git-no-background";
import { countBetween, type Git, isAncestor, revParse, statusArgs, worktreesOf } from "./guard";
import { firstParents, landTip } from "./land";
import { allowedKeys } from "./names-step";
import { scanPublication } from "./publish-scan";

/**
 * The git half of landing by request (pull request, merge request) or by pushing the branch alone (al_3): the queue's
 * merged result stays in the merge copy, test-only; what goes to origin is the chat's own branch, carrying the spec
 * docs commit, pushed fast-forward only (never forced). Host calls (open, find, view) are server/merge-queue/hosts/;
 * the order of the acts and their records are the queue's (queue.ts).
 */

const firstLine = (s: string): string => s.trim().split("\n").filter((l) => !l.startsWith("To ")).slice(0, 2).join(" ");

/** The remote's target fetched now (`refs/remotes/<remote>/<target>`; the remote is `origin` unless the project names
 *  another, merge.remote): request projects test every run against it. */
export async function fetchTarget(git: Git, root: string, target: string, remote = "origin"): Promise<{ sha: string } | { why: string }> {
  const r = await git([...NO_BACKGROUND_CLEANUP, "fetch", "--no-tags", "--quiet", remote, `+refs/heads/${target}:refs/remotes/${remote}/${target}`], root, { timeoutMs: 120_000, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } });
  if (r.code !== 0) return { why: `${remote}'s ${target} couldn't be fetched: ${firstLine(r.stderr || r.stdout)}` };
  const sha = await revParse(git, root, `refs/remotes/${remote}/${target}`);
  return sha ? { sha } : { why: `${remote} has no ${target}` };
}

export type PromoteResult =
  /** No docs to carry: the branch's own commit is what is published. */
  | { kind: "none"; head: string }
  /** The docs commit is on the branch now (in its worktree when it has one). */
  | { kind: "made"; head: string }
  /** Not now: the chat's folder isn't quiet (busy, uncommitted files); try again later. */
  | { kind: "wait"; why: string }
  /** Can't: the branch moved past the approved commit, or the docs don't apply to it. */
  | { kind: "refused"; why: string };

/** The trailer the run's docs commit carries (run.ts landDrafts): a retry finds a docs commit it already made. */
const trailerOf = (runId: string) => `Sova-Spec-Landing: merge-queue ${runId}`;

/**
 * Put the run's docs commit on the chat's own branch (q9 = c): the same change the run made official in the copy
 * (`mergeSha..tip`), applied onto the approved commit, committed with the copy's message and author, then the branch
 * fast-forwarded to it in its worktree (`merge --ff-only`, so the chat's folder has the commit that is pushed, or, when
 * its spec drafts are left out of the push, its first parent: pushedWithoutDrafts).
 * Only while the worktree is clean and still at the approved commit; the caller checked the owning chat is idle.
 * Idempotent: a branch already one docs commit (this run's trailer) past the approved commit is taken as made.
 */
export async function promoteDocs(git: Git, root: string, o: { branch: string; commit: string; mergeSha: string; tip: string; runId: string; worktree?: string | undefined; base?: string | undefined }): Promise<PromoteResult> {
  const now = await revParse(git, root, `refs/heads/${o.branch}`);
  if (!now) return { kind: "refused", why: `no branch ${o.branch} any more` };
  // `at`: the approved commit, or the set-aside commit made on it for this publication (a retry finds it there).
  let at = now !== o.commit && (await setAsideOn(git, root, now, o.commit)) ? now : o.commit;
  const wt = o.worktree ?? (await worktreesOf(git, root)).find((w) => w.branch === o.branch && w.path !== root)?.path;
  // The safety net (al_1 a15): the approved commit still carries the branch's own drafts in git (Land couldn't set them
  // aside: a commit below the tip, a busy folder). Set aside now, in the chat's folder, before anything is published.
  if (wt && o.base && now === o.commit && existsSync(join(wt, ".sova", "spec"))) {
    const run: GitEnvRun = (args, cwd, env) => git(args, cwd, env ? { env: { ...process.env, GIT_TERMINAL_PROMPT: "0", ...env } } : undefined);
    const names = await draftsToSetAside(run, root, { target: o.base, commit: o.commit }).catch(() => [] as string[]);
    if (names.length) {
      const quiet = await folderQuiet(git, wt, o.branch);
      if (quiet) return quiet;
      const s = await setAsideDrafts(run, wt, { target: o.base, expect: o.commit });
      if (s.kind === "busy") return { kind: "wait", why: s.why };
      if (s.kind === "set-aside") at = s.commit;
    }
  }
  // The branch now: re-read only after a set-aside made here moved it.
  const cur = at === o.commit || at === now ? now : await revParse(git, root, `refs/heads/${o.branch}`);
  if (o.tip === o.mergeSha) return cur && (cur === at || (await isAncestor(git, root, at, cur))) ? { kind: "none", head: at } : { kind: "refused", why: `${o.branch} no longer holds the approved commit ${o.commit.slice(0, 7)}` };
  if (cur !== at) {
    const parent = cur ? await revParse(git, root, `${cur}^`) : null;
    const msg = cur ? (await git(["log", "-1", "--format=%B", cur], root)).stdout : "";
    if (cur && (parent === o.commit || (parent && (await setAsideOn(git, root, parent, o.commit)))) && msg.includes(trailerOf(o.runId))) return { kind: "made", head: cur };
    return { kind: "refused", why: `${o.branch} moved past the approved commit ${o.commit.slice(0, 7)} (now ${(cur ?? now).slice(0, 7)}): Land Again to include the newer commits` };
  }
  if (wt) {
    const quiet = await folderQuiet(git, wt, o.branch);
    if (quiet) return quiet;
  }
  const mt = await git(["merge-tree", "--write-tree", "--no-messages", `--merge-base=${o.mergeSha}`, at, o.tip], root);
  const tree = mt.stdout.split("\n")[0]?.trim() ?? "";
  if (mt.code !== 0 || !/^[0-9a-f]{40,64}$/.test(tree)) return { kind: "refused", why: `the spec docs made in the merge copy don't apply cleanly to ${o.branch} itself${mt.code === 1 ? " (they conflict with it)" : `: ${firstLine(mt.stderr)}`}` };
  const meta = await git(["log", "-1", "--format=%an%x00%ae%x00%aI%x00%cn%x00%ce", o.tip], root);
  const [an, ae, ad, cn, ce] = meta.stdout.trim().split("\0");
  const message = (await git(["log", "-1", "--format=%B", o.tip], root)).stdout;
  const env = { ...process.env, ...(an ? { GIT_AUTHOR_NAME: an } : {}), ...(ae ? { GIT_AUTHOR_EMAIL: ae } : {}), ...(ad ? { GIT_AUTHOR_DATE: ad } : {}), ...(cn ? { GIT_COMMITTER_NAME: cn } : {}), ...(ce ? { GIT_COMMITTER_EMAIL: ce } : {}) };
  const c = await git(["commit-tree", tree, "-p", at, "-m", message.replace(/\n+$/, "")], root, { env });
  const docs = c.stdout.trim();
  if (c.code !== 0 || !docs) return { kind: "refused", why: `making the spec docs commit failed: ${firstLine(c.stderr)}` };
  if (wt) {
    const ff = await git([...NO_BACKGROUND_CLEANUP, "merge", "--ff-only", "--no-edit", docs], wt);
    if (ff.code !== 0) {
      const after = await revParse(git, root, `refs/heads/${o.branch}`);
      if (after === docs) return { kind: "made", head: docs };
      return { kind: "wait", why: `the fast-forward of ${wt} was refused: ${firstLine(ff.stderr || ff.stdout)}` };
    }
  } else {
    const u = await git(["update-ref", "-m", "merge queue: spec docs", `refs/heads/${o.branch}`, docs, at], root);
    if (u.code !== 0) return { kind: "wait", why: `${o.branch} moved while its spec docs commit was made` };
  }
  return (await revParse(git, root, `refs/heads/${o.branch}`)) === docs ? { kind: "made", head: docs } : { kind: "wait", why: `${o.branch} moved while its spec docs commit was made` };
}

/** Whether `c` is a set-aside commit (worktrees/set-aside.ts) made right on `of`. */
async function setAsideOn(git: Git, root: string, c: string, of: string): Promise<boolean> {
  if ((await revParse(git, root, `${c}^`)) !== of) return false;
  return (await git(["log", "-1", "--format=%s", c], root)).stdout.trim().startsWith(`${SET_ASIDE_SUBJECT}:`);
}

/** Not now, and why, when the chat's folder isn't clean on its branch; null when it is. */
async function folderQuiet(git: Git, wt: string, branch: string): Promise<PromoteResult | null> {
  const st = await git(statusArgs("--porcelain"), wt);
  if (st.code !== 0) return { kind: "wait", why: `git status failed in ${wt}` };
  const n = st.stdout.split("\n").filter(Boolean).length;
  if (n) return { kind: "wait", why: `${wt} has ${n} uncommitted file${n === 1 ? "" : "s"}: the spec docs commit waits until it is clean` };
  const head = (await git(["symbolic-ref", "--quiet", "--short", "HEAD"], wt)).stdout.trim();
  if (head !== branch) return { kind: "wait", why: `${wt} isn't on ${branch} now` };
  return null;
}

/**
 * What is pushed for the branch's `head` (al_1 a12): the head itself, exactly as the chat's folder has it. Land set the
 * branch's own drafts aside on the branch (worktrees/set-aside.ts), so it carries none the target lacks; a head that
 * still does (a Land of a commit below the tip, a folder that was busy, a branch with no folder) is refused, never
 * pushed with a host-only copy: the host would merge those drafts onto the target. An old draft the target has, edited
 * by the branch, is refused too (al_1 q8: old drafts on the main branch are only changed there); one the branch
 * removes is pushed as it is, and lands. Local reads only: two `rev-parse` when the head's drafts are the target's
 * (every project without a spec).
 */
export async function pushedWithoutDrafts(git: Git, root: string, o: { branch: string; head: string; base: string; target?: string }): Promise<{ sha: string } | { why: string }> {
  const subtree = async (rev: string) => (await git(["rev-parse", "--verify", "-q", `${rev}:${DRAFTS_DIR}`], root)).stdout.trim();
  const [mine, theirs] = await Promise.all([subtree(o.head), subtree(o.base)]);
  if (mine === theirs) return { sha: o.head };
  const run = (args: string[], cwd: string) => git(args, cwd);
  let own: string[];
  let edited: string[];
  try {
    own = await draftsToSetAside(run, root, { target: o.base, commit: o.head });
    edited = await oldDraftsEdited(run, root, { base: o.base, head: o.head });
  } catch (err) {
    return { why: `${o.branch}'s spec drafts couldn't be read: ${err instanceof Error ? err.message : String(err)}` };
  }
  const target = o.target ?? "the target";
  if (own.length) return { why: `${o.branch} still carries its spec drafts in git (${own.join(", ")}), and a push would bring them to ${target}: Land it again from its folder, which sets them aside first` };
  if (edited.length) return { why: `${o.branch} changes ${edited.length === 1 ? "an old spec draft" : "old spec drafts"} ${target} already has (${edited.join(", ")}): old drafts on ${target} are only changed there. Undo that change on the branch (git checkout ${target} -- ${edited.map((n) => `${DRAFTS_DIR}/${n}`).join(" ")}) and Land again` };
  return { sha: o.head };
}

/** The old drafts `base` tracks that `head` still tracks with other content (an edit, never a removal). */
export async function oldDraftsEdited(git: (args: string[], cwd: string) => Promise<{ code: number; stdout: string; stderr?: string }>, cwd: string, o: { base: string; head: string }): Promise<string[]> {
  const theirs = await trackedDraftFolders(git, cwd, o.base);
  const out: string[] = [];
  for (const n of theirs) {
    const [a, b] = await Promise.all([o.base, o.head].map(async (rev) => (await git(["rev-parse", "--verify", "-q", `${rev}:${DRAFTS_DIR}/${n}`], cwd)).stdout.trim()));
    if (b && a !== b) out.push(n);
  }
  return out;
}

export type BranchPushResult = { state: "pushed"; sha: string; from: string | null } | { state: "refused"; why: string; hits?: string[] };

/**
 * Push `tip` to origin as `refs/heads/<branch>`: never while a push hold is on, never before the scan passes over
 * everything origin's `base` lacks up to the tip (and `texts`, the request's words), fast-forward only. A branch
 * origin already has must be in the tip's history (Land Again adds on top, never rewrites; q6).
 */
export async function pushBranch(git: Git, root: string, o: { branch: string; tip: string; base: string; namesFile?: string | undefined; allowFile?: string; holdFile?: string; texts?: { label: string; text: string }[]; remote?: string }): Promise<BranchPushResult> {
  const to = o.remote ?? "origin";
  const remotes = await git(["remote"], root);
  if (!remotes.stdout.split("\n").includes(to)) return { state: "refused", why: `no remote named ${to}: nothing to publish to` };
  if (o.holdFile) {
    let hold: string | null = null;
    try {
      hold = readFileSync(o.holdFile, "utf8").trim() || "a push hold is on";
    } catch {}
    if (hold) return { state: "refused", why: `held: ${hold.split("\n")[0]}` };
  }
  const ls = await git(["ls-remote", to, `refs/heads/${o.branch}`], root, { timeoutMs: 60_000 });
  if (ls.code !== 0) return { state: "refused", why: `${to} can't be read: ${firstLine(ls.stderr)}` };
  const remote = ls.stdout.split(/\s/)[0] || null;
  if (remote && remote !== o.tip) {
    if (!(await revParse(git, root, remote))) return { state: "refused", why: `${to}'s ${o.branch} (${remote.slice(0, 7)}) has commits this repository doesn't: someone pushed to it; never forced` };
    if (!(await isAncestor(git, root, remote, o.tip))) return { state: "refused", why: `${to}'s ${o.branch} (${remote.slice(0, 7)}) isn't in the tested commit's history: never forced` };
  }
  const scan = await scanPublication(git, { repo: root, range: `${o.base}..${o.tip}`, namesFile: o.namesFile, ...(o.texts ? { texts: o.texts } : {}), ...(o.allowFile ? { allowed: allowedKeys(o.allowFile) } : {}) });
  if (!scan.ok) return { state: "refused", why: scan.why, hits: scan.hits };
  if (remote === o.tip) return { state: "pushed", sha: o.tip, from: remote };
  const r = await git(["push", "--porcelain", to, `${o.tip}:refs/heads/${o.branch}`], root, { timeoutMs: 180_000, env: { ...process.env, GIT_TERMINAL_PROMPT: "0", ...noBackgroundCleanupEnv() } });
  if (r.code !== 0) return { state: "refused", why: `${to} refused the push: ${firstLine(r.stderr || r.stdout)}` };
  return { state: "pushed", sha: o.tip, from: remote };
}

/** What the remote's branch is now (null: none). */
export async function remoteBranch(git: Git, root: string, branch: string, remote = "origin"): Promise<{ sha: string | null } | { why: string }> {
  const ls = await git(["ls-remote", remote, `refs/heads/${branch}`], root, { timeoutMs: 60_000 });
  if (ls.code !== 0) return { why: `${remote} can't be read: ${firstLine(ls.stderr)}` };
  return { sha: ls.stdout.split(/\s/)[0] || null };
}

export type UpdateMainResult =
  | { kind: "current"; head: string }
  | { kind: "updated"; from: string; to: string; parents: string[] }
  | { kind: "refused"; why: string };

/**
 * Update Local Main (q11): the local target fast-forwarded to origin's, as the queue moves it after a landing
 * (land.ts landTip: the main checkout too, only when clean; never forced). Refused, with the reason, when the
 * checkout holding it has uncommitted edits or local main has commits origin lacks; nothing pauses.
 */
export async function updateLocalMain(git: Git, root: string, target: string, remote = "origin"): Promise<UpdateMainResult> {
  const f = await fetchTarget(git, root, target, remote);
  if ("why" in f) return { kind: "refused", why: f.why };
  const local = await revParse(git, root, `refs/heads/${target}`);
  if (!local) return { kind: "refused", why: `no branch ${target} in ${root}` };
  if (local === f.sha) return { kind: "current", head: local };
  if (!(await isAncestor(git, root, local, f.sha))) {
    const n = await countBetween(git, root, f.sha, local);
    return { kind: "refused", why: `local ${target} has ${n} commit${n === 1 ? "" : "s"} ${remote}'s doesn't: it isn't moved (never forced)` };
  }
  const parents = await firstParents(git, root, local, f.sha);
  const r = await landTip(git, root, target, local, f.sha);
  if (r.kind === "landed") return { kind: "updated", from: local, to: f.sha, parents };
  if (r.kind === "dirty") return { kind: "refused", why: `${r.why}: commit or put them away, then Update Local Main again` };
  return { kind: "refused", why: `local ${target} moved meanwhile: try again` };
}

/** How far local main is behind origin's (as last fetched); 0 when level or unknown. */
export async function localBehind(git: Git, root: string, target: string, remoteName = "origin"): Promise<number> {
  const local = await revParse(git, root, `refs/heads/${target}`);
  const remote = await revParse(git, root, `refs/remotes/${remoteName}/${target}`);
  if (!local || !remote || local === remote) return 0;
  return countBetween(git, root, local, remote);
}
