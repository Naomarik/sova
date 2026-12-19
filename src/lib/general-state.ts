import { createSignal } from "solid-js";
import type { AgentCpuState } from "../../shared/agent-cpu";
import type { FieldBinding } from "../../shared/settings-kit";
import { repairRecentCount } from "./recent";
import { announce } from "./ui-state";

/**
 * Settings → General's Agents' CPU state as the last GET or PUT answered it (server/agent-cpu.ts): whether this
 * computer can limit the agents' CPU and why not, its core count, the ceiling in force and any hold. The form's read
 * and write note each answer; the screen's editor reads it for the reason it is off, the number's range and the drift.
 */
const [agentCpuInfo, setAgentCpuInfo] = createSignal<AgentCpuState | null>(null);
export { agentCpuInfo };
export const noteAgentCpu = (s: AgentCpuState | null): void => void setAgentCpuInfo(s);

/** Whether the count was last repaired on leaving its box (the row's own state; the announcement says the count). */
const [recentRepaired, setRecentRepaired] = createSignal(false);
export { recentRepaired };
export const noteRecentRepaired = (on: boolean): void => void setRecentRepaired(on);

/** Blur repairs a bad count to the nearest one that works (or the default), saves it, and announces the count. */
export function repairRecentField(field: FieldBinding<number>): void {
  if (field.problem() === null) return;
  const n = repairRecentCount(field.text());
  field.input(String(n));
  setRecentRepaired(true);
  announce(`Recent shows ${n} ${n === 1 ? "session" : "sessions"}.`);
}
