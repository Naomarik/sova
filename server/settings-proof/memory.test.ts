// Run: pnpm test -- server/settings-proof/memory.test.ts
// Settings → Memory, proven in every place that must follow it (al_1 a3; the rule is
// settings-proof/engine.test.helper.ts, the places settings-proof/bindings/memory.test.helper.ts): each value
// saved through the screen's own route, then the place made to act (a held chat's summary, turn, compaction or
// scheduled playbook block, an outline of a chat no one holds), compared exactly with the promise.
//
// Time (R6): measured fresh alone back to back with Alignment's at host load 53: Memory 5.9 s, Alignment 4.0 s; at
// load 66: Memory 9.2 s, Alignment 5.7 s. Before the event wait and the per-save observation memo it was 11.0 s
// against 4.0 s and 19.8 s against 5.7 s at those loads. About 1.8 s is the shared proof setup every screen pays
// (importing ../testing/in-process-chats 1.4-1.6 s and proofEnv 0.3 s, engine.test.helper.ts /
// harness.test.helper's import graph). Memory's own five settings, each observed in three real chats/overseers, are
// 113 model-less turns and 24 compactions. The bindings keep it down
// (server/settings-proof/bindings/memory.test.helper.ts): one held chat per kind and type is reused across the
// saves; a turn is waited on its agent_settled event instead of polling; the fresh check and the opened handle's
// check share one observation per save cycle; a compaction gets one message plus a note over the keep-recent
// threshold; and one chat holds the playbook.
import "../testing/scratch-agent-dir";

// A turn's model request is made and fails offline: none leaves this process.
globalThis.fetch = (() => Promise.reject(new Error("offline"))) as unknown as typeof fetch;

await (await import("./screen-proof.test.helper")).proveScreen("memory");
