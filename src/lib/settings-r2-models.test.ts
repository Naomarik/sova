// Run: pnpm test -- src/lib/settings-r2-models.test.ts
// Rule R2's per-setting suite for Settings → Models: generated from its declarations (shared/settings/models.ts) and
// run through the screen's own two forms (src/lib/settings-forms/models.ts) over the in-process app. All five
// settings are hand-written kinds at G3 (four lists drawn as per-item switches — Kit item 93 — and the request-limits
// composite), so r2Suite here proves the coverage (every declaration drawn and in a form, each with its named
// exemption); the forms' own saves, rebases and refusals are proven in src/lib/settings-kit-models.test.ts.
// Time (R6): 21 pass fresh (Kit 93's switch-list cases included): 2.4-4.2 s alone at load 40-49, 8.0 s when sharing
// a run at load 77 (heavy-load). About half is importing server/app.ts for the in-process app (testApp), as
// Alignment's; the rest the 21 generated cases over the real routes (four switch lists: missing, inherited, limits,
// valid save + owner read-back, refusal, seeded neighbours, and one sample item off then on; the composite
// request-limits). The cause is the app import the suite shares with every R2 file.
import { r2Suite } from "./settings-kit/r2.test.helper";
import { FORMS } from "./settings-forms/index";

await r2Suite("models", FORMS.models);
