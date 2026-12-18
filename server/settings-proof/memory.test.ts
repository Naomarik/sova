// Run: pnpm test -- server/settings-proof/memory.test.ts
// Settings → Memory, proven in every place that must follow it (al_1 a3; the rule is
// settings-proof/engine.test.helper.ts, the places settings-proof/bindings/memory.test.helper.ts): each value
// saved through the screen's own route, then the place made to act (a held chat's summary, turn, compaction or
// scheduled playbook block, an outline of a chat no one holds), compared exactly with the promise.
import "../testing/scratch-agent-dir";

// A turn's model request is made and fails offline: none leaves this process.
globalThis.fetch = (() => Promise.reject(new Error("offline"))) as unknown as typeof fetch;

await (await import("./screen-proof.test.helper")).proveScreen("memory");
