// Run: pnpm test -- server/settings-proof/mesh.test.ts
// Settings → Mesh, proven in every place that must follow it (al_1 a3; the rule is
// settings-proof/engine.test.helper.ts, the places settings-proof/bindings/mesh.test.helper.ts): this host's name
// saved through the screen's own route, then the hello a peer's probe gets asked for.
// Time (R6): 2.6–2.9 s fresh at load average 60–69 (the quietest this busy shared machine got; its load stayed
// 55–130 across the session), 4.7–8.9 s fresh when the load average rose to 73–83. Most of it is the proof engine's
// per-place starts over Mesh's 7 settings and their places (meshWorld peers, sync exchanges, pool passes, transport),
// as Alignment's and Organizations' proof files; the engine owner's to cut. The page places share one GET /api/mesh
// per server state (14 calls, ~22 ms in all; each 1–5 ms), so the read itself is not the cost.
import "../testing/scratch-agent-dir";

await (await import("./screen-proof.test.helper")).proveScreen("mesh");
