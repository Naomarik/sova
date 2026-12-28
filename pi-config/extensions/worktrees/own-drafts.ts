/**
 * Which spec drafts are a branch's own, the one rule every landing to the main branch follows: the worktree tool's
 * merge (spec.ts `landDocs`, git.ts `mergeKeepingTargetDrafts`) and Sova's merge queue (it imports this file). A draft
 * is an ordinary file of its branch; only the official spec it produces reaches the main branch. A draft the target
 * already has (an old draft committed on the main branch) is never the branch's, even one the branch edits: never
 * landed, and its edit never reaches the target (a branch that removes one whole removes it there: git.ts
 * mergeKeepingTargetDrafts). Git by argument list through a passed runner; node builtins only.
 */

export const DRAFTS_DIR = ".sova/spec/drafts";
export const DRAFTS_PREFIX = `${DRAFTS_DIR}/`;

/** The code of a git that gave no exit status: killed, timed out, cut short, or never started. No program can exit with
 *  it, so no caller testing for an answer (1 is one: "no such branch", "not an ancestor", "they differ") takes it for one. */
export const NO_ANSWER = -1;

/** Runs git with `args` in `cwd`; never throws (a failure is a nonzero code, NO_ANSWER where git gave none). */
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
 * names, in `names`' order. Throws when git fails (never read as "not the branch's": a committed draft would be dropped).
 */
export async function ownDrafts(git: GitRun, cwd: string, o: { target: string; commit: string; names: readonly string[] }): Promise<string[]> {
	if (!o.names.length) return [];
	const m = await git(["merge-base", o.target, o.commit], cwd);
	// Exit 1 with nothing said: no common ancestor. Anything else unread is git's failure.
	if (m.code !== 0 && !(m.code === 1 && !m.stdout.trim())) throw new Error(`git merge-base ${o.target} ${o.commit} failed (exit ${m.code})`);
	const mb = m.stdout.trim() || o.target;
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
		if (d.code !== 0) throw new Error(`git diff ${mb.slice(0, 12)}..${o.commit.slice(0, 12)} -- ${DRAFTS_DIR}/${n} failed (exit ${d.code})`);
		if (d.stdout.trim()) out.push(n);
	}
	return out;
}
