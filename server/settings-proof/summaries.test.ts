// Run: pnpm test -- server/settings-proof/summaries.test.ts
// Settings → Summaries, proven in every place that must follow it (al_1 a3; the rule is
// settings-proof/engine.test.helper.ts, the places settings-proof/bindings/summaries.test.helper.ts):
// each value saved through the screen's own route, then the place made to act (the title sweep naming
// a quiet session), compared exactly with the promise.
// Time (R6): the shared Settings proof app — importing server/app.ts and starting testApp (the same proof app every
// settings-proof file starts) plus one title sweep acting — is the cost: about 4.5 s fresh at load 48 (1.5–2.5 s
// on a quiet machine); the proof's own checks are milliseconds. The screen's places are all in this one file (PARTS
// is empty: every proven setting is exercised in one sweep), under the 5 s ceiling.
import "../testing/scratch-agent-dir";

await (await import("./screen-proof.test.helper")).proveScreen("summaries");
