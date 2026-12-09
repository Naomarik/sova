# `.sova/project.json`, the contract

One JSON file at the checkout's root, `"version": 1`, parsed strictly: an unknown key, a wrong type,
a bad name, a dangling or cyclic `requires`, or an unknown template variable makes the whole file
invalid (`invalid-definition`, naming the JSON path of the first problem). Names are lowercase
letters, digits and hyphens, starting with a letter, at most 31 characters. Every command is an
**argv array** of non-empty strings, never a shell string: use `["sh", "-c", "…"]` only inside a
project script, never in the definition. `project-verbs.mjs check` parses it with Sova's own parser.

Canonical form (`project-verbs.mjs fmt`): 2-space JSON, keys in the order below, services, data,
ports and env in declaration order.

## Top level
| key | value |
|---|---|
| `version` | `1` |
| `slots` | `{cap}` (`cap`): the project's default for how many copies besides the main checkout's may run at once, 1–16, default 4; only the main checkout's saved value counts, and a limit set on the machine (the Branches tab) overrides it. The main checkout's port numbering numbers every copy. Copies take slots 1 to 16 whatever the limit; conformance uses 17 and 18 |
| `host` | names (`A-Z0-9_`) of host variables kept in Sova's state, read as `${host.NAME}`; never put their values in the repo |
| `sources` | the checkout files the definition was derived from (at most 50, relative, each once). Drift is a change to one of them at HEAD. Not hashed |
| `setup` | steps `{id, run, inputs?, timeout?}` run at create, in order; skipped while the rendered argv and the hash of `inputs` (checkout files) are unchanged |
| `data` | `{name: resource}` in declaration order, below |
| `services` | `{name: service}` in declaration order, below. Absent or empty is valid (a library, or a project the queue only checks): `up` then starts nothing |
| `open` | `{endpoint, path?}`, below: the app's entry point, where a person opens it. Required for every project with a page; absent only for a library or an API-only project. Not hashed |
| `hooks` | `probe` (`{run, timeout?}`, a step): conformance calls `<run> write <token>` and `<run> read <token>` (exit 0: the token is there) |
| `test` | `{run, requires?, timeout?, smoke}`, below |
| `share` | `{endpoints, maxDays?, allow?}`, below: what a running copy may share as a preview link. Absent: never shared. Hashed |
| `deploy` | `{targets}`, below: how the project ships. The Project deploy playbook writes it, never this one; keep it byte for byte as you found it. Outside this hash, under its own (`deployHash`) |
| `merge` | `{target?, push?, checks?, install?, regenerate?, review?, land?, request?}`, below: how the merge queue lands branches. Outside this hash |
| `release` | `{playbook, tag?, scheme?, channels?, commit?, checks?, quietMin?}`, below: how the project releases. The Release playbook maker writes it, never this one; keep it byte for byte as you found it. Absent: releases are not set up. Outside this hash |

## A step (`setup`, a service's `build`, `hooks.probe`)
| key | value |
|---|---|
| `id` | the step's name (setup only), unique |
| `run` | argv (templates), run in the checkout as its own waited-for unit, stdin from /dev/null, no terminal |
| `inputs` | checkout files whose content, with the rendered argv, is the step's fingerprint (setup and build) |
| `timeout` | seconds, default 120, max 1800; the unit is killed whole at it |

## A service
Exactly one of `cmd` and `static`.

| key | value |
|---|---|
| `cmd` | argv (templates), run in `cwd` with `env` |
| `static` | a folder of the checkout Sova serves itself on 127.0.0.1; exactly one port, and none of `cwd`, `env`, `build`, `container`, `ready`; `reload` is `none`; never shared |
| `cwd` | relative to the checkout, default `.` |
| `env` | `{NAME: template}`; never a name Sova sets (`SOVA_V`, `SOVA_SLOT`, `SOVA_PORT_…`, see below) |
| `ports` | `{name: {base, stride?}}` → `base + slot × stride` (`stride` default 1), or `{name: {fixed}}` (`fixed`), the same in every slot. 1024–65535 in every slot from 0 to 18, and no two ports' ranges may meet in them |
| `requires` | services started first (a shared service requires only shared ones) |
| `ready` | `{tcp: <port name>}` (`tcp`) or `{http: <port name>, path?}` (`http`, `path`) (any answer below 500), `timeout` seconds (default 60, max 600). Without it: ready when its first port listens, or after 1 s with no ports |
| `reload` | `"restart"` (default), `"none"`, `{signal: HUP\|USR1\|USR2\|INT\|TERM}` (`signal`) or `{cmd: argv}` |
| `build` | `{run, inputs?, timeout?}`: run by apply when its fingerprint changed |
| `scope` | `"checkout"` (default: one per instance) or `"shared"` (one per project, fixed ports only) |
| `container` | `{name, engine?: docker\|podman}` (`name`, `engine`): `cmd` runs that container in the foreground; Sova removes it by name at each stop |
| `start` | `"up"` (default) or `"on-demand"`: up leaves it stopped unless named or required; a test run's `requires` starts it; down stops it. Checkout services only |
| `about` | ≤ 200 characters, a template without `${host.…}`: how a builder uses it ("Backend nREPL: clj-nrepl-eval -p ${ports.web.nrepl}"). Shown in the instance note. Not hashed |
| `isolation` | `{method, why}`: `method` one of `ports`, `names`, `process`, `container`, `netns`, `shared`; `why` ≤ 200 characters. A record for readers, never applied. Not hashed |
| `onMerge` | `"reload"` (`reload`): whenever main's HEAD moves (at once after Sova's Merge Branch, within 5 minutes after any other merge, release or commit on main), Sova runs apply for this service on the main checkout's copy (slot 0), as itself: its `build` when its fingerprint changed, then its `reload`. Only while that copy runs the service: a stopped one stays stopped. Never on the checkout Sova itself runs from. Opt in only for a server that should follow main and loses nothing by reloading; never a REPL, a long job or a datastore. Checkout `cmd` services only. Hashed |
| `adopt` | `{unit, ports}`: in slot 0 only, this service is a systemd user unit the operator already runs (`unit`, a whole `<name>.service`, never `sova-svc-…`), on these fixed `ports` (every port of the service; no slot may allocate one). Sova only reads it: up, down, reset and teardown of slot 0 are refused, and apply schedules a gated restart the operator confirms. One cmd checkout service at most, no container. Hashed. Sova's own definition adopts `sova-runtime.service`; a project you onboard almost never needs it |

## A data resource
Each has a `kind`, and may carry `sensitive: true`: its contents derive from production, so no instance holding it is ever shared. `sensitive` is inside the definition's hash.
- `{kind: "dir", path?, from?}` (`path`, `from`): a folder, by default under the instance's data dir (`${data.<name>}`); `path` places it inside the checkout (it must be gitignored). `from` is `"empty"` (default) or a template naming a folder to copy at create and reset, e.g. `"${main}/infra/datomic/data"`. Keep `from` inside the project: a copy never depends on a folder outside it.
- `{kind: "hook", provision: argv, deprovision: argv, timeout?}` (`provision`, `deprovision`): your scripts make and remove it; provision prints its ref.

## `test`
`run` (argv template) gets the selectors appended as its last arguments (none: the whole suite), runs in the instance's checkout with its env plus `SOVA_VERB=test`, `SOVA_TEST_SELECT` (JSON array) and `SOVA_OUT`. `requires` names the services a run needs. `timeout` default 600, max 1800. `smoke`: 1–50 selectors (`^[A-Za-z0-9_][A-Za-z0-9_./:*-]{0,199}$`), a small selection green on main; conformance runs it twice and wants the same counts.

The runner should write `SOVA_OUT` as JSON: `{"passed": n, "failed": n, "errors"?: n, "skipped"?: n, "failures"?: [{"name", "message"?, "file"?, "line"?}]}`. Without it the counts are null and only the exit code counts.

## `share`
- `endpoints`: `["<service>.<port>", …]`, the ports of the copy's own (checkout) services a stakeholder may open through a share link: the app's web page, its public API. Never a shared service, and never a REPL, nREPL, shadow-cljs, debugger, metrics or admin port: a link gives whoever has it everything that port does. Each at most once, at most 20.
- `maxDays` (1–7, default 7): the longest a link of a copy lasts. Every link lasts 1 day unless the operator asks for more, at most 7.
- `allow` (`false`): copies are never shared, whatever is listed (Sova itself, a tool with no stakeholder view).
A project with any `sensitive` data resource is never shared, whatever `share` says. The whole key is inside the definition's hash.

## `open`
- `endpoint`: `"<service>.<port>"`, a declared port of a checkout service (never a shared service's): the port the app's page is served on, in every copy.
- `path` (default `/`): where on that port a person lands, starting with `/`, at most 200 characters, no spaces or backslashes. The home page, never an API, health or readiness route: `ready.path` is for Sova's probe, `open.path` is for a person.
Sova's Branches tab offers **Open** on each running copy (`http://<host>:<its port><path>`, in a new tab), and conformance (suite 4) checks in scratch copy A that a `GET` of the entry answers below 500, naming its content type in the `open` check's detail (`web.http (port 41010): GET /home answered 200 (text/html; charset=utf-8)`). It exposes nothing a copy doesn't already listen on, so it is outside the definition's hash.

## `deploy`
Written by the Project deploy playbook (`system-playbooks/project-deploy`) from the operator's answers; this playbook only keeps it. `targets` is `{name: target}` in declaration order, 1 to 10, each:

| key | value |
|---|---|
| `about` | what the target is, a sentence ≤ 200 characters, no template |
| `branch` | the branch a commit must be on to ship here (default: the main checkout's branch) |
| `requires` | `{tests}` (`tests`): `smoke`, `full` or `none`, what must pass at plan |
| `credentials` | `[{name, kind, check}]` (`name`, `kind`, `check`): `kind` `env` (a host variable's value, never in the repo), `ssh` or `tool-login` (the tool's own store); `check` an argv whose exit 0 at plan says the credential works |
| `plan` | read-only steps run at plan (a dry run) |
| `build` | steps run before `steps` |
| `steps` | `[{id, run, timeout?}]` (`id`, `run`, `timeout`, default 600 s): argv run in order in a fresh checkout of the commit, at least one |
| `verify` | `{http, expect?, timeout?}` (`http`, `expect`, `timeout`): a URL answered with `expect` (default 200) after the steps |
| `rollback` | `{steps}`, `"redeploy-previous"` or `{none}` (`none`: the reason it can't be undone) |
| `releases` | `"only"`: only a published, not withdrawn, numbered release's commit ships here; absent: any commit on its branch |

Deploy templates read `${host.<NAME>}`, `${commit}`, `${target}`, `${checkout}` and `${branch}` only.

## `merge`
How the merge queue lands a branch: it merges the approved commit onto the newest `target` in a merge copy beside the project, runs the checks there, and fast-forwards the target to exactly that commit. The queue reads this section from the target's own head, never from the branch being landed.

| key | value |
|---|---|
| `target` | the branch branches land on (default: the main checkout's branch) |
| `push` | `true` or `false`: push the target after each landing (default: when an `origin` remote exists) |
| `checks` | `[{id, label?, run, timeout?, rerun?, requires?, optional?, needsSelect?, perSelector?, cwd?, env?, report?, rerunTest?, leakScan?}]` in order, 1 to 30, or `"none"` (the project has no automated tests: its landings say "No checks declared"). Absent: the `test` command, else the project isn't set up for the queue |
| `install` | `{run, inputs, timeout?}`: run in the merge copy when a branch changes one of `inputs` (a lockfile): an offline install |
| `regenerate` | `{paths, run, timeout?}`: the project's generated files (globs, at most 50, never an install input or `.sova/project.json`) and the one command that rebuilds them (timeout default 120 s, at most 1800). Read from the target's definition only. When every conflicted file (spec drafts aside) matches `paths`, the run takes the target's side, finishes the merge, runs setup and the install, then `run` with the conflicted paths (appended, and in `SOVA_REGENERATE_PATHS`), and keeps the result only on exit 0 with nothing changed outside `paths`; anything else goes the usual conflict way |
| `review` | the review kit's folder (a relative path): a fresh read-only reviewer reads each branch with it while the checks run. Absent: no review step |
| `land` | how a branch lands once its checks pass: `"local"` (the target fast-forwards to the tested commit, today's way), `"github-pr"` (a pull request on GitHub), `"gitlab-mr"` (a merge request on GitLab) or `"push-branch"` (the branch pushed, nothing more). Absent: `"local"`. A choice saved on this computer wins over it |
| `request` | the request skill folder (a relative path): how a pull or merge request's title and description are written, with its own checks on that text. Absent: Sova's plain default |
| `reuse` | `true` or `false`: whether a check's runner may reuse passes from identical code (default `true`: each check gets `SOVA_REUSE_SAMPLE`, the share of would-be-reused test files to re-check). `false`: every check runs in full (`SOVA_FRESH=1`). Reruns and release checks always get `SOVA_FRESH=1` |
| `deleteBranches` | Absent or `false`: automatic cleanup keeps a landed branch. `true`: it deletes the branch too. |
| `reviewFixes` | Only with `review`. Absent or `false`: the reviewer only reads. `true`: it may fix its blocking findings itself; the fix goes the way a chat's fix goes (the merge thread checks it, the checks run again). |
| `rules` | folder rules, at most 100: `[{paths, check, select?, why}]`, each "when one of `paths` (globs from the repository root) changes, run `check` with `select`", `why` shown beside it; read from the branch being landed. A `needsSelect` check needs its `select` |
| `remote` | the remote's name the queue fetches from and pushes to (default `origin`) |
| `squash` | `true` or `false`, merging locally: `true` lands each branch as one commit on the target instead of a merge commit (default `false`) |
| `scan` | The queue's scan for private names and secrets: `"names-and-secrets"` (the default, also when absent), `"secrets-only"` (no private names matched; nothing waits for the names interview) or `"off"` (nothing is scanned). The user's own choice in Settings → Merge Queue on a computer wins over it. |

A check: `id` a name, unique; `label` what the queue shows (default the id, at most 60 characters); `run` an argv (default `timeout` 600 s) that may use `${merge.base}`, `${merge.tip}` and `${merge.target}` beside the templates below; `rerun` `true` when its failures name test files that `run` followed by those files reruns alone; `requires` services brought up in the merge copy first; `optional` `true` keeps it out of the required set: it runs only when the merge thread picks it for a branch (at least one check is required); `needsSelect` `true`: a pick of it must name its `select` (`merge.extend` refuses one with none; a trial still runs it with none). A check also gets `SOVA_MERGE_BASE`, `SOVA_MERGE_TIP`, `SOVA_MERGE_TARGET` and `SOVA_MERGE_CHANGED` (a file listing the changed paths); one with nothing to do exits 0 and writes `{"passed": 0, "failed": 0, "skipped": "<why>"}` to `SOVA_OUT`. `perSelector` `true`: folder rules naming it with different selections run it once per selection. `cwd` the folder it runs in, from the repository root (default the root). `env` `{NAME: value}` of its own (never a `SOVA_` name; values may use the templates). `report` the test report its runner writes, read when it writes no `SOVA_OUT`: `{"junit": "<file or folder>"}` (key `junit`) or `{"tap": "stdout" | "<file>"}` (key `tap`), relative to `cwd`. `rerunTest` an argv holding `${test}`, appended to rerun one failing test by name. `leakScan` `true`: the check is a leak scan of the project's own, left out of every run while the project's scan for private names and secrets is off (each check gets `SOVA_LEAK_SCAN`: `names-and-secrets`, `secrets-only` or `off`).

## `release`
Written by the Release playbook maker (`system-playbooks/release-maker`) from the operator's answers; this playbook only keeps it. A pointer to the project's release playbook plus the facts Sova acts on itself:

| key | value |
|---|---|
| `playbook` | the project's release playbook folder (a relative path), which holds its `release.json` |
| `tag` | the numbered tag's pattern, `${version}` exactly once (default `v${version}`) |
| `scheme` | `semver` (default), `calver` or `none`: how a reported version is checked |
| `channels` | moving tags Publish moves to each new release (0 to 3, never shaped like a numbered tag) |
| `commit` | `true` (default): a release commit through the merge queue; `false`: tag-only |
| `checks` | release-only gating checks run on the release entry after the merge checks: a merge check's id, or `{id, label?, run, timeout?, rerun?, requires?}` declared here |
| `quietMin` | minutes without a report from the release chat while master is frozen before Sova says so (5 to 1440, default 30) |

## Templates
`${slot}`, `${instance}`, `${project}`, `${checkout}`, `${main}` (the main checkout), `${branch}`, `${data}` (the instance's data dir), `${data.<resource>}`, `${ports.<service>.<port>}`, `${host.<NAME>}`; `$$` is a literal `$`. Every process and hook also gets `SOVA_V=1`, `SOVA_PROJECT`, `SOVA_INSTANCE`, `SOVA_SLOT`, `SOVA_CHECKOUT`, `SOVA_MAIN`, `SOVA_BRANCH`, `SOVA_DATA`, `SOVA_PORT_<SERVICE>_<PORT>` for every port of the instance and `SOVA_PORT_<PORT>` for its own; a hook also `SOVA_VERB`, `SOVA_STEP`, `SOVA_OUT`; a test run also `SOVA_TEST_SELECT`. `<SERVICE>` and `<PORT>` are upper case with anything else `_`.

## The definition's hash
A conformance stamp proves exactly one hash. The hash covers the whole parsed definition (a data resource's `sensitive` and `share` included) except every `timeout`, readiness `path`, `about`, `isolation`, `sources`, `open`, `deploy` (hashed apart, under its own hash), `merge` and the default `start: "up"`. So rewording a `why` or an `about`, listing another source or moving the entry point keeps the proof; any command, env, port, hook, data source, `test` or `start: "on-demand"` needs a new conformance.

## Error codes
| code | exit | meaning for you |
|---|---|---|
| `invalid-definition` | 3 | the parser's path and message: fix the file |
| `invalid-request` | 3 | a bad verb argument |
| `not-found` | 3 | no such project, instance or ref |
| `not-conformant` | 2 | a verb that needs a passing conformance |
| `cap-reached` | 2 | as many copies already run as the limit in force allows (only running copies count): stop one, or ask the operator to raise the limit |
| `slots-blocked` | 2 | the limit isn't used up, but every slot of 1 to 16 is blocked (a listener or another instance on its ports): the message names each holder; never stop one |
| `port-held` | 2 | something else holds a port of the slot: change `base`/`stride`, never stop the holder |
| `dirty-worktree` | 2 | commit first |
| `unsupported` | 2 | the verb or method isn't available here (no `test` declared, no supervisor) |
| `refused-slot0` | 2 | teardown of the main checkout |
| `share-denied` | 2 | a share refused: no `share`, `allow: false`, sensitive data, an endpoint not listed, the copy not running, or an unregistered project |
| `forbidden` | 2 | not your checkout or instance |
| `needs-confirm` | 2 | the operator must do it |
| `not-ready` | 1 | a service didn't pass `ready` in time: read its log lines |
| `start-failed` | 1 | a service exited: read its log lines |
| `hook-failed` | 1 | a setup step, build, data hook or probe failed |
| `tests-failed` | 1 | the test run did not pass |
| `busy` | 4 | another verb holds the instance's lock: wait and retry |
| `deploy-refused` | 2 | a deploy plan refused for good: the commit is not on the target's branch, not pushed, or a credential check failed |
| `needs-override` | 2 | a deploy plan the operator may let through with a typed reason: required tests failed or did not run, or main's tree is dirty |
| `deploy-failed` | 1 | a deploy step failed |
| `verify-failed` | 1 | the deploy ran, and its `verify` did not answer as expected |
| `release-refused` | 2 | a release verb refused because a gate isn't met: not set up, one already open, a check failed, a step not done |
| `refused-archived` | 2 | create, up, apply, test or reset of a copy of an archived project: unarchive it first (down, status, logs and teardown still run) |

## Toolchains
- mise shims (`mise.toml`, `.mise.toml`, `.tool-versions`) refuse an untrusted checkout: give each service `"MISE_TRUSTED_CONFIG_PATHS": "${checkout}"` in `env`. Setup steps, hooks, builds and the test run take no `env`: run them through a `.sova/bin/` script that exports `MISE_TRUSTED_CONFIG_PATHS="$SOVA_CHECKOUT"` first.
