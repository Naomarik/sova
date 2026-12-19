// Run: pnpm test -- server/settings-proof/overseer.test.ts
// Settings → Overseer, proven in every place that must follow it (al_1 a3; the rule is
// settings-proof/engine.test.helper.ts, the places settings-proof/bindings/overseer.test.helper.ts):
// each value saved through the screen's own route, then the place made to act (a chat's or a worker's
// process dying mid-run), compared exactly with the promise.
// Time (R6): 8.6-11.6 s fresh, over the 2 s unit target: the in-process proof app builds the server and records all
// 19 settings/places of the screen (each saved through its route and its followers made to act); it scales with load.
import "../testing/scratch-agent-dir";

await (await import("./screen-proof.test.helper")).proveScreen("overseer");
