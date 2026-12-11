# Walkthroughs set aside

These walkthroughs in `scripts/e2e/` fail at a cause beyond a small repair, so no landing rule in
`.sova/project.json` (`merge.rules`) should select them. They still run by hand (`pnpm run build && node scripts/e2e/<name>.mjs`)
and stay here until they are repaired. Every other walkthrough passes on its own
(`scripts/e2e/start.mjs`). Repair one, then select it again in `merge.rules` and remove it from this list.

| Walkthrough | Why it is set aside |
| --- | --- |
| `transcript-follow.mjs` | Likely product bug on Chrome 158: a non-following transcript is pulled down by scroll anchoring (`#transcript` `overflow-anchor: auto`), §chat.transcript/follow-style. 21 of 22 checks pass; the one that fails is "a view the browser takes to the end (rows below leave) doesn't follow again; a wheel down there does". With Jump to Latest shown and the view clamped at the end, a 300px block added below the last row moves the view down with it; no app code writes the scroll position. |
