import { noteAntigravitySwitch } from "./antigravity-switch";
import { watchAntigravity } from "./antigravity-refresh";
import { loadModels } from "./models";
import { joinFooter } from "./settings-draft";
import { EXPERIMENTAL_FORM } from "./settings-forms/experimental";
import { createForm } from "./settings-kit/form";
import { pageTransport, solidCells } from "./settings-kit/solid";

/**
 * Settings → Experimental's one form (§app.settings-dialog/experimental), made by the Settings kit from its FormSpec
 * (src/lib/settings-forms/experimental.ts): Antigravity (Google) in Sova's settings file, Team briefing with its mode
 * in the subagents extension's own file, and Hand a chat's plan to its workers in the mode extension's own file, all
 * staged and written by one PUT when the footer saves. It joins the footer and the close-hold once, here.
 */
export const experimentalForm = createForm(EXPERIMENTAL_FORM, pageTransport, solidCells);
joinFooter(experimentalForm);

// After a save that changes Antigravity, the model list is read again at once and, when it was turned on, again
// 5 seconds later once the server has asked the program (§app.antigravity-provider/switch); the browser's own
// Antigravity checks hear the saved value too.
watchAntigravity(() => experimentalForm.field("experimental.antigravity").saved(), {
  note: noteAntigravitySwitch,
  reload: () => loadModels(),
  later: (fn, ms) => setTimeout(fn, ms),
});
