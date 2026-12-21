// Run: pnpm test -- src/lib/settings-r2-extensions.test.ts
// Rule R2's per-setting tests for Settings → Extensions: generated from its two declarations
// (shared/settings/extensions.ts) and run through Extensions' own immediate form (src/lib/settings-forms/extensions.ts).
// Both settings are composites drawn by the screen's G3 editors, which the generator exempts ("composite editor:
// hand-written over its field bindings"); their saves and owner re-reads are proven by hand, through the same form and
// the same per-card part bindings, in src/lib/settings-kit-extensions.test.ts. This file holds the generated coverage
// test and generates no edges.
// Time (R6): the coverage test alone runs in well under 2 s. The world is a stub that throws if an edge ever asks for
// it: the generator's default world imports server/app.ts (about 6 s fresh at load 60, over the 5 s ceiling) and no
// generated check uses it while both settings stay exempt. If Kit generates edges for composites, this stub fails
// loudly and the real world (or the screen's own route world) comes in.
import type { R2World } from "./settings-kit/r2.test.helper";
import { r2Suite } from "./settings-kit/r2.test.helper";
import { FORMS } from "./settings-forms/index";

const NO_EDGES: R2World = {
  makeForm: () => {
    throw new Error("extensions: both settings are composites; no R2 edges are generated");
  },
  transport: async () => {
    throw new Error("extensions: no R2 edges are generated");
  },
  readOwner: () => {
    throw new Error("extensions: no R2 edges are generated");
  },
  remove: () => {
    throw new Error("extensions: no R2 edges are generated");
  },
};

await r2Suite("extensions", FORMS.extensions, { world: NO_EDGES });
