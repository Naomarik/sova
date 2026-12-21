// Run: pnpm test -- src/lib/settings-r2-keyboard.test.ts
// Rule R2's per-setting tests for Settings → Keyboard: generated from its two declarations
// (shared/settings/keyboard.ts) over its own immediate form (src/lib/settings-forms/keyboard.ts) against the
// in-process app, with the owner re-read from the scratch stores. Both settings are composites, so the generated
// per-field cases exempt them (composite editors are hand-written over their field bindings, G3): this suite holds
// the page/forms rules, and settings-kit-keyboard.test.ts drives both composites' saves and owner re-reads.
// Time (R6): 1.7-2.5 s fresh; about 85% of it is importing server/app.ts for the in-process app (testApp).
import { r2Suite } from "./settings-kit/r2.test.helper";
import { FORMS } from "./settings-forms/index";

await r2Suite("keyboard", FORMS.keyboard);
