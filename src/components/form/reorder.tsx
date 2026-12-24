/**
 * Settings kit (item 123): reorder controls — Up and Down on one item of a list, saving the new order through the
 * list's field binding. The field is a list setting's field or a list part of a composite (`PartSpec.kind: "list"`):
 * a press moves the item one place and picks the new list with `field.pick`, so a staged form stages it and an
 * immediate form saves it at once. Nothing here keeps a copy of the order.
 *
 * Matching today's Accounts login order (src/components/AccountsSettings.tsx:108-122, :243-256):
 * - fewer than two items draws nothing (`count > 1` there);
 * - the first item's Up and the last item's Down stay drawn and are off (`index === 0`, `index === count - 1` there);
 * - the visible words are "Up" / "Down" and the accessible names "Move <item> up" / "Move <item> down" — all plain
 *   data (`copy: ReorderCopy`), the item's name filled into `{item}`.
 *
 * Marks: the wrapper `data-reorder="<field id>"` with `data-reorder-index` and `data-reorder-count`, and the parity
 * mark `data-item="<field id>#<part>"` when the screen gives `part` (Accounts' accounts.claude-order#move,
 * accounts.pool-order#order); each button `data-reorder-by="up" | "down"`. While the screen's own reason (`disabled`)
 * or the binding's holds, a button is natively disabled with a visually hidden why; while its own form saves, the
 * pair is aria-disabled and ignores presses so focus stays (item 119). This is its own module, not the shared page
 * chunk: a screen's editor imports it (or loads it lazily).
 */
import { For, Show, type JSX } from "solid-js";
import type { ReorderProps, RowBinding } from "../../../shared/settings-kit";
import { readingId } from "./rows";
import { followField } from "./follow-field";

/** Fill a reorder name template's `{item}` with the item's name: "Move {item} up" → "Move Login 1 up". */
export function reorderName(template: string, item: string): string {
  return template.replace(/\{item\}/g, item);
}

/** The list with the item at `index` moved one place by `by` (-1 up, 1 down), or null at an end (or off the list). */
export function moveItem<T>(list: readonly T[], index: number, by: -1 | 1): T[] | null {
  const to = index + by;
  if (!Number.isInteger(index) || index < 0 || index >= list.length || to < 0 || to >= list.length) return null;
  const next = [...list];
  [next[index], next[to]] = [next[to]!, next[index]!];
  return next;
}

/** A press on item `index`: picks the moved order through the field, when the list has a neighbour that way. */
export function reorderBy<T>(field: RowBinding<T[]>, index: number, by: -1 | 1): T[] | null {
  const list = field.value();
  if (!Array.isArray(list)) return null;
  const next = moveItem(list, index, by);
  if (next) field.pick(next);
  return next;
}

/** Whether a button is off, its native/aria state, why it is off for screen readers, and whether a press is ignored. */
export function reorderOff(field: RowBinding<any>, own: string | null | undefined, edge: boolean): { disabled: boolean; ariaDisabled: "true" | undefined; ignore: boolean; why: string | null } {
  const fieldWhy = field.disabled();
  const ownWhy = own ?? null;
  const writing = field.form.saving() || field.atOnce()?.state === "saving";
  const off = edge || ownWhy !== null || fieldWhy !== null || writing;
  return {
    disabled: off && !writing,
    ariaDisabled: writing ? "true" : undefined,
    ignore: off,
    why: edge ? null : field.form.loaded() ? (ownWhy ?? fieldWhy) : null,
  };
}

export function ReorderButtons<T>(props: ReorderProps<T>): JSX.Element {
  return followField(props, ReorderButtonsFor);
}
function ReorderButtonsFor<T>(props: ReorderProps<T>): JSX.Element {
  const field = props.field;
  // A part's own id is `<composite>#<key>`; its parity mark names the composite setting: `<composite>#<part>`.
  const base = "of" in field.decl ? (field.decl as { of: { id: string } }).of.id : field.decl.id;
  const whyId = `reorder-${base.replace(/[^a-zA-Z0-9]+/g, "-")}-${props.index}-${props.item.replace(/[^a-zA-Z0-9]+/g, "-")}-why`;
  const edge = (by: -1 | 1): boolean => (by === -1 ? props.index <= 0 : props.index >= props.count - 1);
  const state = (by: -1 | 1) => reorderOff(field, props.disabled, edge(by));
  const why = (): string | null => state(-1).why ?? state(1).why;
  const describedBy = (by: -1 | 1): string | undefined => [readingId(field), state(by).why && whyId].filter(Boolean).join(" ") || undefined;
  const label = (by: -1 | 1): string => (by === -1 ? props.copy.up : props.copy.down);
  const name = (by: -1 | 1): string => reorderName(by === -1 ? props.copy.upName : props.copy.downName, props.item);
  return (
    <Show when={props.count > 1}>
      <span
        class="cluster reorder"
        data-reorder={base}
        data-reorder-index={props.index}
        data-reorder-count={props.count}
        data-item={props.part ? `${base}#${props.part}` : undefined}
      >
        <For each={[-1, 1] as const}>
          {(by) => (
            <button
              type="button"
              class={props.ownLine ? "button" : "button button-sm"}
              data-reorder-by={by === -1 ? "up" : "down"}
              aria-label={name(by)}
              disabled={state(by).disabled}
              aria-disabled={state(by).ariaDisabled}
              aria-busy={state(by).ariaDisabled === "true" ? "true" : undefined}
              aria-describedby={describedBy(by)}
              onClick={() => {
                if (state(by).ignore) return;
                reorderBy(field, props.index, by);
              }}
            >
              {label(by)}
            </button>
          )}
        </For>
      </span>
      <Show when={why()}>{(w) => <span class="visually-hidden row-why" id={whyId}>{w()}</span>}</Show>
    </Show>
  );
}
