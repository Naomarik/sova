// Run: pnpm test -- server/settings-proof/themes.test.ts
// Settings → Themes, proven at the page (al_1 a3; the rule is settings-proof/engine.test.helper.ts, the places
// settings-proof/bindings/themes.test.helper.ts): each choice saved through the page's own functions on this
// browser's storage, then what the window wears now and what the next page wears before its first frame, read off a
// stand-in document's root; its two buttons (Refresh, Use Theme Fonts) by their effect on it.
// Time (R6): 2.2 s fresh on a quiet machine, 3.7 s under heavy load (measured with --fresh); most of it is importing
// server/app.ts for the in-process app and the proof engine's per-place session starts, the same cause as
// Alignment's proof.
import "../testing/scratch-agent-dir";

await (await import("./screen-proof.test.helper")).proveScreen("themes");
