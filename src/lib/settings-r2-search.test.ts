// Run: pnpm test -- src/lib/settings-r2-search.test.ts
// Rule R2's per-setting tests for Settings → Search: generated from its one declaration (shared/settings/search.ts)
// and run through Search's own immediate form (src/lib/settings-forms/search.ts) over the in-process app, with the
// owner re-read from the scratch store, not the GET route. No socket, no process.
// Time (R6): the app's module graph is the bulk of a fresh run (as Alignment's suite names).
import { r2Suite } from "./settings-kit/r2.test.helper";
import { FORMS } from "./settings-forms/index";

await r2Suite("search", FORMS.search);
