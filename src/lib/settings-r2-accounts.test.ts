// Run: pnpm test -- src/lib/settings-r2-accounts.test.ts
// Rule R2's per-setting tests for Settings → Accounts (the pilot's shape): generated from its seven declarations
// (shared/settings/accounts.ts) and run through the screen's own immediate form (src/lib/settings-forms/accounts.ts)
// over the in-process app, with the owner re-read from the scratch stores, not the GET route. No socket, no process.
// KNOWN RED until Kit 117 lands: accounts.pool-keeper is a declared text with no rule and ownerParse (the pool's
// keeper device id or null), and the generator's textEdges throws "a text with no rule (hand-written edges)" at
// suite registration until Kit 117 widens R2 to ownerParse text. The other settings generate once it lands:
// accounts.tab (choice, localStorage owner read), accounts.pool-order (list, default-only edges); the three
// composites and the secret api-keys are exempt by declaration.
// Time (R6): expected about 2 s fresh once registered (imports server/app.ts for the in-process app).
import { r2Suite } from "./settings-kit/r2.test.helper";
import { FORMS } from "./settings-forms/index";

await r2Suite("accounts", FORMS.accounts);
