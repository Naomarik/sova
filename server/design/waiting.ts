// The messages waiting for a chat's Creative Director and for each of its designs: one line per target, kept in the
// chat's state.json with each message's words, so it outlives a reload and a server restart. Sova holds a message until
// its target can take it and hands over one at a time, in the order sent: a follow-up already in a session's own queue
// can't be taken back out of it (server/queue.ts), and two hand-overs to an ended session would each start it again.
// This module knows no session: its two callers (batch.ts, coordinator.ts) say when a target is busy and how a message
// is handed over.
import { createHash } from "node:crypto";
import type { DesignWaiting } from "../../shared/design";
import { sessionHolds } from "../session-holds";
import { changeDesigns, readDesigns, waitingShown, type HeldMessage } from "./store";

/** The Creative Director's line; a design's is its label. */
export const COORDINATOR_LANE = "coordinator";

/** What became of a hand-over: `taken`, the session has it as its first message; `starting`, its turn begins with it;
    `queued`, it waits in the session's own queue. For the last two the session's feed says when it is taken. */
export type HandedOver = "taken" | "starting" | "queued";

/** A target: a design, or the Creative Director. */
export interface Lane {
  sid: string;
  id: string;
  /** It is at work, starting, or has just been handed something: nothing more goes to it now. */
  busy(): boolean;
  /** Its session runs a turn, or is being started: what it does is known, unlike a hand-over it hasn't mentioned. */
  working(): boolean;
  /** Forget a hand-over its session never mentioned: it is at rest. */
  atRest(): void;
  /** Hand `m` over; throws with words for a person when it can't be. `again`: a server that stopped had begun to, so
      whatever it started is taken up, never repeated. */
  hand(m: HeldMessage, again: boolean): Promise<HandedOver>;
  /** Its session file, when it has one. */
  file(): string | null;
  /** A message of its line won't be delivered. `told`: whoever sent it hears so from its own call. True: its sender knows
      or will be told, so the page has nothing to give back and it leaves the list. */
  undelivered?(m: HeldMessage, why: string, told: boolean): boolean | void;
}

const NOT_TAKEN = "The session didn't take this message.";
/** Keys remembered per line after they left it: a send repeated under one delivers nothing. */
const SENT_MAX = 60;
/** How long an idle target may leave a message it was handed unmentioned before its session file is asked. */
let recheckMs = 10_000;
export const setWaitingRecheckMsForTest = (ms: number): void => void (recheckMs = ms);

const keyOf = (l: Pick<Lane, "sid" | "id">, more = ""): string => `${l.sid}\0${l.id}\0${more}`;
/** Lines with a hand-over under way. */
const handing = new Set<string>();
/** Messages this server handed over: one marked so by a server before it is taken up again. */
const mine = new Set<string>();
/** Senders waiting to hear what became of their message. */
const listeners = new Map<string, { ok(r: { queued: boolean }): void; no(err: Error): void }>();
const rechecks = new Map<string, NodeJS.Timeout>();
/** Lines whose session's process went, or whose feed lost frames, since a message was handed over: its feed may never
    say what became of it, and a queue the process held went with it. */
const unsure = new Set<string>();

const line = (l: Pick<Lane, "sid" | "id">): readonly HeldMessage[] => readDesigns(l.sid).waiting?.[l.id] ?? [];
const live = (m: HeldMessage): boolean => m.state !== "undelivered";
/** Something still waits for this target, Sova's own notes included. */
export const hasWaiting = (l: Pick<Lane, "sid" | "id">): boolean => line(l).some(live);
/** `key`'s message still waits, or is being handed over. */
export const stillWaiting = (l: Pick<Lane, "sid" | "id">, key: string): boolean => line(l).some((m) => m.key === key && live(m));

/** A page's send under this key is listed, or was. */
export const knownSend = (l: Pick<Lane, "sid" | "id">, key: string): boolean => line(l).some((m) => m.key === key) || !!readDesigns(l.sid).sent?.[l.id]?.some((x) => x.key === key);

function change(l: Pick<Lane, "sid" | "id">, key: string, fn: (m: HeldMessage) => void): void {
  if (!line(l).some((m) => m.key === key)) return;
  changeDesigns(l.sid, (s) => {
    const m = s.waiting![l.id]!.find((x) => x.key === key)!;
    fn(m);
  });
}

/** Out of the line, its key remembered. */
function leave(l: Pick<Lane, "sid" | "id">, gone: (m: HeldMessage) => boolean): HeldMessage[] {
  const out = line(l).filter(gone);
  if (!out.length) return [];
  changeDesigns(l.sid, (s) => {
    const rest = s.waiting![l.id]!.filter((m) => !gone(m));
    if (rest.length) s.waiting![l.id] = rest;
    else delete s.waiting![l.id];
    const sent = ((s.sent ??= {})[l.id] ??= []);
    for (const m of out) if (!sent.some((x) => x.key === m.key)) sent.push({ key: m.key, at: new Date().toISOString() });
    if (sent.length > SENT_MAX) sent.splice(0, sent.length - SENT_MAX);
  });
  for (const m of out) mine.delete(keyOf(l, m.key));
  return out;
}

const digest = (text: string): string => createHash("sha256").update(text).digest("base64url").slice(0, 22);

/** Said before the session can have it: the exact text it is given, so its row in the transcript carries the sender's
    key, and what tells a later server whether it arrived. `fresh`: it starts a session. */
export function noteHandOver(l: Pick<Lane, "sid" | "id">, key: string, a: { body: string; from: number } | { body: string; fresh: true }): void {
  changeDesigns(l.sid, (s) => {
    const m = s.waiting?.[l.id]?.find((x) => x.key === key);
    if (m) {
      if ("fresh" in a) m.fresh = true;
      // One taken up after a restart keeps the place its session was at when it was first handed over.
      else m.given ??= { body: a.body, from: a.from };
    }
    if (m?.hidden) return;
    const sent = ((s.sent ??= {})[l.id] ??= []);
    const had = sent.find((x) => x.key === key);
    const kept = { body: digest(a.body), ...(m?.by === "user" && m.images?.length ? { images: m.images } : {}) };
    if (had) Object.assign(had, kept);
    else sent.push({ key, at: new Date().toISOString(), ...kept });
    if (sent.length > SENT_MAX) sent.splice(0, sent.length - SENT_MAX);
  });
}

/** The listed message a transcript row is, by its exact text: its key, and the images a person attached to it. `used`:
    keys earlier rows already answered to. */
export function sentOfRow(sid: string, id: string, text: string, used: ReadonlySet<string>): { key: string; images?: string[] } | undefined {
  const sent = readDesigns(sid).sent?.[id];
  if (!sent?.some((x) => x.body)) return undefined;
  const d = digest(text);
  return sent.find((x) => x.body === d && !used.has(x.key));
}

/** Join the line. `entry`: how it stands now, for the page; none when this key left the line before. `done`: whether it
    was handed over (or waits, `queued`), and why not when it couldn't be. */
export function enqueue(l: Lane, m: Omit<HeldMessage, "at" | "state">): { entry?: DesignWaiting; done: Promise<{ queued: boolean }> } {
  let key = m.key;
  const listed = line(l).find((x) => x.key === key);
  if (m.hidden) {
    // Sova's own messages repeat a key for a new occasion (a reminder): each is a message of its own.
    for (let n = 2; knownSend(l, key); n++) key = `${m.key}~${n}`;
  } else if (knownSend(l, key)) {
    return { ...(listed ? { entry: waitingShown(listed) } : {}), done: Promise.resolve({ queued: !!listed }) };
  }
  const held: HeldMessage = { ...m, key, sendKey: key === m.key ? m.sendKey : `${m.sendKey}${key.slice(m.key.length)}`, at: new Date().toISOString(), state: "queued" };
  changeDesigns(l.sid, (s) => void ((s.waiting ??= {})[l.id] ??= []).push(held));
  const done = new Promise<{ queued: boolean }>((ok, no) => listeners.set(keyOf(l, key), { ok, no }));
  // A sender that doesn't wait for it reads the list instead.
  done.catch(() => {});
  laneIdle(l);
  // Behind something: it waits, and its sender hears so now.
  const now = line(l).find((x) => x.key === key);
  if (now && !now.handed) told(l, key, { queued: true });
  return { ...(now ? { entry: waitingShown(now) } : {}), done };
}

/** Tell the sender of `key`; true when it was still listening. */
function told(l: Lane, key: string, r: { queued: boolean } | Error): boolean {
  const k = keyOf(l, key);
  const w = listeners.get(k);
  listeners.delete(k);
  if (r instanceof Error) w?.no(r);
  else w?.ok(r);
  return !!w;
}

/** Hand the next message over, when its target can take one. Safe to call at any time. */
export function pumpLane(l: Lane): void {
  if (handing.has(keyOf(l))) return;
  const m = line(l).find(live);
  if (!m) return;
  const again = !!m.handed && !mine.has(keyOf(l, m.key));
  if (m.handed && !again) return;
  if (!again && l.busy()) return;
  void handOver(l, m, again);
}

async function handOver(l: Lane, m: HeldMessage, again: boolean): Promise<void> {
  const lane = keyOf(l);
  const key = m.key;
  handing.add(lane);
  mine.add(keyOf(l, key));
  try {
    change(l, key, (x) => {
      x.handed = true;
      if (!again) x.state = "sending";
    });
    // Taken while no server was listening: its session says so.
    const file = l.file();
    const how = again && m.given && file && sessionHolds(file, { text: m.given.body, from: m.given.from }) ? "taken" : await l.hand(m, again);
    // The session may have taken it already, or a Stop turned it undelivered: only one still here changes.
    if (stillWaiting(l, key)) {
      if (how === "taken") took(l, key);
      else if (how === "queued") change(l, key, (x) => void (x.state = "queued"));
    }
    told(l, key, { queued: how === "queued" });
  } catch (err) {
    const why = err instanceof Error ? err : new Error(String(err));
    if (stillWaiting(l, key)) giveBack(l, key, why.message);
    told(l, key, why);
  } finally {
    handing.delete(lane);
  }
  laneIdle(l);
}

/** `key` reached the model. */
function took(l: Pick<Lane, "sid" | "id">, key: string): void {
  unsure.delete(keyOf(l));
  leave(l, (m) => m.key === key);
}

/** One message is undelivered from here on, its words kept; Sova's own just goes. */
function giveBack(l: Lane, key: string, why: string): void {
  const m = line(l).find((x) => x.key === key && live(x));
  if (!m) return;
  mine.delete(keyOf(l, key));
  if (m.handed) unsure.delete(keyOf(l));
  const heard = told(l, key, new Error(why));
  const known = l.undelivered?.(m, why, heard);
  if (m.hidden || known) leave(l, (x) => x.key === key);
  else
    change(l, key, (x) => {
      x.state = "undelivered";
      x.error = why;
      delete x.handed;
      delete x.given;
      delete x.fresh;
    });
}

/** The session's feed: a message it was given began its turn. */
export function sendTaken(l: Lane, sendKey: string): void {
  const m = line(l).find((x) => x.sendKey === sendKey && live(x));
  if (m) took(l, m.key);
}

/** The session's feed: a message it was given never ran. */
export function sendDropped(l: Lane, sendKey: string): void {
  const m = line(l).find((x) => x.sendKey === sendKey && live(x));
  if (!m) return;
  giveBack(l, m.key, NOT_TAKEN);
  pumpLane(l);
}

/** Its target was stopped, started again, replaced or ended: nothing in its line is delivered, and every word is kept. */
export function giveBackAll(l: Lane, why: string): void {
  for (const m of [...line(l)]) if (live(m)) giveBack(l, m.key, why);
}

/** Its target goes on, but nothing more should be spent on it now: what still waits here goes back. One its session has
    already stays, since the model may yet take it. */
export function giveBackHeld(l: Lane, why: string): void {
  for (const m of [...line(l)]) if (live(m) && !m.handed) giveBack(l, m.key, why);
}

/** Its session's process went, or its feed lost frames: what became of a message handed over is read from its file. */
export function laneUnsure(l: Lane): void {
  if (line(l).some((m) => live(m) && m.handed)) unsure.add(keyOf(l));
}

/** Take one message out: it will never be delivered. Only a message nobody is handing over goes. */
export function takeBack(l: Pick<Lane, "sid" | "id">, key: string): { removed: DesignWaiting } | "handed" | "unknown" {
  const m = line(l).find((x) => x.key === key && !x.hidden);
  if (!m) return "unknown";
  if (m.handed) return "handed";
  const removed = waitingShown(m);
  leave(l, (x) => x.key === key);
  return { removed };
}

/**
 * The target is at rest: the next message goes. One it was handed and hasn't mentioned since is looked for in its session
 * file every so often, and leaves the line as taken when it is there. It is given back only when nothing could still hand
 * it to the model: its session's process went, and its file doesn't hold it. Silence alone says nothing.
 */
export function laneIdle(l: Lane): void {
  pumpLane(l);
  const k = keyOf(l);
  if (!hasWaiting(l) || l.working() || handing.has(k) || rechecks.has(k)) return;
  const head = line(l).find(live)!.key;
  const t = setTimeout(() => {
    rechecks.delete(k);
    if (handing.has(k) || l.working()) return;
    // At rest all this while: whatever it was given before is over.
    l.atRest();
    const now = line(l).find(live);
    if (!now) return;
    if (now.key === head && now.handed) {
      const file = l.file();
      if (now.given && file && sessionHolds(file, { text: now.given.body, from: now.given.from })) took(l, now.key);
      else if (unsure.has(k)) giveBack(l, now.key, NOT_TAKEN);
    }
    laneIdle(l);
  }, recheckMs);
  t.unref?.();
  rechecks.set(k, t);
}

/** Tests: a server that stopped and came back holds none of this. */
export function forgetLanes(): void {
  for (const t of rechecks.values()) clearTimeout(t);
  rechecks.clear();
  handing.clear();
  mine.clear();
  unsure.clear();
  listeners.clear();
}
