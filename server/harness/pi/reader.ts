// pi's session files as Sova's neutral history (§app.harness/reader). The one place that knows pi's entry
// and message shapes: it parses a file, finds its active branch, and turns each entry into an HEntry
// (shared/harness-history.ts), keeping the raw entry on it, hidden (`rawOf`), for the readers that have not
// moved yet. It only reads: never SessionManager.open(), which is not read-only (it appends "\n" to a torn
// last line and rewrites a file it migrates), and these files may be owned by a running TUI.
//
// The raw API (parseLines, activeBranch, readActiveBranch, rawOf) is counted by the boundary's reader
// ratchet wherever it is imported (server/harness/boundary-scan.ts RAW_SOURCES).
import { createHash } from "node:crypto";
import { type FileHandle, open, readFile, stat } from "node:fs/promises";
import type { AgentSession, ExtensionContext, SessionManager } from "@earendil-works/pi-coding-agent";
import type { EntryId, HBlock, HEntry, HHeader, HUsage, SessionRead } from "../../../shared/harness";
import { stripImageNotes } from "../../../shared/image-note";
import { PARSE_SLICE_MS, parseJsonl, parseJsonlYielding, type JsonObject } from "../../jsonl";
import { messageContextTokens } from "./usage";
import { noteRead } from "../../idle-readout";

/** A raw pi entry, as parsed from its line. */
export type Entry = JsonObject;

// ---- The raw parse and branch rule (moved from server/transcript.ts, unchanged) --------------------

/** Parse JSONL text into objects, skipping blank/malformed lines. */
export const parseLines: (text: string) => Entry[] = parseJsonl;

/**
 * Active branch = walk parentId from the leaf (last entry in file order, same rule
 * as SessionManager._buildIndex) back to the root. Returned root-first.
 * Legacy v1 files without ids are linear: return them as-is.
 */
export function activeBranch(entries: Entry[]): Entry[] {
  const body = entries.filter((e) => e.type !== "session");
  if (body.length === 0) return [];
  if (body.some((e) => typeof e.id !== "string")) return body;
  const byId = new Map<string, Entry>();
  for (const e of body) byId.set(e.id, e);
  return walkUp(byId, body[body.length - 1]!);
}

/** activeBranch's walk: from `leaf` up by parentId (a cycle stops it), returned root-first. */
function walkUp(byId: ReadonlyMap<string, Entry>, leaf: Entry): Entry[] {
  const path: Entry[] = [];
  const seen = new Set<string>();
  let cur: Entry | undefined = leaf;
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    path.push(cur);
    cur = cur.parentId ? byId.get(cur.parentId) : undefined;
  }
  return path.reverse();
}

/** Read a session file and return its active-branch entries (root-first). The file's lines are parsed in
    slices, letting the event loop run between them (parseJsonlYielding): a long file never holds the
    server up for its whole parse. */
export async function readActiveBranch(path: string): Promise<Entry[]> {
  return activeBranch(await parseJsonlYielding(await readFile(path, "utf8")));
}

// ---- Neutral entries -------------------------------------------------------------------------------

/** Where an HEntry keeps the raw entry it was made from: a non-enumerable property, so JSON, spreads and
    deep equality never see it (a process-wide WeakMap cost every parse more than the conversion did). */
const RAW = Symbol("raw");
/** One descriptor for every hidden raw (defineProperty reads it at the call): no object per entry. */
const RAW_DESC: PropertyDescriptor = { value: undefined };

/** TEMPORARY (M2 to M4): the raw entry an HEntry was made from, for the state folds that still read pi's
    custom entries. Counted by the boundary's reader ratchet. */
export function rawOf(h: HEntry): Entry {
  return (h as any)?.[RAW];
}

const isObj = (v: unknown): v is Record<string, any> => !!v && typeof v === "object" && !Array.isArray(v);

const BLOCKS = new Set(["text", "thinking", "toolCall", "image"]);

/** The block arrays made from a bare string content (legacy files), for `storedAsString`. */
const fromString = new WeakSet<HBlock[]>();

/** pi's content as blocks: pi's own array when every block is one Sova knows (no copy), else a copy with
    each unknown block wrapped; a string is one text block. */
function blocksOf(content: unknown): HBlock[] {
  if (typeof content === "string") {
    const blocks: HBlock[] = [{ type: "text", text: content }];
    fromString.add(blocks);
    return blocks;
  }
  if (!Array.isArray(content)) return [];
  if (allKnown(content)) return content as HBlock[];
  return content.map((b) => (isObj(b) && BLOCKS.has(b.type as string) ? (b as HBlock) : { type: "unknown", raw: b }));
}

function allKnown(content: unknown[]): boolean {
  for (let i = 0; i < content.length; i++) {
    const b = content[i];
    if (!isObj(b) || !BLOCKS.has(b.type as string)) return false;
  }
  return true;
}

/** A usage object as HUsage, each count read as the context rule reads it (`Number(x) || 0`); undefined
    when pi recorded none. */
function usageOf(u: unknown): HUsage | undefined {
  if (!isObj(u)) return undefined;
  const out: HUsage = { input: Number(u.input) || 0, output: Number(u.output) || 0, cacheRead: Number(u.cacheRead) || 0, cacheWrite: Number(u.cacheWrite) || 0 };
  if (typeof u.cacheWrite1h === "number") out.cacheWrite1h = u.cacheWrite1h;
  if (typeof u.cost?.total === "number") out.cost = u.cost.total;
  return out;
}

/** Every optional field present only when the entry has it, so an HEntry is as small as its entry. Values
    are pi's as written, unchecked: a reader that moves here keeps its output on a malformed file too. */
function put<T extends object>(o: T, k: string, v: unknown): void {
  if (v !== undefined) (o as Record<string, unknown>)[k] = v;
}

/** A message entry's body; null when it is not one Sova can read (no message, an unknown role). */
function messageOf(m: Record<string, any>, base: Record<string, unknown>): HEntry | null {
  const h = base as Record<string, any>;
  switch (m.role) {
    case "user":
      h.kind = "user";
      h.blocks = blocksOf(m.content);
      put(h, "sentAt", m.timestamp);
      return h as HEntry;
    case "assistant":
      h.kind = "assistant";
      h.blocks = blocksOf(m.content);
      put(h, "provider", m.provider);
      put(h, "model", m.model);
      put(h, "responseModel", m.responseModel);
      put(h, "usage", usageOf(m.usage));
      put(h, "contextTokens", messageContextTokens(m) ?? undefined);
      put(h, "stop", m.stopReason);
      put(h, "error", m.errorMessage);
      put(h, "sentAt", m.timestamp);
      return h as HEntry;
    case "toolResult":
      h.kind = "tool-result";
      put(h, "callId", m.toolCallId);
      put(h, "tool", m.toolName);
      h.blocks = blocksOf(m.content);
      put(h, "details", m.details);
      if (typeof m.isError === "boolean") h.isError = m.isError;
      put(h, "sentAt", m.timestamp);
      return h as HEntry;
    case "bashExecution":
      h.kind = "shell";
      put(h, "command", m.command);
      put(h, "output", m.output);
      put(h, "sentAt", m.timestamp);
      if (typeof m.exitCode === "number") h.exitCode = m.exitCode;
      if (typeof m.cancelled === "boolean") h.cancelled = m.cancelled;
      if (m.truncated === true) h.truncated = shellTruncation(typeof m.output === "string" ? m.output : "");
      put(h, "fullOutputPath", m.fullOutputPath);
      if (m.excludeFromContext === true) h.private = true;
      return h as HEntry;
    case "custom":
      h.kind = "note";
      put(h, "noteType", m.customType);
      h.content = m.content;
      h.display = m.display !== false;
      put(h, "details", m.details);
      h.inMessage = true;
      return h as HEntry;
    case "branchSummary":
    case "compactionSummary":
      h.kind = "summary";
      h.of = m.role === "branchSummary" ? "branch" : "compaction";
      put(h, "summary", m.summary);
      h.inMessage = true;
      return h as HEntry;
    case "system":
      h.kind = "system";
      h.blocks = blocksOf(m.content);
      if (isObj(m.sections)) h.sections = m.sections;
      return h as HEntry;
    default:
      return null;
  }
}

/** pi's cut of a command's output (P40: its DEFAULT_MAX_LINES and DEFAULT_MAX_BYTES, the tail kept): a cut
    output that kept every line the limit allows was cut by lines, any shorter one by bytes. */
export const PI_SHELL_MAX_LINES = 2000;
export const PI_SHELL_MAX_BYTES = 50 * 1024;
export function shellTruncation(output: string): { by: "lines" | "bytes"; max: number } {
  return output.split("\n").length >= PI_SHELL_MAX_LINES ? { by: "lines", max: PI_SHELL_MAX_LINES } : { by: "bytes", max: PI_SHELL_MAX_BYTES };
}

/**
 * One raw pi entry as an HEntry, or null for the header (`session`) and anything that is not an object.
 * An entry type or message role pi 0.87.1 doesn't write becomes `kind: "unknown"`, keeps its place in the
 * tree, and is counted (`unknownEntries`); a known type with a malformed body keeps its kind, with the
 * fields it lacks left out.
 */
export function toHEntry(raw: unknown): HEntry | null {
  if (!raw || typeof raw !== "object") return null;
  const e = raw as Entry;
  if (e.type === "session") return null;
  // Fields are set one by one in the order the HEntry lists them (its JSON is the golden's).
  const h: Record<string, any> = { id: typeof e.id === "string" ? e.id : null, parentId: typeof e.parentId === "string" ? e.parentId : null };
  if (e.timestamp !== undefined) h.at = e.timestamp;
  let known = true;
  switch (e.type) {
    case "message":
      known = isObj(e.message) && messageOf(e.message, h) !== null;
      break;
    case "model_change":
      h.kind = "setting";
      h.what = "model";
      put(h, "provider", e.provider);
      put(h, "modelId", e.modelId);
      break;
    case "thinking_level_change":
      h.kind = "setting";
      h.what = "thinking";
      put(h, "level", e.thinkingLevel);
      break;
    case "session_info":
      h.kind = "setting";
      h.what = "name";
      put(h, "name", e.name);
      break;
    case "label":
      h.kind = "setting";
      h.what = "label";
      put(h, "label", e.label);
      put(h, "targetId", e.targetId);
      break;
    case "compaction":
      h.kind = "compaction";
      put(h, "tokensBefore", e.tokensBefore);
      put(h, "summary", e.summary);
      put(h, "details", e.details);
      put(h, "firstKeptEntryId", e.firstKeptEntryId);
      break;
    case "branch_summary":
      h.kind = "summary";
      h.of = "branch";
      put(h, "summary", e.summary);
      h.inMessage = false;
      break;
    case "usage":
      h.kind = "usage-record";
      put(h, "provider", e.provider);
      put(h, "model", e.model);
      put(h, "usage", usageOf(e.usage));
      break;
    case "context_edit":
      h.kind = "context-edit";
      break;
    case "custom":
      h.kind = "state";
      h.key = e.customType;
      h.data = e.data;
      break;
    case "custom_message":
      h.kind = "note";
      h.content = e.content;
      h.display = e.display !== false;
      h.inMessage = false;
      put(h, "noteType", e.customType);
      put(h, "details", e.details);
      break;
    default:
      known = false;
  }
  if (!known) {
    const type = unknownTypeOf(e);
    h.kind = "unknown";
    h.type = type;
    noteUnknown(type, h.id);
  }
  RAW_DESC.value = e;
  Object.defineProperty(h, RAW, RAW_DESC);
  RAW_DESC.value = undefined;
  return h as HEntry;
}

/** Raw entries (a file's, a branch's, a held session's) as HEntries, the header left out. */
export function historyOf(raw: readonly unknown[]): HEntry[] {
  const out: HEntry[] = [];
  for (const r of raw) {
    const h = toHEntry(r);
    if (h) out.push(h);
  }
  return out;
}

/** A header line's facts, or null when the entry is not a header. */
export function headerOf(raw: unknown): HHeader | null {
  if (!isObj(raw) || raw.type !== "session") return null;
  const h: HHeader = {};
  put(h, "id", raw.id);
  put(h, "cwd", raw.cwd);
  put(h, "version", raw.version);
  put(h, "parentSession", raw.parentSession);
  put(h, "at", raw.timestamp);
  return h;
}

export interface PiFile {
  /** The first header in the file, null when it has none. */
  header: HHeader | null;
  /** Every other entry, in file order. */
  entries: HEntry[];
}

/** A whole pi session file's text: today's parse (blank and malformed lines skipped). */
export function parsePi(text: string): PiFile {
  return piFileOfLines(parseLines(text));
}

/** parsePi over lines already parsed (parseLines' result). */
function piFileOfLines(lines: Entry[]): PiFile {
  let header: HHeader | null = null;
  const entries: HEntry[] = [];
  for (const raw of lines) {
    if (raw.type === "session") {
      header ??= headerOf(raw);
      continue;
    }
    const h = toHEntry(raw);
    if (h) entries.push(h);
  }
  return { header, entries };
}

/** The entry types and message roles toHEntry reads: anything else is `kind: "unknown"`. */
const KNOWN_TYPES = new Set(["message", "model_change", "thinking_level_change", "session_info", "label", "compaction", "branch_summary", "usage", "context_edit", "custom", "custom_message"]);
const KNOWN_ROLES = new Set(["user", "assistant", "toolResult", "bashExecution", "custom", "branchSummary", "compactionSummary", "system"]);

export interface PiBranch {
  /** The first header in the file, null when it has none. */
  header: HHeader | null;
  /** The active branch, root first (branchOf's rule). */
  branch: HEntry[];
  /** With `ids`: every entry id in the file, the header's included. */
  ids?: Set<string>;
  /** With `states`: every state entry whose key is one of them, on the branch or not, in file order. */
  states?: HEntry[];
}

/**
 * A whole pi session file's text as parsePi reads it, but only the active branch converted: the branch is
 * picked on the raw entries (activeBranch's rule, the same as branchOf's over HEntries). Every unknown entry
 * in the file is counted, in file order, as parsePi counts it.
 */
export function parsePiBranch(text: string, opts: { ids?: boolean; states?: ReadonlySet<unknown> } = {}): PiBranch {
  return branchOfLines(parseLines(text), opts);
}

/** parsePiBranch over lines already parsed (parseLines' result). */
function branchOfLines(all: Entry[], opts: { ids?: boolean; states?: ReadonlySet<unknown> }): PiBranch {
  let header: HHeader | null = null;
  // One pass (each entry's type and id read once): the header, the unknown count, and activeBranch's index.
  const body: Entry[] = [];
  const byId = new Map<string, Entry>();
  let linear = false;
  for (const raw of all) {
    const type = raw.type;
    if (type === "session") {
      header ??= headerOf(raw);
      continue;
    }
    body.push(raw);
    const id = raw.id;
    if (type === "message" ? !(isObj(raw.message) && KNOWN_ROLES.has(raw.message.role)) : !KNOWN_TYPES.has(type))
      noteUnknown(unknownTypeOf(raw), typeof id === "string" ? id : null);
    if (typeof id === "string") byId.set(id, raw);
    else linear = true;
  }
  const onBranch = body.length === 0 ? [] : linear ? body : walkUp(byId, body[body.length - 1]!);
  const branch = historyOf(onBranch);
  const out: PiBranch = { header, branch };
  if (opts.ids) {
    const ids = new Set<string>(byId.keys());
    if (typeof header?.id === "string") ids.add(header.id);
    out.ids = ids;
  }
  if (opts.states) {
    const converted = new Map<Entry, HEntry>();
    for (let i = 0; i < onBranch.length; i++) converted.set(onBranch[i]!, branch[i]!);
    const states: HEntry[] = [];
    for (const e of body) {
      if (e.type === "custom" && opts.states.has(e.customType)) states.push(converted.get(e) ?? toHEntry(e)!);
    }
    out.states = states;
  }
  return out;
}

/** What the bytes [at, at + length) of a session file hold: each line's entry (a header, blank or malformed
    line gives none) with the byte offset its line starts at. A window a paged read builds rows from
    (server/transcript-rows.ts), parsed exactly as a whole read parses it, in slices of about `sliceMs` with
    a turn of the event loop between them (parseJsonlYielding's rule): a window of a long file never holds
    the server up for its whole parse. `yieldTurn` lets the caller choose that turn (a test holds a read at
    one); the default is a turn of the event loop, as every other sliced parse has. `count`, a test's, adds
    the bytes this read got to its `bytes` (what a window read costs, counted rather than timed). */
export async function entriesAt(
  path: string,
  at: number,
  length: number,
  opts: { sliceMs?: number; yieldTurn?: () => Promise<void>; count?: { bytes: number } } = {},
): Promise<{ offset: number; h: HEntry }[]> {
  const sliceMs = opts.sliceMs ?? PARSE_SLICE_MS;
  const letGo = opts.yieldTurn ?? yieldTurn;
  const count = opts.count;
  const out: { offset: number; h: HEntry }[] = [];
  if (length <= 0) return out;
  const fh = await open(path, "r");
  try {
    const buf = Buffer.alloc(length);
    let got = 0;
    while (got < length) {
      const { bytesRead } = await fh.read(buf, got, length - got, at + got);
      if (bytesRead <= 0) break;
      got += bytesRead;
    }
    if (count) count.bytes += got;
    let since = performance.now();
    for (let start = 0; start < got; ) {
      let nl = buf.indexOf(10, start);
      if (nl === -1 || nl > got) nl = got;
      const h = lineEntry(buf.subarray(start, nl));
      if (h) out.push({ offset: at + start, h });
      start = nl + 1;
      if (performance.now() - since >= sliceMs) {
        await letGo();
        since = performance.now();
      }
    }
  } finally {
    await fh.close();
  }
  return out;
}

/** A session file as parsePi reads it, its lines parsed in slices (parseJsonlYielding). */
export async function readPi(path: string): Promise<PiFile> {
  return piFileOfLines(await parseJsonlYielding(await readFile(path, "utf8")));
}

/** parsePiBranch's result for a file's text, its lines parsed in slices with the event loop let run between
    them (parseJsonlYielding): what every async reader of a whole file uses, so a long transcript holds the
    server up for one slice at a time, never its whole parse. */
export async function parsePiBranchYielding(text: string, opts: { ids?: boolean; states?: ReadonlySet<unknown> } = {}): Promise<PiBranch> {
  return branchOfLines(await parseJsonlYielding(text), opts);
}

/**
 * The active branch, root first: activeBranch's rule over HEntries. The leaf is the last entry, walked up
 * by parentId; a cycle stops the walk and a later duplicate id wins. A file with any entry lacking an id
 * is legacy linear: every entry, in file order (pinned as it is, fixture `unknown-noid`).
 */
export function branchOf(entries: readonly HEntry[]): HEntry[] {
  if (entries.length === 0) return [];
  if (entries.some((h) => h.id === null)) return entries.slice();
  const byId = new Map<string, HEntry>();
  for (const h of entries) byId.set(h.id!, h);
  const path: HEntry[] = [];
  const seen = new Set<string>();
  let cur: HEntry | undefined = entries[entries.length - 1];
  while (cur && !seen.has(cur.id!)) {
    seen.add(cur.id!);
    path.push(cur);
    cur = cur.parentId ? byId.get(cur.parentId) : undefined;
  }
  return path.reverse();
}

/**
 * A branch chosen strictly (the share view's, §app.session-share/never): root → `cutEntryId`, or,
 * with no cut, root → the file's last entry that has an id (the leaf, as activeBranch takes it).
 * Unlike transcript.ts's forgiving activeBranch, an id-less record never turns a branched file into
 * one flat list (every abandoned branch included): it is ignored. A genuine pre-id file (no entry
 * has an id, no header of version 2 or later) is linear, as transcript.ts reads it, and has no cut.
 * null, anything ambiguous: a cut not in the file, two entries with one id, a parent that isn't
 * there, a cycle. Strict about the parent as the file wrote it: only an explicit null is a root.
 */
export function strictBranchTo(file: PiFile, cutEntryId: string | null): HEntry[] | null {
  const body = file.entries.slice();
  const withId = body.filter((h): h is HEntry & { id: string } => typeof h.id === "string" && !!h.id);
  if (!withId.length) {
    const version = file.header?.version;
    return cutEntryId || (typeof version === "number" && version >= 2) ? null : body;
  }
  const byId = new Map<string, HEntry & { id: string }>();
  for (const h of withId) {
    if (byId.has(h.id)) return null;
    byId.set(h.id, h);
  }
  let cur = byId.get(cutEntryId ?? withId.at(-1)!.id);
  if (!cur) return null;
  const path: HEntry[] = [];
  const seen = new Set<string>();
  for (;;) {
    if (seen.has(cur.id)) return null;
    seen.add(cur.id);
    path.push(cur);
    const parent: unknown = rawOf(cur).parentId;
    if (parent === null) break;
    if (typeof parent !== "string") return null;
    cur = byId.get(parent);
    if (!cur) return null;
  }
  return path.reverse();
}

/** A session file's active branch as HEntries. */
export async function readBranch(path: string): Promise<HEntry[]> {
  const text = await readFile(path, "utf8");
  noteRead("transcript whole read", text.length);
  return (await parsePiBranchYielding(text)).branch;
}

/** The active branch as far as the file's last `maxBytes` show it (the first, cut line dropped): a recent
    turn's facts without reading a long file whole. */
export async function readTailBranch(path: string, maxBytes: number): Promise<HEntry[]> {
  const st = await stat(path);
  const start = Math.max(0, st.size - maxBytes);
  const fh = await open(path, "r");
  try {
    const buf = Buffer.alloc(st.size - start);
    const { bytesRead } = await fh.read(buf, 0, buf.length, start);
    let text = buf.subarray(0, bytesRead).toString("utf8");
    if (start > 0) text = text.slice(text.indexOf("\n") + 1);
    return (await parsePiBranchYielding(text)).branch;
  } finally {
    await fh.close();
  }
}

// ---- Held sessions ---------------------------------------------------------------------------------

interface Converted {
  raw: readonly unknown[];
  h: (HEntry | null)[];
}
const converted = new WeakMap<object, { branch?: Converted; entries?: Converted }>();

/**
 * A held session's entries as historyOf makes them, `raw` being what pi just returned for `owner` (its
 * session manager): its branch or all its entries. pi never modifies an entry once appended, so one that is
 * the same object at the same place as on the last call for `owner` is the HEntry made then; only the others
 * are converted. A new array every call; the HEntries in it are shared between calls (read them, never write).
 */
export function liveHistory(owner: object, which: "branch" | "entries", raw: readonly unknown[]): HEntry[] {
  let memo = converted.get(owner);
  if (!memo) converted.set(owner, (memo = {}));
  const prev = memo[which];
  const h: (HEntry | null)[] = new Array(raw.length);
  const out: HEntry[] = [];
  for (let i = 0; i < raw.length; i++) {
    const r = raw[i];
    const x = (h[i] = prev !== undefined && prev.raw[i] === r ? prev.h[i]! : toHEntry(r));
    if (x) out.push(x);
  }
  memo[which] = { raw: raw.slice(), h };
  return out;
}

type ManagerLike = Pick<SessionManager, "getSessionId" | "getCwd" | "getLeafId" | "getBranch" | "getEntries" | "getEntry">;
/** Anything that carries a pi session manager (an AgentSession, an extension's context), or the manager. */
export type LiveOwner = Pick<AgentSession, "sessionManager"> | Pick<ExtensionContext, "sessionManager"> | ManagerLike;

/**
 * TEMPORARY (M2 to M5): a held pi session's history, read live (each call asks pi again). Counted as a
 * reach by the boundary's reader ratchet; the driving session (M5) replaces it.
 */
export function liveRead(owner: LiveOwner): SessionRead {
  const sm: ManagerLike = "sessionManager" in owner ? owner.sessionManager : owner;
  return {
    get id() {
      return sm.getSessionId();
    },
    get cwd() {
      return sm.getCwd();
    },
    leafId: () => sm.getLeafId() ?? null,
    branch: () => liveHistory(sm, "branch", sm.getBranch()),
    entries: () => liveHistory(sm, "entries", sm.getEntries()),
    entry: (id: EntryId) => toHEntry(sm.getEntry(id)) ?? undefined,
  };
}

// ---- Line scanners ---------------------------------------------------------------------------------
// For readers that look at a few lines of a long file, or keep a compact copy of it: pi's JSON spellings
// live here, nowhere else.

/** pi writes type, id and parentId first, so most lines need nothing more and are never JSON-parsed. */
const HEAD = /^\{"type":"([^"]+)","id":"([^"]+)","parentId":(?:null|"([^"]*)")/;

/** A line's place in the tree from its first bytes, or null when the line doesn't start the way pi writes.
    Its strings are fresh copies: a regex capture can be a view that keeps its whole source line alive, and
    the session list's scans keep these for every line of every session they read. */
export function lineHead(line: string): { type: string; id: string; parentId: string | null } | null {
  const m = HEAD.exec(line);
  if (!m) return null;
  try {
    const o = JSON.parse(m[0] + "}") as { type: string; id: string; parentId: string | null };
    return { type: o.type, id: o.id, parentId: o.parentId ?? null };
  } catch {
    return null; // an escape the pattern cut in half: the caller reads the whole line instead
  }
}

export type LineProbe = "header" | "user" | "assistant" | "toolResult" | { state: string } | { note: string } | { tool: string };

function needleOf(what: LineProbe): string {
  if (what === "header") return '"type":"session"';
  if (typeof what === "string") return `"role":"${what}"`;
  if ("tool" in what) return `"toolName":${JSON.stringify(what.tool)}`;
  return `"customType":${JSON.stringify("state" in what ? what.state : what.note)}`;
}

/** Whether a raw line may hold such an entry (a substring test: true can be wrong, false never is, for a
    line pi wrote). */
export function lineMay(line: string, what: LineProbe): boolean {
  return line.includes(needleOf(what));
}

/** lineMay's test as bytes, for a search over a file's raw chunks: a file whose bytes lack it holds no such entry. */
export const lineNeedle = (what: LineProbe): Buffer => Buffer.from(needleOf(what));

/** One raw line as an HEntry, or null for a blank, malformed or header line. */
export function lineEntry(line: string | Buffer): HEntry | null {
  const text = typeof line === "string" ? line : line.toString("utf8");
  if (!text.trim()) return null;
  try {
    return toHEntry(JSON.parse(text));
  } catch {
    return null;
  }
}

/** A file's first line as its header, or null. */
export function lineHeader(line: string | Buffer): HHeader | null {
  try {
    return headerOf(JSON.parse(typeof line === "string" ? line : line.toString("utf8")));
  } catch {
    return null;
  }
}

const CHUNK = 64 * 1024;

/** Where a line sits in the file: its first byte, and how many bytes it has without its newline. */
export interface LineSpan {
  offset: number;
  length: number;
}

export interface AppendLinesOpts {
  /** Let the event loop run between reads once this long has gone by (parseJsonlYielding's slice, 8 ms by
      default elsewhere): a whole-file read in slices never holds every other request up for its parse. */
  sliceMs?: number;
}

const yieldTurn = () => new Promise<void>((r) => setImmediate(r));

/** Reads [from, size) of a file (a path, or a handle the caller keeps open) and hands each complete,
    non-blank line to `onLine`; returns where the last complete line ends (a torn last line is left for the
    next read, which starts at its first byte). `onBytes` sees every byte up to that point in order, blank
    lines included, in pieces valid only during the call. `sliceMs`: hand the event loop a turn between
    reads once that long has gone by (the result is the same, only spread over several turns). */
export async function appendLines(
  file: string | FileHandle,
  from: number,
  size: number,
  onLine: (line: string, span: LineSpan) => void,
  onBytes?: (bytes: Buffer) => void,
  opts: AppendLinesOpts = {},
): Promise<number> {
  const fh = typeof file === "string" ? await open(file, "r") : file;
  try {
    const buf = Buffer.alloc(CHUNK);
    let pos = from;
    // A line not yet ended, in pieces: joined once its newline comes, so a line many chunks long is copied
    // once, not once per chunk.
    let carry: Buffer[] = [];
    let carried = 0;
    let consumed = from;
    let since = performance.now();
    while (pos < size) {
      const { bytesRead } = await fh.read(buf, 0, Math.min(buf.length, size - pos), pos);
      if (bytesRead <= 0) break;
      // `data[0]`'s place in the file: what this read gives back, less what was carried in.
      const base = pos - carried;
      pos += bytesRead;
      const chunk = buf.subarray(0, bytesRead);
      if (chunk.indexOf(10) === -1) {
        carry.push(Buffer.from(chunk));
        carried += bytesRead;
      } else {
        const data = carry.length > 0 ? Buffer.concat([...carry, chunk]) : chunk;
        let start = 0;
        for (let nl = data.indexOf(10, start); nl !== -1; nl = data.indexOf(10, start)) {
          const line = data.toString("utf8", start, nl);
          if (line.trim() !== "") onLine(line, { offset: base + start, length: nl - start });
          start = nl + 1;
        }
        consumed += start;
        if (start > 0) onBytes?.(data.subarray(0, start));
        carry = start < data.length ? [Buffer.from(data.subarray(start))] : [];
        carried = data.length - start;
      }
      if (opts.sliceMs !== undefined && performance.now() - since >= opts.sliceMs) {
        await yieldTurn();
        since = performance.now();
      }
    }
    return consumed;
  } finally {
    if (fh !== file) await fh.close();
  }
}

/** Whether `offset` is still a line start in the file (the byte before it is a newline). */
export async function atLineStart(path: string, offset: number): Promise<boolean> {
  if (offset === 0) return true;
  const fh = await open(path, "r");
  try {
    const b = Buffer.alloc(1);
    const { bytesRead } = await fh.read(b, 0, 1, offset - 1);
    return bytesRead === 1 && b[0] === 10;
  } finally {
    await fh.close();
  }
}

/** What an incremental scan keeps of one line: its place in the tree, plus whatever the reader wants. */
export interface ScanItem {
  type?: string;
  id?: string;
  parentId?: string | null;
}

/**
 * A file read incrementally into compact items (`keep` turns a line into one, or null to skip it): each
 * `grow` parses only the complete lines appended since the last, and starts over when the file shrank or
 * the last read no longer ends at a line start. `branch()` is activeBranch's rule over the items.
 */
export class BranchScan<T extends ScanItem> {
  size = 0;
  items: T[] = [];
  constructor(private readonly keep: (line: string) => T | null) {}

  async grow(path: string, size: number): Promise<void> {
    if (!(size >= this.size && (await atLineStart(path, this.size)))) {
      this.size = 0;
      this.items = [];
    }
    if (this.size === size) return;
    this.size = await appendLines(path, this.size, size, (line) => {
      const it = this.keep(line);
      if (it) this.items.push(it);
    });
  }

  branch(): T[] {
    return activeBranch(this.items as Entry[]) as T[];
  }

  leafId(): string | null {
    const b = this.branch();
    return b.length ? (b[b.length - 1]!.id ?? null) : null;
  }
}

/** How much of a kept prefix's start and end PiFileFold compares. */
const CHECK_BYTES = 4096;
const checksum = (bytes: Buffer): string => createHash("sha1").update(bytes).digest("base64");

/** What one PiFileFold.read saw: `branch` and `all` hold what `digest` kept, in order. */
export interface PiFoldView<K> {
  /** The stat the read was made against: the bytes folded are exactly this file's first `size` bytes. */
  stat: { dev: number; ino: number; size: number; mtimeMs: number };
  /** The first header in the file, null when it has none. */
  header: HHeader | null;
  /** The kept entries on the active branch, root first. */
  branch: K[];
  /** The kept entries, on the branch or not, in file order. */
  all: K[];
  /** Every id on the active branch, kept or not (null for an entry without one): what parsePiBranch's
      branch would list. An entry off the branch can share an id with one on it. */
  branchIds: Set<string | null>;
}

interface FoldItem<K> {
  id: string | null;
  parentId: string | null;
  kept: K | null;
}

/**
 * A session file as parsePiBranch reads it, folded incrementally. Each entry is turned once into a compact
 * item: its place in the tree plus whatever `digest` keeps of its HEntry, so a read after an append parses
 * only the new lines, and the branch is then picked afresh over every item (activeBranch's own rule), which
 * is what makes a branch switch, a duplicate id or an id-less entry come out as a full read does.
 *
 * Every read checks that the file still starts with what was folded, on one handle: same device and inode,
 * no shorter than the folded prefix, and the same checksum of the prefix's first bytes (at most CHECK_BYTES,
 * fixed at the first read) and last CHECK_BYTES. Anything else starts over from byte 0. Sums are kept, never
 * the bytes. What this can't see: an in-place write of the same inode, no shorter, that changes only bytes
 * between the two windows.
 *
 * Only newline-ended lines are folded for good. An unterminated last line counts for this read alone, as a
 * full read counts it when it parses, and is read again from its first byte next time. One read at a time per
 * instance: the caller serializes them. A read that throws leaves the fold empty.
 */
export class PiFileFold<K> {
  /** A rough measure of what this holds: a small cost per item, plus the line of each kept one. */
  weight = 0;
  private items: FoldItem<K>[] = [];
  private header: HHeader | null = null;
  private offset = 0;
  private dev = 0;
  private ino = 0;
  private head = { length: 0, sum: "" };
  private tail = { length: 0, sum: "" };

  constructor(private readonly digest: (h: HEntry, span: LineSpan) => K | null) {}

  /** Reads the file against what was folded: only the bytes appended since the last read, unless the file
      shrank or was replaced (`sliceMs`: let the event loop run between reads, as appendLines does). */
  async read(path: string, opts: AppendLinesOpts = {}): Promise<PiFoldView<K>> {
    try {
      const fh = await open(path, "r");
      try {
        return await this.readOn(fh, opts);
      } finally {
        await fh.close();
      }
    } catch (e) {
      this.reset();
      throw e;
    }
  }

  private reset(): void {
    this.items = [];
    this.header = null;
    this.weight = this.offset = 0;
    this.head = { length: 0, sum: "" };
    this.tail = { length: 0, sum: "" };
  }

  private async slice(fh: FileHandle, at: number, length: number): Promise<Buffer> {
    const b = Buffer.alloc(length);
    let got = 0;
    while (got < length) {
      const { bytesRead } = await fh.read(b, got, length - got, at + got);
      if (bytesRead <= 0) break;
      got += bytesRead;
    }
    return b.subarray(0, got);
  }

  /** The folded prefix's last bytes when the file still holds that prefix, else null. */
  private async keptTail(fh: FileHandle, st: PiFoldView<K>["stat"]): Promise<Buffer | null> {
    if (st.dev !== this.dev || st.ino !== this.ino || st.size < this.offset) return null;
    if (checksum(await this.slice(fh, 0, this.head.length)) !== this.head.sum) return null;
    const recent = await this.slice(fh, this.offset - this.tail.length, this.tail.length);
    return checksum(recent) === this.tail.sum ? recent : null;
  }

  private async readOn(fh: FileHandle, opts: AppendLinesOpts): Promise<PiFoldView<K>> {
    const { dev, ino, size, mtimeMs } = await fh.stat();
    const st = { dev, ino, size, mtimeMs };
    let recent = this.offset > 0 ? await this.keptTail(fh, st) : null;
    if (!recent) {
      this.reset();
      recent = Buffer.alloc(0);
    }
    this.dev = dev;
    this.ino = ino;
    const from = this.offset;
    let last = recent;
    this.offset = await appendLines(
      fh,
      from,
      size,
      (line, span) => {
        for (const raw of parseLines(line)) {
          if (raw.type === "session") this.header ??= headerOf(raw);
          else this.add(raw, span);
        }
      },
      (bytes) => {
        if (this.head.length === 0) {
          const length = Math.min(bytes.length, CHECK_BYTES);
          this.head = { length, sum: checksum(bytes.subarray(0, length)) };
        }
        // A copy: `bytes` is the reader's buffer, and both windows must be the bytes the lines came from.
        last = bytes.length >= CHECK_BYTES ? Buffer.from(bytes.subarray(bytes.length - CHECK_BYTES)) : Buffer.concat([last, bytes]).subarray(-CHECK_BYTES);
      },
      opts,
    );
    if (this.offset > from) this.tail = { length: last.length, sum: checksum(last) };
    const rest = this.offset < size ? await this.slice(fh, this.offset, size - this.offset) : Buffer.alloc(0);
    return this.viewOf(st, parseLines(rest.toString("utf8")), { offset: this.offset, length: rest.length });
  }

  private itemOf(raw: Entry, span: LineSpan): FoldItem<K> {
    const h = toHEntry(raw)!;
    // Counted as parsePiBranch counts it: a fold that meets an entry Sova doesn't know says so once.
    if (raw.type === "message" ? !(isObj(raw.message) && KNOWN_ROLES.has(raw.message.role)) : !KNOWN_TYPES.has(raw.type))
      noteUnknown(unknownTypeOf(raw), typeof raw.id === "string" ? raw.id : null);
    return { id: h.id, parentId: h.parentId, kept: this.digest(h, span) };
  }

  private add(raw: Entry, span: LineSpan): void {
    const item = this.itemOf(raw, span);
    this.items.push(item);
    this.weight += 120 + (item.kept === null ? 0 : span.length);
  }

  private viewOf(stat: PiFoldView<K>["stat"], torn: Entry[], tornSpan: LineSpan): PiFoldView<K> {
    let header = this.header;
    let items = this.items;
    for (const raw of torn) {
      if (raw.type === "session") header ??= headerOf(raw);
      else items = [...items, this.itemOf(raw, tornSpan)];
    }
    const onBranch = activeBranch(items) as FoldItem<K>[];
    const keptOf = (list: FoldItem<K>[]): K[] => {
      const out: K[] = [];
      for (const i of list) if (i.kept !== null) out.push(i.kept);
      return out;
    };
    return { stat, header, branch: keptOf(onBranch), all: keptOf(items), branchIds: new Set(onBranch.map((i) => i.id)) };
  }
}

// ---- Display text ----------------------------------------------------------------------------------

/** `text` as the user typed it: for a user entry, without pi 0.87's image dimension notes (shared/image-note.ts);
    any other entry's text unchanged. */
export function typedText(text: string, h: HEntry): string {
  return h.kind === "user" ? stripImageNotes(text, h.blocks) : text;
}

const blocksOfEntry = (h: HEntry): HBlock[] => ("blocks" in h ? h.blocks : []);

/** The first text block's text (as typed, for a user entry), or undefined. */
export function firstText(h: HEntry): string | undefined {
  for (const b of blocksOfEntry(h)) if (b.type === "text" && typeof b.text === "string") return typedText(b.text, h);
  return undefined;
}

/** Whether the entry's content was stored as a bare string (legacy files, which pi's migration keeps so), not
    as blocks: a reader that has always read only block arrays (a session's title) reads no text there. */
export function storedAsString(h: HEntry): boolean {
  return "blocks" in h && fromString.has(h.blocks);
}

/** The text blocks joined by `sep` (default "\n"); an image block is "[image]" unless `images` is false.
    Image notes are not stripped: pass the result to `typedText` for that. */
export function joinedText(h: HEntry, opts: { sep?: string; images?: boolean } = {}): string {
  const parts: string[] = [];
  for (const b of blocksOfEntry(h)) {
    if (b.type === "text" && typeof b.text === "string") parts.push(b.text);
    else if (b.type === "image" && opts.images !== false) parts.push("[image]");
  }
  return parts.join(opts.sep ?? "\n");
}

// ---- Unknown entries (§app.harness/unknown-entries) ------------------------------------------------

const PER_TYPE = 10_000;
const MAX_TYPES = 1_000;
const unknownIds = new Map<string, Set<string | null>>();

/** An unknown entry's name for the count and the log: its type, `message/<role>` for an unknown role, null
    when it has no type. */
export function unknownTypeOf(raw: unknown): string | null {
  const e = raw as Entry;
  if (!e || typeof e !== "object" || typeof e.type !== "string") return null;
  return e.type === "message" ? `message/${isObj(e.message) ? String(e.message.role) : "-"}` : e.type;
}

/** One unknown entry seen: counted once per (type, id), each type's ids capped; a type's first sighting
    logs its name once (never content). */
export function noteUnknown(type: string | null, id: EntryId | null): void {
  const key = type ?? "";
  let ids = unknownIds.get(key);
  if (!ids) {
    if (unknownIds.size >= MAX_TYPES) return;
    unknownIds.set(key, (ids = new Set()));
    logUnknownType(key);
  }
  if (ids.size < PER_TYPE) ids.add(id);
}

/** Distinct unknown entries seen since the process started (GET /api/health). */
export function unknownEntries(): number {
  let n = 0;
  for (const ids of unknownIds.values()) n += ids.size;
  return n;
}

/** For tests: forget every unknown entry seen. */
export function resetUnknownEntries(): void {
  unknownIds.clear();
}

let piVersion: Promise<string> | undefined;
function logUnknownType(type: string): void {
  const name = JSON.stringify(type.replace(/[^\w./:-]/g, "?").slice(0, 64));
  piVersion ??= import("@earendil-works/pi-coding-agent").then((pi) => String(pi.VERSION), () => "?");
  void piVersion.then((v) => console.warn(`[harness] unknown pi entry type ${name} (pi ${v})`));
}
