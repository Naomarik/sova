// Run: pnpm test -- server/settings-proof/memory.test.ts
// Settings → Memory, proven in every place that must follow it (al_1 a3; the rule is
// settings-proof/engine.test.helper.ts, the places settings-proof/bindings/memory.test.helper.ts): each value
// saved through the screen's own route, then the place made to act (a held chat's summary, turn, compaction or
// scheduled playbook block, an outline of a chat no one holds), compared exactly with the promise.
//
// Time (R6): measured fresh alone at host load about 26, 7.1 s (Alignment's proof is 3.1-3.9 s at the same load).
// About 1.8 s is the shared proof setup every screen pays (importing ../testing/in-process-chats 1.4-1.6 s and
// proofEnv 0.3 s, engine.test.helper.ts / harness.test.helper's import graph). About 4.9 s is Memory's own five
// settings, each observed in three real chats/overseers: 190 model-less turns (about 20 ms each at that load) and
// 42 compactions. The bindings keep it down (server/settings-proof/bindings/memory.test.helper.ts): one held chat
// per kind and type is reused across the saves, a compaction gets one message plus a note over the keep-recent
// threshold instead of two long turns, and one chat holds the playbook.
import "../testing/scratch-agent-dir";

// A turn's model request is made and fails offline: none leaves this process.
globalThis.fetch = (() => Promise.reject(new Error("offline"))) as unknown as typeof fetch;

await (await import("./screen-proof.test.helper")).proveScreen("memory");
