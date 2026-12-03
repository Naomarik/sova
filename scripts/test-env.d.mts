export const CHAT_ENV: string[];
export function dropChatEnv(env?: Record<string, string | undefined>): string[];
export function isTestSlice(name: string | null | undefined): boolean;
export function inAgentsSlice(cgroup: string | null | undefined): boolean;
export function testSliceName(cgroup: string | null | undefined, pid: number, hex: string): string;
