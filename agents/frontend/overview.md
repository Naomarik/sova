---
watches: ["src/drawing/**", "scripts/drawing-module.ts", "src/vis/parse.ts", "src/vis/registry.ts", "src/vis/core/**", "src/vis/kinds/*/parse.ts", "src/share/markdown.ts", "src/lib/message.ts", "src/lib/tool-diff-stats.ts", "src/lib/diff/parse.ts", "src/lib/format.ts", ".agents/skills/**"]
alsoUpdate: ["agents/frontend/overview.md"]
---
# Frontend

The SolidJS web app in `src/`: its conventions, the `src/` files the server imports at runtime (which
must stay DOM- and Solid-free), browser testing, and the project skills.

## What lives here, and its docs

- `src/`: SolidJS + TS (Vite, vite-plugin-solid; HMR = live reload). Owned by **frontend**, except
  `src/design/` (design tokens, base CSS), which with `public/` (fonts/icons) is owned by **designer**.
- `.agents/skills/`: project skills, which pi finds on its own in `.agents/skills/` from the working
  directory up to the git root (no registration). A project's `.claude/skills` loads by itself too
  (§chat/skill-sources).
  - `.agents/skills/fold-ai-dev-design/`: the design system skill (copied from foldaidev). READ IT
    ([SKILL.md](../../.agents/skills/fold-ai-dev-design/SKILL.md)). The pages in its `reference/*/` and `site/`
    are built: edit `.build/`, then `node .build/build.mjs` and `node .build/audit.mjs` from the skill's folder.
    `reference/index.md` (which components the app has, every class) and `reference/writing.md` are written by hand.
  - `.agents/skills/playwright/`: CDP browser automation via
    `.agents/skills/playwright/scripts/start-browser.sh` + `.agents/skills/playwright/scripts/pw.sh`;
    read its [SKILL.md](../../.agents/skills/playwright/SKILL.md) before any browser work (own browser
    per caller, `resize` must follow `navigate`, a bare `console` reloads the page).
- Related guides: the wire and the pi boundary [agents/server/harness/overview.md](../server/harness/overview.md);
  the vis kinds [agents/modes/vis/overview.md](../modes/vis/overview.md); the pi-config files `src/`
  imports [agents/extensions/overview.md](../extensions/overview.md).

## Rules and contracts

### Conventions

- SolidJS (NOT React): signals/stores, `<For>/<Show>`, `onCleanup` for WS teardown.
- The server normalizes JSONL entries into `TranscriptItem`; the frontend renders those, and renders
  live streaming from `SovaEvent`s (it asks for `wire=2`; `shared/wire-v1.ts` maps an older server's v1
  frames and rows). `src/` never branches on pi event or entry names, and wire additions use
  `SovaEvent`/`RowFacts` (`shared/harness-wire.ts`).
- **Solid's `on(deps, fn)` does not equality-gate the deps' VALUE: it re-fires whenever any signal read
  while evaluating the accessor changes.** `on(() => props.group.id, …)` reads `props.group`, a fresh
  object on every background refresh of the list, so the effect fired on every refresh while the id
  string never changed. Two real misses from that one shape on `fanout-groups`: every pane width
  (Wider/Narrower/Fit) was reset by `setWidths({})` one fetch after the click (styles written at 280px,
  observed resetting to 490px ~283ms later), and the effect that re-read the groups re-triggered itself
  on its own response, a standing fetch loop. When only the VALUE matters, make the dep a memo
  (`const gid = createMemo(() => props.group.id)`) so equality gating happens where you can see it. The
  green build catches none of this: the bug is between two re-runs, not inside either.

### First load and on-demand screens

The first load is the shell, the session list, the chat (`SessionView`/`ChatView` and what paints and sends it), the composer, the `ui` primitives, and the landing page with its cards and their stylesheets. Every other screen App can draw goes through `screen(() => import(…))` in App's on-demand block, never its static imports: the block asks for the screen's own chunk, shows `.app-loading` until it lands, and draws the screen as any other child of the column — never inside a `<Suspense>` or an error boundary, which would hold the whole column on the skeleton while one of the screen's own reads is pending, and replace it when that read fails. A nested `lazy()` inside a screen (a drawing kind, a live card) needs its own `<Suspense fallback={null}>` where it is drawn: nothing until it arrives, never the column's skeleton. Dialogs outside the column stay plain `lazy()`. A landing card stays eager: when a card and its full screen share a module, split them. A screen's own heading takes focus on mount at folded width (`src/lib/screen-focus.ts`), never App's route effect, which runs before a lazy screen exists. `scripts/bundle-size.ts` measures the whole first-load set from `dist/assets/sova-chunks.json` (entry, its static imports, and the CSS, gzipped) and `pnpm run build` fails over `FIRST_LOAD_LIMIT`; the same manifest seeds `public/sw.js`'s install cache with every lazy chunk, and the build stamps that worker with a digest of it (`scripts/sw-stamp.ts`), so a release that renames a chunk is a new worker: the browser installs it, install runs again, and the new screens are seeded. A screen whose code can't be fetched says so in the main column (`ScreenLoadFailure`) instead of leaving the skeleton up; Try Again reloads the page, because a browser keeps a failed import for the page's life (`src/lib/module-load.ts`).

### `src/` files the server imports (keep them DOM- and Solid-free)

One runtime import direction runs from the server into `src/`, so these files must load without a DOM
or Solid, and an edit to them reaches the running server only at its restart. The complete list, with
everything they import in turn, is `SERVER_SRC_IMPORTS` in `server/restart-paths.ts` (`restart-paths.test.ts`
walks the server's imports and fails when it is stale); the entry points are:

- `server/mesh/resync.ts` imports `src/lib/mesh-resync.ts`: a Create card's resync shows the confirm sheet's own
  sentences (`cardSheet`, `sheetText`).
- `server/vis-check.ts` (the vis retry and the `vis_check` tool) imports `src/vis/parse.ts`,
  `src/vis/kinds/frame/parse.ts` and `src/vis/kinds/wireframe/layout.ts` (with `kinds/tree/measure.ts`, whose canvas
  is guarded): the parse side of `src/vis/` (`parse.ts`, `registry.ts`, `src/vis/core/`,
  `kinds/*/parse` and height/layout) stays DOM- and Solid-free at load.
- `src/vis/kinds/frame/height.ts` brings `src/lib/outside-sova.ts` (whether this is an extension's page, which keeps nothing
  in Sova's storage).
- `server/vis-fences.ts` (which drawings a reply holds: the vis retry, and the light rows the Gallery tab lists)
  imports `src/vis/parse.ts` and `registry.ts`; its fence parse and what it counts match `src/lib/markdown.ts` and
  the jump to a drawing (`src/lib/jump.ts`), so a rule changed on one side changes on the other.
- `server/baton-view.ts` (the share pages' markup backstop) imports `src/share/markdown.ts`
  (`shareFences`: the share page's own markdown-it parse, so it finds fences exactly as the page draws
  them) with `src/vis/parse.ts` and `registry.ts`.
- `server/claude-login-state.ts` (a chat's pick of a Claude login) imports `src/lib/claude-login.ts`
  (`pullBlock`, with `src/lib/context.ts`) and `src/lib/claude-pool.ts` (`handOverReason`), so a pick the
  server refuses says it in the login panel's own words.
- `server/keyboard-fill.ts` (freezing Sova's default keys into keyboard sets) imports `src/lib/key-bindings.ts`
  (`chordsClash`, `chordForSystem`), so the server judges a clash exactly as Settings → Keyboard does.
- `server/sova-settings.ts` imports `src/lib/model-names.ts` (`listNames`), so a settings card tells two Fireworks
  models of one name apart as the page's lists do.
- `server/transcript.ts` imports `src/lib/message.ts` (`argsSummary`, `contentText`, `spawnFacts`, `workerFacts`) and
  `src/lib/tool-diff-stats.ts` (with `src/lib/diff/parse.ts`), so a slim tool row's folded line and
  "+n −m" are the card's own (§chat.transcript/slim-rows).
- `server/session-feed.ts`, `server/app.ts` and `server/sessions-index.ts` import
  `src/lib/summary-diff.ts` (`rowKey`, `rowsDigest`, `byActivity`, the list version header), so the
  feed's `rows` frames, their digest and the list order are the very ones a tab merges and checks
  (`src/lib/list-rows.ts`). Change a compared field or the sort there and both sides move together.

The other way, `src/` imports a few pi-config files at runtime (`src/lib/format.ts` re-exports
`pi-config/extensions/stamp/format.ts` and imports `pi-config/extensions/claude-code/catalog.ts`;
`src/components/Thread.tsx` imports `pi-config/extensions/show-changes/details.ts`; `src/lib/offered-text.ts` imports
`pi-config/extensions/worktrees/land-word.ts`). Vite bundles them
for the browser, so each imports nothing at all; the rules are in
[agents/extensions/overview.md](../extensions/overview.md).

### The drawing module (`src/drawing/`)

An extension's page draws Sova's text and drawings with `/design/drawing.js` (§app.extensions/drawings). It mounts the
chat's own `<Markdown>`, so a change to a drawing or to the renderer reaches it with the next build, with nothing to
port. `scripts/drawing-module.ts` bundles it apart from the app (one script, one stylesheet, in `dist/design/`) inside
the same `vite build`; `vite dev` answers the same addresses from the sources. What differs off a chat goes through
`OutsideSova` (`src/lib/markdown.ts`), never a second renderer. A page that uses it isn't updated with Sova: keep
`drawMarkdown`'s meaning, or raise `DRAWING`. `server/drawing-module-browser.integration.test.ts` draws every registry
kind from its guide's example and compares the page with a chat.

### Forms and shared layout

- Any form, settings page or group of fields follows the skill's
  [form.md](../../.agents/skills/fold-ai-dev-design/reference/components/form.md): its rows, widths, gaps and
  which class gives each. The rules are `src/design/base.css`'s FORM section (`.form-*`, `.open-row*`, `.confirm`,
  `.choice`), mirrored in the skill's `fold-ai-dev.css`; `src/components/form/` draws them. A row stacks only inside
  a `.form`, which asks its own width.
- `SettingsDialog.css` holds only the dialog's frame and what the kit's own hooks (`.row-*`) add. A screen's
  stylesheet holds what is that screen's alone. A gap or width that is wrong on one form is fixed in the shared rule.
- A class with no CSS rule renders unstyled and no build says so. `src/lib/design-port.test.ts` holds the skill's
  classes to base.css, `src/lib/settings-tab-classes.test.ts` the Settings screens' classes to their stylesheets.
- A UI change isn't done until its changed states have been looked at, at 1440 and 390 wide with real values, against
  the skill's "Look at it before you call it done".

### Browser testing

- Playwright in a fresh worktree: symlink the live tree's
  `.agents/skills/playwright/scripts/node_modules` and remove it afterwards. If port 4810 is taken by
  another worktree, never kill it: run `PORT=481x PI_CODING_AGENT_DIR=<wt>/.agent pnpm exec tsx server/index.ts`.
  After a rebuild, unregister the app's service worker and clear its caches, or the page keeps the
  previous build.
- Web Push testing: use `CHROMIUM_BIN=/usr/bin/google-chrome-stable` (bundled Chromium cannot
  subscribe), and grant, enable, trigger and check inside ONE `pw.sh run`: a CDP permission grant
  resets on detach and Chrome drops the subscription.

## When you change X, also update Y

| You change | Also |
| --- | --- |
| a server-imported `src/` file (list above) | keep it DOM- and Solid-free; say the live server needs a restart (AGENTS.md); a new one goes in `SERVER_SRC_IMPORTS` (`server/restart-paths.ts`) |
| a new server import of a `src/` file | add it to the list above |
| a `src/` import of pi-config | the extensions guide's list; the file must import nothing |
| UI | follow the fold-ai-dev-design skill and look at the result (Forms and shared layout, above); `src/design/` and `public/` are the designer's |
| a class or rule in `src/design/base.css` the skill documents | the same rule in the skill's `fold-ai-dev.css`, its page in `.build/`, and its row and Ported cell in `reference/index.md` |
| a drawing kind that needs the chat or the server | its word and reason in `src/drawing/left-out.ts`: it can't draw on an extension's page |
| what a user sees | a spec claim through a draft (AGENTS.md, Product documentation) |

While working: `pnpm test` (`src/lib/*.test.ts`, `src/vis/**/*.test.ts`; `*.browser.test.ts` run in the
browser-conditions pass), `pnpm run typecheck`, `pnpm run build`, and drive the change in a browser
against `pnpm run dev:hermetic`.
