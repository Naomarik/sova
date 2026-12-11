# §app/load-priority — Agents' processes run below the server

The server keeps its own CPU priority, and the processes it starts on an agent's behalf run at a
lower one, in a slice with a smaller CPU share than the server's (§app.load-priority/cpu-share). A
worker's test suite or build that oversubscribes the machine then slows itself and its siblings,
not the session list, transcripts and live views. The measurements behind this are in
`docs/perf/2026-10-03-load-and-freezes.md` and `docs/perf/2026-11-16-server-freezes.md` (which
found the server's longest freezes under disk load were its own waits on the disk, not a lack of
CPU), and `docs/perf/RUNBOOK.md` re-runs them. No latency is promised: lower priority decides who
waits when the cores are all busy, and does nothing for work that is slow on an idle machine.
While the user's CPU ceiling for the agents is on, the merge queue's checks run under it too
(§app.load-priority/checks); on a Mac, where there is no systemd, Sova lowers the agents' priority
and holds them to the ceiling itself (§app.load-priority/mac).

## §app.load-priority/workers — Workers and tool commands start lowered

In a session the server hosts, these start at the worker niceness, 10 unless configured, and
everything they start inherits it:

- every worker the subagents extension starts, pi or Claude Code, and every hidden chat (`/explain`, `/compact-handoff`, `/btw`): its chat process starts at the worker niceness, as a unit of its own (`Nice=`) or a detached session started at that niceness, and so does every later start of the same worker (a resume, a reopen after its idle stop, a crash continue, a code reload, a move to another login, a failover);
- every tool command: the agent's `bash` calls, sandboxed or not, and the user's own `!` commands;
- server-orchestrated recording controllers for a tour and their browser descendants (§app.tours/resources), which read the same worker niceness setting at launch;
- every background job (§app/background-jobs): a kept job keeps the niceness its command ran at, and a requested job starts at the worker niceness.

The server itself, and the commands it runs for its own views and bookkeeping (git, listings,
titles), keep the server's priority. Priority is only ever lowered: a process that already runs
at that niceness or above is left as it is, and a failure to lower it never stops the process from
starting. On Windows nothing is changed.

The worker niceness is `workerNice` in Sova's settings file `<agent dir>/sova/settings.json`: an
integer from 0 to 19, where 0 turns the lowering off; a missing or invalid value reads as 10. The
environment variable `SOVA_WORKER_NICE`, when it holds such a value in the server's environment,
takes its place. A worker reads it when it starts; the agent's `bash` reads it when the session's
runtime is built (or the sandbox is turned on or off), a `!` command when it runs.

On a Mac while the agents' CPU limit is on, a chat's or worker's process starts under macOS's
utility priority in place of the worker niceness, which macOS ignores between processes
(§app.load-priority/mac); its tool commands are still lowered as above.

pi outside Sova (the TUI) is unchanged: its tool commands keep its own priority.

## §app.load-priority/cpu-share — The server's CPU share beats the agents'

Niceness orders processes only inside one group; on Linux systemd first shares the CPU between
groups, and the server (in `app.slice`) and Sova's agents' slice `sova.slice` are siblings at the
same default weight of 100. Inside `sova.slice`, the chats' (`sova-agents-chats.slice`), the
background jobs' (`sova-agents-jobs.slice`) and the project services' (`sova-agents-services.slice`)
slices sit together in one slice of their own, the agents' slice `sova-agents.slice` (a dash in a
slice's name nests it under its prefix), so that the three can be held as one
(§app.load-priority/checks); beside it, while the ceiling is on, runs the merge queue's checks'
`sova-checks.slice`. A chat, job or service an earlier server started before the agents' slice
existed stays in its old slice (`sova-chats.slice`, `sova-jobs.slice`, `sova-services.slice`,
directly in `sova.slice`) until it is started again: systemd never moves a running unit. So at every start, where the systemd user manager
answers and the server runs as Sova's installed service (its own unit, from `/proc/self/cgroup`, is
`sova.service` or `sova-runtime.service`), the server sets `sova.slice`'s `CPUWeight` to 20, a fifth of its siblings': when every core
is busy, the server's side gets the larger share and the agents share the rest. With it, while the
agents' CPU ceiling is saved on, at start and when the ceiling is turned on, the server sets
`sova-checks.slice`'s `CPUWeight` to 400,
which favours the checks inside `sova.slice` only when cores are short; while a merge queue step
runs under the ceiling, the agents' slice is also held to three quarters of it, one allowance the
chats, jobs and services draw on by need, so the checks are always sure of the rest
(§app.load-priority/checks). It is set for the
running system only (`systemctl --user set-property --runtime`), never written to a unit file: the
setting lasts until logout or reboot, even after Sova stops, and is set again at Sova's next start
only where systemd holds another weight. A
failure is logged and never stops the server or a chat from starting.

Every other server leaves the slice alone and makes no `systemctl` call: a dev, hermetic, test,
merge-copy or load-experiment server shares the machine's one `sova.slice` with the real one, so it
never touches it, whatever its environment says. The installed service leaves it alone too, with the
reason logged, on macOS, on a Linux where no user manager answers, where any of its slices is named
other than the machine's (`SOVA_CEILING_SLICE`, `SOVA_AGENTS_SLICE`, `SOVA_CHAT_SLICE`,
`SOVA_JOBS_SLICE`, `SOVA_SERVICES_SLICE`, `SOVA_CHECKS_SLICE`), its chats run as detached processes
(`SOVA_CHAT_DRIVER=detached`), where the server itself runs inside `sova.slice`, and with
`SOVA_AGENT_CPU=off`, which the hermetic dev server, the test runner and the servers tests start set
as well. The one exception is a copy given a slice tree of its own, started with
`SOVA_AGENT_CPU=own`, as a load proof's throwaway copy is: `SOVA_CEILING_SLICE` names its own top
slice in place of `sova.slice` and `SOVA_AGENTS_SLICE` its own agents' slice, whose leaves and the
checks' slice follow by the same nesting rule (or are named by the other variables). It sets the
weights, the ceiling and the hold on its own slices exactly as the installed service does on
`sova.slice`'s, puts its chats, jobs, services and checks there, names only its own slices in its
log, and never touches `sova.slice` or anything in it. Its names must be a copy's own: each of the
shape `sova_<name>.slice` (an underscore after `sova`, never a dash, so none nests in `sova.slice`),
none of the machine's names, and every one under its own top slice; otherwise the setting is
unavailable here with the reason ("SOVA_AGENT_CPU=own needs this copy's own slice names
(SOVA_CEILING_SLICE and SOVA_AGENTS_SLICE), not sova.slice's.", or which name breaks the shape or
isn't under its top slice). It decides only who waits when the cores are all busy: no latency is
promised.

## §app.load-priority/ceiling — A CPU ceiling for all agents together, off by default

Settings → General's **Agents' CPU · this computer** (§app.settings-dialog/general) can cap the CPU
all agents use together: "Agents may use at most N of M cores", M being this computer's cores. On
Linux the cap is `CPUQuota=N×100%` on `sova.slice`; on a Mac, Sova holds the agents to it itself
(§app.load-priority/mac). Either way the chats, workers, tool commands, background jobs,
project services and the merge queue's checks (§app.load-priority/checks) under it together never
take more than N cores' worth of time, however idle the rest of the machine is. The Sova server
isn't limited. It is off by default, and nothing turns it on but the user.

- **The section.** A switch, **Limit agents' CPU**, off by default, with the hint "Off by default.
  On, all agents together, with their background jobs, project services and the merge queue's checks,
  may use at most the cores you set. While the merge queue checks a branch, its checks go first and
  agents may use at most three quarters. The Sova server isn't limited.", the same on Linux and on
  a Mac.
  Turned on, it offers all but 2 of the cores (at least
  1), and a box **Agents may use at most [N] of M cores** takes a whole number from 1 to M. The
  switch saves when flipped and the box when its number is committed (Enter or leaving it), never per
  keystroke; neither is part of a form, so Save Changes neither stages nor writes them. A number out
  of range turns the box red with the rule's sentence ("Cores must be a whole number from 1 to M.")
  and saves nothing. A save is announced ("Agents
  may now use at most 6 of 8 cores.", "Agents may use every core again."); a failed switch flip goes
  back with a toast, and a failed number says so under the box.
- **Where it can't apply** (on Linux, the cases §app.load-priority/cpu-share leaves the slice alone
  in; on a Mac, a copy that isn't Sova's installed service, or a server not on Bun,
  §app.load-priority/mac), the switch is disabled and the hint says why in one sentence, and a change is refused with that reason
  and "Nothing changed.".
- **Kept and applied.** The ceiling is kept in `<state root>/agent-cpu.json` (`{"maxCores": N}`; no
  file is no ceiling, and a file without a whole number of at least 1 reads as none, with a warning
  in the log). A change sets systemd first, then the file; when systemd refuses, neither changes, and
  when the file can't be written, systemd is put back. Turning it off sets no quota and deletes the
  file. Like the weight it is set for the running system only, so the server sets the saved ceiling
  (or none) again at every start. When systemd holds something other than the saved ceiling (another
  program changed it), the section says so: "systemd holds {no ceiling | a ceiling of K cores} on the
  agents now. Sova puts your setting back when it next starts." Sova's own hold while the merge
  queue checks (§app.load-priority/checks) is never reported so: while it holds, the section reads
  the saved ceiling as the one in force. On a Mac there is no systemd: a
  change writes the file first (when it can't be written, nothing changes), then Sova's own limiter
  takes it up at once and at every start; what is in force is what that limiter holds.
- **Off means off.** With the setting saved off (no `agent-cpu.json`), none of the limit's machinery
  runs, on Linux or on a Mac: not at the server's start or stop, nor when a chat, worker, project
  service or merge queue step starts, stops or is killed. Sova then runs exactly what it ran before
  the limit existed (on Linux, at start, whether a user manager answers and `sova.slice`'s weight of
  20 with no quota, §app.load-priority/cpu-share; on a Mac nothing at all, not even the check of
  whether the limit can apply): no extra slice, scope, quota, weight, sweep, process-table read,
  pause, priority prefix or command line.
- **Switching off releases first.** Turning it off first lets the agents go, and only then saves
  "off". On Linux the hold while the queue checks is lifted first, strictly: when systemd refuses,
  the change is refused ("systemd didn't lift the agents' hold: {why}. Nothing changed.") and the
  setting stays on; then the ceiling is removed, then the file; when the file can't be deleted, the
  ceiling is put back and the change is refused with "Couldn't save the setting ({why}). Nothing
  changed.". On a Mac everything paused runs again, the record of it is cleared and Sova's limiter
  stops, then the file is deleted; when that fails, the agents are held again at the saved cores and
  the change is refused. So a crash at any point leaves "on" saved, and the next start, which reads
  the saved setting, releases what the crash left: on a Mac whether or not this copy can still apply
  the limit; on Linux whenever this copy is Sova's installed service (its unit is
  `sova-runtime.service` or `sova.service`), even if something else now stops it applying the limit,
  while a test, dev, hermetic or merge-copy server never touches the shared slices. A lift that fails
  because systemd doesn't answer is logged and never stops the server from starting.
- **Only your click changes it.** `GET /api/settings/agent-cpu` answers whether it can apply and why
  not, the cores, the saved ceiling and the one systemd holds, and, while a merge queue step holds
  the agents back, that hold (`hold`: the step, the ceiling, and the cores the agents may use). `PUT` takes `{"maxCores": N | null}` and
  passes only on the user's own click in Sova's page (§app.access/your-click), whether it tightens,
  loosens or removes the ceiling: any other caller gets 403 and nothing changes.
- **By a card too.** Like every Sova-wide setting it can change by a Settings change card
  (§chat.create-mode/settings-cards), as `agents.cpu-ceiling`: a whole number of cores or `null` for
  none, taking effect at once. Its Apply sets it the way the section does, systemd first and then the
  file, and is refused with the same reason where it can't apply. When a card's Apply is put back (a
  later edit of the same card refused), systemd is set again to match the restored file.

## §app.load-priority/checks — The merge queue's checks run inside the agents' CPU limit, checks first

While the CPU ceiling is on (§app.load-priority/ceiling), the heavy steps of every merge queue run
(§app.merge-queue/run) count against the same N cores as the agents: setup, the offline install,
the docs step, every check and every rerun that places the blame or times a check (on the merge, on
the branch's tip and on the target alone), a dry run's checks (§app.project-setup/trial) and a
release's checks (§app.release/checks); so do the merge thread's `merge.test` in a conflict's
scratch copy (§app.merge-queue/resolve-copy) and the install and page build in the main checkout
after landings (§chat.merge-queue/sova-restart). On Linux each such step runs as a transient scope of
its own, `sova-check-<run>-<n>.scope`, in `sova-checks.slice` inside `sova.slice`. A step keeps
everything it had as a process of the server's: its process group, its output, its exit code and
its variables, which reach it unexpanded. When its time limit or a cancel stops it, its scope is
stopped too, so nothing it started outlives it. The queue's git commands and bookkeeping, the
Private names and secrets step, tour recordings and Update Sova stay where they were. A check that
ran in the limit says so in its log: "[ran under the agents' CPU limit (N cores): the check used A
and other work under the limit B of its N cores; the limit held the agents back C% of the time]".

- **Checks first, agents at most three quarters.** While any step runs inside the limit, the checks
  go first and the agents together may use at most three quarters of it. While the ceiling is on,
  the checks' slice has a `CPUWeight` of 400 against the agents' slice's 100
  (§app.load-priority/cpu-share), set the same way as `sova.slice`'s own weight, so when cores are
  short the checks get four turns for every one of the agents'. On top of that, while a step runs,
  the agents are held: on Linux the agents' slice `sova-agents.slice` (the chats', the background
  jobs' and the project services' slices together) gets a `CPUQuota` of three quarters of the limit
  (`max(1, round(N×75))%` of one core: 75% for 1 core, 150% for 2, 2100% for 28). It is one
  allowance the three draw on by need: a busy group may use all of it while the others are idle,
  and together they never pass it. The hold creates the agents' slice when none runs yet, so a
  chat, worker, job or service started during the step is inside the allowance from its first
  moment. So the checks are always sure of at least a quarter of the limit, and get whatever the
  agents leave of the rest.
- **Units an earlier server started.** A chat, job or service an earlier server started in its old
  slice (`sova-chats.slice`, `sova-jobs.slice`, `sova-services.slice`, §app.load-priority/cpu-share)
  runs on there until it is started again (a chat's reload, a services restart, a job's end). While
  any such unit runs when a hold is placed, the hold also lowers the ceiling itself to the same three
  quarters, so nothing runs outside the allowance: in that window the checks keep their weight but
  are held to three quarters of the limit too. The log says so once per hold ("legacy units in old
  slices (…): the hold covers the whole limit until they reload"). Once none is left, the hold is
  the agents' slice's alone again. Lifting a hold puts the saved ceiling back wherever systemd holds
  another, one a crash left lowered included, and clears any quota on the old slices.
- **Said where it shows.** On a Mac Sova's own limiter gives the step the same priority itself
  (§app.load-priority/mac). While the hold is on (on Linux, only once systemd took it), the Merge
  Queue's checking row and the Resource monitor say so: "Agents may use at most K cores while this
  runs.", K being three quarters of the limit exactly as the hold places it, never rounded ("21
  cores" for 28, "7.5 cores" for 10, "0.75 cores" for 1) (§app.merge-queue/view,
  §app.resource-monitor/screen); a chat that is slow to start while it is on says why
  (§chat.transcript/instant-open), and a worker whose start fails says how many cores the agents
  had (§app.chat-processes/workers). With the limit on, a starting chat or worker also gets a head
  start over the running ones, hold or not (§app.chat-processes/supervision).
- **Placed and lifted.** The hold is set as each step starts, so a ceiling changed meanwhile is followed, and
  lifted when the last running step ends (a step systemd refused to place, run as before, counts
  too). It is also lifted when the server stops, if it placed a hold or the ceiling is saved on
  (after the merge queue stops, waiting at most 5 seconds), since chats run on past it; at the
  server's start while the ceiling is saved on, by Sova's installed service even where something
  else now stops it applying the ceiling (§app.load-priority/ceiling), so a server that crashed
  mid-landing leaves no hold;
  when the ceiling is turned off, before "off" is saved (§app.load-priority/ceiling), which leaves
  nothing held for the rest of the step. A change of the number of cores while a step holds the
  agents (by the section, a card, or a card's Apply put back, which sets systemd to the restored
  file) never leaves them unheld: the hold sized for the old limit is lifted and placed again at
  once at three quarters of the new one (28 → 20 cores: the agents go from 21 to 15), and the line
  that says so names the new size; the same number again keeps it, placed again. Like the weights it
  is set for the running system only (`systemctl --user set-property --runtime`), so nothing of it
  outlasts a reboot. The log says when the agents are held back and when, and why, they are let go.
  A weight decides only who waits when cores are short, so it is the hold that makes the checks'
  quarter sure. Where the ceiling can't apply, or with it off, nothing is held or lifted.
- **Off is as before.** Each step reads the switch when it starts. With the ceiling off, and wherever
  it can't apply (the cases §app.load-priority/cpu-share leaves the slice alone in: no user
  manager, a dev, hermetic, test or merge-copy server, `SOVA_AGENT_CPU=off`), the step runs exactly
  as before, a process the server starts. On a Mac the steps stay the server's own processes and are
  held to the limit as §app.load-priority/mac says.
- **Ends with the server.** On Linux each step's scope is bound to the server's own unit, so a
  server restart, stop or crash ends the step, as it ends a step the server runs itself: no check
  keeps running in the merge copy after the server is gone. Once per start, before the first step it
  places under the ceiling (never while the ceiling is off), the server stops `sova-checks.slice`, clearing
  whatever an earlier server left there, and logs "sova-checks.slice: stopped whatever an earlier
  server left there".
- **Never a failed landing for it.** On Linux, where systemd refuses the scope before running anything, within
  5 seconds of the start (no user bus, a refused transient unit, a `systemd-run` missing or too old
  for its options), the step runs again as before, and both the server's log and the step's say "ran
  outside the agents' CPU limit: {reason}". It is told step by step, and a landing never fails
  because a step couldn't be placed. A program's own failure is never run twice for it.
- **A check the limit slowed** past its time limit is blamed on nobody (§app.merge-queue/time-limit).

## §app.load-priority/mac — On a Mac: lower priority, and Sova holds the agents to N cores

A Mac has no systemd, so Sova applies the agents' CPU ceiling (§app.load-priority/ceiling) itself,
and only on the installed Sova: the server launchd runs as its job in your desktop session
(`gui/<uid>`), its parent launchd itself. An install with no desktop session (one loaded into your
user domain, `user/<uid>`, as one set up over ssh is) keeps the switch disabled, as a test, dev or
hermetic copy does, with the reason ("Only Sova's installed service sets this; this copy isn't run
by launchd as Sova."); so does one started with `SOVA_AGENT_CPU=off`, and a server on Node ("This
needs Sova on Bun: on macOS it reads the agents' CPU through Bun's FFI."). `SOVA_AGENT_CPU=own` lets a copy
that isn't the installed one hold its own agents, to try the limit; Sova only ever pauses what the
server running it started. Whether it can apply is asked of launchd and the process table when
Settings reads the setting (once per server) or at a start with the setting saved on, never at a
start with it off. The section, its hint and its saves are the same as on Linux. With the
switch off everything runs exactly as before.

- **Lower priority.** While the switch is on, each chat and worker process, every project service
  and its waited-for runs, and each merge queue or release step and the page build after landings
  (the steps §app.load-priority/checks lists) start under macOS's utility priority (`taskpolicy -c
  utility`), which everything they start inherits, so Sova and your apps come first when the cores
  are short. It takes the place of the worker niceness for those processes, which macOS ignores
  between processes. A program that can't be found starts (and fails) as before, without it.
- **Held to N cores, checks first.** Sova measures the CPU of everything it started for the agents
  and holds the total to N cores on average by pausing processes in short slices and letting them go
  on again (one signal per process, parents paused first and children continued first). While a
  merge queue or release step runs, the step goes first, as Linux's weights make it, with no
  weights on a Mac: the agents together get what the step leaves of the limit, never more than
  three quarters of it, as on Linux, and never less than a quarter. While the limit holds the step
  back (it wants more than it gets: its share is spent, or it is paused), the agents keep a quarter
  and the step gets the rest; an idle step leaves them three quarters, and the step gets the whole
  limit while the agents are idle. At 2 cores, say: a step using 0.1 core leaves the agents 1.5,
  one using 1 leaves them 1, and one wanting more than 1.5 gets 1.5 while they keep 0.5. So a
  step that stays within three quarters of the limit is never paused for the agents. With no step
  running the agents may use the whole limit, and they are paused before any step. The server, its usage helper and its
  tunnels are never paused, nor anything the server didn't start for the agents, nor a process a
  debugger holds.
- **Short pauses.** No process stays paused longer than about half a second while the limit can pay
  for each one's turn. With far more busy processes than that (more than about 20 per core), the cap
  still holds and they take turns, each waiting longer (about 0.75 s for 32 busy processes at 1
  core). When Sova's own loop is held up, everything it paused runs again at
  once and nothing is paused until it is back on time.
- **Background commands too.** A chat's commands keep counting after the command returns, and after
  the chat's process idles out, for as long as they run: Sova follows each unit's sessions, what
  descends from it, the sessions its processes open, and processes whose environment names one of
  its chats. Each command of a chat whose process was launched while the limit was on notes its
session for Sova (the server marks such a launch with `SOVA_CPU_NOTES=1`; a chat launched while it
was off adds nothing to its commands until its process starts again, and one open when it goes off
keeps a line that then finds nothing to note), but a note alone proves nothing: Sova
  counts the noted session only once it finds it the chat's, its shell descending from the chat,
  or, when the shell is already gone, a fresh session with no leader whose only parent outside it is
  the system. So a chat's command can't make Sova pause anything that
  isn't that chat's. A process that starts a session of its own with a cleared environment escapes,
  as does what macOS services start for it. On a Mac Sova starts no background jobs (§app/background-jobs:
  they need Linux's systemd user manager, and a request is refused there); a command an agent leaves
  running is followed as described here.
- **Nothing stays paused.** Before pausing anything Sova records what it pauses (each process and its
  start time) in a file under its state root. When the server stops, it lets everything it paused run
  again on its way out and pauses nothing after; when it was killed instead, its next start, while
  the setting is saved on (whether or not this copy can still apply it), does that first, for every recorded process that is still the same one,
  then clears the record. Turning the switch off lets everything go at once, clears the record and
  stops Sova's limiter (its timer and its exit hook) before "off" is saved
  (§app.load-priority/ceiling). Stopping a chat, a service or a step works while it is
  paused: each stop lets the process go right after asking it to end, so it can.
- **Time-outs.** A check that runs past its time limit is judged by the same rule as on Linux
  (§app.merge-queue/time-limit), with Sova's own count over the check's run in place of systemd's
  counters: the agents' CPU, the check's own CPU, and how long the limit held the step itself back.
  Pauses that only keep the agents to their three quarters never count as holding it back.
