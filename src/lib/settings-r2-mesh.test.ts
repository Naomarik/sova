// Run: pnpm test -- src/lib/settings-r2-mesh.test.ts
// Rule R2's per-setting tests for Settings → Mesh: generated from its seven declarations
// (shared/settings/mesh.ts) and run through Mesh's own staged form (src/lib/settings-forms/mesh.ts) over the
// in-process app, with the owner re-read from the scratch stores, not the GET route. No socket, no process.
// Time (R6): the import of server/app.ts for the in-process app (testApp) is most of a fresh run.
import { r2Suite } from "./settings-kit/r2.test.helper";
import { FORMS } from "./settings-forms/index";

await r2Suite("mesh", FORMS.mesh);
