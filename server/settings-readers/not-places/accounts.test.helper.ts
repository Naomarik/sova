// Modules that read a store only to show or save it, or hand it on to a place named elsewhere, for this screen's modules.
export const NOT_PLACES: Record<string, { why: string; only?: readonly string[] }> = {
  "server/account-setup.ts": {
    why: "the Connect an account card counts a pooled login this device can borrow whatever its pin, name or Use (connected means signed in, the user's decision): no setting of the pool moves it, only a login leaving the pool (Remove Login's, declared there)",
    only: ["const pool = poolAgent()?.view();"],
  },
  "server/claude-accounts.ts": { why: "Settings → Accounts' Claude logins service: shows the pool beside the registry, and writes a pooled login's name and Use switch through the pool agent" },
  "server/claude-pool/pool-test-fixtures.ts": { why: "the pool's test fixtures (a module the integration tests load), never run by Sova" },
};
