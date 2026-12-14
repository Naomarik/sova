/**
 * The server's background archive pass (§app.session-list/archive-compression "On its own"): the retry path of the
 * Archive click's index-then-compress, and the one-time catch-up after the update. Wired to the last listing's rows,
 * the search index (server/search-index) and Clean Up's compress (no switch: every archived chat is compressed). Lab knob, for test copies only: SOVA_ARCHIVE_COMPRESS_FIRST_MS (the first pass, default 2 minutes after
 * start).
 */
import { cleanupSessions, lastListedRows, listSessions } from "../sessions-index";
import { existsSync } from "node:fs";
import { dropIndex, indexChat, indexCompressedChat, indexedIds, indexedSourcePath, indexState } from "../search-index/index";
import { type ArchivePass, FIRST_PASS_MS, startArchivePass } from "./auto";
import { finishPending } from "./compress";
import { compressedChats } from "./store";
import { isArchived } from "../archived-sessions";

const num = (v: string | undefined, fallback: number): number => {
  const n = Number(v);
  return v !== undefined && v !== "" && Number.isFinite(n) && n >= 0 ? n : fallback;
};

let current: ArchivePass | null = null;

/** Indexes whose chat is gone: not compressed, and the conversation it was made from isn't there (named as it is
    now, a Chats folder move followed: indexedSourcePath), or the index is unreadable or of another version. */
export function orphanIndexes(): string[] {
  const packed = compressedChats();
  return indexedIds().filter((id) => {
    if (Object.hasOwn(packed, id)) return false;
    const path = indexedSourcePath(id);
    return !path || !existsSync(path);
  });
}

/** The running pass's progress: how many archived chats the pass found to index or compress, and how many are left
    (a search says how many archived chats aren't indexed yet). Null before the server started it. */
export const archivePassProgress = (): ReturnType<ArchivePass["progress"]> | null => current?.progress() ?? null;

/** Runs a pass now (or answers the one running): tests, and a copy that wants its catch-up at once. 0 before the start. */
export const archivePassNow = (): Promise<number> => current?.pass() ?? Promise.resolve(0);

export function startArchiveCompression(env: Record<string, string | undefined> = process.env): () => void {
  try {
    const n = finishPending();
    if (n > 0) console.log(`[archive] finished ${n} compressions cut short`);
  } catch (err) {
    console.warn(`[archive] couldn't finish compressions cut short: ${err instanceof Error ? err.message : String(err)}`);
  }
  const pass = startArchivePass({
    // The last listing's rows; none yet (no window has listed since the start): one listing of its own.
    rows: () => (lastListedRows().size > 0 ? lastListedRows().values() : listSessions()),
    state: indexState,
    compress: async (paths) => {
      const r = await cleanupSessions({ mode: "paths", paths, dryRun: false, action: "compress", by: "auto", at: "retry" });
      return { compressedIds: r.compressedIds ?? [] };
    },
    index: indexChat,
    indexCompressed: async (id) => {
      const e = Object.hasOwn(compressedChats(), id) ? compressedChats()[id] : undefined;
      if (!e) throw new Error("no longer compressed");
      return indexCompressedChat(e);
    },
    stillArchived: isArchived,
    orphans: orphanIndexes,
    drop: dropIndex,
    firstMs: num(env.SOVA_ARCHIVE_COMPRESS_FIRST_MS, FIRST_PASS_MS),
  });
  current = pass;
  return () => {
    pass.stop();
    if (current === pass) current = null;
  };
}
