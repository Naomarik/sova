// Run: pnpm test -- server/settings-proof/themes.test.ts
// Settings → Themes, proven at the page (al_1 a3; the rule is settings-proof/engine.test.helper.ts, the places
// settings-proof/bindings/themes.test.helper.ts): each choice saved through the page's own functions on this
// browser's storage, then what the window wears now and what the next page wears before its first frame, read off a
// stand-in document's root.
import "../testing/scratch-agent-dir";

await (await import("./screen-proof.test.helper")).proveScreen("themes");
