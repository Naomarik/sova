// A team member's inbox, read-only (§app.subagents-pane/member-inbox). The main chat's subagents
// extension is the only writer of each member's `items.jsonl`; this server only folds those files,
// with the extension's own fold (pi-config/extensions/subagents/inbox.ts, node builtins only), and
// never writes, renames or compacts them.
import { stat } from "node:fs/promises";
import { join } from "node:path";
import { foldItemsLine, isOpen, type InboxItem } from "../pi-config/extensions/subagents/inbox.ts";
import { AppendedFile } from "./appended-file";
import { homeDirOf } from "./chat-homes/records";
import type { TeamInboxBody, TeamInboxCounts, TeamInboxItemInfo, TeamInboxView, TeamInfo } from "../shared/protocol";

/** The newest items a list answer carries; `total` still counts them all. */
export const INBOX_LIST_CAP = 500;
/** A team or worker id, or an item id, as a path segment: never a separator or a dot-dot. */
const SEGMENT = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
export const validSegment = (s: string | undefined): s is string => !!s && SEGMENT.test(s);

/** `<agentDir>/sova/teams/<session key>/mailbox`: where the main chat's extension keeps its
    members' folders; `<home>/teams/<session key>` for a chat with a home (and a lead under it). A
    session the extension never saved (no id) has no folder this can name. */
export function mailboxRootOf(agentDir: string, sessionId: string | null): string | null {
  if (!sessionId) return null;
  // The extension's sessionDirKey (subagents/coordination.ts), with no fallback: an unsaved
  // session's folder is named by a key only its own process knows.
  const key = sessionId.trim().replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^[._-]+/, "").slice(0, 128);
  if (!key) return null;
  const home = homeDirOf(sessionId);
  return home ? join(home, "teams", key) : join(agentDir, "sova", "teams", key, "mailbox");
}
export const itemsFileOf = (root: string, teamId: string, workerId: string): string => join(root, teamId, workerId, "items.jsonl");

/** What one file's fold keeps between polls: its items map for appending into, the list it last answered,
    and the stat it was read against (the same size, mtime and inode means nothing to read). */
interface Cached {
  file: AppendedFile;
  items: Map<string, InboxItem>;
  list: InboxItem[];
  stamp: { dev: number; ino: number; size: number; mtimeMs: number };
}
/** The folded files, by path, kept while the file still starts and ends with what was folded: the pane
    polls every 3 s and a busy team's file only grows, so a poll folds only the lines appended since its
    last look (server/appended-file.ts), and a file that shrank or was replaced is folded whole again.
    Bounded so a server that browses many sessions forgets. */
const cache = new Map<string, Cached>();
const CACHE_MAX = 256;
const sameStat = (a: Cached["stamp"], b: Cached["stamp"]): boolean => a.dev === b.dev && a.ino === b.ino && a.size === b.size && a.mtimeMs === b.mtimeMs;

/** One member's folded items, oldest id first; null when the member has no items file. Never throws:
    an unreadable file reads as none, a torn or unknown line is skipped by the fold. */
export async function readItems(file: string): Promise<InboxItem[] | null> {
  let st;
  try {
    st = await stat(file);
  } catch {
    cache.delete(file);
    return null;
  }
  if (!st.isFile()) return null;
  const hit = cache.get(file);
  // Nothing about the file moved: answer the list the last read made, without opening it.
  if (hit && sameStat(hit.stamp, st)) {
    cache.delete(file);
    cache.set(file, hit);
    return hit.list;
  }
  const fold: Cached = hit ?? {
    file: new AppendedFile(),
    items: new Map<string, InboxItem>(),
    list: [],
    stamp: { dev: st.dev, ino: st.ino, size: st.size, mtimeMs: st.mtimeMs },
  };
  try {
    const read = await fold.file.read(file, (line) => foldItemsLine(fold.items, line), { onReset: () => fold.items.clear() });
    // A torn last line is applied for this answer only as far as its ops go (they are idempotent: a
    // later read folds the same line once it is newline-ended).
    if (read.tail.trim()) foldItemsLine(fold.items, read.tail);
  } catch {
    cache.delete(file);
    return null;
  }
  fold.list = [...fold.items.values()];
  fold.stamp = { dev: st.dev, ino: st.ino, size: st.size, mtimeMs: st.mtimeMs };
  cache.delete(file);
  cache.set(file, fold);
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value!);
  return fold.list;
}

export function countsOf(items: InboxItem[]): TeamInboxCounts {
  let open = 0;
  let urgent = 0;
  let closedByMember = 0;
  let closedAutomatically = 0;
  for (const it of items) {
    if (it.status === "addressed" && it.kind !== "instruction" && !it.returned) {
      // A reply counts as closed by the member; an item with no marker predates it (the member).
      if (it.closedBy === "auto") closedAutomatically++;
      else closedByMember++;
    }
    if (!isOpen(it)) continue;
    open++;
    if (it.urgent) urgent++;
  }
  return { open, urgent, total: items.length, closedByMember, closedAutomatically };
}

/** `i_<base36>` ids grow with time across the whole main chat; anything else sorts after them by text. */
const idRank = (id: string): number => {
  const m = /^i_([0-9a-z]+)$/.exec(id);
  return m?.[1] ? parseInt(m[1], 36) : -1;
};
/** Newest first: by when it was sent, then by id (a later id was queued later). */
export const newestFirst = (a: InboxItem, b: InboxItem): number => b.sentAt - a.sentAt || idRank(b.id) - idRank(a.id) || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0);

/** The wire form of an item: everything but its body. */
export function itemInfo(it: InboxItem): TeamInboxItemInfo {
  return {
    id: it.id,
    from: { role: it.from.role, workerId: it.from.workerId },
    kind: it.kind,
    subject: it.subject,
    urgent: !!it.urgent,
    status: it.status,
    sentAt: it.sentAt,
    ...(it.readAt !== undefined ? { readAt: it.readAt } : {}),
    ...(it.addressedAt !== undefined ? { addressedAt: it.addressedAt } : {}),
    ...(it.note ? { note: it.note } : {}),
    ...(it.replyTo ? { replyTo: it.replyTo } : {}),
    ...(it.movedFrom && it.movedFrom.length > 0 ? { movedFrom: it.movedFrom.map((m) => ({ role: m.role, workerId: m.workerId, at: m.at, why: m.why })) } : {}),
    ...(it.returned ? { returned: { at: it.returned.at, why: it.returned.why } } : {}),
    ...(it.status === "addressed" && it.closedBy ? { closedBy: it.closedBy } : {}),
  };
}

export function inboxView(teamId: string, workerId: string, items: InboxItem[]): TeamInboxView {
  const sorted = [...items].sort(newestFirst);
  return { teamId, workerId, items: sorted.slice(0, INBOX_LIST_CAP).map(itemInfo), total: items.length, counts: countsOf(items) };
}

export function inboxBody(items: InboxItem[], id: string): TeamInboxBody | null {
  const it = items.find((x) => x.id === id);
  return it ? { id: it.id, body: it.body } : null;
}

/** Each member's counts on the session's teams, in place; a member with no items file gets none. */
export async function addInboxCounts(teams: TeamInfo[], root: string | null): Promise<void> {
  if (!root) return;
  await Promise.all(
    teams.flatMap((t) =>
      validSegment(t.id)
        ? t.members.map(async (m) => {
            if (!validSegment(m.workerId)) return;
            const items = await readItems(itemsFileOf(root, t.id, m.workerId));
            if (items) m.inbox = countsOf(items);
          })
        : [],
    ),
  );
}
