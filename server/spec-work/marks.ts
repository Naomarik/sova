// The done mark and what landed, as the record keeps them. A mark is written in two steps, so that a stop between the
// record and the mark's own store is finished or undone at the next start; only a complete one counts.
import { randomUUID } from "node:crypto";
import type { LandedLine, LedgerCaller, LedgerUnread, MarkCounts, MarkLine, Standing, WorkId } from "../../shared/spec-ledger";
import { approvedAt, readOpenLists } from "../spec-open-lists";
import { nameOf, some } from "./answers";
import { Desk, Refused } from "./desk";
import { fold, lastOf } from "./fold";
import { draftIdentity, holds } from "./held";
import { wantedLists } from "./open-lists";
import { ledgerOf } from "./review-ops";
import { markChanges, standingOf } from "./standing";
import { isUnread, LedgerBroken } from "./store";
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
      const at: { d: Desk; s: Standing }[] = [], missing: MarkMissing[] = [];
      for (const d of desks) {
        const s = await standingOf(ledgerOf(d), { ...d.now, needed: true }), lacks = [...s.missing];
        if (!lacks.length) lacks.push(...await listsLeft(d));
        if (lacks.length) missing.push({ draft: d.place.draft, missing: lacks });
        at.push({ d, s });
      }
      if (missing.length) {
        const all = missing.flatMap((m) => m.missing.map((x) => `${missing.length > 1 || desks.length > 1 ? `${m.draft}, ` : ""}${x.subject ? `${nameOf(x.subject)}: ` : ""}${x.why}`));
        return { refused: `The review isn't complete: ${some(all)}.`, missing };
      }
      const id = randomUUID(), works = desks.map((d) => d.place.work), line = { kind: "mark" as const, id, root: o.root, branch: o.branch, commit: o.commit, works };
      const sum = (k: keyof MarkCounts) => at.reduce((n, { s }) => n + s.counts[k], 0);
      for (const { d, s } of at) {
        const { matches, differs, unchecked, open } = s.counts, pins = d.held.promises.flatMap((p) => (p.pin ? [[p.id, p.pin] as const] : []));
        d.add({ ...line, step: "prepared", plan: s.plan!.seq, pins: Object.fromEntries(pins), revs: Object.fromEntries(d.held.promises.map((p) => [p.id, p.rev])), counts: { matches, differs, unchecked, open } });
      }
      return { id, covers: desks.map((d) => ({ draft: d.place.draft, work: d.place.work })), counts: { matches: sum("matches"), differs: sum("differs"), unchecked: sum("unchecked"), open: sum("open") } };
    });
  } catch (e) {
    if (e instanceof Refused) return { refused: e.message };
    if (e instanceof LedgerBroken) return { refused: `Sova can't use the record of this work's review: ${e.unread.read === "damaged" ? "it is damaged" : "it can't be read"} (${e.unread.why}).` };
    throw e;
  }
}
/** The promises whose list of open differences isn't what it should be. The mark writes none itself. */
async function listsLeft(d: Desk): Promise<Standing["missing"]> {
  const lists = readOpenLists(d.place.root, d.place.draft);
  if ("why" in lists) return [{ why: `its lists of open differences can't be read: ${lists.why}` }];
  const branch = (await approvedAt(d.place.root))(), then = branch ? `and it can't be while ${branch} is approved for landing: mark it done again once it has landed` : "call write_open, then note it";
  const want = (await wantedLists(d.place))(lists), key = (l: readonly string[] | undefined) => [...(l ?? [])].sort().join();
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
    const f = fold(got.lines), here = stateOf(f, id), revs = lastOf(f.marks, (m) => m.id === id && !!m.revs), who = revs && draftIdentity(revs.root, got.header.draft);
    if (here === "undone" || (here === "prepared" && state === "complete")) state = here;
    // With the draft gone there is nothing left to differ.
    const held = who && !("why" in who) && who.work === work ? holds(revs!.root, got.header.draft) : null;
    if (held) for (const p of markChanges(revs!.revs!, held)) changed.add(p);
  }
  return { state, changed: [...changed] };
}

/** What a run of the merge queue landed, once for each run. Nothing else says that a promise landed. false: no record of that work. */
export async function recordLanded(work: WorkId, landed: Omit<LandedLine, "kind">): Promise<boolean> {
  return store.locked([work], () => {
    const got = store.read(work);
    if (!got) return false;
    if (isUnread(got)) throw new LedgerBroken(got);
    if (!fold(got.lines).landed.some((l) => l.run === landed.run)) store.append(work, { kind: "landed", ...landed }, SERVER, { draft: got.header.draft });
    return true;
  });
}

/** Ties a chat's mark, and the questions its reply put to the user, to that reply once it is there. */
export async function linkReplies(session: string, entry: string): Promise<void> {
  for (const e of [...(await store.index()).values()].filter((x) => x.chats.get(session) === "chat" && !x.unread)) await store.locked([e.work], () => {
    const got = store.read(e.work);
    if (!got || isUnread(got)) return;
    const f = fold(got.lines);
    for (const l of got.lines) {
      const waits = l.by.session === session && !f.replies.has(l.seq) && ((l.kind === "mark" && l.step === "complete") || (l.kind === "answer" && l.items.some((i) => i.step === "asked" && i.source.from === "reply")));
      if (waits) store.append(e.work, { kind: "reply", of: l.seq, session, entry }, SERVER, { draft: got.header.draft });
    }
  });
}
