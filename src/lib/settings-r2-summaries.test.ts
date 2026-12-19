// Run: pnpm test -- src/lib/settings-r2-summaries.test.ts
// Rule R2's per-setting tests for Settings → Summaries: generated from its declarations (shared/settings/summaries.ts)
// and run through Summaries' own staged forms (src/lib/settings-forms/summaries.ts) over the in-process app, with the
// owner re-read from the scratch stores, not the GET route. No socket, no process. The composite chain and the model
// rows are exempt (composite editor / G2 model rows; their saves are tested in settings-kit-summaries.test.ts).
// Time (R6): about 2 s fresh on a quiet machine; most of it is importing server/app.ts for the in-process app (testApp).
import { r2Suite } from "./settings-kit/r2.test.helper";
import { FORMS } from "./settings-forms/index";
import { SUMMARIES_FORM_OPTIONS } from "./summaries-draft";

await r2Suite("summaries", FORMS.summaries, { formOptions: (spec) => SUMMARIES_FORM_OPTIONS(spec, () => []) });
