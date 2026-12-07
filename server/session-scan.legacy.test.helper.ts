// The list's reads as they were before the one pass (server/session-scan.ts): a head read, a tail window,
// a backward outline search, the align marker search and its branch scan, and the worker scan, each a pass of
// its own over the file. Kept only as the yardstick session-scan.test.ts holds the one pass to: the same
// file and the same last read must give the same record. Frozen; never imported by the server.
import { type FileHandle, open } from "node:fs/promises";
import type { HEntry } from "../shared/harness";
import { PROFILE_ENTRY, type ProfileEntryData } from "../shared/profiles";
import { OVERSEER_ENTRY } from "../shared/protocol";
import { type AlignScan, readAlignScan } from "./align-state";
import { firstText, headerOf, lineEntry, lineMay, toHEntry } from "./harness/pi/reader";
import { profileOnBranch } from "./session-profile";
import { type FileScan, type HeadFacts, type Labels, type OutlineScan, READINESS_MARKER, type ScanPrev, type TailOutline, notTitle, oneLine, readTailWindow, summaryLine, tailContextIn, tailEndingIn, tailModelIn } from "./session-scan";
import { type ScanEntry, WorkerSessions } from "./worker-sessions";

const CHUNK = 16 * 1024;
const MAX_HEAD = 256 * 1024;
const MAX_TAIL = 256 * 1024;
const NL = 0x0a;
const MARK_BYTES = 64;
const DEEP_CHUNK = 1024 * 1024;
const userText = (h: HEntry): string => firstText(h) ?? "";

function titleFromPartial(line: string): string | null {
  if (!/"type":"message"/.test(line) || !lineMay(line, "user")) return null;
  const m = /"(?:content|text)":"((?:[^"\\]|\\.){1,400})/.exec(line);
  if (!m?.[1]) return null;
  let s = m[1];
  for (let i = 0; i < 6; i++) {
    try {
      return JSON.parse(`"${s}"`);
    } catch {
      s = s.slice(0, -1);
    }
  }
  return null;
}

async function scanOutline(fh: FileHandle, size: number, floor: number, labels: Labels): Promise<{ found: TailOutline | null; resume: number } | null> {
  let resume = -1; // set by the first newline met walking back from `size`
  let end = size;
  let carry = Buffer.alloc(0); // bytes after the first newline seen so far: a line's start is still unread
  while (end > floor) {
    const start = Math.max(floor, end - (size - end < MAX_TAIL ? CHUNK : DEEP_CHUNK));
    const chunk = Buffer.alloc(end - start);
    const { bytesRead } = await fh.read(chunk, 0, chunk.length, start);
    if (bytesRead < chunk.length) return null; // truncated under us: the next request retries
    end = start;
    const buf = carry.length ? Buffer.concat([chunk, carry]) : chunk;
    // Complete lines are those after a newline in this buffer (or all of it at BOF).
    let stop = buf.length;
    for (;;) {
      const i = stop > 0 ? buf.lastIndexOf(NL, stop - 1) : -1;
      if (i < 0 && start > 0) break; // line start not read yet: carry it into the next chunk
      if (resume < 0) resume = start + i + 1;
      const line = buf.subarray(i + 1, stop);
      if (line.includes('"topic-outline"')) {
        try {
          const h = lineEntry(line);
          const data = h?.kind === "state" && h.key === "topic-outline" ? (h.data as any) : null;
          if (data && typeof data.now === "string") {
            const now = summaryLine(data.now, labels);
            // An empty "now" (drafting/none) is no summary: keep scanning for one that reads.
            if (now) {
              const found = {
                now,
                gist: typeof data.overall === "string" ? summaryLine(data.overall, labels) : "",
                generatedAt: typeof data.generatedAt === "number" && Number.isFinite(data.generatedAt) ? data.generatedAt : 0,
                topics: Array.isArray(data.topics) ? data.topics.length : 0,
              };
              return { found, resume };
            }
          }
        } catch {
          // torn trailing line or not JSON: skip
        }
      }
      if (i < 0) return { found: null, resume };
      stop = i;
    }
    carry = buf.subarray(0, stop);
  }
  // No newline in the range: the line it ends in started before `floor`, and stays unread.
  return { found: null, resume: resume < 0 ? floor : resume };
}

async function bytesBefore(fh: FileHandle, offset: number): Promise<Buffer> {
  const from = Math.max(0, offset - MARK_BYTES);
  const buf = Buffer.alloc(offset - from);
  const { bytesRead } = await fh.read(buf, 0, buf.length, from);
  return buf.subarray(0, bytesRead);
}

async function readOutline(fh: FileHandle, size: number, prev: OutlineScan | null, labels: Labels): Promise<OutlineScan | null> {
  const grown = prev !== null && size >= prev.size && (await bytesBefore(fh, prev.resume)).equals(prev.mark);
  const scan = await scanOutline(fh, size, grown ? Math.max(0, prev.resume - 1) : 0, labels);
  if (!scan) return null;
  return { found: scan.found ?? (grown ? prev.found : null), size, resume: scan.resume, mark: await bytesBefore(fh, scan.resume) };
}

async function readHeadFrom(fh: FileHandle, labels: Labels): Promise<HeadFacts | null> {
  // The Overseer marker is written right after the header, before any user message, so the
  // head read (which stops at the first user message) always sees it.
  let overseer = false;
  let profile: ProfileEntryData | null = null;
  let input = false;
  let header: any = null;
  let title: string | null = null;
  let model: string | null = null;
  let pending = "";
  let pos = 0;
  const buf = Buffer.alloc(CHUNK);
  const decoder = new TextDecoder("utf-8");
  while (pos < MAX_HEAD) {
    const { bytesRead } = await fh.read(buf, 0, CHUNK, pos);
    if (bytesRead === 0) break;
    pos += bytesRead;
    pending += decoder.decode(buf.subarray(0, bytesRead), { stream: true });
    const lines = pending.split("\n");
    pending = lines.pop() ?? "";
    for (const line of lines) {
      if (!line.trim()) continue;
      let e: any;
      try {
        e = JSON.parse(line);
      } catch {
        continue;
      }
      if (!header) {
        if (!headerOf(e)) return null; // not a pi session
        header = e;
        continue;
      }
      // A `null` line has always failed the head read (the file is left out of the list).
      if (e === null) throw new TypeError("a null entry in the session's head");
      const h = toHEntry(e);
      if (h?.kind === "setting" && h.what === "model" && !model && h.provider && h.modelId) model = `${h.provider}/${h.modelId}`;
      if (h?.kind === "state" && h.key === OVERSEER_ENTRY) overseer = true;
      // The profile is fixed at the first message, so the newest entry before it is the session's.
      // Its fold still reads the raw entry (SessionState replaces it).
      if (h?.kind === "state" && h.key === PROFILE_ENTRY) profile = profileOnBranch([e]);
      if (h?.kind === "assistant" && !model && h.provider && h.model) model = `${h.provider}/${h.model}`;
      if (h?.kind === "user") {
        input = true;
        if (title === null && !notTitle(userText(h))) title = oneLine(userText(h), labels);
      }
      // A saved command keeps the session (§chat.shell-mode/card); it never titles it.
      if (h?.kind === "shell") input = true;
      if (title !== null && model) return { header, title, model, overseer, input, profile };
    }
    // Stop at the first user message even without a model: model_change precedes it.
    if (title !== null) return { header, title, model, overseer, input, profile };
  }
  if (pending.trim() && title === null) {
    if (pos < MAX_HEAD) {
      // EOF: final line without trailing newline (or a writer mid-append)
      try {
        const e = JSON.parse(pending);
        const h = header ? toHEntry(e) : null;
        if (!header && headerOf(e)) header = e;
        else if (h?.kind === "user") {
          input = true;
          if (!notTitle(userText(h))) title = oneLine(userText(h), labels);
        } else if (h?.kind === "shell") input = true;
      } catch {
        // partial line: ignore
      }
    } else if (header) {
      const t = titleFromPartial(pending);
      if (t !== null) input = true;
      if (t !== null && !notTitle(t)) title = oneLine(t, labels);
    }
  }
  return header ? { header, title, model, overseer, input, profile } : null;
}

/** merge-readiness.ts hasMarker as it was: the raw bytes of [from, size) searched in 256 KB reads that overlap by the marker. */
async function hasMarker(path: string, from: number, size: number): Promise<boolean> {
  const MARKER = READINESS_MARKER;
  const fh = await open(path, "r");
  try {
    let pos = Math.max(0, from - MARKER.length);
    const buf = Buffer.alloc(256 * 1024 + MARKER.length);
    while (pos < size) {
      const want = Math.min(buf.length, size - pos);
      const { bytesRead } = await fh.read(buf, 0, want, pos);
      if (bytesRead <= 0) return false;
      if (buf.subarray(0, bytesRead).includes(MARKER)) return true;
      if (pos + bytesRead >= size || bytesRead < want) return false;
      pos += bytesRead - MARKER.length;
    }
    return false;
  } finally {
    await fh.close();
  }
}

/** The record the separate passes gave for `path` at `size`, from the last read `prev` (summarize's order). */
export async function legacyScan(path: string, size: number, prev: ScanPrev, labels: Labels): Promise<FileScan | null> {
  const fh = await open(path, "r");
  let head: HeadFacts | null;
  let win;
  let outline: OutlineScan | null;
  try {
    head = await readHeadFrom(fh, labels);
    if (!head || typeof head.header.id !== "string") return null;
    win = await readTailWindow(fh, size);
    outline = await readOutline(fh, size, prev.outline, labels);
  } finally {
    await fh.close();
  }
  const tail = win ? { model: tailModelIn(win), context: tailContextIn(win), ...tailEndingIn(win, labels) } : null;
  const align: AlignScan = await readAlignScan(path, size, prev.align);
  const workers = new WorkerSessions({ idOf: () => "", live: () => [] });
  if (prev.worker) workers.entries.set(path, structuredClone(prev.worker));
  const scanned = await workers.scan(path);
  const worker: ScanEntry | null = scanned && !(prev.worker && scanned.size === prev.worker.size) ? scanned : null;
  // Merge readiness searched each file whole after a start (no scan in memory): the answer the pass must give.
  const readiness = { size, found: await hasMarker(path, 0, size) };
  return { head, tail, outline, align, worker, readiness };
}
