# §app/server-runtime — The server's runtime: Bun, or Node on request

Sova's server runs on Bun. It runs on Node only when the operator asks for it explicitly
(§app.server-runtime/choice), and the test suite, both its tiers, follows the same switch. A server
on Node runs no chats and no workers, since they run on the server's own Bun: a host with chats runs
on Bun. A launcher starts the
server on that runtime, and a start on Bun runs no Node at all; when Bun is wanted but missing or the server fails to start on it, that is
an error, never a quiet start on Node (§app.server-runtime/fallback). The server says which
runtime it is on in `GET /api/health` (§app.server-runtime/health). There is no picker in Settings
and no setting file: the operator sets the environment or the launcher's option, and the change
takes effect at the server's next start. Whatever the runtime, the server's own state files survive
damage and crashes: a damaged one is kept aside and never saved over, and every save is whole
(§app.server-runtime/state-files). Its log lines carry their time, and a warning repeated in a loop
is counted rather than written each time (§app.server-runtime/log-lines).

## §app.server-runtime/choice — Choosing Node

- The runtime is Node only when `SOVA_RUNTIME=node` is in the environment or the launcher is
  started with `--node`. Anything else (unset, `bun`, any other value) means Bun. No file is read:
  a `<state root>/runtime.json` left from earlier versions is ignored.
- `scripts/start-server.sh [--node] [server arguments]` is the launcher: from the repository root it
  execs `bun server/index.ts` or, for Node, `node --import tsx server/index.ts` in place, so the
  server is the launcher's own process (a service manager's main pid stays the server's). A
  leading `--node` is taken by the launcher and the server gets `SOVA_RUNTIME=node`, so it and
  what it starts see the same choice. `pnpm start` runs the launcher.
- `pnpm run dev:server` (the dev watcher) and `pnpm run dev:hermetic` follow the same choice:
  each (re)start spawns `bun server/index.ts`, or the Node command when Node is asked for. The dev
  watcher restarts the server 300 ms after the last edit to its import graph, whatever the sessions
  are doing: nothing holds the restart, since chats and workers run in processes of their own.
  `pnpm run dev:hermetic:node` is the hermetic server on Node.
- The test suite follows it too: `pnpm test`, `pnpm test:int`, `pnpm test:all`
  (§app.server-runtime/test-tiers) and the project's test verb run on Bun, and on Node with
  `SOVA_RUNTIME=node` or through `pnpm run test:node`. The runner's own `--runtime node|bun`
  wins over the environment; `pnpm run test:bun` runs Bun whatever the environment says.
- The Bun binary is `$SOVA_BUN` when set (only it), else the checkout's own `.bun/bin/bun`, else
  the first `bun` on `PATH` that runs, else what `mise which bun` answers. The launcher finds it
  itself and has that Bun check the choice (`server/runtime-choice.ts launch`) before it runs the
  server, so a start on Bun runs no `node`: one that is missing or broken (a version manager's shim
  with no version set) can't stop it. The Node binary the launcher uses for a start on Node is
  `$SOVA_NODE`, else `node` on `PATH`.
- On Node the server serves everything but chats: every chat open is refused with "Chats need Bun
  to run Sova's chat runtime" and every worker start with "Workers need Bun to run Sova's chat
  runtime" (§app.server-runtime/pi-workers), whatever Bun the machine has. Node is for tooling and
  tests; a host with chats runs on Bun.

## §app.server-runtime/fallback — No fallback to Node

When Bun is wanted and no Bun binary is found (or `$SOVA_BUN` names one that is missing or not
executable), the launcher and the dev watcher print one line on stderr naming the reason and how
to ask for Node (`SOVA_RUNTIME=node` or `--node`), and exit with an error; nothing starts. A Bun the
launcher found but whose start check ends with an error is the same: one line saying it doesn't run,
with how to name another (`SOVA_BUN`) or install again, and no Node. The unit
test runner does the same, exiting 2 with one line that names `pnpm run test:node`, before any test
file runs. A Bun server that fails to start fails like any other: nothing counts its boots and
nothing switches to Node, and no `runtime-fallback.json` or `runtime-bun-boots` file is written.

## §app.server-runtime/pi-workers — Workers run on Sova's chat runtime on Bun, the same from every folder

- Every worker (a subagent on any backend, a team member, a hidden chat) runs Sova's chat runtime (`server/chat-runtime/main.ts`, §app.chat-processes/workers) on the same Bun whatever folder it works in. That Bun is the server's own runtime. A server on Node starts no workers, whatever Bun the machine has: each start is refused with "Workers need Bun to run Sova's chat runtime". Every other chat runs on that Bun too, and with none each open is refused with "Chats need Bun to run Sova's chat runtime" (§app/chat-processes).
- The worker's folder never decides which runtime runs: the chat process starts in Sova's own folder, so a project's version manager, `bunfig.toml` and `.env` never pick or configure it.
- A change to any of this takes effect at the server's next start.

## §app.server-runtime/health — The runtime in /api/health

`GET /api/health` adds `runtime: {name, version, chosen}` to its answer
(§chat.profiles/live-commit): `name` is the runtime this process runs on (`"bun"` when
`process.versions.bun` is set, else `"node"`), `version` that runtime's version, `chosen` the
runtime the choice asks for (`"node"` when its environment has `SOVA_RUNTIME=node`, else `"bun"`),
read once at start. It also adds `chatHost: {driver}`: how chat processes run (§app/chat-processes),
`"systemd"` (user units) or `"detached"` (sessions the server records), or `"starting"` before it
is decided, with `bun: false` added when the server runs on Node (it has no Bun for chats, so every chat open
is then refused); the
full reason for the choice is in the server's log. Once decided, `chatHost` also has `code`:
`"copy"` when chat processes run from a code generation (§app.chat-processes/code-generations),
with `codeWhy` `full node_modules copy (another filesystem)` when its dependencies could not be
hardlinked, and `"live"` when they run from the checkout, with `codeWhy`, one fixed short reason
(`copy failed`, `test switch`); the full reason is in the server's log. `code` is absent while the choice is `starting`, and while the server is still making or finding its copy
(a new commit's first start can take seconds). The answer's other fields, `unknownEntries` among them (a number only, never an
entry's type or content: the route needs no sign-in), are §chat.profiles/live-commit's.

## §app.server-runtime/log-lines — The server's log lines carry their time, and a repeated warning is counted

What the server writes to its own output is read afterwards, from a log file or the journal, so
each line says when, and a warning that comes back in a loop can't flood it.

- **Each line carries its time.** Every line of the server's output starts with its time, in UTC
  (ISO 8601), so the launchd agent's log file (§app.installer/service) and a terminal read in time
  order. Output going straight to systemd's journal is left as it is: the journal stamps each line
  itself. A process started from a systemd unit whose output was sent elsewhere still stamps its
  lines.
- **A repeated warning is counted, not repeated.** A warning of the mesh's pairings that can come
  many times a second (an error of the relay listener, an address banned after repeated failed
  handshakes, pairings that couldn't be applied) is written the first time, then at most once
  a minute while it keeps coming, as the same line with how many came since: "{line} (12 more
  times in the last 60 s)". One that stops coming leaves its count within the minute.

## §app.server-runtime/quirks — Runtime differences, worked around in one place

Where Bun behaves differently from Node in a way Sova depends on, the workaround lives in
`server/runtime-quirks.ts`. It detects the broken behaviour, never the runtime's name or version, and
no call site names a runtime. `docs/bun-quirks.md` lists every quirk with the Bun version, the
upstream issue, the workaround and a canary test, which runs under Bun only and fails once Bun
fixes the bug.

- **WebSocket size caps hold on both runtimes.** Every WebSocket the server accepts or dials is built
  through the capped factories. The first message over a socket's `maxPayload` (ws's 100 MiB when
  none is named) closes it with 1009, or ends a share hop as lost, and no listener sees that
  message or any after it. A chat message's cap (§chat.composer/message-limit) is 16 MiB, and that
  size passes on every road into a chat.
- **A WebSocket's handshake timeout holds on both.** A dialed socket whose peer never answers the
  upgrade errors ("Opening handshake has timed out") and closes once, after its `handshakeTimeout`.
- **A stopped stream stops as soon on both.** Provider response bodies are read at most 64 KiB at a
  time, Node's own read size, with every byte unchanged, and no read follows an abort. So the
  runaway-stream guard's stop (§chat.transcript/runaway-stream) costs about the same on Bun as on
  Node. Google adapters, which refuse a custom fetch, read as their runtime does.
- **The event-loop delay reads the same on both.** See §app.resource-monitor/lightness-budget.
- **A feature only one runtime has is tried, never gated on a name or version.** The stall
  recorder's JS sampler imports that runtime's own module where it loads, outside
  `server/runtime-quirks.ts` because it works around nothing, and the record goes without stacks
  where it doesn't (§app.resource-monitor/stall-recorder).
- **A refused connection is named "connection refused" on both.** The error is classified by its
  code (its own or its cause's), never by its message.
- **Imports are unambiguous.** No two module files or directories in one folder of `src/`,
  `server/`, `shared/` or `pi-config/extensions/` differ only by case once the extension is
  dropped; a repo test enforces it.
- **The test suite runs on Bun** through `pnpm test` and `pnpm test:int` (§app.server-runtime/choice). Each test file runs in its own
  process with a throwaway home set in the environment before Bun starts. The test preload refuses
  to run where `os.homedir()` doesn't follow the HOME it set.

## §app.server-runtime/test-repo-fence — Tests never reach a repository they didn't create

A test may commit, branch or add worktrees only in a repository it made itself. A plain folder a
test makes in its temp dir stays plain: Git never finds an enclosing repository from it, so a
project registered there is that folder, not the checkout around it.

- **The runner refuses a temp dir inside a repository.** `pnpm test`, `pnpm test:int` and
  `pnpm test:all` (`scripts/run-tests.mjs`, on either runtime, either tier) exit 2 before running anything when the folder its temp roots go in (`TMPDIR`
  on Bun, `/tmp` on Node, and on macOS on Bun both, when `TMPDIR` is too long for Chromium's sockets
  and the roots go under `/tmp` instead) is inside a Git work tree or Git directory, with one line naming that
  repository and the fix: a `TMPDIR` outside every repository.
- **Discovery stops at the temp root.** Every test process (`pnpm test`'s and each extension
  runner's, through the shared preload) has `GIT_CEILING_DIRECTORIES` set to its temp dir and the
  folder above it, and none of the variables that point Git at a repository (`GIT_DIR`,
  `GIT_WORK_TREE`, `GIT_INDEX_FILE`, `GIT_COMMON_DIR`, `GIT_OBJECT_DIRECTORY`,
  `GIT_ALTERNATE_OBJECT_DIRECTORIES`, `GIT_NAMESPACE`, `GIT_PREFIX`), so Git started from a test's
  temp folder never looks above it, whatever `TMPDIR` the run inherited.
- **A suite test proves both** against a scratch repository with a linked worktree, `TMPDIR` inside
  the worktree: the runner's refusal, given the files that once leaked, leaves the repository's
  refs, worktrees and files as they were; and a folder made under the preload's temp root
  registers as itself, not as the repository's main checkout.

## §app.server-runtime/test-agent-fence — Tests never write into the real agent dir

A test writes pi's and Sova's state (session files, the state root's stores, merge queue records)
only into an agent dir it made itself, however it is started: through the runner, whose throwaway
home holds no real agent dir, or bare, a `bun test` or `node --test` on the file against the
caller's own home and `~/.pi/agent`. A bare run breaks the rule of §app.server-runtime/test-tiers
("Only through the runner"), and still writes nothing there.

- **A test that names its own agent dir does so before any product module loads.** It imports
  `server/testing/scratch-agent-dir.ts` first, which makes a throwaway agent dir in the temp dir,
  with its `sova/` and `sessions/` folders, and points `PI_CODING_AGENT_DIR` at it as it loads, so
  a path a module fixes when it loads (the sessions folder) is the scratch one too. The test
  removes that dir when it ends. Setting the variable in a `before` hook is too late for such paths.
- **The archived set finds its file at each use**, under the agent dir of that moment, never at a
  path fixed when its module loaded.
- **Chat homes too.** The scratch agent dir's setup also points `SOVA_CHAT_HOMES` at a folder
  inside it, and so does every harness that starts a server or a chat (§app.chat-homes/location). A
  test that starts a chat makes its home there, and the chats and workers it starts inherit the
  folder. No test ever makes a home, or a shared folder, in the real `~/.local/state/sova`.
- `server/merge-queue/wire-unserved.integration.test.ts`, which set its agent dir in a `before`
  hook, wrote a session file into the real sessions folder and archived it in the real
  `archived-sessions.json` when run bare; it now takes its agent dir this way and writes only into
  its scratch dir, under the runner or bare.

## §app.server-runtime/test-tiers — Two test tiers: in-process unit tests, and integration tests

The suite has two tiers, told apart by file name alone, so a file's tier can't drift from a list.

- **Only through the runner.** Tests run only through the runner: `pnpm test`, `pnpm test:int`,
  `pnpm test:all`, and the project's `test` verb and the merge queue's checks, which start it.
  `AGENTS.md` and the testing guide say so as one rule, with its reason: a bare `bun test` or
  `node --test` on a test file gets none of what the runner sets up (the throwaway home, the one
  list of settings, the stand-in `claude` and `agy`, the tier guard, the temp-root refusal), so it runs
  against the caller's real home and agent dir. Nothing refuses a bare run: it is a rule, not a
  wall, and a test run bare anyway still writes nothing into the real agent dir
  (§app.server-runtime/test-agent-fence). The one exception is a playbook's own `tests/` folder
  (§chat.playbooks/bundles): `node --test <playbook>/tests/*.test.mjs` is how those run, since they need
  nothing from Sova and keep to throwaway folders of their own; the runner's patterns never match
  them, so they stay out of both tiers. Sova's own playbooks (`system-playbooks/`,
  §chat.playbooks/system-playbooks) keep none: their tests run in the runner.
- **Every test runs somewhere, on a throwaway home**: §app.server-runtime/test-coverage.

- **The unit tier** is every test file the runner's patterns match except `*.integration.test.ts`:
  in-process tests. They may run Git (Sova's own org store is a Git repository), but no other
  program, no socket (bound or connected, TCP or unix), no network fetch, and they never import
  `server/index.ts`. `pnpm test` runs this tier; it is the everyday run. Each unit file starts
  with `SOVA_PROJECT_NO_SYSTEMD=1` unless the environment already sets it, so a project engine it
  builds takes the detached driver without probing systemd; integration files keep the real probe.
  Likewise each unit file starts with `SOVA_PROCESS_FACTS=in-process`: where `/proc` can't be read
  (macOS), what Sova reads about processes (a start time, memory, session, program name, environment,
  which process holds a port) comes from the file's own process for itself and is unknown for every
  other process, so no `ps` or `lsof` runs and a unit file passes or fails the same on a Mac as on
  Linux, which keeps reading `/proc`. Every such read goes through one module
  (`pi-config/extensions/process-facts/process-facts.ts`); `scripts/process-probes.test.ts` fails, on
  either system, when another place in Sova's code starts a macOS system tool (`ps`, `lsof`, `pmset`,
  `sysctl`, `launchctl`, …) without being listed with the stand-in its unit tests use. The mesh route
  tests' app reads a blank stand-in computer, so no unit file reads the host's battery or model.
- **The integration tier** is `*.integration.test.ts`, a sibling beside the unit file it splits
  from: real processes, ports, the whole server, and time measured. `pnpm test:int` runs it, at a
  quarter of the cores (`TEST_INT_JOBS=<n>` sets the width; the unit tier's is `TEST_BUN_JOBS`),
  longest first by its own recorded times (`.cache/test-durations-integration.json`, beside the
  unit tier's `.cache/test-durations.json`). `pnpm test:all` runs both tiers, unit first, each at
  its own width. Files named on the command line run whatever their tier; a folder named there is refused (exit 2),
  and nothing runs: name its test files, or use `--changed`.
- **Slow groups** (§app.server-runtime/slow-groups): the integration files that belong to a slow
  group run when what can break them changes. Every other integration file is the **everyday set**.
- **`pnpm test:int --changed`** runs only the integration files a change may break: everyday files
  whose import closure (relative imports, followed file to file) holds a file changed since the
  merge base with `--base <rev>` (default `master`), committed, uncommitted or untracked, or that
  sit in the same folder as a changed file, or whose own text names a changed data file (a changed
  file that isn't JavaScript or TypeScript code, such as a fixture, a JSON table or a shell script,
  by its root-relative path or, when it has an extension, its file name), since a test reads such a
  file by path, never by import, plus every file of each slow group whose triggers the
  change touches (never a slow group's file by its imports alone). The data-file rule is
  `--changed`'s alone: `--landing` runs the whole everyday set anyway. It prints how many files it
  chose of how many and which groups it added and why; when it chooses none it runs nothing and
  exits 0. An agent runs it before asking to land.
- **`pnpm test:int -- --landing [--base <rev>]`** is what a landing runs (one of Sova's required
  merge checks, §app.merge-queue/checks):
  the whole everyday set, plus each group a landing runs when triggered (Chat processes, Merge
  queue, Forms in a browser, Automatic cleanup, Many chats, Settings start records, Spec tab) only when
  the change since the merge base touches its triggers; Tours never run at landing. It prints one line per group it skipped, with its file
  count, its recorded time and why (no change to its triggers, or never at landing). `--groups
  <name,…|all>` runs only those groups' files, and given no name it is a usage error (exit 2), so a
  command typed by hand never passes having run nothing. `--picked-groups [<name,…|all> …]` is the
  merge queue's form (Sova's Slow test group check, which appends the merge thread's selection):
  with names it runs those groups as `--groups` does; with none it runs only the slow groups
  `--landing` would add for the change since the merge base with `--base <rev>`, else the queue's
  target (`SOVA_MERGE_TARGET`), else `master`, never the everyday set, and prints which and why
  (`--base` beside named groups is a usage error, exit 2, never ignored; with no merge base it says
  so on stderr, writes no report and exits 2);
  when the change triggers none it runs nothing, prints and reports (`SOVA_OUT` `skipped`) "no slow
  group applies to this branch's changes", and exits 0. `--plan` prints the selection as JSON (the files,
  the groups run and skipped, the lane count and an estimate from the recorded file times: their
  sum over the lanes, never less than the longest file) and runs nothing. Plain `pnpm test:int`
  still runs the whole tier, every group included, and a release runs it so
  (`.sova/playbook-config/release/references/checks.md`): there is no other catch-up run of the groups
  landings skip.
- **Counts for the caller.** When `SOVA_OUT` names a file, the runner writes its result there as
  JSON when it ends: `passed`, `failed`, `errors`, `skipped`, `failures` (`[{name, message?,
  file?}]`) and `ranFiles` (every test file it actually ran, repo-relative), the shape the project
  verbs read (§app.project-services/test), so a merge check or a `test` verb run has real counts,
  the failing files to rerun, and the proof of which files a rerun ran (§app.merge-queue/blame).
  A usage error (exit 2: a flag with no value, an unknown group, a folder named) writes a report
  counting nothing, so a merge check can tell "no test ran" from a crash, which writes none.
  A file reused from an earlier pass counts as passed and run; `reused` says how many were
  (§app.server-runtime/test-reuse).
- **The tier guard.** A second test preload (`scripts/test-tier-guard.mjs`) records, for each file
  in either tier, the programs it starts, the addresses it listens on or connects to, the URLs it
  fetches, whether it imports `server/index.ts` and whether it reads the project's own Git
  history (§app.server-runtime/test-reuse), merged into `.cache/test-audit.json`. By
  default it refuses, in a unit file, any of these except running Git: the call throws an error
  naming the file and telling to rename it (or split those cases into) `.integration.test.ts`, the
  runner fails the file even when the error was caught, and after the run it lists each such file.
  `SOVA_TEST_GUARD=report` only records and lists them, failing nothing; `SOVA_TEST_GUARD=off`
  turns the guard off.
  `server/tier-guard.test.ts` proves each refusal on both runtimes: an ESM named-import `spawn`,
  `execFileSync`, `net.connect`, `http.createServer().listen`, a `fetch` to localhost (and Bun's
  `Bun.connect`, `Bun.spawn`, `Bun.serve`), and a dynamic import of `server/index.ts`.
- **One list of settings.** Tests see only the settings one list names, the same whoever started
  the run, and nothing else the caller carries (§app.server-runtime/test-env).
- **No real Claude program.** Every test process the runner starts, in either tier and on either
  runtime, finds a stand-in `claude` (`scripts/fake-claude.mjs`) first on its `PATH`, so code under
  test that runs the Claude program (§app.claude-code-provider/one-program) never reaches the
  installed CLI or a paid model, whichever file starts it. A test that needs another `claude` sets
  its own `PATH`. A unit file whose in-process chats load this tree's pi-config extensions links
  them through `server/testing/agent-dir.ts`, whose topic-outline settings run the outline's check
  at once after each turn and never call a summarizer model on their own: a summary is a model
  call, and the unit tier starts no program.
- **No real Antigravity program.** A stand-in `agy` (`scripts/fake-agy.mjs`) sits in the same
  folder at the head of every test process's `PATH`, ahead of the folders `mise` pins (which can
  hold the user's real, signed-in `agy`), so no test runs Google's Antigravity program or spends the
  user's Google plan (§app/antigravity-provider).

## §app.server-runtime/test-coverage — Every test runs somewhere, on a throwaway home

Every test file in the repository (each `*.test.*` file, tracked or new, and each pi-config
extension's entry scripts) is run by one of: the runner's patterns (§app.server-runtime/test-tiers); a
wrapper in the everyday set that runs a standalone `node:test` file outside them
(`pi-config/install.test.mjs`, the hermetic agent dir's, the WhatsApp sender's that need no
Baileys, the site's screens tooling) with `node --test` on the wrapper's throwaway home, failing on
any failing, skipped or todo test; an extension's line in `pi-config/README.md`'s Tests block, with
what its runner scripts load; or a merge check's own set (the playbook tests, the spec replay).
The rest are on the run-by-hand list (`scripts/run-by-hand-tests.json`), each with why no runner
starts it and the command that runs it: the mesh lab's milestone end-to-end tests, the WhatsApp
tests that need Baileys installed (a whole file, or named single tests of a wrapped file), and the
extensions' opt-in live tests that spend model calls. A guard test
(`scripts/every-test-runs.test.ts`) fails on a file nothing reaches that the list doesn't name,
and on a list entry that is stale (it matches no file, or only files a runner reaches in full),
has no reason or command, or names a single test its file lacks.

A test a promise names is run by a routine run of the runner, in the tier its cases belong to
(§tools.spec/named-tests, §app.server-runtime/test-tiers): a case that launches a child process is
in the integration suite, never the unit one, and the run prints the test's original file and
title. A suite whose cases launch a child process stays out of the runner's patterns and gets an
import-only `*.integration.test.ts` entry in the everyday integration set — the entry imports that
suite and nothing else — so the suite runs on the runner's throwaway home and under the same
tier guard as the rest of the tier, and the unit tier still never runs a case that launches a
child process.
Naming the suite, its entry or both runs the entry once, and a plan names the entry, never the
suite. The report lists both paths in `ranFiles`; `failingFiles`, `failures[].file`,
`passedByFile`, `failedByFile` and `reused` name the original suite; a reused or skipped case is no
fresh observation. An extension's line, a merge check's set or a by-hand command may run the file
as well; none of them is where its named result comes from.

**Extension suites start on a throwaway home.** Each command of an extension's Tests line sets up
a throwaway home before its tests run (`node --test` imports the claude-code extension's
`tests/hermetic-env.mjs`; `bun test` runs through its `tests/with-home.mjs`, which puts the home
in the environment before Bun starts; a runner script imports it first; the sandbox suite uses its
own `tests/redteam-home.mjs`, under `/var/tmp`), so a suite run by hand from its line gets one
too, and the landing's check gives each suite a fresh one in the environment it starts with
(§app.merge-queue/checks). No suite is passed the variables that name a real agent dir, a Claude
login, the XDG folders, the device's identity or a repository, nor those of the chat it was started
from (its socket, session, team membership, wake and job folders), so a suite run from a chat
never acts as that chat. A guard test (`scripts/merge-checks/suite-homes.test.ts`) fails on a
Tests-line command that could start without a home; its one named exception is claude-code's
`provider/typecheck.mjs`, which runs the type checker and no test
(§app.server-runtime/typecheck).

## §app.server-runtime/slow-groups — Slow test groups

The integration tier's slow groups (§app.server-runtime/test-tiers). One builtins-only module, `scripts/test-groups.mjs`, names the integration
files that belong to a slow group, and what triggers each group: the paths whose change can
break it. **Chat processes** (`trial`) is `server/chat-runtime/trial-*.integration.test.ts`, the
Settings proof's real-process checks of places that act only inside a separately running chat or
worker (`server/settings-proof/`'s `project-session-modes`, `team-role-fallback`,
`experimental-teams`, `summaries-pi` and `claude-logins-summaries` integration files) and the
Overseer's memory switch with its conversation closed
(`server/overseer-memory-claude.integration.test.ts`); a listed file not yet on disk is no
failure, since the group matches files. It is triggered by chats, workers, teams, the Overseer,
batons, Claude Code and the extensions they run, and by what those checks prove: the settings they
read (`shared/settings/` profiles, summaries, overseer, accounts and experimental), the default
profile, mode state and a project's coding sessions, the profile editor, provider limits, reports,
the topic outline and its summarizers, memory, Claude logins, the modes engine and the align
worker card, and the proof's own machinery (its engine and helpers, bindings, reviewed lists and
the settings owners) (`server/chat-runtime/**`, `scripts/chat-runtime-trial/**`, `server/harness/**`,
`server/send-keys.ts`, the chat host, handle, manager and workers, `server/worker-*`,
`team-*`, `baton*`, `overseer*`, `project-overseer*`, `session-powers*`, `llm-inflight*`,
`playbook-host*`, `server/index.ts`, `server/app.ts`, `scripts/fake-claude.mjs`,
`scripts/stop-chats.ts`, and pi-config's `subagents`, `claude-code`, `btw`, `explain`,
`compact-handoff`, `llm-inflight`, `sessions` and `wake-nudge.ts`), by any change to
`package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml` or `mise.toml`, by the test setup (the
files the testing guide's front-matter `watches`), and by the groups module itself.
**Tours** (`tours`) is the tour tests that drive real Chrome, `server/tours/*.integration.test.ts`
except the nine that start no browser, and the design coordinator's browser
(`server/design/browse.integration.test.ts`), triggered by tour code (`server/tours/**`,
`server/design/browse*`, `server/design/look*`,
`shared/tour*`, `server/project-services/tour-target*`, `server/share/tour-*`,
`server/tour-routes.ts`, `pi-config/extensions/sandbox/**`), the package files, the test setup
and the groups module. **Merge queue** (`merge-queue`) is the merge queue's integration files on throwaway
repositories (`server/merge-queue/*.integration.test.ts`, `scripts/merge-checks/*.integration.test.ts`:
runs in a merge copy, checks as real processes, landing and recovery, and Sova's own checks in a
copy of Sova), run at a landing only when triggered. Its triggers are the queue's code
(`server/merge-queue/**`, `server/merge-queue-*`, `shared/merge-queue.ts`), its checks
(`scripts/merge-checks/**`), the project contract and slots (`shared/project-contract.ts`,
`shared/project-slots.ts`), `.sova/project.json`, the spec core, the worktrees extension, the test
setup and the groups module. **Forms in a browser** (`forms`) is
`server/settings-browser.integration.test.ts` and `server/forms-*browser.integration.test.ts`, one
file per area sharing one Chrome harness (`server/forms-browser.test.helper.ts`): each
form's boxes driven in Chrome (valid, half-typed, too long and pasted text, the red state and its
message, save, reload, Reset to Defaults), run at a landing only when triggered. Its triggers are
form code alone: the form kit and its limits (`src/components/form/**`, `shared/form-rules*`,
`shared/*-limits.ts`), the browser helpers (`server/forms-browser.test.helper.ts`,
`server/settings-browser-temp.test.helper.ts`), the Settings tabs' components (`src/components/*Settings*.tsx`,
`src/components/settings/**`, and the parts whose names don't say Settings: working hours, worker
rows, typography, voice setup, the profile grid and picker, MCP's Add Server and server rows), Merge Queue's settings (`src/lib/merge-queue-settings*.ts`,
`server/merge-queue/settings*.ts`), the
forms' drafts and checks (`src/lib/*-draft.ts`, `*-form.ts`, `settings-*.ts`, and the public
links, outreach and provider-limits helpers), the stores and
routes they save through (`server/*-settings.ts`, the Overseer store, provider limits, push,
the updates routes), the browser driver `server/tours/browser.ts`, the test setup and the groups
module; a package change doesn't trigger it. A long `TMPDIR` never fails it: it puts Chrome's
sockets in a short directory of its own (the OS temp dir when a socket fits there, else `/tmp`,
else `/dev/shm`) and skips, saying why, only when none is writable. Its helpers are test code named
`*.test.helper.ts`, which no runner glob matches and the product line count leaves out; a unit check
(`server/test-helpers.test.ts`) fails when a product file imports one. A changed test file triggers only the group it
belongs to.

**Many chats** (`homes-scale`) is `server/chat-homes/scale.integration.test.ts`, the speed test of
5,000 chat homes (`scripts/bench-chat-homes/`), with budgets on how much reading the homes may cost
(§app.chat-homes/change-log), run at a landing only when triggered. Its triggers are the homes code
(`server/chat-homes/**`, `scripts/bench-chat-homes/**`), the session list's index, the open cards
and offers, the worker registry, and the seen, archive, title and signal stores, the test setup and
the groups module.

**Spec tab** (`spec-tab`) is the Spec tab's slowest browser files (§app.subagents-pane/spec-tab):
those that take a whole piece of work through a real server with a scripted model
(`server/session-spec-run-browser.integration.test.ts`, and its `-run-more-`, `-run-optional-`,
`-run-cleanup-`, `-run-others-` and `-run-shell-` siblings), those that take its review through one
(`server/session-spec-review-*-browser.integration.test.ts`), and those that picture every state
(`server/session-spec-work-looks-browser.integration.test.ts` and its `-looks-more-` sibling), run
at a landing only when triggered; a release always runs them. Its triggers are what a whole piece of
work passes through:

- the tab's own code (`server/session-spec*.ts`, its shared and page files, the one that draws tables
  included, its styles), and the pane, transcript, alignment card and page signals around it;
- what a draft changes, as the tab lists it, and what a chat keeps and records for it: the kept
  copy, the work's own record, its spec activity, changes and reviews, and the session state, mode
  state and modes engine under them;
- the align and spec mode files and End review;
- what says a chat waits for the user, which a card of differences is never in: its row in the session
  list, the message box's counts and the attention digest; and the try of a branch's drafts;
- the spec core (the draft tools), the subagents extension (the hand-out, a worker's finish, a team's
  question) and what the server reads of workers and their reports;
- what asks for the review before the done mark, who may review, the review tool and its words, the
  lists of open differences and what a landing tells the work's record;
- the worktrees extension, worktrees, their readiness and every way one is removed, and the merge
  queue's run, landing and records;
- a chat's public share and the relay between computers, because the full run checks that neither ever
  shows the tab;
- the browser driver `server/tours/browser.ts`, the test setup and the groups module; a package change
  doesn't trigger it.

The tab's other browser tests stay in the everyday set.

## §app.server-runtime/test-chat-slice — A test run's chats run in a slice of its own

The chats a test's server starts (§app/chat-processes) run as units in a slice of the test run's
own, never the live chats' slice (`sova-agents-chats.slice`, §app.load-priority/cpu-share), and
the slice is stopped when the run ends.

- **Where the slice sits.** A runner whose own cgroup (`/proc/self/cgroup`) lies inside the agents'
  slice `sova.slice` (a project's test run, a merge queue check, a background job) names it so
  systemd nests it there (a dash is a level), so the agents' CPU ceiling
  (§app.load-priority/ceiling) holds its chats too: a runner a merge queue check started (inside
  `sova-checks.slice`) names it `sova-checks-test_<pid>_<hex>.slice`, so its chats stay with the
  checks, with their weight and never held back by the hold a check places
  (§app.load-priority/checks); any other names it `sova-agents-test_<pid>_<hex>.slice`, inside the
  agents' slice, so its chats share the allowance a merge queue step leaves the agents. It nests
  only while the ceiling is on: the runner
  reads the saved setting (`agent-cpu.json`) of the server that started it (its state root, else the
  agent dir's), on only for a whole number of cores of at least 1, as the server reads it. With the
  ceiling off, with no such file or one it can't read, and for any runner outside `sova.slice`, it
  names it `sova_test_<pid>_<hex>.slice`, at the manager's top, as before the ceiling existed, so
  nothing stays behind under a parent slice; then it doesn't read its cgroup at all.
- **Each name is a test run's own.** A run inside a test reuses its outer run's slice, and the
  tier guard (§app.server-runtime/test-tiers) stops either one left by a runner that was killed.

## §app.server-runtime/test-reuse — A test file that already passed on identical code isn't run again

One rule wherever Sova's runner runs (a chat, a worker, the project's test verb, a merge check): a
test file that already passed on exactly the same inputs isn't run again, and its earlier pass is
counted instead. Nobody is told about it: no prompt, guide or note changes for everyday work, and no
model takes part. Only runs on Bun reuse and keep passes; `--runtime node` runs every file and keeps
nothing, silently.

- **The inputs.** Every file of the checkout as it is on disk, by content and file mode:
  uncommitted edits, new files, files taken out of the index but still on disk, and files Git is
  told to assume unchanged, all read from disk; files Git ignores left out. Commits play no part, so
  a pass before committing still counts after it. The spec claims and their index
  (`.sova/spec/claims/**`, `.sova/spec/manifest.json`), the only files a landing makes official, are
  left out too, and so are the leftover `.merge_file_*` files of a spec merge. A guard test fails
  when a test starts reading the checkout's own claims or index; such a test takes that path off
  the exclusion. To the files the
  runner adds the settings tests see that can change a result (§app.server-runtime/test-env), the
  versions of the tools tests use (Bun, Node, Git, Python, the platform), the installed packages and
  the tier; never the system's kernel release. A difference in any of them means the file runs.
- **Only identical code.** A pass counts only for the exact inputs it ran on. When the target has
  moved on since a chat's run, a test whose own code didn't change still runs.
- **Only full passes are kept.** A file counts as passed when it exited cleanly within its time
  limit with at least one passing test, none failing, none skipped, nothing the tier guard refused,
  and no read of the project's Git history. A failure is never kept: a file that failed runs again.
- **Runs that neither reuse nor keep.** A narrowed or unusual run never stands in for a full one
  and is never kept: any runner flag but the default time limit, a different per-file limit, the
  tier guard only reporting or off, a switch that writes test output elsewhere, a folder that isn't
  a Git checkout, a copy inside another repository's checkout (its folder isn't that checkout's
  root, so the parent's file list doesn't hold the copy's files), or one with no installed packages.
  Neither does a run given test files outside the
  project, nor one started from inside a test. Such a run says so once, "run-tests: nothing reused or
  remembered this run: {why}.", except a run started from inside a test, one given test files outside
  the project, or one in such a copy, which say nothing.
- **Per file, from any run.** Results are kept per test file, whatever selected it, so a chat's
  `--changed` run covers part of a landing's set and the landing runs only the rest. Any run on this
  computer may supply a pass: a chat's, a worker's (sandboxed or not), the test verb's or the merge
  queue's own.
- **Edits during a run.** The runner reads the checkout again about every 5 s while it runs. A file
  keeps its pass only when every reading from its start to its end matched: the files whose run
  overlapped an edit keep nothing, and the rest of the run still counts.
- **Git history readers always run.** A test file that runs Git on the project's own repository
  (found as Git finds it: `GIT_DIR`, else its folder or `-C`) is never reused: its result depends on
  more than the files. Asking only for the commit's name or the repository's folders, `git init`,
  `git config`, `git var`, a version or help, or cloning another repository doesn't count. The tier
  guard notes such a file as reading history.
- **Fresh runs.** `--fresh`, or `SOVA_FRESH=1` in the environment, runs every file; that run still
  keeps its passes.
- **What a run says.** A reused file prints no line of its own. Files that ran though they passed
  before are summed up by why, naming only the reasons that apply: "run-tests: not reused: 3 code changed, 1 settings differ, 2 not
  passed before, 1 read this repository's git history (always run)." The reused ones get one line:
  "run-tests: 568 of 980 files already passed on identical code at 14:02 and weren't run again
  (--fresh runs them)" (a pass from an earlier day reads "Nov 4 14:02"). Where a pass came from
  reads "(feat/x's chat)" for a branch's run, "(an earlier landing run)" for the merge copy's. The
  final counts line includes reused files as passed, and they count as run; a reused file's time is
  never recorded and it isn't among the slowest, so the longest-first order and the estimates don't
  move. `SOVA_OUT` adds `reused` (`{files, of, at, from, rechecked, list}`, each listed file with
  when it passed, where and its run), and a run where nothing ran writes `skipped` ("already passed
  on identical code at 14:02 (feat/x's chat)") and `skippedTests`. `--plan` lists the files it
  would reuse and estimates only the rest.
- **A sample re-checked.** When `SOVA_REUSE_SAMPLE` names a fraction (the merge queue's 0.05,
  §app.merge-queue/checks), the runner runs that share of the files it would reuse, at least 1,
  picked at random per run, and says "run-tests: re-checked {n} file(s) that had already passed on
  identical code; all passed again." A sampled file that fails is a failure like any other, its
  output saying "run-tests: this file already passed on identical code at 14:02 (x's chat), and that
  pass didn't hold here."; the runs it was reused from are dropped, and every other file the run
  would have reused runs again in the same run ("…failed (…); running the {m} other reused files
  again.").
- **Where results are kept.** In the project's shared Git folder (`sova-test-results/` in the
  common Git directory), which the main checkout, every worktree and the merge copy share, and which
  sandboxed chats can write. Results last 14 days, up to about 100 MB, oldest dropped first.
  Each holds counts, a time and where it ran (the branch or the merge copy, and the folder's name):
  no test output and no setting values. Deleting them costs only speed.
- **The type check** reuses passes too (§app.server-runtime/typecheck-reuse).

## §app.server-runtime/test-env — Tests see one list of settings, whoever starts them

Every test process the runner starts, on Bun and on Node, sees only the settings on one list
(`scripts/test-env.mjs`), the same whether the run started in a chat, a worker, the test verb or the
merge queue:
- the user and locale (`USER`, `LOGNAME`, `LANG`, `C.UTF-8` when unset, `LC_ALL`, `TZ`, `SHELL`);
- the runner's own switches (its runtime, the tier guard, time limits, lane widths, the chat slice,
  `SOVA_FRESH`, `SOVA_REUSE_SAMPLE`);
- the switches test files read, each named there (browsers, snapshot and golden recording, extra
  output files, debug marks);
- `XDG_RUNTIME_DIR`, to integration files only;
- a `PATH` the runner builds: the stand-in `claude` and `agy`, Node's own folder, the tools `mise` pins, then
  the system folders (on macOS, Homebrew's first).

Each test file's throwaway root, which is its `TMPDIR` and holds its `HOME`, is spelled with its links
resolved on macOS (`/private/tmp/…`, `/private/var/…`; `/tmp` and `/var` are links there), as Linux's
already is, so a path a test made and the one Sova resolved are spelled alike (`scripts/test-temp-root.mjs`).
A test of how Sova treats a linked folder makes one itself.

No name that reads as a credential (a token, secret, key, password or login) is ever passed.
Everything else the caller carries is held back: a chat process's variables, credentials such as
`GH_TOKEN` or `ANTHROPIC_API_KEY`, the merge queue's bookkeeping (`SOVA_OUT`, `SOVA_MERGE_*`,
`SOVA_PORT_*`), `NODE_OPTIONS`, `CI`, `npm_config_*`, proxies, and the rest of the shell.

This changes what a test sees: before, it saw the caller's whole shell bar a chat's variables and
the variables that point Git or pi elsewhere, on the caller's own `PATH`; now it sees what the
queue's checks see, so a pass in one can stand for the other (§app.server-runtime/test-reuse). A
guard test fails when a test file reads a setting the list lacks, or the list names a credential.
A bare `bun test` or `node --test` is not a run the runner starts and gets none of this
(§app.server-runtime/test-tiers, "Only through the runner").

## §app.server-runtime/typecheck — One type check covers the server, the app, pi-config and scripts

`pnpm run typecheck`, and the type check that starts Build, run one command
(`node scripts/typecheck.mjs`): the TypeScript this checkout pins (its `node_modules`, never a
download) over two projects at once, `tsconfig.json` (`server/`, `src/`, `shared/`) and
`tsconfig.tools.json` (every `pi-config/**/*.ts` and `scripts/**/*.ts`, tests included, with the
same options), each one's output printed whole when it ends, so the two never interleave. It passes
only when both have no errors, so a type error in an extension or a script fails Build and the
landing's Typecheck (§app.merge-queue/checks); with no TypeScript installed it exits 127 and says to
install the packages. The strict check an extension's Tests line may run (claude-code's
`provider/typecheck.mjs`, which btw's line runs on `btw.ts`) uses the pinned TypeScript too: `$TSC`
when set, else the nearest `node_modules/typescript` above it, never `npx`; with neither it exits 1
and says so.

## §app.server-runtime/typecheck-reuse — The type check isn't run again on identical code

`pnpm run typecheck`, and the type check that starts Build (§app.server-runtime/typecheck), reuse a
passing check (`scripts/checked.mjs`) on the same files (as §app.server-runtime/test-reuse reads
them), command, Node, platform and installed packages, and print one line:
"node scripts/typecheck.mjs: already passed on identical code at 14:02 (feat/x's chat) and wasn't
run again (--fresh runs it)". As a merge check, Typecheck then reads Skipped with those words (§app.merge-queue/checks); inside Build the reuse
never marks Build skipped. `--fresh` or `SOVA_FRESH=1` runs it and still keeps a pass; a pass is kept
only when the checkout didn't change while it ran, and a check started from inside a test just
runs. The rest of Build always runs, since the walkthroughs and the server use what it makes.

## §app.server-runtime/migrations — Code that keeps an old place working lives in `migrations/`, grouped under the major release that clears it

Code that keeps an old place or an old shape working after a move is temporary, and lives in one
place: the top-level `migrations/` folder, one subfolder per migration (`migrations/<id>/`) holding
all of its code, and `migrations/manifest.json`, a list of `{id, what, since, clearedIn, paths}`: what
it keeps working, the version it came in, the **major release that clears it** (`clearedIn`, `x.0.0`
from `1.0.0` on: there is no 0.x major), and the files that reach it. Sova's code reaches a migration
through one small import at each place that needs it, so retiring one is deleting its subfolder, its
manifest entry and those imports.

**A migration has no removal date, and nothing stops a release over one**: no release step, release
check or test looks at a migration's age or at the version being released. The migrations grouped
under a major release are cleared in a branch that lands before it. A unit test in Sova's test run
checks only the manifest's shape: each entry whole, with no `removeIn`, its `clearedIn` a major
release after its `since`, its folder and paths there, each code file it lists naming it, every file
that imports it among its paths, and every folder under `migrations/` a listed migration. The
folder's README says how, and AGENTS.md's layout names it.

The first two come with the move of Sova's own playbooks, since 0.16.0, each grouped under 1.0.0:
`playbook-config-old-place`, which reads a project's `.sova/playbooks/{merge-queue,
release,review,request,project-setup}` while its `.sova/playbook-config/` folder is absent
(§chat.playbooks/playbook-config), and `system-playbooks-old-paths`, which reads the old folder
`<Sova repo>/playbooks/<id>/` a chat's first message names as `system-playbooks/<id>/` for the six
that moved (§chat.playbooks/system-playbooks).

## §app.server-runtime/state-files — A damaged state file is kept aside, never saved over

Sova keeps its own lists in small JSON files. This rule covers the projects list (`projects.json`,
§app.projects/registration), the seen stamps (`seen.json`, §app.overseer/seen), the web-started
chats (`web-sessions.json`), session titles (`session-titles.json`,
§app.session-list/session-titles), archive marks (`archived-sessions.json`,
§app.session-list/regions-top-and-archive), groups (`session-groups.json`,
§app.session-list/groups), tags (`session-tags.json`, §app.decisions/session-tags), aliases
(`session-aliases.json`, §app.overseer/session-names), the names Sova gives its own chats
(`sova-chat-names.json`, §app.session-list/fixed-names), profile approvals (`profile-trust.json`,
§chat.profiles/trust), the Chats folder pointer (`chat-homes.json`, §app.chat-homes/location) and
the records under each chat home's `chat/` (§app.chat-homes/layout). When Sova reads one:

| The file | What Sova does |
|---|---|
| Missing | The store starts empty, as before. |
| Readable | It is used. Entries Sova can't read inside an otherwise good file are skipped, and a copy of the file is kept as `<file>.damaged-<ms>` once, before the first save over it, so the skipped entries are never lost. |
| Damaged: not JSON, or not the shape its store keeps | It is renamed beside itself to `<file>.damaged-<ms>` (`<ms>` the time in ms since the epoch, with `-<n>` added when that name is taken), its bytes unchanged, and the store starts empty. The Chats folder pointer is the one exception: it is left in place (§app.chat-homes/location). |
| Saved by a newer Sova: a version this one doesn't know | It is left untouched and the store reads as empty meanwhile, and every save to it is refused, with that reason, until Sova is updated. The groups file is the exception: a newer Sova's is used, and its version and the fields this Sova doesn't know are saved back as found. |
| Unreadable now: no permission, a read error, too many open files, a folder at its path | It is left untouched and the store reads as empty meanwhile, and every save to it is refused, with the reason, until a later read succeeds. |

- **Never saved over.** Sova never writes an empty or rebuilt list over a damaged file. When a damaged
  file can't be renamed aside, it stays where it is and saves to it are refused as for an unreadable
  one. A file another process moved away meanwhile reads as missing.
- **Said in the server log, and only there.** Each file kept aside is logged, naming its store and
  the path of the kept copy; a file left alone (newer, unreadable, or damaged and not moved) is
  logged once per process for each reason. Nothing says so on screen, in `GET /api/health` or in any
  route. Sova doesn't remove a kept copy.
- **A refused save changes nothing.** A change you make (a title, an archive mark, a group, a tag, an
  alias, a profile approval) that can't be saved is answered with an error naming the file and why,
  Sova keeps the value it had, and the surface shows the failure as it shows any failed save. A save
  Sova makes on its own, for a chat that already exists or is being deleted, is logged instead and
  never fails what it is part of: the name or title it gives a chat it just started, the mark that a
  chat was started here, a seen stamp, a signal, a turn's outcome, the pruning of merge follow-ups,
  and the clearing of a deleted chat's archive mark, title, tags or group.
- **Saves are whole.** Every save of these files, of a chat home's `home.json` and `index.json`, of
  the server's records of a chat's workers and of the markers that resume a chat cut off by a crash
  (§app.chat-processes/crash), writes the whole file to a temporary file beside it, named for the
  process and a random suffix, then renames it over the file in one step. A crash or a second writer
  mid-save leaves the old file or the new one, whole, never a torn one; two writers never share a
  temporary file, and a failed save removes its own. The rename makes a new file, so a private file
  is written with its own mode every time. The pi-config extensions' own files (Claude Code's
  logins and leases, the mode settings for delegation, alignment and spec, the provider-limits
  files, subagent profiles) save the same way, through one shared module
  (`pi-config/extensions/state-file/`, no extension, so neither installer links it,
  §app.installer/pi-extensions),
  whose behaviour one case list checks against the server's copy.
- **The saved session list is a cache.** `session-summaries.json` (§app.session-list/saved-listing)
  holds nothing Sova can't read again from the chats, so it is the one file here never kept aside: a
  damaged copy, or one of a version this Sova doesn't know, is ignored where it lies, the list is
  built from the chats, and the next save writes over it, with no `.damaged-<ms>` copy and no refused save.
  Its saves are whole, like the others', and private to you.
- **As fast as before.** Saves are not flushed to the disk: a power cut moments after a save can lose
  that save. A new session file is linked into place whole (§app.harness/state).
