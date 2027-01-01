// The records of a chat's pieces of work, as the Spec tab reads them: which are this chat's, what each kept of its draft,
// and what each says of the draft now. What the record says in the tab's words is session-spec-record.ts's. Reads only.
import { canonical } from '../pi-config/extensions/worktrees/state.ts';
import type { SpecActivity, SpecSignOff } from '../shared/session-spec';
import type { KeptDraft, LedgerUnread, LineBy, OfficialStanding, Standing, WorkRef } from '../shared/spec-ledger';
import type { AlignCard } from './session-spec-differences';
import { listChats, type WorkFacts, type WorkRecord } from './session-spec-work';
import { asItLanded } from './session-spec-record';
import { copyOf, type WorkCopy } from './spec-kept';
import { draftNeed } from './spec-review-needed';
import { keptDraft, officialStanding, standing, worksOf } from './spec-work';

/** Where the records are read, so that a test can hand in one. */
export const liveRecords = {
  works: worksOf,
  kept: keptDraft,
  standing,
  official: officialStanding,
  /** Whether the done mark needs a draft's promises reviewed, End review and Spec on. */
  needed: async (_chat: string, root: string, draft: string): Promise<boolean> => (await draftNeed(root, draft)) !== false,
};
export type Records = typeof liveRecords;

export const isUnread = (x: KeptDraft | Standing | LedgerUnread | null | undefined): x is LedgerUnread => !!x && 'read' in x;
const ms = (at: string | undefined) => { const t = Date.parse(at ?? ''); return Number.isFinite(t) ? t : undefined; };

/** What a record kept of its draft, over what the chat itself had kept of it before there was one. */
function copied(ref: WorkRef, kept: KeptDraft | null, had: WorkCopy | undefined): WorkCopy | undefined {
  const { list, rows, was } = kept ?? {}, at = ms(list?.at) ?? had?.at;
  if (at === undefined || !(list || had)) return had;
  const beside = { firstWording: !!was?.firstWording || !!had?.beside.firstWording, division: !!was?.division || !!had?.beside.division, reports: Math.max(was?.reports ?? 0, had?.beside.reports ?? 0),
    check: !!had?.beside.check, ...(had?.beside.checkAt === undefined ? {} : { checkAt: had.beside.checkAt }) };
  const made = ms(ref.made) ?? had?.made;
  return {
    root: ref.root, draft: ref.draft, work: ref.work, ...(made === undefined ? {} : { made }), at, list: list ? { hash: list.hash, text: list.text } : had!.list, beside,
    was: { ...had?.was, ...(was?.promises ? { promises: true } : {}), ...(beside.firstWording ? { firstWording: true } : {}), ...(beside.division ? { division: true } : {}),
      ...(beside.reports || had?.was.reports ? { reports: Math.max(beside.reports, had?.was.reports ?? 0) } : {}) },
    ...(rows ? { rowsAt: ms(rows.at), rows: rows.rows.map(({ id, title, change, words: said, wordsPin: words, pin }) => ({ id, title, change, said, ...(words ? { words } : {}), ...(pin ? { pin } : {}) })) }
      : had?.rows ? { rows: had.rows, rowsAt: had.rowsAt, moreRows: had.moreRows } : {}),
  };
}

/** The chat's copies of its drafts: those it kept itself, and what the records of its works hold. A work listed for its
 * folder alone can be another chat's, whose words are never shown: it is this one's as `ownDraft` says a draft is. */
export async function copiesWith(kept: readonly WorkCopy[], refs: readonly WorkRef[], o: { session: string; tracked(root: string): boolean }, records: Records): Promise<WorkCopy[]> {
  const copies = [...kept];
  for (const ref of refs) {
    const mine = copies.filter(k => k.draft === ref.draft && canonical(k.root) === ref.root), had = copyOf(mine, ms(ref.made));
    const got = ref.unread ? null : await records.kept(ref.work, ref.root), copy = copied(ref, isUnread(got) ? null : got, had);
    if (!copy) continue;
    if (had) { copies[copies.indexOf(had)] = copy; continue; }
    const named = listChats(copy.list.text).filter(c => !!c);
    if (ref.wrote === 'chat' || (ref.wrote === 'worker' && !named.length) || (!!o.session && named.includes(o.session)) || (o.tracked(ref.root) && !named.length)) copies.push(copy);
  }
  return copies.length > kept.length ? copies.sort((a, b) => (a.made ?? a.at) - (b.made ?? b.at)) : copies;
}

/** What Sova recorded of one draft, or of what is left of it. */
export async function recordOf(p: { root: string; draft: string; work: string | undefined }, needed: boolean, records: Records): Promise<WorkRecord | undefined> {
  if (!p.work) return;
  // Whatever can't be read costs its own part, never the page.
  const got = await records.standing({ root: p.root, draft: p.draft, work: p.work }, { needed }).catch((e: NodeJS.ErrnoException): LedgerUnread => ({ read: 'unreadable', why: `it couldn\u2019t be compared with the draft (${e.code ?? 'error'})` }));
  return got === null ? undefined : isUnread(got) ? { id: p.work, unread: got } : { id: p.work, st: asItLanded(got) };
}

// ---------------------------------------------------------------- the cards of differences
/** A piece of work, or a draft with no list, that a card can be of. */
export interface CardPlace { key: string; draft: string; work?: string; made?: number; /** Its promises. */ has(id: string): boolean }
/** Each card of differences by the work it was made for: by that work's identity, and one from before works had any by the
 * newest draft of its name that was made before it. `loose`: those of which nobody can tell. */
export function placeCards(cards: readonly AlignCard[], places: readonly CardPlace[], idsOf: (card: AlignCard) => readonly string[]): { at: Map<string, AlignCard[]>; loose: AlignCard[] } {
  const at = new Map<string, AlignCard[]>(), loose: AlignCard[] = [];
  for (const card of cards) {
    const mark = card.doc.differences as { draft: string; work?: string } | undefined;
    if (!mark) continue;
    let mine: readonly CardPlace[];
    if (mark.work !== undefined) mine = places.filter(p => p.work === mark.work);
    else {
      const then = places.filter(p => p.draft === mark.draft && (p.made === undefined || card.made === undefined || p.made <= card.made));
      const newest = Math.max(...then.map(p => p.made ?? -Infinity));
      mine = then.filter(p => (p.made ?? -Infinity) === newest);
    }
    // One draft in two places, copied: the one that has the promises it asks about.
    if (mine.length > 1) { const ids = idsOf(card); mine = mine.filter(p => ids.some(id => p.has(id))); }
    if (mine.length === 1) at.set(mine[0]!.key, [...at.get(mine[0]!.key) ?? [], card]);
    else loose.push(card);
  }
  return { at, loose };
}

// ---------------------------------------------------------------- what is on record of one promise
export type Subjects = Pick<Standing, 'subjects' | 'findings'> & Partial<Pick<Standing, 'reasons'>>;
/** Its reviews and the reasons given for it, as its history has them. `actor`: what the tab calls who did it. */
export function recordEvents(st: Subjects, id: string, draft: string | undefined, actorOf: (by: LineBy) => string | undefined): SpecActivity[] {
  const reviews = st.subjects.find(s => s.subject === id)?.reviews ?? [];
  return [
    ...reviews.flatMap((r): SpecActivity[] => { const actor = actorOf(r.by); return actor === undefined ? [] : [{ kind: 'review', actor, draft, at: r.at, verdict: r.verdict, ...(r.counts ? {} : { counts: false as const }) }]; }),
    ...(st.reasons ?? []).flatMap((r): SpecActivity[] => { const actor = r.promise === id ? actorOf(r.by) : undefined; return actor === undefined ? [] : [{ kind: 'intent', actor, draft, at: r.at, reason: r.why }]; }),
  ].sort((a, b) => (a.at! < b.at! ? -1 : a.at! > b.at! ? 1 : 0));
}
/** Two histories in one, each in its own order: the times only say where the one goes into the other. */
export function joined(events: readonly SpecActivity[], more: readonly SpecActivity[]): SpecActivity[] {
  const out = [...events];
  for (const e of more) { const i = out.findIndex(o => !more.includes(o) && (o.at ?? '') > e.at!); out.splice(i < 0 ? out.length : i, 0, e); }
  return out;
}
/** A review from before there was a record, as the sign-offs have it. */
export const olderSignOff = (key: string, e: SpecActivity): SpecSignOff => ({
  key, ...(e.at ? { at: e.at } : {}), ...(e.actor === 'Chat' ? {} : { reviewer: e.actor }), as: e.actor === 'Chat' ? 'chat' : 'worker',
  verdict: e.older === 'stale' || e.older === 'disagreement' ? 'differs' : 'matches', older: e.older!, ...(e.reason ? { why: e.reason } : {}), found: [],
});

/** What a page was made from: with another one, two answers are of two moments. Nothing where there is no record and no card. */
export const revisionOf = (works: readonly Pick<WorkFacts, 'record' | 'earlier'>[], official: readonly OfficialStanding[], cards: readonly AlignCard[]): string | undefined => {
  const parts = [
    ...works.flatMap(w => [w.record, ...(w.earlier ?? []).map(e => e.record)]).flatMap(r => (r ? [`${r.id} ${r.st?.upto ?? r.unread?.why}`] : [])),
    ...official.map(o => `official ${o.upto}`), ...cards.filter(c => c.doc.differences).map(c => `${c.doc.id} ${c.doc.rev}`),
  ];
  return parts.length ? parts.sort().join('\n') : undefined;
};
