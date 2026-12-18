// Run: pnpm test -- server/settings-proof/voice.test.ts
// Settings → Voice, proven in every place that must follow it (al_1 a3; the rule is settings-proof/engine.test.helper.ts,
// the places settings-proof/bindings/voice.test.helper.ts): the model switched to through Use This Model's route on the
// server's one voice service, its speech server and the self-test stood in, then a dictation's speech server and Delete
// Model's refusal looked at.
import "../testing/scratch-agent-dir";

await (await import("./screen-proof.test.helper")).proveScreen("voice");
