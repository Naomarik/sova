// A projection of local, active-branch evidence. Neither a project-wide scan nor a draft
// listing can establish that a session touched a promise.
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { basename, isAbsolute, resolve } from 'node:path';
import { endReviewOn } from '../pi-config/extensions/mode/end-review.ts';
import { keptWorks } from '../migrations/spec-kept-copies/index';
import { canonical, isWithin, type TrackedWorktree } from '../pi-config/extensions/worktrees/state.ts';
import type { HEntry } from '../shared/harness';
import type { SessionSummary } from '../shared/protocol';
import type { SessionSpecView, SessionSpecDetail, SessionSpecGroup, SessionSpecRow, SpecActivity, SpecDraft, SpecDifferenceList, SpecEarlier, SpecJump, SpecLookupWarning, SpecMark, SpecOutcome, SpecPart, SpecPartName, SpecRead, SpecReviewProgress, SpecReviewState, SpecSignOff, SpecTeamLine, SpecWork } from '../shared/session-spec';
import type { FindingStanding, LandedLine, LineBy, SubjectStanding } from '../shared/spec-ledger';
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
import { comparePromise, compareVersion, wordsOnly, wordsPin, type PromiseComparison, type SpecMemo } from './spec-comparison';
import { readSpecHistory, type SpecHistoryEvent, type SpecReview } from './spec-history';
import { createLandingReader } from './spec-landing';
import { cleanAll, cleanWork, readDrafted, readKeptList, readWorkPart, rowFacts, worksAt } from './session-spec-blocks';
import { branchFacts } from './session-spec-branch';
import { ReviewedCode } from './session-spec-code';
import { type AlignCard, alignCards, differenceCards, doneMarks, type SaidMark } from './session-spec-differences';
import { needsOf, nameWorkers, oneNamed, openPromiseQuestions, questionNeeds, shownActors, workerNames, workNeeds, type DecisionReview, type WorkAsks, type WorkerRecord } from './session-spec-needs';
import { object, passageReader, promiseId } from './session-spec-reads';
import { asksUser, type ChatSide, countResults, differenceNeed, type Differing, differing, factsOf, metWhole, namedIn, openOf, optionalSteps, type Owed, placed, progressOf, resultsOf, signOffs, subjectKey } from './session-spec-record';
import { cut, draftPath, draftThere, iso, namedFirst, ownReports, scrub, unlistedWork, workerOf, type Drafted, type DraftedRow, type WorkFacts, type WorkRecord } from './session-spec-work';
import { type CardPlace, copiesWith, joined, liveRecords, olderSignOff, placeCards, recordEvents, recordOf, revisionOf } from './session-spec-works';
import { landedAs } from './spec-work';
import { pendingDraftIds } from './spec-draft-capture';
import { draftIdentity, draftMade, ofDraft, trackedRoot, type WorkCopy } from './spec-kept';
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
  records: liveRecords,
  /** Where Git finds a tree's branch merged already, with no landing and no merge on record. */
  merged: async (tree: TrackedWorktree) => (await import('./worktrees-state')).mergedInto(tree),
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
  /** What is on record of a draft here that has no agreed list. */
  unlisted: Map<string, WorkRecord>;
}
/** One text of one piece of work, by the keys this reader gave out. */
export interface PartAsk { part: SpecPartName; work: string; report?: string; subject?: string }
const UNAVAILABLE = 'A spec source is unavailable.';
const key = (...parts: string[]) => createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 24);
const time = (h: HEntry) => iso(Date.parse(h.at ?? '')) ?? ('sentAt' in h ? iso(h.sentAt ?? NaN) : undefined);
const strength: SpecRead[] = ['missing', 'unreadable', 'no-spec', 'failed', 'match', 'partial', 'read'];
const draftName = (name: unknown) => {
  if (typeof name !== 'string') return;
  try { draftDir(name); return name; } catch { return; }
};

/** How the newest review from before there was a record stands against today's files. unknown: what moved isn't on record,
 * or it can't be compared. */
type OlderCheck = 'never' | 'current' | 'words' | 'code' | 'unreadable' | 'unknown';
/** Today's files can put a review out of date, never bring one back. The newest review speaks alone:
 * an older one that still fits doesn't overrule it. */
async function checkOf(facts: Fact[], current: PromiseComparison | undefined, { deps, code }: Pick<DraftAsk, 'deps' | 'code'>, listed = false): Promise<{ check: OlderCheck; review?: Fact }> {
  const review = facts.filter(f => f.event.kind === 'review').at(-1);
  if (review?.event.kind !== 'review') return { check: 'never' };
  if (!current || current.status === 'unavailable' || !review.allowed) return { check: 'unknown' };
  if (review.event.revision !== current.revision) {
    // A revision also moves with the promise's record. Only the wording kept for that version can say the words did.
    const reviewed = facts.find(f => f.event.kind === 'change' && f.event.revision === review.event.revision)?.event;
    // Where nobody's change is recorded, the review says itself which words it was of; older ones don't.
    const moved = reviewed?.kind === 'change' ? reviewed.after !== current.after : listed && review.event.words !== undefined && review.event.words !== wordsOnly(review.event.id, current.after);
    return { check: moved ? 'words' : 'unknown' };
  }
  const check = await deps.review(review.event, code);
  return check === 'current' ? { check, review } : { check };
}

/** The same in the words of the record's reviews. */
const olderState = ({ check, outcome }: Pick<DraftAnswer, 'check' | 'outcome'>): SpecReviewState =>
  check === 'current' ? (outcome === 'stale' || outcome === 'disagreement' ? 'differs' : 'matches') : check === 'unreadable' ? 'code-unreadable' : check === 'unknown' ? 'never' : check;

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

type DraftAnswer = { wire: SpecDraft; check: OlderCheck; outcome?: SpecOutcome; review?: Fact; reverted: boolean; /** Its words today. */ now?: string; title?: string; /** wordsOnly of them, where only that was kept. */ said?: string; lists?: readonly string[] };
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
  /** Something of it is in the work's record, though the chat's own may have nothing. */
  recorded?: boolean;
  /** This draft's landings by its record: with one, nothing else proves that a version landed. */
  landed?: readonly LandedLine[];
}
const workersOf = (events: SpecActivity[]) => {
  const by = (kinds: SpecActivity['kind'][]) => [...new Set(events.filter(e => kinds.includes(e.kind) && !e.verdict).map(e => e.actor))];
  const authors = by(['change', 'updating']);
  // Who reviewed it for the record is its sign-off's to say, never whose work it is.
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
  const prove = (event: SpecHistoryEvent, words?: string) => landing(group.project!.root, session, event, words, last?.at).catch(() => 'unreadable' as const);
  let proof: SpecDraft['landing'] = 'unknown', byWords = false;
  if (ask.landed?.length) proof = past ? 'unknown' : landedAs(ask.landed, group.root, id, row?.pin) ? 'landed' : 'unknown';
  else if (row && draft && group.project && session && !past && (!now?.after || now.after === same?.after)) {
    // This very version, or with the draft gone these words over this baseline. A change to details alone has no words
    // to tell it from a later one nobody recorded: once the draft is gone nothing proves it.
    // A copy that kept the whole version is held against that alone.
    const words = copied && !row.pin && row.change !== 'details' ? row.words : undefined;
    if (row.pin || words) proof = await prove({ kind: 'change', root: group.root, draft, id, title: row.title, change: row.change, revision: '', callId: '', at: 0, pin: row.pin }, words);
    if (proof === 'unknown' && same && !(copied && (row.pin || row.change === 'details'))) proof = await prove(same);
    byWords = copied && !row.pin && proof === 'landed';
  }
  const { check, review } = await checkOf(facts, current, ask, true);
  // A reason was given for one version. It still is this one's reason while the words are the same.
  const intent = facts.map(f => f.event).filter(e => e.kind === 'intent').at(-1);
  const given = intent && changes.find(e => e.revision === intent.revision);
  const stands = !intent ? false : copied ? !given || wordsPin(id, given.before, given.after) === (past ? lastWords : row!.words)
    : intent.revision === current?.revision || (!!given && given.after === current?.after);
  const older = !!now?.after && now.after !== same?.after;
  const before = copied ? older ? undefined : same?.before : row ? row.before ?? (row.change === 'added' ? undefined : same?.before) : change && current?.before;
  const after = copied ? now?.after ?? same?.after : row ? row.after : change && current?.after;
  return {
    wire: {
      draft, change, status: current?.status ?? (gone ? 'current' : 'unavailable'), landing: proof, ...(byWords ? { landedWords: true as const } : {}),
      ...workersOf(events), before, after, reason: stands ? intent!.reason : undefined,
    },
    check, outcome: review?.event.kind === 'review' ? review.event.outcome : undefined, review, reverted: change === 'reverted',
    now: copied || row ? after : current?.after,
    title: now?.title || row?.title || current?.title || drafted.undone.get(id), said: row?.said, lists: row?.lists ?? current?.lists,
  };
}

/** Keep history even when a checkout is gone. Today's files can invalidate a review, not
 * manufacture a past edit. Select a recorded version matching the checkout where possible. */
async function draftOf({ group, id, draft, facts, events, deps, session, landing, memo, code, recorded, landed }: DraftAsk): Promise<DraftAnswer> {
  const compare = () => deps.compare(group.root, draft, id, memo).catch(() => undefined);
  const current = facts.some(f => f.allowed) || (recorded && group.readable) ? await compare() : undefined;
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
  const { check, review } = await checkOf(facts, current, { deps, code });
  // The proof is this version's. A draft that moved on since has something unlanded again.
  const moved = !!current && version?.event.revision !== current.revision, last = changesOf(facts).at(-1);
  const ask = (event: SpecHistoryEvent, words?: string) => landing(group.project!.root, session, event, words, last?.at).catch(() => 'unreadable' as const);
  let proof: SpecDraft['landing'] = landed?.length ? (landedAs(landed, group.root, id, current ? current.pin : last?.pin) ? 'landed' : 'unknown') : group.project && change && session && !moved ? await ask(change.event) : 'unknown';
  // A decision or an agreement put on the record by a shell command moves the version, and nobody's change can prove
  // it. The words are still the recorded ones, byte for byte on both sides; that much has to hold in every case.
  const own = draft ? ownWords(facts) : undefined;
  // A landed worktree is no longer one to work in, but while its folder stands its draft says what landed.
  const today = current ?? (own && group.readable ? await compare() : undefined);
  let byWords = false;
  const stands = !!own && (today ? today.change !== 'reverted' && today.before === own.before && today.after === own.after : !draftThere(group.root, draft!));
  if (stands && proof === 'unknown' && !landed?.length && group.project && session) {
    // The queue's receipt for the draft's version as it is now. Without a draft, for these words and this baseline; a
    // change of the record alone has none to tell it from another's.
    if (today) proof = today.pin ? await ask({ ...own, pin: today.pin }) : proof;
    else if (wordsOf(own)) { proof = await ask(own, wordsOf(own)); byWords = proof === 'landed'; }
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
      landing: proof, ...(byWords ? { landedWords: true as const } : {}),
      ...workersOf(events),
      before: said?.before, after: said?.after,
      reason: reason?.kind === 'intent' ? reason.reason : undefined,
    },
    check, outcome: review?.event.kind === 'review' ? review.event.outcome : undefined, review,
    reverted,
    now: current?.after, title: current?.title, lists: current?.lists,
  };
}

function recordFact(row: Row, fact: Fact) {
  const { event, actor } = fact;
  const activity: SpecActivity = { kind: event.kind, actor, draft: event.draft, at: iso(event.at) };
  if (event.kind === 'change') activity.change = event.change;
  else activity.reason = event.reason;
  if (event.kind === 'review') activity.older = event.outcome;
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
    group = { root, worked, project, readable: false, refused: new Set(), wire, rows: new Map(), works: [], unlisted: new Map() };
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

/** The chat's work with an agreed list and what is on record of it, in the roots it worked in and in its own, where it may have written a list alone. */
async function findWorks(groups: Map<string, Group>, own: SessionRecord, held: readonly WorkCopy[], session: string, projectAt: (root: string) => Project | undefined, o: { records: Deps['records']; needed(root: string, draft: string): Promise<boolean>; memo?: SpecMemo }): Promise<readonly WorkCopy[]> {
  const cwd = own.header?.cwd, state = stateView(own.branch), set = state.latest(WORKTREES)?.data;
  const local = !!cwd && isAbsolute(cwd) && !targetOfCwd(cwd);
  const mine = !local ? [] : [cwd, ...(set?.trees ?? []).filter(t => t.status !== 'dropped').map(t => t.path)].map(canonical);
  const roots = new Set([...[...groups.values()].filter(g => g.worked).map(g => g.root), ...mine, ...(local ? held.map(k => canonical(k.root)) : [])]);
  const refs = local ? await o.records.works(session, [...roots]) : [];
  for (const ref of refs) if (ref.wrote) roots.add(ref.root);
  const kept = await copiesWith(held, refs, { session, tracked: root => trackedRoot(set, root) }, o.records);
  const places = [...roots].map(root => {
    const there = groups.get(key('root', root)), tracked = trackedRoot(set, root);
    // A merged worktree is still the chat's own while its folder stands.
    const readable = existsSync(root) && (there?.readable || mine.includes(root) || tracked), by = there ? touched(there) : new Map<string, number[]>();
    if (there) there.readable = readable;
    // What a worker recorded touches the draft as an edit of it does.
    for (const ref of refs) if (ref.wrote && ref.root === root) by.set(ref.draft, [...by.get(ref.draft) ?? [], Date.parse(ref.made ?? '') || 0]);
    return { root, there, tracked, readable, touches: by, found: worksAt({ root, group: key('root', root), readable, tracked, touched: by }, kept, session, key) };
  });
  // One draft in two places, a tracked worktree's and another's: it was carried there, and is that worktree's work.
  const inTrees = places.flatMap(p => p.tracked ? p.found : []);
  for (const { root, there, tracked, readable, found, touches } of places) {
    const carried = tracked ? [] : found.filter(w => w.made !== undefined && inTrees.some(t => t.draft === w.draft && t.made === w.made));
    const works = found.filter(w => !carried.includes(w));
    if (there) there.carried = new Set(carried.map(w => w.draft));
    // A record of a draft with no list, or of one the chat has nothing else of.
    const bare = !o.memo ? [] : [...touches.keys()].flatMap(draft => {
      if (works.some(w => w.draft === draft) || carried.some(w => w.draft === draft)) return [];
      const at = draftPath(root, draft), id = readable && draftThere(root, draft) ? draftIdentity(at).work : refs.filter(r => r.root === root && r.draft === draft && r.wrote).at(-1)?.work;
      return id ? [{ draft, id }] : [];
    });
    if (!works.length && !bare.length) continue;
    const group = there ?? groupAt(groups, root, projectAt);
    Object.assign(group, { readable, works });
    group.recorded ??= set?.trees.find(t => isWithin(root, canonical(t.path)))?.branch;
    const { memo } = o;
    if (!memo) continue;
    for (const { draft, id } of bare) {
      const record = await recordOf({ root, draft, work: id }, false, o.records);
      if (!record) continue;
      group.unlisted.set(draft, record);
      for (const { subject, kind, reviews } of record.st?.subjects ?? []) if (kind === 'promise' && reviews.length) rowFor(group, subject);
    }
    for (const work of works) {
      const files = work.wire.source === 'files';
      work.needed = files && !work.wire.lost && await o.needed(root, work.draft);
      // Of one that is gone nobody can say any more; a division says that it was.
      const at = { root, draft: work.draft, work: files ? draftIdentity(draftPath(root, work.draft)).work : work.copy?.work };
      if (at.work) work.id = at.work;
      work.record = await recordOf(at, work.needed || !files, o.records);
      if (!files && work.record?.st && !work.record.st.plan) work.record = await recordOf(at, false, o.records);
      if (!files) work.needed = !!work.record?.st?.plan;
      for (const e of work.earlier ?? []) e.record = await recordOf({ root, draft: work.draft, work: e.copy.work }, true, o.records);
    }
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
  return kept;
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
  const workerRecords: WorkerRecord[] = [];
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
      workerRecords.push({ worker: actor, branch, ...(id ? { id } : {}), ...(record.header.id ? { session: record.header.id } : {}) });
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
  // One reading of the specs: a file many promises share is read and parsed once.
  const memo: SpecMemo = new Map(), code = new ReviewedCode();
  // A text of a draft, or of what was kept of it, needs nothing that was compared or recorded.
  const fromRecord = !part || part.part === 'differing' || part.part === 'review';
  await findWorks(groups, own, keptWorks(ownState), session, projectAt, { records: deps.records, ...(fromRecord ? { memo } : {}),
    needed: async (root, draft) => minor('spec') !== 'off' && deps.endReview() && await deps.records.needed(session, root, draft) });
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
  const secrets = tokens.map(token => new RegExp(`${token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`, 'g'));
  const cleaner = (home: boolean) => (value: string) =>
    clean(chats.reduce((text, id) => text.replaceAll(id, '[private]'), scrub(secrets.reduce((text, token) => text.replace(token, '[private]'), value), home)));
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
  /** The first word a worker finished with from a time on. */
  const finishOf = (worker: string | undefined, from: string | undefined): SpecJump | undefined => {
    const row = worker === undefined ? undefined : finishes.find(n => n.worker === worker && (n.at ?? '') >= (from ?? '~'))?.rowId;
    return row ? { rowId: row } : undefined;
  };
  /** Where an older review can be found in the opened chat: its own call, else its worker's finish. */
  const placeOf = (f: Fact): SpecJump | undefined => f.rowId ? { rowId: f.rowId, callId: f.event.callId } : finishOf(f.actor, iso(f.event.at));
  const marks = doneMarks(own.branch);
  const branchOf = (group: Group) => branchFacts(group.root, group.recorded).branch;
  /** A mark that asked whether the work was reviewed is on the work's own record, whoever gave it and wherever this chat went back
   * to, and the record alone says it. The chat's word stands for a mark that asked nothing, or from before there were records; and
   * where the record is gone or can't be read, for one that names this draft. */
  const markFor = (said: SaidMark | undefined, draft: string, record: WorkRecord | undefined): SpecMark | undefined => {
    const kept = record?.st?.mark, { wire, covers } = said ?? {};
    if (wire && (!covers || (!record?.st && covers.includes(draft)))) return wire;
    if (kept && wire?.commit === kept.commit.slice(0, 7)) return wire;
    // This chat's own row knows nothing of a mark another chat gave.
    return kept && { commit: kept.commit.slice(0, 7), at: kept.at, ...(!isWorker && kept.by.session !== session ? { ended: !!kept.ended } : {}) };
  };
  const saidOf = (group: Group) => group.worked ? marks.newest(group.root, branchOf(group)) : undefined;
  /** The branch's own, for its block: the newest of its works'. */
  const markOf = (group: Group) => { const said = saidOf(group); return group.works.flatMap(w => markFor(said, w.draft, w.record) ?? []).sort((a, b) => ((a.at ?? '') < (b.at ?? '') ? -1 : 1)).at(-1); };
  const madeOf = (group: Group, draft: string) => {
    const work = group.works.find(w => w.draft === draft);
    return work ? work.made : group.readable ? draftMade(draftPath(group.root, draft)) : undefined;
  };
  /** Whether its branch was marked done before a draft was made: an earlier draft's mark. A time nobody knows proves nothing, and
   * one on the work's own record is its own. */
  const earlierMark = (mark: SpecMark | undefined, made: number | undefined, record?: WorkRecord) => { if (mark && record?.st?.mark?.commit.startsWith(mark.commit)) return false; const at = Date.parse(mark?.at ?? ''); return !Number.isNaN(at) && !ofDraft(at, made); };
  /** From when on what is recorded of a promise the copy has is a later draft's of that name, one with no list of its own,
   * since it would have the block. Once its folder is gone too, a change that began from the words of the version kept, and
   * not from what that one began from, was in another draft. */
  const laterAt = (group: Group, work: WorkFacts, id: string, events: SpecHistoryEvent[]): number | undefined => {
    const row = work.wire.source === 'kept' ? work.drafted?.rows.get(id) : undefined;
    if (!row) return;
    const now = group.readable ? draftMade(draftPath(group.root, work.draft)) : undefined;
    const changes = events.flatMap(e => e.kind === 'change' && e.draft === work.draft ? [e] : []), last = changes.filter(e => wordsPin(id, e.before, e.after) === row.words).at(-1);
    return now !== undefined && now > (work.made ?? -Infinity) ? now : last && changes.find(e => e.at > last.at && e.before === last.after && e.before !== last.before)?.at;
  };
  if (part && !fromRecord) {
    const work = works.find(w => w.wire.key === part.work), from = { session, branch: own.branch, clean: cleanText };
    const before = part.part === 'agreed' ? works.flatMap(w => w.earlier ?? []).find(e => e.wire.key === part.work) : undefined;
    return before ? readKeptList(before.copy.list, from) : work ? readWorkPart(work, part.part as 'agreed' | 'division' | 'check' | 'report' | 'summary', part.report, from)
      : { read: 'not-read', why: 'this work is not in the saved history' };
  }

  // ---- who did it, and where that is in the opened chat
  const labels = new Map(workerRecords.flatMap(w => w.session ? [[w.session, w.worker] as const] : []));
  /** Only for work with an agreed list: any other keeps Worker N. */
  const names = works.length ? workerNames(own.branch, workerRecords, cleanText) : new Map<string, string>();
  /** What this tab calls who a line is by. In a worker's own tab nobody else's is shown. */
  const actorOf = (by: LineBy): string | undefined => by.session === session ? isWorker ? 'Worker' : 'Chat'
    : labels.get(by.session ?? '') ?? (isWorker ? undefined : by.role === 'chat' ? 'Another chat' : by.name ?? 'Worker');
  const results = works.flatMap(w => w.record?.st?.results ?? []);
  ownReports(works, [...branchWorkers(own.branch).map(w => workerOf(session, w.id)), ...results.map(x => recordedBy(x.by))], new Map(results.flatMap(x => x.by.name ? [[recordedBy(x.by), x.by.name] as const] : [])), recordedBy);
  const callRows = new Map(own.branch.flatMap(h => h.kind === 'assistant' && h.id ? h.blocks.flatMap((b, i) => b.type === 'toolCall' ? [[b.id, `${h.id}:${i}`] as const] : []) : []));
  const here = new Set(own.branch.flatMap(h => h.id ? [h.id] : []));
  const callOf = (by: LineBy): SpecJump | undefined => {
    const rowId = by.session === session && by.call ? callRows.get(by.call) : undefined;
    return rowId ? { rowId, callId: by.call! } : undefined;
  };
  const oneOf = oneNamed(names);
  /** A team's question in the chat names nothing it was recorded as, so it is no place to go: a later one would read the same. */
  const askedAt = (by: LineBy, from: string): SpecJump | undefined => callOf(by) ?? finishOf(labels.get(by.session ?? ''), from);
  /** Whether a promise is one of a work's: the draft has it, or something on record is of that very draft. */
  const isIn = (group: Group, w: WorkFacts, id: string): boolean => !!w.drafted && (w.drafted.rows.has(id) || w.drafted.undone.has(id) || !!w.drafted.lost?.has(id))
    || [...group.rows.get(id)?.facts.values() ?? []].some(f => f.event.draft === w.draft && ofDraft(f.event.at, w.made)) || !!w.record?.st?.subjects.some(s => s.subject === id && s.reviews.length);
  const sideOf = (group: Group, cards: readonly AlignCard[], work?: WorkFacts): ChatSide => ({
    key, cards, row: id => work && !isIn(group, work, id) ? undefined : group.rows.get(id)?.wire.key, call: callOf, finish: (by, from) => finishOf(labels.get(by.session ?? ''), from),
    // A number is one this chat never gave: with no name of its own it goes by whose it was.
    reporter: by => by.session === session ? undefined : by.role !== 'chat' && by.name && !/^worker(?: \d+)?$/i.test(by.name) ? by.name : by.chat === session ? undefined : 'another chat',
    message: at => at.session === session && here.has(at.entry) ? { rowId: at.entry } : undefined, worker: oneOf,
  });

  // ---- each card of differences by its work
  const cardsHere = alignCards(own.branch), cardIds = (card: AlignCard) => card.doc.questions.flatMap(q => promiseId(q.spec) ?? []);
  if (cardsHere.some(c => c.doc.differences)) for (const group of groups.values()) for (const draft of touched(group).keys()) {
    // A draft whose list was never saved is a piece of work only for a card that is about it.
    if (group.carried?.has(draft) || group.works.some(w => w.draft === draft) || !cardsHere.some(c => c.doc.differences?.draft === draft)) continue;
    const made = madeOf(group, draft), record = group.unlisted.get(draft);
    group.works.push({ ...unlistedWork(group.root, draft, key, group.wire.key), ...(made === undefined ? {} : { made }), ...(record ? { record } : {}) });
  }
  const places = [...groups.values()].flatMap(group => group.works.flatMap((w): CardPlace[] => [...(w.wire.lost ? [] : [{ key: w.wire.key, draft: w.draft, work: w.id ?? w.record?.id, made: w.made, has: (id: string) => isIn(group, w, id) }]),
    ...(w.earlier ?? []).map(e => ({ key: e.wire.key, draft: w.draft, work: e.copy.work, made: e.copy.made, has: (id: string) => !!e.copy.rows?.some(r => r.id === id) }))]));
  const { at: cardsAt, loose } = placeCards(cardsHere, places, cardIds);
  const official = isWorker ? [] : await deps.records.official(session, [...groups.values()].flatMap(g => g.worked && g.root ? [g.root] : []));
  const made = revisionOf([...works, ...[...groups.values()].flatMap(g => [...g.unlisted.values()].map(record => ({ record })))], official, cardsHere);
  const revision = made === undefined ? {} : { revision: key('revision', made) };

  // ---- each work: its landing, its mark, its differences
  interface Known { group: Group; work: WorkFacts; side: ChatSide; landed?: SpecWork['landed']; marked: boolean; unread: boolean; owed: Owed; found?: Differing }
  const known = new Map<string, Known>();
  const lineOf = (l: LandedLine) => ({ target: l.target, commit: l.commit.slice(0, 7), ...(l.landedAt ? { at: l.landedAt } : {}), ...(l.approvedAt ? { approvedAt: l.approvedAt } : {}) });
  const landingsIn = (group: Group, record: WorkRecord | undefined) => (record?.st?.landed ?? []).filter(l => l.root === group.root);
  const mergesIn = (group: Group) => ownState.list(WORKTREES).flatMap(r => r.data.trees).filter(t => t.merge && isWithin(group.root, canonical(t.path)));
  /** Landed as this work: by its record, else by the queue's history. Where the queue landed nothing here by `before`, a merge
   * the chat recorded in the work's own time, or for the work there now one that only Git shows, marked since it was made. */
  const landingOf = async (group: Group, draft: string, record: WorkRecord | undefined, from: number | undefined, before: number | undefined, mark: SpecMark | undefined): Promise<{ landed?: SpecWork['landed']; unread: boolean }> => {
    const own = landingsIn(group, record)[0];
    let unread = false;
    const lost = () => { unread = true; return undefined; };
    if (own) return { landed: lineOf(own), unread };
    const first = group.project && await landing.first?.(group.project.root, session, group.root, draft, from, before).catch(lost);
    if (first || unread) return { ...(first ? { landed: first } : {}), unread };
    if (group.project && await landing.newest?.(group.project.root, session, group.root, before).catch(() => null) !== undefined) return { unread };
    const merge = mergesIn(group).find(t => ofDraft(t.merge!.at, from) && t.merge!.at < (before ?? Infinity))?.merge;
    if (merge) return { landed: { target: merge.target, commit: merge.sha.slice(0, 7), at: iso(merge.at) }, unread };
    const tree = before === undefined && mark && existsSync(group.root) ? ownState.latest(WORKTREES)?.data.trees.find(t => t.status === 'active' && isWithin(group.root, canonical(t.path))) : undefined;
    const merged = tree && await deps.merged(tree).catch(() => undefined);
    return { ...(merged ? { landed: { target: merged.target, commit: merged.sha.slice(0, 7) } } : {}), unread };
  };
  /** The differences each promise's record lists: in the draft now, or as it last landed. */
  const listsOf = (group: Group, work: Pick<WorkFacts, 'draft' | 'drafted' | 'record'>): Map<string, readonly string[]> => {
    const last = landingsIn(group, work.record).at(-1);
    if (work.drafted && !work.drafted.kept) return new Map([...[...work.drafted.rows.values()].flatMap(r => r.lists ? [[r.id, r.lists] as const] : []), ...work.drafted.headings ?? []]);
    return new Map(Object.entries(last?.open ?? {}).filter(([, ids]) => ids.length));
  };
  const foundBy = (work: Pick<WorkFacts, 'record'>, side: ChatSide, landed: boolean, lists: ReadonlyMap<string, readonly string[]>): Differing | undefined =>
    work.record?.st || side.cards.length ? differing(work.record?.st, side, { landed, lists: work.record?.st ? lists : new Map() }) : undefined;
  for (const group of groups.values()) for (const work of group.works) {
    const mark = markFor(saidOf(group), work.draft, work.record), marked = !!mark && !work.wire.lost && !earlierMark(mark, work.made, work.record), at = work.wire.key, st = work.record?.st, side = sideOf(group, cardsAt.get(at) ?? [], work);
    const { landed, unread } = work.wire.lost ? { landed: undefined, unread: false } : await landingOf(group, work.draft, work.record, work.made, undefined, marked ? mark : undefined);
    // One found since a mark that no longer stands waits for the next.
    const owed: Owed = f => !!work.needed && !landed && !(marked && (!st?.mark?.ended || f.rounds[0]!.began.seq < st.mark.seq));
    const found = foundBy(work, side, !!landed, listsOf(group, work));
    known.set(at, { group, work, side, marked, unread, owed, ...(landed ? { landed } : {}), ...(found ? { found } : {}) });
  }
  const workAt = (group: Group, draft: string | undefined) => draft === undefined ? undefined : known.get(key('work', group.wire.key, draft));
  /** Whether what an older review found asks for a decision: it has no identity, so no card's question is ever about it.
   * What was built differs waits for the mark or the landing in work whose promises have to be reviewed first. */
  const olderAsks = (group: Group, draft: string | undefined, outcome: 'stale' | 'disagreement'): boolean => {
    const at = outcome === 'disagreement' ? workAt(group, draft) : undefined;
    return !at?.work.needed || at.marked || !!at.landed;
  };
  const wholeOf = (list: readonly FindingStanding[], side: ChatSide, landed: boolean) => list.map(f => { const { entry, text } = placed(f, side, landed); return { ...entry, ...text }; });
  const earlierOn = async (group: Group, draft: string, { wire, copy, from, before, record }: NonNullable<WorkFacts['earlier']>[number]): Promise<SpecEarlier> => {
    // Of its mark only where it is: what the chat's line on it said can be untrue by now.
    const { note: _, ...mark } = markFor(group.worked ? marks.during(group.root, branchOf(group), from, before) : undefined, draft, record) ?? {} as SpecMark;
    const { landed, unread } = await landingOf(group, draft, record, from, before, undefined), side = sideOf(group, cardsAt.get(wire.key) ?? []), st = record?.st;
    const found = foundBy({ record }, side, !!landed, new Map()), steps = optionalSteps(found, { over: !!mark.commit || !!landed, approvedAt: landed ? landed.approvedAt ?? landed.at : null, known: !unread });
    const review = st?.plan ? progressOf(st, key, { needed: false, gone: true, summary: false }) : undefined;
    return { ...wire, ...(mark.commit ? { mark } : {}), ...(landed ? { landed: { ...landed, ...(landed.target ? { target: cleanText(landed.target) } : {}) } } : {}),
      ...(st?.completed ? { was: { ...wire.was, check: true, checkAt: st.completed.at } } : {}), ...(copy.was.check && !review ? { review: olderCheck({ state: 'not-kept' }) } : {}), ...(review ? { review: cleanAll(review, cleanText) } : {}),
      ...(found ? { differing: { ...found.list, list: found.list.list.map(d => { const title = copy.rows?.find(r => r.id === d.id)?.title; return title ? { ...d, title: cleanWords(title) } : d; }) } } : {}), ...(steps ? { steps } : {}) };
  };
  if (part) {
    const side = (at: Known) => at.side;
    if (part.part === 'differing') {
      const now = known.get(part.work)?.found;
      if (now) return { read: 'ok', part: 'differing', ...revision, differences: cleanAll(now.texts, cleanText) };
      for (const { group, work } of known.values()) for (const e of work.earlier ?? []) if (e.wire.key === part.work) {
        const landed = (await landingOf(group, work.draft, e.record, e.from, e.before, undefined)).landed, found = foundBy(e, sideOf(group, cardsAt.get(part.work) ?? []), !!landed, new Map());
        if (found) return { read: 'ok', part: 'differing', ...revision, differences: cleanAll(found.texts, cleanText) };
      }
      return { read: 'not-read', why: 'no difference of this work is on record' };
    }
    const at = known.get(part.work), st = at?.work.record?.st, is = (s: SubjectStanding) => s.kind !== 'promise' && !!st && subjectKey(key, st, s.subject) === part.subject, was = st?.landing?.subjects.find(is);
    // A line that landed and is struck since is on no list now: what it was reviewed as is an earlier wording.
    const subject = st?.subjects.find(is) ?? (was && { ...was, current: false });
    if (!at || !st || !subject) return { read: 'not-read', why: 'no review of it is on record' };
    return { read: 'ok', part: 'review', ...revision, reviews: cleanAll(signOffs(st, subject, key, { gone: at.work.wire.source === 'kept', session }), cleanText), differences: cleanAll(wholeOf(namedIn(st, subject), side(at), !!at.landed), cleanText) };
  }

  const reviews: DecisionReview[] = [];
  const output: SessionSpecGroup[] = [];
  const headings: { group: Group; work?: WorkFacts; at: string; id?: string; asking: FindingStanding[]; side: ChatSide }[] = [];
  /** In a worker's own tab only what it found itself is asked. */
  const mine = (f: FindingStanding) => !isWorker || f.by.session === session;
  for (const group of groups.values()) {
    const forRoot = official.find(o => o.root === group.root);
    if (group.worked) for (const { subject } of forRoot?.subjects ?? []) rowFor(group, subject);
    if (!group.rows.size && !group.works.length) continue;
    const { project, wire } = group;
    const say = group.works.length ? cleanWords : clean;
    wire.project = say(wire.project);
    wire.worktree = say(wire.worktree);
    if (group.worked) Object.assign(wire, branchFacts(group.root, group.recorded));
    if (wire.branch) wire.branch = say(wire.branch);
    const titlesNow = detail === undefined && project && group.rows.size ? await titlesOf(project) : undefined;
    const told = new Map(group.works.map(work => [work.draft, { work, facts: rowFacts(work, cleanText) }]));
    /** What is on record of a draft here, one with a list or not, or of the official promises. */
    const recordAt = (draft: string | undefined): WorkRecord | undefined => draft === undefined ? forRoot && { id: '', st: forRoot as unknown as WorkRecord['st'] } : told.get(draft)?.work.record ?? group.unlisted.get(draft);
    const sideAt = (draft: string | undefined) => workAt(group, draft)?.side ?? sideOf(group, []);
    for (const { wire: row, events: scanned, facts } of group.rows.values()) {
      if (detail !== undefined && row.key !== detail) continue;
      const recorded = [undefined, ...told.keys(), ...group.unlisted.keys()].filter((draft, i, all) => all.indexOf(draft) === i);
      const more = recorded.flatMap(draft => { const st = recordAt(draft)?.st; return st ? recordEvents(st, row.id, draft, actorOf) : []; });
      const events = joined(mergeActors(scanned), more);
      const histories = new Map<string | undefined, Fact[]>();
      // Recorded in an earlier draft of a listed one's name, or in a later one that has no list: in the history, but it
      // says nothing of this draft.
      const ends = new Map(group.works.map(w => [w.draft, laterAt(group, w, row.id, [...facts.values()].map(f => f.event))]));
      const others = new Set(events.filter(event => {
        const fact = facts.get(event), work = fact?.event.draft && group.works.find(w => w.draft === fact.event.draft);
        return fact && work && (!ofDraft(fact.event.at, work.made) || fact.event.at >= (ends.get(work.draft) ?? Infinity));
      }));
      const listed = new Map(group.works.flatMap(w => w.drafted ? [[w.draft as string | undefined, w.drafted] as const] : []));
      for (const event of events) {
        const fact = facts.get(event);
        if ((!fact && event.kind !== 'updating') || others.has(event)) continue;
        const history = histories.get(event.draft) ?? [];
        if (fact) history.push(fact);
        histories.set(event.draft, history);
      }
      for (const [draft, { rows, undone, lost }] of listed) if ((rows.has(row.id) || undone.has(row.id) || lost?.has(row.id)) && !histories.has(draft)) histories.set(draft, []);
      // A promise a draft put back, or one only looked at, has a place in its work once it was reviewed.
      for (const e of more) if (e.kind === 'review' && !histories.has(e.draft)) histories.set(e.draft, []);
      if (others.size && !histories.size && !row.read) continue;
      const reviewed = new Map<string | undefined, number>();
      for (const [i, event] of events.entries()) if (event.kind === 'review' && !others.has(event)) reviewed.set(event.draft, i);
      const answers: { draft: string | undefined; answer: DraftAnswer; subject?: SubjectStanding }[] = [];
      for (const [draft, history] of histories) {
        const touches = events.filter(e => e.draft === draft && !others.has(e)), record = recordAt(draft), subject = record?.st?.subjects.find(s => s.subject === row.id);
        const ask: DraftAsk = { group, id: row.id, draft, facts: history, events: touches, deps, session, landing, memo, code, recorded: !!subject?.reviews.length, ...(draft === undefined ? {} : { landed: landingsIn(group, record) }) }, drafted = listed.get(draft);
        const answer = await (drafted ? listedDraftOf(ask, drafted) : draftOf(ask));
        if (answer.title && (drafted || !row.title)) row.title = answer.title;
        if (touches.some(e => e.kind === 'updating')) answer.wire.updating = true;
        answers.push({ draft, answer, ...(subject ? { subject } : {}) });
      }
      // A review of the official promise gives way to a later one of the same promise in a draft that stands:
      // that is where it was answered. It stays in the history, whose order decides which came later.
      const answered = answers.some(({ draft, answer }) => draft !== undefined && !answer.reverted
        && (reviewed.get(draft) ?? -1) > (reviewed.get(undefined) ?? Infinity));
      const drafts: SpecDraft[] = [], asking: { f: FindingStanding; side: ChatSide }[] = [], signed: SpecSignOff[] = [], whole = new Map<string, NonNullable<SessionSpecDetail & { read: 'ok' }>['differences'] & object>();
      let decision: Fact | undefined;
      for (const { draft, answer, subject } of answers) {
        const { wire: d, review, outcome, now, said, lists } = answer;
        const record = recordAt(draft), st = record?.st, at = workAt(group, draft), spoken = subject?.reviews.some(r => r.counts);
        if (detail !== undefined && st && subject) {
          signed.push(...signOffs(st, subject, key, { words: said ?? wordsOnly(row.id, now), session }));
          whole.set(key('of', draft ?? ''), wholeOf(namedIn(st, subject), sideAt(draft), !!at?.landed));
        }
        if (draft === undefined && answered) continue;
        // The record speaks for the draft. A review from before it does only where none of the record's counts, and gives a
        // state only where the done mark needs no review, or was given before there was a record.
        const stands = !spoken && (!at?.work.needed || (at.marked && !st?.mark));
        if (!record?.unread && spoken) Object.assign(d, factsOf(subject));
        else d.review = record?.unread ? 'review-unreadable' : stands ? olderState(answer) : 'never';
        const owed: Owed = at?.owed ?? (() => false), open = st ? openOf(st, subject, lists ?? [], { owed, landed: !!at?.landed }) : undefined;
        if (open) d.open = open;
        if (st && subject) for (const id of subject.open) {
          const f = st.findings.find(x => x.id === id);
          if (f && (f.home ?? row.id) === row.id && asksUser(f, owed(f)) && mine(f)) asking.push({ f, side: sideAt(draft) });
        }
        if (!spoken && (outcome === 'stale' || outcome === 'disagreement')) {
          const asks = olderAsks(group, draft, outcome);
          d.open = { n: (d.open?.n ?? 0) + 1, far: d.open?.far === 'dropped' ? 'dropped' : 'found', ...(asks || d.open?.asks ? { asks: true as const } : {}) };
          if (asks) decision = review;
        }
        drafts.push(d);
        const facts = draft === undefined ? undefined : told.get(draft);
        if (facts) {
          Object.assign(d, facts.facts.of(row.id));
          if (detail !== undefined) d.firstWords = facts.facts.words(row.id);
          const results = st ? namedFirst(resultsOf(st, row.id), r => r.name, facts.work.division.get(row.id)) : [];
          if (results.length) d.results = cleanAll(results, cleanText);
          if (st?.questions.some(q => q.kind === 'nobody' && q.promise === row.id)) d.nobody = true;
        }
        // The last reason given for this very version, or for the words it still has.
        const given = st?.reasons?.filter(r => r.promise === row.id).at(-1), pin = draft === undefined ? undefined : told.get(draft)?.work.drafted?.rows.get(row.id)?.pin;
        if (given && !d.reason && (!given.pin || !pin || given.pin === pin || [...histories.get(draft) ?? []].some(({ event: e }) => e.kind === 'change' && e.pin === given.pin && e.after === d.after))) d.reason = given.why;
        const { before, after, firstWords, reason, ...status } = d;
        row.drafts.push(status);
      }
      const shown = shownActors(group.works.length ? names : new Map(), events.map(e => e.actor));
      for (const d of [...row.drafts, ...drafts]) if (d.workers) d.workers = d.workers.map(shown);
      if (detail !== undefined) {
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
        const before = events.flatMap(e => e.older ? [olderSignOff(key('older', row.key, facts.get(e)?.event.callId ?? ''), e)] : []);
        const all = [...signed, ...before].sort((a, b) => ((a.at ?? '') < (b.at ?? '') ? 1 : (a.at ?? '') > (b.at ?? '') ? -1 : 0));
        const differences = [...new Map([...whole.values()].flat().map(d => [d.key, d])).values()];
        return { read: 'ok', ...revision, events, drafts, ...(all.length ? { reviews: cleanAll(all, cleanText) } : {}), ...(differences.length ? { differences: cleanAll(differences, cleanText) } : {}) };
      }
      if (project && titlesNow?.has(row.id)) {
        row.title ||= titlesNow.get(row.id);
        row.projectId = project.id;
      }
      if (row.title) row.title = say(row.title);
      wire.rows.push(row);
      const need = differenceNeed(asking.map(a => a.f), asking[0]?.side ?? sideOf(group, []));
      if (need || decision?.event.kind === 'review') {
        const old = decision?.event.kind === 'review' ? decision.event.outcome as DecisionReview['outcome'] : undefined, jump = need ? need.jump : placeOf(decision!);
        const stale = need?.kind === 'stale' || old === 'stale', built = need?.kind === 'disagreement' || !!need?.both || old === 'disagreement';
        reviews.push({ id: row.id, title: row.title, row: row.key, group: wire.key, outcome: stale ? 'stale' : 'disagreement', ...(stale && built ? { both: true } : {}), ...(need?.dropped ? { dropped: true } : {}), ...(need?.from ? { from: need.from } : {}),
          ...(jump ? { jump } : {}), ...(need?.name ? { name: cleanText(need.name) } : {}), ...(need || decision!.actor === 'Chat' ? {} : { worker: decision!.actor }) });
      }
    }
    // What asks and is kept on the heading of an area, which is no row.
    for (const { work, side, owed } of known.values()) if (work.root === group.root && group.works.includes(work)) for (const f of work.record?.st?.findings ?? []) {
      // One no promise covers, whose area has no heading yet, goes by what it differs from.
      const home = f.noHeading ? undefined : f.home;
      if (group.rows.has(home ?? f.subject) || !mine(f) || !asksUser(f, owed(f))) continue;
      const at = home ?? f.line ?? f.subject, had = headings.find(h => h.group === group && h.at === at && (home || h.work === work));
      if (had) had.asking.push(f); else headings.push({ group, work, at, ...(home ? { id: home } : {}), asking: [f], side });
    }
    // A cleaned-up worktree whose every change landed is missing nothing.
    if (wire.rows.some(row => row.drafts.some(d => d.landing !== 'landed'))) for (const actor of group.refused) gaps.add(`${actor}: ${UNAVAILABLE}`);
    output.push(wire);
  }
  if (detail !== undefined) return { read: 'not-read', why: 'This promise is not in the saved history.' };
  for (const { group, work, id, asking, side } of headings) {
    const need = differenceNeed(asking, side)!, title = id && compareVersion(group.root, group.readable ? work?.draft : undefined, id, undefined, memo)?.title;
    reviews.push({ ...(id ? { id } : {}), ...(need.from ? { from: need.from } : {}), ...(title ? { title: cleanWords(title) } : {}), group: group.wire.key, work: work?.wire.key, outcome: need.kind as DecisionReview['outcome'], ...(need.both ? { both: true } : {}), ...(need.dropped ? { dropped: true } : {}), ...(need.jump ? { jump: need.jump } : {}), ...(need.name ? { name: cleanText(need.name) } : {}) });
  }
  const questions = openPromiseQuestions(own.branch, differenceCards(own.branch));
  const home = questions.length && own.header?.cwd ? projectAt(own.header.cwd) : undefined;
  const named = home ? await titlesOf(home) : undefined;
  const needs = needsOf(reviews, questions, id => {
    const rows = output.flatMap(group => group.rows.filter(row => row.id === id).map(row => ({ group: group.key, row: row.key, title: row.title, worked: row.drafts.length > 0 })));
    const worked = rows.filter(row => row.worked);
    return worked.length ? worked : rows;
  }, key, id => { const title = named?.get(id); return title && cleanWords(title); });
  const titleOf = (id: string) => output.flatMap(group => group.rows).find(row => row.id === id && row.title)?.title ?? (named?.get(id) && cleanWords(named.get(id)!));
  const asked = (group: Group, at: string, st: WorkRecord['st']) => {
    // What only the chat can be told isn't asked in a worker's own tab.
    const open = (st?.questions ?? []).filter(q => q.kind === 'nobody' ? !isWorker : !isWorker || q.by.session === session);
    for (const need of questionNeeds(open, { work: at, group: group.wire.key, key, row: id => group.rows.get(id)?.wire.key, titleOf, place: askedAt, worker: by => labels.get(by.session ?? '') })) {
      needs.push({ ...need, ...(need.name ? { name: cleanText(need.name) } : {}), ...(need.text ? { text: cut(cleanText(need.text), 300) } : {}) });
    }
  };
  for (const group of groups.values()) for (const [draft, { st }] of group.unlisted) if (!group.works.some(w => w.draft === draft)) asked(group, key('work', group.wire.key, draft), st);
  const looseLists = loose.flatMap((card): SpecDifferenceList[] => { const found = differing(undefined, { ...sideOf({ rows: new Map() } as unknown as Group, [card]) }, { landed: false }); return found ? [found.list] : []; });
  const withWorks = [...groups.values()].filter(group => group.works.length);
  if (!withWorks.length && !looseLists.length) return { read: 'ok', ...revision, spec: minor('spec'), needs, groups: output, gaps: [...gaps], warnings };
  const asks: WorkAsks[] = [];
  for (const group of withWorks) {
    const { wire } = group, mark = markOf(group);
    if (mark) wire.mark = { ...mark, ...(mark.note ? { note: cleanText(mark.note) } : {}) };
    if (group.project && group.works.some(work => work.wire.agreed.state !== 'none')) {
      const last = await landing.newest?.(group.project.root, session, group.root).catch(() => null);
      if (last) wire.landing = { ...last, target: cleanText(last.target) };
      else if (last === null) wire.landingUnread = true;
    }
    wire.works = [];
    for (const work of group.works) {
      const at = work.wire.key, { landed, marked, unread, found, side } = known.get(at)!, st = work.record?.st, listed = work.wire.agreed.state !== 'none';
      const rows = wire.rows.flatMap(row => row.drafts.filter(d => d.draft === work.draft).map(d => ({ row, d }))), changed = rows.filter(({ d }) => d.change && d.change !== 'reverted');
      const steps = optionalSteps(found, { over: marked || !!landed, approvedAt: landed ? landed.approvedAt ?? landed.at : null, known: !unread });
      const review = listed ? reviewOf(work, { over: (marked && !st?.mark?.ended) || !!landed || (changed.length > 0 && !work.drafted?.partial && changed.every(({ d }) => d.landing === 'landed' || d.status === 'current')), promises: changed.length }) : undefined;
      const results = listed && st ? countResults(changed.map(({ row }) => resultsOf(st, row.id))) : undefined, team = listed ? teamOf(work) : [], madeAt = work.made === undefined ? undefined : iso(work.made);
      const earlier = await Promise.all((work.earlier ?? []).map(e => earlierOn(group, work.draft, e)));
      const past = st?.completed ? { ...work.wire.was, check: true as const, checkAt: st.completed.at } : work.wire.was;
      wire.works.push({ ...cleanWork({ ...work.wire, ...(past ? { was: past } : {}) }, cleanText), ...(found ? { differing: found.list } : {}), ...(steps ? { steps } : {}), ...(review ? { review: cleanAll(review, cleanText) } : {}),
        ...(results && changed.length ? { results } : {}), ...(team.length ? { team: cleanAll(team, cleanText) } : {}), ...(madeAt ? { made: madeAt } : {}), ...(mark && !marked ? { earlierMark: true as const } : {}),
        ...(landed ? { landed: { ...landed, ...(landed.target ? { target: cleanText(landed.target) } : {}) } } : {}), ...(earlier.length ? { earlier } : {}) });
      // What the list leaves to the user is on the card once there is one, and a difference never needs anybody.
      asks.push({ key: at, group: wire.key, over: marked || !!landed, needs: side.cards.length ? [] : work.needs });
      asked(group, at, st);
    }
  }
  if (!isWorker) for (const need of workNeeds(asks, key)) needs.push({ ...need, text: cut(cleanText(need.text!), 300) });
  const listed = new Set(withWorks.flatMap(group => group.works.some(work => work.wire.agreed.state !== 'none') ? [group.wire.key] : []));
  return { read: 'ok', ...revision, spec: minor('spec'), align: minor('align'), endReview: deps.endReview() ? 'on' : 'off', workers: workerRecords.length,
    needs: nameWorkers(needs, names, need => listed.has(need.group ?? '')), groups: output, ...(looseLists.length ? { loose: looseLists } : {}), gaps: [...gaps], warnings };
}

/** An end check from before reviews were recorded: its report, and no result of any promise. */
const olderCheck = (report: SpecReviewProgress['report']): SpecReviewProgress => ({ ...NO_REVIEW, state: 'older', ...(report ? { report } : {}) });
const NO_REVIEW: SpecReviewProgress = { state: 'owed', done: 0, of: 0, promises: { matches: 0, differs: 0, unchecked: 0 }, again: 0, lines: { done: 0, of: 0, open: [] }, journey: { state: 'never' } };
/** `over`: marked done with nothing since that ended it, or landed. `promises`: how many the work changes. */
function reviewOf(work: WorkFacts, o: { over: boolean; promises: number }): SpecReviewProgress | undefined {
  const { record, copy, wire, check } = work, st = record?.st, gone = wire.source === 'kept';
  if (wire.lost) return;
  if (record?.unread) return { ...NO_REVIEW, state: 'unreadable', unread: { why: record.unread.why } };
  const written = check.state === 'present' || (check.state === 'unreadable' && !!check.tooLong);
  if (st?.plan) return progressOf(st, key, { needed: !!work.needed, gone, summary: written });
  // A report is the check's own only from before there were records: a draft made since says which work it is.
  const before = copy?.was.check || check.state === 'not-kept' ? true : check.state !== 'none' && !work.id;
  if (before) return olderCheck(check.state === 'none' ? { state: 'not-kept' } : check);
  // While its own list is missing nobody can say what a check would be held against.
  if (!work.needed || o.over || wire.keptAt) return;
  return (st && progressOf(st, key, { needed: true, gone, summary: false })) ?? { ...NO_REVIEW, of: o.promises + work.lines.length + 1, lines: { done: 0, of: work.lines.length, open: work.lines.map(line => ({ line, key: '', state: 'never' })) } };
}
/** One line for each worker that wrote a report or recorded a result, and for each report that is nobody's here. */
function teamOf({ wire, record, owners }: WorkFacts): SpecTeamLine[] {
  const by = new Map<string, { name: string; report?: string; promises: Set<string>; results?: Map<string, { said: string; part?: string }[]> }>();
  for (const { key: report, name, promises } of wire.reports) by.set(owners?.get(report) ?? report, { name, report, promises: new Set(promises) });
  for (const r of record?.st?.results ?? []) {
    const who = recordedBy(r.by), one = by.get(who) ?? { name: r.by.name ?? (r.by.role === 'chat' ? 'Chat' : 'Worker'), promises: new Set<string>() };
    by.set(who, one);
    one.results ??= new Map();
    if (!r.promise) continue;
    one.promises.add(r.promise);
    one.results.set(r.promise, [...one.results.get(r.promise) ?? [], r]);
  }
  return [...by.values()].map(({ name, report, promises, results }) => ({ name, ...(report ? { report } : {}), promises: promises.size, ...(results ? { met: [...results.values()].filter(r => metWhole(r as never)).length } : {}) }));
}
const recordedBy = (by: LineBy): string => by.chat && by.worker ? workerOf(by.chat, by.worker) : by.session ?? '';
