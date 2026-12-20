// Run: pnpm test -- src/lib/settings-r2-overseer.test.ts
// Rule R2's per-setting tests for Settings → Overseer: generated from its declarations (shared/settings/overseer.ts)
// and run through Overseer's own staged form (src/lib/settings-forms/overseer.ts) over the in-process app, with the
// owner re-read from the scratch stores, not the GET route. The model rows (G2) and the Quick actions composite (G3)
// have their hand-written cases in src/lib/settings-kit-overseer.test.ts.
// Time (R6): 1.7 s fresh on a quiet machine, about 2.5 s under load; about 85% of it is importing server/app.ts for
// the in-process app (testApp). A lighter app is the proof engine owner's, not the kit's.
import { r2Suite } from "./settings-kit/r2.test.helper";
import { FORMS } from "./settings-forms/index";

await r2Suite("overseer", FORMS.overseer);
