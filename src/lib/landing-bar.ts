// The sidebar's landing bar (al_1): every project's merge queue and open release, reduced to ONE bar for the most
// urgent project, its step track, and the detail lines and actions its expansion shows. Pure: no Solid, no DOM. The
// shapes are the queue's (shared/merge-queue.ts) and the release's (shared/release.ts); the store that feeds this is
// lib/landing-bar-store.ts, the drawing components/LandingBar.tsx.
import { heldDryRunLabel } from "./dry-run";
import { approvedAfterWords, heldByWords, heldRemovedWords, UNTIL_LANDS } from "./land-order";
import { WAITING_FOR_USER, entryStateWords, type MergeEntry, type MergeQueueView, type MergeRun, type RunStep } from "../../shared/merge-queue";
import type { ReleaseRecord, ReleaseStep } from "../../shared/release";
import type { LandingQueueCut, LandingReleaseCut } from "../../shared/merge-queue";
import { mins, pausedTitle, short } from "./merge-queue";
import { DECISION_ACTION_LABEL, DECISION_LABEL, openDecision, type DecisionAction } from "./merge-standing";
import { answerAria, answerConfirm, BAR_ANSWERS, entryAnswers, waitingTitle } from "./merge-answers";

// ---- the inputs -----------------------------------------------------------------------------------

/** The queue and release fields the bar reads: a full view (the feed's frames) or the summary read's cut. */
export type { LandingQueueCut, LandingReleaseCut };

/** One project as the bar reads it: its id (for addresses), its main checkout, its name, and the two views. */
export interface LandingProjectInput {
  id: string;
  root: string;
  name: string;
  queue: LandingQueueCut | null;
  release: LandingReleaseCut | null;
}

/** How long a landing, a publish or an opened request stays on the bar. */
export const SHOWN_MS = 60_000;

// ---- the model ------------------------------------------------------------------------------------

export type LandingTone = "accent" | "warn" | "success" | "error";
export type SegmentState = "passed" | "running" | "failed" | "waiting" | "skipped" | "held";
export interface LandingSegment {
  id: string;
  label: string;
  state: SegmentState;
  /** The gating checks segment of a release: how far the queue's run has got (0..1), while it runs. */
  progress?: number;
}
/** What the bar is about, most urgent first (a10). */
export type LandingKind = "release-needs" | "merge-needs" | "release" | "landing" | "paused" | "held" | "done";
const RANK: Record<LandingKind, number> = { "release-needs": 0, "merge-needs": 1, release: 2, landing: 3, paused: 4, held: 4, done: 5 };

/** The one short count at the row's end: "+2", read out as its label ("2 in line", "2 waiting for the release"). */
export interface LandingCount {
  text: string;
  label: string;
}
/** One line of the detail. `mono`: a machine fact (commits, step times). `href`: the line is a link. */
export interface LandingLine {
  text: string;
  mono?: true;
  tone?: LandingTone;
  href?: string;
}
/** The entry an answer acts on: what the routing reads (lib/merge-queue-client sendAnswer). */
export type AnsweredEntry = Pick<MergeEntry, "id" | "branch" | "commit" | "state"> & { decision?: MergeEntry["decision"] };
/** An action in the detail: done in place (Resume Queue, Continue, Retry Step, and a waiting entry's answers after one
    confirm), or a link to the tab that does it. */
export type LandingAction =
  | { kind: "resume"; label: "Resume Queue"; root: string }
  | { kind: "answer"; label: string; answer: DecisionAction; root: string; entry: AnsweredEntry; confirm: { title: string; line: string; confirm: string }; aria: string; primary?: true; /** The words once it went through, when the answer's own words say less (the held line's Remove: who starts next). */ done?: string }
  | { kind: "continue"; label: "Continue"; root: string; release: string; step: string; stepLabel: string }
  | { kind: "retry"; label: "Retry Step"; root: string; release: string; step: string; stepLabel: string }
  | { kind: "link"; label: string; href: string; primary?: true; place?: true; aria?: string };

/** Which wait an answer answers: the entry's decision (a later decision is a new wait), else its state at its commit. */
export const answeredKey = (a: Extract<LandingAction, { kind: "answer" }>): string => `${a.entry.id}:${a.entry.decision?.id ?? `${a.entry.state}@${a.entry.commit}`}`;
/** The actions with every answer to a wait already answered left out: its buttons go at once, before the queue's next
    frame reaches the bar, and stay gone if the detail closes and opens again meanwhile. */
export const withoutAnswered = (actions: LandingAction[], answered: ReadonlySet<string>): LandingAction[] => actions.filter((a) => a.kind !== "answer" || !answered.has(answeredKey(a)));

/** A place to go: a link that only navigates (drawn as a text link on the places row, never a button). */
const place = (label: string, href: string, aria: string): LandingAction => ({ kind: "link", label, href, place: true, aria });
const branchChat = (session: string) => place("Branch Chat", chatIdHref(session), "Open the branch chat");
const checks = (root: string, run: string) => place("Checks", queueHref(root, run), "View the checks");
const queue = (root: string, tab?: "needs-you") => place("Queue", queueHref(root, undefined, tab), "Open the merge queue");
/** The things that do something (buttons, first), then the places to go (links), as the detail draws them. */
export function splitActions(actions: LandingAction[]): { doing: LandingAction[]; places: Extract<LandingAction, { kind: "link" }>[] } {
  const isPlace = (a: LandingAction): a is Extract<LandingAction, { kind: "link" }> => a.kind === "link" && !!a.place;
  return { doing: actions.filter((a) => !isPlace(a)), places: actions.filter(isPlace) };
}
const HOST_NAME = { github: "GitHub", gitlab: "GitLab" } as const;
const hostLink = (url: string, host: keyof typeof HOST_NAME | undefined) =>
  place(`On ${host ? HOST_NAME[host] : "Host"}`, url, `Open on ${host ? HOST_NAME[host] : "the host"}`);

export interface LandingProjectBar {
  /** The project's id and name. */
  project: string;
  name: string;
  kind: LandingKind;
  tone: LandingTone;
  icon: "branch" | "progress" | "alert-circle" | "check-circle" | "clock" | "stop";
  title: string;
  sub: string;
  /** The one count at the row's end: branches in line, or waiting for the release. */
  count?: LandingCount;
  segments: LandingSegment[];
  lines: LandingLine[];
  /** The hover card's few lines under the title and sub line: the step and its elapsed time, the next in line, the
      note (the card cuts it at two lines). */
  peek: LandingLine[];
  actions: LandingAction[];
  /** The one-line form the detail lists other busy projects by. */
  oneLine: string;
}

export interface LandingBarModel {
  /** The bar shown: the most urgent project's. */
  top: LandingProjectBar;
  /** Every busy project, the top one first (the detail lists them, one line each). */
  all: LandingProjectBar[];
  /** How many other projects are busy (the detail and the hover card list them; the row shows no count for them). */
  more: number;
  /** The bar's accessible name: title, sub line and the count in words. */
  name: string;
}

/** The reduction's answer: the bar (null: nothing to show, the bar is hidden) and the windowed keys it showed. */
export interface LandingReduction {
  bar: LandingBarModel | null;
  /** Keys of the windowed things shown now (a landing, a publish, a request opened): first-seen times the store keeps. */
  shown: string[];
  /** Keys whose window ended early (the project's next run started): never shown again. */
  retire: string[];
}

// ---- small words ----------------------------------------------------------------------------------

const PROJECTS_HREF = "#/projects";
const enc = encodeURIComponent;
/** The Merge Queue tab (`tab`: one of its tabs; Ready to land is the bare address), or one run of it opened from that tab. */
export const queueHref = (pid: string, run?: string, tab?: "needs-you"): string => `${PROJECTS_HREF}/${pid}/merge-queue${tab ? `/${tab}` : ""}${run ? `/${run}` : ""}`;
/** Where a branch that waits for you opens: its run, from the Needs you tab, else that tab, where it is listed. */
const waitingHref = (pid: string, e: Pick<MergeEntry, "run">): string => queueHref(pid, e.run, "needs-you");
export const releasesHref = (pid: string): string => `${PROJECTS_HREF}/${pid}/releases`;
export const chatIdHref = (id: string): string => `#/sid/${enc(id)}`;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const stripDot = (s: string) => s.replace(/\.\s*$/, "");
/** m:ss for a countdown or an elapsed time. */
export function clockOf(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}
const ago = (iso: string | null | undefined, now: number): string | null => {
  const t = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(t)) return null;
  const m = Math.floor(Math.max(0, now - t) / 60_000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  return `${Math.floor(m / 60)}h ago`;
};
const at = (iso: string | null | undefined): number => {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? t : NaN;
};

// ---- a merge run's step track (a2, t3) ------------------------------------------------------------

const RESULT: Record<RunStep["result"], SegmentState> = { passed: "passed", running: "running", failed: "failed", pending: "waiting", skipped: "skipped" };

/** A rerun step's suffix names the step it reruns: `rerun-tip:unit` → `check:unit`, `rerun-master:setup:db` → `setup:db`. */
const rerunTarget = (s: RunStep): string | null => {
  const m = /^rerun-(?:tip|master):(.+)$/.exec(s.id);
  if (!m) return null;
  const rest = m[1]!;
  return rest.startsWith("setup:") || rest === "copy" ? rest : `check:${rest}`;
};

/** The run's segments: one per check and per fixed step, in order; reruns fold into their step's segment (it runs
    again), review and notice are never segments, and checks not started yet follow from the run's check list. */
export function runSegments(run: Pick<MergeRun, "steps" | "checks">, o: { landsLocally?: boolean; push?: boolean } = {}): LandingSegment[] {
  const segs = foldedSteps(run);
  // The fixed steps before the checks in their order: one the run hasn't recorded reads skipped once a later step
  // started, else waiting.
  const pre = segs.filter((s) => PRE_RANK[kindOf(run, s.id)] !== undefined);
  const rest = segs.filter((s) => PRE_RANK[kindOf(run, s.id)] === undefined);
  const started = new Set(pre.map((s) => kindOf(run, s.id)));
  const maxRank = Math.max(-1, ...pre.map((s) => PRE_RANK[kindOf(run, s.id)]!), ...(rest.length && rest.some((s) => s.state !== "waiting") ? [99] : []));
  for (const k of PRE_KINDS) if (!started.has(k)) pre.push({ id: k, label: FIXED_LABEL[k], state: PRE_RANK[k]! < maxRank ? "skipped" : "waiting" });
  pre.sort((a, b) => PRE_RANK[kindOf(run, a.id)]! - PRE_RANK[kindOf(run, b.id)]!);
  // After the checks: master moved, the main checkout, the push (a run that lands locally only; none without origin).
  const post: LandingSegment[] = [];
  if (o.landsLocally !== false)
    for (const k of POST_KINDS)
      if (!rest.some((s) => kindOf(run, s.id) === k)) post.push({ id: k, label: FIXED_LABEL[k], state: k === "push" && o.push === false ? "skipped" : "waiting" });
  return [...pre, ...rest, ...post];
}

const PRE_KINDS = ["copy", "merge", "setup", "install", "docs"] as const;
const POST_KINDS = ["land", "main-checkout", "push"] as const;
// The regenerate step (merge.regenerate) is ranked but never a placeholder: it is a segment only in a run that used it.
const PRE_RANK: Partial<Record<string, number>> = { copy: 0, merge: 1, setup: 2, install: 3, regenerate: 3.5, docs: 4 };
const FIXED_LABEL: Record<(typeof PRE_KINDS)[number] | (typeof POST_KINDS)[number], string> = { copy: "Merge copy", merge: "Merge", setup: "Setup", install: "Install dependencies", docs: "Spec docs", land: "Land", "main-checkout": "Main checkout", push: "Push" };
/** A segment's step kind: the recorded step's, else the fixed step it stands for. */
const kindOf = (run: Pick<MergeRun, "steps">, id: string): string => run.steps.find((s) => s.id === id)?.kind ?? (id.startsWith("check:") ? "check" : id);

/** The run's recorded steps as segments, reruns folded in, then the checks not started yet. */
function foldedSteps(run: Pick<MergeRun, "steps" | "checks">): LandingSegment[] {
  const segs: LandingSegment[] = [];
  const byId = new Map<string, LandingSegment>();
  /** Each segment's own result (its step, then a rerun on the merge), and whether a rerun of it runs now. */
  const own = new Map<LandingSegment, SegmentState>();
  const rerunning = new Set<LandingSegment>();
  let lastFailed: LandingSegment | null = null;
  for (const s of run.steps) {
    if (s.kind === "review" || s.kind === "notice") continue;
    if (s.kind === "rerun-tip" || s.kind === "rerun-master") {
      const t = rerunTarget(s);
      const seg = (t && byId.get(t)) || lastFailed;
      if (!seg) continue;
      // A rerun running pulses its step again; a rerun on the merge decides the step (passed: flaky); one on the
      // target alone only says whose failure, never the step's result.
      if (s.result === "running") rerunning.add(seg);
      else if (s.kind === "rerun-tip" && (s.result === "passed" || s.result === "failed")) own.set(seg, RESULT[s.result]);
      continue;
    }
    const seg: LandingSegment = { id: s.id, label: s.label, state: RESULT[s.result] };
    segs.push(seg);
    byId.set(s.id, seg);
    own.set(seg, seg.state);
    if (seg.state === "failed") lastFailed = seg;
  }
  for (const seg of segs) seg.state = rerunning.has(seg) ? "running" : (own.get(seg) ?? seg.state);
  for (const c of run.checks) {
    const id = `check:${c.id}`;
    if (byId.has(id)) continue;
    const seg: LandingSegment = { id, label: c.label, state: "waiting" };
    segs.push(seg);
    byId.set(id, seg);
  }
  return segs;
}

/** What the run is doing now, in the sub line's words: "step 7 of 11 · test:int · ~3 min left". It counts every
    segment the track draws (runSegments, same options): N is the running one's place, or between steps the next
    waiting one's; a segment joining mid-run grows M. */
export function runNow(run: Pick<MergeRun, "steps" | "checks" | "startedAt">, eta: MergeEntry["eta"] | undefined, now: number, o: { landsLocally?: boolean; push?: boolean; counted?: boolean } = {}): string {
  const segs = runSegments(run, o);
  const left = eta && eta.takesMs > 0 ? eta.takesMs - (now - at(run.startedAt)) : NaN;
  const tail = Number.isFinite(left) && left > 0 ? ` · ~${mins(left)} left` : "";
  let i = segs.map((s) => s.state).lastIndexOf("running");
  if (i < 0) {
    const last = segs.reduce((n, s, k) => (s.state !== "waiting" && s.state !== "skipped" ? k : n), -1);
    i = last < 0 ? -1 : segs.findIndex((s, k) => k > last && s.state === "waiting");
  }
  if (i < 0) return `Starting${tail}`;
  // Inside a release the track draws the release's steps, so the queue run's own count would match nothing shown.
  if (o.counted === false) return `${segs[i]!.label}${tail}`;
  return `step ${i + 1} of ${segs.length} · ${segs[i]!.label}${tail}`;
}

/** The review's state, for the detail and the hover card (never the row): running, or its verdict. */
function reviewMarker(run: Pick<MergeRun, "steps">, reviewing: boolean): { label: string; state: SegmentState } | undefined {
  const r = [...run.steps].reverse().find((s) => s.kind === "review");
  if (reviewing || r?.result === "running") return { label: "Review running", state: "running" };
  if (!r) return undefined;
  if (r.result === "passed") return { label: "Review passed", state: "passed" };
  if (r.result === "failed") return { label: "Review flagged", state: "failed" };
  if (r.result === "skipped") return undefined;
  return { label: "Review waiting", state: "waiting" };
}

/** Elapsed on the step running now: "test:int · 2:14". */
function currentStepLine(run: Pick<MergeRun, "steps">, now: number): string | null {
  const cur = [...run.steps].reverse().find((s) => s.result === "running" && s.kind !== "review");
  if (!cur) return null;
  const t = at(cur.startedAt);
  return Number.isFinite(t) ? `${cur.label} · ${clockOf(now - t)}` : cur.label;
}

// ---- the merge queue's parts ----------------------------------------------------------------------

// A decision waiting for the user counts wherever the view lists its entry; an entry back with its chat never does.
// An entry the merge thread is still ruling on (whose failure is it?) asks nothing of you yet: it isn't the bar's.
const needsYouOf = (q: LandingQueueCut): MergeEntry[] => q.needsYou.filter((e) => !e.waitingRuling && ((WAITING_FOR_USER.includes(e.state) && e.state !== "review-flagged") || !!openDecision(e)));
const conflictsOf = (q: LandingQueueCut): MergeEntry[] => q.needsYou.filter((e) => e.state === "conflict");

/** One needs-you entry, in the Merge Queue tab's words: branch, then one line of why. */
const needsLine = (e: MergeEntry, pid: string): LandingLine => {
  const d = openDecision(e);
  if (d) return { text: `${e.branch} · ${heldDryRunLabel(e)?.replace(/ · waiting for you$/, "") ?? DECISION_LABEL[d.kind]}: ${stripDot(d.question)}`, tone: "warn", href: waitingHref(pid, e) };
  return { text: `${e.branch} · ${stripDot(entryStateWords(e))}${e.reason ? `: ${stripDot(e.reason)}` : ""}`, tone: "warn", href: waitingHref(pid, e) };
};

/** The answers an entry that waits for the user offers in the bar: each acts right there after one confirm, through
    the Needs you row's own routing (lib/merge-answers BAR_ANSWERS; Remove from Queue stays on the row and the run page).
    The private names' Send Back is that decision's own answer, never a failure's send-back. */
function needsActions(e: MergeEntry, root: string, target: string): LandingAction[] {
  const entry: AnsweredEntry = { id: e.id, branch: e.branch, commit: e.commit, state: e.state, ...(e.decision ? { decision: e.decision } : {}) };
  return entryAnswers(e)
    .filter((a) => BAR_ANSWERS[a])
    .map((a, i) => ({ kind: "answer", label: DECISION_ACTION_LABEL[a], answer: a, root, entry, confirm: answerConfirm(a, e, target), aria: answerAria(a, e.branch), ...(i === 0 ? { primary: true } : {}) }));
}

const waitingCount = (q: LandingQueueCut | null): LandingCount | undefined => {
  const n = q?.waiting.length ?? 0;
  return n ? { text: `+${n}`, label: `${n} in line` } : undefined;
};

/** Next branches in line with their estimates (a3); held behind a strict branch, what they wait for instead. */
function nextLines(q: LandingQueueCut): LandingLine[] {
  return q.waiting.slice(0, 3).map((e) => ({ text: `Next: ${e.branch}${e.heldBy ? ` · ${heldByWords(e.heldBy)}` : e.eta && e.eta.startsInMs > 0 ? ` · starts in ~${mins(e.eta.startsInMs)}` : ""}` }));
}

/** The line held behind a strict branch out of line (§app.merge-queue/landing-bar-states): "Holding · {branch}",
 *  what it waits for, the branches it holds, and Remove from Queue, which frees the line at once (after one confirm). */
function heldBar(p: LandingProjectInput, q: LandingQueueCut, h: NonNullable<LandingQueueCut["held"]>): LandingProjectBar {
  const next = q.waiting[0]?.branch;
  const entry: AnsweredEntry = { id: h.entry, branch: h.branch, commit: "", state: "with-chat" };
  const remove: LandingAction = {
    kind: "answer",
    label: "Remove from Queue",
    answer: "remove",
    root: p.root,
    entry,
    confirm: { title: `Remove ${h.branch} from the merge queue?`, line: `Its branch, folder, commits and drafts stay.${next ? ` The line goes on: ${next} starts next.` : ""}`, confirm: "Remove from Queue" },
    aria: `Remove ${h.branch} from the merge queue`,
    done: heldRemovedWords(h.branch, next),
  };
  const title = `Holding · ${h.branch}`;
  const waits = `${approvedAfterWords(h.waiting)} ${UNTIL_LANDS}`;
  return {
    project: p.id,
    name: p.name,
    kind: "held",
    tone: "warn",
    icon: "clock",
    title,
    sub: stripDot(h.waitsFor),
    count: waitingCount(q),
    segments: [],
    lines: [{ text: `It runs next once it's fixed; ${waits}.` }, ...nextLines(q), ...needsYouOf(q).map((e) => needsLine(e, p.id))],
    peek: [{ text: approvedAfterWords(h.waiting) }],
    actions: [remove, ...(h.session ? [branchChat(h.session)] : []), queue(p.id)],
    oneLine: `${p.name} · ${title}`,
  };
}

function landingBar(p: LandingProjectInput, q: LandingQueueCut, run: MergeRun, now: number): LandingProjectBar {
  const entry = q.checking.find((e) => e.id === run.entry);
  const segOpts = { landsLocally: (entry?.approval.how ?? "local") === "local" && !entry?.approval.via, push: q.heads.hasOrigin !== false };
  const needs = needsYouOf(q);
  const lines: LandingLine[] = [
    { text: `${q.target} ${short(run.base)} + ${run.branch} → ${short(run.tip ?? run.mergeSha ?? run.commit)}`, mono: true },
    ...(currentStepLine(run, now) ? [{ text: currentStepLine(run, now)!, mono: true as const }] : []),
    ...(reviewLine(q, run) ? [reviewLine(q, run)!] : []),
    ...nextLines(q),
    ...needs.map((e) => needsLine(e, p.id)),
    ...conflictsOf(q).map((e) => ({ text: `${e.branch} · conflict being judged` })),
  ];
  const actions: LandingAction[] = [
    ...(entry?.session ? [branchChat(entry.session)] : []),
    checks(p.id, run.id),
    queue(p.id),
  ];
  return {
    project: p.id,
    name: p.name,
    kind: "landing",
    tone: "accent",
    icon: "branch",
    title: `Landing ${run.branch}`,
    sub: runNow(run, entry?.eta, now, segOpts),
    count: waitingCount(q),
    segments: runSegments(run, segOpts),
    lines,
    // The review is never in the row: the detail says it (reviewLine), and the hover card.
    peek: [...(currentStepLine(run, now) ? [{ text: currentStepLine(run, now)!, mono: true as const }] : []), ...(reviewLine(q, run) ? [{ text: reviewLine(q, run)!.text }] : []), ...nextLines(q).slice(0, 1)],
    actions,
    oneLine: `${p.name} · Landing ${run.branch}`,
  };
}

/** A branch's dry run holding the merge copy (§app.merge-queue/landing-bar-states): "Dry run · {branch}", check N of
 *  M, its track one segment per step it runs (the copy, setup, each check), and the entries waiting for it. It never
 *  reads Landing: nothing lands from a dry run. */
function dryRunBar(p: LandingProjectInput, q: LandingQueueCut, now: NonNullable<LandingQueueCut["trialNow"]>): LandingProjectBar {
  const t = now.trial;
  const run = now.run;
  const branch = t.branch ?? short(t.commit);
  // A dry run merges nothing and runs no install or spec docs step: only what it recorded, beside the copy and setup.
  const segments = runSegments(run, { landsLocally: false }).filter((s) => !["merge", "install", "docs"].includes(s.id) || run.steps.some((x) => x.id === s.id));
  const session = t.by.kind === "chat" ? t.by.session : undefined;
  const sub = now.progress.of ? `check ${now.progress.at} of ${now.progress.of}` : "Starting";
  const who = t.by.kind === "land" ? "your Land" : t.by.kind === "operator" ? "you" : "its chat";
  const lines: LandingLine[] = [
    { text: `${branch} at ${short(t.commit)} · started by ${who}`, mono: true },
    ...(t.needs ? [{ text: `Needed: ${t.needs}` }] : []),
    { text: "Nothing lands from a dry run." },
    ...(currentStepLine(run, Date.now()) ? [{ text: currentStepLine(run, Date.now())!, mono: true as const }] : []),
    ...nextLines(q),
    ...needsYouOf(q).map((e) => needsLine(e, p.id)),
  ];
  return {
    project: p.id,
    name: p.name,
    kind: "landing",
    tone: "accent",
    icon: "branch",
    title: `Dry run · ${branch}`,
    sub,
    count: waitingCount(q),
    segments,
    lines,
    peek: [...(t.needs ? [{ text: `Needed: ${t.needs}` }] : []), { text: `Started by ${who}` }, { text: "Nothing lands from a dry run." }],
    actions: [...(session ? [branchChat(session)] : []), checks(p.id, run.id), queue(p.id)],
    oneLine: `${p.name} · Dry run · ${branch}`,
  };
}

function reviewLine(q: LandingQueueCut, run: MergeRun): LandingLine | null {
  const m = reviewMarker(run, q.reviewing?.run === run.id);
  if (!m) return null;
  const attempt = q.reviewing?.run === run.id && q.reviewing.attempt > 1 ? ` · attempt ${q.reviewing.attempt}` : "";
  return { text: `${m.label}${attempt}`, ...(q.reviewing?.run === run.id ? { href: chatIdHref(q.reviewing.session) } : {}) };
}

function mergeNeedsBar(p: LandingProjectInput, q: LandingQueueCut, needs: MergeEntry[]): LandingProjectBar {
  const e = needs[0]!;
  const rest = needs.length - 1;
  return {
    project: p.id,
    name: p.name,
    kind: "merge-needs",
    tone: "warn",
    icon: "alert-circle",
    // The decision's own words ("A fix needs your OK"), as the tab's row says them.
    title: stripDot(heldDryRunLabel(e) ?? waitingTitle(e)),
    sub: `${e.branch}${e.reason ? ` · ${stripDot(e.reason)}` : ""}`,
    ...(rest > 0 ? { count: { text: `+${rest}`, label: `${rest} more need${rest === 1 ? "s" : ""} you` } } : {}),
    segments: [],
    // The face says the first one already: its question, then the others.
    lines: [...(openDecision(e) ? [{ text: stripDot(openDecision(e)!.question) }] : []), ...needs.slice(1).map((x) => needsLine(x, p.id)), ...conflictsOf(q).map((x) => ({ text: `${x.branch} · conflict being judged` })), ...nextLines(q)],
    peek: [...(rest > 0 ? [{ text: `${rest} more need${rest === 1 ? "s" : ""} you`, tone: "warn" as const }] : []), ...nextLines(q).slice(0, 1)],
    // The card is about a branch that waits for you: Queue opens Needs you, where it is listed.
    actions: [...needsActions(e, p.root, q.target), ...(e.session ? [branchChat(e.session)] : []), queue(p.id, "needs-you")],
    oneLine: `${p.name} · ${e.branch} · ${stripDot(waitingTitle(e))}`,
  };
}

export const INVALID_TITLE = "Queue settings are broken: nothing runs until they are fixed";

function pausedBar(p: LandingProjectInput, q: LandingQueueCut): LandingProjectBar {
  const invalid = q.paused?.kind === "definition-invalid" || !!q.invalid;
  const title = invalid ? INVALID_TITLE : stripDot(pausedTitle(q));
  const why = invalid ? (q.invalid ?? q.paused?.why ?? "") : (q.paused?.why ?? "");
  return {
    project: p.id,
    name: p.name,
    kind: "paused",
    tone: invalid ? "error" : "warn",
    icon: invalid ? "alert-circle" : "stop",
    title,
    sub: why ? stripDot(why) : q.waiting.length ? `${plural(q.waiting.length, "branch", "branches")} in line` : "Nothing in line",
    count: waitingCount(q),
    segments: [],
    peek: nextLines(q).slice(0, 1),
    // The reason is the sub line already; the detail adds the rest only when the face cuts it.
    lines: [...nextLines(q), ...needsYouOf(q).map((e) => needsLine(e, p.id))],
    // A definition that doesn't parse can't be resumed: it runs again once it is fixed.
    actions: [...(invalid ? [] : [{ kind: "resume" as const, label: "Resume Queue" as const, root: p.root }]), queue(p.id)],
    oneLine: `${p.name} · ${title}`,
  };
}

/** A landing (or a request opened, a branch pushed) shown for its minute. */
function doneBar(p: LandingProjectInput, q: LandingQueueCut, now: number, seen: ReadonlyMap<string, number>, shown: string[]): LandingProjectBar | null {
  const inWindow = (key: string, t: number) => {
    const first = seen.get(key);
    const start = first === undefined ? t : Math.min(t, first);
    return Number.isFinite(start) && now - start < SHOWN_MS && now - start > -SHOWN_MS;
  };
  const l = q.recent[0];
  const landedAt = at(l?.entry.landed?.at);
  const host = (q.waitingOnHost ?? []).find((e) => (e.state === "requested" || e.state === "pushed") && inWindow(`host:${e.id}:${e.state}`, at(e.updatedAt)));
  const landedShown = l?.entry.landed && inWindow(`landed:${l.entry.id}`, landedAt);
  // The newer of the two takes the bar.
  if (host && (!landedShown || at(host.updatedAt) > landedAt)) {
    shown.push(`host:${host.id}:${host.state}`);
    const r = host.request;
    const title =
      host.state === "pushed" || r?.how === "push-branch"
        ? `Pushed ${host.branch}`
        : r?.how === "gitlab-mr"
          ? `Merge request opened${r.number ? ` · !${r.number}` : ""}`
          : `Pull request opened${r?.number ? ` · #${r.number}` : ""}`;
    return {
      project: p.id,
      name: p.name,
      kind: "done",
      tone: "success",
      icon: "check-circle",
      title,
      // A pushed branch names itself in the title already.
      sub: host.state === "pushed" ? `on origin · opens into ${r?.base ?? host.target}` : `${host.branch} → ${r?.base ?? host.target}`,
      segments: [],
      lines: [],
      peek: [],
      actions: [...(r?.url ? [hostLink(r.url, r.host ?? (r.how === "gitlab-mr" ? "gitlab" : r.how === "github-pr" ? "github" : undefined))] : []), queue(p.id)],
      oneLine: `${p.name} · ${title}`,
    };
  }
  if (!l || !landedShown || !l.entry.landed) return null;
  shown.push(`landed:${l.entry.id}`);
  const ld = l.entry.landed;
  const sha = short(ld.sha);
  const notPushed = ld.pushed === "not-pushed";
  const sub =
    ld.pushed === "pushed"
      ? `as ${sha} · pushed`
      : notPushed
        ? `as ${sha} · not pushed: ${stripDot(ld.pushWhy ?? q.heads.pushWhy ?? "origin wasn't updated")}`
        : ld.pushed === "no-remote"
          ? `as ${sha} · on this machine only`
          : `as ${sha} · pushing`;
  const notes = l.entry.notes.filter((n) => n.kind === "thread" || n.kind === "operator");
  return {
    project: p.id,
    name: p.name,
    kind: "done",
    tone: notPushed ? "warn" : "success",
    icon: "check-circle",
    title: `Landed ${l.entry.branch}`,
    sub,
    segments: [],
    // The merge thread's note, word for word.
    lines: notes.map((n) => ({ text: n.text })),
    peek: notes.slice(0, 1).map((n) => ({ text: n.text })),
    actions: [...(l.run ? [checks(p.id, l.run.id)] : []), queue(p.id)],
    oneLine: `${p.name} · Landed ${l.entry.branch}`,
  };
}

// ---- a release (a7–a9) ----------------------------------------------------------------------------

const RSTATE: Record<ReleaseStep["state"], SegmentState> = { waiting: "waiting", running: "running", done: "passed", failed: "failed", skipped: "skipped", held: "held" };
/** The release's plan as the bar draws it: every step in plan order, withdraw steps never. */
export const releasePlan = (r: Pick<ReleaseRecord, "steps">): ReleaseStep[] => r.steps.filter((s) => s.phase !== "withdraw");
const releaseName = (r: Pick<ReleaseRecord, "tag" | "version">): string | null => r.tag ?? (r.version ? `v${r.version}` : null);

/** The queue's run for a release's gating checks, when it is the one running. */
function checksRun(r: ReleaseRecord, q: LandingQueueCut | null): MergeRun | null {
  const run = q?.current;
  if (!run) return null;
  const step = r.steps.find((s) => s.id === "checks");
  if (step?.run === run.id || (r.entry && run.entry === r.entry)) return run;
  return null;
}

function releaseSegments(r: ReleaseRecord, run: MergeRun | null): LandingSegment[] {
  return releasePlan(r).map((s) => {
    const seg: LandingSegment = { id: s.id, label: s.label, state: RSTATE[s.state] };
    if (s.id === "checks" && run && s.state === "running") {
      // Its checks' progress: the steps around them are quick and say nothing about how far it got.
      const segs = runSegments(run, { landsLocally: false }).filter((x) => x.id.startsWith("check:"));
      const done = segs.filter((x) => x.state === "passed" || x.state === "failed" || x.state === "skipped").length;
      if (segs.length) seg.progress = done / segs.length;
    }
    return seg;
  });
}

/** The step the release is at: the first running, held or failed, else the first waiting. */
const currentStep = (plan: ReleaseStep[]): ReleaseStep | undefined =>
  plan.find((s) => s.state === "running" || s.state === "held" || s.state === "failed") ?? plan.find((s) => s.state === "waiting");

/** Landings frozen while the release runs: "+2", "2 waiting for the release". */
function frozenCount(q: LandingQueueCut | null): LandingCount | undefined {
  const n = q?.waiting.length ?? 0;
  return n ? { text: `+${n}`, label: `${n} waiting for the release` } : undefined;
}

/** The hover card's lines for a release: the step running and how long since it started, and that landings wait
    (the count says how many when there are some). */
function releasePeek(r: ReleaseRecord, q: LandingQueueCut | null, now: number): LandingLine[] {
  const cur = currentStep(releasePlan(r));
  const since = at(cur?.at);
  const n = q?.waiting.length ?? 0;
  return [
    ...(cur?.state === "running" ? [{ text: `${cur.label}${Number.isFinite(since) ? ` · ${clockOf(now - since)}` : ""}`, mono: true as const }] : []),
    ...(n ? [] : [{ text: "Landings wait until it publishes" }]),
  ];
}

function releaseLines(rv: LandingReleaseCut, r: ReleaseRecord, now: number): LandingLine[] {
  const lines: LandingLine[] = [{ text: `${rv.target} ${short(r.base)}${r.commit && r.commit !== r.base ? ` → ${short(r.commit)}` : ""}`, mono: true }];
  const last = ago(r.lastReportAt, now);
  if (last) lines.push({ text: `Last report from the release chat ${last}` });
  for (const s of releasePlan(r)) if (s.summary) lines.push({ text: `${s.label}: ${s.summary}`, ...(s.state === "failed" ? { tone: "warn" as const } : {}) });
  if (r.state !== "publishing" && rv.gates && rv.gates.why.length) for (const w of rv.gates.why) lines.push({ text: `Publish isn't offered yet: ${stripDot(w)}` });
  return lines;
}

function releaseActions(p: LandingProjectInput, r: ReleaseRecord, extra: LandingAction[] = []): LandingAction[] {
  return [...extra, ...(r.thread ? [place("Release Chat", chatIdHref(r.thread.session), "Open the release chat")] : []), place("Releases", releasesHref(p.id), "Open releases")];
}

/** A release that needs the user: the first reason, in a8's words; null when none. */
function releaseNeeds(rv: LandingReleaseCut, r: ReleaseRecord, now: number): { title: string; sub?: string; act?: LandingAction["kind"]; step?: ReleaseStep } | null {
  const plan = releasePlan(r);
  const name = releaseName(r);
  const failed = plan.find((s) => s.state === "failed");
  if (r.publish?.error) return { title: `Publish failed: ${stripDot(r.publish.error)}` };
  if (failed) return { title: `${failed.label} failed`, act: "retry", step: failed, ...(failed.summary ? { sub: failed.summary } : {}) };
  const held = plan.find((s) => s.state === "held");
  if (held) return { title: `${held.label} is held for you`, act: "continue", step: held, ...(held.summary ? { sub: held.summary } : {}) };
  if (r.state === "ready") {
    const until = at(r.power?.heldUntil);
    const sub = Number.isFinite(until) && until > now ? `Publishes in ${clockOf(until - now)}` : "Publish it from the Releases tab";
    return { title: `Ready to publish${name ? ` · ${name}` : ""}`, sub };
  }
  if (rv.quiet) return { title: `No word from the release chat for ${rv.quiet.minutes} min` };
  return null;
}

function openReleaseBar(p: LandingProjectInput, rv: LandingReleaseCut, r: ReleaseRecord, q: LandingQueueCut | null, now: number): LandingProjectBar {
  const plan = releasePlan(r);
  const run = checksRun(r, q);
  const name = releaseName(r);
  const cur = currentStep(plan);
  const idx = cur ? plan.indexOf(cur) + 1 : plan.length;
  let sub = `Step ${idx} of ${plan.length}${cur ? ` · ${cur.label}` : ""}`;
  if (cur?.id === "checks" && run) {
    const entry = q?.checking.find((e) => e.id === run.entry);
    sub += ` · ${runNow(run, entry?.eta, now, { landsLocally: false, counted: false })}`;
  }
  const needs = releaseNeeds(rv, r, now);
  const base = {
    project: p.id,
    name: p.name,
    count: frozenCount(q),
    segments: releaseSegments(r, run),
    // The gating checks' review: in the detail and the hover card, never in the row.
    lines: [...releaseLines(rv, r, now), ...(run && q && reviewLine(q, run) ? [reviewLine(q, run)!] : [])],
    peek: [...releasePeek(r, q, now), ...(run && q && reviewLine(q, run) ? [{ text: reviewLine(q, run)!.text }] : [])],
  };
  if (needs) {
    const step = needs.step;
    const act: LandingAction[] =
      step && needs.act === "retry"
        ? [{ kind: "retry", label: "Retry Step", root: p.root, release: r.id, step: step.id, stepLabel: step.label }]
        : step && needs.act === "continue"
          ? [{ kind: "continue", label: "Continue", root: p.root, release: r.id, step: step.id, stepLabel: step.label }]
          : [];
    return {
      ...base,
      kind: "release-needs",
      tone: "warn",
      icon: "alert-circle",
      title: needs.title,
      sub: needs.sub ?? sub,
      actions: releaseActions(p, r, act),
      oneLine: `${p.name} · ${needs.title}`,
    };
  }
  const title = name ? `Releasing ${name}` : "Releasing a new version";
  return {
    ...base,
    kind: "release",
    tone: "accent",
    icon: "progress",
    title,
    sub,
    actions: releaseActions(p, r, run ? [checks(p.id, run.id)] : []),
    oneLine: `${p.name} · ${title}`,
  };
}

/** The last release, published: its after steps still running, a failed after step (needs you), or its minute. */
function publishedBar(p: LandingProjectInput, rv: LandingReleaseCut, r: ReleaseRecord, now: number, seen: ReadonlyMap<string, number>, shown: string[]): LandingProjectBar | null {
  if (r.state !== "published") return null;
  const name = releaseName(r) ?? "the release";
  const after = r.steps.filter((s) => s.phase === "after");
  const failed = after.find((s) => s.state === "failed");
  const running = after.find((s) => s.state === "running") ?? after.find((s) => s.state === "held");
  const pubAt = at(r.publish?.at);
  const segments = releaseSegments(r, null);
  const sub = r.publish?.pushed === "pushed" ? "pushed to origin" : "on this machine only";
  const base = { project: p.id, name: p.name, segments, lines: releaseLines(rv, r, now), peek: [] as LandingLine[] };
  if (failed)
    return {
      ...base,
      kind: "release-needs",
      tone: "warn",
      icon: "alert-circle",
      title: `${failed.label} failed`,
      sub: failed.summary ?? `Published ${name}, ${sub}`,
      actions: releaseActions(p, r, [{ kind: "retry", label: "Retry Step", root: p.root, release: r.id, step: failed.id, stepLabel: failed.label }]),
      oneLine: `${p.name} · ${failed.label} failed`,
    };
  if (running) {
    const held = running.state === "held";
    return {
      ...base,
      kind: held ? "release-needs" : "release",
      tone: held ? "warn" : "accent",
      icon: held ? "alert-circle" : "progress",
      title: held ? `${running.label} is held for you` : `Published, finishing · ${running.label}`,
      sub: `${name} · ${sub}`,
      actions: releaseActions(p, r, held ? [{ kind: "continue", label: "Continue", root: p.root, release: r.id, step: running.id, stepLabel: running.label }] : []),
      oneLine: `${p.name} · Published, finishing · ${running.label}`,
    };
  }
  const key = `published:${r.id}`;
  const first = seen.get(key);
  const start = first === undefined ? pubAt : Math.min(pubAt, first);
  if (!Number.isFinite(start) || now - start >= SHOWN_MS) return null;
  shown.push(key);
  return {
    ...base,
    kind: "done",
    tone: "success",
    icon: "check-circle",
    title: `Published ${name}`,
    sub,
    actions: releaseActions(p, r),
    oneLine: `${p.name} · Published ${name}`,
  };
}

// ---- one project, then every project --------------------------------------------------------------

/** One project's bar, or null when nothing there wants showing. */
export function projectBar(p: LandingProjectInput, now: number, seen: ReadonlyMap<string, number>, out: { shown: string[]; retire: string[] }): LandingProjectBar | null {
  // A queue that doesn't serve its project (not set up, or switched off on this computer) has no bar of its own.
  const q = p.queue && p.queue.served !== false && !p.queue.off ? p.queue : null;
  const rv = p.release;
  const open = rv?.open ?? null;
  // A release takes its project's bar (q4); its own needs-you takes over everything (q9).
  if (open) return openReleaseBar(p, rv!, open, q, now);
  const run = q?.current && q.current.verdict === "running" ? q.current : null;
  if (q && run) {
    // The next run started: the landing before it goes at once.
    const l = q.recent[0];
    if (l) out.retire.push(`landed:${l.entry.id}`);
    for (const e of q.waitingOnHost ?? []) out.retire.push(`host:${e.id}:${e.state}`);
  }
  const lastRel = rv?.last ? publishedBar(p, rv, rv.last, now, seen, out.shown) : null;
  if (lastRel && lastRel.kind === "release-needs") return lastRel;
  if (q) {
    const needs = needsYouOf(q);
    if (!run && !q.trialNow && needs.length) return mergeNeedsBar(p, q, needs);
    if (lastRel && lastRel.kind === "release") return lastRel;
    if (run) return landingBar(p, q, run, now);
    if (q.trialNow) return dryRunBar(p, q, q.trialNow);
    if (q.state === "paused" || q.invalid) return pausedBar(p, q);
    if (q.held) return heldBar(p, q, q.held);
    const done = doneBar(p, q, now, seen, out.shown);
    if (lastRel && (!done || at(rv?.last?.publish?.at) >= at(q.recent[0]?.entry.landed?.at))) return lastRel;
    return done;
  }
  return lastRel;
}

/** Every project reduced to the bar (a10): the most urgent project's bar, the rest listed in its detail. */
export function reduceLanding(projects: readonly LandingProjectInput[], now: number, seen: ReadonlyMap<string, number> = new Map()): LandingReduction {
  const out = { shown: [] as string[], retire: [] as string[] };
  const bars: LandingProjectBar[] = [];
  for (const p of projects) {
    const b = projectBar(p, now, seen, out);
    // Each line once: the detail never repeats the face's title or sub line.
    if (b) bars.push({ ...b, lines: b.lines.filter((l) => stripDot(l.text) !== b.title && stripDot(l.text) !== b.sub) });
  }
  // Stable: equal kinds keep the projects' own order.
  const all = bars.map((b, i) => ({ b, i })).sort((x, y) => RANK[x.b.kind] - RANK[y.b.kind] || x.i - y.i).map((x) => x.b);
  const top = all[0];
  if (!top) return { bar: null, ...out };
  const more = all.length - 1;
  return {
    bar: {
      top,
      all,
      more,
      // The other busy projects are in the hover card and the detail only.
      name: [top.title, top.sub, top.count?.label].filter(Boolean).join(". "),
    },
    ...out,
  };
}
