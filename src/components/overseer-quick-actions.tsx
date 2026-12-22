/**
 * Settings → Overseer's Quick actions editor (gate G3): the bespoke editor over the composite setting
 * `overseer.quick-actions` (OVR-036…OVR-044, OVR-059). One foldable row per action — its label (or "Untitled action")
 * and description (or "No description"), with Edit/Done opening, inside the same row, Label, Description and Prompt over the kit's TextRow
 * part bindings, and the kit's reorder control (Move Up/Move Down), Remove (a part-pick button), Add Quick Action
 * (a part-pick button) and the "<n> of at most 12." count below.
 *
 * Every change goes through the composite field's own binding: the whole list by `pick` (Add, Move, Remove), each box
 * through its part binding (`form.part`), so the form's checks, its save and its proof are the screen's. Parts are
 * bound for every row on every render, open or not, so the render check can drive them; a removed action's parts stop
 * blocking Save. A row whose part has a problem opens on its own (OVR-006, the kit's fold rule for a blocking field);
 * several rows may be open at once, as today.
 */
import { For, Show, createEffect, createMemo, type JSX } from "solid-js";
import type { EditorProps, FormBinding, ReorderCopy } from "../../shared/settings-kit";
import { QUICK_ACTIONS_MAX, TOO_MANY_QUICK_ACTIONS } from "../../shared/overseer-limits";
import { canAddQuickAction, newQuickAction } from "../lib/overseer-form";
import { bindQuickActionPart, quickActionIdsChange, quickActionLabelId, retireQuickAction } from "../lib/overseer-quick-actions-form";
import { overseerSource } from "../lib/overseer-draft";
import { overseerSourceOfForm } from "../lib/overseer-screen";
import { PartPickButton } from "./form/part-pick";
import { ReorderButtons } from "./form/reorder";
import "./OverseerSettings.css";
import { ChangedMark, TextRow, changedId, readingId, rowBusy } from "./form/rows";

const FALLBACK_REORDER: ReorderCopy = { up: "Move Up", down: "Move Down", upName: "Move {item} up", downName: "Move {item} down" };

export function QuickActionsEditor(props: EditorProps<"overseer.quick-actions">): JSX.Element {
  const field = props.fields["overseer.quick-actions"];
  const form = field.form as unknown as FormBinding<"overseer.quick-actions">;
  const source = () => overseerSourceOfForm(form, overseerSource);
  const list = () => field.value() ?? [];
  const ids = () => list().map((a) => a.id);
  const off = () => field.disabled() !== null;
  const loaded = () => field.form.loaded();
  const fid = `setting-${field.decl.id}`;
  const described = (extra?: string) => [readingId(field), field.dirty() && changedId(fid), extra].filter(Boolean).join(" ") || undefined;
  const reorderCopy = (): ReorderCopy => (props.copy?.["overseer.quick-actions#move"] as ReorderCopy | undefined) ?? FALLBACK_REORDER;
  // Desk 6 S1 (Kit's item template): the page's Remove copy is an item template ("Remove {name}"); the visible words
  // stay the word before the placeholder ("Remove") and its accessible name is the template filled with the action's
  // name ("Remove Get Things Moving", master src/components/OverseerSettings.tsx:473).
  const removeCopy = (): string => (typeof props.copy?.remove === "string" ? props.copy.remove : "Remove {name}");
  const removeVisible = (): string => removeCopy().replace(/\{[^{}]+\}.*$/, "").trim() || removeCopy();
  const removeName = (item: string): string => removeCopy().replace(/\{[^{}]+\}/g, () => item);
  const removeHasItem = (): boolean => /\{[^{}]+\}/.test(removeCopy());
  const addLabel = (): string => (typeof props.copy?.add === "string" ? props.copy.add : "Add Quick Action");

  // Add opens the new empty row and puts focus in its Label (OVR-042); Remove drops the row's open state and retires
  // its parts so text typed in it no longer holds Save (OVR-059); Reset to Defaults re-adding a row restores its rule.
  let seen: string[] | null = null;
  createEffect(() => {
    const ids = list().map((a) => a.id);
    if (!loaded()) {
      seen = null;
      return;
    }
    if (seen === null) {
      seen = ids;
      return;
    }
    const change = quickActionIdsChange(seen, ids);
    seen = ids;
    for (const id of change.removed) {
      retireQuickAction(id);
      source().toggleQuickActionOpen(id, false);
    }
    for (const id of change.added) {
      const row = list().find((a) => a.id === id);
      if (!row || row.label !== "" || row.description !== "" || row.prompt !== "") continue;
      source().toggleQuickActionOpen(id, true);
      queueMicrotask(() => {
        if (typeof document === "undefined") return;
        document.getElementById(quickActionLabelId(id))?.focus();
      });
    }
  });

  return (
    <fieldset class="editor overseer-quick-actions" data-item="overseer.quick-actions" aria-busy={rowBusy(field)}>
      <legend class="visually-hidden">Quick actions</legend>
      <div class="form-stack">
        <Show when={field.dirty()}>
          <ChangedMark fid={fid} />
        </Show>
        <Show when={loaded() && list().length > QUICK_ACTIONS_MAX}>
          <p class="field-error" role="alert" data-item="overseer.quick-actions#too-many">
            {TOO_MANY_QUICK_ACTIONS}
          </p>
        </Show>
        <ol class="form-list">
          <For each={ids()}>
            {(id, i) => {
              // The row block is keyed by the action's own id (never its object: every edit maps a new list and a new
              // object), so Solid keeps the row's DOM and a focused box through successive keystrokes (B1).
              const a = () => list().find((x) => x.id === id) ?? { id, label: "", description: "", prompt: "" };
              const parts = createMemo(() => ({
                label: bindQuickActionPart(form, id, "label", i()),
                description: bindQuickActionPart(form, id, "description", i()),
                prompt: bindQuickActionPart(form, id, "prompt", i()),
              }));
              // Eagerly, so even a closed row's boxes are bound (they take edits the render check makes).
              const p = parts();
              const invalid = () => p.label.problem() !== null || p.description.problem() !== null || p.prompt.problem() !== null;
              const open = () => source().quickActionsOpen().has(id) || invalid();
              // An invalid row opens on its own and the auto-open is latched into the visit's open rows (S2), so fixing
              // the offending box leaves the row open; Done while still invalid keeps it open until it is fixed.
              createEffect(() => {
                if (invalid()) source().toggleQuickActionOpen(id, true);
              });
              const name = () => a().label.trim() || "Untitled action";
              const description = () => a().description.trim() || "No description";
              const editId = `overseer-qa-edit-${id}`;
              return (
                <li class="open-row" classList={{ "is-open": open() }} data-item="overseer.quick-actions#row">
                  <div class="form-row form-row-short open-row-head">
                    <div class="form-row-text">
                      <span class="form-row-label">{name()}</span>
                      {/* Open, its own box says it. */}
                      <Show when={!open()}>
                        <span class="form-row-hint">{description()}</span>
                      </Show>
                    </div>
                    <div class="form-row-control open-row-control">
                      <button
                        type="button"
                        class="button button-sm"
                        data-item="overseer.quick-actions#edit"
                        data-local="Quick action edit"
                        aria-expanded={open()}
                        aria-controls={open() ? editId : undefined}
                        aria-label={open() ? `Done editing ${name()}` : `Edit ${name()}`}
                        disabled={off() && !field.form.saving()}
                        aria-disabled={field.form.saving() ? "true" : undefined}
                        aria-describedby={described()}
                        onClick={() => {
                          if (field.form.saving()) return;
                          if (invalid()) return;
                          source().toggleQuickActionOpen(id, !open());
                        }}
                      >
                        {open() ? "Done" : "Edit"}
                      </button>
                    </div>
                  </div>
                  <Show when={open()}>
                    <div class="open-row-body" id={editId}>
                      <TextRow field={p.label} />
                      <TextRow field={p.description} />
                      <TextRow field={p.prompt} />
                      <div class="form-actions">
                        <ReorderButtons field={field} index={i()} count={list().length} item={name()} copy={reorderCopy()} part="move" ownLine />
                        <PartPickButton
                          field={field}
                          part="remove"
                          value={list().filter((x) => x.id !== id)}
                          label={removeVisible()}
                          {...(removeHasItem() ? { name: removeName(name()) } : {})}
                          ownLine
                        />
                      </div>
                    </div>
                  </Show>
                </li>
              );
            }}
          </For>
        </ol>
        <div class="form-actions">
          <PartPickButton
            field={field}
            part="add"
            value={[...list(), newQuickAction(list())]}
            label={addLabel()}
            disabled={canAddQuickAction(list()) ? null : "At most 12 quick actions."}
            ownLine
          />
          <span class="field-hint" data-item="overseer.quick-actions#count">
            {list().length} of at most {QUICK_ACTIONS_MAX}.
          </span>
        </div>
      </div>
    </fieldset>
  );
}
