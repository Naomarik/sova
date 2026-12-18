// Run: pnpm test -- server/settings-proof/profiles.test.ts
// Settings → Profiles, proven in every place that must follow it (al_1 a3; the rule is
// settings-proof/engine.test.helper.ts, the places settings-proof/bindings/profiles.test.helper.ts): the default
// chosen through Make Default's own route, then new chats started and read, compared exactly with the promise.
import "../testing/scratch-agent-dir";

await (await import("./screen-proof.test.helper")).proveScreen("profiles");
