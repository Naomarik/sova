// What a session file's own lines say about workers (server/worker-sessions.ts reads it): the spawn marker
// that makes a file a worker's own, and the completion messages that name an owner's workers. Pure, node
// built-ins only beyond the reader, so the list's file scan (server/session-scan.ts) can run it on a thread.
import type { HEntry } from "../shared/harness";
import { lineEntry } from "./harness/pi/reader";
import { WORKER_SESSION } from "./harness/state-kinds";
import { stateView } from "./harness/state-view";

/** pi-config/extensions/subagents/worker-mark.ts. Renaming it there unhides every worker. */
export const WORKER_SESSION_MARKER = "subagents-worker-session";
/** pi-config/extensions/subagents/index.ts, the completion message the owner receives. */
export const COMPLETION_TYPE = "subagent-complete";

/** The bytes a line must hold to say anything here: most lines are never parsed. */
export const WORKER_NEEDLES = [WORKER_SESSION_MARKER, COMPLETION_TYPE].map((t) => Buffer.from(`"${t}"`));

export interface ScanEntry {
  /** Byte offset just past the last COMPLETE line parsed. */
  scanned: number;
  /** File size at the last scan: unchanged ⇒ nothing to read; smaller ⇒ rewritten, rescan. */
  size: number;
  self: boolean;
  /** Raw refs (paths or ids) this file names as its workers, deduplicated, unresolved. */
  refs: string[];
  /** A ref's worker name, from its completion heading (`### <id> (<name>)`), when it has one. */
  names?: Record<string, string>;
}

/**
 * The `Session:` ref of a subagent-complete message, from its header block only. The builder
 * writes `### <id> (<name>) — <status>` / optional `Error: …` / `Session: <path|id>` / `Model: …`
 * then the worker's own output, so the ref is the line IMMEDIATELY before the first `Model: ` line,
 * and only when the first line is the `### ` heading. Anything a worker's report (or an error
 * text) quotes elsewhere is never a ref: treating it as one would hide a real thread.
 */
export function completionHeaderRef(text: string): string | null {
  if (!text.startsWith("### ")) return null;
  const model = text.indexOf("\nModel: ");
  if (model < 0) return null;
  const header = text.slice(0, model);
  const lastNl = header.lastIndexOf("\n");
  if (lastNl < 0) return null; // "### …" directly followed by Model: no Session line
  const line = header.slice(lastNl + 1);
  if (!line.startsWith("Session: ")) return null;
  const ref = line.slice("Session: ".length).trim();
  return ref || null;
}

function contentText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .filter((c) => c && typeof c === "object" && c.type === "text" && typeof c.text === "string")
    .map((c) => c.text)
    .join("");
}

/** The worker's name in a subagent-complete heading, `### <id> (<name>) — <status>`, or null. */
export function completionHeaderName(text: string): string | null {
  const m = /^### \S+ \(([^)\n]{1,80})\)/.exec(text);
  return m ? m[1]!.trim() || null : null;
}

/** What one session entry says: it marks its own file, and/or names worker refs (and their names). */
export function entryFacts(h: HEntry | null): { self: boolean; refs: string[]; names?: Record<string, string> } {
  const none = { self: false, refs: [] };
  if (!h) return none;
  if (h.kind === "state") {
    const state = stateView([h]);
    return state.has(WORKER_SESSION) ? { self: true, refs: [] } : none;
  }
  if (h.kind === "note" && !h.inMessage && h.noteType === COMPLETION_TYPE) {
    const text = contentText(h.content);
    const ref = completionHeaderRef(text);
    const name = ref ? completionHeaderName(text) : null;
    return { self: false, refs: ref ? [ref] : [], ...(ref && name ? { names: { [ref]: name } } : {}) };
  }
  return none;
}

/** Fold one complete line's facts into `entry` (`seen`: its refs so far, in order). */
export function considerLine(line: Buffer, entry: ScanEntry, seen: Set<string>): void {
  if (!WORKER_NEEDLES.some((n) => line.includes(n))) return; // cheap: most lines are never parsed
  const facts = entryFacts(lineEntry(line));
  if (facts.self) entry.self = true;
  for (const r of facts.refs) seen.add(r);
  if (facts.names) entry.names = { ...entry.names, ...facts.names };
}
