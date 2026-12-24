---
watches: ["pi-config/install.sh", "pi-config/install.test.mjs", "pi-config/settings.json", "pi-config/keybindings.json", "pi-config/models.json", "pi-config/vision-delegate.json", "pi-config/extensions/*.ts"]
alsoUpdate: ["pi-config/README.md"]
---
# pi-config extensions

`pi-config/` holds the user's pi config and extensions. It has no other home, and it is live: the user's TUI
and every runtime Sova embeds load it. This guide covers what Sova relies on in it. Each extension below
with a guide of its own lists its contracts.

## What lives here

- [`pi-config/README.md`](../../pi-config/README.md): the layout table (one row per extension), install,
  credentials and the per-extension test commands (its "Tests" section). Each extension directory has its own
  README, and `extensions/spec/docs/` has a CHANGELOG. Read them; this guide doesn't repeat them.
- `~/pi-config` is a compatibility symlink to this directory. `~/.pi/agent` symlinks `keybindings.json`,
  `models.json`, `vision-delegate.json` and every extension into it.
- Not here: **Sova extensions** (`extensions.json`: a web app with its own backend, shown at
  `#/ext/<id>`). They add nothing to pi. Their contract (ext-contract-v1.34: v1.34 what it says of a finished branch, `asks: ["ready"]`, server/ready-ask.ts, shared/ready-asks.ts; v1.33 quiet check chats started with its key, server/check-chats.ts, server/check-chat-loadout.ts, shared/quiet-chats.ts (the one test for a chat kept out of the way); v1.32 a say before an agent's edit, `asks: ["edit"]`, shared/extension-asks.ts, server/edit-ask.ts; v1.31 who is asking, `x-sova-asker`, server/extension-asker.ts, and an address for a mode's tools, server/extension-pass.ts; v1.30 the minor modes it brings, `modes`, server/modes/extension-modes.ts; v1.29 rows in the message box's + menu, `menu: "composer"` on a command, src/lib/plus-menu.ts; v1.28 Sova's text and drawings on its page, `/design/drawing.js` and `.css`, src/drawing/ (the chat's own `<Markdown>`), built by scripts/drawing-module.ts; v1.27 a tab of its own in the session pane, `screens: ["session-tab"]`, src/lib/session-ext-tab.ts, src/components/SessionExtTab.tsx, and `POST /api/extensions/read-again`, server/extension-read-again.ts, src/lib/read-again.ts; v1.26 the labels it shows on sessions, `screens: ["labels"]`, src/lib/label-show.ts (the answer's rules and the display check), its pairs third in src/lib/labels-ask.ts; v1.25 its controls at the top of the session list, `screens: ["list-top"]`, src/lib/list-top.ts (the answer's rules), list-top-filter.ts (which rows), list-top-page.ts (asking and remembering), the page's label pairs of both list places in src/lib/labels-ask.ts, and `slow` on a health check that only timed out; v1.24 logins reserved for groups of computers, server/login-reservations.ts; v1.23 a tab of its own in New Session, `screens: ["new-session"]`, src/lib/ns-ext-tab.ts, and `sova:start-session`/`sova:open-new-session` from the tab and the page, src/lib/start-session.ts; v1.21 `reads: ["chats"]`, `SOVA_CHATS_DIR`, the events' `chat` field, `chat.created`/`chat.removed`, `?only=hosted` and `GET /api/chats/:id/usage`, server/extension-chats.ts, server/chat-usage-routes.ts; v1.20: the folder and its `sova-extension.json`, the list Settings → Extensions writes, `server/extension-loader.ts`, the manifest, the proxy,
  the `offers` field, what an extension adds under replies and to the session ⋯ menu, each
  backend's own key in `server/extension-keys.ts`, the commands it offers the Overseer, its name badge, what a key is refused, card news and cards that update; since v1.22 chat labels, the list place's people and who typed each message) is `docs/customization.md` "Sova
  extensions" and `§app/extensions`; the places they add to are in
  [agents/server/commands/overview.md](../server/commands/overview.md).
  An author checks one with `scripts/extension-check.mjs` (its parts in `scripts/extension-check/`), which reads a folder
  by Sova's own rules: `server/extension-folder.ts` and all it imports stay loadable by plain Node (built-ins only, each
  import with its ending, erasable syntax). Only `mayStart` (`places.mjs`) lets the extension's program start, and the copies
  are made only from the list it looked through (`copied` in `copies.mjs`): copy nothing for it any other way.

| Extension | Guide | What Sova takes from it |
|---|---|---|
| `mode` | [modes](../modes/overview.md) | mode state, minor modes, Delegate routing, align, the spec text (Sova's engine reads them; no pi extension, not linked) |
| `spec` | [modes/spec](../modes/spec/overview.md) | the `.sova/spec` tools (not a pi extension); the project Spec view imports the `core/` readers (`layout.mjs`, `checks.mjs`), `fields.mjs`'s decision projection and `sova-spec.mjs`'s declaration spans (no CLI on import) |
| `claude-code` | [claude-code](claude-code/overview.md) | Claude logins and the pool, the model catalog, transcripts, `fixed-settings.ts` |
| `subagents` | [subagents](subagents/overview.md) | subagent profiles, team defaults, the worker-transcript protocol, the fork core, worker priority |
| `provider-limits` | [provider-limits](provider-limits/overview.md) | the request limits and the per-provider queue |
| `llm-inflight` | [llm-inflight](llm-inflight/overview.md) | the usage ledger, in-flight counts, call attribution |
| `sandbox` | [sandbox](sandbox/overview.md) | the `sandbox` entry and the session policy |
| `worktrees` | [worktrees](worktrees/overview.md) | the `worktrees` entry, the merge card, the merged-branch probe |
| `show-changes` | [show-changes](show-changes/overview.md) | the `show_changes` details (the browser imports it) |
| `remote` | [remote](remote/overview.md) | the target schema and the one argv builder |
| `model-levels` | [model-levels](model-levels/overview.md) | the thinking levels of models pi has no catalog for |
| `command-palette` | [command-palette](command-palette/overview.md) | `model-favorites.json` through `ModelFavorites` |
| `stamp` | [stamp](stamp/overview.md) | the clock and relative-time format (the browser imports it) |
| `link` | [link](link/overview.md) | the link tools, switched on by the server's `sova:link-live` hook |
| `usage-status` | [usage-status](usage-status/overview.md) | the subscription usage fetchers and cache |
| `sessions` | [sessions](sessions/overview.md) | the live registry `sessions/live/*.json` |

Extensions with no guide, and the contract Sova parses where there is one:
- `model-policy`: `model-policy.json` (what may be used at all, and what subagents may be given). The TUI,
  the palette, subagent spawning and Sova all read it; Sova's reader is its own `server/model-policy.ts`.
- `topic-outline`: its state, its summarizer defaults (in `config.ts`), and the Summary line's read
  point (`config.ts` `lineModelsInForce`): Sova's `server/topic-outline-settings.ts` is a thin adapter
  over the extension's config, nothing mirrored. Its summarizer spawns `claude` on a login
  (see [claude-code](claude-code/overview.md)).
- `state-file`: no pi extension (no `index.ts`) and never linked (install.sh's `not_linked`): the atomic
  writer of the extensions' state files (`writeStoreAtomic`, `writeJsonStore`; node built-ins only), which
  extensions import as a sibling (`../state-file/state-file.ts`, resolved from the extension's real path,
  as `../mode/` is). Sova reaches it only through the files it imports (`claude-code/accounts.ts`,
  `provider-limits/gate.ts`, `mode/delegate.ts`, `subagents/subagent-profiles.ts`); the server's own copy
  is `server/state-file.ts`. Both copies' tests run `parity.ts` over `parity-cases.json`, so a change to
  one is made to the other (the server guide's "State files").
- `process-facts`: no pi extension (no `index.ts`) and never linked (install.sh's `not_linked`), like
  `state-file`: `process-facts.ts` (node built-ins only), the one place Sova reads facts about running
  processes (start time, resident memory, session, program name, environment, cwd, port owner): `/proc`
  on Linux, `ps`/`lsof` elsewhere (the `ps` table's `look(pids?)` reads it without blocking: one `ps` run
  asynchronously, as a table answering from that moment; the server's detached driver reads through it), an in-process stand-in in macOS unit tests (`SOVA_PROCESS_FACTS`, set by
  the tier guard). The server imports it, and so does `claude-code/accounts.ts` (its lease check), as a
  sibling (`../process-facts/process-facts.ts`).
- `vision-delegate`, `btw`, `codefold`, `compact-handoff`, `explain`, `wake-nudge.ts`,
  `working-subagent-count.ts`: Sova imports none of them. `dev:hermetic` leaves out `wake-nudge` once
  `.agent` holds copied sessions (see the testing guide).

## Rules

- **Self-contained.** `pi-config/` imports nothing from Sova. Its `install.sh` and README must keep working on
  a plain copy of the directory. Never copy Sova docs into it, and word its docs so they read right on a copy.
  It is shared: no team owns it.
- **Live.** An edit here reaches the user's live TUI at its next `/reload`, and every runtime Sova embeds.
  Treat it like `shared/protocol.ts`: coordinate before changing any contract Sova parses. Each guide below
  lists them: files, entry and message shapes, tool `details`, and command handlers Sova calls directly
  (`/claude-login`), whose arguments are contracts too.
- **Sova loads its own copy.** A Sova chat, its workers and the warm-up load every extension in this directory
  from the chat's own copy of Sova's code, whatever `~/.pi/agent/extensions/` links to (another Sova copy, or
  nothing): `server/harness/pi/own-code.ts`, §app.chat-processes/code-generations. An extension switched off in the agent dir's
  settings (`pi config`) stays off, by name; the mode slot is always Sova's engine (and a pi terminal has no modes). Only the pi terminal follows the links. A worker on a
  worktree's own `.agent` and a hermetic server on a branch keep that branch's extensions.
- **What Sova imports.** Sova's `tsconfig.json` covers only the pi-config files the server or the web app
  imports (hence `allowImportingTsExtensions`); each guide names them. `pnpm run typecheck` (and Build)
  also checks every `pi-config/**/*.ts` and `scripts/**/*.ts` through `tsconfig.tools.json` (same options),
  and both must have zero errors, so a type error in any extension, its tests included, fails landing. Every such file stays
  pi-runtime-free: node builtins and the named siblings only, never `@earendil-works/*`. A file the browser
  bundles (`stamp/format.ts`, `claude-code/catalog.ts`, `show-changes/details.ts`,
  `worktrees/land-word.ts`) imports nothing at all.
  Import nothing else from pi-config at runtime. An edit to any of them can break Sova's typecheck, so run
  `pnpm run typecheck` too. To list today's imports:
  `git grep -n "pi-config/extensions/<name>/" -- server src shared scripts`.
- **Restart.** The live unit has no watcher: no edit reaches it before its restart. The dev watcher
  (`scripts/dev-server.mjs`) watches only `server/`, `shared/` and `pi-config/extensions/mode/`. An edit to
  any other pi-config file the server imports reaches a running server only at its next restart. Each chat
  runs the copy of the code it started with, so an extension edit (a `globalThis` singleton such as the
  claude-code bridge, the provider-limits gate or `LoginUsers` included) reaches a chat when it reloads onto
  the new code after that restart, never before. Say a change is not live yet, and restart under AGENTS.md's
  restart rules.
- **Plain-module imports.** In a Sova chat (Bun) pi imports each extension natively and translates it
  only when that fails, at a cost in memory and open time (quirk P26). So an extension imports by name only
  what Sova's `package.json` lists (`@earendil-works/pi-coding-agent`, `pi-ai`, `pi-tui`, `typebox`), and
  only from an entry that exports the name: pi-ai's legacy names (`getApiProvider`, `getModel`, …) are on
  `@earendil-works/pi-ai/compat`, not its root. A new dependency is added to Sova's `package.json` at pi's
  own version. `server/harness/pi/extension-deps.integration.test.ts` fails on any extension pi translates.
  pi's own loader gives an extension a different view of pi-ai than a native import does: from pi 1.5.0 the
  real entry's `StringEnum` is a plain object, and `Type.Optional()` of one writes `"~optional": true` into
  the tool's schema. An optional string enum goes through a TypeBox schema
  (`extensions/subagents/string-enum.ts`, or `Type.Unsafe(StringEnum(…))`); Sova's loadout and modes tests
  fail on a `"~…"` key in a tool declaration.
- **No new extension for Sova features.** A new Sova agent feature is never a new pi-config extension, and
  never a new call to an extension's command handler; the existing ones are grandfathered (see
  [the harness guide](../server/harness/overview.md)).
- **Tests run per extension**, from its own directory, with its line in `pi-config/README.md` "Tests" (the
  extension's README explains each file). Run it while working. A runner that spawns `claude` imports
  `pi-config/extensions/claude-code/tests/hermetic-env.mjs` first (see [testing](../testing/overview.md)).

### install.sh

- `pi-config/install.sh` must stay standalone, needing nothing outside `pi-config/`.
- It links `pi-config/` into `~/.pi/agent`, except `settings.json`, `extensions/mode`, `extensions/state-file` and
  `extensions/process-facts`
  (no pi extensions: the `not_linked` list; a link an older version made is removed, and `--check` fails on one). That file is a seed, deep-merged into the real
  `~/.pi/agent/settings.json`: seed keys win, and runtime keys (the chosen model) stay there, never in the repo.
- `--check` verifies the links and the seed keys and changes nothing. `--save` copies the live values of
  seed-declared keys back into the seed. `--links` refreshes only the extension links.
- Moving the worktree breaks the absolute symlinks in `~/.pi/agent`. Re-run `install.sh` after a move.
- A new extension isn't loaded until it is linked (`install.sh --links`).
- Its tests: `node --test install.test.mjs` from `pi-config/`; Sova's everyday integration set runs them too
  (`scripts/pi-config-install.integration.test.ts`), so a landing does.

## When you change something here, also update

- A new or removed extension, or a changed config file: the layout table and "Tests" in
  `pi-config/README.md`, and the table above.
- `install.sh` behavior: `pi-config/README.md` "Install", and `install.test.mjs`.
- An import Sova adds or drops: the extension's guide here, and its README where it names Sova's import.
- A contract Sova parses: the extension's README, its guide here, and the Sova reader in the same branch.
- Landing (the merge queue's checks, `.sova/project.json` `merge`) runs the typecheck, `pnpm test`, `pnpm test:int`, the build, and, for each
  extension the branch changed, that extension's line in `pi-config/README.md` "Tests" (the line starting
  `cd extensions/<name> && `, split on ` && ` and run without a shell), each suite on a fresh throwaway home
  that `scripts/merge-checks/ext-suites.mjs` puts in its environment before it starts (`lib.mjs` `suiteHome`;
  Bun reads HOME only at start). So that line is a contract: one per extension, plain commands only, and
  each command sets up its own throwaway home too: `node --test --import ../claude-code/tests/hermetic-env.mjs
  <files>`; Bun through the launcher that puts the home in its environment before it starts, `node
  ../claude-code/tests/with-home.mjs bun test --preload ../claude-code/tests/hermetic-env.mjs <files>` (a bare
  `bun` command fails the guard: Bun ignores an in-process HOME change); a `node <script>` whose first import
  is `hermetic-env.mjs`. Sandbox uses its own home module instead, `tests/redteam-home.mjs` (`--import` of it on
  its `node --test` step, first import of its red-team scripts): a home under `/var/tmp`, since bwrap replaces
  `/tmp` and its tests judge writes to `~`, seeded with sentinels and the `~/.local/state/mise` its mise case
  needs, keeping only the host sockets the suite proves unreachable; `tests/broken-profile.mjs` proves a broken
  profile fails it. subagents' `smoke.mjs` and `team-smoke.mjs` import `hermetic-env.mjs` unless run with
  `--live` (which needs the real login). No suite runs on the real home. Each home also drops the variables
  that name the chat a suite was started from (`lib.mjs` `suiteHome` through `scripts/test-env.mjs`
  `dropChatEnv`; `hermetic-env.mjs` and `redteam-home.mjs` through `claude-code/tests/chat-env.mjs`), since a
  suite run from a Sova chat or team member once took on that chat's identity. `chat-env.mjs` is a copy of
  `scripts/test-env.mjs` `CHAT_ENV` (pi-config imports nothing from Sova): change both;
  `scripts/merge-checks/ext-suites-home.integration.test.ts` fails when they differ.
  `scripts/merge-checks/suite-homes.test.ts` fails on a command that can start without one (named
  exception: `claude-code/provider/typecheck.mjs`, which runs tsc and no test: the checkout's pinned
  TypeScript, `$TSC` else the nearest `node_modules/typescript` above its real path, never `npx`; with none
  it exits 1 saying so). Every test file of an
  extension must be reached by its line or by what its runner loads (`scripts/every-test-runs.test.ts`). A branch that changes `pi-config/` outside `*.md` and tests needs the live
  server restarted after landing.
