// Older transcript rows on demand: `GET /api/transcript` with `tail`, `before` or `from`
// (TranscriptRows in shared/protocol.ts). A view that asked its socket for the newest rows alone
// (`?tail=rest`) fetches the rest here when it wants them: the chunk above what it holds as the
// reader scrolls up, the range down to a jump's target in one request, all of it in the background
// for a browser on this machine. Read from the file with our own parser, never a runtime, never a
// write; normalized over the whole active branch as the hello and the snapshot are, and cut with
// their rules (server/tail-hello.ts), so what the socket sent and what comes from here concatenate.
// On wire 2 (`wire=2`) the same rows go out mapped (server/wire-rows.ts), cut where wire 1 cuts them.
//
// One read per change (size + mtime), then only what a file grew by: PiFileFold (the pi adapter's one
// incremental reader) parses the appended lines and reuses the entries it folded, so the rows of the
// entries before them are kept as they were built, each with its wire-1 JSON (whose lengths every cut
// is measured by). An appended entry that changes how an EARLIER row reads — the newest MCP server
// list, the newest align document, the newest /explain run, a marker naming a shell before it — makes
// the branch's facts differ (transcript.ts `factsKey`), and then every row is built again: a cached row
// never reads differently from what a whole build gives.
//
// Above PAGE_ABOVE bytes of file the parsed entries and rows are not kept, nor is any row's encoding: the
// row index (each row's id, kind, JSON length and entry, where each entry sits in the file), the lengths the
// cuts are made by and the light rows are, and a window of rows is built again from the file's bytes when an
// answer needs one, then encoded on the wire it is sent on. Totals, jumps and scroll-back stay exact; the
// memory a long chat holds does not grow with its text.

import { createHash } from "node:crypto";
import { stat } from "node:fs/promises";
import { DESIGN_TOOL, isDesignCardDetails } from "../shared/design";
import { fileToolUse } from "../shared/document-files";
import type { HEntry } from "../shared/harness";
import { isLinkTool } from "../shared/link-tools";
import type { ContextInfo, LightDrawing, TranscriptItem, WireVersion } from "../shared/protocol";
import { cardResultOfRow, entryOfRow, summarize } from "../shared/row-counts";
import { normalizeTourCardDetails, TOUR_TOOLS } from "../shared/tour";
import { PARSE_SLICE_MS } from "./jsonl";
import { entriesAt, PiFileFold, type LineSpan, type PiFoldView } from "./harness/pi/reader";
import type { ContextEntry } from "./harness/pi/usage";
import type { TimedEntry } from "./time-spent-figures";
import {
  buildFacts,
  extendFacts,
  factsKey,
  hiddenBy,
  NO_FACTS,
  rowState,
  rowsOf as historyRows,
  rowsOfEntry,
  rowsWithFacts,
  type BuildFacts,
  type BuildState,
} from "./transcript";
import { chunkStart, HISTORY_CHUNK_CHARS, rangeStart, TAIL_CHARS, TAIL_MIN_ROWS, tailStart, type CutRow } from "./tail-hello";
import type { ReplyTimings } from "./reply-facts";
import { drawingsOf } from "./vis-fences";
import { rowFor } from "./wire-rows";

/** One row's place, kept for every row even where the rows themselves are not: the least the cuts read
    (server/tail-hello.ts CutRow), and where the row came from. */
interface RowMeta extends CutRow {
  /** The branch entry it came from. */
  entry: number;
  /** A baton mark's shape, where the cuts read it. */
  batonMark?: { kind: string; phase?: string };
  /** The /explain run it reports, when it reports one. */
  explain?: string;
  /** A tool row's call id, when it has one. */
  call?: string;
}

/** What the fold keeps of one line: the entry (dropped above the page limit), its id, where it is, and the
    few fields the readers of a whole branch look at (server/time-spent-figures.ts, harness/pi/usage.ts). */
interface EntryDigest {
  id: string | null;
  h: HEntry | null;
  offset: number;
  length: number;
  timed: TimedEntry;
  context?: ContextEntry;
}

/** The fields of an entry that the context fill reads, when it reads any (usage.ts `contextOfBranch`). */
function contextOf(h: HEntry): ContextEntry | undefined {
  switch (h.kind) {
    case "assistant":
      if (h.contextTokens === undefined) return undefined;
      return { kind: "assistant", contextTokens: h.contextTokens, ...(h.provider ? { provider: h.provider } : {}), ...(h.model ? { model: h.model } : {}) };
    case "setting":
      return h.what === "model" ? { kind: "setting", what: "model", provider: h.provider, modelId: h.modelId } : undefined;
    case "compaction":
      return { kind: "compaction" };
    case "summary":
      return h.of === "compaction" && h.inMessage ? { kind: "summary", of: h.of, inMessage: true } : undefined;
    default:
      return undefined;
  }
}

const digestOf = (h: HEntry, span: LineSpan): EntryDigest => ({
  id: h.id,
  h,
  offset: span.offset,
  length: span.length,
  timed: { kind: h.kind, ...(h.at ? { at: h.at } : {}), ...("stop" in h && h.stop ? { stop: h.stop } : {}), ...("inMessage" in h && h.inMessage ? { inMessage: true } : {}) },
  ...(contextOf(h) ? { context: contextOf(h)! } : {}),
});

/** One file's rows and how they were made. */
/** A wire's light rows, joined by "," into what an answer sends: `starts[i]` is where row i begins in
    `json`, and `starts[count]` is its end, so a slice [from, end) is cut out without encoding a row again. */
interface LightCache {
  count: number;
  json: string;
  starts: number[];
}

export interface Rows {
  path: string;
  /** Size and mtime the file had when it was read: a different one reads it again. */
  stamp: string;
  fold: PiFileFold<EntryDigest>;
  /** The active branch's entries as the last read gave them (by identity: an append keeps them). */
  branch: EntryDigest[];
  /** How many of the fold's entries (`all`) contributed to fileIds. */
  allSeen: number;
  /** The branch-wide facts the rows were built under (transcript.ts BuildFacts). */
  facts: BuildFacts;
  /** `factsKey(facts)`: an append compares it to know an earlier row still reads as it did. */
  key: string;
  /** The running model the last row was built with. */
  state: BuildState;
  /** Above PAGE_ABOVE: rows are not kept, only the index and the light rows. */
  paged: boolean;
  /** This row set's version (LightTranscript.set): the light answer sends it, and an `after=` ask carries it
      back. An append keeps it; a set built again (a rebuild, a first read) has another one, so a page's copy
      that outlived it is answered the whole branch. */
  set: string;
  /** Every row; above the limit none (see `window`). */
  items: TranscriptItem[];
  /** Each row's JSON on wire 1, whose lengths (`sizes`) every cut is made by; above the limit empty, and a
      window's rows are encoded when it is asked for. */
  json: string[];
  sizes: number[];
  /** Every row's place, in order. */
  metas: RowMeta[];
  /** Above the limit: each branch entry's first row (-1 when the facts hide its rows), and the model a
      build from that entry onward starts with. */
  entryRow: number[];
  models: { entry: number; model: string }[];
  /** Above the limit: each row as the light view reads it, and a command's wire-1 light JSON. */
  lightItems: TranscriptItem[];
  lightShell: Map<number, string>;
  /** Above the limit: the rows summarize must read whole (a card's details are not in a light row). */
  summaryRows: Map<number, TranscriptItem>;
  /** The light view's rows on wire 1, encoded once per row set and kept per row. */
  lightV1?: LightCache;
  /** Wire 2's: the same rows mapped by server/wire-rows.ts, a function of the row set alone. */
  lightV2?: LightCache;
  /** Each row's JSON on wire 2, made on its first ask (a hole until then). */
  json2?: string[];
  /** The measured replies' version (ReplyTimings.v) json2 was made with: another one makes it again. */
  json2v?: string;
  /** Every entry id in the file (the header's included), and those on the active branch. */
  fileIds: Set<string>;
  branchIds: Set<string>;
  /** Row id → index, made on first use. */
  at?: Map<string, number>;
  /** What keeping it costs, roughly: the file's bytes and its rows' JSON, or, above the limit, about one
      encoding per row (its light row and its length). */
  weight: number;
}

/** Files kept: a view scrolling up, prefetching, or opening tool cards asks for one file many times
    running. At most KEEP files and CACHE_BYTES of weight; the newest is kept whatever its size. */
const KEEP = 3;
const CACHE_BYTES = 24 * 1024 * 1024;
/** Above this much file, its parsed entries and rows are not held (the module's header): what a long chat
    costs the server stays bounded, and a window is read from its bytes when an answer needs one. */
const PAGE_ABOVE = 32 * 1024 * 1024;
let pageAbove = PAGE_ABOVE;

/** Tests: page above `bytes` (0: never), so one file's answers can be compared as a build that holds its rows
    and as one that pages them. A cached read of the other kind builds again by itself (its `paged` differs). */
export function pageAboveForTests(bytes: number): void {
  pageAbove = bytes;
}
const cache = new Map<string, Rows>();

/** A row set's version (`Rows.set`): one build's own. It must not repeat within a process, nor across a
    restart a page's copy outlives (the page compares it), so a random prefix per process and a counter. */
const SET_RUN = Math.random().toString(36).slice(2, 10);
let sets = 0;
const newSet = (): string => `${SET_RUN}-${++sets}`;

/** Above PAGE_ABOVE bytes a whole-list read (allRows) builds every row; it keeps what it built while the
    file does not change, so a reader that asks again (the Overseer's) reads and builds nothing, and at most
    two such lists are kept (the file's stamp tells a changed one). */
const WHOLE_KEEP = 2;
const wholeRows = new Map<string, { stamp: string; rows: TranscriptItem[] }>();

/** How long an encode or a window read runs before it lets the event loop run (PARSE_SLICE_MS). */
let sliceMs = PARSE_SLICE_MS;
let sliceYield = (): Promise<void> => new Promise<void>((r) => setImmediate(r));

/** Tests: encode and parse in slices of `ms` (0 lets the event loop run between rows), and with `onYield`, let
    that hold the read at each slice, so a test can do something while the rows are held. */
export function sliceMsForTests(ms = PARSE_SLICE_MS, onYield?: () => Promise<void>): void {
  sliceMs = ms;
  sliceYield = onYield ?? (() => new Promise<void>((r) => setImmediate(r)));
}

/** A test's failure for one read: `path`'s next load throws after it reads the file, as a build that fails
    does, so the test can see what the cache it leaves does to the next read. */
let failLoad = "";
export function failLoadForTests(path: string): void {
  failLoad = path;
}

/** Tests: whether a file's rows are in the cache (a read that throws must leave none). */
export const cachedRowsForTests = (path: string): boolean => cache.has(path);

const encode1 = (it: TranscriptItem): string => JSON.stringify(it.kind === "shell" ? rowFor(it, 1) : it);

function trim(): void {
  let total = 0;
  for (const r of cache.values()) total += r.weight;
  while (cache.size > 1 && (cache.size > KEEP || total > CACHE_BYTES)) {
    const oldest = cache.keys().next().value!;
    total -= cache.get(oldest)!.weight;
    cache.delete(oldest);
  }
}

function newRows(path: string, paged: boolean): Rows {
  return {
    path,
    stamp: "",
    fold: new PiFileFold<EntryDigest>(digestOf),
    branch: [],
    allSeen: 0,
    facts: NO_FACTS,
    key: factsKey(NO_FACTS),
    state: {},
    paged,
    set: newSet(),
    items: [],
    json: [],
    sizes: [],
    metas: [],
    entryRow: [],
    models: [],
    lightItems: [],
    lightShell: new Map(),
    summaryRows: new Map(),
    fileIds: new Set(),
    branchIds: new Set(),
    weight: 0,
  };
}

/** The light view's row for a built row, and (for a command, whose wire-1 light row is its old plain row
    with its output) the wire-1 JSON it sends for it. */
function keptLight(rows: Rows, i: number, it: TranscriptItem): void {
  const light = lightRow(it);
  rows.lightItems[i] = light;
  if (it.kind === "shell") rows.lightShell.set(i, JSON.stringify(lightRow(legacyShell(it))));
  if (it.meta !== undefined && cardResultOfRow(it) !== undefined) rows.summaryRows.set(i, it);
}

/** Wire 1's plain row of a command (§chat.shell-mode/card): what the light view has always mapped. */
const legacyShell = (it: TranscriptItem): TranscriptItem => rowFor(it, 1);

/** One entry's rows added to `rows`, and its place in the index (and its model, above the limit). */
function addEntry(rows: Rows, entry: number, items: readonly TranscriptItem[]): void {
  const start = rows.metas.length;
  for (const it of items) {
    const json = encode1(it);
    const meta: RowMeta = { id: it.id, kind: it.kind, entry };
    if (it.batonMark) meta.batonMark = { kind: it.batonMark.kind, ...("phase" in it.batonMark ? { phase: it.batonMark.phase } : {}) };
    if (it.report?.explain?.id) meta.explain = it.report.explain.id;
    if (it.toolCallId) meta.call = it.toolCallId;
    rows.metas.push(meta);
    // Above the limit the encoding is measured and let go: `sizes` is what the cuts read, and a window's
    // rows are encoded again when an answer sends them (jsonOn).
    rows.sizes.push(json.length);
    if (rows.paged) keptLight(rows, rows.metas.length - 1, it);
    else {
      rows.json.push(json);
      rows.items.push(it);
    }
  }
  if (rows.paged) {
    rows.entryRow[entry] = rows.metas.length > start ? start : -1;
    if (items.length) {
      const h = rows.branch[entry]?.h;
      if (h && h.kind === "setting" && h.what === "model") rows.models.push({ entry, model: `${h.provider}/${h.modelId}` });
    }
  }
}

/** `rows` built again from the whole file: every row, its JSON and its place (above the limit the parsed
    entries are let go afterwards). A FRESH `Rows` is filled and the caller swaps it into the cache: a reader
    that holds the old one across an await finishes over its own rows, never a mix of the two (only `grow`
    appends in place, and it never replaces an index a reader already has). */
function rebuild(old: Rows, view: PiFoldView<EntryDigest>): Rows {
  const rows = newRows(old.path, old.paged);
  // Only what differs from a fresh set: the fold the view came from (it holds what was parsed, not the rows),
  // the branch, the facts built over it and the state a build starts with. Every other field is empty as
  // `newRows` leaves it.
  rows.fold = old.fold;
  const branch = view.branch;
  // A paged read lets its entries go once they are built, so a fold that still holds some of them is never
  // built over: `load` reads the file again instead. Reaching one here is a bug, and throwing (rather than
  // dereferencing null) makes `load` drop the cache entry, so the next read starts from nothing.
  const hs = branch.map((d) => {
    if (!d.h) throw new Error("transcript-rows: a rebuild over entries that were let go");
    return d.h;
  });
  const facts = buildFacts(hs);
  rows.branch = branch;
  rows.facts = facts;
  rows.key = factsKey(facts);
  rowsWithFacts(hs, facts, (i) => i, 0, rows.state, (entry, items) => addEntry(rows, entry, items));
  weighRows(rows, view.stat.size);
  addIds(rows, view);
  // Above the limit the entries themselves are let go (each row that needs one reads its bytes again).
  if (rows.paged) for (const d of view.all) d.h = null;
  return rows;
}

/** What `rows` costs: the file's bytes, or (above the limit) about one encoding per row (the light rows and
    the lengths kept), plus 40 bytes per index. */
function weighRows(rows: Rows, fileSize = 0): void {
  let json = 0;
  for (const n of rows.sizes) json += n;
  rows.weight = (rows.paged ? json : fileSize + json) + rows.metas.length * 40;
}

/** The ids the fold's entries added since the last read: every entry's, the header's included (what
    parsePiBranch's `ids` held). */
function addIds(rows: Rows, view: PiFoldView<EntryDigest>): void {
  for (let i = rows.allSeen; i < view.all.length; i++) {
    const id = view.all[i]!.id;
    if (typeof id === "string") rows.fileIds.add(id);
  }
  rows.allSeen = view.all.length;
  if (typeof view.header?.id === "string") rows.fileIds.add(view.header.id);
  const ids = new Set<string>();
  for (const id of view.branchIds) if (typeof id === "string") ids.add(id);
  rows.branchIds = ids;
}

/**
 * `rows` with the branch's appended entries built (the bytes after what it already has), or false when
 * this read can't be an append of that branch: it shrank, an entry was replaced or reordered, or an
 * appended entry changes how an earlier row reads (then every row is built again).
 */
function grow(rows: Rows, view: PiFoldView<EntryDigest>): boolean {
  const branch = view.branch;
  const had = rows.branch.length;
  if (branch.length < had) return false;
  for (let i = 0; i < had; i++) if (branch[i] !== rows.branch[i]) return false;
  const added: HEntry[] = [];
  for (let i = had; i < branch.length; i++) {
    const h = branch[i]!.h;
    if (!h) return false;
    added.push(h);
  }
  const facts = extendFacts(rows.facts, added, had);
  if (factsKey(facts) !== rows.key) return false;
  rows.facts = facts;
  // The new branch before its entries are built: addEntry reads each entry's HEntry from it (a model change
  // appended has to reach `models`, or a later window builds its reply with the model before it).
  rows.branch = branch;
  const hs = branch.map((d) => d.h!) as HEntry[];
  const first = rows.metas.length;
  rowsWithFacts(hs, facts, (i) => i, had, rows.state, (entry, items) => addEntry(rows, entry, items));
  if (rows.metas.length !== first) {
    // The light rows kept per wire stay: an append adds rows, it never re-reads the ones before it.
    rows.json2 = undefined;
    rows.at = undefined;
  }
  // As a rebuild leaves them above the limit: the entries are read from the file again when a window needs one.
  if (rows.paged) for (const d of view.all) d.h = null;
  weighRows(rows, view.stat.size);
  return true;
}

async function load(path: string): Promise<Rows> {
  try {
    const st = await stat(path);
    const stamp = `${st.size}:${st.mtimeMs}`;
    const had = cache.get(path);
    const paged = pageAbove > 0 && st.size > pageAbove;
    if (had && had.stamp === stamp && had.paged === paged) {
      cache.delete(path);
      cache.set(path, had);
      return had;
    }
    let rows = had && had.paged === paged ? had : newRows(path, paged);
    let view = await rows.fold.read(path, { sliceMs: PARSE_SLICE_MS });
    if (failLoad === path) {
      failLoad = "";
      throw new Error("transcript-rows: an injected read failure");
    }
    // Only an append may write into the rows a reader may be holding; a build fills a fresh set and swaps it in.
    if (rows === had && grow(rows, view)) addIds(rows, view);
    else {
      // Above the limit a read lets its entries go (`h` null) once they are built, and such a fold can't be
      // built over. A change that isn't a plain append (a fork, a rewind, an align document, an /explain run,
      // a shell-run marker, an MCP list…) starts again from the file, as a first read does.
      if (rows.paged && view.branch.some((d) => !d.h)) {
        rows = newRows(path, paged);
        view = await rows.fold.read(path, { sliceMs: PARSE_SLICE_MS });
      }
      rows = rebuild(rows, view);
    }
    rows.stamp = stamp;
    cache.delete(path);
    cache.set(path, rows);
    trim();
    return rows;
  } catch (e) {
    // One failed build must not poison later reads: the next one starts from a fold of its own.
    cache.delete(path);
    throw e;
  }
}

/** Each path's read in progress, and the one that follows it for callers who came during it. */
const reads = new Map<string, { running: Promise<Rows>; next?: Promise<Rows> }>();

/**
 * A session file's rows (`server/transcript-rows.ts`'s header): stat first, then only the bytes the file grew
 * by, and the rows of the entries already folded kept as they were built. One read per path at a time; a
 * caller who arrives during a read waits for the next one, so a read never sees a file mid-change.
 */
export function rowsOf(path: string): Promise<Rows> {
  const read = reads.get(path);
  if (read) return (read.next ??= read.running.then(() => rowsOf(path)));
  const started = {
    running: load(path).finally(() => {
      if (reads.get(path) === started) reads.delete(path);
    }),
  };
  reads.set(path, started);
  return started.running;
}

// ---- A chat's own branch (its hello and cut, reused across attaches) -------------------------------

/** A chat's built history: the rows of a branch the harness holds, and each one's wire-1 JSON. */
export interface BranchRows {
  items: TranscriptItem[];
  json: string[];
  sizes: number[];
}

const BRANCH_KEEP = 4;
const branchRows: { entries: readonly HEntry[]; rows: BranchRows }[] = [];
/** The wire-1 JSON and sizes of a row list made by `rowsOfBranch`, for cutTail (server/tail-hello.ts). */
const encoded = new WeakMap<readonly TranscriptItem[], { json: string[]; sizes: number[] }>();

/**
 * The rows of a chat's own branch (its in-memory entries, not its file), built once and reused while the
 * branch stays the same: an attach's hello and its cut then cost the cut, not the build. The branch is
 * `harness.branch()`'s, a new array each call over the same entry objects — so the same leaf, the same
 * length and the same entries by identity is the same history, and one that moved is built again.
 */
export function rowsOfBranch(branch: readonly HEntry[]): BranchRows {
  for (let i = 0; i < branchRows.length; i++) {
    const hit = branchRows[i]!;
    if (sameBranch(hit.entries, branch)) {
      branchRows.splice(i, 1);
      branchRows.unshift(hit);
      return hit.rows;
    }
  }
  const items = historyRows(branch);
  const json = items.map(encode1);
  const rows: BranchRows = { items, json, sizes: json.map((s) => s.length) };
  branchRows.unshift({ entries: branch.slice(), rows });
  branchRows.length = Math.min(branchRows.length, BRANCH_KEEP);
  encoded.set(rows.items, { json: rows.json, sizes: rows.sizes });
  return rows;
}

function sameBranch(a: readonly HEntry[], b: readonly HEntry[]): boolean {
  if (a.length !== b.length) return false;
  if (a.length === 0) return true;
  if (a[a.length - 1]!.id !== b[b.length - 1]!.id) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** `items`'s wire-1 JSON and lengths when they were built by `rowsOfBranch`, else null. */
export function encodedRows(items: readonly TranscriptItem[]): { json: readonly string[]; sizes: readonly number[] } | null {
  const hit = encoded.get(items);
  return hit && hit.json.length === items.length ? hit : null;
}

/** Forget every parsed file and built branch (tests). */
export const clearRowsCache = (): void => {
  cache.clear();
  wholeRows.clear();
  reads.clear();
  branchRows.length = 0;
};

// ---- Rows from the index, or from the file above the limit ----------------------------------------

/** Where a build from branch entry `entry` starts: the model in effect before it. */
function modelAt(rows: Rows, entry: number): string | undefined {
  let model: string | undefined;
  for (const m of rows.models) {
    if (m.entry > entry) break;
    model = m.model;
  }
  return model;
}

/** A test's measure of what building a window costs, counted rather than timed: the bytes it read from the
    file, and the entries its lookup laid out plus the lines it looked up (`looks`). Laid out once and looked
    up per line, that stays the window's own size; a scan of the branch for every line would count their
    product. Production passes none. */
export interface WindowRead {
  bytes: number;
  looks: number;
}

/** Rows `[from, end)` built from the file's bytes (above the limit; else a slice of the kept rows). */
export async function windowOf(rows: Rows, from: number, end: number, read?: WindowRead): Promise<TranscriptItem[]> {
  if (!rows.paged) return rows.items.slice(from, end);
  if (from >= end) return [];
  const e0 = rows.metas[from]!.entry;
  const e1 = rows.metas[end - 1]!.entry;
  const first = rows.branch[e0]!;
  const last = rows.branch[e1]!;
  const hs = new Array<HEntry | null>(rows.branch.length).fill(null);
  // The window's entries by the offset their line starts at, laid out once: a line finds its entry in one
  // lookup instead of a scan of the branch. Offsets are unique (one entry per line), so this is the entry
  // that scan found, and a line off the branch (a rewind's abandoned turn) finds none, as before.
  const entryAt = new Map<number, number>();
  for (let e = e0; e <= e1; e++) entryAt.set(rows.branch[e]!.offset, e);
  const lines = await entriesAt(rows.path, first.offset, last.offset + last.length - first.offset, {
    sliceMs,
    yieldTurn: sliceYield,
    ...(read ? { count: read } : {}),
  });
  for (const { offset, h } of lines) {
    const e = entryAt.get(offset);
    if (e !== undefined) hs[e] = h;
  }
  if (read) read.looks += entryAt.size + lines.length;
  const facts = rows.facts;
  const state: BuildState = { model: modelAt(rows, e0) };
  const seen = rowState(facts, state);
  const out: TranscriptItem[] = [];
  for (let e = e0; e <= e1; e++) {
    const h = hs[e];
    if (!h) continue;
    if (hiddenBy(h, e, facts)) continue;
    for (const it of rowsOfEntry(h, `line${e}`, seen)) out.push(it);
  }
  return out.slice(from - rows.entryRow[e0]!, end - rows.entryRow[e0]!);
}

/** The rows alignFacts reads (server/time-spent-figures.ts): the built rows, or above the limit their light
    form, which keeps an align row's document and the time on it, all alignFacts looks at. */
export function alignRows(rows: Rows): readonly TranscriptItem[] {
  return rows.paged ? rows.lightItems : rows.items;
}

/** Every row of the file (a reader that needs the whole list): above the limit they are read in one window,
    and kept while the file does not change, so a reader that asks again builds nothing. */
export async function allRows(path: string): Promise<TranscriptItem[]> {
  const rows = await rowsOf(path);
  if (!rows.paged) return rows.items;
  const had = wholeRows.get(path);
  if (had && had.stamp === rows.stamp) return had.rows;
  const items = await windowOf(rows, 0, rows.metas.length);
  wholeRows.delete(path);
  wholeRows.set(path, { stamp: rows.stamp, rows: items });
  while (wholeRows.size > WHOLE_KEEP) wholeRows.delete(wholeRows.keys().next().value!);
  return items;
}

/**
 * The rows that hold tool calls `ids` (a tool row's id), with the result row each call pairs with: a
 * reader that needs a few rows of a long chat (the content behind a card) reads only the entries that
 * hold them, never the whole branch (server/transcript-tool.ts).
 */
export async function rowsForCalls(path: string, ids: readonly string[], read?: WindowRead): Promise<TranscriptItem[]> {
  const rows = await rowsOf(path);
  const want = new Set(ids);
  const calls = new Set<string>();
  const held: number[] = [];
  for (let i = 0; i < rows.metas.length; i++) {
    const m = rows.metas[i]!;
    if (!want.has(m.id)) continue;
    held.push(i);
    if (m.call) calls.add(m.call);
  }
  // A call's row is useless without its result: both are rows of the same call, and the tool content
  // reads the pair (transcript.ts toolContents).
  for (let i = 0; calls.size > 0 && i < rows.metas.length; i++) {
    const c = rows.metas[i]!.call;
    if (c !== undefined && calls.has(c)) held.push(i);
  }
  const at = [...new Set(held)].sort((a, b) => a - b);
  const out: TranscriptItem[] = [];
  // Rows next to each other come out of one read of their entries.
  for (let k = 0; k < at.length; ) {
    let j = k;
    while (j + 1 < at.length && at[j + 1] === at[j]! + 1) j++;
    out.push(...(await windowOf(rows, at[k]!, at[j]! + 1, read)));
    k = j + 1;
  }
  return out;
}

/** The one row `id` names on the file's active branch, whole, or null: above the limit only its own entry is
    read from the file (server/transcript-image.ts). */
export async function rowById(path: string, id: string, read?: WindowRead): Promise<TranscriptItem | null> {
  const rows = await rowsOf(path);
  const i = indexOfRow(rows, id);
  return i < 0 ? null : ((await windowOf(rows, i, i + 1, read))[0] ?? null);
}

/** The branch's entries as far as the context fill reads them: an HEntry, or above the limit the few fields
    contextOfBranch looks at (server/harness/pi/usage.ts). */
function contextEntries(rows: Rows): ContextEntry[] {
  const out: ContextEntry[] = [];
  for (const d of rows.branch) if (d.context) out.push(d.context);
  return out;
}

/** The branch as the waiting and span figures read it (server/time-spent-figures.ts `waitingMs`, `agentSpans`):
    every entry's kind, time, stop reason and in-message mark, and nothing else. */
export function timedBranch(rows: Rows): TimedEntry[] {
  return rows.branch.map((d) => d.timed);
}

// ---- Older rows on demand: GET /api/transcript?tail=… ----------------------------------------------

/** Rows [from, end)'s JSON on `wire`. Wire 2's is made per row on its first ask, only for the rows an answer
    sends; a row without facts is the same on both wires. */
async function jsonOn(rows: Rows, wire: WireVersion, from: number, end: number, replies: ReplyTimings | null = null): Promise<string[]> {
  // A build that keeps every row has its wire-1 encodings already; above the limit none is kept, so the
  // window's rows are built and encoded here, as wire 2's are.
  if (wire === 1 && !rows.paged) return rows.json.slice(from, end);
  const items = await windowOf(rows, from, end);
  if (wire === 1) return items.map(encode1);
  const v = replies?.v ?? "";
  if (rows.json2 && rows.json2v !== v) rows.json2 = undefined;
  rows.json2v = v;
  const json2 = (rows.json2 ??= new Array<string>(rows.metas.length));
  const out: string[] = [];
  let made = 0;
  for (let i = from; i < end; i++) {
    let s = json2[i];
    if (s === undefined) {
      const it = items[i - from]!;
      s = json2[i] = it.meta === undefined && it.kind !== "shell" ? (rows.paged ? encode1(it) : rows.json[i]!) : JSON.stringify(rowFor(it, 2, replies?.get));
      made += s.length;
    }
    out.push(s);
  }
  if (made) {
    rows.weight += made;
    trim();
  }
  return out;
}

const indexOfRow = (rows: Rows, id: string): number => {
  if (!rows.at) {
    rows.at = new Map();
    rows.metas.forEach((m, i) => rows.at!.set(m.id, i));
  }
  return rows.at.get(id) ?? -1;
};

/** The row an entry (or row) id lands on, as the thread's own lookup does (src/lib/tail-render
    `rowIndexFor`): its own row or its first block's, then, for a block id, its entry's. */
function targetIndex(rows: Rows, id: string): number {
  const find = (x: string): number => {
    const own = indexOfRow(rows, x);
    if (own >= 0) return own;
    const prefix = `${x}:`;
    return rows.metas.findIndex((m) => m.id.startsWith(prefix));
  };
  const own = find(id);
  if (own >= 0) return own;
  const entry = entryOfRow(id);
  return entry === id ? -1 : find(entry);
}

export interface RowsQuery {
  tail?: boolean;
  before?: string;
  from?: string;
  explain?: string;
  leaf?: string;
  chars?: number;
}

export type RowsAnswer = { status: 200; body: string } | { status: 404 | 409; error: string; code: "missing" | "moved" };

/** Whether the query asks for rows (TranscriptRows) rather than the whole branch. */
export const asksForRows = (q: RowsQuery): boolean => !!(q.tail || q.before || q.from || q.explain);

const MIN_CHARS = 16 * 1024;
const MAX_CHARS = 8 * 1024 * 1024;

/**
 * The TranscriptRows answer for `path` (a session file that exists). `context` resolves the fill
 * for an answer that reaches the end of the branch (`tail`, `from` alone), as the whole-branch
 * response does.
 */
export async function transcriptRows(
  path: string,
  q: RowsQuery,
  context: (branch: readonly ContextEntry[]) => Promise<ContextInfo | null>,
  wire: WireVersion = 1,
  replies: ReplyTimings | null = null,
): Promise<RowsAnswer> {
  const rows = await rowsOf(path);
  const moved = (why: string): RowsAnswer => ({ status: 409, error: `The branch moved: ${why}.`, code: "moved" });
  if (q.leaf && rows.fileIds.has(q.leaf) && !rows.branchIds.has(q.leaf)) return moved("the list's last entry is no longer on it");
  const n = rows.metas.length;
  let end = n;
  if (q.before) {
    end = indexOfRow(rows, q.before);
    if (end < 0) return moved("the list's first row isn't on it");
  }
  let from: number;
  if (q.tail) {
    from = tailStart(rows.metas, rows.sizes, TAIL_MIN_ROWS, TAIL_CHARS);
    end = n;
  } else if (q.from || q.explain) {
    const t = q.explain ? rows.metas.findIndex((m) => m.explain === q.explain) : targetIndex(rows, q.from!);
    if (t < 0) return { status: 404, error: "That entry isn't on this branch.", code: "missing" };
    // Already held by the client (at or after its first row): nothing more to send.
    from = t >= end ? end : rangeStart(rows.metas, t);
  } else {
    const chars = Math.min(MAX_CHARS, Math.max(MIN_CHARS, q.chars ?? HISTORY_CHUNK_CHARS));
    from = chunkStart(rows.metas, rows.sizes, end, chars);
  }
  // The fill, as the whole-branch response carries it, for the answers that reach the end.
  const ctx = q.tail || !q.before ? `,"context":${JSON.stringify(await context(contextEntries(rows)))}` : "";
  const summary = JSON.stringify(summarizeRows(rows, from));
  return { status: 200, body: `{"items":[${(await jsonOn(rows, wire, from, end, replies)).join(",")}],"older":${from},"olderSummary":${summary}${ctx}}` };
}

/** summarize of the rows before `from`: the kept rows, or above the limit their light form (which keeps what it
    reads: the inputs' ids and text, the markers, an align row's document) and the few card rows whole. */
function summarizeRows(rows: Rows, from: number): ReturnType<typeof summarize> {
  if (!rows.paged) return summarize(rows.items.slice(0, from));
  const out: TranscriptItem[] = [];
  for (let i = 0; i < from; i++) out.push(rows.summaryRows.get(i) ?? rows.lightItems[i]!);
  return summarize(out);
}

// ---- The light view: `view=light` ----------------------------------------------------------------

/** Rows whose text a pane reads: an input's preview and title, a change row's "Model: x", a tool
    call's name. Every other row's text is only drawn by the thread. */
const LIGHT_TEXT = new Set<TranscriptItem["kind"]>(["user", "wake", "info", "tool-call", "shell"]);
/** A tool call's line is kept this long. */
const LIGHT_ARG_CHARS = 200;
/** The calls whose line is the file or the link they name, which the pane lists: theirs is kept whole. One
    longer than LIGHT_PLACE_CHARS is cut as any other, so a line of exactly LIGHT_ARG_CHARS may be a cut one. */
const LIGHT_PLACE_CHARS = 4096;
/** A compaction's summary is kept this long. */
const LIGHT_SUMMARY_CHARS = 400;

/** What a light row says about the pictures and drawings it leaves out (TranscriptItem.imageKeys, `drawings`). */
type LightExtras = Pick<TranscriptItem, "imageKeys" | "drawings">;

/** Each such row's extras, by the row: a light row is made once per wire, its pictures hashed and its fences
    parsed once. Only rows with images or a drawing are here. */
const lightExtras = new WeakMap<TranscriptItem, LightExtras>();

/** Tests: rows whose pictures or fences were read since the server started. */
let extrasRead = 0;
export const lightExtrasForTests = (): number => extrasRead;

/** An image's content key (TranscriptItem.imageKeys): 16 hex of a hash of its data. Its declared type is left
    out, so the same bytes are the same picture. */
export const imageKeyOf = (dataUrl: string): string => createHash("sha256").update(dataUrl.slice(dataUrl.indexOf(",") + 1)).digest("hex").slice(0, 16);

function extrasOf(it: TranscriptItem): LightExtras | undefined {
  if (!it.images?.length && !(it.kind === "assistant-text" && it.text)) return undefined;
  const had = lightExtras.get(it);
  if (had) return had;
  const drawings: LightDrawing[] = it.kind === "assistant-text" ? drawingsOf(it.text ?? "") : [];
  if (!it.images?.length && drawings.length === 0) return undefined;
  const extras: LightExtras = {
    ...(it.images?.length ? { imageKeys: it.images.map(imageKeyOf) } : {}),
    ...(drawings.length ? { drawings } : {}),
  };
  extrasRead++;
  lightExtras.set(it, extras);
  return extras;
}

/** The tour a successful tour tool's result row left (ToolRowInfo.tour), read from the strict card the row
    already carries (transcript.ts): a failed call, or details that don't check out, left none. */
function tourOf(it: TranscriptItem): { tourId: string; title: string; steps: number } | undefined {
  if (it.kind !== "tool-result" || it.meta?.isError || !TOUR_TOOLS.has(it.meta?.toolName ?? "")) return undefined;
  const card = normalizeTourCardDetails(it.tool?.details);
  return card ? { tourId: card.tourId, title: card.title, steps: card.steps } : undefined;
}

/** The Lookbook run a successful `lookbook` result left a card for (ToolRowInfo.designRun): a failed call, or one that
    names no run (a read, a message sent), leaves none. */
function designRunOf(it: TranscriptItem): string | undefined {
  if (it.kind !== "tool-result" || it.meta?.isError || it.meta?.toolName !== DESIGN_TOOL) return undefined;
  const details = it.tool?.details;
  return isDesignCardDetails(details) ? details.designCard.runId || undefined : undefined;
}

/**
 * A row as the session pane reads it (the Session tab's changes and fill, the Timeline's inputs,
 * turns, markers and chapters), without what only the thread draws: a reply's text, a tool's
 * content, image bytes (each image stays, as ""), a report's body (and its preview, but a worker's), an unknown row's
 * entry, a compaction's details. In their place it names them for the pane's Gallery: each image's content
 * key, a reply's drawings, the tour a tour tool left, the run a Lookbook card stands for.
 * Every row stays, in order, so a turn's reply and tool counts and
 * its time are the same as on the whole branch. Made on wire 1: a wire-2 light row is this one's
 * mapping, so its compaction facts lose the details and the long summary too.
 */
export function lightRow(it: TranscriptItem): TranscriptItem {
  const out: TranscriptItem = { ...it };
  if (!LIGHT_TEXT.has(it.kind)) delete out.text;
  if (it.images) out.images = it.images.map(() => "");
  // A worker's update keeps its one line, cut already (reports.ts previewLine): the Timeline shows the latest.
  if (it.report) out.report = { ...it.report, body: "", preview: it.report.agent ? it.report.preview : "" };
  // A command's output is the thread's alone; its line (`$ command`) and outcome stay.
  if (it.shell) out.shell = { ...it.shell, output: "" };
  if (it.meta && (it.meta.details !== undefined || (it.meta.summary?.length ?? 0) > LIGHT_SUMMARY_CHARS)) {
    const { details: _details, ...meta } = it.meta;
    if (meta.summary !== undefined) meta.summary = meta.summary.slice(0, LIGHT_SUMMARY_CHARS);
    out.meta = meta;
  }
  if (it.tool) {
    const { args: _args, output: _output, details: _details, ...tool } = it.tool;
    if (tool.summary !== undefined) {
      const place = it.kind === "tool-call" && (fileToolUse(it.text) !== null || isLinkTool(it.text));
      if (!place || tool.summary.length > LIGHT_PLACE_CHARS) tool.summary = tool.summary.slice(0, LIGHT_ARG_CHARS);
    }
    const tour = tourOf(it);
    if (tour) tool.tour = tour;
    const designRun = designRunOf(it);
    if (designRun) tool.designRun = designRun;
    out.tool = tool;
  }
  Object.assign(out, extrasOf(it));
  delete out.entry;
  return out;
}

/** Tests: light rows encoded since the server started (one per row per wire), to see an append encode only
    the rows it added. */
let lightEncodes = 0;
export const lightEncodesForTests = (): number => lightEncodes;

/** Row `i`'s light JSON on `wire`: the light row the pane reads, encoded on the wire the answer sends — and a
    function of the row set alone. No measured reply timing (`facts.reply`, server/wire-rows.ts): the pane draws
    none, and it is the one row fact that can arrive for an entry whose row the row set already has
    (server/reply-facts.ts), which would leave a held copy behind. */
function lightPart(rows: Rows, wire: WireVersion, i: number): string {
  lightEncodes++;
  if (wire === 1) return rows.paged ? (rows.lightShell.get(i) ?? JSON.stringify(rows.lightItems[i]!)) : JSON.stringify(lightRow(legacyShell(rows.items[i]!)));
  return JSON.stringify(rowFor(rows.paged ? rows.lightItems[i]! : lightRow(rows.items[i]!), 2));
}

/**
 * Each light row's JSON on `wire` for rows [from, end), encoded once per row: an append encodes only the rows
 * it added, and a slice re-sends rows already encoded without encoding them again. A whole-list answer is the
 * kept string itself; an append during a slice only extends the cache, so it never leaves a short string
 * standing as the whole list.
 */
async function lightJson(rows: Rows, wire: WireVersion, from = 0, end = rows.metas.length): Promise<string> {
  const cache = wire === 1 ? (rows.lightV1 ??= { count: 0, json: "", starts: [0] }) : (rows.lightV2 ??= { count: 0, json: "", starts: [0] });
  let since = performance.now();
  while (cache.count < end) {
    const part = lightPart(rows, wire, cache.count);
    if (cache.count > 0) cache.json += ",";
    cache.starts[cache.count] = cache.json.length;
    cache.json += part;
    cache.count++;
    cache.starts[cache.count] = cache.json.length;
    if (performance.now() - since >= sliceMs) {
      await sliceYield();
      since = performance.now();
    }
  }
  if (from === 0 && end === cache.count) return cache.json;
  const stop = end < cache.count ? cache.starts[end]! - 1 : cache.starts[cache.count]!;
  return cache.json.slice(cache.starts[from], stop);
}

/** What an `after=` ask names: the page's last row, and the row set (`Rows.set`) its copy came from. */
export interface LightAsk {
  after?: string;
  set?: string;
}

/**
 * The light view's answer for `path` (`GET /api/transcript?view=light`): `{ items, context, set, whole }`
 * (LightTranscript in shared/protocol.ts). `items` is the whole branch; with `ask.after` it is only the rows
 * after that one, when the ask names this row set — then the rows the page already holds still read as they
 * did. The whole branch comes back when the row set was built again since (a rewind, a fork, a fact that makes
 * earlier rows read differently) or the id isn't on the branch, and `whole` says which of the two it is.
 */
export async function transcriptLight(
  path: string,
  context: (branch: readonly ContextEntry[]) => Promise<ContextInfo | null>,
  wire: WireVersion = 1,
  ask: LightAsk = {},
): Promise<string> {
  const rows = await rowsOf(path);
  // The FIRST row with that id: a row set could hold a repeated one (a file with a repeated entry id), and
  // then the answer may only add rows the page already holds — its merge drops them — never skip the rows
  // between two of them.
  const at = ask.after === undefined || ask.set !== rows.set ? -1 : rows.metas.findIndex((m) => m.id === ask.after);
  const whole = at < 0;
  const items = await lightJson(rows, wire, whole ? 0 : at + 1);
  return `{"items":[${items}],"context":${JSON.stringify(await context(contextEntries(rows)))},"set":${JSON.stringify(rows.set)},"whole":${whole}}`;
}
