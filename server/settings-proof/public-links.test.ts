// Run: pnpm test -- server/settings-proof/public-links.test.ts
// Settings → Public links, proven in every place that must follow it (al_1 a3; the rule is
// settings-proof/engine.test.helper.ts, the places settings-proof/bindings/public-links.test.helper.ts): the visitor
// switches saved through the screen's own route, then a visit to a shared link recorded as the share routes record it.
import "../testing/scratch-agent-dir";

await (await import("./screen-proof.test.helper")).proveScreen("public-links");
