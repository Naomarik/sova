// The chat's alignment cards, each where it stands in the transcript, and the chat's done marks, read from its own active
// branch. Facts only, texts as written: the caller takes local paths and ids out.
import type { AlignDocument } from '../pi-config/extensions/mode/align.ts';
import { canonical, isWithin } from '../pi-config/extensions/worktrees/state.ts';
import type { HEntry } from '../shared/harness';
import type { SpecJump, SpecMark } from '../shared/session-spec';
import { alignDocsIn } from './align-state';
import { object } from './session-spec-reads';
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

/** The cards of differences, by their mark alone: their questions are never in Needs you. */
export const differenceCards = (branch: readonly HEntry[]): Set<string> => new Set(alignCards(branch).flatMap(({ doc }) => doc.differences ? [doc.id] : []));

// ---------------------------------------------------------------- the done mark
/** What the chat's own messages say of a mark. `covers`: the drafts it names, whose works' records say it too and are asked first. */
export interface SaidMark { wire?: SpecMark; covers?: string[] }
/** The chat's done marks for the branch at a root, as its messages have them. Two projects can have branches of one name, so a
 * mark that names its worktree is that worktree's alone; an older one names it only where one worktree has the branch. One given
 * while reviews were asked for names the drafts it `covers`, and is in the record of each one's work. */
export function doneMarks(branch: readonly HEntry[]) {
  const marks = branch.flatMap(h => {
    if (h.kind !== 'tool-result' || h.tool !== 'worktree' || h.isError) return [];
    const { mark: raw, trees } = object(h.details), mark = object(raw);
    if ((mark.action !== 'done' && mark.action !== 'undone') || typeof mark.branch !== 'string' || typeof mark.commit !== 'string') return [];
    const paths = (Array.isArray(trees) ? trees : []).map(object).flatMap(t => t.branch === mark.branch && typeof t.path === 'string' ? [canonical(t.path)] : []);
    const line = typeof mark.unchecked === 'string' ? mark.unchecked.trim() : '';
    return [{ at: Date.parse(h.at ?? ''), name: mark.branch, path: typeof mark.path === 'string' ? canonical(mark.path) : paths.length === 1 ? paths[0] : undefined, ...(Array.isArray(mark.covers) ? { covers: mark.covers.filter(c => typeof c === 'string') } : {}), wire: mark.action === 'done' ? {
      commit: mark.commit.slice(0, 7), ...(h.at ? { at: h.at } : {}), ...(line ? { note: line } : {}), ...(h.id ? { jump: { rowId: h.id } } : {}),
    } : undefined }];
  });
  const at = (root: string, name: string | undefined) => {
    const here = canonical(root);
    return marks.filter(m => m.path ? (isWithin(here, m.path) || isWithin(m.path, here)) && (name === undefined || m.name === name) : m.name === name);
  };
  return {
    /** The newest: with no `wire` once it was taken back. */
    newest: (root: string, name: string | undefined): SaidMark | undefined => at(root, name).at(-1),
    /** The newest from while an earlier draft of the root had its place; `from` and
     * `before` in epoch ms. The branch checked out here since can have another name: the worktree the mark names tells too. */
    during: (root: string, name: string | undefined, from: number | undefined, before: number): SaidMark | undefined => {
      const here = canonical(root), own = new Set(at(root, name));
      return marks.filter(m => (own.has(m) || (m.path && isWithin(here, m.path))) && ofDraft(m.at, from) && m.at < before).at(-1);
    },
  };
}
