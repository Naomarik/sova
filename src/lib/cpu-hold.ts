// The agents' CPU hold as the screens word it (shared/agent-cpu.ts AgentCpuHold, server/agent-cpu.ts holdAgents): while
// a merge queue step runs under the ceiling, the Merge Queue's checking row and the Resource monitor say how much of it
// the agents keep (§app.load-priority/checks). Pure, for the unit tier.

import type { AgentCpuHold } from "../../shared/agent-cpu";
import { coresWord } from "./agent-cpu";

/**
 * The standing line on the Merge Queue's checking row and the Resource monitor: "Agents may use at most 21 cores while
 * this runs." The number is the server's (three quarters of the ceiling, rounded): never recomputed here, so the row,
 * the monitor and the server's own hold agree.
 */
export const holdLine = (hold: Pick<AgentCpuHold, "cores">): string => `Agents may use at most ${coresWord(Math.round(hold.cores))} while this runs.`;
