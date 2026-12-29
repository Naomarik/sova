// Scratch sessions on the page (§app.session-list/scratch): when Delete can run, and the sentences it ends with. Pure and
// DOM-free at import, so the rules run under `pnpm test`; lib/session-actions does the request, components draw it.

import type { ScratchDeleteAllResult, SessionSummary } from "../../shared/protocol";
import { SCRATCH_IN_TERMINAL, SCRATCH_WORKING } from "../../shared/scratch-sessions";
import { sessionWorking } from "./workers";

const quoted = (name: string) => `“${name}”`;

/** The Session tab's trash button, and the menus' row, for a scratch session. */
export const DELETE_SCRATCH_LABEL = "Delete Scratch Session";
export const DELETE_LABEL = "Delete";

/** What the rule needs of a row. `busy` as the row shows it: this tab's own run is newer than the last fetched list. */
export type DeletableScratch = Pick<SessionSummary, "live"> & Partial<Pick<SessionSummary, "busy" | "workers">>;

/**
 * Why Delete can't run on this scratch session right now, in the server's own words, or null when it can. This is the
 * list's view, a poll old: a shell command or a helper the list doesn't show is caught by the route, whose refusal comes
 * back with its sentence.
 */
export function scratchDeleteBlock(s: DeletableScratch): string | null {
  if (s.live) return SCRATCH_IN_TERMINAL;
  if (s.busy || sessionWorking(s) > 0) return SCRATCH_WORKING;
  return null;
}

/** Where a new chat started from this one runs (Run Again, a playbook in a new chat): a scratch session's is a new
    scratch session in a folder of its own, never an ordinary chat in its folder; any other's starts in its folder. Null
    while its folder isn't known. */
export function startBeside(s: Partial<Pick<SessionSummary, "cwd" | "scratch">> | undefined): { scratch: true } | { cwd: string } | null {
  if (s?.scratch) return { scratch: true };
  return s?.cwd ? { cwd: s.cwd } : null;
}

/** What a delete that worked says. */
export const deletedText = (title: string): string => `Deleted ${quoted(title)}.`;
/** A 200 that doesn't name this session's id: nothing is said as deleted. */
export const DELETE_UNCONFIRMED = "The server didn't say it was deleted.";
/** What a refused or failed delete says: the server's reason as it came. */
export const deleteFailedText = (title: string, reason: string): string => `Couldn't delete ${quoted(title)}. ${reason}`;

const scratchWord = (n: number): string => `${n} scratch ${n === 1 ? "session" : "sessions"}`;

/** Delete All's confirm: its title, its button, and what goes then what stays. `working`: how many the rule keeps now;
    `grouped`: how many of those that will go are in a group. */
export function deleteAllConfirm(count: number, working: number, grouped: number): { title: string; button: string; body: string; groups: string | null; stays: string | null } {
  const deletable = Math.max(0, count - working);
  return {
    title: `Delete ${scratchWord(count)}?`,
    button: count === 1 ? "Delete Scratch Session" : `Delete ${count} Scratch Sessions`,
    body:
      count === 1
        ? "Its conversation and its folder go for good. There is no undo."
        : "Their conversations and their folders go for good. There is no undo.",
    groups: grouped === 0 ? null : count === 1 ? "It is in a group." : grouped === 1 ? "1 of them is in a group and goes too." : `${grouped} of them are in groups and go too.`,
    stays: working > 0 ? (deletable === 0 ? `${working === 1 ? "It is" : "All of them are"} working, so nothing would be deleted now.` : `${working} still working ${working === 1 ? "stays" : "stay"}.`) : null,
  };
}

/** What Delete All says once the server answered: how many went, then each one it left and why. */
export function deleteAllText(r: ScratchDeleteAllResult): string {
  const n = r.deletedIds.length;
  const k = r.refused.length;
  if (n === 0 && k === 0) return "No scratch sessions to delete.";
  const head = n === 0 ? "Nothing was deleted." : `Deleted ${scratchWord(n)}.`;
  if (k === 0) return head;
  if (k === 1) return `${head} ${quoted(r.refused[0]!.title)} stays: ${r.refused[0]!.reason}`;
  const reasons = [...new Set(r.refused.map((x) => x.reason))];
  return `${head} ${k} stay: ${reasons.join(" ")}`;
}

/** The event a delete that worked sends the page (App leaves the deleted session if it is open, and reads the list). */
export const SCRATCH_DELETED_EVENT = "sova:scratch-deleted";
/** That event's detail: the deleted sessions by path (one Delete) or by id (Delete All). */
export interface ScratchDeleted {
  paths: readonly string[];
  ids: readonly string[];
}
