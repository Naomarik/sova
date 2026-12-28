import type { HEntry } from "../../shared/harness";
import { isQuietChat } from "../../shared/quiet-chats";
import type { GoAhead } from "../../pi-config/extensions/worktrees/landing.ts";
import { canonical } from "../../pi-config/extensions/worktrees/state.ts";
import { readBranch } from "../harness/pi/reader";
import { type Git, realGit } from "./guard";
import type { ReorderCheck, TypedCheck } from "./ingest";
import { verifyReorder, verifyStep, worksOnBranch } from "./typed-word";

/**
 * The ingest's `verify` (ingest.ts): a `landing.json` record's chat, found and read. Refused: no session named or none
 * found, a worker's or a queue chat's, a chat not working on the branch (its folder isn't the branch's worktree or
 * inside it, and its tracked set doesn't list that worktree), or a conversation that doesn't show the user typed it
 * (typed-word.ts `verifyStep`). A go-ahead naming several branches: the chat works on every one of them, and each is
 * marked done by it (`worktree done`) at that commit or one before it on the branch (q5).
 */

/** What the check needs of a chat (a session list row's fields). */
export interface CheckedChat {
  path: string;
  cwd?: string;
  workerSession?: true;
  queueChat?: unknown;
  checkChat?: unknown;
}

export interface TypedCheckDeps {
  /** The chat by its id; undefined when no listed file has it. */
  chatOf(id: string): Promise<CheckedChat | undefined>;
  /** Its active branch, root first. */
  history(path: string): Promise<HEntry[]>;
  /** The worktree `branch` is checked out in under `root` (canonical), null when none. */
  worktreeOf(root: string, branch: string): Promise<string | null>;
  /** Whether the chat marked `branch` done in `worktree` at `commit` (or a commit before it on the branch). Absent: a
   *  set is never refused for its marks (tests about other things). */
  markedDone?(session: string, worktree: string, branch: string, commit: string): Promise<boolean>;
}

type ChatFound = { ok: true; chat: CheckedChat; history: HEntry[] } | { ok: false; why: "no session" | "worker" | "queue chat" | "check chat" };

/** The record's chat and its active branch; refused when none is found, a worker's or a queue chat's. */
async function chatOfRecord(deps: TypedCheckDeps, session: string | undefined): Promise<ChatFound> {
  if (!session) return { ok: false, why: "no session" };
  const chat = await deps.chatOf(session).catch(() => undefined);
  if (!chat) return { ok: false, why: "no session" };
  if (chat.workerSession) return { ok: false, why: "worker" };
  if (isQuietChat(chat)) return { ok: false, why: chat.queueChat ? "queue chat" : "check chat" };
  try {
    return { ok: true, chat, history: await deps.history(chat.path) };
  } catch {
    return { ok: false, why: "no session" };
  }
}

/** Each branch's worktree when the chat works on every one; null when it doesn't. */
async function worktreesOfChat(deps: TypedCheckDeps, root: string, chat: CheckedChat, history: HEntry[], branches: readonly string[]): Promise<Map<string, string> | null> {
  const out = new Map<string, string>();
  for (const b of branches) {
    const worktree = await deps.worktreeOf(root, b).catch(() => null);
    if (!worktree || !worksOnBranch({ cwd: chat.cwd ? canonical(chat.cwd) : undefined, history, worktree })) return null;
    out.set(b, worktree);
  }
  return out;
}

export function typedCheck(deps: TypedCheckDeps): (g: GoAhead, root: string) => Promise<TypedCheck> {
  return async (g, root) => {
    const found = await chatOfRecord(deps, g.session);
    if (!found.ok) return found;
    const { chat, history } = found;
    const set = g.set ?? [{ branch: g.branch, commit: g.commit }];
    const trees = await worktreesOfChat(deps, root, chat, history, set.map((b) => b.branch));
    if (!trees) return { ok: false, why: "not this branch's chat" };
    const v = verifyStep("land", history, { branch: g.branch, commit: g.commit, ...(g.set ? { set: g.set } : {}) });
    if (!v.ok) return v.why === "sent" ? { ok: false, why: "sent", sentBy: v.sentBy } : { ok: false, why: v.why };
    // q5: several branches in one go-ahead are the ones the chat marked done.
    if (set.length > 1 && deps.markedDone) {
      const notDone: string[] = [];
      for (const b of set) if (!(await deps.markedDone(g.session!, trees.get(b.branch)!, b.branch, b.commit).catch(() => false))) notDone.push(b.branch);
      if (notDone.length) return { ok: false, why: "not done", branches: notDone };
    }
    return v;
  };
}

/** The ingest's `verifyReorder`: the record's chat (not a worker's or a queue chat's), working on every branch it
 *  names, and its own `worktree reorder` result with the record's id (typed-word.ts `verifyReorder`). */
export function reorderCheck(deps: TypedCheckDeps): (g: GoAhead, root: string) => Promise<ReorderCheck> {
  return async (g, root) => {
    const found = await chatOfRecord(deps, g.session);
    if (!found.ok) return found;
    const { chat, history } = found;
    if (!g.set || !g.id) return { ok: false, why: "no result" };
    if (!(await worktreesOfChat(deps, root, chat, history, g.set.map((b) => b.branch)))) return { ok: false, why: "not this branch's chat" };
    return verifyReorder(history, { branch: g.branch, commit: g.commit, set: g.set, id: g.id });
  };
}

/** The worktree `git worktree list` names for `refs/heads/<branch>`, canonical; null when none has it checked out. */
export async function worktreeOfBranch(git: Git, root: string, branch: string): Promise<string | null> {
  const r = await git(["worktree", "list", "--porcelain"], root);
  if (r.code !== 0) return null;
  for (const block of r.stdout.split(/\n\n+/)) {
    const path = /^worktree (.+)$/m.exec(block)?.[1];
    if (path && new RegExp(`^branch refs/heads/${branch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "m").test(block)) return canonical(path);
  }
  return null;
}

/** The server's check: chats as the session list finds them, their files read through the neutral reader, done marks
 *  as the chats' own marks are kept (ready-to-land.ts). */
export function liveTypedCheck(git: Git = realGit): (g: GoAhead, root: string) => Promise<TypedCheck> {
  return typedCheck(liveDeps(git));
}

/** The server's reorder check, over the same chats. */
export function liveReorderCheck(git: Git = realGit): (g: GoAhead, root: string) => Promise<ReorderCheck> {
  return reorderCheck(liveDeps(git));
}

function liveDeps(git: Git): TypedCheckDeps {
  return {
    chatOf: async (id) => {
      const { sessionPathOfId, listedSessionAt } = await import("../sessions-index");
      const path = await sessionPathOfId(id);
      const row = path ? await listedSessionAt(path) : undefined;
      return row ? { path: row.path, ...(row.cwd ? { cwd: row.cwd } : {}), ...(row.workerSession ? { workerSession: true as const } : {}), ...(row.queueChat ? { queueChat: row.queueChat } : {}), ...(row.checkChat ? { checkChat: row.checkChat } : {}) } : undefined;
    },
    history: (path) => readBranch(path),
    worktreeOf: (root, branch) => worktreeOfBranch(git, root, branch),
    markedDone: async (session, worktree, branch, commit) => {
      const { fileLandingStore } = await import("../ready-to-land");
      const mark = fileLandingStore().mark(session, worktree);
      if (!mark || mark.branch !== branch) return false;
      return mark.commit === commit || (await git(["merge-base", "--is-ancestor", mark.commit, commit], worktree)).code === 0;
    },
  };
}
