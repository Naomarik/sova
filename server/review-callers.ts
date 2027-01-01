// Who may use the review tool, and who a call comes from (`spec_review`; the record itself is server/spec-work/).
// Everything here is read from this server's own records of the chat or worker whose link a call came on: the worker's
// record as the registry wrote it before its process started, the chat's own handle and session file. No argument of a
// call, no role's name and nothing a chat says of itself is ever asked.
import { decodeMemberContext, MEMBER_ENV, memberStanding } from "../pi-config/extensions/subagents/mailbox.ts";
import { parseMinorFlag } from "../pi-config/extensions/mode/minor.ts";
import { activeTrees, canonical } from "../pi-config/extensions/worktrees/state.ts";
import type { WorkerSpec, WorkerStart } from "../shared/chat-runtime";
import type { LedgerCaller, ReviewSeat } from "../shared/spec-ledger";
import type { WorkerRecord } from "./chat-workers";
import type { reviewTool, seatFor } from "./spec-work/index";
import { targetOfCwd } from "./targets";

export const REVIEW_TOOL = "spec_review";
/** Which of the review tool's operations its description lists: settled by the record it is served from. */
export type ReviewWho = Parameters<typeof reviewTool>[1];

/** What the registry stamps on a worker's own record before its process starts (WorkerSpec.served). */
export interface ServedStamp {
  /** Its chat had Spec on then. */
  spec: boolean;
  /** Its place in a review: only a worker started for one has it. */
  seat?: ReviewSeat;
  /** The sessions of the workers it took over from, newest first. */
  took?: string[];
}
type Stamped = { kind: string } & Partial<Pick<WorkerSpec, "served" | "flags" | "extensions" | "env" | "check" | "cwd">>;

export const stampOf = (spec: Partial<Pick<WorkerSpec, "served">> | undefined): ServedStamp | undefined => spec?.served as ServedStamp | undefined;

/** Whether a worker started with Spec on. One recorded before the stamp: by its launch flags or its spec writer slot, as it was then. */
export function workerSpecOn(spec: Stamped): boolean {
  const stamp = stampOf(spec);
  if (stamp) return stamp.spec;
  return parseMinorFlag(spec.flags?.minor)?.minorModes.includes("spec") === true || spec.extensions?.some((p) => p.endsWith("/mode/spec-worker.ts")) === true;
}

/**
 * What a worker is to the review tool, or null when it may not have it: a monitor, one whose team record can't be read
 * (it may be one), a check's helper, one on a remote target, a hidden or design chat, one started with Spec off.
 */
export function workerReviewWho(spec: Stamped): ReviewWho | null {
  if (spec.kind !== "worker" || spec.check || spec.flags?.target || (spec.cwd !== undefined && targetOfCwd(spec.cwd)) || !workerSpecOn(spec)) return null;
  const standing = memberStanding(spec.env?.[MEMBER_ENV]);
  if (standing === "monitor" || standing === "unreadable") return null;
  const seat = stampOf(spec)?.seat;
  if (seat) return seat.duty === "coordinator" ? "review-coordinator" : "reviewer";
  return standing === "coordinator" ? "coordinator" : "worker";
}

/** A chat as this server knows it: its own handle's state, and its session file. */
export interface KnownChat {
  sessionId: string;
  cwd: string;
  specOn: boolean;
  /** A chat Sova started an extension's check in. */
  check: boolean;
}
export interface CallerSources {
  /** The session a chat process on this server runs `path` for, by the supervisor's record; undefined: none. */
  sessionAt(path: string): string | undefined;
  /** Whether `path` is a worker chat's file. */
  isWorker(path: string): boolean;
  worker(session: string): WorkerRecord | undefined;
  chat(path: string): KnownChat | undefined;
  /** The folders a chat works in: its own, then its tracked worktrees. */
  folders(path: string): Promise<string[]>;
  /** What the chat calls that worker. */
  workerName(parentSession: string, workerId: string): string | undefined;
}

export type Caller = LedgerCaller | { refused: string };
const refused = (why: string): Caller => ({ refused: `${why} Nothing was saved.` });

/** The folders of a chat from its session's state: its own, then each worktree it tracks, canonical, each once. */
export const chatFolders = (cwd: string, trees: Parameters<typeof activeTrees>[0]): string[] => [...new Set([canonical(cwd), ...activeTrees(trees).map((t) => t.path)])];

/** What a worker is called: its role, what its chat's list of workers says, else the name it was started with (the list
 * may not have it yet, or the chat isn't open), else "Worker 7" for ag_07. */
const nameOfWorker = ({ spec, parent: { workerId } }: WorkerRecord, listed: string | undefined): string =>
  decodeMemberContext(spec.env?.[MEMBER_ENV])?.role ?? (listed?.trim() || spec.name?.trim() || `Worker ${Number(workerId.replace(/^\D+/, "")) || workerId}`);

/** Who calls on the link of `path`, now. `anySpec`: for a card of differences, which a chat with Spec off keeps too. */
export async function callerAt(path: string, call: string | undefined, s: CallerSources, o: { anySpec?: boolean } = {}): Promise<Caller> {
  const session = s.sessionAt(path);
  const with_ = call ? { call } : {};
  if (session === undefined) return refused("Sova has no record of this chat's process, so it can't say who is calling.");
  const rec = s.worker(session);
  if (!rec) {
    if (s.isWorker(path)) return refused("Sova has no record of this worker, so it can't say who is calling.");
    const chat = s.chat(path);
    if (!chat || chat.sessionId !== session) return refused("Sova has no record of this chat, so it can't say who is calling.");
    if (chat.check || targetOfCwd(chat.cwd)) return refused("This chat can't use the review tool.");
    if (!chat.specOn && !o.anySpec) return refused("Spec is off in this chat: turn it on first.");
    return { kind: "chat", session, chat: session, name: "Chat", roots: await s.folders(path), ...with_ };
  }
  const who = workerReviewWho(rec.spec);
  if (who === null) return refused("This worker can't use the review tool.");
  const stamp = stampOf(rec.spec);
  return {
    kind: "worker",
    session,
    chat: rec.parent.sessionId,
    name: nameOfWorker(rec, s.workerName(rec.parent.sessionId, rec.parent.workerId)),
    worker: rec.parent.workerId,
    ...(who === "coordinator" ? { coordinator: true as const } : {}),
    ...(stamp?.took?.length ? { took: stamp.took } : {}),
    ...(stamp?.seat ? { seat: stamp.seat } : {}),
    roots: [...new Set([canonical(rec.spec.cwd), ...(await s.folders(rec.parent.path))])],
    ...with_,
  };
}

/** The one worker of `chat` that `who` names: its ag_NN, or a name only one of its workers has. */
export function workerNamed(chat: string, who: string, records: readonly WorkerRecord[], nameOf: (workerId: string) => string | undefined): { session: string; worker: string; name: string } | { refused: string } {
  const mine = records.filter((r) => r.kind === "worker" && r.parent.sessionId === chat);
  const name = (r: WorkerRecord): string => nameOfWorker(r, nameOf(r.parent.workerId));
  const key = who.trim().toLowerCase();
  const hits = /^ag_\d+$/.test(key) ? mine.filter((r) => r.parent.workerId === key) : mine.filter((r) => name(r).toLowerCase() === key);
  if (hits.length !== 1) return { refused: hits.length ? `${who} names ${hits.length} workers of this chat: give the one's ag_NN.` : `${who} is no worker of this chat: give its ag_NN.` };
  return { session: hits[0]!.chatId, worker: hits[0]!.parent.workerId, name: name(hits[0]!) };
}

export const SPEC_OFF = "A reviewer needs Spec on in this chat.";
/** What the registry asks when it stamps a worker (chat-workers.ts). */
export interface SeatSource {
  specOn(parentPath: string): boolean;
  seat(parent: { sessionId: string; path: string }, r: { draft: string; root?: string; duty: ReviewSeat["duty"] }): ReturnType<typeof seatFor>;
}

/**
 * The stamp of a worker about to be recorded, from its request and this parent's earlier records (`mine`), and the seat
 * the new one takes over. A request's own `served` is never read. A resume keeps what its record had, asked of nobody. A
 * successor of a reviewer gets a seat of its own. A fork never has one. Throws the refusal, word for word.
 */
export async function stampFor(req: WorkerStart, mine: readonly WorkerRecord[], source: SeatSource): Promise<{ served: ServedStamp; replaces?: ReviewSeat }> {
  const { review, succeeds, parent } = req.spec;
  const spec = source.specOn(parent.path);
  const file = "resume" in req.session ? req.session.resume.file : null;
  if (file !== null) {
    const before = stampOf(mine.filter((r) => r.path === file).at(-1)?.spec);
    return { served: { spec, ...(before?.seat ? { seat: before.seat } : {}), ...(before?.took ? { took: before.took } : {}) } };
  }
  const old = succeeds === undefined ? undefined : mine.filter((r) => r.parent.workerId === succeeds).at(-1);
  const took = old ? { took: [old.chatId, ...(stampOf(old.spec)?.took ?? [])] } : {};
  const before = stampOf(old?.spec)?.seat;
  const asked = before ? { draft: before.draft, root: before.root, duty: before.duty } : review;
  if (!asked) return { served: { spec, ...took } };
  if ("fork" in req.session) throw new Error("A reviewer never starts from a copy of this conversation: leave fork out.");
  if (!spec) throw new Error(SPEC_OFF);
  const got = await source.seat({ sessionId: parent.sessionId, path: parent.path }, asked);
  if ("refused" in got) throw new Error(got.refused);
  const seat: ReviewSeat = before ? { ...got.seat, replaces: before.id } : got.seat;
  const served: ServedStamp = { spec, seat, ...took };
  if (workerReviewWho({ ...req.spec, served }) === null) throw new Error("This worker can't use the review tool, so it can't review.");
  return { served, ...(before ? { replaces: before } : {}) };
}
