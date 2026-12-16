export interface Decision {
  id: string;
  statement: string;
  ask?: string;
  chosenOption?: string;
  basis: "stated" | "accepted-recommendation" | "delegated" | "automatic" | "unknown";
  rule?: string;
  /** The person who decided, only when recorded. Never on a delegated decision. */
  by?: string;
  /** The model that decided; only on a delegated or automatic decision. */
  decidedByModel?: string;
  recordedBy: string;
  recordedByModel?: string;
  at: string;
  /** Why this was chosen, and who gave that reason. */
  reason?: string;
  reasonBy?: string;
  /** What was recommended, whatever was chosen; why it was, and who recommended it. */
  recommendation?: string;
  rationale?: string;
  recommendedBy?: string;
  supersedes?: string;
}
export function decisionsOf(rec: unknown): { decisions?: Decision[] };
/** The decisions no later one replaces, newest first. */
export function currentDecisions<T extends { id: string; supersedes?: string }>(list: readonly T[]): T[];
/** What is wrong with one field's text as a decision would keep it, or null. */
export function decisionTextProblem(key: keyof Decision, value: unknown): string | null;
