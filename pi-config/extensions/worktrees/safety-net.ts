/**
 * The safety net for a branch that still carries landed drafts in Git (al_1 a15): an older commit landed with its
 * drafts tracked, or the branch got onto the main branch outside Land. Once its folder is at rest (nothing
 * uncommitted), its landed drafts are set aside on it (set-aside.ts, the guarded commit; busy does nothing) where the
 * target doesn't hold the commit that carried them (a one-commit landing; after a merge-commit landing a set-aside
 * would make the next catch-up a rename/delete conflict, so the draft is left for the catch-up to delete), and a
 * landed draft a plain catch-up with the main branch deleted from the folder is put back as the branch had it, an
 * untracked local file with its self-ignoring `.gitignore` (only a deletion a merge brought, read from the branch's
 * reflog: a draft the chat removed itself stays removed). Only drafts proved landed are touched: a landing receipt (the
 * receipt store `<git-dir>/sova/landed-drafts.json`, or the draft's own draft.json) whose landed commit the target
 * contains, or the store's promotions with the branch's commit of the draft contained in the target. A folder without
 * `.sova/spec` costs one existsSync; one with no tracked draft folder and no receipt does no git write. Called by Sova's
 * server after a landing and on a readiness refresh, and by the worktree tool when a chat's run settles.
 * Node builtins only; git by argument list through a passed runner that applies `env`.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { KEPT_BESIDE, onlyKeptBeside, there } from "./draft-files.ts";
import { DRAFTS_DIR } from "./own-drafts.ts";
import { type GitEnvRun, KEEP_LOCAL, setAsideDrafts, trackedDraftFolders } from "./set-aside.ts";

export type Settled =
	/** Nothing to settle (no spec, no landed draft in Git or missing from the folder). Nothing changed. */
	| { kind: "none" }
	/** The folder holds uncommitted work (or a merge in progress): left alone until it is at rest. */
	| { kind: "not-at-rest"; why: string }
	/** `restored`: landed drafts put back as local files; `setAside`: landed drafts taken out of Git by `commit`. */
	| { kind: "settled"; restored: string[]; setAside: string[]; commit?: string }
	/** The set-aside met a moving folder or a locked index: nothing more changed (a restore already made stays). */
	| { kind: "busy"; why: string; restored: string[] }
	/** Git failed: nothing more changed. */
	| { kind: "failed"; why: string; restored: string[] };

const NAME = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const obj = (x: unknown): x is Record<string, any> => !!x && typeof x === "object" && !Array.isArray(x);
const readJson = (p: string): unknown => {
	try {
		return JSON.parse(readFileSync(p, "utf8"));
	} catch {
		return undefined;
	}
};

/** What proves a draft landed: a landed commit (the target must contain it), or store promotions only. */
interface Proof {
	landed?: string;
	promoted: boolean;
}

/** Each draft's landing proof, from the receipt store and from the draft.json files on disk. */
function proofs(store: string | undefined, draftsDir: string): Map<string, Proof> {
	const out = new Map<string, Proof>();
	const add = (n: string, landed: unknown, promoted: boolean) => {
		if (!NAME.test(n)) return;
		const was = out.get(n) ?? { promoted: false };
		const commit = obj(landed) && typeof landed.commit === "string" && /^[0-9a-f]{40,64}$/.test(landed.commit) ? landed.commit : undefined;
		out.set(n, { landed: was.landed ?? commit, promoted: was.promoted || promoted });
	};
	const s = store ? readJson(store) : undefined;
	if (obj(s) && obj(s.drafts)) for (const [n, v] of Object.entries(s.drafts)) if (obj(v)) add(n, v.landed, Array.isArray(v.promotions) && v.promotions.length > 0);
	let names: string[] = [];
	try {
		names = readdirSync(draftsDir);
	} catch {
		/* no drafts folder */
	}
	for (const n of names) {
		const d = readJson(join(draftsDir, n, "draft.json"));
		if (obj(d) && obj(d.landed)) add(n, d.landed, false);
	}
	return out;
}

/** The last commit on HEAD's history that changed draft `n` (its copy at HEAD is that commit's). */
async function lastTouch(git: GitEnvRun, cwd: string, n: string): Promise<string | undefined> {
	const r = await git(["log", "-1", "--format=%H", "HEAD", "--", `${DRAFTS_DIR}/${n}`], cwd);
	return r.code === 0 ? r.stdout.trim() || undefined : undefined;
}

/**
 * The branch's own copy of draft `n` that a catch-up deleted: walking the branch's reflog newest first, the first
 * position whose tree has the draft, when the step that left it was a merge (`merge …`, `pull …`, `commit (merge)`).
 * A draft the chat removed itself (a commit, a prune of the local files) is never brought back. → that commit
 */
async function deletedByCatchUp(git: GitEnvRun, cwd: string, n: string): Promise<string | undefined> {
	const ref = (await git(["symbolic-ref", "-q", "HEAD"], cwd)).stdout.trim();
	if (!ref) return undefined;
	const r = await git(["reflog", "show", "-n", "100", "--format=%H%x09%gs", ref, "--"], cwd);
	if (r.code !== 0) return undefined;
	const steps = r.stdout.split("\n").filter(Boolean).map((l) => ({ sha: l.slice(0, l.indexOf("\t")), what: l.slice(l.indexOf("\t") + 1) }));
	for (let k = 1; k < steps.length; k++) {
		if ((await git(["cat-file", "-e", `${steps[k]!.sha}:${DRAFTS_DIR}/${n}/draft.json`], cwd)).code !== 0) continue;
		return /^(merge\b|pull\b|commit \(merge\))/.test(steps[k - 1]!.what) ? steps[k]!.sha : undefined;
	}
	return undefined;
}

const contains = async (git: GitEnvRun, cwd: string, target: string, commit: string) => (await git(["merge-base", "--is-ancestor", commit, target], cwd)).code === 0;

/**
 * Settle the landed drafts of the branch checked out in `folder` against `target` (a revision: the main branch). See the
 * file's comment. Never throws.
 */
export async function settleLandedDrafts(git: GitEnvRun, folder: string, o: { target: string }): Promise<Settled> {
	if (!existsSync(join(folder, ".sova", "spec"))) return { kind: "none" };
	const restored: string[] = [];
	try {
		const draftsDir = join(folder, DRAFTS_DIR);
		const gitDir = (await git(["rev-parse", "--absolute-git-dir"], folder)).stdout.trim();
		const store = gitDir ? join(gitDir, "sova", "landed-drafts.json") : undefined;
		const proof = proofs(store && existsSync(store) ? store : undefined, draftsDir);
		const tracked = existsSync(draftsDir) ? await trackedDraftFolders(git, folder, "HEAD") : [];
		// What a chat keeps beside a draft (its agreed list, first wording and reports) stays when a catch-up deletes the
		// draft: alone, it is no draft, so the draft is still missing.
		const gone = (n: string) => !existsSync(join(draftsDir, n)) || onlyKeptBeside(join(draftsDir, n));
		const missing = [...proof.keys()].filter((n) => gone(n) && !tracked.includes(n));
		const inGit = tracked.filter((n) => proof.has(n));
		if (!missing.length && !inGit.length) return { kind: "none" };
		if ((await git(["cat-file", "-e", `${o.target}^{commit}`], folder)).code !== 0) return { kind: "failed", why: `${o.target} is not a commit`, restored };
		const head = (await git(["rev-parse", "--verify", "-q", "HEAD"], folder)).stdout.trim();
		if (!head) return { kind: "failed", why: `${folder} has no commit checked out`, restored };
		// At rest: nothing uncommitted, except a landed tracked draft's draft.json (a receipt written into it by an older
		// landing), which the set-aside keeps on disk as it is.
		const st = await git(["status", "--porcelain", "-z"], folder);
		if (st.code !== 0) return { kind: "failed", why: `git status failed in ${folder}`, restored };
		const dirty = st.stdout.split("\0").filter(Boolean);
		const receiptOnly = (l: string) => {
			const m = /^ M (.+)$/.exec(l);
			const parts = m ? m[1]!.split("/") : [];
			return !!m && parts.length === 5 && `${parts.slice(0, 3).join("/")}` === DRAFTS_DIR && parts[4] === "draft.json" && inGit.includes(parts[3]!);
		};
		// Nor is what a chat keeps beside a draft work in the way, ignored by git or not. Git names an untracked folder
		// alone (the draft's, or one above it), so its files are asked for.
		const beside = (p: string) => p.startsWith(`${DRAFTS_DIR}/`) && KEPT_BESIDE.includes(p.slice(DRAFTS_DIR.length + 1).split("/")[1] ?? "");
		const keptOnly = async (l: string) => {
			const p = l.startsWith("?? ") ? l.slice(3) : "";
			if (!p || !(`${DRAFTS_DIR}/`.startsWith(p) || p.startsWith(`${DRAFTS_DIR}/`))) return false;
			const files = (await git(["ls-files", "-o", "--exclude-standard", "-z", "--", p], folder)).stdout.split("\0").filter(Boolean);
			return files.length > 0 && files.every(beside);
		};
		const receipts = dirty.some(receiptOnly);
		const work: string[] = [];
		for (const l of dirty) if (!receiptOnly(l) && !(await keptOnly(l))) work.push(l);
		if (work.length) return { kind: "not-at-rest", why: `${work.length} uncommitted file${work.length === 1 ? "" : "s"}` };
		if ((await git(["rev-parse", "-q", "--verify", "MERGE_HEAD"], folder)).code === 0) return { kind: "not-at-rest", why: "a merge is in progress" };

		const proved = async (n: string, copy: string | undefined): Promise<boolean> => {
			const p = proof.get(n)!;
			if (p.landed && (await contains(git, folder, o.target, p.landed))) return true;
			return p.promoted && !!copy && (await contains(git, folder, o.target, copy));
		};
		// A landed draft a catch-up deleted: back as the branch last had it, untracked and kept out of Git.
		for (const n of missing) {
			const copy = await deletedByCatchUp(git, folder, n);
			if (!copy || !(await proved(n, copy))) continue;
			const r = await git(["restore", `--source=${copy}`, "--worktree", "--", `${DRAFTS_DIR}/${n}`, ...KEPT_BESIDE.filter((k) => there(join(draftsDir, n, k))).map((k) => `:(exclude)${DRAFTS_DIR}/${n}/${k}`)], folder);
			if (r.code !== 0) return { kind: "failed", why: `restoring draft ${n} failed: ${(r.stderr ?? "").trim()}`, restored };
			if ((await git(["check-ignore", "-q", "--no-index", "--", `${DRAFTS_DIR}/${n}/draft.json`], folder)).code !== 0) writeFileSync(join(draftsDir, n, ".gitignore"), KEEP_LOCAL);
			restored.push(n);
		}
		// A landed draft still in Git: set aside, through the guarded commit, unless the target already holds the commit
		// that carried it (a merge-commit landing): there a draft file the landing made official reads to Git as renamed
		// onto the official one, so after a set-aside the next catch-up would stop at a rename/delete conflict, while a
		// plain catch-up deletes the tracked copy cleanly and the restore above puts it back.
		const only: string[] = [];
		for (const n of inGit) {
			const touch = await lastTouch(git, folder, n);
			if (touch && !(await contains(git, folder, o.target, touch)) && (await proved(n, touch))) only.push(n);
		}
		if (!only.length) return restored.length ? { kind: "settled", restored, setAside: [] } : { kind: "none" };
		const a = await setAsideDrafts(git, folder, { target: o.target, expect: head, only, force: receipts });
		if (a.kind === "busy") return { kind: "busy", why: a.why, restored };
		if (a.kind === "failed") return { kind: "failed", why: a.why, restored };
		if (a.kind === "none") return restored.length ? { kind: "settled", restored, setAside: [] } : { kind: "none" };
		return { kind: "settled", restored, setAside: a.names, commit: a.commit };
	} catch (e) {
		return { kind: "failed", why: e instanceof Error ? e.message : String(e), restored };
	}
}
