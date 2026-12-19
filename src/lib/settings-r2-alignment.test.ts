// Run: pnpm test -- src/lib/settings-r2-alignment.test.ts
// Rule R2's per-setting tests for Settings → Alignment (the pilot): generated from its four declarations
// (shared/settings/alignment.ts) and run through Alignment's own staged form (src/lib/settings-forms/alignment.ts)
// over the in-process app, with the owner re-read from the scratch stores, not the GET route. No socket, no process.
// Time (R6): 1.7 s fresh on a quiet machine, about 2.5 s under load; about 85% of it is importing server/app.ts for
// the in-process app (testApp). A lighter app is the proof engine owner's, not the kit's.
import { r2Suite } from "./settings-kit/r2.test.helper";
import { FORMS } from "./settings-forms/index";

await r2Suite("alignment", FORMS.alignment);
