// What tells the background passes that read sessions (attention signals, message labels) that one may have something
// new, so each reads only then and never scans the list on a clock (§app.decisions/attention-signals,
// §app.message-labels/labelling):
// - a session file the feed's folder watch named (written, added or removed), or null when the watch can't say which;
//   the watch stays armed with no window open (server/index.ts), over the folders §app.session-list/live-watch-scope
//   names, so nothing here adds a file watch;
// - the rows a listing built again (a file found changed by its stat, a store write, anything else a row reads);
// - the live records changing (a team's members, a turn starting or ending in a TUI).
// Imports nothing, so the watch, the list and the passes can all use it without a cycle.

import type { SessionSummary } from "../shared/protocol";

export interface SessionEventSink {
  /** A session file the watch named; null: it can't say which (every session may have changed). */
  file?(path: string | null): void;
  /** The rows a listing built again (each a new or changed row), as it handed them out. */
  rows?(rows: readonly SessionSummary[]): void;
  /** The live records' signature moved. */
  live?(): void;
}

const sinks = new Set<SessionEventSink>();

/** Hear the events; returns the stop. A sink must be cheap: an event can come per write. */
export function onSessionEvents(sink: SessionEventSink): () => void {
  sinks.add(sink);
  return () => sinks.delete(sink);
}

function each(fn: (s: SessionEventSink) => void): void {
  for (const s of sinks) {
    try {
      fn(s);
    } catch (err) {
      console.error("[session-events] a listener failed", err);
    }
  }
}

export const noteSessionFile = (path: string | null): void => each((s) => s.file?.(path));
export const noteRowsBuilt = (rows: readonly SessionSummary[]): void => {
  if (rows.length) each((s) => s.rows?.(rows));
};
export const noteLiveChanged = (): void => each((s) => s.live?.());
