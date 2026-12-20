/**
 * Settings kit (item 186): a row or drawer follows the binding under it. Solid calls a component once, so reading
 * `props.field` at the top would keep the first binding forever when a screen swaps the field under a mounted row
 * (Profiles switching profile, New Profile, Duplicate; Overseer's quick actions; any per-item editor): the row kept
 * editing the old item. `followField` reads `props.field` reactively and rebuilds the drawing over the new binding
 * when its identity changes, so the value, draft, typed text, DOM ids, parity marks and problems all follow the new
 * one and local state (a pending pick, a recording) starts afresh. While the binding is the same object nothing is
 * rebuilt: typing keeps focus and each accessor stays reactive to the binding's own signals.
 */
import { createMemo, Show, type JSX } from "solid-js";

/** Redraws `draw` whenever any key in `keys(props)` changes identity (Object.is); the same keys keep the mounted DOM. */
export function followBindings<P, K extends readonly unknown[]>(props: P, keys: (props: P) => K, draw: (props: P) => JSX.Element): JSX.Element {
  const key = createMemo(() => keys(props), undefined, { equals: (a, b) => a.length === b.length && a.every((v, i) => Object.is(v, b[i])) });
  return (
    <Show when={key()} keyed>
      {(_k) => draw(props)}
    </Show>
  );
}

/** A row or drawer over one field binding follows `props.field` (item 186). */
export function followField<P extends { field: unknown }>(props: P, draw: (props: P) => JSX.Element): JSX.Element {
  return (
    <Show when={props.field} keyed>
      {(_field) => draw(props)}
    </Show>
  );
}
