// Settings → Profiles' fallback toggle (declared part profiles.helpers#fallback, Kit item 160 variants add/remove):
// the pure stage shared by the screen's worker-row CompositeEditButtons (profiles-worker-details) and the R2 edit-part
// bindings (profiles-edits). A fallback starts with the primary's backend and an empty model (the form's check then
// refuses Save until a model is chosen, as master's Add Fallback did).
import type { WorkerChoice } from "../../shared/protocol";
import { updateLibrary, type DelegateRouteKey } from "./profiles-parts";

export type FallbackTarget = { kind: "delegate"; route: DelegateRouteKey } | { kind: "review"; id: "spec" | "reviewer" };
export type FallbackVariant = "add" | "remove";

/** `wholeHelpers` is the profiles.helpers field value (`{ library }`); answers the new field value (same shape). */
export function fallbackStage(wholeHelpers: unknown, lib: string, target: FallbackTarget, variant?: FallbackVariant): { library: Record<string, unknown> } {
  const h = (wholeHelpers as { library?: Record<string, any> } | null | undefined)?.library?.[lib];
  if (!h) return { library: (wholeHelpers as { library?: Record<string, unknown> } | undefined)?.library ?? {} };
  const current: WorkerChoice | null =
    target.kind === "delegate" ? (h.delegate?.[target.route]?.fallback ?? null) : target.id === "spec" ? (h.specWriter?.fallback ?? null) : (h.reviewer?.fallback ?? null);
  if (variant === "add" && current) return { library: (wholeHelpers as any).library };
  if (variant === "remove" && !current) return { library: (wholeHelpers as any).library };
  const primary: WorkerChoice | undefined =
    target.kind === "delegate" ? h.delegate?.[target.route]?.primary : target.id === "spec" ? h.specWriter?.primary : h.reviewer?.primary;
  if (!primary) return { library: (wholeHelpers as any).library };
  return updateLibrary(wholeHelpers, lib, (x) => {
    const next = current ? null : { backend: primary.backend, model: "", effort: "" };
    if (target.kind === "delegate") x.delegate[target.route].fallback = next as never;
    else if (target.kind === "review" && target.id === "spec") x.specWriter!.fallback = next as never;
    else if (target.kind === "review") x.reviewer!.fallback = next as never;
  });
}
