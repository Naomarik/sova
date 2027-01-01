// The done mark and what landed, as the record keeps them. A mark is written in two steps, so that a stop between the
// record and the mark's own store is finished or undone at the next start; only a complete one counts.
import { randomUUID } from "node:crypto";
import { isOpenDraft } from "../../pi-config/extensions/spec/core/agreed.mjs";
import type { HEntry } from "../../shared/harness";
import type { LandedLine, LedgerCaller, LedgerUnread, MarkCounts, MarkLine, Standing, WorkId } from "../../shared/spec-ledger";
import { approvedAt, readOpenLists } from "../spec-open-lists";
import { nameOf, some } from "./answers";
import { Desk, Refused } from "./desk";
import { fold, lastOf } from "./fold";
import { draftIdentity, holds } from "./held";
import { headingNeeded, wantedLists } from "./open-lists";
import { ledgerOf } from "./review-ops";
import { markChanges, standingOf } from "./standing";
import { isUnread, LedgerBroken, unusable } from "./store";
import { SERVER, store } from "./works";

/** What a mark still waits for, for each draft that lacks something. */
export interface MarkMissing { draft: string; missing: Standing["missing"] }

/**
 * Prepares one mark over every draft given, or says what each still lacks. Nothing of it counts before `completeMark`.
 * The records stay the writers' own meanwhile, so a review that comes in lands before it or after it.
 */
export async function prepareMark(o: { root: string; branch: string; commit: string; by: LedgerCaller; drafts: readonly string[] }): Promise<{ id: string; counts: MarkCounts; covers: { draft: string; work: WorkId }[] } | { refused: string; missing?: MarkMissing[] }> {
  if (!o.drafts.length) return { refused: "No draft here needs a review." };
  try {
    return await Desk.all(o.by, o.drafts.map((draft) => ({ root: o.root, draft })), async (desks) => {
      const at: { d: Desk; plan: number; counts: MarkCounts; s: Standing }[] = [], missing: MarkMissing[] = [];
      for (const d of desks) {
        const s = await standingOf(ledgerOf(d), { ...d.now, needed: true }), lacks = [...s.missing];
        if (!lacks.length) lacks.push(...await listsLeft(d));
        if (lacks.length) missing.push({ draft: d.place.draft, missing: lacks });
        const { done: _, of: _o, again: _a, ...counts } = s.counts;
        at.push({ d, plan: s.plan?.seq ?? 0, counts, s });
      }
      if (missing.length) {
        const here = missing.filter((m) => !isOpenDraft(o.root, m.draft)).map((m) => m.draft);
        return { refused: `${incomplete(missing, desks.length)}${here.length ? ` This branch's own spec already has ${some(here)}, but that is no landing and no review: have it reviewed, with spec_review's plan.` : ""}`, missing };
      }
      const id = randomUUID(), works = desks.map((d) => d.place.work), line = { kind: "mark" as const, id, root: o.root, branch: o.branch, commit: o.commit, works };
      for (const { d, plan, counts } of at) {
        const pins = d.held.promises.flatMap((p) => (p.pin ? [[p.id, p.pin] as const] : []));
        d.add({ ...line, step: "prepared", draft: d.place.draft, plan, pins: Object.fromEntries(pins), revs: Object.fromEntries(d.held.promises.map((p) => [p.id, p.rev])), counts });
      }
      return { id, covers: desks.map((d) => ({ draft: d.place.draft, work: d.place.work })), counts: together(at.map((x) => x.s), at.map((x) => x.counts)) };
    });
  } catch (e) { return { refused: whyNot(e) }; }
}
const incomplete = (missing: readonly MarkMissing[], of: number): string =>
  `The review isn't complete: ${some(missing.flatMap((m) => m.missing.map((x) => `${of > 1 ? `${m.draft}, ` : ""}${x.subject ? `${nameOf(x.subject)}: ` : ""}${x.why}`)))}.`;
function whyNot(e: unknown): string {
  if (e instanceof Refused) return e.message;
  if (e instanceof LedgerBroken) return `Sova can't use the record of ${e.draft ? `the draft ${e.draft}'s` : "this work's"} review: ${unusable(e.unread)}.`;
  throw e;
}
/** What the review of these drafts still lacks, as a mark would say it, but for their lists; `why`: nobody can say. Nothing is written. */
export async function reviewOwed(o: { root: string; by: LedgerCaller; drafts: readonly string[] }): Promise<{ owed?: string; why?: string }> {
  try {
    return await Desk.all(o.by, o.drafts.map((draft) => ({ root: o.root, draft })), async (desks) => {
      const missing: MarkMissing[] = [];
      for (const d of desks) { const s = await standingOf(ledgerOf(d), { ...d.now, needed: true }); if (s.missing.length) missing.push({ draft: d.place.draft, missing: s.missing }); }
      return missing.length ? { owed: incomplete(missing, desks.length) } : {};
    }, { reading: true });
  } catch (e) { return { [e instanceof LedgerBroken ? "why" : "owed"]: whyNot(e) }; }
}
/** The counts of every draft one mark covers. What two of them list is one difference, and one that another of them found isn't from earlier work. */
function together(works: readonly Standing[], all: readonly MarkCounts[]): MarkCounts {
  const own = new Set(works.flatMap((s) => s.findings.flatMap((x) => (x.work === s.work ? [x.id] : [])))), earlier = new Set(works.flatMap((s) => s.earlier.filter((id) => !own.has(id)))).size;
  const sum = (k: "matches" | "differs" | "unchecked" | "open" | "choices" | "lines") => all.reduce((n, c) => n + (c[k] ?? 0), 0), some = (k: "settled" | "stale" | "journey") => (all.some((c) => c[k]) ? { [k]: true as const } : {});
  return { matches: sum("matches"), differs: sum("differs"), unchecked: sum("unchecked"), open: sum("open"), ...(earlier ? { earlier } : {}), ...(all.every((c) => c.all) ? { all: true as const } : {}), ...some("settled"), ...some("stale"), ...some("journey"),
    ...(sum("choices") ? { choices: sum("choices") } : {}), ...(sum("lines") ? { lines: sum("lines") } : {}) };
}
/** The promises whose list of open differences isn't what it should be. The mark writes none itself. */
async function listsLeft(d: Desk): Promise<Standing["missing"]> {
  const lists = readOpenLists(d.place.root, d.place.draft);
  if ("why" in lists) return [{ why: `its lists of open differences can't be read: ${lists.why}` }];
  const branch = (await approvedAt(d.place.root))(), then = branch ? `and it can't be while ${branch} is approved for landing: mark it done again once it has landed` : "call write_open, then note it";
  const { lists: want, lacks } = (await wantedLists(d.place))(lists), key = (l: readonly string[] | undefined) => [...(l ?? [])].sort().join();
  if (lacks.length) return [{ why: branch ? `an open difference is on no list yet, ${then}` : headingNeeded(lacks) }];
  return [...new Set([...Object.keys(want), ...Object.keys(lists.now)])].filter((id) => key(want[id]) !== key(lists.now[id])).sort()
    .map((subject) => ({ subject, why: `its list of open differences isn't up to date${branch ? ", " : ": "}${then}` }));
}

/** Writes one line in each record that has the mark, where it isn't as far as that yet. */
async function eachWith(id: string, fact: (m: MarkLine) => Parameters<typeof store.append>[1] | null): Promise<boolean> {
  const works = [...(await store.index()).values()].filter((e) => e.marks.has(id)).map((e) => e.work);
  await store.locked(works, () => {
    for (const work of works) {
      const got = store.read(work);
      if (!got || isUnread(got)) throw new LedgerBroken(got ?? { read: "unreadable", why: "it is gone" });
      const f = fold(got.lines), prepared = lastOf(f.marks, (m) => m.id === id), state = stateOf(f, id), next = prepared && state !== "undone" ? fact({ ...prepared, step: state }) : null;
      if (next) store.append(work, next, prepared!.by, { draft: got.header.draft });
    }
  });
  return works.length > 0;
}
const stateOf = (f: ReturnType<typeof fold>, id: string): "prepared" | "complete" | "undone" =>
  f.unmarks.some((u) => u.mark === id) ? "undone" : f.marks.some((m) => m.id === id && m.step === "complete") ? "complete" : "prepared";

/** The mark is kept in its own store: from now on it counts. false: there is no such mark. */
export const completeMark = (id: string): Promise<boolean> =>
  eachWith(id, (m) => (m.step === "complete" ? null : { kind: "mark", id, step: "complete", root: m.root, branch: m.branch, commit: m.commit, works: m.works }));
export const undoMark = (id: string, why: "taken-back" | "new-commit" | "promise-changed" | "undone"): Promise<boolean> => eachWith(id, () => ({ kind: "unmark", mark: id, why }));

/** Those that were prepared and neither kept nor undone: a stop came between. */
export async function openMarks(): Promise<{ id: string; root: string; branch: string; commit: string }[]> {
  const out = new Map<string, { id: string; root: string; branch: string; commit: string }>();
  for (const e of (await store.index()).values()) for (const [id, state] of e.marks) {
    if (state !== "prepared") continue;
    const got = store.read(e.work), m = got && !isUnread(got) ? lastOf(fold(got.lines).marks, (x) => x.id === id) : undefined;
    if (m) out.set(id, { id, root: m.root, branch: m.branch, commit: m.commit });
  }
  return [...out.values()];
}

/** Whether a mark still holds: which promises aren't what they were then, with those its drafts gained or lost since. */
export async function markOf(id: string): Promise<{ state: "prepared" | "complete" | "undone"; changed: string[] } | LedgerUnread | null> {
  const at = [...(await store.index()).values()].filter((e) => e.marks.has(id));
  if (!at.length) return null;
  const changed = new Set<string>();
  let state: "prepared" | "complete" | "undone" = "complete";
  for (const { work } of at) {
    const got = store.read(work);
    if (!got || isUnread(got)) return got ?? { read: "unreadable", why: "it is gone" };
    const f = fold(got.lines), here = stateOf(f, id);
    if (here === "undone" || (here === "prepared" && state === "complete")) state = here;
    // Each folder it covers by itself: one work can be in several. With a folder gone there is nothing left to differ.
    for (const { root, revs, draft = got.header.draft } of f.marks.filter((m) => m.id === id)) {
      const who = revs && draftIdentity(root, draft), held = who && !("why" in who) && who.work === work ? holds(root, draft) : null;
      if (held) for (const p of markChanges(revs!, held)) changed.add(p);
    }
  }
  return { state, changed: [...changed] };
}

/** What a run of the merge queue landed, once for each run. Beside it only the draft tool's own receipt says that a promise landed (`landedByTool`). false: no record of that work. */
export async function recordLanded(work: WorkId, landed: Omit<LandedLine, "kind">): Promise<boolean> {
  return store.locked([work], () => {
    const got = store.read(work);
    if (!got) return false;
    if (isUnread(got)) throw new LedgerBroken(got);
    if (!fold(got.lines).landed.some((l) => l.run === landed.run)) store.append(work, { kind: "landed", ...landed }, SERVER, { draft: got.header.draft });
    return true;
  });
}

/** The reply that ended the turn a call was made in. None when that turn was cut short, or ended with no words. */
function replyTo(branch: readonly HEntry[], call: string): string | undefined {
  const from = branch.findIndex((h) => h.kind === "assistant" && h.blocks.some((b) => b.type === "toolCall" && b.id === call));
  const end = from < 0 ? undefined : branch.slice(from).find((h) => h.kind === "user" || (h.kind === "assistant" && !h.blocks.some((b) => b.type === "toolCall")));
  return end?.kind === "assistant" && end.stop !== "aborted" && end.stop !== "error" && end.blocks.some((b) => b.type === "text" && b.text.trim()) ? end.id ?? undefined : undefined;
}
/** Ties a chat's mark, and the questions its reply put to the user, to the reply of that very turn, once it is there. */
export async function linkReplies(session: string, branch: readonly HEntry[]): Promise<void> {
  for (const e of [...(await store.index()).values()].filter((x) => x.chats.get(session) === "chat" && !x.unread)) await store.locked([e.work], () => {
    const got = store.read(e.work);
    if (!got || isUnread(got)) return;
    const f = fold(got.lines);
    for (const l of got.lines) {
      const waits = l.by.session === session && !f.replies.has(l.seq) && ((l.kind === "mark" && l.step === "complete") || (l.kind === "answer" && l.items.some((i) => i.step === "asked" && i.source.from === "reply")));
      const entry = waits && l.by.call ? replyTo(branch, l.by.call) : undefined;
      if (entry) store.append(e.work, { kind: "reply", of: l.seq, session, entry }, SERVER, { draft: got.header.draft });
    }
  });
}
