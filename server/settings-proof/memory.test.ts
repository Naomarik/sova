// Run: pnpm test -- server/settings-proof/memory.test.ts
// Settings → Memory, proven in every place that must follow it (al_1 a3; the rule is
// settings-proof/engine.test.helper.ts, the places settings-proof/bindings/memory.test.helper.ts): each value
// saved through the screen's own route, then the place made to act (a held chat's summary, turn, compaction or
// scheduled playbook block, an outline of a chat no one holds), compared exactly with the promise. This file proves
// part 0 of the screen (screen-proof.test.helper.ts PARTS): the unsplit type new chats start on (new-chats,
// open-chats) and the open-chats place of the summarizer, fallback and both sizes; the overseer and
// project-overseer places are in memory-overseer.test.ts and memory-project-overseer.test.ts.
// Time (R6): part 0 of the split (desk 6 S3): the unsplit type new chats start on and the open-chats place of four
// settings, 5 tests, 3.0 s fresh alone at host load ~12 (10.7 s at load 82; the single file before the split was
// 5.4 s at load 14 and 5.6 s at load 19). The fixed cost is the shared proof app start (~1.8-2.2 s: importing ../testing/in-process-chats
// and proofEnv) plus each place's real chat turn; the parts scale with machine load.
import "../testing/scratch-agent-dir";

// A turn's model request is made and fails offline: none leaves this process.
globalThis.fetch = (() => Promise.reject(new Error("offline"))) as unknown as typeof fetch;

await (await import("./screen-proof.test.helper")).proveScreen("memory", 0);
