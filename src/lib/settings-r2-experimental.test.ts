// Run: pnpm test -- src/lib/settings-r2-experimental.test.ts
// Rule R2's per-setting tests for Settings → Experimental: generated from its four declarations
// (shared/settings/experimental.ts) and run through Experimental's own staged form
// (src/lib/settings-forms/experimental.ts) over the in-process app, with the owner re-read from the scratch stores,
// not the GET route. No socket, no process.
// Time (R6): about 2-4 s fresh while the machine is busy; most of it is importing server/app.ts for the in-process
// app (testApp) plus the 14 generated cases, as Alignment's suite is. Ceiling 5 s.
import { setAntigravityStatusDepsForTest } from "../../server/antigravity/status";
import { r2Suite } from "./settings-kit/r2.test.helper";
import { FORMS } from "./settings-forms/index";

// Saving Antigravity on through the page's own PUT /api/settings starts the server's probe at once
// (server/antigravity/status.ts), which opens a relay socket; the unit tier starts no program and opens no socket.
// The real probe's Antigravity places are held in server/settings-proof/experimental-antigravity.integration.test.ts
// (the unit-tier proof server/settings-proof/experimental.test.ts stands the program in the same way).
setAntigravityStatusDepsForTest({
  enabled: () => false,
  probe: async () => ({ status: { state: "not-installed" } }),
  reapplyModels: () => {},
  runUsage: async () => "{}",
});

await r2Suite("experimental", FORMS.experimental);
