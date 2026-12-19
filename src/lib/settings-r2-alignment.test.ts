// Run: pnpm test -- src/lib/settings-r2-alignment.test.ts
// Rule R2's per-setting tests for Settings → Alignment (the pilot): generated from its four declarations
// (shared/settings/alignment.ts) and run through Alignment's own staged form (src/lib/settings-forms/alignment.ts)
// over the in-process app, with the owner re-read from the scratch stores, not the GET route. No socket, no process.
import { r2Suite } from "./settings-kit/r2";
import { FORMS } from "./settings-forms/index";

await r2Suite("alignment", FORMS.alignment);
