// Run: pnpm test -- server/settings-proof/general-context-approval.test.ts
// Settings → General's New context files and skills, proven at its places (al_1 a3; the binding is
// settings-proof/bindings/general.test.helper.ts): a new chat's first turn loads an undecided context file or asks
// first, and a chat or project coding session started before the save keeps what its first message fixed. Part 3:
// the new chats' places (and the Overseer's, left pending). Its project sessions are part 4.
// Time (R6): measured 2.5 s fresh and alone at load 30 (3.5 s at load 41); re-timed 7.29 s wall (6.7 s runner) fresh
// and alone at load 81 on a busy machine (desk 4: 7.2-7.5 s at load 70-84). The fixed proof app start (~2.0 s quiet)
// plus the places making a chat and driving its turn's model request (a promise in the fetch stub, not a mirror poll),
// ~0.4 s. Over the 5 s ceiling at high machine load; over the 2 s unit target; scales with load.
import "../testing/scratch-agent-dir";

// A new chat's or a coding session's first turn sends a model request: none leaves this process (it fails offline).
globalThis.fetch = (() => Promise.reject(new Error("offline"))) as unknown as typeof fetch;

await (await import("./screen-proof.test.helper")).proveScreen("general", 3);
