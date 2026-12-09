import type { MergeReady } from "../../shared/merge-queue";
import { AUTO_RETRY_AFTER_MS, type BranchSummaries } from "./branch-summaries";
import { fsWork, idlePeriod, noteTimerWork } from "../idle-readout";

/**
 * The branch summaries' sweep: every branch on a served project's "Ready to land, not approved" list gets its bullets
 * once its chat is idle (no chat, or an archived one, counts as idle), in the background, never from a page read. Its
 * first pass is the backfill of what is already on the list. A pass runs FIRST_MS after start, when a project's refs
 * move (a branch made, moved or deleted, its target included) and when a branch's chat is read idle (`poke`); each asks
 * BranchSummaries (which writes one at a time) and spends the one automatic retry of a summary the model service didn't
 * answer. A retry that falls due with nothing moved is spent on the last pass's rows, with no pass. A look at a project whose refs read without Git (`stamp`) runs no Git
 * while nothing moved (idle CPU a8); one that can't be stamped is looked at as before: its target's head every look, a
 * pass every FULL_EVERY_MS.
 */

export const FIRST_MS = idlePeriod(30_000);
/** How often the sweep looks whether anything moved (one rev-parse per served project). */
export const TICK_MS = idlePeriod(60_000);
/** A project with refs that can't be stamped: a pass with nothing moved, at most this far apart. */
export const FULL_EVERY_MS = idlePeriod(5 * 60_000);
/** How many branches per root the sweep keeps what it knows of (poke's news check). */
const KNOWN_MAX = 4096;

export interface SummarySweepDeps {
  /** The served projects' roots now. */
  roots: () => Iterable<string>;
  /** The project's Ready to land, not approved rows, read from git (never a view, never a model call). */
  readyOf: (root: string) => Promise<MergeReady[]>;
  /** The project's target head now. */
  targetHead: (root: string) => Promise<string | null>;
  /** Every ref of the project's repository as one token read without Git (worktrees.ts repoRefsToken); null: can't be
   *  told that way. Absent: never (the target's head is asked each look). */
  stamp?: (root: string) => string | null;
  /** Whether a chat is idle (an unknown chat is). */
  chatIdle: (session: string) => Promise<boolean>;
  summaries: Pick<BranchSummaries, "ensure" | "autoRetry"> & Partial<Pick<BranchSummaries, "retryAt">>;
  now?: () => number;
  retryAfterMs?: number;
  log?: (line: string) => void;
}

export class SummarySweep {
  private readonly heads = new Map<string, string | null>();
  private readonly lastPass = new Map<string, number>();
  /** Per root, the refs token its last pass was taken at (null: none could be read). */
  private readonly stamps = new Map<string, string | null>();
  /** Per root, the idle rows its last pass asked for: a failure written since may have its automatic retry come due. */
  private readonly asked = new Map<string, { branch: string; commit: string }[]>();
  private readonly poked = new Set<string>();
  /** Per root, what the sweep knows of each branch (poke): its commit, clean or dirty, and its chat idle or busy, as
   *  its last pass saw it on the Ready list or the last poke that passed told it. */
  private readonly known = new Map<string, Map<string, string>>();
  /** Per root, the branches a poke named since its last pass: what the sweep keeps knowing although its pass didn't see
   *  them on the Ready list (a dirty tree, a branch not marked done). */
  private readonly pokedBranches = new Map<string, Set<string>>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private passing: Promise<void> | null = null;
  private stopped = false;
  constructor(private readonly deps: SummarySweepDeps) {}

  private now(): number {
    return (this.deps.now ?? Date.now)();
  }

  /** Start the timer: the first pass (the backfill) after `firstMs`, then a look every `tickMs`. */
  start(firstMs = FIRST_MS, tickMs = TICK_MS): void {
    const loop = (ms: number) => {
      if (this.stopped) return;
      this.timer = setTimeout(() => void this.tick().finally(() => loop(tickMs)), ms);
      this.timer.unref?.();
    };
    loop(firstMs);
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  /** A branch's chat was read idle, or something else the list rests on moved: the root's next look passes. A poke
   *  naming the branch, its commit and whether its tree is dirty passes only when that is news: readiness tells of
   *  every idle reading, not only a chat turning idle, so the same branch read idle again at the same commit, as
   *  clean or as dirty as before, is not (idle CPU a8: start-up readings passed every project several times). What
   *  the sweep knows of a branch is what its last pass saw (on the Ready list at a commit, asked or skipped busy) or
   *  what the last poke that passed said; a branch turning clean, a new commit, a busy row turning idle all are news.
   *  A poke naming no branch always passes. */
  poke(root: string, branch?: string, commit?: string, dirty?: boolean): void {
    if (branch && commit && dirty !== undefined) {
      const key = `${commit}\0${dirty ? "dirty" : "clean"}\0idle`;
      const named = this.pokedBranches.get(root) ?? new Set<string>();
      named.add(branch);
      this.pokedBranches.set(root, named);
      if (this.known.get(root)?.get(branch) === key) {
        this.pokesKnown++;
        return;
      }
      this.noteKnown(root, branch, key);
    }
    this.poked.add(root);
  }
  /** Tests and the read-out: pokes that were no news (no pass). */
  pokesKnown = 0;

  /** One look: a pass for each root whose target moved, that was poked, never passed, or passed FULL_EVERY_MS ago.
   *  One look at a time. */
  tick(): Promise<void> {
    if (this.passing) return this.passing;
    this.passing = this.look().finally(() => (this.passing = null));
    return this.passing;
  }

  private async look(): Promise<void> {
    const roots = [...this.deps.roots()];
    this.forgetRoots(new Set(roots));
    for (const root of roots) {
      if (this.stopped) return;
      try {
        // Taken before anything is read: a move during the pass is passed again at the next look.
        const looked = fsWork();
        const stamp = this.deps.stamp?.(root) ?? null;
        looked("branch summary sweep look", 1);
        const retryDue = this.retryDue(root);
        let moved: boolean;
        let head: string | null = null;
        if (stamp !== null) moved = !this.stamps.has(root) || this.stamps.get(root) !== stamp;
        else {
          head = await this.deps.targetHead(root);
          moved = !this.heads.has(root) || this.heads.get(root) !== head || this.now() - (this.lastPass.get(root) ?? -Infinity) >= FULL_EVERY_MS;
        }
        if (!moved && !this.poked.has(root)) {
          // Only a retry fell due, nothing moved: the rows the last pass asked for are the rows, so the retry is made
          // without reading every branch again (no Git; the summary's own write reads its branch).
          if (retryDue) this.retryAsked(root);
          continue;
        }
        this.poked.delete(root);
        this.stamps.set(root, stamp);
        if (stamp === null) this.heads.set(root, head);
        else this.heads.delete(root);
        this.lastPass.set(root, this.now());
        noteTimerWork("branch summary sweep pass");
        // A pass's file-system calls, as an upper bound (it awaits Git and the chats' states).
        const passed = fsWork();
        try {
          await this.pass(root);
        } finally {
          passed("branch summary sweep pass", 1);
        }
      } catch (err) {
        this.deps.log?.(`[summary-sweep] ${root}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }

  /** Ask for each idle row's bullets; a known failure gets its one automatic retry once cooled down. Returns how many
   *  writes it queued. */
  async pass(root: string): Promise<number> {
    let n = 0;
    const asked: { branch: string; commit: string }[] = [];
    // What the sweep keeps knowing past this pass: the branches on the Ready list now, and those a poke named since the
    // last pass. A branch merged, deleted or gone quiet off the list is forgotten (a later poke of it is news again).
    const keep = this.pokedBranches.get(root) ?? new Set<string>();
    this.pokedBranches.delete(root);
    const rows = await this.deps.readyOf(root);
    for (const r of rows) keep.add(r.branch);
    const known = this.known.get(root);
    if (known) for (const b of [...known.keys()]) if (!keep.has(b)) known.delete(b);
    for (const row of rows) {
      const idle = !row.session || !!row.sessionArchived || (await this.deps.chatIdle(row.session).catch(() => false));
      // On the Ready list: clean at that commit (queue.ts readyList reads `git status`).
      this.noteKnown(root, row.branch, `${row.commit}\0clean\0${idle ? "idle" : "busy"}`);
      if (!idle) continue;
      asked.push({ branch: row.branch, commit: row.commit });
      const r = this.deps.summaries.ensure(root, row.branch, row.commit);
      if (r.result === "started") n++;
      else if (r.result === "known" && this.deps.summaries.autoRetry(root, row.branch, row.commit, this.deps.retryAfterMs ?? AUTO_RETRY_AFTER_MS).result === "started") n++;
    }
    this.asked.set(root, asked);
    return n;
  }

  /** What the sweep knows of a branch now (poke, pass): at most KNOWN_MAX branches per root, the oldest forgotten first. */
  private noteKnown(root: string, branch: string, key: string): void {
    const known = this.known.get(root) ?? new Map<string, string>();
    known.set(branch, key);
    if (known.size > KNOWN_MAX) known.delete(known.keys().next().value!);
    this.known.set(root, known);
  }

  /** A project no longer served: everything the sweep kept of it goes. */
  private forgetRoots(served: ReadonlySet<string>): void {
    for (const m of [this.heads, this.lastPass, this.stamps, this.asked, this.known, this.pokedBranches]) for (const root of [...m.keys()]) if (!served.has(root)) m.delete(root);
    for (const root of [...this.poked]) if (!served.has(root)) this.poked.delete(root);
  }

  /** Tests: the branches the sweep knows of a root. */
  knownBranches(root: string): string[] {
    return [...(this.known.get(root)?.keys() ?? [])].sort();
  }

  /** Spend the due automatic retries of the rows the root's last pass asked for. How many it started. */
  retryAsked(root: string): number {
    let n = 0;
    for (const r of this.asked.get(root) ?? []) if (this.deps.summaries.autoRetry(root, r.branch, r.commit, this.deps.retryAfterMs ?? AUTO_RETRY_AFTER_MS).result === "started") n++;
    if (n) noteTimerWork("branch summary retry");
    return n;
  }

  /** A row of the root's last pass has its one automatic retry due now (read from the summaries' records, no Git). With
   *  no `retryAt` to ask, a stamped root's retries wait for its next pass. */
  private retryDue(root: string): boolean {
    const at = this.deps.summaries.retryAt;
    if (!at) return false;
    const afterMs = this.deps.retryAfterMs ?? AUTO_RETRY_AFTER_MS;
    const now = this.now();
    return (this.asked.get(root) ?? []).some((r) => {
      const t = at.call(this.deps.summaries, root, r.branch, r.commit, afterMs);
      return t !== null && now >= t;
    });
  }
}
