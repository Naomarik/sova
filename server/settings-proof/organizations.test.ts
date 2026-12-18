// Run: pnpm test -- server/settings-proof/organizations.test.ts
// Settings → Organizations, proven in every place that must follow it (al_1 a3; the rule is
// settings-proof/engine.test.helper.ts, the places settings-proof/bindings/organizations.test.helper.ts):
// each value saved through the screen's own route, then a new hand-off session started, a writing link's
// photo and file limits asked, the Project Assistant's model resolved, compared exactly with the promise.
import "../testing/scratch-agent-dir";

await (await import("./screen-proof.test.helper")).proveScreen("organizations");
