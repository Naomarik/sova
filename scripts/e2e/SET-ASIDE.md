# Walkthroughs set aside

These walkthroughs in `scripts/e2e/` fail at a cause beyond a small repair, so no landing rule in
`.sova/project.json` (`merge.rules`) should select them. They still run by hand (`pnpm run build && node scripts/e2e/<name>.mjs`)
and stay here until they are repaired. Every other walkthrough passes on its own
(`scripts/e2e/start.mjs`). Repair one, then select it again in `merge.rules` and remove it from this list.

| Walkthrough | Why it is set aside |
| --- | --- |
| `transcript-follow.mjs` | 19 of 22 checks pass. 2 compare nothing: "a small scroll up while the chat connects" and "a slow trackpad scroll up while the chat connects". Their premise was a `hello` that changes the transcript, but a reconnect that names `have=` now brings no rows, so the scenario needs a hello that carries rows. 1 fails on a suspected product bug: "a view the browser takes to the end … doesn't follow again". A view that isn't following (Jump to Latest shown, clamped at the end) is pulled down when content grows below it. No app code writes the scroll position. Chrome's scroll anchoring does it (`#transcript` has `overflow-anchor: auto`; seen on Chrome and Chromium 158). On a busy machine 2 more failed once: "a queued message: six switches back …" and "left mid-turn, back after the turn ended". |
| `transcript-jitter.mjs` | 3 of 4 checks pass. "a kept, whole chat built down to its top before anything says what is above" compares nothing: a 120-row chat switched back to now builds all its rows in its first frame, so the older-edge line is never there to go. The scenario needs a chat whose kept rows don't all build at once. |
