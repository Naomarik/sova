// Run: pnpm test -- server/settings-proof/summaries.test.ts
// Settings → Summaries, proven in every place that must follow it (al_1 a3; the rule is
// settings-proof/engine.test.helper.ts, the places settings-proof/bindings/summaries.test.helper.ts):
// each value saved through the screen's own route, then the place made to act (the title sweep naming
// a quiet session), compared exactly with the promise.
// Time (R6): the shared Settings proof app — importing server/app.ts and starting testApp (the same proof app every
// settings-proof file starts) plus one title sweep acting — is the cost: 2.0–2.6 s fresh at lower load (the 7 checks
// themselves are milliseconds) and 4.5–5.8 s under load 43–48. The screen's places are all in this one file (PARTS is
// empty: every proven setting is exercised in one sweep), under the 5 s ceiling at low load.
import "../testing/scratch-agent-dir";

await (await import("./screen-proof.test.helper")).proveScreen("summaries");
