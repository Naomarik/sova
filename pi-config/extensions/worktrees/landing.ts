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
 * Node builtins only (the extension runs in every chat). Writes re-read the file, merge and replace it
 * atomically; a damaged file reads as no records.
 */
import { closeSync, mkdirSync, openSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";

export const LANDING_FILE_NAME = "landing.json";
/** Records kept per list, newest last. */
export const LANDING_KEPT = 200;
/** Who recorded a go-ahead: the user's word typed in the branch's own chat (`worktree land`, "owner-chat"); the other
 *  values are older records' (kept readable). */
export type GoAheadBy = "land-it" | "owner-chat" | "chat-reorder" | "captain-chat" | "overseer-card" | "page";
export const GO_AHEAD_BY: readonly GoAheadBy[] = ["land-it", "owner-chat", "chat-reorder", "captain-chat", "overseer-card", "page"];

/** How a landing takes its place in the merge queue's line: "strict" holds everything approved after it while it is
 *  out of the line (a set in order: each holds the next); "any" (or absent) lets others pass, as a plain Land does. */
export type LandOrder = "strict" | "any";
export const LAND_ORDERS: readonly LandOrder[] = ["strict", "any"];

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

/** The request the user's words asked for. */
export type RequestVia = "github-pr" | "gitlab-mr";
export const REQUEST_VIAS: readonly RequestVia[] = ["github-pr", "gitlab-mr"];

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

/** Sova's own messages and other sessions' arrive as user messages too: none of them is the user's typed word (the
 *  merge queue's wakes start "[merge-queue]", an Overseer's brief "[overseer-brief]", a chat queue's notes "[topic "
 *  whatever the queue's name or kind, the merge queue's requests among them). By the tag's start, never its sentence. */
const NOT_TYPED = /^\s*(?:sova:|\[from session |\[schedule |\[topic\s|\[merge-queue\b|\[overseer-brief\]|go ahead: land )/i;
/** Before the verb: words that make it a question, a condition or a refusal rather than the word to land now. */
const NOT_NOW = /\b(?:don'?t|dont|do not|never|not|no|should|shall|why|what|how|whether|when|once|after|before|until|if|wait|hold)\b/;

/**
 * The user's go-ahead in their own words (§chat.worktrees/tool, `land`): the first line asks to land or merge
 * ("land it", "ok, merge it", "go ahead and land feat/x"), the verb within its first 40 characters and nothing
 * before it that asks, waits or refuses, and "not yet", "don't" or "do not" nowhere in that line. "without
 * specs" anywhere in the message lands it without its specs; "skip review" / "without review" / "no review" lands it
 * without the merge queue's review step. Asking for a request is a go-ahead too ("open a PR", "create an MR", "open a
 * merge request", "land it as a PR"): `via` names it (a pull request on GitHub, a merge request on GitLab), the same
 * rules applying to its verb. → {withoutSpecs, withoutReview, via?} | null (not a go-ahead).
 */
export function typedGoAhead(message: string): TypedGoAhead | null {
	if (typeof message !== "string") return null;
	const text = ownPart(message);
	if (NOT_TYPED.test(text) || !text.trim()) return null;
	const line = (text.trim().split("\n")[0] ?? "").toLowerCase();
	const open = OPEN_REQUEST.exec(line);
	const verb = /\b(?:land|merge)\b/.exec(line);
	const at = open && (!verb || open.index <= verb.index) ? open.index : verb?.index;
	if (at === undefined || at > 40 || NOT_NOW.test(line.slice(0, at))) return null;
	if (/\bnot yet\b|\bdon'?t\b|\bdo not\b/.test(line)) return null;
	const asked = (open && open.index === at ? open[1] : undefined) ?? (verb ? AS_REQUEST.exec(line.slice(verb.index))?.[1] : undefined);
	const via: RequestVia | undefined = asked ? (/^(?:pr|pull request)$/.test(asked) ? "github-pr" : "gitlab-mr") : undefined;
	const order = orderWords(line);
	const then = thenWords(line.slice(at));
	const several = SEVERAL.test(line.slice(at));
	return { withoutSpecs: /\bwithout (?:its |the |any )?specs?\b/i.test(text), withoutReview: /\b(?:skip(?:ping)? (?:the |its )?review|without (?:the |its |a |any )?review|no review)\b/i.test(text), ...(via ? { via } : {}), ...(order ? { order } : {}), ...(then ? { then } : {}), ...(several ? { several: true as const } : {}) };
}

/** The user's go-ahead (`typedGoAhead`): its flags, and what it says of the order. */
export interface TypedGoAhead {
	withoutSpecs: boolean;
	withoutReview: boolean;
	via?: RequestVia;
	/** "in order", "in strict order", "one after another": strict; "any order", "let others pass": any. */
	order?: LandOrder;
	/** "land a then b (then c)": the names in the order said (raw words; `userOrder` matches them to branches). */
	then?: string[];
	/** "land all", "land both", "land them": the user spoke of several branches (the chat still judges which). */
	several?: true;
}

const ANY_ORDER = /\b(?:in )?any order\b|\bwhatever order\b|\bno particular order\b|\blet (?:the )?others pass\b/;
/** Strict words, said of the landing itself: "strict order" anywhere; "in (that) order", "in sequence", "one after
 *  another" only in the clause of the verb (no comma or stop between), and never "looks / is / all good ... in order". */
const STRICT_ORDER = /\bstrict(?:ly)? (?:in )?order\b|\b(?:land|merge)\b[^,.;:!?]*?(?:\bin (?:the same |that |this |the right |the given )?order\b(?!\s+to\b)|\bin sequence\b|\bone (?:after|by) (?:another|the other|one)\b)/;
const NOT_ORDER = /\b(?:looks?|is|are|seems?|was|were|all good and)\s+in order\b/;
/** What the first line says of the order, "any order" read before "in order". */
function orderWords(line: string): LandOrder | undefined {
	return ANY_ORDER.test(line) ? "any" : STRICT_ORDER.test(line) && !NOT_ORDER.test(line) ? "strict" : undefined;
}

const SEVERAL = /\b(?:all|both|them|these|those|everything|every branch|each)\b/;
const NAME = String.raw`([a-z0-9_][\w./-]*)`;
const THEN_FIRST = new RegExp(`${NAME}(?:\\s+first)?\\s*,?\\s+(?:and\\s+)?then\\s+(?:land\\s+|merge\\s+)?${NAME}`, "g");
const THEN_MORE = new RegExp(`^(?:\\s+last)?\\s*,?\\s+(?:and\\s+)?then\\s+(?:land\\s+|merge\\s+)?${NAME}`);
/** "a then b", "a first, then b, then c": the names in that order (2 or more), else undefined. */
function thenWords(line: string): string[] | undefined {
	THEN_FIRST.lastIndex = 0;
	const m = THEN_FIRST.exec(line);
	if (!m) return undefined;
	const names = [m[1]!.replace(/[.,]+$/, ""), m[2]!.replace(/[.,]+$/, "")];
	let rest = line.slice(m.index + m[0].length);
	for (let n = THEN_MORE.exec(rest); n; n = THEN_MORE.exec(rest)) {
		names.push(n[1]!.replace(/[.,]+$/, ""));
		rest = rest.slice(n[0].length);
	}
	return names;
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

/** A held note's start (Sova's merge queue): a block that begins with this line, after a blank one. */
const HELD_NOTE = /^\[merge-queue held note (?:rq|ak)_/;
/**
 * The user's own words of a message: all of it, except when the user's answer carries a note the merge queue held for
 * it, which rides as the message's last block (a blank line, then its "[merge-queue held note …]" line). Nothing from
 * the first such block on is theirs, whatever it says ("land it", "without specs", "skip review").
 */
function ownPart(message: string): string {
	const lines = message.split(/\r\n|\r|\n/);
	for (let i = 1; i < lines.length; i++) if (lines[i - 1]!.trim() === "" && HELD_NOTE.test(lines[i]!)) return lines.slice(0, i - 1).join("\n");
	return message;
}

/** "open a PR", "create a new merge request", "raise an MR", "put up a pull request": the verb asks for a request. */
const OPEN_REQUEST = /\b(?:open|create|make|raise|submit|file|put up)\s+(?:up\s+)?(?:(?:a|an)\s+)?(?:new\s+)?(pr|pull request|mr|merge request)\b/;
/** "land it as a PR", "merge it as an MR". */
const AS_REQUEST = /\bas\s+(?:a|an)\s+(pr|pull request|mr|merge request)\b/;
