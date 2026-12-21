/**
 * Quick actions' composite part bindings and list-change helpers, shared by the screen's G3 editor and the tests: one
 * part per box of each action ("Label", "Description", "Prompt" with the rule's sentence named "Quick action <n>'s
 * label"), bound through the form's own `part` so the editor's changes, checks and save are the form's. Removing an
 * action retires its parts, so text typed in a removed row never blocks Save; binding a row again restores its rule.
 */
import type { OverseerQuickAction } from "../../shared/protocol";
import type { FormBinding, PartSpec } from "../../shared/settings-kit";
import { qaLabel } from "../../shared/overseer-limits";
import { qaRule } from "./overseer-form";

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
  // The rule's own sentence names the row by its current number ("Quick action 2's label …"), and binding a row that
  // was removed and came back (Reset to Defaults) restores its rule.
  spec.rule = qaRule(index + 1, field);
  return spec;
}

/** Binds one part of an action's three boxes on the form (for the editor, and for a named state that types into it). */
export function bindQuickActionPart(form: FormBinding<"overseer.quick-actions">, id: string, field: QuickActionField, index: number) {
  return form.part("overseer.quick-actions", partSpec(id, field, index));
}

/** A removed action's parts take anything typed before it was removed: they no longer block Save. */
export function retireQuickAction(id: string): void {
  for (const field of ["label", "description", "prompt"] as const) {
    const spec = SPECS.get(`${field}:${id}`);
    if (spec) spec.rule = { kind: "custom", label: LABEL[field], issue: () => null };
  }
}

/** The box a newly added row focuses: its Label (OVR-042). */
export const quickActionLabelId = (id: string): string => `setting-overseer.quick-actions#label-${id}`;

/** Which ids a list change added and removed (in the new list's order, then the old one's): Add/Remove act on row state. */
export function quickActionIdsChange(prev: readonly string[], next: readonly string[]): { added: string[]; removed: string[] } {
  const before = new Set(prev);
  const after = new Set(next);
  return { added: next.filter((id) => !before.has(id)), removed: prev.filter((id) => !after.has(id)) };
}
