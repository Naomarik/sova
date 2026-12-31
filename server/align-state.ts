import { open } from "node:fs/promises";
import type { HBlock, HEntry } from "../shared/harness";
import type { SessionAlign, SessionAlignOpen, SessionDifferencesCard } from "../shared/protocol";
import {
  alignResultOf,
  basisOfDecision,
  docLine,
  foldAlignments,
  openDocsOf,
  openQuestionsOf,
  optionLetter,
  questionState,
  recommendedText,
  type AlignDetails,
  type AlignDocument,
} from "../pi-config/extensions/mode/align.ts";
import { isLinkMessage } from "../shared/link-message";
import { isTopicBatch } from "../shared/topic-message";
import { parseWakeNudge } from "../shared/wake";
import { BranchScan, lineHead, lineMay, toHEntry } from "./harness/pi/reader";
import { stateViewOf } from "./harness/pi/state-view-of";
import { isSessionlessSender } from "../shared/senders";
import { isCardPicksOnly } from "../shared/transcript-cards";
import { MODE, OVERSEER_SENT, SESSION_SENT } from "./harness/state-kinds";

/**
 * The session list's side of alignments (§chat.alignment/session-mark): the mode extension's
 * `align` tool results, folded with the extension's own function (pi-config/extensions/mode/align.ts,
 * node builtins only), so the list, the transcript row (server/transcript.ts) and the TUI read one
 * shape.
 */

/** The open alignments that count as waiting: never a card of differences, which is optional. */
const countedDocsOf = (docs: readonly AlignDocument[]): AlignDocument[] => openDocsOf(docs).filter((doc) => !doc.differences);

/** SessionSummary.align from a branch's documents, or undefined when none is open (a card of differences isn't counted). */
export function sessionAlignOf(docs: readonly AlignDocument[]): SessionAlign | undefined {
  const open = countedDocsOf(docs);
  if (open.length === 0) return undefined;
  const asking = open.filter((doc) => openQuestionsOf(doc).length > 0);
  const lead = asking[asking.length - 1];
  return {
    openDocs: open.length,
    openQuestions: asking.reduce((n, doc) => n + openQuestionsOf(doc).length, 0),
    questionDocs: asking.length,
    ...(lead ? { lead: { id: lead.id, title: lead.title } } : {}),
  };
}

/** SessionSummary.alignOpen from a branch's documents: every open alignment but a card of differences, and its open questions, as
    the composer's waiting badge counts them (src/lib/waiting.ts waitingCounts), with none of the
    waiting rule's gates (alignAnswersOf); undefined when none is open. */
export function openAlignOf(docs: readonly AlignDocument[]): SessionAlignOpen | undefined {
  const open = countedDocsOf(docs);
  if (open.length === 0) return undefined;
  return { alignments: open.length, questions: open.reduce((n, doc) => n + openQuestionsOf(doc).length, 0) };
}

/** A branch's open alignments (not done or dropped), each with its open and live (not dropped)
    question counts, in fold order: what `sova_session` prints (§app.overseer/session-truth). `optional`: a card of differences.
    `entries` are raw session entries, root first. */
export function openAlignmentsOf(entries: readonly unknown[]): { id: string; title: string; open: number; total: number; optional?: true }[] {
  return openDocsOf(foldAlignments(entries).docs).map((doc) => ({
    id: doc.id,
    title: doc.title,
    open: openQuestionsOf(doc).length,
    total: doc.questions.filter((q) => !q.dropped).length,
    ...(doc.differences ? { optional: true as const } : {}),
  }));
}

/** What an Overseer reads of an open card of differences (§chat.alignment/session-mark). */
export const DIFFERENCES_OPEN = "A card of differences is open; it is optional.";

const flat = (s: string) => s.replace(/\s+/g, " ").trim();

function ago(ms: number, now: number): string {
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86_400) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86_400)}d ago`;
}

/** A transcript read's one row for an `align` result (§app.overseer/alignment-read): what the call
    changed, never the questions. "al_3 "Autonomy settings" · aligning · 2 of 5 open · q3 decided". */
export function alignRowText(d: Pick<AlignDetails, "doc" | "line" | "exempt">): string {
  if (d.doc) return `${flat(docLine(d.doc))}${d.line ? ` · ${d.line}` : ""}`;
  if (d.exempt) return `exempt — ${flat(d.exempt.why)}`;
  return d.line || "no change";
}

/** One alignment as `sova_alignment` prints it: its line, summary, then each live question with its
    options, recommendation and decision; a dropped question is one line with its reason. */
function alignmentBlock(doc: AlignDocument, now: number): string[] {
  const out = [docLine(doc), `  Summary: ${flat(doc.summary)}`];
  if (doc.phase === "dropped" && doc.droppedWhy) out.push(`  Dropped: ${flat(doc.droppedWhy)}`);
  for (const q of doc.questions) {
    const state = questionState(q);
    if (state === "dropped") {
      out.push(`  ${q.id} ${flat(q.topic)} — dropped: ${flat(q.dropped!.why)}`);
      continue;
    }
    out.push(`  ${q.id} ${flat(q.topic)} — ${state}`, `    Ask: ${flat(q.ask)}`);
    if (q.context) out.push(`    Context: ${flat(q.context)}`);
    q.options?.forEach((o, i) => out.push(`    ${optionLetter(i)}. ${flat(o.label)} — ${flat(o.tradeoff)}`));
    out.push(`    Recommendation: ${flat(recommendedText(q))} — ${flat(q.recommendation.why)}`);
    if (q.decision) {
      const at = Date.parse(q.decision.at);
      const who = { stated: "the user", "accepted-recommendation": "the recommendation accepted", automatic: "automatic", delegated: "delegated to the agent", unknown: "unknown" }[basisOfDecision(q.decision)];
      out.push(`    Decision (${who}${Number.isFinite(at) ? `, ${ago(at, now)}` : ""}): ${flat(q.decision.text)}`);
    }
  }
  return out;
}

/**
 * `sova_alignment`'s body (§app.overseer/alignment-read), from a branch's raw entries (root first),
 * folded with the extension's own fold: every open alignment, or the one `doc` names in any state.
 * `waits`: the session waits on the user's answers now. Throws a plain Error naming the branch's ids
 * when `doc` is not on it. Pure.
 */
export function alignmentText(entries: readonly unknown[], opts: { doc?: string; waits: boolean; now?: number }): string {
  const now = opts.now ?? Date.now();
  const docs = foldAlignments(entries).docs;
  let shown: AlignDocument[];
  if (opts.doc) {
    const one = docs.find((d) => d.id === opts.doc);
    if (!one) throw new Error(docs.length ? `No alignment ${opts.doc} in that session; it has ${docs.map((d) => d.id).join(", ")}.` : `No alignment ${opts.doc} in that session; it has none.`);
    shown = [one];
  } else shown = openDocsOf(docs);
  if (!shown.length) return "No open alignment in this session.";
  const waits = opts.waits ? "The session waits on the user's answers now." : "The session is not waiting on the user's answers (they spoke since, or align is off).";
  const cards = openDocsOf(shown).filter((d) => d.differences).length;
  // Why it isn't waiting is only for an ordinary alignment: a card of differences is never waited for.
  const said = [...(opts.waits || shown.length > cards ? [waits] : []), ...(cards ? [DIFFERENCES_OPEN] : [])];
  return [...said, ...shown.flatMap((d) => ["", ...alignmentBlock(d, now)])].join("\n");
}

/** The bytes every `align` tool result carries (JSON.stringify writes no space after the colon). */
export const ALIGN_MARKER = Buffer.from('"toolName":"align"');
const MARKER = ALIGN_MARKER;
const CHUNK = 256 * 1024;

/**
 * One session entry, kept only as far as the list needs it: its tree position, and the payloads the
 * fold and the "waiting" rule read (an align result's details, an align-doc or mode entry's data,
 * whether it is the user's own prompt). Everything else is its type and ids.
 */
export interface ScanEntry {
  type: string;
  id?: string;
  parentId?: string | null;
  customType?: string;
  data?: unknown;
  message?: { role: "toolResult"; toolName: "align"; isError?: boolean; details?: unknown };
  /** A user prompt the user typed (not a wake nudge or a partner's link message). */
  userPrompt?: true;
}

/**
 * How far a file's align read got, kept with its cached summary. Files without an `align` result are
 * only searched for the marker, never parsed. Once one is seen, every entry is kept compact and each
 * later read parses only the lines appended since.
 */
export interface AlignScan {
  /** Bytes read: the marker search's reach, or (once found) the end of the last complete line. */
  size: number;
  /** A marker was seen somewhere before `size`. */
  found: boolean;
  /** The fold's answer at `size` (only computed once `found`). */
  summary: SessionAlign | undefined;
  /** The same fold's open alignments by the composer's rule (openAlignOf), at `size`. Absent when none is open. */
  open?: SessionAlignOpen;
  /** The same fold's open card of differences (alignAnswersOf), at `size`. Absent when none has an open question. */
  differencesCard?: SessionDifferencesCard;
  /** Once found: the file's entries so far, compact. */
  entries?: ScanEntry[];
}

/** The scan without its stored entries: the same answer, but the next read of the grown file starts
    from the beginning (readAlignScan). The scan itself when it holds none. */
export function leanAlignScan(scan: AlignScan): AlignScan {
  return scan.entries ? { size: scan.size, found: scan.found, summary: scan.summary, ...(scan.open ? { open: scan.open } : {}), ...(scan.differencesCard ? { differencesCard: scan.differencesCard } : {}) } : scan;
}

/** Whether [from, size) of the file contains the marker, reading raw bytes (no JSON parse). */
async function hasMarker(path: string, from: number, size: number): Promise<boolean> {
  const fh = await open(path, "r");
  try {
    // Overlap each chunk by the marker's length so a marker split across two reads is still seen.
    let pos = Math.max(0, from - MARKER.length);
    const buf = Buffer.alloc(CHUNK + MARKER.length);
    while (pos < size) {
      const len = Math.min(buf.length, size - pos);
      const { bytesRead } = await fh.read(buf, 0, len, pos);
      if (bytesRead <= 0) return false;
      if (buf.subarray(0, bytesRead).includes(MARKER)) return true;
      // The end, or a file that shrank since its size was read: a short read would make no
      // progress (it returns only the overlap), and the loop would never end.
      if (pos + bytesRead >= size || bytesRead < len) return false;
      pos += bytesRead - MARKER.length;
    }
    return false;
  } finally {
    await fh.close();
  }
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** A block's text as the waiting rule joins a prompt: any block's `text` string, else "" (an unknown
    block is read as it was written). */
const blockText = (b: HBlock): string => {
  const raw: unknown = b.type === "unknown" ? b.raw : b;
  return isRecord(raw) && typeof raw.text === "string" ? raw.text : "";
};

/** A line as a ScanEntry, or null for a blank or malformed one. Most lines need only their place in
    the tree (lineHead), so most are never JSON-parsed. */
export function compactLine(line: string): ScanEntry | null {
  const head = lineHead(line);
  const wanted =
    lineMay(line, { tool: "align" }) || lineMay(line, { state: "align-doc" }) || lineMay(line, { state: "mode" }) || lineMay(line, { state: OVERSEER_SENT.type }) || lineMay(line, { state: SESSION_SENT.type }) || lineMay(line, "user");
  if (head && !wanted) return { type: head.type, id: head.id, parentId: head.parentId };
  let v: unknown;
  try {
    v = JSON.parse(line);
  } catch {
    return null;
  }
  if (!isRecord(v) || typeof v.type !== "string") return null;
  const e: ScanEntry = { type: v.type };
  if (typeof v.id === "string") e.id = v.id;
  if (typeof v.parentId === "string" || v.parentId === null) e.parentId = v.parentId as string | null;
  const h = toHEntry(v);
  if (h?.kind === "state" && (h.key === "align-doc" || h.key === "mode" || h.key === OVERSEER_SENT.type)) Object.assign(e, { customType: h.key, data: h.data });
  // Only an extension's or a card press's: another session's message still counts as a prompt here, so its mark isn't kept.
  if (h?.kind === "state" && h.key === SESSION_SENT.type && isSessionlessSender(String((h.data as { from?: { sessionId?: unknown } } | null)?.from?.sessionId ?? ""))) Object.assign(e, { customType: h.key, data: h.data });
  if (h?.kind === "tool-result" && h.tool === "align") e.message = { role: "toolResult", toolName: "align", isError: h.isError === true, details: h.details };
  if (h?.kind === "user") {
    const text = h.blocks.map(blockText).join("\n");
    if (parseWakeNudge(text) === null && !isLinkMessage(text) && !isTopicBatch(text) && !isCardPicksOnly(text)) e.userPrompt = true;
  }
  return e;
}

/**
 * Where a branch stands between the chat and the user: whether align is on (the newest `mode` entry says so; off takes
 * the tool away, so nothing could answer), the place of the user's last prompt, and of each document's newest change.
 * A message an Overseer sent (its `sova-overseer-sent` mark names the entry) is never the user's
 * prompt: alignment questions are the user's to answer (§app.project-overseer/coding-mode). Nor is an extension's
 * (a `sova-session-sent` mark with a sender id starting `ext:`, §app.extensions/name-badge). Nor a card's or an offer's
 * answer: a press's message (`card:`) or a message that is only gathered picks, so the question stays open and asked.
 */
function wordsOf(branch: readonly ScanEntry[]): { alignOn: boolean; lastUser: number; changed: Map<string, number> } {
  const view = stateViewOf(branch);
  const active = view.latest(MODE)?.data.active;
  const notTheUsers = new Set(view.list(OVERSEER_SENT).map((r) => r.data.targetId));
  for (const r of view.list(SESSION_SENT)) if (isSessionlessSender(r.data.from.sessionId)) notTheUsers.add(r.data.targetId);
  const changed = new Map<string, number>();
  let lastUser = -1;
  branch.forEach((e, i) => {
    if (e.userPrompt && !(e.id !== undefined && notTheUsers.has(e.id))) lastUser = i;
    else {
      const doc = alignResultOf(e)?.doc;
      if (doc) changed.set(doc.id, i);
    }
  });
  return { alignOn: !active || active.minorModes.includes("align"), lastUser, changed };
}

/**
 * A branch's list answers from one fold, as an AlignScan carries them.
 *
 * `summary`, what Needs you and push read: its open alignments, but only while the session waits on the user with align
 * on. Waiting = the newest align result that changed a document comes after the user's last prompt; once the user has
 * spoken again and the agent moved on without touching an alignment, its questions stay on the card and the chip but
 * leave Needs you, the row mark and push. A card of differences is optional: it is never counted, and a change to one
 * never makes another alignment wait again.
 *
 * `open`: openAlignOf, the row glyph's count. `differencesCard`: the open questions of a card of differences, whether
 * align is on to answer them, and whether the user has written nothing since the chat last changed it.
 */
export function alignAnswersOf(branch: readonly ScanEntry[]): Pick<AlignScan, "summary" | "open" | "differencesCard"> {
  const docs = foldAlignments(branch).docs;
  const { alignOn, lastUser, changed } = wordsOf(branch);
  const optional = new Set(docs.filter((doc) => doc.differences).map((doc) => doc.id));
  const lastDoc = Math.max(-1, ...[...changed].filter(([id]) => !optional.has(id)).map(([, at]) => at));
  const open = openAlignOf(docs);
  const cards = openDocsOf(docs).filter((doc) => optional.has(doc.id) && openQuestionsOf(doc).length > 0);
  return {
    summary: alignOn && lastDoc >= lastUser ? sessionAlignOf(docs) : undefined,
    ...(open ? { open } : {}),
    ...(cards.length
      ? {
          differencesCard: {
            questions: cards.reduce((n, doc) => n + openQuestionsOf(doc).length, 0),
            ...(alignOn ? { alignOn: true as const } : {}),
            ...(cards.some((doc) => (changed.get(doc.id) ?? -1) > lastUser) ? { noReplySince: true as const } : {}),
          },
        }
      : {}),
  };
}

/** A neutral entry as the extension's fold reads it (pi's entry shape): an `align` result or an `align-doc`
    record; null for anything the fold passes over. The same reading compactLine makes of a line. */
function foldEntryOf(h: HEntry | undefined): Record<string, unknown> | null {
  if (h?.kind === "tool-result" && h.tool === "align") return { type: "message", message: { role: "toolResult", toolName: "align", isError: h.isError === true, details: h.details } };
  if (h?.kind === "state" && h.key === "align-doc") return { type: "custom", customType: h.key, data: h.data };
  return null;
}

/** Every alignment document of a branch's neutral entries, root first, folded by the extension. */
export const alignDocsIn = (history: readonly (HEntry | undefined)[]): AlignDocument[] => foldAlignments(history.map(foldEntryOf)).docs;

/** openAlignmentsOf over neutral entries (a branch, or a transcript's row sources), root first. */
export const openAlignmentsIn = (history: readonly (HEntry | undefined)[]) => openAlignmentsOf(history.map(foldEntryOf));

/** alignmentText over neutral entries, root first. */
export const alignmentTextIn = (history: readonly (HEntry | undefined)[], opts: { doc?: string; waits: boolean; now?: number }) =>
  alignmentText(history.map(foldEntryOf), opts);

/**
 * A session file's alignments for the list, read incrementally. Until an `align` result appears the
 * file is only searched for the marker, resuming where the last search stopped. From then on its
 * entries are kept compact and only the complete lines appended since the last read are parsed; the
 * active branch is walked over the compact list. A file that shrank, or was rewritten so the last
 * read no longer ends at a line start, is read again from the beginning. Never throws: an
 * unreadable file has none.
 */
export async function readAlignScan(path: string, size: number, prev: AlignScan | null): Promise<AlignScan> {
  try {
    const grown = prev !== null && size >= prev.size;
    if (!(grown && prev.found)) {
      const found = await hasMarker(path, grown ? prev.size : 0, size);
      if (!found) return { size, found: false, summary: undefined };
    }
    // Carried on from the last read (BranchScan starts over itself when that no longer ends at a line start).
    const scan = new BranchScan<ScanEntry>(compactLine);
    if (grown && prev.found && prev.entries) {
      scan.size = prev.size;
      scan.items = prev.entries;
    }
    await scan.grow(path, size);
    return { size: scan.size, found: true, ...alignAnswersOf(scan.branch()), entries: scan.items };
  } catch {
    return { size, found: false, summary: undefined };
  }
}
