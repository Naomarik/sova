// Run: pnpm test -- server/settings-proof/profiles-projects.test.ts
// Settings → Profiles, proven in every place that must follow it (al_1 a3; the rule is
// settings-proof/engine.test.helper.ts, the places settings-proof/bindings/profiles.test.helper.ts): the default
// chosen through Make Default's own route, then the place made to act, compared exactly with the promise. This file
// proves part 1 of the default's places (screen-proof.test.helper.ts PARTS): a project's sessions (each start path) and the Overseer's starts.
import "../testing/scratch-agent-dir";

// A started session may be sent its first message: no model request leaves this process (it fails after its send).
globalThis.fetch = (() => Promise.reject(new Error("offline"))) as unknown as typeof fetch;

await (await import("./screen-proof.test.helper")).proveScreen("profiles", 1);
