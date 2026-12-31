// What a chat keeps of a draft that holds an agreed list, for when its folder is gone (§app.subagents-pane/spec-tab-kept).
// The chat's own process saves it (server/spec-tools.ts); the Spec tab only reads it, and only once the draft is gone.
// Node builtins, the spec core, the draft comparison and the worktrees state rules only: a chat process loads it.
import { createHash } from 'node:crypto';
import { lstatSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { AGREED_FILE, FIRST_WORDING_DIR, readAgreed, REPORTS_DIR } from '../pi-config/extensions/spec/core/agreed.mjs';
import { canonical, isWithin, type WorktreesActive } from '../pi-config/extensions/worktrees/state.ts';
import type { SessionStateWriter, StateView, ToolCtx } from '../shared/harness';
import { SPEC_HISTORY, SPEC_KEPT, SPEC_KEPT_BYTES, SPEC_KEPT_ROWS, WORKTREES, type SpecKeptData, type SpecKeptRow as KeptRow } from './harness/state-kinds';
import { draftRows, openSentences } from './spec-draft-rows';
import { targetOfCwd } from './targets';

type Beside = SpecKeptData['beside'];
type Edits = NonNullable<SpecKeptData['edits']>;
type Rows = { rows: KeptRow[]; moreRows?: number };

/** What any record of a draft says was there: a later one takes nothing out. checkAt: the newest, epoch ms. */
export interface KeptWas { promises?: true; firstWording?: true; division?: true; reports?: number; check?: true; checkAt?: number }

/** One draft of one spec root, from the active branch: its newest list, its newest rows and the newest note of what sat beside it. */
export interface KeptWork {
  root: string;
  draft: string;
  /** When the draft was made, epoch ms. Undefined in a copy from before this was kept, and of a draft that doesn't say. */
  made?: number;
  /** When the list was saved, epoch ms. */
  at: number;
  list: NonNullable<SpecKeptData['list']>;
  beside: Beside;
  was: KeptWas;
  /** The promises it changed; [] when it changed none. Undefined in a copy from before rows were kept, or while none could be read. */
  rows?: KeptRow[];
  /** How many more there were than are kept. */
  moreRows?: number;
  /** When the rows were saved, epoch ms: later than `at`, or earlier. */
  rowsAt?: number;
}

/** The same, or what the work's own record holds of it: then with the work's id, and each promise's whole version. */
export type WorkCopy = Omit<KeptWork, 'rows'> & {
  work?: string;
  rows?: (Omit<KeptRow, 'change'> & { change: KeptRow['change'] | 'unknown'; /** As a landing's receipt names it. */ pin?: string; /** wordsOnly of what it said. */ said?: string })[];
};

/** Every draft whose list was saved, oldest first: two of one name in one folder, made at different times, are two. Whether
 * a draft's folder is still there is the caller's to look at. */
export function keptWorks(state: StateView): KeptWork[] {
  const byName = new Map<string, KeptWork[]>(), sums = new Map<KeptWork, string>(), works: KeptWork[] = [];
  for (const { data: { root, draft, made, at, list, beside, rows, edits, moreRows } } of state.list(SPEC_KEPT)) {
    const key = keyOf(root, draft), copies = byName.get(key) ?? [];
    byName.set(key, copies);
    // A record that can't say which draft it is of goes on with the last one of that name.
    let work = made === undefined ? copies.at(-1) : copyOf(copies, made);
    if (list) {
      if (!work) { work = { was: {} } as KeptWork; copies.push(work); works.push(work); }
      Object.assign(work, { root, draft, at, list, beside });
    } else if (!work) continue; // what sat beside a list nobody saved says nothing
    if (made !== undefined) work.made = made;
    work.beside = beside;
    work.was = withRecord(work.was, beside, !!(rows?.length || edits?.rows.length || moreRows));
    if (rows ?? (edits && work.rows)) Object.assign(work, { rows: rows ?? withEdits(work.rows!, edits!), rowsAt: at, moreRows });
    if (rows) sums.delete(work);
    else if (edits && work.rows) sums.set(work, edits.sum);
  }
  // One look at the end of each run of edits: rows that don't add up are not known, rather than wrong.
  for (const [work, sum] of sums) if (sumOf(work) !== sum) { delete work.rows; delete work.rowsAt; delete work.moreRows; }
  return works;
}
const withRecord = (was: KeptWas, { firstWording, division, reports, check, checkAt }: Beside, promises: boolean): KeptWas => ({
  ...was, ...(promises ? { promises: true } : {}), ...(firstWording ? { firstWording: true } : {}), ...(division ? { division: true } : {}),
  ...(reports ? { reports: Math.max(reports, was.reports ?? 0) } : {}), ...(check ? { check: true } : {}), ...(checkAt === undefined ? {} : { checkAt: Math.max(checkAt, was.checkAt ?? checkAt) }),
});
/** Of the copies of one name in one folder, that of the draft made at `made`. One saved before this was kept is of that
 * draft when it was saved after the draft was made. */
export function copyOf<T extends WorkCopy>(copies: readonly T[], made: number | undefined): T | undefined {
  return made === undefined ? undefined : copies.find(k => k.made === made) ?? copies.filter(k => k.made === undefined && k.at >= made).at(-1);
}
/** Whether what was recorded at `at` was in the draft made at `made`, and not in an earlier one of its name. Where the
 * draft doesn't say when it was made, all of it was. */
export const ofDraft = (at: number, made: number | undefined): boolean => made === undefined || at >= made;
/** What tells a draft from every other: its work's id, where it has one, and when it was made, epoch ms, with its folder
 * and its name. Neither where its draft.json doesn't say. */
export function draftIdentity(dir: string): { made?: number; work?: string } {
  try {
    const file = join(dir, 'draft.json'), s = stat(file);
    if (!s?.isFile() || s.size > 8 * 1024 * 1024) return {};
    const { createdAt, work } = JSON.parse(readFileSync(file, 'utf8')) as { createdAt?: unknown; work?: unknown };
    const made = typeof createdAt === 'string' ? Date.parse(createdAt) : NaN;
    return { ...(Number.isFinite(made) ? { made } : {}), ...(typeof work === 'string' && work ? { work } : {}) };
  } catch { return {}; }
}
export const draftMade = (dir: string): number | undefined => draftIdentity(dir).made;

const sumOf = ({ rows, moreRows }: Partial<Rows>) => createHash('sha256').update(JSON.stringify([rows, moreRows ?? 0])).digest('hex').slice(0, 16);
/** What is taken out goes first; then each row with a place goes there, first place first. */
function withEdits(rows: readonly KeptRow[], { rows: edits, gone }: Edits): KeptRow[] {
  const out = new Set([...gone, ...edits.flatMap(r => r.at === undefined ? [] : [r.id])]);
  const changed = new Map(edits.flatMap(({ at, ...row }) => at === undefined ? [[row.id, row] as const] : []));
  const now = rows.flatMap(r => out.has(r.id) ? [] : [changed.get(r.id) ?? r]);
  for (const { at, ...row } of edits) if (at !== undefined) now.splice(at, 0, row);
  return now;
}
/** What to save of the rows: what is different, where that is shorter than all of them. */
function rowsRecord(had: Partial<Rows> | undefined, { rows, moreRows }: Rows): Pick<SpecKeptData, 'rows' | 'edits' | 'moreRows'> {
  const left = moreRows ? { moreRows } : {};
  if (!had?.rows) return { rows, ...left };
  const was = new Map(had.rows.map((r, at) => [r.id, { at, text: JSON.stringify(r) }])), ids = new Set(rows.map(r => r.id));
  // Those not moved are in the same order in both: one that stands apart from its neighbours is moved, not they.
  const stay = rows.filter(r => was.has(r.id)), moved = new Set<string>();
  let last = -1;
  for (const [i, { id }] of stay.entries()) {
    const at = was.get(id)!.at, next = stay[i + 1] && was.get(stay[i + 1]!.id)!.at;
    if (at < last || (next !== undefined && next > last && next < at)) moved.add(id);
    else last = at;
  }
  const edits: Edits = {
    rows: rows.flatMap((r, at) => !was.has(r.id) || moved.has(r.id) ? [{ ...r, at }] : was.get(r.id)!.text === JSON.stringify(r) ? [] : [r]),
    gone: [...was.keys()].filter(id => !ids.has(id)), sum: sumOf({ rows, moreRows }),
  };
  return JSON.stringify(edits).length < JSON.stringify(rows).length ? { edits, ...left } : { rows, ...left };
}

/**
 * Whether a draft is this chat's: a folder, and a worktree two chats track, hold other chats' drafts too, and their
 * users' quoted words never go into this chat's record or its tab. One rule, for saving and for showing: the chat or a
 * worker touched it, or its list names this chat, or it is in a worktree the chat tracks and its list doesn't name only
 * other chats. A chat that takes work over has the list once it touches the draft or adds its own header.
 * A name can be used again: what was recorded before this draft was made touched another one. Where the draft doesn't say
 * when it was made, a touch counts only while its list names nobody.
 */
export function ownDraft(d: {
  /** It is in a worktree the chat tracks. */
  tracked: boolean;
  /** The chats its agreed list's headers name; null, or none, for lines under no header. */
  chats: readonly (string | null)[];
  session: string;
  /** When the draft was made (draftMade). */
  made: number | undefined;
  /** When changes, reasons and reviews in a draft of this name here were recorded, epoch ms: the chat's own and (where the caller can see them) its workers'. */
  touches: readonly number[];
  /** The chat has a kept copy of this very draft (copyOf); of one that doesn't say when it was made, of that name. */
  copy: boolean;
}): boolean {
  const named = d.chats.filter(c => !!c), { made } = d;
  const touched = d.copy || d.touches.some(at => ofDraft(at, made));
  return (touched && (made !== undefined || !named.length)) || (!!d.session && named.includes(d.session)) || (d.tracked && !named.length);
}

/** Whether `root` is in a worktree the chat tracks. One it dropped no longer counts; a merged one does. */
export function trackedRoot(set: WorktreesActive | undefined, root: string): boolean {
  return !!set?.trees.some(t => t.status !== 'dropped' && isWithin(root, canonical(t.path)));
}

const keyOf = (root: string, draft: string) => JSON.stringify([root, draft]);
const stat = (path: string) => { try { return lstatSync(path, { throwIfNoEntry: false }); } catch { return undefined; } };
const statNs = (path: string) => { try { return lstatSync(path, { throwIfNoEntry: false, bigint: true }); } catch { return undefined; } };
/** What tells one state of a file from the next. In nanoseconds: two writes within a millisecond can be so close that their
 * times in milliseconds are one number. */
export const fileStamp = (s: { ino: bigint; size: bigint; mtimeNs: bigint; ctimeNs: bigint }): string => `${s.ino} ${s.size} ${s.mtimeNs} ${s.ctimeNs}`;
const filled = (path: string) => { const s = stat(path); return !!s?.isFile() && s.size > 0; };
const names = (path: string): string[] => { try { return stat(path)?.isDirectory() ? readdirSync(path) : []; } catch { return []; } };

/** The drafts of a root that hold a list, by a listing and one stat each. Links are never followed. */
function drafts(root: string): { draft: string; dir: string; stamp: string }[] {
  let at = root;
  for (const part of ['.sova', 'spec', 'drafts']) if (!stat(at = join(at, part))?.isDirectory()) return [];
  return names(at).flatMap(draft => {
    const dir = join(at, draft);
    if (!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(draft) || !stat(dir)?.isDirectory()) return [];
    const s = statNs(join(dir, AGREED_FILE));
    return s?.isFile() ? [{ draft, dir, stamp: fileStamp(s) }] : [];
  });
}

function besideOf(dir: string): Beside {
  const reports = names(join(dir, REPORTS_DIR)), check = join(dir, REPORTS_DIR, 'check.md'), checked = filled(check);
  return {
    firstWording: names(join(dir, FIRST_WORDING_DIR)).length > 0,
    division: filled(join(dir, REPORTS_DIR, 'division.md')),
    reports: reports.filter(n => n.endsWith('.md') && n !== 'division.md' && n !== 'check.md').length,
    check: checked, ...(checked ? { checkAt: Math.floor(stat(check)?.mtimeMs ?? 0) } : {}),
  };
}
const less = (now: Beside, had: Beside) => now.reports < had.reports || (['firstWording', 'division', 'check'] as const).some(k => had[k] && !now[k]);

/** The kept text: whole, or up to the last line that ends within the limit. */
export function cutList(text: string): { text: string; cut?: true } {
  const bytes = Buffer.from(text);
  if (bytes.length <= SPEC_KEPT_BYTES) return { text };
  let end = bytes.lastIndexOf(0x0a, SPEC_KEPT_BYTES);
  // One line longer than the limit: what fits of it, never half a character.
  if (end <= 0) for (end = SPEC_KEPT_BYTES; (bytes[end]! & 0xc0) === 0x80;) end--;
  return { text: bytes.subarray(0, end).toString(), cut: true };
}

/** Every file under a folder with the time it was written, so an edit that keeps its size is seen. One stat each. */
function stampOf(path: string): string {
  const s = statNs(path);
  return !s ? '-' : s.isDirectory() ? `(${names(path).map(n => `${n} ${stampOf(join(path, n))}`).join('\n')})` : fileStamp(s);
}
const draftStamp = (dir: string) => `${stampOf(join(dir, 'draft.json'))}\n${stampOf(join(dir, 'spec'))}`;
/** Beside `had`, a promise reads as removed because its whole file is gone, as in a folder being deleted. */
const fileGone = (dir: string, now: RowsRead, had: readonly KeptRow[] = []) =>
  now.removed.some(({ id, file }) => !had.some(r => r.id === id && r.change === 'removed') && !stat(join(dir, 'spec', file)));

type RowsRead = Rows & { stamp: string; removed: { id: string; file: string }[] };
type List = { stamp: string; hash: string; text: string; chats: (string | null)[] };
type Ctx = Pick<ToolCtx, 'sessionId' | 'cwd' | 'state'>;

/**
 * Saves each agreed list of the chat's own drafts, which files sat beside it and which promises the draft changes, one
 * record per change. It is asked after every tool call and at each turn's end: a chat with no list pays a folder listing
 * per root, and only a turn's end looks at the promises, reading them when the draft's files moved. What was saved is read
 * from the active branch each time, never remembered here, so a rewind to before a copy saves it again.
 */
export class KeptLists {
  /** The lists as last read, by what the file's stat said then. */
  private readonly read = new Map<string, List>();
  private readonly shrunk = new Map<string, string>();
  /** The promises as last read, by what the stats of the draft's files said then. */
  private readonly rowsRead = new Map<string, RowsRead>();
  private readonly lost = new Map<string, string>();
  /** When each draft was made, by its draft.json's stat. */
  private readonly made = new Map<string, { stamp: string; made: number | undefined }>();

  /** `changes`: which promises a draft changes. */
  constructor(private readonly changes = draftRows) {}

  /** `end`: a turn ends here. */
  check(ctx: Ctx, writer: SessionStateWriter, end = false): void {
    try {
      if (!ctx.cwd || targetOfCwd(ctx.cwd)) return;
      const state = ctx.state();
      const set = state.latest(WORKTREES)?.data;
      const mine = [ctx.cwd, ...(set?.trees ?? []).filter(t => t.status !== 'dropped').map(t => t.path)].map(canonical);
      const history = state.list(SPEC_HISTORY).map(r => r.data);
      // Its spec can stand below its folder or a worktree: where the chat's own record says it worked, never by a search.
      const roots = new Set([...mine, ...[...new Set(history.map(e => e.root))].filter(root => mine.some(m => isWithin(root, m)))]);
      let saved: KeptWork[] | undefined;
      for (const root of roots) for (const { draft, dir, stamp } of drafts(root)) {
        const key = keyOf(root, draft);
        const list = this.listOf(key, dir, stamp);
        if (!list) continue;
        saved ??= keptWorks(state);
        const made = this.madeOf(key, dir), copies = saved.filter(w => w.root === root && w.draft === draft), had = made === undefined ? copies.at(-1) : copyOf(copies, made);
        if (!ownDraft({ tracked: trackedRoot(set, root), chats: list.chats, session: ctx.sessionId, made, copy: !!had,
          touches: history.flatMap(e => e.root === root && e.draft === draft ? [e.at] : []) })) continue;
        const beside = this.settled(key, besideOf(dir), had?.beside);
        const changed = had?.list.hash !== list.hash;
        const rows = end ? this.rowsOf(key, root, draft, dir, had) : undefined;
        if (!changed && !rows && JSON.stringify(beside) === JSON.stringify(had!.beside)) continue;
        writer.append(SPEC_KEPT, { v: 1, root, draft, ...(made === undefined ? {} : { made }), at: Date.now(), ...(changed ? { list: { hash: list.hash, ...cutList(list.text) } } : {}), beside, ...(rows ? rowsRecord(had, rows) : {}) });
      }
    } catch { /* Keeping a copy never changes what the chat's own step did. */ }
  }

  private madeOf(key: string, dir: string): number | undefined {
    const stamp = stampOf(join(dir, 'draft.json')), had = this.made.get(key);
    if (had?.stamp === stamp) return had.made;
    const made = draftMade(dir);
    this.made.set(key, { stamp, made });
    return made;
  }

  private listOf(key: string, dir: string, stamp: string): List | undefined {
    const had = this.read.get(key);
    if (had?.stamp === stamp) return had;
    const agreed = readAgreed(dir);
    // Emptied, or cut inside a character: someone is writing it. It is looked at again next time.
    if (agreed.state !== 'ok' || !agreed.text.trim()) return;
    const list = { stamp, hash: agreed.hash, text: agreed.text, chats: agreed.sections.map(s => s.chat) };
    this.read.set(key, list);
    return list;
  }

  /** The promises the draft changes, when they aren't the ones kept. A draft that can't be read whole says nothing of them. */
  private rowsOf(key: string, root: string, draft: string, dir: string, had?: KeptWork): Rows | undefined {
    const stamp = draftStamp(dir);
    let read = this.rowsRead.get(key);
    if (read?.stamp !== stamp) {
      const { rows: all, problems } = this.changes(root, draft);
      // Someone is writing or deleting it: it is looked at again next time.
      if (problems.length || draftStamp(dir) !== stamp) return;
      // Copied through JSON: a piece of a file's text would hold the whole file in memory.
      const rows = JSON.parse(JSON.stringify(all.slice(0, SPEC_KEPT_ROWS).map(({ id, title, change, words, after }) => ({ id, title, change, words, open: openSentences(after) || undefined })))) as KeptRow[];
      read = { stamp, rows, ...(all.length > rows.length ? { moreRows: all.length - rows.length } : {}), removed: all.filter(r => r.change === 'removed').map(({ id, file }) => ({ id, file })) };
      this.rowsRead.set(key, read);
    }
    const now: Rows = { rows: read.rows, ...(read.moreRows ? { moreRows: read.moreRows } : {}) };
    const seen = JSON.stringify([now.rows, now.moreRows]);
    if (had && seen === JSON.stringify([had.rows, had.moreRows])) { this.lost.delete(key); return; }
    if (fileGone(dir, read, had?.rows) && this.lost.get(key) !== seen) { this.lost.set(key, seen); return; }
    this.lost.delete(key);
    return now;
  }

  /** A folder being deleted loses its files one at a time: fewer of them count only when seen twice alike. */
  private settled(key: string, now: Beside, had?: Beside): Beside {
    const seen = JSON.stringify(now);
    if (!had || !less(now, had) || this.shrunk.get(key) === seen) { this.shrunk.delete(key); return now; }
    this.shrunk.set(key, seen);
    return had;
  }
}
