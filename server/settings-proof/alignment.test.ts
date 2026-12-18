// Run: pnpm test -- server/settings-proof/alignment.test.ts
// Settings → Alignment, proven in every place that must follow it (al_1 a3; the rule is
// settings-proof/engine.test.helper.ts, the places settings-proof/bindings/alignment.test.helper.ts): each value
// saved through the screen's own route, then the place made to act, compared exactly with the promise.
import "../testing/scratch-agent-dir";

// A chat's turn is sent to the stand-in provider's address: no model request leaves this process.
globalThis.fetch = (() => Promise.reject(new Error("offline"))) as unknown as typeof fetch;

await (await import("./screen-proof.test.helper")).proveScreen("alignment");
