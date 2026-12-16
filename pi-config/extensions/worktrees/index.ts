/**
 * worktrees — the git worktrees a session works in (see README.md and §chat/worktrees).
 *
 * The set is the session's own `worktrees` custom entry (state.ts), a whole snapshot per change,
 * restored from the branch like mode's and the sandbox's. The parent agent manages it with one
 * tool, `worktree` (create, attach, detach, merge, land, reorder, done, undone, list); there is no command and no pane control.
 * `done` / `undone` are the chat's own word that a branch's work is finished (mark.ts): Sova's server keeps the mark,
 * pinned to the branch's head commit, and answers at once with what the branch reads as; the mark approves nothing.
 * `land` acts on the user's go-ahead typed in this chat ("land it"): in a repo Sova's merge queue serves (served.ts) it
 * records it for the queue (landing.ts); in any other repo it is a plain merge into the main branch, as `merge` is there.
 * One go-ahead may cover several branches (`paths`, in landing order, with an `order`): one record names the set.
 * `reorder` records the chat's new order for its own waiting branches, which the queue checks against this result.
 * Workers never load this extension (subagents refuses it as a worker extension), so they never
 * have the tool.
 *
 * The subagents extension reads the set itself at every spawn (state.ts `workerCwdRefusal`); the
 * sandbox hears it on the bus (`worktrees:state`) to make active worktrees writable roots.
 *
 * Merges: `worktree merge` records one directly; a merge made with plain git during one of this
 * session's turns is detected after the turn (the branch became an ancestor of its target) and
 * recorded as `detected`. Each recorded merge appends a `worktree-merge` extension message: one
 * line for the model, a card in the TUI and in Sova. In a project with a spec, the model is also warned, once,
 * about spec work the merge left behind (spec.ts): in the tool's answer for `worktree merge`, in the message for
 * a detected merge.
 */
import { StringEnum } from "@earendil-works/pi-ai";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { Text } from "@earendil-works/pi-tui";
import { Type } from "typebox";
import { existsSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { createWorktree, defaultTarget, forkPoint, GitError, type Git, inspectWorktree, landedStats, leftOutText, listWorktrees, mainBranch, mergeWorktree, type MergeProbe, probeMerge, runGit } from "./git.ts";
import { settleLandedDrafts } from "./safety-net.ts";
import { setAsideDrafts } from "./set-aside.ts";
import { type LandedBranch, type LandingDetails, landingFile, type LandOrder, newestUserMessage, ordinal, recordGoAhead, type ReorderDetails, SET_MAX, typedGoAhead, userOrder } from "./landing.ts";
import { StringEnum as OptionalEnum } from "../subagents/string-enum.ts";
import { cleanUnchecked, hostGate, type SpecGate, type MarkAnswer, type MarkRequest, postMark, UNCHECKED_MAX } from "./mark.ts";
import { reviewedMerge } from "./reviewed-merge.ts";
import { servedFile, servedKey, servedRoot } from "./served.ts";
import { isSetupChange, setupChangeOf } from "./setup-rule.ts";
import { carryAgreedDrafts, landDocs, type MergeSpecReport, mergeSpecReport, specLines } from "./spec.ts";
import {
	activeTrees,
	canonical,
	mergeNote,
	normalizeMergeDetails,
	restoreActive,
	sharedWith,
	shortSha,
	statusText,
	type TrackedWorktree,
	withTree,
	WORKTREE_MERGE_MESSAGE,
	type WorktreeMergeDetails,
	WORKTREES_DISCOVER_EVENT,
	WORKTREES_ENTRY_TYPE,
	WORKTREES_STATE_EVENT,
	type WorktreesActive,
	type WorktreesStateEvent,
} from "./state.ts";

/** sandbox/state.ts SANDBOX_STATE_EVENT / SANDBOX_DISCOVER_EVENT, spelled again: this extension imports nothing of the sandbox. */
const SANDBOX_STATE_EVENT = "sandbox:state";
const SANDBOX_DISCOVER_EVENT = "sandbox:discover";
/** remote/workers.ts: a session on a target runs its tools there; worktrees are local only. */
const REMOTE_SESSION_EVENT = "remote:session";
const REMOTE_DISCOVER_EVENT = "remote:discover";

/** A linked worktree's `.git` is a file; a main checkout's is a directory. */
function isMainCheckout(path: string): boolean {
	try {
		return statSync(join(path, ".git")).isDirectory();
	} catch {
		return false;
	}
}

const Action = StringEnum(["create", "attach", "detach", "merge", "land", "reorder", "done", "undone", "list"] as const);

/** @internal Test seam. */
export interface WorktreesOptions {
	git?: Git;
	now?: () => number;
	/** The spec report of a merge (default spec.ts `mergeSpecReport`). */
	specReport?: typeof mergeSpecReport;
	/** The docs step before a merge (default spec.ts `landDocs`). */
	docs?: typeof landDocs;
	/** The agreed drafts a new worktree takes from the main checkout (default spec.ts `carryAgreedDrafts`). */
	carry?: typeof carryAgreedDrafts;
	/** Where `land` records the go-ahead (default landing.ts `landingFile()`). */
	landingFile?: () => string;
	/** Whether Sova's merge queue serves a repo, asked with its main-checkout root at each `merge` and `land`
	    (default `queueServes`: the server's merge-served.json, read afresh). Served: `merge` into the branch the
	    queue lands into is refused and `land` records the go-ahead; unserved: both are plain merges. A boolean
	    answers for every repo; a string is the queue's target branch (served). */
	mergeQueue?: boolean | ((mainRoot: string) => boolean | string);
	/** How `done` / `undone` reach Sova's server (default mark.ts `postMark`, over SOVA_URL with this chat's key). */
	mark?: (req: MarkRequest) => Promise<MarkAnswer>;
	specGate?: SpecGate;
}

/** The default `mergeQueue` answer. A chat Sova didn't start merges plainly: it has neither `SOVA_CHAT_STATE_ROOT` nor
 *  `SOVA_CHAT_SOCK`, the socket only Sova's launch hands a chat process. One it did asks the server's merge-served.json;
 *  an absent or damaged file reads as served, and so does a chat with the socket but no state root (fail closed: a
 *  served repo never merges around its queue). → false | true | the queue's target branch. */
export function queueServes(mainRoot: string, env: NodeJS.ProcessEnv = process.env): boolean | string {
	if (!env.SOVA_CHAT_STATE_ROOT) return !!env.SOVA_CHAT_SOCK;
	const s = servedRoot(mainRoot, servedFile(env));
	return s === "unknown" ? true : s ? s.target : false;
}

/** A setup branch where no merge queue serves the repo: it is merged from its Setup card alone. */
export const SETUP_BRANCH_REFUSED = "This branch changes the project's setup: press Merge Branch on its Setup card, which needs a passing dry run first. Nothing was merged.";
/** Git couldn't tell whether the branch changes the project's setup: refused (fail closed). */
export const SETUP_UNCONFIRMED = "Sova can't confirm whether this branch changes the project's setup, so nothing was merged. If it does, press Merge Branch on its Setup card, which needs a passing dry run first.";

/** The tool's description: the actions alone; where to merge, when to land or mark done and where workers may start are
    the tool's guidelines (WORKTREE_GUIDELINES), said there once, and each field's default is its own. */
export const WORKTREE_DESCRIPTION =
	"Manage the git worktrees this session works in. create {name, base?, path?}: git worktree add -b feat/<name> (default path <parent of the main checkout>/.worktrees/<repo>-<name>); attach {path}: track an existing worktree (another session's is fine); detach {path}: stop tracking it (nothing is deleted); merge {path, target?}: merge its branch into another (its spec drafts made official first unless withoutDocs); land {path? or paths?, order?}; reorder {paths, order?}: this chat's waiting branches in the merge queue, in a new landing order; done {path?, unchecked?}: mark its work finished, the answer saying what still keeps it from being ready; undone {path?}; list.";

/** The tool's guidelines: when to land and where to merge said in one. */
export const WORKTREE_GUIDELINES = [
	"Use the worktree tool, not bash, to create or track a git worktree: workers may only start in this session's cwd or inside a worktree the session tracks.",
	"Merge into main or master, or land, only as this turn's Sova landing note allows. When the user types in this chat that its branch should land (\"land it\", \"merge it\"), commit what is left, then call worktree land at once.",
	"When a branch's work is finished and committed, call worktree done on it before you tell the user, then do what the landing note says; if you then find a problem with it, call worktree undone at once. A new commit of real work clears the mark: call done again when that work is finished.",
	"One go-ahead may cover several branches: you judge which. Land only those you marked done, all in one worktree land with paths in landing order (1st first), each after the branches it builds on; order \"strict\" when a later one needs an earlier one in first (each holds the next while it is fixed), \"any\" when they are independent. The user's own words (\"in order\", \"any order\", \"land a then b\") override yours. Then tell the user what was queued, in which order, and each branch you left out and why.",
	"worktree reorder puts this chat's waiting branches in a new landing order, or switches them between in order and any order, whenever you see a better one; only among the places in line they already hold, never ahead of another chat's.",
	"When the merge queue says the merge thread needs the user, ask them its question in your reply and wait: Sova sends their next message to the merge thread as the answer. Never answer or relay it yourself.",
];

/** The tool's parameters, each said once: what the description says, its fields leave out. */
function worktreeParameters() {
	return Type.Object(
		{
			action: Action,
			name: Type.Optional(Type.String({ description: "create: the worktree name; the branch is feat/<name>." })),
			base: Type.Optional(Type.String({ description: "create: commit or branch to base on (default the session cwd's HEAD)." })),
			path: Type.Optional(
				Type.String({
					description: "create: where to put it; any other: the worktree, by path or branch name (land, done, undone: default this session's).",
				}),
			),
			unchecked: Type.Optional(
				Type.String({
					description: `done: one short line naming what you did not verify (at most ${UNCHECKED_MAX} characters); leave it out when you verified everything.`,
				}),
			),
			paths: Type.Optional(Type.Array(Type.String(), { maxItems: SET_MAX, description: "land, reorder: several worktrees (paths or branch names), in landing order, 1st first." })),
			order: Type.Optional(OptionalEnum(["strict", "any"] as const, { description: "land (several), reorder: strict holds each until the one before it lands; any lets others pass." })),
			target: Type.Optional(Type.String({ description: "merge: the branch to merge into (default master)." })),
			withoutDocs: Type.Optional(Type.Boolean({ description: "merge: only when the user says to." })),
		},
		{ additionalProperties: false },
	);
}

export default function worktrees(pi: ExtensionAPI, options: WorktreesOptions = {}) {
	const git = options.git ?? runGit;
	const now = options.now ?? Date.now;
	const specReport = options.specReport ?? mergeSpecReport;
	const docsOf = options.docs ?? landDocs;
	const carryOf = options.carry ?? carryAgreedDrafts;
	const goAheadFile = options.landingFile ?? (() => landingFile());
	const mergeQueue = options.mergeQueue ?? ((root: string) => queueServes(root));
	const gate = options.specGate ?? hostGate;
	const hosted = !!(options.specGate || process.env.SOVA_CHAT_SOCK || process.env.SOVA_CHAT_STATE_ROOT || process.env.SOVA_CALLER_KEY);
	const markOf = options.mark ?? ((req: MarkRequest) => postMark(req));

	/** The worktree `done`, `undone` and `land` act on: a tracked one named by path or branch, else the one this
	    session's folder is in; refused on the branch others land into. */
	async function branchTree(ref: string | undefined, cwd: string, what: string) {
		const tracked = ref ? find(ref, cwd) : undefined;
		if (ref && !tracked) throw new Error(`No tracked worktree ${ref}.\n${listing()}`);
		const top = tracked?.path ?? canonical((await git(["rev-parse", "--show-toplevel"], cwd)).stdout.trim() || cwd);
		const f = await inspectWorktree(git, top);
		const main = await defaultTarget(git, f.path);
		if (f.branch === main || f.branch === "master" || f.branch === "main") throw new Error(`${f.path} is on ${f.branch}, which branches land into: there is nothing to ${what}.`);
		return { f, tracked, main };
	}

	/** The worktrees `land` and `reorder` act on, in the order given: `paths` (several), else `path`, else the one this
	    session's folder is in; each once, none on the branch others land into. */
	async function landTrees(path: string | undefined, paths: string[] | undefined, cwd: string, what: "land" | "reorder") {
		const nothing = what === "land" ? "Nothing was recorded" : "Nothing changed";
		if (path && paths?.length) throw new Error(`Give path (one worktree) or paths (several), not both. ${nothing}.`);
		const refs: (string | undefined)[] = paths?.length ? paths : [path];
		if (refs.length > SET_MAX) throw new Error(`At most ${SET_MAX} branches at once. ${nothing}.`);
		const out: Awaited<ReturnType<typeof branchTree>>[] = [];
		for (const ref of refs) {
			const t = await branchTree(ref, cwd, `${what}. ${nothing}`);
			if (out.some((o) => o.f.branch === t.f.branch)) throw new Error(`${t.f.branch} is named twice. ${nothing}.`);
			out.push(t);
		}
		return out;
	}

	/** `servedAt` for worktrees that must share one repository (one queue lands them all). */
	async function servedOfAll(paths: string[]): Promise<boolean | string> {
		const repos = new Set<string>();
		for (const p of paths) {
			const r = await git(["rev-parse", "--path-format=absolute", "--git-common-dir"], p);
			if (r.code !== 0) throw new GitError(`Not a git repository: ${p}`);
			repos.add(r.stdout.trim());
		}
		if (repos.size > 1) throw new Error("Those worktrees belong to different repositories, so one queue can't take them together: land each repository's branches on their own. Nothing was recorded.");
		return servedAt(paths[0]!);
	}

	/** How many files are uncommitted in a worktree. */
	async function uncommitted(path: string): Promise<number> {
		const dirty = await git(["status", "--porcelain"], path);
		if (dirty.code !== 0) throw new GitError(`git status failed in ${path}: ${dirty.stderr.trim()}`);
		return dirty.stdout.split("\n").filter(Boolean).length;
	}

	/** Whether the queue serves the repo `cwd` is in: false, or the queue's target branch (true: served, target unknown). */
	async function servedAt(cwd: string): Promise<boolean | string> {
		if (typeof mergeQueue === "boolean") return mergeQueue;
		const r = await git(["rev-parse", "--path-format=absolute", "--git-common-dir"], cwd);
		if (r.code !== 0) throw new GitError(`Not a git repository: ${cwd}`);
		return mergeQueue(servedKey(dirname(r.stdout.trim())));
	}

	/** Where no merge queue serves the repo, a setup branch (setup-rule.ts) is merged only from its Setup card, which
	    needs a passing dry run first; this refuses it, and refuses when Git can't tell (fail closed). */
	async function refuseSetupBranch(path: string, branch: string, target: string): Promise<void> {
		const change = await setupChangeOf(git, path, target, branch).catch(() => null);
		if (!change) throw new Error(SETUP_UNCONFIRMED);
		if (isSetupChange(change)) throw new Error(SETUP_BRANCH_REFUSED);
	}

	/** A plain merge of a worktree's branch into `target`: its spec drafts made official on it first (unless
	    `withoutDocs`; drafts that don't fit stop it), then the merge, the record when tracked, and the card. Into the main
	    branch (git.ts mainBranch) the branch's own drafts in Git are set aside first, whatever `withoutDocs` says. */
	async function plainMerge(t: { path: string; branch: string }, tracked: TrackedWorktree | undefined, target: string, withoutDocs: boolean) {
		// Into the main branch only the official spec arrives: the branch's drafts are set aside on it (kept in its folder
		// as local files), and what is left of drafts in its history never reaches the target (git.ts mergeWorktree).
		const targetDrafts = target === (await mainBranch(git, t.path).catch(() => undefined));
		const verified = hosted ? await reviewedMerge(git, gate, t, target, withoutDocs) : undefined;
		if (verified && !verified.merge) throw new Error('Spec did not confirm this merge.');
		const docs = verified ? verified.docs : withoutDocs ? undefined : await docsOf(git, { path: t.path, branch: t.branch, target, targetDrafts });
		if (docs?.state === "refused") throw new Error(docs.text);
		// The drafts the docs step didn't set aside (without its specs, or nothing of theirs to make official).
		let setAside = verified ? [] : docs?.setAside ?? [];
		if (targetDrafts && !verified) {
			const aside = await setAsideDrafts(git, t.path, { target: `refs/heads/${target}`, force: true });
			if (aside.kind === "busy") throw new Error(`Nothing was merged: ${t.branch}'s folder is busy (a commit arrived at the same moment, or git is at work there), so its spec drafts couldn't be set aside and nothing changed. Try the merge again.`);
			if (aside.kind === "failed") throw new Error(`Nothing was merged: ${aside.why}`);
			if (aside.kind === "set-aside") setAside = [...setAside, ...aside.names];
		}
		const { before, branchSha, draftsLeftOut, ...m } = verified?.merge ?? await mergeWorktree(git, { tree: t, target, targetDrafts });
		if (tracked) markMerged(tracked, { target: m.target, sha: m.sha, how: "tool" });
		const spec = await reportOf(t.path, t.branch, before, m.sha, branchSha, target);
		card({ ...m, how: "tool" });
		const specText = spec ? specLines(spec, said).map((l) => `\n${l}`).join("") : "";
		const docsText = docs?.state === "landed" ? `\nIts spec drafts were made official first, as one docs commit ${shortSha(docs.sha)} (${docs.counts.added} new, ${docs.counts.changed} changed${docs.counts.removed ? `, ${docs.counts.removed} removed` : ""}: ${docs.drafts.join(", ")}).` : "";
		const asideText = setAside.length ? `\nIts spec draft${setAside.length === 1 ? "" : "s"} ${setAside.join(", ")} ${setAside.length === 1 ? "was" : "were"} set aside first: kept in ${t.path} as local files, out of Git, so ${target} gets only the official spec. Edit a kept draft where it is, with no commit; the next merge makes the newer text official.` : "";
		const leftText = draftsLeftOut?.length ? `\nI${leftOutText(draftsLeftOut).slice(1)}.` : "";
		return { m, text: `${mergeNote(m)} (${m.fastForward ? "fast-forward" : "merge commit"}).${docsText}${asideText}${leftText}${specText}`, details: { merge: m, ...(spec ? { spec } : {}), ...(docs && docs.state !== "none" ? { docs } : {}), ...(setAside.length ? { setAside } : {}), ...(draftsLeftOut?.length ? { draftsLeftOut } : {}) } };
	}
	let set: WorktreesActive | undefined;
	let sessionId = "";
	let sandboxOn = false;
	let remote = false;
	/** Each active worktree's merge state when the current run started; cleared when it settles. */
	let turnStart: Map<string, MergeProbe> | undefined;
	/** The once-a-session spec warnings already said (spec.ts `specLines`). */
	let said = new Set<string>();

	function emitState(): void {
		const event: WorktreesStateEvent = { version: 1, active: activeTrees(set).map((t) => t.path) };
		pi.events?.emit(WORKTREES_STATE_EVENT, event);
	}

	function restore(ctx: ExtensionContext): void {
		try {
			set = restoreActive(ctx.sessionManager.getBranch());
		} catch {
			set = undefined;
		}
		emitState();
	}

	function record(next: WorktreesActive): void {
		set = next;
		pi.appendEntry<WorktreesActive>(WORKTREES_ENTRY_TYPE, next);
		emitState();
	}

	function describe(t: TrackedWorktree): string {
		const shared = sharedWith(t, sessionId);
		return `${t.path}  ${t.branch}  ${statusText(t)}${t.how === "created" ? "" : "  attached"}${shared ? `  shared with session ${shared}` : ""}`;
	}

	function listing(): string {
		const trees = set?.trees ?? [];
		return trees.length ? `This session's worktrees:\n${trees.map(describe).join("\n")}` : "This session tracks no worktrees.";
	}

	function find(ref: string, cwd: string): TrackedWorktree | undefined {
		const trees = set?.trees ?? [];
		const path = canonical(ref.startsWith("/") || ref.startsWith(".") || ref.startsWith("~") ? expand(ref, cwd) : `${cwd}/${ref}`);
		return trees.find((t) => t.path === path) ?? trees.filter((t) => t.branch === ref).at(-1);
	}

	function expand(p: string, cwd: string): string {
		const home = process.env.HOME ?? "";
		if (p === "~") return home;
		if (p.startsWith("~/")) return `${home}/${p.slice(2)}`;
		return p.startsWith("/") ? p : `${cwd}/${p}`;
	}

	/** While the sandbox is on, the user approves every widening of what the session may write. */
	async function approve(ctx: ExtensionContext, title: string, message: string): Promise<void> {
		if (!sandboxOn) return;
		if (!ctx.hasUI) throw new Error("This session's sandbox is on and there is no one to ask; the user must approve worktree changes.");
		const ok = await ctx.ui.confirm(title, `${message}\n\nThe sandbox is on: this lets the session and its workers write there.`);
		if (!ok) throw new Error("The user declined; nothing changed.");
	}

	/** The spec report of a merge; best-effort, so a failure never fails the merge. */
	async function reportOf(path: string, branch: string, before: string, after: string, branchSha: string, target: string): Promise<MergeSpecReport | undefined> {
		const main = await mainBranch(git, path).catch(() => undefined);
		return specReport(git, { path, branch, before, after, branchSha, onDefault: target === main }).catch(() => undefined);
	}

	/** The card; its message is the merge line, then any spec warnings (a tool merge says those in its answer). */
	function card(d: Omit<WorktreeMergeDetails, "version">, warnings: string[] = []): void {
		const details: WorktreeMergeDetails = { version: 1, ...d };
		// Not a turn of its own: while a run streams, pi holds it until the turn ends (never between a
		// tool call and its result); after the run it is appended at once.
		pi.sendMessage<WorktreeMergeDetails>({ customType: WORKTREE_MERGE_MESSAGE, content: [mergeNote(details), ...warnings].join("\n"), display: true, details }, { triggerTurn: false });
	}

	/** A worktree tracked mid-run joins that run's merge detection from here. */
	async function watchFromNow(tree: TrackedWorktree): Promise<void> {
		if (!turnStart) return;
		const p = await probeMerge(git, tree).catch(() => undefined);
		if (p) turnStart.set(tree.path, p);
	}

	function markMerged(tree: TrackedWorktree, merge: { target: string; sha: string; how: "tool" | "detected" }): void {
		record(withTree(set, { ...tree, status: "merged", merge: { ...merge, at: now() } }));
	}

	pi.events?.on(SANDBOX_STATE_EVENT, (data: unknown) => {
		const e = data as { version?: unknown; on?: unknown } | undefined;
		if (e && e.version === 1 && typeof e.on === "boolean") sandboxOn = e.on;
	});
	pi.events?.on(REMOTE_SESSION_EVENT, () => {
		remote = true;
	});
	pi.events?.on(WORKTREES_DISCOVER_EVENT, () => emitState());

	pi.on("session_start", async (_event, ctx) => {
		sessionId = ctx.sessionManager.getSessionId();
		said = new Set();
		pi.events?.emit(REMOTE_DISCOVER_EVENT, { version: 1 });
		pi.events?.emit(SANDBOX_DISCOVER_EVENT, { version: 1 });
		restore(ctx);
	});
	pi.on("session_tree", async (_event, ctx) => restore(ctx));

	// Merge detection: the state at the start of a run, compared when it settles.
	pi.on("agent_start", async () => {
		if (turnStart || remote) return;
		const probes = new Map<string, MergeProbe>();
		for (const t of activeTrees(set)) {
			const p = await probeMerge(git, t).catch(() => undefined);
			if (p) probes.set(t.path, p);
		}
		turnStart = probes;
	});
	pi.on("agent_settled", async () => {
		const before = turnStart;
		turnStart = undefined;
		// The safety net (safety-net.ts): a landed draft still in Git, or one a catch-up deleted, settled once the
		// folder is at rest. Best-effort; a folder without a spec costs one existsSync.
		if (!remote)
			for (const t of (set?.trees ?? []).filter((x) => x.status !== "dropped")) {
				if (!existsSync(join(t.path, ".sova", "spec"))) continue;
				const main = await mainBranch(git, t.path).catch(() => undefined);
				if (main && main !== t.branch) await settleLandedDrafts(git, t.path, { target: `refs/heads/${main}` }).catch(() => undefined);
			}
		if (!before?.size) return;
		for (const t of activeTrees(set)) {
			const was = before.get(t.path);
			if (!was || was.merged) continue;
			const p = await probeMerge(git, t, was.target).catch(() => undefined);
			if (!p?.merged) continue;
			try {
				const { sha, ...stats } = await landedStats(git, t.path, was.targetSha, p.targetSha, p.branchSha);
				markMerged(t, { target: p.target, sha, how: "detected" });
				const spec = await reportOf(t.path, t.branch, was.targetSha, p.targetSha, p.branchSha, p.target);
				card({ path: t.path, branch: t.branch, target: p.target, sha, ...stats, how: "detected" }, spec ? specLines(spec, said) : []);
			} catch {
				// Best-effort: an unreadable merge is still shown as merged by the pane's own check.
			}
		}
	});

	pi.registerTool({
		name: "worktree",
		label: "Worktree",
		description: WORKTREE_DESCRIPTION,
		promptSnippet: "Create, attach, detach, merge, land and list this session's git worktrees",
		promptGuidelines: WORKTREE_GUIDELINES,
		parameters: worktreeParameters(),
		async execute(_id, params, signal, _update, ctx) {
			signal?.throwIfAborted();
			if (remote) throw new Error("Worktrees are local only; this session runs its tools on a remote target.");
			sessionId = ctx.sessionManager.getSessionId() || sessionId;
			const done = (text: string, details: unknown = { trees: set?.trees ?? [] }) => ({ content: [{ type: "text" as const, text }], details });
			try {
				switch (params.action) {
					case "list":
						return done(listing());
					case "create": {
						if (!params.name) throw new Error("create needs a name.");
						await approve(ctx, "Create a worktree?", `Create worktree feat/${params.name}${params.path ? ` at ${params.path}` : ""}${params.base ? ` from ${params.base}` : ""} for this session.`);
						const f = await createWorktree(git, { repoCwd: ctx.cwd, name: params.name, ...(params.base ? { base: params.base } : {}), ...(params.path ? { path: expand(params.path, ctx.cwd) } : {}) });
						await gate({ step: 'create', path: f.path, branch: f.branch, commit: f.head, target: f.baseBranch });
						// Decisions agreed in the main checkout ride with the new branch, to become official when it lands.
						const carried = await carryOf(git, { from: ctx.cwd, to: f.path }).catch(() => [] as string[]);
						const tree: TrackedWorktree = { path: f.path, branch: f.branch, base: f.base, ...(f.baseBranch ? { baseBranch: f.baseBranch } : {}), status: "active", session: sessionId, how: "created", at: now() };
						record(withTree(set, tree));
						await watchFromNow(tree);
						return done(`Created ${f.path} on ${f.branch} from ${shortSha(f.base)}${f.baseBranch ? ` (${f.baseBranch})` : ""}.${carried.length ? `\nCopied the main checkout's agreed spec draft${carried.length === 1 ? "" : "s"} into it, to land with this branch: ${carried.join(", ")}.` : ""}\n${listing()}`);
					}
					case "attach": {
						if (!params.path) throw new Error("attach needs a path.");
						const f = await inspectWorktree(git, canonical(expand(params.path, ctx.cwd)));
						if (isMainCheckout(f.path)) throw new Error("That folder is the project's main checkout, not a worktree. Nothing was attached.");
						const current = set?.trees.find((t) => t.path === f.path);
						if (current?.status === "active") return done(`${f.path} is already tracked.\n${listing()}`);
						await approve(ctx, "Attach a worktree?", `Track ${f.path} (${f.branch}) as one of this session's worktrees.`);
						const target = await defaultTarget(git, f.path);
						await gate({ step: 'attach', path: f.path, branch: f.branch, commit: f.head, target });
						// The fork point from the default branch, so work committed before the attach still counts as unmerged.
						const base = target && target !== f.branch ? (await forkPoint(git, f.path, f.branch, target)) ?? f.head : f.head;
						const tree: TrackedWorktree = { path: f.path, branch: f.branch, base, ...(target && target !== f.branch ? { baseBranch: target } : {}), status: "active", session: sessionId, how: "attached", at: now() };
						record(withTree(set, tree));
						await watchFromNow(tree);
						return done(`Attached ${f.path} (${f.branch}).\n${listing()}`);
					}
					case "detach": {
						if (!params.path) throw new Error("detach needs a path or branch.");
						const t = find(params.path, ctx.cwd);
						if (!t) throw new Error(`No tracked worktree ${params.path}.\n${listing()}`);
						if (t.status !== "active") return done(`${t.path} is already ${statusText(t)}.\n${listing()}`);
						record(withTree(set, { ...t, status: "dropped" }));
						return done(`Detached ${t.path}; nothing on disk was touched.\n${listing()}`);
					}
					case "done":
					case "undone": {
						const marking = params.action === "done";
						const { f } = await branchTree(params.path, ctx.cwd, marking ? "mark done. Nothing was marked" : "take back. Nothing changed");
						if (marking) {
							const files = await uncommitted(f.path);
							if (files) throw new Error(`${f.branch} has ${files} uncommitted file${files === 1 ? "" : "s"}: the mark is for a commit. Commit or remove them, then call worktree done again. Nothing was marked.`);
						}
						const unchecked = marking ? cleanUnchecked(params.unchecked) : undefined;
						const req: MarkRequest = { action: params.action, path: f.path, branch: f.branch, commit: f.head, ...(unchecked ? { unchecked } : {}) };
						const answer = await markOf(req);
						if (!answer.ok) throw new Error(answer.error);
						return done(answer.text, { mark: { action: req.action, branch: f.branch, commit: f.head, state: answer.state, ...(unchecked ? { unchecked } : {}) }, trees: set?.trees ?? [] });
					}
					case "land": {
						const newest = newestUserMessage(ctx.sessionManager.getBranch());
						// Another sender's message is never the user's word, whatever it says (§chat.worktrees/land-own-word).
						if (newest.sentBy)
							throw new Error(
								`The newest message in this chat was sent by ${newest.sentBy}, not typed by the user, so it isn't their go-ahead to land, whatever it says. Nothing was recorded. Only the user's own word lands a branch: "land it" typed by them in this chat, or their Land button.`,
							);
						const word = typedGoAhead(newest.text);
						if (!word) throw new Error("Only the user's own word lands a branch: their newest message in this chat must say to land or merge it (\"land it\"). Nothing was recorded; ask them to type it here.");
						const picked = await landTrees(params.path, params.paths, ctx.cwd, "land");
						for (const p of picked) {
							const files = await uncommitted(p.f.path);
							if (files) throw new Error(`${p.f.branch} has ${files} uncommitted file${files === 1 ? "" : "s"}: the go-ahead is for a commit. Commit or remove them, then call worktree land again. Nothing was recorded.`);
						}
						const served = await servedOfAll(picked.map((p) => p.f.path));
						const asked = word.via === "github-pr" ? "pull request" : word.via === "gitlab-mr" ? "merge request" : null;
						const names = picked.map((p) => p.f.branch).join(", ");
						// No push or host-side merge happens here. Never project a successful review onto a floating ref.
						if (hosted && asked && served === false) {
							const heads: string[] = [];
							for (const { f } of picked) {
								const target = await mainBranch(git, f.path);
								if (!target) throw new Error('The request needs a known target.');
								const reviewed = await reviewedMerge(git, gate, f, target, word.withoutSpecs, true);
								heads.push(reviewed?.request ?? f.head);
							}
							return done(`No queue serves this repo. Nothing was published. Use only these exact heads for the ${asked}: ${heads.join(', ')}. Recheck before pushing and opening the request. External merges are not confirmed by Sova.`, { landing: null, trees: set?.trees ?? [] });
						}
						if (asked && served === false)
							return done(`Sova's merge queue doesn't serve this repo, so nothing was queued: open the request yourself, as the user asked, with gh pr create or glab mr create, whichever origin's host uses (after pushing ${names}).`, { landing: null, trees: set?.trees ?? [] });
						// The landing order: the chat's, then the user's own words over it (landing.ts userOrder).
						const { branches: ordered, order } = userOrder(picked.map((p) => ({ ...p, branch: p.f.branch })), params.order as LandOrder | undefined, word);
						if (served === false) {
							// No merge queue here: the user's word is a plain merge into the main checkout's branch, each in order.
							const texts: string[] = [];
							let details: Record<string, unknown> = {};
							for (const [i, { f, tracked }] of ordered.entries()) {
								const checkouts = await listWorktrees(git, f.path);
								const mainBranch = checkouts[0]?.branch;
								const main = await defaultTarget(git, f.path);
								const target = mainBranch && mainBranch !== f.branch ? mainBranch : main;
								try {
									if (!target) throw new Error(`${f.path}'s repository has no master or main branch to merge ${f.branch} into. Nothing was merged.`);
									const own = tracked ?? set?.trees.find((t) => t.path === f.path && t.status === "active");
									await refuseSetupBranch(f.path, f.branch, target);
									await approve(ctx, "Merge a worktree?", `Merge ${f.branch} (${f.path}) into ${target}.`);
									const r = await plainMerge(f, own, target, word.withoutSpecs);
									texts.push(r.text);
									details = ordered.length > 1 ? { ...details, merges: [...((details.merges as unknown[]) ?? []), r.details] } : r.details;
								} catch (e) {
									if (!i) throw e;
									const rest = ordered.slice(i + 1).map((o) => o.f.branch);
									throw new Error(`${texts.join("\n")}\n${f.branch} wasn't merged: ${e instanceof Error ? e.message : String(e)}${rest.length ? `\nNor, after it, ${rest.join(", ")}.` : ""}`);
								}
							}
							return done(`${texts.join("\n")}\nNo merge queue serves this repo, so the user's word merged ${ordered.length === 1 ? "it" : "them, in that order,"} here.\n${listing()}`, { ...details, trees: set?.trees ?? [] });
						}
						const list: LandedBranch[] = ordered.map((o, i) => ({ branch: o.f.branch, commit: o.f.head, position: i + 1 }));
						const first = list[0]!;
						const several = list.length > 1;
						recordGoAhead({ branch: first.branch, commit: first.commit, ...(sessionId ? { session: sessionId } : {}), at: new Date(now()).toISOString(), by: "owner-chat", ...(word.withoutSpecs ? { withoutSpecs: true as const } : {}), ...(word.withoutReview ? { withoutReview: true as const } : {}), ...(word.via ? { via: word.via } : {}), ...(several ? { set: list.map(({ branch, commit }) => ({ branch, commit })) } : {}), ...(order ? { order } : {}) }, goAheadFile());
						const landing: LandingDetails = { branch: first.branch, commit: first.commit, withoutSpecs: word.withoutSpecs, withoutReview: word.withoutReview, ...(word.via ? { via: word.via } : {}), ...(order ? { order } : {}), ...(several ? { set: list } : {}) };
						const main = picked[0]!.main;
						const flags = `${asked ? " as a request on origin's host (a merge request on GitLab, a pull request on GitHub)" : ""}${word.withoutSpecs ? ", without its specs" : ""}${word.withoutReview ? ", without review" : ""}`;
						const how = several
							? `Queued ${list.length} branches to land${flags}, ${order === "strict" ? "in order (each holds the next in line while it is fixed)" : "in any order (others may pass one being fixed)"}: ${list.map((b, i) => `${ordinal(b.position)} ${b.branch} at ${shortSha(b.commit)}${i ? ` · after ${list[i - 1]!.branch}` : ""}`).join("; ")}. They join the line after everything already in it, all or none: if one can't be queued, none is and Sova tells this chat why.`
							: `Queued ${first.branch} at ${shortSha(first.commit)} to land${flags}${order === "strict" ? ", in strict order (nothing approved after it starts while it is out of the line)" : ""}.`;
						return done(
							`${how} Sova's merge queue merges ${several ? "each" : "it"} onto the newest master in its own copy, runs the checks and lands exactly that commit; it tells this chat when ${several ? "each" : "it"} lands or if it needs a fix. Tell the user ${several ? "what is queued, in which order, and each branch you left out and why" : "it is queued"}; nothing else is needed from them. A newer commit isn't included unless they land it again. Leave ${several ? "them" : "it"} alone until ${several ? "they land" : "it lands"}: don't merge ${main ?? "its target"} into ${several ? "them" : "it"}. The queue handles any conflict and asks for any fix it needs. Real new commits are fine: they stay on the branch as new work for a later Land.${several ? " worktree reorder changes their order while they wait." : ""}`,
							{ landing, trees: set?.trees ?? [] },
						);
					}
					case "reorder": {
						const picked = await landTrees(undefined, params.paths, ctx.cwd, "reorder");
						// Two or more: the chat alone never makes one branch hold the line (or pass): that is the user's word.
						if (picked.length < 2) throw new Error("reorder needs paths: two or more of your waiting branches, in their new landing order. Only the user's own word makes one branch hold the line. Nothing changed.");
						if ((await servedOfAll(picked.map((p) => p.f.path))) === false) throw new Error("No merge queue serves this repo, so there is no line to reorder. Nothing changed.");
						const list: LandedBranch[] = picked.map((p, i) => ({ branch: p.f.branch, commit: p.f.head, position: i + 1 }));
						const order = params.order as LandOrder | undefined;
						const id = `ro_${now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
						recordGoAhead({ branch: list[0]!.branch, commit: list[0]!.commit, ...(sessionId ? { session: sessionId } : {}), at: new Date(now()).toISOString(), by: "chat-reorder", set: list.map(({ branch, commit }) => ({ branch, commit })), ...(order ? { order } : {}), id }, goAheadFile());
						const reorder: ReorderDetails = { id, set: list, ...(order ? { order } : {}) };
						return done(
							`Asked Sova's merge queue to land ${list.map((b) => `${ordinal(b.position)} ${b.branch}`).join(", ")}${order ? `, ${order === "strict" ? "in order" : "in any order"}` : ""}. It moves only branches still waiting (one being checked finishes first), and only among the places your own branches already hold in line, never ahead of another chat's; the cards show the new order, and Sova tells this chat if it can't.`,
							{ reorder, trees: set?.trees ?? [] },
						);
					}
					case "merge": {
						if (!params.path) throw new Error("merge needs a path or branch.");
						const t = find(params.path, ctx.cwd);
						if (!t) throw new Error(`No tracked worktree ${params.path}.\n${listing()}`);
						if (t.status !== "active") throw new Error(`${t.path} is ${statusText(t)}; only an active worktree is merged.`);
						const target = params.target ?? (await defaultTarget(git, t.path)) ?? "master";
						const served = await servedAt(t.path);
						if (served !== false && (served === target || (await landsThroughQueue(git, t.path, target))))
							throw new Error(`${target} is the branch others land into: branches reach it only through Sova's merge queue, never a merge from a chat. Nothing was merged. When the work is finished, mark it with worktree done, then tell the user they can type "land it" here (or press Land).`);
						if (served === false) await refuseSetupBranch(t.path, t.branch, target);
						await approve(ctx, "Merge a worktree?", `Merge ${t.branch} (${t.path}) into ${target}.`);
						const r = await plainMerge(t, t, target, !!params.withoutDocs);
						return done(`${r.text}\n${listing()}`, { ...r.details, trees: set?.trees ?? [] });
					}
				}
			} catch (e) {
				if (e instanceof GitError) throw new Error(e.message);
				throw e;
			}
			throw new Error(`Unknown action ${String(params.action)}`);
		},
	});

	// The merge card in the TUI; Sova renders the same message as its own card.
	pi.registerMessageRenderer<WorktreeMergeDetails>(WORKTREE_MERGE_MESSAGE, (message, _options, theme) => {
		const d = normalizeMergeDetails(message.details);
		if (!d) return new Text(theme.fg("dim", typeof message.content === "string" ? message.content : "Worktree merged"), 0, 0);
		const head = `${theme.fg("success", "⎇ Merged")} ${theme.bold(d.branch)} → ${theme.bold(d.target)} at ${shortSha(d.sha)}`;
		const tail = theme.fg("dim", `${d.commits} commit${d.commits === 1 ? "" : "s"} · +${d.added} −${d.removed} · ${d.fastForward ? "fast-forward" : "merge commit"}${d.how === "detected" ? " · detected" : ""} · ${d.path}`);
		return new Text(`${head}\n${tail}`, 1, 0);
	});
}

/** Whether `target` is the branch the project's branches land into: master, main, the main checkout's branch, or the
 *  merge queue's declared target (`.sova/project.json` `merge.target`, as the main checkout's HEAD or the target
 *  branch itself commits it; absent or unreadable: only the other three). */
async function landsThroughQueue(git: Git, cwd: string, target: string): Promise<boolean> {
	if (target === "master" || target === "main") return true;
	const r = await git(["worktree", "list", "--porcelain"], cwd);
	const first = r.code === 0 ? (r.stdout.split("\n\n")[0] ?? "") : "";
	const main = /^branch refs\/heads\/(.+)$/m.exec(first)?.[1];
	if (main === target) return true;
	const mainPath = /^worktree (.+)$/m.exec(first)?.[1] ?? cwd;
	for (const rev of ["HEAD", `refs/heads/${target}`]) {
		const shown = await git(["show", `${rev}:.sova/project.json`], mainPath);
		if (shown.code !== 0) continue;
		try {
			const declared = (JSON.parse(shown.stdout) as { merge?: { target?: unknown } } | null)?.merge?.target;
			if (declared === target) return true;
		} catch {
			// not JSON: nothing declared
		}
	}
	return false;
}
