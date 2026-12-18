// Run: pnpm test -- server/settings-proof/overseer.test.ts
// Settings → Overseer, proven in every place that must follow it (al_1 a3; the rule is
// settings-proof/engine.test.helper.ts, the places settings-proof/bindings/overseer.test.helper.ts):
// each value saved through the screen's own route, then the place made to act (a chat's or a worker's
// process dying mid-run), compared exactly with the promise.
import "../testing/scratch-agent-dir";

await (await import("./screen-proof.test.helper")).proveScreen("overseer");
