// Run: pnpm test -- server/settings-proof/extensions.test.ts
// Settings → Extensions, proven in every place that must follow it (al_1 a3; the rule is
// settings-proof/engine.test.helper.ts, the places settings-proof/bindings/extensions.test.helper.ts): an extension
// with a page and no program added, turned on and off, approved, moved to another folder and removed through the
// screen's own routes, then its page at /ext/<id>/ asked for as a browser asks.
import "../testing/scratch-agent-dir";

await (await import("./screen-proof.test.helper")).proveScreen("extensions");
