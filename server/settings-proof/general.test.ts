// Run: pnpm test -- server/settings-proof/general.test.ts
// Settings → General, proven (al_1 a3; the rule is settings-proof/engine.test.helper.ts, the places
// settings-proof/bindings/general.test.helper.ts): its browser settings at the page's own uses of them, and at what a
// page loading next starts with.
import "../testing/scratch-agent-dir";

await (await import("./screen-proof.test.helper")).proveScreen("general");
