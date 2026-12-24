import type { SessionSummary } from "../../shared/protocol";
import { isQuietChat } from "../../shared/quiet-chats";
import type { TrackedWorktree } from "../../pi-config/extensions/worktrees/state.ts";

/**
 * Which chat a worktree's branch belongs to: the one rule the Merge Queue tab's Ready rows show and Land
 * records (who hears about it), so the two never disagree.
 *
 * 1. the chat that created the worktree and still tracks it (its own `worktrees` record, not dropped), not archived;
 * 2. else the newest main chat working in its folder (cwd the folder or inside it), not archived;
 * 3. else the chat that runs the newest worker working there (up through workers of workers), not archived;
 * 4. else the same three, in that order, among archived chats, flagged `archived`;
 * 5. else none.
 * A worker is never the owner: wherever one turns up (it created the worktree, it works there) its top chat stands in
 * for it (SessionSummary.workerOf), and a worker with no known parent counts for nothing. The merge queue's own
 * chats (queueChat) never own a branch.
 *
 * Who tracks what comes from the merge readiness reads' own records (merge-readiness.ts trackedWorktrees):
 * the index from it is rebuilt only when its `version` moves (a session's tracked set changed), so a view
 * polled every few seconds reads no transcript and rebuilds nothing.
 */

export interface Owner {
  /** The session id. */
  session: string;
  archived?: true;
}

export interface OwnerDeps {
  sessions: () => Promise<readonly SessionSummary[]>;
  /** The newest listing's rows with no build (sessions-index.ts lastListedSessions); null or absent: none yet, so
      queueMadeNow asks `sessions`. Which chats are the queue's own changes only when one starts, and a start lists. */
  listedNow?: () => readonly SessionSummary[] | null;
  tracked: () => { version: number; each(): Iterable<[string, readonly TrackedWorktree[]]> };
  /** A path's canonical form (symlinks resolved), as tracked paths are recorded. */
  canonical: (path: string) => string;
  /** The worktrees these chats' own files record as created by them, still kept (worktree-cleanup.ts createdByChats:
      a file is read again only when it changed). `tracked` covers only the sessions readiness reads, and it reads no
      queue chat, so what one created is asked of its file. `key` moves whenever any of their files changed. */
  createdBy?: (sessionPaths: readonly string[]) => Promise<{ key: string; trees: readonly string[] }>;
}

/** The chats Sova started as the queue's own (thread.ts createChat), by path, since this process started: known at once,
    with no listing (a listing may not come while nothing asks for one). Bounded; the oldest go first. */
const startedQueueChats = new Set<string>();
const STARTED_MAX = 500;
export function noteQueueChatStarted(path: string): void {
  startedQueueChats.delete(path);
  startedQueueChats.add(path);
  if (startedQueueChats.size > STARTED_MAX) startedQueueChats.delete(startedQueueChats.values().next().value!);
}
/** Tests: forget them. */
export function forgetStartedQueueChats(): void {
  startedQueueChats.clear();
}

interface Tracker {
  sessionPath: string;
}

export class WorktreeOwners {
  private index: { version: number; byTree: Map<string, Tracker[]> } | null = null;
  /** The queue's own set (canonical), remembered while its key holds: the index's version, the queue chats and their files. */
  private made: { key: string; trees: ReadonlySet<string> } | null = null;
  /** How many times the index was built (tests). */
  builds = 0;
  constructor(private readonly deps: OwnerDeps) {}

  private trackers(tree: string): Tracker[] {
    return this.byTree().get(tree) ?? [];
  }

  private byTree(): Map<string, Tracker[]> {
    const t = this.deps.tracked();
    if (!this.index || this.index.version !== t.version) {
      const byTree = new Map<string, Tracker[]>();
      for (const [sessionPath, trees] of t.each())
        for (const w of trees) {
          // Only the chat that created it: one that attached an existing worktree doesn't own it.
          if (w.status === "dropped" || w.how !== "created") continue;
          const key = this.deps.canonical(w.path);
          const list = byTree.get(key) ?? [];
          if (!list.some((x) => x.sessionPath === sessionPath)) list.push({ sessionPath });
          byTree.set(key, list);
        }
      this.index = { version: t.version, byTree };
      this.builds++;
    }
    return this.index.byTree;
  }

  async ownerOf(worktree: string): Promise<Owner | null> {
    const sessions = await this.deps.sessions();
    const tree = this.deps.canonical(worktree);
    return pickOwner([tree, worktree], sessions, this.trackers(tree));
  }

  /** Whether one of the merge queue's own chats (queueChat) created the worktree: a conflict's scratch copy the merge
      thread made itself, before Sova made them (merge-queue/scratch.ts). Never anyone's work to land. */
  async queueMade(worktree: string): Promise<boolean> {
    return (await this.queueMadeNow())(worktree);
  }

  /** The answer to queueMade for any number of worktrees, from one look: a list asks this once, then each row. The set
      is built again only when a queue chat's file, the queue chats or the index changed; else the remembered one. */
  async queueMadeNow(): Promise<(worktree: string) => boolean> {
    // The queue's own chats, from the last listing when there is one: no list is built for this (idle CPU a8).
    const sessions = this.deps.listedNow?.() ?? (await this.deps.sessions());
    // Plus every queue chat Sova started since: one started after that listing counts at once.
    const queue = [...new Set([...sessions.filter((s) => s.queueChat).map((s) => s.path), ...startedQueueChats])];
    const byTree = this.byTree();
    const files = this.deps.createdBy ? await this.deps.createdBy(queue).catch(() => null) : null;
    const key = `${this.index!.version}\0${files?.key ?? "-"}\0${queue.join("\0")}`;
    if (this.made?.key !== key) {
      const ours = new Set(queue);
      const trees = new Set<string>();
      for (const [tree, list] of byTree) if (list.some((t) => ours.has(t.sessionPath))) trees.add(tree);
      for (const p of files?.trees ?? []) trees.add(this.deps.canonical(p));
      this.made = { key, trees };
    }
    const trees = this.made.trees;
    return (worktree) => trees.has(this.deps.canonical(worktree));
  }
}

const active = (s: SessionSummary) => Date.parse(s.lastActiveAt) || 0;
const newest = (a: SessionSummary, b: SessionSummary) => active(b) - active(a);

/** Workers of workers this deep at most: past it the chain is taken as broken. */
const MAX_HOPS = 8;

/** The chat that runs `s`, up through workers of workers; `s` itself for a main chat; null: a worker with no known
    parent, a broken chain, or one of the queue's own chats. */
export function topChat(s: SessionSummary, byPath: ReadonlyMap<string, SessionSummary>): SessionSummary | null {
  let cur: SessionSummary | undefined = s;
  for (let hops = 0; cur?.workerSession; hops++) cur = hops < MAX_HOPS && cur.workerOf ? byPath.get(cur.workerOf.path) : undefined;
  return cur && !isQuietChat(cur) ? cur : null;
}

interface SessionIndex {
  byPath: Map<string, SessionSummary>;
  /** Each folder → the sessions (not queue chats, not targeted) whose cwd is it or below it, with their list position. */
  under: Map<string, { s: SessionSummary; at: number }[]>;
}
/** The last session list's index: a pass asks the owner of every worktree from the same rows (listSessions hands each
    caller its own copy of one listing's array), so it is read once, not once per worktree (idle CPU a8: the sweep's
    ready list scanned every session per worktree). Reused only for the very same row objects, in the same order. */
/** Tests: session indexes built. */
export const ownerIndexWork = { builds: 0 };
let lastIndex: { rows: readonly SessionSummary[]; index: SessionIndex } | null = null;
const sameRows = (a: readonly SessionSummary[], b: readonly SessionSummary[]) => a === b || (a.length === b.length && a.every((s, i) => s === b[i]));
function indexOf(sessions: readonly SessionSummary[]): SessionIndex {
  if (lastIndex && sameRows(lastIndex.rows, sessions)) return lastIndex.index;
  ownerIndexWork.builds++;
  const byPath = new Map(sessions.map((s) => [s.path, s]));
  const under = new Map<string, { s: SessionSummary; at: number }[]>();
  sessions.forEach((s, at) => {
    if (s.target || isQuietChat(s) || !s.cwd.startsWith("/")) return;
    // The cwd itself and every folder above it, as the plain string compare reads them (no resolving).
    for (let f = s.cwd; ; ) {
      const list = under.get(f) ?? [];
      list.push({ s, at });
      under.set(f, list);
      const cut = f.lastIndexOf("/");
      if (cut <= 0) break;
      f = f.slice(0, cut);
    }
  });
  const index = { byPath, under };
  lastIndex = { rows: [...sessions], index };
  return index;
}

/** The rule above, over a session list and the worktree's trackers. `folders`: the worktree's path as
    git lists it and canonical (a chat's cwd is compared to both, never resolved: no file system call per chat). */
export function pickOwner(folders: readonly string[], sessions: readonly SessionSummary[], trackers: readonly Tracker[]): Owner | null {
  const { byPath, under } = indexOf(sessions);
  const up = (list: readonly SessionSummary[]) => list.map((s) => topChat(s, byPath)).filter((s): s is SessionSummary => !!s);
  const tracking = up(
    trackers
      .map((t) => byPath.get(t.sessionPath))
      .filter((s): s is SessionSummary => !!s)
      .sort(newest),
  );
  // The sessions in the worktree (cwd it or below it), in list order, then newest first: as filtering the list would.
  const found = new Map<number, SessionSummary>();
  for (const f of folders) for (const e of under.get(f) ?? []) found.set(e.at, e.s);
  const inside = [...found.entries()].sort((a, b) => a[0] - b[0]).map((e) => e[1]).sort(newest);
  const mains = inside.filter((s) => !s.workerSession);
  const workersUp = up(inside.filter((s) => s.workerSession));
  const order = [...tracking, ...mains, ...workersUp];
  const pick = order.find((s) => !s.archived);
  if (pick) return { session: pick.id };
  // Only archived ones are left: the creating chat first, then the newest main chat in the folder, then a worker's chat.
  const old = order[0];
  return old ? { session: old.id, archived: true } : null;
}
