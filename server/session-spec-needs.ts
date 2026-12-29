// What in the Spec tab only the user can settle, from two recorded facts: a current review that asks
// for a decision, and an open question on the chat's own alignment cards that names a promise.
import { openDocsOf, openQuestionsOf, type AlignDocument } from '../pi-config/extensions/mode/align.ts';
import type { HEntry } from '../shared/harness';
import type { SpecNeed } from '../shared/session-spec';
import { alignDocsIn } from './align-state';
import { promiseId } from './session-spec-reads';

type Place = Required<Pick<SpecNeed, 'row' | 'group'>> & Pick<SpecNeed, 'title'>;
export interface OpenQuestion { id: string; card: string; question: string; rowId?: string }
export interface DecisionReview extends Place {
  id: string;
  outcome: 'stale' | 'disagreement';
  worker?: string;
  rowId?: string;
}

/** Newest card first. Only where a question is goes out: its topic and wording are the chat's. */
export function openPromiseQuestions(branch: readonly HEntry[]): OpenQuestion[] {
  const cards = new Map<string, { doc: AlignDocument; rowId?: string }>();
  for (const h of branch) {
    if (h.kind !== 'tool-result') continue;
    for (const doc of alignDocsIn([h])) {
      cards.delete(doc.id); // the newest revision's place, as the card itself moves
      cards.set(doc.id, { doc, ...(h.id ? { rowId: h.id } : {}) });
    }
  }
  return [...cards.values()].reverse().flatMap(({ doc, rowId }) => openDocsOf([doc]).flatMap(open => openQuestionsOf(open).flatMap(q => {
    const id = promiseId(q.spec);
    return id ? [{ id, card: doc.id, question: q.id, rowId }] : [];
  })));
}

const jump = (rowId?: string) => rowId ? { jump: { rowId } } : {};

/** A question about a promise takes over that promise's review, which comes back when the question closes.
 * A question names no worktree: with reviews of its promise in several, it stands by itself, and it points at a
 * row (`places`: every row of a promise) only when there is one. */
export function needsOf(reviews: readonly DecisionReview[], questions: readonly OpenQuestion[], places: (id: string) => readonly Place[],
  key: (...parts: string[]) => string, titleOf: (id: string) => string | undefined): SpecNeed[] {
  const asked = (q: OpenQuestion) => ({ kind: 'question' as const, id: q.id, card: q.card, question: q.question, ...jump(q.rowId) });
  const taken = new Set<OpenQuestion>();
  const out = reviews.map((r): SpecNeed => {
    const at = { key: key('need', r.row), title: r.title, row: r.row, group: r.group, ...(r.worker ? { worker: r.worker } : {}) };
    const q = reviews.filter(other => other.id === r.id).length === 1 ? questions.find(q => q.id === r.id) : undefined;
    if (!q) return { ...at, kind: r.outcome, id: r.id, ...jump(r.rowId) };
    taken.add(q);
    return { ...at, ...asked(q), review: r.outcome };
  });
  for (const q of questions) {
    if (taken.has(q)) continue;
    const rows = places(q.id);
    const place = rows.length === 1 ? rows[0]! : undefined;
    out.push({ key: key('ask', q.card, q.question), ...asked(q), title: rows.find(r => r.title)?.title ?? titleOf(q.id), ...(place ? { row: place.row, group: place.group } : {}) });
  }
  return out;
}
