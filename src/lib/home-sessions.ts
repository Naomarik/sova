// The overview's Sessions card (§chat.transcript/landing-page): what the session list holds, at a
// glance, from data the page already has (the list and the attention digest; no server call).
import type { AttentionDigest, OverseerProactivity, SessionSummary } from "../../shared/protocol";
import { needsYouRows, needsYouShown } from "./needs-you";
import { byRecentActivity, recentEligible } from "./recent";
import { isMainThread, isOrdinarySession, sidebarRegion } from "./regions";

export interface SessionsGlance {
  /** Main threads, archived and org sessions included (the opening's "{n} sessions"). */
  total: number;
  /** Distinct folders of those, a scratch session's left out (Sova's own folder, never yours). */
  folders: number;
  /** Open: in a terminal, or a web session not archived, whether Folders or its project's block lists it; never an org
      session nor a project's own build. */
  live: number;
  /** Running a turn right now: a live record says working, or the server reports it busy. */
  working: number;
  /** Sessions the Needs-you region lists (0 while Overseer proactivity is Off or unknown). */
  needsYou: number;
  /** The first two of those, newest first. */
  needsYouFirst: SessionSummary[];
  /** The most recently active session Recent would list first; null with none. */
  last: SessionSummary | null;
}

/** `leftOut`: the main threads and the extra folders a list of the open scope leaves out (lib/summary-diff
    `archivedGlance`), added to its total and folders; null with every row held. `yours`: while a list
    declaration says which person is you (lib/list-place `yoursOf`), Needs you counts only the sessions it
    passes, as the pane's Needs you does; undefined: every session. */
export function sessionsGlance(
  list: readonly SessionSummary[],
  digest: Pick<AttentionDigest, "items"> | undefined,
  proactivity: OverseerProactivity | undefined,
  leftOut: readonly [number, number] | null = null,
  yours?: (s: SessionSummary) => boolean,
): SessionsGlance {
  const main = list.filter(isMainThread);
  // Needs you, Folders and Recent never hold an organization's session (§app.session-list/organizations).
  const ordinary = main.filter(isOrdinarySession);
  const rows = needsYouRows(digest, yours ? ordinary.filter(yours) : ordinary);
  const shown = needsYouShown(proactivity, rows.length);
  // Recent's first row: its rule also takes the operator's own project coding sessions (lib/recent).
  const eligible = main.filter(recentEligible).sort(byRecentActivity);
  return {
    total: main.length + (leftOut?.[0] ?? 0),
    // A scratch session's folder is Sova's own (as Folders and the folder picker see it), never one of yours.
    folders: new Set(main.filter((s) => !s.scratch).map((s) => s.cwd)).size + (leftOut?.[1] ?? 0),
    live: main.filter((s) => { const r = sidebarRegion(s); return r === "top" || r === "scratch"; }).length,
    working: main.filter((s) => s.activity?.state === "working" || (!s.live && !!s.busy)).length,
    needsYou: shown ? rows.length : 0,
    needsYouFirst: shown ? rows.slice(0, 2).map((r) => r.session) : [],
    last: eligible[0] ?? null,
  };
}
