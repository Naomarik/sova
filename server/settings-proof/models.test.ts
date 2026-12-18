// Run: pnpm test -- server/settings-proof/models.test.ts
// Settings → Models, proven in every place that must follow it (al_1 a3; the rule is settings-proof/engine.test.helper.ts,
// the places settings-proof/bindings/models.test.helper.ts): each list saved as Save Changes saves the whole policy, then
// the place made to act, compared exactly with the promise. The two Check Now buttons are proven in
// settings-proof/models-check.test.ts.
import "../testing/scratch-agent-dir";

// A held chat's next message is sent: no model request leaves this process (it fails after its send).
globalThis.fetch = (() => Promise.reject(new Error("offline"))) as unknown as typeof fetch;

await (await import("./screen-proof.test.helper")).proveScreen("models");
