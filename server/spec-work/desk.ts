// One call at work on one record: whose draft it is of, everything read once, and what it adds. Every operation of the
// review tool runs on one of these, inside the record's queue.
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { canonical, isWithin } from "../../pi-config/extensions/worktrees/state.ts";
import { listedDrafts, parseAgreed, readAgreed } from "../../pi-config/extensions/spec/core/agreed.mjs";
import type { FindingRound, LedgerCaller, LedgerFact, LedgerLine, LineBy, LineOf, Subject, WorkId } from "../../shared/spec-ledger";
import { ownDraft } from "../spec-kept";
import { reviewNeeded } from "../spec-review-needed";
import { decisionAt, fold, GONE, onHeading, type Folded, type FoldedFinding, lastOf, roundOf } from "./fold";
import { DRAFT_NAME, draftFolder, draftIdentity, type HeldDraft, holds, rootAt, rowsOf } from "./held";
import { landedByTool, landedStill, refreshedAway } from "./receipts";
import { awaited, decisionsWith, goneFrom, isChoice, owedAnew, type Named, type Now, Reviewed, settled, shownTo, stateOf, subjectsOf } from "./standing";
import { isUnread, LedgerBroken, type LedgerEntry } from "./store";
import { byOf, ensureWork, foldNow, foreignOf, nowOf, type Reach, SERVER, store } from "./works";

/** Why a call is refused, as the agent reads it. Nothing was saved. */
export class Refused extends Error {}
export const refuse = (why: string): never => { throw new Refused(why); };

// ── Which draft ──────────────────────────────────────────────────────────────

export interface Place { root: string; draft: string; work?: WorkId }

const folderAt = (caller: LedgerCaller, root: string): string => canonical(root.startsWith("/") ? root : join(caller.roots[0] ?? "/", root));
/** The folder a call names, or each the caller may name. */
export function rootsFor(caller: LedgerCaller, root: string | undefined): string[] {
  if (!root) return [...new Set(caller.roots.map(rootAt))];
  const at = folderAt(caller, root);
  if (!caller.roots.some((r) => isWithin(at, r) || at === rootAt(r))) refuse(`${root} is outside this session's folder and its tracked worktrees (${caller.roots.join(", ")}).`);
  return [rootAt(at)];
}

/** Every draft here with an agreed list and an identity, landed or not. */
function withList(root: string): { draft: string; work: WorkId }[] {
  let names: string[] = [];
  try { names = readdirSync(join(root, ".sova/spec/drafts")); } catch { /* there are none */ }
  return names.filter((name) => DRAFT_NAME.test(name)).sort().flatMap((draft) => {
    const who = draftIdentity(root, draft);
    return who && !("why" in who) && who.work && readAgreed(draftFolder(root, draft)).state !== "none" ? [{ draft, work: who.work }] : [];
  });
}

/** Whether a draft is this chat's, or this worker's chat's, by the one rule there is for it (`ownDraft`). */
function isOwn(caller: LedgerCaller, { root, draft }: Place, index: ReadonlyMap<WorkId, LedgerEntry>): boolean {
  const who = draftIdentity(root, draft), agreed = readAgreed(draftFolder(root, draft));
  if (!who || "why" in who) return false;
  return ownDraft({
    tracked: caller.kind === "chat" && root !== rootAt(caller.roots[0]!), chats: agreed.state === "ok" ? parseAgreed(agreed.text).sections.map((s) => s.chat) : [], session: caller.chat,
    made: Date.parse(who.made ?? "") || undefined, touches: [], copy: !!who.work && index.get(who.work)?.chats.get(caller.chat) === "chat",
  });
}

/** Whether the record of a work names the caller's chat. */
export const isMine = (caller: LedgerCaller) => (e: LedgerEntry): boolean => e.chats.has(caller.chat);
/** Whether a work was ever in the folder a call names, if it names one. That folder may be gone. */
export const isAt = (caller: LedgerCaller, root: string | undefined) => (e: LedgerEntry): boolean => { const at = root && folderAt(caller, root); return !at || e.roots.has(at) || e.roots.has(rootAt(at)); };
/** How a question of a work is named to the caller: by its number, and with its work where another of this chat's has that number too. */
export async function numberIn(caller: LedgerCaller, work: WorkId): Promise<(id: string) => string> {
  const taken = new Set<string>();
  for (const e of (await store.index()).values()) if (e.work !== work && isMine(caller)(e)) { const got = store.read(e.work); if (got && !isUnread(got)) for (const id of fold(got.lines).asked.keys()) taken.add(id); }
  return (id) => (taken.has(id) ? `${work}:${id}` : id);
}
/** The differences a call names: it reaches those of every work of this chat, its draft there or not. */
export const reachOf = (caller: LedgerCaller, named: readonly string[]): Reach => ({ named: named.map((id) => id.trim()), mine: isMine(caller) });

/** `kept`: a draft that is gone is enough, known from the chat's own records: by its name, or by a difference the call names. */
export async function placeOf(caller: LedgerCaller, call: { draft?: string; root?: string; finds?: readonly string[] }, kept = false): Promise<Place> {
  if (caller.seat) {
    const { root, draft, work } = caller.seat, there = draftIdentity(root, draft);
    if (!there || "why" in there || there.work !== work) refuse(`The draft you were given to review, ${draft}, isn't there any more.`);
    return { root, draft, work };
  }
  const roots = rootsFor(caller, call.root);
  let { draft } = call;
  const named = JSON.stringify(call).match(/find_[\w-]+/g) ?? [];
  const past = async (is: (e: LedgerEntry) => boolean): Promise<Place | undefined> => {
    if (!kept) return;
    const e = [...(await store.index()).values()].filter((x) => !x.unread && isMine(caller)(x) && is(x)).sort((a, b) => ((a.header.made ?? a.header.at) < (b.header.made ?? b.header.at) ? -1 : 1)).at(-1), root = e && [...e.roots].at(-1);
    return root ? { root, draft: e.header.draft, work: e.work } : undefined;
  };
  /** Of several drafts, the one whose work has a difference the call names, else the one that lists one; else all of them. */
  const meant = async (of: Place[]): Promise<Place[]> => {
    const index = await store.index(), has = of.filter((d) => { const w = d.work ?? (draftIdentity(d.root, d.draft) as { work?: WorkId } | null)?.work; return w && named.some((id) => index.get(w)?.finds.has(id)); });
    if (has.length) return has;
    const lists = of.filter((d) => [...holds(d.root, d.draft)?.open.values() ?? []].some((ids) => named.some((id) => ids.includes(id))));
    return lists.length ? lists : of;
  };
  const byFind = () => past((e) => named.some((id) => e.finds.has(id)));
  if (draft === undefined) {
    let found = roots.flatMap((root) => listedDrafts(root).map((d) => ({ root, draft: d.name })));
    // None is under way: those that landed as they are, for what comes in late. Of several, the one whose difference is named.
    if (!found.length) {
      found = (await meant(roots.flatMap((root) => withList(root).map((d) => ({ root, ...d }))))).map(({ root, draft }) => ({ root, draft }));
    }
    if (found.length > 1) {
      // A main folder keeps other chats' drafts too: one of them is never meant where this chat has its own.
      const index = await store.index(), own = found.filter((f) => isOwn(caller, f, index));
      if (own.length) found = own;
    }
    if (found.length === 1) return found[0]!;
    if (found.length) refuse(`Name the draft (and root): ${found.map((f) => `${f.draft} in ${f.root}`).join(", ")}.`);
    return await byFind() ?? refuse("There is no draft with an agreed list here. Name the draft.");
  }
  if (!DRAFT_NAME.test(draft)) refuse(`${draft} is no draft's name.`);
  let at = roots.filter((root) => draftIdentity(root, draft!)).map((root): Place => ({ root, draft: draft! }));
  if (at.length > 1) at = await meant(at);
  if (at.length === 1) return at[0]!;
  const folders = at.map((d) => d.root).join(", ");
  // A card has no root to name.
  if (at.length) refuse(call.finds ? `${draft} is in ${at.length} folders, and the differences asked about don't tell which is meant (${folders}). Ask about the differences of one piece of work, each by the id its review has for it.` : `${draft} is in ${at.length} folders: name one in root (${folders}).`);
  return await past((e) => e.header.draft === draft) ?? await byFind() ?? refuse(`There is no draft ${draft} in ${roots.join(", ")}.`);
}

/** Whether the done mark needs this draft's reviews, as the mark itself asks. Where it can't be told, they are taken as needed. */
const isNeeded = async (chat: string, root: string, draft: string): Promise<boolean> => (await reviewNeeded(chat, root, draft)) !== false;

// ── The call at work ─────────────────────────────────────────────────────────

export interface DeskOptions { reading?: true; reach?: Reach }
/** One difference and the record it lives in. */
export interface Known { x: FoldedFinding; work: WorkId; from: Folded }

export class Desk {
  private looked: Reviewed | undefined;
  private readonly folds = new WeakMap<readonly LedgerLine[], Folded>();
  private constructor(readonly caller: LedgerCaller, readonly place: Required<Place>, readonly now: Now, private readonly made: string | undefined, private readonly ours: ReadonlySet<WorkId>) {}

  /** Runs `act` with nothing else writing to this record, or to those with differences its promises list. `reading`: adds nothing.
   * `reach`: the differences the call names. */
  static async at<T>(caller: LedgerCaller, place: Place, act: (d: Desk) => Promise<T>, o: DeskOptions = {}): Promise<T> {
    return Desk.all(caller, [place], ([d]) => act(d!), o);
  }
  /** The same on several records at once, for what is recorded in all of them or in none. */
  static async all<T>(caller: LedgerCaller, places: readonly Place[], act: (d: Desk[]) => Promise<T>, o: DeskOptions = {}): Promise<T> {
    const at: { place: Required<Place>; made?: string; ours: Set<WorkId> }[] = [];
    for (const place of places) {
      const id = place.work ? { work: place.work } : o.reading ? draftIdentity(place.root, place.draft) : await ensureWork(place.root, place.draft);
      if (!id || "refused" in id || "why" in id || !id.work) return refuse(id && "refused" in id ? id.refused : NONE);
      const { work } = id, foreign = await foreignOf(place.root, holds(place.root, place.draft), work, o.reach);
      at.push({ place: { ...place, work }, ...("made" in id && typeof id.made === "string" ? { made: id.made } : {}), ours: new Set([work, ...[...foreign.values()].map((x) => x.work)]) });
    }
    return store.locked(at.flatMap((x) => [...x.ours]), async () => {
      const desks: Desk[] = [];
      for (const { place, made, ours } of at) {
        const got = store.read(place.work);
        if (got && isUnread(got)) throw new LedgerBroken(got, place.draft);
        if (!got && o.reading) refuse(NONE);
        const now = await nowOf(place.root, place.draft, place.work, await isNeeded(caller.chat, place.root, place.draft), undefined, o.reach);
        desks.push(new Desk(caller, place, now, made, ours));
      }
      if (!o.reading) for (const d of desks) { await d.snapshot(); d.tell(); }
      const out = await act(desks);
      // An answer alone can have settled one.
      if (!o.reading) for (const d of desks) d.accepts();
      return out;
    });
  }

  get f(): Folded { return this.foldOf(this.place.work) ?? fold(NOTHING); }
  private foldOf(work: WorkId): Folded | undefined {
    const got = store.read(work);
    if (!got || isUnread(got)) return;
    let had = this.folds.get(got.lines);
    if (!had) this.folds.set(got.lines, had = foldNow(got));
    return had;
  }
  get held(): HeldDraft { return this.now.held ?? refuse(`The draft ${this.place.draft} isn't there any more.`); }
  /** What is reviewed and what isn't, by the record as it is this moment. */
  get reviewed(): Reviewed {
    const { f } = this;
    return this.looked?.f === f ? this.looked : (this.looked = new Reviewed(f, this.now, subjectsOf(f, this.now)));
  }

  add(fact: LedgerFact, by: LineBy = byOf(this.caller)): LedgerLine {
    return store.append(this.place.work, fact, by, { draft: this.place.draft, ...(this.made ? { made: this.made } : {}) });
  }
  /** To another work's record, where one of its differences moved. */
  addTo(work: WorkId, fact: LedgerFact, by: LineBy = byOf(this.caller)): LedgerLine {
    return store.append(work, fact, by, { draft: "" });
  }

  /** What the draft holds now, in what changed since the last time, and what that settles elsewhere. */
  async snapshot(): Promise<void> {
    const { held } = this.now;
    if (!held) return;
    // Landed and refreshed in one turn: its landing goes on record before the rows are saved anew, which wouldn't have it.
    const gone = refreshedAway(this.f, held);
    if (gone.length) {
      for (const l of await landedByTool(held, this.f.landed, gone)) this.add({ kind: "landed", ...l }, SERVER);
      this.now.still = await landedStill(this.f, held);
    }
    const mine = this.f.snapshots.filter((s) => s.root === this.place.root), list = lastOf(mine, (s) => s.list)?.list, rowsNow = (h: HeldDraft) => [...rowsOf(h), ...(this.now.still ?? []).flatMap(({ id, row }) => (h.promises.some((p) => p.id === id) ? [] : [row]))], rows = rowsNow(held), beside = held.beside;
    const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b), had = lastOf(mine, (s) => s.rows)?.rows ?? [], ids = new Set(rows.flatMap((r) => (r.change === "removed" ? [] : [r.id])));
    let whole = !held.problems.length;
    // A folder being deleted loses its files one at a time: a promise that went counts only when it is so a moment later.
    if (whole && had.some((r) => r.change !== "removed" && !ids.has(r.id))) {
      await new Promise((done) => setTimeout(done, AGAIN_MS));
      const then = holds(this.place.root, this.place.draft);
      whole = !!then && !then.problems.length && same(rowsNow(then), rows);
    }
    const next = {
      ...(held.list && held.list.hash !== list?.hash ? { list: held.list } : {}),
      // A draft that can't be read whole says nothing of what is no longer in it.
      ...(whole && !same(rows, had) ? { rows } : {}),
      ...(!same(beside, lastOf(mine, (s) => s.beside)?.beside) ? { beside } : {}),
    };
    if (Object.keys(next).length) this.add({ kind: "snapshot", root: this.place.root, ...next }, { ...SERVER, ...(this.caller.chat ? { chat: this.caller.chat } : {}) });
    await this.landings();
    this.accepts();
  }
  /** What the draft tool made official since, and nothing else. */
  async landings(): Promise<void> {
    for (const l of this.now.held ? await landedByTool(this.now.held, this.f.landed) : []) this.add({ kind: "landed", ...l }, SERVER);
  }
  /** Another work's difference is settled here once the decision that accepts it is on the promise's record in this draft, or
   * none can go there. */
  private accepts(): void {
    if (!this.now.held || !this.now.foreign.size) return;
    const there = decisionsWith(this.f, this.now.held, true), at = lastOf(this.f.snapshots, (s) => s.root === this.place.root && !!s.rows)?.seq;
    for (const [find, { work }] of this.now.foreign) {
      const x = this.known(find)?.x, r = x && roundOf(x);
      if (at === undefined || !r?.answer?.released || r.answer.choice !== "accept" || x!.acceptedThere !== undefined || !this.undecided({ x: x!, work }) && !there.has(decisionAt(x!.finding.home, r.answer.decision)) && !there.has(decisionAt(x!.finding.home, GONE))) continue;
      if (this.ours.has(work)) this.addTo(work, { kind: "from", work: this.place.work, line: at, root: this.place.root, accepted: [{ find, round: r.n }] }, SERVER);
    }
  }

  /**
   * Tells the records of other works what a review or a fix here did to their differences. The fact is in this record
   * first; a stop before the other was told is made good by the next call, or at the next start (`catchUp`).
   */
  tell(): void {
    if (this.now.foreign.size) tells(this.place.work, this.f, this.ours, (id) => this.known(id)?.work);
  }

  // ── the differences ────────────────────────────────────────────────────────
  known(id: string): Known | undefined {
    const own = this.f.findings.get(id);
    if (own) return { x: own, work: this.place.work, from: this.f };
    for (const [find, at] of this.now.foreign) if (find === id) {
      const from = this.foldOf(at.work) ?? at.from, x = from.findings.get(id);
      return x && { x, work: at.work, from };
    }
  }
  state(k: Known) { return stateOf(k.x, k.from, decisionsWith(k.from, this.now.held, k.work === this.place.work)); }
  /** This work's first, then those of others that its promises list. */
  private all(): (Known & Named)[] {
    return [...this.f.findings.keys(), ...this.now.foreign.keys()].flatMap((id) => { const k = this.known(id); return k ? [{ ...k, own: k.work === this.place.work }] : []; });
  }
  /** Those that aren't settled, choices left to the chat among them. */
  unsettled(): (Known & Named)[] { return this.all().filter((k) => !settled(this.state(k))); }
  /** Those a review of any of these is shown. */
  shown(...to: Subject[]): Known[] { const others = this.reviewed.others(); return this.unsettled().filter((k) => shownTo(k, this.now.held, others).some((s) => to.includes(s))); }
  /** What is owed a review though it is as it was read, and why. */
  owed(): Promise<Map<Subject, string>> { return owedAnew(this.reviewed, this.all(), this.place.work); }
  /** What the done mark waits for, once the division is settled and covers the draft. */
  async awaited(): Promise<Set<Subject>> { return awaited(this.reviewed, await this.owed()); }
  /** No decision can go where it is kept: a released accept settles it alone. */
  undecided({ x, work }: Pick<Known, "x" | "work">): boolean { return onHeading(x) || goneFrom(this.held, x, work === this.place.work) || this.held.promises.some((p) => p.id === x.finding.home && p.change === "removed"); }
  open(): Known[] { return this.unsettled().filter((k) => !isChoice(k.x)); }
}
/** One record's reviews and fixes, told to those of `works` whose differences they moved and that don't know yet. Inside their queues. */
function tells(own: WorkId, f: Folded, works: Iterable<WorkId>, workOf: (find: string) => WorkId | undefined): number {
  let n = 0;
  const each = (seq: number, root: string, by: LineBy, parts: { [K in "fixed" | "still" | "settled" | "mistaken"]?: readonly FindingRound[] }) => {
    for (const work of works) {
      const mine = Object.entries(parts).flatMap(([k, at]) => { const some = (at ?? []).filter((x) => workOf(x.find) === work); return some.length ? [[k, some] as const] : []; });
      const there = mine.length && work !== own ? store.read(work) : null;
      if (!there || isUnread(there) || fold(there.lines).told.has(`${own} ${seq}`)) continue;
      store.append(work, { kind: "from", work: own, line: seq, root, ...Object.fromEntries(mine) }, by, { draft: "" });
      n++;
    }
  };
  for (const { line, begin } of f.reviews) if (line.moves) each(line.seq, begin.root, line.by, { still: line.still, settled: line.settled, ...(line.mistaken ? { mistaken: line.mistaken } : {}) });
  for (const line of f.resultLines) each(line.seq, line.root, line.by, { fixed: line.items.flatMap((i) => (i.fixes && i.said === "met" ? [i.fixes] : [])) });
  return n;
}
/** At a start: what a stop between two records kept one of them from being told. Answers how many lines that was. */
export async function catchUp(): Promise<number> {
  const all = await store.index(), found = new Map([...all.values()].flatMap((e) => [...e.finds].map((id) => [id, e.work] as const)));
  let n = 0;
  for (const e of [...all.values()]) {
    const works = [...new Set([...e.moved].flatMap((id) => found.get(id) ?? []))].filter((w) => w !== e.work);
    if (works.length && !e.unread) await store.locked([e.work, ...works], () => { const got = store.read(e.work); if (got && !isUnread(got)) n += tells(e.work, fold(got.lines), works, (id) => found.get(id)); }).catch(() => { /* the next call on that draft tells it */ });
  }
  return n;
}

const AGAIN_MS = 300;
const NONE = "Nothing is on record for this draft yet. Call plan first.";
const NOTHING: readonly LedgerLine[] = [];

/** The seat's own work that isn't done. */
export const heldBy = (f: Folded, session: string) => [...f.assigns.values()].filter((a) => a.line.to === session && a.released === undefined);
export type AssignLine = LineOf<"assign">;
