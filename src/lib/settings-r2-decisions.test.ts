// Run: pnpm test -- src/lib/settings-r2-decisions.test.ts
// Rule R2's per-setting tests for Settings → Decisions: generated from its declarations
// (shared/settings/decisions.ts) and run through Decisions' own forms (src/lib/settings-forms/decisions.ts) over the
// in-process app, with the owner re-read from the scratch stores, not the GET route. No socket, no process.
// Time (R6): about 2.2 s fresh on a quiet machine; about 85% of it is importing server/app.ts for the in-process app
// (testApp), as Alignment's R2 file pays too. decisions.jev-key is `secret: true`, so the generated suite skips it
// (never read back); its save is proven in server/settings-proof/decisions.test.ts, test
// "decisions.jev-key is followed everywhere it says".
import { r2Suite } from "./settings-kit/r2.test.helper";
import { FORMS } from "./settings-forms/index";

await r2Suite("decisions", FORMS.decisions);
