import { createSignal } from "solid-js";
import type { AgentCpuState } from "../../shared/agent-cpu";

/**
 * Settings → General's Agents' CPU state as the last GET or PUT answered it (server/agent-cpu.ts): whether this
 * computer can limit the agents' CPU and why not, its core count, the ceiling in force and any hold. The form's read
 * and write note each answer; the screen's editor reads it for the reason it is off, the number's range and the drift.
 */
const [agentCpuInfo, setAgentCpuInfo] = createSignal<AgentCpuState | null>(null);
export { agentCpuInfo };
export const noteAgentCpu = (s: AgentCpuState | null): void => void setAgentCpuInfo(s);
