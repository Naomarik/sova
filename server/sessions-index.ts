import { PROFILE_ENTRY, type ProfileEntryData } from "../shared/profiles";
import { removeOutputFiles } from "./shell-output";
import { keptLabels, redactPreviewLinks, redactPreviewLinksDeep } from "./preview-kept";
import { profileField, profileOnBranch } from "./session-profile";
import { type Dirent, existsSync, lstatSync, readdirSync, readFileSync, statSync } from "node:fs";
import { readSavedCopy, type SavedRecord, SUMMARY_VERSION, writeSavedCopy } from "./session-summaries-store";
import { type FileHandle, lstat, open, readdir, rm, stat, unlink } from "node:fs/promises";
import { removeChatSharedFolder } from "../pi-config/extensions/sandbox/shared-folder.ts";
import { runsOfChat } from "./playbook-runs/store";
import { basename, dirname, join, resolve } from "node:path";
import { OVERSEER_ENTRY, type SessionSummary, type SessionTags } from "../shared/protocol";
import { activityOf, type LiveRecord, type RawLiveRecord, readLive, readOwnLiveRecords, workerCountsOf, workingSubagents } from "./live";
import { extraSessionRoots, LIVE_DIR, resolveSessionPath, sessionPathShape, SESSIONS_DIR } from "./paths";
import { chatHome, forgetHome, hasHome, homeIdOfPath, isHomeSessionFile } from "./chat-homes/root";
import { forgetHomeRecords, helperRecords, homesGeneration, refreshHomeRecords } from "./chat-homes/records";
import { homeSessionFiles, noteHomeSessionPath } from "./chat-homes/session-files";
import { emitChatNews } from "./chat-home-events";
import { isWebSession, removeWebSession } from "./web-sessions";
import type { HEntry } from "../shared/harness";
import { isLinkMessage } from "../shared/link-message";
import { isTopicBatch } from "../shared/topic-message";
import { parseWakeNudge } from "../shared/wake";
import { RECENT_WRITE_MS } from "./write-guard";
import { forgetArchived, isArchived, setArchived } from "./archived-sessions";
import { forgetScratch, isScratch, isScratchFolder, removeClaudeCodeCopy, removeScratchFolder, scratchIds } from "./scratch-sessions";
import { SCRATCH_IN_TERMINAL, SCRATCH_NO_ARCHIVE, SCRATCH_ONLY, SCRATCH_WORKING } from "../shared/scratch-sessions";
import type { ScratchDeleteAllResult } from "../shared/protocol";
import { mapLimit } from "./map-limit";
import { dropGroupAssignments, readAssignments } from "./session-groups";
import { draftCounts, draftPreview, dropDrafts, readDrafts } from "./drafts";
import { dropSessionTitles, memoSessionTitleRecords, readSessionTitleRecords, type StoredTitle } from "./session-titles";
import { removeSessionAttachments } from "./attachments";
import { chatHandle, chatOpening, closeChat, cwdOverride, getModelRuntime, heldChatState, isSessionBusy, pendingDialogCount, shellInFlight } from "./chat-handle";
import { isUnread, isViewing, readSeen, turnErrorShows } from "./seen";
import { contextWindow } from "./models";
import { parseTargetCwd } from "./targets";
import { firstText, headerOf, joinedText, lineEntry, lineMay, toHEntry } from "./harness/pi/reader";
import { contextStep } from "./harness/pi/usage";
import { type AlignScan, leanAlignScan } from "./align-state";
import {
  type FileScan,
  finishedReply as scanFinishedReply,
  type HeadFacts,
  type LastReply,
  MAX_HEAD,
  readHeadFrom,
  readTailWindow,
  summaryLine as scanSummaryLine,
  type TailContext,
  tailContextIn,
  type TailEnding,
  replyWrittenIn,
  tailEndingIn,
  tailModelIn,
  type TailWindow,
  type OutlineScan,
  type TailOutline,
} from "./session-scan";
import { scanSessionFile } from "./session-scan-pool";

export { ENDING_CLOSE, ENDING_EXCERPT, type LastReply, REPLY_ERROR_MAX, type TailEnding } from "./session-scan";
import { isOldFile } from "./old-scans";
import { type ScanEntry, type WorkerParents, WorkerSessions } from "./worker-sessions";
import { isOverseerId, overseerDir, readOverseerState } from "./overseer-store";
import { readDecisionSettings } from "./decide-settings";
import { GUESS_IDLE_MS, readSignals, settleGoAsk, type SignalsFile, signalsOverlay } from "./signals-store";
import { withOpenOffer } from "./session-offers";
import { dropSessionTags, tagsFor, tagsReader } from "./session-tags";
import { askTreesOf, branchesOverlay, pruneReadiness, readingsStored, readinessDue, readinessMarkers, readinessOverlay, releaseOldReadinessScans, restoreReadiness, type SavedReadiness, savedReadinessOf } from "./merge-readiness";
import { connectGeneration, heardGeneration, knownStoreStamp, listGeneration, rowChangedSince, rowChangeSeq, rowsFollowed, runRowSweeps, sessionRowChanged, statStamp, storeStampSeen, storesGeneration } from "./list-generation";
import { projectOf, projectOverseerOfPath, readPoState } from "./project-overseer-store";
import { memoSovaChatNames, nameSovaChat, readSovaChatNames, type SovaChatName } from "./sova-chat-names";
import { rebuildSovaName } from "./sova-chat-origin";
import { SOVA_NAMED_FALLBACK, sovaNamedKind, type FixedNameKind, type SovaNamedKind } from "../shared/fixed-names";
import { projectOverseerUnread } from "./project-overseer-unread";
import { engineBuildsReader, type EngineBuildsReader } from "./build-loadout";
import { projectCodingIds, projectKeeps, projectSessionLookup } from "./project-sessions";
import { reservedRoots } from "./projects/contributions";
import { removeMemory } from "./memory/store";
import { removeSessionLabels } from "./message-labels";
import { KEEP_WAIT_MS, keepSessionTimeSpent, removeSessionTimeSpent } from "./time-spent";
import { removeSessionTours } from "./tours/lifecycle";
import { removeDesignFiles } from "./design/store";
import { byActivity } from "../src/lib/summary-diff";
import { queueChatRole } from "../shared/merge-queue";
import { checkChatOf, isQuietChat } from "../shared/quiet-chats";
import { opTrack } from "./stall-recorder";
import { type JobCounts, runningJobCount, runningJobCounts } from "./background-jobs";
import { stateRoot } from "./state-root";
import { compressedAt, compressedRows, whileCompressing } from "./archive-compress/store";
import { allMoved, movedOf } from "./transport/moved";
import { compressChat, deleteCompressed } from "./archive-compress/compress";
import { compressible, indexable } from "./archive-compress/auto";
import { dropIndex, indexChat, indexState } from "./search-index/index";
import { idlePeriod, noteCall } from "./idle-readout";
import { currentView, viewConversation } from "./archive-compress/view";

/**
 * What another layer adds to the list (organizations: a baton session's `baton`, an org session's `org`), and
 * the files it keeps (never deleted by Clean Up or an empty husk's archive). Registered as that layer loads, so
 * this module imports none of it.
 */
export interface SessionsPart {
  /** Once per listing pass: the fields of one file, or undefined. `project`: what the project layer says of it. */
  lookup(builds: EngineBuildsReader): { of(path: string, id: string, project?: SessionSummary["project"]): Pick<SessionSummary, "baton" | "org" | "folderOrg"> | undefined };
  /** Why the file may never be deleted here, or null. */
  keeps?(path: string): string | null;
  /** A gathering session's name (its public title), or undefined when the file isn't one (shared/fixed-names.ts). */
  gatheringTitle?(path: string): string | undefined;
}
const sessionParts: SessionsPart[] = [];
export function contributeSessions(part: SessionsPart): void {
  sessionParts.push(part);
}

/** One listing pass's lookups: the project layer's (by marker, build, then the session's folder), then every contributed part's. */
/** `mtimeMs`: the file's mtime as the listing holds it, so the project overseer marker check needs no stat. */
function fieldLookup(): (path: string, id: string, cwd?: string, mtimeMs?: number) => Pick<SessionSummary, "baton" | "org" | "folderOrg" | "project" | "projectOverseer"> {
  const builds = engineBuildsReader();
  const parts = sessionParts.map((p) => p.lookup(builds));
  const projects = projectSessionLookup(builds);
  return (path, id, cwd, mtimeMs) => {
    const out: Pick<SessionSummary, "baton" | "org" | "folderOrg" | "project" | "projectOverseer"> = {};
    const project = projects.of(path, id, cwd, mtimeMs);
    for (const l of parts) Object.assign(out, l.of(path, id, project) ?? {});
    if (project) out.project = project;
    if (!out.baton) {
      const po = projectOverseerOfPath(path, undefined, mtimeMs);
      if (po) out.projectOverseer = po;
    }
    return out;
  };
}

/** A gathering session's public title, from the layer that knows it; undefined for any other file. */
function gatheringTitleOf(path: string): string | undefined {
  for (const p of sessionParts) {
    const t = p.gatheringTitle?.(path);
    if (t?.trim()) return t;
  }
  return undefined;
}

// ---- fixed names (shared/fixed-names.ts) -----------------------------------------------------------------------

/** What makes a file one of the chats Sova names itself. `baton`: the list found it a baton session (undefined:
    unknown, so the gathering layer is asked). */
interface FixedFacts {
  id: string;
  path: string;
  overseer?: boolean;
  projectOverseer?: { projectId: string } | null;
  baton?: boolean;
  profile?: SessionSummary["profile"];
  /** The file's header time: tells a withdrawal's own chat from the release chat it followed. */
  createdAt?: string;
}
export interface FixedName {
  kind: FixedNameKind;
  name: string;
}

const nameLine = (t: string): string => t.replace(/\s+/g, " ").trim();

/** A project's name as it is now (a rename shows at the next read), or null when the project can't be read. */
function projectNameOf(projectId: string): string | null {
  try {
    return nameLine(projectOf(projectId).name) || null;
  } catch {
    return null;
  }
}

/**
 * The name Sova fixes for a chat, or null for every other chat. The overseers' names are derived (the project's
 * current name); a gathering's is its public title; a merge queue chat's or release chat's is the one Sova recorded
 * when it started the chat (server/sova-chat-names.ts, a store no rename writes). For a chat started before that
 * record, the name is rebuilt from Sova's own records with the start paths' formatters (server/sova-chat-origin.ts)
 * and recorded then, once; failing that, a merge chat's stored title when Sova wrote it (`auto`: the namer never
 * names a merge chat), else the kind's word. A release chat's `auto` title is never trusted: the namer may have
 * written it. Titles the user or the Overseer stored on these chats are never read.
 */
export function fixedNameOf(f: FixedFacts, names: Readonly<Record<string, SovaChatName>> = memoSovaChatNames(), titles: Readonly<Record<string, StoredTitle>> = memoSessionTitleRecords()): FixedName | null {
  if (f.overseer) return { kind: "overseer", name: "Overseer" };
  if (f.projectOverseer) {
    const project = projectNameOf(f.projectOverseer.projectId);
    return { kind: "project-overseer", name: project ? `Overseer \u00b7 ${project}` : "Overseer" };
  }
  if (f.baton !== false) {
    const t = gatheringTitleOf(f.path);
    if (t) return { kind: "gathering", name: nameLine(t) };
  }
  const given = names[f.id];
  const kind = sovaNamedKind(f.profile) ?? given?.kind;
  if (!kind) return null;
  if (given) return { kind, name: given.name };
  const rebuilt = rebuiltName(kind, f);
  if (rebuilt) return { kind, name: rebuilt };
  const stored = titles[f.id];
  return { kind, name: kind !== "release" && stored?.by === "auto" ? stored.title : SOVA_NAMED_FALLBACK[kind] };
}

/** Ids whose name couldn't be rebuilt, and when that was found: asked again a minute later at most. */
const unrebuilt = new Map<string, number>();
const UNREBUILT_MS = 60_000;

/** The rebuilt Sova name of a chat started before Sova recorded it, recorded now so it is read once. */
function rebuiltName(kind: SovaNamedKind, f: FixedFacts, now = Date.now()): string | null {
  const miss = unrebuilt.get(f.id);
  if (miss !== undefined && now - miss < UNREBUILT_MS) return null;
  const name = rebuildSovaName(kind, f.id, f.path, f.createdAt);
  if (!name) {
    if (unrebuilt.size > 2000) unrebuilt.clear();
    unrebuilt.set(f.id, now);
    return null;
  }
  unrebuilt.delete(f.id);
  nameSovaChat(f.id, kind, name); // a listing never fails over it: logged, and read again next time
  return name;
}

/** The facts of one file from what is cached of it (or, with nothing cached, its id from the file name). */
function fixedFactsOfPath(path: string, entry: CacheEntry | undefined = cache.get(path)): FixedFacts {
  const id = entry?.summary.id ?? idOf(path);
  const overseer = (entry ? entry.marked : true) && isOverseerId(id);
  return { id, path, overseer, projectOverseer: overseer ? null : projectOverseerOfPath(path, id, entry?.mtimeMs), profile: entry?.summary.profile, createdAt: entry?.summary.createdAt };
}

/** A file's fixed name, from its cached summary when there is one (else its file name and Sova's records). */
export function fixedNameOfPath(path: string): FixedName | null {
  return fixedNameOf(fixedFactsOfPath(path));
}

/** Whether a file is the Overseer's current conversation or an earlier one (the monitor's Open Session). */
export function overseerConversationOf(path: string): "current" | "earlier" | undefined {
  const entry = cache.get(path);
  if (entry && !entry.marked) return undefined;
  const id = entry?.summary.id ?? idOf(path);
  const st = readOverseerState();
  if (!st) return undefined;
  return st.current === id ? "current" : st.history.includes(id) ? "earlier" : undefined;
}

/** What the resource monitor says of a chat Sova names: its name, and whether it is the Overseer's current or an
    earlier conversation (Open Session goes to the Overseer page then). */
export interface MonitorFixed {
  title: string;
  overseer?: "current" | "earlier";
}
const MONITOR_FIXED_MS = 15_000;
const monitorFixedMemo = new Map<string, { at: number; v: MonitorFixed | null }>();

/**
 * The monitor's word on one session file (undefined: an ordinary session). `fresh` reads Sova's records now (a
 * history request); without it the answer is kept for 15 s, so the monitor's tick asks them at most that often.
 */
export function monitorFixedOf(path: string, fresh = false, now = Date.now()): MonitorFixed | undefined {
  const hit = monitorFixedMemo.get(path);
  if (!fresh && hit && now - hit.at < MONITOR_FIXED_MS) return hit.v ?? undefined;
  const f = fixedNameOfPath(path);
  const v: MonitorFixed | null = f ? { title: f.name, ...(f.kind === "overseer" ? { overseer: overseerConversationOf(path) ?? "earlier" } : {}) } : null;
  if (monitorFixedMemo.size > 2000) monitorFixedMemo.clear();
  monitorFixedMemo.set(path, { at: now, v });
  return v ?? undefined;
}

/** A row with its fixed name: `title` is the name, and no override provenance rides along (none applies). */
function withFixedName<T extends Pick<SessionSummary, "title" | "originalTitle" | "titleBy" | "fixedName">>(row: T, fixed: FixedName | null): T {
  if (!fixed) return row;
  const { originalTitle: _o, titleBy: _b, ...rest } = row;
  return { ...rest, title: fixed.name, fixedName: fixed.kind } as T;
}

/**
 * What an earlier overseer conversation was about (the History screens): Sova's automatic title for it, else its
 * first message, else "Untitled". Never the fixed name, and never a title somebody typed (a project overseer's file
 * stored its fixed name as one). Undefined when the file is not a session.
 */
export async function aboutOf(path: string, titles: Readonly<Record<string, StoredTitle>> = memoSessionTitleRecords()): Promise<string | undefined> {
  const s = await summarize(path).catch(() => null);
  if (!s) return undefined;
  const stored = titles[s.id];
  return stored?.by === "auto" ? stored.title : s.title;
}

/** Why a file may never be deleted here (another layer's, or a standalone project's), or null. */
function keptBy(path: string): string | null {
  for (const p of sessionParts) {
    const why = p.keeps?.(path);
    if (why) return why;
  }
  return projectKeeps(path);
}

/** SessionSummary.queueChat, from the file's own profile pick: the merge queue's thread or a reviewer. */
function queueChatField(profile: SessionSummary["profile"]): Pick<SessionSummary, "queueChat"> {
  const role = queueChatRole(profile);
  return role ? { queueChat: { role } } : {};
}

/** SessionSummary.checkChat, the same way: an extension's check chat (§app.extensions/check-chats). */
function checkChatField(profile: SessionSummary["profile"]): Pick<SessionSummary, "checkChat"> {
  const of = checkChatOf(profile);
  return of ? { checkChat: { extension: of.extension, title: profile!.label } } : {};
}

type BaseSummary = Omit<SessionSummary, "live" | "workers" | "origin" | "archived" | "busy">;

/** SessionSummary.chat, only while this server holds the chat: an in-memory read, like `busy`. */
const heldChatField = (path: string): Pick<SessionSummary, "chat"> => {
  const chat = heldChatState(path);
  return chat ? { chat } : {};
};

/** SessionSummary.jobsRunning: a shut-down chat's running background jobs (the list's `job running` marker). */
const jobsField = (id: string, path: string, counts?: JobCounts["counts"]): Pick<SessionSummary, "jobsRunning"> => {
  if (heldChatState(path)) return {};
  // A listing reads every chat's jobs once (runningJobCounts); a one-row read, just its own.
  const n = counts ? (counts.get(id) ?? 0) : runningJobCount(id);
  return n > 0 ? { jobsRunning: n } : {};
};


/** A window lookup for "provider/model", from the caller's ModelRuntime. Optional everywhere:
 *  without one every summary reports `window: null` (getSessionSummary must stay runtime-free —
 *  tests call it directly). */
export type WindowResolver = (ref: string) => number | null;

/** Cached per (mtime, size). `contextModel` is the ref the window is looked up under; it is kept
 *  beside the summary because the window depends on the caller's runtime, not on the file.
 *  `outline` is how far the outline read got, which the next read of the grown file starts from. */
interface CacheEntry {
  mtimeMs: number;
  size: number;
  summary: BaseSummary;
  contextModel: string | null;
  outline: OutlineScan | null;
  /** The file's last finished assistant reply (tail window), for the unread dot and the turn-error mark. */
  lastReply: LastReply | null;
  /** The Ended line's excerpts, found in the same tail window (§app.overseer/list-overview). */
  ending: TailEnding;
  /** The file carries the Overseer marker. Whether it IS the Overseer's is decided per read
      (`overseerOf`): the answer changes with overseer-state.json, not with the file. */
  marked: boolean;
  /** How far the align read got (server/align-state.ts): the marker search resumes from it while
      the file only grows, and a file with no `align` result is never parsed. */
  align: AlignScan | null;
  /** isZeroInput's answer for this (mtime, size): the head read already says it, so the list's
      husk check never reads the file again while it is unchanged. */
  zeroInput: boolean;
  /** Whether the file holds a `worktrees` state entry, found by the same read, for this (size, mtime): merge
      readiness skips its own search of the file while the file is unchanged (server/merge-readiness.ts). Absent: not
      known (a saved copy from before it), searched there as before. */
  readiness?: { size: number; mtimeMs: number; found: boolean };
}

const entries = new Map<string, CacheEntry>();
/** The summary cache, read-only here so that `storeEntry` and `dropEntry` stay its only writers:
    they are what keeps `idIndex` true. */
const cache: ReadonlyMap<string, CacheEntry> = entries;
/** `indexedSessionPaths`' answer until an id may have changed: replaced, never mutated, since a caller
    may keep one. Never updated in place either: paths can share an id, and the one that answers
    is the last in `cache`'s order, which only a fresh pass knows. */
let idIndex: ReadonlyMap<string, string> | null = null;

function storeEntry(path: string, entry: CacheEntry, opts: { unsaved?: boolean } = {}): void {
  if (entries.get(path)?.summary.id !== entry.summary.id) idIndex = null;
  entries.set(path, entry);
  if (!opts.unsaved) saved.dirty = true;
}

/** A file's summary leaves the cache, and so its saved record: a delete is on disk again within moments
    (savedDropped), never at the next minute's save. */
function dropEntry(path: string): void {
  const had = entries.delete(path);
  if (had) idIndex = null;
  if (saved.stale.delete(path) || had) savedDropped();
}

/** Old files (old-scans.ts) let go of their align scan's stored entries; summaries, rows and every
    answer stay. Each listing runs it, so a file that ages past the mark while cached is caught too. */
export function releaseOldScans(now: number = Date.now()): void {
  // The saved copy holds lean scans already: nothing to save again.
  for (const [path, e] of entries) if (e.align?.entries && isOldFile(e.mtimeMs, now)) storeEntry(path, { ...e, align: leanAlignScan(e.align) }, { unsaved: true });
  releaseOldReadinessScans(now);
}
/** Tests: the align scan the cache holds for a file. */
export const cachedAlignScan = (path: string): AlignScan | null => cache.get(path)?.align ?? null;
// Merge readiness asks the summary cache whether a file holds a worktrees entry before it searches the file itself.
readinessMarkers.lookup = (path) => cache.get(path)?.readiness;
// A new reading of a file holding the marker is the saved copy's to keep too (its parsed facts, saved-listing).
readingsStored.notify = () => {
  saved.dirty = true;
};

/** Worker-session detection (a subagent's / team member's own file). Kept apart from `cache` on
 *  purpose: the flag depends on OTHER files (owners append refs) and on the live registry, so it
 *  is recomputed on every listing, never baked into a file's cached head facts. */
const workerSessions = new WorkerSessions({ idOf: (p) => idOf(p) });
/** The session that runs worker `path` (worker-sessions.ts parentOf), from the last listing's scans; null: none known. */
/** SessionSummary.workerOf for a worker's row: its parent and name, from what the worker scan already read. */
function workerOfField(path: string, parents: Pick<WorkerParents, "workerOf"> = workerSessions): Pick<SessionSummary, "workerOf"> {
  try {
    const w = parents.workerOf(path);
    return w ? { workerOf: { id: idOf(w.parent), path: w.parent, ...(w.name ? { name: w.name } : {}) } } : {};
  } catch {
    return {};
  }
}

export async function workerParentOf(path: string): Promise<string | null> {
  return workerSessions.parentOf(path);
}

/** The worker-session paths among `files`; best-effort — a failure hides nothing. `changed`: only
 *  these (and files never scanned) can have changed since the last refresh. */
async function workerSessionPaths(files: string[], changed?: ReadonlySet<string>): Promise<Set<string>> {
  try {
    return await workerSessions.refresh(files, changed);
  } catch {
    return new Set();
  }
}

/** The outline's "now" line, whitespace-collapsed and capped for the sidebar's summary row (kept links redacted). */
const summaryLine = (s: string): string => scanSummaryLine(s, keptLabels());

/** A file's tail window, on a handle of its own. */
async function readTailWindowOf(path: string, size: number): Promise<TailWindow | null> {
  const fh = await open(path, "r");
  try {
    return await readTailWindow(fh, size);
  } finally {
    await fh.close();
  }
}

/**
 * The latest model in the file: the last MAX_TAIL bytes' line closest to EOF that is a model_change or
 * an assistant message with one (session-scan.ts tailModelIn). null when the window has none.
 */
export async function readTailModel(path: string, size: number): Promise<string | null> {
  const win = await readTailWindowOf(path, size);
  return win ? tailModelIn(win) : null;
}

/** The context fill at the file's LAST assistant reply, off its tail window (session-scan.ts tailContextIn). */
export async function readTailContext(path: string, size: number): Promise<TailContext | null> {
  const win = await readTailWindowOf(path, size);
  return win ? tailContextIn(win) : null;
}

/** An entry as a finished reply, or null when it is not one (kept preview links redacted from its error). */
export const finishedReply = (h: HEntry | null): LastReply | null => scanFinishedReply(h, keptLabels());

/**
 * The file's LAST finished assistant reply, off its tail window. A reply that leaves the turn open — a
 * tool-use step, one still pending, one deferred — is skipped. null when the window has none.
 */
export async function readTailReply(path: string, size: number): Promise<LastReply | null> {
  return (await readTailEnding(path, size)).reply;
}

/** The last finished reply and the Ended line's excerpts, off the file's tail window (session-scan.ts tailEndingIn). */
export async function readTailEnding(path: string, size: number): Promise<{ reply: LastReply | null; ending: TailEnding }> {
  const win = await readTailWindowOf(path, size);
  return win ? tailEndingIn(win, keptLabels()) : { reply: null, ending: {} };
}

/** When the file's last finished reply ended (session-scan.ts replyWrittenIn). */
export async function readReplyWritten(path: string, size: number): Promise<ReturnType<typeof replyWrittenIn>> {
  const win = await readTailWindowOf(path, size);
  return win ? replyWrittenIn(win, keptLabels()) : {};
}

/** The head of a session file (session-scan.ts HeadParser): header, first model, first user message. */
export async function readHead(path: string): Promise<HeadFacts | null> {
  const fh = await open(path, "r");
  try {
    return await readHeadFrom(fh, keptLabels());
  } finally {
    await fh.close();
  }
}

/**
 * The header's `parentSession` — the file a branched session was forked from (SessionHeader,
 * `SessionHeader.parentSession` in dist/core/session-manager.d.ts) — as the canonical path AND
 * the session id the group store
 * keys on, and only while that file is still there: a fork marker that points at a deleted
 * transcript is worse than none. sessionPathShape is what keeps this safe as well as honest: it
 * is pure string work — no syscall — and it only ever yields a .jsonl inside the (always local)
 * sessions dir, so the one ASYNC stat below never touches a session's cwd. It is also the same construction the
 * listing uses (SESSIONS_DIR + name), so `parent` is byte-identical to that session's own `path`.
 * Part of the cached summary, so a parent deleted after this session's last write keeps showing
 * until this file is touched again.
 */
async function existingParent(raw: unknown): Promise<{ parent: string; parentId: string } | null> {
  const path = sessionPathShape(typeof raw === "string" ? raw : null);
  if (!path) return null;
  const there = await stat(path).then(
    () => true,
    () => false,
  );
  return there ? { parent: path, parentId: idOf(path) } : null;
}

/**
 * The second walk (§app.chat-homes/new-chats): each chat home of this state root, its flat `sessions/` folder, real
 * `.jsonl` files only (never a dot-file: a worker fork's temporary source copy), from the homes index
 * (server/chat-homes/session-files.ts: a folder is read again only when it changed). Homes whose manifest names
 * another state root are skipped (hasHome, read once per home).
 */
async function listHomeSessionFiles(files: string[]): Promise<void> {
  files.push(...(await homeSessionFiles()));
}

/** The rows each listing built again (new or changed), as it handed them out (server/session-events.ts). */
let rowsBuiltSink: ((rows: readonly SessionSummary[]) => void) | null = null;
export function onRowsBuilt(fn: ((rows: readonly SessionSummary[]) => void) | null): void {
  rowsBuiltSink = fn;
}

/** Told at each full build's walk (server start, a page connecting, the 5-minute sweep): a reader of the homes that
    re-checks them then (homes that arrived from outside). Each must be quick and never throw. */
const fullBuildListeners = new Set<() => void>();
export function onFullListBuild(fn: () => void): () => void {
  fullBuildListeners.add(fn);
  return () => fullBuildListeners.delete(fn);
}
function fullListBuilt(): void {
  for (const fn of fullBuildListeners) {
    try {
      fn();
    } catch (err) {
      console.warn("[sessions] a full-build listener failed:", err instanceof Error ? err.message : err);
    }
  }
}

export async function listSessionFiles(): Promise<string[]> {
  const files: string[] = [];
  let top: Dirent[] = [];
  const homed = listHomeSessionFiles(files);
  try {
    top = await readdir(SESSIONS_DIR, { withFileTypes: true });
  } catch {
    // no sessions dir yet: the extra roots below still count
  }
  await Promise.all(
    top.map(async (d) => {
      const p = join(SESSIONS_DIR, d.name);
      if (d.isFile() && d.name.endsWith(".jsonl")) files.push(p);
      else if (d.isDirectory() && p !== LIVE_DIR) {
        try {
          // real files only: symlinks could alias another session or point outside
          for (const f of await readdir(p, { withFileTypes: true }))
            if (f.isFile() && f.name.endsWith(".jsonl")) files.push(join(p, f.name));
        } catch {
          // unreadable dir: skip
        }
      }
    }),
  );
  // Each attached organization's workspace sessions dir (server/paths.ts extraSessionRoots): the
  // baton sessions, listed like any other. Flat, real files only, like the sessions dir.
  await Promise.all(
    extraSessionRoots().map(async (root) => {
      try {
        for (const f of await readdir(root, { withFileTypes: true })) if (f.isFile() && f.name.endsWith(".jsonl")) files.push(join(root, f.name));
      } catch {
        // missing or unreadable: skip
      }
    }),
  );
  await homed;
  return files;
}

/**
 * The cached summary with its context window resolved for THIS caller. The tokens come from the
 * file (and are cached with it); the window comes from the model catalog, so a summary first
 * cached by a runtime-less call still gets its window as soon as a resolver shows up.
 * The ref is the assistant message's own provider/model, else the summary's tail model — which
 * means that after a model switch the window is the CURRENT model's, i.e. the one the next reply
 * will actually use, not the one that produced these tokens.
 */
/** The (mtime, size) each summary handed out was made from: a build stamps a row with the read it was
    built from, never with what the shared cache holds by then (another caller may have read the file again). */
const madeFrom = new WeakMap<BaseSummary, string>();
/** withWindow, the result stamped with its entry's stat. */
function stamped(entry: CacheEntry, resolveWindow?: WindowResolver): BaseSummary {
  const out = withWindow(entry, resolveWindow);
  madeFrom.set(out, statKey(entry));
  return out;
}

function withWindow(entry: CacheEntry, resolveWindow?: WindowResolver): BaseSummary {
  const summary = overseerOf(entry);
  const ctx = summary.context;
  if (!ctx || !resolveWindow) return summary;
  const ref = entry.contextModel ?? summary.model;
  const window = ref ? resolveWindow(ref) : null;
  return window === ctx.window ? summary : { ...summary, context: { tokens: ctx.tokens, window } };
}

/** A marked file is the Overseer's only while overseer-state.json knows its id (current or
    history); a marked file it doesn't know (a fork of one) is listed as an ordinary session. */
function overseerOf(entry: CacheEntry): BaseSummary {
  return entry.marked && isOverseerId(entry.summary.id) ? { ...entry.summary, overseer: true } : entry.summary;
}

const gistListeners = new Set<(path: string) => void>();
/** Called with a session's path when a read finds its summary line new or changed (the automatic
    namer's nudge, server/session-autotitle.ts). Also on this process's first read of each file. */
export function onSummaryLineChanged(fn: (path: string) => void): () => void {
  gistListeners.add(fn);
  return () => gistListeners.delete(fn);
}
function gistChanged(path: string): void {
  for (const fn of gistListeners) {
    try {
      fn(path);
    } catch (err) {
      console.error("[sessions] summary-line listener failed", err);
    }
  }
}

/** Session-file syscalls of the listing's own reads (tests, measurement): stats of a file it may
    summarize, and opens of one it reads. The align and worker scans keep their own. */
export const listIo = { stats: 0, opens: 0 };
/** Readings of worker parents so far: one per listing, however many worker rows it has. */
export const workerParentReadings = () => workerSessions.parentReadings;
let fullSummaryCount = 0;
/** Full summaries built so far (tests): a poll that reads one field stays on the base summary. */
export const fullSummaries = () => fullSummaryCount;

async function summarize(path: string, resolveWindow?: WindowResolver): Promise<BaseSummary | null> {
  let st;
  try {
    listIo.stats++;
    st = await stat(path);
  } catch {
    return null;
  }
  const hit = cache.get(path);
  if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size) return stamped(hit, resolveWindow);
  // One read per file at a time: a caller that finds the same file (same stat) being read waits for that read.
  const key = `${path}\0${statKey(st)}`;
  let read = reading.get(key);
  if (!read) {
    read = readSummary(path, st, hit).finally(() => reading.delete(key));
    reading.set(key, read);
  }
  const entry = await read;
  return entry ? stamped(entry, resolveWindow) : null;
}

/** The reads of session files running now, by path and stat. */
const reading = new Map<string, Promise<CacheEntry | null>>();

/** One file read whole into its cache entry (stored), or null when it isn't a session. `hit`: what the cache held
    before, which a file that only grew resumes from. */
async function readSummary(path: string, st: { mtimeMs: number; size: number; birthtimeMs: number }, hit: CacheEntry | undefined): Promise<CacheEntry | null> {
  try {
    // One read of the file for the head, the tail window, the outline, the align and the worker marks
    // (server/session-scan.ts), each from where its last read stopped while the file only grew.
    listIo.opens++;
    const workerPrev = workerSessions.entries.get(path) ?? null;
    const scanned: FileScan | null = await scanSessionFile({
      path,
      size: st.size,
      prev: { outline: hit?.outline ?? null, align: hit?.align ?? null, worker: workerPrev, readiness: hit?.readiness ?? null },
      labels: keptLabels(),
      leanAlign: isOldFile(st.mtimeMs),
    });
    if (!scanned) return null;
    const { head, tail, outline: scan, align } = scanned;
    if (scanned.worker) workerSessions.adopt(path, scanned.worker, workerPrev);
    const h = head.header;
    const model = tail?.model ?? head.model;
    const outline = scan?.found ?? null;
    const ctx = tail?.context ?? null;
    const lastReply = tail?.reply ?? null;
    const ending: TailEnding = tail?.ending ?? {};
    // A workspace session (an org's baton or overseer file) is listed under the dir it opens in on
    // THIS host; its header keeps the dir of the host that created it (§app.organizations/portability).
    const hostCwd = extraSessionRoots().includes(dirname(path)) ? cwdOverride(path) : undefined;
    const cwd = hostCwd ?? (typeof h.cwd === "string" ? h.cwd : "");
    const parent = await existingParent(h.parentSession);
    // Remote sessions use local placeholders, never mount mappings.
    const remote = parseTargetCwd(cwd);
    const summary: BaseSummary = {
      id: h.id,
      path,
      cwd,
      title: head.title || "Untitled",
      createdAt: typeof h.timestamp === "string" ? h.timestamp : new Date(st.birthtimeMs || st.mtimeMs).toISOString(),
      lastActiveAt: new Date(st.mtimeMs).toISOString(),
      model,
      ...(outline ? { outlineNow: outline.now, outlineAt: outline.generatedAt, outlineTopics: outline.topics } : {}),
      ...(outline?.gist ? { outlineGist: outline.gist } : {}),
      ...(ctx ? { context: { tokens: ctx.tokens, window: null } } : {}),
      ...(parent ?? {}),
      ...(remote ? { target: remote.target, remoteCwd: remote.remoteCwd } : {}),
      ...(align.summary ? { align: align.summary } : {}),
      ...(align.open ? { alignOpen: align.open } : {}),
      ...(align.differencesCard ? { differencesCard: align.differencesCard } : {}),
      ...(profileField(head.profile) ? { profile: profileField(head.profile) } : {}),
      ...queueChatField(profileField(head.profile)),
      ...checkChatField(profileField(head.profile)),
    };
    const entry: CacheEntry = {
      mtimeMs: st.mtimeMs,
      size: st.size,
      summary,
      contextModel: ctx?.model ?? null,
      outline: scan,
      lastReply,
      ending,
      marked: head.overseer,
      align: isOldFile(st.mtimeMs) ? leanAlignScan(align) : align,
      zeroInput: st.size <= MAX_HEAD && !head.input,
      ...(scanned.readiness ? { readiness: { size: scanned.readiness.size, mtimeMs: st.mtimeMs, found: scanned.readiness.found } } : {}),
    };
    storeEntry(path, entry);
    if (summary.outlineGist && summary.outlineGist !== hit?.summary.outlineGist) gistChanged(path);
    return entry;
  } catch {
    return null;
  }
}

/** The file's merge-queue mark, from its base summary: the file is read only when the cache can't answer. */
export async function isQuietAt(path: string): Promise<boolean> {
  const s = await summarize(path);
  return !!s && isQuietChat(s);
}
export async function queueChatOf(path: string): Promise<SessionSummary["queueChat"]> {
  return (await summarize(path))?.queueChat;
}

function liveField(l: LiveRecord | undefined): SessionSummary["live"] {
  return l ? { pid: l.pid, status: l.status, ...(l.workers ? { workers: l.workers } : {}) } : null;
}

/**
 * The outline broadcast a row is overlaid with: a foreign writer's (a TUI, another server) when
 * its record carries one, else this server's own, for a chat it hosts. `readLive` leaves our own
 * records out, because they never mean somebody else holds the file, so without this a hosted
 * chat's row had only the file's tail to go on while its thread's Current goal strip read this same
 * record (getSessionInsight, `includeOwn`).
 */
function liveOutline(l: LiveRecord | undefined, own: RawLiveRecord | undefined): unknown {
  return l?.outline ?? own?.rec?.presence?.outline;
}

/** A live outline broadcast (liveOutline) can be newer than the file's last `topic-outline` entry
 *  (insights' overlayOutline, reduced to the summary line + topic count): prefer it when it's at
 *  least as new. The broadcast's `topics` is an array of heading strings, so its length is the
 *  count; a broadcast without that array leaves the file's count alone. */
function outlineOverlay(s: BaseSummary, outline: unknown): { outlineNow?: string; outlineGist?: string; outlineAt?: number; outlineTopics?: number } {
  if (!outline || typeof outline !== "object") return {};
  const o = outline as { now?: unknown; overall?: unknown; generatedAt?: unknown; topics?: unknown };
  if (typeof o.now !== "string" || !o.now.trim()) return {};
  const at = typeof o.generatedAt === "number" && Number.isFinite(o.generatedAt) ? o.generatedAt : 0;
  if (s.outlineAt !== undefined && at < s.outlineAt) return {};
  const now = summaryLine(o.now);
  if (!now) return {};
  // `overall` only rides the broadcast under `shareWithSessions: "summary"`; without it the file's
  // gist stands (a stale purpose still beats a fresh process update).
  const gist = typeof o.overall === "string" ? summaryLine(o.overall) : "";
  return {
    outlineNow: now,
    ...(gist ? { outlineGist: gist } : {}),
    outlineAt: Math.max(at, s.outlineAt ?? 0),
    ...(Array.isArray(o.topics) ? { outlineTopics: o.topics.filter((t) => typeof t === "string").length } : {}),
  };
}

/**
 * The user's own title for a session, laid over the derived one (server/session-titles.ts). The
 * ORIGINAL — the first user message, which is what the file says — rides along as `originalTitle`
 * whenever an override is showing, so a reader can still tell which session this is and clearing
 * the override has something to go back to. Applied here, at the two places a SessionSummary is
 * handed out, rather than in `summarize`: that result is cached per file mtime, and a rename
 * changes no byte of the file.
 */
function withTitle(s: BaseSummary, titles: Readonly<Record<string, StoredTitle>>): BaseSummary {
  const stored = titles[s.id];
  if (!stored) return s;
  // Who set it rides along even when the title equals the derived one: an explicit title is
  // explicit whatever it says, and the list's Name sessions button must not count that row.
  return stored.title !== s.title ? { ...s, title: stored.title, originalTitle: s.title, titleBy: stored.by } : { ...s, titleBy: stored.by };
}

/** A session's display title from what is already in memory (the cached summary and the titles
    as last read), with no read of its transcript beyond a chat Sova names itself, whose name comes from Sova's own
    small records (at most every 15 s, monitorFixedOf); undefined when the session was never summarized here. */
export function cachedTitleOf(path: string): string | undefined {
  // A chat Sova names itself reads that name even before its file was summarized here (kept 15 s: monitorFixedOf).
  const fixed = monitorFixedOf(path);
  if (fixed) return fixed.title;
  const hit = cache.get(path);
  return hit ? withTitle(hit.summary, memoSessionTitleRecords()).title : undefined;
}

/** A session's display title as the list shows it (its stored title, else its name or first message,
    else "Untitled"), reading the file when its summary is not cached or is stale; undefined when the
    file is not a session. */
export async function displayTitleOf(path: string): Promise<string | undefined> {
  const s = await summarize(path).catch(() => null);
  if (!s) return undefined;
  return fixedNameOf(fixedFactsOfPath(path))?.name ?? withTitle(s, memoSessionTitleRecords()).title;
}

/** ms epoch of a session's last assistant reply, from the cached tail read; undefined when unknown. */
export function lastReplyAtOf(path: string): number | undefined {
  return cache.get(path)?.lastReply?.at;
}

/** A session's last finished reply, from the cached tail read; undefined when unknown. */
export function lastReplyOf(path: string): LastReply | undefined {
  return cache.get(path)?.lastReply ?? undefined;
}

/** How the session ended, as the list's cache read it from the file's tail (no read here); undefined
    while the file isn't cached. */
export function endingOf(path: string): TailEnding | undefined {
  return cache.get(path)?.ending;
}

/**
 * The attention overlay of one row: the live record's activity (a TUI's, else this server's own
 * runtime's), the hosted chat's live-pending dialogs, and the seen store's stamp, unread dot and
 * turn-error mark. Never part of the cached summary: every input changes without the file changing.
 */
function attentionFields(
  s: BaseSummary,
  l: LiveRecord | undefined,
  own: RawLiveRecord | undefined,
  seen: Record<string, number>,
): Pick<SessionSummary, "activity" | "pendingDialogs" | "seenAt" | "unread" | "turnError"> {
  const a = l?.activity ?? activityOf(own?.rec);
  const dialogs = pendingDialogCount(s.path);
  const seenAt = seen[s.id];
  const lastReply = cache.get(s.path)?.lastReply ?? undefined;
  const running = isSessionBusy(s.path) || a?.state === "working";
  const viewing = isViewing(s.id);
  const unread = isUnread({ seenAt, lastReplyAt: lastReply?.at, viewing, running });
  const turnError = turnErrorShows({ seenAt, lastReply, viewing, running });
  return {
    ...(a ? { activity: { state: a.state, ...(a.since ? { since: a.since } : {}), ...(a.error ? { error: a.error } : {}) } } : {}),
    ...(dialogs > 0 ? { pendingDialogs: dialogs } : {}),
    ...(seenAt !== undefined ? { seenAt } : {}),
    ...(unread ? { unread: true as const } : {}),
    ...(turnError && lastReply ? { turnError: lastReply.error ? { message: lastReply.error, ...(lastReply.provider ? { provider: lastReply.provider } : {}) } : {} } : {}),
  };
}

/**
 * The decision overlays of one row (Settings → Decisions): attention signals and worker checks
 * from signals.json, present only while they should show (signals-store.ts), and the session's
 * tags. Like attentionFields, never part of the cached summary: the stores change, the file doesn't.
 */
function decisionFields(
  s: BaseSummary,
  l: LiveRecord | undefined,
  own: RawLiveRecord | undefined,
  seen: Record<string, number>,
  attention: boolean,
  /** One listing pass's reads of the tag and signal stores, shared by its rows. */
  reads?: { tags: (id: string) => SessionTags | undefined; signals: SignalsFile },
): Pick<SessionSummary, "signals" | "workerSignals" | "tags"> {
  const tags = reads ? reads.tags(s.id) : tagsFor(s.id);
  if (!attention) return tags ? { tags } : {};
  const data = reads?.signals ?? readSignals();
  const ctx = { enabled: true, seenAt: seen[s.id], viewing: isViewing(s.id) };
  const running = isSessionBusy(s.path) || (l?.activity ?? activityOf(own?.rec))?.state === "working";
  // An open offer card asks the user too (§app.decisions/asks-user, §chat.offers/card).
  const signals = withOpenOffer(s.id, signalsOverlay(s.id, { ...ctx, running, optionalCard: !!s.differencesCard?.noReplySince }, data), running);
  return {
    ...(signals ? { signals } : {}),
    ...(tags ? { tags } : {}),
  };
}

/**
 * The one async overlay of a finished row: a project overseer's count of unseen replies
 * (`unreadReplies`, §app.overseer/seen), on its current conversation only and only while `unread`
 * is set. The list and every single-row refresh both end here, so a row never loses its count on a
 * refresh. Each project's counter is kept between reads (server/project-overseer-unread), shared
 * with the project overseer page: a rebuild re-reads only what the file gained.
 */
async function withUnreadReplies(row: SessionSummary): Promise<SessionSummary> {
  const projectId = row.unread ? row.projectOverseer?.projectId : undefined;
  if (!projectId) return row;
  try {
    if (readPoState({ projectId })?.current !== row.id) return row;
    return { ...row, unreadReplies: await projectOverseerUnread(projectId, row.path, row.seenAt) };
  } catch {
    // An unreadable state or file: the count is unknown, and absent says so.
    return row;
  }
}

/** How long a finished listing serves further callers, from its build's start (§app.session-list/listing-reuse). */
export const LIST_REUSE_MS = 1_000;
type Listing = {
  generation: number;
  /** heardGeneration() and the file watch's run at the start: a kept list needs both unchanged. */
  heard: number;
  watch: number;
  startedAt: number;
  stamp: number;
  built: Promise<{ rows: SessionSummary[]; files: string[] }>;
  /** Its rows, once built. */
  done?: SessionSummary[];
  /** A page's build (listSessionsAfresh): every row built, none kept from a build before it. */
  afresh?: boolean;
  /** When a hand-out of it, kept, last set off readiness's due reads: at most once per LIST_REUSE_MS. */
  dueAt?: number;
};
let listing: Listing | null = null;
/** The rows of the newest listing that finished, however old: for a reader that needs only what rarely changes. */
let lastListed: SessionSummary[] | null = null;

/** The newest finished listing's rows, with no build started (null before the first one finishes). For a reader that
    needs only what rarely changes and is told otherwise when it does (the merge queue's own chats, owners.ts
    queueMadeNow): never for anything a row's freshness matters to. */
export function lastListedSessions(): readonly SessionSummary[] | null {
  return lastListed;
}
/** One more per build started, of either kind: a higher stamp is a build that started later. */
let listStamp = 0;

/** What a build is asked for, weakest first: the feed's tracked build (only what a watch named), a listing (every
    folder read and every file stat'ed, rows kept while their inputs stand), a page's afresh listing (every row built). */
type BuildKind = "tracked" | "full" | "afresh";
const KIND_RANK: Record<BuildKind, number> = { tracked: 0, full: 1, afresh: 2 };
/** A build's answer: its listing (null for a tracked build, which never stands in for a listing), rows and file set. */
type BuildOut = { listing: Listing | null; rows: SessionSummary[]; files: string[] | null };
interface QueuedBuild {
  kind: BuildKind;
  out: Promise<BuildOut>;
  resolve: (o: BuildOut) => void;
  reject: (err: unknown) => void;
}
/**
 * The one build slot (§app.session-list/listing-reuse): listings, page loads and the feed's tracked builds never run
 * side by side. At most one runs, and every ask that can't share it waits for ONE follow-up, started when it ends
 * and shared by them all, of the strongest kind any of them asked for. A slow start therefore costs at most two
 * builds however many pages, retries and screens ask meanwhile.
 */
let buildRunning: Promise<BuildOut> | null = null;
let buildNext: QueuedBuild | null = null;
/** Builds running and waiting now (tests, measurement): never more than 2. */
export const buildSlots = (): number => (buildRunning ? 1 : 0) + (buildNext ? 1 : 0);

function requestBuild(kind: BuildKind): Promise<BuildOut> {
  if (!buildRunning) return startBuild(kind);
  const next = buildNext;
  if (next) {
    if (KIND_RANK[kind] > KIND_RANK[next.kind]) next.kind = kind;
    return next.out;
  }
  let resolve!: QueuedBuild["resolve"];
  let reject!: QueuedBuild["reject"];
  const out = new Promise<BuildOut>((a, b) => {
    resolve = a;
    reject = b;
  });
  buildNext = { kind, out, resolve, reject };
  return out;
}

function startBuild(kind: BuildKind): Promise<BuildOut> {
  let run: Promise<BuildOut>;
  try {
    run = runBuild(kind);
  } catch (err) {
    run = Promise.reject(err);
  }
  buildRunning = run;
  const settle = () => {
    if (buildRunning === run) buildRunning = null;
    const next = buildNext;
    buildNext = null;
    if (next) startBuild(next.kind).then(next.resolve, next.reject);
  };
  run.then(settle, settle);
  return run;
}

function runBuild(kind: BuildKind): Promise<BuildOut> {
  if (kind === "tracked" && tracker.active > 0) return buildTracked().then((rows) => ({ listing: null, rows, files: null }));
  const mine = startListing(kind === "afresh");
  return mine.built.then((b) => ({ listing: mine, rows: b.rows, files: b.files }));
}

/** A listing started now: what listSessions hands out while it stands. */
function startListing(afresh: boolean): Listing {
  const mine: Listing = {
    generation: listGeneration(),
    heard: heardGeneration(),
    watch: tracker.run,
    startedAt: Date.now(),
    stamp: ++listStamp,
    ...(afresh ? { afresh: true } : {}),
    built: buildSessions(afresh ? { allRows: true } : undefined),
  };
  listing = mine;
  listStats.listed++;
  void mine.built.then((b) => {
    mine.done = b.rows;
    lastListed = b.rows;
  }, () => {});
  mine.built.catch(() => {
    if (listing === mine) listing = null;
  });
  return mine;
}

/** All sessions, newest activity first, with fresh live presence merged in. Callers share a build
    that is running or started less than LIST_REUSE_MS ago, unless something in this process changed
    since it started (server/list-generation.ts). While the session folders are watched, a finished
    list is kept past that until anything bumps or makes the session feed compare, for at most
    KEEP_UNHEARD_MS (handOut); a build keeps each row whose inputs stand.
    Each caller gets its own array; rows are shared and never mutated. */
export function listSessions(): Promise<SessionSummary[]> {
  const now = Date.now();
  let l = handOut(now);
  if (l && now - l.startedAt >= LIST_REUSE_MS) {
    keptStats.kept++;
    // What a build would set off: a readiness read due by age or by its trees' Git stamps. Once per
    // LIST_REUSE_MS at most, as builds came: a burst of one-chat lookups is one pass, not one each.
    if (l.dueAt === undefined || now - l.dueAt >= LIST_REUSE_MS || now < l.dueAt) {
      l.dueAt = now;
      if (l.done) readinessDueKept(l.done);
      else void l.built.then((b) => readinessDueKept(b.rows)).catch(() => {});
    }
  }
  if (!l) return requestBuild("full").then((o) => [...o.rows]);
  return l.built.then((b) => [...b.rows]);
}

/**
 * The list a window loading reads (GET /api/sessions): always a build of its own, every folder and
 * file read, never a kept list nor a build started before it, so a refresh shows a change no watch
 * heard at once. Callers after it within the second share it, as any build. While another build
 * runs it waits for the one follow-up every ask meanwhile shares, which starts after it arrived.
 */
export function listSessionsAfresh(arrivedAt = Date.now()): Promise<SessionSummary[]> {
  // Another page's afresh build that started at or after this request arrived holds everything
  // this one would: shared, as callers within a second always shared one.
  const l = listing;
  if (l?.afresh && l.startedAt >= arrivedAt && l.generation === listGeneration()) return l.built.then((b) => [...b.rows]);
  return requestBuild("afresh").then((o) => [...o.rows]);
}

/**
 * How long a finished listing is handed out while the folders are watched and nothing was heard (handOut): the
 * longest a caller other than the feed reads a list without a build of its own, which then keeps every row whose
 * inputs stand (buildSessionsNow). It no longer ages rows: a change no event tells of is found by its stat (the row
 * stores' files, the session files), never by building every row again on a clock.
 */
export const KEEP_UNHEARD_MS = idlePeriod(60_000);

/** Store files a row reads, by name under the state root. This process's own writes name the rows they change
    (list-generation sessionIdsChanged, ownStoreWrite) or bump every row (sessionsChanged); a stamp this process
    doesn't know is another process's write, and every row is built again. */
const ROW_STORES = [
  "archived-sessions.json",
  "scratch-sessions.json",
  "session-titles.json",
  "seen.json",
  "drafts.json",
  "session-groups.json",
  "session-tags.json",
  "signals.json",
  "sova-chat-names.json",
  "decisions.json",
  "orgs.json",
  "overseer-state.json",
  "web-sessions.json",
  "preview-kept.json",
];
/** A store read through a short read cache (seen, tags, signals: 1 s) may answer from before another process's write
    this recent: a stamp that young is never taken as known, and every row is built again until it settles. */
const STORE_SETTLE_MS = 2_000;
let unsettled = 0;

/**
 * Whether another process wrote a row store since this one last knew it (by its own write or a settled read), and the
 * stamps to take as known once the build that read them is done (storeStampSeen). A store just written, by anyone, is
 * read again until it settles.
 *
 * What no stat here can see, so a row reads it only through an event of this process: in-memory state (held chats,
 * busy, dialogs, viewers, readiness and merge-queue answers, the model runtime's windows) and a store another process
 * writes without moving its file's (mtime, size) (none known). A chat home's own records, written by another process,
 * move homesGeneration (outsideRest).
 */
function storesMoved(now = Date.now()): { moved: string | null; seen: [string, string][] } {
  const root = stateRoot();
  const seen: [string, string][] = [];
  let moved: string | null = null;
  for (const name of ROW_STORES) {
    const file = join(root, name);
    const stamp = statStamp(file);
    if (stamp === knownStoreStamp(file)) continue;
    const mtime = stamp === "-" ? 0 : Number(stamp.slice(0, stamp.indexOf(":")));
    if (stamp !== "-" && now - mtime < STORE_SETTLE_MS) {
      moved = `unsettled ${++unsettled}`;
      continue;
    }
    moved ??= name;
    seen.push([file, stamp]);
  }
  return { moved, seen };
}

/**
 * What else a row reads from outside this process, as one comparable string: each chat's background-jobs folder (job
 * records are written whole, so a folder's mtime moves with each), whether a model runtime answers context windows,
 * and the chat homes' records as another process left them (homesGeneration).
 */
function outsideRest(runtime: boolean, jobs: JobCounts): string {
  return [runtime ? "rt" : "-", `homes ${homesGeneration()}`, jobs.stamp ?? ""].join("\n");
}

function statSafe(p: string): { mtimeMs: number; size: number } | null {
  try {
    return statSync(p);
  } catch {
    return null;
  }
}

/** What a row reads of its file's live records (readLive's and this server's own), "" for none. */
function liveKeyOf(l: LiveRecord | undefined, own: RawLiveRecord | undefined): string {
  if (!l && !own) return "";
  return JSON.stringify([l ?? null, own ? [activityOf(own.rec) ?? null, workerCountsOf(own.rec) ?? null, own.rec?.presence?.outline ?? null] : null]);
}

function liveKeys(live: Map<string, LiveRecord>, own: Map<string, RawLiveRecord>): Map<string, string> {
  const out = new Map<string, string>();
  for (const p of new Set([...live.keys(), ...own.keys()])) out.set(p, liveKeyOf(live.get(p), own.get(p)));
  return out;
}

/** What one build read, for the next one to compare (row reuse in buildSessionsNow). */
interface BuildMark {
  /** storesGeneration() and rowChangeSeq() at the build's start. */
  stores: number;
  rowSeq: number;
  /** outsideRest at the build's start. */
  outside: string;
  /** Each listed file's (mtime, size) as its row was read. */
  files: Map<string, string>;
  live: Map<string, string>;
  parents: WorkerParents;
  workers: ReadonlySet<string>;
}
let lastMark: BuildMark | null = null;

const statKey = (st: { mtimeMs: number; size: number } | null | undefined): string => (st ? `${st.mtimeMs}:${st.size}` : "-");

/** Listings answered by a kept listing (tests, measurement). */
export const keptStats = { kept: 0, rowsKept: 0, rowsBuilt: 0, misses: {} as Record<string, number> };

/** The listing listSessions hands out now without starting a build, or null. */
function handOut(now = Date.now()): Listing | null {
  const l = listing;
  if (!l || l.generation !== listGeneration() || now < l.startedAt) return null;
  if (now - l.startedAt < LIST_REUSE_MS) return l;
  // Kept: the folders were watched all along (one watch run, still on) and nothing was heard since
  // the build started. Unwatched, a change made outside this server can't be heard: 1 s, as before.
  return tracker.active > 0 && l.watch === tracker.run && l.heard === heardGeneration() && now - l.startedAt < KEEP_UNHEARD_MS ? l : null;
}

/** The last listing's rows by path (buildSessions hands an unchanged row out as the same object). */
let lastRows = new Map<string, SessionSummary>();

/** The last listing's rows by path, as built (no read): what the project cards' glance joins the monitor's sessions to. */
export const lastListedRows = (): ReadonlyMap<string, SessionSummary> => lastRows;


/**
 * The row `listSessions().find((s) => s.id === id)` gives, built alone (§app.session-list/listing-reuse
 * "One chat is looked up alone"): a list listSessions would hand out now is read; otherwise the chat's
 * file is found (the id index, else by the id in the file names, a folder listing and no row built)
 * and only its row is built, by the list's own row code (rowFor), with the same fields. Only an id two
 * files share, or a file whose header names another id, still takes a whole listing.
 */
export async function listedSession(id: string): Promise<SessionSummary | undefined> {
  // A compressed chat read through its copy, inside the read that reads it (server/archive-compress/view.ts).
  const viewed = viewConversation(id);
  if (viewed) return (await getSessionSummary(viewed)) ?? undefined;
  const listed = (): Promise<SessionSummary | undefined> => listSessions().then((all) => all.find((s) => s.id === id));
  if (handOut() || sharedIds().has(id)) return listed();
  let path = indexedSessionPaths().get(id);
  if (path && !listedPlace(path)) path = undefined;
  path ??= (await listSessionFiles()).find((p) => idOf(p) === id);
  if (!path) return undefined;
  const row = await listedRowOf(path);
  // None: gone, or a husk the list leaves out.
  if (!row) return undefined;
  return row.id === id ? row : listed();
}

/** The same by file path: the row `listSessions().find((s) => s.path === path)` gives. */
export async function listedSessionAt(path: string): Promise<SessionSummary | undefined> {
  const v = currentView();
  if (v && path === v.conversation) return (await getSessionSummary(path)) ?? undefined;
  if (handOut()) return listSessions().then((all) => all.find((s) => s.path === path));
  if (!listedPlace(path)) return undefined;
  return (await listedRowOf(path)) ?? undefined;
}

/** A session file's path for `id`, as a listing would find it, with no row built: the id index,
    else the id in the file names. Undefined when no listed file has it. */
export async function sessionPathOfId(id: string): Promise<string | undefined> {
  const viewed = viewConversation(id);
  if (viewed) return viewed;
  const hit = indexedSessionPaths().get(id);
  if (hit && listedPlace(hit) && existsSafe(hit)) return hit;
  return (await listSessionFiles()).find((p) => idOf(p) === id);
}

/** Whether a listing lists `path` (listSessionFiles' places): a real `.jsonl` file in the sessions
    folder, one folder below it (not the live records'), an extra session root, or a chat home's `sessions/`. */
function listedPlace(path: string): boolean {
  if (!path.endsWith(".jsonl")) return false;
  const dir = dirname(path);
  const placed =
    dir === SESSIONS_DIR || (dirname(dir) === SESSIONS_DIR && dir !== LIVE_DIR) || extraSessionRoots().includes(dir) || (isHomeSessionFile(path) && hasHome(homeIdOfPath(path)!));
  if (!placed) return false;
  try {
    return lstatSync(path).isFile();
  } catch {
    return false;
  }
}

function existsSafe(p: string): boolean {
  try {
    return statSync(p).isFile();
  } catch {
    return false;
  }
}

/** Ids more than one cached file carries (`indexedSessionPaths` answers one of them; the list's order picks another). */
let shared: { index: ReadonlyMap<string, string>; ids: Set<string> } | null = null;
function sharedIds(): ReadonlySet<string> {
  const index = indexedSessionPaths();
  if (shared?.index === index) return shared.ids;
  const seen = new Set<string>();
  const ids = new Set<string>();
  for (const entry of cache.values()) {
    const id = entry.summary.id;
    if (seen.has(id)) ids.add(id);
    else seen.add(id);
  }
  shared = { index, ids };
  return ids;
}

/** One listed file's row, built as buildSessionsNow builds it; null when the file is gone or the list leaves it out. */
async function listedRowOf(path: string): Promise<SessionSummary | null> {
  const s = await summarize(path, await windowResolver());
  if (!s) return null;
  const worker = await workerSessions.isWorker(s.path).catch(() => false);
  const row = await rowFor(s, rowReads(() => worker));
  if (!row) return null;
  const out = await withUnreadReplies(row);
  const prev = lastRows.get(path);
  return prev && sameValue(prev, out) ? prev : out;
}

/** Deep equality that also holds key order and undefined-valued keys: JSON- and deepStrictEqual-identical. */
function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!sameValue(a[i], b[i])) return false;
    return true;
  }
  if (Object.getPrototypeOf(a) !== Object.prototype || Object.getPrototypeOf(b) !== Object.prototype) return false;
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  for (let i = 0; i < ka.length; i++) {
    const k = ka[i]!;
    if (k !== kb[i] || !sameValue((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k])) return false;
  }
  return true;
}

/** How often the tracked listing reads every folder and stats every file anyway: the net for a
    change no watch event told of. */
export const SWEEP_MS = idlePeriod(5 * 60_000);
/** How often the tracked listing stats every file it knows (no folder read) and re-reads those whose
    mtime or size moved: the net for a write whose watch event was lost (Bun's watch drops a second
    event that follows the first within a few ms), at the feed's safety-net pace. */
export const STAT_SWEEP_MS = idlePeriod(60_000);

/**
 * The session feed's file tracker: while a watch reports which session files changed
 * (server/session-feed-watch.ts `files`), the feed's listing (listSessionsTracked) reuses the last
 * file set and cached summaries and reads only the files named since its last build. `all`: the
 * watch could not say (or nothing is known yet), so the next build reads every folder.
 */
const tracker = { run: 0, connects: 0, active: 0, all: true, dirty: new Set<string>(), files: null as string[] | null, sweptAt: 0, statAt: 0, listed: 0 };

/** Start tracking (the feed's watch starts it with itself); returns the note sink and its stop. */
export function trackSessionFiles(): { note: (path: string | null) => void; stop: () => void } {
  // A new watch run: what changed while nothing watched was never heard, so no list kept from before stands.
  if (tracker.active++ === 0) tracker.run++;
  let stopped = false;
  return {
    note: (path) => {
      if (stopped) return;
      if (path === null) tracker.all = true;
      else {
        tracker.dirty.add(path);
        // A homed conversation the watch saw: its home's folder is read at the next full build too.
        noteHomeSessionPath(path);
      }
    },
    stop: () => {
      if (stopped) return;
      stopped = true;
      if (--tracker.active === 0) {
        // Untracked time is unseen time: the next tracked build starts from a full read.
        tracker.all = true;
        tracker.files = null;
        tracker.dirty.clear();
      }
    },
  };
}

/** Builds the tracked listing has run, and how many were full (tests, measurement). */
export const trackedStats = { builds: 0, full: 0, statSweeps: 0, lastDirty: 0, joined: 0 };

/** Which builds the feed's listing has read, against which have started: a signal heard at `now()`
    is in a list only when `listed()` came out higher. With no tracker the feed's list is listSessions,
    joining nothing of its own accord: nothing to compare. */
export const listStamps = {
  now: (): number => listStamp,
  listed: (): number => (tracker.active > 0 ? tracker.listed : Infinity),
};

/**
 * listSessions for the session feed: the same rows (a full build gives the same list), but while a
 * tracker runs only the files a watch named since the last build are stat'ed and read; every other
 * file's cached summary stands. A full build runs when nothing is known yet, when the watch could
 * not say what changed, and at least every SWEEP_MS; every STAT_SWEEP_MS each known file is
 * stat'ed and re-read only if it moved. Without a tracker it is listSessions. Builds
 * run one at a time.
 *
 * `join`: a listSessions build that started within LIST_REUSE_MS and later than the last list read
 * here stands in for a build of this one's own. It read every file, so it holds whatever a tracked
 * build would have, up to its own start; the caller compares listStamps for what came after. Never
 * the other way: a tracked build skips what a watch never named, and listSessions promises more.
 */
export function listSessionsTracked(opts: { join?: boolean } = {}): Promise<SessionSummary[]> {
  if (tracker.active === 0) return listSessions();
  const shared = opts.join ? joinableListing() : null;
  if (shared) return joinListing(shared);
  return ownTrackedBuild();
}

/** A tracked build in the one build slot; when the follow-up it waited for came out a listing (a page or
    listSessions asked for more meanwhile), that listing is joined instead: it read every file. */
function ownTrackedBuild(): Promise<SessionSummary[]> {
  return requestBuild("tracked").then((o) => {
    if (!o.listing) return [...o.rows];
    if (o.listing.stamp > tracker.listed) tracker.listed = o.listing.stamp;
    trackedStats.joined++;
    if (tracker.active > 0 && o.files) tracker.files = o.files;
    return [...o.rows];
  });
}

function joinableListing(now = Date.now()): Listing | null {
  const l = listing;
  return l && l.stamp > tracker.listed && now >= l.startedAt && now - l.startedAt < LIST_REUSE_MS ? l : null;
}

async function joinListing(l: Listing): Promise<SessionSummary[]> {
  tracker.listed = l.stamp;
  trackedStats.joined++;
  let built: Awaited<Listing["built"]>;
  try {
    built = await l.built;
  } catch {
    return ownTrackedBuild();
  }
  // Its file set is the newest there is: the next tracked build starts from it, and what the watch
  // noted meanwhile stays dirty for that build, so a row can't leave with the next list.
  if (tracker.active > 0) tracker.files = built.files;
  return [...built.rows];
}

async function buildTracked(): Promise<SessionSummary[]> {
  const now = Date.now();
  tracker.listed = ++listStamp;
  trackedStats.builds++;
  // A new feed connection (a window loading) reads everything: a change no watch heard shows on a refresh.
  const connected = connectGeneration();
  const full = tracker.all || tracker.files === null || now - tracker.sweptAt >= SWEEP_MS || now < tracker.sweptAt || connected !== tracker.connects;
  tracker.connects = connected;
  // Taken before any await: what is noted during this build is the next build's.
  const dirty = tracker.dirty;
  tracker.dirty = new Set();
  if (full) {
    tracker.all = false;
    tracker.sweptAt = now;
    tracker.statAt = now;
    trackedStats.full++;
    try {
      const b = await buildSessions();
      if (tracker.active > 0) tracker.files = b.files;
      return b.rows;
    } catch (err) {
      tracker.all = true;
      throw err;
    }
  }
  try {
    if (now - tracker.statAt >= STAT_SWEEP_MS || now < tracker.statAt) {
      tracker.statAt = now;
      trackedStats.statSweeps++;
      await addMoved(tracker.files!, dirty);
    }
    trackedStats.lastDirty = dirty.size;
    const files = await trackedFiles(tracker.files!, dirty);
    const b = await buildSessions({ files, dirty });
    if (tracker.active > 0 && !tracker.all) tracker.files = b.files;
    return b.rows;
  } catch (err) {
    tracker.all = true;
    throw err;
  }
}

/**
 * A Chats folder move switched the homes folder (§app.chat-homes/chats-folder): every summary of a file under the old
 * one goes (its chats are listed from the new folder, once each), no listing held from before is handed out again,
 * and the next tracked build reads everything.
 */
export function forgetHomedSessions(oldRoot: string): number {
  let n = 0;
  for (const path of [...entries.keys()])
    if (path.startsWith(oldRoot + "/")) {
      dropEntry(path);
      n++;
    }
  for (const path of [...lastRows.keys()]) if (path.startsWith(oldRoot + "/")) lastRows.delete(path);
  listing = null;
  lastListed = null;
  tracker.all = true;
  tracker.files = null;
  tracker.dirty.clear();
  return n;
}

/** Adds to `dirty` each of `files` whose stat no longer matches its cached summary (or that has
    none, or is gone). */
async function addMoved(files: readonly string[], dirty: Set<string>): Promise<void> {
  await Promise.all(
    files.map(async (p) => {
      if (dirty.has(p)) return;
      listIo.stats++;
      const st = await stat(p).catch(() => null);
      const hit = cache.get(p);
      if (!st || !hit || hit.mtimeMs !== st.mtimeMs || hit.size !== st.size) dirty.add(p);
    }),
  );
}

/** The last file set with each named path added (a listable session file now) or dropped (gone,
    or no longer a plain file). Listed in listSessionFiles' places only: the watch reports only
    from the folders that lists. */
async function trackedFiles(prev: readonly string[], dirty: ReadonlySet<string>): Promise<string[]> {
  if (dirty.size === 0) return [...prev];
  const present = new Map<string, boolean>();
  await Promise.all(
    [...dirty].map(async (p) => {
      listIo.stats++;
      const st = await lstat(p).catch(() => null);
      present.set(p, !!st && st.isFile() && p.endsWith(".jsonl"));
    }),
  );
  const out = prev.filter((p) => present.get(p) !== false);
  const had = new Set(prev);
  for (const [p, there] of present) if (there && !had.has(p)) out.push(p);
  return out;
}

/** A clean file's summary (`dirty` names every file that may have changed): the cached one, with
    no stat; a file with none is read like any other. */
function summaryOf(path: string, resolveWindow: WindowResolver | undefined, dirty: ReadonlySet<string> | undefined): Promise<BaseSummary | null> {
  if (dirty && !dirty.has(path)) {
    const hit = cache.get(path);
    if (hit) return Promise.resolve(stamped(hit, resolveWindow));
  }
  return summarize(path, resolveWindow);
}

/** How many session files a listing reads at once: every file's
    buffers live together while it is read, so reading all of them at once held gigabytes. */
export const LIST_READ_LIMIT = 24;

/** `files` split by whether the session is archived (by the id in its file name), each part in the
    files' own order; `all` is the open ones, then the archived. */
function openFirst(files: readonly string[]): { open: string[]; archived: string[]; all: string[] } {
  const open: string[] = [];
  const archived: string[] = [];
  for (const f of files) (isArchived(idOf(f)) ? archived : open).push(f);
  return { open, archived, all: [...open, ...archived] };
}

/** Every file's summary, LIST_READ_LIMIT reads at a time: every open session's before any archived
    one's is started. */
async function summariesOf(files: { open: string[]; archived: string[] }, resolveWindow: WindowResolver | undefined, dirty: ReadonlySet<string> | undefined): Promise<(BaseSummary | null)[]> {
  const read = (p: string) => summaryOf(p, resolveWindow, dirty);
  const open = await mapLimit(files.open, LIST_READ_LIMIT, read);
  await listPhases.openRead?.();
  const archived = await mapLimit(files.archived, LIST_READ_LIMIT, read);
  return [...open, ...archived];
}

/** Test and measurement hooks into a listing's phases (unset in production). */
export const listPhases: { openRead?: () => void | Promise<void>; window?: () => WindowResolver | undefined } = {};

/** The husk check (isZeroInput) from the summary cache when it holds this file, else from the file. */
async function zeroInputOf(path: string): Promise<boolean> {
  const hit = cache.get(path);
  if (hit) return hit.zeroInput;
  listIo.stats++;
  const st = await stat(path).catch(() => null);
  return !!st && (await isZeroInput(path, st.size));
}

/** Listings built, of either kind (tests, measurement). */
export const listStats = { builds: 0, listed: 0 };

/** Every row. `files`: the file set to list (else every folder is read); `dirty`: the files that may
    have changed since the cached summaries were read (only those are stat'ed and read; without it
    every file is stat'ed). Returns the rows, the file set they came from and what the build read. */
function buildSessions(track?: { files?: string[]; dirty?: ReadonlySet<string>; allRows?: boolean }): Promise<{ rows: SessionSummary[]; files: string[]; mark: BuildMark }> {
  listStats.builds++;
  noteCall("list build");
  return opTrack("buildSessions", () => buildSessionsNow(track), (b) => b.rows.length);
}

/** What one listing pass reads besides the files, read once and shared by its rows (rowFor). */
interface RowReads {
  live: Map<string, LiveRecord>;
  own: Map<string, RawLiveRecord>;
  drafts: ReturnType<typeof readDrafts>;
  titles: ReturnType<typeof readSessionTitleRecords>;
  sovaNames: ReturnType<typeof readSovaChatNames>;
  groups: Record<string, string>;
  seen: Record<string, number>;
  attention: boolean;
  fields: ReturnType<typeof fieldLookup>;
  /** `signals` moves on as rows settle go-ahead asks (settleGoAsk): the next row reads what the last wrote. */
  stores: { tags: (id: string) => SessionTags | undefined; signals: SignalsFile };
  previewLabels: ReturnType<typeof keptLabels>;
  isWorker: (path: string) => boolean;
  parents: WorkerParents;
  /** Every chat's running background jobs, read once for the whole listing; none for a one-row build (its own folder is read). */
  jobs?: JobCounts["counts"];
}

function rowReads(isWorker: (path: string) => boolean, jobs?: JobCounts["counts"], scans: WorkerSessions = workerSessions): RowReads {
  // The stores are read once, when a row is first built: a build that keeps every row reads none.
  type Stores = Omit<RowReads, "live" | "own" | "isWorker" | "parents" | "jobs">;
  let stores: Stores | null = null;
  const read = (): Stores =>
    (stores ??= {
      drafts: readDrafts(),
      titles: readSessionTitleRecords(),
      sovaNames: readSovaChatNames(),
      groups: readAssignments(),
      seen: readSeen(),
      attention: readDecisionSettings().features.attention,
      fields: fieldLookup(),
      stores: { tags: tagsReader(), signals: readSignals() },
      // A kept preview link never reaches the list (§app.project-overseer/previews): a title or summary line
      // that holds one (the overseer saw it in its tool result) shows "[preview link]" in its place.
      previewLabels: keptLabels(),
    });
  return {
    live: readLive(),
    own: readOwnLiveRecords(),
    isWorker,
    jobs,
    parents: scans.parents(),
    get drafts() { return read().drafts; },
    get titles() { return read().titles; },
    get sovaNames() { return read().sovaNames; },
    get groups() { return read().groups; },
    get seen() { return read().seen; },
    get attention() { return read().attention; },
    get fields() { return read().fields; },
    get stores() { return read().stores; },
    get previewLabels() { return read().previewLabels; },
  };
}

/**
 * Each listed file's row as rowFor handed it to readiness, before settleGoAsk: readiness keys its
 * answer by that row (a settled go-ahead ask's turn included), so a row a listing keeps is handed
 * to readiness as this, exactly as a build of it would hand it, never as the settled row the list shows.
 */
const readinessRows = new Map<string, SessionSummary>();

/** When a row changes with no event at all (its signal going after GUESS_IDLE_MS): a build keeps it until then only. */
const rowExpiry = new Map<string, number>();

/** One timer, at the soonest row expiry still ahead: it names the rows due then, so a window's feed shows a signal
    going at its time (a build keeps a row only until its expiry), with no clock rebuilding every row meanwhile. */
let expiryTimer: { at: number; t: ReturnType<typeof setTimeout> } | null = null;
/** setTimeout's longest delay; a later expiry is re-armed when this one fires. */
const MAX_TIMER_MS = 2 ** 31 - 1;
function armExpiry(now = Date.now()): void {
  let next = Infinity;
  for (const at of rowExpiry.values()) if (at > now && at < next) next = at;
  if (expiryTimer && expiryTimer.at === next) return;
  if (expiryTimer) clearTimeout(expiryTimer.t);
  expiryTimer = null;
  if (next === Infinity) return;
  const t = setTimeout(() => {
    expiryTimer = null;
    const at = Date.now();
    for (const [path, due] of rowExpiry) if (due <= at) sessionRowChanged(path);
    armExpiry(at);
  }, Math.min(next - now, MAX_TIMER_MS));
  t.unref?.();
  expiryTimer = { at: next, t };
}

/** readinessDue for rows a listing keeps, each as its build handed it to readiness. */
function readinessDueKept(rows: readonly SessionSummary[]): void {
  readinessDue(rows.map((r) => readinessRows.get(r.path) ?? r));
}

/** Whether the file is a project's Setup chat, current or replaced (read only for an empty session). */
async function isSetupChat(path: string): Promise<boolean> {
  try {
    return (await import("./projects/setup-chat")).setupChatPaths().has(path);
  } catch {
    return false;
  }
}

/** One file's row as the list shows it, or null when the list leaves it out (an empty husk). */
async function rowFor(s: BaseSummary, r: RowReads): Promise<SessionSummary | null> {
  // Empty husks — no user message anywhere in the file — are never listed, so abandoned
  // new-session stubs don't clutter the archive. Hidden
  // only when the whole file was read: a first user message beyond the head cap never hides
  // a session. cleanupSessions("husks") still finds and deletes them by path.
  // Exception: a husk with a stored composer draft (text or images) is a new session the user
  // is writing in, not an abandoned stub, so it is listed as a draft row (draftPreview).
  const draft = r.drafts[s.id];
  const hasDraft = draftCounts(draft);
  let preview: string | undefined;
  // A baton or project overseer file is never a husk: a fresh baton held by the operator (or
  // waiting for its first link) needs them before anyone has written in it.
  const special = r.fields(s.path, s.id, s.cwd, cache.get(s.path)?.mtimeMs);
  if (s.title === "Untitled") {
    if (await zeroInputOf(s.path)) {
      // A husk waiting on a dialog (a command run in a new session) is waiting on the user: listed.
      // So is one that carries a profile: a One at a time profile counts from its pick, so the
      // session holding it must be somewhere the user can find it (§chat.profiles/singleton).
      // So is one showing a playbook's card: the card is where the user starts the chat's work.
      const card = runsOfChat(s.id)[0];
      // So is a project's Setup chat that opened quietly: its opening is where the user starts (§app.project-setup/opening).
      if (!hasDraft && !card && pendingDialogCount(s.path) === 0 && !special.baton && !special.projectOverseer && !s.profile && !(await isSetupChat(s.path))) return null;
      if (hasDraft) preview = draftPreview(redactPreviewLinks(draft.text), draft.attachments);
      else if (card) preview = `Playbook: ${card.playbook.title}`;
    }
  }
  const l = r.live.get(s.path);
  const ownRec = r.own.get(s.path);
  // The husk check above reads the DERIVED title on purpose: what keeps an empty session out of
  // the list is that nobody has written in it, which renaming it doesn't change.
  const fixed = fixedNameOf({ id: s.id, path: s.path, overseer: !!s.overseer, projectOverseer: special.projectOverseer, baton: !!special.baton, profile: s.profile, createdAt: s.createdAt }, r.sovaNames, r.titles);
  const row: SessionSummary = {
    ...withFixedName(withTitle(s, r.titles), fixed),
    ...outlineOverlay(s, liveOutline(l, ownRec)),
    live: liveField(l),
    workers: l?.workers ?? (ownRec ? workerCountsOf(ownRec.rec) : undefined),
    origin: isWebSession(s.id) ? "web" : "external",
    archived: isArchived(s.id),
    ...(isScratch(s.id) ? { scratch: true as const } : {}),
    ...(r.isWorker(s.path) ? { workerSession: true as const, ...workerOfField(s.path, r.parents) } : {}),
    ...(r.groups[s.id] !== undefined ? { groupId: r.groups[s.id] } : {}),
    busy: isSessionBusy(s.path),
    ...heldChatField(s.path),
    ...jobsField(s.id, s.path, r.jobs),
    ...attentionFields(s, l, ownRec, r.seen),
    ...decisionFields(s, l, ownRec, r.seen, r.attention, r.stores),
    ...(preview !== undefined ? { draftPreview: preview } : {}),
    ...(hasDraft ? { hasDraft: true as const } : {}),
    ...special,
  };
  // Merge readiness (§chat.worktrees/readiness): the last background answer; git is never awaited here.
  const readiness = readinessOverlay(row);
  // What readiness read this row as: before settleGoAsk drops a settled go-ahead ask, which its key reads.
  readinessRows.set(s.path, row);
  // The branches its chat's status row counts, each queue entry as the queue has it now (no Git here either).
  const branches = branchesOverlay(row);
  const withMerge = readiness || branches ? { ...row, ...(readiness ? { readiness } : {}), ...(branches ? { branches } : {}) } : row;
  // A signal goes on its own after GUESS_IDLE_MS (signalsOverlay): no build keeps this row past that.
  const stored = row.signals ? r.stores.signals.sessions[s.id] : undefined;
  if (stored) rowExpiry.set(s.path, stored.replyAt + GUESS_IDLE_MS);
  else rowExpiry.delete(s.path);
  // A go-ahead ask whose version landed is noted when first seen; one in the queue is hidden while the queue says so.
  const settled = settleGoAsk(withMerge, askTreesOf(withMerge), r.stores.signals);
  r.stores.signals = settled.data;
  return redactPreviewLinksDeep(settled.row, r.previewLabels);
}

async function buildSessionsNow(track?: { files?: string[]; dirty?: ReadonlySet<string>; allRows?: boolean }): Promise<{ rows: SessionSummary[]; files: string[]; mark: BuildMark }> {
  const startedAt = Date.now();
  // Rows told by event look for what moved with none first (a coding build's refs): what they find is this build's.
  if (tracker.active > 0) runRowSweeps();
  // Taken before anything is read: a change after it shows in the next build's comparison.
  const stores = storesGeneration();
  const rowSeq = rowChangeSeq();
  const files = track?.files ?? (await listSessionFiles());
  if (!track?.files) fullListBuilt();
  const resolveWindow = await windowResolver();
  // Every chat's job folder in one pass: the outside stamp compares them, and each built row reads its count.
  const jobs = runningJobCounts(undefined, startedAt);
  const outside = outsideRest(!!resolveWindow, jobs);
  const storeStamps = storesMoved(startedAt);
  // A member whose file is gone KEEPS its assignment, on purpose: the workspace's "This
  // session's file is gone" pane IS that assignment rendered (spec 14-workspaces "Gone from
  // disk"), and pruning here — on every listing pass — would race the pane's own Remove From
  // Group gesture, so the member would vanish silently instead of showing its state. Only
  // Archive cleanup prunes, and only the ids it deleted itself (cleanupSessions, below). The
  // batch prompt already answers a gone member with its own "missing" refusal code.
  const ordered = openFirst(files);
  // Summaries first: each file read for its summary also brings its worker marks (session-scan.ts), so the
  // worker refresh after it reads only the files no summary read.
  const results = await summariesOf(ordered, resolveWindow, track?.dirty);
  const workers = await workerSessionPaths(ordered.all, track?.dirty);
  const present = new Set(files);
  for (const k of cache.keys()) if (!present.has(k)) dropEntry(k);
  const reads = rowReads((p) => workers.has(p), jobs.counts);
  const live = liveKeys(reads.live, reads.own);
  const read = new Map<string, string>();
  // Each row's file as its summary was read: a stamp taken from the cache now could be a newer read
  // another caller made meanwhile, and keep a row built from the older one.
  for (const s of results) {
    const made = s && madeFrom.get(s);
    if (made) read.set(s.path, made);
  }
  // A row the last build made stands while nothing it reads has moved (§app.session-list/listing-reuse):
  // no bump but this server's session file writes and rows' own changes (by path or session id), the row stores
  // as this process knows them, the same job folders, chat homes and worker parents, and its own file, live records
  // and readiness as they were. No clock rebuilds every row: what moves with no event is found by its stat.
  // A project overseer's or baton's row, whose stores aren't compared, is built every time.
  // While nothing watches the folders no row is kept: every listing builds every row, as before.
  const prev = lastMark;
  const miss = !prev
    ? "first"
    : track?.allRows
      ? "afresh"
    : tracker.active === 0
      ? "unwatched"
    : prev.stores !== stores
      ? "stores"
      : storeStamps.moved !== null || prev.outside !== outside
        ? "outside"
        : prev.parents !== reads.parents
          ? "parents"
          : !sameSet(prev.workers, workers)
            ? "workers"
            : null;
  if (miss) keptStats.misses[miss] = (keptStats.misses[miss] ?? 0) + 1;
  const keepRows = !miss;
  const out: SessionSummary[] = [];
  const built = new Set<SessionSummary>();
  for (const s of results) {
    if (!s) continue;
    const old = keepRows ? lastRows.get(s.path) : undefined;
    if (
      old &&
      !old.projectOverseer &&
      !old.baton &&
      !rowChangedSince(s.path, prev!.rowSeq, s.id) &&
      // A coding session's merged mark is git's, read in the background as its row is built (build-merged.ts):
      // kept only once build-merged tells its changes by event (followRows), else built every time, as before.
      (old.project?.kind !== "coding" || rowsFollowed("coding")) &&
      startedAt < (rowExpiry.get(s.path) ?? Infinity) &&
      // A model list change moves a context window with no event: the file's summary has it now.
      (old.context?.window ?? null) === (s.context?.window ?? null) &&
      read.has(s.path) &&
      prev!.files.get(s.path) === read.get(s.path) &&
      (prev!.live.get(s.path) ?? "") === (live.get(s.path) ?? "")
    ) {
      out.push(old);
      continue;
    }
    const row = await rowFor(s, reads);
    if (row) {
      out.push(row);
      built.add(row);
    }
  }
  keptStats.rowsKept += out.length - built.size;
  keptStats.rowsBuilt += built.size;
  // What building a kept row would have set off: a readiness read due by age or Git stamps.
  readinessDueKept(out.filter((r) => !built.has(r)));
  pruneReadiness(out);
  for (const p of readinessRows.keys()) if (!present.has(p)) readinessRows.delete(p);
  for (const p of rowExpiry.keys()) if (!present.has(p)) rowExpiry.delete(p);
  armExpiry(startedAt);
  releaseOldScans();
  for (let i = 0; i < out.length; i++) if (built.has(out[i]!)) out[i] = await withUnreadReplies(out[i]!);
  // A row equal to the last listing's (same keys, in order, same values) is that object itself:
  // rows are shared and never mutated, and a reader that keys work by row (the session feed's
  // comparison) does it once per change instead of once per row per listing.
  for (let i = 0; i < out.length; i++) {
    const prevRow = lastRows.get(out[i]!.path);
    if (prevRow && prevRow !== out[i] && sameValue(prevRow, out[i])) out[i] = prevRow;
  }
  // Compressed chats (§app.session-list/archive-compression): the row each kept, never a read of
  // anything compressed. Its entry is the authority: a file of it still on disk (a compress cut short
  // before the original went) never shows as a second row.
  const packed = compressedRows();
  if (packed.size > 0) {
    for (let i = out.length - 1; i >= 0; i--) if (packed.has(out[i]!.path) || compressedAt(out[i]!.path)) out.splice(i, 1);
    for (const r of packed.values()) out.push(r);
  }
  // Moved chats (§app.transport/moved-row): their row carries where they went. One object per unchanged row.
  if (Object.keys(allMoved()).length) for (let i = 0; i < out.length; i++) out[i] = withMoved(out[i]!);
  const prevRows = lastRows;
  lastRows = new Map(out.map((r) => [r.path, r]));
  // The rows that are new or changed since the last listing: what the background passes read again.
  if (rowsBuiltSink) {
    const changed = out.filter((r) => prevRows.get(r.path) !== r);
    if (changed.length) rowsBuiltSink(changed);
  }
  const mark: BuildMark = { stores, rowSeq, outside, files: read, live, parents: reads.parents, workers };
  lastMark = mark;
  // Every row that reads them is built from these stamps now (no row was kept past a store that moved).
  for (const [file, stamp] of storeStamps.seen) storeStampSeen(file, stamp);
  out.sort(byActivity);
  // Every folder read and every file stat'ed: the saved copy's rows are done standing in (savedListing).
  if (!track?.files) savedVerified();
  return { rows: out, files, mark };
}

// ---- the saved copy (§app.session-list/saved-listing) ----------------------------------------------------------------

/** How often the saved copy is written while something in it changed. */
export const SAVE_EVERY_MS = idlePeriod(60_000);

const saved = {
  /** startSavedListing ran (the server): only then is anything loaded or saved. */
  enabled: false,
  started: null as Promise<void> | null,
  /** The loaded copy's files, for the rows that stand in until the first full build; null: none loaded, or done. */
  paths: null as string[] | null,
  /** A copy saved under another summary version: its entries feed the standing-in rows only, never the cache, and
      are what a save before the first full build writes back (minus what left). */
  stale: new Map<string, { entry: CacheEntry; rec: SavedRecord }>(),
  staleVersion: 0,
  /** That copy's worker scans, apart from the live ones (which read every file again): who is a worker and whose,
      for the standing-in rows, so a helper's chat never shows as a top-level row meanwhile. */
  staleWorkers: null as WorkerSessions | null,
  /** A full build has finished since the start. */
  verified: false,
  dirty: false,
  /** An entry left since the last save: written within moments, not at the minute. */
  removed: false,
  soon: null as ReturnType<typeof setTimeout> | null,
  timer: null as ReturnType<typeof setInterval> | null,
  memo: null as { generation: number; at: number; rows: Promise<SessionSummary[]> } | null,
};

/** A cache entry as the saved copy holds it: JSON, its outline mark as base64, its align scan lean. */
function encodeEntry(e: CacheEntry): unknown {
  return {
    ...e,
    outline: e.outline ? { ...e.outline, mark: e.outline.mark.toString("base64") } : null,
    align: e.align ? leanAlignScan(e.align) : null,
  };
}

const isObj = (v: unknown): v is Record<string, any> => !!v && typeof v === "object" && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** A saved record's cache entry for `path`, or null when it isn't one (any part of a damaged record drops it). */
function decodeEntry(path: string, raw: unknown): CacheEntry | null {
  if (!isObj(raw) || !isNum(raw.mtimeMs) || !isNum(raw.size) || typeof raw.zeroInput !== "boolean" || typeof raw.marked !== "boolean") return null;
  const s = raw.summary;
  if (!isObj(s) || typeof s.id !== "string" || s.path !== path || typeof s.title !== "string" || typeof s.lastActiveAt !== "string" || typeof s.createdAt !== "string" || typeof s.cwd !== "string") return null;
  if (!isObj(raw.ending)) return null;
  if (raw.lastReply !== null && !isObj(raw.lastReply)) return null;
  if (raw.contextModel !== null && typeof raw.contextModel !== "string") return null;
  let outline: OutlineScan | null = null;
  if (raw.outline !== null) {
    const o = raw.outline;
    if (!isObj(o) || !isNum(o.size) || !isNum(o.resume) || typeof o.mark !== "string" || (o.found !== null && !isObj(o.found))) return null;
    outline = { found: o.found as TailOutline | null, size: o.size, resume: o.resume, mark: Buffer.from(o.mark, "base64") };
  }
  let align: AlignScan | null = null;
  if (raw.align !== null && raw.align !== undefined) {
    const a = raw.align;
    if (!isObj(a) || !isNum(a.size) || typeof a.found !== "boolean") return null;
    const o = a.open;
    if (o !== undefined && !(isObj(o) && isNum(o.alignments) && isNum(o.questions))) return null;
    const d = a.differencesCard;
    if (d !== undefined && !(isObj(d) && isNum(d.questions))) return null;
    align = { size: a.size, found: a.found, summary: a.summary as AlignScan["summary"], ...(o ? { open: { alignments: o.alignments, questions: o.questions } } : {}), ...(d ? { differencesCard: d as AlignScan["differencesCard"] } : {}) };
  }
  // Merge readiness's marker answer: absent or unreadable is unknown (readiness searches the file as before).
  const r = raw.readiness;
  const readiness = isObj(r) && isNum(r.size) && isNum(r.mtimeMs) && typeof r.found === "boolean" ? { size: r.size, mtimeMs: r.mtimeMs, found: r.found } : undefined;
  return {
    ...(readiness ? { readiness } : {}),
    mtimeMs: raw.mtimeMs,
    size: raw.size,
    summary: s as BaseSummary,
    contextModel: raw.contextModel as string | null,
    outline,
    lastReply: raw.lastReply as LastReply | null,
    ending: raw.ending as TailEnding,
    marked: raw.marked,
    align,
    zeroInput: raw.zeroInput,
  };
}

/** A saved worker scan, or null when it isn't one. */
function decodeWorkerScan(raw: unknown): ScanEntry | null {
  if (!isObj(raw) || !isNum(raw.scanned) || !isNum(raw.size) || typeof raw.self !== "boolean" || !Array.isArray(raw.refs) || !raw.refs.every((r) => typeof r === "string")) return null;
  if (raw.names !== undefined && (!isObj(raw.names) || !Object.values(raw.names).every((n) => typeof n === "string"))) return null;
  return { scanned: raw.scanned, size: raw.size, self: raw.self, refs: [...raw.refs], ...(raw.names ? { names: { ...raw.names } } : {}) };
}

/** A saved merge readiness reading, or null when it isn't one (a full read then, as with none). */
function decodeReadiness(raw: unknown): SavedReadiness | null {
  if (!isObj(raw) || typeof raw.file !== "string" || !isNum(raw.size) || !isObj(raw.facts)) return null;
  const f = raw.facts;
  if (!Array.isArray(f.trees) || !Array.isArray(f.merges)) return null;
  return { file: raw.file, size: raw.size, facts: f as SavedReadiness["facts"] };
}

/** The parent a saved summary names, checked again (a restart always did: a parent deleted meanwhile goes). */
function withParentChecked(e: CacheEntry): CacheEntry {
  const s = e.summary;
  if (!s.parent || existsSync(s.parent)) return e;
  const { parent: _p, parentId: _id, ...rest } = s;
  return { ...e, summary: rest as BaseSummary };
}

/** A workspace session's cwd is this host's, resolved per read (cwdOverride): never saved. */
const savable = (path: string, extra: ReadonlySet<string>): boolean => !extra.has(dirname(path));

/**
 * Loads the saved copy into the summary cache and starts saving it (the server, once, at its start). A file whose stat
 * still matches its record is then never opened; one that only grew is read from where the record stopped. A copy
 * saved under another summary version stands in for the rows only, and every file is read again. A missing, damaged
 * or unknown copy loads nothing. Never throws.
 */
export function startSavedListing(): Promise<void> {
  if (saved.started) return saved.started;
  saved.enabled = true;
  saved.timer = setInterval(() => {
    if (saved.dirty) saveSummariesNow();
  }, SAVE_EVERY_MS);
  saved.timer.unref?.();
  saved.started = loadSaved().catch((err) => console.warn("[sessions] the saved list couldn't be loaded:", err instanceof Error ? err.message : String(err)));
  return saved.started;
}

async function loadSaved(): Promise<void> {
  const copy = await readSavedCopy();
  if (!copy || saved.verified) return;
  const same = copy.summaryVersion === SUMMARY_VERSION;
  const extra = new Set(extraSessionRoots());
  const paths: string[] = [];
  for (const [path, rec] of Object.entries(copy.files)) {
    if (!isObj(rec) || !savable(path, extra)) continue;
    const decoded = decodeEntry(path, rec.e);
    if (!decoded) continue;
    const entry = withParentChecked(decoded);
    paths.push(path);
    if (!same) {
      saved.stale.set(path, { entry, rec });
      const w = rec.w === undefined ? null : decodeWorkerScan(rec.w);
      if (w) (saved.staleWorkers ??= new WorkerSessions({ idOf: (p) => idOf(p) })).adopt(path, w, null);
      continue;
    }
    // A file a build already read since the start keeps that read.
    if (!entries.has(path)) storeEntry(path, entry, { unsaved: true });
    const w = rec.w === undefined ? null : decodeWorkerScan(rec.w);
    if (w && !workerSessions.entries.has(path)) workerSessions.adopt(path, w, null);
    const r = rec.r === undefined ? null : decodeReadiness(rec.r);
    if (r) restoreReadiness(path, r);
  }
  saved.staleVersion = copy.summaryVersion;
  // A copy with no row is no copy: an empty list never stands in for one still being read (Still loading shows).
  saved.paths = paths.length > 0 ? paths : null;
}

/** The first full build finished: the saved rows stand in no more, and the copy is brought up to it. */
function savedVerified(): void {
  if (saved.verified) return;
  saved.verified = true;
  saved.paths = null;
  saved.memo = null;
  const hadStale = saved.stale.size > 0;
  saved.stale.clear();
  saved.staleWorkers = null;
  if (hadStale) saved.dirty = true;
}

function savedDropped(): void {
  saved.dirty = true;
  saved.removed = true;
  if (!saved.enabled || saved.soon) return;
  saved.soon = setTimeout(() => {
    saved.soon = null;
    if (saved.removed) saveSummariesNow();
  }, 50);
}

/** A delete finished: the saved copy no longer holds what it dropped, on disk (§app.session-list/saved-listing). */
function flushSavedRemovals(): void {
  if (saved.enabled && saved.removed) saveSummariesNow();
}

/** The records the copy saves now. */
function savedRecords(): { files: Record<string, SavedRecord>; version: number } {
  const files: Record<string, SavedRecord> = {};
  // Before the first full build, a copy of another summary version is written back as it was, minus what left:
  // what this Sova read since is in the next save after that build.
  if (!saved.verified && saved.stale.size > 0) {
    for (const [path, s] of saved.stale) files[path] = s.rec;
    return { files, version: saved.staleVersion };
  }
  const extra = new Set(extraSessionRoots());
  for (const [path, e] of entries) {
    if (!savable(path, extra)) continue;
    const w = workerSessions.entries.get(path);
    const r = savedReadinessOf(path);
    files[path] = { e: encodeEntry(e), ...(w ? { w } : {}), ...(r ? { r } : {}) };
  }
  return { files, version: SUMMARY_VERSION };
}

/** Writes the saved copy now (the minute's save, a delete, the server's stop). False when nothing was written. */
export function saveSummariesNow(): boolean {
  if (!saved.enabled) return false;
  if (saved.soon) clearTimeout(saved.soon);
  saved.soon = null;
  try {
    const { files, version } = savedRecords();
    // Taken before the write: what changes during it is the next save's.
    saved.dirty = saved.removed = false;
    opTrack("saveSessionSummaries", () => writeSavedCopy(files, version));
    return true;
  } catch (err) {
    saved.dirty = true;
    console.warn("[sessions] the saved list couldn't be written:", err instanceof Error ? err.message : String(err));
    return false;
  }
}

/** The server stops: the copy is written when anything in it changed. */
export function saveSummariesOnStop(): void {
  if (saved.timer) clearInterval(saved.timer);
  saved.timer = null;
  if (saved.dirty) saveSummariesNow();
}

/** Whether the saved rows stand in now: a copy was loaded and no full build has finished since the start. */
export function savedListingStands(): boolean {
  return !saved.verified && saved.paths !== null;
}

/**
 * The rows from the saved copy (§app.session-list/saved-listing "Rows at once"), or null once a full build finished
 * since the start or when no copy was loaded. Built by the list's own row code from each file's saved summary, with
 * no file read or stat'ed: live, archived, renamed, grouped and attention marks are current; what comes from a
 * chat's own text is as last saved. Callers within LIST_REUSE_MS with nothing bumped share one.
 */
export async function savedListing(): Promise<SessionSummary[] | null> {
  if (saved.started) await saved.started;
  const paths = saved.paths;
  if (saved.verified || !paths) return null;
  const now = Date.now();
  const generation = listGeneration();
  const m = saved.memo;
  if (m && m.generation === generation && now >= m.at && now - m.at < LIST_REUSE_MS) return [...(await m.rows)];
  const rows = opTrack("savedListing", () => savedRows(paths), (r) => r.length);
  saved.memo = { generation, at: now, rows };
  rows.catch(() => {
    if (saved.memo?.rows === rows) saved.memo = null;
  });
  return [...(await rows)];
}

/** Listings answered from the saved copy (tests, measurement). */
export const savedListingStats = { built: 0 };

async function savedRows(paths: readonly string[]): Promise<SessionSummary[]> {
  savedListingStats.built++;
  const resolveWindow = await windowResolver();
  const jobs = runningJobCounts(undefined, Date.now());
  // A copy of another summary version: its own worker scans say who is a worker (the live ones are being read again).
  const scans = saved.staleWorkers ?? workerSessions;
  const workers = scans.flaggedAmong(paths);
  const reads = rowReads((p) => workers.has(p), jobs.counts, scans);
  const out: SessionSummary[] = [];
  for (const p of paths) {
    // A newer read of the file (the check under way) wins; a file deleted since the start is gone.
    const e = cache.get(p) ?? saved.stale.get(p)?.entry;
    if (!e) continue;
    const row = await rowFor(withWindow(e, resolveWindow), reads);
    if (row) out.push(await withUnreadReplies(row));
  }
  const packed = compressedRows();
  if (packed.size > 0) {
    for (let i = out.length - 1; i >= 0; i--) if (packed.has(out[i]!.path) || compressedAt(out[i]!.path)) out.splice(i, 1);
    for (const r of packed.values()) out.push(r);
  }
  if (Object.keys(allMoved()).length) for (let i = 0; i < out.length; i++) out[i] = withMoved(out[i]!);
  out.sort(byActivity);
  return out;
}

/** Tests: forget every summary, scan, listing and the saved copy's state, as a restarted server starts (its stores
    and the files on disk stay). */
export function restartListForTest(): void {
  entries.clear();
  idIndex = null;
  workerSessions.entries.clear();
  reading.clear();
  lastRows = new Map();
  lastMark = null;
  listing = null;
  lastListed = null;
  tracker.all = true;
  tracker.files = null;
  tracker.dirty.clear();
  resetSavedListingForTest();
}

/** Tests: forget the saved copy's state, as a fresh process would start. */
export function resetSavedListingForTest(): void {
  if (saved.timer) clearInterval(saved.timer);
  if (saved.soon) clearTimeout(saved.soon);
  Object.assign(saved, { enabled: false, started: null, paths: null, staleVersion: 0, staleWorkers: null, verified: false, dirty: false, removed: false, soon: null, timer: null, memo: null });
  saved.stale.clear();
}

const movedRows = new WeakMap<SessionSummary, SessionSummary>();
/** A row with its Moved mark, if it moved away; the same object for the same row and mark. */
function withMoved(row: SessionSummary): SessionSummary {
  const m = movedOf(row.id);
  if (!m) return row;
  const cached = movedRows.get(row);
  if (cached && cached.moved?.tid === m.tid && cached.moved.path === m.arrivedPath) return cached;
  const next: SessionSummary = { ...row, moved: { to: m.to, peer: m.peer, tid: m.tid, at: m.at, ...(m.arrivedPath ? { path: m.arrivedPath } : {}) } };
  movedRows.set(row, next);
  return next;
}

function sameSet<T>(a: ReadonlySet<T>, b: ReadonlySet<T>): boolean {
  if (a.size !== b.size) return false;
  for (const x of a) if (!b.has(x)) return false;
  return true;
}

/**
 * The model runtime as a window lookup, resolved ONCE per listing call. Best-effort: with no
 * auth configured (or in a test's throwaway agent dir) ModelRuntime.create() can fail, and then
 * every context gauge simply reports `window: null` instead of failing the listing.
 */
async function windowResolver(): Promise<WindowResolver | undefined> {
  if (listPhases.window) return listPhases.window();
  try {
    const runtime = await getModelRuntime();
    return (ref) => contextWindow(ref, runtime);
  } catch {
    return undefined;
  }
}

/** One summary. `resolveWindow` is optional on purpose: without it the context gauge has no
 *  window (tests and any caller that must not spin up a ModelRuntime). */
/** The stores a single-row summary reads besides its file, read once and shared by every row of
    one request (the Overseer's history, a batch of refreshes). */
export interface SummaryReads {
  live: Map<string, LiveRecord>;
  own: Map<string, RawLiveRecord>;
  groups: Record<string, string>;
  titles: ReturnType<typeof readSessionTitleRecords>;
  sovaNames: ReturnType<typeof readSovaChatNames>;
  seen: Record<string, number>;
  attention: boolean;
  fields: ReturnType<typeof fieldLookup>;
}

export function summaryReads(): SummaryReads {
  return {
    live: readLive(),
    own: readOwnLiveRecords(),
    groups: readAssignments(),
    titles: readSessionTitleRecords(),
    sovaNames: readSovaChatNames(),
    seen: readSeen(),
    attention: readDecisionSettings().features.attention,
    fields: fieldLookup(),
  };
}

export async function getSessionSummary(path: string, resolveWindow?: WindowResolver, reads?: SummaryReads): Promise<SessionSummary | null> {
  fullSummaryCount++;
  const s = await summarize(path, resolveWindow);
  if (!s) return null;
  const r = reads ?? summaryReads();
  const l = r.live.get(path);
  const ownRec = r.own.get(path);
  const groupId = r.groups[s.id];
  const worker = await workerSessions.isWorker(s.path).catch(() => false);
  const special = r.fields(s.path, s.id, s.cwd);
  const fixed = fixedNameOf({ id: s.id, path: s.path, overseer: !!s.overseer, projectOverseer: special.projectOverseer, baton: !!special.baton, profile: s.profile, createdAt: s.createdAt }, r.sovaNames, r.titles);
  const row: SessionSummary = {
    ...withFixedName(withTitle(s, r.titles), fixed),
    ...outlineOverlay(s, liveOutline(l, ownRec)),
    live: liveField(l),
    workers: l?.workers ?? (ownRec ? workerCountsOf(ownRec.rec) : undefined),
    origin: isWebSession(s.id) ? "web" : "external",
    archived: isArchived(s.id),
    ...(isScratch(s.id) ? { scratch: true as const } : {}),
    ...(worker ? { workerSession: true as const, ...workerOfField(s.path) } : {}),
    ...(groupId !== undefined ? { groupId } : {}),
    busy: isSessionBusy(s.path),
    ...heldChatField(s.path),
    ...jobsField(s.id, s.path),
    ...attentionFields(s, l, ownRec, r.seen),
    ...decisionFields(s, l, ownRec, r.seen, r.attention),
    ...special,
  };
  const readiness = readinessOverlay(row);
  const branches = branchesOverlay(row);
  const withMerge = readiness || branches ? { ...row, ...(readiness ? { readiness } : {}), ...(branches ? { branches } : {}) } : row;
  return withUnreadReplies(redactPreviewLinksDeep(settleGoAsk(withMerge, askTreesOf(withMerge)).row));
}

const archivedListeners = new Set<(sessionId: string) => void>();
/** Called with a session's id when it is archived, or deleted by cleanup: archiving a member ends
    every link it is in (§mesh.links/record; server/mesh/links.ts registers `endFor`). */
export function onSessionArchived(fn: (sessionId: string) => void): () => void {
  archivedListeners.add(fn);
  return () => archivedListeners.delete(fn);
}
function sessionArchived(id: string): void {
  // Archiving or deleting a chat removes its memory (§chat.memory/log); turning it on again prepares anew.
  removeMemory(id);
  for (const fn of archivedListeners) {
    try {
      fn(id);
    } catch (err) {
      console.error("[sessions] archive listener failed", err);
    }
  }
}

/** The transcript unlink is irreversible: residual tour cleanup must not misreport its outcome. */
async function cleanDeletedTours(id: string): Promise<void> {
  try { await removeSessionTours(id); }
  catch { console.error("[sessions] Deleted chat tour cleanup is pending; a later sweep will retry."); }
  // A deleted chat's designs go with it, an archived chat's never do.
  try { removeDesignFiles(id); }
  catch (err) { console.error("[sessions] Deleted chat design cleanup failed", err); }
}

export const SUBAGENTS_WORKING = "Subagents are working in this session. Stop them or wait for them to finish before archiving.";

export type ArchiveResult =
  // `deleted`: an empty husk's file was deleted instead of archived (the toast says so, with no Undo).
  // `notCompressed`: archived, but its index or compressed copy couldn't be made yet; the background pass tries again.
  | { ok: true; summary: SessionSummary & { deleted?: true; notCompressed?: true } }
  | { ok: false; status: 404 | 409; error: string };

/**
 * POST /api/sessions/archive: set or clear the manual archive mark of a web-spawned session.
 * Only Sova's own id list changes; the session file is never touched, except that an empty husk
 * outside any attached org's workspace is deleted (below). Archiving a session
 * that's live in a TUI is refused (it would stay on top anyway), and so is one that's mid-turn or
 * has subagents working (archiving closes its runtime, which would kill them); unarchiving always
 * works.
 */
export async function archiveSession(path: string, archived: boolean): Promise<ArchiveResult> {
  const s = await getSessionSummary(path, await windowResolver());
  if (!s) return { ok: false, status: 404, error: "Session file not found" };
  // A scratch session is never archived, by anyone (only you delete it): this is every archiver's one way in.
  if (archived && isScratch(s.id)) return { ok: false, status: 409, error: SCRATCH_NO_ARCHIVE };
  if (archived && s.live) {
    return { ok: false, status: 409, error: "This session is open in a TUI, so it stays on top while live. Nothing was archived." };
  }
  if (archived && s.origin !== "web") {
    return { ok: false, status: 409, error: "Only sessions started in Sova can be archived. This one is already in the archive." };
  }
  if (archived && isSessionBusy(s.path)) {
    return { ok: false, status: 409, error: "The agent is mid-turn; abort or wait before archiving." };
  }
  // Archiving disposes the held runtime and its subagents die with it, so it waits for them. Read
  // fresh here, never from the summary the browser's list was built on: that list is a poll, and a
  // subagent started since it ran is exactly the one this must not kill.
  if (archived && workingSubagents(s.path) > 0) {
    return { ok: false, status: 409, error: SUBAGENTS_WORKING };
  }
  // An empty husk — no user message anywhere in the file — never shows in the archive (the list
  // skips it), so archiving one deletes the file outright instead of marking an id whose row can
  // never render: same bookkeeping the cleanup "husks" mode does per file. A husk WITH a stored
  // draft is a new session the user is writing in, not an abandoned stub — it archives normally.
  // So does an attached org's workspace session: a fresh baton waiting on its first link is a
  // husk by shape, and baton.json and overseer state name the file, so it is never deleted here.
  // A chat running a command from shell mode is none either: its close saves the command
  // (§chat.shell-mode/lifecycle), so the file is checked again once it closed.
  if (archived && !keptBy(s.path) && !shellInFlight(s.path)) {
    const st = await stat(s.path).catch(() => null);
    if (st && (await isZeroInput(s.path, st.size))) {
      if (!draftCounts(readDrafts()[s.id])) {
        await closeChat(s.path, "Session archived; its runtime was closed.");
        const closed = await stat(s.path).catch(() => null);
        if (closed && !(await isZeroInput(s.path, closed.size))) {
          await markArchived(s.id, s.path);
          return { ok: true, summary: { ...s, archived: true, ...((await indexThenCompress(s)) ? {} : { notCompressed: true as const }) } };
        }
        await unlink(s.path);
        await cleanDeletedTours(s.id);
        dropEntry(s.path);
        dropIndex(s.id);
        forgetArchived(s.id);
        removeWebSession(s.id);
        dropDrafts([s.id]);
        dropSessionTitles([s.id]);
        dropSessionTags([s.id]);
        removeSessionAttachments(s.id);
        await keepSessionTimeSpent(s.id);
        removeSessionTimeSpent(s.id);
        removeSessionLabels(s.id);
        dropGroupAssignments([s.id]);
        removeSharedFolder(s.id);
        sessionArchived(s.id);
        await deletedChat(s.id, s.workerSession);
        flushSavedRemovals();
        return { ok: true, summary: { ...s, archived: true, deleted: true } };
      }
    }
  }
  if (archived) {
    await markArchived(s.id, s.path);
    return { ok: true, summary: { ...s, archived, ...((await indexThenCompress(s)) ? {} : { notCompressed: true as const }) } };
  }
  // Back out of the Archive: its search index goes (a compressed chat's, after the route unpacked it).
  dropIndex(s.id);
  // Always cleared, into the home's own records too: a chat just unpacked has its home's mark back on disk before its
  // records are read again (compressing forgot them), and would read as archived a moment after this answer.
  setArchived(s.id, false);
  return { ok: true, summary: { ...s, archived } };
}

/**
 * Archive's second half (§app.session-list/archive-compression "At the Archive click"): the chat, its runtime closed
 * by markArchived, is indexed for search, then compressed and checked, before Archive answers. A chat open in a window
 * or written a moment ago is compressed all the same (it was closed first); one still busy (a helper running, a
 * command in flight) or whose index or compressed copy failed stays archived as it is, and the background pass
 * (archive-compress/auto.ts) tries it again within minutes. False only then: Archive's answer says it
 * (`notCompressed`). A chat that is not to be compressed (a helper's conversation, an Overseer's,
 * an organization's or a queue chat) answers true, indexed when it gets an index at all.
 */
async function indexThenCompress(s: SessionSummary): Promise<boolean> {
  const row = { ...s, archived: true, live: null, busy: isSessionBusy(s.path) };
  if (!indexable(row)) return true;
  // Indexed first, whatever follows: a chat that can't be compressed yet is searched through its index meanwhile.
  try {
    if (indexState(s.id, s.path) !== "fresh") await indexChat(s.id, s.path);
  } catch (err) {
    console.warn(`[archive] couldn't index ${s.path} (tried again in the background): ${err instanceof Error ? err.message : String(err)}`);
    // Never compressed without its index: said so when it should have been.
    return !compressible(row);
  }
  if (!compressible(row)) return true;
  const r = await cleanupSessions({ mode: "paths", paths: [s.path], dryRun: false, action: "compress", by: "user", at: "archive" }).catch((err: unknown) => {
    console.warn(`[archive] couldn't compress ${s.path} (tried again in the background): ${err instanceof Error ? err.message : String(err)}`);
    return null;
  });
  return !!r?.compressedIds?.includes(s.id);
}

/**
 * The one way a session becomes archived (§chat.transcript/instant-open, "An archived chat"): the
 * mark first, so nothing opens it from then on (a tab reconnecting meanwhile is told `closed`), then
 * its chat closed quietly (its open tabs keep what they show and don't reconnect), then what hangs
 * on it ended (its workers stopped with any report still waiting to open it, its links, its memory).
 * A chat still starting now is closed by its own start once that finishes (server/chat-host.ts).
 */
/**
 * A chat is gone by your own Delete (§app.chat-homes/lifetime): a chat with a home loses the whole home, its helpers'
 * conversations, records, mailboxes, wakes, memory, attachments and shared folder with it, after each helper's time is
 * kept for the usage helper (the chat's own was kept by the caller). An older chat's places were cleared by the caller.
 * Either way the event stream hears `chat.removed` for a top-level chat.
 */
async function deletedChat(id: string, worker: boolean | undefined, keepUntil?: number): Promise<void> {
  if (!hasHome(id)) {
    if (!worker) emitChatNews({ name: "chat.removed", chat: id });
    return;
  }
  const home = chatHome(id);
  let names: string[] = [];
  try {
    names = await readdir(join(home, "sessions"));
  } catch {
    // no conversations folder left
  }
  for (const n of names) {
    if (!n.endsWith(".jsonl")) continue;
    const p = join(home, "sessions", n);
    const sid = idOf(p);
    if (sid !== id) {
      await keepSessionTimeSpent(sid, keepUntil);
      removeSessionTimeSpent(sid);
      removeSessionLabels(sid);
    }
    dropEntry(p);
  }
  try {
    await rm(home, { recursive: true, force: true });
  } catch (err) {
    console.error(`[sessions] Deleted chat ${id}: its home could not be removed: ${err instanceof Error ? err.message : String(err)}`);
  }
  forgetHome(id);
  forgetHomeRecords(id);
  emitChatNews({ name: "chat.removed", chat: id, home });
  flushSavedRemovals();
}

// A full build also picks up homes this server did not make (server/chat-homes/records.ts).
onFullListBuild(refreshHomeRecords);

/** Whether a background job of the chat `id`, of a helper's conversation in its home or of one of its `helpers` runs. */
function jobsRunningIn(id: string, homeId: string | null, helpers: readonly string[]): boolean {
  const ids = [id, ...helpers.map(idOf)];
  if (homeId) {
    try {
      for (const n of readdirSync(join(chatHome(homeId), "sessions"))) if (n.endsWith(".jsonl")) ids.push(idOf(n));
    } catch {
      // no conversations folder: its own id only
    }
  }
  const { counts } = runningJobCounts();
  return ids.some((x) => (counts.get(x) ?? 0) > 0);
}

/** A helper's conversation inside a chat's home is the chat's, kept as long as the chat is (§app.chat-homes/lifetime):
    no Clean Up takes it alone. */
const helperInHome = (path: string): boolean => {
  const home = isHomeSessionFile(path) ? homeIdOfPath(path) : null;
  return !!home && home !== idOf(path);
};

/** An archived (or deleted) chat's shared folder goes with it (shared-folder.ts). */
function removeSharedFolder(id: string): void {
  if (!removeChatSharedFolder(id)) console.error(`[sessions] Archived chat ${id}: its shared folder could not be removed`);
}

/**
 * The delete of one session file every Delete shares (Clean Up's, a scratch session's Delete): the file, then
 * everything Sova keeps for it, its home with its helpers, and `chat.removed`. The caller closed its chat and found it
 * may go. A scratch session's folder (when no other chat runs there) and Claude Code's own copy of its conversation go
 * too. `keepUntil` is the usage helper's deadline, shared by every keep of one gesture.
 */
async function deleteSessionFile(o: { path: string; id: string; worker: boolean | undefined; cwd: string | undefined; keepUntil: number; helperIds?: readonly string[] }): Promise<void> {
  const { path, id, keepUntil } = o;
  const scratch = isScratch(id);
  // A scratch session's helpers, read while their files are still there (a homed chat's go with its home below).
  const helperIds = scratch ? (o.helperIds ?? helperFilesOfChat(id, path).map(idOf)) : [];
  await unlink(path);
  try {
    await cleanDeletedTours(id);
    dropEntry(path);
    dropIndex(id);
    forgetArchived(id);
    removeWebSession(id);
    dropDrafts([id]);
    dropSessionTitles([id]);
    dropSessionTags([id]);
    removeSessionAttachments(id);
    await keepSessionTimeSpent(id, keepUntil);
    removeSessionTimeSpent(id);
    removeSessionLabels(id);
    sessionArchived(id);
    await deletedChat(id, o.worker, keepUntil);
  } finally {
    // Its file is gone: what only a scratch session has goes too, whatever failed above (each step logs its own failure).
    if (scratch) await dropScratchRest(id, o.cwd, helperIds);
  }
}

/** A deleted scratch session's mark, Claude Code's copies of its own and its helpers' conversations, and its folder
    once no chat runs there. */
async function dropScratchRest(id: string, cwd: string | undefined, helperIds: readonly string[]): Promise<void> {
  forgetScratch(id);
  if (!cwd) return;
  for (const sid of [id, ...helperIds]) {
    try {
      removeClaudeCodeCopy(sid, cwd);
    } catch (err) {
      console.warn(`[sessions] scratch session ${id}: Claude Code's copy of ${sid} was not removed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  if (isScratchFolder(cwd) && !(await folderStillUsed(cwd).catch(() => true))) removeScratchFolder(cwd);
}

/** Whether a chat still runs in this scratch folder (a fork shares its source's): any listed chat, and every other
    scratch session by its own file's header, whether listed yet or not. */
async function folderStillUsed(dir: string): Promise<boolean> {
  // Compared as resolved paths: a header may name the same folder another way (a trailing separator, a `.`).
  const same = (cwd: string | undefined): boolean => !!cwd && resolve(cwd) === resolve(dir);
  if ([...cache.values()].some((e) => same(e.summary.cwd))) return true;
  const paths = await pathsOfIds(scratchIds());
  for (const p of paths.values()) if (same((await summarize(p).catch(() => null))?.cwd)) return true;
  return false;
}

/** Why a scratch session can't be deleted now (one of shared/scratch-sessions.ts's sentences), or null. No
    recent-write wait: Delete is the user's own, at once. */
function scratchDeleteRefusal(id: string, path: string, live: ReadonlyMap<string, unknown>): string | null {
  if (!isScratch(id)) return SCRATCH_ONLY;
  if (live.has(path)) return SCRATCH_IN_TERMINAL;
  // A chat still starting has no handle a close could reach: its process would run on with its file and folder gone.
  if (isSessionBusy(path) || chatOpening(path) || workingSubagents(path) > 0 || shellInFlight(path)) return SCRATCH_WORKING;
  if (helperFilesOfChat(id, path).some((f) => live.has(f) || isSessionBusy(f) || workingSubagents(f) > 0 || shellInFlight(f))) return SCRATCH_WORKING;
  return null;
}

/** A chat's helpers' conversation files: every other one in its home, or an older chat's by the last listing. */
function helperFilesOfChat(id: string, path: string): string[] {
  if (!hasHome(id)) return helperFilesOf(id);
  const dir = join(chatHome(id), "sessions");
  try {
    return readdirSync(dir).filter((n) => n.endsWith(".jsonl")).map((n) => join(dir, n)).filter((f) => f !== path);
  } catch {
    return [];
  }
}

/** How a deleted chat's workers are stopped and waited for: the chat host's, named at server start (server/index.ts);
    none in a process that hosts no workers. Injected, so this module never imports the host. */
let workerStopper: ((sessionId: string, reason: string) => Promise<void>) | null = null;
export function setWorkerStopper(fn: ((sessionId: string, reason: string) => Promise<void>) | null): void {
  workerStopper = fn;
}

export type ScratchDeleteOutcome = { ok: true; id: string } | { ok: false; status: 404 | 409 | 500; error: string };

/**
 * POST /api/sessions/delete: delete one scratch session now, by your own click (no archive first, no recent-write
 * wait). Refused with its sentence when it isn't scratch, is open in a terminal, or its agent, a helper or a shell-mode
 * command is working. An older chat's helpers (a homed chat's go with its home) are deleted with it.
 */
export async function deleteScratchSession(path: string): Promise<ScratchDeleteOutcome> {
  const head = await summarize(path).catch(() => null);
  if (!head) return { ok: false, status: 404, error: "Session file not found" };
  const id = idOf(path);
  const why = scratchDeleteRefusal(id, path, readLive());
  if (why) return { ok: false, status: 409, error: why };
  // An older chat's helpers are deleted one by one below; a homed chat's go with its home. Either way their ids are
  // read now, while their files are there, so Claude Code's copies of their conversations go too.
  const helpers = hasHome(id) ? [] : helperFilesOf(id);
  const helperIds = helperFilesOfChat(id, path).map(idOf);
  try {
    // Its helpers (none working: checked above) stop first and are waited for, so none writes into a home being removed.
    await workerStopper?.(id, "its scratch session was deleted").catch(() => undefined);
    await closeChat(path, "Scratch session deleted; its runtime was closed.");
    // A send that slipped in before the close is a working agent: checked again, against who holds it now.
    const again = scratchDeleteRefusal(id, path, readLive());
    if (again) return { ok: false, status: 409, error: again };
    // What an ordinary chat loses at archive (markArchived), read once its chat closed: its commands' full-output files.
    await removeOutputFiles(path);
    const keepUntil = Date.now() + KEEP_WAIT_MS;
    for (const h of helpers) {
      await closeChat(h, "Its scratch session was deleted; its runtime was closed.").catch(() => undefined);
      const hs = await summarize(h).catch(() => null);
      if (hs) await deleteSessionFile({ path: h, id: idOf(h), worker: true, cwd: undefined, keepUntil }).catch(() => undefined);
    }
    await deleteSessionFile({ path, id, worker: head.workerSession, cwd: head.cwd, keepUntil, helperIds });
    // And its shared folder (a homed chat's went with its home).
    removeSharedFolder(id);
    dropGroupAssignments([id]);
    flushSavedRemovals();
    return { ok: true, id };
  } catch (err) {
    console.error(`[sessions] scratch session ${id} was not deleted: ${err instanceof Error ? err.message : String(err)}`);
    if (existsSync(path)) return { ok: false, status: 500, error: "Couldn't delete it. Try again." };
    // Its file is gone, so it is deleted whatever failed after: its group lets go of it here too (neither call throws).
    dropGroupAssignments([id]);
    flushSavedRemovals();
    return { ok: true, id };
  }
}

/** POST /api/sessions/delete-scratch: Delete All on the Scratch heading. Each scratch session by deleteScratchSession's
    rule, one at a time; what is refused is listed with its sentence, never failing the rest. */
export async function deleteAllScratch(): Promise<ScratchDeleteAllResult> {
  const ids = scratchIds();
  const deletedIds: string[] = [];
  const refused: ScratchDeleteAllResult["refused"] = [];
  if (!ids.length) return { deletedIds, refused };
  const paths = await pathsOfIds(ids);
  for (const id of ids) {
    const path = paths.get(id);
    // No file found for the mark (not walked yet, or gone): left as it is, never unmarked here.
    if (!path) continue;
    // Who holds it is read as each is reached: one opened in a terminal while earlier ones went is refused.
    const r = await deleteScratchSession(path);
    if (r.ok) deletedIds.push(r.id);
    else {
      const title = (await listedSessionAt(path).catch(() => undefined))?.title ?? "Untitled";
      refused.push({ id, path, title, reason: r.error });
    }
  }
  return { deletedIds, refused };
}

/** Session ids to their files: the listing's index, then one walk for any it doesn't hold. */
async function pathsOfIds(ids: readonly string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const index = indexedSessionPaths();
  for (const id of ids) {
    const p = index.get(id);
    if (p && existsSync(p)) out.set(id, p);
  }
  if (out.size === ids.length) return out;
  const want = new Set(ids.filter((id) => !out.has(id)));
  for (const f of await listSessionFiles()) {
    const id = idOf(f);
    if (want.has(id)) out.set(id, f);
  }
  return out;
}

export async function markArchived(id: string, path: string): Promise<void> {
  setArchived(id, true);
  await closeChat(path, "Session archived; its runtime was closed.", { quiet: "archived" });
  await removeOutputFiles(path);
  removeSharedFolder(id);
  sessionArchived(id);
}

/**
 * Session id → path, from the listing cache this server already keeps — no disk access at all.
 * Warm after any listing (the sidebar refreshes constantly); empty on a cold start, which is why
 * the one caller falls back to a real walk only for ids it cannot find here, rather than paying
 * for a directory scan on every press of Send.
 */
export function indexedSessionPaths(): ReadonlyMap<string, string> {
  if (idIndex) return idIndex;
  const out = new Map<string, string>();
  for (const [path, entry] of cache) out.set(entry.summary.id, path);
  return (idIndex = out);
}

/** The session id of a session file: the uuidv7 after the last "_" of its name. */
export function idOf(path: string): string {
  return basename(path, ".jsonl").split("_").pop() ?? "";
}

/**
 * True when the file is an empty husk: all of it was read and it holds no user message of any
 * kind and no saved command (readHead stops at the first titling message). A link or wake message,
 * or a command run from shell mode, counts: it never titles the session, but the session is not empty. Never guessed from a head-capped read of a big file,
 * so a session whose first user message sits beyond MAX_HEAD is never treated as empty.
 */
export async function isZeroInput(path: string, size: number): Promise<boolean> {
  if (size > MAX_HEAD) return false;
  const head = await readHead(path);
  return head !== null && !head.input;
}

export type CleanupRequest = (
  | { mode: "age"; minAgeDays: number; dryRun: boolean }
  | { mode: "husks"; dryRun: boolean }
  | { mode: "paths"; paths: string[]; dryRun: boolean }
) & {
  /** "compress" (§app.session-list/archive-compress): the archived ones of the range or paths are
      compressed instead of deleted; absent is a delete. `by`: who asked (the automatic pass, or you). */
  action?: "delete" | "compress";
  by?: "auto" | "user";
  /** Compress only: who compresses. "archive": the Archive click itself, which closed the chat first, so neither a
      window showing it nor a write a moment ago holds it. "retry": the background pass (archive-compress/auto.ts), which
      a window showing it doesn't hold either, but a recent write still does (the file settles first). */
  at?: "archive" | "retry";
};

export interface CleanupResult {
  /** Files deleted; 0 on a dry run (deletedIds then holds the candidates). */
  deletedCount: number;
  deletedIds: string[];
  skipped: { live: number; busy: number; recent: number; failed: number };
  /** paths mode only: every path refused with why — nothing deleted for it, and not counted in
   *  skipped, which stays the live/busy/recent/failed vocabulary. */
  refused?: { path: string; reason: string }[];
  /** action "compress": what was compressed (a dry run: the candidates, with compressedCount 0), in place of the deleted ones. */
  compressedCount?: number;
  compressedIds?: string[];
}

/**
 * POST /api/sessions/cleanup: permanently deletes transcript files from disk — sessions older
 * than minAgeDays (by last write), empty husks, or (mode "paths") the named session files. Live,
 * mid-turn, and just-written sessions are always skipped and counted, whatever the mode; held web
 * runtimes are disposed first, like the archive gesture. The index cache, both id lists, the drafts
 * and the session's attachments folder are updated per deleted file.
 *
 * paths mode is the irreversible second step after archiving: only files carrying the archive
 * mark are deleted, and every path is re-validated with resolveSessionPath (the same validation
 * the route and the archive gesture apply), so a path outside the sessions dir is refused. The
 * rest is refused with the reason in `refused` too: an unarchived session (archive it first), a
 * file that's gone, and a file whose header doesn't parse — never delete what can't be read as
 * a pi session. Every mode leaves an attached org's workspace sessions alone (refused, in paths mode).
 */
export async function cleanupSessions(req: CleanupRequest, opts: { queueChats?: boolean } = {}): Promise<CleanupResult> {
  const compress = req.action === "compress";
  const now = Date.now();
  const cutoff = req.mode === "age" ? now - req.minAgeDays * 86_400_000 : 0;
  // A compressed chat has no file to walk: an age delete takes it by its kept row's last activity
  // (§app.session-list/archive-compression "Deleting it"). Compress leaves it out: it is compressed already.
  const packedTargets = req.mode === "age" && !compress ? [...compressedRows().values()].filter((r) => Date.parse(r.lastActiveAt) < cutoff).map((r) => r.path) : [];
  const targets = req.mode === "paths" ? req.paths : [...(await listSessionFiles()), ...packedTargets];
  const live = readLive();
  const skipped = { live: 0, busy: 0, recent: 0, failed: 0 };
  const deletedIds: string[] = [];
  /** The usage helper keeps each deleted session's hours first (keepSessionTimeSpent), all under one deadline. */
  let keepUntil: number | undefined;
  const refusals: { path: string; reason: string }[] = [];
  /** Ids whose file is really gone, so their group assignment goes too (one write after the loop). */
  const forgotten: string[] = [];
  let codingIds: Set<string> | undefined;
  for (const target of targets) {
    // paths mode re-validates what the route already checked, so a direct caller gets the same rule.
    const path = req.mode === "paths" ? resolveSessionPath(target) : target;
    if (!path) {
      refusals.push({ path: target, reason: "Not a session file under the pi sessions dir." });
      continue;
    }
    const packed = compressedAt(path);
    // A Moved row (its safety copy and kept worktrees with it) goes only by your own Delete of it: the deletes by age
    // and of empty sessions never match it, compressed or not.
    if (!compress && req.mode !== "paths" && movedOf(packed && packed.row.path === path ? packed.id : idOf(path))) continue;
    if (packed && packed.row.path === path) {
      // A compressed chat: compress leaves it out silently; Delete removes its compressed files.
      if (compress || req.mode === "husks") continue;
      if (req.dryRun) {
        deletedIds.push(packed.id);
        continue;
      }
      try {
        deleteCompressed(packed.id);
        dropIndex(packed.id);
        await cleanDeletedTours(packed.id);
        forgetArchived(packed.id);
        removeWebSession(packed.id);
        dropDrafts([packed.id]);
        dropSessionTitles([packed.id]);
        dropSessionTags([packed.id]);
        removeSessionAttachments(packed.id);
        keepUntil ??= Date.now() + KEEP_WAIT_MS;
        await keepSessionTimeSpent(packed.id, keepUntil);
        removeSessionTimeSpent(packed.id);
        removeSessionLabels(packed.id);
        sessionArchived(packed.id);
        await deletedChat(packed.id, packed.row.workerSession, keepUntil);
        deletedIds.push(packed.id);
        forgotten.push(packed.id);
      } catch {
        skipped.failed++;
      }
      continue;
    }
    // An attached org's workspace sessions (batons, project-overseer conversations) belong to the
    // org: baton.json and overseer state name them, so no mode ever deletes one. Silent in the
    // bulk modes, like the Overseer's files, so the dry run's count is what the real run deletes.
    const kept = keptBy(path) ?? (helperInHome(path) ? "A helper's conversation is kept with its chat: delete the chat itself." : null);
    if (kept) {
      if (req.mode === "paths") refusals.push({ path, reason: kept });
      continue;
    }
    let st;
    try {
      st = await stat(path);
    } catch {
      if (req.mode === "paths") refusals.push({ path, reason: "Session file not found." });
      continue;
    }
    const matches = req.mode === "age" ? st.mtimeMs < cutoff : req.mode === "husks" ? await isZeroInput(path, st.size) : true;
    if (!matches) continue;
    // Compress takes only what carries the archive mark, whatever the mode; the rest is left out silently.
    if (compress && !isArchived(idOf(path))) continue;
    // A project's coding session is empty until the operator's first message (New Coding Session):
    // its build statechart names it, so it is never swept as a husk.
    if (req.mode === "husks" && (codingIds ??= projectCodingIds()).has(idOf(path))) continue;
    // So is a Setup chat that opened quietly (a carry-on chat is no build): it waits for the user's first message.
    if (req.mode === "husks" && (await isSetupChat(path))) continue;
    // Overseer files (current and history) are never swept by age or as husks: a fresh Overseer
    // is a husk by definition, and its history is pruned by /clear itself (paths mode).
    if (req.mode !== "paths" && (await summarize(path))?.overseer) continue;
    // The merge queue's own chats are kept until the user clears them from the Merge Queue tab's Queue chats
    // (`opts.queueChats`, that route's alone): never swept, and refused by an ordinary paths delete.
    if (!opts.queueChats && (await summarize(path))?.queueChat) {
      if (req.mode === "paths") refusals.push({ path, reason: "That is one of the merge queue's own chats: clear it from the Merge Queue tab's Queue chats." });
      continue;
    }
    // An extension's check chat goes only when you delete it by its path, and is never compressed: its extension reads it.
    if ((req.mode !== "paths" || compress) && (await summarize(path))?.checkChat) continue;
    // Compressing also waits for a chat open in a window anywhere (§app.session-list/archive-compression "What never is").
    // The Archive click and the background pass compress a chat shown in a window too: it shows read-only.
    if (live.has(path) || (compress && !req.at && isViewing(idOf(path)))) {
      skipped.live++;
      continue;
    }
    // Working subagents count as busy: deleting disposes the runtime, which would kill them. So does
    // a command from shell mode in flight: deleting would stop it and lose it (§chat.shell-mode/lifecycle).
    // A homed chat's helper still in use holds its home: its Delete waits, as a live chat's does (helpers outlive their lead).
    const homeInUse = !compress && hasHome(idOf(path)) && helpersInUse({ path, homeId: idOf(path), helpers: [], live, now });
    if (isSessionBusy(path) || workingSubagents(path) > 0 || shellInFlight(path) || homeInUse) {
      skipped.busy++;
      continue;
    }
    if (req.mode === "paths" && !isArchived(idOf(path))) {
      refusals.push({ path, reason: "Not archived — archive it first, then delete it." });
      continue;
    }
    if (now - st.mtimeMs < RECENT_WRITE_MS && !(compress && req.at === "archive")) {
      skipped.recent++;
      continue;
    }
    if (req.mode === "paths") {
      // Never delete what doesn't read as a pi session: the same header check a summary makes.
      const head = await readHead(path).catch(() => null);
      if (!head || typeof head.header.id !== "string") {
        refusals.push({ path, reason: "Couldn't read its transcript, so nothing was deleted." });
        continue;
      }
    }
    const id = idOf(path);
    if (req.dryRun) {
      deletedIds.push(id);
      continue;
    }
    if (compress) {
      // One compress per chat at a time (the Archive click, the background pass, a second tab's Archive, Clean Up):
      // one already running counts this one as busy. Unarchive and a start wait for it (archive-compress/store.ts).
      const run = whileCompressing(id, async (): Promise<"done" | "busy"> => {
        await closeChat(path, "Session compressed by archive cleanup; its runtime was closed.");
        const row = (await listedSessionAt(path)) ?? null;
        if (!row) throw new Error("no row to keep");
        const homeId = hasHome(homeIdOfPath(path) ?? "") ? homeIdOfPath(path) : null;
        const helpers = homeId ? [] : helperFilesOf(row.id);
        // Helpers outlive their lead: one held, live, mid-turn, written just now or with an unended
        // worker record keeps the whole chat as it is until the next pass.
        if (helpersInUse({ path, homeId, helpers, live, now })) return "busy";
        // A background job of it or of a helper still running (Archive stops them, after it answers): it keeps the
        // chat as it is until it ended, whose end is written to the chat.
        if (jobsRunningIn(id, homeId, helpers)) return "busy";
        // The conversation as it is now: compressed only if it is still so, and the chat still archived, at the very
        // end (an Unarchive or a write meanwhile leaves it as it is, tried again later).
        const at = statSync(path);
        const same = (): boolean => {
          if (!isArchived(id)) return false;
          const now2 = statSync(path, { throwIfNoEntry: false });
          return !!now2 && now2.size === at.size && now2.mtimeMs === at.mtimeMs && now2.ino === at.ino;
        };
        // Indexed for search before anything is compressed, from the conversation as it is now: a chat whose index
        // can't be made stays as it is, tried again later (§app.session-list/archive-compression).
        if (indexState(row.id, path) !== "fresh") await indexChat(row.id, path);
        await compressChat(row, helpers, req.by ?? "user", same);
        dropEntry(path);
        for (const h of helpers) dropEntry(h);
        return "done";
      });
      if (!run) {
        skipped.busy++;
        continue;
      }
      try {
        if ((await run) === "busy") skipped.busy++;
        else deletedIds.push(id);
      } catch (err) {
        console.warn(`[archive] couldn't compress ${path}: ${err instanceof Error ? err.message : String(err)}`);
        skipped.failed++;
      }
      continue;
    }
    try {
      await closeChat(path, "Session deleted by archive cleanup; its runtime was closed.");
      // A husk whose close saved a command it ran (§chat.shell-mode/lifecycle) is no husk any more: kept.
      if (req.mode === "husks") {
        const closed = await stat(path).catch(() => null);
        if (closed && !(await isZeroInput(path, closed.size))) {
          skipped.busy++;
          continue;
        }
      }
      const head = await summarize(path).catch(() => null);
      // Every keep of this Clean Up shares one deadline: together they hold it at most KEEP_WAIT_MS.
      keepUntil ??= Date.now() + KEEP_WAIT_MS;
      await deleteSessionFile({ path, id, worker: head?.workerSession, cwd: head?.cwd, keepUntil });
      deletedIds.push(id);
      forgotten.push(id);
    } catch {
      skipped.failed++;
    }
  }
  dropGroupAssignments(forgotten);
  // What this Clean Up deleted leaves the saved copy on disk now, not at the minute's save.
  flushSavedRemovals();
  if (compress)
    return {
      deletedCount: 0,
      deletedIds: [],
      compressedCount: req.dryRun ? 0 : deletedIds.length,
      compressedIds: deletedIds,
      skipped,
      ...(req.mode === "paths" ? { refused: refusals } : {}),
    };
  return {
    deletedCount: req.dryRun ? 0 : deletedIds.length,
    deletedIds,
    skipped,
    ...(req.mode === "paths" ? { refused: refusals } : {}),
  };
}

/** Whether any helper of a chat is still in use (§app.session-list/archive-compression "What never is"):
    held by this server, live in a record, mid-turn, written within RECENT_WRITE_MS, or named by a worker
    record that hasn't ended. A homed chat's helpers are every other conversation and record in its home;
    an older chat's are `helpers` and the server-wide worker records whose parent is the chat. */
function helpersInUse(o: { path: string; homeId: string | null; helpers: readonly string[]; live: ReadonlySet<string> | ReadonlyMap<string, unknown>; now: number }): boolean {
  const files = [...o.helpers];
  const records: string[] = [];
  // The worker registry's records in memory, while it runs here (they are the truth: a record on disk can lag a stop).
  const held = helperRecords();
  if (o.homeId) {
    const home = chatHome(o.homeId);
    try {
      for (const n of readdirSync(join(home, "sessions"))) if (n.endsWith(".jsonl") && join(home, "sessions", n) !== o.path) files.push(join(home, "sessions", n));
    } catch {
      // no conversations folder
    }
    if (!held)
      try {
        for (const n of readdirSync(join(home, "workers"))) if (n.endsWith(".json")) records.push(join(home, "workers", n));
      } catch {
        // no worker records
      }
  } else if (!held) {
    try {
      const dir = join(stateRoot(), "chats", "workers");
      for (const n of readdirSync(dir)) if (n.endsWith(".json")) records.push(join(dir, n));
    } catch {
      // no worker records
    }
  }
  for (const f of files) {
    if (o.live.has(f) || isSessionBusy(f) || workingSubagents(f) > 0 || shellInFlight(f) || chatHandle(f) !== undefined) return true;
    try {
      if (o.now - statSync(f).mtimeMs < RECENT_WRITE_MS) return true;
    } catch {
      // gone: nothing to keep from it
    }
  }
  const mine = new Set([o.path, ...o.helpers]);
  const recs: { state?: string; path?: string; parent?: { path?: string } }[] = held ? held.filter((r) => !o.homeId || homeIdOfPath(r.path) === o.homeId) : [];
  for (const r of records) {
    try {
      recs.push(JSON.parse(readFileSync(r, "utf8")) as { state?: string; path?: string; parent?: { path?: string } });
    } catch {
      // unreadable: not a record
    }
  }
  for (const rec of recs) {
    if (rec.state === "ended") continue;
    if (o.homeId || mine.has(rec.parent?.path ?? "") || mine.has(rec.path ?? "")) return true;
  }
  return false;
}

/** An older chat's helpers' conversation files, at any depth, by the last listing's worker rows: they
    are compressed with it (a homed chat's are in its home). */
function helperFilesOf(id: string): string[] {
  const byParent = new Map<string, SessionSummary[]>();
  for (const r of lastRows.values()) {
    const parent = r.workerOf?.id;
    if (!parent) continue;
    const list = byParent.get(parent);
    if (list) list.push(r);
    else byParent.set(parent, [r]);
  }
  const out: string[] = [];
  const seen = new Set<string>([id]);
  const visit = (at: string, depth: number): void => {
    if (depth > 8) return;
    for (const r of byParent.get(at) ?? []) {
      if (seen.has(r.id)) continue;
      seen.add(r.id);
      out.push(r.path);
      visit(r.id, depth + 1);
    }
  };
  visit(id, 0);
  return out;
}

function isDir(p: string): boolean {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
}

/** Distinct existing cwds from the index, most recently used first. */
export async function listCwds(): Promise<string[]> {
  return recentCwds(await listSessions(), overseerDir(), isDir, reservedRoots());
}

/** listCwds over a given list, for the tests. The Overseer's own folder is its state, not a
    project: its files, and anything that was ever started there, never offer it. The same holds for
    every attached org's workspace (`workspaces`) and the org's own conversations there (baton
    sessions, the project overseer); a project's coding sessions still offer the project's folder. */
export function recentCwds(
  list: readonly (Pick<SessionSummary, "cwd" | "overseer" | "org" | "scratch"> & Partial<Pick<SessionSummary, "queueChat" | "checkChat">>)[],
  overseerCwd: string,
  exists: (p: string) => boolean = isDir,
  workspaces: readonly string[] = [],
): string[] {
  const seen = new Set<string>();
  const hidden = new Set([overseerCwd, ...workspaces]);
  for (const s of list) {
    // A scratch session's folder is Sova's own, never a folder to start in; a merge queue chat's or a check chat's is
    // where Sova or an extension put it, never one you used.
    if (!s.cwd || seen.has(s.cwd) || isQuietChat(s) || s.overseer || s.scratch || hidden.has(s.cwd) || (s.org && s.org.kind !== "coding")) continue;
    if (exists(s.cwd)) seen.add(s.cwd);
  }
  return [...seen];
}
