import { onMount } from "solid-js";
import { ORGANIZATIONS } from "../../shared/settings/organizations";
import { organizationsForm } from "../lib/baton-settings-draft";
import { assistantWarning, PRICE_READ_FAILED, priceDraft, readAssistantPrice, reloadPriceOnSave } from "../lib/organizations-assistant";
import { PAGE } from "../lib/settings-pages/organizations";
import { createFact } from "../lib/settings-kit/facts";
import { pageTransport, solidCells } from "../lib/settings-kit/solid";
import { PageView, type FormWords } from "./form/page";
import { FACT_ROW_DRAWER } from "./form/fact-row";
import { MODEL_PICK_ROW_DRAWER } from "./form/model-pick";
import "./BatonSettings.css";

/** The words Hand-off defaults' form failures are said in. */
export const ORGANIZATIONS_WORDS: FormWords = { readFailed: "Couldn't load the hand-off settings." };

const pick = () => organizationsForm.field("organizations.assistant-model");

/**
 * Hand-off defaults' own part that saves nothing: the default's warning (src/lib/organizations-assistant.ts), a polite
 * status, empty while none applies, so a warning that appears is read out.
 */
export const ORGANIZATIONS_VIEWS = {
  "assistant-warning": () => (
    <p class="field-hint settings-assistant-warn" role="status" data-item="organizations.assistant-model#warning">
      {assistantWarning(pick().value()?.model) ?? ""}
    </p>
  ),
};

/**
 * The default's price (ORG-018), the declared fact: the saved pick's price line, read from the hand-off settings' own
 * route; while the pick on screen differs from the saved one, that its price shows once saved (a draft has none yet);
 * a failed read says so in the screen's words, never the server's text.
 * Read again whenever the tab opens, whenever a save changes the default, and when the form's read lands after a
 * failed one (Try Again).
 */
const price = createFact(ORGANIZATIONS["organizations.assistant-price"], async (t) => (await readAssistantPrice(t)) ?? "No default model chosen.", pageTransport, solidCells, {
  draft: priceDraft(pick()),
  failed: PRICE_READ_FAILED,
});
export const ORGANIZATIONS_FACTS = { "organizations.assistant-price": price };

/** The page's row drawers (Kit items 68/138/147/151/168): the slim pick model row and the declared price fact, imported here so their code lands in this screen's chunk. */
export const ORGANIZATIONS_ROW_DRAWERS = { modelPick: MODEL_PICK_ROW_DRAWER, fact: FACT_ROW_DRAWER };

/**
 * Settings → Hand-off defaults (tab id `organizations`, §app.settings-dialog/organizations): the defaults a new
 * hand-off session starts with, photos and files in gathering chats, and the Project Assistant's default model. Drawn
 * by the Settings kit from its page (src/lib/settings-pages/organizations.ts) over its one staged form
 * (baton-settings-draft.ts), so every control is a kit row over a field binding. Read when the tab opens (the panel
 * is mounted only while its tab is): a clean form starts from what's saved, a form holding edits keeps them and
 * rebases on the read.
 */
export function BatonSettingsSection() {
  reloadPriceOnSave(pick(), price);
  onMount(() => {
    void organizationsForm.load();
    void price.reload();
  });
  return <PageView page={PAGE} forms={[organizationsForm]} words={ORGANIZATIONS_WORDS} views={ORGANIZATIONS_VIEWS} facts={ORGANIZATIONS_FACTS} rowDrawers={ORGANIZATIONS_ROW_DRAWERS} />;
}
