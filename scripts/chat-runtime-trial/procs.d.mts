export const darwin: boolean;
export interface ProcRow { pid: number; ppid: number; pgid: number; sid: number; nice: number; cmd: string }
export function alive(pid: number | null | undefined): boolean;
export function table(): ProcRow[];
export function info(pid: number | null | undefined): ProcRow | null;
export function cmdOf(pid: number | null | undefined): string;
export function niceOf(pid: number | null | undefined): number | null;
export function tree(pid: number): { pid: number; cmd: string }[];
export function ancestors(pid: number): number[];
export function withEnv(name: string): { pid: number; value: string; cmd: string }[];
export function cgroupOf(pid: number): string;
export function unifiedCgroup(text: string | null | undefined): string | null;
export function cgroupDirOf(pid: number): string;
export function socketOwner(clientPort: number, serverPort: number): number;
