// Run: pnpm test -- src/lib/settings-r2-extensions.test.ts
// Rule R2's per-setting tests for Settings → Extensions: generated from its two declarations
// (shared/settings/extensions.ts) and run through Extensions' own immediate form (src/lib/settings-forms/extensions.ts).
// Both settings are composites drawn by the screen's G3 editors, which the generator exempts ("composite editor:
// hand-written over its field bindings"); their saves and owner re-reads are proven by hand, through the same form, in
// src/lib/settings-kit-extensions.test.ts. This file holds the generated coverage test.
// Time (R6): the coverage test alone; no in-process app is built (no generated edges for composites).
import { r2Suite } from "./settings-kit/r2.test.helper";
import { FORMS } from "./settings-forms/index";

await r2Suite("extensions", FORMS.extensions);
