// Settings → Profiles' fallback toggle (declared part profiles.helpers#fallback, Kit item 160 variants add/remove):
// the pure stage shared by the screen's worker-row CompositeEditButtons (profiles-worker-details) and the R2 edit-part
// bindings (profiles-edits). A fallback starts with the primary's backend and an empty model (the form's check then
// refuses Save until a model is chosen, as master's Add Fallback did).
import type { WorkerChoice } from "../../shared/protocol";
import { updateLibrary, type DelegateRouteKey } from "./profiles-parts";

export type FallbackTarget = { kind: "delegate"; route: DelegateRouteKey } | { kind: "team"; role: "coordinator" | "monitor" } | { kind: "review"; id: "spec" | "reviewer" };
export type FallbackVariant = "add" | "remove";

/** `wholeHelpers` is the profiles.helpers field value (`{ library }`); answers the new field value (same shape). */
export function fallbackStage(wholeHelpers: unknown, lib: string, target: FallbackTarget, variant?: FallbackVariant): { library: Record<string, unknown> } {
  const h = (wholeHelpers as { library?: Record<string, any> } | null | undefined)?.library?.[lib];
  if (!h) return { library: (wholeHelpers as { library?: Record<string, unknown> } | undefined)?.library ?? {} };
  const pairOf = (x: Record<string, any>): { primary: WorkerChoice; fallback: WorkerChoice | null } | null | undefined =>
    target.kind === "delegate" ? x.delegate?.[target.route] : target.kind === "team" ? x.teams?.[target.role] : target.id === "spec" ? x.specWriter : x.reviewer;
  const current: WorkerChoice | null = pairOf(h)?.fallback ?? null;
  if (variant === "add" && current) return { library: (wholeHelpers as any).library };
  if (variant === "remove" && !current) return { library: (wholeHelpers as any).library };
  const primary = pairOf(h)?.primary;
  if (!primary) return { library: (wholeHelpers as any).library };
  return updateLibrary(wholeHelpers, lib, (x) => {
    pairOf(x)!.fallback = current ? null : { backend: primary.backend, model: "", effort: "" };
  });
}
