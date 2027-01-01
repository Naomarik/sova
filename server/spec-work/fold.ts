// What a record's lines add up to, read once from first to last. Pure: the same lines give the same answer, and nothing
// here looks at a draft, a clock or a process.
import type { AnswerItem, FindingId, FindingRound, Finding, LandedLine, LedgerLine, LineBy, LineOf, QuestionStanding, ResultStanding, RoundStanding, Subject, WorkId } from "../../shared/spec-ledger";
import type { HeldDraft } from "./held";

export interface FoldedFinding {
  finding: Finding;
  subject: Subject;
  root: string;
  seq: number;
  at: string;
  by: LineBy;
  rounds: RoundStanding[];
  /** The newest of its question's steps, whatever the round. */
  lastStep?: { step: AnswerItem["step"]; seq: number; source: AnswerItem["source"] };
  /** Every decision id an answer to it ever had. */
  decided: Set<string>;
  /** The line that says a follow-up's draft has the accepting decision. */
  acceptedThere?: number;
  /** What settled it: a review's checkout, or that of the draft with the decision, and the work it is of when it isn't this one. */
  settledAt?: { root: string; seq: number; work?: WorkId };
}
export interface FoldedAssign { line: LineOf<"assign">; released?: number }
export interface FoldedReview { line: LineOf<"review">; begin: LineOf<"begin">; assigned: boolean }
export interface Folded {
  plans: LineOf<"plan">[];
  assigns: Map<number, FoldedAssign>;
  begins: Map<number, LineOf<"begin">>;
  /** The begin each review answered. */
  reported: Map<number, number>;
  reviews: FoldedReview[];
  agains: LineOf<"again">[];
  looks: LineOf<"look">[];
  files: Map<string, Record<string, string | null>>;
  findings: Map<FindingId, FoldedFinding>;
  resultLines: LineOf<"result">[];
  results: (ResultStanding & { root: string })[];
  questions: QuestionStanding[];
  /** Every question ever asked, and how the ended ones ended. */
  asked: Map<string, QuestionStanding & { ended?: LineOf<"ask-end"> }>;
  intents: LineOf<"intent">[];
  card?: LineOf<"card">;
  marks: LineOf<"mark">[];
  unmarks: LineOf<"unmark">[];
  replies: Map<number, { session: string; entry: string }>;
  landed: LineOf<"landed">[];
  /** "<work> <seq>" of each line of another work that this record was told of. */
  told: Set<string>;
  /** What other works did to differences of this one, by line. */
  from: Map<number, LineOf<"from">>;
  snapshots: LineOf<"snapshot">[];
  /** "§id dec_…": the decisions on the promises' records, and "§id *" where the draft removes the promise. By checkout, as
   * the newest snapshot there saw it, and under LANDED those on a version that landed. */
  decided: Map<string, ReadonlySet<string>>;
  /** All of them. */
  decisions: ReadonlySet<string>;
  upto: number;
}

export function lastOf<T>(list: readonly T[], is: (x: T) => unknown): T | undefined {
  for (let i = list.length - 1; i >= 0; i--) if (is(list[i]!)) return list[i];
}
export const roundOf = (f: FoldedFinding): RoundStanding => f.rounds.at(-1)!;
/** The user ever answered it, in whatever round and whatever became of the answer. */
export const wasAnswered = (f: FoldedFinding): boolean => f.decided.size > 0;
export const decisionAt = (home: string | undefined, decision: string | undefined) => `${home} ${decision}`;
/** In a decision's place: the draft removes the promise, so none can go there any more. */
export const GONE = "*";
export const LANDED = "";
export const decisionsOn = (rows: readonly { id: string; change: string; decisions?: readonly string[] }[]): Set<string> =>
  new Set(rows.flatMap((p) => (p.change === "removed" ? [GONE] : p.decisions ?? []).map((d) => decisionAt(p.id, d))));
export const allOf = (sets: Iterable<ReadonlySet<string>>): Set<string> => new Set([...sets].flatMap((s) => [...s]));
/** It is kept where no decision goes. */
export const onHeading = ({ finding }: Pick<FoldedFinding, "finding">): boolean => !finding.home || !!finding.undecided;
/** The answer is an accept the user released, and its decision is on the record it belongs on, here or (`there`) in a follow-up. */
export function acceptedIn(f: FoldedFinding, decisions: ReadonlySet<string>, there = f.acceptedThere !== undefined): boolean {
  const { answer } = roundOf(f);
  if (answer?.choice !== "accept" || !answer.released) return false;
  return there || onHeading(f) || decisions.has(decisionAt(f.finding.home, GONE)) || (!!answer.decision && decisions.has(decisionAt(f.finding.home, answer.decision)));
}

/** Whether a landing from this folder on a work's record names the very version of a promise that `pin` does: its words and its
 * record, but for its open list. The one rule for a promise that landed. */
export const landedAs = (landed: readonly LandedLine[], root: string, id: string, pin: string | undefined): boolean => !!pin && landed.some((l) => l.root === root && l.pins[id] === pin);
/** The same of all that a draft changes, as it is now. One that changes nothing has landed where a landing from there is on record. */
export const draftLanded = (landed: readonly LandedLine[], held: HeldDraft): boolean =>
  !held.problems.length && landed.some((l) => l.root === held.root) && held.promises.every((p) => landedAs(landed, held.root, p.id, p.pin));

const memo = new WeakMap<readonly LedgerLine[], Folded>();
export function fold(lines: readonly LedgerLine[]): Folded {
  let had = memo.get(lines);
  if (!had) memo.set(lines, had = foldAll(lines));
  return had;
}

function foldAll(lines: readonly LedgerLine[]): Folded {
  const f: Folded = {
    plans: [], assigns: new Map(), begins: new Map(), reported: new Map(), reviews: [], agains: [], looks: [], files: new Map(), findings: new Map(), resultLines: [], results: [], questions: [], asked: new Map(),
    intents: [], marks: [], unmarks: [], replies: new Map(), landed: [], told: new Set(), from: new Map(), snapshots: [], decided: new Map(), decisions: new Set(), upto: lines.at(-1)?.seq ?? 1,
  };
  const next = (x: FoldedFinding, line: LedgerLine) => { const r: RoundStanding = { n: x.rounds.length + 1, began: { seq: line.seq, at: line.at } }; x.rounds.push(r); delete x.settledAt; delete x.acceptedThere; return r; };
  const current = ({ find, round }: FindingRound) => { const x = f.findings.get(find); return x && roundOf(x).n === round && !roundOf(x).ended ? { x, r: roundOf(x) } : undefined; };
  const settle = (line: LedgerLine, at: FindingRound, root: string, work?: WorkId) => {
    const got = current(at);
    if (!got) return;
    got.r.ended = { seq: line.seq, at: line.at, by: line.by, ...(work ? { work } : {}), settled: true, ...("why" in line && typeof line.why === "string" ? { why: line.why } : {}) };
    got.x.settledAt = { root, seq: line.seq, ...(work ? { work } : {}) };
  };
  const stays = (line: LedgerLine, at: FindingRound) => {
    const got = current(at);
    // With nothing mended since, saying it again changes nothing.
    if (!got?.r.fixed) return;
    got.r.ended = { seq: line.seq, at: line.at, by: line.by, settled: false, ...("why" in line && typeof line.why === "string" ? { why: line.why } : {}) };
    next(got.x, line);
  };
  const never = (line: LedgerLine, at: FindingRound & { why: string }, root: string, work?: WorkId) => {
    const got = current(at);
    // Once the user has answered it, in whatever round, it is theirs to end.
    if (!got || wasAnswered(got.x)) return;
    got.r.ended = { seq: line.seq, at: line.at, by: line.by, ...(work ? { work } : {}), settled: true, mistaken: true, why: at.why };
    got.x.settledAt = { root, seq: line.seq, ...(work ? { work } : {}) };
  };
  const fixed = (line: LedgerLine, at: FindingRound) => { const got = current(at); if (got) got.r.fixed = { seq: line.seq, at: line.at, by: line.by, ...(line.kind === "from" ? { work: line.work } : {}) }; };

  // Those of the very versions a landing names: a decision written since is on no default branch.
  const decidedLanded = () => { if (f.landed.length) f.decided.set(LANDED, decisionsOn(f.snapshots.flatMap((s) => (s.rows ?? []).filter((r) => landedAs(f.landed, s.root, r.id, r.pin))))); };

  for (const line of lines) switch (line.kind) {
    case "snapshot":
      f.snapshots.push(line);
      if (line.rows) { f.decided.set(line.root, decisionsOn(line.rows)); decidedLanded(); f.decisions = allOf(f.decided.values()); }
      break;
    case "plan": f.plans.push(line); break;
    case "assign": f.assigns.set(line.seq, { line }); break;
    case "release": { const a = f.assigns.get(line.assign); if (a) a.released ??= line.seq; break; }
    case "again": f.agains.push(line); break;
    case "look": f.looks.push(line); break;
    case "files": f.files.set(line.fh, line.files); break;
    case "begin": f.begins.set(line.seq, line); break;
    case "review": {
      const begin = f.begins.get(line.begin);
      if (!begin) break;
      f.reported.set(line.begin, line.seq);
      f.reviews.push({ line, begin, assigned: begin.assign !== undefined });
      for (const finding of line.found) f.findings.set(finding.id, { finding, subject: begin.subject, root: begin.root, seq: line.seq, at: line.at, by: line.by, decided: new Set(), rounds: [{ n: 1, began: { seq: line.seq, at: line.at } }] });
      if (!line.moves) break;
      for (const at of line.settled) settle(line, at, begin.root);
      for (const at of line.still) stays(line, at);
      for (const at of line.mistaken ?? []) never(line, at, begin.root);
      break;
    }
    case "from":
      f.told.add(`${line.work} ${line.line}`);
      f.from.set(line.seq, line);
      for (const at of line.fixed ?? []) fixed(line, at);
      for (const at of line.settled ?? []) settle(line, at, line.root, line.work);
      for (const at of line.still ?? []) stays(line, at);
      for (const at of line.mistaken ?? []) never(line, at, line.root, line.work);
      for (const at of line.accepted ?? []) { const got = current(at); if (got) { got.x.acceptedThere = line.seq; got.x.settledAt = { root: line.root, seq: line.seq, work: line.work }; } }
      break;
    case "result": {
      f.resultLines.push(line);
      const mine = (r: ResultStanding & { root: string }) => r.by.session === line.by.session && r.root === line.root;
      const named = new Set(line.items.map((i) => i.promise ?? i.line));
      // What it says of a promise now takes the place of all it said of it before.
      f.results = f.results.filter((r) => !(mine(r) && named.has(r.promise ?? r.line)));
      line.items.forEach((item, i) => {
        f.results.push({ ...item, seq: line.seq, at: line.at, by: line.by, root: line.root });
        if (item.said === "stopped" && !item.asked) f.asked.set(`${line.seq}.${i}`, { id: `${line.seq}.${i}`, kind: "stopped", ...(item.promise ? { promise: item.promise } : {}), ...(item.line ? { line: item.line } : {}), text: item.question ?? "", at: line.at, by: line.by });
        // `part` is of the promise; the difference it names is mended either way.
        if (item.fixes && item.said === "met") fixed(line, item.fixes);
      });
      break;
    }
    case "nobody": f.asked.set(`${line.seq}.0`, { id: `${line.seq}.0`, kind: "nobody", promise: line.promise, text: line.why, at: line.at, by: line.by }); break;
    case "ask-end": { const q = f.asked.get(line.ask); if (q) q.ended ??= line; break; }
    case "intent": f.intents.push(line); break;
    case "card": f.card = line; break;
    case "answer": for (const item of line.items) step(line, item); break;
    case "sent":
      for (const s of line.items) { const got = current(s); if (got) got.r.sent = { seq: line.seq, at: line.at, to: s.to, name: s.name }; }
      break;
    case "mark": f.marks.push(line); break;
    case "unmark": f.unmarks.push(line); break;
    case "reply": f.replies.set(line.of, { session: line.session, entry: line.entry }); break;
    case "landed":
      f.landed.push(line);
      decidedLanded();
      break;
    case "open-written": case "removed": break;
  }
  // The message a question came with is known only after it.
  for (const x of f.findings.values()) for (const r of x.rounds) { const reply = r.asked && f.replies.get(r.asked.seq); if (reply) r.asked!.reply = reply; }
  f.questions = [...f.asked.values()].filter((q) => !q.ended).map(({ ended: _, ...q }) => q);
  return f;

  function step(line: LineOf<"answer">, item: AnswerItem): void {
    const x = f.findings.get(item.find);
    if (!x) return;
    let r = roundOf(x);
    const over = !!r.ended || acceptedIn(x, f.decisions);
    // Its question dropped once it is settled changes nothing: there was nothing left to ask.
    if (over && item.step === "dropped") return;
    x.lastStep = { step: item.step, seq: line.seq, source: item.source };
    if (item.step === "given" && item.decision) x.decided.add(item.decision);
    // Asked again while somebody has the change: whoever has it had it for the answer that no longer stands.
    if (over ? item.step === "asked" || item.step === "given" : item.step === "asked" && r.answer && (r.sent || r.fixed)) r = next(x, line);
    const at = { seq: line.seq, at: line.at };
    switch (item.step) {
      case "asked":
        r.asked = { ...at, source: item.source, ...(item.ask ? { ask: item.ask } : {}) };
        delete r.answer;
        delete r.dropped;
        break;
      case "given":
        r.answer = { ...at, choice: item.choice!, ...(item.text !== undefined ? { text: item.text } : {}), ...(item.decision ? { decision: item.decision } : {}), released: false, source: item.source };
        delete r.dropped;
        break;
      case "released":
        if (r.answer && r.answer.decision === item.decision && !r.answer.released) { r.answer.released = true; r.answer.releasedSeq = line.seq; }
        break;
      case "replaced": delete r.answer; break;
      case "dropped":
        r.dropped = { ...at, ...(item.why ? { why: item.why } : {}) };
        delete r.answer;
        break;
    }
  }
}
