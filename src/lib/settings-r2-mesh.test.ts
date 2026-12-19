// Run: pnpm test -- src/lib/settings-r2-mesh.test.ts
// Rule R2's per-setting tests for Settings → Mesh: generated from its seven declarations
// (shared/settings/mesh.ts) and run through Mesh's own staged form (src/lib/settings-forms/mesh.ts) over the
// in-process app, with the owner re-read from the scratch stores, not the GET route. No socket, no process.
// Time (R6): 1-2 s fresh on a quiet machine and up to about 6 s on a loaded one (measured at load average 84,
// comparable to src/lib/settings-r2-alignment.test.ts's 7.1 s in the same minute): about 85% is importing server/app.ts
// for the in-process app (testApp).
import { r2Suite } from "./settings-kit/r2.test.helper";
import { FORMS } from "./settings-forms/index";

await r2Suite("mesh", FORMS.mesh, {
  // Kit item 11: mesh.on is a fact outside the form; true keeps the sync rows shown as the tests read them.
  formOptions: () => ({ outside: (id) => (id === "mesh.on" ? true : undefined) }),
});
