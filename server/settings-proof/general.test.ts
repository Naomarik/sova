// Run: pnpm test -- server/settings-proof/general.test.ts
// Settings → General, proven (al_1 a3; the rule is settings-proof/engine.test.helper.ts, the places
// settings-proof/bindings/general.test.helper.ts): its browser settings at the page's own uses of them, and at what a
// page loading next starts with; its server settings at real chats held in this process, each turn's model request
// recorded as it goes out (and failing offline: the unit tier opens no socket).
// Time (R6): 8.1 s fresh at load 21, 6.4 s at load 30-35, 14-35 s at load 60-66 (load-dependent). The cause is the
// engine's per-place starts over the screen's places (fifteen tests, each starting a session or chat in this process),
// the same cause as Alignment's 8.3 s proof and Hand-off defaults' 8.1 s; ceiling 5 s.
import "../testing/scratch-agent-dir";

globalThis.fetch = (() => Promise.reject(new Error("offline"))) as unknown as typeof fetch;

await (await import("./screen-proof.test.helper")).proveScreen("general");
