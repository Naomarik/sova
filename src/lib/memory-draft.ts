import { joinFooter } from "./settings-draft";
import { MEMORY_FORM } from "./settings-forms/memory";
import { createForm } from "./settings-kit/form";
import { pageTransport, solidCells } from "./settings-kit/solid";

/**
 * Settings → Memory's one form (§app.settings-dialog/memory), made by the Settings kit from its FormSpec
 * (src/lib/settings-forms/memory.ts): the summarizer (its primary and optional fallback) and each type's Summary
 * size, kept in the memory store's file. It saves with the footer (staged), so it joins the footer and the close-hold
 * once, here. Only the screen's live source factory (src/lib/memory-screen.ts) and the screen import it.
 */
export const memoryForm = createForm(MEMORY_FORM, pageTransport, solidCells);
joinFooter(memoryForm);
