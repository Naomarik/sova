/**
 * The one maker of a DisclosureBinding (item 87): a fact part that opens a document, like General's built-in Release
 * Notes (general.version#built-in-notes). Its read goes through the screen's transport and answers the document
 * ({ title, subtitle?, markdown }) the row opens in the reading window; it saves nothing. Its words are plain data:
 * the label, and the failed words a failed read's toast begins with. Loading is the row's own state; `offered` and
 * `disabled` follow the screen's read, as the screen passes them.
 *
 * DisclosureBinding (shared/settings-kit/field.ts) carries no brand: the contract is frozen and belongs to Kit's lead,
 * so branding it would change shared/settings-kit; this is the one maker by convention, as createAction is.
 */
import type { DisclosureBinding, DisclosureDoc, Transport } from "../../../shared/settings-kit";
import type { Fact } from "../../../shared/settings/declare";

/** What a disclosure reads: the document the part opens, over the screen's transport. */
export type DisclosureRead = (t: Transport) => Promise<DisclosureDoc>;

export interface DisclosureOptions {
  /** Its visible words ("Release Notes"). */
  label: string;
  /** Its failed words ("Couldn't read the release notes."): the toast's first sentence. */
  failed: string;
  /** Whether it is offered now (the screen's read says so); left out, offered. */
  offered?: () => boolean;
  /** Why it can't be pressed now, or null. */
  disabled?: () => string | null;
}

export function createDisclosure(decl: Fact, part: string, read: DisclosureRead, t: Transport, opts: DisclosureOptions): DisclosureBinding {
  return {
    decl,
    part,
    label: opts.label,
    failed: opts.failed,
    offered: () => opts.offered?.() ?? true,
    disabled: () => opts.disabled?.() ?? null,
    read: () => read(t),
  };
}
