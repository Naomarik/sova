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
export async function keepTargetDrafts(git: Run, cwd: string, target: string): Promise<boolean> {
  const unmerged = (await git(["diff", "--name-only", "--diff-filter=U", "--", DRAFTS_DIR], cwd)).out.split("\n").filter(Boolean);
  const differ = await git(["diff", "--cached", "--quiet", target, "--", DRAFTS_DIR], cwd);
  if (!unmerged.length && differ.code === 0) return false;
  const must = async (args: string[]) => {
    const r = await git(args, cwd);
    if (r.code !== 0) throw new Error(`git ${args[0]} failed while leaving the branch's spec drafts out: ${r.out.trim().split("\n").slice(-1)[0] ?? ""}`);
  };
  await must(["rm", "-r", "-q", "-f", "--cached", "--ignore-unmatch", "--", DRAFTS_DIR]);
  rmSync(join(cwd, ...DRAFTS_DIR.split("/")), { recursive: true, force: true });
  if ((await git(["cat-file", "-e", `${target}:${DRAFTS_DIR}`], cwd)).code === 0) await must(["checkout", target, "--", DRAFTS_DIR]);
  return true;
}

/**
 * What a merge of `commit` onto `base` merges instead of it: a stand-in that changes no draft against their merge base
 * (its drafts folder set to the merge base's; one parent, `commit`), so none of the branch's draft edits enters the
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
    const tree = await step(["write-tree"]);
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
