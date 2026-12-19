// Run: pnpm test -- server/settings-proof/mesh.test.ts
// Settings → Mesh, proven in every place that must follow it (al_1 a3; the rule is
// settings-proof/engine.test.helper.ts, the places settings-proof/bindings/mesh.test.helper.ts): this host's name
// saved through the screen's own route, then the hello a peer's probe gets asked for.
// Time (R6): 8.4 s fresh at load average 80 (lead-2's measurement of this tree; 8.2 s before the open-pages patch at
// the same load), 2.6–2.9 s fresh here at load average 60–69 (the quietest this busy shared machine got), 2.7–4.1 s
// on a quiet machine. The cost is the proof engine's per-place starts over Mesh's 7 settings and their places
// (meshWorld peers, sync exchanges, pool passes, transport), the same as Alignment's 8.3 s and Hand-off defaults'
// 8.1 s; the engine owner's to cut.
import "../testing/scratch-agent-dir";

await (await import("./screen-proof.test.helper")).proveScreen("mesh");
