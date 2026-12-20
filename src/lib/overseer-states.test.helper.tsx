/**
 * Settings → Overseer's named states for rule R1's render check: the states the kit's own (read, reading, read
 * failed, save failed, saving, saved in part, saved with notes) don't reach — the live count line, the Per-message
 * limits fold open with a changed limit and its summary, the notes clash and over-limit warnings, the explorer's
 * loading/failed, unchecked and needs-model lines, an unlimited Notes each way, an open quick-action row with its
 * invalid label, an empty action and the over-12 warning. Each state draws the screen's own views and editor over a
 * stand-in source (overseer-snapshot.test.helper.ts); the live wiring is driven by src/lib/overseer-live.test.ts.
 */
import type { FormBinding } from "../../shared/settings-kit";
import { makeOverseerViews } from "../components/OverseerSettings";
import { setOverseerSource } from "./overseer-screen";
import { OVERSEER_SNAPSHOTS, resetCatalog, setOfferFailed, snapshotSource } from "./overseer-snapshot.test.helper";

function state(name: keyof typeof OVERSEER_SNAPSHOTS) {
  const spec = OVERSEER_SNAPSHOTS[name]!;
  return {
    shows: spec.shows,
    async enter(ctx: { forms: readonly FormBinding<any>[] }) {
      // Every state starts from the kit's catalog loaded and the R1 offer read healthy; a state that needs the
      // backends loading/failed or the couldn't-check banner prepares it itself.
      setOfferFailed(false);
      await resetCatalog();
      await spec.prepare?.();
      const source = snapshotSource(spec, ctx.forms);
      for (const f of ctx.forms) setOverseerSource(f, source);
      await spec.edit?.(ctx.forms);
      return { views: makeOverseerViews(source), ...(spec.folds ? { folds: spec.folds } : {}) };
    },
  };
}

export { OVERSEER_OFFER } from "./overseer-snapshot.test.helper";

export const OVERSEER_STATES: Readonly<Record<string, ReturnType<typeof state>>> = {
  running: state("running"),
  "per-message-open": state("per-message-open"),
  "notes-clash": state("notes-clash"),
  "notes-over-limit": state("notes-over-limit"),
  "pair-notes-invalid": state("pair-notes-invalid"),
  "pair-notes-unlimited": state("pair-notes-unlimited"),
  "model-not-available": state("model-not-available"),
  "advanced-open": state("advanced-open"),
  "explorer-loading": state("explorer-loading"),
  "explorer-failed": state("explorer-failed"),
  "explorer-unchecked": state("explorer-unchecked"),
  "explorer-needs-model": state("explorer-needs-model"),
  "quick-action-open": state("quick-action-open"),
  "quick-action-invalid": state("quick-action-invalid"),
  "quick-action-empty": state("quick-action-empty"),
  "quick-actions-over-12": state("quick-actions-over-12"),
};
