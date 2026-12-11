// A session row's branch status in the sessions pane: the very headline its chat's composer status row says
// (WorktreesControl: needs you > needs a fix > ready > checking > queued > "N landed" when all have > "N worktrees"), from the same rule
// (merge-queue.ts rowKeyOf, queueRow, headline) over the same rows. Pure: no Solid, no DOM.
import type { SessionBranchRow, SessionSummary } from "../../shared/protocol";
import { branchInPlace, placeOf } from "./branch-place";
import { HEADLINE_KEYS, headline, LANDED_KEYS, queueRow, type HeadlineKind, type QueueRow, type QueueRowInput } from "./merge-queue";
import { afterMergeLines, branchStatusLine } from "./readiness";

/** A row's branches as its chat's rows: each with its readiness, joined by path as the chat joins it (an inherited
    tree has none, in the chat too). The server leaves dropped ones out, as the chat's control does. */
export function chatRowsOf(s: Pick<SessionSummary, "branches" | "readiness">): QueueRowInput[] {
  return (s.branches ?? []).map((b: SessionBranchRow) => {
    const readiness = s.readiness?.trees.find((t) => t.path === b.path);
    return { ...b, ...(readiness ? { readiness } : {}) };
  });
}

/** How each fact is marked: a symbol of its own (colour is never the only signal) and a tone. */
export const STATUS_MARK: Record<HeadlineKind, { icon: "alert-triangle" | "alert-circle" | "chat" | "check-circle" | "check" | "check-double" | "progress" | "clock" | "branch"; tone: "error" | "warn" | "success" | "accent" | "info" | "muted" }> = {
  fix: { icon: "alert-triangle", tone: "error" },
  you: { icon: "alert-circle", tone: "warn" },
  thread: { icon: "chat", tone: "info" },
  ready: { icon: "check-circle", tone: "success" },
  done: { icon: "check", tone: "success" },
  checking: { icon: "progress", tone: "accent" },
  queued: { icon: "clock", tone: "info" },
  landed: { icon: "check-double", tone: "success" },
  worktrees: { icon: "branch", tone: "muted" },
};

export interface RowBranchStatus {
  kind: HeadlineKind;
  /** The number the row shows. */
  n: number;
  /** The chat's words: "1 needs a fix". */
  text: string;
  icon: (typeof STATUS_MARK)[HeadlineKind]["icon"];
  tone: (typeof STATUS_MARK)[HeadlineKind]["tone"];
  /** The chat's words, then a line per branch in the Worktrees window's words, then what follows a merge. */
  lines: string[];
}

/** One branch in the Worktrees window's words: "feat/login in AmalMoney: Needs a fix · <reason>"; `branch` comes with its place. */
export const branchLine = (branch: string, r: Pick<QueueRow, "label" | "reason">): string => {
  const whole = r.reason?.replace(/\s*\n\s*/g, " · ").trim();
  // A readiness reason often opens with the chip's own word ("Ready to merge · checks passed"): said once.
  const reason = whole?.startsWith(`${r.label} · `) ? whole.slice(r.label.length + 3) : whole === r.label ? undefined : whole;
  return `${branch}: ${r.label}${reason ? ` · ${reason}` : ""}`;
};

/** The row's status, or null when the session tracks no branch (the row shows nothing). */
export function rowBranchStatus(s: Pick<SessionSummary, "branches" | "readiness">): RowBranchStatus | null {
  const inputs = chatRowsOf(s);
  const rows = inputs.map((w) => queueRow(w));
  const h = headline(rows);
  if (!h) return null;
  return { kind: h.kind, n: h.n, text: h.text, ...STATUS_MARK[h.kind], lines: [h.text, ...detailLines(s, inputs, rows)] };
}

/** Each branch in the Worktrees window's words, then the readiness status, then what follows a merge. */
const detailLines = (s: Pick<SessionSummary, "branches" | "readiness">, inputs: QueueRowInput[], rows: QueueRow[]): string[] => {
  const status = branchStatusLine(s.readiness?.status);
  return [...inputs.map((w, i) => branchLine(branchInPlace(w.branch, placeOf(s.branches?.[i] ?? {})), rows[i]!)), ...(status ? [status] : []), ...afterMergeLines(s.readiness)];
};

/** A branch state the row marks: every headline fact but the bare worktree count, landed among them. */
export type BranchMarkKind = Exclude<HeadlineKind, "worktrees">;

/** A mark's hover words, one branch and many: "1 branch needs a fix", "2 branches need a fix". */
const MARK_WORDS: Record<BranchMarkKind, [one: string, many: string]> = {
  you: ["needs you", "need you"],
  fix: ["needs a fix", "need a fix"],
  thread: ["waiting for the merge thread", "waiting for the merge thread"],
  ready: ["ready", "ready"],
  done: ["done", "done"],
  checking: ["checking", "checking"],
  queued: ["queued", "queued"],
  landed: ["landed", "landed"],
};

/** "1 branch needs a fix", "2 branches queued". */
export const branchMarkWords = (kind: BranchMarkKind, n: number): string => `${n} ${n === 1 ? "branch" : "branches"} ${MARK_WORDS[kind][n === 1 ? 0 : 1]}`;

/** One state's mark on a row's line 3: its shape, how many branches are in it, its words. */
export interface BranchMark {
  kind: BranchMarkKind;
  n: number;
  icon: (typeof STATUS_MARK)[HeadlineKind]["icon"];
  /** "2 branches need you". */
  words: string;
}

/** A row's worktrees as line 3 shows them: how many are still open, a mark per branch state in the headline's order
    with landed last, and the lines its title gives (each branch, then what follows a merge). */
export interface RowBranchMarks {
  /** Every worktree the chat tracks (dropped ones left out), landed ones included: the hover card's figure and the
      rule for a mark's number (shown past one worktree). */
  worktrees: number;
  /** The worktrees that haven't landed: the ⑂ count, hidden at 0. */
  open: number;
  marks: BranchMark[];
  /** "2 worktrees": the open count's words, empty when every one has landed. */
  words: string;
  lines: string[];
}

/**
 * Line 3's worktrees (design G): the count of those that haven't landed, then one mark per state that holds, each
 * with how many branches are in it, counted over the very keys the chat's headline counts (merge-queue.ts
 * HEADLINE_KEYS), so a mark and the chat's control never disagree; then the landed mark, counted over the keys the
 * Agents board groups as Landed (LANDED_KEYS). A row whose branches are in none of the states shows the count
 * alone; one whose branches have all landed shows the landed mark alone. Null when the session tracks no branch.
 */
export function rowBranchMarks(s: Pick<SessionSummary, "branches" | "readiness">): RowBranchMarks | null {
  const inputs = chatRowsOf(s);
  if (inputs.length === 0) return null;
  const rows = inputs.map((w) => queueRow(w));
  const marks: BranchMark[] = [];
  for (const kind of Object.keys(HEADLINE_KEYS) as (keyof typeof HEADLINE_KEYS)[]) {
    const n = rows.filter((r) => HEADLINE_KEYS[kind].includes(r.key)).length;
    if (n > 0) marks.push({ kind, n, icon: STATUS_MARK[kind].icon, words: branchMarkWords(kind, n) });
  }
  const landed = rows.filter((r) => LANDED_KEYS.includes(r.key)).length;
  if (landed > 0) marks.push({ kind: "landed", n: landed, icon: STATUS_MARK.landed.icon, words: branchMarkWords("landed", landed) });
  const worktrees = inputs.length;
  const open = worktrees - landed;
  return { worktrees, open, marks, words: open > 0 ? `${open} ${open === 1 ? "worktree" : "worktrees"}` : "", lines: detailLines(s, inputs, rows) };
}
