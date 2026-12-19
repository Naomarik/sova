// Run: pnpm test -- server/settings-proof/general-chat-homes.test.ts
// Settings → General's Chat homes, proven at its places (al_1 a3; the binding is
// settings-proof/bindings/general.test.helper.ts): a new chat, a New Coding Session in a project, a fork and a worker,
// each made before and after the save, and where its conversation is written. Part 2 of the screen's parts.
// Time (R6): measured 2.8 s fresh and alone at load 30 (5.2 s at load 41); the fixed proof app start (~1.9 s) plus the
// places making a real chat or coding session each (the project's coding session builds its loadout in this process,
// ~0.9 s over the test). Under the 5 s ceiling; over the 2 s unit target; scales with load.
import "../testing/scratch-agent-dir";

// A new chat's or a coding session's first turn sends a model request: none leaves this process (it fails offline).
globalThis.fetch = (() => Promise.reject(new Error("offline"))) as unknown as typeof fetch;

await (await import("./screen-proof.test.helper")).proveScreen("general", 2);
