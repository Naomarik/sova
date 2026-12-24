/**
 * The user's go-aheads to land a branch at one commit, kept per user outside every repository:
 *
 *   <state root>/landing.json
 *   { "v": 1, "goAheads": [ { branch, commit, session?, at, by, withoutSpecs?, withoutReview?, via?, in?, drafts?, set?, order?, id? } ] }
 *
 * A go-ahead covering several branches is one record (`set`: each branch at its commit, in the landing order the chat
 * chose, `branch`/`commit` the 1st's). A chat's reorder of its own queued branches is a record too (`by:
 * "chat-reorder"`, `set` in the new order, `id` naming the tool's result). Neither the set's order nor `order` is
 * trusted from here: the queue takes both from the tool's own result in the chat's saved conversation.
 *
 * The `worktree` tool's `land` writes one (`by: "owner-chat"`) for the user's word typed in the branch's own chat
 * (read by `typedGoAhead`, never a message another sender sent: `newestUserMessage`). Sova's merge queue reads those
 * records and queues the branch at that commit only when the named chat's saved conversation shows it: the tool's own
 * `land` result for that branch and commit, after the user's own message read by these same two functions, whose
 * flags it takes (server/merge-queue/ingest.ts); a record is only a claim. `withoutSpecs`: its drafts stay
 * behind; `withoutReview`: no review step; `via`: "open a PR" / "open an MR" typed, so it lands as that request whatever
 * the project's way of landing is. The other `by` values are older records, read so a file holding them
 * stays valid; an older file's `notYet` and `docsEntries` lists are ignored. Every writer holds the file's lock (withLandingLock).
 *
 * Node builtins only (the extension runs in every chat); the words themselves are read in land-word.ts, which
 * imports nothing. Writes re-read the file, merge and replace it atomically; a damaged file reads as no records.
 */
import { closeSync, mkdirSync, openSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { LAND_ORDERS, type LandOrder, REQUEST_VIAS, type RequestVia, type TypedGoAhead } from "./land-word.ts";

export { LAND_ORDERS, type LandOrder, REQUEST_VIAS, type RequestVia, saysLanding, typedGoAhead, type TypedGoAhead } from "./land-word.ts";

export const LANDING_FILE_NAME = "landing.json";
/** Records kept per list, newest last. */
export const LANDING_KEPT = 200;
/** Who recorded a go-ahead: the user's word typed in the branch's own chat (`worktree land`, "owner-chat"); the other
 *  values are older records' (kept readable). */
export type GoAheadBy = "land-it" | "owner-chat" | "chat-reorder" | "captain-chat" | "overseer-card" | "page";
export const GO_AHEAD_BY: readonly GoAheadBy[] = ["land-it", "owner-chat", "chat-reorder", "captain-chat", "overseer-card", "page"];

/** One branch of a go-ahead or a reorder, at its commit. */
export interface SetBranch {
	branch: string;
	commit: string;
}

export interface GoAhead {
	branch: string;
	/** The full head sha the go-ahead is for. */
	commit: string;
	/** The session whose branch it is. */
	session?: string;
	/** ISO time. */
	at: string;
	by: GoAheadBy;
	/** "land it without its specs": the user agreed its spec drafts stay behind. */
	withoutSpecs?: true;
	/** "land it, skip review": the merge queue lands it without its review step. */
	withoutReview?: true;
	/** "open a PR" / "open an MR": it lands as a request on origin's host, whatever the project's way of landing is
	    (the queue maps the words to origin's host: "open a PR" on GitLab opens a merge request there). */
	via?: RequestVia;
	/** The session it was given in, when not the branch's own. */
	in?: string;
	/** The branch's spec drafts as they were at the approval (one hash over the files under each draft's spec/,
	    each draft's own hash, the names), so a later change to them holds the branch. */
	drafts?: DraftsSeen;
	/** Several branches in one go-ahead (or a reorder), in the order the chat chose; `branch`/`commit` are the 1st's. */
	set?: SetBranch[];
	/** The order the chat chose (a claim: the queue reads it from the tool's result, never from here). */
	order?: LandOrder;
	/** A reorder's id, the same as its tool result's (`details.reorder.id`). */
	id?: string;
}

export interface DraftsSeen {
	hash: string;
	names: string[];
	each?: Record<string, string>;
}

export interface LandingData {
	v: 1;
	goAheads: GoAhead[];
}

/** pi's agent dir as pi resolves it: $PI_CODING_AGENT_DIR (a leading ~ expanded), else ~/.pi/agent. */
function agentDirOf(env: NodeJS.ProcessEnv): string {
	const dir = env.PI_CODING_AGENT_DIR;
	if (!dir) return join(homedir(), ".pi", "agent");
	if (dir === "~") return homedir();
	if (dir.startsWith("~/")) return join(homedir(), dir.slice(2));
	return resolve(dir);
}

/** Sova's state root as a chat sees it: the server that started this chat's (`SOVA_CHAT_STATE_ROOT`), else `<agent dir>/sova`. */
export function chatStateRoot(env: NodeJS.ProcessEnv = process.env): string {
	return env.SOVA_CHAT_STATE_ROOT || join(agentDirOf(env), "sova");
}

/** The file: under the state root of the server that started this chat (`SOVA_CHAT_STATE_ROOT`), else `<agent dir>/sova`. */
export function landingFile(env: NodeJS.ProcessEnv = process.env): string {
	return join(chatStateRoot(env), LANDING_FILE_NAME);
}

const SHA = /^[0-9a-f]{40}([0-9a-f]{24})?$/;
const isRec = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= 512;

/** At most this many branches in one go-ahead or reorder. */
export const SET_MAX = 20;

/** A list of branches at their commits, each branch once, 1 to SET_MAX of them; null otherwise. */
export function cleanSet(v: unknown): SetBranch[] | null {
	if (!Array.isArray(v) || !v.length || v.length > SET_MAX) return null;
	const out: SetBranch[] = [];
	for (const b of v) {
		if (!isRec(b) || !str(b.branch) || typeof b.commit !== "string" || !SHA.test(b.commit) || out.some((o) => o.branch === b.branch)) return null;
		out.push({ branch: b.branch, commit: b.commit });
	}
	return out;
}

const isOrder = (v: unknown): v is LandOrder => typeof v === "string" && (LAND_ORDERS as readonly string[]).includes(v);

function cleanGoAhead(v: unknown): GoAhead | null {
	if (!isRec(v) || !str(v.branch) || typeof v.commit !== "string" || !SHA.test(v.commit) || !str(v.at)) return null;
	if (typeof v.by !== "string" || !(GO_AHEAD_BY as readonly string[]).includes(v.by)) return null;
	const drafts = cleanDrafts(v.drafts);
	// A set that is damaged, or whose 1st isn't the record's branch at its commit, makes the record no go-ahead at all.
	const set = v.set === undefined ? undefined : cleanSet(v.set);
	if (set === null || (set && (set[0]!.branch !== v.branch || set[0]!.commit !== v.commit))) return null;
	if (v.by === "chat-reorder" && (!set || !str(v.id))) return null;
	return { branch: v.branch, commit: v.commit, ...(str(v.session) ? { session: v.session } : {}), at: v.at, by: v.by as GoAheadBy, ...(v.withoutSpecs === true ? { withoutSpecs: true as const } : {}), ...(v.withoutReview === true ? { withoutReview: true as const } : {}), ...(typeof v.via === "string" && (REQUEST_VIAS as readonly string[]).includes(v.via) ? { via: v.via as RequestVia } : {}), ...(str(v.in) ? { in: v.in } : {}), ...(drafts ? { drafts } : {}), ...(set ? { set } : {}), ...(isOrder(v.order) ? { order: v.order } : {}), ...(str(v.id) ? { id: v.id } : {}) };
}

const HEX = /^[0-9a-f]{64}$/;
function cleanDrafts(v: unknown): DraftsSeen | undefined {
	if (!isRec(v) || typeof v.hash !== "string" || !HEX.test(v.hash) || !Array.isArray(v.names) || !v.names.every(str)) return undefined;
	const each = isRec(v.each) && Object.entries(v.each).every(([k, h]) => str(k) && typeof h === "string" && HEX.test(h)) ? (v.each as Record<string, string>) : undefined;
	return { hash: v.hash, names: [...(v.names as string[])], ...(each ? { each: { ...each } } : {}) };
}

export function readLanding(file: string = landingFile()): LandingData {
	try {
		const raw = JSON.parse(readFileSync(file, "utf8")) as unknown;
		// Older files also hold `notYet` and `docsEntries` lists: nothing reads them, and the next write drops them.
		if (!isRec(raw) || raw.v !== 1) return { v: 1, goAheads: [] };
		return { v: 1, goAheads: (Array.isArray(raw.goAheads) ? raw.goAheads : []).map(cleanGoAhead).filter((g): g is GoAhead => !!g) };
	} catch {
		return { v: 1, goAheads: [] };
	}
}

function writeLanding(file: string, data: LandingData): void {
	mkdirSync(dirname(file), { recursive: true });
	const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
	writeFileSync(tmp, `${JSON.stringify({ v: 1, goAheads: data.goAheads.slice(-LANDING_KEPT) }, null, 2)}\n`, { mode: 0o600 });
	renameSync(tmp, file);
}

/** How long a writer waits for the file's lock, and when a lock left behind counts as stale. */
export const LANDING_LOCK_WAIT_MS = 5_000;
export const LANDING_LOCK_STALE_MS = 10_000;
const pause = (ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/**
 * Every writer of landing.json (the `worktree` tool in any chat, Sova's tests) holds `<file>.lock`, made with O_EXCL,
 * while it re-reads, merges and replaces the file, so two go-aheads written at once never drop each other. A lock older than LANDING_LOCK_STALE_MS is taken over.
 */
export function withLandingLock<T>(file: string, fn: () => T): T {
	mkdirSync(dirname(file), { recursive: true });
	const lock = `${file}.lock`;
	const end = Date.now() + LANDING_LOCK_WAIT_MS;
	for (;;) {
		try {
			closeSync(openSync(lock, "wx", 0o600));
			break;
		} catch (err) {
			if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
			try {
				if (Date.now() - statSync(lock).mtimeMs > LANDING_LOCK_STALE_MS) {
					unlinkSync(lock);
					continue;
				}
			} catch {
				continue; // gone meanwhile: try again
			}
			if (Date.now() > end) throw new Error(`${LANDING_FILE_NAME} stayed locked for ${LANDING_LOCK_WAIT_MS / 1000} s (${lock}).`);
			pause(10);
		}
	}
	try {
		return fn();
	} finally {
		try {
			unlinkSync(lock);
		} catch {}
	}
}

/** Record the user's go-ahead for a branch at one commit (a newer one for the same branch and commit replaces it), or
 *  for a set (the same set again replaces it), or a chat's reorder (each kept: its id is its own). */
export function recordGoAhead(rec: GoAhead, file: string = landingFile()): void {
	const ok = cleanGoAhead(rec);
	if (!ok) throw new Error("Not a go-ahead: it needs a branch and a full commit sha.");
	const setKey = (g: GoAhead) => (g.set ?? [g]).map((b) => `${b.branch}@${b.commit}`).sort().join(" ");
	const same = (g: GoAhead) => (ok.by === "chat-reorder" ? g.by === "chat-reorder" && g.id === ok.id : g.by !== "chat-reorder" && setKey(g) === setKey(ok));
	withLandingLock(file, () => {
		const d = readLanding(file);
		d.goAheads = [...d.goAheads.filter((g) => !same(g)), ok];
		writeLanding(file, d);
	});
}

/** The invisible markers that name a user message another sender sent (§app.overseer/sent-marker): the Overseer's,
 *  a baton participant's, another session's `session_send`. Spelled again here: the extension imports nothing of Sova. */
export const SENT_MARKERS: Readonly<Record<string, string>> = {
	"sova-overseer-sent": "the Overseer",
	"sova-baton-sent": "a baton participant",
	"sova-session-sent": "another session",
	// Beside every batch of notes a chat queue (topic) delivers, the merge queue's requests included.
	"sova-topic-delivered": "a chat queue",
};

/**
 * The newest user message on a session's branch (pi's entries, oldest first): its text, and, when a sent marker
 * names it (§chat.worktrees/land-own-word), who sent it instead of the user. Only the newest counts: an older
 * message is never looked at. → {text: ""} when there is none.
 */
export function newestUserMessage(branch: readonly unknown[]): { text: string; sentBy?: string } {
	for (let i = branch.length - 1; i >= 0; i--) {
		const e = branch[i] as { type?: unknown; id?: unknown; message?: { role?: unknown; content?: unknown } } | undefined;
		if (e?.type !== "message" || e.message?.role !== "user") continue;
		const c = e.message.content;
		const text = typeof c === "string" ? c : Array.isArray(c) ? c.map((p) => (p && typeof p === "object" && (p as { type?: unknown }).type === "text" ? String((p as { text?: unknown }).text ?? "") : "")).join("\n") : "";
		// A marker is written after its message: look only past it, toward the leaf.
		for (let j = i + 1; j < branch.length && typeof e.id === "string"; j++) {
			const m = branch[j] as { type?: unknown; customType?: unknown; data?: { targetId?: unknown } } | undefined;
			if (m?.type === "custom" && typeof m.customType === "string" && Object.hasOwn(SENT_MARKERS, m.customType) && m.data?.targetId === e.id) return { text, sentBy: SENT_MARKERS[m.customType] };
		}
		return { text };
	}
	return { text: "" };
}

/** Whether the user's word `name` names `branch`: the branch itself, or its last part ("a" names feat/a). */
export function namesBranch(name: string, branch: string): boolean {
	const n = name.toLowerCase();
	const b = branch.toLowerCase();
	return n === b || b.endsWith(`/${n}`);
}

/**
 * The landing order the user's words make of the chat's (`branches`, in the chat's order): the branches "a then b" names
 * take the places the named ones held, in the order said (the others keep theirs), and the set is in order; "in order" /
 * "any order" set the order whatever the chat chose. A set of one is strict only when the user's words say so (a plain
 * "land it" lets others pass). → the branches and the order (undefined: let others pass).
 */
export function userOrder<T extends { branch: string }>(branches: readonly T[], chat: LandOrder | undefined, word: Pick<TypedGoAhead, "order" | "then">): { branches: T[]; order: LandOrder | undefined } {
	const out = [...branches];
	const named: T[] = [];
	for (const n of word.then ?? []) {
		const b = out.find((x) => namesBranch(n, x.branch) && !named.includes(x));
		if (b) named.push(b);
	}
	const sequenced = named.length >= 2;
	if (sequenced) {
		const slots = out.map((b, i) => (named.includes(b) ? i : -1)).filter((i) => i >= 0);
		slots.forEach((slot, k) => (out[slot] = named[k]!));
	}
	const order = word.order ?? (sequenced ? "strict" : branches.length > 1 ? chat : undefined);
	return { branches: out, order };
}

/** One branch of a `land` result's set: its place in the landing order (1st = 1). */
export interface LandedBranch extends SetBranch {
	position: number;
}

/**
 * `worktree land`'s result, `details.landing` (a contract with Sova's merge queue, server/merge-queue/typed-word.ts):
 * the 1st branch's `branch` and `commit` with the user's flags, as a single go-ahead has always been, and, new, `order`
 * (what the chat chose, or the user's words said) and, for several branches, `set` (each at its commit and place, 1st
 * first). A result of the older shape (no `set`) reads as a set of one.
 */
export interface LandingDetails {
	branch: string;
	commit: string;
	withoutSpecs: boolean;
	withoutReview: boolean;
	via?: RequestVia;
	order?: LandOrder;
	set?: LandedBranch[];
	/** Branches the chat left out of the go-ahead, each with why (what it told the user). */
	leftOut?: { branch: string; why: string }[];
}

/** `worktree reorder`'s result, `details.reorder`: the chat's queued branches in their new order, and the order. */
export interface ReorderDetails {
	id: string;
	set: LandedBranch[];
	order?: LandOrder;
}

/** The branches a `land` result names, in its order (the list's: 1st first), and its order; null when it names none (an error's details).
 *  Both shapes: `{branch, commit}` (one), `{branch, commit, set}` (several, the 1st being `branch`). */
export function landingSetOf(v: unknown): { set: SetBranch[]; order?: LandOrder } | null {
	if (!isRec(v) || !str(v.branch) || typeof v.commit !== "string") return null;
	const set = v.set === undefined ? [{ branch: v.branch, commit: v.commit }] : cleanSet(v.set);
	if (!set || set[0]!.branch !== v.branch || set[0]!.commit !== v.commit) return null;
	return { set, ...(isOrder(v.order) ? { order: v.order } : {}) };
}

/** A `reorder` result's id, branches in their new order, and order; null when it isn't one. */
export function reorderOf(v: unknown): { id: string; set: SetBranch[]; order?: LandOrder } | null {
	if (!isRec(v) || !str(v.id)) return null;
	const set = cleanSet(v.set);
	return set ? { id: v.id, set, ...(isOrder(v.order) ? { order: v.order } : {}) } : null;
}

/** Whether two lists name the same branches at the same commits, whatever their order. */
export function sameSet(a: readonly SetBranch[], b: readonly SetBranch[]): boolean {
	return a.length === b.length && a.every((x) => b.some((y) => y.branch === x.branch && y.commit === x.commit));
}

/** "1st", "2nd", "3rd", "4th", "11th", "21st". */
export function ordinal(n: number): string {
	const t = n % 100;
	return `${n}${t >= 11 && t <= 13 ? "th" : n % 10 === 1 ? "st" : n % 10 === 2 ? "nd" : n % 10 === 3 ? "rd" : "th"}`;
}
