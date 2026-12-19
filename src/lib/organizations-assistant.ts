import { createEffect, on } from "solid-js";
import type { Transport } from "../../shared/settings-kit";
import type { ModelPick } from "../../shared/powers";
import { settingsPath } from "../../shared/settings-screen-names";
import { priceLine } from "./assistant-price";
import { modelEnabled, modelPolicy } from "./model-policy";
import { modelByRef, modelList } from "./models";
import { readBaton, samePick } from "./settings-forms/organizations";

/**
 * Settings → Hand-off defaults' Project Assistant parts that save nothing: the default's warning and its price line
 * (§app.settings-dialog/organizations), today's words and order. Pure over the model list, Settings → Models' policy
 * and the hand-off settings' route; no DOM (the price's follow is one Solid effect).
 */

/** Why the picked default won't answer or can't see photos, in the order that matters; null when nothing applies. */
export function assistantWarning(ref: string | null | undefined): string | null {
  if (!ref || !modelList()) return null;
  const m = modelByRef(ref);
  if (!m) return "This host can't run this model: organizations that follow it aren't ready.";
  const policy = modelPolicy();
  if (policy && !modelEnabled(policy, ref)) return `${settingsPath("models")} turned this model off: organizations that follow it aren't ready.`;
  if (m.input && !m.input.includes("image")) return "This model can't see photos: owners who follow it won't get an attach button.";
  return null;
}

/** The saved default's price line, read from the hand-off settings' own route (its GET carries the price); none unset. */
export async function readAssistantPrice(t: Transport): Promise<string | null> {
  // Shared with the form's read when both are asked at once (the screen's open): one request.
  const s = await readBaton(t);
  return s.assistant ? priceLine(s.assistant) : null;
}

/** What the price row says when its read fails: the screen's words, never the server's own text. */
export const PRICE_READ_FAILED = "Couldn't read the price.";

/** What a pick on screen that isn't the saved one says instead of a price: a draft has none yet. */
export const UNSAVED_PRICE = "Its price shows once saved.";

/** The price fact's word from the draft (createFact's `draft`): while the pick on screen isn't the saved one, that its price shows once saved. */
export const priceDraft = (field: { dirty(): boolean }) => (): string | undefined => (field.dirty() ? UNSAVED_PRICE : undefined);

/**
 * The price read again when a save changes the saved default, and only then: never at the form's first read (the
 * page's mount reads the price with it), nor when a read or a limits-only save hands back the same pick. The price fact
 * keeps the line it read, so an open page would otherwise show the old default's price.
 */
export function reloadPriceOnSave(field: { saved(): unknown }, price: { reload(): Promise<void> }): void {
  createEffect(
    on(
      () => field.saved() as ModelPick | null | undefined,
      (now, before) => {
        if (before !== undefined && !samePick(now, before)) void price.reload();
      },
      { defer: true },
    ),
  );
}
