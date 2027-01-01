/**
 * The chat's own word that a branch's work is finished: `worktree done` marks the branch done at its head commit,
 * `worktree undone` takes the mark back. Sova's server keeps the mark and reads the branch from it; the tool only
 * asks, and prints the server's instant answer (what still keeps the branch from Ready to land, or that it is Ready
 * to land / Done).
 *
 *   POST <SOVA_URL>/api/worktrees/mark
 *   x-sova-token: <the operator token>   x-sova-caller: <this chat's own key, SOVA_CALLER_KEY>
 *   { "action": "done" | "undone" | "official", "path": <worktree top level>, "branch": <branch>, "commit": <full head sha>, "unchecked"?: <text>, "call"?: <tool call id> }
 *   → 200 { ok: true, state, text }   → 4xx/5xx { ok: false, error }
 *
 * `official` marks nothing: it asks whether the branch's spec drafts may be made official in a branch that isn't the
 * default one, which they may not while their review is owed.
 *
 * The caller key alone says which chat asks, so only the chat that owns the branch can set or clear its mark (the
 * server checks that, never this file). A chat Sova didn't start (no SOVA_URL or no caller key) can't mark anything.
 * Nothing here retries: a request that failed marked nothing as far as the chat knows, and it says so.
 *
 * Node builtins only (the extension runs in every chat) and nothing of Sova. The server imports MARK_ROUTE, the
 * shapes and the limits from here, so they have one home.
 */
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

/** The server's route (server-side handler: Sova's merge-readiness mark). */
export const MARK_ROUTE = "/api/worktrees/mark";
/** The longest "not checked" line kept. */
export const UNCHECKED_MAX = 300;
/** How long the tool waits for the server's answer. */
export const MARK_TIMEOUT_MS = 20_000;

export type MarkAction = "done" | "undone" | "official";

export interface MarkRequest {
	action: MarkAction;
	/** The worktree's top level, as git names it. */
	path: string;
	branch: string;
	/** The full head sha the tool read: the server marks exactly this commit, refusing when the head moved. */
	commit: string;
	/** done: what the chat didn't verify, one short line. */
	unchecked?: string;
	/** The tool call it is: the mark links to the reply that made it. */
	call?: string;
}

/** What the branch reads as after the call: Ready to land (queue on), Done (queue off or no queue), still kept from
 *  Ready (`blocked`; the text names what), the mark taken back (`cleared`), or that its drafts may become `official`. */
export type MarkState = "ready" | "done" | "blocked" | "cleared" | "official";
export const MARK_STATES: readonly MarkState[] = ["ready", "done", "blocked", "cleared", "official"];

/** `covers`: the drafts the mark covers, by name, where it was asked whether their work was reviewed; absent where it wasn't. */
export type MarkAnswer = { ok: true; state: MarkState; text: string; covers?: string[] } | { ok: false; error: string };

/** A "not checked" line as kept: one line, trimmed, at most UNCHECKED_MAX characters; empty → undefined. */
export function cleanUnchecked(v: unknown): string | undefined {
	if (typeof v !== "string") return undefined;
	const line = v.replace(/\s+/g, " ").trim();
	if (!line) return undefined;
	return line.length > UNCHECKED_MAX ? `${line.slice(0, UNCHECKED_MAX - 1)}…` : line;
}

const isRec = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const SHA = /^[0-9a-f]{40}([0-9a-f]{24})?$/;

/** A request body as the server takes it; null when it isn't one (a "not checked" line longer than UNCHECKED_MAX
 *  once trimmed is refused, never cut: the tool sends it through cleanUnchecked first). */
export function parseMarkRequest(v: unknown): MarkRequest | null {
	if (!isRec(v) || (v.action !== "done" && v.action !== "undone" && v.action !== "official")) return null;
	if (typeof v.path !== "string" || !v.path.startsWith("/") || v.path.length > 4096) return null;
	if (typeof v.branch !== "string" || !v.branch || v.branch.length > 512) return null;
	if (typeof v.commit !== "string" || !SHA.test(v.commit)) return null;
	if (v.unchecked !== undefined && typeof v.unchecked !== "string") return null;
	if (typeof v.unchecked === "string" && v.unchecked.replace(/\s+/g, " ").trim().length > UNCHECKED_MAX) return null;
	if (v.call !== undefined && (typeof v.call !== "string" || v.call.length > 256)) return null;
	const unchecked = v.action === "done" ? cleanUnchecked(v.unchecked) : undefined;
	return { action: v.action, path: v.path, branch: v.branch, commit: v.commit, ...(unchecked ? { unchecked } : {}), ...(v.call ? { call: v.call } : {}) };
}

/** pi's agent dir as pi resolves it: $PI_CODING_AGENT_DIR (a leading ~ expanded), else ~/.pi/agent. */
function agentDirOf(env: NodeJS.ProcessEnv): string {
	const dir = env.PI_CODING_AGENT_DIR;
	if (!dir) return join(homedir(), ".pi", "agent");
	return resolve(dir.replace(/^~(?=$|\/)/, homedir()));
}

/** The operator token a chat presents: $SOVA_TOKEN, else `<agent dir>/sova/auth-token` (the server's own file). */
export function chatToken(env: NodeJS.ProcessEnv = process.env): string | null {
	const pinned = env.SOVA_TOKEN?.trim();
	if (pinned) return pinned;
	try {
		return readFileSync(join(agentDirOf(env), "sova", "auth-token"), "utf8").trim() || null;
	} catch {
		return null;
	}
}

/** Whether Sova started this chat, so that its server can be asked. */
export const inSova = (env: NodeJS.ProcessEnv = process.env): boolean => !!env.SOVA_URL?.trim() && !!env.SOVA_CALLER_KEY?.trim();

/** Refused before any request: this chat has no way to reach Sova's server. */
export const NOT_IN_SOVA = "Only Sova keeps a branch's done mark, and this chat wasn't started by Sova (it has no server address or chat key). Nothing was marked.";

/**
 * Ask the server to mark (or unmark) a branch. → the server's answer; a refusal it gave comes back as `{ok: false}`
 * with its own words. A request that never got an answer is `{ok: false}` too, saying nothing is known to be marked.
 */
export async function postMark(req: MarkRequest, env: NodeJS.ProcessEnv = process.env, fetchImpl: typeof fetch = fetch): Promise<MarkAnswer> {
	const base = env.SOVA_URL?.trim();
	const key = env.SOVA_CALLER_KEY?.trim();
	if (!base || !key) return { ok: false, error: NOT_IN_SOVA };
	const token = chatToken(env);
	let res: Response;
	try {
		res = await fetchImpl(new URL(MARK_ROUTE, base), {
			method: "POST",
			headers: { "content-type": "application/json", "x-sova-caller": key, ...(token ? { "x-sova-token": token } : {}) },
			body: JSON.stringify(req),
			signal: AbortSignal.timeout(MARK_TIMEOUT_MS),
		});
	} catch (e) {
		if (req.action === "official") return { ok: false, error: `Sova's server didn't answer (${e instanceof Error ? e.message : String(e)}), so nobody can say whether ${req.branch}'s spec drafts were reviewed. Try the merge again.` };
		return { ok: false, error: `Sova's server didn't answer (${e instanceof Error ? e.message : String(e)}), so the mark wasn't changed as far as this chat knows. Try again once; if it fails again, say so to the user.` };
	}
	let body: unknown = null;
	try {
		body = await res.json();
	} catch {
		// not JSON: judged by its status below
	}
	if (isRec(body) && body.ok === true && typeof body.state === "string" && (MARK_STATES as readonly string[]).includes(body.state) && typeof body.text === "string") return { ok: true, state: body.state as MarkState, text: body.text, ...(Array.isArray(body.covers) ? { covers: body.covers.filter((x) => typeof x === "string") } : {}) };
	if (isRec(body) && typeof body.error === "string" && body.error.trim()) return { ok: false, error: body.error };
	return { ok: false, error: `Sova's server refused the mark (HTTP ${res.status}). Nothing was marked.` };
}
