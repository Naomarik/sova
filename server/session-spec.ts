// A projection of local, active-branch evidence. Neither a project-wide scan nor a draft
// listing can establish that a session touched a promise.
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { basename, isAbsolute, resolve } from 'node:path';
import { canonical, isWithin } from '../pi-config/extensions/worktrees/state.ts';
import type { HEntry } from '../shared/harness';
import type { SessionSummary } from '../shared/protocol';
import type { SessionSpecView, SessionSpecDetail, SessionSpecGroup, SessionSpecRow, SpecActivity, SpecCheck, SpecDraft, SpecLookupWarning, SpecRead } from '../shared/session-spec';
import { branchWorkers } from './insights';
import { stateView } from './harness/state-view';
import { savedChatMode } from './mode-state';
import { MODE, SPEC_HISTORY, WORKER_SESSION, WORKTREES } from './harness/state-kinds';
import { resolveSessionPath } from './paths';
import { folderMatcher } from './project-folder';
import { listProjects } from './projects/spaces';
import { currentPromiseTitles } from './projects/spec';
import { actorKind, EDIT_TOOLS, liveSources, specCommandCalls, type SessionRecord } from './spec-activity';
import { entryFacts } from './worker-marks';
import { draftDir, specRootFor, SPEC_CODING_TOOL } from './spec-coding-tool';
import { comparePromise, type PromiseComparison } from './spec-comparison';
import { readSpecHistory, type SpecHistoryEvent } from './spec-history';
import { createLandingReader } from './spec-landing';
import { implementationStanding } from './spec-review';
import { branchFacts } from './session-spec-branch';
import { needsOf, openPromiseQuestions, type DecisionReview } from './session-spec-needs';
import { object, passageReader } from './session-spec-reads';
import { pendingDraftIds } from './spec-draft-capture';
import { targetOfCwd } from './targets';

type Project = { id: string; name: string; root: string };
export const liveSessionSpec = {
  ...liveSources,
  projects: (): Project[] => listProjects({ icons: false }),
  titles: currentPromiseTitles,
  compare: comparePromise,
  review: implementationStanding,
  landings: createLandingReader,
  mode: savedChatMode,
};
type Deps = typeof liveSessionSpec;
type Fact = { event: SpecHistoryEvent; allowed: boolean; actor: string; /** Its call's row in the opened chat. */ rowId?: string };
/** A worker's finish message in the opened chat. */
type Finish = { worker: string; rowId: string; at?: string };
interface Row {
  wire: SessionSpecRow;
  events: SpecActivity[];
  facts: Map<SpecActivity, Fact>;
}
interface Group {
  root: string;
  /** The chat's own place, still there or not; false for a root it had no business in. */
  worked: boolean;
  project?: Project;
  /** The branch the chat's worktree record names, for a folder that is gone. */
  recorded?: string;
  /** Actors who can't read this root any more. */
  refused: Set<string>;
  wire: SessionSpecGroup;
  rows: Map<string, Row>;
}
const UNAVAILABLE = 'A spec source is unavailable.';
const key = (...parts: string[]) => createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 24);
const iso = (ms: number) => Number.isFinite(ms) && Math.abs(ms) <= 8.64e15 ? new Date(ms).toISOString() : undefined;
const time = (h: HEntry) => iso(Date.parse(h.at ?? '')) ?? ('sentAt' in h ? iso(h.sentAt ?? NaN) : undefined);
const strength: SpecRead[] = ['missing', 'unreadable', 'no-spec', 'failed', 'match', 'partial', 'read'];
const draftName = (name: unknown) => {
  if (typeof name !== 'string') return;
  try { draftDir(name); return name; } catch { return; }
};

/** Today's files can put a review out of date, never bring one back. The newest review speaks alone:
 * an older one that still fits doesn't overrule it. */
async function checkOf(facts: Fact[], current: PromiseComparison | undefined, deps: Deps): Promise<{ check: SpecCheck; review?: Fact }> {
  const review = facts.filter(f => f.event.kind === 'review').at(-1);
  if (review?.event.kind !== 'review') return { check: 'never' };
  if (!current || current.status === 'unavailable' || !review.allowed) return { check: 'unknown' };
  if (review.event.revision !== current.revision) {
    // A revision also moves with the promise's record. Only the wording kept for that version can say the words did.
    const reviewed = facts.find(f => f.event.kind === 'change' && f.event.revision === review.event.revision)?.event;
    return { check: reviewed?.kind === 'change' && reviewed.after !== current.after ? 'words' : 'unknown' };
  }
  const check = await deps.review(review.event);
  return check === 'current' ? { check, review } : { check };
}

/** Keep history even when a checkout is gone. Today's files can invalidate a review, not
 * manufacture a past edit. Select a recorded version matching the checkout where possible. */
async function draftOf(group: Group, id: string, draft: string | undefined, facts: Fact[], events: SpecActivity[], deps: Deps, session: string, landing: ReturnType<Deps['landings']>): Promise<{ wire: SpecDraft; review?: Fact; reverted: boolean }> {
  const current = facts.some(f => f.allowed) ? await deps.compare(group.root, draft, id).catch(() => undefined) : undefined;
  const version = facts.filter(f => f.event.revision === current?.revision).at(-1) ?? facts.at(-1);
  const same = facts.filter(f => f.event.revision === version?.event.revision).reverse();
  const change = same.find(f => f.event.kind === 'change');
  const edit = change?.event.kind === 'change' ? change.event : undefined;
  // A record-only edit never claims a co-author's prose. Keep this session's own earlier
  // wording change only when both sides of that comparison still match byte-for-byte.
  const wording = edit?.change === 'details' && edit.before !== edit.after
    ? facts.map(f => f.event).find(e => e.kind === 'change' && ['added', 'rewritten', 'removed'].includes(e.change)
      && e.before === edit.before && e.after === edit.after)
    : undefined;
  const reason = same.find(f => f.event.kind === 'intent')?.event;
  const { check, review } = await checkOf(facts, current, deps);
  // The proof is this version's. A draft that moved on since has something unlanded again.
  const moved = !!current && version?.event.revision !== current.revision;
  const proof = group.project && change && session && !moved ? await landing(group.project.root, session, change.event).catch(() => 'unreadable' as const) : 'unknown';
  // Words equal to the baseline also read as reverted in a draft that never touched them, so a change must be on
  // record. Without its baseline a draft can't say; what was recorded for this version still can.
  const now = current && current.change !== 'unknown' ? current.change : edit?.change;
  const reverted = now === 'reverted' && facts.some(f => f.event.kind === 'change');
  const by = (kinds: SpecActivity['kind'][]) => [...new Set(events.filter(e => kinds.includes(e.kind)).map(e => e.actor))];
  const authors = by(['change', 'updating']);
  const workers = (authors.length ? authors : by(['review', 'intent'])).filter(actor => actor !== 'Chat');
  return {
    wire: {
      draft, change: wording?.kind === 'change' ? wording.change : edit?.change,
      status: current?.status ?? 'unavailable',
      landing: proof,
      check, outcome: review?.event.kind === 'review' ? review.event.outcome : undefined,
      ...(workers.length ? { workers } : {}),
      before: edit?.before, after: edit?.after,
      reason: reason?.kind === 'intent' ? reason.reason : undefined,
    },
    review,
    reverted,
  };
}

function recordFact(row: Row, fact: Fact) {
  const { event, actor } = fact;
  const activity: SpecActivity = { kind: event.kind, actor, draft: event.draft, at: iso(event.at) };
  if (event.kind === 'change') activity.change = event.change;
  else activity.reason = event.reason;
  if (event.kind === 'review') activity.outcome = event.outcome;
  row.events.push(activity);
  row.facts.set(activity, fact);
}

/** Merge one head per actor rather than sorting by clock: even a backwards clock cannot
 * reorder that actor's branch. Ties use traversal order; no missing timestamp is invented. */
function mergeActors(events: SpecActivity[]): SpecActivity[] {
  const streams = new Map<string, SpecActivity[]>();
  for (const event of events) {
    const stream = streams.get(event.actor);
    if (stream) stream.push(event);
    else streams.set(event.actor, [event]);
  }
  if (streams.size < 2) return events;
  for (const stream of streams.values()) stream.reverse();
  const merged: SpecActivity[] = [];
  while (streams.size) {
    let next: SpecActivity | undefined;
    for (const stream of streams.values()) {
      const head = stream.at(-1)!;
      if (!next || (head.at ?? '') < (next.at ?? '')) next = head;
    }
    const stream = streams.get(next!.actor)!;
    merged.push(stream.pop()!);
    if (!stream.length) streams.delete(next!.actor);
  }
  return merged;
}

function scanActor(record: SessionRecord, summary: SessionSummary, actor: string, groups: Map<string, Group>, gaps: Set<string>, warnings: SpecLookupWarning[], projectAt: (root: string) => Project | undefined, opened: boolean) {
  const cwd = record.header?.cwd ?? summary.cwd;
  const state = stateView(record.branch);
  const warn = (message: string) => gaps.add(`${actor}: ${message}`);
  if (record.torn) warn('Part of the saved history could not be read.');
  const trees = state.latest(WORKTREES)?.data.trees ?? [];
  const roots = new Map<unknown, { group: Group; allowed: boolean }>();
  function place(requested: unknown) {
    const known = roots.get(requested);
    if (known) return known;
    let root = typeof requested === 'string' && cwd ? resolve(cwd, requested) : cwd;
    let allowed = false;
    try {
      if (cwd && isAbsolute(cwd) && (requested === undefined || typeof requested === 'string')) {
        root = canonical(specRootFor({ cwd, state: () => state }, requested));
        allowed = true;
      }
    } catch { /* The original folder may be gone or no longer allowed. */ }
    // A worktree this actor worked in, since removed or dropped: its record still names the project, the
    // branch and the landing. Read none of its spec. A folder that never was there isn't a removed worktree.
    const at = root && canonical(root);
    const tree = at ? trees.filter(t => isWithin(at, canonical(t.path))).sort((a, b) => b.path.length - a.path.length)[0] : undefined;
    const home = tree ? canonical(tree.path) : at && cwd && !targetOfCwd(cwd) && isWithin(at, canonical(cwd)) ? canonical(cwd) : undefined;
    const worked = allowed || (!!home && (at === home || !existsSync(home)));
    if (worked) root = at;
    else warn(UNAVAILABLE);
    const groupKey = key(worked ? 'root' : `unavailable:${summary.path}`, root || '');
    let group = groups.get(groupKey);
    if (!group) {
      const project = worked ? projectAt(root) : undefined;
      const wire = {
        key: groupKey, projectKey: project ? key(project.id) : groupKey, project: project?.name || 'Outside a project',
        worktree: worked ? basename(root) : 'Source unavailable', rows: [],
      };
      group = { root, worked, project, refused: new Set(), wire, rows: new Map() };
      groups.set(groupKey, group);
    }
    if (tree) group.recorded = tree.branch;
    if (worked && !allowed) group.refused.add(actor);
    const value = { group, allowed };
    roots.set(requested, value);
    return value;
  }
  function rowFor(group: Group, id: string, title?: string) {
    let row = group.rows.get(id);
    if (!row) {
      row = { wire: { key: key(group.wire.key, id), id, drafts: [] }, events: [], facts: new Map() };
      group.rows.set(id, row);
    }
    if (title) row.wire.title = title;
    return row;
  }
  type Attempt = SpecLookupWarning['kind'] | 'missing' | 'unreadable';
  const counts = new Map<Attempt, number>();
  const count = (kind: Attempt) => counts.set(kind, (counts.get(kind) ?? 0) + 1);
  const refs = new Set<string>();
  const read = passageReader();
  const results = new Map<string, HEntry>();
  const calls = new Map<string, { name: string; args: Record<string, unknown>; entry: HEntry; block: number }>();
  // Only the first matching result after the call counts. A different tool sharing its
  // id cannot turn a missing result into a return (even for a mixed shell command).
  for (const h of record.branch) {
    for (const ref of entryFacts(h).refs) refs.add(ref);
    if (h.kind === 'tool-result' && h.callId && h.tool && calls.get(h.callId)?.name === h.tool && !results.has(h.callId)) results.set(h.callId, h);
    if (h.kind === 'assistant') for (const [block, b] of h.blocks.entries()) {
      if (b.type === 'toolCall' && !calls.has(b.id)) calls.set(b.id, { name: b.name, args: object(b.arguments), entry: h, block });
    }
  }
  const history = readSpecHistory(state);
  const recorded = new Set(history.map(e => e.callId));
  let latest = -1;
  for (let i = record.branch.length - 1; i >= 0; i--) {
    const h = record.branch[i]!;
    if (h.kind === 'assistant' || h.kind === 'user') { latest = i; break; }
  }
  function consume(callId: string, h: HEntry, order: number, result?: HEntry) {
    const { args, name } = calls.get(callId)!;
    if (name === 'bash') {
      for (const call of specCommandCalls(args.command, result, order)) {
        count(call.commandUnknown ?? (call.outcome === 'failure' ? 'lookup-failed' : 'unconfirmed'));
      }
    } else if (name === SPEC_CODING_TOOL) {
      const { group } = place(args.root);
      const passages = read(group.root, args, result);
      // An unsuccessful lookup yields one outcome, with or without a known id.
      // Never derive the attempt from a row: another lookup may win that row.
      const outcome = passages[0]?.kind;
      if (outcome === 'missing' || outcome === 'unreadable') count(outcome);
      if (outcome === 'failed') count('lookup-failed');
      for (const { id, title, kind, frame, wording } of passages) {
        if (!id) continue;
        const row = rowFor(group, id, title);
        if (!row.wire.read || strength.indexOf(kind) > strength.indexOf(row.wire.read)) row.wire.read = kind;
        row.events.push({ actor, at: time(h), draft: draftName(args.draft), kind, frame, wording });
      }
    } else if (EDIT_TOOLS.has(name) && typeof args.path === 'string' && !recorded.has(callId)) {
      if (!cwd) return;
      const file = resolve(cwd, args.path);
      const path = /^(.*)\/\.sova\/spec\/drafts\/([^/]+)\/spec\/claims\//.exec(file);
      const draft = draftName(path?.[2]);
      if (!path || !draft) return;
      const pending = !result && summary.busy && record.branch[latest] === h && h.kind === 'assistant' && !h.error && h.stop !== 'aborted';
      if (!pending) {
        if (result?.kind === 'tool-result' && result.isError) count('edit-failed');
        else warn('Draft change not confirmed.');
        return;
      }
      const { group, allowed } = place(path[1]);
      if (!allowed) return;
      for (const id of pendingDraftIds(group.root, draft, file, name, args)) {
        const row = rowFor(group, id);
        row.events.push({ actor, draft, kind: 'updating', at: time(h) });
      }
    }
  }
  for (const [order, h] of record.branch.entries()) {
    if (h.kind === 'tool-result' && h.callId && results.get(h.callId) === h) consume(h.callId, h, order, h);
    if (h.kind === 'assistant') for (const b of h.blocks) {
      if (b.type === 'toolCall' && calls.get(b.id)?.entry === h && !results.has(b.id)) consume(b.id, h, order);
    }
    if (h.kind === 'state' && h.key === SPEC_HISTORY.type) {
      const event = readSpecHistory(stateView([h]))[0];
      const call = event && calls.get(event.callId);
      if (!call) { warn('Part of the saved history could not be read.'); continue; }
      const { group, allowed } = place(event.root);
      const rowId = opened && call.entry.id ? `${call.entry.id}:${call.block}` : undefined;
      recordFact(rowFor(group, event.id, event.title), { event, allowed, actor, rowId });
    }
  }
  for (const [kind, count] of counts) {
    if (kind === 'missing' || kind === 'unreadable') warn(`${count} lookup result${count === 1 ? '' : 's'} ${kind}.`);
    else warnings.push({ actor, kind, count });
  }
  for (const worker of branchWorkers(record.branch)) {
    const ref = worker.sessionFile ?? worker.sessionId;
    if (ref) refs.add(ref); else warn('A worker record is unavailable.');
  }
  return refs;
}

export async function readSessionSpec(path: string, deps?: Deps): Promise<SessionSpecView>;
export async function readSessionSpec(path: string, deps: Deps | undefined, detail: string): Promise<SessionSpecDetail>;
export async function readSessionSpec(path: string, deps: Deps = liveSessionSpec, detail?: string): Promise<SessionSpecView | SessionSpecDetail> {
  const gaps = new Set<string>();
  const warnings: SpecLookupWarning[] = [];
  const groups = new Map<string, Group>();
  const summaries = await deps.listSessions().catch(() => []);
  let projects: Project[] = [];
  try { projects = deps.projects(); } catch { gaps.add('The project list could not be read.'); }
  const match = folderMatcher(projects);
  const projectAt = (root: string) => {
    const id = match(root);
    return projects.find(p => p.id === id);
  };
  const privateValues = new Set<string>();
  const queue = [path];
  let session = '';
  let isWorker = false;
  let own: SessionRecord = { header: null, branch: [], torn: false };
  const workerAt = (ref: string) => resolveSessionPath(ref.includes('/') ? ref : summaries.find(s => s.id === ref)?.path);
  for (const [index, file] of queue.entries()) {
    const record = await deps.readSession(file).catch(() => null);
    if (!record?.header) {
      if (!index) return { read: 'not-read', why: 'This session’s saved record could not be read.' };
      gaps.add(`Worker ${index}: saved record unavailable.`);
      continue;
    }
    const listed = summaries.find(s => s.path === file);
    const summary = listed ?? { path: file, cwd: record.header.cwd, id: record.header.id } as SessionSummary;
    if (summary.id) privateValues.add(summary.id);
    if (record.header.id) privateValues.add(record.header.id);
    if (record.header.cwd) privateValues.add(record.header.cwd);
    const marked = stateView(record.branch).has(WORKER_SESSION);
    if (index && !marked && !listed?.workerOf) {
      gaps.add(`Worker ${index}: ownership could not be confirmed.`);
      continue;
    }
    if (!index) session = record.header.id ?? summary.id ?? '';
    const actor = index ? `Worker ${index}` : marked || actorKind(summary) === 'worker' ? 'Worker' : 'Chat';
    // A forked worker can start with a byte-for-byte copy of its parent's conversation,
    // including its calls, state and sibling refs. Only its own suffix counts.
    let branch = record.branch;
    if (marked) {
      const marker = branch.findIndex(h => h.kind === 'state' && h.key === WORKER_SESSION.type);
      branch = branch.slice(marker + 1);
    } else if ((index || actorKind(summary) === 'worker') && record.header.parentSession) {
      const forked = Date.parse(record.header.at ?? '');
      const first = branch.findIndex(h => Date.parse(h.at ?? '') >= forked);
      if (first < 0) gaps.add(`${actor}: the fork boundary is unavailable.`);
      branch = first < 0 ? [] : branch.slice(first);
    }
    if (!index) {
      own = { ...record, branch };
      isWorker = actor === 'Worker';
    }
    const refs = scanActor({ ...record, branch }, summary, actor, groups, gaps, warnings, projectAt, !index);
    for (const ref of refs) {
      const worker = workerAt(ref);
      const owner = summaries.find(s => s.path === worker)?.workerOf;
      if (!worker || (owner && owner.path !== file)) gaps.add(`${actor}: a worker record is unavailable.`);
      else if (!queue.includes(worker)) queue.push(worker);
    }
  }
  const landing = deps.landings();
  // A removed worktree whose folder was named by hand no longer says whose it was. The queue's record still can.
  for (const group of groups.values()) {
    if (group.project || !group.worked || existsSync(group.root)) continue;
    const changes = [...group.rows.values()].flatMap(row => [...row.facts.values()]).filter(f => f.event.kind === 'change');
    for (const project of projects) for (const f of changes) {
      if (group.project || await landing(project.root, session, f.event).catch(() => 'unreadable') !== 'landed') continue;
      group.project = project;
      Object.assign(group.wire, { projectKey: key(project.id), project: project.name });
    }
  }
  // Redact known local identifiers even when repeated in wording or a review reason. Don't
  // strip authored relative source references or turn unstructured tool output into prose.
  for (const file of queue) privateValues.add(file);
  for (const { root, project } of groups.values()) {
    if (root) privateValues.add(root);
    if (project) privateValues.add(project.root);
  }
  const tokens = [...privateValues].filter(v => v.length > 1).sort((a, b) => b.length - a.length);
  const clean = (value: string) => tokens.reduce((text, token) => text.replaceAll(token, '[private]'), value);
  const titles = new Map<string, Map<string, string>>();
  const titlesOf = async (project: Project) => {
    const known = titles.get(project.id) ?? await deps.titles(project.root).catch(() => { gaps.add('Current promises could not be read.'); return new Map<string, string>(); });
    titles.set(project.id, known);
    return known;
  };
  const finishes = own.branch.flatMap((h): Finish[] => entryFacts(h).refs.flatMap(ref => {
    const index = queue.indexOf(workerAt(ref) ?? '');
    return index > 0 && h.id ? [{ worker: `Worker ${index}`, rowId: h.id, at: time(h) }] : [];
  }));
  /** Where a review can be found in the opened chat: its own call, else the first word its worker finished with after it. */
  const placeOf = (f: Fact) => f.rowId ?? finishes.find(n => n.worker === f.actor && (n.at ?? '') >= (iso(f.event.at) ?? '~'))?.rowId;
  const reviews: DecisionReview[] = [];
  const output: SessionSpecGroup[] = [];
  for (const group of groups.values()) {
    if (!group.rows.size) continue;
    const { project, wire } = group;
    wire.project = clean(wire.project);
    wire.worktree = clean(wire.worktree);
    if (group.worked) Object.assign(wire, branchFacts(group.root, group.recorded));
    if (wire.branch) wire.branch = clean(wire.branch);
    const official = detail === undefined && project ? await titlesOf(project) : undefined;
    for (const { wire: row, events: recorded, facts } of group.rows.values()) {
      if (detail !== undefined && row.key !== detail) continue;
      const events = mergeActors(recorded);
      const histories = new Map<string | undefined, Fact[]>();
      for (const event of events) {
        const fact = facts.get(event);
        if (!fact && event.kind !== 'updating') continue;
        const history = histories.get(event.draft) ?? [];
        if (fact) history.push(fact);
        histories.set(event.draft, history);
      }
      const reviewed = new Map<string | undefined, number>();
      for (const [i, event] of events.entries()) if (event.kind === 'review') reviewed.set(event.draft, i);
      const answers: Awaited<ReturnType<typeof draftOf>>[] = [];
      for (const [draft, history] of histories) {
        const touched = events.filter(e => e.draft === draft);
        const answer = await draftOf(group, row.id, draft, history, touched, deps, session, landing);
        if (touched.some(e => e.kind === 'updating')) answer.wire.updating = true;
        answers.push(answer);
      }
      // A review of the official promise gives way to a later one of the same promise in a draft that stands:
      // that is where it was answered. It stays in the history, whose order decides which came later.
      const answered = answers.some(({ wire, reverted }) => wire.draft !== undefined && !reverted
        && (reviewed.get(wire.draft) ?? -1) > (reviewed.get(undefined) ?? Infinity));
      const drafts: SpecDraft[] = [];
      let decision: Fact | undefined;
      for (const { wire: d, review } of answers) {
        if (d.draft === undefined && answered) continue;
        if (d.outcome === 'stale' || d.outcome === 'disagreement') decision = review;
        drafts.push(d);
        const { before, after, reason, ...status } = d;
        row.drafts.push(status);
      }
      if (detail !== undefined) {
        for (const event of events) {
          if (event.wording) event.wording = clean(event.wording);
          if (event.reason) event.reason = clean(event.reason);
        }
        for (const d of drafts) {
          if (d.before) d.before = clean(d.before);
          if (d.after) d.after = clean(d.after);
          if (d.reason) d.reason = clean(d.reason);
        }
        return { read: 'ok', events, drafts };
      }
      if (project && official?.has(row.id)) {
        row.title ||= official.get(row.id);
        row.projectId = project.id;
      }
      if (row.title) row.title = clean(row.title);
      wire.rows.push(row);
      if (decision?.event.kind === 'review') {
        reviews.push({
          id: row.id, title: row.title, row: row.key, group: wire.key, outcome: decision.event.outcome as DecisionReview['outcome'],
          rowId: placeOf(decision), ...(decision.actor === 'Chat' ? {} : { worker: decision.actor }),
        });
      }
    }
    // A cleaned-up worktree whose every change landed is missing nothing.
    if (wire.rows.some(row => row.drafts.some(d => d.landing !== 'landed'))) for (const actor of group.refused) gaps.add(`${actor}: ${UNAVAILABLE}`);
    output.push(wire);
  }
  if (detail !== undefined) return { read: 'not-read', why: 'This promise is not in the saved history.' };
  const questions = openPromiseQuestions(own.branch);
  const home = questions.length && own.header?.cwd ? projectAt(own.header.cwd) : undefined;
  const named = home ? await titlesOf(home) : undefined;
  const needs = needsOf(reviews, questions, id => {
    const rows = output.flatMap(group => group.rows.filter(row => row.id === id).map(row => ({ group: group.key, row: row.key, title: row.title, worked: row.drafts.length > 0 })));
    const worked = rows.filter(row => row.worked);
    return worked.length ? worked : rows;
  }, key, id => { const title = named?.get(id); return title && clean(title); });
  const state = stateView(own.branch);
  // A lost line may be the newest mode. A worker starts in modes of its own, not in the default.
  const mode = own.torn || (isWorker && !state.latest(MODE)) ? undefined : deps.mode(state);
  const spec = !mode ? 'unknown' : mode.minorModes.includes('spec') ? 'on' : 'off';
  return { read: 'ok', spec, needs, groups: output, gaps: [...gaps], warnings };
}
