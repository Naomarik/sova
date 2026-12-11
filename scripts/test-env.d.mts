export const CHAT_ENV: string[];
export function dropChatEnv(env?: Record<string, string | undefined>): string[];
export function isTestSlice(name: string | null | undefined): boolean;
export function inAgentsSlice(cgroup: string | null | undefined): boolean;
export function inSlice(cgroup: string | null | undefined, name: string): boolean;
export function agentCpuFile(env?: Record<string, string | undefined>, home?: string): string;
export function agentCpuLimitOn(file: string, read?: (file: string) => string): boolean;
export function testSliceName(cgroup: string | null | undefined, pid: number, hex: string, limitOn: boolean): string;
