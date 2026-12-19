// Run: pnpm test -- src/lib/settings-r2-profiles.test.ts
// Rule R2's per-setting tests for Settings → Profiles: generated from its three declarations (shared/settings/profiles.ts)
// through Profiles' own staged form over the in-process app. The two composites are R2's own composite-editor exemption
// (their parts' saves are proven in settings-kit-profiles and profiles-live); profiles.default's text-without-rule edges
// (its owner's typical sample and the empty box) are generated and read back through the owner (Kit 117).
// Known red (Kit 155): "profiles.default: a valid value saves and the owner reads it back" fails because R2's world
// seeds no composite neighbours (profiles.yours/profiles.helpers), so the typical id "mine" names no profile when the
// write sends PUT /api/profiles/default; Kit 155 seeds composite samples before a dependent valid edge.
import { r2Suite } from "./settings-kit/r2.test.helper";
import { FORMS } from "./settings-forms/index";

await r2Suite("profiles", FORMS.profiles);
