// GET /api/monitor/idle: the idle read-out, read-only, counts only (server/idle-readout.ts has the
// counters and their naming rule). Every count runs from this process's start and is never reset:
// read it twice and take the difference. What it shows:
// - list: session list builds (`builds`), listings handed out (`listed`), listings answered by a kept
//   list (`kept`), rows kept or built again, and each build that kept no row by its cause (`misses`:
//   first, afresh, unwatched, stores, outside, parents, workers, age); the tracked build's counts
//   (`tracked`); the live-record folder's listings (`liveListings`) and its catch-ups with a write (`liveCatchUps`).
// - changes: the list-generation bumps by kind, and where each bump that keeps no row came from
//   (`storeCallers`: "<kind> <source file>:<line>").
// - feed: the session feed's re-diffs, checks of a seeded base, and listeners.
// - spawns: every child process started, by program, by command (git and systemctl subcommands) and
//   by the source line that started it.
// - reads: bytes by named reader (and opNote's names), with how many times each read.
// - timers: per named periodic pass, how many times it did work.
import { idleCounters, type IdleCounters } from "./idle-readout";
import { bumps, storeBumpCallers } from "./list-generation";
import { liveCatchUps, liveListings, liveNameChecks } from "./live";
import { sessionFeed } from "./session-feed";
import { keptStats, listStats, trackedStats } from "./sessions-index";

export interface IdleReadout extends IdleCounters {
  /** When this process started and when this reading was taken (epoch ms). */
  startedAt: number;
  at: number;
  /** This process's own CPU since its start, in microseconds (process.cpuUsage()). */
  cpuMicros: { user: number; system: number };
  list: {
    builds: number;
    listed: number;
    kept: number;
    rowsKept: number;
    rowsBuilt: number;
    misses: Record<string, number>;
    tracked: { builds: number; full: number; statSweeps: number; joined: number };
    liveListings: number;
    /** Listings a reader in the same turn as a write made before its event (live.ts): bounded by the writes. */
    liveCatchUps: number;
    /** Looks at the folder's names (no stat) when its stamp moved while events named records (live.ts): one a heartbeat read. */
    liveNameChecks: number;
  };
  /** Every bump kind list-generation.ts counts (`bumps`), and where each store bump came from. */
  changes: typeof bumps & { storeCallers: Record<string, number> };
  feed: { diffs: number; checks: number; listeners: number } | null;
}

const STARTED_AT = Date.now() - Math.round(process.uptime() * 1000);

export function idleReadout(): IdleReadout {
  const feed = sessionFeed();
  const cpu = process.cpuUsage();
  return {
    startedAt: STARTED_AT,
    at: Date.now(),
    cpuMicros: { user: cpu.user, system: cpu.system },
    list: {
      builds: listStats.builds,
      listed: listStats.listed,
      kept: keptStats.kept,
      rowsKept: keptStats.rowsKept,
      rowsBuilt: keptStats.rowsBuilt,
      misses: Object.fromEntries(Object.entries(keptStats.misses).sort(([a], [b]) => a.localeCompare(b))),
      tracked: { builds: trackedStats.builds, full: trackedStats.full, statSweeps: trackedStats.statSweeps, joined: trackedStats.joined },
      liveListings,
      liveCatchUps,
      liveNameChecks,
    },
    changes: { ...bumps, storeCallers: Object.fromEntries([...storeBumpCallers()].sort(([a], [b]) => a.localeCompare(b))) },
    feed: feed ? { diffs: feed.diffs, checks: feed.checks, listeners: feed.size } : null,
    ...idleCounters(),
  };
}
