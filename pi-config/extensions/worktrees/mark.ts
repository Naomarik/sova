/**
 * The chat's own word that a branch's work is finished: `worktree done` marks the branch done at its head commit,
 * `worktree undone` takes the mark back. Sova's server keeps the mark and reads the branch from it; the tool only
 * asks, and prints the server's instant answer (what still keeps the branch from Ready to land, or that it is Ready
 * to land / Done).
 *
 *   POST <SOVA_URL>/api/worktrees/mark
 *   x-sova-token: <the operator token>   x-sova-caller: <this chat's own key, SOVA_CALLER_KEY>
 *   { "action": "done" | "undone", "path": <worktree top level>, "branch": <branch>, "commit": <full head sha>, "unchecked"?: <text> }
 *   → 200 { ok: true, state, text }   → 4xx/5xx { ok: false, error }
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

export interface SpecGateRequest {
	action: 'spec-gate';
	step: 'create' | 'attach' | 'request' | 'merge' | 'candidate' | 'confirm';
	path: string;
	branch: string;
	commit: string;
	target?: string;
	base?: string;
	tip?: string;
	withoutDocs?: boolean;
}
export type SpecGate = (req: Omit<SpecGateRequest, 'action'>) => Promise<'tracked' | 'untracked' | 'verified'>;

export const hostGate: SpecGate = async req => {
	if (!process.env.SOVA_CHAT_SOCK && !process.env.SOVA_CHAT_STATE_ROOT && !process.env.SOVA_CALLER_KEY) return 'untracked'; // standalone
	const answer = await postMark({ ...req, action: 'spec-gate' });
	if (!answer.ok) throw new Error(answer.error);
	if (answer.state !== 'cleared' || !['tracked', 'untracked', 'verified'].includes(answer.text)) throw new Error('No Spec authority. Reload this chat before continuing.');
	return answer.text as 'tracked' | 'untracked' | 'verified';
};

export type MarkAction = "done" | "undone";

export interface MarkRequest {
	action: MarkAction;
	/** The worktree's top level, as git names it. */
	path: string;
	branch: string;
	/** The full head sha the tool read: the server marks exactly this commit, refusing when the head moved. */
	commit: string;
	/** done: what the chat didn't verify, one short line. */
	unchecked?: string;
}

/** What the branch reads as after the call: Ready to land (queue on), Done (queue off or no queue), still kept from
 *  Ready (`blocked`; the text names what), or the mark taken back (`cleared`). */
export type MarkState = "ready" | "done" | "blocked" | "cleared";
export const MARK_STATES: readonly MarkState[] = ["ready", "done", "blocked", "cleared"];

export type MarkAnswer = { ok: true; state: MarkState; text: string } | { ok: false; error: string };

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
	if (!isRec(v) || (v.action !== "done" && v.action !== "undone")) return null;
	if (typeof v.path !== "string" || !v.path.startsWith("/") || v.path.length > 4096) return null;
	if (typeof v.branch !== "string" || !v.branch || v.branch.length > 512) return null;
	if (typeof v.commit !== "string" || !SHA.test(v.commit)) return null;
	if (v.unchecked !== undefined && typeof v.unchecked !== "string") return null;
	if (typeof v.unchecked === "string" && v.unchecked.replace(/\s+/g, " ").trim().length > UNCHECKED_MAX) return null;
	const unchecked = v.action === "done" ? cleanUnchecked(v.unchecked) : undefined;
	return { action: v.action, path: v.path, branch: v.branch, commit: v.commit, ...(unchecked ? { unchecked } : {}) };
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

/** Refused before any request: this chat has no way to reach Sova's server. */
export const NOT_IN_SOVA = "Only Sova keeps a branch's done mark, and this chat wasn't started by Sova (it has no server address or chat key). Nothing was marked.";

/**
 * Ask the server to mark (or unmark) a branch. → the server's answer; a refusal it gave comes back as `{ok: false}`
 * with its own words. A request that never got an answer is `{ok: false}` too, saying nothing is known to be marked.
 */
export async function postMark(req: MarkRequest | SpecGateRequest, env: NodeJS.ProcessEnv = process.env, fetchImpl: typeof fetch = fetch): Promise<MarkAnswer> {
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
			signal: AbortSignal.timeout(req.action === 'spec-gate' ? 300_000 : MARK_TIMEOUT_MS),
		});
	} catch (e) {
		return { ok: false, error: `Sova's server didn't answer (${e instanceof Error ? e.message : String(e)}), so the mark wasn't changed as far as this chat knows. Try again once; if it fails again, say so to the user.` };
	}
	let body: unknown = null;
	try {
		body = await res.json();
	} catch {
		// not JSON: judged by its status below
	}
	if (isRec(body) && body.ok === true && typeof body.state === "string" && (MARK_STATES as readonly string[]).includes(body.state) && typeof body.text === "string") return { ok: true, state: body.state as MarkState, text: body.text };
	if (isRec(body) && typeof body.error === "string" && body.error.trim()) return { ok: false, error: body.error };
	return { ok: false, error: `Sova's server refused the mark (HTTP ${res.status}). Nothing was marked.` };
}
