/**
 * A branch's spec drafts never reach the target (alignment al_1): whatever the branch commits under
 * `.sova/spec/drafts/` stays its own, and only the official spec its drafts make lands. In what the queue lands, the
 * drafts folder is exactly the target's: a draft the target already has (an old one, q1) stays byte for byte as the
 * target has it, and every draft path the branch adds or changes is left out. A conflict in drafts alone is settled the
 * same way, by the queue itself, and is never anyone's conflict.
 *
 * keepTargetDrafts is only for folders Sova owns (the merge copy, a scratch copy): the working tree's drafts folder is
 * replaced.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DRAFTS_DIR } from "../../pi-config/extensions/worktrees/own-drafts.ts";

type Run = (args: string[], cwd: string, env?: Record<string, string>) => Promise<{ code: number | null; out: string }>;

/**
 * In `cwd`, whose index holds a merge's result (a merge in progress, conflicted or not, or HEAD the merge), make the
 * index's and working tree's `.sova/spec/drafts/` exactly `target`'s. → whether anything changed; throws when git
 * refuses (the caller's machine failure).
 */
export async function keepTargetDrafts(git: Run, cwd: string, target: string, removed: readonly string[] = []): Promise<boolean> {
  const unmerged = (await git(["diff", "--name-only", "--diff-filter=U", "--", DRAFTS_DIR], cwd)).out.split("\n").filter(Boolean);
  const gone = removed.map((n) => `${DRAFTS_DIR}/${n}`);
  const differ = await git(["diff", "--cached", "--quiet", target, "--", DRAFTS_DIR, ...gone.map((p) => `:(exclude)${p}`)], cwd);
  const left = gone.length ? (await git(["ls-files", "--", ...gone], cwd)).out.trim() : "";
  if (!unmerged.length && differ.code === 0 && !left) return false;
  const must = async (args: string[]) => {
    const r = await git(args, cwd);
    if (r.code !== 0) throw new Error(`git ${args[0]} failed while leaving the branch's spec drafts out: ${r.out.trim().split("\n").slice(-1)[0] ?? ""}`);
  };
  await must(["rm", "-r", "-q", "-f", "--cached", "--ignore-unmatch", "--", DRAFTS_DIR]);
  rmSync(join(cwd, ...DRAFTS_DIR.split("/")), { recursive: true, force: true });
  if ((await git(["cat-file", "-e", `${target}:${DRAFTS_DIR}`], cwd)).code === 0) await must(["checkout", target, "--", DRAFTS_DIR]);
  // An old draft the branch removed: its removal lands (al_1 q8).
  if (gone.length) {
    await must(["rm", "-r", "-q", "-f", "--cached", "--ignore-unmatch", "--", ...gone]);
    for (const p of gone) rmSync(join(cwd, ...p.split("/")), { recursive: true, force: true });
  }
  return true;
}

/**
 * The old drafts the branch removes (al_1 q8): folders tracked at the merge base of `base` and `commit` that `commit`
 * no longer tracks. Their removal lands; nothing else of the branch's drafts does. Throws when git fails.
 */
export async function removedDrafts(git: Run, cwd: string, o: { base: string; commit: string }): Promise<string[]> {
  const mb = (await git(["merge-base", o.base, o.commit], cwd)).out.trim().split("\n")[0] ?? "";
  if (!mb) return [];
  const [then, mine] = await Promise.all([folders(git, cwd, mb), folders(git, cwd, o.commit)]);
  const now = new Set(mine);
  return then.filter((n) => !now.has(n));
}

/**
 * The old drafts the branch edits (al_1 q8): folders `base` tracks that `commit` still tracks, changed by the branch
 * since their merge base and different from `base`'s. Such an edit never lands; the landing names it ("its change to
 * <names> was left out"). Throws when git fails.
 */
export async function editedOldDrafts(git: Run, cwd: string, o: { base: string; commit: string }): Promise<string[]> {
  const theirs = await folders(git, cwd, o.base);
  if (!theirs.length) return [];
  const mb = (await git(["merge-base", o.base, o.commit], cwd)).out.trim().split("\n")[0] ?? "";
  const sub = async (rev: string, n: string) => (rev ? (await git(["rev-parse", "--verify", "-q", `${rev}:${DRAFTS_DIR}/${n}`], cwd)).out.trim() : "");
  const out: string[] = [];
  for (const n of theirs) {
    const [b, c, m] = await Promise.all([sub(o.base, n), sub(o.commit, n), sub(mb, n)]);
    if (c && c !== b && c !== m) out.push(n);
  }
  return out;
}

/** The draft folders tracked at `rev`, sorted. Throws when git fails. */
async function folders(git: Run, cwd: string, rev: string): Promise<string[]> {
  const r = await git(["ls-tree", "-d", "-z", "--name-only", rev, "--", `${DRAFTS_DIR}/`], cwd);
  if (r.code !== 0) throw new Error(`git ls-tree ${rev.slice(0, 12)} failed: ${r.out.trim().split("\n").slice(-1)[0] ?? ""}`);
  return r.out.split("\0").filter(Boolean).map((p) => p.slice(DRAFTS_DIR.length + 1)).filter((n) => n && !n.includes("/")).sort();
}

/**
 * What a merge of `commit` onto `base` merges instead of it: a stand-in that changes no draft against their merge base
 * but the removal of an old draft (its drafts folder set to the merge base's, less the old drafts `commit` removed, al_1
 * q8; one parent, `commit`), so none of the branch's draft edits enters the
 * merge anywhere. Git's rename detection would otherwise carry an edit to a landed draft's `spec/` file onto the
 * official claim file its landing made from it (the target "renamed" the draft's file there), around the spec tool.
 * `commit` itself when it changes no draft. The merge commit names `commit` as its parent, never the stand-in.
 * Author and dates are commit's, so the same inputs make the same stand-in. Throws when git refuses.
 */
export async function draftsNeutral(git: Run, cwd: string, o: { base: string; commit: string }): Promise<string> {
  const mb = (await git(["merge-base", o.base, o.commit], cwd)).out.trim().split("\n")[0] ?? "";
  if (!mb) return o.commit;
  const sub = async (rev: string) => {
    const r = await git(["rev-parse", "--verify", "-q", `${rev}:${DRAFTS_DIR}`], cwd);
    return r.code === 0 ? r.out.trim() : "";
  };
  const [mine, then] = await Promise.all([sub(o.commit), sub(mb)]);
  if (mine === then) return o.commit;
  // An old draft the branch removed stays removed in the stand-in: its removal lands (al_1 q8).
  const removed = await removedDrafts(git, cwd, o);
  const tmp = mkdtempSync(join(tmpdir(), "sova-drafts-neutral-"));
  try {
    const index = { GIT_INDEX_FILE: join(tmp, "index") };
    const step = async (args: string[], env: Record<string, string> = index) => {
      const r = await git(args, cwd, env);
      if (r.code !== 0) throw new Error(`git ${args[0]} failed while setting the branch's spec drafts aside: ${r.out.trim().split("\n").slice(-1)[0] ?? ""}`);
      return r.out.trim();
    };
    await step(["read-tree", o.commit]);
    await step(["rm", "-r", "-q", "-f", "--cached", "--ignore-unmatch", "--", DRAFTS_DIR]);
    if (then) await step(["read-tree", `--prefix=${DRAFTS_DIR}/`, then]);
    if (removed.length) await step(["rm", "-r", "-q", "-f", "--cached", "--ignore-unmatch", "--", ...removed.map((n) => `${DRAFTS_DIR}/${n}`)]);
    const tree = await step(["write-tree"]);
    // Nothing but removals: the commit itself is its own stand-in (a plain merge, the project's hooks included).
    if (tree === (await step(["rev-parse", `${o.commit}^{tree}`], {}))) return o.commit;
    const [an = "", ae = "", ad = "", cn = "", ce = "", cd = ""] = (await step(["log", "-1", "--format=%an%x00%ae%x00%aI%x00%cn%x00%ce%x00%cI", o.commit], {})).split("\0");
    const who = { GIT_AUTHOR_NAME: an || "Sova", GIT_AUTHOR_EMAIL: ae || "sova@localhost", GIT_AUTHOR_DATE: ad, GIT_COMMITTER_NAME: cn || "Sova", GIT_COMMITTER_EMAIL: ce || "sova@localhost", GIT_COMMITTER_DATE: cd };
    return await step(["commit-tree", tree, "-p", o.commit, "-m", `${o.commit.slice(0, 12)} with its spec drafts set aside (merge stand-in, never landed)`], who);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

/** The git dir path git names for `name` in `cwd` (MERGE_HEAD in a worktree lives in its own git dir). */
export async function gitPath(git: Run, cwd: string, name: string): Promise<string> {
  const p = (await git(["rev-parse", "--path-format=absolute", "--git-path", name], cwd)).out.trim();
  if (!p) throw new Error(`git can't say where ${name} is in ${cwd}`);
  return p;
}
