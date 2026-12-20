import { onMount, Show, type JSX } from "solid-js";
import type { FormBinding } from "../../shared/settings-kit";
import { openAntigravityAccount } from "../lib/experimental-account-link";
import { experimentalForm } from "../lib/experimental-draft";
import { PAGE } from "../lib/settings-pages/experimental";
import { PageView, type FormWords } from "./form/page";
import { GROUP_DRAWER } from "./form/group";

/** The words Experimental's form failures are said in. */
export const EXPERIMENTAL_WORDS: FormWords = {
  readFailed: "Couldn't read the experimental settings.",
  saveFailed: "Couldn't save the experimental settings.",
  saveUnchanged: "Your saved choice is unchanged.",
};

/** Experimental's own parts that save nothing, by the page's view names. */
export function experimentalViews(form: FormBinding<any>): Readonly<Record<string, () => JSX.Element>> {
  return {
    // The Accounts → Antigravity part exists only once Antigravity is saved on, so the link follows the saved value.
    "antigravity-account": () => (
      <Show when={form.field("experimental.antigravity").saved() === true}>
        <div class="cluster">
          <button type="button" class="button button-ghost" data-local="Antigravity Account" onClick={() => openAntigravityAccount()}>
            Antigravity Account
          </button>
        </div>
      </Show>
    ),
  };
}

/** Experimental's views over the page's live form. */
export const EXPERIMENTAL_VIEWS = experimentalViews(experimentalForm);

/** The page's row drawers (Kit item 68): its three feature parts are groups, imported here so their code lands in this screen's chunk. */
export const EXPERIMENTAL_ROW_DRAWERS = { group: GROUP_DRAWER };

/**
 * Settings → Experimental (§app.settings-dialog/experimental): unfinished features, off until turned on. Drawn by the
 * Settings kit from its page (src/lib/settings-pages/experimental.ts) over its one staged form
 * (experimental-draft.ts), so every control is a kit row over a field binding. Read when the tab opens (the panel is
 * mounted only while its tab is): a clean form starts from what's saved, a form holding edits keeps them and rebases
 * on the read.
 */
export function ExperimentalSettings() {
  onMount(() => void experimentalForm.load());
  return <PageView page={PAGE} forms={[experimentalForm]} words={EXPERIMENTAL_WORDS} views={EXPERIMENTAL_VIEWS} rowDrawers={EXPERIMENTAL_ROW_DRAWERS} />;
}
