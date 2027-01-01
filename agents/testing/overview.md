---
watches: ["scripts/run-tests.mjs", "scripts/test-env.mjs", "scripts/test-cache.mjs", "scripts/test-groups.mjs", "scripts/test-tier-guard.mjs", "scripts/test-changed.mjs", "scripts/test-sentinel.mjs", "scripts/test-temp-root.mjs", "scripts/hermetic-agent-dir.mjs", "pi-config/extensions/claude-code/tests/hermetic-env.mjs", "server/test-scratch.ts", "scripts/sova-scenario.mjs", "server/testing/hermetic-server.ts", "server/built-app.test.helper.ts"]
alsoUpdate: ["agents/testing/overview.md"]
---
# Testing

Sova's two test tiers, the one runner that holds the file list, the tier guard, the hermetic test
environment every runner starts in, and the hermetic dev server.

## What lives here, and its docs

- `scripts/run-tests.mjs`: the runner (`pnpm test`, `pnpm test:int`, `pnpm test:all`, the project's
  `test.run`); its header comment documents the runner in full. GLOBS there is the file list.
- `scripts/test-tier-guard.mjs`: the tier guard, the runner's second preload.
- `scripts/test-env.mjs`: the one list of settings a test sees (`testEnv`, `TEST_SWITCHES`).
- `scripts/test-cache.mjs`: the tree fingerprint and the store of remembered passes; `scripts/checked.mjs`
  does the same for the type check (`pnpm run typecheck`, Build's first step: `scripts/typecheck.mjs`, tsc
  over `tsconfig.json` and `tsconfig.tools.json`, which covers `pi-config/**/*.ts` and `scripts/**/*.ts`;
  both clean; the tools config extends the root one, with lib ES2023 since that code runs only on Node or Bun).
  A `.mjs` a `.ts` file imports has its types in the `.d.mts` beside it (`scripts/merge-checks/lib.d.mts`,
  `scripts/test-changed.d.mts`, …): change one with the other, never `@ts-expect-error`. There are no Bun
  types: a test under `scripts/` uses `node:test`, never `bun:test`, and reaches a Bun global through a
  typed local cast, as `server/` does.
- `scripts/test-changed.mjs`: the `--changed` selection.
- `scripts/test-groups.mjs`: the slow groups and their triggers (`--landing`, `--changed`, `--groups`,
  `--picked-groups`).
- `scripts/runner-copy.test.helper.ts`: the runner copied into a throwaway repository, for the tests
  that run it end to end (reuse, `--picked-groups`, Sova's own optional checks run bare).
- `pi-config/extensions/claude-code/tests/hermetic-env.mjs`: the throwaway-home preload.
- `scripts/test-sentinel.mjs`, `server/test-scratch.ts` (`scratchRoot`).
- `scripts/hermetic-agent-dir.mjs`: builds the hermetic `.agent` for `pnpm run dev:hermetic`.
- Spec: §app.server-runtime/test-tiers, §app.server-runtime/test-reuse, §app.server-runtime/test-env,
  §app.server-runtime/test-repo-fence.
- Related guides: Bun runtime [agents/server/overview.md](../server/overview.md); the fake `claude`
  CLI, Claude login fixtures and the multi-host pool run
  [agents/extensions/claude-code/overview.md](../extensions/claude-code/overview.md); pi-config's own
  per-extension tests [agents/extensions/overview.md](../extensions/overview.md); the spec tools'
  tests and replay [agents/modes/spec/overview.md](../modes/spec/overview.md); browser work
  [agents/frontend/overview.md](../frontend/overview.md).

## Rules and contracts

### Run tests only through the runner

- **Only through the project's runner**: `pnpm test <file>` (a unit file), `pnpm test:int <file>` (an
  `*.integration.test.ts`), or the `project_verbs` `test` verb with `select: [<file>]` when the sandbox
  blocks a direct run. Never a bare `bun test`, `node --test`, `tsx --test` or `npx tsx --test` on a
  Sova test file, not even for one file or a folder: without the runner's preload and throwaway home a
  test that points its agent dir anywhere late writes into the user's real `~/.pi` (a bare
  `bun test server/merge-queue/` once wrote a fixture chat into the user's real sessions and
  archived it). A file header's `// Run:` line naming another command is stale: use the runner.
- A test sets its agent dir before any product module loads: import `server/testing/scratch-agent-dir.ts`
  first (or set `PI_CODING_AGENT_DIR` before dynamic imports), and build fixture paths from that dir,
  never from an imported constant such as `SESSIONS_DIR`.
- For a pi-config extension's own standalone suite, use the command its guide names, nothing shorter.
  A test a promise names also runs through Sova's runner. Put an in-process file directly in GLOBS
  (`mode/align-settings.test.ts`, `spec/tests/named-tests.test.mjs` under `pi-config/extensions/`).
  A suite that starts programs keeps its original file outside GLOBS: give it a
  `scripts/suite-entry-<name>.integration.test.ts` containing only one static import of that suite,
  and pair the two paths in `scripts/test-report.mjs` (`SUITE_ENTRIES`). No aggregate test.
  This is how `mode/align.test.ts`, `spec/tests/check-fingerprint.test.mjs` and
  `spec/tests/decision-entries.test.mjs` run. `scripts/suite-entries.test.ts` checks the pairs.
- So are a user-started playbook's own tests, `playbooks/<id>/tests/*.test.mjs` (plain `node:test`,
  needing nothing from Sova, each file safe on its own through `tests/scratch.mjs`): run them as
  `node --test playbooks/<id>/tests/*.test.mjs`, never another path. The runner's GLOBS never match
  them; the merge queue's Playbook tests check (`scripts/merge-checks/playbook-tests.mjs`) runs those
  of each playbook a branch changes. System playbooks' tests, and every test of how Sova reads or
  shows a playbook, stay in Sova's suite.
- **Standalone `node:test` files outside the GLOBS run in the everyday set through thin wrappers**
  (`scripts/node-test-suite.test.helper.ts` `runNodeTests`: `node --test` on the files it names, on the
  wrapper's throwaway home; it fails on any failing, skipped or todo test): `pi-config/install.test.mjs`
  (`scripts/pi-config-install.integration.test.ts`), `scripts/hermetic-agent-dir.test.mjs`
  (`scripts/hermetic-agent-dir.integration.test.ts`), the WhatsApp sender's tests that need no
  `@whiskeysockets/baileys` (`scripts/whatsapp-sender.integration.test.ts`), and the site's screens
  tooling, `site/scripts/screens/{add-video,story-check}.test.mjs`
  (`scripts/site-screens.integration.test.ts`). A new standalone test file joins one, or gets a
  wrapper of its own like these. The commands in the files' headers still work by hand.
- **The run-by-hand list**, `scripts/run-by-hand-tests.json`: the test files (and, with `tests`, the
  single tests of a wrapped file) that no runner starts, each with its reason and its command: the
  mesh lab's milestone e2e (`scripts/mesh-lab/e2e/*.test.mjs`: Docker and a headscale network,
  `scripts/mesh-lab/e2e.sh all`), the WhatsApp tests that need Baileys installed, and the extensions'
  opt-in live tests that spend model calls (claude-code `live-provider.mjs`, explain `live.mjs`, subagents
  `fork-cache-live.mjs`).
- **Every test runs somewhere** (`scripts/every-test-runs.test.ts`): it lists every `*.test.*` file in the
  repo (tracked and untracked, not ignored) and each extension's `tests/*.mjs` entry script, and fails on
  one no runner reaches (the runner's GLOBS; a wrapper the runner runs that names its repo-root path; an
  extension's line in `pi-config/README.md` "Tests", with what its runner scripts load; the merge
  queue's playbook-tests and spec-replay checks) unless the run-by-hand list names it. It also fails on
  a stale list entry (it matches no file, or only files a runner reaches in full), a partial entry's test
  name missing from its file, and an entry
  with no `reason` or `run`. A partial entry never covers its file. Its sibling
  `scripts/merge-checks/suite-homes.test.ts` holds extension suites to a throwaway home
  ([agents/extensions/overview.md](../extensions/overview.md)), and
  `scripts/merge-checks/ext-suites-home.integration.test.ts` proves the landing check gives each suite one.
- **Known gap: a single-file extension triggers no suite.** At landing an extension's README "Tests" line
  runs when the branch changes a file under `pi-config/extensions/<name>/`
  (`scripts/merge-checks/lib.mjs` `changedExtensions`); a top-level single-file extension
  (`pi-config/extensions/wake-nudge.ts`, `working-subagent-count.ts`) is in no folder, so a change to it
  alone runs no extension suite, though `subagents/wake-nudge.test.ts` tests `wake-nudge.ts`. Left as is
  by choice; run `cd pi-config/extensions/subagents && node tests/run.mjs` yourself after editing one.

### Two tiers, by file name (§app.server-runtime/test-tiers)

- `pnpm test`, the **unit tier**: every test file the runner's GLOBS match except
  `*.integration.test.ts`. In-process only: git is fine (Sova's org store is a repository), but no
  other program, no socket (TCP or unix), no http(s) fetch, no import of `server/index.ts`. Run it
  constantly while working; it must stay fast and never depend on wall-clock speed.
- `pnpm test:int`, the **integration tier**: `*.integration.test.ts` (a sibling beside the unit file it
  splits from): real processes, ports, the whole server, time measured. Runs at a quarter of the cores
  (`TEST_INT_JOBS=<n>`), with its own durations (`.cache/test-durations-integration.json`). While
  working run `pnpm test:int --changed` before asking to land: everyday files whose relative-import
  closure holds a file changed since the merge base with `--base <rev>` (default master), committed
  or not, plus files in a changed file's folder, plus files whose own text names a changed data file
  (any file but `.ts`/`.tsx`/`.mts`/`.cts`/`.js`/`.jsx`/`.mjs`/`.cjs`: a fixture, a JSON table, a shell
  script, by its root-relative path or its basename with extension), plus every file of each slow group
  whose triggers the change touches. The data-file rule is `--changed` only; `--landing` keeps the
  whole everyday set. `pnpm test:all` runs both tiers. Named files run whatever their tier.
- **Slow groups** (`scripts/test-groups.mjs`, one list for landing and `--changed`): **Chat
  processes** (`trial`, `server/chat-runtime/trial-*.integration.test.ts`, and the Settings proof's two
  real-process checks, `server/settings-proof/project-session-modes.integration.test.ts` and
  `team-role-fallback.integration.test.ts`, also triggered by the Profiles declarations, the default profile,
  mode.json's store, a coding session's mode, a verb run's start, the profile editor, provider-limits and the
  team events' words) and **Tours** (`tours`,
  the `server/tours/*.integration.test.ts` files that drive Chrome), **Merge queue** (`merge-queue`) and
  **Forms in a browser** (`forms`, `server/settings-browser.integration.test.ts` and one
  forms-<area>-browser integration file per later area, helpers in `server/forms-browser.test.helper.ts`:
  Sova's forms in Chrome, triggered by form code only (the form kit, its limits, each migrated
  surface), run at landing when triggered; it picks its own
  short temp dir for Chrome's sockets, `server/settings-browser-temp.test.helper.ts`, and skips saying why only
  when none is writable), and **Many chats** (`homes-scale`, `server/chat-homes/scale.integration.test.ts`:
  the 5,000-home bench, `scripts/bench-chat-homes/`, with budgets on what is read, triggered by the homes code and
  the stores and indexes that read every home), and **Spec tab** (`spec-tab`: Session detail's Spec tab beside a whole
  piece of work, real chats, workers and a landing on a scripted model in Chrome, `session-spec-run-browser` and its
  `-run-more-`, `-run-optional-`, `-run-cleanup-` (work cleaned up and gone on with), `-run-others-` and `-run-shell-`
  siblings; the end check played whole, reviewers and card included, job by job in the `session-spec-review-*-browser`
  files; and the tab's every state in pictures, `session-spec-work-looks-browser` and `-looks-more-`, half each;
  triggered by the tab and by what its facts come from: the record of reviews (`server/spec-work/`), whether the done
  mark needs one, who may review, the review tool's words and the chat's prompt, the lists of open differences, the
  draft tool's core, subagents, the worktrees extension, the align and spec mode files, the state kinds, readiness, the
  queue's landing records and a chat's public share. A new file of it goes in the group's list and in the one
  `server/test-groups.test.ts` holds it to. The tab's other browser files, which share the
  `session-spec-` prefix, stay everyday). Each lists its triggers: the
  areas whose change can break it (chats, workers, teams, the Overseer, batons, Claude Code and their
  extensions, the harness; tour code), any package or toolchain change, the test setup this guide
  `watches`, and the module itself. Every other integration file is the everyday set. A new slow
  file, or a new area such a test drives from outside, goes in that list.
- **At landing** the merge queue runs `pnpm test`, then `pnpm test:int -- --landing --base <master>`:
  the everyday set, plus each group a landing runs when the branch triggers it (Chat processes, Merge
  queue, Forms in a browser, Automatic cleanup, Many chats, Settings start records, Spec tab); `--landing` never adds Tours, but the merge queue's tours rule
  (`.sova/project.json` `merge`) runs that group through the Slow test group check when tour code
  changes, and a release runs it. It names what it skipped. `--groups <name,…|all>` runs only those groups (bare: a usage error), `--picked-groups
  [<name,…|all> …]` is the queue's form (the Slow test group check: the thread's selection appended;
  none, as in a trial, runs the slow groups `--landing` would add for the change since the merge base
  with `$SOVA_MERGE_TARGET`, or skips, exit 0, "no slow group applies to this branch's changes"),
  `--plan` prints the selection as JSON
  and runs nothing, and plain `pnpm test:int` runs every group: a release does that (the only
  catch-up for what landings skip).
- The tier guard records what each file starts, binds, connects to, fetches and whether it imports
  `server/index.ts` (`.cache/test-audit.json`); in a unit file it refuses any of it but git and fails
  the file ("rename to .integration.test.ts"), listing those files after the run.
  `SOVA_TEST_GUARD=report` only lists them; `=off` turns it off. A test that needs one real thing:
  split those cases into the `.integration.test.ts` sibling, keep the logic in the unit file.
- Every test file under `server/`, `shared/` or `src/` must match a glob in `scripts/run-tests.mjs`,
  and only `*.integration.test.ts` may name itself an integration test (the harness boundary test
  enforces both; [agents/server/harness/overview.md](../server/harness/overview.md)).

### The runner, on Bun

- Name an imported suite or its entry (even both) to run it once. In `--plan`, each
  `scripts/suite-entry-<name>.integration.test.ts` stands for the suite its `SUITE_ENTRIES` pair
  names. The `SOVA_OUT` report lists both paths in `ranFiles`, but the tests, failures and reuse
  belong only to the original suite. `pnpm test` alone leaves those three suites' 13 linked tests
  unrun: no result in the Spec tab is then expected. They run in the integration tier (`test:int`,
  `--changed` by import closure, `--landing`, `--all`, or naming either path).
- Only Bun reports individual tests, by the titles it printed. Skipped and todo cases never reach
  `passedByFile`; an import-only entry adds no stricter failure rule than Bun's. A file with a
  skipped test isn't remembered. A reused file reports no new test names. The Node runner sends
  test output straight to the terminal, so it supplies no per-test results.
- The summary line reads `run-tests (bun): …`. `*.browser.test.ts` files need Solid's browser build
  and run in a second pass with `--conditions=browser`; `pnpm test -- <files>` runs only those, each
  routed to its pass. On Bun it runs files longest first by the times recorded last in the worktree's
  gitignored `.cache/test-durations.json`, and ends with the 10 slowest.
- Verify your work with `pnpm test` and `pnpm run dev:hermetic`, which are Bun, the runtime the user
  runs; never switch to Node unless the user asks. Node only on request: `pnpm run test:node`
  (`--runtime node`, `tsx --test`; plain `node --test <file>` fails with ERR_MODULE_NOT_FOUND on the
  extensionless imports) or `SOVA_RUNTIME=node pnpm test`; an explicit `--runtime` wins. No Bun found:
  the runner exits 2 naming `pnpm run test:node`, never a quiet Node pass. `pnpm run test:bun` is kept
  as an explicit Bun alias.
- Tests run on Bun only through the runner (`pnpm test`, `test:int`; see "Run tests only through the
  runner"): it sets HOME before bun starts
  (Bun's `os.homedir()` ignores an in-process change), puts the real node and `mise bin-paths` first
  on PATH (shims refuse in a throwaway HOME; tests spawn `node` and `python3`), and sets
  `SOVA_PRICES_FETCH=off` and `SOVA_GIT_MAINTENANCE=off` (no server a test starts registers a
  repository with git's scheduled maintenance or starts its timers; `server/git-maintenance*.test.ts`
  drive it with a throwaway global config and a stand-in scheduler). `bun test` itself runs with TZ=UTC and NODE_ENV=test, unlike `node --test`.
- **No real Claude.** On both runtimes the runner puts a stand-in `claude` (`scripts/fake-claude.mjs`)
  first on every test process's PATH: code under test resolves the Claude program from PATH, and the
  inherited one holds the installed CLI (a paid model). A test that needs another `claude` sets its
  own PATH. A unit file whose in-process chats load this tree's pi-config extensions links them with
  `linkPiConfigExtensions` (`server/testing/agent-dir.ts`), never a bare symlink: its
  `topic-outline.json` runs the outline's check at once after each turn and never calls a summarizer
  model on its own. A bare link left topic-outline's 3 s debounce, so a file still running 3 s after
  a turn spawned `claude` (a tier-guard failure only on slow runs). `server/outline-no-claude.test.ts`
  proves both.
- **No real Antigravity.** The same folder holds a stand-in `agy` (`scripts/fake-agy.mjs`, agy 1.5.21–1.5.25's
  ACP as measured on the real program; its header lists the prompt directives that drive it: a tool
  call, a built-in attempt, a crash mid-turn, a slow or limited turn). mise's tool paths, which every
  test's PATH carries, hold the user's real, signed-in `agy`: a test that found it would spend the
  user's Google plan. `FAKE_AGY_RECORD=<file>` logs each run's argv, environment names (never values)
  and every request, so a test reads what Google's program would have been sent.

### Passes already proven aren't run again (§app.server-runtime/test-reuse)

- On Bun, a test file that already passed on identical inputs isn't run again: the runner reports its
  earlier pass, in one line for all of them ("568 of 980 files already passed on identical code at
  14:02 and weren't run again (--fresh runs them)"), and says why the others ran ("not reused: …").
  The inputs are every file on disk (uncommitted and untracked included; gitignored files,
  `.sova/spec/claims/**` and `.sova/spec/manifest.json` left out), the test env, runner flags, tool
  versions and installed packages; commits play no part. The store is
  `<git common dir>/sova-test-results/v1`, shared by every worktree and the merge copy; deleting it
  costs only speed. The runner's header comment has the full rule.
- `pnpm test -- --fresh` (or `SOVA_FRESH=1`) runs everything and still remembers the passes. Only a
  full pass is kept (no failing or skipped test, the guard refused nothing, not killed at its limit,
  no edit of the tree while it ran); a narrowed run (`-t`, another `--timeout`, `SOVA_TEST_GUARD`
  other than enforce) reuses and keeps nothing; nor does `--runtime node`, a run started from
  inside a test, or one in a copy inside another repository's checkout (a worktree's `.cache`: Git's
  fingerprint of the parent doesn't hold the copy's files).
- **A test that runs git on this checkout's own repository** (its commits, index, branches, master:
  `git show HEAD:…`, `ls-files`, `merge-base HEAD master`, `status`) always runs: the tier guard
  notes it (`history` in `.cache/test-audit.json`) and its pass is never kept. Only `rev-parse` asking
  for HEAD or where the repository is, `init`, `clone` of another repository, `var`, `config` and
  `--version` don't count. A git command inside `sh -c "cd … && git …"` isn't seen: run git directly.
- The merge queue reuses the same passes at landing, re-checks about 1 in 20 of them
  (`SOVA_REUSE_SAMPLE`), and runs its reruns and every release check fresh (`SOVA_FRESH=1`).

### The hermetic test environment

- **One list of settings** (§app.server-runtime/test-env): a test process gets `scripts/test-env.mjs`'s
  list and nothing else of the shell the runner started in, so a chat, a worker (sandboxed or not)
  and the merge queue give tests the same settings, and a remembered pass is keyed by exactly those.
  PATH is built (stand-in `claude`, node's and mise's directories, then the system's), never
  inherited; no credential (`*TOKEN*`, `*KEY*`, …) ever reaches a test; `XDG_RUNTIME_DIR` reaches
  integration files only. A test that reads a new switch from its environment (`SLOW=1`,
  `*_UPDATE=1`) adds it to `TEST_SWITCHES`, or it never reaches the test; one that points tests at
  files outside the tree (a dist built elsewhere) goes in `RECORDS_NOTHING`.
- **The one test knob a test never sets itself**: `testEnv` gives every test process
  `SOVA_TEST_OWN_EXTENSIONS=linked`. A Sova chat on its server's agent dir adds every extension Sova ships
  that the agent dir doesn't link (server/harness/pi/own-code.ts `ownExtensions`); a test's throwaway agent
  dir links none, so under the knob nothing but Sova's mode engine is added and a test loads only what it
  links or lists. It never turns off the remap to Sova's own copy nor the mode engine. Nothing outside the
  runner sets it, so a live server's chats never have it; `own-extensions.test.ts` runs without it.

- **New chats start in normal in tests**: a test's agent dir is always fresh, which a real first start takes for a
  new user's (server/first-start.ts: Delegate, align and vis). `testEnv`, `startHermeticServer`, `dev:hermetic`
  and the scripts that start throwaway servers set `SOVA_NEW_USER_MODES=off`, which skips that decision. To drive
  a new user's computer, pass `env: {SOVA_NEW_USER_MODES: "on"}` to `startHermeticServer` and remove the
  `subagent-profiles.json` and `subagent-profiles-default.json` it seeds in `prepare` (they mark an existing
  user), or run `SOVA_NEW_USER_MODES=on pnpm run dev:hermetic` on an `.agent` no server ran on yet. A
  `mode-first.json` a test writes itself counts whatever the switch says.

- Every test runner starts in a throwaway home (`hermetic-env.mjs`: `pnpm test` loads it with
  `--import`, the extension runners import it first). A session that itself runs on an added Claude
  login passes that login's directory down as `CLAUDE_CONFIG_DIR`, and tests falling back to the host's
  agent dir once wrote leases into it. A new runner imports it too.
  `node scripts/test-sentinel.mjs -- <cmd>` runs a suite against a sentinel HOME / agent dir / login dir
  and fails if anything there changed.
- The same preload stops git's repository search at the temp dir (`GIT_CEILING_DIRECTORIES`) and drops
  `GIT_DIR`-like variables, and `pnpm test` exits 2 when its temp dir is inside any git repository:
  tests register plain temp folders as projects, and a `TMPDIR` inside a worktree once made them Sova's
  own checkout, so tests committed promotions on master and cut `sova/*` worktrees
  (§app.server-runtime/test-repo-fence). A test that needs a plain folder makes its temp root with
  `scratchRoot` (`server/test-scratch.ts`); one that needs a repository runs `git init` under it.

### Tour recording tests (real Chrome)

- `server/tours/*.integration.test.ts` drive a real Chrome or Chromium through `playwright-core`: one
  found on PATH (`chromium`, `google-chrome-stable`, …) or named by `SOVA_TOUR_BROWSER`; nothing is
  ever downloaded. They don't skip when none is installed: they fail. On macOS `discoverTourBrowser`
  takes Playwright's `chrome-headless-shell` first (`PLAYWRIGHT_BROWSERS_PATH`, else
  `~/Library/Caches/ms-playwright`), ahead of PATH and `/Applications`. The runner's throwaway HOME hides
  that cache, so on macOS `scripts/run-tests.mjs` names it in `PLAYWRIGHT_BROWSERS_PATH`. With no shell
  installed (`npx playwright install chromium-headless-shell`) it points `SOVA_TOUR_BROWSER` at a path
  that isn't there and warns, so a test run never starts the Google Chrome app (crash and Keychain
  dialogs): browser tests fail saying so, and the confined cases in `sandbox.integration.test.ts` and
  `sandbox-runtime.integration.test.ts` skip (`macConfinedBrowserSkip`). A test that only needs the
  server's choice stands in a file of its own (`runner.test.ts`).
- The installer (`scripts/install.sh`) has no test in the suite: `scripts/install-check/run.mjs`,
  run by hand before a release or after a change to the installer, installs a commit on bare Arch,
  Debian, Ubuntu and Fedora containers (by hand at a terminal, unattended, unattended with
  something missing, and an upgrade from v0.22.1 as Settings does it); see its README. It needs
  Docker or Podman and the network, so it isn't in run-tests' patterns or the merge checks. The
  suite keeps only what checks Sova's own code against what the installer leaves:
  `server/updates/install-kind.test.ts` and `server/runtime-choice.integration.test.ts`.
- Chrome puts named Unix sockets under `TMPDIR`, and `assertTourBrowserTempPath`
  (`server/tours/browser.ts`) refuses a base whose socket path would pass 100 bytes. Run them with a
  short temp dir outside any repository, e.g. `TMPDIR=/dev/shm/q` (create it first); a sandboxed
  session's long `TMPDIR` fails them. On macOS the runner does this itself: when `TMPDIR` is too long
  for those sockets (the default is), each file's root goes under `/tmp` (`scripts/test-temp-root.mjs`),
  with its group set to the runner's own (a folder under `/tmp` otherwise takes its group, wheel, and
  `server/mesh/lan-handoff.ts` refuses it), removed when the file ends or the runner stops. On macOS
  every root, `/tmp` or `TMPDIR`, is spelled with its links resolved (`/private/tmp/…`, `/private/var/…`),
  as on Linux, so a path a test made and the one Sova resolved are spelled alike. That hides no Sova bug
  about links: a test of a path check makes a folder reached through a link itself (`symlinkSync`). A runner killed by SIGKILL leaves its roots
  (`/tmp/sova-test-home-*`) until macOS clears `/tmp`. If `/tmp` can't be written, the long `TMPDIR`
  stays, and those tests are refused.
- `scripts/mac-mic-launch-check.ts` is in no tier and matches no glob: it starts the Mac's real Chrome
  and opens the real microphone, so a person runs it by hand (`bun scripts/mac-mic-launch-check.ts`,
  outside any sandbox) after changing how `scripts/mac-app.ts` or the launcher starts the window. Its
  control case is the old launch: it must hang, or the run proves nothing.
- The runner kills any one file after 300 s (`TEST_FILE_LIMIT_MS`), the per-file cap, under the
  integration tier's load too. Each browser launch costs seconds: split a growing Chrome file by
  scenario (as `runner-signin`, `-landed` and `-inplace` are) rather than raising its test timeouts.
- **A test that serves this tree's frontend never runs `vite build` itself**: it awaits
  `builtApp()` (`server/built-app.test.helper.ts`; `builtApp("share")` for the share page) at the
  file's top level. One build per source state goes to `.cache/test-dist/<mode>-<hash>/` (gitignored)
  and every file reuses it, built once while files running in parallel wait on its lock. The hash
  covers every file the bundle read, plus `public/` and the installed packages, so an edit to any of
  them builds again. `.cache/test-dist/builds.log` has one line per build. The folder is only read:
  copy it to change files (as `merge-card-page` does). Awaiting it in `before()` won't do: Bun
  ignores a hook's `timeout` option and stops every hook at the runner's 60 s, which a build on a
  busy machine passes. A module's own load has no limit but the file's, and the build keeps its own
  deadline (240 s, waiting included).
- Shared stand-in sites and probes are `*.integration.fixture.ts` beside the tests (not test files, so
  no glob matches them). Test code shared by test files is a `*.test.helper.ts`: no glob runs it, the
  product line count leaves it out, and `server/test-helpers.test.ts` fails if a product file imports
  one. Test credentials are short fakes (`fake-pw-01`): the merge queue's leak scan
  flags any `password`/`token`/`secret`/`apiKey` assigned a literal of 16+ characters with no space. A test that needs
  a long value builds it at runtime (`"x".repeat(17)`, `"fake-copy-token".padEnd(48, "x")`).

### The hermetic dev server (`pnpm run dev:hermetic`)

- Once `.agent` holds copies of real sessions (or `--copied-sessions` announces them), the script
  leaves out the wake-nudge extension and blanks the copied scheduler state, so no copied nudge or
  schedule fires; the mode is sticky (`.agent/copied-sessions.json`). Sova itself checks that marker too:
  on such an agent dir it never adds wake-nudge back (it adds every other shipped extension a `.agent`
  lacks, server/harness/pi/own-code.ts).
- Gaps: 4810 by default, one server per port (`SOVA_PORT` for a second), and a symlinked
  `node_modules` can break `pnpm run` in a worktree.
- Claude logins in a hermetic run (fake `claude`, `SOVA_CLAUDE_ACCOUNTS_DEV`, the pool e2e):
  [agents/extensions/claude-code/overview.md](../extensions/claude-code/overview.md).
- A `claude-accounts.json` copied into a hermetic `.agent` keeps each login's `device` from the machine it
  came from (its mesh id). The hermetic `.agent` has no `sova/peers.json`, so this host is `local`, and a
  login assigned to another device is skipped (`assignedHere`, `pi-config/extensions/claude-code/accounts.ts`):
  every login is skipped and only the agent dir's own default login is used, often expired. Set each login's
  `"device"` to `"local"` in the copy.

### Browser walkthroughs (`scripts/e2e/*.mjs`)

- Scripts that drive the built app in a real browser, run by hand (`pnpm run build && node
  scripts/e2e/<name>.mjs`, or its `pnpm run e2e:<name>`) and by the merge queue's optional `e2e` check
  (`scripts/merge-checks/e2e.mjs`: one `pnpm run build`, then each walkthrough a `merge.rules` entry in
  `.sova/project.json` selects). They are no test files: the runner never starts them.
- **One starter**, `scripts/e2e/start.mjs` (`startWalkthrough`): each walkthrough gets a private
  hermetic server of its own (`scripts/e2e/self-hosted.mjs`: scratch agent dir, free port, removed at
  the end, its chats stopped) and a browser launched directly through this checkout's `playwright-core`.
  The browser is the computer's Chrome or Chromium, found as the tours find theirs
  (`discoverTourBrowser`: `SOVA_TOUR_BROWSER`, then PATH), or `SOVA_E2E_CHROMIUM`. Nothing comes from
  the playwright skill's `node_modules`, `start-browser.sh`, port 4810 or a server started by hand: a
  fresh copy with only `pnpm install` done runs them. `SOVA_E2E_PORT` (+ `SOVA_E2E_AGENT`) points one at
  a server already running, and `SOVA_E2E_CDP` at a browser already running. A setup failure exits 2.
- The page signs in as Sova's own page does: no `x-sova-token` header on the browser context (a loopback
  navigation is handed the cookie). A page that sends the token is a script's to the server, and every
  page-only act (a shell command, Approve Schedule) is refused. Node-side fixture calls send the token.
- Set aside: `scripts/e2e/SET-ASIDE.md` lists each walkthrough that fails at a cause beyond a small
  repair, with why. No landing rule should select one.

### Ratchets and scenarios (the commands work)

Each is data a change may regenerate only on purpose, never to hide a regression; review the diff.

- **Agent loadout snapshot** (`server/agent-loadouts.test.ts`, unit): every agent tool family's
  model-facing words, frozen in `server/agent-loadouts.snapshot.json`. A deliberate wording change
  re-takes it in the same commit: `SOVA_LOADOUT_UPDATE=1 pnpm test -- server/agent-loadouts.test.ts`.
- **Commands inventory** (`server/commands-inventory.test.ts`, unit): every route is a catalogue
  entry, a declared not-a-command class or a pending row (which only shrinks), each mesh need
  pinned. Regenerate with
  `SOVA_INVENTORY_OUT=$PWD/server/commands-inventory/baseline.json pnpm test -- server/commands-inventory.test.ts`,
  then `node scripts/commands-inventory.mjs` (rewrites `docs/commands.md`; `--check` changes nothing
  and exits 1 when stale). Never hand-edit either file.
- **Commands fuzz** (`server/commands-fuzz.test.ts`, unit, runner only): bad input against every
  catalogue entry. A new entry adds only its `FIXTURES` or `VALIDATE_ONLY` row (plus an `anchors()`
  line when needed); no other line changes. `server/commands-fuzz/known-500.json` only shrinks.
  Details: [agents/server/commands/overview.md](../server/commands/overview.md), "Adding an entry".
- **Scenarios** (`scenarios/*.json`, run by `server/scenarios.integration.test.ts`, integration):
  each boots its own throwaway server (`server/testing/hermetic-server.ts`: free port, stand-in
  model, sentinel HOME) and drives it only through `scripts/sova.mjs`. The step format is in
  `scripts/sova-scenario.mjs`'s header; `pnpm run scenario [<file>…]` runs them by hand. A new
  scenario file is picked up with no other change.
- **The standing idle check** (`server/idle-zero.integration.test.ts`, integration): a hermetic server on the idle
  fixture (`scripts/idle-fixture.mjs`), timer periods scaled by `SOVA_IDLE_TICK_SCALE`, two idle windows (no
  client, one feed client); every counter of the idle read-out that moves must be named by a `KNOWN` entry, each
  naming the branch that removes it. Remove your entry when your change removes the work; `SOVA_IDLE_STRICT=1`
  fails on any branch-named entry that still matches. New idle work is the bug, not a reason for a new entry.
- **A sandboxed command on a hermetic server, on Linux.** `startHermeticServer` puts its scratch root
  (home, agent dir, work folder) in the OS temp dir, and bwrap gives a confined command a private
  `/tmp`: there the sandbox's probe refuses ("wrote outside the policy"). A test that runs a command
  with the sandbox On passes `root` (`sandboxRoot()` in `server/shell-mode-sandbox.test.helper.ts`:
  `.cache/sm` in the checkout on Linux, the temp dir elsewhere); git's repository search stops at
  `root`, so the checkout around it never counts. On Linux with bwrap on PATH a sandbox refusal fails
  such a case; it skips, saying why, only with no bwrap (`refusalSkip`).

## Writing tests

A test earns its place by stating a requirement and failing when it breaks. Before adding one, ask
what it would catch that the suite doesn't already; before removing one, what the suite would lose.
A change that adds no behaviour needs no new test.

- **Check the rule, not an instance.** When a result should hold however its inputs combine (in any
  order, sent twice, a stop at any step), state the rule once and check it in a plain loop: over
  every combination when that is cheap, otherwise over each part of the input at its edges and ties,
  in every order. Where no rule exists, or it would read the same as the code, one example per edge
  is enough.
- **The assertion is the requirement.** Word it as the promise reads, never as the code's branches.
  Write the expected answer by hand, or, when the promise is that a change makes no difference, take
  the code's answer before that change. A rule check also shows it can fail: where that costs a line
  or two, assert that it catches a stand-in broken the way the promise forbids; elsewhere break the
  code in a scratch copy, never in the tree, and say in a comment what you broke to see it fail.
- **Smaller, not just smarter.** In the files you change, first delete what only restates the code
  or repeats another test; a repeat's one unique check moves into the smaller test. Keep an example
  only where the rule stays green if what it pins breaks; a rule check retires the rest and takes
  their inputs, and the file doesn't grow. If those inputs turn the rule red on a real bug, don't
  weaken it silently: record the bug, narrow the inputs, and say in a comment what is left out.
- **Once, in the smallest harness that can see it.** Decide logic in-process; give a real process,
  server or browser only what only it can show. Assert wording, exactly or by pattern, only where
  the wording is the requirement, and then once.
- **Quick by construction.** A unit file runs in under 2 s from fresh: build costly setup once per
  file; a cheap fresh object per case is fine. Wait on the event with a generous deadline, not the
  clock; a scripted reply that must stay open is held, not made long. A fixed wait over 2 s only
  proves something doesn't happen: start it after the event that would set it off, keep it as short
  as that event allows, and name the event in a comment. `node scripts/fixed-wait-scan.mjs` lists
  those a change adds (`--base <rev>`), for a person to check, never a failure.

## When you change X, also update Y

| You change | Also |
| --- | --- |
| add a test file in a new folder | a glob in `scripts/run-tests.mjs` GLOBS (the boundary test fails otherwise) |
| add a slow end-to-end or Chrome test, or a new area one drives from outside | its group's `files` or `triggers` in `scripts/test-groups.mjs` |
| a unit test needs a process, port or fetch | split those cases into the `.integration.test.ts` sibling |
| add a test runner | import `hermetic-env.mjs` first |
| a unit file's chats need pi-config's extensions | `linkPiConfigExtensions(agentDir)` from `server/testing/agent-dir.ts` |
| a tool's wording an agent sees | re-take the loadout snapshot (`SOVA_LOADOUT_UPDATE=1`) in the same commit |
| a route, or a catalogue entry | regenerate the inventory baseline and `docs/commands.md`; add the entry's fuzz case |
| the runner, tier guard or preload | the runner's header comment, this guide, and §app.server-runtime/test-tiers, /test-reuse, /test-env or /test-repo-fence through a spec draft |
| a test reads a new environment switch | add it to `TEST_SWITCHES` in `scripts/test-env.mjs` (`RECORDS_NOTHING` if it names files outside the tree) |
| a test reads the checkout's own spec documents (`.sova/spec/claims/**`, `manifest.json`) | take that path off `SPEC_EXCLUDED` in `scripts/test-cache.mjs`, or the test's pass is reused across a landing's spec commit |
| a test reads this checkout's git history through a child program or a shell | run git directly from the test, so the tier guard sees it and the file always runs |
| add a browser walkthrough (`scripts/e2e/*.mjs`) | bring it up through `startWalkthrough` (`scripts/e2e/start.mjs`); select it in `.sova/project.json` `merge.rules`; a set-aside one goes in `scripts/e2e/SET-ASIDE.md` |

While working: `pnpm test` constantly, `pnpm test:int --changed` before asking to land. Landing (the
merge queue) runs `pnpm test`, then `pnpm test:int -- --landing` (the everyday set plus the slow
groups the branch triggers, never Tours); a release runs the whole integration tier.
