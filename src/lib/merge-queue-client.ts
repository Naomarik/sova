// The merge queue's client side: one call per user action, each a catalogue verb
// (`POST /api/project-services/merge.*`, the project verbs in shared/commands/projects.ts). Every
// action bumps `mergeChanged`, which the session view reads to reload the worktree rows and the tab
// reads to read the queue again, so the modal, the pane and the tab agree.
import { createSignal } from "solid-js";
import type { MergeAnswer, MergeCard, MergeReport, ReviewCard as MergeReviewCard } from "../../shared/merge-queue";
import type { VerbResult } from "../../shared/project-contract";
import { fixFailure, type LandingRouteResult, runMergeVerb, startDryRun, stopDryRun } from "./api";
import type { MergeEntry, MergeQueueView } from "./merge-queue-types";
import { cardActionRoute } from "./merge-queue-card";
import { landAllBody } from "./land-all";

const [changed, setChanged] = createSignal(0);
/** Bumped after every action and on the feed's `merge_queue` frame: readers reload on it. */
export const mergeChanged = changed;
export const noteMergeChanged = () => setChanged((n) => n + 1);

const [feed, setFeed] = createSignal<{ project: string; view: MergeQueueView } | null>(null);
/** The latest view the session feed pushed (`merge_queue`), for the tab of that project. */
export const mergeFeed = feed;
/** Each project's entries and their states, as last pushed: a run's steps move often, the rows only when this does. */
const rowsSeen = new Map<string, string>();
/** A row's branch summary as the key counts it: written, writing, failed, from an earlier commit. */
const summaryKey = (s: { commit: string; state: string; stale?: { commit: string } } | undefined) => (s ? `${s.state}@${s.commit}${s.stale ? `<${s.stale.commit}` : ""}` : "");
/** A branch's dry run as the key counts it: its state at its commit (never its progress, which moves often). */
const dryKey = (d: { state: string; commit: string; run?: string } | undefined) => (d ? `${d.state}@${d.commit}:${d.run ?? ""}` : "");
const rowsKey = (v: MergeQueueView) =>
  [
    v.current?.entry ?? "",
    `trial:${v.trialNow?.run.id ?? ""}`,
    ...(v.trialsWaiting ?? []).map((w) => `tw:${w.id}@${w.commit}`),
    // A reorder or a hold moves places without moving states: the place and what holds it count too.
    `held:${v.held?.entry ?? ""}`,
    ...[...v.checking, ...v.waiting, ...v.needsYou, ...v.needsFix].map((e) => `${e.id}:${e.state}:${e.position ?? ""}:${e.lands?.place ?? ""}:${e.lands?.after ?? ""}:${e.heldBy ?? ""}:${e.holding ?? ""}:${e.settled ?? ""}:${summaryKey(e.summary)}:${dryKey(e.dryRun)}`),
    ...v.recent.map((l) => `${l.entry.id}:landed:${l.entry.notes.length}`),
    ...(v.ready ?? []).map((r) => `${r.branch}:ready:${summaryKey(r.summary)}:${dryKey(r.dryRun)}`),
  ].join(",");
/** The session feed's `merge_queue` frame: the tab adopts the view; worktree rows reload only when an entry moved. */
export function noteMergeFeed(msg: { project: string; view: MergeQueueView }): void {
  setFeed({ project: msg.project, view: msg.view });
  const key = rowsKey(msg.view);
  if (rowsSeen.get(msg.project) === key) return;
  rowsSeen.set(msg.project, key);
  noteMergeChanged();
}

const [cardsFeed, setCardsFeed] = createSignal<{ session: string; cards: MergeCard[]; reviews?: MergeReviewCard[] } | null>(null);
/** The newest cards (and review cards) the session feed pushed for one chat (`merge_cards`). */
export const mergeCardsFeed = cardsFeed;
export const noteMergeCards = (msg: { session: string; cards: MergeCard[]; reviews?: MergeReviewCard[] }): void =>
  void setCardsFeed({ session: msg.session, cards: msg.cards, ...(msg.reviews ? { reviews: msg.reviews } : {}) });

const report = (r: VerbResult): MergeReport | undefined => r.merge;

/** A refusal's words, or null when it went through. */
export const refusal = (r: { ok: boolean; error?: { message: string } }): string | null => (r.ok ? null : (r.error?.message ?? "The queue refused it."));

export async function readQueue(project: string): Promise<MergeQueueView> {
  const r = await runMergeVerb(project, "merge.status");
  const v = report(r)?.view;
  if (!v) throw new Error(refusal(r) ?? "The queue gave no answer.");
  return v;
}

export interface LandOptions {
  /** The commit the user was shown: the queue pins exactly it, never a newer head. */
  commit?: string;
  /** "Land Without Review": this merge skips the review step. */
  withoutReview?: boolean;
  /** "Land Without Its Specs…": its drafts stay drafts. */
  withoutSpecs?: boolean;
  /** "Land in Strict Order": nothing approved after it starts until it lands or you remove it. Absent: let others pass. */
  strict?: boolean;
}

const opts = (o: LandOptions) => ({ ...(o.commit ? { commit: o.commit } : {}), ...(o.withoutReview ? { withoutReview: true } : {}), ...(o.withoutSpecs ? { withoutSpecs: true } : {}), ...(o.strict ? { strict: true } : {}) });

/** Each action: the verb's answer, and readers told to reload. */
async function act(project: string | null, verb: `merge.${string}`, body: Record<string, unknown>): Promise<VerbResult> {
  const r = await runMergeVerb(project, verb, body);
  noteMergeChanged();
  return r;
}

/** Land: queue a worktree's branch at its head commit (the approval pins it and its drafts). */
export const land = (worktree: string, o: LandOptions = {}) =>
  act(null, "merge.add", { checkout: worktree, ...opts(o) });
/** Land All in the Worktrees box: the ready worktrees as one set, all or none, in the order the confirm showed (each at
    the commit it was shown at). `strict`: Land All in Order, each strict, holding the ones after it; else any order. */
export const landAll = (items: readonly { path: string; commit?: string }[], o: { strict?: boolean } = {}) => act(null, "merge.add-set", landAllBody(items, o));
/** Land on the queue's own rows, by branch. */
export const landBranch = (project: string, branch: string, o: LandOptions = {}) => act(project, "merge.add", { branch, ...opts(o) });
/** Run Dry Run on a Setup chat's proposal: `merge.try` of its setup branch at `commit` in the merge copy (its new or
    changed checks, from setup on, logged); it saves, merges and moves nothing. */
export const trySetupBranch = (project: string, branch: string, commit: string) => act(project, "merge.try", { branch, commit });
/** A dry run or Fix route's answer as `refusal` reads it ({ok, error}); readers are told to reload either way. */
async function routeAct<T>(call: () => Promise<LandingRouteResult<T>>): Promise<{ ok: boolean; error?: { message: string }; value?: T }> {
  const r = await call();
  noteMergeChanged();
  return r.ok ? { ok: true, value: r.value } : { ok: false, error: r.error };
}
/** Run Dry Run / Run Dry Run Again on a branch's row (`project`: the project's id). Busy: it waits its turn. */
export const runDryRun = (project: string, branch: string, commit: string) => routeAct(() => startDryRun(project, branch, commit));
/** Stop Dry Run: the running one by its run, or one waiting for the merge copy by its id. */
export const stopTheDryRun = (project: string, which: { run: string } | { waiting: string }) => routeAct(() => stopDryRun(project, which));
/** Fix: the failure's context to the branch's own chat; Fix in New Chat: a fresh chat with it (`newChat`). */
export const fixIt = (project: string, body: { branch?: string; commit?: string; run?: string; check?: string; newChat?: boolean }) => routeAct(() => fixFailure(project, body));
export const cancelEntry = (e: Pick<MergeEntry, "id">) => act(null, "merge.cancel", { entry: e.id });
/** The user's answer to an entry that waits for them, a click on Sova's page: Accept, Land Anyway, Try Again. */
export const answerEntry = (e: Pick<MergeEntry, "id">, answer: MergeAnswer) => act(null, "merge.answer", { entry: e.id, answer });
/**
 * One answer to an entry that waits for you, through the card's own routing (cardActionRoute): Remove from Queue to
 * merge.cancel, a decision's answers to merge.answer, a Land with no decision (Drafts changed from before decisions) to
 * merge.add at the commit it waits at; anything else is refused here and sends nothing. The Needs you row, the run page
 * and the landing bar all answer through this. `root`: the project's main checkout. Answers the entry as the queue left
 * it, so the words can say what really happened.
 */
export async function sendAnswer(e: Pick<MergeEntry, "id" | "branch" | "commit"> & { decision?: MergeEntry["decision"] }, a: string, root: string): Promise<{ ok: boolean; error?: { message: string }; entry?: MergeEntry }> {
  const route = cardActionRoute(a, !!(e.decision && !e.decision.answered));
  if (route.verb === "none") return { ok: false, error: { message: route.why } };
  const r = route.verb === "cancel" ? await cancelEntry(e) : route.verb === "land" ? await landBranch(root, e.branch, { commit: e.commit }) : await answerEntry(e, route.answer);
  return r.ok ? { ok: true, ...(report(r)?.entry ? { entry: report(r)!.entry } : {}) } : { ok: false, error: { message: refusal(r)! } };
}
export const pauseQueue = (project: string) => act(project, "merge.pause", {});
/** Start Fresh: the merge thread is retired (archived once its turn ends); the next event starts a new one. */
export const startFreshThread = (project: string) => act(project, "merge.fresh", {});
/** The History's Clear (a session id) and Clear All ("all"): those chats are deleted for good. */
export const clearQueueChats = (project: string, chat: string) => act(project, "merge.clear", { chat });
export const resumeQueue = (project: string) => act(project, "merge.resume", {});

/** One run, its steps and their order (merge.logs answers the run with its lines). */
export async function readRun(run: string): Promise<import("./merge-queue-types").MergeRun> {
  const r = await runMergeVerb(null, "merge.logs", { run, lines: 1 });
  const got = report(r)?.run;
  if (!got) throw new Error(refusal(r) ?? "No such run.");
  return got;
}

/** A run's log: one step's, or every step's in order. */
export async function readLog(run: string, step?: string): Promise<string> {
  const r = await runMergeVerb(null, "merge.logs", { run, ...(step ? { step } : {}), lines: 5000 });
  if (!r.ok) throw new Error(refusal(r) ?? "No log.");
  return (report(r)?.lines ?? []).join("\n");
}

