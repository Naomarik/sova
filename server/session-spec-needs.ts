// What in the Spec tab only the user can settle, from recorded facts: a current review that asks for a
// decision, an open question on the chat's own alignment cards that names a promise, a worker that stopped,
// and what an agreed list or its division leaves to the user. A difference from what was agreed never is.
import { openDocsOf, openQuestionsOf } from '../pi-config/extensions/mode/align.ts';
import type { HEntry } from '../shared/harness';
import type { SpecNeed } from '../shared/session-spec';
import { parseWakeNudge } from '../shared/wake';
import { WORKER_MANIFEST_ENTRY_TYPE } from '../pi-config/extensions/subagents/worker-transcript.ts';
import { branchWorkers } from './insights';
import { handoverSuccessor, parseTeamMessage, TEAM_EVENT_TYPE, TEAM_QUESTION_TYPE, decodeTeamEventData } from './reports';
import { alignCards, placeJump, isAnswer } from './session-spec-differences';
import { object, promiseId } from './session-spec-reads';
import { cut } from './session-spec-work';
import { ofDraft } from './spec-kept';

type Place = Required<Pick<SpecNeed, 'row' | 'group'>> & Pick<SpecNeed, 'title'>;
export interface OpenQuestion { id: string; card: string; question: string; rowId?: string; callId?: string }
export interface DecisionReview extends Place {
  id: string;
  outcome: 'stale' | 'disagreement';
  worker?: string;
  rowId?: string;
  /** Its call, when that is in the opened chat. */
  callId?: string;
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
    const at = { key: key('need', r.row), title: r.title, row: r.row, group: r.group, ...(r.worker ? { worker: r.worker } : {}) };
    const q = reviews.filter(other => other.id === r.id).length === 1 ? questions.find(q => q.id === r.id) : undefined;
    if (!q) return { ...at, kind: r.outcome, id: r.id, ...placeJump(r) };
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
  branch: readonly HEntry[];
}
/** One draft with an agreed list. */
export interface StopWork { key: string; group: string; landed: boolean; /** When the draft was made, epoch ms, where that is known. */ made?: number; /** The ids of its promises. */ promises: readonly string[]; /** A1, A2 … */ lines: readonly string[] }

/** What an answer or a question opens by saying it stopped on: an agreed line or a promise. */
export function stoppedOn(text: string): string | undefined {
  const m = /^\s*[*_`]*Stopped:[*_`\s]*(A\d+|§[a-z][a-z-]*(?:\.[a-z][a-z-]*)?\/[a-z][a-z-]*)(?![\w-])/.exec(text);
  return m?.[1]?.replace(/-+$/, '');
}
const textOf = (blocks: Extract<HEntry, { kind: 'assistant' | 'user' }>['blocks']) => blocks.map(b => b.type === 'text' ? b.text : '').join('');
/** Sova's own words to a worker, or a teammate's: nothing the chat sent. */
const notTheChats = (text: string) => parseWakeNudge(text) !== null || /^\[(?:Team|Monitor|Instruction from coordinator) /.test(text);
const sentTo = (branch: readonly HEntry[]) => branch.flatMap(h => h.kind === 'user' && !notTheChats(textOf(h.blocks)) ? [h] : []);

/** What the chat sent its workers, by where it stands on the branch: its steers, and the user's own through the chat. */
function steers(own: readonly HEntry[]): { id: string; index: number }[] {
  const calls = new Map<string, string>();
  return own.flatMap((h, index) => {
    if (h.kind === 'assistant') for (const b of h.blocks) {
      if (b.type !== 'toolCall') continue;
      const args = object(b.arguments);
      if ((b.name === 'agent_steer' || (b.name === 'agent_ops' && args.op === 'steer')) && typeof args.id === 'string') calls.set(b.id, args.id.trim());
    }
    if (h.kind === 'tool-result' && !h.isError && calls.has(h.callId ?? '')) return [{ id: calls.get(h.callId!)!, index }];
    const data = h.kind === 'state' && h.key === 'subagents-team-assignment-v1' ? object(h.data) : {};
    return typeof data.workerId === 'string' && (data.op === 'steer' || data.op === 'brief') ? [{ id: data.workerId, index }] : [];
  });
}

/**
 * Workers that wait for an answer: the newest answer of one, or a team's question to the chat, opens by saying what it
 * stopped on, and the chat sent that worker nothing after it. A team's question stands for the member it came from, so
 * a member's own answer about the same thing isn't a second item. `own`: the chat's active branch.
 */
export function stoppedNeeds(own: readonly HEntry[], workers: readonly WorkerRecord[], finishes: readonly { worker: string; rowId: string; at?: string }[],
  works: readonly StopWork[], key: Key, titleOf: (id: string) => string | undefined): SpecNeed[] {
  if (!works.length) return [];
  const sent = steers(own);
  const successors = new Map(own.flatMap(h => {
    const event = h.kind === 'state' && h.key === TEAM_EVENT_TYPE ? decodeTeamEventData(h.data) : null;
    const next = event && handoverSuccessor(event);
    return next ? [[event.workerId, next.workerId] as const] : [];
  }));
  /** The worker, and whoever took over its work. */
  const line = (id: string) => { const ids = new Set<string>(); for (let at: string | undefined = id; at && !ids.has(at); at = successors.get(at)) ids.add(at); return ids; };
  const item = (who: string, on: string, at: string | undefined, more: Partial<SpecNeed>): SpecNeed[] => {
    // A stop from before a draft was made is about an earlier one's list, though a line or a promise of this one has its name.
    const when = Date.parse(at ?? ''), then = works.filter(w => Number.isNaN(when) || ofDraft(when, w.made));
    const about = then.filter(w => (on.startsWith('§') ? w.promises : w.lines).includes(on));
    const open = about.filter(w => !w.landed);
    if (about.length ? !open.length : then.every(w => w.landed)) return [];
    const place = open.length === 1 ? { work: open[0]!.key, group: open[0]!.group } : {};
    const title = on.startsWith('§') ? titleOf(on) : undefined;
    return [{ key: key('stopped', who, on), kind: 'stopped', ...(on.startsWith('§') ? { id: on } : { line: on }), ...(title ? { title } : {}), ...place, ...more }];
  };

  const asked = new Map<string, { team: string; on: string; need: SpecNeed[] }>();
  for (const [index, h] of own.entries()) {
    if (h.kind !== 'note' || h.inMessage || h.noteType !== TEAM_QUESTION_TYPE) continue;
    const text = typeof h.content === 'string' ? h.content : Array.isArray(h.content) ? h.content.map(c => object(c)).map(c => typeof c.text === 'string' ? c.text : '').join('') : '';
    const question = parseTeamMessage(TEAM_QUESTION_TYPE, text);
    const on = question && stoppedOn(question.body);
    if (!on) continue;
    const { workerId, role, teamId } = question.team, who = line(workerId);
    // A steer the chat's record doesn't show (typed into the member's own page) is in the member's.
    const direct = workers.some(w => w.id && who.has(w.id) && sentTo(w.branch).some(u => (u.at ?? '') > (h.at ?? '~')));
    if (direct || sent.some(s => s.index > index && who.has(s.id))) { asked.delete(`${workerId} ${on}`); continue; }
    asked.set(`${workerId} ${on}`, { team: teamId, on, need: item(workerId, on, h.at, { name: role, ...(h.id ? { jump: { rowId: h.id } } : {}) }) });
  }
  const teams = new Map(branchWorkers([...own]).map(w => [w.id, w.teamId]));
  const alone = workers.flatMap(({ worker, id, branch }) => {
    const answer = branch.filter(isAnswer).at(-1);
    const on = answer && stoppedOn(textOf(answer.blocks));
    if (!on || sentTo(branch.slice(branch.indexOf(answer) + 1)).length) return [];
    if (id && teams.get(id) && [...asked.values()].some(a => a.team === teams.get(id) && a.on === on)) return [];
    const finish = finishes.find(f => f.worker === worker && (f.at ?? '') >= (answer.at ?? '~'));
    return item(worker, on, answer.at, { worker, ...(finish ? { jump: { rowId: finish.rowId } } : {}) });
  });
  return [...[...asked.values()].flatMap(a => a.need), ...alone];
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

/** What a draft's own files leave to the user, whole; nothing more is asked once the branch is marked done or landed. */
export interface WorkAsks {
  key: string;
  group: string;
  landed: boolean;
  marked: boolean;
  /** The agreed list's Needs you entries that ask something (agreed.mjs `needsYou`). */
  needs: readonly string[];
  /** The promises whose line in the division says nobody. */
  nobody: readonly { id: string; title?: string; row?: string; line: string }[];
}
export function workNeeds(works: readonly WorkAsks[], key: Key): SpecNeed[] {
  return works.filter(w => !w.landed && !w.marked).flatMap(({ key: work, group, needs, nobody }): SpecNeed[] => [
    ...(needs.length ? [{ key: key('waiting', work), kind: 'waiting' as const, text: needs.join('\n'), work, group }] : []),
    ...nobody.map(({ id, title, row, line }) => ({ key: key('nobody', work, id), kind: 'nobody' as const, id, ...(title ? { title } : {}), ...(row ? { row } : {}), text: line, work, group })),
  ]);
}
