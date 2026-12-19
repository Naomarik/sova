// Run: pnpm test -- server/settings-proof/accounts.test.ts
// Settings → Accounts, proven in every place that must follow it (al_1 a3; the rule is
// settings-proof/engine.test.helper.ts, the places settings-proof/bindings/accounts.test.helper.ts): the pool's keeper,
// order and logins with the mesh world, an API key saved and removed through the screen's own routes then the model
// menu and the server's model runtime asked for, and every button. This is part 0 of the screen's parts:
// accounts-claude.test.ts (part 1) proves the Claude logins and order at their places.
// Time (R6): 3.4 s fresh and alone at load 12 (3.7 s at load 32; 5.4 s in a 3-file batch at load 34, CPU contention); the fixed proof app
// start (~1.6 s) plus the actions' places (test-key's two quiet windows 0.5 s, mesh key syncs 0.1 s each), the pool's
// places and saves. Under the 5 s ceiling; over the 2 s unit target.
import "../testing/scratch-agent-dir";

await (await import("./screen-proof.test.helper")).proveScreen("accounts", 0);
