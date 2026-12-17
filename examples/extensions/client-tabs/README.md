# Client Tabs: a sample extension

A small extension that fills the top of Sova's session list (extension contract v1.25): a tab per client, so the
list shows one client's sessions at a time. Sova never installs it by itself: it is here as a working example of the
place. The clients are made up.

- `sova-extension.json`: declares the place (`"screens": ["list-top"]`), the page and the program.
- `server.mjs`: the program, Node built-ins only. It answers `GET /api/screens/list-top` with the tabs, a
  **Sort Sessions** button and the drawing, and writes the `client` label on a session with its key. Sova filters by
  that label and draws the numbers, the line that says how many sessions are hidden, and Show All.
- `page/`: its own page, plain browser JavaScript, where you put a session under a client.
- `page/views/clients.tsx`: the drawing, one row per client with a dot for each session used in the last 14 days. A
  press on a row picks the same tab. Sova builds it; there is nothing to build here. A browser that can't wall it off
  (Safari, Firefox) shows the tabs alone.

## Try it

Settings → Extensions → Add Extension, choose this folder, review ("Adds controls at the top of the session list")
and approve. Press **Sort Sessions**, put a few sessions under a client, then press a tab.

Your own clients go in `clients.json` in its data folder (`$SOVA_EXTENSION_DATA_DIR`, that is
`<state root>/extension-data/client-tabs`), read on each ask:

```json
[{ "id": "acorn", "name": "Acorn" }, { "id": "birch", "name": "Birch & Sons" }]
```

With more than two clients the tabs become a menu, since more would not fit beside each other in the list. A linked computer's sessions
are filtered too, by the label its own copy of this extension wrote there.

The rules are in Sova's `docs/customization.md`, "The top of the session list".
