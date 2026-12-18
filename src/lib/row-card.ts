// What a session row's details card says (components/RowHoverCard.tsx, Settings → General's "Session details on
// hover"): everything the list already holds about the chat, in words, with every fact that has nothing to say left
// out. Pure (no Solid, no DOM): the row's live readings (busy, subagents, the provider wait, the context reading,
// the host's default profile, …) come in as options, read by the caller exactly as the row reads them.

import type { ContextInfo, SessionProfileField, SessionSummary } from "../../shared/protocol";
import { DEFAULT_PROFILE_ID } from "../../shared/profiles";
import { rowBranchMarks, type BranchMarkKind } from "./branch-status";
import { modelLabel, relativeTime } from "./format";
import { hasDefaultProfile, rowProfileShown, type DefaultListing } from "./profiles";
import { afterMergeLines, branchStatusLine } from "./readiness";
import { cwdLabel } from "./remote-session";
import { rowLeadNeedsYou, signalTooltip } from "./signals";
import { absoluteTime } from "./spend";
import { summaryLineOf } from "./summary-row";
import { contextClause } from "./waiting";

/** Every name the card gives one of Sova's own facts: a label an extension shows (lib/label-show) may take none of
    them, so its value never reads as Sova's. Each fact below is pushed under one of these. */
export const CARD_FACT_NAMES = ["Context", "Open questions", "Topics", "Worktree", "Worktrees", "Model", "Profile", "Folder", "Computer", "Last active"] as const;

/** How many branches the card names before "and N more". */
export const CARD_BRANCHES_MAX = 6;

/** One fact: a muted label and its value; the Worktrees fact adds its state marks and branches. */
export interface RowCardFact {
  label: string;
  value: string;
  /** Worktrees: each branch state with the row's own symbol and its words. */
  marks?: { kind: BranchMarkKind; icon: string; words: string }[];
  /** Worktrees: up to CARD_BRANCHES_MAX branches by name with their state. */
  branches?: string[];
  /** Worktrees: how many branches are left unnamed. */
  more?: number;
}

export interface RowCard {
  title: string;
  /** What the chat is for (the outline's gist, else its now line); null with none. Shown whatever Summary line says. */
  summary: string | null;
  /** The latest activity, when it says something the summary doesn't. */
  now: string | null;
  /** Every state that holds, most urgent first, one sentence each. */
  states: string[];
  /** What follows a merge: the branch status line, restart owed, not pushed, worktrees left tracked. */
  merge: string[];
  /** The follow-up check's sentence, set apart: "Open work (small): …". */
  openWork: string | null;
  facts: RowCardFact[];
}

export interface RowCardOptions {
  now: number;
  /** The open chat's path: the row's own lead-mark rules (no error, unread or needs-you mark on it) hold here too. */
  selected: string | null;
  /** Replying, as the row reads it (this tab's run wins over the list; never while open in a TUI). */
  busy: boolean;
  /** The provider-wait sentence while the reply waits on the provider's limit. */
  wait?: string | null;
  /** Subagents working now (workers.ts sessionWorking). */
  working: number;
  /** Waiting on a team gone quiet (the digest's team-stalled items). */
  stalled?: boolean;
  /** An unsent draft, as the row's pencil decides it (draft-mark.ts showsDraftMark). */
  draft?: boolean;
  /** The context reading the row's glyph shows (row-context.ts rowContext). */
  context?: ContextInfo | null;
  /** The listing the row's host's default is read from: undefined while it isn't known. */
  defaultListing?: DefaultListing;
  /** The host's name when the chat runs on another computer; null on this one. */
  host?: string | null;
  home: string | null;
  /** How many branches to name before "and N more" (the folded strip, which can't scroll, names fewer). */
  branchesMax?: number;
  /** The labels extensions show on the row (lib/label-show rowItems), each a fact under its own name. */
  labels?: readonly { name: string; value: string }[];
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "Reviewer", "Release · sova", "Claude, your default". "your default" only once that default is known. */
export function cardProfile(p: SessionProfileField, l: DefaultListing | undefined): string {
  const name = `${p.label}${p.projectName ? ` · ${p.projectName}` : ""}`;
  const oldDefault = !p.custom && p.source === "sova" && p.id === DEFAULT_PROFILE_ID;
  // The row's own rule (profiles.ts rowProfileShown, the picker's Default chip): a known default, with one set, that
  // the row leaves out is this one. Never a direct key comparison.
  const isDefault = !!l && hasDefaultProfile(l) && !oldDefault && !rowProfileShown(l, p);
  return isDefault ? `${name}, your default` : name;
}

/** The chat's states in words, most urgent first: failed, TUI, replying, subagents, needs you, new activity, draft, … */
function statesOf(s: SessionSummary, o: RowCardOptions): string[] {
  const out: string[] = [];
  // The row's lead is one mark; the card says each that holds, by the same rules (signals.ts rowLead's parts).
  if (s.turnError && s.path !== o.selected) out.push(s.turnError.message ? `The last turn failed: ${s.turnError.message}` : "The last turn failed.");
  if (s.live) out.push(`Open in a TUI (pid ${s.live.pid}, ${s.live.status}).`);
  if (o.busy) out.push(o.wait ?? "Replying now.");
  if (o.working > 0) out.push(`${plural(o.working, "subagent")} working now.`);
  const mark = rowLeadNeedsYou(s, { selected: o.selected, busy: o.busy, stalled: o.stalled });
  if (mark) out.push(signalTooltip(mark));
  if (s.unread && s.path !== o.selected) out.push("New activity since you last opened it.");
  if (s.draftPreview) out.push(`Not sent yet. Draft: ${s.draftPreview}`);
  else if (o.draft) out.push("Has an unsent draft.");
  if (!s.chat && (s.jobsRunning ?? 0) > 0) out.push(`${plural(s.jobsRunning!, "background job")} still running; its end will wake the chat.`);
  if (s.baton?.holder) out.push(`The baton is with ${s.baton.holder}.`);
  if (s.moved) out.push(`Moved to ${s.moved.to}: it runs there now.`);
  if (s.compressed) out.push("Compressed: you can read it, and Unarchive unpacks it.");
  return out;
}

/** The card's contents for one row. */
export function rowCardOf(s: SessionSummary, o: RowCardOptions): RowCard {
  const summary = summaryLineOf(s) || null;
  const nowLine = s.outlineNow?.trim() || "";
  const r = s.readiness;
  const openWork = r?.followUp ? `Open work (${r.followUp.weight}): ${r.followUp.cue}` : null;
  const status = branchStatusLine(r?.status);
  const merge = [...(status ? [status] : []), ...afterMergeLines(r).filter((l) => l !== openWork)];

  const facts: RowCardFact[] = [];
  if (o.context) facts.push({ label: "Context", value: contextClause(o.context).replace(/^Context: /, "") });
  const questions = s.alignOpen?.questions ?? 0;
  if (questions > 0) facts.push({ label: "Open questions", value: String(questions) });
  const topics = s.outlineTopics ?? 0;
  if (topics > 0) facts.push({ label: "Topics", value: String(topics) });
  const b = rowBranchMarks(s);
  if (b) {
    const branches = b.lines.slice(0, b.worktrees);
    const max = o.branchesMax ?? CARD_BRANCHES_MAX;
    facts.push({
      label: b.worktrees === 1 ? "Worktree" : "Worktrees",
      value: String(b.worktrees),
      marks: b.marks.map((m) => ({ kind: m.kind, icon: m.icon, words: m.words })),
      branches: branches.slice(0, max),
      ...(branches.length > max ? { more: branches.length - max } : {}),
    });
  }
  const model = modelLabel(s.chat?.model ?? s.model);
  if (model) facts.push({ label: "Model", value: model });
  if (s.profile) facts.push({ label: "Profile", value: cardProfile(s.profile, o.defaultListing) });
  const folder = s.cwd || s.remoteCwd ? cwdLabel(s, o.home) : "";
  if (folder) facts.push({ label: "Folder", value: folder });
  if (o.host) facts.push({ label: "Computer", value: o.host });
  for (const l of o.labels ?? []) facts.push({ label: l.name, value: l.value });
  const ago = relativeTime(s.lastActiveAt, o.now);
  const exact = absoluteTime(s.lastActiveAt, o.now);
  if (ago || exact) facts.push({ label: "Last active", value: [ago, exact].filter(Boolean).join(" · ") });

  return {
    title: s.title,
    summary,
    now: nowLine && nowLine !== summary ? nowLine : null,
    states: statesOf(s, o),
    merge,
    openWork,
    facts,
  };
}
