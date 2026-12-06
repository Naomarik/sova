/**
 * Which spec drafts are a branch's own, the one rule every landing to the main branch follows: the worktree tool's
 * merge (spec.ts `landDocs`, git.ts `mergeKeepingTargetDrafts`) and Sova's merge queue (it imports this file). A draft
 * is an ordinary file of its branch; only the official spec it produces reaches the main branch. A draft the target
 * already has and the branch leaves alone (an old draft committed on the main branch) is never the branch's: never
 * landed, changed or removed by its landing. Git by argument list through a passed runner; node builtins only.
 */

export const DRAFTS_DIR = ".sova/spec/drafts";
export const DRAFTS_PREFIX = `${DRAFTS_DIR}/`;

/** Runs git with `args` in `cwd`; never throws (a failure is a nonzero code). */
export type GitRun = (args: string[], cwd: string) => Promise<{ code: number; stdout: string }>;

/** A repository path under `.sova/spec/drafts/`. */
export const isDraftPath = (p: string): boolean => p.startsWith(DRAFTS_PREFIX);

/** Of a conflict's files, the ones that are not drafts: none means the landing resolves it itself. */
export const nonDraftConflicts = (files: readonly string[]): string[] => files.filter((f) => !isDraftPath(f));

/** A conflict the landing resolves itself, with no one asked: at least one file, every one a draft. */
export const draftsOnly = (files: readonly string[]): boolean => files.length > 0 && nonDraftConflicts(files).length === 0;

/**
 * Of `names` (the draft folders present in the branch's folder), the branch's own. Never one the target tracks (an
 * old draft on the main branch, even one the branch edits). Else one tracked in neither the commit nor their merge
 * base (it carries it uncommitted), or one the branch adds or changes since that merge base (`git diff --name-only
 * <mb>..<commit> -- .sova/spec/drafts/<name>` lists a file: a draft that landed, its folder left out of the target,
 * then edited). `target` and `commit` are revisions; with no merge base the target stands in for it. → the own
 * names, in `names`' order
 */
export async function ownDrafts(git: GitRun, cwd: string, o: { target: string; commit: string; names: readonly string[] }): Promise<string[]> {
	if (!o.names.length) return [];
	const mb = (await git(["merge-base", o.target, o.commit], cwd)).stdout.trim() || o.target;
	const tracked = async (rev: string, n: string) => (await git(["cat-file", "-e", `${rev}:${DRAFTS_DIR}/${n}`], cwd)).code === 0;
	const out: string[] = [];
	for (const n of o.names) {
		// An old draft the target already carries is never the branch's, even edited: never re-promoted.
		if (await tracked(o.target, n)) continue;
		if (!(await tracked(o.commit, n)) && !(await tracked(mb, n))) {
			out.push(n);
			continue;
		}
		const d = await git(["diff", "--name-only", `${mb}..${o.commit}`, "--", `${DRAFTS_DIR}/${n}`], cwd);
		if (d.stdout.trim()) out.push(n);
	}
	return out;
}
