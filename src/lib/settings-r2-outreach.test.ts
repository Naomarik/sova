// Run: pnpm test -- src/lib/settings-r2-outreach.test.ts
// Rule R2's per-setting tests for Settings → Outreach (tab id outreach): generated from its declarations
// (shared/settings/outreach.ts) and run through its own two forms (src/lib/settings-forms/outreach.ts) over the
// in-process app, with the owner re-read from the scratch stores, not the GET route. Generated: outreach.paused (the
// one immediate switch). Exempt by its declaration: the four composites (sender, numbers, labels, accept-from; G3
// editors, saved through the same form in settings-kit-outreach) and org-senders (set elsewhere).
// Time (R6): 2.8 s fresh alone at load 52, 4.8 s at load 78 (rises with machine load); most of it is importing server/app.ts
// for the in-process app (testApp), as Alignment's. Under the 5 s ceiling, over the 2 s target for that cause.
import { r2Suite } from "./settings-kit/r2.test.helper";
import { FORMS } from "./settings-forms/index";

await r2Suite("outreach", FORMS.outreach);
