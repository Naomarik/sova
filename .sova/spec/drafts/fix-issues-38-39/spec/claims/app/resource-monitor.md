# §app/resource-monitor — Resource monitor
> Part of the Sova design spec · [overview](../design/overview.md)

What this server and everything it started are costing the machine, right now and over the last
hour, **charged to the session and worker that started it**. A load spike is only worth measuring
if it can be traced to a session afterwards, so attribution is the point of the surface, not a
detail of it: every process a Sova session or worker starts — pi workers (a Claude Code worker
included), the Claude Code provider process, and their tool children such as a JVM test REPL, `tsc`,
`vite` or a test run — counts against that worker and its session.

It is **read-only**. Its only actions are **Open Session** links; it never stops a worker or
archives a session. It opens like Settings (§app/settings-dialog): a modal with no route and no URL,
from its own button in the sidebar foot. Data shapes are `MonitorSnapshot` and `MonitorHistory` in
`shared/protocol.ts`, served by `GET /api/monitor` and `GET /api/monitor/history`.

The monitor must not become the load it measures: it runs all the time, so its own cost has a
budget (§app.resource-monitor/lightness-budget), and cosmetic parts are cut before attribution ever
is.

## §app.resource-monitor/entry-button — The entry button

```html
<!-- the sidebar foot's Usage row (§app.insights/sidebar-foot) -->
<div class="sidebar-foot-row">
  <a class="list-row list-row-interactive insights-row sidebar-foot-link" href="#/usage" …>…usage-coin… glance</a>
  <button type="button" class="button button-icon sidebar-settings"
          title="Resource monitor" aria-label="Resource monitor">
    <span class="icon icon-sm" style="--icon: url(/icons/activity.svg)" aria-hidden="true"></span>
  </button>
</div>
```

- **Where.** At the right end of the sidebar foot's Usage row, **directly above the Settings gear**,
  in the same column: the same markup and the same class as the gear (`.button.button-icon.sidebar-settings`),
  so both are 44 × 44 with the same margin and right edge, in both themes. Its glyph is
  `activity.svg`, a pulse line (§design.ground-rules/icons).
- **Collapsed.** The spine carries the same button as a `.spine-item` right after the Usage link
  (§app.session-list/spine), so the monitor is reachable with the sessions pane collapsed.
- **What it does.** Opens the monitor modal. Which is open lives in a module signal in
  `src/lib/monitor-nav.ts` (`openMonitor` / `closeMonitor` / `monitorOpen`), rendered through a
  `Portal` in `App.tsx` beside Settings — no route, no hash, nothing in history.
- **Label.** "Resource monitor" in both `title` and `aria-label`; the button carries no count, dot
  or color. The screen says the numbers.

## §app.resource-monitor/sampling-and-history — Sampling and history

- **Always sampling.** The server samples in the background from startup, **whether or not the
  modal is open**. A spike that has passed before anyone looks is exactly the case the monitor
  exists for.
- **Tick.** Every **5s**. A tick that finds the previous one still running is **skipped**, never
  queued; the skip count is reported (`sampler.skipped`).
- **Ring.** The last **1 hour** of ticks (720) in memory, as compact numeric records: the totals,
  Sova's memory with its four parts (§app.resource-monitor/attribution), each session's and
  worker's CPU% and memory, and the **top 5 processes by CPU** in that tick. A
  process's label (its short command) is stored once per process, not per tick. The ring stays
  near **2 MB**.
- **On disk.** Every **30s** one line is appended to `<stateRoot>/monitor/YYYY-MM-DD.jsonl`:
  the window's mean and maximum CPU, its maximum memory, the per-session and per-worker rollups,
  and the window's top processes, attributed. Sova's memory is the window's highest, and its four
  parts are all taken from **the tick where it peaked**, so they always add up to it. Lines are
  version 2. Version-1 lines, written before memory meant each process's own memory, still give
  their CPU, but they carry no Sova memory, so the memory line never draws from them. So a spike survives a server restart or crash.
  When the server stops (SIGTERM, SIGINT or exit), the 30s window in progress is written at once,
  best effort, so a restart loses at most what that last write missed. Files older than **3 days** are deleted at startup and once a day. Nothing is ever written into
  a session file or a live record.
- **Serving.** `GET /api/monitor` returns the latest `MonitorSnapshot`, with the stall recorder's
  state and latest records in `stalls` (§app.resource-monitor/stall-recorder). `GET
  /api/monitor/history?since=<ms>&res=5s|30s` returns points since then: `5s` from the ring, `30s`
  from the disk log, with the labels for every group once in `groups`.
- **Client polling.** The modal polls `GET /api/monitor` every 5s **only while it is open**, and
  stops on close. There is no WebSocket for it.
- **Units.** CPU% is of **one core** (100 = one core busy), averaged over the tick. Memory is
  **each process's own memory**: on Linux its private resident memory (`RssAnon`, from
  `/proc/<pid>/statm`: resident less shared pages), so program code that processes share (Bun's,
  the Claude Code binary's) is counted in none of them; on macOS its resident memory (RSS), which
  counts shared code in every process and so runs high. Swap is `VmSwap`. A snapshot's processes
  also keep their RSS (`rssBytes`) beside it (`privBytes`); a history point's group, worker and
  process memory is own memory when the point carries Sova's memory, RSS before.

## §app.resource-monitor/attribution — Attribution

A server-orchestrated tour's recording controller and browser process tree are explicitly charged to the requesting session and worker (§app.tours/resources), rather than appearing as an unnamed server task. Their attribution survives the server launching them on the chat's behalf.

Who is burning the machine is the question; every number on the screen is charged to someone, or
says that it isn't.

- **Subtree CPU.** A worker's (or session's) CPU is the sum of `utime + stime + cutime + cstime`
  over its **live descendants**, differenced tick to tick and **clamped at 0**. A child that lived
  for 3 seconds between two ticks still counts, through its parent's `cutime`/`cstime`, and nothing
  is counted twice.
- **Joins, strongest first** (`MonitorVia`). Exact: the subagents runtime's own worker pid,
  published in process on the `subagents:workers-snapshot` event and **never written to disk**
  (`worker-pid`); a `claude --resume` / `--session-id` uuid — a worker's session id, or a hosted
  session's Claude Code provider (`session-id`); a
  team member's env (`PI_SUBAGENTS_TEAM_MEMBER`, on the member and everything it starts; `team-env`); the environment the agent itself puts on its tool
  children — pi's bash tool sets `PI_SESSION_FILE`, Claude Code sets `CLAUDE_CODE_SESSION_ID` and
  `CLAUDE_PID` — read once per process, ignoring values the server inherited itself (`env`); anything below a charged process
  (`descendant`); and **sid memory** — a session id seen under a charged process keeps its owner
  after the process is backgrounded, `nohup`'d, `setsid`'d or reparented (`sid`).
- **Hosted sessions** run inside the server, so their bash tools are the server's own children.
  The tool's `PI_SESSION_FILE` charges them, and everything they start, to their session exactly.
  Two matches are **heuristics**, and the screen labels them as such: CPU of server children that
  exited between two ticks (seen only through the server's `cutime`), charged to the one hosted
  session that was running a tool in that window, else to nobody (`exited-tools`); and a process
  whose cwd lies in exactly one hosted session's cwd (`cwd`).
- **A chat in a process of its own** (§app/chat-processes) is not under the server. It is measured
  all the same: a chat in a unit of its own with that unit's whole cgroup, so what it started and
  then lost (a `setsid`'d, reparented dev server) is still its; a chat in a detached session
  (no unit) with its process tree. What it measures is charged to its session through that
  process's pid (`descendant`), never counted as escaped from the server's unit, and its workers,
  title and tool activity come from what the chat process reports to the server. A **worker's or
  hidden chat's** process is charged to its parent session as that worker, never as a session of
  its own: the process itself by its pid (`worker-pid`), its Claude Code CLI by the chat's provider
  session ids (`session-id`), the rest of its unit or tree through it (`descendant`), and a process
  carrying its session file by that (`env`). The `cwd` heuristic never matches a worker's chat.
- **A background job** (§app/background-jobs) has left its chat's unit, so it is measured with its
  job unit's whole cgroup and charged through the job's record (`descendant`) to the chat that left
  it, as that worker of its parent session when a worker did, whether or not that chat is running.
  It is never counted as escaped or unattributed, and it falls under Tools and work. Running jobs
  are listed from what Sova follows (else re-read at most every 10 s); a job's processes, every tick.
- **The merge queue's checks** (§app.load-priority/checks) run outside the server's unit while the
  agents' CPU ceiling is on, in `sova-checks.slice`. While the ceiling is on, on a server that can
  place them there, that slice's whole cgroup, the scopes under it included, is measured every
  tick as a group of its own, **Merge queue checks**, charged to no session and never counted as
  escaped or unattributed; its processes fall under Tools and work.
- **Sova's memory, four ways.** Every measured process falls in exactly one part, so the four
  add up to Sova's memory (`memory.total`): **Backend**, the server and its usage helper (the
  server's long-lived child running `server/usage-helper/main.ts`, which is never Not attributed);
  **Sova runtime**, each chat's own process (the pid its chat reports, else a process running
  `server/chat-runtime/main.ts`); **Claude Code**, each Claude Code CLI; and **Tools and work**,
  everything else measured (a session's or worker's tools, escaped and unattributed processes).
  Each session splits its own processes the same way (`runtimeBytes`, `wrappedBytes`,
  `toolsBytes`), and each worker its subtree; a session's parts plus its workers make its memory.
- **A worker row** shows its **whole subtree's** CPU% and memory, and opens to its heaviest
  descendants by short command (`java … clojure.main`).
- **What is left over is named, not dropped.** `unownedWorkers` are worker-looking children of the
  server (a Claude Code CLI) that no join tied to a session; `unattributed` are server descendants charged to nobody (an esbuild, a git probe); and,
  under a systemd unit, `escaped` are the unit's processes no longer under the server (a
  Playwright browser, a dev server, a benchmark run; a chat's own unit is not the server's, so
  nothing in it is escaped), each charged by sid memory or cwd where that
  can say.
- **The limits are said.** Short-lived processes are visible only through their parent's CPU,
  never by name, unless a tick caught them alive; a process reaped by the subreaper after it
  escaped is lost; the Overseer, baton and project-overseer runtimes carry only their own inline
  extension (§app.baton/goal-and-loadout), so their workers are matched without `worker-pid`, by
  the other joins; a remote-target session's tools run on the target and only the local ssh,
  claude and pi cost is seen; a mesh peer is a separate server with its own monitor.

## §app.resource-monitor/screen — The screen

A `.scrim` plus `.modal.modal-wide` (§design/deviations's Settings precedent) with `role="dialog"`,
`aria-modal="true"` and focus trapped (`trapFocus`), closed by Esc, the scrim, or its Close
button, focus returning to the opener. Under 768px the same markup is a sheet with its grip.

- **Head.** The title "Resource monitor", what is measured ("Sova's server and its chats", or
  "Sova's server and its chats, process trees only" outside a unit, or "This server's own numbers
  only" where nothing can list processes), and the time of the reading in
  mono, 24-hour: "as of `14:06:05`".
- **Meters, number first** (§design/ground-rules, never a bar alone): load against cores,
  **Sova memory** — the server, its helper, every chat and everything they wrap and start, each
  process's own memory (§app.resource-monitor/sampling-and-history), against total RAM, its
  context line the RAM still available — swap (a ghost meter saying so when the machine has none;
  absent on macOS, which reports no per-process swap), CPU pressure, and the server's event-loop
  p99. Where no process can be listed, the memory meter is the server's own ("Server memory").
  While a merge queue step holds the agents back (§app.load-priority/checks), a muted line under
  the meters says so, the same line the Merge Queue's checking row shows (§app.merge-queue/view):
  "Agents may use at most K cores while this runs.", K being the cores the hold leaves the agents,
  three quarters of the agents' CPU limit, exactly ("21 cores" for 28, "0.75 cores" for 1). It
  comes and goes with the readings: the first one after the hold is lifted has none. With the limit
  off, or where it can't apply, no line shows.
- **Sova memory, split.** Under the meters, one row of four figures that add up to Sova memory:
  **Backend** ("server and helper"), **Sova runtime** ("3 chats"), **Claude Code** ("2 CLIs") and
  **Tools and work**.
- **One strip chart** of the last hour: plain inline SVG, no animation, no chart library. CPU is
  stacked by session in neutral steps, never hue — the legend and the table carry the names — and
  memory is one dashed line, Sova memory, drawn only from readings that carry it (older readings
  counted memory another way, so the line starts where they end rather than showing a false
  drop). The reading beside the title names Sova memory and its four parts for the moment shown.
  Pressing or dragging picks a moment; the arrow keys step through
  ticks, Home and End jump to the ends. A picked moment re-draws the table as that tick ("At
  `14:06:05`", with **Back to Now**).
- **Sessions → workers table.** One table whose rows add up to the total. First **Backend**,
  "the Sova server and its helper", opening to **Sova server** ("web app, sessions, monitor") and
  **Usage helper** ("prices and usage"). Then each session with its totals, its backend as its
  caption ("Claude Code", or "pi model · nothing wrapped") and an **Open Session** link opening
  the chat (the Overseer's opens its page, §app.overseer/ways-in), the row opening to
  its parts: **Sova runtime** ("this chat's own process"), **Claude Code** ("the wrapped CLI";
  absent for a pi-model chat, whose caption already says nothing is wrapped), **Tools** (its
  process count, expanding to its heaviest tools), then its workers — backend, status, how long
  idle, process count, CPU%, memory, swap, and the same split in its caption ("runtime 120 MB ·
  Claude Code 150 MB") — each expanding to its heaviest descendants. After the sessions come
  **Workers of no known session**, **Merge queue checks** ("under the agents' CPU limit", while any
  runs there, §app.resource-monitor/attribution), **Escaped processes** (under a unit: each with who it is
  charged to, how, and its cwd) and **Not attributed**. A picked moment shows each group's total
  as that tick recorded it, without the parts. Idle workers are summed above the table ("2 idle workers hold 600 MB; 2
  working."). A heuristic match carries a **Guess** chip, its reason in the chip's title. Under
  520px of table the Swap column goes, rather than stacking the rows: the session → worker →
  process indent is the information.
- **Names.** One of Sova's own chats (an overseer, a merge thread or reviewer, a release chat, a
  gathering session) is always named by its fixed name (§app.session-list/fixed-names): "Overseer",
  "Overseer · {project}" and so on, in the table, the chart's legend and the chart's history alike,
  history saved before the name was fixed included (relabelled when shown). Otherwise the
  client names a session as the sidebar does, from the session list the app already holds, by path; then by the
  snapshot's `title` — Sova's in-memory display title, renames included, with no I/O per tick (else
  pi's own session name). History keeps the label of a session that has since exited or been
  archived; then "Untitled session in {folder}". A file name or path is never a label. Legend names stop at 32ch with an ellipsis, the full name in their `title`.
- **Transient work in this window.** Processes that were among a tick's busiest and aren't running
  now, attributed, with their peak CPU and when last seen; repeated runs of one command by one
  owner fold into one row ("`vite build` ×8").
- **What this can't see.** The snapshot's `notes`, as a short list, including how memory is
  counted: "Memory is each process's own memory. Program code that processes share is not counted
  per process." (on macOS: resident memory, which counts shared code in each process, so the
  numbers run high).
- **This tab.** Where the browser exposes `performance.memory` (Chrome), one client-only line with
  this tab's JS heap; elsewhere the line is absent, not zero.
- **Footer.** The sampler's own cost in small type: "Sampling every 5s · last tick 2.1 ms ·
  average 1.8 ms · 142 processes".
- **Only while open** does the screen poll (§app.resource-monitor/sampling-and-history), and not
  while the tab is hidden.

## §app.resource-monitor/platform-fallback — Platform fallback

- **Under a systemd unit** (`/proc/self/cgroup` ends in `.service` **and** the server is the
  unit's main process: its `SYSTEMD_EXEC_PID` is its own pid and its parent is the systemd
  manager; `scope: "unit"`): the whole
  cgroup is measured, with the unit's own counters (CPU, `memory.current` split into anon, file
  and shmem, peak, swap, OOM kills, pressure) and the **Escaped** section.
- **Anywhere else on Linux** (`scope: "tree"`, e.g. dev or hermetic servers, including one
  started or backgrounded from a shell inside the live unit, which inherits the unit's cgroup
  without being its main process): only the server's
  process tree is measured; the unit panel is absent and the screen says the numbers cover this
  server's process tree only.
- **macOS** (`scope: "ps"`): no `/proc`, so each tick runs one `ps -A -o pid=,ppid=,rss=,time=`,
  and a process's command is read once, with `ps`, when it first appears. The server's process
  tree and each chat's tree are measured and charged as on Linux by pids and commands (no
  environment joins, no units, so nothing is escaped), with Sova memory and its four parts.
  Memory is **resident memory**, which counts program code that processes share in each of them,
  so the numbers run high; the screen and the notes say so. CPU comes from each process's
  cumulative CPU time; there is no per-process swap.
- **No `/proc` and no `ps`** (`scope: "none"`, neither Linux nor macOS): only the server's own
  Node numbers (memory, heap, event-loop delay, load average where the OS has one); the screen
  says process details need Linux or macOS.
- Each limit a snapshot has is also listed in its `notes`.

## §app.resource-monitor/lightness-budget — Lightness budget

"Should not cause any additional strain on resources."

- **Per tick, only cheap reads:** `/proc/<pid>/stat` and `/proc/<pid>/statm` (own memory) for
  the measured processes, read together in the same batch, plus a few cgroup,
  pressure and loadavg files, and each chat process's unit's `cgroup.procs` (its cgroup path read
  once per process). **Never** `smaps` or PSS. In tree scope each tick follows each
  process's main-thread `children` file, and every 30s every thread's, for children forked off
  the main thread.
- **Nothing is read twice that needn't be.** Processes are keyed by `(pid, starttime)`. A new pid
  waits one tick before its first `stat`: if it exits meanwhile its CPU reaches its parent's
  `cutime` and is charged there, and if it lives its first read counts its whole life — only the
  **name** of a process that lives under about one tick is lost. argv and environment are read
  once per process, on its second sighting, and at once only for the server's direct children,
  escaped processes and the tick's top 10 by CPU. `cwd` is read once, only for an unowned process
  that outlived a tick. A process idle for two reads is re-read every 6th tick, staggered; what it
  spent meanwhile lands at its next read, so totals stay exact and only the moment an idle
  process wakes is coarser. `VmSwap` is read only while the host has swap in use, and then at most
  every 30s per process.
- **On macOS** a tick spawns one `ps` for the whole process table (asynchronous: the event loop
  never waits on it), and one more only when new processes need their command read. Measured on
  a Mac with about 775 processes: `ps` takes about 10 ms of wall time and almost no CPU, and the
  sampler's own share of a tick averages about 2.4 ms.
- **The event loop never waits long:** `stat`, `statm` and `status` reads are synchronous into one reused
  buffer, in batches of 48 that yield between them. Reads that can hang on a stuck process (argv,
  environment, `cwd`) are asynchronous. The event-loop delay is sampled at 200 ms resolution: by the runtime's histogram where it measures
  whole timer intervals, else by a timer-drift sampler (§app.server-runtime/quirks). Which one is
  decided once, at start: a 10 ms histogram's first 20 samples, waited for up to 10 s, measure whole
  intervals only if the quickest of them is at least half the interval, so a busy machine at start
  can't pass a histogram that measures only lateness, which would read every delay under 200 ms as
  0. Until it answers, and where it has no answer by then, the drift sampler is used.
- **The stall recorder runs under this budget too** (§app.resource-monitor/stall-recorder). On the
  main thread it costs a beat a second and a JS sampler at 10 Hz, emptied every 30 s; its log and
  `/proc` reads are on a thread of its own, but for the one `exit` line, and it reads no `smaps` or
  PSS either. Its one long wait
  is on purpose: answering a memory rung, it walks the JS heap on the main thread, 320 ms on an
  800 MB heap, and only at 4 GiB of heap or less, so by that rate at most about 1.6 s per rung.
  **Measured, idle, on a hermetic server** (3 interleaved pairs of 40 s windows): the main thread
  +0.19 ms/s, 0.02% of one core, within the spread of the runs without it, the watchdog thread
  0.44–0.52 ms/s, the sampler's thread 0.2 ms/s, and about 5 MB more RSS. In a bare process, with
  nothing else running, all of it adds about 1.35 ms/s: a worker also doubles the runtime's
  HeapHelper. A sample costs 26 µs; under load the throughput cost didn't resolve above the noise,
  so that figure, 0.31 ms/s, is the bound. The sampler has run for minutes, never days.
- **Measured cost:** at 131 processes, an average tick of **3.6–4.0 ms**, and the whole server
  at **~0.12% ± 0.03 of one core** over an idle baseline, across 6 runs. Own memory (the `statm`
  read) adds about **0.3 ms a tick at 180 processes** (≈2 µs a process, fewer for idle ones),
  about 0.007% of one core: over the real `/proc`, 6 interleaved runs against the code before it
  moved the average tick from 2.8–4.1 ms to 3.8–4.3 ms at 107–197 processes on a loaded host. The tick stays at 5s; if
  the cost ever has to fall, a 10s tick is the lever, before anything else is cut. The snapshot
  reports the sampler's own cost (`sampler.lastTickMs`, `avgTickMs`), and the screen shows it.
- **Client:** no polling while the modal is closed; no new dependency anywhere.
- **When the budget is tight, cosmetic features are cut first — never attribution.**

## §app.resource-monitor/stall-recorder — The stall recorder

Nothing on a stalled main thread can run, the monitor's own tick included
(§app.resource-monitor/sampling-and-history), so the server keeps a record of a long stall or a
memory spike from a thread of its own, for reading afterwards. It starts with the server's process,
before the server's other modules run, and covers that process only, never a chat's. A stall while
those modules load is recorded too, and can have no stacks: the sampler starts asynchronously.

- **A stall** is a once-a-second beat that comes **2 s or more past its time**: 3 s or more between
  beats. The watchdog also looks once a second, so it sees a stall live about 3 to 4 s after the
  last beat and writes `stall-open` then, while the stall is still happening, with what the main
  thread had in flight and recently finished, the last heap figures and the gauges. `stall-progress`
  follows at each doubling of the hold. `stall` closes it, with the bounds (`atLeastMs`, `atMostMs`);
  if the main thread never reports the end, the watchdog closes it from what it saw.
- **What only a watched stall has.** The operations, RSS trail, CPU per thread and, on Linux, how
  the main thread spent the time (`class`: `spinning`, `starved` or `blocked`) come from the
  watchdog. A stall that ends before it looks gets a `stall` line from the main thread alone:
  bounds, memory after and stacks. Where there is no `/proc` the watchdog has the board and RSS,
  and on macOS the footprint.
- **Stacks** are the commonest JS stacks of the stall, from the runtime's sampler at 10 Hz where the
  runtime has one, and they reach the log **only after the stall ends**: only the main thread can
  read them.
- **A memory rung** is the process's memory reaching **3 GiB, then each doubling** (6, 12, 24, 48
  GiB and on), read once a second. That memory is RSS, except on macOS under Bun, where it is the
  process's footprint, the figure Activity Monitor shows as Memory: what it holds in RAM plus what
  macOS compressed or swapped out of it, so a server squeezed for memory still crosses its rungs.
  Wherever the footprint can't be read it is RSS: for the whole run when the server starts under
  Node or its first read fails (the `boot` line's `memoryFigure` says `footprint` or `rss`); a
  read that fails on one tick keeps the last footprint read. One `memory`
  line names the rung with the climb behind it, and the main thread answers with `memory-detail`:
  its heap, object types and stacks, when it is free to. Memory jumping several rungs at once
  writes one line, naming the highest crossed; the ladder starts over when it is under 2.25 GiB at
  least 10 minutes after the last crossing. At 3 GiB or more, `mem` follows each 5% move, at most
  one per 5 s. `memory` and `mem` lines carry both readings (`rssBytes`, and `footprintBytes` where
  one was read); a stall's own figures and trail stay RSS.
- **Also on the log:** `boot`, `head` (the commit), `hour` (one line per hour of uptime: beat
  lateness p50, p99 and max, stalls, peak RSS, and the footprint's peak where one was read),
  `shutdown` when the server's shutdown begins, and `exit`, the process's last line, which the
  main thread writes itself.
- **The log is capped.** `<stateRoot>/stalls/stalls.jsonl` stops at **1 MiB** and moves to
  `stalls.1.jsonl`, replacing the older one, so about 2 MiB at most; only a final `exit` line can
  sit past 1 MiB, until the next write moves the file. A line stops at **32 KiB**:
  over that it gives up its long lists and says `truncated`, and one that still doesn't fit is left
  out. On the board, 64 operations in flight (more are counted), 128 recent, 32 gauges and 1024 names.
- **It holds no session content, secrets or file bodies**, only names, sizes, counts, durations and
  times: route patterns, never URLs; fixed operation names; function names with a source path cut
  at `server/`, `shared/`, `src/`, `pi-config/` or `node_modules/`, else to its file name; thread
  names; kernel state and wait names; flag and variable names, never their values.
- **Reading it.** From the monitor's first sample, `GET /api/monitor`'s `stalls` gives `state` (`on`,
  `off` or `failed`) and `recent`, the latest 8 `stall`, `stall-open` and `memory` records in a line
  each; the log holds the detail.
  After a restart `recent` comes from the end of the newest file, and a `stall-open` with no close
  from another pid reads `unfinished`. No screen draws it.
- **Turning it off.** `SOVA_STALL_RECORDER=off` starts nothing and `stalls.state` is `off`.
  `SOVA_STALL_STACKS=off` keeps the record without the sampler, so without stacks, heap walk or
  object types. A process started with `--cpu-prof`, `--heap-prof`, `--inspect` or `BUN_INSPECT`
  gets the same: there is one sampler per process, and the profiler keeps it. One attached later
  isn't noticed.
- **The sampler stands down.** It stops when the main thread answers a `memory` line naming 6 GiB
  or more, so memory jumping past 6 GiB from under 3 GiB stops it at once. A stall still delays that
  answer. Once it has stopped, a stall has no stacks until the ladder starts over: then it starts
  again, unless `SOVA_STALL_STACKS=off` or a profiler keeps it off.
- **When it fails, the server goes on.** A watchdog that can't start, errors or exits stops the
  recorder: `failed`. A write that throws, as on a full disk, says `failed` for the rest of the run;
  the watchdog goes on trying, unless it was the first line, and the beat and sampler go on. A
  watchdog that hangs still says `on`.
- **What it can't do.** A process killed inside a stall leaves only the watchdog's record, no
  stacks. A stall under 2 s has no line of its own, only its share of the hour's lateness. Heap
  figures come from the monitor's last tick, so during a stall they are as old as that tick; the
  record says how old. A received SIGTERM isn't seen, only the handler starting. A main thread that never
  comes back leaves the sampler's buffer growing, slowly and unemptied, with no measured figure.

## §app.resource-monitor/idle-readout — What the server does while idle, as counts

The server counts the background work it does, so that when its idle use creeps up the cause can be
read off rather than hunted for. `GET /api/monitor/idle` answers the counts since the server's
process started, never reset (read it twice and take the difference), with that process's own
processor time:

- **Session list:** how many times the list was built and handed out, how many listings a kept list
  answered, how many rows were kept and how many built again, each build that kept no row by its
  cause, and the session feed's comparisons and checks; which changes started a listing afresh, and
  where in Sova's code each one that keeps no row came from.
- **Helper programs:** every child process the server started, by program, by `git` and
  `systemctl` subcommand, and by the line of Sova's code that started it.
- **Re-reads:** bytes read by each named reader, and how many reads.
- **Timers:** for each of the server's named periodic passes, how many times it did work.

It reports **counts only**. Every name in it is fixed text from Sova's code or a place in Sova's own
source, never a chat's title, path or content, a command line's arguments or a user's file name. It
answers only on this machine: never to a linked machine (§mesh/peers), whatever it is granted.
Reading it changes nothing and starts no list build. The counting is in memory: it adds no timer
and no file, and starts again from zero when the server restarts. Nothing in the interface shows it,
and it is no command in the catalogue: it is for you, and for an agent looking into a slow server.
