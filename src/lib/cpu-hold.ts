// The agents' CPU hold as the screens word it (shared/agent-cpu.ts AgentCpuHold, server/agent-cpu.ts holdAgents): while
// a merge queue step runs under the ceiling, the Merge Queue's checking row and the Resource monitor say how much of it
// the agents keep (§app.load-priority/checks). Pure, for the unit tier.

import type { AgentCpuHold } from "../../shared/agent-cpu";
import { coresWord } from "../../shared/agent-cpu";

/**
 * The standing line on the Merge Queue's checking row and the Resource monitor: "Agents may use at most 21 cores while
 * this runs." The number is the server's, exactly as the hold placed it (three quarters of the ceiling): never
 * recomputed here, so the row, the monitor, a worker's failure and the server agree.
 */
export const holdLine = (hold: Pick<AgentCpuHold, "cores">): string => `Agents may use at most ${coresWord(hold.cores)} while this runs.`;
