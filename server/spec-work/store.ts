// The files that hold the records of pieces of work: read, appended to, queued. One file per piece of work, a header and
// then one fact a line. Nothing else opens them, and nothing here knows what a fact means.
//
// A line is written in one append and synced, so a stop leaves whole lines and at most one cut-off end. That end was
// never answered for: the next write takes it away. A whole line that doesn't parse, stands in the wrong place or isn't what
// its kind should be (shape.ts) is something else: the record is damaged, is said to be, and gets nothing more. A kind
// nobody here knows is a newer Sova's: whoever changes what a line means makes a new kind of it.
import { closeSync, constants, fsyncSync, ftruncateSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, unlinkSync, writeSync } from "node:fs";
import { dirname, join } from "node:path";
import type { FindingId, LedgerFact, LedgerHeader, LedgerLine, LedgerUnread, LineBy, WorkId } from "../../shared/spec-ledger";
import { isWithin } from "../../pi-config/extensions/worktrees/state.ts";
import { stateRoot } from "../state-root";
import { isKnown, looksRight, wrongWith } from "./shape";

/** newer: it has lines of a newer Sova. They are kept among the others, say nothing here, and nothing is written after them. */
export interface Ledger { header: LedgerHeader; lines: readonly LedgerLine[]; newer?: true }
/** What is known of every record without reading it again. */
export interface LedgerEntry {
  work: WorkId;
  header: LedgerHeader;
  /** The checkouts it names, in the order they came. */
  roots: Set<string>;
  /** Those Sova removed since they were last named, with their worktree and its project. */
  removed: Map<string, { folder: string; main: string }>;
  /** Who wrote: a chat by itself, or only through a worker. */
  chats: Map<string, "chat" | "worker">;
  /** The workers that wrote, by their own session. Whose work it is goes by `chats`. */
  workers: Set<string>;
  /** Every chat it names, whoever wrote. */
  sessions: Set<string>;
  finds: Set<FindingId>;
  /** The differences a review or a fix here moved, whichever work found them. */
  moved: Set<FindingId>;
  landed: boolean;
  /** Each done mark, and how far it came. */
  marks: Map<string, "prepared" | "complete" | "undone">;
  unread?: LedgerUnread;
}
export const isUnread = (v: unknown): v is LedgerUnread => !!v && typeof v === "object" && "read" in v;

const WORK = /^(?:wk|chat)_[A-Za-z0-9-]{1,80}$/;
export const isWorkId = (v: unknown): v is WorkId => typeof v === "string" && WORK.test(v);
/** Parsed records kept: those open in a few tabs. Each is read again only when its file moved. */
const KEPT = 24;
const why = (e: unknown) => (e as NodeJS.ErrnoException)?.code ?? (e instanceof Error ? e.message : String(e));

/** `ledger` absent: the file was cut off before its first line was whole. Nobody was answered for it, so it is no record. */
interface Held { stamp: string; good: number; ledger?: Ledger }

export class LedgerStore {
  private readonly held = new Map<WorkId, Held>();
  private readonly queues = new Map<WorkId, Promise<unknown>>();
  private entries: Promise<Map<WorkId, LedgerEntry>> | undefined;

  constructor(private readonly at: () => string = () => join(stateRoot(), "spec-work")) {}

  private file(work: WorkId): string {
    if (!isWorkId(work)) throw Error("not a work's id");
    return join(this.at(), `${work}.jsonl`);
  }

  /** null: there is none. Takes no lock and changes nothing; a cut-off end is passed over. */
  read(work: WorkId): Ledger | LedgerUnread | null {
    const got = this.load(work);
    return got && "good" in got ? got.ledger ?? null : got;
  }

  private load(work: WorkId): Held | LedgerUnread | null {
    const file = this.file(work);
    let stamp: string, text: Buffer;
    try {
      const s = lstatSync(file, { bigint: true, throwIfNoEntry: false });
      if (!s) { this.held.delete(work); return null; }
      if (!s.isFile()) return { read: "unreadable", why: "it is not a file" };
      stamp = `${s.ino} ${s.size} ${s.mtimeNs} ${s.ctimeNs}`;
      const had = this.held.get(work);
      if (had?.stamp === stamp) {
        this.held.delete(work);
        this.held.set(work, had);
        return had;
      }
      text = readFileSync(file);
    } catch (e) { return { read: "unreadable", why: why(e) }; }
    const good = text.lastIndexOf(0x0a) + 1;
    const rows = text.subarray(0, good).toString("utf8").split("\n").slice(0, -1);
    const damaged = (line: number, what: string): LedgerUnread => ({ read: "damaged", why: `line ${line} ${what}` });
    let header: LedgerHeader | undefined;
    const lines: LedgerLine[] = [];
    for (const [i, row] of rows.entries()) {
      let v: unknown;
      try { v = JSON.parse(row); } catch { return damaged(i + 1, "can't be read"); }
      if (!v || typeof v !== "object") return damaged(i + 1, "is no record");
      if (i) {
        const line = v as LedgerLine;
        if (line.seq !== i + 1 || typeof line.kind !== "string" || !line.by) return damaged(i + 1, "isn't where it belongs");
        const wrong = wrongWith(line, lines);
        if (wrong) return damaged(i + 1, wrong);
        lines.push(line);
        continue;
      }
      header = v as LedgerHeader;
      if (typeof header.v === "number" && header.v > 1) return { read: "unreadable", why: "a newer Sova wrote it" };
      if (header.v !== 1 || header.work !== work || typeof header.draft !== "string") return damaged(1, "isn't its header");
    }
    const held: Held = { stamp, good, ...(header ? { ledger: { header, lines, ...(lines.every(isKnown) ? {} : { newer: true as const }) } } : {}) };
    this.held.set(work, held);
    for (const oldest of this.held.keys()) {
      if (this.held.size <= KEPT) break;
      this.held.delete(oldest);
    }
    return held;
  }

  /** Runs `fn` with nothing else writing to these records. In one order for everyone, so two callers never wait for each other. */
  async locked<T>(works: readonly WorkId[], fn: () => Promise<T> | T): Promise<T> {
    const ids = [...new Set(works)].sort();
    const before = ids.map((w) => this.queues.get(w) ?? Promise.resolve());
    let free!: () => void;
    const mine = new Promise<void>((done) => { free = done; });
    for (const w of ids) this.queues.set(w, mine);
    try {
      await Promise.all(before);
      return await fn();
    } finally {
      free();
      for (const w of ids) if (this.queues.get(w) === mine) this.queues.delete(w);
    }
  }

  /** One fact, whole and synced. Only inside `locked`. Throws where the record can't take it, with nothing written. */
  append(work: WorkId, fact: LedgerFact, by: LineBy, make: { draft: string; made?: string }): LedgerLine {
    const file = this.file(work), was = this.load(work), at = new Date().toISOString();
    if (was && "read" in was) throw new LedgerBroken(was);
    if (was?.ledger?.newer) throw new LedgerBroken({ read: "newer", why: "from a newer version of Sova" });
    const had = was?.ledger && { good: was.good, ledger: was.ledger };
    const line = { seq: had ? had.ledger.lines.length + 2 : 2, at, by, ...fact } as LedgerLine;
    const wrong = wrongWith(JSON.parse(JSON.stringify(line)) as LedgerLine, had?.ledger.lines ?? []);
    if (wrong) throw Error(`this can't be saved: it ${wrong}`);
    const body = Buffer.from(`${had ? "" : `${JSON.stringify({ v: 1, work, draft: make.draft, at, ...(make.made ? { made: make.made } : {}) } satisfies LedgerHeader)}\n`}${JSON.stringify(line)}\n`);
    if (!had) mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
    const fd = openSync(file, constants.O_RDWR | constants.O_NOFOLLOW | (was ? 0 : constants.O_CREAT | constants.O_EXCL), 0o600);
    const start = had?.good ?? 0;
    try {
      if (was) ftruncateSync(fd, start);
      for (let off = 0; off < body.length;) off += writeSync(fd, body, off, body.length - off, start + off);
      fsyncSync(fd);
    } catch (e) {
      this.held.delete(work);
      // What got there is taken back where that is still possible; else it is a cut-off end, or a whole line nobody was told of.
      try { ftruncateSync(fd, start); if (!start) unlinkSync(file); } catch { /* the next write sees to it */ }
      throw e;
    } finally { closeSync(fd); }
    if (!was) syncDir(dirname(file));
    // The line goes on as JSON has it, as a later reading would.
    const kept = JSON.parse(JSON.stringify(line)) as LedgerLine;
    const s = lstatSync(file, { bigint: true });
    this.held.set(work, {
      stamp: `${s.ino} ${s.size} ${s.mtimeNs} ${s.ctimeNs}`, good: start + body.length,
      ledger: { header: had?.ledger.header ?? { v: 1, work, draft: make.draft, at, ...(make.made ? { made: make.made } : {}) }, lines: [...(had?.ledger.lines ?? []), kept] },
    });
    void this.entries?.then((all) => {
      const ledger = this.held.get(work)?.ledger;
      let e = all.get(work);
      if (!e && ledger) all.set(work, e = entryOf(work, { header: ledger.header, lines: [] }));
      if (e) note(e, kept);
    });
    return kept;
  }

  /** Every record there is, by what is on it. Read once, then kept up as lines are added. */
  index(): Promise<ReadonlyMap<WorkId, LedgerEntry>> {
    return this.entries ??= (async () => {
      const all = new Map<WorkId, LedgerEntry>();
      let names: string[] = [];
      try { names = readdirSync(this.at()); } catch (e) { if ((e as NodeJS.ErrnoException).code !== "ENOENT") { this.entries = undefined; throw e; } }
      for (const name of names.sort()) {
        const work = name.replace(/\.jsonl$/, "");
        if (!name.endsWith(".jsonl") || !isWorkId(work)) continue;
        const ledger = this.read(work);
        if (ledger && !isUnread(ledger)) all.set(work, entryOf(work, ledger));
        else if (ledger) { const header = this.header(work); if (header) all.set(work, { ...entryOf(work, { header, lines: this.goodLines(work) }), unread: ledger }); }
        await new Promise((next) => setImmediate(next));
      }
      // What was written while the files were being read is in them or in `held`.
      for (const [work, { ledger }] of this.held) if (ledger) all.set(work, entryOf(work, ledger));
      return all;
    })();
  }

  private header(work: WorkId): LedgerHeader | undefined {
    try {
      const h = JSON.parse(readFileSync(this.file(work), "utf8").split("\n", 1)[0]!) as LedgerHeader;
      return h?.work === work && typeof h.draft === "string" ? h : undefined;
    } catch { return; }
  }
  /** Of a damaged record, the lines that read: only to know whose it is. */
  private goodLines(work: WorkId): LedgerLine[] {
    try {
      return readFileSync(this.file(work), "utf8").split("\n").slice(1).flatMap((l) => {
        try { const v = JSON.parse(l) as LedgerLine; return v?.by && typeof v.kind === "string" && looksRight(v) ? [v] : []; } catch { return []; }
      });
    } catch { return []; }
  }

  /** Takes a record away for good, where `sure` still says so with nothing else writing to it. Answers whether it went. */
  async remove(work: WorkId, sure: () => Promise<boolean>): Promise<boolean> {
    return this.locked([work], async () => {
      if (!(await sure())) return false;
      unlinkSync(this.file(work));
      this.held.delete(work);
      (await this.entries)?.delete(work);
      return true;
    });
  }
}

/** A write to a record that can't be read. `draft`: whose, where several were asked for. */
export class LedgerBroken extends Error {
  constructor(readonly unread: LedgerUnread, readonly draft?: string) { super(`the record of this work can't be used: ${unusable(unread)}`); }
}
/** Why a record can't be used, as a sentence says it. */
export const unusable = ({ read, why }: LedgerUnread): string => (read === "newer" ? `it is ${why}` : `${read === "damaged" ? "it is damaged" : "it can't be read"} (${why})`);

function syncDir(dir: string): void {
  try { const fd = openSync(dir, "r"); try { fsyncSync(fd); } finally { closeSync(fd); } } catch { /* some systems can't sync a folder; the file is there */ }
}

function entryOf(work: WorkId, { header, lines }: Ledger): LedgerEntry {
  const e: LedgerEntry = { work, header, roots: new Set(), removed: new Map(), chats: new Map(), workers: new Set(), sessions: new Set(), finds: new Set(), moved: new Set(), landed: false, marks: new Map() };
  for (const line of lines) note(e, line);
  return e;
}
function note(e: LedgerEntry, line: LedgerLine): void {
  if ("root" in line && typeof line.root === "string") { e.roots.add(line.root); e.removed.delete(line.root); }
  if (line.kind === "removed") for (const root of e.roots) if (isWithin(root, line.folder)) e.removed.set(root, { folder: line.folder, main: line.main });
  const { chat, role } = line.by;
  if (chat) e.sessions.add(chat);
  if (role === "worker" && line.by.session) e.workers.add(line.by.session);
  if (chat && role !== "server" && (role === "chat" || !e.chats.has(chat))) e.chats.set(chat, role === "chat" ? "chat" : "worker");
  if (line.kind === "review") {
    for (const f of line.found ?? []) e.finds.add(f.id);
    for (const { find } of [...line.still ?? [], ...line.settled ?? [], ...line.mistaken ?? []]) e.moved.add(find);
  }
  if (line.kind === "result") for (const i of line.items ?? []) if (i.fixes) e.moved.add(i.fixes.find);
  if (line.kind === "landed") e.landed = true;
  if (line.kind === "mark") e.marks.set(line.id, line.step);
  if (line.kind === "unmark") e.marks.set(line.mark, "undone");
}
