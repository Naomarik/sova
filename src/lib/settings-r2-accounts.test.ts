// Run: pnpm test -- src/lib/settings-r2-accounts.test.ts
// Rule R2's per-setting tests for Settings → Accounts (the pilot's shape): generated from its seven declarations
// (shared/settings/accounts.ts) and run through the screen's own immediate form (src/lib/settings-forms/accounts.ts)
// over the in-process app, with the owner re-read from the scratch stores, not the GET route. No socket, no process.
// Generates cases for accounts.tab (choice, localStorage owner read), accounts.pool-keeper (ownerParse text),
// accounts.pool-order (list, default-only edges) and the pool-keeper proven-by binding; the three composites and the
// secret api-keys are exempt by declaration. accounts.tab is first in the static ACCOUNTS_FORM spec: Kit 152 makes
// neighbour seeding wait for an immediate form's at-once saves, so field order never matters (13 pass).
// Time (R6): about 4-6 s fresh (imports server/app.ts and the in-process Stage 1 stores), 2.3 s warm.
import { r2Suite } from "./settings-kit/r2.test.helper";
import { FORMS } from "./settings-forms/index";

await r2Suite("accounts", FORMS.accounts);
