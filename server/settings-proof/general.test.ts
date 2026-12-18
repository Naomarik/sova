// Run: pnpm test -- server/settings-proof/general.test.ts
// Settings → General, proven (al_1 a3; the rule is settings-proof/engine.test.helper.ts, the places
// settings-proof/bindings/general.test.helper.ts): its browser settings at the page's own uses of them, and at what a
// page loading next starts with; its server settings at real chats held in this process, each turn's model request
// recorded as it goes out (and failing offline: the unit tier opens no socket).
import "../testing/scratch-agent-dir";

globalThis.fetch = (() => Promise.reject(new Error("offline"))) as unknown as typeof fetch;

await (await import("./screen-proof.test.helper")).proveScreen("general");
