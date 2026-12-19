// Run: pnpm test -- server/settings-proof/mesh.test.ts
// Settings → Mesh, proven in every place that must follow it (al_1 a3; the rule is
// settings-proof/engine.test.helper.ts, the places settings-proof/bindings/mesh.test.helper.ts): this host's name
// saved through the screen's own route, then the hello a peer's probe gets asked for.
// Time (R6): over 2 s fresh and under the 5 s ceiling — 2.8 s alone and 3.8 s in a batch, measured on a loaded machine
// (load average ~129): most of it is the proof engine's per-place starts over Mesh's 7 settings and their places
// (meshWorld peers, sync exchanges, pool passes, transport), as Alignment's and Organizations' proof files; the
// engine owner's to cut.
import "../testing/scratch-agent-dir";

await (await import("./screen-proof.test.helper")).proveScreen("mesh");
