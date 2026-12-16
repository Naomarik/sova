import type { Accounting } from './accounting.mjs';
import type { Inventory, Snapshot } from './capture.mjs';

export interface PlanInput {
  project?: string;
  job: string;
  generation: string;
  epoch: string;
  store: string;
  snapshot: Snapshot;
  scope: Accounting;
  ids: string[];
  paths: string[];
  full: string[];
  sessionId?: string;
  answers: Array<{id: string; topic: string; premise: string; statement: string; source: string}>;
  prior?: Record<string, {files: Inventory; evidence: string[]; reason: string}>;
}
export interface Verdict {
  id: string;
  depth: 'full' | 'focused';
  outcome: 'pass' | 'fix' | 'decision' | 'expand';
  code: string;
  reason: string;
  evidence: string[];

}
export interface Disposition {
  path: string;
  owners: string[];
  outcome: 'owners' | 'none' | 'fix' | 'decision';
  reason: string;
  evidence: string[];
}
export interface Packet {
  part?: {index: number; total: number};
  ids: string[];
  paths: string[];
  digest: string;
  json: string;
}
export const instructions: string;
export function packets(input: PlanInput): Packet[];
export function validateReply(packet: Packet, reply: unknown): {verdicts: Verdict[]; dispositions: Disposition[]};
