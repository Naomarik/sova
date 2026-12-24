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
import type { GitRun } from "./own-drafts.ts";

export interface FollowedQuestion {
	/** A folder of the repository: the worktree, or any other checkout once its folder is gone. */
	cwd: string;
	branch: string;
	/** The commit the branch is recorded to start at; absent: the one its reflog was opened with. */
	base?: string;
	/** The branch's commit now. */
	tip: string;
	/** The branches it may have followed: the one it was cut from and the one it lands on. */
	targets: readonly (string | undefined)[];
	/** The repository's common git dir, when the caller knows it (else git is asked). */
	commonDir?: string;
}

const ZERO = /^0+$/;
const LINE = /^([0-9a-f]{40,64}) ([0-9a-f]{40,64}) [^\t]*(?:\t(.*))?$/;
/** A fast-forward or a reset, naming where to. `-m` on a fast-forward leaves git's own note after it. */
const MOVES = [/^merge (\S+): Fast-forward(?: \(no commit created; -m option ignored\))?$/, /^reset: moving to (\S+)$/, /^branch: Reset to (\S+)$/];
/** `git pull <remote> <branch>`, "." being this repository. */
const PULL = /^pull(?: -\S+)* (\S+) (\S+): Fast-forward$/;

/** A ref as a person may write it, without its namespace: refs/heads/master and master, refs/remotes/origin/master and origin/master. */
const short = (ref: string): string => ref.replace(/^refs\/(?:heads|remotes)\//, "");

/** The commit a branch's reflog was opened at, when it still reaches back to it. */
export function reflogStart(text: string): string | undefined {
	const [, from, to] = LINE.exec(text.split("\n", 1)[0] ?? "") ?? [];
	return from && ZERO.test(from) ? to : undefined;
}

/**
 * The branches a reflog says the branch was moved onto since `base`, or null when it proves nothing: it doesn't reach
 * `base`, a line is missing (each must start where the one before ended), the last doesn't end at `tip`, or a line is
 * anything but a move onto a named branch (a commit, a real merge, a cherry-pick, a rebase, a move onto a commit id is
 * simply a name no target has). A line that moved nothing says nothing.
 */
export function movesSince(text: string, base: string, tip: string): string[] | null {
	const lines = text.split("\n").filter(Boolean).map((l) => LINE.exec(l));
	const start = lines.findIndex((m) => m?.[2] === base);
	if (start < 0) return null;
	const onto = new Set<string>();
	let at = base;
	for (const m of lines.slice(start + 1)) {
		if (!m || m[1] !== at) return null;
		if (m[2] === at) continue;
		at = m[2]!;
		const said = m[3] ?? "";
		const pull = PULL.exec(said);
		const name = pull ? (pull[1] === "." ? pull[2] : `${pull[1]}/${short(pull[2]!)}`) : MOVES.map((re) => re.exec(said)?.[1]).find(Boolean);
		if (!name) return null;
		onto.add(short(name));
	}
	return at === tip ? [...onto] : null;
}

/** The branch's reflog; "" when it has none (never kept, expired whole, a reftable repository). */
async function reflogOf(git: GitRun, q: FollowedQuestion): Promise<string> {
	try {
		let file = q.commonDir ? join(q.commonDir, "logs", "refs", "heads", q.branch) : "";
		if (!file) {
			const p = await git(["rev-parse", "--git-path", `logs/refs/heads/${q.branch}`], q.cwd);
			if (p.code !== 0 || !p.stdout.trim()) return "";
			file = resolve(q.cwd, p.stdout.trim());
		}
		// The file itself: `git reflog show` gives no old value, and a gap (lines expired in the middle) hides there.
		return readFileSync(file, "utf8");
	} catch {
		return "";
	}
}

/**
 * True only on proof: the reflog runs unbroken from the branch's start to its tip, and every move in it was onto one of
 * `targets`, by name, or that target's upstream (`origin/<target>`, or what the repository is configured with). A branch
 * still at its start is one too. No proof is false, and git's ancestry then stands: a reflog that is missing, expired or
 * gapped never hides work. Asked of a branch whose tip is in its target; it says nothing of commits the target lacks.
 */
export async function onlyFollowed(git: GitRun, q: FollowedQuestion): Promise<boolean> {
	if (q.base === q.tip) return true;
	const text = await reflogOf(git, q);
	const base = q.base ?? reflogStart(text);
	const moves = base ? movesSince(text, base, q.tip) : null;
	if (!moves) return false;
	const targets = [...new Set(q.targets.filter((t): t is string => !!t).map(short))];
	const rest = moves.filter((m) => !targets.some((t) => m === t || m === `origin/${t}`));
	if (!rest.length) return true;
	if (!targets.length) return false;
	// Only a move onto something else asks git: the target may track a branch of another name.
	const up = await git(["for-each-ref", "--format=%(upstream)", ...targets.map((t) => `refs/heads/${t}`)], q.cwd);
	const upstreams = up.code === 0 ? up.stdout.split("\n").filter(Boolean).map(short) : [];
	return rest.every((m) => upstreams.includes(m));
}
