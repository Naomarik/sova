import type { CommandEntry, CommandParam } from "../shared/commands-catalog.ts";

type Env = Record<string, string | undefined>;
export const COMMAND_HEADER: string;
export const EXIT: { done: 0; failed: 1; refused: 2; invalid: 3; busy: 4; unknown: 5 };
export const CHAT_ACTION_ROUTE: string;
export const HOST_RE: RegExp;
export function remoteNotFound(host: string, json: unknown): string;
export const UNKNOWN_LINE: string;
export class CliError extends Error {
  constructor(message: string, code: number, usage?: boolean);
  code: number;
  usage: boolean;
}
export function serverBase(flag: string | undefined, env?: Env): string;
export const extensionsFile: (env?: Env) => string;
export function allEntries(env?: Env): CommandEntry[];
export function listLines(entries: readonly CommandEntry[]): string[];
export function exitForAnswer(status: number, json: unknown): number;
export function coerce(name: string, p: CommandParam, raw: string, cwd?: string): unknown;
export function parseRunArgs(
  entry: CommandEntry,
  args: string[],
): { values: Record<string, unknown>; session: string | undefined; json: string | undefined; url: string | undefined; host?: string };
export function mergeJson(entry: CommandEntry, text: string, values: Record<string, unknown>, cwd?: string): { values: Record<string, unknown>; session: string | undefined };
export const SERVED_TIMEOUT_MS: number;
export function isServedList(json: unknown): boolean;
export const MODE_COMMAND_RE: RegExp;
export function entryFor(id: string, env?: Env): CommandEntry | undefined;
export function main(argv: string[], env?: Env): Promise<number>;
