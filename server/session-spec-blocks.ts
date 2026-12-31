// The Spec tab's blocks of work: which drafts of a root are this chat's, what each says on its promises' rows, and the
// texts a section asks for when it is opened. The files themselves are read in session-spec-work.ts.
import { createHash } from 'node:crypto';
import { lstatSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { canonical } from '../pi-config/extensions/worktrees/state.ts';
import { AGREED_FILE, FIRST_WORDING_DIR, REPORTS_DIR } from '../pi-config/extensions/spec/core/agreed.mjs';
import type { HEntry } from '../shared/harness';
import type { SpecAgreedBlock, SpecDraftStatus, SpecPart, SpecPartName, SpecWork } from '../shared/session-spec';
import { agreedBlocks, chatsOf, cut, draftPath, draftsWithList, draftThere, earlierWork, firstStates, keptInstead, keptWork, namedFirst, readPart, readWork, type WorkFacts } from './session-spec-work';
import { compareVersion, type SpecMemo } from './spec-comparison';
import { draftRows, type DraftRows } from './spec-draft-rows';
import { copyOf, draftMade, ofDraft, ownDraft, type KeptWork } from './spec-kept';

type Key = (...parts: string[]) => string;
export type Clean = (text: string) => string;
/** One root as the page groups it. */
export interface WorkRoot {
  root: string;
  /** SessionSpecGroup.key */
  group: string;
  /** Its files are this chat's to read. */
  readable: boolean;
  /** It is in a worktree the opened chat tracks. */
  tracked: boolean;
  /** The drafts this chat or its workers have changes, reviews or reasons on record in, by name, and when each was recorded, epoch ms. */
  touched: ReadonlyMap<string, readonly number[]>;
}

/** The chat's drafts here with an agreed list: from their folder while it is there, else from the chat's own copy. A name
 * used again is another draft: while the one there now isn't this chat's, its own copy of the earlier one shows. One block
 * for a name: of two drafts of the chat's own, the one there, else the one kept last, with those before it beside it. */
export function worksAt(at: WorkRoot, kept: readonly KeptWork[], session: string, key: Key): WorkFacts[] {
  const copies = kept.filter(k => canonical(k.root) === at.root);
  /** Those there now that aren't this chat's, or that nothing in their folder says are. */
  const refused = new Set<string>();
  const files = !at.readable ? [] : draftsWithList(at.root, new Set(copies.map(k => k.draft))).flatMap(draft => {
    const made = draftMade(draftPath(at.root, draft)), named = copies.filter(k => k.draft === draft), copy = made === undefined ? named.at(-1) : copyOf(named, made);
    // With neither its time nor its list, what is there could be another chat's: nothing of it is read, and the copy speaks.
    if (made === undefined && keptInstead(readPart(at.root, draft, AGREED_FILE), copy)) { refused.add(draft); return []; }
    // A folder can hold many chats' drafts: another chat's costs its list alone, never its reports.
    if (!ownDraft({ tracked: at.tracked, chats: chatsOf(at.root, draft), session, made, copy: !!copy, touches: at.touched.get(draft) ?? [] })) { refused.add(draft); return []; }
    const work = readWork(at.root, draft, key, at.group, copy);
    // A folder being deleted can lose its draft.json first: the copy still says when the draft was made.
    return work.wire.agreed.state === 'none' ? [] : [{ ...work, made: made ?? copy?.made }];
  });
  const newest = new Map(copies.map(k => [k.draft, k]));
  const gone = [...newest.values()].filter(k => !files.some(w => w.draft === k.draft) && (!at.readable || refused.has(k.draft) || !isThere(at.root, k)))
    .map(k => ({ ...keptWork(at.root, k.draft, k, key, at.group), made: k.made }));
  return [...files, ...gone].map(work => withEarlier(work, copies, key, at.group));
}
/** The chat's copies of the drafts that had a work's folder and name before it. None where nobody can say when it was made. */
function withEarlier(work: WorkFacts, copies: readonly KeptWork[], key: Key, group: string): WorkFacts {
  const { made } = work;
  const before = made === undefined ? [] : copies.filter(k => k.draft === work.draft && k !== work.copy && !ofDraft(k.made ?? k.at, made)).sort((a, b) => (a.made ?? 0) - (b.made ?? 0));
  if (!before.length) return work;
  const read = before.map(copy => earlierWork(copy, key, group));
  return { ...work, chats: [...work.chats, ...read.flatMap(r => r.chats)],
    // Only the first can be one that doesn't say when it was made: a later copy that didn't went on in the one before it.
    earlier: before.map((copy, i) => ({ wire: read[i]!.wire, copy, from: copy.made, before: before[i + 1]?.made ?? made! })) };
}

/** Whether the draft a copy is of is there: not another of its name. One that doesn't say when it was made is taken for it. */
const isThere = (root: string, k: KeptWork) => {
  if (!draftThere(root, k.draft)) return false;
  const made = draftMade(draftPath(root, k.draft));
  return made === undefined || copyOf([k], made) === k;
};

type DraftRead = DraftRows & { first: ReturnType<typeof firstStates> };
/** A draft's own reading, kept while none of its files moved: a refresh, or a row opened, costs a look at the files and
 * not a parse of specs of several MB. A few drafts, the last used last. */
const readings = new Map<string, { stamp: string; read: DraftRead }>();
const READINGS = 8;
/** The files a reading rests on, by what their stats say, and when the newest of them last moved. A change of a file that
 * restores its time still moves its ctime. */
function stampOf(dir: string): { stamp: string; newest: number } {
  const out: string[] = [];
  let newest = 0;
  const walk = (path: string) => {
    const s = lstatSync(path, { throwIfNoEntry: false });
    if (!s) return;
    newest = Math.max(newest, s.ctimeMs);
    out.push(`${path} ${s.ino} ${s.size} ${s.mtimeMs} ${s.ctimeMs}`);
    if (s.isDirectory()) for (const name of readdirSync(path)) walk(join(path, name));
  };
  for (const part of ['draft.json', 'base', 'spec', FIRST_WORDING_DIR]) walk(join(dir, part));
  return { stamp: createHash('sha256').update(out.join('\n')).digest('hex'), newest };
}
function readDraft(work: WorkFacts, memo: SpecMemo): DraftRead {
  const at = draftPath(work.root, work.draft);
  let seen: ReturnType<typeof stampOf> | undefined;
  try { seen = stampOf(at); } catch { /* Read it, and keep nothing. */ }
  const had = readings.get(at);
  readings.delete(at);
  if (had && had.stamp === seen?.stamp) { readings.set(at, had); return had.read; }
  const changed = draftRows(work.root, work.draft, memo);
  const read = { ...changed, first: firstStates(work, changed.rows.map(r => r.id)) };
  // One that moved in the last moments may move again within the same tick of the file system's clock.
  if (seen && seen.newest < Date.now() - 2000) {
    readings.set(at, { stamp: seen.stamp, read });
    if (readings.size > READINGS) readings.delete(readings.keys().next().value!);
  }
  return read;
}

/** What each piece of work changes, from its draft or the chat's copy of it, whether or not a change is on record. */
export function readDrafted(works: readonly WorkFacts[], memo: SpecMemo): void {
  for (const work of works) {
    const { copy } = work;
    if (work.wire.source === 'files') {
      const { rows, problems, first } = readDraft(work, memo);
      const unreadable = (id: string) => {
        try { return (compareVersion(work.root, work.draft, id, undefined, memo)?.change ?? 'unknown') === 'unknown'; } catch { return true; }
      };
      work.first = first.states;
      if (first.unread) work.wire.firstUnread = first.unread;
      work.drafted = { kept: false, rows: new Map(rows.map(r => [r.id, r])), undone: new Map(), partial: problems.length > 0,
        ...(problems.length && copy?.rows ? { at: copy.rowsAt, lost: new Map(copy.rows.filter(r => unreadable(r.id)).map(r => [r.id, r])) } : {}) };
      if (problems.length) work.wire.promisesUnread = { why: `${problems[0]!.file}: ${problems[0]!.why}${problems.length > 1 ? `, and ${problems.length - 1} more` : ''}` };
      continue;
    }
    if (!copy?.rows) continue;
    work.drafted = { kept: true, rows: new Map(copy.rows.map(r => [r.id, r])), undone: new Map(), partial: !!copy.moreRows, at: copy.rowsAt };
    if (copy.moreRows) work.wire.promisesNotKept = copy.moreRows;
  }
}

export type RowFacts = Pick<SpecDraftStatus, 'first' | 'reports' | 'who' | 'nobody'>;
/** What a piece of work says of each promise. */
export function rowFacts(work: WorkFacts, clean: Clean) {
  return {
    /** The first wording's text: '' when it had no such promise, undefined when that can't be told. */
    words: (id: string) => work.first?.get(id)?.words,
    of(id: string): RowFacts {
      const divided = work.division.get(id);
      const covering = work.wire.reports.flatMap(({ key: report, name }) => {
        const met = work.told.get(report)?.get(id);
        return met ? [{ report, name, met }] : [];
      });
      // Who has it before who only looked at it: a row has room for two names.
      const reports = namedFirst(covering, r => r.name, divided?.line).map(r => ({ ...r, name: clean(r.name) }));
      const moved = work.first?.get(id)?.state;
      return {
        ...(moved ? { first: moved } : {}), ...(reports.length ? { reports } : {}),
        // Cleaned before it is cut: half a path would no longer be known for one.
        ...(divided ? { who: cut(clean(divided.line), 200) } : {}), ...(divided?.nobody ? { nobody: true as const } : {}),
      };
    },
  };
}

/** A check is owed while the chat could still be refused its done mark for want of one. */
export const checkOwed = (work: SpecWork, on: { spec: boolean; endReview: boolean; settled: boolean }) =>
  on.spec && on.endReview && !on.settled && work.source === 'files' && !work.keptAt && work.agreed.state !== 'none'
  && work.firstWording.state === 'present' && work.check.state === 'none';

/** The end check's report here, readable or not, whatever else the draft holds: whether it is on record, and when it was
 * last written, epoch ms, where that is known. `last`: nothing can have been written since, so a change fixed after that
 * is known not to be in it. The time the chat kept isn't the last while the draft's own report can't be told. */
export function checkFacts(at: Pick<WorkRoot, 'root' | 'readable'> & { works: readonly WorkFacts[] }, draft: string, kept: readonly KeptWork[]): { there: boolean; written?: number; last?: boolean } {
  // Shown from its copy, though another draft may have its name by now.
  const work = at.works.find(w => w.draft === draft), gone = work ? work.wire.source === 'kept' : !(at.readable && draftThere(at.root, draft));
  const copy = work ? work.copy : kept.filter(k => k.draft === draft && canonical(k.root) === at.root).at(-1);
  const own = copy?.beside.checkAt === undefined ? {} : { written: copy.beside.checkAt, last: gone };
  if (gone) return { there: !!copy?.beside.check, ...own };
  const report = readPart(at.root, draft, `${REPORTS_DIR}/check.md`);
  if (report.state === 'ok' && report.text.trim()) return { there: true, written: Date.parse(report.at), last: true };
  return { there: report.state === 'unreadable' && !!report.tooLong, ...own };
}

/** Every string under `value`, cleaned: a card's own words. */
export function cleanAll<T>(value: T, clean: Clean): T {
  if (typeof value === 'string') return clean(value) as T;
  if (Array.isArray(value)) return value.map(v => cleanAll(v, clean)) as T;
  return value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, cleanAll(v, clean)])) as T : value;
}

/** Its names and its reasons; the rest is ids, states and times. */
export function cleanWork(work: SpecWork, clean: Clean): SpecWork {
  const why = <T extends object>(at: T): T => 'why' in at && typeof at.why === 'string' ? { ...at, why: clean(at.why) } : at;
  return { ...work, agreed: why(work.agreed), firstWording: why(work.firstWording), division: why(work.division), check: why(work.check),
    ...(work.firstUnread ? { firstUnread: why(work.firstUnread) } : {}), ...(work.promisesUnread ? { promisesUnread: why(work.promisesUnread) } : {}), ...(work.reportsUnread ? { reportsUnread: why(work.reportsUnread) } : {}),
    reports: work.reports.map(r => ({ ...r, name: clean(r.name), ...(r.unreadable ? { unreadable: why(r.unreadable) } : {}) })) };
}

const cleanBlock = (block: SpecAgreedBlock, clean: Clean): SpecAgreedBlock => {
  if (block.kind === 'chat') return block.text === undefined ? block : { ...block, text: clean(block.text) };
  return { ...block, text: clean(block.text), ...('body' in block ? { body: clean(block.body) } : {}) };
};
const GONE = 'it is no longer there';
interface PartFrom { session: string; branch: readonly HEntry[]; clean: Clean }
/** A list as the chat kept it. */
export const readKeptList = (list: KeptWork['list'], { session, branch, clean }: PartFrom): SpecPart =>
  ({ read: 'ok', part: 'agreed', blocks: agreedBlocks(list.text, session, branch).map(b => cleanBlock(b, clean)), ...(list.cut ? { cut: true } : {}) });
/** One text of a piece of work, whole. `report` is a key this work's own reports have, or nothing is opened. */
export function readWorkPart(work: WorkFacts, part: 'agreed' | 'division' | 'check' | 'report', report: string | undefined, from: PartFrom): SpecPart {
  const { clean } = from;
  if (work.wire.source === 'kept') {
    const list = part === 'agreed' && work.copy?.list;
    return list ? readKeptList(list, from) : { read: 'not-read', why: GONE };
  }
  const file = part === 'agreed' ? AGREED_FILE : part === 'report' ? report && work.files.get(report) : `${part}.md`;
  if (!file) return { read: 'not-read', why: GONE };
  const read = readPart(work.root, work.draft, part === 'agreed' ? file : `${REPORTS_DIR}/${file}`);
  const saved = part === 'agreed' ? keptInstead(read, work.copy) : undefined;
  if (saved) return readKeptList(saved, from);
  if (read.state === 'none') return { read: 'not-read', why: GONE };
  if (read.state === 'unreadable') return { read: 'not-read', why: read.why, ...(read.tooLong ? { tooLong: true } : {}) };
  if (part === 'agreed') return { read: 'ok', part, blocks: agreedBlocks(read.text, from.session, from.branch).map(b => cleanBlock(b, clean)) };
  return { read: 'ok', part, text: clean(read.text), at: read.at };
}
