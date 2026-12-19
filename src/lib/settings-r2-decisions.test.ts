// Run: pnpm test -- src/lib/settings-r2-decisions.test.ts
// Rule R2's per-setting tests for Settings → Decisions: generated from its declarations
// (shared/settings/decisions.ts) and run through Decisions' own forms (src/lib/settings-forms/decisions.ts) over the
// in-process app, with the owner re-read from the scratch stores, not the GET route. No socket, no process.
// Time (R6): about 2 s fresh on a quiet machine; most of it is importing server/app.ts for the in-process app.
import { r2Suite } from "./settings-kit/r2.test.helper";
import { FORMS } from "./settings-forms/index";

await r2Suite("decisions", FORMS.decisions);
