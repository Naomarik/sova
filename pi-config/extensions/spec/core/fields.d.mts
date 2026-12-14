export interface Decision {
  id: string;
  statement: string;
  ask?: string;
  chosenOption?: string;
  basis: "stated" | "accepted-recommendation" | "automatic" | "unknown";
  rule?: string;
  by?: string;
  recordedBy: string;
  at: string;
  reason?: string;
  supersedes?: string;
}
export function decisionsOf(rec: unknown): { decisions?: Decision[] };
