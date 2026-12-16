// Only the host decides whether review is required. Build the tip and its documentation
// without checking out, moving or writing either user's branch. Move exactly that object.
import { cpSync, existsSync, lstatSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type Git, listWorktrees, mergeKeepingTargetDrafts, mergeStats, mergeTreeOf } from './git.ts';
import type { SpecGate } from './mark.ts';
import { landDocs } from './spec.ts';
import { settleLandedDrafts } from './safety-net.ts';
import { setAsideDrafts } from './set-aside.ts';

export async function reviewedMerge(git: Git, gate: SpecGate, tree: { path: string; branch: string }, target: string, withoutDocs: boolean, request = false) {
	const { path, branch } = tree;
	const run = async (args: string[], cwd = path) => {
		const r = await git(args, cwd);
		if (r.code !== 0) throw new Error(r.stderr.trim() || `Git refused ${args[0]}.`);
		return r.stdout.trim();
	};
	const commit = await run(['rev-parse', '--verify', 'HEAD']);
	const base = await run(['rev-parse', '--verify', `refs/heads/${target}`]);
	const pins = { path, branch, commit, target, base, withoutDocs };
	const scope = await gate({ ...pins, step: request ? 'request' : 'merge' });
	if (scope === 'untracked') return;
	if (scope !== 'tracked' || branch === target) throw new Error('No Spec authority for this branch.');
	if (await run(['status', '--porcelain', '--', '.', ':(exclude).sova/spec/drafts'])) throw new Error('Commit the work before landing this reviewed branch.');
	if ((await git(['merge-base', '--is-ancestor', commit, base], path)).code === 0) throw new Error('Nothing left to merge.');
	const dir = mkdtempSync(join(tmpdir(), 'spec-merge-'));
	const scratch = join(dir, 'tree');
	try {
		await run(['worktree', 'add', '-q', '--detach', scratch, commit]);
		const drafts = '.sova/spec/drafts';
		for (const prefix of ['.sova', '.sova/spec', drafts]) for (const root of [path, scratch]) {
			const d = join(root, prefix);
			if (existsSync(d) && !lstatSync(d).isDirectory()) throw new Error(`Unsafe draft path: ${prefix}`);
		}
		rmSync(join(scratch, drafts), { recursive: true, force: true });
		if (existsSync(join(path, drafts))) cpSync(join(path, drafts), join(scratch, drafts), { recursive: true });
		const docs = withoutDocs ? undefined : await landDocs(git, { path: scratch, branch, target, targetDrafts: true });
		if (docs?.state === 'refused') throw new Error(docs.text);
		const aside = await setAsideDrafts(git, scratch, { target: base, force: true });
		if (aside.kind === 'busy' || aside.kind === 'failed') throw new Error(aside.why);
		const branchSha = await run(['rev-parse', 'HEAD'], scratch);
		const { sha: tip, leftOut } = await mergeKeepingTargetDrafts(git, scratch, base, branchSha, `Merge branch '${branch}'`);
		if (request) {
			// No PR is opened by this tool. Only point at an immutable head whose *ordinary*
			// host-side merge onto the pinned target reproduces the exact reviewed tree.
			const remote = await mergeTreeOf(git, path, base, branchSha);
			if (!remote || remote.conflicts.length || remote.tree !== await run(['rev-parse', `${tip}^{tree}`])) throw new Error('The request would merge different bytes. Use a local reviewed merge instead.');
		}
		if (await gate({ ...pins, step: 'candidate', tip }) !== 'verified') throw new Error('Spec did not verify this exact merge.');
		if (request) return { request: `${branchSha} onto ${target} at ${base}` } as const;
		const co = (await listWorktrees(git, path)).find(t => t.branch === target)?.path;
		const update = ['read-tree', '-u', '-m', base, tip];
		if (co) {
			if (await run(['status', '--porcelain'], co)) throw new Error(`${target} has uncommitted work.`);
			await run([...update, '--dry-run'], co);
		}
		if (commit !== await run(['rev-parse', `refs/heads/${branch}`])) throw new Error('The branch moved during review. Retry.');
		await run(['update-ref', `refs/heads/${target}`, tip, base]);
		if (co && (await run(['symbolic-ref', 'HEAD'], co) !== `refs/heads/${target}` || (await git(update, co)).code !== 0)) throw new Error(`Merged at ${tip}, but the checkout couldn't follow. Inspect it before continuing.`);
		if (tip !== await run(['rev-parse', `refs/heads/${target}`])) throw new Error('Merged, but the target changed. The landing is unconfirmed.');
		if (await gate({ ...pins, step: 'confirm', tip }).catch(() => undefined) !== 'verified') throw new Error(`Merged at ${tip}, but Spec couldn't confirm the result. Inspect the target before continuing.`);
		if (!withoutDocs && docs?.state === 'landed') await settleLandedDrafts(git, path, { target: `refs/heads/${target}` });
		return { docs, merge: { ...tree, target, sha: tip, before: base, branchSha, draftsLeftOut: leftOut, ...await mergeStats(git, path, base, tip, branchSha) } };
	} finally {
		await git(['worktree', 'remove', '--force', scratch], path);
		rmSync(dir, { recursive: true, force: true });
	}
}
