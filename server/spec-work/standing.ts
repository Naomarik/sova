// What a record says of a draft as it is now: for each promise, agreed line and the journey whether the version there now
// was reviewed, and beside it how far each difference is. Two facts, never one for the other. Reading writes nothing.
import type { FindingId, FindingRound, FindingState, FindingStanding, GroupStanding, KeptDraft, LedgerLine, MarkCounts, OfficialStanding, PlanGroup, PlanLine, ReviewStanding, ReviewState, SnapshotRow, Standing, Subject, SubjectStanding, SubjectVersion, WorkId } from "../../shared/spec-ledger";
import { JOURNEY } from "../../shared/spec-ledger";
import type { ReviewedCode } from "../session-spec-code";
import { listFaults, parseAgreed } from "../../pi-config/extensions/spec/core/agreed.mjs";
import { some } from "./answers";
import { crossing, planVersion } from "./division";
import { acceptedIn, allOf, decisionAt, decisionsOn, fold, GONE, LANDED, onHeading, type Folded, type FoldedAssign, type FoldedFinding, type FoldedReview, lastOf, roundOf } from "./fold";
import { headingFor, type HeldDraft, type HeldLine, linesOf, officialPromise, sha } from "./held";
import type { Ledger } from "./store";

export interface Now {
  root: string;
  /** null: the draft is gone, or another one has its name. */
  held: HeldDraft | null;
  /** The checkout's folder is there. */
  there: boolean;
  commit: string | null;
  code: ReviewedCode;
  /** The done mark needs these reviews. */
  needed: boolean;
  /** It landed from here, and the done mark would ask for nothing of it. */
  rests?: boolean;
  /** Differences of other works that this draft's records list, with their own record's reading. */
  foreign: ReadonlyMap<FindingId, { work: WorkId; from: Folded }>;
  working(session: string): boolean;
  ended(session: string): boolean;
  /** What landed from here and the draft, refreshed since, no longer changes (landedStill). */
  still?: readonly Still[];
  /** The later work that settled a difference and hasn't landed. */
  unlanded?(f: Folded, x: FoldedFinding): WorkId | undefined;
}

/** A promise that landed and that the draft, refreshed since, no longer changes. */
export interface Still { id: string; rev: string; requires: string[]; row: SnapshotRow }
/** What one is counted, reviewed and divided by. */
export interface Subjects {
  promises: { id: string; rev: string }[];
  lines: HeldLine[];
  /** Given to nobody again. What they were reviewed with, the division and the journey, still rests on them. */
  still?: readonly Still[];
}
/** The agreed lines as last saved, where the draft is there and its list alone is gone, emptied or unreadable. */
export function keptLines(f: Folded, now: Pick<Now, "held" | "root">): HeldLine[] | undefined {
  if (!now.held || now.held.list) return;
  const lines = linesOf(lastOf(f.snapshots, (s) => s.root === now.root && s.list)?.list?.text ?? "");
  return lines.length ? lines : undefined;
}
/** Why the agreed list can't be gone through line by line, each a sentence: an agreed line would go unreviewed and nobody told. */
export function listTrouble(f: Folded, now: Pick<Now, "held" | "root" | "needed">): string[] {
  const { held } = now;
  if (!held) return [];
  if (!held.list) return now.needed || keptLines(f, now) ? ["Its agreed list is gone: put agreed.md back."] : [];
  const list = parseAgreed(held.list.text), there = new Set([...list.lines.map((l) => l.id), ...list.taken]), stood = new Map<string, boolean>();
  for (const s of f.snapshots) if (s.root === now.root && s.list) for (const [id, stands] of savedLines(s.list)) stood.set(id, stands);
  const gone = [...stood].flatMap(([id, stands]) => (stands && !there.has(id) ? [id] : []));
  return [...listFaults(list), ...(gone.length ? [`${some(gone)} ${gone.length > 1 ? "were" : "was"} on the agreed list and ${gone.length > 1 ? "aren't" : "isn't"} any more: put ${gone.length > 1 ? "them" : "it"} back, struck through where another line replaced it.`] : [])];
}
/** The numbers of a saved list, and whether a line with that number stood in it. A saved list never changes. */
const saved = new WeakMap<object, ReadonlyMap<string, boolean>>();
function savedLines(list: { text: string }): ReadonlyMap<string, boolean> {
  let had = saved.get(list);
  if (!had) {
    const at = new Map<string, boolean>();
    for (const l of parseAgreed(list.text).lines) at.set(l.id, !l.replaced || !!at.get(l.id));
    saved.set(list, had = at);
  }
  return had;
}
export function subjectsOf(f: Folded, now: Pick<Now, "held" | "root" | "still">): Subjects {
  const mine = f.snapshots.filter((s) => s.root === now.root);
  // Of one whose promises can't be read, those it was last known to change: its reviews and differences stay to be seen.
  if (now.held) return { promises: now.held.problems.length && !now.held.promises.length ? lastOf(mine, (s) => s.rows)?.rows ?? [] : now.held.promises, lines: keptLines(f, now) ?? now.held.lines, ...(now.still?.length ? { still: now.still } : {}) };
  return { promises: lastOf(mine, (s) => s.rows)?.rows ?? [], lines: linesOf(lastOf(mine, (s) => s.list)?.list?.text ?? "") };
}

export const planOf = (f: Folded, root: string) => lastOf(f.plans, (p) => p.root === root);
/** Of what landed and the draft no longer changes, what this division has in its groups: a refresh alone takes nothing out of it. */
const stillIn = (plan: PlanLine | undefined, still: readonly Still[] = []): readonly Still[] => still.filter((s) => plan?.groups.some((g) => g.promises.includes(s.id)));
export const covers = (plan: PlanLine | undefined, held: HeldDraft | null, still: readonly Still[] = [], lines: readonly HeldLine[] = held?.lines ?? []): boolean => !!plan && !!held && plan.version === planVersion([...held.promises, ...stillIn(plan, still)], lines);
export const crossed = (plan: PlanLine): [string, string][] => crossing(plan.links, plan.groups);

/** Whether only a review Sova gave to its reviewer counts here: the mark needs them, or the work had such a review and landed. */
export const assignedOnly = (f: Folded, needed: boolean): boolean => needed || (f.plans.length > 0 && f.landed.length > 0);

/** An assignment is open until each of its subjects has a review under it, or it was taken back. */
export function openSubjects(f: Folded, a: FoldedAssign): Subject[] {
  if (a.released !== undefined) return [];
  const done = new Set(f.reviews.filter((r) => r.begin.assign === a.line.seq).map((r) => r.begin.subject));
  return a.line.subjects.filter((s) => !done.has(s));
}

export interface Reading { state: ReviewState; current: boolean; outdated?: true; files?: string[]; review?: FoldedReview }
/** Compares each subject's reviews with what is there now. One reading looks at each file once. */
export class Reviewed {
  private readonly read = new Map<Subject, Promise<Reading>>();
  constructor(readonly f: Folded, readonly now: Now, readonly subjects: Subjects) {}

  of(subject: Subject): Promise<Reading> {
    let had = this.read.get(subject);
    if (!had) this.read.set(subject, had = this.look(subject));
    return had;
  }
  /** The version a review of it is held against now; null: there is no such subject. The files are each review's own. */
  async rev(subject: Subject): Promise<string | null> {
    if (subject !== JOURNEY) return (/^A/.test(subject) ? this.subjects.lines : [...this.subjects.promises, ...this.subjects.still ?? []]).find((s) => s.id === subject)?.rev ?? null;
    const on: [string, number | null][] = [];
    // Who is in which group says which links cross them, and those are the journey's to look at.
    const plan = planOf(this.f, this.now.root);
    for (const s of [...this.others(), ...stillIn(plan, this.subjects.still).map((x) => x.id)]) { const r = await this.of(s); on.push([s, r.current ? r.review!.line.seq : null]); }
    const groups = plan?.groups.map((g) => [...g.promises, ...g.lines].sort().join()).sort();
    return sha(JSON.stringify(["journey", plan ? [plan.version, groups] : null, on.sort((a, b) => (a[0] < b[0] ? -1 : 1))]));
  }
  others(): Subject[] { return [...this.subjects.promises.map((p) => p.id), ...this.subjects.lines.map((l) => l.id)]; }
  all(): Subject[] { return [...this.others(), JOURNEY]; }
  /** The reviews of it here that may speak for it, newest first, those that Sova gave out before the others. */
  counting(subject: Subject): FoldedReview[] {
    const mine = this.f.reviews.filter((r) => r.begin.subject === subject && r.begin.root === this.now.root).reverse();
    const given = mine.filter((r) => r.assigned);
    return assignedOnly(this.f, this.now.needed) ? given : [...given, ...mine.filter((r) => !r.assigned)];
  }
  private async look(subject: Subject): Promise<Reading> {
    const mine = this.counting(subject);
    if (!mine.length) return { state: "never", current: false };
    if (!this.now.there) return { state: "never", current: false, review: mine[0]! };
    const rev = await this.rev(subject), newest = mine.reduce((a, b) => (b.line.seq > a.line.seq ? b : a));
    // Of the assigned ones only the newest speaks; where none of them is current, so does the newest of the others.
    const speaks = [mine.find((r) => r.assigned), mine.find((r) => !r.assigned)].filter((r): r is FoldedReview => !!r);
    let first: Reading | undefined;
    for (const review of speaks) {
      const got = await this.compare(review, rev);
      if (got.current) return got;
      if (review === newest) first = got;
    }
    return first!;
  }
  private async compare(review: FoldedReview, rev: string | null): Promise<Reading> {
    const { version } = review.begin, { verdict } = review.line, old = { current: false as const, outdated: true as const, review };
    const code = verdict === "unchecked" ? {} : await this.moved(version);
    if (code.unreadable) return { state: "code-unreadable", files: code.unreadable, ...old };
    if (version.rev !== rev) return { state: "words", ...old };
    if (code.changed) return { state: "code", files: code.changed, ...old };
    if (verdict === "unchecked" && version.commit !== this.now.commit) return { state: "never", ...old };
    return { state: verdict, current: true, review };
  }
  /** Which files a version was read with aren't what they were. */
  async moved(version: SubjectVersion): Promise<{ changed?: string[]; unreadable?: string[] }> {
    const files = version.files === undefined ? {} : this.f.files.get(version.files) ?? {}, changed: string[] = [], unreadable: string[] = [];
    for (const [file, was] of Object.entries(files)) {
      try { if (await this.now.code.file(this.now.root, file) !== was) changed.push(file); } catch { unreadable.push(file); }
    }
    return { ...(changed.length ? { changed } : {}), ...(unreadable.length ? { unreadable } : {}) };
  }
}

export const isChoice = (x: FoldedFinding) => x.finding.kind === "choice";
/** How far it is, in the round it is in. `decisions`: those on the promises' records, now or in any snapshot. */
export function stateOf(x: FoldedFinding, f: Folded, decisions: ReadonlySet<string> = f.decisions): FindingState {
  const r = roundOf(x), asked = x.rounds.some((y) => y.asked || y.answer);
  if (r.ended?.mistaken) return "settled-mistake";
  if (r.ended?.settled) return asked ? "settled-changed" : "settled-before";
  if (acceptedIn(x, decisions)) return "settled-accepted";
  // An answer given after a fix is about what the fix made of it.
  const mending = Math.max(r.sent?.seq ?? 0, r.fixed?.seq ?? 0);
  if (mending > (r.answer?.seq ?? 0)) return (r.fixed?.seq ?? 0) > (r.sent?.seq ?? 0) ? "changed" : "changing";
  if (r.answer) return !r.answer.released ? "waiting" : r.answer.choice === "accept" ? "accepted" : "to-change";
  if (x.lastStep?.step === "dropped") return "dropped";
  return x.rounds.at(-2)?.ended?.settled === false ? "still" : r.asked ? "asked" : "found";
}
/** What is kept there has no record to stand on: its area has no heading yet. */
export const lacksHeading = (held: HeldDraft | null, home: string): boolean => !!held && !held.open.has(home) && !headingFor(held, home).there;
export const settled = (s: FindingState) => s.startsWith("settled");

function findingStanding(x: FoldedFinding, f: Folded, work: WorkId, own: WorkId, now: Now, decisions: ReadonlySet<string>): FindingStanding {
  const state = stateOf(x, f, decisions), open = !settled(state) && !isChoice(x), { home } = x.finding;
  const later = settled(state) ? now.unlanded?.(f, x) : undefined, before = !!home && [...(now.held?.openBefore.values() ?? [])].some((ids) => ids.includes(x.finding.id));
  return {
    ...x.finding, work, subject: x.subject, state, open, listed: !isChoice(x) && !!home && (work === own && open || before && !carried(x, work, own, now, state)),
    ...(later && later !== own ? { unlanded: true as const } : {}), ...(open && work === own && home && lacksHeading(now.held, home) ? { noHeading: true as const } : {}),
    ...(open && x.lastStep?.step === "dropped" ? { dropped: true as const } : {}), round: roundOf(x).n, rounds: x.rounds, at: x.at, by: x.by,
  };
}
/** This very draft has what settled it: the change that was reviewed, or the decision on the record. */
export function carried(x: FoldedFinding, work: WorkId, own: WorkId, now: Pick<Now, "held" | "root">, state: FindingState): boolean {
  if (!settled(state)) return false;
  if (state !== "settled-accepted") return x.settledAt?.root === now.root && (x.settledAt.work ?? work) === own;
  const { decision } = roundOf(x).answer!, { home } = x.finding, at = now.held?.promises.find((p) => p.id === home);
  // On a heading the released answer settles it, whatever draft is asked.
  if (onHeading(x) || (now.held && !now.held.open.has(home!))) return true;
  return at ? at.change === "removed" || (!!decision && at.decisions.includes(decision)) : work === own;
}

/** Its promise isn't in this draft's spec any more. Only the draft of its own work says so, or one that lists the difference
 * all the same, on a heading: any other may never have had that promise. */
export const goneFrom = (held: HeldDraft, { finding: { id, home } }: FoldedFinding, own: boolean): boolean =>
  !!home && !held.open.has(home) && (own || [...held.open.values(), ...held.openBefore.values()].some((ids) => ids.includes(id)));
/** `own`: the draft is of this very work. The decisions on this record's promises: as the draft has them now, as last seen in its other checkouts, and those that
 * landed. A difference whose promise isn't there any more stands where no decision goes. */
export const decisionsWith = (f: Folded, held: HeldDraft | null, own: boolean): ReadonlySet<string> => {
  // Of work that landed, a decision written since and thrown away with the draft is on no record.
  if (!held) return f.landed.length ? f.decided.get(LANDED) ?? new Set() : f.decisions;
  const gone = [...f.findings.values()].flatMap((x) => (goneFrom(held, x, own) ? [decisionAt(x.finding.home, GONE)] : []));
  return allOf([...[...f.decided].filter(([at]) => at !== held.root).map(([, d]) => d), decisionsOn(held.promises), new Set(gone)]);
};

/** Whether a promise's or a line's review is shown this difference: it is about it, whatever work found it. */
function about(x: FoldedFinding, subject: Subject, listed: readonly FindingId[], own: boolean): boolean {
  const { finding } = x;
  if (listed.includes(finding.id)) return true;
  if (!own) return false;
  return x.subject === subject || finding.home === subject || finding.line === subject || finding.about === subject || finding.with === subject;
}

/** One difference, and whether this very work found it. */
export interface Named { x: FoldedFinding; own: boolean }
/** Whose reviews are shown it: every subject it is about. One that none of them is about any more, since its promise is as
 * it was before or its line was replaced, is the journey's, so that somebody can always end it. */
export function shownTo({ x, own }: Named, held: HeldDraft | null, others: readonly Subject[]): Subject[] {
  const at = others.filter((s) => about(x, s, held?.open.get(s) ?? [], own));
  return !at.length || (own && x.subject === JOURNEY) ? [...at, JOURNEY] : at;
}

/** What each record listed when this work last landed from this folder. */
export const landedLists = (f: Folded, root: string): Record<string, FindingId[]> | undefined => lastOf(f.landed, (l) => l.root === root)?.open;

export async function standingOf(ledger: Ledger, now: Now): Promise<Standing> {
  const f = fold(ledger.lines), { work } = ledger.header, subjects = subjectsOf(f, now), reviewed = new Reviewed(f, now, subjects);
  const plan = planOf(f, now.root), only = assignedOnly(f, now.needed), decisions = decisionsWith(f, now.held, true);
  const findings = [
    ...[...f.findings.values()].map((x) => findingStanding(x, f, work, work, now, decisions)),
    ...[...now.foreign].flatMap(([id, at]) => { const x = at.from.findings.get(id); return x ? [findingStanding(x, at.from, at.work, work, now, decisionsWith(at.from, now.held, false))] : []; }),
  ];
  const byId = new Map(findings.map((x) => [x.id, x])), kindOf = (s: Subject) => (s === JOURNEY ? "journey" : /^A/.test(s) ? "line" : "promise");
  const place = new Map(plan?.groups.flatMap((g) => [...g.promises, ...g.lines].map((s) => [s, g.g] as const)) ?? []);
  // With the draft gone, what its records listed is what its landing says they did.
  const lists = now.held ? undefined : landedLists(f, now.root);
  const standingFor = async (subject: Subject): Promise<SubjectStanding> => {
    const got = await reviewed.of(subject), listed = (now.held ? now.held.open.get(subject) : lists?.[subject]) ?? [];
    const reviews = reviewsOf(f, now, subject, only);
    const said = got.current && got.state === "differs" ? [...got.review!.line.found.map((x) => x.id), ...got.review!.line.still.map((x) => x.find)].map((id) => byId.get(id)) : [];
    return {
      subject, kind: kindOf(subject), state: got.state, current: got.current, ...(got.outdated ? { outdated: true as const } : {}), ...(got.files ? { files: got.files } : {}), reviews,
      ...(said.length && said.every((x) => x && settled(x.state)) ? { settledSince: true as const } : {}),
      open: findings.filter((x) => x.open && (x.work === work ? x.subject === subject || x.home === subject || x.line === subject : listed.includes(x.id))).map((x) => x.id),
      ...(place.has(subject) ? { group: place.get(subject)! } : {}),
    };
  };
  const all: SubjectStanding[] = [];
  for (const subject of reviewed.all()) all.push(await standingFor(subject));
  const still: NonNullable<Standing["still"]> = [];
  for (const { id, row } of subjects.still ?? []) still.push({ row, standing: await standingFor(id) });
  const promises = all.filter((s) => s.kind === "promise" && s.current), journey = all.at(-1)!;
  // One whose review named what was mended since, or was none, is owed another, though its version is the one that was read.
  const owed = await owedAnew(reviewed, [
    ...[...f.findings.values()].map((x) => ({ x, own: true })), ...[...now.foreign].flatMap(([id, at]) => { const x = at.from.findings.get(id); return x ? [{ x, own: false }] : []; }),
  ], work), waits = await awaited(reviewed, owed), again = new Set([...all.filter((s) => s.outdated).map((s) => s.subject), ...owed.keys()]);
  const crossing = plan ? crossed(plan) : [], checked = journey.current ? (await reviewed.of(JOURNEY)).review!.line.links ?? [] : [];
  const completed = completedAt(ledger.lines, now.root), mark = markStanding(f, now);
  // As the reviews that stand have it: one reported again in a later review of the same subject is the same choice.
  let choices = 0;
  for (const s of all) if (s.current) choices += (await reviewed.of(s.subject)).review!.line.found.filter((x) => x.kind === "choice").length;
  // Of the promises here, as their rows say it; of their areas' headings, which have no row, only one that nobody here has a record of.
  const changes = new Set(subjects.promises.map((p) => p.id)), areas = now.held && new Set([...changes].map(now.held.areaOf)), earlier = new Set<FindingId>();
  for (const [at, ids] of now.held ? now.held.open : Object.entries(lists ?? {})) for (const id of ids) {
    const x = byId.get(id);
    if (changes.has(at) ? !x || (x.work !== work && x.open) : !x && (!areas || areas.has(at))) earlier.add(id);
  }
  const landing = now.rests ? landingOf(reviewed, only, work, findings, earlier.size, mark.mark) : undefined;
  return {
    work, root: now.root, draft: ledger.header.draft, upto: f.upto, needed: now.needed, ...(now.rests ? { rests: true as const } : {}), ...(landing ? { landing } : {}), ...(ledger.newer ? { newer: true as const } : {}),
    ...(plan ? { plan: { ...plan, covers: !now.held || covers(plan, now.held, subjects.still, subjects.lines) } } : {}),
    ...(still.length ? { still } : {}),
    groups: plan?.groups.map((g) => groupStanding(f, g, subjects, waits, now)) ?? [],
    subjects: plan ? all : all.filter((s) => s.kind === "promise" && (s.reviews.length || s.open.length || f.results.some((r) => r.promise === s.subject) || f.intents.some((r) => r.promise === s.subject))),
    links: { of: crossing, checked: crossing.filter(([a, b]) => checked.some(([c, d]) => a === c && b === d)).length },
    findings, results: f.results.filter((r) => r.root === now.root).map(({ root: _, ...r }) => r), questions: f.questions,
    reasons: f.intents.filter((i) => i.root === now.root).map((i) => ({ promise: i.promise, ...(i.pin ? { pin: i.pin } : {}), ...(i.authored ? { authored: true as const } : {}), why: i.why, seq: i.seq, at: i.at, by: i.by })),
    earlier: [...earlier], counts: {
      matches: promises.filter((s) => s.state === "matches").length, differs: promises.filter((s) => s.state === "differs").length, unchecked: promises.filter((s) => s.state === "unchecked").length,
      ...restOf(all, findings, work, choices, earlier.size), done: all.length - waits.size, of: all.length, again: again.size,
    },
    ...(completed ? { completed } : {}), ...mark, landed: f.landed,
    missing: missingOf(f, now, all.filter((s) => waits.has(s.subject)), plan, owed, subjects.still),
  };
}
/** What was there when it last landed from here, or was marked done again after that, by the newest snapshots before, and what
 * each had been reviewed to. A done mark that stood then says that all it covered was reviewed: an agreed line added since and
 * landed with it, as an accepted answer adds one, is shown without a review and is no part of that count, nor does it put the
 * journey out of date.
 * Nothing where no review was divided by then, or nobody saved what there was. */
function landingOf(reviewed: Reviewed, only: boolean, work: WorkId, findings: readonly FindingStanding[], earlier: number, mark: Standing["mark"]): Standing["landing"] {
  const { f, now } = reviewed, marked = mark?.counts && !mark.ended ? mark : undefined, at = Math.max(lastOf(f.landed, (l) => l.root === now.root)?.seq ?? 0, marked?.seq ?? 0), then = <T extends { root: string; seq: number }>(of: readonly T[], is: (x: T) => unknown = () => true) => lastOf(of, (x) => x.root === now.root && x.seq < at && !!is(x));
  const plan = then(f.plans), rows = then(f.snapshots, (s) => s.rows)?.rows;
  if (!plan || !rows) return;
  const lines = linesOf(then(f.snapshots, (s) => s.list)?.list?.text ?? ""), revs = new Map([...rows, ...lines].map((x) => [x.id, x.rev])), stands = new Map(findings.map((x) => [x.id, x]));
  const subjects: SubjectStanding[] = [], read: FoldedReview[] = [];
  const over = ({ line }: FoldedReview) => { const said = line.verdict === "differs" ? [...line.found.map((x) => x.id), ...line.still.map((x) => x.find)].map((id) => stands.get(id)) : []; return said.length && said.every((x) => x && settled(x.state)) ? { settledSince: true as const } : {}; };
  for (const subject of [...revs.keys(), JOURNEY]) {
    const review = reviewed.counting(subject).find((r) => r.line.seq < at), others = subject === JOURNEY && !marked && (read.length < revs.size || read.some((r) => r.line.seq > (review?.line.seq ?? 0)));
    const current = !!review && !others && (subject === JOURNEY || review.begin.version.rev === revs.get(subject));
    if (current) read.push(review);
    subjects.push({ subject, kind: subject === JOURNEY ? "journey" : revs.has(subject) && lines.some((l) => l.id === subject) ? "line" : "promise", state: current ? review.line.verdict : review ? "words" : "never", current, ...(review && !current ? { outdated: true as const } : {}),
      reviews: reviewsOf(f, now, subject, only).filter((r) => r.seq < at), ...(current ? over(review) : {}), open: [] });
  }
  const added = new Set(marked ? lines.filter((l) => !subjects.some((s) => s.subject === l.id && s.current)).map((l) => l.id) : []), waits = new Set(subjects.filter((s) => !s.current && !added.has(s.subject)).map((s) => s.subject)), links = crossed(plan), checked = subjects.at(-1)!.current ? read.at(-1)!.line.links ?? [] : [], n = (v: string) => subjects.filter((s) => s.kind === "promise" && s.current && s.state === v).length;
  const came: MarkCounts = marked?.counts ?? { matches: n("matches"), differs: n("differs"), unchecked: n("unchecked"), ...restOf(subjects, findings, work, read.reduce((k, r) => k + r.line.found.filter((x) => x.kind === "choice").length, 0), earlier) };
  // A line it landed with no review for shows one made of those words since; what had landed reviewed is counted without it.
  const since = (s: SubjectStanding): SubjectStanding => {
    const r = s.kind === "line" && !s.current ? reviewed.counting(s.subject).find((x) => x.begin.version.rev === revs.get(s.subject)) : undefined;
    return r ? { subject: s.subject, kind: "line", state: r.line.verdict, current: true, reviews: reviewsOf(f, now, s.subject, only), ...over(r), open: [] } : s;
  };
  return { subjects: subjects.map(since), groups: plan.groups.map((g) => { const { waits: _w, ...shown } = groupStanding(f, g, { promises: rows, lines }, waits, now); return shown; }),
    links: { of: links, checked: links.filter(([a, b]) => checked.some(([c, d]) => a === c && b === d)).length }, counts: { ...came, done: subjects.length - added.size - waits.size, of: subjects.length - added.size, again: 0 } };
}
/** What a review came to beside its promises' results: of the differences, this very work's alone, as the Spec tab lists them. */
function restOf(all: readonly SubjectStanding[], findings: readonly FindingStanding[], work: WorkId, choices: number, earlier: number): Omit<MarkCounts, "matches" | "differs" | "unchecked"> {
  // One of an earlier work that a promise here still lists is told of on that promise and counted apart; it is no finding about this work.
  const ours = findings.filter((x) => x.work === work && x.kind !== "choice"), open = ours.filter((x) => x.open), lines = all.filter((s) => s.kind === "line" && s.state === "unchecked").length;
  return {
    open: open.length, ...(earlier ? { earlier } : {}), ...(!ours.length && !choices && !earlier && all.every((s) => s.current && s.state === "matches") ? { all: true as const } : {}), ...(ours.some((x) => !x.open) ? { settled: true as const } : {}),
    ...(open.some((x) => x.kind === "stale") ? { stale: true as const } : {}), ...(choices ? { choices } : {}), ...(lines ? { lines } : {}), ...(all.at(-1)!.state === "unchecked" ? { journey: true as const } : {}),
  };
}
/** A chat's own reviews of official promises, in one checkout. */
export async function officialOf(ledger: Ledger, now: Now): Promise<OfficialStanding> {
  const f = fold(ledger.lines), work = ledger.header.work, ids = [...new Set(f.reviews.filter((r) => r.begin.root === now.root).map((r) => r.begin.subject))];
  const promises = !now.there ? [] : ids.flatMap((id) => { const p = officialPromise(now.root, id); return p ? [p] : []; });
  const reviewed = new Reviewed(f, now, { promises, lines: [] }), findings = [...f.findings.values()].filter((x) => x.root === now.root).map((x) => findingStanding(x, f, work, work, now, f.decisions));
  const subjects: SubjectStanding[] = [];
  for (const subject of ids) {
    const got = await reviewed.of(subject);
    subjects.push({ subject, kind: "promise", state: got.state, current: got.current, ...(got.outdated ? { outdated: true } : {}), ...(got.files ? { files: got.files } : {}), reviews: reviewsOf(f, now, subject, false), open: findings.filter((x) => x.open && x.subject === subject).map((x) => x.id) });
  }
  return { root: now.root, upto: f.upto, subjects, findings };
}
const reviewsOf = (f: Folded, now: Now, subject: Subject, only: boolean): ReviewStanding[] =>
  f.reviews.filter((r) => r.begin.subject === subject && r.begin.root === now.root).reverse().map((r) => ({
    seq: r.line.seq, at: r.line.at, by: r.line.by, subject, counts: r.assigned || !only, verdict: r.line.verdict, ...(r.line.why ? { why: r.line.why } : {}), tried: r.line.tried,
    version: r.begin.version, found: r.line.found.map((x) => x.id), still: r.line.still, settled: r.line.settled, ...(r.line.links ? { links: r.line.links } : {}),
  }));

/** What is owed a review though its version may be the one that was read, and why: a difference was mended, or found by mistake,
 * that the review which speaks for it named, else that would go on saying what is no longer so; or one nobody has looked at
 * since its fix. What another work did is for that work's reviewers. */
export async function owedAnew(reviewed: Reviewed, all: readonly Named[], work: WorkId): Promise<Map<Subject, string>> {
  const here = (own: boolean, by: WorkId | undefined) => (own ? by === undefined || by === work : by === work);
  const out = new Map<Subject, string>(), byId = new Map(all.map((k) => [k.x.finding.id, k])), waits = new Map<Subject, Named[]>();
  for (const k of all) {
    const r = roundOf(k.x);
    // An answer given after the fix is about what the fix made of it.
    if (!r.fixed || !here(k.own, r.fixed.work) || r.ended || (r.answer?.seq ?? 0) > r.fixed.seq) continue;
    const at = shownTo(k, reviewed.now.held, reviewed.others()), s = k.own && at.includes(k.x.subject) ? k.x.subject : at[0]!;
    waits.set(s, [...(waits.get(s) ?? []), k]);
  }
  for (const s of reviewed.all()) {
    const r = (await reviewed.of(s)).review;
    if (!r) continue;
    // One it named though begin didn't show it is as it was then: in that round, with no fix in it.
    const saw = new Map<string, FindingRound & { fix?: number }>([...r.line.still, ...r.begin.saw].map((x) => [x.find, x]));
    // By its round and that round's fix, both of the difference's own record: another work's lines are counted apart.
    const later = (k: Named | undefined) => { const seen = k && saw.get(k.x.finding.id); return !!k?.x.rounds.some((y) => y.fixed && here(k.own, y.fixed.work) && (!seen || y.n > seen.round || (y.n === seen.round && y.fixed.seq !== seen.fix))); };
    // A review names only what wasn't ended when it was made: one that ended as a mistake did so since.
    const never = (k: Named | undefined) => { const e = k && roundOf(k.x).ended; return !!k && !!e?.mistaken && here(k.own, e.work); };
    const named = [...r.line.found.map((x) => x.id), ...[...r.line.still, ...r.line.settled, ...r.line.mistaken ?? []].map((x) => x.find)];
    if (named.some((id) => later(byId.get(id))) || waits.get(s)?.some(later)) out.set(s, "a difference on it was fixed");
    else if ([...r.line.found.map((x) => x.id), ...r.line.still.map((x) => x.find)].some((id) => never(byId.get(id)))) out.set(s, "a difference it names was found by mistake");
  }
  return out;
}

/** What has no result that counts for what is there now: what the done mark waits for and, but for the journey, what the last
 * part waits for. What landed and the draft no longer changes is none of it: nobody is given that again. */
export async function awaited(reviewed: Reviewed, owed: ReadonlyMap<Subject, string>): Promise<Set<Subject>> {
  const out = new Set<Subject>();
  for (const s of reviewed.all()) if (owed.has(s) || !(await reviewed.of(s)).current) out.add(s);
  return out;
}

function groupStanding(f: Folded, g: PlanGroup, subjects: Subjects, waits: ReadonlySet<Subject>, now: Now): GroupStanding {
  const mine = [...f.assigns.values()].filter((a) => a.line.root === now.root && "g" in a.line.job && a.line.job.g === g.g);
  const who = new Map<string, FoldedAssign[]>();
  for (const a of mine) { const had = who.get(a.line.to) ?? []; who.delete(a.line.to); who.set(a.line.to, [...had, a]); }
  const reviewers = [...who].map(([session, given]) => ({ session, name: given.at(-1)!.line.by.name ?? "Reviewer", holds: given.some((a) => openSubjects(f, a).length > 0), working: now.working(session), ended: now.ended(session) }));
  const has = subjects.promises.flatMap((p) => (g.promises.includes(p.id) ? [p.id] : [])), left = [...has, ...g.lines].some((s) => waits.has(s));
  return {
    g: g.g, promises: has.length, reviewed: has.filter((s) => !waits.has(s)).length, ...(g.area ? { area: g.area } : {}), ...(g.tooLarge ? { tooLarge: g.tooLarge } : {}),
    ...(left && !reviewers.some((r) => r.holds && !r.ended) ? { waits: true as const } : {}), reviewers,
  };
}

/** The last time everything had a result: the journey is given out only then, so its newest review says when. */
const completions = new WeakMap<readonly LedgerLine[], Map<string, Standing["completed"]>>();
function completedAt(lines: readonly LedgerLine[], root: string): Standing["completed"] {
  let had = completions.get(lines);
  if (!had) completions.set(lines, had = new Map());
  if (had.has(root)) return had.get(root);
  const f = fold(lines), last = lastOf(f.reviews, (r) => r.assigned && r.begin.root === root && r.begin.subject === JOURNEY);
  const out = last && { seq: last.line.seq, at: last.line.at, counts: countsAt(lines.slice(0, last.line.seq - 1), root) };
  had.set(root, out);
  return out;
}
function countsAt(lines: readonly LedgerLine[], root: string): MarkCounts {
  const f = fold(lines), promises = new Set(planOf(f, root)?.groups.flatMap((g) => g.promises)), said = new Map<Subject, string>();
  for (const r of f.reviews) if (r.assigned && r.begin.root === root && promises.has(r.begin.subject)) said.set(r.begin.subject, r.line.verdict);
  const n = (v: string) => [...said.values()].filter((x) => x === v).length;
  return { matches: n("matches"), differs: n("differs"), unchecked: n("unchecked"), open: [...f.findings.values()].filter((x) => !isChoice(x) && !settled(stateOf(x, f))).length };
}

function markStanding(f: Folded, now: Now): Pick<Standing, "mark" | "markTaken"> {
  const here = new Set(f.marks.filter((m) => m.root === now.root).map((m) => m.id)), undone = new Set(f.unmarks.filter((u) => u.why === "undone").map((u) => u.mark));
  // One the chat took back leaves none, not an earlier one; one that never came to be leaves the one before it.
  const back = lastOf(f.unmarks, (u) => u.why === "taken-back" && here.has(u.mark)), since = back?.seq ?? 0;
  const done = lastOf(f.marks, (m) => m.step === "complete" && m.root === now.root && m.seq > since && !undone.has(m.id));
  if (!done) return back ? { markTaken: { at: back.at } } : {};
  const mine = f.marks.filter((m) => m.id === done.id && m.step === "prepared");
  const { step: _, ...prepared } = mine.find((m) => m.draft === now.held?.draft) ?? mine.at(-1) ?? done, reply = f.replies.get(done.seq);
  const ended = lastOf(f.unmarks, (u) => u.mark === done.id)?.why ?? (now.held && prepared.revs && markChanges(prepared.revs, now.held).length ? "promise-changed" : undefined);
  return { mark: { ...prepared, step: "complete", seq: done.seq, at: done.at, by: done.by, ...(reply ? { reply } : {}), ...(ended === "new-commit" || ended === "promise-changed" ? { ended } : {}) } };
}
/** The promises that aren't what they were at the mark, with those the draft has gained or no longer changes. */
export function markChanges(revs: Record<string, string>, held: HeldDraft): string[] {
  const now = new Map(held.promises.map((p) => [p.id, p.rev]));
  return [...new Set([...Object.keys(revs), ...now.keys()])].filter((id) => revs[id] !== now.get(id));
}

const inSentence = (s: string) => `${/^A\d/.test(s) ? s[0] : s[0]!.toLowerCase()}${s.slice(1).replace(/\.$/, "")}`;
const WHY: Record<ReviewState, string> = {
  never: "no review yet", words: "its words changed since its review", code: "its code changed since its review", "code-unreadable": "a file its review read can't be read now",
  matches: "", differs: "", unchecked: "",
};
function missingOf(f: Folded, now: Now, waits: readonly SubjectStanding[], plan: PlanLine | undefined, owed: ReadonlyMap<Subject, string>, still?: readonly Still[]): Standing["missing"] {
  if (!now.held) return [{ why: "the draft isn't there" }];
  const broken = [...now.held.problems, ...(now.held.listUnread ? [`agreed.md: ${now.held.listUnread}`] : [])];
  if (broken.length) return broken.map((why) => ({ why: `the draft can't be read whole: ${why}` }));
  const list = listTrouble(f, now);
  if (list.length) return list.map((why) => ({ why: inSentence(why) }));
  if (!plan) return [{ why: "the review isn't divided yet: call plan" }];
  if (!covers(plan, now.held, still)) return [{ why: "the division no longer covers what the draft holds: call plan again" }];
  if (!plan.settled) return [{ why: "the review's coordinator hasn't settled the division" }];
  return waits.map((s) => ({
    subject: s.subject,
    why: s.current ? `${owed.get(s.subject)}, and it wasn't reviewed again: call spec_review with op "again"` : s.subject === JOURNEY ? (s.outdated ? "the journey: what it was reviewed on has changed" : "the journey as a whole: no review yet")
      : s.state === "never" && s.outdated ? "it couldn't be checked at an earlier commit"
      : s.state === "never" && s.reviews.length ? "only a review that doesn't count" : WHY[s.state],
  }));
}

/** What the draft held, by the newest snapshots of it here. */
export function keptOf(f: Folded, root: string): KeptDraft | null {
  const mine = f.snapshots.filter((s) => s.root === root);
  if (!mine.length) return null;
  const list = lastOf(mine, (s) => s.list), rows = lastOf(mine, (s) => s.rows), beside = mine.flatMap((s) => (s.beside ? [s.beside] : []));
  return {
    ...(list ? { list: { ...list.list!, at: list.at } } : {}), ...(rows ? { rows: { rows: rows.rows!, at: rows.at } } : {}),
    was: {
      firstWording: beside.some((b) => b.firstWording), division: beside.some((b) => b.division), summary: beside.some((b) => b.summary),
      reports: Math.max(0, ...beside.map((b) => b.reports)), promises: mine.some((s) => !!s.rows?.length),
    },
  };
}
