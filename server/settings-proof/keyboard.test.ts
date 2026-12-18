// Run: pnpm test -- server/settings-proof/keyboard.test.ts
// Settings → Keyboard, proven at the page (al_1 a3; the rule is settings-proof/engine.test.helper.ts, the places
// settings-proof/bindings/keyboard.test.helper.ts): the sets saved and a set picked through the page's own functions,
// their requests reaching the app in-process, then the key table the page has in force and the one it remembers.
import "../testing/scratch-agent-dir";

await (await import("./screen-proof.test.helper")).proveScreen("keyboard");
