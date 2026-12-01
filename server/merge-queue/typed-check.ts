import type { HEntry } from "../../shared/harness";
import type { GoAhead } from "../../pi-config/extensions/worktrees/landing.ts";
import { canonical } from "../../pi-config/extensions/worktrees/state.ts";
import { readBranch } from "../harness/pi/reader";
import { type Git, realGit } from "./guard";
import type { TypedCheck } from "./ingest";
import { verifyStep, worksOnBranch } from "./typed-word";

/**
 * The ingest's `verify` (ingest.ts): a `landing.json` record's chat, found and read. Refused: no session named or none
 * found, a worker's or a queue chat's, a chat not working on the branch (its folder isn't the branch's worktree or
 * inside it, and its tracked set doesn't list that worktree), or a conversation that doesn't show the user typed it
 * (typed-word.ts `verifyStep`).
 */

/** What the check needs of a chat (a session list row's fields). */
export interface CheckedChat {
  path: string;
  cwd?: string;
  workerSession?: true;
  queueChat?: unknown;
}

export interface TypedCheckDeps {
  /** The chat by its id; undefined when no listed file has it. */
  chatOf(id: string): Promise<CheckedChat | undefined>;
  /** Its active branch, root first. */
  history(path: string): Promise<HEntry[]>;
  /** The worktree `branch` is checked out in under `root` (canonical), null when none. */
  worktreeOf(root: string, branch: string): Promise<string | null>;
}

export function typedCheck(deps: TypedCheckDeps): (g: GoAhead, root: string) => Promise<TypedCheck> {
  return async (g, root) => {
    if (!g.session) return { ok: false, why: "no session" };
    const chat = await deps.chatOf(g.session).catch(() => undefined);
    if (!chat) return { ok: false, why: "no session" };
    if (chat.workerSession) return { ok: false, why: "worker" };
    if (chat.queueChat) return { ok: false, why: "queue chat" };
    let history: HEntry[];
    try {
      history = await deps.history(chat.path);
    } catch {
      return { ok: false, why: "no session" };
    }
    const worktree = await deps.worktreeOf(root, g.branch).catch(() => null);
    if (!worktree || !worksOnBranch({ cwd: chat.cwd ? canonical(chat.cwd) : undefined, history, worktree })) return { ok: false, why: "not this branch's chat" };
    const v = verifyStep("land", history, { branch: g.branch, commit: g.commit });
    return v.ok ? v : v.why === "sent" ? { ok: false, why: "sent", sentBy: v.sentBy } : { ok: false, why: v.why };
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

/** The server's check: chats as the session list finds them, their files read through the neutral reader. */
export function liveTypedCheck(git: Git = realGit): (g: GoAhead, root: string) => Promise<TypedCheck> {
  return typedCheck({
    chatOf: async (id) => {
      const { sessionPathOfId, listedSessionAt } = await import("../sessions-index");
      const path = await sessionPathOfId(id);
      const row = path ? await listedSessionAt(path) : undefined;
      return row ? { path: row.path, ...(row.cwd ? { cwd: row.cwd } : {}), ...(row.workerSession ? { workerSession: true as const } : {}), ...(row.queueChat ? { queueChat: row.queueChat } : {}) } : undefined;
    },
    history: (path) => readBranch(path),
    worktreeOf: (root, branch) => worktreeOfBranch(git, root, branch),
  });
}
