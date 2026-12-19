import type { BatonSettings } from "../../shared/baton";
import type { FactBinding, Transport } from "../../shared/settings-kit";
import { settingsPath } from "../../shared/settings-screen-names";
import { priceLine } from "./assistant-price";
import { modelEnabled, modelPolicy } from "./model-policy";
import { modelByRef, modelList } from "./models";
import { BATON } from "./settings-forms/organizations";
import { readRoute } from "./settings-kit/http";

/**
 * Settings → Hand-off defaults' Project Assistant parts that save nothing: the default's warning and its price line
 * (§app.settings-dialog/organizations), today's words and order. Pure over the model list, Settings → Models' policy
 * and the hand-off settings' route; no DOM.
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
  const s = await readRoute<BatonSettings>(t, BATON);
  return s.assistant ? priceLine(s.assistant) : null;
}

/** What a pick on screen that isn't the saved one says instead of a price: a draft has none yet. */
export const UNSAVED_PRICE = "Its price shows once saved.";

/** The price fact as the row draws it: the saved pick's line, or, while the pick on screen differs from it, that it shows once saved. */
export function assistantPriceFact(read: FactBinding, field: { dirty(): boolean }): FactBinding {
  return { ...read, decl: read.decl, text: () => (field.dirty() ? UNSAVED_PRICE : read.text()) };
}
