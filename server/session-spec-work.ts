// What a draft with an agreed list keeps beside it, read for the Spec tab: the list, its first wording, the division,
// the reports and the end check's report. One draft's own files, never the whole spec trees. Reads only.
import { closeSync, constants, fstatSync, lstatSync, openSync, readdirSync, readSync } from 'node:fs';
import { join, relative } from 'node:path';
import { AGREED_FILE, FIRST_WORDING_DIR, needsYou, parseAgreed, REPORTS_DIR, rewordedPromises } from '../pi-config/extensions/spec/core/agreed.mjs';
import { claimFileOf, claimsRootOf, dirKindsOf, ROOT_FILE } from '../pi-config/extensions/spec/core/layout.mjs';
import { specFile, validPromise } from './spec-comparison';
import type { DraftRow } from './spec-draft-rows';
import type { WorkCopy } from './spec-kept';
import type { LedgerUnread, Standing } from '../shared/spec-ledger';
import type { HEntry } from '../shared/harness';
import { reportSections, type ReportSection } from '../shared/spec-report';
import type { SpecAgreed, SpecAgreedBlock, SpecBeside, SpecEarlier, SpecFirst, SpecMet, SpecReport, SpecUnread, SpecWas, SpecWork } from '../shared/session-spec';

export const MAX_PART = 256 * 1024;
export const MAX_REPORTS = 50;
const DIVISION = 'division.md', CHECK = 'check.md';
export const iso = (ms: number) => Number.isFinite(ms) && Math.abs(ms) <= 8.64e15 ? new Date(ms).toISOString() : undefined;
export const draftPath = (root: string, draft: string) => join(root, '.sova/spec/drafts', draft);

// ---------------------------------------------------------------- one file
export type Part = { state: 'none' } | { state: 'ok'; text: string; at: string } | { state: 'unreadable' } & SpecUnread;
type Entry = { kind: 'none' } | { kind: 'file' | 'folder'; path: string; at: string } | { kind: 'bad'; why: string };

/** A draft's own entry, with every folder above it a real folder: a link anywhere on the way is not followed. */
function entryAt(root: string, draft: string, rel: string): Entry {
  let path = root;
  const parts = ['.sova', 'spec', 'drafts', draft, ...rel.split('/').filter(Boolean)];
  try {
    for (const [i, part] of parts.entries()) {
      path = join(path, part);
      const s = lstatSync(path, { throwIfNoEntry: false });
      if (!s) return { kind: 'none' };
      if (s.isSymbolicLink()) return { kind: 'bad', why: 'it is a link' };
      if (i < parts.length - 1 && !s.isDirectory()) return { kind: 'none' };
      if (i === parts.length - 1) return s.isDirectory() ? { kind: 'folder', path, at: s.mtime.toISOString() }
        : s.isFile() ? { kind: 'file', path, at: s.mtime.toISOString() } : { kind: 'bad', why: 'it is not a plain file' };
    }
  } catch (e) { return { kind: 'bad', why: failed(e) }; }
  return { kind: 'none' };
}
const failed = (e: unknown) => `it can't be read (${(e as NodeJS.ErrnoException)?.code ?? 'error'})`;

export function readPart(root: string, draft: string, rel: string): Part {
  const at = entryAt(root, draft, rel);
  if (at.kind === 'none') return { state: 'none' };
  if (at.kind === 'bad') return { state: 'unreadable', why: at.why };
  if (at.kind === 'folder') return { state: 'unreadable', why: 'it is a folder' };
  let fd: number | undefined;
  try {
    // Never through a link put there since, nor waiting on a pipe.
    fd = openSync(at.path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    if (!fstatSync(fd).isFile()) return { state: 'unreadable', why: 'it is not a plain file' };
    const buf = Buffer.alloc(MAX_PART + 1);
    let size = 0;
    for (let n; size < buf.length && (n = readSync(fd, buf, size, buf.length - size, null)); ) size += n;
    if (size > MAX_PART) return { state: 'unreadable', why: 'it is over 256 KB', tooLong: true };
    let text: string;
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(buf.subarray(0, size)); } catch { return { state: 'unreadable', why: 'it is not text' }; }
    if (text.includes('\0')) return { state: 'unreadable', why: 'it is not text' };
    return { state: 'ok', text, at: at.at };
  } catch (e) {
    return (e as NodeJS.ErrnoException)?.code === 'ENOENT' ? { state: 'none' } : { state: 'unreadable', why: failed(e) };
  } finally { if (fd !== undefined) closeSync(fd); }
}
const beside = (part: Part): SpecBeside => part.state === 'ok' ? { state: 'present', at: part.at } : part;

// ---------------------------------------------------------------- the drafts of a root
export const draftThere = (root: string, draft: string) => entryAt(root, draft, '').kind !== 'none';
/** The drafts of a root that have an agreed list, readable or not, and those there of the names in `kept`. */
export function draftsWithList(root: string, kept: ReadonlySet<string>): string[] {
  let names: string[];
  try { names = readdirSync(join(root, '.sova/spec/drafts')).sort(); } catch { return []; }
  return names.filter(name => /^[a-z0-9][a-z0-9_-]{0,63}$/.test(name) && entryAt(root, name, '').kind === 'folder' && (kept.has(name) || entryAt(root, name, AGREED_FILE).kind !== 'none'));
}

// ---------------------------------------------------------------- the division
const ID = /§[\w-]+(?:[./][\w-]+)*/gu;
/** Each promise named, by its whole id, with the first line that names it, as written. */
export function divisionLines(text: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const raw of text.split(/\r?\n/)) for (const id of raw.match(ID) ?? []) if (!out.has(id)) out.set(id, raw.trim());
  return out;
}

/** Where a name can begin or end in a division's line: at its ends, at punctuation or a dash of its own, beside a joining word. */
const JOINS = 'and|or|then|with|by|plus';
const spaced = (text: string) => text.replace(/[*_`~\s]+/g, ' ').trim();
/**
 * `names` with those the line names first, in its order, and the rest as they were. Whole names only, in any letter case,
 * a hyphen as good as a space: "builder" isn't named by "Facts builder", nor "Checker" by "Checker of the deck". A
 * successor, "X-2", counts as named where "X" is, unless the line names it itself. A line it can't read moves nothing.
 */
export function namedFirst<T>(items: readonly T[], nameOf: (item: T) => string, line: string | undefined): T[] {
  if (!line || items.length < 2) return [...items];
  // A dash with spaces is punctuation, one inside a word is part of a name.
  const said = spaced(line.slice(0, 4000).replace(ID, ' ; ').replace(/(^|\s)[-–—]+(?=\s|$)/g, '$1;')).replace(/[-‐‑]/g, ' ');
  const at = (name: string) => {
    const words = spaced(name).replace(/[-‐‑]/g, ' ').replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&');
    if (!/[\p{L}\p{N}]/u.test(words)) return -1;
    const found = new RegExp(`(?:^|[;,:.()\\[\\]|/&+–—]|(?<![\\p{L}\\p{N}])(?:${JOINS})(?= )) *(${words}) *(?=$|[;,:.()\\[\\]|/&+–—]|(?<= )(?:${JOINS}) )`, 'diu').exec(said);
    return found?.indices?.[1]?.[0] ?? -1;
  };
  const places = items.map((item, i) => {
    const name = nameOf(item), own = at(name), place = own < 0 && /-\d+$/.test(name) ? at(name.replace(/-\d+$/, '')) : own;
    return { item, i, place: place < 0 ? Infinity : place };
  });
  return places.sort((a, b) => (a.place === b.place ? a.i - b.i : a.place - b.place)).map(({ item }) => item);
}

// ---------------------------------------------------------------- the reports
const FIELD = /^\s*(?:[-*+]\s+)?(?:\*\*|__)?(Part|Built|Met|Chose|Not checked)\b(?:\*\*|__)?\s*(?:[:(—–-]|$)/i;
const MET = /^\s*(?:[-*+]\s+)?(?:\*\*|__)?Met(?:\*\*|__)?\s*[:—–-]\s*(.*)$/i;
/** What starts a block of its own, so the line above it had ended. */
const BLOCK = /^\s*(?:$|[-*+]\s|\d+[.)]\s|#{1,6}\s|>|\||`{3}|~{3})/;
/** Whether a section opens its answer with yes as a whole sentence: "yes", or "Yes." with the evidence after it. A yes
 * with anything more in its own sentence, on the next line too, is only "reported". */
function plainYes(lines: string[]): boolean {
  let met = 0;
  for (const [i, line] of lines.entries()) {
    const value = MET.exec(line)?.[1];
    if (value === undefined) continue;
    met++;
    const says = value.replace(/[*_]/g, '').trim();
    if (/^yes\.(?:\s|$)/i.test(says)) continue;
    const next = lines[i + 1] ?? '';
    if (!/^yes$/i.test(says) || (!BLOCK.test(next) && !FIELD.test(next))) return false;
  }
  return met > 0;
}
/** The promises a report without a section for any of them covers: those its title names, and what stands between that and
 * the next heading. One with no "## " heading at all has only its first paragraph there. */
function openingIds(sections: readonly ReportSection[]): string[] {
  const [above, first] = sections;
  const title = first && /^#\s/.test(first.heading!) && !above!.lines.some(l => l.text.trim()) ? first : undefined;
  let { lines } = title ?? above!;
  const heading = lines.findIndex(l => !l.quoted && /^#{3,6}\s/.test(l.text));
  if (heading >= 0) lines = lines.slice(0, heading);
  if (!sections.some(s => /^##\s/.test(s.heading ?? ''))) {
    const start = lines.findIndex(l => l.text.trim()), end = lines.findIndex((l, i) => i > start && !l.quoted && !l.text.trim());
    lines = start < 0 ? [] : lines.slice(start, end < 0 ? undefined : end);
  }
  const text = [title?.heading ?? '', ...lines.filter(l => !l.quoted).map(l => l.text)].join('\n');
  return (text.match(ID) ?? []).filter(validPromise);
}
/** The promises a title ends with, in brackets: they are no part of whose report it is. */
const TITLE_IDS = /(?:\s{0,8}\([`*_]*§[^()]*\))+$/u;
export interface Told { name?: string; empty: boolean; promises: Map<string, SpecMet> }
export function readReport(text: string): Told {
  const lines = text.split(/\r?\n/);
  const title = lines.findIndex(l => l.trim());
  const titled = /^#\s+Report:\s*(\S.*)$/.exec(lines[title]?.trimEnd() ?? '')?.[1];
  const name = titled?.replace(TITLE_IDS, '').trimEnd() || undefined;
  const empty = !lines.some((l, i) => l.trim() && !(i === title && titled !== undefined));
  const promises = new Map<string, SpecMet>();
  const sections = reportSections(text);
  for (const { ids, lines: section } of sections) {
    // What a report quotes in a code block answers nothing.
    const met: SpecMet = ids.length === 1 && plainYes(section.map(l => l.quoted ? '```' : l.text)) ? 'yes' : 'said';
    // A promise reported twice in one file is met only when both say so.
    for (const id of ids) promises.set(id, promises.get(id) === 'said' ? 'said' : met);
  }
  // In a form of its own it says no promise is met, whatever stands in it.
  if (!promises.size && !empty) for (const id of openingIds(sections)) promises.set(id, 'said');
  return { name, empty, promises };
}

// ---------------------------------------------------------------- one draft
type Key = (...parts: string[]) => string;
export interface WorkFacts {
  root: string;
  draft: string;
  wire: SpecWork;
  /** When this draft was made, epoch ms, where that is known: what was recorded before that was in another of its name. */
  made?: number;
  /** The chat's kept copy of this very draft: what it is shown from once the draft is gone. */
  copy?: WorkCopy;
  /** The drafts of its name in its folder before it that the chat has a copy of, oldest first. What was marked or landed
   * from `from` on, where that is known, and before `before`, epoch ms, was in that one. */
  earlier?: { wire: SpecEarlier; copy: WorkCopy; from?: number; before: number; record?: WorkRecord }[];
  /** What the list's Needs you says, whole, one per entry. */
  needs: string[];
  /** The numbers of its lines, A1 on. */
  lines: string[];
  /** The chats the headers of its list, and of those before it, name. */
  chats: string[];
  division: Map<string, string>;
  /** Report file by its key: the only way a caller's key becomes a file. */
  files: Map<string, string>;
  told: Map<string, Map<string, SpecMet>>;
  /** Its work's identity, once it has one. */
  id?: string;
  /** What Sova recorded of it: absent where nothing is. */
  record?: WorkRecord;
  /** The done mark needs its promises reviewed, by reviewers who didn't build them. */
  needed?: boolean;
  /** What the draft changes. Absent when nobody can say: a copy from before the chat kept its rows, or no list. */
  drafted?: Drafted;
  /** Each promise against the first wording, by its id (firstStates). */
  first?: FirstStates;
}
/** A work's own record, as it stands for the draft there now, or for what was kept of it. */
export interface WorkRecord { id: string; st?: Standing; unread?: LedgerUnread }
/** open: of a row from the copy, how many differences its words said aren't settled. */
export type DraftedRow = Omit<DraftRow, 'file'> & { open?: number; said?: string };
/** The promises a draft changes: from its files, or once they are gone from the chat's copy, which holds no wording. */
export interface Drafted {
  kept: boolean;
  rows: Map<string, DraftedRow>;
  /** What the first wording changed and the draft no longer does: taken out since, or put back. Its title by its id. */
  undone: Map<string, string>;
  /** The draft is there, but what these are in can't be read: as the chat kept them last. */
  lost?: Map<string, DraftedRow>;
  /** The differences that the headings of its promises' areas list, by the heading's id. */
  headings?: Map<string, readonly string[]>;
  /** Some may be missing from `rows`. */
  partial: boolean;
  /** When the copy was kept, epoch ms. */
  at?: number;
}

function listFacts(text: string) {
  const { lines, blocks, sections } = parseAgreed(text);
  return {
    count: { lines: lines.filter(l => !l.replaced).length, replaced: lines.filter(l => l.replaced).length },
    ids: lines.map(l => l.id),
    needs: needsYou(blocks),
    chats: sections.flatMap(s => s.chat ? [s.chat] : []),
  };
}
/** The chats a list names; null for lines above any header. */
export const listChats = (text: string): (string | null)[] => parseAgreed(text).sections.map(s => s.chat);
/** The same of a draft's own list; null for lines above any header. */
export function chatsOf(root: string, draft: string): (string | null)[] {
  const list = readPart(root, draft, AGREED_FILE);
  return list.state === 'ok' ? listChats(list.text) : [];
}
const nothing = { needs: [], lines: [], chats: [], division: new Map(), files: new Map(), told: new Map() };

/** The chat's copy of a draft's list, where it is all there is: the file alone is gone, or blank. One that can't be read says so itself. */
export const keptInstead = (list: Part, copy: WorkCopy | undefined): WorkCopy['list'] | undefined =>
  list.state === 'none' || (list.state === 'ok' && !list.text.trim()) ? copy?.list : undefined;
const keptAgreed = (list: WorkCopy['list'], count: ReturnType<typeof listFacts>['count']): SpecEarlier['agreed'] => ({ state: 'ok', ...count, ...(list.cut ? { cut: true } : {}) });
const keptAt = ({ at }: WorkCopy) => { const saved = iso(at); return saved ? { keptAt: saved } : {}; };
const wasOf = ({ was: { checkAt, ...was } }: WorkCopy): SpecWas => { const at = checkAt === undefined ? undefined : iso(checkAt); return { ...was, ...(at ? { checkAt: at } : {}) }; };

/** From the draft's folder. `copy`: the chat's own of this very draft, which says what was there before, and has its list
 * when the file is gone. Then what that list leaves to the user is asked no more. */
export function readWork(root: string, draft: string, key: Key, group: string, copy?: WorkCopy): WorkFacts {
  const workKey = key('work', group, draft);
  const list = readPart(root, draft, AGREED_FILE);
  const saved = keptInstead(list, copy);
  const facts = saved ? listFacts(saved.text) : list.state === 'ok' ? listFacts(list.text) : undefined;
  const agreed: SpecAgreed = saved && facts ? keptAgreed(saved, facts.count) : facts && list.state === 'ok' ? { state: 'ok', ...facts.count, at: list.at } : list as Exclude<Part, { state: 'ok' }>;

  const first = entryAt(root, draft, FIRST_WORDING_DIR);
  let firstWording: SpecBeside = { state: 'none' };
  if (first.kind === 'folder') {
    try { firstWording = readdirSync(first.path).length ? { state: 'present', at: first.at } : { state: 'unreadable', why: 'it holds no file' }; }
    catch (e) { firstWording = { state: 'unreadable', why: failed(e) }; }
  } else if (first.kind !== 'none') firstWording = { state: 'unreadable', why: first.kind === 'bad' ? first.why : 'it is not a folder' };

  const dividing = readPart(root, draft, `${REPORTS_DIR}/${DIVISION}`), divided: Part = dividing.state === 'ok' && !dividing.text.trim() ? { state: 'none' } : dividing;
  const checked = readPart(root, draft, `${REPORTS_DIR}/${CHECK}`);
  const reports: SpecReport[] = [], files = new Map<string, string>(), told: WorkFacts['told'] = new Map();
  let reportsUnread: SpecUnread | undefined;
  const folder = entryAt(root, draft, REPORTS_DIR);
  if (folder.kind === 'folder') {
    let names: string[] = [];
    try { names = readdirSync(folder.path).filter(n => n.endsWith('.md') && n !== DIVISION && n !== CHECK).sort(); }
    catch (e) { reportsUnread = { why: failed(e) }; }
    if (names.length > MAX_REPORTS) reportsUnread = { why: `there are ${names.length}, and only the first ${MAX_REPORTS} are read` };
    for (const file of names.slice(0, MAX_REPORTS)) {
      const reportKey = key('report', workKey, file), stem = file.slice(0, -3);
      const part = readPart(root, draft, `${REPORTS_DIR}/${file}`);
      if (part.state === 'none') continue; // removed since the folder was read
      files.set(reportKey, file);
      if (part.state === 'unreadable') {
        const { state: _, ...unreadable } = part;
        reports.push({ key: reportKey, name: stem, promises: [], unreadable });
        continue;
      }
      const { name, empty, promises } = readReport(part.text);
      told.set(reportKey, promises);
      reports.push({ key: reportKey, name: name ?? stem, promises: [...promises.keys()], at: part.at, ...(empty ? { empty: true as const } : {}), ...(part.text.trim() ? {} : { blank: true as const }) });
    }
  } else if (folder.kind !== 'none') reportsUnread = { why: folder.kind === 'bad' ? folder.why : 'it is not a folder' };

  return {
    root, draft, files, told, ...(copy ? { copy } : {}), needs: saved ? [] : facts?.needs ?? [], lines: facts?.ids ?? [], chats: facts?.chats ?? [],
    division: divided.state === 'ok' ? divisionLines(divided.text) : new Map(),
    wire: {
      key: workKey, draft, source: 'files', ...(saved ? keptAt(copy!) : {}), agreed, ...(copy ? { was: wasOf(copy) } : {}), firstWording, division: beside(divided), reports,
      ...(reportsUnread ? { reportsUnread } : {}),
      check: checked.state === 'ok' && !checked.text.trim() ? { state: 'empty', at: checked.at } : beside(checked),
    },
  };
}

/** From the chat's own copy, once the draft is gone. What sat beside the draft went with it; one never there isn't said. */
export function keptWork(root: string, draft: string, kept: WorkCopy, key: Key, group: string): WorkFacts {
  const facts = listFacts(kept.list.text), was = (there: boolean): SpecBeside => ({ state: there ? 'not-kept' : 'none' });
  return {
    ...nothing, root, draft, copy: kept, needs: facts.needs, lines: facts.ids, chats: facts.chats,
    wire: {
      key: key('work', group, draft), draft, source: 'kept', ...keptAt(kept),
      agreed: keptAgreed(kept.list, facts.count), was: wasOf(kept),
      firstWording: was(kept.beside.firstWording), division: was(kept.beside.division),
      reports: [], ...(kept.beside.reports ? { reportsNotKept: kept.beside.reports } : {}),
      check: was(kept.beside.check),
    },
  };
}
/** What the chat's copy says of a draft whose block a later one of its name took over, and the chats its list names. */
export function earlierWork(kept: WorkCopy, key: Key, group: string): { wire: SpecEarlier; chats: string[] } {
  const { count, chats } = listFacts(kept.list.text), made = kept.made === undefined ? undefined : iso(kept.made);
  return { chats, wire: { key: key('earlier', group, kept.draft, String(kept.made)), ...keptAt(kept), agreed: keptAgreed(kept.list, count),
    ...(kept.rows ? { promises: kept.rows.length + (kept.moreRows ?? 0) } : {}), was: wasOf(kept), ...(made ? { made } : {}) } };
}
/** A card of differences whose list was never saved: nothing but the card. */
export const unlistedWork = (root: string, draft: string, key: Key, group: string): WorkFacts => ({
  ...nothing, root, draft, wire: { key: key('work', group, draft), draft, source: draftThere(root, draft) ? 'files' : 'kept',
    agreed: { state: 'none' }, firstWording: { state: 'none' }, division: { state: 'none' }, reports: [], check: { state: 'none' } },
});

export type FirstStates = Map<string, { state: SpecFirst; words?: string; title: string }>;
/** Each promise against the first wording, as the draft tool compares them, reading only the files that can matter:
 * those the first wording kept, and those `ids` are in. A file that can't be read is said in `unread`, and its
 * promises have no answer: the tool leaves the file out of every side, where they would read as unchanged. */
export function firstStates(work: WorkFacts, ids: Iterable<string>): { states: FirstStates; unread?: SpecUnread } {
  const asked = [...ids], states: FirstStates = new Map();
  // Asked of nothing it still answers: what it changed may have been taken out since.
  if (work.wire.firstWording.state !== 'present') return { states };
  try {
    const manifest = JSON.parse(specFile(work.root, `drafts/${work.draft}/spec/${ROOT_FILE}`) ?? 'null');
    const claims = claimsRootOf(manifest), kinds = dirKindsOf(manifest), dir = draftPath(work.root, work.draft);
    const only = new Set(readdirSync(join(dir, FIRST_WORDING_DIR), { recursive: true, withFileTypes: true })
      .filter(e => !e.isDirectory()).map(e => relative(join(dir, FIRST_WORDING_DIR), join(e.parentPath, e.name))));
    for (const id of asked) {
      const file = `${claims}/${claimFileOf(id, kinds)}`;
      only.add(file).add(file.replace(/\.md$/, '.json'));
    }
    const { promises, problems } = rewordedPromises(dir, true, { only });
    const bad = new Set(problems.map(p => p.file.replace(/\.json$/, '.md')));
    const unread = problems.length ? { why: `${problems[0]!.file}: ${problems[0]!.why}${problems.length > 1 ? `, and ${problems.length - 1} more` : ''}` } : undefined;
    for (const p of promises) if (!bad.has(p.file.replace(/\.json$/, '.md'))) states.set(p.id, { state: p.state, words: p.from, title: p.title });
    return { states, ...(unread ? { unread } : {}) };
  } catch (e) {
    return { states, unread: { why: failed(e) } };
  }
}

// ---------------------------------------------------------------- the list, whole
/** A cited reply's row: a message of the user's, found once on the branch on screen. */
function replyRow(sources: readonly string[], branch: readonly HEntry[]): string | undefined {
  for (const source of sources) {
    const found = branch.filter(h => h.kind === 'user' && h.id && (h.id.toLowerCase() === source || h.id.toLowerCase().startsWith(source)));
    if (found.length === 1) return found[0]!.id ?? undefined;
  }
}
export function agreedBlocks(text: string, session: string, branch: readonly HEntry[]): SpecAgreedBlock[] {
  let here = false;
  return parseAgreed(text).blocks.map((b): SpecAgreedBlock => {
    if (b.kind === 'chat') {
      here = !!session && b.chat === session;
      return { kind: 'chat', here };
    }
    if (b.kind !== 'line') return b.kind === 'left' || b.kind === 'needs' ? { kind: b.kind, text: b.text, body: b.body } : { kind: b.kind, text: b.text };
    const rowId = here ? replyRow(b.line.sources, branch) : undefined;
    return { kind: 'line', id: b.line.id, ...(b.line.kind ? { said: b.line.kind } : {}), text: b.line.text, replaced: b.line.replaced, ...(rowId ? { jump: { rowId } } : {}) };
  });
}

// ---------------------------------------------------------------- what never leaves
// A route such as /docs/modes/spec stays as written: only what starts where a computer keeps files is a path, by the
// usual names or by a folder this one has at its root.
const roots = () => {
  const names = new Set(['home', 'Users', 'root', 'tmp', 'var', 'etc', 'opt', 'usr', 'private', 'mnt', 'media', 'srv', 'run', 'Volumes', 'nix', 'proc', 'dev']);
  try { for (const name of readdirSync('/')) if (/^[\w.-]{2,}$/.test(name)) names.add(name); } catch { /* The usual names. */ }
  return [...names].map(name => name.replaceAll('.', '\\.')).join('|');
};
const END = '\\s`"\'<>()[\\]{},;|*';
// A folder's name can hold a space (Zoe Smith/app, My (old)/app): the path goes on when a slash follows such a word.
const ON = String.raw`(?: (?:\p{Lu}[\w.-]*|\([^()\n]{1,40}\))/[^${END}]*)*`;
// The full stop that ends a sentence isn't the path's.
const STOP = '(?<![.:!?])';
// /dev/null is on every computer and says nothing of this one: that path alone, not one that only starts with it.
const NULL = String.raw`/dev/null(?=[.:!?…]*(?:$|[${END}&”’»—–]))`;
const PATHS = new RegExp(String.raw`(?!${NULL})(?:(?<![\w.~\\\]/])|(?<=(?<![\w-])-[A-Za-z]))(?<!:(?=//[^/]))(?:file:)?/+(?:${roots()})/(?:\\ |[^${END}])+${ON}${STOP}`, 'gu');
const HOME = new RegExp(String.raw`(?<![\w~/.])~(?:[a-z_][\w-]*)?/(?:\\ |[^${END}])*${ON}${STOP}`, 'gu');
const WINDOWS = new RegExp(String.raw`(?:(?<!\w)[A-Za-z]:\\|(?<![\w\\])\\\\[\w.$-]+\\)[^${END}]+${STOP}`, 'g');
const FULL_ID = /(?<![0-9a-f])[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?![0-9a-f])/gi;
/** Any absolute path this computer could have, known or not, but /dev/null, and any whole session id. A short reply id stays, as do routes, addresses, relative
 * files and commits. `home`: a path from the home folder (~/x) goes too; a promise's own words keep it, since a product's
 * promises name such places and it says nothing of whose computer this is. */
export function scrub(text: string, home = true): string {
  const out = text.replace(PATHS, '[private]').replace(WINDOWS, '[private]').replace(FULL_ID, '[private]');
  return home ? out.replace(HOME, '[private]') : out;
}
export const cut = (text: string, max: number) => text.length <= max ? text : `${text.slice(0, max - 1).replace(/[\ud800-\udbff]$/, '').trimEnd()}…`;
