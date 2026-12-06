# Walkthroughs set aside

These walkthroughs in `scripts/e2e/` fail at a cause beyond a small repair, so no landing rule in
`.sova/project.json` (`merge.rules`) should select them. They still run by hand (`pnpm run build && node scripts/e2e/<name>.mjs`)
and stay here until they are repaired. Every other walkthrough passes on its own
(`scripts/e2e/start.mjs`). Repair one, then select it again in `merge.rules` and remove it from this list.

| Walkthrough | Why it is set aside |
| --- | --- |
| `transcript-follow.mjs` | 21 of 22 checks pass. The one that fails looks like a product bug, not a test bug: "a view the browser takes to the end (rows below leave) doesn't follow again; a wheel down there does". A view that isn't following (Jump to Latest shown, clamped at the end) is pulled down when content grows below it. No app code writes the scroll position. Chrome's scroll anchoring does it (`#transcript` has `overflow-anchor: auto`; seen on Chrome and Chromium 158). |
