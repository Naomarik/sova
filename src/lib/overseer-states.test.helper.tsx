/**
 * Settings → Overseer's named states for rule R1's render check: the states the kit's own (read, reading, read
 * failed, save failed, saving, saved in part, saved with notes) don't reach — the live count line, the notes clash and
 * over-limit warnings, the explorer's loading/failed, unchecked and needs-model lines, an invalid number keeping what
 * was typed and its rule's own label, an open quick-action row with its invalid label, an empty action and the over-12
 * warning. Each state draws the screen's own views, facts and editor over a stand-in source
 * (overseer-snapshot.test.helper.ts); the live wiring is driven by src/lib/overseer-live.test.ts.
 */
import type { FormBinding } from "../../shared/settings-kit";
import { makeOverseerFacts, makeOverseerViews } from "../components/OverseerSettings";
import { setOverseerSource } from "./overseer-screen";
import { OVERSEER_SNAPSHOTS, snapshotSource } from "./overseer-snapshot.test.helper";

function state(name: keyof typeof OVERSEER_SNAPSHOTS) {
  const spec = OVERSEER_SNAPSHOTS[name]!;
  return {
    shows: spec.shows,
    async enter(ctx: { forms: readonly FormBinding<any>[] }) {
      const source = snapshotSource(spec, ctx.forms);
      for (const f of ctx.forms) setOverseerSource(f, source);
      await spec.edit?.(ctx.forms);
      return { views: makeOverseerViews(source), facts: makeOverseerFacts(source) };
    },
  };
}

export const OVERSEER_STATES: Readonly<Record<string, ReturnType<typeof state>>> = {
  running: state("running"),
  "notes-clash": state("notes-clash"),
  "notes-over-limit": state("notes-over-limit"),
  "pair-notes-invalid": state("pair-notes-invalid"),
  "explorer-loading": state("explorer-loading"),
  "explorer-failed": state("explorer-failed"),
  "explorer-unchecked": state("explorer-unchecked"),
  "explorer-needs-model": state("explorer-needs-model"),
  "quick-action-open": state("quick-action-open"),
  "quick-action-invalid": state("quick-action-invalid"),
  "quick-action-empty": state("quick-action-empty"),
  "quick-actions-over-12": state("quick-actions-over-12"),
};
