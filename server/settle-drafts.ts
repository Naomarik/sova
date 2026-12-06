/**
 * The server's side of the landed-drafts safety net (al_1 a15): after a landing, and on a readiness refresh of a merged
 * branch folder, Sova settles that folder's landed drafts (pi-config/extensions/worktrees/safety-net.ts): set aside on
 * the branch once the folder is at rest, put back as local files when a catch-up deleted them. Fire and forget: one run
 * per folder at a time, at most once a minute per folder unless a landing asks; busy or not at rest waits for the next
 * call. A folder without `.sova/spec` (every project without a spec) costs one existsSync and nothing else.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { mainBranch, runGit } from "../pi-config/extensions/worktrees/git.ts";
import { settleLandedDrafts } from "../pi-config/extensions/worktrees/safety-net.ts";
import { queueTargetOfTree } from "./worktrees";

const EVERY_MS = 60_000;
const running = new Set<string>();
const lastAt = new Map<string, number>();

/** Settle `dir`'s landed drafts soon. `now`: a landing just happened there (no once-a-minute wait). Never throws. */
export function settleDraftsSoon(dir: string | undefined, o: { now?: boolean; log?: (line: string) => void } = {}): void {
  if (!dir || !existsSync(join(dir, ".sova", "spec"))) return;
  if (running.has(dir)) return;
  const t = Date.now();
  if (!o.now && t - (lastAt.get(dir) ?? 0) < EVERY_MS) return;
  lastAt.set(dir, t);
  if (lastAt.size > 2000) for (const k of [...lastAt.keys()].slice(0, 1000)) lastAt.delete(k);
  running.add(dir);
  void settleNow(dir, o.log).finally(() => running.delete(dir));
}

async function settleNow(dir: string, log?: (line: string) => void): Promise<void> {
  try {
    const target = await mainBranch(runGit, dir, queueTargetOfTree(dir) ?? undefined);
    if (!target) return;
    const s = await settleLandedDrafts(runGit, dir, { target: `refs/heads/${target}` });
    if (s.kind === "settled") (log ?? console.log)(`[spec drafts] ${dir}: landed drafts settled (${[s.restored.length ? `put back: ${s.restored.join(", ")}` : "", s.setAside.length ? `set aside: ${s.setAside.join(", ")}` : ""].filter(Boolean).join("; ")})`);
    else if (s.kind === "failed") (log ?? console.warn)(`[spec drafts] ${dir}: landed drafts not settled: ${s.why}`);
  } catch (err) {
    (log ?? console.warn)(`[spec drafts] ${dir}: landed drafts not settled: ${err instanceof Error ? err.message : String(err)}`);
  }
}
