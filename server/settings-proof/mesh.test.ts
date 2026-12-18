// Run: pnpm test -- server/settings-proof/mesh.test.ts
// Settings → Mesh, proven in every place that must follow it (al_1 a3; the rule is
// settings-proof/engine.test.helper.ts, the places settings-proof/bindings/mesh.test.helper.ts): this host's name
// saved through the screen's own route, then the hello a peer's probe gets asked for.
import "../testing/scratch-agent-dir";

await (await import("./screen-proof.test.helper")).proveScreen("mesh");
