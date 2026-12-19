// Run: pnpm test -- server/settings-proof/general-context-projects.test.ts
// Settings → General's New context files and skills at a project's coding session (al_1 a3; the binding is
// settings-proof/bindings/general.test.helper.ts): New Coding Session's first turn loads the project's undecided
// context file or asks first, and one started before the save keeps what its first message fixed. Part 4 of the
// screen's parts.
// Time (R6): measured 2.9 s fresh and alone at load 30 (3.0 s at load 39); re-timed 9.00 s wall (8.5 s runner) fresh
// and alone at load 78 on a busy machine (desk 4: 8.4-8.6 s at load 70-84). The fixed proof app start (~2.0 s quiet)
// plus the places starting the project's coding session (its loadout build) and driving its turn's model request,
// ~0.9 s. Over the 5 s ceiling at high machine load; over the 2 s unit target; scales with load.
import "../testing/scratch-agent-dir";

// A new chat's or a coding session's first turn sends a model request: none leaves this process (it fails offline).
globalThis.fetch = (() => Promise.reject(new Error("offline"))) as unknown as typeof fetch;

await (await import("./screen-proof.test.helper")).proveScreen("general", 4);
