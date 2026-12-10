import { join } from "node:path";
import { dropWakeRecords, cancelWakesBefore } from "../pi-config/extensions/subagents/wake-store.ts";
import { acquireChatHandle, chatHandle, chatsReady, onChatEvent } from "./chat-handle";
import { chatHome, homeOfSessionFile, listHomeIds } from "./chat-homes/root";
import { processChats, reopenWorkerChat, wakeOwnerOf, workerChatsOf } from "./chat-host";
import { moveHold } from "./chat-homes/move-root";
import { getSessionSummary } from "./sessions-index";
import { LEAD_MS, onChatEndedUntold, onWakesWritten, TICK_MS, wakeDir, wakeDirFor, WakeHomes, WakeKeeper, wakesOn, type WakeWorker } from "./wake-keeper";

/** The wakes folders of every chat and worker with a process now (WakeHomes busy): exactly the SOVA_WAKE_DIR each was
    spawned with (chat-host.ts: wakeDirFor of its chat id). Kept per id while it runs: a home is found once. */
const busyDirOf = new Map<string, string>();
export function busyWakeDirs(ids: readonly string[] = processChats()): Set<string> {
  const running = new Set(ids);
  for (const id of busyDirOf.keys()) if (!running.has(id)) busyDirOf.delete(id);
  const out = new Set<string>();
  for (const id of running) {
    let dir = busyDirOf.get(id);
    if (dir === undefined) busyDirOf.set(id, (dir = wakeDirFor(id)));
    out.add(dir);
  }
  return out;
}

const RESUME_WAIT_MS = 20_000;
const num = (v: string | undefined, fallback: number) => (Number(v) > 0 ? Number(v) : fallback);

/**
 * The route back of a worker with no process (§chat.wake-nudges/kinds), its parent already started:
 * one its record still holds is reopened, and the parent, which took it back at its start, watches
 * it; one whose record ended (a crash) is resumed by the parent, once the parent has listed it.
 * Either way the worker's own process then fires its nudge.
 */
async function resumeWorker(sessionId: string, w: WakeWorker): Promise<void> {
  if (!w.ended) return reopenWorkerChat(sessionId);
  const parent = await acquireChatHandle(w.parentPath);
  const deadline = Date.now() + RESUME_WAIT_MS;
  while (!(await parent.workerInfo(w.workerId)) && Date.now() < deadline) await new Promise((r) => setTimeout(r, 200));
  const out = await parent.resumeWorker(w.workerId);
  if (!out.ok) throw new Error(out.error);
}

/** Start the real keeper. `SOVA_WAKE_TICK_MS`, `SOVA_WAKE_LEAD_MS`, `SOVA_WAKE_CONFIRM_MS` and `SOVA_WAKE_GAPS_MS` (comma-separated) shorten it for a test server. */
export function startWakeKeeper(env: NodeJS.ProcessEnv = process.env): WakeKeeper | null {
  if (!wakesOn()) return null;
  const dir = wakeDir();
  // Only the homes known to hold wakes are swept each tick (WakeHomes); a chat's start, settled run, close or death
  // tells of its home, and so does every wake record it writes or removes (its host's "wakes" event, wake-store.ts).
  // A home's folder found empty while none of its chats runs is skipped until one tells of it or runs again.
  const homes = new WakeHomes({ stateDir: wakeDir, homes: () => listHomeIds().map(chatHome), homeOf: homeOfSessionFile, busy: busyWakeDirs });
  onChatEvent((e) => {
    if (e.type === "started" || e.type === "settled" || e.type === "closed" || e.type === "wakes") homes.note(e.chatId);
  });
  // A process that died wrote no close: its home is looked at then, not at the next full pass.
  onChatEndedUntold((p) => homes.note(p));
  onWakesWritten((d) => homes.follow(d));
  const keeper = new WakeKeeper({
    dir,
    dirs: () => homes.dirs(),
    swept: (d, n) => homes.swept(d, n),
    triesFile: join(dir, "keeper", "tries.json"),
    now: Date.now,
    summary: async (path) => {
      const s = await getSessionSummary(path).catch(() => null);
      return s ? { archived: !!s.archived, live: !!s.live } : null;
    },
    // While a Chats folder move holds every chat, a chat isn't brought back (no try spent): it is, at the next tick after.
    running: (path) => !!moveHold() || !!chatHandle(path),
    worker: (id) => {
      const w = wakeOwnerOf(id);
      return w && moveHold() ? { ...w, running: true } : w;
    },
    open: async (path) => {
      await acquireChatHandle(path);
    },
    resumeWorker,
    log: (line) => console.log(`[wake-keeper] ${line}`),
    tickMs: num(env.SOVA_WAKE_TICK_MS, TICK_MS),
    leadMs: num(env.SOVA_WAKE_LEAD_MS, LEAD_MS),
    ...(num(env.SOVA_WAKE_CONFIRM_MS, 0) ? { confirmMs: num(env.SOVA_WAKE_CONFIRM_MS, 0) } : {}),
    ...(env.SOVA_WAKE_GAPS_MS ? { gapsMs: env.SOVA_WAKE_GAPS_MS.split(",").map(Number) } : {}),
  });
  // Chats a previous server left running are its to take back first; a catch-up then goes at once.
  void chatsReady().then(() => keeper.tick(), () => {});
  keeper.start();
  return keeper;
}

/** Chat `sessionId` was archived or deleted: everything it and its workers scheduled is cancelled for good. */
export function cancelChatWakes(sessionId: string, now = Date.now(), dir?: string, workers: (id: string) => string[] = workerChatsOf): void {
  try {
    for (const id of [sessionId, ...workers(sessionId)]) {
      // A chat with a home keeps its wakes there; its cancel goes beside them, where its process reads it. Its records
      // are dropped from the state root's folder too: the keeper sweeps both.
      const at = dir ?? wakeDirFor(id);
      cancelWakesBefore(at, id, now);
      dropWakeRecords(at, id);
      if (!dir && at !== wakeDir()) dropWakeRecords(wakeDir(), id);
    }
  } catch (err) {
    console.warn(`[wake-keeper] cancel of ${sessionId} failed: ${err instanceof Error ? err.message : String(err)}`);
  }
}
