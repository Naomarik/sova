/**
 * Settings kit (items 113/165/182): the worker row's plain-data words applied to Delegate's options — each suffix
 * delegate-form adds after a model's name replaced by the screen's own (item 113) — and the Backends order the
 * screen names (item 165, copy.words.backends). Own module so the offer rows that need them (the delegate row and
 * the background row; the overseer row's model options) share one copy and a row without words loads none of it.
 * Own module, never the shared page chunk.
 */
import type { DelegateBackendId } from "../../../shared/protocol";
import type { ModelWords } from "../../../shared/settings-kit";
import type { SelectOption } from "../../lib/delegate-form";

/**
 * A worker row's plain-data words over delegate-form's options (item 113): each suffix delegate-form adds after a
 * model's name is replaced when the screen gives its own (plain data; left out, Delegate's wording stays).
 */
export function wordedOptions(options: readonly SelectOption[], words: ModelWords | undefined): SelectOption[] {
  if (!words) return [...options];
  const swap = (label: string, from: string, to: string | undefined): string | null => (to !== undefined && label.endsWith(from) ? label.slice(0, -from.length) + to : null);
  return options.map((o) => {
    const label = swap(o.label, " — off for subagents", words.offForSubagents) ?? swap(o.label, " — not verified", words.notVerified) ?? swap(o.label, " — not offered", words.notOffered) ?? o.label;
    return label === o.label ? o : { ...o, label };
  });
}

/**
 * A worker row's Backends in the screen's plain-data order (item 165, copy.words.backends): the ids it names first in
 * that order, then any other backend the server lists in the server's order; left out, the server's order. Each keeps
 * the server's label.
 */
export function orderedBackends(
  list: readonly { id: DelegateBackendId; label: string }[],
  words: ModelWords | undefined,
): { value: DelegateBackendId; label: string }[] {
  const order = words?.backends ?? [];
  const rank = (id: string) => {
    const i = order.indexOf(id);
    return i < 0 ? order.length : i;
  };
  return list
    .map((b, i) => ({ o: { value: b.id, label: b.label }, i }))
    .sort((a, b) => rank(a.o.value) - rank(b.o.value) || a.i - b.i)
    .map((x) => x.o);
}
