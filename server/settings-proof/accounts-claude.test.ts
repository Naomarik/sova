// Run: pnpm test -- server/settings-proof/accounts-claude.test.ts
// Settings → Accounts' Claude logins and order, proven at their places in part 1 (the rule is
// settings-proof/engine.test.helper.ts, the places settings-proof/bindings/accounts.test.helper.ts): a chat page already
// open is told the login each save picks, the organization's Claude login card lists the order, and the Transport
// agent's usable check follows it. Part 0 (accounts.test.ts) proves the pool, the keys and every button.
// Time (R6): 2.6 s fresh and alone at load 12 (2.8 s at load 32; 4.0 s in a 3-file batch at load 34, CPU contention); the fixed proof app
// start (~1.6 s) plus the two settings' saves and the open page's 50 ms login-settle reads. Under the 5 s ceiling; over
// the 2 s unit target.
import "../testing/scratch-agent-dir";

await (await import("./screen-proof.test.helper")).proveScreen("accounts", 1);
