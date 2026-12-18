// Run: pnpm test -- server/settings-proof/decisions.test.ts
// Settings → Decisions, proven in every place that must follow it (al_1 a3; the rule is
// settings-proof/engine.test.helper.ts, the places settings-proof/bindings/decisions.test.helper.ts):
// each value saved through the screen's own route, then the server's decision chain asked who it would
// ask, compared exactly with the promise.
import "../testing/scratch-agent-dir";
// Jev answered here, before the server's decision chain is built.
import "./jev-stand-in.test.helper";

await (await import("./screen-proof.test.helper")).proveScreen("decisions");
