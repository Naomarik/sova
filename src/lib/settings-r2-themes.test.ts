// Run: pnpm test -- src/lib/settings-r2-themes.test.ts
// Rule R2's per-setting tests for Settings → Themes: generated from its six declarations
// (shared/settings/themes.ts) and run through Themes' own immediate form (src/lib/settings-forms/themes.ts) over the
// in-process app with this browser's storage as the store; the owner is re-read from localStorage itself (through
// server/settings-owners), never a route. Generated: Appearance, Text, Code and Text size. Exempt by their
// declarations: the two composites (themes.light/themes.dark, G3 editors; src/lib/settings-kit-themes.test.ts saves
// them through the same form). No socket, no process.
// Time (R6): as Alignment's and Mesh's, most of a fresh run is importing server/app.ts for the in-process app
// (testApp): 2.5 s fresh on a quiet machine, 3.8 s under load; the generated checks themselves are milliseconds.
import { r2Suite } from "./settings-kit/r2.test.helper";
import { FORMS } from "./settings-forms/index";

await r2Suite("themes", FORMS.themes);
