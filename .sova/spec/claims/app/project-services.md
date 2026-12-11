# §app/project-services — Project services and verbs

> Part of the Sova design spec · [overview](../design/overview.md)

A project declares how it runs in one file in its own repository, `.sova/project.json`. Sova runs it
from that declaration as **instances**, one per checkout of the project, each with its own slot,
ports and data. The primary user is a coding agent: each worktree gets its own running copy of the
project, isolated from the others and from the main checkout, without hand-rolled `nohup` loops. One
engine in the server implements a closed set of **verbs** (create, up, down, apply, status, logs,
reset, teardown, doctor, conform, test, share, revoke, the merge queue's `merge.*` verbs,
§app.project-services/merge-verbs, and the release verbs `release.*`, §app.release/verbs) the same way for every project, and every caller gets the same
JSON from it: the REST routes, the `sova-project` CLI, the coding session's `project_verbs` tool and
the Overseers' `sova_project_verbs` tool.

How a project is isolated (ports per slot, per-slot names on shared infrastructure, a container per
worktree, or a mix per service) is the project's choice, written into its declaration; Sova's verbs
are the same whichever it picks, and conformance proves the isolation, not the method. The engine
never calls a model. A running copy can be shared with a stakeholder as a preview link
(§app.project-services/share), and made reachable from the person's own other devices on Tailscale
or a trusted network (§app.project-services/reach). A project may also declare how it ships, `deploy`: targets that only the
operator ships to, through the deploy verbs (§app.project-services/deploy), and how it releases
numbered versions, `release` (§app/release).

Wire shapes are in `shared/project-contract.ts`, never `shared/protocol.ts`. The engine is
`server/project-services/`.

## §app.project-services/contract — The declaration, `.sova/project.json`

The file sits at the root of the checkout it describes, so each branch carries its own. It is JSON
with `"version": 1`, parsed strictly: an unknown key anywhere, a value of the wrong type, a name
that is not lowercase letters, digits and hyphens (starting with a letter, at most 31 characters),
a dangling or cyclic `requires`, or an unknown template variable makes the whole file invalid
(`invalid-definition`, with the JSON path of the first problem), and nothing runs from it. No
shell string is accepted anywhere: every command is an argv array of non-empty strings.

- **`services`** (optional: absent or empty for a project with nothing to run, such as a library or
  a project the merge queue only checks; then `up` runs setup and starts nothing, `down` does
  nothing, and `test` runs as usual; whatever names a service, `test.requires`, `open.endpoint` or a
  merge check's `requires`, must still name a declared one), each exactly one of:
  - `cmd`: an argv, run with `cwd` (relative to the checkout, default the checkout) and `env`
    (names `A-Z0-9_`, never one of the variables Sova sets itself, listed below; values are templates).
  - `static`: a folder of the checkout (relative, no `..` and no dot-segment) that Sova serves itself
    on 127.0.0.1, with exactly one port and nothing else to run.

  Every service may declare `ports` (`{name: {base, stride?}}`, allocated per slot as
  `base + slot × stride`, stride default 1; or `{name: {fixed}}`, the same port for every slot;
  which `base`, `stride` or `fixed` a copy's port takes is the main checkout's,
  §app.project-services/instances; every slot of 0 to cap + 2 must give each port at most 65535, and
  no two ports may meet in any of them, as `base` 3040 and 3041 at stride 1 do in slot 1: either
  makes the file invalid; a higher slot whose ports would meet another's or pass 65535 never makes
  the file invalid, it is only a place no copy takes),
  `requires` (services started first), `ready` (`{tcp: <port name>}` or `{http: <port name>,
  path?}`, answered below 500, with `timeout` seconds, default 60, at most 600), `reload`
  (`"restart"`, `"none"`, `{signal: HUP|USR1|USR2|INT|TERM}` or `{cmd: argv}`), `build` (`{run:
  argv, inputs?, timeout?}`), `scope` (`checkout`, the default: one per instance; or `shared`: one
  per project, fixed ports only, requiring only shared services) and `container` (`{name, engine?:
  docker|podman}`: the service's `cmd` runs a container in the foreground under that name, and
  Sova removes the container by name whenever it stops the service), `start` (`"up"`, the default,
  or `"on-demand"`: a checkout service that `up` leaves stopped unless asked for, §app.project-services/up)
  and `about` (at most 200 characters, a template that may not read `${host.…}`: how a builder uses
  the service, e.g. the client command with its port, shown in the instance note,
  §app.project-services/instance-note). A `cmd` service without
  `ready` is ready once its first port listens, or, with no ports, once it has run for a second.
  Either way it is ready only once every one of its declared ports is also held by its own (as
  §app.project-services/up counts them), waited for within the same timeout: a port its process
  opens a few seconds after the one `ready` asks (an nREPL after the HTTP server) is waited for, one
  still unheld at the timeout fails `not-ready` naming it, and one a foreign process holds (a
  readable process not its own, or another container) fails at once (`port-held`); a listener this
  user can't read that no container claims, as root's docker-proxy reads, counts as listening.
  One `cmd` checkout service (no `container`) may say `adopt: {unit, ports}`: in slot 0 it is that
  systemd user unit (on macOS, the launchd agent of that name without `.service`), which Sova did not
  start, on those fixed ports (§app.project-services/adopt).
  A `cmd` checkout service may say `onMerge: "reload"` (the only value; never a static or shared
  service): the main checkout's copy reloads it whenever main moves (§app.project-services/on-merge).
- **`setup`**: steps `{id, run: argv, inputs?: [checkout files], timeout?}` run at create, in order.
- **`data`**: resources `{kind: "dir", path?, from?}` (a folder: by default under the instance's
  data dir; `path` places it inside the checkout, where it must be ignored by git; `from` is
  `"empty"`, the default, or a template naming a folder to copy; when `from` names the resource
  itself, as `"${main}/<path>"` does on the main checkout, the folder is that checkout's own data:
  it is kept as it is, never copied onto itself, and refused `not-found` only when it is missing) or
  `{kind: "hook", provision:
  argv, deprovision: argv, timeout?}`. Either kind may say `sensitive: true` (default false): its
  copies hold data derived from production (a restore of a production backup, a clone of a
  production database), so no copy of an instance holding it is ever shared
  (§app.project-services/reserved).
- **`test`** (optional): `{run: argv, requires?: [service], timeout?, smoke: [selector]}`, the
  project's test command (§app.project-services/test). `run` is a template argv; `requires` names
  the services a run needs (an on-demand test REPL, say); `timeout` is in seconds (default 600, at
  most 1800); `smoke` is 1 to 50 selectors naming a small selection that is green on the main
  checkout, which conformance runs. A selector matches `^[A-Za-z0-9_][A-Za-z0-9_./:*-]{0,199}$`,
  so none can read as a flag.
- **`hooks`**: `probe` (`{run: argv, timeout?}`), the optional isolation probe conformance calls as
  `<argv> write <token>` and `<argv> read <token>` (exit 0: the token is there).
- **`slots`** (`{cap}`, 1–16, default 4: the project's default for how many copies may run at once
  besides the main checkout's; only the main checkout's saved value counts, and this machine's own
  copy limit, when one is set, overrides it, §app.project-services/instances), **`host`**
  (names of host variables the templates may read as `${host.NAME}`, kept in Sova's state, never
  in the repo; set per device in its `host.json` by the operator, by hand or with `Save Values` on a
  Transport card, never by an agent, §app.transport/agent), and **`deploy`**, how the project ships (§app.project-services/deploy).
- **`share`** (optional): `{endpoints?, maxDays?, allow?}`, what a running copy may share
  (§app.project-services/share). `endpoints` lists `"<service>.<port>"`, each a declared port of a
  checkout service (never a shared service's), each once, at most 20 (none when absent); `maxDays` is
  1–7; `allow` is `true` (the default) or `false` (never shared, whatever is listed). Without
  `share`, no copy is shared.
- **`open`** (optional): `{endpoint, path?}`, the project's entry point: where a person opens the
  app. `endpoint` is `"<service>.<port>"`, a declared port of a checkout service (never a shared
  service's); `path` starts with `/` (default `/`). It exposes nothing (a copy's entry is a port the
  copy already listens on), so it is outside the definition's hash; conformance checks that it answers
  (§app.project-services/conform), and the Running Copies tab opens it (§app.project-services/services-ui).
- **`merge`** (optional): how the project's branches land through its merge queue
  (§app/merge-queue), outside the definition's hash. `target` (a branch; default the main
  checkout's branch), `push` (boolean; absent: push when the repository has an `origin` remote), `remote` (optional:
  the remote the queue fetches from and pushes to; absent: `origin`, §app.merge-queue/project-shapes),
  `squash` (optional boolean, absent: false: under Merge locally, land each branch as one commit,
  §app.merge-queue/strategies),
  `checks`: 1 to 30 checks `{id, label, run: argv, timeout?, rerun?, requires?, optional?, needsSelect?, perSelector?, cwd?, env?, report?, rerunTest?, leakScan?}` in the
  order they run (`perSelector: true`: folder rules hitting it with different selections run it once
  per selection, §app.merge-queue/rules; `cwd`: the folder it runs in, relative to the checkout and
  inside it, absent the checkout's root; `env`: variables of its own, never a `SOVA_*` name; `report`:
  the test report its runner writes, `{junit: path}` or `{tap: path | "stdout"}`, relative to `cwd`;
  `rerunTest`: argv appended once per failing test to rerun it by name, `${test}` its name; such a
  rerun counts a test passed only when its report lists it as run and passed (a JUnit or TAP case, or
  `passedTests` in `SOVA_OUT`),
  §app.merge-queue/project-shapes) (`leakScan`, an optional boolean, absent false; `true`: the project's own leak check, left out while
  its scan for private names and secrets is off, §app.merge-queue/scan-setting) (`optional: true`: not required; it runs only when the merge thread picks it;
  `needsSelect: true`: the merge thread's pick of it must name its selection, §app.merge-queue/checks) (ids unique; `run` a template argv that may also read `${merge.base}`, `${merge.tip}` and
  `${merge.target}`; `rerun: true` when its failures name test files and `run` plus those files
  reruns only them (a check that is the project's `test.run` with selection flags after it is rerun
  as `test.run` plus the files, §app.merge-queue/blame); `requires` the services started in the merge copy first), or `"none"` (the
  project has no automated tests; its landings say "No checks declared"); `install` (optional,
  `{run: argv, inputs: [checkout files], timeout?}`: run in the merge copy when a branch changes
  one of its `inputs`, as an offline install); `regenerate` (optional, `{paths: [globs], run: argv,
  timeout?}`: the files the project rebuilds and the one command that rebuilds them, at most 50
  globs, `timeout` in seconds, default 120, at most 1800; refused when a glob matches one of
  `install.inputs` or `.sova/project.json`, §app.merge-queue/regenerate); and `review` (optional): the folder of the project's
  review kit, relative to the checkout (§app.merge-queue/review); `land` (optional: `local`,
  `github-pr`, `gitlab-mr` or `push-branch`; absent: `local`), the project's way of landing, which
  this computer's own choice overrides (§app.merge-queue/strategies); and `request` (optional): the
  folder of the project's request kit (§app.merge-queue/request-kit); and `reuse` (optional boolean,
  absent: true): whether checks may reuse passes from identical code (§app.merge-queue/checks),
  `false` making every check run every file; and `deleteBranches` (optional boolean, absent: false): whether
automatic cleanup deletes a landed branch as well as its folder (§chat.worktrees/retirement); and `scan`
  (optional: `"names-and-secrets"`, `"secrets-only"` or `"off"`, anything else refused with the
  definition; absent: names and secrets): the queue's scan for private names
  and secrets, which this computer's own choice overrides (§app.merge-queue/scan-setting). `rules` (optional, at most 100, and only beside a list of `checks`): the folder rules, each
  `{paths: [globs], check, select?, why}` (`why` 1–200 characters; no `select` item starts with
  `-`), §app.merge-queue/rules; a rule naming an undeclared check, or a `needsSelect` check with no
  `select`, is refused with the definition. `reviewFixes` (optional boolean, absent: false; only
  with a `review` kit, read from the target's definition): the reviewer may fix what it finds (§app.merge-queue/review-kit). With no `merge` section the queue
  uses `test` (§app.merge-queue/checks); with neither, the project's queue isn't set up
  (§app.merge-queue/setup). A check runs with `SOVA_VERB=merge`, `SOVA_STEP` (its id), `SOVA_OUT`,
  `SOVA_MERGE_BASE`, `SOVA_MERGE_TIP` and `SOVA_MERGE_CHANGED` (a file listing the changed paths),
  and either `SOVA_FRESH=1` (a rerun that places the blame, a release's check, or reuse turned off:
  run every file, reuse nothing) or `SOVA_REUSE_SAMPLE` (the share of reusable files to re-check,
  0.05). Every setup, install and check step the queue runs (and `merge.test`'s run) also gets `GIT_OPTIONAL_LOCKS=0`, so a
  `git status` there takes no optional lock in the merge copy; a check's own declared `env` overrides it.
- **`release`** (optional): how the project releases numbered versions, outside the definition's
  hash: `playbook`, `tag`, `scheme`, `channels`, `commit`, `checks` and `quietMin`
  (§app.release/settings). Absent, the project's releases aren't set up.
- **`sources`** (optional): the checkout files the definition was written from (`bb.edn`,
  `package.json`, a compose file, `.mise.toml`: relative, no `..`, dot-files allowed, at most 50),
  whose change at HEAD is the project's drift (§app.project-services/facts). Each service may also
  say how it is isolated, **`isolation`** (`{method: ports|names|process|container|netns|shared,
  why}`, `why` a sentence of at most 200 characters): a record of the choice for the reader,
  never a rule Sova applies.

**Templates** (`${…}`, `$$` for a literal `$`): `slot`, `instance`, `project`, `checkout`, `main`,
`branch`, `data`, `data.<resource>`, `ports.<service>.<port>`, `host.<NAME>`. Every process and hook
also gets `SOVA_V=1`, `SOVA_PROJECT`, `SOVA_INSTANCE`, `SOVA_SLOT`, `SOVA_CHECKOUT`, `SOVA_MAIN`,
`SOVA_BRANCH`, `SOVA_DATA`, `SOVA_PORT_<SERVICE>_<PORT>` for every port of the instance and
`SOVA_PORT_<PORT>` for its own, and a hook also `SOVA_VERB`, `SOVA_STEP` and `SOVA_OUT`; a test
run also `SOVA_TEST_SELECT`.

A static site is one service: `{"version": 1, "services": {"site": {"static": ".", "ports":
{"http": {"base": 8731}}}}}`.

## §app.project-services/instances — Instances, slots and ports

An instance is one checkout of one project. The project is the main checkout's root (as
§chat.profiles/projects resolves it), and a checkout has at most one instance. Each instance has a
stable **id** (`<project folder slug>-<8 hex>`, random at create and never reused), a
**generation** that counts its starts from nothing, and a **slot**, a small number that is only an
allocation and is reused after teardown. Slot 0 is the main checkout's and no other.

Every copy's slot comes from one fixed range, 1 to 16, whatever the limit, and conformance's two
scratch slots sit above it, so changing the limit never moves a copy, a port or a scratch slot, and
never asks for a new conformance run. Which places a definition can use is its own layout, from its
ports as numbered for copies: a slot of 1 to 16 is **usable** only when each of its ports is at most
65535 and none meets a port of slot 0, of a lower usable slot or of a scratch slot (ports declared
`fixed` are the same in every slot and never count); an unusable slot is no copy's ("slot 14 is
unavailable: its ports overlap slot 10's"). The scratch slots are the two lowest slots from 17 up
whose ports meet none of slot 0's, the usable slots' or each other's, within 65535; when there are no
two such slots, they are 17 and 18 and conformance's report says their ports overlap. No other copy
takes them. Another checkout takes the slot asked for (a usable slot of 1 to 16; a scratch slot only
when conformance asks; an unavailable slot is refused naming the overlap), or the lowest free usable
slot: a slot blocked by a listener, or by a port another instance holds, is skipped. A stopped copy
keeps its slot and its ports.

The port numbering (each port's `base` and `stride`, or `fixed`) comes from the main checkout's
`.sova/project.json` as saved in its folder, uncommitted edits included and never its HEAD,
whichever checkout a copy is of and for conformance too; everything else in a copy's definition
(services, commands, setup, data) comes from its own checkout. A port the copy's checkout declares
and the main checkout's file does not is numbered from the copy's own; with the main checkout's
file missing or invalid, the definition in use numbers it.

The **copy limit** is how many of the project's copies may run at once on this host. One rule gives
the limit in force, and every reader goes through it: this machine's own copy limit for the
project when one is set (kept in Sova's state, `<state root>/project-services/copy-limits.json`, by
project root; never in the project's files, never in `host.json`, never in the definition or its
hash, set on the Running Copies tab or through the project's settings, §app.project-overseer/settings);
else the main checkout's saved file's `slots.cap`; else, with that file missing or invalid, the
definition in use's; else 4. Only **running** copies count: a copy other than the main checkout's
(slot 0) and conformance's scratch copies, whose record wants a service running (an `up` that a
`down` has not stopped since). A stopped copy keeps its place and doesn't count. The limit is
checked when a copy would go from running nothing to running something: at create of a new copy,
and at `up` (or a test run's start of what it requires) of a copy that runs nothing yet; the count
and the copy's start are taken under the registry's lock, so two callers can't both pass it. At the
limit it is refused `cap-reached`: "{n} copies are running, and this machine allows {cap} at
once: stop one first."; above it (the limit was lowered under what runs, which stops nothing):
"{n} running, {k} over the limit of {cap}: no new copy starts until {k + 1} stop." (digits always). Either message goes on to name the running copies and where the limit comes from (set on
this machine, or the project's file). A create with room under the limit but no free usable slot of 1 to
16 is refused `slots-blocked`. That refusal names each copy of the project holding a place, by its
slot, its branch or id and whether it is running or stopped; names for each other slot the port and
its holder: a Sova instance's id, or a listener's pid and folder when this user can read them; and
ends with what to do: tear down a copy this session made, otherwise ask the user to free a place
with Teardown on the Running Copies tab. It never tells a chat to tear down a copy the chat didn't make.

A slot is free when
no instance of the project holds it and none of its allocated ports is held by any other instance
on this host (any project), by another project's shared service, or has a listener right now. The registry is
`<state root>/project-services/registry.json`, changed only under a file lock and written by an
atomic rename, so two callers can never get the same slot or port. An instance's data dir is
`<state root>/project-services/data/<id>/`, never inside a worktree.

## §app.project-services/result — One result shape, closed codes, exit classes

Every verb answers one JSON object with keys in this order: `v` (1), `verb`, `project`,
`instance`, `slot`, `generation`, `checkout`, `branch`, `ok`, `changed`, `state` (`absent`,
`stopped`, `running` or `degraded`), `steps` (`{id, kind, result: done|skipped|failed, ms, detail?,
fingerprint?}`), `services` (`{name, scope, kind: process|static|container, state: stopped|starting|
ready|degraded|failed|external, unit, pid, ports, ready?, detail?, rssBytes?, restarting?, gaveUp?, giveUp?}`), `data` (`{name, kind, ref, exists}`),
`links` (`{id, instance, endpoint, port, createdAt, expiresAt, state: active|expired|revoked,
createdBy, url?}`, §app.project-services/share: share's link, the links revoke ended, and the active
links of the instance status reads; empty otherwise), then the verb's own key (`instances` for status of a whole
project, `lines` for logs and test, `checks` for doctor and status (status: the supervisor's alone), `conform` for conform,
`tests` for test, `deploy` for the deploy verbs, §app.project-services/deploy, `merge` for the
merge verbs, §app.project-services/merge-verbs, `release` for the release verbs,
§app.release/verbs), then `error?` (`{code,
message, step?, service?}`), `defHash` and `at`. Arrays follow declaration order.
Running a verb again with the same inputs gives the same object apart from `at`, `ms`, pids,
`rssBytes` and a new generation.

The error codes are a closed list: `not-found`, `invalid-request`, `invalid-definition`,
`not-conformant`, `cap-reached`, `slots-blocked`, `port-held`, `not-ready`, `start-failed`,
`hook-failed`, `tests-failed`, `dirty-worktree`, `busy`, `unsupported`, `refused-slot0`, `share-denied`,
`forbidden`, `needs-confirm`, `deploy-refused`, `needs-override`, `deploy-failed`, `verify-failed`,
`release-refused`, `refused-archived`. Each maps to one exit class, the CLI's exit code and the route's
status: **0** done, a no-op included (200); **1** failed part-way — `not-ready`, `start-failed`,
`hook-failed`, `tests-failed`, `deploy-failed`, `verify-failed` — with `state` saying what runs, and a re-run converges from there (502); **2**
refused, nothing changed — `not-conformant`, `cap-reached`, `slots-blocked`, `port-held`,
`dirty-worktree`, `unsupported`, `refused-slot0`, `share-denied`, `forbidden`, `needs-confirm`,
`deploy-refused`, `needs-override`, `release-refused`, `refused-archived` (409); **3** invalid — `invalid-request`, `invalid-definition`, `not-found` (400, 404 for
not-found); **4** `busy` (423). `status`, `logs` and `doctor` answer 0 when the app is unhealthy;
the object says so.

## §app.project-services/lock — One verb at a time per instance

Every verb that changes an instance holds that instance's lock (per project and checkout, before
the instance exists) for its whole run. A second caller meanwhile gets `busy` at once, never a
queue, and nothing it asked for happens. `status`, `logs` and `doctor` take no lock.

## §app.project-services/supervisor — Who runs the processes

Exactly one supervisor owns each process. The supervisor is an adapter behind one driver interface,
and each server uses one: systemd on Linux, the portable detached driver elsewhere or when forced,
and `launchd` a reserved slot with no adapter built yet. `SOVA_PROJECT_DRIVER=systemd|detached`
forces one; otherwise it is systemd when the systemd user manager answers, else the detached
driver. Forcing `launchd` or a name that is no adapter leaves no supervisor, and verbs that would
start or stop a process answer `unsupported` before anything changes, as they do when the chosen
adapter can't run here. The server logs its choice at start, and `doctor` and `status` carry it as
the check `supervisor`: the adapter's id, what it reads, and why it was chosen (the switch, or the
probe's answer).

- **systemd**: each `cmd` service is a transient user unit
  `sova-svc-<state hash>-<instance id>-<service>` in the agents' services slice
  `sova-agents-services.slice` (§app.load-priority/cpu-share; one an earlier server started runs on
  in the old `sova-services.slice` until it is started again), started with
  `systemd-run --user` by argv, outside the Sova server's own cgroup, so it survives a restart of the
  server, and started again 2 s after it fails (`Restart=on-failure`), within the restart limit
  below. Its logs are the unit's
  journal. Hooks, setup and build steps run the same way as their own transient units
  (`sova-hook-…`), waited for, killed whole at their timeout (default 120 s, at most 1800 s), with
  stdin from `/dev/null` and no terminal; a unit of the same name still loaded is stopped and
  cleared first. A command named by a relative path (`.sova/bin/setup`) runs from the unit's
  working directory, as with the detached driver. When `systemd-run` itself cannot start a hook,
  nothing ran: the step fails with `systemd-run`'s own message, never as the hook's exit, and that
  message is the step's log, which the unit's journal lacks.
- **detached** (any Unix, macOS included): each process is started in a session of its own, so it
  survives a restart of the server; its output is appended to
  `<state root>/project-services/logs/<unit>.log`, and it is recorded by pid and start time, so a
  later process that reuses the pid is never taken for it: never reported as the unit, and never
  signalled by its stop or restart (only the stale record goes). The unit is that whole session, process
  groups inside it included. It is stopped by signalling every process in it (TERM, then KILL after
  15 s). On Linux, processes are read from `/proc`; elsewhere from `ps`, and where `ps` has no
  session column (macOS) the unit is its first process's tree plus every process group a member of
  it created. A process that starts a session of its own escapes the stop; without session ids, so
  does an orphan that left for a process group of its own. systemd has no such gap. While the server
  runs, a unit that ends with a failure (an exit other than 0, or one the server did not see) is
  started again 2 s after it ended, within the restart limit below. Meanwhile, and whenever restarts
  are on and its last run failed, its status is `activating` (auto-restart), as with systemd. A unit
  this server process started itself is heard ending at once (only its current run's end counts: an
  older run's late exit marks nothing, nor does the exit of a unit being stopped); the server looks
  at its units on a clock (every second) only while one could end without its hearing (a unit
  adopted from an earlier server process, which it didn't start) or one waits for its restart, and
  with neither it looks at nothing on a clock. Hooks run the same way and are waited for;
  whatever they leave behind is killed with them. Which process listens on a port is read from
  `/proc` on Linux, else from `lsof`.

**The restart limit** is one rule, with either driver and in every project, and no project or
setting changes it:

- **Failing at start**: a service gets 5 tries, 2 s apart. Once its unit has failed 5 starts in a
  row, however long each ran before it failed, it is given up on. A run that stayed up 60 s before
  it failed starts a fresh count.
- **Crashing after a while**: a service that runs a while between failures is started again each
  time, until it has failed 10 times within an hour (any 60 minutes, its quick failures counted
  too); then it is given up on as well.

Sova's server enforces it itself: from its start (once it knows its supervisor, before its startup
pass, §app.project-services/reconcile) for as long as it runs, it watches every service unit of its
own copies (its own state hash only; never a unit another Sova started) and stops the unit that
reached the limit, whatever start limit the unit was started with, so a service is held to it from
its first failure. With systemd 254 or later on Linux it hears each of its own units start and end (from its
services slice's control-group folder, with no helper program) and looks 250 ms after, at a start
by hand, and every second while a unit fails or is in a try; with nothing failing it makes no look.
Where it can't hear them (systemd before 254 or a version it can't read, a unit running outside
that slice, or the watch failing), it says so in the server log, once, and looks every 10 s (every
second while a unit fails or is in a try), as before; when it hears them again it says so once and
looks once. With the detached driver the count comes from the unit's own record, with no look. With systemd, a look that cannot read its units' state says so in the server
log, once, and again once it can. A unit started under older settings (before
Nov 12 systemd units carried `StartLimitIntervalSec=10s` and `StartLimitBurst=5`, which a service
that crashes in 0.4 s and waits 2 s never trips) is held to the same rule. It counts failures from
the supervisor's own facts, never by sampling the unit's state: with systemd, the unit's restart
count (`NRestarts`) and its start and exit timestamps; with the detached driver, the count it keeps
in the unit's record. So tries that come and go between two of its checks are each counted, and a
restart of Sova doesn't reset the count. New systemd units still carry their own start limit
(`StartLimitBurst=5`, `StartLimitIntervalSec=310`: 5 × the 2 s delay plus the 60 s run), so a quick
crash loop also ends while Sova's server is down; where systemd's limit stops a unit before Sova's
watch does, that counts as giving up too.

When Sova gives up on a service it stops its unit (nothing of it is left running) and records the
give-up in its own record of the copy: when, which rule (5 in a row, 10 in an hour, or the system's
limit), how many tries, the last try's exit code and the last 5 log lines. That record is the source
of truth, since stopping a transient unit unloads it and systemd forgets that it hit its limit: it
gives the try count and the reason, and where systemd's own limit stopped the unit first it reads
"stopped by the system limit after {n} tries". The give-up holds through a restart of Sova: status
shows the service `failed` (§app.project-services/status-logs), the Running Copies tab shows its copy
Failed, with what failed and Start (§app.project-services/services-ui), and nothing restarts it, the
server's own start included (§app.project-services/reconcile). Only a start of the copy by hand runs
it again, with a fresh count (`up` or Start, §app.project-services/up, an `apply` restart, `reset`'s
restart); `down` clears the give-up too.

A requested background job runs through this same driver (§app.background-jobs/request). Sova stops,
restarts and signals only units with its own prefix and state hash, never a process it
did not start; an adopted unit (§app.project-services/adopt) is only read, and restarted only by the
delayed restart an operator's confirmed `apply` schedules. A `static` service is served inside the server's process (as
§mesh.public/preview-serve serves folders), and it is bound again when the server starts. The
previews' sweep, which stops the folder serves of ended previews, never stops it. A
`container` service is also removed by name (`docker rm -f` / `podman rm -f`) after each stop and
before each start.

## §app.project-services/create — create

In: `project`, and `checkout` (an existing worktree of the project, adopted), or `branch` (with
`from`, default the main checkout's HEAD: Sova adds a worktree for it beside the repository, as
§app.project-overseer/coding-worktrees places them, creating the branch when it is new), or neither
(the main checkout, slot 0); `slot` optional. The definition is read and checked before anything
is made. Then the slot is allocated, the worktree cut when asked, each data
resource provisioned (skipped when it exists) and each setup step run (skipped when its
fingerprint, its rendered argv plus a hash of its `inputs`, is unchanged). A second create of the
same checkout answers the same instance with `changed: false`.
On an adopted slot 0 (§app.project-services/adopt) it records the instance and sets nothing up:
no data resource is provisioned and no setup step runs.

## §app.project-services/up — up

In: an instance (or create's arguments: the instance is created first), `services` optional.
Without `services` it starts every checkout service but the on-demand ones (`start:
"on-demand"`), which start only when named, required by a service that starts, or required by a
test run (§app.project-services/test); once started, an on-demand service is wanted like any other
(reconcile keeps it running) until down stops it. The
shared services it requires start first, then its own in `requires` order; each waits for its
readiness, every declared port held by its own included (§app.project-services/contract), before
the next starts. A service already ready is left alone (same pid, `skipped`).
Before a start, every port of the service is checked: a holder that is not the instance's own
refuses with `port-held`, naming it (its pid and folder, or the container that publishes the port)
and is never stopped. The instance's own are its unit's processes, the server for a `static`
service, and for a `container` service the container its `container.name` renders to, whenever the
engine (`docker|podman port`, else `inspect`) says that running container publishes the port,
whichever process listens for it (`docker-proxy`, `rootlessport`, `pasta`, Docker Desktop's own
process, or none visible when the engine publishes by firewall rules alone). After stopping a
service, Sova waits (at most 5 s) until none of its ports is listened on or still published by its
container. A service
that exits or does not become ready in time fails the verb (`start-failed`, `not-ready`) with the
instance `degraded`; the others keep running. A service the instance's record still wants that its
definition no longer declares (removed from `.sova/project.json`, or no longer a checkout service)
is stopped and marked stopped first, as a `stop:<name>` step that says so; so is a shared service
that is in no definition any more, by down's rule (§app.project-services/down), when it still runs
or is still wanted.
An adopted slot 0 refuses `up` (`refused-slot0`); see §app.project-services/adopt.
A service its unit's restart limit gave up on (§app.project-services/supervisor) is started like a
stopped one, and the give-up is cleared.
In an archived project (§app.organizations/archive-copies) `create`, `up`, `apply`, `test` and
`reset` (which starts again what it stopped) of any of its copies are refused before anything
changes, for every caller, with `refused-archived` ("This project is archived; unarchive it
first"); `down`, `status`, `logs`, `teardown`, `doctor` and `share` still run.

## §app.project-services/down — down

In: an instance, `services` optional. Stops its checkout services, the on-demand ones included, in reverse `requires` order,
and every service the instance's record still names that the definition no longer declares (all of
them when the definition is unreadable): by its unit's name, and by its container's name, which the
record keeps (with its engine) from the service's last start. Each is marked stopped, so nothing
comes back when a later definition declares it again. Data, slot, worktree and branch stay; nothing is deleted. A shared service is never stopped by an
instance's down; stopping one by name needs a confirm (`needs-confirm`), which only the operator
gives. A shared service the project's record still names that no definition declares any more
(neither the main checkout's nor any registered instance's checkout's, each readable) is the
exception: down stops it by its unit's name and marks it stopped, as a `stop:<name>` step that says
it is shared and in no definition; while any of those definitions is unreadable it is left alone.
The project's shared services alone are stopped with no copy by `down {project, shared: true,
confirm}` (`services` optional, naming some of them), the operator's only and confirmed: unconfirmed
or from any other caller (a coding session included) it answers `needs-confirm`, and with an
instance or checkout, or on another verb, `invalid-request`. It stops each shared service the main
checkout's definition declares, in reverse `requires` order, after any the project's record names
that it doesn't declare (all of them when it is unreadable), each kept with its data and marked
stopped, so the server's start (§app.project-services/reconcile) leaves it stopped. It runs while
the project is archived, so what still runs in one can be stopped with no copy left to go through.
Idempotent: a second down answers `changed: false`. Down of an instance with an active share link
(§app.project-services/share) needs a confirm, which the operator gives, or for an Overseer a turn
the user started (their typed word or a click, §app.overseer/copies); `needs-confirm` otherwise,
naming how many links. Its links stay, and show the not-running page while it is down. Down also
takes the copy off every network it was made reachable on (§app.project-services/reach).
An adopted slot 0 refuses `down` (`refused-slot0`); see §app.project-services/adopt.

## §app.project-services/apply — apply

In: an instance, `services` optional, `restart` optional. For each running service, in `requires`
order: its `build` runs when the build's fingerprint changed, then its `reload` (restart, a signal,
a command, or nothing), or a restart when `restart` is set, then Sova waits for its readiness
again. A service that is not running is skipped. A service the record still wants that the
definition no longer declares is stopped and marked stopped, as up does. `changed` is true only when something reloaded or such a service was stopped.
On an adopted slot 0 it schedules the unit's delayed restart instead of reloading it, and waits for
nothing (§app.project-services/adopt).

## §app.project-services/status-logs — status and logs

Both are reads. `status` of an instance reports each service as observed now (stopped, starting,
ready, degraded, failed, or `external` when something else holds its port) with its unit, pid,
ports and, while a process service runs, `rssBytes` (the memory its unit's processes use now,
each process's own memory as the resource monitor measures it, §app.resource-monitor/sampling-and-history:
on Linux resident less shared pages, on macOS resident memory), each data resource's existence, the definition's hash, and the supervisor in use
as the one check `supervisor` (informational: it never makes `ok` false). A service the definition
no longer declares whose unit (or static serve) still runs is listed too, after the declared ones,
as `degraded` with its unit and pid and the detail "no longer in the definition" (a shared one:
"shared, no longer in any definition"), so what still runs is never hidden. A service that failed
and waits for, or is in, its next try within its restart limit (§app.project-services/supervisor) carries
`restarting: {try, of: 5}`, `try` being the try now under way or waited for (its failures in a row
plus 1, so the first restart is try 2). A service its restart limit gave up on is `failed`,
`gaveUp: true`, with `giveUp: {rule, tries, at, exit, lines}` from Sova's record of the copy (`rule`
`in-a-row`, `in-an-hour` or `system-limit`; `at` the last try's time; `exit` its exit code, or null
when none is known; `lines` its last 5 log lines, which for a model are redacted and wrapped as
untrusted text as `logs` are) and the detail "failed {n} times in a row and stopped retrying; it
waits to be started again" ("failed {n} times in an hour and stopped retrying; it waits to be
started again", or "stopped by the system limit after {n} tries; it waits to be started again"),
through Sova's restarts, until a start or `down` clears it. `status` of a project
lists every instance as `instances`, with the shared services; each instance also carries its active
share links (`links`, their `url` only for the operator) and `share` (`{endpoints, refused}`: the
endpoints its definition lists, and the sentence saying why it can't be shared, null when it can).
`status` of one instance puts its active links in the result's `links`. `logs` returns at most 500 lines
(default 100) of one service or all, oldest first, as `{t, service, text}`, from the journal or the
log file; for a model they are redacted and wrapped as untrusted text.
On an adopted slot 0 (§app.project-services/adopt), status shows the adopted unit's row (its unit
name, main pid, memory, readiness and when it started) and logs read that unit's journal (on macOS,
its launchd agent's output file).

## §app.project-services/doctor — doctor

A read-only preflight: the definition parses, the supervisor is reachable (its check
names the adapter in use and why it was chosen), every
command's program is on the PATH, every `host` name is set, every `dir` resource's `from` exists,
and the instance's ports are free or held by its own (as §app.project-services/up counts them). Each is a check `{id, ok, detail}`;
`ok` is false when one fails, and the exit is still 0.

## §app.project-services/test — test

In: an instance (or create's arguments: the instance is created first, as up does), `select`
optional (at most 50 selectors, each as the contract's `smoke` ones; anything else is
`invalid-request`). A definition with no `test` answers `unsupported` ("This project declares no
test command") and nothing changes. Otherwise test holds the instance's lock (§app.project-services/lock),
brings up the services `test.requires` names, with what they require, as up does
(§app.project-services/up, on-demand ones included) and waits for their readiness, then runs `run`
with the selectors appended as its last arguments (none: whatever the command runs with no
arguments, which for Sova's own runner is the unit tier; that runner reuses passes from identical
code as it does anywhere, §app.server-runtime/test-reuse, and counts a reused file as passed), in the instance's
checkout, as one waited-for unit `sova-hook-<state hash>-<instance>-test` with the instance's env
plus `SOVA_VERB=test`, `SOVA_TEST_SELECT` (the selectors as a JSON array) and `SOVA_OUT`. At its
timeout, or when the caller aborts (a cancelled tool call), the unit is killed whole. It runs
against the instance's own ports and data, never the main checkout's. `changed` is true only when
it created the instance or started a service; the run itself is a `test` step.

The result's `tests` is `{select, pass, passed, failed, errors, skipped, failures, exit, timedOut,
ms, peakBytes}`. When the runner wrote `SOVA_OUT` as JSON with numeric `passed` and `failed` (and
optionally `errors`, `skipped`, and `failures` `[{name, message?, file?, line?}]`), the counts and
failures come from it, at most 50 failures with each message cut to 2000 characters; otherwise the
counts are null and `failures` is empty. `pass` is true only when the run neither timed out nor
exited other than 0 and counted no failure or error. `peakBytes` is the run's memory peak (the
systemd unit's own summary, or, with the detached driver, the largest sampled resident memory of
the run's processes), null when unknown. `lines` holds the run's last 100 lines of output (service
`test`), which a model reads as untrusted, like logs. A run that did not pass fails the verb with
`tests-failed`: "{failed + errors} of {passed + failed + errors} failed", "timed out after
{timeout}s", or, with no counts, "the test command exited with {exit}".
On an adopted slot 0, a run whose `requires` needs the adopted service is refused
(`refused-slot0`); see §app.project-services/adopt.

## §app.project-services/instance-note — What a builder is told about its instance

Sova tells each coding session, worker and team member (§app.project-services/callers) about its own running copies in a note rendered from the checkout's
own `.sova/project.json` and the registry, never from a file in the checkout. It covers every
checkout that is the session's own (§app.project-services/callers) except the main checkout, whose
project has a definition. For a checkout with an instance it says: the checkout and branch, the
instance id and slot; each port as "`<service>.<port>`: N (main checkout: M)", with its `http://127.0.0.1:N<path>` URL when
the service's readiness is http on that port, and "shared" for a shared service's; each service's
rendered `about` and whether it is on-demand; each data resource's name and where it is; how tests
run ("project_verbs {verb: "test", select: [...]} runs them in this instance; no select runs the
whole suite", with the smoke selection) or that the project declares none; "Start, reload and stop
these through project_verbs, never by hand."; and, when the agent's tools run under the sandbox's
On (a chat or worker whose sandbox is On, §chat.sandbox/states), "Your shell is sandboxed and
cannot reach these ports: use project_verbs." A write-only worker in a tracked worktree, whose
network is the host's (§chat.worktrees/workers), never gets that line, though it starts with its
sandbox on; its own launch tells the two apart. A checkout with a definition but no
instance gets one line saying it has no running copy yet and that project_verbs up gives it its own
ports; one whose definition is invalid, one line naming the problem. A project without a definition
gets no note, even where something else offers the tool (§app.project-services/tool-offered). Every
checkout the note covers has a definition, valid or not, so a chat with a note always has the tool.

The note reaches the model as a hidden message (`sova-instance-note`, never shown in the
transcript) at the start of a turn, only when its text differs from the last such message on the
branch: the text holds no live state (no pids, no running or stopped), so it changes only when a
slot, port, data ref, `about`, the test command or the sandbox line does. After a
compaction the current note is sent again. The system prompt never carries the note. The same text follows
the result of `project_verbs` and `sova_project_verbs` for create, up, apply and status of one
instance, so a turn that just ran up learns its ports at once, and status is the note on demand.

## §app.project-services/reset — reset

Destructive to one instance only. Its running services go down, each data resource (or those
named) is removed and provisioned again from its `from` (a `hook` resource runs deprovision then
provision), the setup steps run again, and what was running comes back up. A `dir` resource whose
`from` is itself (the main checkout's own data) is never removed: its step says it was kept. With
no data declared it answers `changed: false`.
An adopted slot 0 refuses `reset` (`refused-slot0`); see §app.project-services/adopt.

## §app.project-services/teardown — teardown

The only verb that deletes. First every share link of the instance is revoked, each person's
sibling of one included (§app.project-services/share, a `links` step), then down (every service down
covers, those that left the definition included), then each data resource deprovisioned and the data dir removed
(unless `keepData`), then the worktree removed only when Sova cut it, it is clean and it holds nothing that can't be
rebuilt, through Sova's one removal step (§chat.worktrees/cleanup, §chat.worktrees/leftovers). Unlike
retirement it lets none of what a test copy left go, nor any spec draft, proved or not; otherwise it
stays, named with the reason in a skipped step, with no Remove Anyway, and so does a delete that stopped part way and can't be
finished under proof, with what remains named. Then the slot is freed. Retirement's own teardown leaves a
cut worktree in place for the removal that follows it. The branch is never deleted. Slot 0 is
refused (`refused-slot0`). An instance that is absent answers `ok` with state `absent`.
An adopted slot 0 is refused the same way, naming its unit; see §app.project-services/adopt.

## §app.project-services/reserved — Reserved verbs

No verb name is reserved any more: the bare `deploy` is no verb (`invalid-request`), and the deploy
verbs are §app.project-services/deploy's. `share` refuses any instance whose definition
declares a `sensitive` data resource (`share-denied`), whoever asks (§app.project-services/share).

## §app.project-services/share — Share links to a running copy

`share` (an instance, `endpoint` `"<service>.<port>"`, `days` optional) gives a running copy of the
project a preview link (§mesh.public/preview) to one of its declared endpoints, so a stakeholder can
open it. `revoke` (`link`, or an instance with an optional `endpoint`) ends links. Both are verbs
like the others: one result shape, every caller.

- **What may be shared.** Only an endpoint the definition lists in `share.endpoints`, a port of a
  checkout service (never a shared service's). Share is refused with `share-denied`, before anything
  changes, when: the project is not registered in Sova ("Only a registered project's copies can be
  shared."); the definition has no `share` key or says `allow: false`; the endpoint is not listed;
  any data resource of the definition is `sensitive` ("Derived from production: copies are never
  shared."); the instance is not running that endpoint's service (share never starts anything: up
  first); or no preview address is set and the route is neither Cloudflare Free nor Account. While sharing is off it
  is refused `share-denied` with the sharing-off sentence (§mesh.public/sharing-off), before
  anything, a link shared again included. Under Free the link rides the app's own preview tunnel;
  a mint that can't have one (a seventh tunnel, Turn On not pressed, no cloudflared, a tunnel that
  didn't start: §mesh.public/preview-tunnels) is refused `share-denied` with that refusal's text.
  No new error code is added.
- **The link.** A port preview of the endpoint's port in the copy's slot, kept in
  `preview-kept.json` with the target `instance` (the instance id, the endpoint, and for a static
  service the serve that must hold the port) and the copy's branch; preview-links.json's keys do not
  change. It is bound to the instance id and the endpoint: the generation is only recorded, so the
  link survives down and up, and a server restart. It lasts `days`, 1 by default and at most 7, or
  at most the definition's `share.maxDays` (1–7) when set; more is `invalid-request`. Extending it
  (`POST /api/previews/<id>/extend`) moves its expiry to `days` from now, refused above 7. A static copy's
  link dials only while that copy's own serve holds the port; a process copy's dials the port as
  any port preview does. A visit never starts anything: while the copy is down, the visitor gets the
  not-running page.
- **Idempotent.** Sharing the same instance and endpoint again while its link is active answers
  that same link, its expiry moved to the later of its current one and `days` from now.
- **Who shares.** The operator, confirmed (`confirm`; the Running Copies tab's confirm, the CLI's
  `--confirm`), else `needs-confirm`. The project overseer through its statechart's act `services/share` (power `share`, people-facing, held like a preview; §app.project-services/callers). The
  global Overseer in a turn the user started, on the same limits as everyone (a declared endpoint
  only, never a copy whose data is `sensitive`, at most 7 days or `share.maxDays`); in a run the
  user did not start it is refused, as every act of its is (§app.overseer/tools).
  A coding session gets `forbidden`. `revoke` is open to any caller with the instance in scope and
  is never an act or held.
- **Its end.** A link ends at its expiry, at revoke, or when its copy is torn down: teardown revokes
  every link of the instance, and every person's sibling of them (§app.outreach/links), before its
  slot is freed, so a later copy in that slot never answers an old link. Down of a copy with an
  active link keeps its links: they answer the not-running page while it is down and work again
  when it is up. It needs a confirm: the operator's `confirm`, or for an Overseer a turn the user
  started (their word, typed or a click, §app.overseer/copies), else `needs-confirm`.
- **Where the URL goes.** The result's `links` carry `{id, instance, endpoint, port, createdAt,
  expiresAt, state, createdBy, url?}`; `createdBy` is `operator` or `session:<id>` (the project
  overseer's conversation), as preview-links.json keeps it; `url` for the operator (routes and
  CLI) and in both Overseers' `sova_project_verbs` results (the global Overseer's for any project,
  a project overseer's for its own), so they can hand the link to the user in a reply
  (§app.project-overseer/previews). A coding session's `project_verbs` result never carries a URL.
  A link an overseer repeats stays in its conversation, which for a project overseer of an
  organization is in the org's workspace history, where it stays readable until the link expires.
  Status lists each instance's active links. A share or revoke that changed something is a `link`
  step (`share`, `revoke`, teardown's `links`); a held share is a skipped `share` step whose detail
  says it is held, with no link.

## §app.project-services/reach — Making a running copy reachable on a network

A running copy listens on this computer alone. The person can make it reachable from their other
devices, one network at a time, from a this-computer link's menu (§app.outside-links/menu): **Open
on Tailscale** or **Open on {network}**, or that row's **Copy**. Nothing is made reachable on its
own, and the copy is never restarted for it.

- **Only your own click.** Only Sova's own page asks (`POST /api/links/reach`), on the person's
  choice of a row, from any device signed in to this Sova by the page's own sign-in, as a fetch the
  browser marks as coming from that page; a chat (its key, tools, terminal and scripts), a script
  holding only the token, an extension, a frame, another site, the Overseer, a mesh peer or a call
  relayed through one, and a guided-tour recorder are refused (§app.access/your-click), and nothing
  changes. A browser that doesn't say where a request came from (Safari before iOS 16.4) is told to
  update. It is no catalogue command: `sova run` has no entry for it (the commands inventory classes
  its routes as page plumbing).
- **Only Sova's own copies.** Only a port of a running copy's service, or of a shared service Sova
  started, is carried, never the main Sova's own port or any other: "Port {n} isn't a copy Sova
  started, so it is never opened from other devices." A stopped one is refused with "{copy} is
  stopped. Start it first." A copy whose data is derived from production (a `sensitive` resource,
  as Share refuses it, §app.project-services/share) is refused: "Derived from production: this copy
  is never opened from other devices."
- **On Tailscale.** Sova adds the entry `tailscale serve --bg --https=<port> http://127.0.0.1:<port>`
  makes, at this computer's `ts.net` name, through Tailscale's local API (read, then written only if
  nothing changed it meanwhile). Any device of the tailnet may then open it: the tailnet is its only
  door, and Sova adds no sign-in there. Sova never changes or removes a serve entry it did not make:
  a port Tailscale already serves for anything else is refused ("Tailscale already serves something
  else on port {n} of this computer. Sova leaves it as it is…"), and nothing changes. Refused while
  Tailscale isn't connected or its HTTPS certificates are off for the tailnet (saying where to turn
  them on); when Tailscale refuses the write, it says what to allow ("Run `sudo tailscale set
  --operator=$USER` once on this computer, then try again.", or allowing Serve in the admin console).
- **On a trusted network.** On a VPN, Wi-Fi or wired network Sova listens on because it is trusted
  (§app.access/networks), Sova itself listens at this computer's address there, on the copy's own
  port, and passes each request and live socket to the copy as if made on this computer (`Host` and
  `Origin` on `localhost`, its redirects and cookies kept on that address). Something already
  listening at that address and port (a copy that listens on every network itself) is refused and
  left as it is. It answers only connections from a trusted range, judged on the connection's own
  address at accept and on each request, and only a browser signed in to this Sova: one carrying the
  main sign-in, or this listener's own. A browser's navigation without either is sent to this Sova
  on that address, which, if the browser is signed in there by its page sign-in (never the token
  alone), hands it a one-time pass good for a minute and sends it back; the listener then signs it in
  for 12 hours. Signed out there, it reads "Sign in to Sova on this device first, then open the link
  again." Any other request without a sign-in is answered 401. Sova's own cookies never reach the
  copy.
- **The holding page.** Choosing a row opens a new tab at once on a page of this Sova, "Making this
  copy reachable…", which asks nothing itself: it follows the page's own request and moves on to
  the copy's address, with the link's path, query and fragment, once it is reachable (at once when it
  already was). When it can't, it says why in words, as above. When the copy refuses the new name (a
  dev server that checks the `Host`, as Vite's `allowedHosts` does, answering Sova's check on
  Tailscale's name with its refusal), it reads "Reachable, but the copy may refuse this name", what
  to allow, and **Open it anyway**. With no request under way after 15 seconds it says "Nothing asked
  to open this copy" (choose the row again); after 90 seconds, "This is taking too long".
- **How long it lasts.** Once a copy is reachable on a network, a plain tap on its link from a device
  on that network opens it there (§app.outside-links/opening). Sova records each entry it made in
  `<state root>/link-reach.json` (mode 0600) and lets it go once the copy's service is no longer
  wanted running: a moment after it is stopped (down, §app.project-services/down, which teardown
  runs), and at every look, at Sova's start and every 30 seconds; a restart that keeps it wanted
  running keeps it. A Tailscale entry is removed only while it is still exactly as Sova made it (one
  changed meanwhile is left, and forgotten); while Tailscale doesn't answer it stays on the record and
  is tried again. A running copy's port Tailscale already serves with exactly that entry, made by
  hand, counts as reachable on Tailscale too (Sova reads what Tailscale serves now, at each look);
  Sova never records it, so never removes it. A trusted network's listeners for copies close, and
  leave the record, the moment Sova stops listening on that network (Stop Trusting, or it goes down),
  with Sova's own listener there; a change of its ranges applies to them at once. After Sova
  restarts it listens again for each copy still running.

## §app.project-services/reconcile — After a server start

When the server starts, it brings each instance back to its recorded desired state: a service that
should run but is not active is started again (static folders bound again), and a unit of its own
whose instance should be stopped is stopped. It never starts a service the instance's current
definition does not declare, and a unit of one that left the definition is stopped, its container
removed, and the service marked stopped; a project's shared service that no definition declares
any more (down's rule, §app.project-services/down) is stopped and marked stopped the same way, and
never started again; then the detached driver's restart watch takes charge
of the units already running. With systemd, the server's restart-limit watch
(§app.project-services/supervisor) is already on when this pass begins, so a service the pass
starts, or one already running, that fails again and again is counted and given up on during the
pass, however long the pass takes, as at any other time. A service its restart limit gave up on (§app.project-services/supervisor)
is not started: it stays failed until someone starts it by hand, the log saying so. In an archived
project (§app.organizations/archive-copies) nothing is started, its copies' services nor its
shared ones (the log: "left {service} stopped (the project is archived)"), and nothing that runs
is stopped, but for the cleanup of services that left the definition, as above. It never touches a process it did not start. When the server's own
checkout's slot 0 adopts a unit (§app.project-services/adopt), that unit is this server: nothing is
started for it, and the log notes the server's start time and the commit its checkout had then
(as `GET /api/health` answers them).

## §app.project-services/conform — Conformance

`conform` (project, `ref` default the main checkout's HEAD) proves a definition with a fixed,
versioned suite that no project can change, in two scratch instances A and B on new branches from
the ref, in its scratch slots, above the copies' fixed range whatever the copy limit (the two lowest
from 17 whose ports meet no other place's, §app.project-services/instances), which no other copy takes:
doctor; create A, and again
(`changed: false`); every setup step run a second time exits 0; up A (ready), and again (same
pids); every declared port of a service up started held by A's own (as §app.project-services/up counts them: its
processes, or its container publishing the port), a port nothing holds yet waited for within that
service's ready timeout before the check fails, one a foreign process holds failing at once; status agrees; create and up B in parallel
(both ready, ports and data refs disjoint); with a `probe`, a token written in A reads in A, not in
B, and not in the main checkout's instance when it runs; apply A (ready, B's pids unchanged); logs
of A answer, at most 50 lines, and at least one when apply A left a process or container service of
A's own not stopped (a `static` service is served in the server and logs nothing, and an on-demand
one that has not started has nothing to log yet, so A with only those may answer none); reset A when data is declared (the token is gone); with a `test`, suite version 2
adds: up A left every on-demand service stopped; test A with the `smoke` selection passes, its
`requires` are ready afterwards and B's pids are unchanged; a second such test passes with the same
counts; without a `test`, test A answers `unsupported`; suite version 3 adds, after logs: each
endpoint the definition's `share` lists answers a `GET /` below 500 through the preview proxy's own
request path, in the server's process, with no link minted (with no endpoints, `allow: false` or sensitive data the check
passes saying so); suite version 4 adds, after that: when the definition declares `open`, its entry
in A (that endpoint's port in A, at its `path`) answers a `GET` below 500, its service ready, and
the check's detail names the answer's status and content type, so a reader can tell a page from an API (without `open`
the check passes saying so); then down A (its processes gone, the
on-demand ones' included, its ports free, B still ready), and again (`changed: false`); teardown A and B, and again (`absent`);
then nothing is left of either: no unit or process, no listener on their ports, no data dir, no
container, no registry entry, no worktree. While the suite runs, Sova samples the resident memory of
each service of A and B (its unit's processes; a static service, served in the server, has none):
the report's `memory` gives each instance's and each service's peak, and its steady reading, taken
for A once its status agrees with up and for B once it is up. When a check fails, before teardown
removes anything, the report's `logs` keeps the last 80 lines of each of A's and B's services that is
not ready (starting, degraded or failed) or that the failure names, and of a failed setup, data or
build step (its unit's output, or the supervisor's message when it could not start it), so the
cause can be read after the run. Whatever the outcome (a pass, a failed check, a failed setup or
hook, an error), the run then removes the scratch worktrees and `sova/conform-<run>-a|b` branches it
cut, by force: a worktree a failed step left files in is removed too, and nothing of the run stays
in git. The suite's version is 4, which the report and the stamp carry. Beyond A and B, a unit, data dir or registry entry
that appeared during the run is a leak only when it belongs to no registered instance (nor the
project's shared services): another instance's, registered before the run or made meanwhile by
another caller (a session's `up`, the server's reconcile), is never one. The report and a stamp keyed by project, hash and suite
version are written to Sova's state, a failed run's too (with its first failed check). Any valid
definition conforms as written, whoever calls, and the project's software registry runs this
conformance on main by itself (§app.project-runtime/standing).

The hash (`sha256:<hex>`) a stamp is keyed by covers the whole parsed definition except timeouts,
readiness paths, each service's `about` and `isolation`, the `sources` list, the entry point `open`
and `deploy` (which has a hash of its own, §app.project-services/deploy), so a stamp still proves a
definition whose timeout was tuned, whose `about` or isolation `why` was reworded or whose sources
grew, while a change to any command, env template, port, hook or data source needs a new run; a
`test`, a `start`, a data resource's `sensitive`, `share` and a service's `onMerge` are covered
(`allow: true`, the default, hashes as if absent).

## §app.project-services/facts — What a project's software registry reads

For each project root, Sova reads main's definition at HEAD, never the working tree (which may be
dirty): whether `.sova/project.json` is absent, invalid (with the parse error) or present (with its
hash), the commit, the software it declares (each service's name, kind, scope, slot-0 ports,
requires, start and isolation), its data resources (each one's name, kind and whether it is
`sensitive`), its `sources` with each file's blob at HEAD (`null` where missing)
and a fingerprint over them, and the newest conformance stamp of that hash with the current suite
(pass, time, report, the first failed check, the run's memory); a stamp of an older suite proves
nothing. A source whose blob changed since the
software was registered is the project's drift, named by its path. The same read of a branch's tip
gives a proposed definition's hash and its newest stamp, and the branch's deploy recipe's own hash
(§app.project-services/deploy).

## §app.project-services/callers — Who may call which verb

The verbs are served by `POST /api/project-services/<verb>`, which acts as the operator, and by
`scripts/sova-project.mjs <verb>`,
a thin client of those routes that prints the result and exits with its class. Two tools call the
same engine in-process, never over HTTP:

- **`project_verbs`**, in every ordinary hosted session and in every worker and team member a
  chat starts (an `agent_spawn` worker, a team member, coordinator, monitor or successor; never a
  hidden chat) that is offered it (§app.project-services/tool-offered), each under the same rules: reads (status, logs, doctor) on its own
  project; create, up, down, apply and test on instances of checkouts that are its own (its tracked
  worktrees, and its cwd's checkout unless that is the main checkout); reset and teardown only on
  instances it created; conform of its project. Anything else is `forbidden`. A create, up or test
  that names no instance, checkout or branch aims at its cwd's checkout when that is not the main
  checkout; from the main checkout it is refused `invalid-request` naming its tracked worktrees
  when it has any, and `forbidden` otherwise.
- **`sova_project_verbs`** for the Overseers. The global Overseer reads any project and acts in a
  turn the user started; the project overseer acts only on its project: reads always, and every other verb only once its project statechart took the act (`services/down` always, `services/run` with `copiesRun` for create, up, apply, test and conform, `services/reset` with `copiesReset` for reset and teardown; any of them in a run the operator started; §app.project-overseer/tools). With its power Off (or a brake on) the statechart refuses with the power's sentence telling it to file it as an idea or raise a confirm card, and the engine never runs; the engine itself checks no power. For both (the project overseer only for
  its own project's copies), on the user's word, a turn the user started (typed or a card click):
  `down` of any copy runs, one with active share links included (its links are kept and work again
  when it is up); reset and teardown of an instance it did not create run once the conversation that
  started that copy is finished (not working) or archived, or when no conversation started it (the
  operator, conformance). While that conversation is still working, they need the user's click on a
  card that lists that copy with a choice naming that verb (§app.overseer/copies). Outside a turn
  the user started, down of a copy with an active share link, and reset and teardown of an instance
  it did not create, answer `needs-confirm`. A project's main copy (slot 0) is never reset or torn
  down by an overseer that did not start it, whatever the word or click.
  Stopping a shared service answers `needs-confirm` whatever the word or click: the operator does it. Their
  `leftovers` read and `stop-leftover` (§app.overseer/copies) are the Overseers' tool's own verbs, not
  the engine's.
- **The design coordinator** (the `design-coordinator` caller, §chat.design-mode/project-reach):
  `status` of any of your projects. `up` and `down` of a copy, in any project, only after the user says
  yes on the Creative Director's card, and then only the request the card named; until then they answer
  `needs-confirm`. Never on a project's main checkout or its main copy (`forbidden`). Every other verb
  is `forbidden`. A design session has no project tool at all.
- **The Project Assistant** (the `assistant` caller, §app.project-assistant/tools): only `up`, and
  only of the one instance its `start_version` named, which must be a copy the owner's versions list
  holds (§app.project-assistant/versions), or, when the main checkout has no copy yet, a bare `up`
  of the main checkout (which creates the Current version's copy, §app.project-assistant/tools),
  and only once the project statechart took its `services/run` act (`copiesRun` in the Project
  Assistant column, in the operator's turns too). Every other verb, `up` of any other instance or
  checkout, and a bare `up` while the main checkout has a copy, is `forbidden`; the self-host rule
  refuses it like any caller but the operator.

`share` (§app.project-services/share) is the operator's, confirmed; the project overseer's through its statechart's act `services/share` (power `share`, people-facing, held like a preview), run only after every
check of the share passed, so a refused share never reaches the statechart; the global Overseer's
runs in a turn the user started (refused in any other run, as its every act); a coding session's is
`forbidden`. `revoke` is any caller's with the instance in scope (a session: its own checkouts'), with
no act, never held and taking no lock. Sova itself, on no one's request (the `system` caller: today
only onMerge, §app.project-services/on-merge), runs `apply` and the reads, nothing else: any other
verb is `forbidden`, and the self-host rule refuses it like any caller but the operator. The deploy
verbs have callers of their own (§app.project-services/deploy-callers), and so do the merge verbs
(§app.project-services/merge-verbs) and the release verbs (§app.release/callers): a coding
session's `project_verbs` reads its project's releases and nothing more, and the release chat's
reports its own release's steps.

## §app.project-services/tool-offered — Which chats are offered `project_verbs`

An ordinary chat, a worker, a team member and a restored worker, Claude Code's included, follow one
rule: the tool is offered where the project has something for it to work on. A folder with no Project
Verbs setup never sees it, and it appears on its own the moment setup exists. A design session has no project tool, and the design coordinator's reach is its own caller's
(§app.project-services/callers). A hidden chat never has
it, and the Overseers' `sova_project_verbs` is outside this rule.

- **What offers it.** A chat is offered the tool when any of these is true:
  - the folder it works in has a `.sova/project.json`, valid or not;
  - the project's main folder has one;
  - a worktree the chat tracks has one;
  - the merge queue serves the project (§app/merge-queue);
  - a copy is registered for the project (§app.project-services/instances);
  - the chat is running a playbook that proposes setup, one whose frontmatter says `proposes:
    definition`, `deploy`, `release` or `pipeline` (§app.project-runtime/verb-playbooks), however it
    was started, by hand included, or a Setup chat, whose hidden note names Sova's setup playbook
    (§app.project-setup/context).

  A chat whose folder is on another computer is not offered it, whatever that folder holds.
- **With none of these.** A new chat opens without the tool, at no cost, and the tool count in its
  profile picker (§chat.profiles/picker) is one lower.
- **When Sova looks.** As a chat opens, at each message and after each step of a reply. A chat or
  worker that writes a definition has the tool on its next step. When setup lands on the project's
  main folder, or a chat merges it in, every open chat of the project has the tool at its next message
  or step, without reopening.
- **What arriving costs.** That one change costs one uncached message, and in a Claude Code chat one
  condensed restart (§app.claude-code-provider/continuity). The arriving tool is listed after the
  chat's other tools until the chat reopens, where it takes the place a fresh chat gives it, with no
  change to the request. A project with setup sees no change: the same tools, in the same order, the
  same prompt and no restart.
- **Once offered, kept.** A chat keeps the tool as long as it stays open, even when the definition
  disappears; it is judged again only when the chat reopens. A chat in strict mode when setup arrives
  keeps the tool after strict mode ends, with no second tool change (§chat.mode-menu/strict).
- **What Sova says stays true without it.** The macOS kill guard's reply says "If you have the
  project_verbs tool, use project_verbs down for a project's services." (§chat.kill-guard/refusal),
  and the Create guide says a chat with every group removed can start its project's copies only where
  the project has setup.

## §app.project-services/merge-verbs — The merge verbs

The merge queue (§app/merge-queue) is worked through verbs beside the deploy verbs, the same way:
the same route (`POST /api/project-services/<verb>`), the same CLI and the same tools, each
answering the one result shape with its own `merge` key (§app.project-services/result).

- **Reads**: `merge.status` (a project, or one entry, which narrows the view to it, the queue's
  history too, read-only: §app.merge-queue/history; the queue's view, its state and why it is paused, the
  current run, the waiting line with estimates, each entry's order and, while a strict branch holds
  the line, the hold (its branch, since when, how many wait behind it, §app.merge-queue/strict-order),
  what needs the user, what needs a fix, recent
  landings with their runs, the target's and pushed heads, and the test checks flagged broken on the
  target) and `merge.logs` (a run, optionally one step and a line count), and `merge.events` (a
  project, optionally narrowed to an entry, a run or a branch, and how many: the queue's recorded
  events, newest first, the history's included, §app.merge-queue/activity; a read any chat on the
  project may call; `before`, an event, pages back to the events older than it), and `merge.history`
  (a project and optionally a period, `since` and `until`, by default the last 30 days: the queue's
  counted history, §app.merge-queue/history-summary; a read any chat on the project may call). The page reads the same events by entry, run, branch, who acted or kind, paged
  back from an event (`GET /api/merge-queue/projects/<project>/events`).
- **Setting it up**: `merge.setup` (a project's checks, one test command with its time and what
  starts first, or no automated tests; a test run tries them, called **Test run of the checks** on
  screen, and a save commits them), the
  operator's only, from the routes and the CLI: no chat may call it, with or without a test run
  (§app.merge-queue/setup). It, `merge.try` and Stop Dry Run are refused while the project's queue is
  switched off (§app.project-services/merge-callers).
- **Dry runs**: `merge.try` (a branch, by default the caller's own, or a commit, and the release
  check ids to run though unchanged): a dry run of that commit's new or changed merge checks and
  release-only checks in the merge copy, merging and saving nothing; and a verb that stops a running
  dry run (Stop Dry Run), by its id or the project's running one (§app.project-setup/trial).
- **The user's**: `merge.add` (a branch or checkout, its commit by default the head, and the options
  without its specs, without review and strict order, Land in Strict Order: §app.merge-queue/approve; on a finished branch blocked for
  something its chat can fix it records Approved · waiting for a fix; on Out of tries it is Land, a
  new standing approval), `merge.add-set` (Land All and Land All in Order, §app.merge-queue/land-set:
  two or more worktrees of one project, `checkouts`, in the order they land, the commit each was
  shown at, `commits`, and `strict` for in order; one set, all or none), `merge.cancel` (an entry: one in line, checking or waiting is taken out of
  the line; one back with its chat, approved and waiting for a fix, paused or waiting for the user's
  decision is Remove from Queue, cancelled as "removed by you", deleting nothing; on a strict entry
  holding the line it frees the line at once, §app.merge-queue/strict-order), `merge.pause` and
  `merge.resume` (a project, with an optional why), and `merge.answer` (an entry waiting for the
  user's decision: `accept` a resolution, `land-anyway` over a failure whose owner can't be told,
  `try-again` for such a failure, `land` for a fix that needs the user's OK or drafts changed
  beyond fitting, or `check-again`, Check Again, on an entry whose Land stands while its chat's
  Can't waits for the merge thread, or waiting as "can't be settled without you": back in line as
  it is, at the front, its run counting one try if it fails, §app.merge-queue/needs-user; there is no `send-back`, and no `land-anyway` over a review), `merge.reply` (a
  merge thread's question by its id and the user's answer: §chat.merge-queue/asks), `merge.fresh` (a
  project: Start Fresh, §chat.merge-queue/thread-life) and `merge.clear` (a queue chat's id, or
  `all`: §app.merge-queue/chats).
- **The merge thread's**: `merge.note` (an entry and at most 300 characters; an empty note clears it,
  sent from the thread's tool as from the routes or the CLI),
  `merge.extend` (an entry, the check ids it adds, why, and a selection, `select`, for a check that
  takes one: the slow test group, files or walkthroughs it runs; never removes one; the tool's help
  for `checks` and `select` names the full pick, and `select`'s says a pick of a check that declares
  `needsSelect` is refused without one), `merge.resolve` (an entry, its judgement, `no-behaviour-change` (with
  `contents`, each resolved file's text, which Sova commits in the scratch copy, or the commit of
  its resolution), `chat-fixes` (with its diagnosis), or `needs-user` (with its question and
  choices for the user; `behaviour-differs` is taken as the old word for it), the files, both sides
  and the proposal in plain words; `chat-fixes` and `needs-user` carry no contents and are refused
  with them), `merge.rule` (an entry, its
  ruling and the text: `chat-fixes` with its diagnosis (on a blocking review, optional: the
  thread's note, §chat.merge-queue/thread-powers, §app.merge-queue/send-back), `try-again`, also its
  other approach after a
  "Can't", `check-again` with why, only while a chat's "Can't" that nothing on the branch needs
  fixing waits for the thread (the entry back in line as it is, at the front, at the newest commit
  its Land covers, its run counting one try if it fails,
  §app.merge-queue/standing-approval), or `needs-user` with the question and at most 4 choices, on a failure, a blocking review
  or a "Can't", §app.merge-queue/needs-user; and, naming the request, `checked` or `beyond` for a
  fix, with what it changes beyond the request, §app.merge-queue/standing-approval), `merge.retry`
  (a project paused for the machine, or an entry whose user's Land still stands, put back in line
  and counted against its tries, §app.merge-queue/tries; never an entry the user removed, out of
  tries or waiting for the user's decision), `merge.restart`, `merge.live`, `merge.test` and
  `merge.names` (§chat.merge-queue/thread-sandbox), `merge.ask` (the question for the user, its choices,
  and the entry it is about: §chat.merge-queue/asks) and `merge.hold` (a project and `action`: `set`
  holds the queue's new starts for 5 minutes, set again renewing them, and `clear` lifts the hold;
  it answers the hold now: §app.merge-queue/empty). Each but `merge.hold`, which names no entry,
  takes an optional `note`, recorded on the entry.
- **The review step's**: `merge.review` (a run, its verdict `ok`, `notes` or `blocking`, and the
  reviewer's text, whole up to the longest its format allows).
- **The branch's chat's**: `merge.respond` (a request by its id, `rq_…`, and the answer: `fixed`
  with what changed, a commit, drafts or both; `needs-you` with the question and its `choices`; or
  `cant` with why: §chat.merge-queue/answers).

**Who may call each verb, and only where the queue serves**: §app.project-services/merge-callers.
The user's verbs are the operator's, and pass only on the user's own click in Sova's page or a
proven click from another of their computers.

The Land, Land All, Cancel, Remove from Queue, Pause, Resume, Accept, Land Anyway, Try Again, Start Fresh,
Clear, Clear All, Run Dry Run, Run Dry Run Again and Stop Dry Run actions are catalogue commands pointing at these verbs
(§app/commands). Send Back, Land This Commit Again, Land Newest Commit and Send Answer are retired
from every screen. Catalogue ids are append-only (§app.commands/catalogue): the verbs' entries
(`project.verb.merge.answer`, `project.verb.merge.reply`) keep their ids, and an entry retired with
these actions keeps its id in the catalogue's retired list, never reused.

## §app.project-services/merge-callers — Who calls the merge verbs, and where

**Callers.**
- The operator (the routes, the CLI, the Land and Cancel controls) calls the user's verbs (add,
  cancel, pause, resume, answer, reply, fresh, clear, setup), `merge.try` (Run Dry Run), the stop verb
  (Stop Dry Run) and the reads,
  and may write a note or hold the queue (`merge.hold`). Only the operator calls the user's verbs:
  no chat relays the user's answer with `merge.reply`, which a chat's script is refused; a question
  asked in a branch's chat is answered by the user's own next message there
  (§chat.merge-queue/asks). On the user's route every merge verb but the reads and `merge.try`
  (`merge.add`, `merge.cancel`, `merge.answer`, pause, resume, fresh, clear, setup and the rest)
  passes only on the user's own click in Sova's page, by its cookie, or a proven click from another
  of their computers (§app.access/your-click): a request marked as from a chat, any caller key
  (blank included), the token in a header (a script, a chat's terminal, a tool), a card's command,
  an in-process call, an extension's key or a mesh peer is refused with where to click, and nothing
  changes; the route never runs it as the operator. A chat's own scripts calling the operator's
  route never act as the user on the queue: every verb but the reads (`merge.status`, `merge.logs`,
  `merge.live`) and `merge.try` is refused to them. A typed "land it" through `worktree land` stays the other way
  in.
- A typed "land it" reaches `merge.add` as the user's approval through `worktree land`
  (§chat.worktrees/tool), once the queue finds it in that chat's saved conversation
  (§app.merge-queue/typed-check); no session can call `merge.add` as a tool.
- The project's merge thread (§chat.merge-queue/thread) calls the reads and its own verbs (note,
  extend, resolve, rule, retry, ask, hold, restart, live, test, names), for its own project only;
  every merge verb's answer stays under 24,000 characters (§chat.merge-queue/thread-sandbox).
- A branch's chat calls `merge.respond` for a request the queue sent it (§chat.merge-queue/answers),
  once per request and only that chat (a worker's branch: the chat that runs the worker); never for
  a merge thread's question, and it is never an approval.
- A review step's reviewer calls `merge.review` for its own run only (§app.merge-queue/review).
- Any chat, the project's Setup chat included (§app.project-setup/trust), calls `merge.try` for its
  own project, and the stop verb for a dry run it started; `merge.setup` and every other user's verb is `forbidden` to it, as to every chat. The
  Overseers' `merge.try` is `forbidden`.
- Any other chat reads its own project's queue; anything else is `forbidden`.

**Only where the queue serves** (§app.merge-queue/served). Every verb, the operator's too, asks the
rule first, whichever way it names the project (a project, an entry, a run, a checkout or the
caller's folder). For a repository not on the Projects list every verb is refused with the error
`unsupported` and "not a project the merge queue serves: merge it into main from the chat", and
nothing is recorded or loaded. For a listed project whose merge setup isn't done only `merge.status`
(its view says it isn't served, §app.merge-queue/view), `merge.setup` (the operator's,
§app.merge-queue/setup) and `merge.try` (§app.project-setup/trial) are taken; every other verb gets
that same refusal. For a listed project whose queue is switched off, set up or not (§app.merge-queue/switch) only
`merge.status` is taken (its view says the queue is off); `merge.setup`, `merge.try` and the stop
verb are refused with "The merge queue is off for this project: turn it on in Settings → Merge Queue first.", and every other
verb gets the not-served refusal above.

## §app.project-services/self-host — When the project is Sova itself

A project whose root is the running Sova server's own checkout (the git checkout the server's code
was loaded from) is Sova hosting itself. On it, a verb that stops or restarts the main checkout's
instance (slot 0) — `apply`, `down`, `reset` and `teardown` — always needs the operator's confirm,
whatever the caller and whatever its switches: the operator passes `confirm` (the CLI's
`--confirm`); every other caller gets `needs-confirm` ("…stops or restarts the Sova server's own
checkout: the operator does it…"). Confirmed, it goes ahead whatever the chats are doing. Every
chat, worker and hidden chat runs in a process of its own (§app/chat-processes), so stopping or
restarting the server cuts none of them off. Instances of the project's other worktrees
are not affected: their verbs follow the ordinary rules. When slot 0 adopts a unit
(§app.project-services/adopt), of this project or any other, the same rule guards its `apply`, and
`down`, `reset` and `teardown` of it are refused outright. `apply` of this server's own checkout passes
only on your own page, or a page on another of your computers with its proof, whatever the `confirm`
(§app.access/your-click): anything else answers `forbidden`, in the refusal of §design.copy-deck/your-click.

## §app.project-services/test-copy-packages — A test copy of Sova runs its branch's packages

On Sova's own project (§app.project-services/self-host), a test copy (a branch's running copy from
`create` or `up`, §app.project-services/create) runs the packages its branch lists. Its setup copies
the main checkout's installed packages, then makes them match the branch's package list. That step
runs again whenever the branch changes its packages or how they install (`package.json`,
`pnpm-lock.yaml`, `pnpm-workspace.yaml`) or either script that copies and matches them
(`scripts/copy-tree.mjs`, `scripts/copy-node-modules.mjs`), so a refreshed copy is never left on
master's packages. The main checkout's own installed packages are never changed by it. When this
computer lacks a package the branch needs, the test copy's setup downloads it. A landing copy (the
merge queue's, whose steps all run with `SOVA_VERB=merge`, §app.merge-queue/run) skips that match:
the Land's own offline install stays the one place a Land installs packages, and a package this
computer never downloaded still stops the Land, asking you to install it once
(§app.merge-queue/blame).

## §app.project-services/adopt — Slot 0 adopts a unit Sova did not start

A `cmd` checkout service may say `adopt: {unit, ports}`: in slot 0 (the main checkout) it is not
started by Sova but is that unit, installed and run by the operator: the systemd user unit, or on
macOS the launchd agent in the user's GUI domain whose label is the unit's name without `.service`
(Sova's own definition adopts `sova-runtime.service` on 4800: the agent `sova-runtime` on macOS).
`unit` is a whole service name (`<name>.service`),
never one of Sova's own (`sova-svc-…`, `sova-hook-…`, `sova-restart-…`); `ports` gives each of the
service's ports the fixed port the unit listens on, which no slot's allocation may give any service.
At most one service adopts, never a static, container or shared one, and the key is inside the
hash. Every other slot runs the service as usual, on its allocated ports.

On an adopted slot 0, Sova only reads the unit (`systemctl --user show`; on macOS `launchctl print
gui/<uid>/<label>`, with when its main process started and the memory of that process's tree read
from `ps`), whatever its supervisor:
status shows the service with the unit's name, its main pid, its memory (its processes' own memory,
measured as for any other service, §app.project-services/status-logs) and readiness on the
unit's ports, `ready` once that answers, else from the unit's state, and a detail saying it is the
adopted unit and when it started (for the server's own unit, "this server" and the commit it
loaded); the copy is wanted running. Logs read the unit's journal (on macOS, the last lines of the
file launchd writes the agent's standard output to). `create` records the instance and
runs no setup or data step there; `up`, `down`, `reset` and `teardown` answer `refused-slot0` ("…is
the adopted unit …, which Sova never starts or stops"), as does a test run that needs the adopted
service. `apply` is the one verb that changes it, under the self-host rule
(§app.project-services/self-host) for every caller and project: the operator, confirmed. Then the
service's `build` runs when declared and changed, and instead of a reload Sova schedules the unit's
restart 3 s out, long enough for the answer to get out: `systemd-run --user --on-active=3s` running
`systemctl --user restart <unit>`, each schedule a transient unit of its own (on macOS, a process in
a session of its own that waits the 3 s and runs `launchctl kickstart -k gui/<uid>/<label>`, which
outlives the restart it causes). The step says "restart scheduled", and `apply` answers at once
without waiting for readiness, since the server may be the unit it restarts. Any caller but the operator gets
`needs-confirm`, its message naming only the CLI's way (`sova-project apply … --confirm`): the
Running Copies tab offers no Apply (§app.project-services/services-ui). Nothing checks for
busy sessions, and nothing is held: a restart cuts off no chat, worker or reply
(§app/chat-processes). A unit that is not loaded answers `not-found`; a host where `systemd-run`
can't schedule it (on macOS, where that process can't be started) answers `unsupported`; nothing
restarts in either case.

## §app.project-services/on-merge — The main checkout's copy follows main

- **What reloads.** Whenever main's HEAD moves (the commit the project root's checkout has checked
  out), Sova runs `apply` (§app.project-services/apply) on the main checkout's copy (slot 0) for its
  services that declare `onMerge: "reload"` (§app.project-services/contract) and that the copy wants
  running, as Sova itself (the `system` caller, §app.project-services/callers): each one's `build`
  when its fingerprint changed, then its `reload`. Other services, other slots and a stopped
  service are left as they are: onMerge never starts anything. Main's definition is the one read,
  and it runs as written.
- **When.** At once after Sova's Merge Branch (§app.project-overseer/coding-worktrees), never
  holding the merge up; otherwise within 5 minutes, by a check of the HEAD of every project with a
  main checkout copy (a hand `git merge`, a release, the operator's own commit or checkout). The
  HEAD last seen per project is kept in `<state root>/project-services/on-merge.json`, so a move
  while Sova was stopped is found at its next check. A project's first check only records its HEAD,
  except right after Merge Branch, which moved it. One check runs per project at a time: a move
  reloads once.
- **Never on Sova itself.** On the checkout this Sova server runs from
  (§app.project-services/self-host) nothing reloads; the note says so. An adopted slot 0
  (§app.project-services/adopt) is under the self-host rule, which refuses the system caller.
- **A note for each outcome.** Each outcome is a line in the project's registry feed, shown in the
  **Recent** list on its Running Copies tab (§app.project-runtime/software-card), and the server's log: "Main moved to {sha7}: onMerge
  reloaded {services} on the main checkout's copy.", "Main moved to {sha7}: onMerge could not
  reload {services}: {reason}." (an archived project's apply is refused, §app.organizations/archive-copies,
and the reason is its refusal) or "Main moved to {sha7}: onMerge never reloads the checkout this
  Sova runs from; Restart Sova in Settings → General picks it up." The newest 10 per project are kept. A move with
  nothing carrying the key running writes no line.

## §app.project-services/services-ui — The Running Copies tab and Running branches

The operator sees and drives every running copy from two places, both on this host's engine.

- **The Running Copies tab** (`#/projects/<pid>/running-copies`; it was named Branches, and
  `…/branches` still opens it; `…/services` is no address of it) reads
  `GET /api/projects/:pid/services`: the
  project's status (§app.project-services/status-logs) with, per service, the port its readiness
  probes over HTTP (a static service's first port too, at `/`) and that path; per copy, its entry
  (`open: {endpoint, port, path}`) when the copy's own definition declares `open`
  (§app.project-services/contract) and the copy has that port; and whether the main
  checkout's definition declares sensitive data; and the copy limit, `limit: {value, source (machine
  or file), file (the file's own value, or null), copies, running, over (the over-limit sentence, or
  null), usable (how many slots of 1 to 16 the layout can use), unavailable (one sentence per unusable slot), places (how many of the usable places are stopped, used elsewhere and free, free absent where other programs were not checked), estimate (what a copy takes, or null), host: {totalBytes, availableBytes}}`. It is read every 5 seconds while the tab shows. Under the heading "Running copies" ("Live copies of
  the app on this host, 1 per slot."), the copies are in two groups, **In use** ("{r} running · {s}
  stopped") and **Can go** (§app.project-services/free-up-slots); in each, one row per copy: the
  main checkout's (slot 0) first, named
  `main`, then each branch copy by slot. A row shows the branch, `slot {n}`, each checkout service's
  ports (a port with HTTP readiness is a link to its `/` as Open is, never the readiness check's path), the copy's
  memory (the sum of its services' memory, each process's own memory as the resource monitor
  measures it, as a project card counts a copy, §app.projects/home-glance, which leaves out Sova's
  own server; none shown until one is read, never a bare "—"), its state as a chip
  (Running, Starting, Restarting, Degraded, Failed, Stopped, Absent; Failed, error, while a service
  gave up retrying, §app.project-services/supervisor, with the failed block below; Restarting, warn,
  while a service failed and is retrying within its restart limit and none gave up, named under the
  row "{service} failed · restarting, try {n} of 5" (status's `restarting`,
  §app.project-services/status-logs), in place of Starting; Starting while the copy is degraded only
  because a service is still starting, none failed, retrying or degraded; any other service that is
  not ready is named under the row with its state), and who created it ("by you", "by a coding session", "by its overseer", "by the Overseer",
  "by conformance"; the caller's tag is its title). While the main checkout has no copy, "The main checkout has no copy here yet." and **Start
  Main** (`up` of the project) sit under In use's rows (not while archived). Shared services are listed in their own block
  under the copies, once each, with their ports, state and memory, and Start and Stop of their own.
- **The failed block**: under a Failed copy's facts, for each service that gave up (status's
  `giveUp`), what failed and how many times: "{service} failed {n} times in a row and stopped
  retrying" ("{service} failed {n} times in an hour and stopped retrying"; where the system's own
  limit stopped it, "{service} was stopped by the system limit after {n} tries"), then "Last try:
  {time} · exit {code}" ("exit unknown" with no exit code), its last 5 log lines in mono, oldest
  first, and "Start runs it again." The row's actions are Start, Logs and, on a branch copy,
  Teardown.
- **The copy limit** (§app.project-services/instances) opens the tab, above the rows: "{n} copies on
  this host, {r} running · up to {cap} at once on this machine" ({n} counts the copies in the
  project's usable slots, the main checkout's, conformance's and any record outside the usable slots
  not counted; {r} is the copy limit's own count of running copies, §app.project-services/instances,
  the same figure as the project card's, so a running record outside the usable slots counts in it),
  then where the limit comes from, "set on this machine" or "from the
  project's file", and **Change**. Change opens an inline editor in its place: a number field (1 to
  16), **Save**, **Cancel**, and while this machine's value is set **Reset to File's Value**, with
  the hint "The project's file says {n}." (or, with no valid file, "The project's file sets none: 4
  applies."); a value outside 1 to 16 reads "The copy limit is a whole number from 1 to 16." under
  the field and nothing is sent. Save and Reset run `PUT /api/projects/:pid/services/limit {cap | null}` from Sova's
  own page only (as a Settings card's Apply, §app.project-overseer/settings: a chat's key, the token
  in a header, the Overseer's sender mark, an extension's key or a peer is refused, 403), and each
  change is a line of the project's Settings history. A value outside 1 to 16 is refused in words.
  While more copies run than the limit allows, a warn line under it says "{r} running, {k} over the
  limit of {cap}: no new copy starts until {k + 1} stop."; nothing is stopped. While the
  definition's layout leaves a slot of 1 to 16 unusable, a line names each ("Slot 14 is unavailable:
  its ports overlap slot 10's."), and while the usable slots number fewer than the limit, "Only {n}
  slots are usable, so at most {n} copies run at once." A line reports the same counts as the
  project's card, by the same rule (§app.projects/home-glance): `{f} of {u} places free · {s}
  stopped · {e} used elsewhere`; on a host whose other programs can't be checked, `{s} stopped · {e}
  used elsewhere · Other programs were not checked`, with no free count.
- **The cost line**, under the limit: "Each copy takes about {steady} (up to {peak} at peak), so {cap}
  copies need about {cap × steady}. This machine: {total}, {available} available now." in the warn
  tone when {cap × steady} is more than what is available now; a warning, never a refusal. The
  per-copy figures are the larger of conformance's two scratch copies' steady and peak readings
  (§app.project-services/conform) from the newest passing stamp of the main checkout's current
  definition; with none, from the newest stamp of an older definition that has a reading, the line
  then starting "Measured {date} on an older definition: each copy took about …"; with neither, "Not
  measured yet: the Project verbs chat on this tab's setup line measures it." (and still this machine's memory).
- **The setup line** ends the copy-limit card: whether the project's services are set up, with
  **Set Up with a Chat** (with a short explanation of running copies while never set up) or
  **Change Setup…**, both opening the project's one Project verbs chat, or the one sentence that
  says why it can't start, the live run's strip and a proposed run's review
  (§app.project-runtime/software-card). The tab's other parts read as before whatever it says.
- **Open**: while a copy has an entry and the entry's own service is ready, whatever the copy's
  state (Degraded or Starting included), Open is its row's first action and carries the row's one
  plain-button weight: a link to the copy's entry (port and path) in a new tab, opened with its
  menu as a copy's own link is (§app.outside-links/opening), and the verb the state calls for
  (Start, Stop) joins the ghost group with Share and Logs. While that service is not ready, or without an entry, the row offers no Open and
  is drawn as it is without one; its port links stay as they are.
- **Actions per copy**: a copy's verbs on the page are only these four, each only where the copy's
  state allows it: **Start** (`up`) while it is stopped, absent or degraded; **Stop** (`down`) while
  it is running or degraded; **Logs** always; **Teardown** (`teardown`) on every copy but the main
  checkout's (slot 0), which the engine never tears down. The page offers no Apply and no Reset
  (Start Main stays): those verbs stay the agents', through their own tools
  (§app.project-services/callers), and the route below still runs them. Each runs as the operator through
  `POST /api/projects/:pid/services/:verb` (`{instance, services?, confirm?, lines?}`), which answers
  the verb's result with the status of its exit class. Teardown, and Stop of a shared service, ask
  first: the first click turns the button into its confirm ("Confirm Teardown"), the second runs
  it with `confirm`, and leaving the button disarms it. While a verb runs its button says so
  ("Stopping…") and the other buttons wait. A refusal is a sentence under the row, the engine's
  message without the CLI's `(sova-project …)` hint: `needs-confirm` adds "Press it again to
  confirm." and arms that button, so its next click sends `confirm` (Stop of a copy with an active
  link, or Stop of Sova's own main); `busy` adds "Try again once they are idle." unless the
  message already says when; any other failure is its message alone. A done verb toasts what it did
  ("Stopped main.", "Tore down feat-x. Its slot is free.").
- **Logs** opens the copy's logs over the page (a modal; a sheet at folded width): its last 200
  lines (`logs`, `lines: 200`), oldest first, each with its 24-hour time and its service, in mono,
  re-read every 3 seconds while open and kept at the bottom unless the operator scrolled up; Close,
  Escape or the scrim closes it and focus returns to the Logs button.
- **Free Up Slots**, beside Can go's name, removes in one go the branch copies that can go: landed,
  or left by the merge queue (§app.project-services/free-up-slots).
- **Previews** and **Recent**: under the copies, the **Previews** card (§mesh.public/preview-card),
  then the shared services' block, then the registry's **Recent** list, closed when the tab opens
  (§app.project-runtime/software-card).
- **Narrow**: below 480px of the tab's width each row stacks (facts, then the actions wrapping
  under them), and nothing scrolls sideways.
- **Running branches** on `#/projects` (`GET /api/services`): one section listing, for every project
  on this host with a copy or shared service that runs now, standalone or placed, each running copy
  (branch or `main`, slot, state as on the tab, memory; while the copy has an entry whose service is ready (`open.ready`),
  its name is a link to that entry, as Open is on the tab) and each running shared service, with a
  **Stop** that stops it (`down` as the operator; an adopted main has none, its "Runs as {unit}" line stands there instead; a shared service's asks first, and a refusal reads as on the
  tab). It is read every 15 seconds. The project's name links to its Running Copies tab, with "In {org}"
  while placed. A copy whose root no registered project holds is listed under its folder, without a
  link. With nothing running it says "Nothing runs on this host now. Copies you
  start show here."
- **Share** (§app.project-services/share): a copy's row offers **Share** while the copy is running
  and its status lists share endpoints (`share.endpoints`). It opens a form under the row's facts: the endpoint
  (`<service>.<port>`) as a select, the expiry as 1 to 7 days (1 by default), the preview warning
  for that endpoint's port, and **Share Copy** / **Cancel**. While the chosen endpoint's service is
  not ready, Share Copy waits and the form says "This copy isn't running {service}: start it
  first. Sharing never starts anything." Otherwise Share Copy runs `share` with
  `{endpoint, days, confirm}`, then copies the link (it is kept in the page, so Copy Link works
  even when status keeps no URL) and toasts "Shared {endpoint} of {copy}." The copy's active links
  (status's `links`) are listed across the row's full width under its facts and actions, each a
  chip ("web.http · expires in 5 hours") with its **Copy Link** (when the page knows its URL) and
  **Delete Link** on the same line, the three wrapping together as one group (Delete Link: the first
  click asks "Delete?" and shows "The link stops working for good. The copy keeps
  running." under the group, the second runs `revoke` of that link, reading "Deleting…" until it
  answers; done: "The {endpoint} link of {copy} is deleted."). While the main checkout's definition declares sensitive data, every
  copy's Share is disabled and the row reads "Derived from production: copies are never shared.";
  otherwise, while the engine says a copy can't be shared (`share.refused`), Share is disabled with
  that sentence under the row.

On an adopted slot 0's row (§app.project-services/adopt: a service of its definition adopts a unit)
no verb and no Share are offered: only **Logs**, under the line "Runs as {unit}.", and, as on every
row, **Open** while the copy has an entry whose service is ready (Sova's own declares none, so its
row is Logs alone). Its guarded
restart (Apply) is not on the page: for Sova's own main the user restarts Sova with **Restart
Sova** in Settings → General.
Start, Stop, Reset and Teardown, which the engine refuses there with `refused-slot0`, are not
offered, and Start Main still answers `refused-slot0`, shown as the engine's sentence.

## §app.project-services/free-up-slots — In use, Can go and Free Up Slots on the Running Copies tab

The Running Copies tab (§app.project-services/services-ui) splits the copies into **In use** and
**Can go**. A copy can go when:

- its branch landed: the project's coding session on that worktree or branch reads merged, with
  commits of its own or a recorded merge and none since (§app.project-overseer/coding-worktrees),
  or a session's tracked worktree at that path reads merged, or merged into its target with the
  merge queue saying it landed; its row says "landed {time}" ("landed" when the time isn't known);
- or the merge queue made it (its checkout is the queue's own copy, `<parent>/.worktrees/<repo>-merge`)
  and it is stopped: "left by the merge queue". Running, a check uses it, so it stays in use.

Never the main checkout's copy (slot 0) or an adopted one. A copy that has only sat idle doesn't
count: the engine keeps no idle time per copy. In use's count reads "{r} running · {s} stopped";
with none in use, "No copy is in use. The ones under Can go are landed or left by the merge queue."
(or "No copies on this host."). Can go's reads "{n} copies · {n} slots back" ("1 copy · 1 slot
back"), or "nothing to free"; with none, "{n} copies in use. None ready to tear down." and "Copies
show here once their branch lands, or when the merge queue leaves one stopped."

**Free Up Slots · {n}** (destructive) beside Can go's name opens a dialog: "Free up {n} slots" ("Free
up 1 slot"), "These copies stop and are removed. Each is landed or left by the merge queue.", one
line per copy ("{branch} · slot {n} · {why}"), "The branches, commits and sessions stay. Removing a
copy can't be undone, but you can start a new one.", and **Cancel** · **Remove {n} Copies** (**Remove
1 Copy**, destructive), focus starting on Cancel; Escape, Cancel or the scrim closes it. The list is
the one shown when it opened. Removing ("Removing…") runs Teardown of each copy in turn, confirmed,
as the operator; done: "Removed {n} copies. Slots {list} are free." ("Removed 1 copy. Slot {n} is
free."); a copy whose teardown is refused stays, its sentence under its line in the dialog, which
then offers only **Close**. With no copy that can go, the button reads **Free Up Slots**, disabled,
with "Nothing has landed or been left by the merge queue." beside it.

## §app.project-services/deploy — How a project ships

A definition may declare `deploy: {targets: {<name>: target}}`, 1 to 10 targets in declaration
order, each where the project ships (production, staging), parsed as strictly as the rest of the
definition: an unknown key, a wrong type, a shell string or an unknown template variable makes the
whole file invalid. A target is `about` (one sentence of at most 200 characters, no template),
`branch` (the branch a commit must be on to ship there; default the main checkout's), `requires`
(`{tests: smoke|full|none}`, default `smoke`; any but `none` needs the definition's `test`),
`credentials` (`[{name, kind: env|ssh|tool-login, check}]`, each name once: an `env` credential is a
variable name, never one Sova sets, whose value is set on this host in `host.json` beside the host
variables, never in the repository; an `ssh` or `tool-login` credential lives in the tool's own store,
which Sova never reads; `check` is an argv whose exit 0 says the credential works), `plan` (read-only
steps, a dry run), `build` and `steps` (at least one) (each step `{id, run, timeout?}`, `run` an argv,
`timeout` default 600 s, at most 1800, at most 30 per list), `verify` (`{http, expect?, timeout?}`: an
`http://` or `https://` URL that must answer `expect`, default 200, within `timeout`, default 30 s) and
`rollback` (required: `{steps}`, `"redeploy-previous"` or `{none: "<reason>"}`) and `releases`
(optional, only `"only"`: only a published, not withdrawn, numbered release ships there,
§app.release/deploy). Its templates read
`${host.<NAME>}` (each name in the top-level `host`), `${commit}`, `${target}`, `${checkout}` (the
deploy's fresh checkout) and `${branch}`, and nothing else. A target is never an instance: the deploy
verbs (`deploy.check`, `deploy.plan`, `deploy.run`, `deploy.status`, `deploy.logs`, `deploy.rollback`,
`deploy.request`) name it by `target` and answer the one result shape with their own key, `deploy`.
The deploy section has a hash of its own, the deploy hash (its canonical JSON without timeouts),
outside the definition's: a plan is bound to it (§app.project-services/deploy-plan). Deploy state
lives in `<state root>/project-services/deploy/`.

## §app.project-services/deploy-check — Proving a recipe offline

`deploy.check {project, ref?}` proves the recipe at `ref` (default main's HEAD) without running any of
it: in a fresh checkout of that commit that Sova cuts beside the project
(`<parent of the main checkout>/.worktrees/<repo>-deploy-<name>`, never under the state root) and
removes afterwards, the
recipe parses; each step's program (`${host.…}` resolved here) is executable in that checkout or on
the PATH; each host variable it reads and each `env` credential is set on this host, by presence, its
value never shown; an `ssh` or `tool-login` credential is left to its check at plan. It contacts no
target and runs no step, check, build or verify. Its checks are like doctor's: `ok` is false when one
fails, and the exit is still 0. A stamp per project and deploy hash is kept. A ref with no
definition, no deploy or no such commit is `not-found`; an invalid definition, `invalid-definition`.

## §app.project-services/deploy-plan — A plan, good for 15 minutes

`deploy.plan {project, target, commit?}` checks one commit for one target of main's recipe and
answers a plan. The commit is the one named,
else the tip of the target's branch. In this order, each a check `{id, ok, detail}`: the commit is on
the target's branch (`branch`) and on that branch's upstream, read again from its git remote
(`pushed`; never a deploy target); main's working tree has no uncommitted change (`dirty`); then, in a
fresh checkout of the exact commit that Sova cuts beside the project, as `deploy.check` does (never
main's working tree, never under the state root): every
host value the recipe reads is set (`host`); the required tests (`tests`: the smoke selection or the
full suite, run as `test` runs them in an instance of that checkout, its setup first (`setup`), torn
down afterwards); each credential check, and each plan step, as a unit of its own with the `env`
credentials in its environment, their values redacted from what it says. A target that takes
`releases: "only"` also checks that the commit is a numbered release of the project's tag pattern
with no `withdrawn/<tag>` marker (`release`; §app.release/deploy), else `deploy-refused`. A commit not on the branch
or not pushed, an unset host value, or a failed credential check or plan step is `deploy-refused`, for
good. Required tests that failed or didn't run, and a dirty main, are `needs-override` unless the
operator typed a reason (`overrideTests`, `overrideDirty`, at most 300 characters), which the software
feed records ("You let the plan of {commit7} to {target} through without its required tests passing:
"{reason}"" / "…with main's tree dirty: …"); an overseer's plan is never let through. A plan answers
its id (`pl_` and 16 hex, a digest of the commit, the deploy hash, the target and the steps, checks
and verify as rendered with this host's values), its checks, the overrides, what it will run, its verify
and its expiry: 15 minutes, once. An operator's plan of a target clears an overseer's request for it.

## §app.project-services/deploy-run — Shipping a plan

`deploy.run {project, plan, confirm}` ships a plan, the operator's alone, confirmed (`needs-confirm`
without). It is refused (`deploy-refused`) when the plan already ran, expired, or no longer holds: the
recipe's hash moved, this host's values render differently, or its checkout is gone; and `busy` while
the target is deploying (one deploy at a time per target, a lock its runner holds as itself). It
answers at once with the deploy's record, running: `{id: dp_…, target, kind, commit, planId,
deployHash, by, startedAt, endedAt, state, steps: [{key, exit, ms, timedOut?}], verify, overrides,
detail?}`. The deploy runs as a transient unit of its own (systemd's, else a detached session), so it
outlives a restart of the server: by argv, in the plan's checkout, it runs the build
steps then the steps in order, with the `env` credentials in their environment (read from a 0600 file
it deletes at once), writing every line of output to the deploy's log with each credential's value
replaced by `[redacted:<NAME>]`, stopping at the first step that exits other than 0 or times out
(`failed`, "{step} exited with {n}"), then verifies, retrying the URL until it answers `expect` or
the verify's timeout passes (`verify-failed`, "{url} answered {status}, expected {expect}"), else
`succeeded`. The server reads the record as it goes; a runner that died without ending it is
`interrupted`, and after a server start each deploy still running is read again. The software feed
says "Deploying {commit7} to {target} ({id})." and, at its end, "Deployed {commit7} to {target}; {url}
answered {status}." or why it failed; the plan and its checkout are then removed.

## §app.project-services/deploy-status — Status, logs, rollback and requests

`deploy.status {project, target?}` answers each target main declares (and any with history that main no
longer declares): its standing (§app.project-runtime/deploy-standing), its last deploy, the last
verified commit, its rollback, an overseer's open request, with the target's last 20 deploys when one
is named. `deploy.logs {project, target |
deploy, lines?}` answers a deploy's log (the target's latest by default; at most 500 lines),
redacted when it was written. `deploy.rollback {project, target, confirm}` is the operator's alone,
confirmed: it plans and runs the target's undo, its rollback steps at the commit it runs now, or
`redeploy-previous`, the last verified commit before that one deployed again, planned like a deploy
(branch, pushed, host values, credential checks; no tests and no dirty check, since it shipped
before); a target whose rollback is `{none}` answers `unsupported` with that reason, and with no earlier
verified deploy `not-found`. `deploy.request {project, target, commit?, why}` is an overseer's ask that
the operator ship, one per target (a newer one replaces it); the project's registry feed (the **Recent**
list on its Running Copies tab, §app.project-runtime/software-card) says "The project overseer asks
you to deploy {commit7} to {target}: {why}" (or "The Overseer …"); the operator's plan of that target,
or `deploy.request {target, dismiss: true}` ("You dismissed the request to deploy {target}."), clears
it. A target whose latest deploy failed, failed its verify or was interrupted, until a later one, and
each open request, are act-tier attention items of no session (§app.overseer/attention-digest), kinds
`deploy-failed` and `deploy-request`, linked to the project's Deploy tab (`#/projects/<pid>/deploy`)
and never pushed.

## §app.project-services/deploy-callers — Who may ship

The deploy verbs' reads, `deploy.status`, `deploy.logs` and `deploy.check`, are anyone's with the project
in scope (a coding session's and a project overseer's own project). `deploy.plan` is the operator's,
and the global Overseer's in a turn the user started. `deploy.run` is the operator's, confirmed, from
the project's Deploy panel or `sova-project deploy.run --plan <id> --confirm`, and otherwise only the
project's own **deploy act** (`deploy/run` on the project's statechart, power `deploy`,
§app.project-overseer/autonomy-levels): a project overseer (on its own, column overseer; or in the
operator's turn, unrestricted) or the Project Assistant (column assistant) sets it off, it waits the
waiting period like any act that reaches the code (Cancel in Needs you; none in the operator's turn),
and when released it plans and runs the project's own deploy recipe, which decides by itself whether
it ships. A plan that needs an override (failing tests, a dirty tree) is refused to it: overrides are
the operator's alone. Outside that act a project overseer's or the assistant's `deploy.plan` or
`deploy.run` is `forbidden` ("A deploy is the operator's: raise it with deploy.request {target,
commit?, why}, and the operator opens its plan."). `deploy.rollback` and clearing a deploy request are
the operator's alone (`sova-project deploy.rollback --target <name> --confirm`). `deploy.request` is
the overseers' and the assistant's, always, with `deploy` Off too; a coding session's, the Setup
chat's included (§app.project-setup/trust), is `forbidden`. Conformance and Sova on its own never deploy, and a coding session never ships or asks.
Each verbs tool's own description says who ships through it: the project overseer's, that `deploy.run` (or
`deploy.plan`) sets off the project's deploy act under the deploy power, with no overrides, and that
`deploy.rollback` is the operator's; a coding session's, that it never ships or asks; the global Overseer's,
that shipping is the operator's and `deploy.request` raises it.

## §app.project-services/slim-tools — An ordinary main chat's `project_verbs`: only what it may call

Every main chat Sova hosts takes the slim forms (§app.settings-dialog/slim-tools), so an ordinary main
chat's `project_verbs` lists only the verbs it may call (the instance verbs but share, the deploy reads, the merge
reads, merge.try, merge.stop-try, merge.respond, the release reads) and the params they take, in plain words, with a
description naming only those. Sova's own chats (the merge thread, its reviewers, the release chat, by their Sova
profile) keep the whole tool, and so do workers and team members, word for word as before. The server still declares
and runs the whole tool; the chat's own process, which knows its profile, narrows the declaration.
