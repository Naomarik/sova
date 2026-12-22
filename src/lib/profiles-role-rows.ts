// Settings → Profiles' role rows as they read folded (Delegate's routes, the team roles, the Spec writer and the
// Reviewer): what each one's worker says, and which rows hold something Save waits for. Pure; the screen draws it.
import type { DelegateOptions, WorkerChoice } from "../../shared/protocol";
import type { TeamNumberField } from "../../shared/subagent-limits";
import { modelSelectOptions, sameChoice, slotIssue, type BackendsInfo, type DraftChoice, type IssueTone } from "./delegate-form";
import { DELEGATE_ROUTES, type DelegateRouteKey } from "./profiles-parts";
import type { Helpers } from "./profiles-settings";

export type RoleKey = DelegateRouteKey | "coordinator" | "monitor" | "spec" | "reviewer";
/** A saved worker; a team role's effort may be left out of the file. */
export type RoleWorker = { backend: WorkerChoice["backend"]; model: string; effort?: string };

export interface WorkerWords {
  /** The model by the name its select shows, or "Not set" while none is chosen (only an unsaved row). */
  model: string;
  /** The model's id, where the row shows a name. */
  title?: string;
  /** The backend that runs it, by its label; none while no model is chosen. */
  backend: string | null;
  effort: string | null;
  /** What the editor's row would say about the pick, or null: not offered, not verified, off for subagents, … */
  note: { tone: IssueTone; text: string } | null;
}

const draftOf = (c: RoleWorker): DraftChoice => ({ backend: c.backend, model: c.model, effort: c.effort ?? "" });
/** The marks Delegate's list adds after a model's name, and how each reads on its own. */
const MARKS: readonly [suffix: string, text: string, tone: IssueTone][] = [
  [" — not offered", "Not offered", "error"],
  [" — not verified", "Not verified", "muted"],
  [" — off for subagents", "Off for subagents", "warn"],
];

/**
 * One worker as its folded row says it. `failed`: the offer couldn't be read, so every pick reads not verified;
 * while it is still being read nothing is said either way.
 */
export function workerWords(choice: RoleWorker, primary: RoleWorker | null, info: BackendsInfo | undefined, options: DelegateOptions | undefined, failed: boolean): WorkerWords {
  const c = draftOf(choice);
  const backend = info?.backends.find((b) => b.id === c.backend)?.label ?? options?.backends.find((b) => b.id === c.backend)?.label ?? c.backend;
  if (!c.model) return { model: "Not set", backend: null, effort: null, note: null };
  const option = modelSelectOptions(options, c).find((o) => o.value === c.model);
  const label = option?.label ?? c.model;
  const mark = MARKS.find(([suffix]) => label.endsWith(suffix));
  const model = mark ? label.slice(0, -mark[0].length) : label;
  const words = { model, ...(model !== c.model ? { title: c.model } : {}), backend, effort: c.effort || null };
  if (mark) return { ...words, note: options || failed ? { tone: mark[2], text: mark[1] } : null };
  const issue = slotIssue({ backends: info?.backends ?? [] }, options, c, primary && draftOf(primary), primary ? "fallback" : "primary");
  return { ...words, note: issue && (issue.tone !== "muted" || !c.effort) ? { tone: issue.tone, text: issue.text } : null };
}

type Pair = { primary: RoleWorker; fallback: RoleWorker | null };
const pairWaits = (p: Pair | null | undefined): boolean => {
  if (!p) return false;
  const whole = (c: RoleWorker) => !!c.model && !!c.effort;
  return !whole(p.primary) || (!!p.fallback && (!whole(p.fallback) || sameChoice(draftOf(p.primary), draftOf(p.fallback))));
};

type TeamRole = "coordinator" | "monitor";
/** A team role's text and number boxes, whose typed text the form keeps apart from the draft while it is refused. */
export type RoleBox = "role" | "instructions" | TeamNumberField;
const NUMBERS: Readonly<Record<TeamRole, readonly TeamNumberField[]>> = {
  coordinator: ["retireTimeoutMinutes"],
  monitor: ["contextPct", "everyMinutes", "pausePct", "resumeMarginMinutes"],
};

/**
 * The rows holding something Save waits for; `instructions` names the roles whose Instructions fold holds it.
 * `refused`: whether a role's box holds typed text its rule refuses (the draft still has the last good value).
 */
export function waitingRows(h: Helpers, refused: (role: TeamRole, box: RoleBox) => boolean): { rows: RoleKey[]; instructions: TeamRole[] } {
  const rows: RoleKey[] = DELEGATE_ROUTES.map(([k]) => k).filter((k) => pairWaits(h.delegate[k] as Pair));
  const instructions: TeamRole[] = [];
  const t = h.teams;
  if (t) {
    const sameName = t.coordinator.role.trim().toLowerCase() === t.monitor.role.trim().toLowerCase();
    for (const role of ["coordinator", "monitor"] as const) {
      const words = refused(role, "role") || refused(role, "instructions") || (sameName && role === "monitor");
      if (words) instructions.push(role);
      if (words || pairWaits(t[role] as Pair) || NUMBERS[role].some((box) => refused(role, box))) rows.push(role);
    }
  }
  if (pairWaits(h.specWriter as Pair | null)) rows.push("spec");
  if (pairWaits(h.reviewer as Pair | null)) rows.push("reviewer");
  return { rows, instructions };
}
