// Run: pnpm test -- server/settings-proof/overseer.test.ts
// Settings → Overseer, proven in every place that must follow it (al_1 a3; the rule is
// settings-proof/engine.test.helper.ts, the places settings-proof/bindings/overseer.test.helper.ts):
// each value saved through the screen's own route, then the place made to act (a chat's or a worker's
// process dying mid-run), compared exactly with the promise.
// Time (R6): 3.2-3.8 s fresh back to back with Alignment's 3.2-3.6 s at load 44-49 (the in-process proof app builds
// the server and its bindings, about 1.8 s of every proof file); this screen's own 19 settings/places are about
// 1.4 s of test time (gatherings-started alone 0.5 s), down from 2.0 s: one conversation per env, one mid value per
// limit, and the worker resume waited on its log event. Over the 2 s unit target, under the 5 s ceiling; scales
// with machine load.
import "../testing/scratch-agent-dir";

await (await import("./screen-proof.test.helper")).proveScreen("overseer");
