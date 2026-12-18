import { agentCpu } from "./agent-cpu";
import { sliceTree } from "./agent-slices";

/**
 * At the server's start (server/index.ts): the agents' slice (sova.slice) below the server's side in CPU weight, and the
 * user's optional ceiling on it, as Settings → General saved it (server/agent-cpu.ts applyAtStart). Its own module so
 * the settings proof (server/settings-proof/) drives this very wiring, rather than a copy of it.
 */
export const applyAgentCpuAtStart = (): Promise<void> => agentCpu().applyAtStart();

/**
 * The slice the resource monitor measures as its "Merge queue checks" group, asked at each tick (server/index.ts gives
 * it to startResourceMonitor as checksSlice). The merge queue's checks run in the agents' tree's checks slice
 * (`sova-checks.slice`) only while the agents' CPU limit is on and can apply here: only then does the monitor measure
 * that slice. Off asks nothing (Linux only). One per server, made at its start.
 */
export function monitorChecksSlice(): () => string | null {
  let checksApply: boolean | null = null;
  return () => {
    // The setting as this server knows it (no file read per tick).
    if (process.platform !== "linux" || agentCpu().savedKnown() === null) return null;
    if (checksApply === null) {
      checksApply = false;
      void agentCpu().obstacle().then((why) => void (checksApply = !why), () => {});
    }
    return checksApply ? sliceTree().checks : null;
  };
}
