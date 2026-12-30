// The card of differences, the chat's done marks and its reply with align off, read from the chat's own active branch
// (§app.subagents-pane/spec-tab-differences). Facts only, texts as written: the caller takes local paths and ids out.
import { DIFFERENCES_TITLE, liveQuestionsOf, questionState, type AlignDocument, type AlignQuestion } from '../pi-config/extensions/mode/align.ts';
import { claimsRootOf, dirKindsOf, layoutOf, recordFileOf, recordsIn, ROOT_FILE } from '../pi-config/extensions/spec/core/layout.mjs';
import { canonical, isWithin } from '../pi-config/extensions/worktrees/state.ts';
import type { HEntry } from '../shared/harness';
import type { SpecDifference, SpecDifferences, SpecDifferenceWords, SpecJump, SpecMark } from '../shared/session-spec';
import { alignDocsIn } from './align-state';
import { object, promiseId } from './session-spec-reads';
import { specFile, validPromise } from './spec-comparison';
import { openSentences } from './spec-draft-rows';

// ---------------------------------------------------------------- the chat's alignments
export interface AlignCard { doc: AlignDocument; rowId?: string; callId?: string }
/** Where a card or a review is in the transcript, by its row and by its call. */
export const placeJump = ({ rowId, callId }: Pick<AlignCard, 'rowId' | 'callId'>): { jump?: SpecJump } => rowId ? { jump: { rowId, ...(callId ? { callId } : {}) } } : {};
/** Every alignment at its newest revision, whose row is its place in the transcript; the last touched last. */
export function alignCards(branch: readonly HEntry[]): AlignCard[] {
  const cards = new Map<string, AlignCard>();
  for (const h of branch) {
    if (h.kind !== 'tool-result') continue;
    for (const doc of alignDocsIn([h])) {
      cards.delete(doc.id); // the newest revision's place, as the card itself moves
      cards.set(doc.id, { doc, ...(h.id ? { rowId: h.id } : {}), ...(h.callId ? { callId: h.callId } : {}) });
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
  /** The draft's own files may be read. */
  readable: boolean;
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
/** The draft a card of differences is about; undefined for an ordinary alignment. A card made before there was a mark
 * counts only when its title has the form (which by itself recognises nothing), every question left on it names a promise, and one draft alone was checked. */
function draftOfCard(doc: AlignDocument, works: readonly DifferenceWork[]): string | undefined {
  if (doc.differences) return doc.differences.draft;
  const left = liveQuestionsOf(doc), checked = works.filter(w => w.check === 'present');
  return DIFFERENCES_TITLE.test(doc.title) && left.length && left.every(q => promiseId(q.spec)) && checked.length === 1 ? checked[0]!.draft : undefined;
}
const opened = (card: AlignCard) => card.doc.phase !== 'done' && card.doc.phase !== 'dropped' && card.doc.questions.some(q => questionState(q) === 'open');

export function differencesOf(branch: readonly HEntry[], works: readonly DifferenceWork[]): DifferencesFound {
  const found: DifferencesFound = { byWork: new Map(), loose: [], unlisted: [], cards: new Set() };
  const byDraft = new Map<string, AlignCard[]>();
  const facts = (card: AlignCard, work?: DifferenceWork) => ({ ...factsOf(card, work), ...(work?.mark && newerThan(work.mark, branch, card.doc, work) ? { sinceMark: true as const } : {}) });
  for (const card of alignCards(branch)) {
    const draft = draftOfCard(card.doc, works);
    if (draft === undefined) continue;
    found.cards.add(card.doc.id);
    byDraft.set(draft, [...(byDraft.get(draft) ?? []), card]);
  }
  for (const [draft, cards] of byDraft) {
    const places = works.filter(w => w.draft === draft);
    const placed = new Map<string, AlignCard[]>();
    for (const card of cards) {
      const ids = new Set(card.doc.questions.map(q => promiseId(q.spec)));
      const named = places.length > 1 ? places.filter(w => w.rows.some(r => ids.has(r.id))) : places;
      if (places.length && named.length !== 1) found.loose.push(factsOf(card));
      else placed.set(named[0]?.key ?? '', [...(placed.get(named[0]?.key ?? '') ?? []), card]);
    }
    for (const [key, here] of placed) {
      // A second round makes a second card. The one still asked about speaks for the draft, else the newest that stands.
      const newest = [...here].reverse();
      const chosen = newest.find(opened) ?? newest.find(c => c.doc.phase !== 'dropped') ?? newest[0]!;
      const work = places.find(w => w.key === key);
      for (const other of here) if (other !== chosen && opened(other)) found.loose.push(facts(other, work));
      if (work) found.byWork.set(key, facts(chosen, work));
      else found.unlisted.push({ draft, card: factsOf(chosen) });
    }
  }
  return found;
}

/** A dropped card drops each question nobody answered. */
const stateOf = (doc: AlignDocument, q: AlignQuestion): SpecDifference['state'] => {
  const state = questionState(q);
  return state === 'decided' ? 'answered' : state === 'dropped' || doc.phase === 'dropped' ? 'dropped' : 'open';
};

export function factsOf({ doc, ...place }: AlignCard, work?: DifferenceWork): SpecDifferences {
  const questions = doc.questions.map((q): SpecDifference => {
    const id = promiseId(q.spec), state = stateOf(doc, q);
    const row = id && work?.rows.find(r => r.id === id);
    const at = state === 'answered' ? q.decision?.at : state === 'dropped' ? q.dropped?.at ?? doc.updatedAt : undefined;
    return {
      q: q.id, state, ...(id ? { id } : {}), ...(row ? { row: row.key } : {}), ...(at ? { at } : {}),
      ...(state === 'answered' && work && id && q.decision?.id && recorded(work, id).has(q.decision.id) ? { on: true as const } : {}),
    };
  });
  // A promise can have several differences, each with a sentence of its own. The open ones take theirs first; what is left
  // over is for answers not applied, and those are the ones not on the promise's record before any other.
  let notApplied = 0;
  for (const { id, after, open: kept = 0 } of work?.rows ?? []) {
    const said = after === undefined ? kept : openSentences(after), here = questions.filter(q => q.id === id), open = here.filter(q => q.state === 'open');
    const answered = here.filter(q => q.state === 'answered'), over = Math.min(answered.length, Math.max(0, said - open.length));
    if (said) for (const q of open) q.unsettled = true;
    notApplied += over;
    const off = answered.filter(q => !q.on);
    // Which one it is can be told only when it is all of them.
    for (const q of over >= answered.length ? answered : over === off.length ? off : []) q.unsettled = true;
  }
  return { card: doc.id, phase: doc.phase, questions, ...(notApplied ? { notApplied } : {}), ...placeJump(place) };
}

/** Whether the card or a promise it names moved on after the done mark, so the mark's count no longer tells the total:
 * a question answered, dropped, asked again or added since, by the chat's own order, or a change of a promise recorded
 * later. A promise edited by a program with nothing recorded about it can't be told. */
function newerThan(mark: SpecMark, branch: readonly HEntry[], doc: AlignDocument, work: DifferenceWork): boolean {
  const at = branch.findIndex(h => h.id === mark.jump?.rowId);
  const then = at < 0 ? undefined : alignCards(branch.slice(0, at + 1)).find(c => c.doc.id === doc.id)?.doc;
  const told = (d: AlignDocument) => JSON.stringify(d.questions.map(q => [q.id, stateOf(d, q), q.decision?.id, q.decision?.text]));
  const named = new Set(doc.questions.map(q => promiseId(q.spec))), marked = Date.parse(mark.at ?? '');
  return (at >= 0 && (!then || told(then) !== told(doc))) || work.rows.some(r => named.has(r.id) && (r.changedAt ?? 0) > marked);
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

/** The chat's newest done mark for the branch at a root, when it wasn't taken back. Two projects can have branches of one
 * name, so a mark whose result names the worktree is that worktree's alone. */
export function doneMarks(branch: readonly HEntry[]): (root: string, name: string | undefined) => SpecMark | undefined {
  const marks = branch.flatMap(h => {
    if (h.kind !== 'tool-result' || h.tool !== 'worktree' || h.isError) return [];
    const { mark: raw, trees } = object(h.details), mark = object(raw);
    if ((mark.action !== 'done' && mark.action !== 'undone') || typeof mark.branch !== 'string' || typeof mark.commit !== 'string') return [];
    const paths = (Array.isArray(trees) ? trees : []).map(object).flatMap(t => t.branch === mark.branch && typeof t.path === 'string' ? [canonical(t.path)] : []);
    const line = typeof mark.unchecked === 'string' ? mark.unchecked.trim() : '';
    const left = NOT_SETTLED.exec(line)?.[1];
    return [{ name: mark.branch, path: paths.length === 1 ? paths[0] : undefined, wire: mark.action === 'done' ? {
      commit: mark.commit.slice(0, 7), ...(h.at ? { at: h.at } : {}), ...(line ? { line } : {}), ...(left ? { left: Number(left) } : {}), ...(h.id ? { jump: { rowId: h.id } } : {}),
    } : undefined }];
  }).reverse();
  return (root, name) => {
    const here = canonical(root);
    return marks.find(m => m.path ? (isWithin(here, m.path) || isWithin(m.path, here)) && (name === undefined || m.name === name) : m.name === name)?.wire;
  };
}

// ---------------------------------------------------------------- the reply, with align off
const said = (h: HEntry): h is Extract<HEntry, { kind: 'assistant' }> =>
  h.kind === 'assistant' && !h.error && h.stop !== 'aborted' && h.stop !== 'error' && h.blocks.some(b => b.type === 'text' && !!b.text.trim());
/** An answer: words that end the turn, not what was said on the way to a tool. */
export const isAnswer = (h: HEntry): h is Extract<HEntry, { kind: 'assistant' }> => said(h) && !h.blocks.some(b => b.type === 'toolCall');

/** The chat's first answer after `at` (ISO), the check report's last write. */
export function replyAfter(branch: readonly HEntry[], at: string): SpecJump | undefined {
  const from = Date.parse(at);
  const reply = branch.find(h => isAnswer(h) && Date.parse(h.at ?? '') >= from);
  return reply?.id ? { rowId: reply.id } : undefined;
}
