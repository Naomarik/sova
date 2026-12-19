// Settings → Merge Queue's Keep it panel destination choice: Kit's ChoiceRow over a view-only adapter, never a
// setting binding (it only changes which save target and panel this visit shows; the save buttons do every write).
import type { RowBinding, RowCopy } from "../../shared/settings-kit";
import { ChoiceRow } from "./form/rows";

export interface MergeQueueKeepItOption {
  value: "computer" | "project";
  label: string;
  hint: string;
}

/**
 * The Keep it panel's view-only destination choice: This computer only or Project file (and the same for scan). It
 * only changes which save target and panel this visit shows — no setting value, draft or server state — so it draws
 * through Kit's ChoiceRow over a view-only adapter (never a setting binding): its two option marks stay the panel's
 * parity targets, and the save buttons do every write.
 */
export function MergeQueueKeepItChoice(props: {
  fieldId: "merge-queue.land-here" | "merge-queue.scan-here";
  label: string;
  source: { value(): "computer" | "project"; change(value: "computer" | "project"): void };
  options: readonly MergeQueueKeepItOption[];
  disabled?: boolean;
  class?: string;
}) {
  const form = {
    screen: "merge-queue" as const,
    label: "Keep it",
    saves: "staged" as const,
    loaded: () => true,
    loadError: () => null,
    dirty: () => false,
    problem: () => null,
    saving: () => false,
    error: () => null,
    said: () => null,
    load: async () => {},
    save: async () => ({ status: "skipped", why: "clean" }) as const,
    discard: () => {},
    reset: () => {},
  };
  const field = {
    decl: { id: props.fieldId, label: props.label, kind: "choice", choices: ["computer", "project"] as const },
    form,
    text: () => props.source.value(),
    value: () => props.source.value(),
    saved: () => props.source.value(),
    inForce: () => undefined,
    problem: () => null,
    dirty: () => false,
    shown: () => true,
    disabled: () => (props.disabled ? "" : null),
    atOnce: () => null,
    input: () => {},
    pick: (v: "computer" | "project") => props.source.change(v),
    toDefault: () => {},
    options: () => ["computer", "project"] as const,
  } as unknown as RowBinding<"computer" | "project">;
  const copy = {
    choices: Object.fromEntries(
      props.options.map((o) => [o.value, { label: o.label, hint: o.hint, part: o.value === "computer" ? "this-computer" : "project-file" }]),
    ),
  } as RowCopy<"computer" | "project">;
  return (
    <div class={props.class}>
      <ChoiceRow field={field} copy={copy} />
    </div>
  );
}
