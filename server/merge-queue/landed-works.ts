// What landed, told to each piece of work's own record (§app.merge-queue/run, §tools.spec-agreed/review-record): read from
// the queue's own history and from what the successful run kept, and from nothing else. A failed run, a Land without specs
// and a merge by hand say nothing. Told as a branch lands, and again for every landing on file when a queue starts, since a
// stop may have come between; the record adds a run once.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { MergeEntry } from "../../shared/merge-queue";
import type { FindingId, LandedLine, WorkId } from "../../shared/spec-ledger";
import { draftSpecHash } from "../spec-drafts-state";
import { MergeHistory } from "./history";
import { LANDED_DRAFTS_FILE, type LandedDraftsRecord } from "./landed-drafts";

export interface LandedWork { work: WorkId; landed: Omit<LandedLine, "kind"> }

/** The work of a draft approved before it had one: the branch folder's own, while that draft is still as it landed. */
function workInFolder(worktree: string | undefined, draft: string, hash: string): string | undefined {
  if (!worktree) return undefined;
  const drafts = join(worktree, ".sova/spec/drafts");
  try {
    if (draftSpecHash(drafts, draft) !== hash) return undefined;
    const { work } = JSON.parse(readFileSync(join(drafts, draft, "draft.json"), "utf8")) as { work?: unknown };
    return typeof work === "string" ? work : undefined;
  } catch { return undefined; }
}

const passedTip = (runDir: string): string | undefined => {
  const run = JSON.parse(readFileSync(join(runDir, "run.json"), "utf8")) as { verdict?: string; tip?: string };
  return run.verdict === "passed" ? run.tip : undefined;
};

/** What one entry's landing says of each piece of work it made official; none for one that didn't land with its specs. */
export function landedWorksOf(queueDir: string, e: MergeEntry): LandedWork[] {
  const run = e.runs.at(-1);
  if (e.state !== "landed" || !e.landed?.sha || !e.worktree || e.approval?.withoutSpecs || !run || !/^mr_[a-z0-9]+$/.test(run)) return [];
  const file = join(queueDir, "runs", run, LANDED_DRAFTS_FILE);
  if (!existsSync(file)) return [];
  const kept = JSON.parse(readFileSync(file, "utf8")) as LandedDraftsRecord;
  // Under Merge locally the commit that landed is the one the run made. A host makes its own, so there it is the run's word
  // that this is what it published.
  if (kept.commit !== (e.landed.via === "host" ? passedTip(join(queueDir, "runs", run)) : e.landed.sha)) return [];
  return Object.entries(kept.drafts ?? {}).flatMap(([draft, d]) => {
    const work = d.work ?? workInFolder(e.worktree, draft, d.hash);
    if (!work || !d.pins || !d.open) return [];
    return [{ work: work as WorkId, landed: {
      root: e.worktree!, run, target: e.target, commit: e.landed!.sha, landedAt: e.landed!.at,
      ...(e.approval?.at ? { approvedAt: e.approval.at } : {}), pins: d.pins, open: d.open as Record<string, FindingId[]>,
    } }];
  });
}

type Tell = (work: WorkId, landed: Omit<LandedLine, "kind">) => Promise<unknown>;
/** Never throws: what can't be told now is told at the queue's next start. */
export async function tellLanded(queueDir: string, entries: readonly MergeEntry[], tell: Tell, log: (s: string) => void): Promise<void> {
  for (const e of entries) {
    const missed = (err: unknown) => log(`${e.branch}: its landing isn't in its work's record yet: ${err instanceof Error ? err.message : String(err)}`);
    try {
      for (const { work, landed } of landedWorksOf(queueDir, e)) await tell(work, landed).catch(missed);
    } catch (err) {
      missed(err);
    }
  }
}

/** Every landing the queue has on file. */
export function landingsOnFile(queueDir: string): MergeEntry[] {
  const history = new MergeHistory(queueDir);
  return history.months().flatMap((m) => history.readMonth(m)).flatMap((r) => (r.state === "landed" && r.entry ? [r.entry] : []));
}
