import { join } from "node:path";
import { stateRoot } from "./state-root";
import { readStore, writeJsonStore, type StoreParse } from "./state-file";
import { ownStoreWrite, sessionIdsChanged } from "./list-generation";
import { homesGeneration, splitOut, withHome } from "./chat-homes/records";

/**
 * When the user last had each session in front of them: `<stateRoot>/seen.json`, `{[id]: ms}`.
 *
 * There is no "viewed" event in Sova, so a socket is the proxy: a pane mounts only while it is on
 * screen, and every pane opens a /ws/chat or /ws/watch socket. The stamp is written when a socket
 * ATTACHES and when it DETACHES, and while any socket is open the session counts as seen now
 * (`isViewing`). A background tab keeps its socket, so it counts as looking — an imperfect proxy,
 * and the Overseer's tool description says so.
 *
 * Same store rules as web-sessions.ts: re-read and merge before writing, atomic tmp+rename, so two
 * servers never drop each other's stamps (the newer stamp wins per id). Read and written through
 * server/state-file.ts: a damaged file is kept aside, never saved over.
 */
const seenFile = () => join(stateRoot(), "seen.json");

/** A stamp never goes backwards: a slower writer's older stamp loses to a newer one. A chat with a home
    keeps its stamp in `<home>/chat/seen.json` (server/chat-homes/records.ts). */
function load(file: string): Record<string, number> {
  return withHome(loadFile(file), "seen", "seen.json");
}

/** `{[id]: ms}`; a stamp that isn't a finite number is skipped (and counted). */
export function parseSeen(v: unknown): StoreParse<Record<string, number>> {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return { ok: false, why: "not an object of stamps" };
  const out: Record<string, number> = {};
  let dropped = 0;
  for (const [k, t] of Object.entries(v)) {
    if (typeof t === "number" && Number.isFinite(t)) out[k] = t;
    else dropped++;
  }
  return { ok: true, value: out, dropped };
}

function loadFile(file: string): Record<string, number> {
  const r = readStore(file, parseSeen, { label: "seen marks" });
  return r.state === "ok" ? r.value : {};
}

let cache: { file: string; at: number; gen: number; map: Record<string, number> } | null = null;
const CACHE_MS = 1000;

/** The whole store; cached ~1s, since every listing reads it. */
export function readSeen(file = seenFile()): Record<string, number> {
  const now = Date.now();
  // A home's change from outside (an arrived home, another process) is read at once, not after the second.
  const gen = homesGeneration();
  if (cache && cache.file === file && cache.gen === gen && now - cache.at < CACHE_MS) return cache.map;
  const map = load(file);
  cache = { file, at: now, gen: homesGeneration(), map };
  return map;
}

export function markSeen(id: string, at = Date.now(), file = seenFile()): void {
  if (!id) return;
  try {
    const next = load(file);
    if ((next[id] ?? 0) >= at) return;
    next[id] = at;
    // The home's write, then the server-wide file's; the memo only after both: a throw keeps the old stamp.
    const { legacy, legacyChanged } = splitOut(next, "seen", "seen.json", { only: id });
    if (legacyChanged) ownStoreWrite(file, () => writeJsonStore(file, legacy));
    // Only this chat's row reads its stamp.
    sessionIdsChanged([id]);
    cache = { file, at: Date.now(), gen: homesGeneration(), map: next };
  } catch (err) {
    console.warn("[seen] write failed:", err instanceof Error ? err.message : String(err));
  }
}

/** Open chat/watch sockets per session id on this server. */
const viewing = new Map<string, number>();

/** A socket attached (+1) or detached (-1): stamps the session seen either way. */
export function trackViewer(id: string, delta: 1 | -1): void {
  if (!id) return;
  const n = Math.max(0, (viewing.get(id) ?? 0) + delta);
  if (n === 0) viewing.delete(id);
  else viewing.set(id, n);
  // Only this chat's row reads whether it is on screen.
  sessionIdsChanged([id]);
  markSeen(id);
}

/** The sessions with a socket open on them now (§app.session-list/live-watch-scope's "open"). */
export const viewedIds = (): string[] => [...viewing.keys()];

/** A socket is open on it right now: it is in front of the user, so it is seen as of now. */
export function isViewing(id: string): boolean {
  return (viewing.get(id) ?? 0) > 0;
}

/**
 * Something new since the user last looked: the last assistant reply is newer than the stamp, and
 * the session is idle (a reply in a running turn is not "finished"). A session never stamped is
 * never unread — otherwise every old session would light up the day this store appeared.
 */
export function isUnread(opts: { seenAt: number | undefined; lastReplyAt: number | undefined; viewing: boolean; running: boolean }): boolean {
  if (opts.viewing || opts.running) return false;
  if (opts.seenAt === undefined || opts.lastReplyAt === undefined) return false;
  return opts.lastReplyAt > opts.seenAt;
}

/**
 * The last turn stopped with an error and the user has not looked since: the file's last finished
 * reply has stopReason "error", the session is idle and not on screen, and the stamp is older than
 * that reply. Unlike `isUnread`, a session never stamped DOES show it: a blocker errs on the side
 * of showing. An aborted turn is the user's own stop, not an error.
 */
export function turnErrorShows(opts: {
  seenAt: number | undefined;
  lastReply: { at: number; stopReason: string } | undefined;
  viewing: boolean;
  running: boolean;
}): boolean {
  if (opts.viewing || opts.running) return false;
  if (opts.lastReply?.stopReason !== "error") return false;
  return opts.seenAt === undefined || opts.seenAt < opts.lastReply.at;
}
