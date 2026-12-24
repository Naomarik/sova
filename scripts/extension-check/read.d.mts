// Types for read.mjs (scripts/extension-check.test.ts and extension-check.integration.test.ts import it).
import type { Described } from "../../server/extension-folder.ts";
export interface Finding { file?: string; line?: number; what: string; fix: string }
export function readDescribed(folder: string): { described: Described | null; findings: Finding[] };
export function readFiles(folder: string, entry?: Described["entry"], ms?: number): { findings: Finding[]; notes: string[]; notRead: string[]; late: string | null };
export function readLast(folder: string, last: string): Finding[];
