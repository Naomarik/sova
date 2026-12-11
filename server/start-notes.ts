// What a chat's or worker's failed start says (§app.chat-processes, §chat.transcript states, §app.chat-processes/workers).
// A start that was only slow is no longer broken code: it says it was still starting, and why the merge queue's checks
// come first while one runs under the agents' CPU ceiling. Pure, so node tests run it with no process.

import type { AgentCpuHold } from "../shared/agent-cpu";
import { coresWord } from "../shared/agent-cpu";

/** The hold's share in words: the one formatter the screens' hold line, this file and the settings share. */
export { coresWord };

/** Why agents wait while a merge queue step runs: its checks go first. */
const HOLD_WHY = "the merge queue is checking a branch, and its checks go first";

/**
 * The reason a start that was only slow shows: SlowStartError's message, which the "This chat didn't start." banner
 * prints as its body (§chat.transcript states). Its process stayed up; what it lacked was CPU, so the sentence says
 * the check came first rather than calling the code broken.
 */
export function slowStartText(d: { seconds: number; holding?: boolean }): string {
  const took = `Its process was still starting after ${Math.round(d.seconds)} s`;
  return d.holding ? `${took}: ${HOLD_WHY}.` : `${took}.`;
}

/**
 * What a worker's failed start tells its agent (§app.chat-processes/workers): the cause, the reason it may have been
 * starved (a merge queue check first in line, and the share the agents had), and that the start is worth another try —
 * never a silent failure the agent reads as its own mistake. `why` is the start's own error ("it could not start its
 * process (…)"); `hold` is the server's hold fact at that moment (AgentCpuHold, or null).
 */
export function workerStartFailedText(why: string, hold: Pick<AgentCpuHold, "cores"> | null): string {
  const cause = why.trim().replace(/\.$/, "");
  const head = cause ? `The worker's process did not start: ${cause}.` : "The worker's process did not start.";
  const starved = hold && Number.isFinite(hold.cores) ? ` The merge queue is checking a branch, so agents get at most ${coresWord(hold.cores)}.` : "";
  return `${head}${starved} Try again shortly.`;
}
