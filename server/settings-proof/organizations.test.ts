// Run: pnpm test -- server/settings-proof/organizations.test.ts
// Settings → Hand-off defaults, proven in every place that must follow it (al_1 a3; the rule is
// settings-proof/engine.test.helper.ts, the places settings-proof/bindings/organizations.test.helper.ts):
// each value saved through the screen's own route, then a new hand-off session started, a writing link's
// photo and file limits asked, the Project Assistant's model resolved, compared exactly with the promise.
// R6: over the 5 s ceiling, 8.1 s alone on a loaded machine (load average 68 on 32 cores; Alignment's proof file took
// 8.3 s in the same run). The cause is the engine's per-place work: each fire starts a hand-off session or resolves the
// Project Assistant's conversation (its world, its owner link, a reply's start), for 7 settings and their opened
// handles. Cutting it (no re-observation after a refused save) is the proof engine's, not this screen's.
import "../testing/scratch-agent-dir";

await (await import("./screen-proof.test.helper")).proveScreen("organizations");
