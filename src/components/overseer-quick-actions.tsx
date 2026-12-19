/**
 * Settings → Overseer's Quick actions editor (gate G3): the bespoke editor over the composite setting
 * `overseer.quick-actions` (OVR-036…OVR-044). One foldable row per action — its label (or "Untitled action") and
 * description (or "No description"), with Edit/Done opening Label, Description and Prompt over the kit's TextRow
 * part bindings, and Move Up, Move Down, Remove, Add Quick Action and the "<n> of at most 12." count below.
 *
 * Every change goes through the composite field's own binding: the whole list by `pick` (Add, Move, Remove), each box
 * through its part binding (`form.part`), so the form's checks, its save and its proof are the screen's. Parts are
 * bound for every row on every render, open or not, so the render check can drive them; a removed action's parts stop
 * blocking Save.
 */
import { For, Show, createMemo, type JSX } from "solid-js";
import type { OverseerQuickAction } from "../../shared/protocol";
import type { EditorProps, FormBinding, PartSpec } from "../../shared/settings-kit";
import { QUICK_ACTIONS_MAX, TOO_MANY_QUICK_ACTIONS, qaLabel } from "../../shared/overseer-limits";
import { canAddQuickAction, moveQuickAction, newQuickAction, qaRule } from "../lib/overseer-form";
import { overseerQuickActionsOpenNow, toggleQuickActionOpen } from "../lib/overseer-state";
import { ChangedMark, TextRow, changedId, readingId, rowBusy } from "./form/rows";

type FieldKey = "label" | "description" | "prompt";
const LABEL: Record<FieldKey, string> = { label: "Label", description: "Description", prompt: "Prompt" };

/** One part's spec, kept per action and box so a move keeps the same binding and the rule's sentence follows the row. */
const SPECS = new Map<string, PartSpec<OverseerQuickAction[], string>>();

function partSpec(id: string, field: FieldKey, index: number): PartSpec<OverseerQuickAction[], string> {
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
export function bindQuickActionPart(form: FormBinding<"overseer.quick-actions">, id: string, field: FieldKey, index: number) {
  return form.part("overseer.quick-actions", partSpec(id, field, index));
}

/** A removed action's parts take anything typed before it was removed: they no longer block Save. */
function retireQuickAction(id: string): void {
  for (const field of ["label", "description", "prompt"] as const) {
    const spec = SPECS.get(`${field}:${id}`);
    if (spec) spec.rule = { kind: "custom", label: LABEL[field], issue: () => null };
  }
}

export function QuickActionsEditor(props: EditorProps<"overseer.quick-actions">): JSX.Element {
  const field = props.fields["overseer.quick-actions"];
  const form = field.form as unknown as FormBinding<"overseer.quick-actions">;
  const list = () => field.value() ?? [];
  const off = () => field.disabled() !== null;
  const loaded = () => field.form.loaded();
  const fid = `setting-${field.decl.id}`;
  const described = (extra?: string) => [readingId(field), field.dirty() && changedId(fid), extra].filter(Boolean).join(" ") || undefined;
  const add = () => {
    if (off() || !canAddQuickAction(list())) return;
    const added = newQuickAction(list());
    field.pick([...list(), added]);
    toggleQuickActionOpen(added.id, true);
    queueMicrotask(() => {
      if (typeof document === "undefined") return;
      document.getElementById(`setting-overseer.quick-actions#label-${added.id}`)?.focus();
    });
  };
  return (
    <fieldset class="field editor overseer-quick-actions" data-item="overseer.quick-actions" aria-busy={rowBusy(field)}>
      <legend class="visually-hidden">Quick actions</legend>
      <Show when={field.dirty()}>
        <ChangedMark fid={fid} />
      </Show>
      <Show when={loaded() && list().length > QUICK_ACTIONS_MAX}>
        <p class="field-error" role="alert" data-item="overseer.quick-actions#too-many">
          {TOO_MANY_QUICK_ACTIONS}
        </p>
      </Show>
      <ol class="qa overseer-actions-list">
        <For each={list()}>
          {(a, i) => {
            const parts = createMemo(() => ({
              label: bindQuickActionPart(form, a.id, "label", i()),
              description: bindQuickActionPart(form, a.id, "description", i()),
              prompt: bindQuickActionPart(form, a.id, "prompt", i()),
            }));
            // Eagerly, so even a closed row's boxes are bound (they take edits the render check makes).
            const p = parts();
            const open = () => overseerQuickActionsOpenNow().has(a.id);
            const name = () => a.label.trim() || "Untitled action";
            const description = () => a.description.trim() || "No description";
            const editId = `overseer-qa-edit-${a.id}`;
            const remove = () => {
              retireQuickAction(a.id);
              field.pick(list().filter((x) => x.id !== a.id));
              toggleQuickActionOpen(a.id, false);
            };
            return (
              <li class="overseer-action-row" classList={{ "overseer-action-row-open": open() }}>
                <div class="overseer-action-line" data-item="overseer.quick-actions#row">
                  <span class="overseer-action-text">
                    <span class="overseer-action-label">{name()}</span>
                    <span class="overseer-action-desc">{description()}</span>
                  </span>
                  <button
                    type="button"
                    class="button button-sm button-ghost"
                    data-item="overseer.quick-actions#edit"
                    aria-expanded={open()}
                    aria-controls={editId}
                    disabled={off()}
                    aria-describedby={described()}
                    onClick={() => toggleQuickActionOpen(a.id, !open())}
                  >
                    {open() ? "Done" : "Edit"}
                  </button>
                </div>
                <Show when={open()}>
                  <div class="overseer-action-edit" id={editId}>
                    <div class="settings-delegate-fields">
                      <TextRow field={p.label} />
                      <TextRow field={p.description} />
                    </div>
                    <TextRow field={p.prompt} />
                    <div class="overseer-action-tools" data-item="overseer.quick-actions#move">
                      <button
                        type="button"
                        class="button button-sm button-ghost"
                        disabled={off() || i() === 0}
                        aria-describedby={described()}
                        onClick={() => field.pick(moveQuickAction(list(), i(), -1))}
                      >
                        Move Up
                      </button>
                      <button
                        type="button"
                        class="button button-sm button-ghost"
                        disabled={off() || i() === list().length - 1}
                        aria-describedby={described()}
                        onClick={() => field.pick(moveQuickAction(list(), i(), 1))}
                      >
                        Move Down
                      </button>
                      <button type="button" class="button button-sm button-ghost" disabled={off()} aria-describedby={described()} onClick={remove}>
                        Remove
                      </button>
                    </div>
                  </div>
                </Show>
              </li>
            );
          }}
        </For>
      </ol>
      <div class="settings-delegate-actions">
        <button
          type="button"
          class="button button-sm"
          data-item="overseer.quick-actions#add"
          disabled={off() || !canAddQuickAction(list())}
          aria-describedby={described()}
          onClick={add}
        >
          Add Quick Action
        </button>
        <span class="field-hint" data-item="overseer.quick-actions#count">
          {list().length} of at most {QUICK_ACTIONS_MAX}.
        </span>
      </div>
    </fieldset>
  );
}
