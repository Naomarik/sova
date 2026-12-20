import { onMount } from "solid-js";
import { settingsPath } from "../../shared/settings-screen-names";
import { alignmentForm } from "../lib/alignment-draft";
import { PAGE } from "../lib/settings-pages/alignment";
import { GROUP_DRAWER } from "./form/group";
import { RESET_ITEM_DRAWER } from "./form/reset-button";
import { PageView, type FormWords } from "./form/page";

/** The words Alignment's form failures are said in. */
export const ALIGNMENT_WORDS: FormWords = { readFailed: "Couldn't read the alignment settings." };

/** Alignment's row drawers (item 151's pattern): its page's reset item. */
export const ALIGNMENT_ROW_DRAWERS = { reset: RESET_ITEM_DRAWER, group: GROUP_DRAWER };

/** Alignment's own parts that save nothing, by the page's view names. */
export const ALIGNMENT_VIEWS = {
  connected: () => (
    <p class="field-hint" data-item="alignment.eagerness#profiles">
      A profile can set its own eagerness, writing style and visuals ({settingsPath("profiles")}, its Models part).
    </p>
  ),
};

/**
 * Settings → Alignment (§app.settings-dialog/alignment): how the align mode plans with you. Drawn by the Settings
 * kit from its page (src/lib/settings-pages/alignment.ts) over its one staged form (alignment-draft.ts), so every
 * control is a kit row over a field binding. Read when the tab opens (the panel is mounted only while its tab is):
 * a clean form starts from what's saved, a form holding edits keeps them and rebases on the read.
 */
export function AlignmentSettings() {
  onMount(() => void alignmentForm.load());
  return <PageView page={PAGE} forms={[alignmentForm]} words={ALIGNMENT_WORDS} views={ALIGNMENT_VIEWS} rowDrawers={ALIGNMENT_ROW_DRAWERS} />;
}
