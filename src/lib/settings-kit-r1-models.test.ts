// Run: pnpm test -- src/lib/settings-kit-r1-models.test.ts
// Rule R1's parity render check for Settings → Models: the page drawn by the kit's PageView over its two forms, its
// views/editor/actions and the named states in src/lib/models-r1.test.helper.tsx (test-side: the state snapshots,
// provider groups, check lines, limits banners and read/save failures; no fixture ships in the app chunk).
// Known red until Kit item 93 lands: the four list settings are drawn as per-item switches marked
// `<id>#<item>` (models.providers-off#zai and so on), while R1's row checks still expect one row a setting
// (`models.providers-off`) named its template label and edits non-composite fields only as a whole.
// Time (R6): 1.0-1.2 s fresh in this worktree (measured at load 40-46); a fresh checkout adds the kit's shared Solid
// SSR compile of the PageView graph (2-5 s), shared with every screen; later runs reuse .cache/settings-kit-ssr by
// content hash.
import { r1Render } from "./settings-kit/r1.test.helper";

await r1Render("models", {
  component: new URL("./models-r1.test.helper.tsx", import.meta.url),
  words: "MODELS_WORDS",
  views: "MODELS_VIEWS",
  editors: "MODELS_EDITORS",
  actions: "MODELS_ACTIONS",
  options: "MODELS_FORM_OPTIONS",
  states: "MODELS_STATES",
});
