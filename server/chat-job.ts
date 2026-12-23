// Which chats Sova started for a job of its own (they never get the user's instructions per model), for the ones no marker or
// profile tells apart: a project's Setup chat, a verb playbook's run, the connection agent, the public links setup chat.
// Each carries the job in its own file from the moment it is made (state-kinds.ts CHAT_JOB), so its process reads it at
// every open. The seed goes beside the request or under the session's id, never in a request's body: no caller from
// outside can set it.
//
// A chat made before the mark existed has none: the server says so with its open (olderChatJob), from what it kept.
//
// Whether a chat is one of Sova's own is asked in one place (sovasOwnJob), by the open and by a fork alike: a fork has
// none of the records its parent is told by, so a parent that is one of Sova's own gives it the mark, in its file from
// the start (server/session-fork-routes.ts).
import { join } from "node:path";
import type { Context } from "hono";
import { sovaNamedKind } from "../shared/fixed-names";
import type { SessionState } from "../shared/harness";
import { CHAT_JOB, type ChatJob, PROFILE } from "./harness/state-kinds";
import { canonicalPath } from "./paths";
import { stateRoot } from "./state-root";
import { agentStanding } from "./transport/agent-scope";

type Seed = readonly [typeof CHAT_JOB, { v: 1; job: ChatJob }];
export const jobSeed = (job: ChatJob): Seed => [CHAT_JOB, { v: 1, job }];

const JOB = Symbol("sova chat job");
/** The environment of an in-process `app.request` that makes a session for `job`, over `env` (asked-by.ts askedThrough). */
export const jobThrough = (job: ChatJob, env?: Record<PropertyKey, unknown>): Record<PropertyKey, unknown> => ({ ...env, [JOB]: job });
/** The job the session this request makes is for, or undefined: an ordinary chat. */
export const jobOfRequest = (c: Pick<Context, "env">): ChatJob | undefined => (c.env as Record<PropertyKey, unknown> | undefined)?.[JOB] as ChatJob | undefined;

/**
 * The job Sova runs a chat for, or null: an ordinary chat, the user's. By what lasts: the job in its file, or (`older`)
 * what the server kept of a chat from before that mark; its special kind, its Sova profile, or a Transport agent's
 * record, each "sova", having no job of its own to name.
 */
export function sovasOwnJob(chat: { id: string; path: string; state: Pick<SessionState, "branch" | "file">; special: boolean; older: ChatJob | null }): ChatJob | null {
  const job = chat.state.file().first(CHAT_JOB)?.data.job ?? chat.older;
  if (job) return job;
  const own = chat.special || !!sovaNamedKind(chat.state.branch().latest(PROFILE)?.data?.profile) || !!agentStanding(stateRoot(), chat.id, chat.path);
  return own ? "sova" : null;
}

/** The folder each of these chats runs in, which is its alone. */
export const connectFolder = (): string => join(stateRoot(), "connect");
export const publicLinksFolder = (): string => join(stateRoot(), "public-links-setup");

const expected = new Map<string, ChatJob>();
/** A build's session about to be made under `sessionId` is for `job`; returns the undo, for a start that made none. */
export function expectJob(sessionId: string, job: ChatJob): () => void {
  expected.set(sessionId, job);
  return () => void expected.delete(sessionId);
}
/** The job expected under the id of a build's session. Kept until its file has it (jobKept): making one may be tried again. */
export const jobOfBuild = (sessionId: string): ChatJob | undefined => expected.get(sessionId);
export const jobKept = (sessionId: string): void => void expected.delete(sessionId);

/**
 * The job of a chat from before the mark, as the server knows it: the project's Setup and Project verbs records (its
 * current chat and the earlier ones), its build's kind, or its folder. Null: none known, an ordinary chat.
 */
export async function olderChatJob(sessionId: string, cwd: string | null): Promise<ChatJob | null> {
  if (cwd) {
    const at = canonicalPath(cwd);
    if (at === canonicalPath(connectFolder())) return "connect";
    const links = canonicalPath(publicLinksFolder());
    if (at === links || at.startsWith(`${links}/`)) return "public-links";
  }
  const [setup, verbs, { isPlaybookRun }] = await Promise.all([import("./projects/setup-chat"), import("./projects/verbs-chat"), import("./build-loadout")]);
  if (setup.isSetupChat(sessionId)) return "setup";
  return verbs.isVerbsChat(sessionId) || isPlaybookRun(sessionId) ? "verbs" : null;
}

/** olderChatJob for a session file; null when it can't be told (the chat then opens as an ordinary one). */
export async function olderChatJobOfFile(path: string, sessionId: string): Promise<ChatJob | null> {
  try {
    return await olderChatJob(sessionId, (await (await import("./git-summary")).readStoredCwd(path)) ?? null);
  } catch (err) {
    console.warn(`[chat] ${path}: whether Sova started it for a job of its own couldn't be read: ${err instanceof Error ? err.message : String(err)}`);
    return null;
  }
}
