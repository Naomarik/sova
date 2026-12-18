// Run: pnpm test -- server/settings-proof/profiles-chats.test.ts
// Settings → Profiles, proven in every place that must follow it (al_1 a3; the rule is
// settings-proof/engine.test.helper.ts, the places settings-proof/bindings/profiles.test.helper.ts): the default
// chosen through Make Default's own route, then the place made to act, compared exactly with the promise. This file
// proves part 2 of the default's places (screen-proof.test.helper.ts PARTS): the merge queue's chats, a gathering session, and an open chat's pick of no profile.
import "../testing/scratch-agent-dir";

// A started session may be sent its first message: no model request leaves this process (it fails after its send).
globalThis.fetch = (() => Promise.reject(new Error("offline"))) as unknown as typeof fetch;

await (await import("./screen-proof.test.helper")).proveScreen("profiles", 2);
