/**
 * Whether a branch only ever followed its target: the one proof behind "No commits yet" on a branch whose head moved
 * past the commit it was cut at. Git's ancestry can't tell such a branch from one whose commits landed (both tips are
 * in the target), so this reads the branch's reflog. The worktree tool's merge detection (git.ts `probeMerge`) and every
 * reading of Sova's server use this one implementation. Node builtins only, git by argv.
 *
 * It decides labels. Nothing that removes a folder or deletes a branch may rest on it: those ask ancestry.
 */
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { type GitRun, NO_ANSWER } from "./own-drafts.ts";

export interface FollowedQuestion {
	/** A folder of the repository: the worktree, or any other checkout once its folder is gone. */
	cwd: string;
	branch: string;
	/** The commit the branch is recorded to start at. Always a recorded one: a reflog's own first line is no base, since
	 *  a branch made again at its tip (restored, moved from another host) opens its reflog on top of its own work. */
	base: string;
	/** The branch's commit now. */
	tip: string;
	/** The branches it may have followed: the one it was cut from and the one it lands on. */
	targets: readonly (string | undefined)[];
	/** The repository's common git dir, when the caller knows it (else git is asked). */
	commonDir?: string;
	/** The reflog itself, kept by a caller whose branch is gone by now (`keptReflog`). */
	reflog?: string;
}

const ZERO = /^0+$/;
const LINE = /^([0-9a-f]{40,64}) ([0-9a-f]{40,64}) [^\t]*(?:\t(.*))?$/;
/** A fast-forward or a reset, naming where to. `-m` on a fast-forward leaves git's own note after it. */
const MOVES = [/^merge (\S+): Fast-forward(?: \(no commit created; -m option ignored\))?$/, /^reset: moving to (\S+)$/, /^branch: Reset to (\S+)$/];
/** `git pull <remote> <branch>`, "." being this repository. */
const PULL = /^pull(?: -\S+)* (\S+) (\S+): Fast-forward$/;

/** A ref as a person may write it, without its namespace: refs/heads/master and master, refs/remotes/origin/master and origin/master. */
const short = (ref: string): string => ref.replace(/^refs\/(?:heads|remotes)\//, "");

/**
 * The branches a reflog says the branch was moved onto, or null when it proves nothing: it isn't whole from the line that
 * made the branch (a head that expired may hide work, and a later return to `base`), a line is missing (each must start
 * where the one before ended), `base` is never passed, the last doesn't end at `tip`, or a line is anything but a move
 * onto a named branch (a commit, a real merge, a cherry-pick, a rebase; a move onto a commit id is simply a name no
 * target has). A line that moved nothing says nothing.
 */
export function movesSince(text: string, base: string, tip: string): string[] | null {
	const lines = text.split("\n").filter(Boolean).map((l) => LINE.exec(l));
	const first = lines[0];
	if (!first || !ZERO.test(first[1]!)) return null;
	const onto = new Set<string>();
	let at = first[2]!;
	let passed = at === base;
	for (const m of lines.slice(1)) {
		if (!m || m[1] !== at) return null;
		if (m[2] === at) continue;
		at = m[2]!;
		passed ||= at === base;
		const said = m[3] ?? "";
		const pull = PULL.exec(said);
		const name = pull ? (pull[1] === "." ? pull[2] : `${pull[1]}/${short(pull[2]!)}`) : MOVES.map((re) => re.exec(said)?.[1]).find(Boolean);
		if (!name) return null;
		onto.add(short(name));
	}
	return passed && at === tip ? [...onto] : null;
}

/** A git that gave no answer proves nothing and disproves nothing: the caller must not keep a word made of it. */
const answered = <R extends { code: number }>(r: R): R => {
	if (r.code === NO_ANSWER) throw new Error("git gave no answer about the branch's history");
	return r;
};

/** A branch's reflog, read without git, for a question asked once the branch is gone; undefined: it can't be read, which is
 *  not the same as having none (""). */
export function keptReflog(commonDir: string, branch: string): string | undefined {
	try {
		return readFileSync(join(commonDir, "logs", "refs", "heads", branch), "utf8");
	} catch (err) {
		return (err as NodeJS.ErrnoException).code === "ENOENT" ? "" : undefined;
	}
}

/** The branch's reflog; "" when it has none (never kept, expired whole, a reftable repository). */
async function reflogOf(git: GitRun, q: FollowedQuestion): Promise<string> {
	if (q.reflog !== undefined) return q.reflog;
	let file = q.commonDir ? join(q.commonDir, "logs", "refs", "heads", q.branch) : "";
	if (!file) {
		const p = answered(await git(["rev-parse", "--git-path", `logs/refs/heads/${q.branch}`], q.cwd));
		// Git not naming the file is no word that there is none.
		if (p.code !== 0 || !p.stdout.trim()) throw new Error("git rev-parse --git-path failed");
		file = resolve(q.cwd, p.stdout.trim());
	}
	try {
		// The file itself: `git reflog show` gives no old value, and a gap (lines expired in the middle) hides there.
		return readFileSync(file, "utf8");
	} catch (err) {
		// There and unreadable is no more a word that there is none.
		const { code } = err as NodeJS.ErrnoException;
		if (code !== "ENOENT" && code !== "ENOTDIR") throw err;
		return "";
	}
}

/**
 * True only on proof: the reflog runs unbroken from the branch's start to its tip, and every move in it was onto one of
 * `targets`, by name, or that target's upstream (`origin/<target>`, or the remote branch the repository is configured with). A branch
 * still at its start is one too. No proof is false, and git's ancestry then stands: a reflog that is missing, expired or
 * gapped never hides work, not even for a tip still at `base`, which may be recorded on top of work that landed before. Asked
 * of a branch whose tip is in its target; it says nothing of commits the target lacks. Throws
 * when git failed or was killed, or the reflog is there and can't be read: that is no answer, so no word may be made of it.
 */
export async function onlyFollowed(git: GitRun, q: FollowedQuestion): Promise<boolean> {
	const text = await reflogOf(git, q);
	const moves = movesSince(text, q.base, q.tip);
	if (!moves) return false;
	const targets = [...new Set(q.targets.filter((t): t is string => !!t).map(short))];
	const rest = moves.filter((m) => !targets.some((t) => m === t || m === `origin/${t}`));
	if (!rest.length) return true;
	if (!targets.length) return false;
	// Only a move onto something else asks git: the target may track a branch of another name.
	const up = answered(await git(["for-each-ref", "--format=%(upstream)", ...targets.map((t) => `refs/heads/${t}`)], q.cwd));
	if (up.code !== 0) throw new Error("git for-each-ref failed");
	// A remote's branch only: a target set to track another local branch follows that branch's work, not its own upstream.
	const upstreams = up.stdout.split("\n").filter((u) => u.startsWith("refs/remotes/")).map(short);
	return rest.every((m) => upstreams.includes(m));
}
