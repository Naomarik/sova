// What in the Spec tab only the user can settle, from recorded facts: a current review that asks for a
// decision, an open question on the chat's own alignment cards that names a promise, a question a worker or the chat
// recorded, and what an agreed list leaves to the user. A difference put to the user never is.
import { openDocsOf, openQuestionsOf } from '../pi-config/extensions/mode/align.ts';
import type { HEntry } from '../shared/harness';
import type { SpecJump, SpecNeed } from '../shared/session-spec';
import type { LineBy, QuestionStanding } from '../shared/spec-ledger';
import { WORKER_MANIFEST_ENTRY_TYPE } from '../pi-config/extensions/subagents/worker-transcript.ts';
import { branchWorkers } from './insights';
import { parseTeamMessage, TEAM_QUESTION_TYPE } from './reports';
import { alignCards, placeJump } from './session-spec-differences';
import { object, promiseId } from './session-spec-reads';
import { cut } from './session-spec-work';

type Place = Required<Pick<SpecNeed, 'row' | 'group'>> & Pick<SpecNeed, 'title'>;
export interface OpenQuestion { id: string; card: string; question: string; rowId?: string; callId?: string }
/** What asks for a decision about one promise in one worktree. With no row: about the heading of an area. */
export interface DecisionReview extends Pick<SpecNeed, 'title' | 'row' | 'work'> {
  group: string;
  id: string;
  outcome: 'stale' | 'disagreement';
  worker?: string;
  name?: string;
  both?: true;
  dropped?: true;
  jump?: SpecJump;
}

/** Newest card first. Only where a question is goes out: its topic and wording are the chat's. `differences`: the
 * cards of differences, whose questions the user may leave (session-spec-differences.ts). */
export function openPromiseQuestions(branch: readonly HEntry[], differences: ReadonlySet<string> = new Set()): OpenQuestion[] {
  return alignCards(branch).reverse().filter(({ doc }) => !differences.has(doc.id)).flatMap(({ doc, rowId, callId }) => openDocsOf([doc]).flatMap(open => openQuestionsOf(open).flatMap(q => {
    const id = promiseId(q.spec);
    return id ? [{ id, card: doc.id, question: q.id, rowId, callId }] : [];
  })));
}

/** A question about a promise takes over that promise's review, which comes back when the question closes.
 * A question names no worktree: with reviews of its promise in several, it stands by itself, and it points at a
 * row (`places`: every row of a promise) only when there is one. */
export function needsOf(reviews: readonly DecisionReview[], questions: readonly OpenQuestion[], places: (id: string) => readonly Place[],
  key: (...parts: string[]) => string, titleOf: (id: string) => string | undefined): SpecNeed[] {
  const asked = (q: OpenQuestion) => ({ kind: 'question' as const, id: q.id, card: q.card, question: q.question, ...placeJump(q) });
  const taken = new Set<OpenQuestion>();
  const out = reviews.map((r): SpecNeed => {
    const at = { key: key('need', r.row ?? key(r.work ?? '', r.id)), title: r.title, ...(r.row ? { row: r.row } : {}), group: r.group, ...(r.worker ? { worker: r.worker } : {}) };
    const q = reviews.filter(other => other.id === r.id).length === 1 ? questions.find(q => q.id === r.id) : undefined;
    if (!q) return { ...at, kind: r.outcome, id: r.id, ...(r.both ? { both: true as const } : {}), ...(r.dropped ? { dropped: true as const } : {}), ...(r.name ? { name: r.name } : {}), ...(r.jump ? { jump: r.jump } : {}) };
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

type Key = (...parts: string[]) => string;

/** A linked worker of the chat, its own entries only. */
export interface WorkerRecord {
  /** Worker or Worker N. */
  worker: string;
  /** ag_NN, when the chat's record has it. */
  id?: string;
  /** Its session id. */
  session?: string;
  branch: readonly HEntry[];
}

/** Where a team's member asked this chat something, by its ag_NN, in the chat's own order. */
export function teamQuestions(own: readonly HEntry[]): { worker: string; rowId: string; at?: string }[] {
  return own.flatMap(h => {
    if (h.kind !== 'note' || h.inMessage || h.noteType !== TEAM_QUESTION_TYPE || !h.id) return [];
    const text = typeof h.content === 'string' ? h.content : Array.isArray(h.content) ? h.content.map(c => object(c)).map(c => typeof c.text === 'string' ? c.text : '').join('') : '';
    const asked = parseTeamMessage(TEAM_QUESTION_TYPE, text);
    return asked ? [{ worker: asked.team.workerId, rowId: h.id, ...(h.at ? { at: h.at } : {}) }] : [];
  });
}
/** What a work's record has asked and nobody answered: a worker that stopped, and a promise nobody can take. It goes only
 * once that very question is recorded as answered or withdrawn. */
export function questionNeeds(questions: readonly QuestionStanding[], at: { work: string; group: string; key: Key; row(id: string): string | undefined; titleOf(id: string): string | undefined; place(by: LineBy, from: string): SpecJump | undefined; /** Worker N, for one this chat links: what it is called is then said as everywhere else (nameWorkers). */ worker?(by: LineBy): string | undefined }): SpecNeed[] {
  return questions.map((q): SpecNeed => {
    const id = q.promise, row = id && at.row(id), title = id && at.titleOf(id), stopped = q.kind === 'stopped', jump = stopped ? at.place(q.by, q.at) : undefined, worker = stopped && at.worker?.(q.by);
    return { key: at.key('asked', at.work, q.id), kind: q.kind, ...(id ? { id } : {}), ...(!id && q.line ? { line: q.line } : {}), ...(title ? { title } : {}), ...(row ? { row } : {}), text: q.text, work: at.work, group: at.group,
      ...(worker ? { worker } : stopped ? { name: q.by.name ?? 'Worker' } : {}), ...(jump ? { jump } : {}) };
  });
}

/** The name the chat gave each linked worker, by its Worker N: a team member's role, else its own name. None where the
 * record has none, only an id, or nothing but what `clean` hides; nor one that reads as another actor's label. */
export function workerNames(own: readonly HEntry[], workers: readonly WorkerRecord[], clean: (text: string) => string): Map<string, string> {
  const roles = new Map(own.flatMap(h => {
    const data = h.kind === 'state' && h.key === WORKER_MANIFEST_ENTRY_TYPE ? object(h.data) : {}, { role } = object(data.team);
    return typeof data.workerId === 'string' && typeof role === 'string' && role.trim() ? [[data.workerId, role] as const] : [];
  }));
  const known = new Map(branchWorkers([...own]).map(w => [w.id, w.name]));
  return new Map(workers.flatMap(({ worker, id }) => {
    const name = id && cut(clean(roles.get(id) ?? known.get(id) ?? '').replace(/[\s\p{Cc}]+/gu, ' ').trim(), 80);
    return name && !/^(?:ag_\w+|chat|worker(?: \d+)?)$/i.test(name) && /[\p{L}\p{N}]/u.test(name.replaceAll('[private]', '')) ? [[worker, name] as const] : [];
  }));
}

/** The linked worker a name on a card of differences is, by the name it goes by here; none when several share it, or none has it. */
export function oneNamed(names: ReadonlyMap<string, string>): (name: string) => string | undefined {
  const read = (name: string) => name.replace(/\s+/g, ' ').trim().toLowerCase();
  return name => {
    const same = [...names.values()].filter(other => read(other) === read(name));
    return same.length === 1 ? same[0] : undefined;
  };
}

/** What each actor seen together (a promise's row and its history) is called: its name, but Worker N for two that share
 * one. For showing only: inside, an actor is its Worker N, which no two share. */
export function shownActors(names: ReadonlyMap<string, string>, seen: Iterable<string>): (actor: string) => string {
  const here = [...new Set(seen)].map(actor => names.get(actor));
  return actor => {
    const name = names.get(actor);
    return name && here.filter(other => other === name).length < 2 ? name : actor;
  };
}

/** Names the worker of an item that shows one: a stopped worker's, or a review's with no place in the chat (`listed`:
 * only in work with an agreed list). Two items that would then read the same of different workers keep their Worker N. */
export function nameWorkers(needs: readonly SpecNeed[], names: ReadonlyMap<string, string>, listed: (need: SpecNeed) => boolean): SpecNeed[] {
  const named = needs.map(n => {
    const name = !n.name && n.worker && (n.kind === 'stopped' || (!n.jump && listed(n))) ? names.get(n.worker) : undefined;
    return name ? { ...n, name } : n;
  });
  const reads = (n: SpecNeed) => JSON.stringify([n.kind, n.name, n.line ?? n.title ?? n.id]);
  return named.map((n, i) => n !== needs[i] && named.some(other => other.worker !== n.worker && reads(other) === reads(n)) ? needs[i]! : n);
}

/** What an agreed list leaves to the user, whole; nothing more is asked once the branch is marked done or landed. */
export interface WorkAsks {
  key: string;
  group: string;
  over: boolean;
  /** The list's Needs you entries that ask something (agreed.mjs `needsYou`). */
  needs: readonly string[];
}
export const workNeeds = (works: readonly WorkAsks[], key: Key): SpecNeed[] =>
  works.flatMap(({ key: work, group, over, needs }) => over || !needs.length ? [] : [{ key: key('waiting', work), kind: 'waiting' as const, text: needs.join('\n'), work, group }]);
