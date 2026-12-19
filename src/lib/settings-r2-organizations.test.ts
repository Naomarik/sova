// Run: pnpm test -- src/lib/settings-r2-organizations.test.ts
// Rule R2's per-setting tests for Settings → Hand-off defaults (tab id organizations): generated from its declarations
// (shared/settings/organizations.ts) and run through its own staged form (src/lib/settings-forms/organizations.ts) over
// the in-process app, with the owner re-read from the scratch stores, not the GET route. No socket, no process. The
// default model (a model row, G2) has no generated edges yet: src/lib/settings-kit-organizations.test.ts saves it
// through the same form.
// Time (R6): 2.4-2.5 s fresh under load (load average 70-90 on 32 cores); as Alignment's, most of it is importing
// server/app.ts for the in-process app (testApp). A lighter app is the proof engine owner's, not the screen's.
import { r2Suite } from "./settings-kit/r2.test.helper";
import { FORMS } from "./settings-forms/index";

await r2Suite("organizations", FORMS.organizations);
