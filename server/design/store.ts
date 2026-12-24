// A chat's designs on disk: <agent root>/design/<session id>/ holds state.json
// (runs, Setup, each design's record, the label counter) and <label>/v<n>.html per finished page.
// Everything the Design card and Gallery tab read comes from here, so a reload or a restart shows
// what was there. Writes are whole-file and atomic; the state of each chat is read once and kept.
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { designLabel, isDesignLabel, type DesignChatView, type DesignCoordinatorView, type DesignRecord, type DesignRun, type DesignRunPhase, type DesignWaiting, DESIGN_ASK_ABOVE, DESIGN_BATCH_DEFAULT } from "../../shared/design";
import { agentRoot } from "../state-root";
import type { DesignPicture } from "./pictures";

interface DiskState {
  v: 1;
  /** Labels made so far in this chat: never goes down, so a label is never given twice (t14). */
  labels: number;
  runs: DesignRun[];
  designs: DesignRecord[];
  coordinator: DesignCoordinatorView | null;
  /** The draft of an unfinished version, per label, until its hand-in: whole or partly written, checked or not, a page
      a hand-in refused included. A new request from anyone but the server drops it. */
  pending?: Record<string, { html: string; at: string }>;
  /** The parent chat's file and folder, so a restart can pick its designs back up. */
  parentPath?: string;
  cwd?: string;
  /** The runner's own notes per label; never shown to the page. */
  internal?: Record<string, DesignInternal>;
  /** Messages not taken yet, oldest first: per design by its label, and the Creative Director's (server/design/waiting.ts). */
  waiting?: Record<string, HeldMessage[]>;
  /** What the main chat passed on and a person removed before it was delivered, until its next lookbook call has said so. */
  removedPassOns?: { key: string; text: string }[];
  /** The keys that left each line lately, with the digest of the exact text a listed one's session was given, and the
      upload paths of the images a person attached: a session whose model reads no pictures keeps none itself. */
  sent?: Record<string, { key: string; at: string; body?: string; images?: string[] }[]>;
}

/** A waiting message with what the server needs to hand it over. */
export interface HeldMessage extends DesignWaiting {
  /** The key its session is sent it under. */
  sendKey: string;
  /** Sova's own message: it keeps its place in the line and the page isn't shown it. */
  hidden?: true;
  /** What to hand over, in its line's own words (batch.ts, coordinator.ts). */
  job: unknown;
  /** While handed over: the text its session was given, and its file's size just before. */
  given?: { body: string; from: number };
  /** Handing it over starts a session. */
  fresh?: true;
}

/** A waiting message as the page reads it. */
export const waitingShown = (m: HeldMessage): DesignWaiting => ({
  key: m.key, text: m.text, where: m.where, by: m.by, at: m.at, state: m.state,
  ...(m.handed ? { handed: true as const } : {}),
  ...(m.error ? { error: m.error } : {}),
  ...(m.images?.length ? { images: m.images } : {}),
  ...(m.refine ? { refine: m.refine } : {}),
});

export interface DesignInternal {
  attempt: number;
  brief: string;
  /** What asked for the page being written. */
  by: "first" | "refine" | "chat" | "coordinator";
  /** The coordinator's words for a design made from others. */
  instructions?: string;
  parentPath?: string;
  /** design_look calls since the last message to the session. */
  looks?: number;
  /** The last settle already acted on. */
  settleKey?: string;
  /** The times the server has sent this design's page back; a person's Retry starts them again. */
  fixes?: number;
  /** Tokens in its session's context after its newest reply: the input of the reply that comes next. */
  context?: number;
  /** The key of a request that drops the draft left from before it, once its session takes it up. */
  dropDraftOn?: string;
  /** A design_stream call came in this turn (kept or turned away), until the turn ends. */
  streamed?: true;
  /** Why a design tool refused a page this turn, until the turn ends. */
  refused?: string;
  /** Stills kept of this design so far: the next one's number is one more. */
  stills?: number;
  /** The history item (server/design/history.ts) the page being written answers: its version is filled in when it lands. */
  historyId?: string;
  /** The keys of the last messages recorded in the history, so a send retried under its key is recorded once. */
  sentKeys?: string[];
  /** A design the Creative Director added with no parents: its first message is the launched brief, then its instructions. */
  fromBrief?: true;
  /** A design added after Start: its own picture set, in order, in place of its run's. */
  pictures?: DesignPicture[];
  /** The images given to it by name: those named when it was made (design_new's images) and sent to it since
      (design_send's). A fresh session of it, and a design made from it, gets them again. */
  added?: string[];
}

export const designRoot = (): string => join(agentRoot(), "design");
const dirOf = (sessionId: string): string => join(designRoot(), encodeURIComponent(sessionId));
/** A chat's design folder: removed whole when the chat is deleted, so anything kept for the chat's life goes here. */
export const designDirOf = dirOf;

const empty = (): DiskState => ({ v: 1, labels: 0, runs: [], designs: [], coordinator: null });

const states = new Map<string, DiskState>();
/** Chats deleted for good while this server ran: a late write never brings their folder back. */
const deleted = new Set<string>();

/** This chat was deleted for good while this server ran: nothing writes to its folder again. */
export const designChatDeleted = (sessionId: string): boolean => deleted.has(sessionId);

const changeListeners = new Set<(sessionId: string) => void>();
/** Hear that a chat's designs changed (coalesced by the listener). */
export function onDesignChanged(fn: (sessionId: string) => void): () => void {
  changeListeners.add(fn);
  return () => changeListeners.delete(fn);
}

/** Tell the page's watchers this chat's designs changed, for a change kept outside state.json (its images). */
export function announceDesignChange(sessionId: string): void {
  for (const fn of changeListeners) {
    try {
      fn(sessionId);
    } catch (err) {
      console.error("[design] a change listener failed", err);
    }
  }
}

/** An older Sova kept one mark for the last message sent, without its words: there is nothing to list. */
function withoutOldDelivery(s: DiskState): DiskState {
  for (const x of [...s.designs, s.coordinator]) if (x) delete (x as { delivery?: unknown }).delivery;
  return s;
}

function read(sessionId: string): DiskState {
  const have = states.get(sessionId);
  if (have) return have;
  let s = empty();
  try {
    const parsed = JSON.parse(readFileSync(join(dirOf(sessionId), "state.json"), "utf8")) as DiskState;
    if (parsed?.v === 1 && Array.isArray(parsed.runs) && Array.isArray(parsed.designs)) s = withoutOldDelivery({ ...empty(), ...parsed });
  } catch {
    // Nothing yet, or a broken file: an empty set of designs reads correctly, and the next write replaces it.
  }
  states.set(sessionId, s);
  return s;
}

function write(sessionId: string): void {
  if (deleted.has(sessionId)) return;
  const dir = dirOf(sessionId);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const f = join(dir, "state.json");
  writeFileSync(`${f}.tmp`, JSON.stringify(read(sessionId)), { mode: 0o600 });
  renameSync(`${f}.tmp`, f);
  announceDesignChange(sessionId);
}

/** Change the chat's state and save it; every change goes through here. */
export function changeDesigns<T>(sessionId: string, fn: (s: DiskState) => T): T {
  const s = read(sessionId);
  const out = fn(s);
  write(sessionId);
  return out;
}

/** The chat's state, for reading only. */
export const readDesigns = (sessionId: string): Readonly<DiskState> => read(sessionId);

export const hasDesigns = (sessionId: string): boolean => read(sessionId).runs.length > 0 || read(sessionId).designs.length > 0;

/** Every chat with designs on disk (the boot's reattach walks these). */
export function designSessions(): string[] {
  try {
    return readdirSync(designRoot()).map((n) => decodeURIComponent(n));
  } catch {
    return [];
  }
}

export function viewOf(sessionId: string): DesignChatView {
  const s = read(sessionId);
  const withWaiting = <T extends object>(x: T, id: string): T => {
    const list = s.waiting?.[id]?.filter((m) => !m.hidden);
    return list?.length ? { ...x, waiting: list.map(waitingShown) } : x;
  };
  return {
    v: 1,
    sessionId,
    runs: s.runs,
    designs: s.designs.map((d) => withWaiting(d, d.label)),
    coordinator: s.coordinator && withWaiting(s.coordinator, "coordinator"),
    caps: { batchDefault: DESIGN_BATCH_DEFAULT, askAbove: DESIGN_ASK_ABOVE },
  };
}

export const designOf = (sessionId: string, label: string): DesignRecord | undefined => read(sessionId).designs.find((d) => d.label === label);
export const runOf = (sessionId: string, runId: string): DesignRun | undefined => read(sessionId).runs.find((r) => r.id === runId);

/** Change one design's record. Throws for a label the chat doesn't have. */
export function changeDesign(sessionId: string, label: string, fn: (d: DesignRecord) => void): DesignRecord {
  return changeDesigns(sessionId, (s) => {
    const d = s.designs.find((x) => x.label === label);
    if (!d) throw new Error(`No design ${label} in this chat.`);
    fn(d);
    d.updatedAt = new Date().toISOString();
    return d;
  });
}

export function setRunPhase(sessionId: string, runId: string, phase: DesignRunPhase): void {
  changeDesigns(sessionId, (s) => {
    const r = s.runs.find((x) => x.id === runId);
    if (r) {
      r.phase = phase;
      r.updatedAt = new Date().toISOString();
    }
  });
}

/** Whatever the coordinator's own code gives: this store only keeps it (a2). */
export function setCoordinator(sessionId: string, view: DesignCoordinatorView | null): void {
  changeDesigns(sessionId, (s) => {
    s.coordinator = view;
  });
}

/** The next unused label of a chat: A … Z, then AA … (t14). */
export function nextLabel(s: DiskState): string {
  return designLabel(s.labels++);
}

const pagePath = (sessionId: string, label: string, n: number): string => join(dirOf(sessionId), label, `v${n}.html`);
/** Where a finished version's page is saved, absolute: what a read hands a chat instead of the page itself. */
export const pageFile = pagePath;

/** A finished page's text; null when there is no such version. */
export function readPage(sessionId: string, label: string, version?: number): string | null {
  if (!isDesignLabel(label)) return null;
  const n = version ?? designOf(sessionId, label)?.versions.at(-1)?.n;
  if (!n) return null;
  try {
    return readFileSync(pagePath(sessionId, label, n), "utf8");
  } catch {
    return null;
  }
}

export function writePage(sessionId: string, label: string, n: number, html: string): void {
  if (deleted.has(sessionId)) return;
  const f = pagePath(sessionId, label, n);
  mkdirSync(join(dirOf(sessionId), label), { recursive: true, mode: 0o700 });
  writeFileSync(`${f}.tmp`, html, { mode: 0o600 });
  renameSync(`${f}.tmp`, f);
}

const stillPath = (sessionId: string, label: string, n: number): string => join(dirOf(sessionId), label, `still${n}.html`);

/** What a stopped design had written, kept as a still: never a version. */
export function writeStill(sessionId: string, label: string, n: number, html: string): void {
  if (deleted.has(sessionId) || !isDesignLabel(label)) return;
  const f = stillPath(sessionId, label, n);
  mkdirSync(join(dirOf(sessionId), label), { recursive: true, mode: 0o700 });
  writeFileSync(`${f}.tmp`, html, { mode: 0o600 });
  renameSync(`${f}.tmp`, f);
}

/** A still's text; null when there is no such still. */
export function readStill(sessionId: string, label: string, n: number): string | null {
  if (!isDesignLabel(label) || !Number.isInteger(n) || n < 1) return null;
  try {
    return readFileSync(stillPath(sessionId, label, n), "utf8");
  } catch {
    return null;
  }
}

/** The unfinished page of a label, written by design_stream and not yet handed in. */
export const pendingPage = (sessionId: string, label: string): string | null => read(sessionId).pending?.[label]?.html ?? null;

export function setPendingPage(sessionId: string, label: string, html: string | null): void {
  changeDesigns(sessionId, (s) => {
    if (html === null) {
      if (s.pending) delete s.pending[label];
    } else (s.pending ??= {})[label] = { html, at: new Date().toISOString() };
  });
}

/** One deleted transcript's designs, whole. Only ever after the real deletion: an archive keeps them. */
export function removeDesignFiles(sessionId: string): void {
  deleted.add(sessionId);
  states.delete(sessionId);
  rmSync(dirOf(sessionId), { recursive: true, force: true });
}

/** Tests: drop the kept copies, so the next read comes from disk (a restart). */
export function forgetDesignCache(): void {
  states.clear();
  deleted.clear();
}

export const designFolderExists = (sessionId: string): boolean => existsSync(dirOf(sessionId));
