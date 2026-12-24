---
watches: ["server/runtime-choice.ts", "server/runtime-quirks.ts", "scripts/start-server.sh", "scripts/dev-server.mjs", "scripts/fetch-bun.sh", "mise.toml", "scripts/prices-update.mjs", "shared/model-prices/**"]
alsoUpdate: ["agents/server/overview.md", "docs/running-as-a-service.md", "docs/bun-quirks.md"]
---
# Server

The backend in `server/` and the contracts in `shared/`: how it runs (Bun), how it restarts, the dev
watcher, the price seed and the share listener. The pi harness boundary has its own guide,
[harness/overview.md](harness/overview.md).

## What lives here, and its docs

- `server/`: Hono (REST) + `ws` (2 WS endpoints), embeds the pi SDK. Owned by **backend**.
- `shared/protocol.ts` is the REST/WS wire contract (team coordination to change it);
  `shared/harness*.ts` is the harness contract ([harness/overview.md](harness/overview.md)).
- Docs: [docs/running-as-a-service.md](../../docs/running-as-a-service.md) (the systemd unit and
  launchd examples, the Node switch), [docs/bun-quirks.md](../../docs/bun-quirks.md) (the Bun quirk
  registry), [server/harness/pi/README.md](../../server/harness/pi/README.md) and
  [QUIRKS.md](../../server/harness/pi/QUIRKS.md). The restart rules every task follows are in
  [AGENTS.md](../../AGENTS.md#live-server-restart), with its one exception: Sova's own merge thread restarts
  the live unit after landings, once the queue is idle (`.sova/playbook-config/merge-queue/PLAYBOOK.md`; the
  path rule is `server/restart-paths.ts`).
- Spec: `§app/server-runtime`.
- The command catalogue, the `scripts/sova.mjs` command line and what extensions may add:
  [commands/overview.md](commands/overview.md).
- What the server imports from `pi-config/` and `src/`: [agents/extensions/overview.md](../extensions/overview.md)
  and [agents/frontend/overview.md](../frontend/overview.md).

## Rules and contracts

### The live unit

- `sova-runtime.service` lives in `~/.config/systemd/user/` (`Restart=always`). Its ExecStart is
  `scripts/start-server.sh` (Bun); `node --import tsx server/index.ts` on a unit not yet switched.
  Without a watcher, the process keeps the code it loaded at start.
- Chats, workers (pi or claude-code, from the spawn and team-create ops), team members and hidden chats run
  in processes of their own (§app/chat-processes) and keep running through a restart; the webapp
  reconnects. A permanent stop of the server doesn't stop them either: each exits on its own once it
  has been idle with no server for its idle time. To stop them for good (a teardown, a removed install),
  `bun scripts/stop-chats.ts [--agent-dir <dir>]` stops every chat the install's state root records,
  each as an operator stop, through the supervisor's records, never a process found by name.
- On macOS the live server is the launchd agent `sova-runtime` (`~/Library/LaunchAgents/sova-runtime.plist`,
  the launchd example in docs/running-as-a-service.md), and every restart rule holds. Its restart is
  `launchctl kickstart -k gui/$(id -u)/sova-runtime`; the `apply` verb of the adopted slot 0 runs it 3 s later
  from a process detached from the server (the Running Copies tab offers no Apply). `sova-project apply` of Sova's own slot 0 is refused. Pid and state: `launchctl print gui/$(id -u)/sova-runtime`; start time:
  `ps -o lstart= -p <pid>`; log: `~/Library/Logs/sova-runtime.log`. Each server log line starts with its UTC
  time (`server/log-time.ts`) wherever its stream isn't systemd's journal, which stamps lines itself (the fd is
  compared with `JOURNAL_STREAM`, which a child of a unit inherits).
- A server log line that can repeat many times a second (a mesh listener failing in a loop) goes through
  `server/repeat-log.ts`: written once, then once a minute with how many times it came.
- The claude-code bridge's `globalThis` singleton is a `Symbol.for` registry entry in each chat's
  process: a chat gets a bridge from new code only when it reloads onto that code.

### Dev watcher (`pnpm run dev:server`, not the live unit)

`scripts/dev-server.mjs` is the dev watcher over the server's import graph (non-test `server/**`,
`shared/**`, and the whole `pi-config/extensions/mode/` directory). It restarts the server 300 ms after
the last edit, whatever the sessions are doing: chats and workers run in processes of their own and
keep running through it. The `r` key restarts at once. `dev:server:tsx` is the plain `tsx watch`. Which `pi-config/` files the watcher does not watch (so an edit reaches the server only at
its restart): [agents/extensions/overview.md](../extensions/overview.md).

### Runtime: Bun; Node on request

The server runs on Bun (`bun server/index.ts`, Bun 1.4.4, pinned in `mise.toml`), and on Node
(`node --import tsx server/index.ts`) only when asked for. One module decides,
`server/runtime-choice.ts` (node builtins only; the launcher finds a Bun itself and runs it on that
Bun, so a start on Bun runs no `node` and a missing or broken one can't stop it).

- **See what runs:** `GET /api/health` → `runtime: {name, version, chosen}`: `name` is this process
  (`process.versions.bun`), `chosen` what the environment asked for at its start. The start log line
  names it too (`sova server on http://… (bun 1.4.4)`).
- **Asking for Node:** `SOVA_RUNTIME=node` in the environment, or `--node` as the launcher's first
  argument (it then sets `SOVA_RUNTIME=node`). Anything else = Bun. No setting file and no Settings
  picker: a `runtime.json` in the state root is ignored.
- **Who follows it:** `scripts/start-server.sh` (the launcher, also `pnpm start`; it `exec`s the
  server, so a unit's MainPID is the server), `pnpm run dev:server` (each watcher restart decides
  again), `pnpm run dev:hermetic` (`dev:hermetic:node` = the same on Node), and both test tiers
  (`pnpm test`, `pnpm test:int`, the project's test verb, the merge queue's checks and master re-runs). Helper scripts
  the server spawns follow `process.execPath`, so on Bun they run on Bun. `dev:server:tsx` is Node by
  name.
- **Bun binary:** `$SOVA_BUN` (only it), else the checkout's `.bun/bin/bun`, else the first `bun` on
  PATH that runs, else `mise which bun`. `SOVA_NODE` names the node a start on Node uses (default
  `node` on PATH). Installed copies build with their own pnpm on that Bun (`scripts/fetch-pnpm.sh`,
  `scripts/own-pnpm.sh`, `pnpm run build:install`), with no Node at all. Installed copies (install.sh, mesh-vps,
  mesh-termux) get Bun from `scripts/fetch-bun.sh`: bumping `bun` in `mise.toml` needs that release's
  checksum lines in `scripts/bun-release.txt`, or fetch-bun refuses.
- **No fallback:** Bun not found = the launcher (and the dev watcher) print
  `[runtime] bun not found: …` and exit 1; nothing starts. A Bun server that crashes at boot just fails
  (the unit's `Restart=` retries it); nothing switches to Node, nothing counts boots.
- **Switch the live unit:** set `Environment=SOVA_RUNTIME=node` (or `--node` on its ExecStart),
  `systemctl --user daemon-reload`, then restart under the AGENTS.md restart rules. An agent never
  edits the unit.
- **The live unit** runs `scripts/start-server.sh`, so it is on Bun. docs/running-as-a-service.md
  has the complete unit example (`%h` paths, the same ExecStartPre, PATH, Restart and TimeoutStopSec
  as the live unit) and the switch steps.
- **Testing a server:** in a worktree, `pnpm run dev:hermetic` (Bun) or
  `SOVA_PORT=48xx pnpm run dev:hermetic`; check `curl -s 127.0.0.1:<port>/api/health`. On Node only
  when asked: `pnpm run dev:hermetic:node`. `SOVA_BUN=/nonexistent` drives the "bun not found" error.
- **Bun quirks:** the registry is `docs/bun-quirks.md` (each quirk's Bun version, upstream issue,
  workaround, canary and repro). Workarounds live only in `server/runtime-quirks.ts`, probe the
  behaviour and never name a runtime. Every WebSocket in `server/` is built with its
  `cappedWebSocketServer` / `cappedWebSocket` (each socket holds its `maxPayload` itself, whatever
  ws does). How tests run on Bun: [agents/testing/overview.md](../testing/overview.md).
  A `mise.toml` change needs `mise trust <worktree>` again.
- **Chat processes run without Bun's GC timer:** `chatEnv` puts `BUN_GC_TIMER_DISABLE=1` in each
  chat's environment (`server/chat-runtime/gc-timer.ts`; an idle chat spent most of its CPU on that
  timer, and its memory still comes back down after a reply). The chat deletes it from its own
  environment as it boots, so the programs its tools run (tests, a hermetic server) keep the timer.
  `gc-timer.test.ts` holds the canary that the pinned Bun still names it: on a Bun bump that drops
  it, remove the setting.
- **A kept regex capture keeps its whole source string** (JSC substrings point into their source):
  code that keeps a small piece of a big string for long copies it, as `lineHead`
  (`server/harness/pi/reader.ts`) does; `server/harness/pi/reader-retention.test.ts` fails when the
  session list's scans keep whole lines again.

### Git's background cleanup

- Nothing Sova runs starts git's automatic background maintenance (`git maintenance run --auto
  --detach`), which a sandboxed command's end or a chat unit's stop cuts off partway (a killed run once
  left `multi-pack-index.lock` and grew the repo to 25 GB). Sandboxed commands and chat processes get
  `GIT_CONFIG_SYSTEM` naming a config with `maintenance.auto=false` and `gc.auto=0`; the server's own
  commits, merges and fetches carry `NO_BACKGROUND_CLEANUP` (`server/git-no-background.ts`), and its
  pushes `noBackgroundCleanupEnv()`. **Never put git config in the server's `process.env`**
  (`GIT_CONFIG_COUNT`/`GIT_CONFIG_PARAMETERS` there turn the idle git cache off), and never give
  either config file an `[include]`. `server/git-no-background.test.ts` lists any new git write in
  `server/` without the flags.
- `server/git-maintenance.ts` registers each project's repository with git's scheduled maintenance
  and starts git's timers once per machine, outside every chat and sandbox; `SOVA_GIT_MAINTENANCE=off`
  turns it off (the test runner and `dev:hermetic` set it: both share the user's real global git
  config otherwise). Spec: §app/git-cleanup.

### Prices and the share listener

- `pnpm run prices:update` regenerates the checked-in price seed `shared/model-prices/seed.json` from
  models.dev and prints the changes and any unpriced model (`--from <api.json>` offline, `--check`
  writes nothing). Aliases are hand-kept in `shared/model-prices/aliases.json`. Servers keep their own
  price history in `<state root>/model-prices.json`: the usage helper (`server/usage-helper/`) pulls
  models.dev every 6 hours and on Refresh Prices, a pull only adds dated periods, and the seed is
  copied there only when the file is missing; `SOVA_PRICES_FETCH=off` stops pulling.
- The share listener serves the share page (`/h/`, `/i/`, `/h/assets/`) from `dist-share/`
  (`vite build --mode share`); `SOVA_SHARE_DIST=<dir>` names another build, read per request (tests
  point it at a stub page). With no built page it answers 503.

### The stall recorder

`server/stall-recorder*.ts` keeps the record of a long stall or a memory spike, for afterwards. It
starts first (`server/stall-recorder-boot.ts` is `server/index.ts`'s first import after the log's clock,
`server/log-time-boot.ts`, so it may import nothing heavy) and writes `<state root>/stalls/stalls.jsonl`, 1 MiB then rotated to `stalls.1.jsonl`;
`/api/monitor`'s `stalls` is its last few records in a line each.

- **Nothing on a stalled main thread runs**, so what must be seen during a stall is a thread's job
  (`stall-recorder-worker.ts`, the log's writer) or already in shared memory (the board in
  `stall-recorder-core.ts`, written with plain Int32 stores). The main thread only beats once a
  second and answers afterwards.
- **Stacks reach the log when a stall ends.** They come from JSC's sampling profiler at 10 Hz, which
  only the main thread can read: a process killed inside a stall leaves the board and the watchdog's
  /proc readings instead. It is the sampler behind `bun --cpu-prof`, whose unread buffer took a live
  run to 60 GB: this one is drained every 30 s and stops itself at the second memory rung, starting again only once
  the watchdog's ladder re-arms (memory under three quarters of the first rung for 10 minutes). **Never
  raise its rate or stop its drain.** One sampler per process: `--cpu-prof`, `--inspect` and
  `BUN_INSPECT` keep it for themselves, and the recorder runs without stacks.
- **A name on the board is a route pattern or fixed text**, never a value from a request, session
  or file. `opTrack("name", fn)` names an operation; `opNote(name, bytes)` a large read or frame;
  `stallGauge(name, read)` a count read on the monitor's tick. Each is cheap and can't throw.
- **The memory ladder weighs RSS, and on macOS under Bun the physical footprint** (`server/phys-footprint.ts`:
  libSystem's `proc_pid_rusage` through `bun:ffi`, read by the watchdog), which counts what macOS compressed or
  swapped out of the process; RSS leaves that out, so a Mac short of memory read 2 GB of RSS for an 11 GB server.
  Where the footprint can't be read (Node, or a first read that fails) the ladder keeps RSS.
- `SOVA_STALL_RECORDER=off` turns it off, `SOVA_STALL_STACKS=off` keeps it without the sampler.
- The watcher follows imports, and `stall-recorder-worker.ts` is loaded by URL: the dev watcher
  doesn't restart on an edit to it alone.

### The idle read-out (`server/idle-readout*.ts`)

`GET /api/monitor/idle` answers what the server did while nobody asked, in counts since its start (never reset:
read twice, take the difference): list builds and their causes, store bumps by kind and source line, the feed's
diffs, every child process (by program, git/systemctl subcommand and the source lines that started it), bytes by
named reader, and how often each named periodic pass did work. Read-only, counts only, no chat content; this
machine's own door only (`classifyRequest`: `never`), no screen, no catalogue entry.

- Child processes are counted with no help from the caller: `installSpawnCounter` (index.ts) wraps `Bun.spawn` and
  `Bun.spawnSync`, which every `node:child_process` call reaches on Bun. `Bun.$` is not counted.
- A periodic pass that did work calls `noteTimerWork("<name>")`; a named read `noteRead("<name>", bytes)`. Names are
  string literals (`FixedName`), fixed text as on the stall recorder's board. pi-config code counts through
  `globalThis[Symbol.for("sova.idle-readout.v1")]`, a no-op in a chat's process.
- An idle timer's period goes through `idlePeriod(ms)`: the test knob `SOVA_IDLE_TICK_SCALE` shortens it for the
  standing idle check (`server/idle-zero.integration.test.ts`, testing guide). Keep a new or reworked idle timer's
  period through it.
- Measuring: `node scripts/idle-measure.mjs` (a hermetic server on `scripts/idle-fixture.mjs`'s synthetic history;
  CPU from /proc and the counters that moved, with no client, one feed client and one browser tab).

### The list's read threads (`server/session-scan*.ts`)

The session list reads each changed file in one pass (`session-scan.ts` `scanFile`: head, tail window,
outline, align and worker marks), on a small pool of threads (`session-scan-pool.ts`; half the cores, 1
to 4; `SOVA_LIST_SCAN_WORKERS=<n>`, `0` keeps every read on the main thread). Files under 64 KB, and
grown files whose align scan holds stored entries, are read on the main thread; a thread that can't
start or fails hands its reads to the main thread. `session-scan.ts` and what it imports stay pure (no
state root, no stores: kept preview labels come in with the job). Its records must stay the old passes'
byte for byte: `session-scan.test.ts` holds it to `session-scan.legacy.test.helper.ts`.
- `session-scan-worker.ts` is loaded by URL, like the stall recorder's: restart the dev server by hand
  after an edit to it alone.

### State files (`server/state-file.ts`)

The server's saved state files (lists, marks, registries, records under the state root) are read and
written through `server/state-file.ts` (node built-ins only). New code uses it; never a hand-rolled
temp + rename, and never a fixed temp name such as `${file}.tmp` (two writers collide on it, and a
crash's leftover blocks the next write).

- **Read with `readStore(file, parse, {label})`.** `parse` gets the parsed JSON and judges its shape:
  `{ok:true, value, dropped?}`, `{ok:false, why}` (damaged) or `{ok:false, why, newer:true}` (a version
  this code doesn't know). The outcomes: missing → start empty; ok → use it; damaged (not JSON, or the
  wrong shape) → the file is renamed aside to `<file>.damaged-<ms>`, logged once, and the store starts
  fresh; newer, or unreadable now (EACCES, EIO, a folder at the path) → left untouched, and writes to it
  throw `StoreBlockedError` until a later read succeeds. A file with entries skipped (`dropped`) is
  copied aside once, before the first write over it. `quarantine:false` leaves a damaged file in place
  and refuses writes (the Chats folder pointer). The refusals are per process (`storeBlocked(file)`).
- **Never write an empty store over a file the read refused**: assign the store's memory only after its
  write returns, and let a `StoreBlockedError` reach the route (its error answer, with the error's sentence), not a silent
  default.
- **Write with `writeStoreAtomic` / `writeJsonStore`**: a temp `<file>.<pid>.<8 hex>.tmp` beside the
  target, then a rename. No fsync (`durable: true` exists; nothing passes it). The rename puts a new file
  in place, so the old mode isn't kept: a private file passes `mode: 0o600` on every write.
- **Create a file that must not exist yet with `createFileExclusive`** (new session files): a dot-named
  temp in the same folder, hard-linked into place, EEXIST when the target exists; a crash leaves no torn
  target. Where links are refused it falls back to an exclusive create.
- A file kept aside is reported in the server log only (`[state] <label>: …`): no screen, route or
  health field shows it.
- `pi-config/extensions/state-file/state-file.ts` is the write half's copy for extensions (pi-config
  imports nothing from Sova). `pi-config/extensions/state-file/parity-cases.json` is the behaviour both
  copies must share, run by `parity.ts` from both copies' tests; change the two together.
- Tests inject a file-system failure with `setStateFileIoForTest` and forget the per-process memory with
  `resetStateFileForTest`.

### Mesh areas (§mesh/compatibility)

- `shared/wire-areas.ts` and `.json` hold one version number per area. Hosts match on an area only when
  the numbers are equal: no oldest supported version, no translating down. `hostState` is the one
  reading of a host, for a page (its bundled numbers) and for a host's own acts (its running numbers,
  `hostReading` in `server/mesh/hello.ts`); never re-derive it.
- `state: "up"` no longer means usable: a host that lists areas is `up` whatever its numbers. Anything
  that acts on a peer goes through `hostReading`, or `areasForbid` when a host that lists none must
  stay as it was (`server/mesh/hello.ts`).
- A writing route (`WRITING_ROUTES`, `server/wire-gate.ts`) refuses a number other than this host's.
  Whatever the server runs states its own: `peerFetch` and the in-process `statingOwnNumber` stamp it,
  and `scripts/sova.mjs` too. A new in-process caller of a writing route goes through those, or it is
  refused the day writing passes version 1.
- The ratchet (`shared/wire-areas.test.ts`, `server/testing/wire-shape.ts`) holds each area's root
  types against its recorded shape and fails with instructions. Declare the change: a `compatible`
  entry with its shape and a note, or a raised `version` with the old format's code removed and the
  area's saved samples (`src/lib/wire-samples/`) replaced. A new type on an area goes in `AREA_ROOTS`.

## When you change X, also update Y

| You change | Also |
| --- | --- |
| `server/runtime-choice.ts`, `scripts/start-server.sh`, the unit's shape | docs/running-as-a-service.md; this guide; `§app.server-runtime/*` through a spec draft |
| a Bun workaround (`server/runtime-quirks.ts`) | its row in docs/bun-quirks.md (version, issue, canary, repro) |
| `bun` in `mise.toml` | `scripts/bun-release.txt` checksum lines; `mise trust <worktree>` |
| `scripts/dev-server.mjs` watch set | this guide's watcher paragraph and the extensions guide's "not watched" list |
| `server/state-file.ts`'s write half (temp naming, mode, durable, failure cleanup) | `pi-config/extensions/state-file/state-file.ts` the same way, and a case in its `parity-cases.json` |
| what development mode accepts, starts or reloads (`server/extension-dev.ts`, `server/extension-loader.ts`, `server/extension-program.ts`), the `extension_dev` tool (`server/extension-dev-tool.ts`), or the picture script it names (`scripts/look.mjs`); an accepted edit carries the extension's modes as an approved update does (`acceptNow`: `writeApproval`, `cantApprove`), and a mode's call waits for it (`server/modes/extension-modes.ts` `ownerStateForCall`) | docs/customization.md "Developing one"; `pi-config/extensions/mode/create/extensions.md` (what Create tells the AI); `§app.extensions/dev-mode` and `§app.extensions/dev-tool` through a spec draft |
| `shared/protocol.ts` | coordinate with the frontend first; `shared/wire-v1.ts` if v1 frames are affected |
| a type an area covers (`AREA_ROOTS` in `server/testing/wire-shape.ts`) | declare it in `shared/wire-areas.json` as compatible or breaking; a breaking one replaces `src/lib/wire-samples/` |
| anything in `server/**` or `shared/**` | say the live server needs a restart (AGENTS.md); the merge thread does it after the landing |
| a new runtime import of a `src/` file from `server/` or `shared/` | add it to `SERVER_SRC_IMPORTS` in `server/restart-paths.ts` (`restart-paths.test.ts` fails until you do) and to the frontend guide's list |

While working: `pnpm test` constantly, `pnpm test:int --changed` before asking to land, `pnpm run
typecheck`. Landing (the merge queue) runs both tiers in full.
