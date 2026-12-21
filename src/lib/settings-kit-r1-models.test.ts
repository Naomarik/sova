// Run: pnpm test -- src/lib/settings-kit-r1-models.test.ts
// Rule R1's parity render check for Settings → Models: the page drawn by the kit's PageView over its two forms, its
// views/editor/actions, its row drawers (Kit 138) and the named states in src/lib/models-r1.test.helper.tsx (test-side:
// the state snapshots, provider groups, check lines, limits banners and read/save failures; no fixture ships in the
// app chunk). Kit 93's part marks (`<id>#<item>`), 95's plain-data titles, 99's editor region and 88's local buttons
// hold here.
// Time (R6): 0.9-4.0 s fresh in this worktree at load 40-77; the cause of the longer fresh runs is the kit's shared
// Solid SSR compile of the PageView graph (no compile cache across processes; later runs reuse .cache/settings-kit-ssr
// by content hash), shared with every screen.
import { r1Render } from "./settings-kit/r1.test.helper";

await r1Render("models", {
  component: new URL("./models-r1.test.helper.tsx", import.meta.url),
  words: "MODELS_WORDS",
  views: "MODELS_VIEWS",
  editors: "MODELS_EDITORS",
  actions: "MODELS_ACTIONS",
  options: "MODELS_FORM_OPTIONS",
  rowDrawers: "MODELS_ROW_DRAWERS",
  states: "MODELS_STATES",
});
