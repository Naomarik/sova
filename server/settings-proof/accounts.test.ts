// Run: pnpm test -- server/settings-proof/accounts.test.ts
// Settings → Accounts, proven in every place that must follow it (al_1 a3; the rule is
// settings-proof/engine.test.helper.ts, the places settings-proof/bindings/accounts.test.helper.ts): an API key saved
// and removed through the screen's own routes, then the model menu asked for, and the server's model runtime made
// before the save read again.
// Time (R6): 11-22 s fresh — the Stage 1 proof covers 15 places in-process (a mesh peer world, the model runtime and
// the Claude accounts files are built once per place), so it is over the 2 s unit target by the engine's place count.
import "../testing/scratch-agent-dir";

await (await import("./screen-proof.test.helper")).proveScreen("accounts");
