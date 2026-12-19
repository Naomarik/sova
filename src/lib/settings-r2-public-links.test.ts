// Run: pnpm test -- src/lib/settings-r2-public-links.test.ts
// Rule R2's per-setting tests for Settings → Public links (tab id public-links): generated from its declarations
// (shared/settings/public-links.ts) and run through its own two staged forms (src/lib/settings-forms/public-links.ts)
// over the in-process app, with the owner re-read from the scratch stores, not the GET route. No socket, no process.
// Generated: the ingress port and the two visitor switches. Exempt by their declarations: the route, the gateway and
// the Account (composites, G3 editors; src/lib/settings-kit-public-links.test.ts saves them through the same form) and
// the connector token (secret: never read back).
// Time (R6): as Alignment's and Hand-off defaults', most of a fresh run is importing server/app.ts for the in-process
// app (testApp). A lighter app is the proof engine owner's, not the screen's.
import { r2Suite } from "./settings-kit/r2.test.helper";
import { FORMS } from "./settings-forms/index";

await r2Suite("public-links", FORMS["public-links"]);
