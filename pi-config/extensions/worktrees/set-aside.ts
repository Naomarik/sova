/**
 * Setting a branch's spec drafts aside at Land (al_1 a10): one commit on the branch takes the draft folders it tracks,
 * and the target does not, out of git; the files stay in the branch's folder, kept out of git by an untracked
 * self-ignoring `.gitignore` (`*`) in each folder. From then on the branch and the main branch agree about drafts, so
 * a catch-up deletes nothing and Land Again works. Used by every landing route: Sova's merge queue at Land (it imports
 * this file, never the reverse) and the worktree tool's merge without a queue.
 *
 * Race-safe by construction: the commit is made in a private index (nothing the chat staged is swept in), the branch
 * moves only if it is still at the head read (`update-ref HEAD <new> <old>`), then only those folders leave the real
 * index. A chat committing at the same instant, or a locked index, undoes everything: busy, try again. A folder with no
 * `.sova/spec`, or no tracked draft folder the target lacks, costs one existsSync or one `ls-tree` and changes nothing.
 * Node builtins and a passed git runner only.
 */

import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { DRAFTS_DIR } from "./own-drafts.ts";

/** Runs git with `args` in `cwd`, `env` added to the process's; never throws (a failure is a nonzero code). */
export type GitEnvRun = (args: string[], cwd: string, env?: Record<string, string>) => Promise<{ code: number; stdout: string; stderr?: string }>;

export type SetAside =
	/** Nothing to set aside: no spec, or no draft folder tracked at HEAD that the target lacks. Nothing changed. */
	| { kind: "none" }
	/** HEAD moved from `from` to `commit`, whose only change is the removal of `names`' folders from git. */
	| { kind: "set-aside"; from: string; commit: string; names: string[]; /** The ignore files written over, by draft: what each held, null for none (one already there isn't named). */ ignores?: Record<string, string | null> }
	/** The folder moved or its index is locked (the chat is at work): nothing changed, try again. */
	| { kind: "busy"; why: string }
	/** Git failed (not on a branch, no identity, an unreadable target): nothing changed. */
	| { kind: "failed"; why: string };

/** The ignore file each set-aside folder keeps (untracked, ignoring itself too). */
export const KEEP_LOCAL = "*\n";

/** The set-aside commit's subject: this, a colon, and the names. */
export const SET_ASIDE_SUBJECT = "Spec drafts set aside for landing";
export const setAsideMessage = (names: readonly string[]): string => `${SET_ASIDE_SUBJECT}: ${names.join(", ")}`;

/** The draft folders tracked at `rev` (`ls-tree -d`), sorted; none when it has no drafts folder. Throws on a git failure. */
export async function trackedDraftFolders(git: GitEnvRun, cwd: string, rev: string): Promise<string[]> {
	const r = await git(["ls-tree", "-d", "-z", "--name-only", rev, "--", `${DRAFTS_DIR}/`], cwd);
	if (r.code !== 0) throw new Error(`git ls-tree ${rev} failed: ${line(r.stderr || r.stdout)}`);
	return r.stdout.split("\0").filter(Boolean).map((p) => p.slice(DRAFTS_DIR.length + 1)).filter((n) => n && !n.includes("/")).sort();
}

/** The draft folders `commit` tracks that `target` does not: the branch's own drafts in git, the ones Land sets aside. */
export async function draftsToSetAside(git: GitEnvRun, cwd: string, o: { target: string; commit: string }): Promise<string[]> {
	const mine = await trackedDraftFolders(git, cwd, o.commit);
	if (!mine.length) return [];
	const theirs = new Set(await trackedDraftFolders(git, cwd, o.target));
	return mine.filter((n) => !theirs.has(n));
}

const line = (s: string | undefined): string => (s ?? "").trim().split("\n")[0] ?? "";
const folder = (n: string) => `${DRAFTS_DIR}/${n}`;

/** The index lock of the folder's own index (a linked worktree has its own). */
async function indexLocked(git: GitEnvRun, cwd: string): Promise<boolean> {
	const r = await git(["rev-parse", "--git-path", "index.lock"], cwd);
	const p = r.stdout.trim();
	return r.code === 0 && !!p && existsSync(isAbsolute(p) ? p : join(cwd, p));
}

/** Write each folder's ignore file; → what was there before, by draft, and an undo that puts it back. */
function writeIgnores(cwd: string, names: readonly string[]): { undo: () => void; before: Record<string, string | null> } {
	const before: Record<string, string | null> = {};
	for (const n of names) {
		const p = join(cwd, folder(n), ".gitignore");
		const had = existsSync(p) ? readFileSync(p, "utf8") : null;
		if (had?.trim() === "*") continue;
		if (!existsSync(join(cwd, folder(n)))) continue; // nothing on disk to keep
		writeFileSync(p, KEEP_LOCAL);
		before[n] = had;
	}
	return { before, undo: () => putBackIgnores(cwd, before) };
}

function putBackIgnores(cwd: string, before: Record<string, string | null>): void {
	for (const [n, had] of Object.entries(before)) {
		const p = join(cwd, folder(n), ".gitignore");
		try {
			if (had === null) rmSync(p, { force: true });
			else writeFileSync(p, had);
		} catch {
			/* best effort */
		}
	}
}

/** The identity the commit is made with: git's configured one, else HEAD's committer (so a bare machine still works). */
async function identity(git: GitEnvRun, cwd: string, head: string): Promise<Record<string, string>> {
	if ((await git(["var", "GIT_COMMITTER_IDENT"], cwd)).code === 0 && (await git(["var", "GIT_AUTHOR_IDENT"], cwd)).code === 0) return {};
	const [n, e] = (await git(["log", "-1", "--format=%cn%x00%ce", head], cwd)).stdout.trim().split("\0");
	return n && e ? { GIT_AUTHOR_NAME: n, GIT_AUTHOR_EMAIL: e, GIT_COMMITTER_NAME: n, GIT_COMMITTER_EMAIL: e } : {};
}

/**
 * Set aside the drafts of the branch checked out in `cwd` (al_1 q6): the draft folders tracked at HEAD that `target` (a
 * revision: the main branch) does not track, never an old draft the target has. `expect`: the head the caller read
 * (Land's pinned commit); HEAD elsewhere is busy. The caller has checked the folder is at rest (no uncommitted files),
 * or passes `force` to take the folders out of the index whatever they hold there (an uncommitted draft edit the
 * worktree merge lands too); the files on disk are never touched either way. `only`: of those folders, only these
 * (the safety net sets aside only drafts proved landed).
 */
export async function setAsideDrafts(git: GitEnvRun, cwd: string, o: { target: string; expect?: string; force?: boolean; only?: readonly string[] }): Promise<SetAside> {
	if (!existsSync(join(cwd, ".sova/spec"))) return { kind: "none" };
	const head = (await git(["rev-parse", "--verify", "-q", "HEAD"], cwd)).stdout.trim();
	if (!head) return { kind: "failed", why: `${cwd} has no commit checked out` };
	let names: string[];
	try {
		names = await draftsToSetAside(git, cwd, { target: o.target, commit: head });
		if (o.only) names = names.filter((n) => o.only!.includes(n));
	} catch (e) {
		return { kind: "failed", why: (e as Error).message };
	}
	if (!names.length) return { kind: "none" };
	if (o.expect && o.expect !== head) return { kind: "busy", why: `${cwd} moved to ${head.slice(0, 7)} since Land read ${o.expect.slice(0, 7)}: the folder is busy, try again` };
	if ((await git(["symbolic-ref", "-q", "HEAD"], cwd)).code !== 0) return { kind: "failed", why: `${cwd} isn't on a branch` };
	const busy = `${cwd} is busy (git is at work there): its spec drafts couldn't be set aside, try again`;
	if (await indexLocked(git, cwd)) return { kind: "busy", why: busy };
	const paths = names.map(folder);
	const { undo: undoIgnores, before: ignores } = writeIgnores(cwd, names);
	const tmp = mkdtempSync(join(tmpdir(), "sova-set-aside-"));
	try {
		const index = { GIT_INDEX_FILE: join(tmp, "index") };
		const step = async (args: string[], env: Record<string, string> = index) => {
			const r = await git(args, cwd, env);
			if (r.code !== 0) throw new Error(`git ${args[0]}: ${line(r.stderr || r.stdout)}`);
			return r.stdout.trim();
		};
		let commit: string;
		try {
			await step(["read-tree", head]);
			await step(["rm", "-r", "-q", "--cached", "--", ...paths]);
			const tree = await step(["write-tree"]);
			commit = await step(["commit-tree", tree, "-p", head, "-m", setAsideMessage(names)], { ...index, ...(await identity(git, cwd, head)) });
		} catch (e) {
			undoIgnores();
			return { kind: "failed", why: `setting ${names.join(", ")} aside failed: ${(e as Error).message}` };
		}
		const moved = await git(["update-ref", "-m", setAsideMessage(names), "HEAD", commit, head], cwd);
		if (moved.code !== 0) {
			undoIgnores();
			return { kind: "busy", why: `${cwd} moved while its spec drafts were set aside: the folder is busy, try again` };
		}
		const rm = (await indexLocked(git, cwd)) ? { code: 1 } : await git(["rm", "-r", "-q", "--cached", ...(o.force ? ["-f"] : []), "--", ...paths], cwd);
		if (rm.code !== 0) {
			await git(["update-ref", "-m", "spec drafts set aside: undone", "HEAD", head, commit], cwd);
			undoIgnores();
			return { kind: "busy", why: busy };
		}
		return { kind: "set-aside", from: head, commit, names, ignores };
	} finally {
		rmSync(tmp, { recursive: true, force: true });
	}
}

/**
 * Take a set-aside back (a landing that could not go on): HEAD from `commit` back to `from` (only while it is still
 * there), the folders' index entries put back from `from`, and each ignore file the set-aside wrote back to what it was
 * (one a chat edited since is left). → whether it was taken back.
 */
export async function takeBackSetAside(git: GitEnvRun, cwd: string, s: { from: string; commit: string; names: readonly string[]; ignores?: Record<string, string | null> }): Promise<boolean> {
	if ((await git(["update-ref", "-m", "spec drafts set aside: taken back", "HEAD", s.from, s.commit], cwd)).code !== 0) return false;
	const paths = s.names.map(folder);
	await git(["reset", "-q", s.from, "--", ...paths], cwd);
	const mine = Object.entries(s.ignores ?? {}).filter(([n]) => {
		try {
			return readFileSync(join(cwd, folder(n), ".gitignore"), "utf8") === KEEP_LOCAL;
		} catch {
			return false;
		}
	});
	putBackIgnores(cwd, Object.fromEntries(mine));
	return true;
}
