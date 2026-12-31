// A projection of local, active-branch evidence. Neither a project-wide scan nor a draft
// listing can establish that a session touched a promise.
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { basename, isAbsolute, resolve } from 'node:path';
import { endReviewOn } from '../pi-config/extensions/mode/end-review.ts';
import { canonical, isWithin } from '../pi-config/extensions/worktrees/state.ts';
import type { HEntry } from '../shared/harness';
import type { SessionSummary } from '../shared/protocol';
import type { SessionSpecView, SessionSpecDetail, SessionSpecGroup, SessionSpecRow, SpecActivity, SpecCheck, SpecDraft, SpecEarlier, SpecLookupWarning, SpecMark, SpecOutcome, SpecPart, SpecPartName, SpecRead } from '../shared/session-spec';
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
import { comparePromise, wordsOnly, wordsPin, type PromiseComparison, type SpecMemo } from './spec-comparison';
import { readSpecHistory, type SpecHistoryEvent, type SpecReview } from './spec-history';
import { createLandingReader } from './spec-landing';
import { checkFacts, checkOwed, cleanAll, cleanWork, readDrafted, readKeptList, readWorkPart, rowFacts, worksAt } from './session-spec-blocks';
import { branchFacts } from './session-spec-branch';
import { ReviewedCode } from './session-spec-code';
import { alignCards, differencesOf, differenceWords, doneMarks, replyWith, type DifferenceWork } from './session-spec-differences';
import { needsOf, nameWorkers, oneNamed, openPromiseQuestions, shownActors, stoppedNeeds, workerNames, workNeeds, type DecisionReview, type StopWork, type WorkAsks } from './session-spec-needs';
import { object, passageReader } from './session-spec-reads';
import { cut, draftPath, draftThere, iso, scrub, unlistedWork, type Drafted, type DraftedRow, type WorkFacts } from './session-spec-work';
import { pendingDraftIds } from './spec-draft-capture';
import { openSentences } from './spec-draft-rows';
import { draftMade, keptWorks, ofDraft, trackedRoot, type KeptWork } from './spec-kept';
import { targetOfCwd } from './targets';

type Project = { id: string; name: string; root: string };
export const liveSessionSpec = {
  ...liveSources,
  projects: (): Project[] => listProjects({ icons: false }),
  titles: currentPromiseTitles,
  compare: comparePromise,
  /** `code`: what this reading has looked at so far. */
  review: (review: Pick<SpecReview, 'root' | 'files' | 'digest'>, code: ReviewedCode) => code.standing(review),
  landings: createLandingReader,
  mode: savedChatMode,
  endReview: () => endReviewOn(),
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
  /** Its files are this chat's, or one of its workers', to read. */
  readable: boolean;
  /** Actors who can't read this root any more. */
  refused: Set<string>;
  wire: SessionSpecGroup;
  rows: Map<string, Row>;
  works: WorkFacts[];
  /** Drafts here that were carried into a worktree the chat tracks: work of that one, and none of this. */
  carried?: ReadonlySet<string>;
}
/** One text of one piece of work, by the keys this reader gave out. */
export interface PartAsk { part: SpecPartName; work: string; report?: string }
const UNAVAILABLE = 'A spec source is unavailable.';
const key = (...parts: string[]) => createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 24);
const time = (h: HEntry) => iso(Date.parse(h.at ?? '')) ?? ('sentAt' in h ? iso(h.sentAt ?? NaN) : undefined);
const strength: SpecRead[] = ['missing', 'unreadable', 'no-spec', 'failed', 'match', 'partial', 'read'];
const draftName = (name: unknown) => {
  if (typeof name !== 'string') return;
  try { draftDir(name); return name; } catch { return; }
};

/** Today's files can put a review out of date, never bring one back. The newest review speaks alone:
 * an older one that still fits doesn't overrule it. */
async function checkOf(facts: Fact[], current: PromiseComparison | undefined, { group, id, draft, deps, code, memo }: Pick<DraftAsk, 'group' | 'id' | 'draft' | 'deps' | 'code' | 'memo'>, listed = false): Promise<{ check: SpecCheck; review?: Fact }> {
  const review = facts.filter(f => f.event.kind === 'review').at(-1);
  if (review?.event.kind !== 'review') return { check: 'never' };
  if (!current || current.status === 'unavailable' || !review.allowed) return { check: 'unknown' };
  if (review.event.draft === undefined && draft !== undefined) {
    // It named no draft, so it compared the official promise. It is the draft's review all the same, until the official
    // promise or, by what is recorded, the draft's own moves on. A rewrite by a shell alone can't be seen.
    const { at, revision, words } = review.event, changes = changesOf(facts), since = changes.filter(e => e.at > at);
    const read = await deps.compare(group.root, undefined, id, memo).catch(() => undefined);
    const moved = since.length > 0 && since.at(-1)!.after !== (changes.filter(e => e.at <= at).at(-1)?.after ?? since[0]!.before);
    if (moved || (read && words !== undefined && words !== wordsOnly(id, read.after))) return { check: 'words' };
    if (since.length || revision !== read?.revision) return { check: 'unknown' };
  } else if (review.event.revision !== current.revision) {
    // A revision also moves with the promise's record. Only the wording kept for that version can say the words did.
    const reviewed = facts.find(f => f.event.kind === 'change' && f.event.revision === review.event.revision)?.event;
    // Where nobody's change is recorded, the review says itself which words it was of; older ones don't.
    const moved = reviewed?.kind === 'change' ? reviewed.after !== current.after : listed && review.event.words !== undefined && review.event.words !== wordsOnly(review.event.id, current.after);
    return { check: moved ? 'words' : 'unknown' };
  }
  const check = await deps.review(review.event, code);
  return check === 'current' ? { check, review } : { check };
}

type Change = Extract<SpecHistoryEvent, { kind: 'change' }>;
/** What a landing can still prove of a change once its draft is gone: its words and baseline, when it changed words. */
const wordsOf = (e: SpecHistoryEvent) => e.kind === 'change' && e.before !== e.after ? wordsPin(e.id, e.before, e.after) : undefined;
const changesOf = (facts: Fact[]) => facts.flatMap(f => f.event.kind === 'change' ? [f.event] : []);
/** The last recorded change, with words this chat or a worker is on record for. An edit of the promise's record alone
 * saves the words it found, whoever wrote them: they need a change of their own. */
function ownWords(facts: Fact[]): Change | undefined {
  const changes = changesOf(facts), last = changes.at(-1);
  if (!last || last.change === 'reverted') return;
  return last.change !== 'details' || last.before === last.after ? last
    : changes.reverse().find(e => e.change !== 'details' && e.before === last.before && e.after === last.after);
}

type DraftAnswer = { wire: SpecDraft; review?: Fact; reverted: boolean; /** Its words today. */ now?: string; title?: string };
interface DraftAsk {
  group: Group;
  id: string;
  draft?: string;
  facts: Fact[];
  events: SpecActivity[];
  deps: Deps;
  session: string;
  landing: ReturnType<Deps['landings']>;
  memo: SpecMemo;
  code: ReviewedCode;
}
const workersOf = (events: SpecActivity[]) => {
  const by = (kinds: SpecActivity['kind'][]) => [...new Set(events.filter(e => kinds.includes(e.kind)).map(e => e.actor))];
  const authors = by(['change', 'updating']);
  const workers = (authors.length ? authors : by(['review', 'intent'])).filter(actor => actor !== 'Chat');
  return workers.length ? { workers } : {};
};

/** One promise of work with an agreed list. The draft says what changed and what the words are, whoever wrote them. Once
 * it is gone, or this promise's file can't be read, the chat's copy says what changed, and a recorded version speaks for
 * the words only when it is the version kept last. */
async function listedDraftOf(ask: DraftAsk, drafted: Drafted): Promise<DraftAnswer> {
  const { group, id, draft, facts, events, deps, session, landing } = ask;
  const own = drafted.kept ? undefined : drafted.rows.get(id), changes = changesOf(facts);
  const found = drafted.kept ? undefined : await deps.compare(group.root, draft, id, ask.memo).catch(() => undefined);
  // In no file of a draft that can be read: written new, and taken out since.
  const gone = !drafted.kept && !found && !own && (!drafted.partial || drafted.undone.has(id));
  const unread = !drafted.kept && !gone && (!found || (!own && found.change === 'unknown'));
  const current = unread ? undefined : found, copied = drafted.kept || unread;
  const row = drafted.kept ? drafted.rows.get(id) : unread ? drafted.lost?.get(id) : own;
  // Its prose can be read though its record, or what it began from, can't: those are the words now.
  const now = unread ? own : undefined;
  if (copied && !row) {
    const answer = await draftOf(ask), last = changes.at(-1), { wire } = answer;
    if (unread) {
      Object.assign(wire, { before: undefined, after: now?.after }, now && now.change !== 'unknown' ? { change: now.change } : {});
      return { ...answer, now: wire.after, title: now?.title };
    }
    // Not in a whole copy that is newer than its last change: the draft had put it back.
    return !last || drafted.partial || !(last.at <= (drafted.at ?? 0)) ? answer
      : { ...answer, reverted: true, now: undefined, wire: { ...wire, change: 'reverted', landing: 'unknown', before: undefined, after: undefined } };
  }
  // A change recorded after the copy was kept, to other words: the copy is no longer the last that is known. It proves no
  // landing and shows no words then, and neither does the newer version, which the chat never kept.
  const last = changes.at(-1), lastWords = last && wordsPin(id, last.before, last.after);
  const past = copied && !!last && last.at > (drafted.at ?? 0) && lastWords !== row!.words ? last : undefined;
  const same = past ? undefined : [...changes].reverse().find(e => copied ? wordsPin(id, e.before, e.after) === row!.words : e.revision === current?.revision);
  // Beside a file that can't be read a promise may be missing from the rows, though this one can be compared.
  const change = now && now.change !== 'unknown' ? now.change : past && past.change !== 'details' && past.change !== 'unknown' ? past.change : row ? row.change === 'unknown' ? same?.change ?? row.change : row.change
    : drafted.partial && current && current.change !== 'reverted' ? current.change : changes.length || drafted.undone.has(id) ? 'reverted' : undefined;
  const prove = (event: SpecHistoryEvent, words?: string) => landing(group.project!.root, session, event, words).catch(() => 'unreadable' as const);
  let proof: SpecDraft['landing'] = 'unknown';
  if (row && draft && group.project && session && !past && (!now?.after || now.after === same?.after)) {
    // This very version, or with the draft gone these words over this baseline. A change to details alone has no words
    // to tell it from a later one nobody recorded: once the draft is gone nothing proves it.
    const words = copied && row.change !== 'details' ? row.words : undefined;
    if (row.pin || words) proof = await prove({ kind: 'change', root: group.root, draft, id, title: row.title, change: row.change, revision: '', callId: '', at: 0, ...(copied ? {} : { pin: row.pin }) }, words);
    if (proof === 'unknown' && same && !(copied && row.change === 'details')) proof = await prove(same);
  }
  const { check, review } = await checkOf(facts, current, ask, true);
  // A reason was given for one version. It still is this one's reason while the words are the same.
  const intent = facts.map(f => f.event).filter(e => e.kind === 'intent').at(-1);
  const given = intent && changes.find(e => e.revision === intent.revision);
  const stands = !intent ? false : copied ? !given || wordsPin(id, given.before, given.after) === (past ? lastWords : row!.words)
    : intent.revision === current?.revision || (!!given && given.after === current?.after);
  const older = !!now?.after && now.after !== same?.after;
  const before = copied ? older ? undefined : same?.before : row ? row.before : change && current?.before;
  const after = copied ? now?.after ?? same?.after : row ? row.after : change && current?.after;
  return {
    wire: {
      draft, change, status: current?.status ?? (gone ? 'current' : 'unavailable'), landing: proof,
      check, outcome: review?.event.kind === 'review' ? review.event.outcome : undefined,
      ...workersOf(events), before, after, reason: stands ? intent!.reason : undefined,
    },
    review, reverted: change === 'reverted',
    now: copied || row ? after : current?.after,
    title: now?.title || row?.title || current?.title || drafted.undone.get(id),
  };
}

/** Keep history even when a checkout is gone. Today's files can invalidate a review, not
 * manufacture a past edit. Select a recorded version matching the checkout where possible. */
async function draftOf({ group, id, draft, facts, events, deps, session, landing, memo, code }: DraftAsk): Promise<DraftAnswer> {
  const compare = () => deps.compare(group.root, draft, id, memo).catch(() => undefined);
  const current = facts.some(f => f.allowed) ? await compare() : undefined;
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
  const { check, review } = await checkOf(facts, current, { group, id, draft, deps, code, memo });
  // The proof is this version's. A draft that moved on since has something unlanded again.
  const moved = !!current && version?.event.revision !== current.revision;
  const ask = (event: SpecHistoryEvent, words?: string) => landing(group.project!.root, session, event, words).catch(() => 'unreadable' as const);
  let proof = group.project && change && session && !moved ? await ask(change.event) : 'unknown';
  // A decision or an agreement put on the record by a shell command moves the version, and nobody's change can prove
  // it. The words are still the recorded ones, byte for byte on both sides; that much has to hold in every case.
  const own = draft ? ownWords(facts) : undefined;
  // A landed worktree is no longer one to work in, but while its folder stands its draft says what landed.
  const today = current ?? (own && group.readable ? await compare() : undefined);
  const stands = !!own && (today ? today.change !== 'reverted' && today.before === own.before && today.after === own.after : !draftThere(group.root, draft!));
  if (stands && proof === 'unknown' && group.project && session) {
    // The queue's receipt for the draft's version as it is now. Without a draft, for these words and this baseline; a
    // change of the record alone has none to tell it from another's.
    if (today) proof = today.pin ? await ask({ ...own, pin: today.pin }) : proof;
    else if (wordsOf(own)) proof = await ask(own, wordsOf(own));
  }
  // Words equal to the baseline also read as reverted in a draft that never touched them, so a change must be on
  // record. Without its baseline a draft can't say; what was recorded for this version still can.
  const now = current && current.change !== 'unknown' ? current.change : edit?.change;
  const reverted = now === 'reverted' && facts.some(f => f.event.kind === 'change');
  // A review or a reason filed on a later version takes nothing away from the change itself. Its words are shown
  // only while they are still the promise's.
  const said = edit ?? (stands ? own : undefined);
  const changed = said?.change ?? (today?.change === 'reverted' ? undefined : (own ?? changesOf(facts).at(-1))?.change);
  return {
    wire: {
      draft, change: wording?.kind === 'change' ? wording.change : changed,
      status: current?.status ?? 'unavailable',
      landing: proof,
      check, outcome: review?.event.kind === 'review' ? review.event.outcome : undefined,
      ...workersOf(events),
      before: said?.before, after: said?.after,
      reason: reason?.kind === 'intent' ? reason.reason : undefined,
    },
    review,
    reverted,
    now: current?.after,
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

function groupAt(groups: Map<string, Group>, root: string, projectAt: (root: string) => Project | undefined, elsewhere?: string): Group {
  const worked = elsewhere === undefined;
  const groupKey = key(worked ? 'root' : `unavailable:${elsewhere}`, root);
  let group = groups.get(groupKey);
  if (!group) {
    const project = worked ? projectAt(root) : undefined;
    const wire = {
      key: groupKey, projectKey: project ? key(project.id) : groupKey, project: project?.name || 'Outside a project',
      worktree: worked ? basename(root) : 'Source unavailable', rows: [],
    };
    group = { root, worked, project, readable: false, refused: new Set(), wire, rows: new Map(), works: [] };
    groups.set(groupKey, group);
  }
  return group;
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
    const group = groupAt(groups, root || '', projectAt, worked ? undefined : summary.path);
    if (allowed) group.readable = true;
    if (tree) group.recorded = tree.branch;
    if (worked && !allowed) group.refused.add(actor);
    const value = { group, allowed };
    roots.set(requested, value);
    return value;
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

/** Drafts with a change, review or reason on record, and when each was recorded. */
const touched = (group: Group) => {
  const out = new Map<string, number[]>();
  for (const row of group.rows.values()) for (const { event } of row.facts.values()) if (event.draft) out.set(event.draft, [...out.get(event.draft) ?? [], event.at]);
  return out;
};

/** The chat's work here with an agreed list, in the roots it worked in and in its own, where it may have written a list alone. */
function findWorks(groups: Map<string, Group>, own: SessionRecord, kept: readonly KeptWork[], session: string, projectAt: (root: string) => Project | undefined, memo?: SpecMemo) {
  const cwd = own.header?.cwd, state = stateView(own.branch), set = state.latest(WORKTREES)?.data;
  const local = !!cwd && isAbsolute(cwd) && !targetOfCwd(cwd);
  const mine = !local ? [] : [cwd, ...(set?.trees ?? []).filter(t => t.status !== 'dropped').map(t => t.path)].map(canonical);
  const roots = new Set([...[...groups.values()].filter(g => g.worked).map(g => g.root), ...mine, ...(local ? kept.map(k => canonical(k.root)) : [])]);
  const places = [...roots].map(root => {
    const there = groups.get(key('root', root)), tracked = trackedRoot(set, root);
    // A merged worktree is still the chat's own while its folder stands.
    const readable = existsSync(root) && (there?.readable || mine.includes(root) || tracked);
    if (there) there.readable = readable;
    return { root, there, tracked, readable, found: worksAt({ root, group: key('root', root), readable, tracked, touched: there ? touched(there) : new Map() }, kept, session, key) };
  });
  // One draft in two places, a tracked worktree's and another's: it was carried there, and is that worktree's work.
  const inTrees = places.flatMap(p => p.tracked ? p.found : []);
  for (const { root, there, tracked, readable, found } of places) {
    const carried = tracked ? [] : found.filter(w => w.made !== undefined && inTrees.some(t => t.draft === w.draft && t.made === w.made));
    const works = found.filter(w => !carried.includes(w));
    if (there) there.carried = new Set(carried.map(w => w.draft));
    if (!works.length) continue;
    const group = there ?? groupAt(groups, root, projectAt);
    Object.assign(group, { readable, works });
    group.recorded ??= set?.trees.find(t => isWithin(root, canonical(t.path)))?.branch;
    if (!memo) continue;
    // Every promise the draft changes is a row, though nobody's change of it is on record.
    readDrafted(works, memo);
    for (const work of works) {
      const { drafted } = work;
      if (!drafted) continue;
      for (const { id, title } of [...drafted.rows.values(), ...drafted.lost?.values() ?? []]) rowFor(group, id, title);
      for (const [id, { state, title }] of work.first ?? []) if ((state === 'removed' || state === 'reworded') && !drafted.rows.has(id)) {
        drafted.undone.set(id, title);
        rowFor(group, id, title);
      }
    }
  }
}

export async function readSessionSpec(path: string, deps?: Deps): Promise<SessionSpecView>;
export async function readSessionSpec(path: string, deps: Deps | undefined, detail: string): Promise<SessionSpecDetail>;
export async function readSessionSpec(path: string, deps: Deps | undefined, ask: PartAsk): Promise<SpecPart>;
export async function readSessionSpec(path: string, deps: Deps = liveSessionSpec, ask?: string | PartAsk): Promise<SessionSpecView | SessionSpecDetail | SpecPart> {
  const detail = typeof ask === 'string' ? ask : undefined;
  const part = typeof ask === 'object' ? ask : undefined;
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
  const workerRecords: { worker: string; branch: HEntry[]; id?: string }[] = [];
  /** ag_NN by its saved record. */
  let workerIds: Map<string, string> | undefined;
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
    // Nothing after its header: a worker still waiting for its brief has done nothing, so nothing of it is missing.
    const idle = !!index && !record.branch.length && !record.torn;
    if (index && !marked && !listed?.workerOf) {
      if (!idle) gaps.add(`Worker ${index}: ownership could not be confirmed.`);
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
      if (first < 0 && !idle) gaps.add(`${actor}: the fork boundary is unavailable.`);
      branch = first < 0 ? [] : branch.slice(first);
    }
    if (!index) {
      own = { ...record, branch };
      isWorker = actor === 'Worker';
    } else {
      workerIds ??= new Map(branchWorkers(own.branch).flatMap(w => { const at = workerAt(w.sessionFile ?? w.sessionId ?? ''); return at ? [[at, w.id] as const] : []; }));
      const id = workerIds.get(file);
      workerRecords.push({ worker: actor, branch, ...(id ? { id } : {}) });
    }
    const refs = scanActor({ ...record, branch }, summary, actor, groups, gaps, warnings, projectAt, !index);
    for (const ref of refs) {
      const worker = workerAt(ref);
      const owner = summaries.find(s => s.path === worker)?.workerOf;
      if (!worker || (owner && owner.path !== file)) gaps.add(`${actor}: a worker record is unavailable.`);
      else if (!queue.includes(worker)) queue.push(worker);
    }
  }
  const ownState = stateView(own.branch);
  // A lost line may be the newest mode. A worker starts in modes of its own, not in the default.
  const mode = own.torn || (isWorker && !ownState.latest(MODE)) ? undefined : deps.mode(ownState);
  const minor = (name: 'spec' | 'align') => !mode ? 'unknown' : mode.minorModes.includes(name) ? 'on' : 'off';
  const kept = keptWorks(ownState);
  // One reading of the specs: a file many promises share is read and parsed once.
  const memo: SpecMemo = new Map(), code = new ReviewedCode();
  findWorks(groups, own, kept, session, projectAt, part && part.part !== 'differences' ? undefined : memo);
  const landing = deps.landings();
  // A removed worktree whose folder was named by hand no longer says whose it was. The queue's record still can.
  for (const group of groups.values()) {
    if (group.project || !group.worked || existsSync(group.root)) continue;
    const asChanges = (draft: string, rows: Iterable<Pick<DraftedRow, 'id' | 'title' | 'change' | 'words'>>) => [...rows].flatMap(({ id, title, change, words }) =>
      words && change !== 'details' && change !== 'unknown' ? [{ event: { kind: 'change' as const, root: group.root, draft, id, title, change, revision: '', callId: '', at: 0 }, words }] : []);
    const recorded = [...group.rows.values()].flatMap(row => [...row.facts.values()]).filter(f => f.event.kind === 'change').map(f => ({ event: f.event, words: wordsOf(f.event) }));
    const landedIn = async (project: Project, changes: typeof recorded) => {
      for (const { event, words } of changes) if (await landing(project.root, session, event, words).catch(() => 'unreadable') === 'landed') return true;
      return false;
    };
    const last = [...recorded, ...group.works.flatMap(w => asChanges(w.draft, w.drafted?.rows.values() ?? []))];
    let project: Project | undefined;
    for (const p of projects) if (!project && await landedIn(p, last)) project = p;
    // The last draft of a name may have gone before it landed: then those before it say, if they all say the same.
    const before = project ? [] : group.works.flatMap(w => (w.earlier ?? []).flatMap(e => asChanges(w.draft, e.copy.rows ?? []))), named: Project[] = [];
    if (before.length) for (const p of projects) if (await landedIn(p, before)) named.push(p);
    if (named.length === 1) project = named[0];
    if (!project) continue;
    group.project = project;
    Object.assign(group.wire, { projectKey: key(project.id), project: project.name });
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
  // A list, a report or a card can name chats and folders this chat never read.
  const works = [...groups.values()].flatMap(group => group.works);
  const chats = [...new Set(works.flatMap(work => work.chats))].filter(id => id.length > 7 && /\d/.test(id)).sort((a, b) => b.length - a.length);
  // Where the folder's own name ends, so a folder beside it (app-old) is taken out whole and not left as a tail.
  const known = tokens.map(token => new RegExp(`${token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`, 'g'));
  const cleaner = (home: boolean) => (value: string) =>
    clean(chats.reduce((text, id) => text.replaceAll(id, '[private]'), scrub(known.reduce((text, token) => text.replace(token, '[private]'), value), home)));
  /** Every text people and agents wrote: a list, a division, a report, a check, a card, a mark. */
  const cleanText = cleaner(true);
  /** A promise's own words, and names. Work without an agreed list keeps what it always showed. */
  const cleanWords = works.length ? cleaner(false) : clean;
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
  const placeOf = (f: Fact) => f.rowId ? { rowId: f.rowId, callId: f.event.callId }
    : { rowId: finishes.find(n => n.worker === f.actor && (n.at ?? '') >= (iso(f.event.at) ?? '~'))?.rowId };
  /** The promises' words in each draft now, or as last recorded. */
  const words = new Map<string, Map<string, string | undefined>>();
  const marks = doneMarks(own.branch);
  const branchOf = (group: Group) => branchFacts(group.root, group.recorded).branch;
  const markOf = (group: Group) => group.worked ? marks.newest(group.root, branchOf(group)) : undefined;
  const madeOf = (group: Group, draft: string) => {
    const work = group.works.find(w => w.draft === draft);
    return work ? work.made : group.readable ? draftMade(draftPath(group.root, draft)) : undefined;
  };
  /** The first landing of each draft that has one on record, by its work's key. */
  const firsts = new Map<string, { target: string; commit: string; at?: string; approvedAt?: string }>();
  /** Whether its branch was marked done before a draft was made: an earlier draft's mark. A time nobody knows proves nothing. */
  const earlierMark = (mark: SpecMark | undefined, made: number | undefined) => { const at = Date.parse(mark?.at ?? ''); return !Number.isNaN(at) && !ofDraft(at, made); };
  /** The drafts of this name in this folder before the one made at `made`: the chat's copies, else one known only by the work in it. */
  const earlierOf = (group: Group, draft: string, made: number | undefined): DifferenceWork['earlier'] => {
    const before = kept.filter(k => k.draft === draft && canonical(k.root) === group.root && !ofDraft(k.made ?? k.at, made)).sort((a, b) => (a.made ?? 0) - (b.made ?? 0));
    if (before.length) return before.map(k => ({ at: k.made, check: k.beside.check, written: k.beside.checkAt }));
    return touched(group).get(draft)?.some(at => !ofDraft(at, made)) ? [{}] : undefined;
  };
  /** When the draft was made that has the name and the folder of one shown from the chat's copy: a later one, with no list
   * of its own, since it would have the block. */
  const nextOf = (group: Group, draft: string) => {
    const work = group.works.find(w => w.draft === draft), now = work?.wire.source === 'kept' && group.readable ? draftMade(draftPath(group.root, draft)) : undefined;
    return now !== undefined && now > (work!.made ?? -Infinity) ? now : undefined;
  };
  /** From when on what is recorded of a promise the copy has is that later draft's. Once its folder is gone too, a change
   * that began from the words of the version kept, and not from what that one began from, was in another draft. */
  const laterAt = (group: Group, work: WorkFacts, id: string, events: SpecHistoryEvent[]): number | undefined => {
    const row = work.wire.source === 'kept' ? work.drafted?.rows.get(id) : undefined;
    if (!row) return;
    const changes = events.flatMap(e => e.kind === 'change' && e.draft === work.draft ? [e] : []), last = changes.filter(e => wordsPin(id, e.before, e.after) === row.words).at(-1);
    return nextOf(group, work.draft) ?? (last && changes.find(e => e.at > last.at && e.before === last.after && e.before !== last.before)?.at);
  };
  /** That later draft's own check, and the promises this chat changed in it. */
  const laterOf = (group: Group, draft: string): DifferenceWork['later'] => {
    const made = nextOf(group, draft);
    if (made === undefined) return;
    const { written } = checkFacts({ root: group.root, readable: true, works: [] }, draft, []);
    return { written, ids: [...group.rows.values()].flatMap(row => [...row.facts.values()].some(({ event: e }) => e.draft === draft && e.kind === 'change' && e.at >= made) ? [row.wire.id] : []) };
  };
  /** Every draft known here, with a list or not, for a card of differences to be matched with. */
  const drafts = () => [...groups.values()].flatMap(group => [...new Set([...group.works.map(w => w.draft), ...touched(group).keys()])].filter(draft => !group.carried?.has(draft)).map(draft => {
    const at = key('work', group.wire.key, draft), { drafted, made: since, wire: shown } = group.works.find(w => w.draft === draft) ?? {}, made = madeOf(group, draft), mark = markOf(group);
    const { there, ...written } = checkFacts(group, draft, kept);
    const changedAt = (row: Row) => [...row.facts.values()].flatMap(f => f.event.draft === draft && f.event.kind === 'change' && ofDraft(f.event.at, since) ? [f.event.at] : []);
    return {
      key: at, root: group.root, draft, readable: group.readable && shown?.source !== 'kept', official: group.project?.root, check: there ? 'present' : 'none', ...written, mark: earlierMark(mark, made) ? undefined : mark,
      ...(made === undefined ? {} : { made }), earlier: earlierOf(group, draft, made), later: laterOf(group, draft), landed: firsts.has(at),
      rows: [...group.rows.values()].flatMap(row => {
        const times = changedAt(row), open = (drafted?.kept ? drafted.rows : drafted?.lost)?.get(row.wire.id)?.open;
        return times.length || drafted?.rows.has(row.wire.id) || drafted?.lost?.has(row.wire.id)
          ? [{ id: row.wire.id, key: row.wire.key, after: words.get(at)?.get(row.wire.id), ...(open ? { open } : {}), ...(times.length ? { changedAt: Math.max(...times) } : {}) }] : [];
      }),
    };
  }));
  if (part?.part === 'differences') {
    const card = differencesOf(own.branch, drafts()).byWork.get(part.work);
    const said = card && differenceWords(own.branch, card.card);
    return said ? { read: 'ok', part: part.part, ...cleanAll(said, cleanText) } : { read: 'not-read', why: 'the card is not in this chat' };
  }
  if (part) {
    const work = works.find(w => w.wire.key === part.work), from = { session, branch: own.branch, clean: cleanText };
    const before = part.part === 'agreed' ? works.flatMap(w => w.earlier ?? []).find(e => e.wire.key === part.work) : undefined;
    return before ? readKeptList(before.copy.list, from) : work ? readWorkPart(work, part.part, part.report, from)
      : { read: 'not-read', why: 'this work is not in the saved history' };
  }
  // A draft with no list is only looked up beside a card, which may be about it.
  const carded = alignCards(own.branch).length > 0;
  for (const group of groups.values()) for (const draft of new Set([...group.works.map(w => w.draft), ...(carded ? touched(group).keys() : [])])) {
    const first = group.project && await landing.first?.(group.project.root, session, group.root, draft, madeOf(group, draft)).catch(() => undefined);
    if (first) firsts.set(key('work', group.wire.key, draft), first);
  }
  /** What the questions of a draft's card of differences on a promise come to, by its work's key: the card its block shows,
   * and an older one that is still open. 'dropped': there are some, and every one was. */
  let onCards: Map<string, Map<string, 'live' | 'dropped'>> | undefined;
  const onCard = (work: string, id: string) => {
    if (!onCards) {
      onCards = new Map();
      const found = differencesOf(own.branch, drafts());
      for (const [at, card] of [...found.byWork, ...found.loose.flatMap(card => card.work ? [[card.work, card] as const] : [])]) {
        const asked = onCards.get(at) ?? new Map<string, 'live' | 'dropped'>();
        for (const q of card.questions) if (q.id && asked.get(q.id) !== 'live') asked.set(q.id, q.state === 'dropped' ? 'dropped' : 'live');
        onCards.set(at, asked);
      }
    }
    return onCards.get(work)?.get(id);
  };
  /** Whether what a review found asks for no decision: it is an optional difference, or can still become one. `text`: the
   * promise's words. `at`: for one in the history, when it was made, epoch ms. A chat with no agreed list has none of this. */
  const optionalFind = (group: Group, draft: string | undefined, id: string, outcome: SpecOutcome | undefined, text: string | undefined, at = Infinity): boolean => {
    if (!works.length || (outcome !== 'stale' && outcome !== 'disagreement')) return false;
    if (openSentences(text)) return true;
    if (outcome === 'stale' || draft === undefined) return false;
    const asked = onCard(key('work', group.wire.key, draft), id), work = group.works.find(w => w.draft === draft);
    if (asked || !work || !deps.endReview()) return asked === 'live';
    // The end check and its card are still to come: until this draft is marked done, or landed without a mark.
    const mark = markOf(group), ended = mark && !earlierMark(mark, work.made) ? mark : firsts.get(work.wire.key);
    return !ended || at < Date.parse(ended.at ?? '');
  };
  /** An earlier work's own done mark and landing: those from before the next draft of its name was made. Of the mark only
   * where it is: answers given since can have made its line untrue. */
  const earlierOn = async (group: Group, draft: string, { wire, from, before }: NonNullable<WorkFacts['earlier']>[number]): Promise<SpecEarlier> => {
    const mark = group.worked ? marks.during(group.root, branchOf(group), from, before) : undefined, { line: _, left: __, ...at } = mark ?? {} as SpecMark;
    const first = group.project && await landing.first?.(group.project.root, session, group.root, draft, from, before).catch(() => undefined);
    // Where the queue's history was read and had none here at all by then, a merge this chat recorded in its time. One the
    // queue made since is a later work's and takes nothing from it; one from before can be what the chat noticed only then.
    const none = !first && (!group.project || await landing.newest?.(group.project.root, session, group.root, before).catch(() => null) === undefined);
    const merge = none ? ownState.list(WORKTREES).flatMap(r => r.data.trees).filter(t => t.merge && isWithin(group.root, canonical(t.path)) && ofDraft(t.merge.at, from) && t.merge.at < before)[0]?.merge : undefined;
    const landed = first ?? (merge && { target: merge.target, commit: merge.sha.slice(0, 7), at: iso(merge.at) });
    return { ...wire, ...(mark ? { mark: at } : {}), ...(landed ? { landed: { ...landed, target: cleanText(landed.target) } } : {}) };
  };
  /** Only for work with an agreed list: any other keeps Worker N. */
  const names = works.length ? workerNames(own.branch, workerRecords, cleanText) : new Map<string, string>();
  const reviews: DecisionReview[] = [];
  const output: SessionSpecGroup[] = [];
  for (const group of groups.values()) {
    if (!group.rows.size && !group.works.length) continue;
    const { project, wire } = group;
    const say = group.works.length ? cleanWords : clean;
    wire.project = say(wire.project);
    wire.worktree = say(wire.worktree);
    if (group.worked) Object.assign(wire, branchFacts(group.root, group.recorded));
    if (wire.branch) wire.branch = say(wire.branch);
    const official = detail === undefined && project && group.rows.size ? await titlesOf(project) : undefined;
    const told = new Map(group.works.map(work => [work.draft, { work, facts: rowFacts(work, cleanText) }]));
    for (const { wire: row, events: recorded, facts } of group.rows.values()) {
      if (detail !== undefined && row.key !== detail) continue;
      const events = mergeActors(recorded);
      const histories = new Map<string | undefined, Fact[]>();
      // Recorded in an earlier draft of a listed one's name, or in a later one that has no list: in the history, but it
      // says nothing of this draft.
      const ends = new Map(group.works.map(w => [w.draft, laterAt(group, w, row.id, [...facts.values()].map(f => f.event))]));
      const others = new Set(events.filter(event => {
        const fact = facts.get(event), work = fact?.event.draft && group.works.find(w => w.draft === fact.event.draft);
        return fact && work && (!ofDraft(fact.event.at, work.made) || fact.event.at >= (ends.get(work.draft) ?? Infinity));
      }));
      const listed = new Map(group.works.flatMap(w => w.drafted ? [[w.draft as string | undefined, w.drafted] as const] : []));
      // A review that names no draft, made in a folder where one draft changes the promise since before that, is that draft's.
      const recordedIn = new Map([...facts].flatMap(([event, { event: e }]) => e.kind === 'change' && !others.has(event) && !listed.has(e.draft) && draftThere(group.root, e.draft) ? [[e.draft, e.change] as const] : []));
      const changing = !works.length ? [] : [...[...listed].flatMap(([draft, { kept, rows, lost }]) => draft && (!kept || !existsSync(group.root)) && (rows.has(row.id) || lost?.has(row.id)) ? [draft] : []), ...[...recordedIn].flatMap(([draft, change]) => change === 'reverted' ? [] : [draft])];
      if (changing.length === 1) for (const [event, { event: e }] of facts) if (e.kind === 'review' && e.draft === undefined && ofDraft(e.at, madeOf(group, changing[0]!))) event.draft = changing[0];
      for (const event of events) {
        const fact = facts.get(event);
        if ((!fact && event.kind !== 'updating') || others.has(event)) continue;
        const history = histories.get(event.draft) ?? [];
        if (fact) history.push(fact);
        histories.set(event.draft, history);
      }
      for (const [draft, { rows, undone, lost }] of listed) if ((rows.has(row.id) || undone.has(row.id) || lost?.has(row.id)) && !histories.has(draft)) histories.set(draft, []);
      if (others.size && !histories.size && !row.read) continue;
      const reviewed = new Map<string | undefined, number>();
      for (const [i, event] of events.entries()) if (event.kind === 'review' && !others.has(event)) reviewed.set(event.draft, i);
      const answers: Awaited<ReturnType<typeof draftOf>>[] = [];
      for (const [draft, history] of histories) {
        const touched = events.filter(e => e.draft === draft && !others.has(e));
        const ask = { group, id: row.id, draft, facts: history, events: touched, deps, session, landing, memo, code }, drafted = listed.get(draft);
        const answer = await (drafted ? listedDraftOf(ask, drafted) : draftOf(ask));
        if (answer.title) row.title = answer.title;
        if (touched.some(e => e.kind === 'updating')) answer.wire.updating = true;
        answers.push(answer);
      }
      // A review of the official promise gives way to a later one of the same promise in a draft that stands:
      // that is where it was answered. It stays in the history, whose order decides which came later.
      const answered = answers.some(({ wire, reverted }) => wire.draft !== undefined && !reverted
        && (reviewed.get(wire.draft) ?? -1) > (reviewed.get(undefined) ?? Infinity));
      const drafts: SpecDraft[] = [];
      let decision: Fact | undefined;
      const asking = new Set<Fact>();
      for (const { wire: d, review, now } of answers) {
        if (d.draft === undefined && answered) continue;
        if (optionalFind(group, d.draft, row.id, d.outcome, now)) d.optional = true;
        else if (d.outcome === 'stale' || d.outcome === 'disagreement') asking.add((decision = review)!);
        drafts.push(d);
        const at = d.draft === undefined ? undefined : told.get(d.draft);
        if (at) {
          Object.assign(d, at.facts.of(row.id));
          if (detail !== undefined) d.firstWords = at.facts.words(row.id);
        }
        const { before, after, firstWords, reason, ...status } = d;
        row.drafts.push(status);
        if (d.draft !== undefined) {
          const workKey = key('work', wire.key, d.draft);
          words.set(workKey, (words.get(workKey) ?? new Map()).set(row.id, now ?? after));
        }
      }
      const shown = shownActors(group.works.length ? names : new Map(), events.map(e => e.actor));
      for (const d of [...row.drafts, ...drafts]) if (d.workers) d.workers = d.workers.map(shown);
      if (detail !== undefined) {
        // By what each review was about, current or not: the words it was of, found among all that are known of the promise.
        const changes = changesOf([...facts.values()]), known = [...answers.map(a => a.now), ...changes.flatMap(e => [e.after, e.before])];
        for (const [event, fact] of facts) if (fact.event.kind === 'review' && !asking.has(fact)) {
          const { revision, words, outcome, at } = fact.event;
          const of = [changes.find(e => e.revision === revision)?.after ?? known.find(text => wordsOnly(row.id, text) === words)];
          // One that named no draft compared the official words. The draft's own at that time say it as well.
          if (event.draft !== undefined && fact.event.draft === undefined) {
            const mine = changes.filter(e => e.draft === event.draft), then = mine.filter(e => e.at <= at).at(-1);
            of.push(then?.after, mine.at(-1) === then ? answers.find(a => a.wire.draft === event.draft)?.now : undefined);
          }
          if (of.some(text => optionalFind(group, event.draft, row.id, outcome, text, at))) event.optional = true;
        }
        for (const event of events) {
          event.actor = shown(event.actor);
          if (event.wording) event.wording = say(event.wording);
          if (event.reason) event.reason = say(event.reason);
        }
        for (const d of drafts) {
          if (d.before) d.before = say(d.before);
          if (d.after) d.after = say(d.after);
          if (d.firstWords) d.firstWords = say(d.firstWords);
          if (d.reason) d.reason = say(d.reason);
        }
        return { read: 'ok', events, drafts };
      }
      if (project && official?.has(row.id)) {
        row.title ||= official.get(row.id);
        row.projectId = project.id;
      }
      if (row.title) row.title = say(row.title);
      wire.rows.push(row);
      if (decision?.event.kind === 'review') {
        reviews.push({
          id: row.id, title: row.title, row: row.key, group: wire.key, outcome: decision.event.outcome as DecisionReview['outcome'],
          ...placeOf(decision), ...(decision.actor === 'Chat' ? {} : { worker: decision.actor }),
        });
      }
    }
    // A cleaned-up worktree whose every change landed is missing nothing.
    if (wire.rows.some(row => row.drafts.some(d => d.landing !== 'landed'))) for (const actor of group.refused) gaps.add(`${actor}: ${UNAVAILABLE}`);
    output.push(wire);
  }
  if (detail !== undefined) return { read: 'not-read', why: 'This promise is not in the saved history.' };
  const found = differencesOf(own.branch, drafts(), oneNamed(names));
  const questions = openPromiseQuestions(own.branch, found.cards);
  const home = questions.length && own.header?.cwd ? projectAt(own.header.cwd) : undefined;
  const named = home ? await titlesOf(home) : undefined;
  const needs = needsOf(reviews, questions, id => {
    const rows = output.flatMap(group => group.rows.filter(row => row.id === id).map(row => ({ group: group.key, row: row.key, title: row.title, worked: row.drafts.length > 0 })));
    const worked = rows.filter(row => row.worked);
    return worked.length ? worked : rows;
  }, key, id => { const title = named?.get(id); return title && cleanWords(title); });
  const cards = [...found.loose, ...found.unlisted.map(u => u.card)];
  for (const group of groups.values()) for (const draft of touched(group).keys()) {
    const workKey = key('work', group.wire.key, draft);
    if (found.byWork.has(workKey) && !group.works.some(w => w.wire.key === workKey)) {
      const made = madeOf(group, draft);
      group.works.push({ ...unlistedWork(group.root, draft, key, group.wire.key), ...(made === undefined ? {} : { made }) });
    }
  }
  const withWorks = [...groups.values()].filter(group => group.works.length);
  if (!withWorks.length && !cards.length) return { read: 'ok', spec: minor('spec'), needs, groups: output, gaps: [...gaps], warnings };
  const endReview = deps.endReview();
  const asks: WorkAsks[] = [], stops: StopWork[] = [];
  const cutText = (text: string) => cut(cleanText(text), 300);
  for (const group of withWorks) {
    const { wire } = group, mark = markOf(group);
    if (mark) wire.mark = { ...mark, ...(mark.line ? { line: cleanText(mark.line) } : {}) };
    if (group.project && group.works.some(work => work.wire.agreed.state !== 'none')) {
      const last = await landing.newest?.(group.project.root, session, group.root).catch(() => null);
      if (last) wire.landing = { ...last, target: cleanText(last.target) };
      else if (last === null) wire.landingUnread = true;
    }
    wire.works = [];
    for (const work of group.works) {
      const at = work.wire.key, rows = wire.rows.flatMap(row => row.drafts.filter(d => d.draft === work.draft).map(d => ({ row, d })));
      const marked = !!mark && !earlierMark(mark, work.made);
      const changed = rows.filter(({ d }) => d.change && d.change !== 'reverted');
      const all = changed.length > 0 && !work.drafted?.partial;
      const landed = all && changed.every(({ d }) => d.landing === 'landed');
      // Its draft can be official without this chat's queue landing: promoted by hand, or by another chat.
      const settled = marked || landed || (all && changed.every(({ d }) => d.landing === 'landed' || d.status === 'current'));
      const differences = found.byWork.get(at);
      // Any copy's time of the report finds the reply, though the newest has none. What was checked again never goes by it.
      const reply = minor('align') !== 'off' || differences ? undefined
        : replyWith(own.branch, group.worked ? marks.firstCounted(group.root, branchOf(group), work.made) : undefined, checkFacts(group, work.draft, kept).written ?? work.copy?.was.checkAt);
      const made = work.made === undefined ? undefined : iso(work.made);
      const first = firsts.get(at), earlier = await Promise.all((work.earlier ?? []).map(e => earlierOn(group, work.draft, e)));
      wire.works.push({ ...cleanWork(work.wire, cleanText), ...(differences ? { differences } : {}), ...(reply ? { reply } : {}),
        ...(made ? { made } : {}), ...(mark && !marked ? { earlierMark: true as const } : {}), ...(first ? { landed: { ...first, target: cleanText(first.target) } } : {}), ...(earlier.length ? { earlier } : {}),
        ...(checkOwed(work.wire, { spec: minor('spec') === 'on', endReview, settled }) ? { owed: true as const } : {}) });
      const nobody: WorkAsks['nobody'][number][] = [];
      for (const [id, { line, nobody: none }] of work.division) {
        if (!none) continue;
        const here = rows.find(({ row }) => row.id === id);
        // One the draft doesn't change isn't asked about.
        if (here && changed.includes(here)) nobody.push({ id, line, row: here.row.key, title: here.row.title });
      }
      // What the list leaves to the user is on the card once there is one, and a difference never needs anybody.
      asks.push({ key: at, group: wire.key, landed, marked, needs: differences ? [] : work.needs, nobody });
      stops.push({ key: at, group: wire.key, landed, made: work.made, promises: [...new Set([...rows.map(({ row }) => row.id), ...work.division.keys()])], lines: work.lines });
    }
  }
  const titleOf = (id: string) => output.flatMap(group => group.rows).find(row => row.id === id && row.title)?.title ?? (named?.get(id) && cleanWords(named.get(id)!));
  const rowIds = finishes.map(({ worker, rowId, at }) => ({ worker, rowId, at }));
  const stopped = stoppedNeeds(own.branch, workerRecords, rowIds, stops, key, titleOf);
  // What only the chat can be told isn't asked in a worker's own tab.
  const waiting = isWorker ? [] : workNeeds(asks, key);
  for (const need of [...stopped, ...waiting]) needs.push({ ...need, ...(need.name ? { name: cleanText(need.name) } : {}), ...(need.text ? { text: cutText(need.text) } : {}) });
  const listed = new Set(withWorks.flatMap(group => group.works.some(work => work.wire.agreed.state !== 'none') ? [group.wire.key] : []));
  return { read: 'ok', spec: minor('spec'), align: minor('align'), endReview: endReview ? 'on' : 'off', workers: workerRecords.length,
    needs: nameWorkers(needs, names, need => listed.has(need.group ?? '')), groups: output, ...(cards.length ? { cards } : {}), gaps: [...gaps], warnings };
}
