// The card of differences, the chat's done marks and its reply with align off, read from the chat's own active branch
// (§app.subagents-pane/spec-tab-differences). Facts only, texts as written: the caller takes local paths and ids out.
import { DIFFERENCES_TITLE, liveQuestionsOf, questionState, type AlignDocument, type AlignQuestion } from '../pi-config/extensions/mode/align.ts';
import { claimFileOf, claimsRootOf, dirKindsOf, layoutOf, recordFileOf, recordsIn, ROOT_FILE } from '../pi-config/extensions/spec/core/layout.mjs';
import { canonical, isWithin } from '../pi-config/extensions/worktrees/state.ts';
import type { HEntry } from '../shared/harness';
import type { SpecDifference, SpecDifferences, SpecDifferenceWords, SpecJump, SpecMark } from '../shared/session-spec';
import { alignDocsIn } from './align-state';
import { object, promiseId } from './session-spec-reads';
import { passages, specFile, validPromise } from './spec-comparison';
import { openSentences } from './spec-draft-rows';
import { ofDraft } from './spec-kept';

// ---------------------------------------------------------------- the chat's alignments
/** made: when its first revision on the branch was, epoch ms, where that is known. */
export interface AlignCard { doc: AlignDocument; made?: number; rowId?: string; callId?: string }
/** Where a card or a review is in the transcript, by its row and by its call. */
export const placeJump = ({ rowId, callId }: Pick<AlignCard, 'rowId' | 'callId'>): { jump?: SpecJump } => rowId ? { jump: { rowId, ...(callId ? { callId } : {}) } } : {};
/** Every alignment at its newest revision, whose row is its place in the transcript; the last touched last. */
export function alignCards(branch: readonly HEntry[]): AlignCard[] {
  const cards = new Map<string, AlignCard>();
  for (const h of branch) {
    if (h.kind !== 'tool-result') continue;
    for (const doc of alignDocsIn([h])) {
      const had = cards.get(doc.id), made = had ? had.made : Date.parse(h.at ?? '');
      cards.delete(doc.id); // the newest revision's place, as the card itself moves
      cards.set(doc.id, { doc, ...(Number.isFinite(made) ? { made } : {}), ...(h.id ? { rowId: h.id } : {}), ...(h.callId ? { callId: h.callId } : {}) });
    }
  }
  return [...cards.values()];
}

// ---------------------------------------------------------------- the card of differences
/** One of this chat's drafts in one worktree: what a card is matched against. */
export interface DifferenceWork {
  key: string;
  root: string;
  draft: string;
  /** 'present': the end check's report is there and not empty, or the kept copy says it was. */
  check: string;
  /** When that report was last written, epoch ms, and whether that is the last there was (checkFacts). */
  written?: number;
  last?: boolean;
  /** The draft's own files may be read. */
  readable: boolean;
  /** When the draft was made, epoch ms, where that is known: another draft can have its name later. */
  made?: number;
  /** Earlier drafts of its name in this very folder, oldest first, those that don't say when before all: when each was
   * made, epoch ms, whether it was checked, and when its report was last written; each where that is known. */
  earlier?: readonly { at?: number; check?: boolean; written?: number }[];
  /** Of a draft shown from the chat's copy, whose folder holds a later one of its name with no list: when that one's check
   * report was last written, and the promises it changes. */
  later?: { written?: number; ids: readonly string[] };
  /** A landing of this very draft is on record. */
  landed?: boolean;
  /** The project's main checkout, where a landed promise's record is once the draft is gone. */
  official?: string;
  /** Its changed promises. after: their words now, or as last recorded. open: where
   * those are gone, how many differences they said aren't settled when the chat last kept them. changedAt: their newest recorded change here, epoch ms. */
  rows: readonly { id: string; key: string; after?: string; open?: number; changedAt?: number }[];
  /** The done mark of its branch (doneMarks). */
  mark?: SpecMark;
}
export interface DifferencesFound {
  byWork: Map<string, SpecDifferences>;
  /** Cards whose block can't be told, and an older card of a draft that still has open questions: shown at the top only. */
  loose: SpecDifferences[];
  /** The newest card of a draft that is in none of `works`: a list that was never saved. */
  unlisted: { draft: string; card: SpecDifferences }[];
  /** Every card known as one of differences. Its questions are never in Needs you. */
  cards: Set<string>;
}
/** The draft of a work's name and folder that was there at `at`: this one, or an earlier one whose place it took.
 * Undefined: none was yet. A time that isn't known rules nothing out. */
function draftAt(w: DifferenceWork, at: number | undefined): { at?: number; check: boolean } | undefined {
  if (at === undefined || w.made === undefined || w.made <= at) return { at: w.made, check: w.check === 'present' };
  const was = w.earlier?.filter(e => e.at === undefined || e.at <= at).at(-1);
  return was && { at: was.at, check: was.check ?? w.check === 'present' };
}
/** The draft a card of differences is about; undefined for an ordinary alignment. A card made before there was a mark
 * counts only when its title has the form (which by itself recognises nothing), every question left on it names a promise,
 * and of the drafts made before it one alone was checked. */
function draftOfCard({ doc, made }: AlignCard, works: readonly DifferenceWork[]): string | undefined {
  if (doc.differences) return doc.differences.draft;
  const left = liveQuestionsOf(doc), checked = works.filter(w => draftAt(w, made)?.check);
  return DIFFERENCES_TITLE.test(doc.title) && left.length && left.every(q => promiseId(q.spec)) && checked.length === 1 ? checked[0]!.draft : undefined;
}
const opened = (card: AlignCard) => card.doc.phase !== 'done' && card.doc.phase !== 'dropped' && card.doc.questions.some(q => questionState(q) === 'open');

/** Where a card is read: the chat's branch, every draft known, and the one of the chat's workers a name is, if it is one. */
interface CardFrom { branch: readonly HEntry[]; works: readonly DifferenceWork[]; worker: (name: string) => string | undefined }

/** `worker`: the name to show for one the card records; none, where it isn't exactly one linked worker's. */
export function differencesOf(branch: readonly HEntry[], works: readonly DifferenceWork[], worker: CardFrom['worker'] = () => undefined): DifferencesFound {
  const from: CardFrom = { branch, works, worker };
  const found: DifferencesFound = { byWork: new Map(), loose: [], unlisted: [], cards: new Set() };
  const byDraft = new Map<string, AlignCard[]>();
  const facts = (card: AlignCard, work?: DifferenceWork) => ({ ...factsOf(card, from, work), ...(work?.mark && newerThan(work.mark, branch, card.doc, work) ? { sinceMark: true as const } : {}) });
  for (const card of alignCards(branch)) {
    const draft = draftOfCard(card, works);
    if (draft === undefined) continue;
    found.cards.add(card.doc.id);
    byDraft.set(draft, [...(byDraft.get(draft) ?? []), card]);
  }
  for (const [draft, cards] of byDraft) {
    const placed = new Map<string, AlignCard[]>();
    for (const card of cards) {
      const ids = new Set(card.doc.questions.map(q => promiseId(q.spec))), at = card.made;
      // A draft made after the card has its name again, on a branch that follows the first one up, and isn't the card's:
      // only in the very folder of the earlier one does it take that one's block and card over.
      const places = works.filter(w => w.draft === draft && draftAt(w, at));
      let named = places.length > 1 ? places.filter(w => w.rows.some(r => ids.has(r.id))) : places;
      // Of several the newest, where every time is known. One draft can be in two places, copied: then the one that was checked.
      const times = named.map(w => draftAt(w, at)!.at);
      if (named.length > 1 && at !== undefined && times.every(t => t !== undefined)) {
        named = named.filter((_, i) => times[i] === Math.max(...times as number[]));
        const checked = named.filter(w => draftAt(w, at)!.check);
        if (checked.length === 1) named = checked;
      }
      if (places.length && named.length !== 1) found.loose.push(factsOf(card, from));
      else placed.set(named[0]?.key ?? '', [...(placed.get(named[0]?.key ?? '') ?? []), card]);
    }
    for (const [key, here] of placed) {
      // A second round makes a second card. The one still asked about speaks for the draft, else the newest that stands.
      // One taken over from an earlier draft speaks only until the draft has a card of its own.
      const work = works.find(w => w.key === key), older = (c: AlignCard) => c.made !== undefined && work?.made !== undefined && c.made < work.made;
      const own = here.filter(c => c.doc.phase !== 'dropped' && !older(c));
      const newest = [...own.length ? own : here].reverse();
      const chosen = newest.find(opened) ?? newest.find(c => c.doc.phase !== 'dropped') ?? newest[0]!;
      for (const other of here) if (other !== chosen && opened(other)) found.loose.push({ ...facts(other, work), ...(work ? { work: work.key } : {}) });
      if (work) found.byWork.set(key, { ...facts(chosen, work), ...(older(chosen) ? { earlier: true as const } : {}) });
      else found.unlisted.push({ draft, card: factsOf(chosen, from) });
    }
  }
  return found;
}

/** A dropped card drops each question nobody answered. */
const stateOf = (doc: AlignDocument, q: AlignQuestion): SpecDifference['state'] => {
  const state = questionState(q);
  return state === 'decided' ? 'answered' : state === 'dropped' || doc.phase === 'dropped' ? 'dropped' : 'open';
};

/** Whether the check's report was written after a fix. Another branch's own report can say so too, when that later work
 * changes the promise; only the last report of this very draft can say it wasn't. */
function reportOf(fixedAt: string, id: string | undefined, { works }: CardFrom, work?: DifferenceWork): 'after' | 'before' | undefined {
  const fixed = Date.parse(fixedAt), covers = (written: number | undefined) => written !== undefined && written >= fixed;
  if (!Number.isFinite(fixed)) return;
  // With no report of its own yet, a draft that took an earlier one's card over has that one's last.
  const before = work?.check === 'none' && work.written === undefined ? work.earlier?.filter(e => e.written !== undefined).at(-1)?.written : undefined;
  const last = before ?? (work?.last ? work.written : undefined);
  if (covers(before ?? work?.written) || (id && work?.later?.ids.includes(id) && covers(work.later.written)) || (id && works.some(w => w.key !== work?.key && covers(w.written) && w.rows.some(r => r.id === id)))) return 'after';
  return last === undefined ? undefined : 'before';
}

/** Whether a question asked after `q` was found to differ still, and not dropped, names the same promise. One that was on
 * the card before that is another difference. */
function takenOver(branch: readonly HEntry[], doc: AlignDocument, q: AlignQuestion): boolean {
  const id = promiseId(q.spec), revisions = branch.flatMap(h => h.kind === 'tool-result' ? alignDocsIn([h]).filter(d => d.id === doc.id) : []);
  const found = revisions.findIndex(d => d.questions.some(o => o.id === q.id && o.fix?.step === 'differs' && o.fix.decision === q.fix?.decision && o.fix.at === q.fix.at));
  const before = new Set((revisions[found - 1] ?? revisions[found])?.questions.map(o => o.id));
  return !!id && found >= 0 && doc.questions.some(o => !before.has(o.id) && promiseId(o.spec) === id && stateOf(doc, o) !== 'dropped');
}

/** How far the change its current answer asks for got, as the chat recorded it. The document's reader has dropped one of an earlier answer. */
function fixOf(doc: AlignDocument, q: AlignQuestion, from: CardFrom, work?: DifferenceWork): SpecDifference['fix'] {
  const { fix } = q;
  if (!fix || stateOf(doc, q) !== 'answered') return;
  const worker = fix.worker && from.worker(fix.worker), checker = fix.checker && from.worker(fix.checker);
  const report = fix.fixedAt && reportOf(fix.fixedAt, promiseId(q.spec), from, work);
  return {
    step: fix.step, at: fix.at, ...(fix.fixedAt ? { fixedAt: fix.fixedAt } : {}), ...(worker ? { worker } : {}), ...(checker ? { checker } : {}),
    ...(report ? { report } : {}), ...(fix.step === 'differs' && takenOver(from.branch, doc, q) ? { over: true as const } : {}),
  };
}

export function factsOf({ doc, ...place }: AlignCard, from: CardFrom, work?: DifferenceWork): SpecDifferences {
  const questions = doc.questions.map((q): SpecDifference => {
    const id = promiseId(q.spec), state = stateOf(doc, q);
    const row = id && work?.rows.find(r => r.id === id);
    const fix = fixOf(doc, q, from, work);
    const at = state === 'answered' ? q.decision?.at : state === 'dropped' ? q.dropped?.at ?? doc.updatedAt : undefined;
    return {
      q: q.id, state, ...(id ? { id } : {}), ...(row ? { row: row.key } : {}), ...(at ? { at } : {}),
      ...(state === 'answered' && work && id && q.decision?.id && recorded(work, id).has(q.decision.id) ? { on: true as const } : {}), ...(fix ? { fix } : {}),
    };
  });
  // A promise can have several differences, each with a sentence of its own. The open ones take theirs first, then changes
  // under way, whose promise keeps it until they match; one a later question took over has none. What is left over is for
  // answers not applied, and those are the ones not on the promise's record before any other; one still there after its
  // change matched comes between the two. With no words to read now, what is left is as old as the chat's copy or its last
  // recorded edit: an answer on the record has been applied since, on another branch.
  let notApplied = 0;
  for (const { id, after, open: kept } of work?.rows ?? []) {
    const here = questions.filter(q => q.id === id), open = here.filter(q => q.state === 'open');
    if (!here.length) continue;
    const known = after === undefined ? kept : openSentences(after), now = sentencesNow(work!, id, known);
    const said = now ?? known ?? 0;
    const changing = here.filter(q => q.fix && q.fix.step !== 'matches' && !q.fix.over), matched = here.filter(q => q.fix?.step === 'matches').length;
    const answered = here.filter(q => q.state === 'answered' && !q.fix), off = answered.filter(q => !q.on);
    const left = Math.max(0, said - open.length - changing.length), rest = now === undefined ? 0 : Math.max(0, left - off.length - matched);
    const over = Math.min(off.length, left) + Math.min(answered.length - off.length, rest);
    if (said) for (const q of [...open, ...changing]) q.unsettled = true;
    notApplied += over;
    // Which one it is can be told only when it is all of them.
    for (const q of over >= answered.length ? answered : over === off.length ? off : []) q.unsettled = true;
  }
  return { card: doc.id, phase: doc.phase, questions, ...(notApplied ? { notApplied } : {}), ...placeJump(place) };
}

/** Whether the card or a promise it names moved on after the done mark, so the mark's count no longer tells the total:
 * a question answered, dropped, asked again or added since, or a step of a change recorded, by the chat's own order, or a
 * change of a promise recorded later. A promise edited by a program with nothing recorded about it can't be told. */
function newerThan(mark: SpecMark, branch: readonly HEntry[], doc: AlignDocument, work: DifferenceWork): boolean {
  const at = branch.findIndex(h => h.id === mark.jump?.rowId);
  const then = at < 0 ? undefined : alignCards(branch.slice(0, at + 1)).find(c => c.doc.id === doc.id)?.doc;
  const told = (d: AlignDocument) => JSON.stringify(d.questions.map(q => [q.id, stateOf(d, q), q.decision?.id, q.decision?.text, q.fix?.step, q.fix?.at]));
  const named = new Set(doc.questions.map(q => promiseId(q.spec))), marked = Date.parse(mark.at ?? '');
  return (at >= 0 && (!then || told(then) !== told(doc))) || work.rows.some(r => named.has(r.id) && (r.changedAt ?? 0) > marked);
}

/** How many differences a promise's words that can be read now say aren't settled: the draft's own, `known`, or once it has
 * landed the official ones, and of those never more than it landed with, since other work can add its own. Undefined: there
 * are none to read. */
function sentencesNow(work: DifferenceWork, id: string, known: number | undefined): number | undefined {
  if (work.readable && wordsIn(work.root, `drafts/${work.draft}/spec/`, id) !== undefined) return known ?? 0;
  const official = work.landed && work.official ? wordsIn(work.official, '', id) : undefined;
  return official === undefined ? undefined : Math.min(openSentences(official), known ?? Infinity);
}
/** A promise's words in a spec, '' when it has no such promise; undefined when that can't be read. */
function wordsIn(root: string, base: string, id: string): string | undefined {
  if (!validPromise(id)) return;
  try {
    const manifest = JSON.parse(specFile(root, base + ROOT_FILE) ?? 'null');
    return manifest ? passages(specFile(root, `${base}${claimsRootOf(manifest)}/${claimFileOf(id, dirKindsOf(manifest))}`) ?? '').get(id) ?? '' : undefined;
  } catch { return; }
}

/** The ids of the decisions on a promise's record, in the draft and, once that is gone, in the project's spec. */
function recorded(work: DifferenceWork, id: string): Set<string> {
  const out = new Set<string>();
  if (!validPromise(id)) return out;
  for (const [root, base] of [work.readable && [work.root, `drafts/${work.draft}/spec/`], work.official && [work.official, '']].filter(x => !!x)) {
    try {
      const manifest = JSON.parse(specFile(root!, base + ROOT_FILE) ?? 'null');
      if (!manifest) continue;
      const file = layoutOf(manifest) === 1 ? undefined : `${base}${claimsRootOf(manifest)}/${recordFileOf(id, dirKindsOf(manifest))}`;
      const record = object(recordsIn(file ? JSON.parse(specFile(root!, file) ?? '{}') : manifest)[id]);
      for (const d of Array.isArray(record.decisions) ? record.decisions : []) if (typeof object(d).id === 'string') out.add(object(d).id as string);
    } catch { /* A record that can't be read proves nothing. */ }
  }
  return out;
}

/** The card's own words, by its id. */
export function differenceWords(branch: readonly HEntry[], card: string): { title: string; summary: string; questions: SpecDifferenceWords[] } | undefined {
  const doc = alignCards(branch).find(c => c.doc.id === card)?.doc;
  return doc && {
    title: doc.title, summary: doc.summary,
    questions: doc.questions.map((q): SpecDifferenceWords => {
      const why = q.dropped?.why ?? (stateOf(doc, q) === 'dropped' ? doc.droppedWhy : undefined);
      const d = why === undefined ? q.decision : undefined;
      return {
        q: q.id, topic: q.topic, ask: q.ask, ...(q.context ? { context: q.context } : {}),
        options: (q.options ?? []).map(({ label, tradeoff }) => ({ label, tradeoff })),
        recommended: { choice: q.recommendation.choice, why: q.recommendation.why },
        ...(d ? { answer: { text: d.text, at: d.at, ...(d.id !== undefined && d.chosenOption ? { option: d.chosenOption } : {}) } } : {}),
        ...(why === undefined ? {} : { dropped: why }),
      };
    }),
  };
}

// ---------------------------------------------------------------- the done mark
/** The mark's own total: every difference not settled, answered but not applied included (shared/mark-line.ts). */
const NOT_SETTLED = /^checked; (\d+) differences? not settled$/;

/** The chat's done marks for the branch at a root. Two projects can have branches of one name, so a mark whose result names
 * the worktree is that worktree's alone. */
export function doneMarks(branch: readonly HEntry[]) {
  const marks = branch.flatMap((h, index) => {
    if (h.kind !== 'tool-result' || h.tool !== 'worktree' || h.isError) return [];
    const { mark: raw, trees } = object(h.details), mark = object(raw);
    if ((mark.action !== 'done' && mark.action !== 'undone') || typeof mark.branch !== 'string' || typeof mark.commit !== 'string') return [];
    const paths = (Array.isArray(trees) ? trees : []).map(object).flatMap(t => t.branch === mark.branch && typeof t.path === 'string' ? [canonical(t.path)] : []);
    const line = typeof mark.unchecked === 'string' ? mark.unchecked.trim() : '';
    const left = NOT_SETTLED.exec(line)?.[1];
    return [{ index, at: Date.parse(h.at ?? ''), name: mark.branch, path: paths.length === 1 ? paths[0] : undefined, wire: mark.action === 'done' ? {
      commit: mark.commit.slice(0, 7), ...(h.at ? { at: h.at } : {}), ...(line ? { line } : {}), ...(left ? { left: Number(left) } : {}), ...(h.id ? { jump: { rowId: h.id } } : {}),
    } : undefined }];
  });
  const at = (root: string, name: string | undefined) => {
    const here = canonical(root);
    return marks.filter(m => m.path ? (isWithin(here, m.path) || isWithin(m.path, here)) && (name === undefined || m.name === name) : m.name === name);
  };
  return {
    /** The newest, when it wasn't taken back. */
    newest: (root: string, name: string | undefined): SpecMark | undefined => at(root, name).at(-1)?.wire,
    /** The newest from while an earlier draft of the root had its place, when it wasn't taken back in that time; `from` and
     * `before` in epoch ms. The branch checked out here since can have another name: the worktree the mark names tells too. */
    during: (root: string, name: string | undefined, from: number | undefined, before: number): SpecMark | undefined => {
      const here = canonical(root), own = new Set(at(root, name));
      return marks.filter(m => (own.has(m) || (m.path && isWithin(here, m.path))) && ofDraft(m.at, from) && m.at < before).at(-1)?.wire;
    },
    /** Where on the branch the first is whose line has a count, taken back since or not, of those of the draft made at `made`. */
    firstCounted: (root: string, name: string | undefined, made: number | undefined): number | undefined =>
      at(root, name).find(m => m.wire?.left !== undefined && ofDraft(Date.parse(m.wire.at ?? ''), made))?.index,
  };
}

// ---------------------------------------------------------------- the reply, with align off
const said = (h: HEntry): h is Extract<HEntry, { kind: 'assistant' }> =>
  h.kind === 'assistant' && !h.error && h.stop !== 'aborted' && h.stop !== 'error' && h.blocks.some(b => b.type === 'text' && !!b.text.trim());
/** An answer: words that end the turn, not what was said on the way to a tool. */
export const isAnswer = (h: HEntry): h is Extract<HEntry, { kind: 'assistant' }> => said(h) && !h.blocks.some(b => b.type === 'toolCall');

/** The chat's reply that has the differences: its first answer after `mark`, the first done mark that counts some, since it
 * marks and shows them in one turn and what is fixed since is in later ones. With no such mark yet, its first after
 * `written`, the check report's last write, epoch ms. */
export function replyWith(branch: readonly HEntry[], mark: number | undefined, written: number | undefined): SpecJump | undefined {
  const reply = mark !== undefined ? branch.slice(mark + 1).find(isAnswer)
    : written !== undefined ? branch.find(h => isAnswer(h) && Date.parse(h.at ?? '') >= written) : undefined;
  return reply?.id ? { rowId: reply.id } : undefined;
}
