/**
 * An extension's check chats (§app.extensions/check-chats): one start, one watch each until it is over, one record.
 *
 * A check chat is over when nothing of it runs (its turn, its queue, its helpers) and its last reply came after its last
 * helper's: a chat that ended its turn waiting for a helper is still running, and is woken by it. Then, or at its time
 * limit, or when its extension stops it or goes, how it ended is recorded first and the chat archived after, so an
 * extension that asks never reads a finished answer from a chat that was cut off. One whose helper's result nothing
 * brings back to it is failed: what it said before that is no answer.
 *
 * The record (`<state root>/check-chats.json`) is written before its instructions are sent, so a restart takes a running
 * one up again with the time it has left and never sends twice; one that never got its instructions reads failed.
 *
 * Harness-neutral: chats are reached through injected deps (`liveCheckDeps`).
 */
import { join } from "node:path";
import { CHECK_CHATS_MAX, type CheckChatEnd, type CheckChatInfo, type CheckChatState, type CheckStart, type CheckStartRefusal } from "../shared/check-chats";
import { CHECK_CHAT_PROFILE } from "../shared/quiet-chats";
import { decodeMemberContext, MEMBER_ENV, type MemberContext } from "../pi-config/extensions/subagents/mailbox.ts";
import { DEFAULT_LIMITS, type SnapshotProfile } from "../shared/profiles";
import { checkConfined, removals } from "./check-chat-loadout";
import type { ExtensionSender } from "./extension-sender";
import { sealAndSend, sendFirst, type Sealed } from "./sealed-start";
import { readStore, writeJsonStore, type StoreParse } from "./state-file";
import { stateRoot } from "./state-root";

/** A running or ended check chat as kept. `sent`: its instructions went in. */
export interface CheckRecord extends CheckChatInfo {
  extension: string;
  sent: boolean;
  /** Its chat is archived (or gone); until then the archive is tried again. */
  archived?: true;
  /** Its extension was told it is over (`check.ended`), by whichever server. */
  told?: true;
}

/** How many ended ones of each extension the file keeps, newest last; an older one's chat stays, readable by its link. */
export const ENDED_KEPT = 200;
const POLL_MS = 1_000;
/** How long an idle chat is given to take in a helper that ended after its last reply, from when this server first saw it
    so: a server that comes back gives it the whole time again. */
export const HELPER_GRACE_MS = 30_000;
/** Idle this long (two polls) before it counts as over: a retry or a hand-over may sit between two turns. */
const SETTLE_MS = 2_000;
/** The same for one that has said nothing yet: its first turn may still be on its way to starting. */
const NO_REPLY_MS = 10_000;
/** Between tries at archiving one that wouldn't. */
const ARCHIVE_AGAIN_MS = 30_000;

/** The reading one watch step decides on. */
export interface CheckReading {
  /** Its turn, a compaction, a queued message or a helper is under way. */
  busy: boolean;
  /** Whether the server can say so at all (after a restart, before the running chats are taken back, it can't). */
  known: boolean;
  /** Its last finished reply; `at`: when it began. */
  reply: { at: number; stopReason: string; error?: string; text: boolean } | null;
  /** When the last helper that reports to it ended its work (lastToldEnd); Infinity: one's end is still on its way to it,
      through its team's coordinator. */
  helperEndedAt?: number;
}

/** Makes the chat's file with its profile already in it, so no list ever shows it as an ordinary chat: the request's own,
    since the file's record names who started it. */
export type CheckCreate = (folder: string, snapshot: SnapshotProfile, title: string) => Promise<{ ok: true; id: string; path: string } | { ok: false; error: string }>;

export interface CheckDeps {
  now(): number;
  folderError(folder: string): Promise<string | null>;
  /** Open it on its model, effort and modes; throws why it can't, a ModelRefused when it is the model or its effort. */
  prepare(path: string, o: { model?: string; effort?: string }): Promise<void>;
  confine(path: string): Promise<Sealed>;
  send(path: string, text: string, from: ExtensionSender): Promise<{ ok: true } | { ok: false; error: string }>;
  reading(rec: Pick<CheckRecord, "id" | "path">): Promise<CheckReading>;
  /** Stop its turn and every helper of it, a helper's own included. */
  halt(rec: Pick<CheckRecord, "id" | "path">, why: string): Promise<void>;
  /** Archive it; false: not now. An empty one's file goes. */
  archive(path: string): Promise<boolean>;
  /** Whether the extension still runs check chats: off or removed, no. */
  extensionOn(id: string): boolean;
  every(fn: () => void, ms: number): () => void;
  /** Tell its extension it is over (`check.ended`, §app.events/names). */
  ended(rec: CheckRecord & { state: CheckChatEnd }): void;
  file(): string;
}

/** The chat can't run on the model or effort asked for, in its own words. */
export class ModelRefused extends Error {}

export class CheckRefusal extends Error {
  constructor(
    message: string,
    readonly code: CheckStartRefusal,
    readonly status: 400 | 409 | 429,
  ) {
    super(message);
  }
}

export const checkSnapshot = (ext: { id: string; title: string }, o: Pick<CheckStart, "remove">): SnapshotProfile => ({
  id: CHECK_CHAT_PROFILE,
  label: ext.title,
  icon: "search",
  description: `A check chat of the extension ${ext.title}.`,
  remove: removals(o.remove),
  grant: [],
  singleton: false,
  limits: { ...DEFAULT_LIMITS },
  mode: "normal",
  minorModes: [],
  source: "sova",
  extension: ext.id,
});

/** What a reading says: `over`, nothing of it runs and its reply came after its last helper's end; `untaken`, nothing runs
    but a helper ended after its reply, so that reply is no answer whatever the time. */
export function standing(r: CheckReading): "running" | "untaken" | "over" {
  if (!r.known || r.busy) return "running";
  return r.helperEndedAt === undefined || (r.reply && r.reply.at >= r.helperEndedAt) ? "over" : "untaken";
}

/** One helper as its file and its record tell it: when it was last given something (`asked`), its last reply's end, the last
    that said something, and its record's end. */
export interface HelperFacts {
  asked?: number;
  reply?: number;
  said?: number;
  endedAt?: number;
  /** When its last finished reply began. */
  replyBegan?: number;
  /** Stopped on purpose (the check's own agent_kill): nobody is told of what it was doing. */
  killed?: boolean;
  /** The end of the last reply it said something in that wasn't stopped. */
  finished?: number;
  /** Its parent is the check chat itself, never a helper of it. */
  direct?: boolean;
  /** Its place in a team, when it has one. */
  member?: Pick<MemberContext, "teamId" | "duty" | "coordinated">;
}

/** When a helper ended its work; 0: it never had any. A reply after its last message is its end, however its process went
    later (a run it started by itself and said nothing in reports nothing, so it doesn't count); work cut off ended with
    its record, else at that message. One stopped on purpose owes only what it had finished. */
export function helperEnd(h: HelperFacts): number {
  if (h.killed) return h.finished ?? 0;
  // Nothing of it in reach: work whose own start lies further back in a long file, or none at all.
  if (!h.reply && h.asked === undefined) return h.endedAt ?? 0;
  const asked = h.asked ?? 0;
  if (h.said && h.said >= asked) return h.said;
  if (h.reply && h.reply >= asked) return h.reply;
  return h.endedAt ?? asked;
}

/** When a member of a coordinated team ended for the check chat: its coordinator hears of it first, seconds later, and only a
    reply that coordinator began after it may have taken it in; that reply's own end is then what the chat must take in (0
    here). `Infinity`: a coordinator that is still there hasn't. One that every coordinator went without taking in goes to
    the chat itself, no sooner than the last of them went. */
function memberEnd(h: HelperFacts, team: readonly HelperFacts[]): number {
  const end = helperEnd(h);
  const leads = team.filter((c) => c.member?.duty === "coordinator");
  if (!end || leads.some((c) => c.replyBegan !== undefined && c.replyBegan >= end)) return 0;
  if (leads.some((c) => c.endedAt === undefined)) return Infinity;
  return Math.max(end, ...leads.map((c) => c.endedAt!));
}

/** The end the check chat's reply must come after: its own helpers', and of a team with a coordinator the coordinator's,
    which must have taken in each member's first (memberEnd). A monitor's is told to nobody. 0: none. */
export function lastToldEnd(helpers: readonly HelperFacts[]): number {
  return Math.max(
    0,
    ...helpers.map((h) => {
      const m = h.member;
      if (h.direct === false || m?.duty === "monitor") return 0;
      return m?.coordinated && m.duty !== "coordinator" ? memberEnd(h, helpers.filter((c) => c.member?.teamId === m.teamId)) : helperEnd(h);
    }),
  );
}

/** How one that ended by itself ended: `answered` only for a whole reply with words in it. */
export function endingOfReply(reply: CheckReading["reply"]): { state: CheckChatEnd; reason?: string } {
  if (!reply) return { state: "failed", reason: "It ended without a reply." };
  if (reply.stopReason === "aborted") return { state: "stopped", reason: "Its reply was stopped." };
  if (reply.stopReason === "error") return { state: "model-unavailable", reason: reply.error ?? "Its model ended in an error." };
  if (reply.stopReason !== "stop") return { state: "failed", reason: `Its reply was cut off (${reply.stopReason}).` };
  return reply.text ? { state: "answered" } : { state: "failed", reason: "Its reply was empty." };
}

const STATES: readonly CheckChatState[] = ["running", "answered", "failed", "model-unavailable", "timed-out", "stopped"];
export function parseCheckRecords(v: unknown): StoreParse<CheckRecord[]> {
  const f = v as { version?: unknown; checks?: unknown } | null;
  if (!f || typeof f !== "object" || Array.isArray(f)) return { ok: false, why: "not an object" };
  if (typeof f.version === "number" && f.version > 1) return { ok: false, newer: true, why: `version ${f.version}; this Sova reads 1` };
  if (f.version !== 1 || !Array.isArray(f.checks)) return { ok: false, why: "no list of check chats" };
  const good = f.checks.filter((c): c is CheckRecord => {
    const r = c as Partial<CheckRecord> | null;
    return !!r && [r.id, r.path, r.extension, r.title, r.folder, r.startedAt, r.deadline].every((s) => typeof s === "string" && s) && STATES.includes(r.state!) && Number.isFinite(Date.parse(r.deadline!));
  });
  return { ok: true, value: good, dropped: f.checks.length - good.length };
}

export class CheckChats {
  private records: CheckRecord[] | null = null;
  /** Starts under way, by extension: each holds a place until it has a record or failed. */
  private readonly starting = new Map<string, number>();
  private readonly idleSince = new Map<string, number>();
  /** Those waiting to take a helper's result in, since when. */
  private readonly untakenSince = new Map<string, number>();
  private readonly againAt = new Map<string, number>();
  private readonly ending = new Map<string, Promise<void>>();
  private stopTimer: (() => void) | null = null;
  private passing = false;

  constructor(private readonly deps: CheckDeps) {}

  private all(): CheckRecord[] {
    if (!this.records) {
      const r = readStore(this.deps.file(), parseCheckRecords, { label: "check chats" });
      this.records = r.state === "ok" ? r.value : [];
    }
    return this.records;
  }

  private save(next: CheckRecord[]): void {
    // Counted for each extension, so a busy one never drops another's.
    const drop = new Set<CheckRecord>();
    const counted = new Map<string, number>();
    for (const r of [...next].reverse()) {
      if (r.state === "running" || !r.archived) continue;
      const n = (counted.get(r.extension) ?? 0) + 1;
      counted.set(r.extension, n);
      if (n > ENDED_KEPT) drop.add(r);
    }
    const kept = next.filter((r) => !drop.has(r));
    writeJsonStore(this.deps.file(), { version: 1, checks: kept });
    this.records = kept;
  }

  private update(id: string, patch: Partial<CheckRecord>): void {
    this.save(this.all().map((r) => (r.id === id ? { ...r, ...patch } : r)));
  }

  private running = (ext: string): number => this.all().filter((r) => r.extension === ext && r.state === "running").length + (this.starting.get(ext) ?? 0);

  /** Start one for `ext`; refusals are CheckRefusal, and leave nothing behind. */
  async start(ext: { id: string; title: string }, from: ExtensionSender, o: CheckStart, create: CheckCreate): Promise<CheckChatInfo> {
    // Counted and held before the first wait: two starts at once never both take the last place.
    if (this.running(ext.id) >= CHECK_CHATS_MAX) throw new CheckRefusal(`${CHECK_CHATS_MAX} of this extension's check chats are already running. Try again when one ends.`, "limit", 429);
    this.starting.set(ext.id, (this.starting.get(ext.id) ?? 0) + 1);
    try {
      return publicInfo(await this.begin(ext, from, o, create));
    } finally {
      const left = (this.starting.get(ext.id) ?? 1) - 1;
      if (left > 0) this.starting.set(ext.id, left);
      else this.starting.delete(ext.id);
    }
  }

  private async begin(ext: { id: string; title: string }, from: ExtensionSender, o: CheckStart, create: CheckCreate): Promise<CheckRecord> {
    const d = this.deps;
    const folder = await d.folderError(o.folder);
    if (folder) throw new CheckRefusal(`${folder} Nothing was started.`, "folder", 400);
    const made = await create(o.folder, checkSnapshot(ext, o), o.title);
    if (!made.ok) throw new CheckRefusal(made.error, "start", 409);
    const discard = () => void d.halt(made, "Its start failed.").catch(() => undefined).then(() => d.archive(made.path)).catch(() => undefined);
    try {
      await d.prepare(made.path, { ...(o.model ? { model: o.model } : {}), ...(o.effort ? { effort: o.effort } : {}) });
    } catch (err) {
      discard();
      const why = err instanceof Error ? err.message : String(err);
      throw err instanceof ModelRefused ? new CheckRefusal(`The check chat's model can't be used: ${why}`, "model", 400) : new CheckRefusal(`The check chat couldn't start: ${why}`, "start", 409);
    }
    const at = d.now();
    const rec: CheckRecord = { id: made.id, path: made.path, extension: ext.id, title: o.title, folder: o.folder, state: "running", startedAt: new Date(at).toISOString(), deadline: new Date(at + o.minutes * 60_000).toISOString(), sent: false };
    const deps = {
      confine: (p: string) => d.confine(p),
      prompt: (p: string, text: string) => {
        // Recorded before it is sent: a crash in between is one that never ran, never one sent twice.
        if (!d.extensionOn(ext.id)) return Promise.resolve({ ok: false as const, error: "its extension was turned off" });
        this.save([...this.all(), rec]);
        return d.send(p, text, from);
      },
      retire: discard,
    };
    const begun = checkConfined(o.remove) ? await sealAndSend(made.path, o.instructions, deps) : await sendFirst(made.path, o.instructions, deps);
    if (!begun.ok) {
      if (this.all().some((r) => r.id === rec.id)) this.save(this.all().filter((r) => r.id !== rec.id));
      if (begun.at === "seal") throw new CheckRefusal(`It keeps the shell or the edit tools, and its sandbox can't be enforced here (${begun.why}). Nothing was started.`, "sandbox", 409);
      throw new CheckRefusal(`The check chat couldn't start: ${begun.why}`, "start", 409);
    }
    this.update(rec.id, { sent: true });
    this.watch();
    return rec;
  }

  list(ext: string): CheckChatInfo[] {
    return this.all().filter((r) => r.extension === ext).map(publicInfo);
  }

  /** `ext`'s own check chat `id`, running or ended; null: it has none of that id (or one long ended and dropped). */
  get(ext: string, id: string): CheckChatInfo | null {
    const rec = this.all().find((r) => r.id === id && r.extension === ext);
    return rec ? publicInfo(rec) : null;
  }

  /** Stop `ext`'s own check chat `id`; null: it has none of that id. One that ended stays as it ended. */
  async stop(ext: string, id: string): Promise<CheckChatInfo | null> {
    const rec = this.all().find((r) => r.id === id && r.extension === ext);
    if (!rec) return null;
    if (rec.state === "running") await this.end(rec, { state: "stopped", reason: "Its extension stopped it." }, true);
    return publicInfo(this.all().find((r) => r.id === id) ?? rec);
  }

  /** Record how it ended, then stop what still runs and archive it. Once per chat. */
  private end(rec: CheckRecord, as: { state: CheckChatEnd; reason?: string }, halt: boolean): Promise<void> {
    const now = this.ending.get(rec.id);
    if (now) return now;
    const run = (async () => {
      this.idleSince.delete(rec.id);
      this.untakenSince.delete(rec.id);
      this.update(rec.id, { state: as.state, endedAt: new Date(this.deps.now()).toISOString(), ...(as.reason ? { reason: as.reason } : {}) });
      if (halt) await this.deps.halt(rec, as.reason ?? "Its check ended.").catch((err) => console.warn(`[check-chats] ${rec.id}: not stopped: ${err instanceof Error ? err.message : String(err)}`));
      await this.putAway(rec);
    })().finally(() => this.ending.delete(rec.id));
    this.ending.set(rec.id, run);
    return run;
  }

  private async putAway(rec: CheckRecord): Promise<void> {
    const archived = await this.deps.archive(rec.path).catch(() => false);
    if (archived) this.againAt.delete(rec.id);
    else {
      this.againAt.set(rec.id, this.deps.now() + ARCHIVE_AGAIN_MS);
      this.watch();
    }
    // Told after the first try, archived or not: an archive that has to wait never holds the news back. Recorded first,
    // with the archive, so no later server tells it again.
    const now = this.all().find((r) => r.id === rec.id);
    if (!now || now.state === "running") return;
    this.update(rec.id, { told: true, ...(archived ? { archived: true } : {}) });
    if (!now.told) this.deps.ended(now as CheckRecord & { state: CheckChatEnd });
  }

  /** One look at every one that runs or isn't archived yet. Never throws. */
  async pass(): Promise<void> {
    if (this.passing) return;
    this.passing = true;
    try {
      await Promise.all(this.all().filter((r) => r.state === "running" || !r.archived).map((r) => this.look(r).catch((err) => console.warn(`[check-chats] ${r.id}: ${err instanceof Error ? err.message : String(err)}`))));
    } finally {
      this.passing = false;
      if (this.stopTimer && !this.all().some((r) => r.state === "running" || !r.archived)) {
        this.stopTimer();
        this.stopTimer = null;
      }
    }
  }

  private async look(rec: CheckRecord): Promise<void> {
    const now = this.deps.now();
    if (this.ending.has(rec.id)) return;
    if (rec.state !== "running") {
      if (now >= (this.againAt.get(rec.id) ?? 0)) {
        await this.deps.halt(rec, "Its check ended.").catch(() => undefined);
        await this.putAway(rec);
      }
      return;
    }
    // Still being sent by a start of this process; one found unsent by a later server never ran (resume).
    if (!rec.sent) return;
    if (!this.deps.extensionOn(rec.extension)) return this.end(rec, { state: "stopped", reason: "Its extension was turned off or removed." }, true);
    const r = await this.deps.reading(rec);
    const stands = standing(r);
    if (stands === "untaken") {
      const since = this.untakenSince.get(rec.id) ?? now;
      this.untakenSince.set(rec.id, since);
      if (now - since >= HELPER_GRACE_MS) return this.end(rec, { state: "failed", reason: "Its helper's result was never taken in, so what it said before that is no answer." }, true);
    } else this.untakenSince.delete(rec.id);
    if (stands === "over") {
      const since = this.idleSince.get(rec.id) ?? now;
      this.idleSince.set(rec.id, since);
      if (now - since >= (r.reply ? SETTLE_MS : NO_REPLY_MS)) return this.end(rec, endingOfReply(r.reply), false);
    } else this.idleSince.delete(rec.id);
    // Past its time and still going: what it has said so far is no answer.
    if (now >= Date.parse(rec.deadline) && !this.idleSince.has(rec.id)) return this.end(rec, { state: "timed-out", reason: "It was stopped at its time limit." }, true);
  }

  private watch(): void {
    this.stopTimer ??= this.deps.every(() => void this.pass(), POLL_MS);
  }

  /** At a server start, once the chats a previous server left running are taken back: running ones are watched again. */
  resume(): void {
    for (const r of this.all()) if (r.state === "running" && !r.sent) void this.end(r, { state: "failed", reason: "Sova restarted before it began." }, true);
    if (this.all().some((r) => r.state === "running" || !r.archived)) this.watch();
  }

  /** Whether this check chat has a record: one without (a start cut short by a crash) is swept at a start. */
  knows = (id: string): boolean => this.all().some((r) => r.id === id);

  close(): void {
    this.stopTimer?.();
    this.stopTimer = null;
  }
}

const publicInfo = (r: CheckRecord): CheckChatInfo => {
  const { extension: _e, sent: _s, archived: _a, told: _t, ...info } = r;
  return info;
};

/** `check.ended` as the event stream sends it, with the extension it is for. */
export interface CheckEndedNews {
  id: string;
  path: string;
  extension: string;
  state: CheckChatEnd;
  reason?: string;
}
const listeners = new Set<(e: CheckEndedNews) => void>();
/** Told once of each check chat that ended (server/events.ts). */
export function onCheckEnded(fn: (e: CheckEndedNews) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
const tellEnded = (r: CheckRecord & { state: CheckChatEnd }): void => {
  for (const fn of [...listeners]) fn({ id: r.id, path: r.path, extension: r.extension, state: r.state, ...(r.reason ? { reason: r.reason } : {}) });
};

export const checkChatsFile = (): string => join(stateRoot(), "check-chats.json");

/** The live deps, each step Sova's own; the route gives what only the app has. */
export function liveCheckDeps(app: Pick<CheckDeps, "folderError" | "extensionOn">): CheckDeps {
  return {
    now: () => Date.now(),
    file: checkChatsFile,
    ...app,
    async prepare(path, o) {
      const { acquireChatHandle, setOpeningChoice } = await import("./chat-handle");
      setOpeningChoice(path, { ...(o.model ? { model: o.model } : {}), ...(o.effort ? { thinking: o.effort } : {}) });
      const chat = await acquireChatHandle(path);
      // One it could not open on (turned off, not signed in) was passed over: set now, the chat says why.
      const refused = (err: unknown) => Promise.reject(new ModelRefused(err instanceof Error ? err.message : String(err)));
      if (o.model && chat.mirror.model?.ref !== o.model) await chat.setModel(o.model).catch(refused);
      if (o.effort && chat.mirror.thinking !== o.effort) await chat.setThinking(o.effort).catch(refused);
      if (chat.mirror.mode.mode !== "normal" || chat.mirror.mode.minorModes.length) await chat.switchMode({ mode: "normal", minorModes: [] });
      await chat.pinMode();
    },
    confine: async (path) => (await import("./sealed-start")).confineLive(path),
    async send(path, text, from) {
      const r = await (await import("./session-prompt")).promptSession(path, text, { fromExtension: from, checkStart: true });
      return r.ok ? { ok: true } : { ok: false, error: r.error };
    },
    async reading(rec) {
      const [{ chatHandle, chatOpening, chatsKnown }, { workersWorkingOf, workerMembersOf }, { readTailEnding, readReplyWritten }, { stat }] = await Promise.all([import("./chat-handle"), import("./chat-host"), import("./sessions-index"), import("node:fs/promises")]);
      const tail = async (path: string) => {
        const st = await stat(path).catch(() => null);
        return st ? readTailEnding(path, st.size) : null;
      };
      const m = chatHandle(rec.path)?.mirror;
      const busy = chatOpening(rec.path) || (!!m && !m.closed && (m.running || m.starting || m.compacting || m.pendingSends)) || workersWorkingOf(rec.id).some((w) => w.working);
      const known = await chatsKnown();
      if (busy || !known) return { busy, known, reply: null };
      const own = await tail(rec.path);
      const helpers = await Promise.all(
        workerMembersOf(rec.id).map(async (w): Promise<HelperFacts> => {
          const st = await stat(w.path).catch(() => null);
          const t = st && (await readTailEnding(w.path, st.size));
          // Its reply's end, as written: a reply's own `at` is when it began, and the chat's must begin after this.
          const wrote = st ? await readReplyWritten(w.path, st.size) : {};
          return { reply: wrote.last, said: wrote.said, finished: wrote.finished, replyBegan: t?.reply?.at, asked: t?.ending.user?.at, endedAt: w.endedAt, killed: w.killed, direct: w.parent === rec.id, member: decodeMemberContext(w.env[MEMBER_ENV]) };
        }),
      );
      const last = lastToldEnd(helpers);
      return { busy, known, reply: own?.reply ? { ...own.reply, text: !!own.ending.reply?.text.trim() } : null, ...(last ? { helperEndedAt: last } : {}) };
    },
    async halt(rec, why) {
      const [{ chatHandle, closeChat }, { stopWorkersOf }] = await Promise.all([import("./chat-handle"), import("./chat-host")]);
      // The turn first: one that still runs could start another helper.
      await chatHandle(rec.path)?.abort().catch(() => undefined);
      await stopWorkersOf(rec.id, why);
      await closeChat(rec.path, why, { quiet: "archived" });
    },
    async archive(path) {
      const [{ archiveSession, getSessionSummary }] = await Promise.all([import("./sessions-index")]);
      const s = await getSessionSummary(path).catch(() => null);
      if (!s || s.archived) return true;
      return (await archiveSession(path, true)).ok;
    },
    ended: (rec) => tellEnded(rec),
    every(fn, ms) {
      const t = setInterval(fn, ms);
      (t as { unref?: () => void }).unref?.();
      return () => clearInterval(t);
    },
  };
}
