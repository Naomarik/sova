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
import type { EditorProps, FormBinding } from "../../shared/settings-kit";
import { QUICK_ACTIONS_MAX, TOO_MANY_QUICK_ACTIONS } from "../../shared/overseer-limits";
import { canAddQuickAction, moveQuickAction, newQuickAction } from "../lib/overseer-form";
import { bindQuickActionPart, removeQuickAction } from "../lib/overseer-quick-actions-form";
import { overseerSource } from "../lib/overseer-draft";
import { overseerSourceOfForm } from "../lib/overseer-screen";
import { ChangedMark, TextRow, changedId, readingId, rowBusy } from "./form/rows";

export function QuickActionsEditor(props: EditorProps<"overseer.quick-actions">): JSX.Element {
  const field = props.fields["overseer.quick-actions"];
  const form = field.form as unknown as FormBinding<"overseer.quick-actions">;
  const source = () => overseerSourceOfForm(form, overseerSource);
  const list = () => field.value() ?? [];
  const off = () => field.disabled() !== null;
  const loaded = () => field.form.loaded();
  const fid = `setting-${field.decl.id}`;
  const described = (extra?: string) => [readingId(field), field.dirty() && changedId(fid), extra].filter(Boolean).join(" ") || undefined;
  const add = () => {
    if (off() || !canAddQuickAction(list())) return;
    const added = newQuickAction(list());
    field.pick([...list(), added]);
    source().toggleQuickActionOpen(added.id, true);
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
            const open = () => source().quickActionsOpen().has(a.id);
            const name = () => a.label.trim() || "Untitled action";
            const description = () => a.description.trim() || "No description";
            const editId = `overseer-qa-edit-${a.id}`;
            const remove = () => {
              removeQuickAction(form, a.id);
              source().toggleQuickActionOpen(a.id, false);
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
                    onClick={() => source().toggleQuickActionOpen(a.id, !open())}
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
