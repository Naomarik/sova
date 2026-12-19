// Run: pnpm test -- server/settings-proof/experimental.test.ts
// Settings → Experimental, proven (al_1 a3; the rule is settings-proof/engine.test.helper.ts, the places
// settings-proof/bindings/experimental.test.helper.ts): each value saved through the screen's own route, then the place
// made to act, compared exactly with the promise. Antigravity's places ask agy, a program, and a team or worker runs the
// subagents extension in a chat's own process: both are proven in integration files of their own.
// Time (R6): about 3-4 s fresh: it opens chats and runs their turns through the in-process app and chat runtime.
import "../testing/scratch-agent-dir";

// A chat's turn is sent to the stand-in provider's address: no model request leaves this process.
globalThis.fetch = (() => Promise.reject(new Error("offline"))) as unknown as typeof fetch;
// Saving Antigravity on asks agy at once (server/antigravity/status.ts antigravitySwitched): here the answer is a
// stand-in's, so the unit tier starts no program. Nothing in this file looks at it; its places are proven in
// settings-proof/experimental-antigravity.integration.test.ts, where the runner's stand-in agy answers.
(await import("../antigravity/status")).setAntigravityStatusDepsForTest({ probe: async () => ({ status: { state: "not-installed" } }), runUsage: async () => "{}" });

await (await import("./screen-proof.test.helper")).proveScreen("experimental");
