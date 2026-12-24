// This server's one ReadyAsks (server/ready-ask.ts) on its real sources: the installed list, the kept marks, the running
// chats. The branch readings are server/merge-readiness.ts's, reached only when something is to be read.
import { SOVA_ASKS } from "../shared/extension-asks";
import { chatHandleById } from "./chat-handle";
import { listedExtensions } from "./extensions";
import { LANDING_LINES_LEAD, setReadyNoteSource } from "./merge-queue/card-note";
import { markedTrees, type ReadyAsker, ReadyAsks } from "./ready-ask";
import { fileLandingStore } from "./ready-to-land";
import { READY_NOTE } from "./transcript-cards-note";

const store = fileLandingStore();

/** The extensions whose description asks for `ready`, in list order: on, turned off, or not running for another reason. */
export function readyAskers(): ReadyAsker[] {
  return (listedExtensions() ?? []).flatMap((l): ReadyAsker[] => {
    if (!l.valid?.moments?.includes("ready")) return [];
    const { id, title, api } = l.valid.entry;
    return [{ id, title, ...(api ? { api } : {}), state: l.active ? "on" : l.state === "off" ? "off" : "down", start: starts.get(id) ?? 0 }];
  });
}

/** Each asked extension's starts as this server saw them: its program's, and its being turned on. */
const starts = new Map<string, number>();
const countStart = (id: string): void => void starts.set(id, (starts.get(id) ?? 0) + 1);
/** Sova started its program: what it was never asked, or never answered, is asked now. */
export function readyProgramStarted(id: string): void {
  countStart(id);
  readyAskersChanged();
}

const START_MS = 15_000;
const START_POLL_MS = 250;
/** Waits for a program just started: until it answers anything over HTTP, at most START_MS. */
export async function programUp(a: Pick<ReadyAsker, "api">, ms = START_MS): Promise<void> {
  for (const end = Date.now() + ms; a.api && Date.now() < end; ) {
    const up = await fetch(`${a.api}/api/health`, { headers: { ...SOVA_ASKS }, redirect: "manual", signal: AbortSignal.timeout(1500) }).then((r) => (void r.body?.cancel().catch(() => {}), true), () => false);
    if (up) return;
    await new Promise((r) => setTimeout(r, START_POLL_MS));
  }
}

const reread = (session?: string): void => {
  void import("./merge-readiness").then((m) => m.rereadMarked(session)).catch((err: Error) => console.warn(`[ready-ask] ${err.message}`));
};

let live: ReadyAsks | null = null;
export function readyAsks(): ReadyAsks {
  return (live ??= new ReadyAsks({
    askers: readyAskers,
    store,
    marks: (project) => markedTrees(store, project),
    branch: async (t) => (await import("./merge-readiness")).markedBranch(t),
    up: programUp,
    intoRun,
    changed: reread,
    fetch: (...a) => fetch(...a),
    now: Date.now,
  }));
}

let known: string | null = null;
let on: ReadonlySet<string> = new Set();
/** Something installed changed: the rows that name one of these are read again, only when what they say of it did, or
    its program was started. */
export function readyAskersChanged(): void {
  let now = "[]";
  try {
    const active = new Set(readyAskers().filter((a) => a.state === "on").map((a) => a.id));
    for (const id of active) if (!on.has(id)) countStart(id);
    on = active;
    now = JSON.stringify(readyAskers().map((a) => [a.id, a.title, a.state, a.start]));
  } catch (err) {
    console.warn(`[ready-ask] ${err instanceof Error ? err.message : String(err)}`);
    return;
  }
  const before = known ?? "[]";
  known = now;
  if (now !== before) reread();
}

/** Removed: nothing it said is kept. */
export const forgetReadyAnswers = (id: string): void => store.forgetExtension(id);

/** Into the chat's running turn, at its next step; false when none runs, it ended first, or it is only starting: the note
    that turn starts with may be telling it already. The chat itself knows that last; `starting` is what one on older
    code can say of it. */
async function intoRun(session: string, id: string, text: string): Promise<boolean> {
  const h = chatHandleById(session);
  return !!h?.mirror.running && !h.mirror.starting && (await h.noteIntoRun(`${READY_NOTE}${id}`, `${LANDING_LINES_LEAD}\n${text}`, true));
}
setReadyNoteSource(async (session, since, holds) => (await readyAsks().notes(session, since ? Date.parse(since) || 0 : 0, holds)).join("\n") || null);
