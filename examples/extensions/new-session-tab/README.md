# New Session Tab Demo: a sample extension

A small extension that adds a tab of its own to Sova's New Session (extension contract v1.23). Sova never installs
it by itself: it is here as a working example of the place and for Sova's own checks.

- `sova-extension.json`: declares the place (`"screens": ["new-session"]`), the page and the program.
- `server.mjs`: the program, Node built-ins only. It answers `GET /api/screens/new-session` with the tab to draw.
  What the tab says is read on each ask from `tab.json` in its data folder (`$SOVA_EXTENSION_DATA_DIR`), for
  example `{"label": "Demo Box", "host": "<a linked computer's id>", "route": "new-session", "icon": "wrench"}`;
  `{"off": true}` gives no tab. With no file it is a "Demo Tab" on whatever Host is chosen.
- `page/`: plain browser JavaScript, no build. Two routes:
  - `#/new-session`, the tab: a small form that words Sova's main button (`sova:primary`), runs pretend steps when
    it is pressed, asks for the session (`sova:start-session`), and on an ok `sova:start-session-result` shows it,
    then acks with `sova:start-session-ack` so Sova opens the session. It reports its height with a
    `ResizeObserver` (`sova:size`).
  - `#/`, its own page: opens New Session on its tab (`sova:open-new-session`), or starts a session in `/tmp`
    itself, acking the result the same way.

## Install

Settings → Extensions → Add Extension, choose this folder, review ("Adds a tab to New Session") and approve.
Then open New Session: the tab is after Project, This Computer and Remote.

The messages and their rules are in Sova's `docs/customization.md`, "A tab in New Session".
