// Run: pnpm test -- server/settings-proof/keyboard.test.ts
// Settings → Keyboard, proven at the page (al_1 a3; the rule is settings-proof/engine.test.helper.ts, the places
// settings-proof/bindings/keyboard.test.helper.ts): the sets saved and a set picked through the screen's own form
// (src/lib/settings-forms/keyboard.ts makeKeyboardForm), its requests reaching the app in-process, then the key table
// the page has in force and the one it remembers; the five declared buttons pressed as the factory presses them.
// Time (R6): 3.0-4.2 s fresh at load 60-70 (about 1.5-2 s quiet): the proof engine's per-place in-process app starts
// (Alignment's 8.3 s, Hand-off defaults' 8.1 s); no trim taken.
import "../testing/scratch-agent-dir";

await (await import("./screen-proof.test.helper")).proveScreen("keyboard");
