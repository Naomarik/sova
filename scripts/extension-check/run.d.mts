// Types for run.mjs (scripts/extension-check.integration.test.ts imports it).
import type { Described } from "../../server/extension-folder.ts";
import type { Looked } from "./places.mjs";
import type { Finding } from "./read.mjs";
export interface Limits { healthMs: number; stopMs: number; landingMs: number }
export const LIMITS: Limits;
export function checkProgram(o: { copy: Looked; entry: Described["entry"]; asked: string[]; say(line: string): void; at: { file: string; line: number }; limits?: Limits }): Promise<{ findings: Finding[]; notes: string[]; notChecked: string[] }>;
export function checkLanding(o: { command: string; cases: { folder: string; lands: boolean }[]; extension: string[]; say(line: string): void; limits?: Limits }): Promise<{ findings: Finding[]; notChecked: string[] }>;
