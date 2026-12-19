// Run: pnpm test -- server/settings-proof/models.test.ts
// Settings → Models, proven in every place that must follow it (al_1 a3; the rule is settings-proof/engine.test.helper.ts,
// the places settings-proof/bindings/models.test.helper.ts): each list saved as Save Changes saves the whole policy, then
// the place made to act, compared exactly with the promise. The two Check Now buttons are proven in
// settings-proof/models-check.test.ts.
// Time (R6): 4.2-4.5 s fresh alone at load 49-70 (under the 5 s ceiling); cause: importing the in-process server app
// (harness.test.helper proofEnv, ~2 s, as every screen proof) plus the four lists' places over the held chat's turns
// and the decision/summary/title checks (~2 s). Under 5 s alone; sharing a run with four other files at load 77 it
// took 8.3 s (machine load, not the file's work).
import "../testing/scratch-agent-dir";

// A held chat's next message is sent: no model request leaves this process (it fails after its send).
globalThis.fetch = (() => Promise.reject(new Error("offline"))) as unknown as typeof fetch;

await (await import("./screen-proof.test.helper")).proveScreen("models");
