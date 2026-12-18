// Run: pnpm test -- server/settings-proof/summaries.test.ts
// Settings → Summaries, proven in every place that must follow it (al_1 a3; the rule is
// settings-proof/engine.test.helper.ts, the places settings-proof/bindings/summaries.test.helper.ts):
// each value saved through the screen's own route, then the place made to act (the title sweep naming
// a quiet session), compared exactly with the promise.
import "../testing/scratch-agent-dir";

await (await import("./screen-proof.test.helper")).proveScreen("summaries");
