import { agentCpu } from "./agent-cpu";

/**
 * At the server's start (server/index.ts): the agents' slice (sova.slice) below the server's side in CPU weight, and the
 * user's optional ceiling on it, as Settings → General saved it (server/agent-cpu.ts applyAtStart). Its own module so
 * the settings proof (server/settings-proof/) drives this very wiring, rather than a copy of it.
 */
export const applyAgentCpuAtStart = (): Promise<void> => agentCpu().applyAtStart();
