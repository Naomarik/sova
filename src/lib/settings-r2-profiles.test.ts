// Run: pnpm test -- src/lib/settings-r2-profiles.test.ts
// Rule R2's per-setting tests for Settings → Profiles: generated from its three declarations (shared/settings/profiles.ts)
// through Profiles' own staged form over the in-process app. The two composites are R2's own composite-editor exemption
// (their parts' saves are proven in settings-kit-profiles and profiles-live); profiles.default's text-without-rule edges
// (its owner's typical sample and the empty box) are generated and read back through the owner (Kit 117).
// Kit 155 landed (seeds composite neighbours): profiles.default's valid "mine" edge passes. Known red (Kit 159): the
// empty-box edge fails ("after saving typed \"\", the owner reads \"mine\", not null") until the declaration gains
// empty: false (profiles.default has no empty value in today's screen) and R2 leaves the "" edge out.
// Kit 156 gap (Kit 162): r2Suite skips r2Exception composites, so its "edits" check does not run for
// profiles.yours/helpers; profiles-edits.test.ts drives the 7 declared edit part bindings directly meanwhile.
// Time (R6): ~3 s fresh: importing server/app.ts for the in-process R2 world (testApp) + Kit 155 seeding composite
// samples dominates; the generated assertions are milliseconds.
import { r2Suite } from "./settings-kit/r2.test.helper";
import { FORMS } from "./settings-forms/index";
import { profilesEditParts } from "./profiles-edits";

await r2Suite("profiles", FORMS.profiles, { editParts: (decl, form) => profilesEditParts(decl as never, form) });
