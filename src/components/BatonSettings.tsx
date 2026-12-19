import { createEffect, on, onMount } from "solid-js";
import { ORGANIZATIONS } from "../../shared/settings/organizations";
import { organizationsForm } from "../lib/baton-settings-draft";
import { assistantPriceFact, assistantWarning, readAssistantPrice } from "../lib/organizations-assistant";
import { PAGE } from "../lib/settings-pages/organizations";
import { createFact } from "../lib/settings-kit/facts";
import { pageTransport, solidCells } from "../lib/settings-kit/solid";
import { PageView, type FormWords } from "./form/page";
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
 * Settings → Hand-off defaults (tab id `organizations`, §app.settings-dialog/organizations): the defaults a new
 * hand-off session starts with, photos and files in gathering chats, and the Project Assistant's default model. Drawn
 * by the Settings kit from its page (src/lib/settings-pages/organizations.ts) over its one staged form
 * (baton-settings-draft.ts), so every control is a kit row over a field binding. Read when the tab opens (the panel
 * is mounted only while its tab is): a clean form starts from what's saved, a form holding edits keeps them and
 * rebases on the read. The default's price is its declared fact, read again whenever a save changes the default.
 */
export function BatonSettingsSection() {
  const price = createFact(ORGANIZATIONS["organizations.assistant-price"], readAssistantPrice, pageTransport, solidCells);
  createEffect(on(() => pick().saved(), () => void price.reload(), { defer: true }));
  onMount(() => void organizationsForm.load());
  return (
    <PageView
      page={PAGE}
      forms={[organizationsForm]}
      words={ORGANIZATIONS_WORDS}
      views={ORGANIZATIONS_VIEWS}
      facts={{ "organizations.assistant-price": assistantPriceFact(price, pick()) }}
    />
  );
}
