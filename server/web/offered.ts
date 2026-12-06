/**
 * Who gets Sova's Search and Read (server/web/tools.ts): one rule for every chat, worker, team member and
 * hidden fork, so web never changes a chat's tool set once it has started (a chat already open when the old
 * pi-web-access add-on went keeps going without web; only new chats get them).
 *
 * A chat is offered them when its own transcript has not started (no request recorded yet) or already
 * declared one of them; a worker, team member or hidden fork also needs its parent chat to have declared
 * them (the parent's Web capability on, in a chat started with them). A profile without Web still removes
 * them by name wherever they are offered (shared/profiles.ts CAPABILITY_TOOLS.web).
 */
import { readFile } from "node:fs/promises";
import { transcriptTools } from "../harness/pi/system-replay";

/** Sova's Search and Read, by name (server/web/tools.ts WEB_TOOL_NAMES; pinned equal by its test). */
export const WEB_NAMES: readonly string[] = ["search_web", "read_link"];

/** What a transcript says about web: no request recorded yet, one declared Search or Read, or one never did. */
export type TranscriptWeb = "fresh" | "with" | "without";

/**
 * A session file's text, read for web: "with" when any system entry added Search or Read, else "without"
 * once it has a system entry or an answer (a chat from before pi recorded its tools counts as started),
 * else "fresh". Every system entry, whatever its branch: a branch never gets tools its file didn't.
 */
export function webInTranscript(text: string): TranscriptWeb {
  const { started, added } = transcriptTools(text);
  if (WEB_NAMES.some((name) => added.has(name))) return "with";
  return started ? "without" : "fresh";
}

/** Settled answers by path: once started, a transcript's answer never changes (this rule adds no web later). */
const settled = new Map<string, Exclude<TranscriptWeb, "fresh">>();

/** A session file's answer; a file not written yet is "fresh". */
export async function transcriptWeb(path: string | undefined | null): Promise<TranscriptWeb> {
  if (!path) return "fresh";
  const known = settled.get(path);
  if (known) return known;
  const text = await readFile(path, "utf8").catch(() => null);
  if (text === null) return "fresh";
  const answer = webInTranscript(text);
  if (answer !== "fresh") settled.set(path, answer);
  return answer;
}

/**
 * Whether a chat is offered Search and Read. `parent`: a worker's, team member's or hidden fork's parent
 * chat file, which must have declared them; absent for an ordinary chat.
 */
export async function webOffered(own: string | null | undefined, parent?: string | null): Promise<boolean> {
  if ((await transcriptWeb(own)) === "without") return false;
  if (parent === undefined) return true;
  return (await transcriptWeb(parent)) === "with";
}

/** Whom a worker's Search and Read are served for: its own session, for their attribution. */
export interface WebOwner {
  sessionId: string;
}

/** A worker chat's loadout, as far as web goes (WorkerSpec). */
export interface WebWorker {
  kind: string;
  parent?: { path: string };
  env?: Record<string, string>;
}

/** The fork policy's env name (pi-config/extensions/subagents/fork/mirror.ts FORK_POLICY_ENV). */
const FORK_POLICY_ENV = "PI_FORK_POLICY";
/** A hidden chat's fork policy allows the web (`web: true` in its JSON). */
function policyAllowsWeb(env: Record<string, string> | undefined): boolean {
  try {
    const policy = JSON.parse(env?.[FORK_POLICY_ENV] ?? "null") as { web?: unknown } | null;
    return policy?.web === true;
  } catch {
    return false;
  }
}

/** Hidden chats that are background forks under a fork policy (an /explain worker, a handoff writer, /btw). */
const FORK_KINDS = new Set(["explain", "handoff", "btw"]);

/**
 * Whether a worker chat is served Search and Read: a worker or team member when its parent has them, a
 * hidden fork only when its policy allows the web too; a Lookbook's sessions never. Either way, only while
 * its own transcript allows (a worker resumed from before it went keeps going without).
 */
export async function workerWeb(worker: WebWorker, path: string): Promise<boolean> {
  if (worker.kind !== "worker" && !(FORK_KINDS.has(worker.kind) && policyAllowsWeb(worker.env))) return false;
  return webOffered(path, worker.parent?.path ?? null);
}

/** Test only: forget the settled answers. */
export function resetWebOffered(): void {
  settled.clear();
}
