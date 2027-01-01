import { readFile, readdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { MergeHistory } from "./merge-queue/history";
import { LANDED_DRAFTS_FILE, type LandedDraftsRecord } from "./merge-queue/landed-drafts";
import { projectKey } from "./merge-queue/store";
import type { SpecHistoryEvent } from "./spec-history";
import { ofDraft } from "./spec-kept";
import { stateRoot } from "./state-root";

type Result = "unknown" | "landed" | "unreadable";
/** Whether a landing of this session, in the change's own worktree, made this change official. */
export interface LandingReader {
  /** `changedAt`, epoch ms: the newest change on record. Words alone prove no landing from before it: it can have changed
   * the record, which they don't tell. */
  (projectRoot: string, sessionId: string, event: SpecHistoryEvent, words?: string, changedAt?: number): Promise<Result>;
  /** The newest landing of this session in this worktree, with its specs or without; undefined: none is on record.
   * `before`, epoch ms: of those from before then, one that doesn't say when it landed included. Rejects when the history can't be read. */
  newest?(projectRoot: string, sessionId: string, worktree: string, before?: number): Promise<{ target: string; commit: string; at?: string } | undefined>;
  /** The first landing of one draft, whatever landed since: the first whose receipt names it, else the first that names no
   * draft at all and was approved (landed, where that isn't known) at or after the draft was made (`made`, epoch ms). One
   * from before that is of an earlier draft, though it may name one so called. `before`, epoch ms: when the next draft of
   * the name was made, from when on neither is this one's. Rejects as `newest` does. */
  first?(projectRoot: string, sessionId: string, worktree: string, draft: string, made?: number, before?: number): Promise<{ target: string; commit: string; at?: string; approvedAt?: string } | undefined>;
}
const missing = (error: unknown) => (error as NodeJS.ErrnoException).code === "ENOENT";

/** A single page read. Never open a queue (that would reconcile and write it). The
 * immutable history identifies the session, worktree and successful run. Its docs
 * step alone can attest to this draft's exact promise, even after draft cleanup. `words`: that cleanup
 * left no version to compare, so the words and baseline of the change (wordsPin) may speak for it. */
export function createLandingReader(state = stateRoot()): LandingReader {
  const histories = new Map<string, Promise<ReturnType<MergeHistory["readMonth"]>>>();
  const records = new Map<string, Promise<LandedDraftsRecord | undefined>>();
  async function load(dir: string) {
    const history = new MergeHistory(dir);
    // months() silently treats an unreadable directory as empty.
    const files = await readdir(history.dir).catch(e => { if (missing(e)) return []; throw e; });
    return files.filter(f => /^\d{4}-\d\d\.jsonl$/.test(f)).flatMap(f => history.readMonth(f.slice(0, 7), true));
  }
  async function receipt(file: string): Promise<LandedDraftsRecord | undefined> {
    try { return JSON.parse(await readFile(file, "utf8")); }
    catch (error) { if (missing(error)) return; throw error; }
  }
  const rows = (dir: string) => {
    if (!histories.has(dir)) histories.set(dir, load(dir));
    return histories.get(dir)!;
  };
  const dirOf = (projectRoot: string) => join(state, "merge-queue", projectKey(projectRoot));
  /** Its landings of this session in this worktree. A branch's name proves neither. */
  const landedIn = async (dir: string, sessionId: string, worktree: string) => (await rows(dir)).flatMap(({ state, entry: e }) =>
    state === "landed" && e && e.session === sessionId && e.worktree && resolve(e.worktree) === resolve(worktree) && e.landed?.sha ? [{ ...e, landed: e.landed }] : []);
  type Landed = Awaited<ReturnType<typeof landedIn>>[number];
  /** What its docs step made official, when it landed with its specs. */
  const receiptOf = async (dir: string, e: Landed) => {
    const run = e.runs.at(-1);
    if (e.approval?.withoutSpecs || !run || !/^mr_[a-z0-9]+$/.test(run)) return;
    const file = join(dir, "runs", run, LANDED_DRAFTS_FILE);
    if (!records.has(file)) records.set(file, receipt(file));
    const record = await records.get(file);
    return record?.commit === e.landed.sha ? record.drafts : undefined;
  };
  const timeOf = (e: Landed) => Date.parse(e.landed.at);
  const wire = (e: Landed) => ({ target: e.target, commit: e.landed.sha.slice(0, 7), ...(e.landed.at ? { at: e.landed.at } : {}) });
  const read = async (projectRoot: string, sessionId: string, event: SpecHistoryEvent, words?: string, changedAt = -Infinity): Promise<Result> => {
    if (!sessionId || event.kind !== "change" || (!event.pin && !words)) return "unknown";
    const dir = dirOf(projectRoot);
    try {
      for (const e of await landedIn(dir, sessionId, event.root)) {
        const proof = (await receiptOf(dir, e))?.[event.draft];
        if ((event.pin && proof?.pins?.[event.id] === event.pin) || (words && proof?.words?.[event.id] === words && !(changedAt > timeOf(e)))) return "landed";
      }
      return "unknown";
    } catch { return "unreadable"; }
  };
  return Object.assign(read, {
    newest: async (projectRoot: string, sessionId: string, worktree: string, before = Infinity) => {
      const all = sessionId ? await landedIn(dirOf(projectRoot), sessionId, worktree) : [];
      const last = all.filter(e => !(timeOf(e) >= before)).sort((a, b) => timeOf(a) - timeOf(b)).at(-1);
      return last && wire(last);
    },
    first: async (projectRoot: string, sessionId: string, worktree: string, draft: string, made?: number, before?: number) => {
      const dir = dirOf(projectRoot), ms = (at: string | undefined) => { const t = Date.parse(at ?? ""); return Number.isFinite(t) ? t : undefined; };
      const landed = (e: Landed) => ms(e.landed.at), its = (at: number | undefined) => at === undefined ? made === undefined && before === undefined : ofDraft(at, made) && (before === undefined || at < before);
      const all = (sessionId ? await landedIn(dir, sessionId, worktree) : []).sort((a, b) => (landed(a) ?? Infinity) < (landed(b) ?? Infinity) ? -1 : 1);
      let found: Landed | undefined, unnamed: Landed | undefined;
      for (const e of all) {
        let drafts: string[];
        // Nobody can say which drafts one with an unreadable receipt landed.
        try { drafts = Object.keys(await receiptOf(dir, e) ?? {}); } catch { continue; }
        if (drafts.includes(draft) && its(landed(e))) { found = e; break; }
        if (!drafts.length && its(ms(e.approval?.at) ?? landed(e))) unnamed ??= e;
      }
      found ??= unnamed;
      return found && { ...wire(found), ...(found.approval?.at ? { approvedAt: found.approval.at } : {}) };
    },
  });
}

export const landingFor = (projectRoot: string, sessionId: string, event: SpecHistoryEvent) => createLandingReader()(projectRoot, sessionId, event);
