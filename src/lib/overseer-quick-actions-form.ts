/**
 * Quick actions' composite part bindings, shared by the screen's G3 editor and the tests: one part per box of each
 * action ("Label", "Description", "Prompt" with the rule's sentence named "Quick action <n>'s label"), bound through
 * the form's own `part` so the editor's changes, checks and save are the form's. Removing an action retires its parts,
 * so text typed in a removed row never blocks Save.
 */
import type { OverseerQuickAction } from "../../shared/protocol";
import type { FormBinding, PartSpec } from "../../shared/settings-kit";
import { qaLabel } from "../../shared/overseer-limits";
import { canAddQuickAction, moveQuickAction, newQuickAction, qaRule } from "./overseer-form";

export type QuickActionField = "label" | "description" | "prompt";
const LABEL: Record<QuickActionField, string> = { label: "Label", description: "Description", prompt: "Prompt" };

/** One part's spec, kept per action and box so a move keeps the same binding and the rule's sentence follows the row. */
const SPECS = new Map<string, PartSpec<OverseerQuickAction[], string>>();

function partSpec(id: string, field: QuickActionField, index: number): PartSpec<OverseerQuickAction[], string> {
  const key = `${field}:${id}`;
  let spec = SPECS.get(key);
  if (!spec) {
    spec = {
      key: `${field}-${id}`,
      label: LABEL[field],
      kind: "text",
      rule: qaRule(index + 1, field),
      read: (whole) => whole?.find((a) => a.id === id)?.[field] ?? "",
      toValue: (whole, part) => (whole ?? []).map((a) => (a.id === id ? { ...a, [field]: part } : a)),
    };
    SPECS.set(key, spec);
  }
  // The rule's own sentence names the row by its current number ("Quick action 2's label …").
  if (spec.rule) (spec.rule as { label: string }).label = qaLabel(index + 1, field);
  return spec;
}

/** Binds one part of an action's three boxes on the form (for the editor, and for a named state that types into it). */
export function bindQuickActionPart(form: FormBinding<"overseer.quick-actions">, id: string, field: QuickActionField, index: number) {
  return form.part("overseer.quick-actions", partSpec(id, field, index));
}

/** A removed action's parts take anything typed before it was removed: they no longer block Save. */
function retireQuickAction(id: string): void {
  for (const field of ["label", "description", "prompt"] as const) {
    const spec = SPECS.get(`${field}:${id}`);
    if (spec) spec.rule = { kind: "custom", label: LABEL[field], issue: () => null };
  }
}

/** Remove one action (no confirm): retires its part bindings and picks the list without it. */
export function removeQuickAction(form: FormBinding<"overseer.quick-actions">, id: string): void {
  retireQuickAction(id);
  const field = form.field("overseer.quick-actions");
  field.pick((field.value() ?? []).filter((x) => x.id !== id));
}

/** The box a newly added row focuses: its Label (OVR-042). */
export const quickActionLabelId = (id: string): string => `setting-overseer.quick-actions#label-${id}`;

/** What a row control does to the per-visit open-row state (the live source, or a named state's stand-in). */
export interface QuickActionRowState {
  toggleQuickActionOpen(id: string, open: boolean): void;
}

/** Add Quick Action: stages a new empty row last and opens it (null at 12). */
export function addQuickActionRow(form: FormBinding<"overseer.quick-actions">, rows: QuickActionRowState): OverseerQuickAction | null {
  const field = form.field("overseer.quick-actions");
  const list = field.value() ?? [];
  if (!canAddQuickAction(list)) return null;
  const added = newQuickAction(list);
  field.pick([...list, added]);
  rows.toggleQuickActionOpen(added.id, true);
  return added;
}

/** Move Up/Move Down on row `index`: stages the list with that row moved one place. */
export function moveQuickActionRow(form: FormBinding<"overseer.quick-actions">, index: number, delta: -1 | 1): void {
  const field = form.field("overseer.quick-actions");
  field.pick(moveQuickAction(field.value() ?? [], index, delta));
}

/** Remove: drops the row and closes it if it was open. */
export function removeQuickActionRow(form: FormBinding<"overseer.quick-actions">, id: string, rows: QuickActionRowState): void {
  removeQuickAction(form, id);
  rows.toggleQuickActionOpen(id, false);
}
