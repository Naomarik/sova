// The session Spec tab's words and states, pure (no DOM, no Solid): one session's own calls,
// draft attempts, first lookup and landed wording. Every unknown keeps its own reason; a zero is
// never written as an unknown, and no call, command or draft is ever called an update.
import type {
  SessionSpecActor,
  SessionSpecDelivered,
  SessionSpecEvent,
  SessionSpecLanded,
  SessionSpecWhy,
} from "../../shared/session-spec";
import { stampTime } from "./format";
// The project's Spec use and this tab share these three lines; the project helper is the one source.
import { commandAttemptsLine, draftAttemptsLine, toolCallsLine } from "./spec-tab";
export { commandAttemptsLine, draftAttemptsLine, toolCallsLine };

const plural = (n: number, one: string, many = `${one}s`): string => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

/** A span between two recorded instants, in words; null when either is missing. */
export function gapWords(from?: string, to?: string): string | null {
  if (!from || !to) return null;
  const a = Date.parse(from);
  const b = Date.parse(to);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  const ms = Math.abs(a - b);
  if (ms < 60_000) return "under a minute";
  const min = Math.round(ms / 60_000);
  if (min < 60) return plural(min, "minute");
  const hr = Math.floor(min / 60);
  const rest = min % 60;
  return rest === 0 ? plural(hr, "hour") : `${plural(hr, "hour")} ${plural(rest, "minute")}`;
}

/** The fixed, privacy-safe reasons the server sends, said in the tab's own words. */
export function whyWords(why: SessionSpecWhy | undefined): string {
  switch (why) {
    case "no-confirmed-edit":
      return "No confirmed edit is recorded.";
    case "command-unconfirmed":
      return "Its command attempts' answers are never confirmed.";
    case "answer-missing":
      return "A spec tool call's result isn't on the saved record.";
    case "record-cut":
      return "The saved record is cut short.";
    case "edit-not-read":
      return "This session's edits couldn't be read.";
    case "mapping-not-read":
      return "The project's spec couldn't be read, so edits aren't mapped.";
    case "no-result":
      return "The saved record holds no result.";
    case "no-path":
      return "Its call named no file.";
    case "no-time":
      return "Its result has no time.";
    case "outside-project":
      return "It was outside this session's project.";
    default:
      return "The saved record doesn't settle it.";
  }
}

/**
 * The first-lookup line. Only an answered spec tool call is a look: a failed call is a call, a
 * command attempt's answer is unconfirmed, and with no confirmed edit there is no before or after.
 */
export function lookedFirstLine(actor: Pick<SessionSpecActor, "lookedFirst" | "why" | "firstAnswerAt" | "firstEditAt" | "calls">, now = Date.now()): string {
  const answer = actor.firstAnswerAt ? stampTime(actor.firstAnswerAt, now) : null;
  const gap = gapWords(actor.firstAnswerAt, actor.firstEditAt);
  switch (actor.lookedFirst) {
    case "before":
      return answer
        ? `Looked first: yes. First answered spec tool call at ${answer}${gap ? `, ${gap} before` : ", before"} the first recorded edit.`
        : "Looked first: yes. The first answered spec tool call came before the first recorded edit; its time wasn't recorded.";
    case "after":
      return answer
        ? `Looked first: no. The first recorded edit came first; the first answered spec tool call was at ${answer}${gap ? `, ${gap} after it` : ", after it"}.`
        : "Looked first: no. The first recorded edit came first; the first answered spec tool call came after it, with no time recorded.";
    case "no": {
      if (actor.calls.tool.attempted === 0) {
        return actor.calls.command.attempted === 0
          ? "Looked first: no. No spec tool call was made."
          : "Looked first: no. No spec tool call was made; its command attempts are not answers.";
      }
      return "Looked first: no. No spec tool call was answered.";
    }
    case "no-edit":
      return "Looked first: unknown. No confirmed edit is recorded, so there's nothing to compare.";
    case "unknown":
      return `Looked first: unknown. ${whyWords(actor.why)}`;
  }
  return "Looked first: unknown. The saved record doesn't settle it.";
}

/** A delivered answer's counts, in words; no promise id ever leaves the read. */
export function deliveredWords(d: SessionSpecDelivered): string {
  const parts: string[] = [];
  if (d.whole) parts.push(`${d.whole} whole`);
  if (d.clipped) parts.push(`${d.clipped} part${d.clipped === 1 ? "" : "s"}`);
  if (d.titleOnly) parts.push(`${d.titleOnly} title only`);
  return parts.length ? parts.join(" · ") : "no promise wording delivered";
}

export interface EventWords {
  /** What happened, in the tab's words. */
  title: string;
  /** The concrete facts under it: source, state, delivery or counts. */
  meta: string;
  /** "First answer" or "First edit" when this row is the marked first. */
  first?: "answer" | "edit";
}

/**
 * One timeline row's words, in the order the session recorded it. The first confirmed edit is the
 * only edit row; every draft edit and every linked landing has its own. Unknowns are named.
 */
export function eventWords(event: SessionSpecEvent, opts: { firstAnswer?: boolean; actor?: "parent" | "worker" } = {}): EventWords {
  if (event.kind === "read") {
    if (event.source === "tool") {
      if (event.outcome === "answer") {
        const n = event.delivered.whole + event.delivered.clipped + event.delivered.titleOnly;
        return {
          title: n > 0 ? `Read ${plural(n, "promise")}` : "Searched the spec",
          meta: `Spec tool · ${deliveredWords(event.delivered)}`,
          ...(opts.firstAnswer ? { first: "answer" as const } : {}),
        };
      }
      if (event.outcome === "failure") return { title: "Spec tool call failed", meta: "Spec tool · refusal or error" };
      return { title: "Spec tool call", meta: "Spec tool · answer unknown, no result recorded" };
    }
    if (event.outcome === "failure") return { title: "Spec command failed", meta: "Command attempt · failed" };
    if (event.outcome === "unknown") return { title: "Spec command", meta: "Command attempt · no result recorded" };
    return { title: "Ran a spec command", meta: "Command attempt · answer not confirmed" };
  }
  if (event.kind === "edit") {
    const mapping =
      event.mapped !== undefined && event.promises !== undefined
        ? `maps ${event.mapped.toLocaleString("en-US")} of ${event.promises.toLocaleString("en-US")} ${event.promises === 1 ? "promise" : "promises"}`
        : event.mapped !== undefined
          ? `maps ${plural(event.mapped, "promise")}`
          : event.why === "no-path"
            ? "no file named"
            : event.why === "outside-project"
              ? "outside this project"
              : "mapping not read";
    return { title: "First recorded edit", meta: mapping, first: "edit" };
  }
  if (event.kind === "draft") {
    return { title: "Edited a spec draft", meta: "Draft edit · an attempt, not an update", ...(event.first ? { first: "edit" as const } : {}) };
  }
  if (event.kind === "edit-unconfirmed") {
    return { title: "Draft edit not confirmed", meta: `Draft edit · ${whyWords(event.why)}` };
  }
  const updated =
    event.wording === "updated"
      ? `${event.updated === 1 ? "1 promise's" : `${event.updated.toLocaleString("en-US")} promises'`} wording updated`
      : event.wording === "neutral"
        ? "No wording changed"
        : "Wording wasn't read";
  return { title: opts.actor === "worker" ? "Landed by this worker" : "Landed by this chat", meta: `Landing · ${updated}` };
}

/** The row index of the first answered tool call, or -1; the tab marks it in the timeline. */
export function firstAnswerIndex(events: readonly SessionSpecEvent[]): number {
  return events.findIndex((e) => e.kind === "read" && e.source === "tool" && e.outcome === "answer");
}

export interface LandedWords {
  /** The section's state hook: updated/neutral/unknown/none, or not-known/not-read. */
  state: "updated" | "neutral" | "unknown" | "none" | "not-known" | "not-read";
  line: string;
  /** The unit under the line: how many landed changes touched a promise. */
  sub?: string;
}

/**
 * The landed-wording line and its state. A linked landing reads its counts; no link is not known;
 * an unreadable history is not read; a link with no mapped promise is a known zero with its reason.
 */
export function landedWords(landed: SessionSpecLanded): LandedWords {
  if (landed.read === "unknown") return { state: "not-known", line: `Landed wording: not known. ${landed.why}` };
  if (landed.read === "not-read") return { state: "not-read", line: `Landed wording: not read. ${landed.why}` };
  if (landed.landings === 0) {
    return { state: "none", line: `Landed wording: ${landed.why ?? "no landed change touched a promise's mapped code."}` };
  }
  const { updated, neutral, unknown } = landed.counts;
  const state = updated > 0 ? "updated" : unknown > 0 ? "unknown" : "neutral";
  return {
    state,
    line: `Landed wording: ${updated.toLocaleString("en-US")} updated · ${neutral.toLocaleString("en-US")} neutral · ${unknown.toLocaleString("en-US")} unknown`,
    sub: `${plural(landed.landings, "landed change")} touched a promise.`,
  };
}

export const SPEC_EMPTY_EVENTS = "No spec activity in this session's saved record.";
export const SPEC_RECORD_CUT = "The saved record is cut short. What's missing isn't proof it didn't happen.";
export const SPEC_NO_PROJECT = "No project spec to read. This session isn't in a project, so its edits aren't mapped.";
export const SPEC_FOOT = "This session only. A shell write isn't recorded, and an answer before an edit isn't proof it was used.";
export const SPEC_COMMAND_HINT = "A command's answer is never confirmed; unknown isn't failed.";

/** A local or remote session that wasn't read: the reason is never a zero. */
export const notReadLine = (why: string): string => `Not read. ${why}`;

/** "25 of 100 shown", the pager's status line. */
export const shownLine = (shown: number, total: number): string => `${shown.toLocaleString("en-US")} of ${total.toLocaleString("en-US")} shown`;
