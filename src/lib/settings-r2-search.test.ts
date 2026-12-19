// Run: pnpm test -- src/lib/settings-r2-search.test.ts
// Rule R2's per-setting tests for Settings → Search: generated from its one declaration (shared/settings/search.ts)
// and run through Search's own immediate form (src/lib/settings-forms/search.ts) over the in-process app, with the
// owner re-read from the scratch store, not the GET route. No socket, no process.
// Time (R6): measured 6.3 s fresh here while importing server/app.ts alone took 4.0 s on the same busy machine
// (shared by every R2 suite through Kit's defaultWorld; Alignment's measured 5.7 s the same minute). Search's own
// part is about 2 s (its route's helper probe and the four generated checks). Under 5 s needs Kit's r2 defaultWorld
// lighter — the shared app import, not this file.
import { r2Suite } from "./settings-kit/r2.test.helper";
import { FORMS } from "./settings-forms/index";

await r2Suite("search", FORMS.search);
