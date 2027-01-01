// Which record belongs to a draft, and what it says of the draft as it is now.
import { statSync, writeFileSync, renameSync, readFileSync, rmSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import type { FindingId, KeptDraft, LedgerCaller, LedgerUnread, LineBy, OfficialStanding, Standing, WorkId, WorkRef } from "../../shared/spec-ledger";
import { ReviewedCode } from "../session-spec-code";
import { withDraftsLock } from "../spec-drafts-state";
import { execGit } from "../worktrees";
import { fold, type Folded, type FoldedFinding } from "./fold";
import { draftFolder, draftIdentity, type HeldDraft, holds } from "./held";
import { sessions } from "./sessions";
import { keptOf, landedLists, type Now, officialOf, standingOf } from "./standing";
import { isUnread, type LedgerEntry, LedgerStore } from "./store";

export const store = new LedgerStore();

export const byOf = (c: LedgerCaller): LineBy => ({
  role: c.kind, session: c.session, chat: c.chat, name: c.name, ...(c.worker ? { worker: c.worker } : {}), ...(c.seat ? { duty: c.seat.duty } : {}), ...(c.call ? { call: c.call } : {}),
});
export const SERVER: LineBy = { role: "server" };

const isThere = (root: string) => !!statSync(root, { throwIfNoEntry: false })?.isDirectory();
export async function commitOf(root: string): Promise<string | null> {
  const r = await execGit(["rev-parse", "--verify", "-q", "HEAD"], { cwd: root }).catch(() => undefined);
  return r?.code === 0 ? r.stdout.trim() || null : null;
}

/** The draft's own id, given to it now when it has none. Under the drafts lock, as every write of a draft is. */
export async function ensureWork(root: string, draft: string): Promise<{ work: WorkId; made?: string } | { refused: string }> {
  const had = draftIdentity(root, draft);
  if (!had) return { refused: `There is no draft ${draft} in ${root}.` };
  if ("why" in had) return { refused: `The draft ${draft} can't be used: ${had.why}.` };
  if (had.work) return { work: had.work, ...(had.made ? { made: had.made } : {}) };
  const file = join(draftFolder(root, draft), "draft.json");
  const got = await withDraftsLock(join(root, ".sova/spec/drafts"), () => {
    const now = draftIdentity(root, draft);
    if (!now || "why" in now) throw Error("it went away");
    if (now.work) return { work: now.work, ...(now.made ? { made: now.made } : {}) };
    const work = `wk_${randomUUID()}`, d = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
    // Beside its name, as a new draft has it.
    const { format, name, ...rest } = d, next = `${file}.${process.pid}.tmp`;
    try {
      writeFileSync(next, `${JSON.stringify({ ...(format === undefined ? {} : { format }), ...(name === undefined ? {} : { name }), work, ...rest }, null, 2)}\n`, { flag: "wx" });
      renameSync(next, file);
    } catch (e) { rmSync(next, { force: true }); throw e; }
    return { work, ...(now.made ? { made: now.made } : {}) };
  }).catch((e: unknown) => ({ failed: e instanceof Error ? e.message : String(e) }));
  if ("failed" in got) return { refused: `The draft ${draft} can't get its id: ${got.failed}.` };
  return got.busy ? { refused: "Another step is writing the project's drafts. Call again in a moment." } : got.value;
}

/** The differences a call names, and which of them it may reach though no promise of its draft lists them. */
export interface Reach { named: readonly FindingId[]; mine(work: LedgerEntry, x: FoldedFinding): boolean }
/** The differences of other works that the promises a draft changes list, or with the draft gone listed when it landed.
 * With them those a call names, when any promise of the draft or of its base lists them, or they are the caller's. */
export async function foreignOf(root: string, held: HeldDraft | null, own: WorkId, reach?: Reach): Promise<Now["foreign"]> {
  const out = new Map<FindingId, { work: WorkId; from: Folded }>();
  const areas = new Set(held?.promises.flatMap((p) => [p.id, held.areaOf(p.id)])), mine = store.read(own), f = mine && !isUnread(mine) ? fold(mine.lines) : undefined;
  const own_ = f?.findings, landed = held || !f ? [] : Object.values(landedLists(f, root) ?? {}).flat();
  const named = reach?.named ?? [], listed = new Set([...landed, ...[...areas].flatMap((id) => [...(held!.open.get(id) ?? []), ...(held!.openBefore.get(id) ?? [])])]);
  if (named.length && held) for (const ids of [...held.open.values(), ...held.openBefore.values()]) for (const id of ids) if (named.includes(id)) listed.add(id);
  const ids = new Set([...named, ...listed].filter((id) => !own_?.has(id)));
  if (!ids.size) return out;
  const all = await store.index();
  for (const id of ids) for (const e of all.values()) {
    if (e.work === own || !e.finds.has(id)) continue;
    const there = store.read(e.work), from = there && !isUnread(there) ? fold(there.lines) : undefined, x = from?.findings.get(id);
    if (x && (listed.has(id) || reach!.mine(e, x))) out.set(id, { work: e.work, from: from! });
    break;
  }
  return out;
}

/** What a draft and its checkout are now, for one reading of its record. `held`: null where another draft has its name. */
export async function nowOf(root: string, draft: string, work: WorkId, needed: boolean, code = new ReviewedCode(), reach?: Reach): Promise<Now> {
  const there = isThere(root), found = there ? holds(root, draft) : null, held = found && (found.work === undefined || found.work === work) ? found : null;
  return { root, held, there, commit: there ? await commitOf(root) : null, code, needed, foreign: await foreignOf(root, held, work, reach), working: (s) => sessions().working(s) };
}

export async function standing(p: { root: string; draft: string; work?: WorkId }, o: { needed: boolean }): Promise<Standing | LedgerUnread | null> {
  let { work } = p;
  if (!work) {
    const who = draftIdentity(p.root, p.draft);
    if (!who || "why" in who || !who.work) return null;
    work = who.work;
  }
  const ledger = store.read(work);
  return !ledger || isUnread(ledger) ? ledger : standingOf(ledger, await nowOf(p.root, p.draft, work, o.needed));
}

export async function keptDraft(work: WorkId, root: string): Promise<KeptDraft | LedgerUnread | null> {
  const ledger = store.read(work);
  return !ledger || isUnread(ledger) ? ledger : keptOf(fold(ledger.lines), root);
}

/** The works a session wrote to, itself or through a worker, and those of these folders. Oldest first. */
export async function worksOf(session: string, roots: readonly string[]): Promise<WorkRef[]> {
  const out: WorkRef[] = [], all = await store.index();
  for (const e of all.values()) {
    if (!e.work.startsWith("wk_")) continue;
    const wrote = e.chats.get(session) ?? (e.workers.has(session) ? "worker" as const : undefined);
    for (const root of e.roots) if (wrote || roots.includes(root)) out.push({ work: e.work, root, draft: e.header.draft, ...(e.header.made ? { made: e.header.made } : {}), ...(wrote ? { wrote } : {}), ...(e.unread ? { unread: e.unread } : {}) });
  }
  const when = (w: WorkRef) => Date.parse(w.made ?? "") || Date.parse(all.get(w.work)!.header.at) || 0;
  return out.sort((a, b) => when(a) - when(b));
}

export const officialWork = (chat: string): WorkId => `chat_${chat}`;
export async function officialStanding(session: string, roots: readonly string[]): Promise<OfficialStanding[]> {
  const ledger = store.read(officialWork(session));
  if (!ledger || isUnread(ledger)) return [];
  const f = fold(ledger.lines), code = new ReviewedCode();
  const out: OfficialStanding[] = [];
  for (const root of roots) if (f.reviews.some((r) => r.begin.root === root)) {
    const there = isThere(root);
    out.push(await officialOf(ledger, { root, held: null, there, commit: there ? await commitOf(root) : null, code, needed: false, foreign: new Map(), working: () => false }));
  }
  return out;
}
