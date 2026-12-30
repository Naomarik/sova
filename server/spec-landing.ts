import { readFile, readdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { MergeHistory } from "./merge-queue/history";
import { LANDED_DRAFTS_FILE, type LandedDraftsRecord } from "./merge-queue/landed-drafts";
import { projectKey } from "./merge-queue/store";
import type { SpecHistoryEvent } from "./spec-history";
import { stateRoot } from "./state-root";

type Result = "unknown" | "landed" | "unreadable";
/** Whether a landing of this session, in the change's own worktree, made this change official. */
export interface LandingReader {
  (projectRoot: string, sessionId: string, event: SpecHistoryEvent, words?: string): Promise<Result>;
  /** The newest landing of this session in this worktree, with its specs or without; undefined: none is on record. Rejects when the history can't be read. */
  newest?(projectRoot: string, sessionId: string, worktree: string): Promise<{ target: string; commit: string; at?: string } | undefined>;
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
  const read = async (projectRoot: string, sessionId: string, event: SpecHistoryEvent, words?: string): Promise<Result> => {
    if (!sessionId || event.kind !== "change" || (!event.pin && !words)) return "unknown";
    const dir = dirOf(projectRoot);
    try {
      for (const e of await landedIn(dir, sessionId, event.root)) {
        if (e.approval?.withoutSpecs) continue;
        const run = e.runs.at(-1);
        if (!run || !/^mr_[a-z0-9]+$/.test(run)) continue;
        const file = join(dir, "runs", run, LANDED_DRAFTS_FILE);
        if (!records.has(file)) records.set(file, receipt(file));
        const record = await records.get(file);
        const proof = record?.commit === e.landed.sha ? record.drafts[event.draft] : undefined;
        if ((event.pin && proof?.pins?.[event.id] === event.pin) || (words && proof?.words?.[event.id] === words)) return "landed";
      }
      return "unknown";
    } catch { return "unreadable"; }
  };
  return Object.assign(read, {
    newest: async (projectRoot: string, sessionId: string, worktree: string) => {
      const all = sessionId ? await landedIn(dirOf(projectRoot), sessionId, worktree) : [];
      const last = all.sort((a, b) => Date.parse(a.landed.at) - Date.parse(b.landed.at)).at(-1);
      return last && { target: last.target, commit: last.landed.sha.slice(0, 7), ...(last.landed.at ? { at: last.landed.at } : {}) };
    },
  });
}

export const landingFor = (projectRoot: string, sessionId: string, event: SpecHistoryEvent) => createLandingReader()(projectRoot, sessionId, event);
