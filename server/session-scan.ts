// One session file read for the list (§app.session-list/first-listing): the head, the tail window, the outline,
// the alignment marks and the worker marks, all from ONE forward read of the file, where each used to be a pass of
// its own. Pure file-to-record work: nothing here reads Sova's state (kept preview labels come in with the job), so
// it runs as well on a thread of the scan pool (server/session-scan-pool.ts) as on the main thread.
//
// Every answer is the one the separate passes gave, byte for byte (server/session-scan.test.ts compares them):
// the head is fed the same 16 KB pieces readHead read, the outline is the LAST qualifying `topic-outline` line
// (the first one the backward search met), the tail readers get the same last MAX_TAIL bytes, the align marker is
// searched over the same byte range, and the worker marks over the same lines.
import { type FileHandle, open } from "node:fs/promises";
import type { HEntry } from "../shared/harness";
import { isLinkMessage } from "../shared/link-message";
import { PROFILE_ENTRY, type ProfileEntryData } from "../shared/profiles";
import { OVERSEER_ENTRY } from "../shared/protocol";
import { isTopicBatch } from "../shared/topic-message";
import { parseWakeNudge } from "../shared/wake";
import { ALIGN_MARKER, alignAnswersOf, type AlignScan, compactLine, leanAlignScan, readAlignScan, type ScanEntry as AlignItem } from "./align-state";
import { WORKTREES_ENTRY_TYPE } from "../pi-config/extensions/worktrees/state.ts";
import { appendLines, BranchScan, firstText, headerOf, joinedText, lineEntry, lineMay, lineNeedle, toHEntry } from "./harness/pi/reader";
import { stateViewOf } from "./harness/pi/state-view-of";
import { contextStep } from "./harness/pi/usage";
import { PROFILE } from "./harness/state-kinds";
import { redactPreviewLinks } from "./preview-kept";
import { considerLine, type ScanEntry as WorkerScan, WORKER_NEEDLES } from "./worker-marks";

export const CHUNK = 16 * 1024;
export const MAX_HEAD = 256 * 1024;
export const MAX_TAIL = 256 * 1024;
const TITLE_MAX = 80;
const SUMMARY_MAX = 200;
const NL = 0x0a;
/** How much the one pass reads at a time: a multiple of CHUNK, so the head sees readHead's own pieces. */
const PASS_CHUNK = 1024 * 1024;

/** Bytes this thread's reads of session files got (tests, measurement); the pool adds its threads' (session-scan-pool.ts). */
export const scanIo = { bytes: 0 };

/** fh.read, counted in scanIo. */
async function readAt(fh: FileHandle, buf: Uint8Array, off: number, len: number, pos: number): Promise<number> {
  const { bytesRead } = await fh.read(buf, off, len, pos);
  scanIo.bytes += bytesRead;
  return bytesRead;
}

/** Kept preview links' labels (preview-kept.ts keptLabels), read once per job by its caller. */
export type Labels = readonly string[];

// Both redact kept preview links BEFORE they cut (§app.project-overseer/previews): a link cut short no
// longer matches, and its first characters would show.
export function oneLine(s: string, labels: Labels): string {
  const t = redactPreviewLinks(s, labels).replace(/\s+/g, " ").trim();
  return t.length > TITLE_MAX ? `${t.slice(0, TITLE_MAX - 1)}…` : t;
}

/** The outline's "now" line, whitespace-collapsed and capped for the sidebar's summary row. */
export function summaryLine(s: string, labels: Labels): string {
  const t = redactPreviewLinks(s, labels).replace(/\s+/g, " ").trim();
  return t.length > SUMMARY_MAX ? `${t.slice(0, SUMMARY_MAX - 1)}…` : t;
}

/** A user entry's first text, without pi 0.87's image resize notes: a title is the text as typed. */
const userText = (h: HEntry): string => firstText(h) ?? "";

/** A user message that never titles a session: a fired wake nudge, or a partner's message over a
    link (§mesh.links/transcript), or a topic batch (§chat.topics/row) — none is something the user said. */
export const notTitle = (text: string): boolean => parseWakeNudge(text) !== null || isLinkMessage(text) || isTopicBatch(text);

/** Best-effort title from a user message line cut off by the read cap (huge pastes). */
function titleFromPartial(line: string): string | null {
  if (!/"type":"message"/.test(line) || !lineMay(line, "user")) return null;
  const m = /"(?:content|text)":"((?:[^"\\]|\\.){1,400})/.exec(line);
  if (!m?.[1]) return null;
  let s = m[1];
  // drop a dangling escape so JSON.parse can decode the fragment
  for (let i = 0; i < 6; i++) {
    try {
      return JSON.parse(`"${s}"`);
    } catch {
      s = s.slice(0, -1);
    }
  }
  return null;
}

/** "provider/model" of a model setting or an assistant reply, else null. */
function modelOf(h: HEntry | null): string | null {
  if (h?.kind === "setting" && h.what === "model" && h.provider && h.modelId) return `${h.provider}/${h.modelId}`;
  if (h?.kind === "assistant" && h.provider && h.model) return `${h.provider}/${h.model}`;
  return null;
}

// ---- The head ---------------------------------------------------------------------------------------

/** `input`: the head holds something written in it, so the session is no empty husk: a user message
    of any kind, or a saved command (shell mode's `!`/`!!`, pi's bashExecution, §chat.shell-mode/card). A wake
    nudge, a partner's link message or a command never titles a session, but each is still something
    written in it: a session whose only entries are link messages or commands is never an empty husk.
    (A command is still no input to the transcript's counts, rewind or titles: those read rows.) */
export type HeadFacts = { header: any; title: string | null; model: string | null; overseer: boolean; input: boolean; profile?: ProfileEntryData | null };

/**
 * The head of a session file: header, first model_change, first user message, fed in CHUNK pieces from
 * the file's first byte. It stops as soon as the first user message is seen (cap MAX_HEAD). The model
 * here is only the fallback for when the tail finds none near EOF. `feed` answers true once the head is
 * known (`result`; null: not a pi session); `finish` at the end of the file. A `null` line throws.
 */
export class HeadParser {
  // The Overseer marker is written right after the header, before any user message, so the
  // head read (which stops at the first user message) always sees it.
  private overseer = false;
  private profile: ProfileEntryData | null = null;
  private input = false;
  private header: any = null;
  private title: string | null = null;
  private model: string | null = null;
  private pending = "";
  /** Bytes fed so far. */
  pos = 0;
  done = false;
  result: HeadFacts | null = null;
  private readonly decoder = new TextDecoder("utf-8");

  constructor(private readonly labels: Labels) {}

  private facts(): HeadFacts {
    return { header: this.header, title: this.title, model: this.model, overseer: this.overseer, input: this.input, profile: this.profile };
  }

  private end(result: HeadFacts | null): true {
    this.done = true;
    this.result = result;
    return true;
  }

  /** One piece read at `pos` (at most CHUNK bytes, at least one). */
  feed(bytes: Uint8Array): boolean {
    if (this.done) return true;
    this.pos += bytes.length;
    this.pending += this.decoder.decode(bytes, { stream: true });
    const lines = this.pending.split("\n");
    this.pending = lines.pop() ?? "";
    for (const line of lines) {
      if (!line.trim()) continue;
      let e: any;
      try {
        e = JSON.parse(line);
      } catch {
        continue;
      }
      if (!this.header) {
        if (!headerOf(e)) return this.end(null); // not a pi session
        this.header = e;
        continue;
      }
      // A `null` line has always failed the head read (the file is left out of the list).
      if (e === null) throw new TypeError("a null entry in the session's head");
      const h = toHEntry(e);
      if (h?.kind === "setting" && h.what === "model" && !this.model && h.provider && h.modelId) this.model = `${h.provider}/${h.modelId}`;
      if (h?.kind === "state" && h.key === OVERSEER_ENTRY) this.overseer = true;
      // The profile is fixed at the first message, so the newest entry before it is the session's.
      // Its fold still reads the raw entry (SessionState replaces it).
      if (h?.kind === "state" && h.key === PROFILE_ENTRY) this.profile = stateViewOf([e]).latest(PROFILE)?.data ?? null;
      if (h?.kind === "assistant" && !this.model && h.provider && h.model) this.model = `${h.provider}/${h.model}`;
      if (h?.kind === "user") {
        this.input = true;
        if (this.title === null && !notTitle(userText(h))) this.title = oneLine(userText(h), this.labels);
      }
      // A saved command keeps the session (§chat.shell-mode/card); it never titles it.
      if (h?.kind === "shell") this.input = true;
      if (this.title !== null && this.model) return this.end(this.facts());
    }
    // Stop at the first user message even without a model: model_change precedes it.
    if (this.title !== null) return this.end(this.facts());
    if (this.pos >= MAX_HEAD) return this.end(this.finishing());
    return false;
  }

  /** The end of the file before the head was known. */
  finish(): HeadFacts | null {
    if (!this.done) this.end(this.finishing());
    return this.result;
  }

  private finishing(): HeadFacts | null {
    const { pending, labels } = this;
    if (pending.trim() && this.title === null) {
      if (this.pos < MAX_HEAD) {
        // EOF: final line without trailing newline (or a writer mid-append)
        try {
          const e = JSON.parse(pending);
          const h = this.header ? toHEntry(e) : null;
          if (!this.header && headerOf(e)) this.header = e;
          else if (h?.kind === "user") {
            this.input = true;
            if (!notTitle(userText(h))) this.title = oneLine(userText(h), labels);
          } else if (h?.kind === "shell") this.input = true;
        } catch {
          // partial line: ignore
        }
      } else if (this.header) {
        const t = titleFromPartial(pending);
        if (t !== null) this.input = true;
        if (t !== null && !notTitle(t)) this.title = oneLine(t, labels);
      }
    }
    return this.header ? this.facts() : null;
  }
}

/** The head read on its own, in CHUNK reads from the first byte (readHead's): `size` caps it, else the end of the file does. */
export async function readHeadFrom(fh: FileHandle, labels: Labels, size = Infinity): Promise<HeadFacts | null> {
  const head = new HeadParser(labels);
  const buf = Buffer.alloc(CHUNK);
  while (!head.done && head.pos < size) {
    const bytesRead = await readAt(fh, buf, 0, Math.min(CHUNK, size - head.pos), head.pos);
    if (bytesRead === 0) break;
    head.feed(buf.subarray(0, bytesRead));
  }
  return head.finish();
}

// ---- The tail window ------------------------------------------------------------------------------

/**
 * The last MAX_TAIL bytes of a file, read once and shared by the tail readers (model, context,
 * ending) of one summary. `bof`: the window starts at the file's first byte, so its first line is
 * whole; otherwise that line started before the window and is never read.
 */
export interface TailWindow {
  buf: Buffer;
  bof: boolean;
}

/** The tail window, read on its own. null when the file was truncated under the read. */
export async function readTailWindow(fh: FileHandle, size: number): Promise<TailWindow | null> {
  const floor = Math.max(0, size - MAX_TAIL);
  const buf = Buffer.alloc(size - floor);
  let got = 0;
  while (got < buf.length) {
    const bytesRead = await readAt(fh, buf, got, buf.length - got, floor + got);
    if (bytesRead === 0) return null; // truncated under us: the next request retries
    got += bytesRead;
  }
  return { buf, bof: floor === 0 };
}

/** The window's complete lines, last first (a torn trailing line included: its parse fails). */
function* linesBack(win: TailWindow): Generator<Buffer> {
  const buf = win.buf;
  let stop = buf.length;
  for (;;) {
    const i = stop > 0 ? buf.lastIndexOf(NL, stop - 1) : -1;
    if (i < 0 && !win.bof) return; // the line's start is before the window
    yield buf.subarray(i + 1, stop);
    if (i < 0) return;
    stop = i;
  }
}

/**
 * The latest model in the window: the model of the line closest to EOF that is a model_change or an
 * assistant message with one. Lines cut off by the window or torn by a writer mid-append are skipped.
 * Not branch-aware (the file end wins), unlike the transcript's per-message resolution. null when the
 * window has none.
 */
export function tailModelIn(win: TailWindow): string | null {
  for (const line of linesBack(win)) {
    if (line.includes('"model_change"') || line.includes('"assistant"')) {
      // A torn trailing line or one that isn't JSON reads as null: skipped.
      const m = modelOf(lineEntry(line));
      if (m) return m;
    }
  }
  return null;
}

/** Context fill read off the tail: tokens, plus the model of the assistant message that spent
 *  them ("provider/model") when it carried one. */
export interface TailContext {
  tokens: number;
  model: string | null;
}

/**
 * contextForBranch's rule (server/harness/pi/usage.ts) applied to ONE entry, walking backwards:
 * "stale" for a compaction or its summary (the fill before it no longer describes the context), a
 * TailContext for an assistant reply that counts (contextStep), null to keep scanning. A reply
 * with no usage, a failed or aborted one, one reporting 0 context tokens, and pi 0.86.0's
 * top-level usage records are all skipped.
 */
function contextOf(h: HEntry | null): TailContext | "stale" | null {
  if (!h) return null;
  const step = contextStep(h); // null: an error/aborted or zero-usage reply, keep walking
  if (step === "compacted") return "stale";
  if (step === null || h.kind !== "assistant") return null;
  return { tokens: step, model: h.provider && h.model ? `${h.provider}/${h.model}` : null };
}

/**
 * The context fill at the window's LAST assistant reply. Same rule as the head's contextForBranch,
 * but on the raw file tail instead of the active branch: the first compaction met walking back from
 * EOF means there is no number (null), otherwise the first assistant message with a usage object
 * gives input + cacheRead + cacheWrite. null when the window has neither. Not branch-aware — on a
 * rewound session the tail can be a reply the head never sees.
 */
export function tailContextIn(win: TailWindow): TailContext | null {
  for (const line of linesBack(win)) {
    if (line.includes('"assistant"') || line.includes("compaction")) {
      // A torn trailing line or one that isn't JSON reads as null: skipped.
      const hit = contextOf(lineEntry(line));
      if (hit === "stale") return null;
      if (hit) return hit;
    }
  }
  return null;
}

/** When a reply happened, ms epoch: the message's own time (ms), else the entry's ISO one. */
function entryTime(h: { sentAt?: unknown; at?: unknown }): number | null {
  const m = h.sentAt;
  if (typeof m === "number" && Number.isFinite(m)) return m;
  const t = typeof h.at === "string" ? Date.parse(h.at) : NaN;
  return Number.isFinite(t) ? t : null;
}

/** A turn is still open while its last reply is one of these: it asked for a tool, is being
    written, or was handed off to finish later. Every other stopReason ended the turn. */
const UNFINISHED_STOPS = new Set(["toolUse", "pending", "deferred"]);
/** How much of a reply's errorMessage the list keeps. */
export const REPLY_ERROR_MAX = 300;

/** The file's last finished assistant reply: when (ms epoch), how it stopped, and, for an error, why. */
export interface LastReply {
  at: number;
  stopReason: string;
  error?: string;
  /** The failed reply's own model's provider (only set on stopReason "error"). */
  provider?: string;
}

/** An entry as a finished reply, or null when it is not one. */
export function finishedReply(h: HEntry | null, labels: Labels): LastReply | null {
  if (h?.kind !== "assistant") return null;
  const stop: unknown = h.stop;
  if (typeof stop !== "string" || UNFINISHED_STOPS.has(stop)) return null;
  const at = entryTime(h);
  if (at === null) return null;
  const msg: unknown = h.error;
  const error = stop === "error" && typeof msg === "string" && msg.trim() ? redactPreviewLinks(msg.trim(), labels).slice(0, REPLY_ERROR_MAX) : undefined;
  const provider = stop === "error" && typeof h.provider === "string" ? h.provider : undefined;
  return { at, stopReason: stop, ...(error ? { error } : {}), ...(provider ? { provider } : {}) };
}

/** How much of the last user message and of the final reply the Ended line keeps (§app.overseer/list-overview). */
export const ENDING_EXCERPT = 200;

/** How a session ended, from its tail window: the opening of its last finished reply and of its
    last user message (a wake nudge, a link message or a topic batch is not one), each with its time. */
export interface TailEnding {
  /** `stop` and `error` are the reply's stop reason and error (LastReply's); `close` is the last
      ENDING_CLOSE characters of its text, kept preview links redacted, whitespace collapsed (the
      roundup's question check, §app.overseer/roundup). */
  reply?: { at: number; text: string; stop?: string; error?: string; close?: string };
  user?: { at: number; text: string };
}

/** A short excerpt, whitespace collapsed, kept preview links redacted before the cut, and copied so
    it never keeps its (possibly huge) source string alive (a slice is a view in Bun). */
function excerpt(text: string, labels: Labels): string {
  const t = redactPreviewLinks(text.slice(0, ENDING_EXCERPT * 10), labels).replace(/\s+/g, " ").trim();
  const cutText = t.length > ENDING_EXCERPT ? `${t.slice(0, ENDING_EXCERPT - 1)}…` : t;
  return Buffer.from(cutText, "utf8").toString("utf8");
}

/** How much of the final reply's ending the tail keeps for the roundup's question check. */
export const ENDING_CLOSE = 1200;

/** The reply's last ENDING_CLOSE characters, redacted and collapsed like excerpt, and copied. */
function closeOf(text: string, labels: Labels): string {
  const t = redactPreviewLinks(text.slice(-ENDING_CLOSE * 10), labels).replace(/\s+/g, " ").trim();
  return Buffer.from(t.slice(-ENDING_CLOSE), "utf8").toString("utf8");
}

/**
 * One backward walk of the tail window: the last finished reply (a reply that leaves the turn open — a
 * tool-use step, one still pending, one deferred — is skipped, so "finished since you looked" means a
 * turn ended), and the excerpts the Ended line shows (its text's opening, and the last user message's),
 * found within the same bounded window, so a listing never reads a whole transcript for them.
 */
export function tailEndingIn(win: TailWindow, labels: Labels): { reply: LastReply | null; ending: TailEnding } {
  let reply: LastReply | null = null;
  const ending: TailEnding = {};
  for (const line of linesBack(win)) {
    const wantReply = !reply && line.includes('"assistant"');
    const wantUser = !ending.user && line.includes('"user"');
    // A torn trailing line or one that isn't JSON reads as null: skipped.
    const h = wantReply || wantUser ? lineEntry(line) : null;
    if (wantReply && h?.kind === "assistant") {
      const hit = finishedReply(h, labels);
      if (hit) {
        reply = hit;
        const said = joinedText(h, { images: false });
        const close = closeOf(said, labels);
        ending.reply = { at: hit.at, text: excerpt(said, labels), stop: hit.stopReason, ...(hit.error ? { error: hit.error } : {}), ...(close ? { close } : {}) };
      }
    } else if (wantUser && h) {
      if (h.kind === "user") {
        const said = joinedText(h, { images: false });
        const at = entryTime(h);
        if (said.trim() && !notTitle(said) && at !== null) ending.user = { at, text: excerpt(said, labels) };
      }
    }
    if (reply && ending.user) break;
  }
  return { reply, ending };
}

/** When the window's last finished reply was written, which is when it ended (its `at` is when it began), and the last one
    that said something or failed (`said`): a run a chat starts by itself may end with nothing to say. `finished`: the same,
    but never one that was stopped. */
export function replyWrittenIn(win: TailWindow, labels: Labels): { last?: number; said?: number; finished?: number } {
  const out: ReturnType<typeof replyWrittenIn> = {};
  for (const line of linesBack(win)) {
    const h = line.includes('"assistant"') ? lineEntry(line) : null;
    const reply = finishedReply(h, labels);
    const at = reply && typeof h?.at === "string" ? Date.parse(h.at) : NaN;
    if (!reply || h?.kind !== "assistant" || !Number.isFinite(at)) continue;
    out.last ??= at;
    if (reply.stopReason === "stop" && !joinedText(h, { images: false }).trim()) continue;
    out.said ??= at;
    if (reply.stopReason === "aborted") continue;
    out.finished = at;
    break;
  }
  return out;
}

// ---- The outline ----------------------------------------------------------------------------------

/** One `topic-outline` snapshot, as the summary row shows it. */
export interface TailOutline {
  now: string;
  gist: string;
  generatedAt: number;
  topics: number;
}

/**
 * How far a file's outline read got, kept with its cached summary so that the next read, once the
 * file has only grown, starts where this one stopped.
 */
export interface OutlineScan {
  /** The latest outline found, carried from earlier reads while the file only grows. */
  found: TailOutline | null;
  /** The file size this read went up to: a smaller file next time was not appended to. */
  size: number;
  /** Just past the last newline this read saw: where the first line it could not read WHOLE
      starts. The next read starts here, so a line a writer was halfway through is read again. */
  resume: number;
  /** The bytes just before `resume`. Other bytes there next time mean the file was rewritten, not
      appended to (SessionManager.open() migrates old files in place, from whichever process opens
      them), so nothing is carried. */
  mark: Buffer;
}

export const MARK_BYTES = 64;
const OUTLINE_NEEDLE = Buffer.from('"topic-outline"');

/**
 * A line's `topic-outline` snapshot, or null when it holds none that reads: its rolling "now" line, its
 * "overall" gist, when it was generated, and how many topics that same entry carried. The gist is the
 * sidebar's summary row (the "now" line is the fallback for snapshots without one). An empty "now"
 * (drafting/none) is no summary: the search goes on for one that reads.
 */
export function outlineOfLine(line: Buffer, labels: Labels): TailOutline | null {
  if (!line.includes(OUTLINE_NEEDLE)) return null;
  try {
    const h = lineEntry(line);
    const data = h?.kind === "state" && h.key === "topic-outline" ? (h.data as any) : null;
    if (!data || typeof data.now !== "string") return null;
    const now = summaryLine(data.now, labels);
    if (!now) return null;
    return {
      now,
      gist: typeof data.overall === "string" ? summaryLine(data.overall, labels) : "",
      generatedAt: typeof data.generatedAt === "number" && Number.isFinite(data.generatedAt) ? data.generatedAt : 0,
      topics: Array.isArray(data.topics) ? data.topics.length : 0,
    };
  } catch {
    return null; // torn trailing line or not JSON: skip
  }
}

/** The MARK_BYTES before `offset` (fewer near the start of the file, or if it got shorter). */
export async function bytesBefore(fh: FileHandle, offset: number): Promise<Buffer> {
  const from = Math.max(0, offset - MARK_BYTES);
  const buf = Buffer.alloc(offset - from);
  const bytesRead = await readAt(fh, buf, 0, buf.length, from);
  return buf.subarray(0, bytesRead);
}

// ---- The one pass ---------------------------------------------------------------------------------

/** What the cache knew of the file from its last read, each part's own resume point. */
export interface ScanPrev {
  outline: OutlineScan | null;
  /** The last read's worktrees-marker answer (MarkerScan); absent: none known, the file is searched whole. */
  readiness?: MarkerScan | null;
  align: AlignScan | null;
  /** The worker scan's entry (worker-sessions.ts); null: none yet. */
  worker: WorkerScan | null;
}

export interface ScanJob {
  path: string;
  /** The file's size by the caller's stat: the read goes up to it. */
  size: number;
  prev: ScanPrev;
  labels: Labels;
  /** The file is old (old-scans.ts): its align scan comes back without its stored entries. */
  leanAlign?: boolean;
}

/** Whether the file's first `size` bytes hold a `worktrees` state entry's bytes: merge readiness's marker search
    (server/merge-readiness.ts hasMarker), answered here so that search needn't read the file again. */
export interface MarkerScan {
  size: number;
  found: boolean;
}

/** The bytes merge readiness searches a file for (merge-readiness.ts MARKER). */
export const READINESS_MARKER = lineNeedle({ state: WORKTREES_ENTRY_TYPE });

/** Everything the list reads of one file. */
export interface FileScan {
  head: HeadFacts;
  /** The tail window's answers; null when the file was truncated under the read. */
  tail: { model: string | null; context: TailContext | null; reply: LastReply | null; ending: TailEnding } | null;
  /** null when the file was truncated under the read. */
  outline: OutlineScan | null;
  align: AlignScan;
  /** The worker scan's new entry; null when the file's size is what the last one read (nothing to read). */
  worker: WorkerScan | null;
  /** The worktrees marker in [0, size); null when the file was truncated under the read. */
  readiness: MarkerScan | null;
}

/** Whether `offset` is a line start in the file (the byte before it is a newline). */
async function atLineStart(fh: FileHandle, offset: number): Promise<boolean> {
  if (offset === 0) return true;
  const b = Buffer.alloc(1);
  const bytesRead = await readAt(fh, b, 0, 1, offset - 1);
  return bytesRead === 1 && b[0] === NL;
}

/** Fill `buf` from `pos`; fewer bytes only at the end of the file. */
async function readFull(fh: FileHandle, buf: Buffer, len: number, pos: number): Promise<number> {
  let got = 0;
  while (got < len) {
    const bytesRead = await readAt(fh, buf, got, len - got, pos + got);
    if (bytesRead <= 0) break;
    got += bytesRead;
  }
  return got;
}

/** The file's list record (FileScan), or null when it is no pi session or its head can't be read. Throws on an I/O error. */
export async function scanFile(job: ScanJob): Promise<FileScan | null> {
  const fh = await open(job.path, "r");
  try {
    return await scanOn(fh, job);
  } finally {
    await fh.close();
  }
}

/**
 * The one pass. Each part has its own start, as its own pass had:
 * - head: the first byte, in CHUNK pieces, until it is known (read apart when the pass starts later);
 * - tail window: the last MAX_TAIL bytes;
 * - outline: lines from the last read's `resume` when the file only grew (its mark still there), else
 *   every line; the LAST that reads wins, as the first met walking back did;
 * - align: once a file has a marker, its compact entries from where the last read stopped (from the
 *   start when it no longer ends at a line start); before that, only a search for the marker over the
 *   bytes the marker search covered. When this search finds the file's first marker, entries are kept
 *   from that line on and only the lines before it are read once more (the whole file, readAlignScan,
 *   when the pass didn't start at the first byte);
 * - worker marks: complete lines from the last scan's `scanned`, unless the file is no bigger than then.
 * The read starts at the lowest of these and each part skips what lies before its own.
 */
async function scanOn(fh: FileHandle, job: ScanJob): Promise<FileScan | null> {
  const { path, size, prev, labels } = job;

  // Outline: carried only while the file grew and the bytes before the last resume are the same.
  const po = prev.outline;
  const grownO = po !== null && size >= po.size && (await bytesBefore(fh, po.resume)).equals(po.mark);
  const outlineFloor = grownO ? Math.max(0, po.resume - 1) : 0;
  const outlineFrom = grownO ? po.resume : 0;

  // The worktrees marker: carried while the file only grew (the outline's own check), searched from where the last
  // search stopped; else searched over the whole file. Already found: nothing to search.
  const pr = grownO && prev.readiness && size >= prev.readiness.size ? prev.readiness : null;
  const ready = { found: pr?.found ?? false, from: pr ? Math.max(0, pr.size - READINESS_MARKER.length) : 0 };
  const readyFrom = ready.found ? Infinity : ready.from;

  // Align: readAlignScan's modes.
  const pa = prev.align;
  const grownA = pa !== null && size >= pa.size;
  // `compact`: the file's entries are kept from `from` on; else only the marker is searched for, from `searchFrom`.
  // `prefix`: the marker search found the file's first marker in this pass, and switched to keeping entries from
  // the start of its line; the lines before it are read once more after the pass.
  const align = { compact: grownA && pa.found, from: 0, items: [] as AlignItem[], searchFrom: Infinity, consumed: 0, found: false, prefix: -1 };
  if (align.compact) {
    if (pa!.entries) {
      align.from = pa!.size;
      align.items = pa!.entries.slice();
    }
    if (!(size >= align.from && (await atLineStart(fh, align.from)))) {
      align.from = 0;
      align.items = [];
    }
  } else align.searchFrom = Math.max(0, (grownA ? pa!.size : 0) - ALIGN_MARKER.length);
  align.consumed = align.from;
  // What the line walk below finds (an object: TypeScript doesn't follow assignments made in a closure).
  const seen = { outline: null as TailOutline | null };

  // Worker marks: WorkerSessions.scanNow's rules.
  const pw = prev.worker;
  let worker: WorkerScan | null = null;
  let workerSeen: Set<string> | null = null;
  if (!(pw && size === pw.size)) {
    const from: WorkerScan = !pw || size < pw.size || size < pw.scanned ? { scanned: 0, size: 0, self: false, refs: [] } : pw;
    worker = { ...from, refs: [...from.refs], ...(from.names ? { names: { ...from.names } } : {}) };
    workerSeen = new Set(worker.refs);
  }
  const workerFrom = worker ? worker.scanned : Infinity;

  const tailFloor = Math.max(0, size - MAX_TAIL);
  const mainFrom = Math.min(tailFloor, outlineFloor, align.compact ? align.from : align.searchFrom, workerFrom, readyFrom);
  /** The marker search found the first marker at `at` (its line starts at `lineAt`): keep entries from that line on,
      when every line before it is a whole line this pass can read again (the pass started at the first byte). */
  const markerFound = (lineAt: number) => {
    align.found = true;
    if (mainFrom !== 0) return;
    align.compact = true;
    align.from = align.consumed = align.prefix = lineAt;
    align.items = [];
  };

  // The head: from the pass when it starts at the first byte, else read apart (it stops early).
  const head = new HeadParser(labels);
  if (mainFrom > 0) {
    const facts = await readHeadFrom(fh, labels, size);
    if (!facts) return null;
    head.done = true;
    head.result = facts;
  }

  const tail = Buffer.allocUnsafe(size - tailFloor);
  let lastNL = -1;
  let truncated = false;

  // The complete lines of `r` (it ends with a newline), at `at` in the file.
  const lines = (r: Buffer, at: number) => {
    if (r.length === 0) return;
    // Outline: every line holding the needle, from outlineFrom.
    if (at + r.length > outlineFrom) {
      const floor = Math.max(0, outlineFrom - at);
      for (let i = r.indexOf(OUTLINE_NEEDLE, floor); i >= 0; ) {
        const ls = Math.max(r.lastIndexOf(NL, i) + 1, floor);
        const le = r.indexOf(NL, i);
        const o = outlineOfLine(r.subarray(ls, le), labels);
        if (o) seen.outline = o;
        i = r.indexOf(OUTLINE_NEEDLE, le + 1);
      }
    }
    // Align.
    if (!ready.found && at + r.length > readyFrom && r.indexOf(READINESS_MARKER, Math.max(0, readyFrom - at)) >= 0) ready.found = true;
    if (!align.compact && !align.found && at + r.length > align.searchFrom) {
      const i = r.indexOf(ALIGN_MARKER, Math.max(0, align.searchFrom - at));
      if (i >= 0) markerFound(at + r.lastIndexOf(NL, i) + 1);
    }
    if (align.compact) {
      if (at + r.length > align.from) {
        let start = Math.max(0, align.from - at);
        for (let nl = r.indexOf(NL, start); nl !== -1; nl = r.indexOf(NL, start)) {
          const line = r.toString("utf8", start, nl);
          if (line.trim() !== "") {
            const it = compactLine(line);
            if (it) align.items.push(it);
          }
          start = nl + 1;
        }
        align.consumed = at + r.length;
      }
    }
    // Worker marks: the lines holding a needle, from the scan's start (a line cut by it is read from it).
    if (worker && at + r.length > workerFrom) {
      const floor = Math.max(0, workerFrom - at);
      let a = -2;
      let b = -2;
      for (let i = floor; ; ) {
        if (a !== -1 && a < i) a = r.indexOf(WORKER_A, i);
        if (b !== -1 && b < i) b = r.indexOf(WORKER_B, i);
        const hit = a < 0 ? b : b < 0 ? a : Math.min(a, b);
        if (hit < 0) break;
        const ls = Math.max(r.lastIndexOf(NL, hit) + 1, floor);
        const le = r.indexOf(NL, hit);
        considerLine(r.subarray(ls, le), worker, workerSeen!);
        i = le + 1;
      }
      worker.scanned = at + r.length;
    }
  };

  if (mainFrom < size) {
    const buf = Buffer.allocUnsafe(Math.min(PASS_CHUNK, size - mainFrom));
    let pos = mainFrom;
    // A line not yet ended, in pieces: joined once its newline comes, so a long line is copied once.
    let carry: Buffer[] = [];
    let carried = 0;
    while (pos < size) {
      const want = Math.min(buf.length, size - pos);
      const got = await readFull(fh, buf, want, pos);
      if (got <= 0) {
        truncated = true;
        break;
      }
      const chunk = buf.subarray(0, got);
      const at = pos;
      pos += got;
      if (!head.done) {
        for (let off = 0; off < got && !head.done; off += CHUNK) head.feed(chunk.subarray(off, Math.min(off + CHUNK, got)));
        if (head.done && !head.result) return null; // not a pi session: read no further
      }
      if (pos > tailFloor) {
        const from = Math.max(at, tailFloor);
        chunk.copy(tail, from - tailFloor, from - at, got);
      }
      const last = chunk.lastIndexOf(NL);
      if (last < 0) {
        carry.push(Buffer.from(chunk));
        carried += got;
      } else {
        const data = carried ? Buffer.concat([...carry, chunk]) : chunk;
        const dataAt = at - carried;
        const end = carried + last + 1;
        lines(data.subarray(0, end), dataAt);
        lastNL = dataAt + end - 1;
        carry = end < data.length ? [Buffer.from(data.subarray(end))] : [];
        carried = data.length - end;
      }
      if (got < want) {
        truncated = true;
        break;
      }
    }
    // The trailing bytes no newline ends: a line the outline still reads (it may be whole), and bytes the marker search covers.
    if (carried > 0) {
      const t = carry.length === 1 ? carry[0]! : Buffer.concat(carry);
      const tAt = pos - carried;
      if (tAt >= outlineFrom && (tAt === 0 || lastNL >= outlineFloor)) {
        const o = outlineOfLine(t, labels);
        if (o) seen.outline = o;
      }
      if (!align.compact && !align.found && t.indexOf(ALIGN_MARKER, Math.max(0, align.searchFrom - tAt)) >= 0) markerFound(tAt);
      if (!ready.found && t.indexOf(READINESS_MARKER, Math.max(0, readyFrom - tAt)) >= 0) ready.found = true;
    }
  }

  const facts = head.finish();
  if (!facts || typeof facts.header?.id !== "string") return null;

  let tailAnswers: FileScan["tail"] = null;
  if (!truncated) {
    const win: TailWindow = { buf: tail, bof: tailFloor === 0 };
    tailAnswers = { model: tailModelIn(win), context: tailContextIn(win), ...tailEndingIn(win, labels) };
  }

  let outline: OutlineScan | null = null;
  if (!truncated) {
    const resume = lastNL >= outlineFloor ? lastNL + 1 : outlineFloor;
    const markFrom = Math.max(0, resume - MARK_BYTES);
    const mark = markFrom >= tailFloor && resume <= size ? Buffer.from(tail.subarray(markFrom - tailFloor, resume - tailFloor)) : await bytesBefore(fh, resume);
    outline = { found: seen.outline ?? (grownO ? po.found : null), size, resume, mark };
  }

  let alignScan: AlignScan;
  if (truncated) alignScan = align.compact && align.prefix < 0 ? alignOf(align.items, align.consumed, size) : { size, found: false, summary: undefined };
  else if (align.compact) {
    // The lines before the first marker's: read once more, from the first byte (a few percent of a cold listing's bytes).
    if (align.prefix > 0) {
      const before: AlignItem[] = [];
      scanIo.bytes += align.prefix;
      await appendLines(fh, 0, align.prefix, (line) => {
        const it = compactLine(line);
        if (it) before.push(it);
      });
      align.items = before.concat(align.items);
    }
    alignScan = alignOf(align.items, align.consumed, size);
  } else if (align.found) {
    scanIo.bytes += size;
    alignScan = await readAlignScan(path, size, { size, found: true, summary: undefined });
  }
  else alignScan = { size, found: false, summary: undefined };
  if (job.leanAlign) alignScan = leanAlignScan(alignScan);

  if (worker) {
    worker.refs = [...workerSeen!];
    worker.size = size;
  }
  return { head: facts, tail: tailAnswers, outline, align: alignScan, worker, readiness: truncated ? null : { size, found: ready.found } };
}

const [WORKER_A, WORKER_B] = WORKER_NEEDLES as [Buffer, Buffer];

/** readAlignScan's answer from a file's compact entries (read up to `consumed`); never throws. */
function alignOf(items: AlignItem[], consumed: number, size: number): AlignScan {
  try {
    const branch = new BranchScan<AlignItem>(compactLine);
    branch.items = items;
    return { size: consumed, found: true, ...alignAnswersOf(branch.branch()), entries: items };
  } catch {
    return { size, found: false, summary: undefined };
  }
}
