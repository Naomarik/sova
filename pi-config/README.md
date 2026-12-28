# pi-config

Configuration and custom extensions for the [pi coding agent](https://pi.dev)
(`@earendil-works/pi-coding-agent`). This directory lives in the
[Sova](https://github.com/Naomarik/sova) repository and installs from a Sova
checkout: run `~/.local/share/sova/pi-config/install.sh` for the default Sova
installation, or `pi-config/install.sh` from a checkout. Running it reproduces
the whole setup: settings, keybindings, model catalog additions, the pinned
third-party packages, and the extensions kept in-tree.

Everything in this directory is self-contained: a copy of this directory
installs with `install.sh` alone, without the web app.

## Layout

| Path | What it is |
| --- | --- |
| `settings.json` | Seed for pi's settings, including the pinned package list; merged into the live file by `install.sh`, not linked |
| `vision-delegate.json` | Fallback vision models and budget for the `vision-delegate` extension |
| `keybindings.json` | Key overrides |
| `models.json` | Extra providers (local Ollama and Ollama Cloud), models added to built-in providers (OpenAI Codex, Z.ai) and model overrides |
| `extensions/subagents/` | Background subagents with steering, wake-on-complete, fork, a monitor, and native coordinated teams |
| `extensions/claude-code/` | `claude-code` worker backend for the subagent tools, driving the installed Claude Code CLI |
| `extensions/command-palette/` | `Ctrl+P` palette over models, sessions, settings and extension commands |
| `extensions/compact-handoff/` | `/compact-handoff [focus \| cancel]`: a read-only background fork of the session writes a handoff note, which is saved to `~/.pi/agent/compact-handoffs/<session id>.md` and the session's `compact-handoff` entry, then the session compacts; after this and every later compaction the newest note on the branch is added back, hidden, right after the summary |
| `extensions/explain/` | `/explain <topic>`: one forked subagent writes a self-contained HTML explanation into `~/.pi/agent/explanations/`, kept forever and read in Sova |
| `extensions/model-policy/` | The shared model policy (`model-policy.json`): which providers and models may be used at all, and which of them subagents may be given. Written by Sova's Settings → Models tab; this extension enforces the global half in the TUI |
| `extensions/provider-limits/` | How many model requests each provider runs at once on this device (`provider-limits.json`, written by Sova's Settings → Models); requests over the limit wait instead of failing. Every pi worker loads it. Its `gate.ts` (builtins only) is imported by Sova |
| `extensions/model-levels/` | The real thinking levels of models pi has no catalog for (every `models.json` provider without a built-in base: Ollama Cloud, local Ollama), from Ollama's `/api/show` and models.dev, cached in `model-levels.json` and refreshed daily in the background; retired models drop out. Every pi worker loads it. Its `core.ts` (builtins only) is imported by Sova |
| `extensions/llm-inflight/` | Counts this process's logical LLM calls in flight (issue to end; queue waits, cooldowns and tool time never count) at its model runtime and from the Claude Code CLI's stream; the session's live record carries the count (`presence.llm`), and a pi worker reports its count to the session running it. Every pi worker loads it. Its `tracker.ts` and `runtime.ts` (builtins only) are imported by Sova |
| `extensions/mode/` | Not a pi extension (no `index.ts`; pi skips it, `install.sh` doesn't link it): the texts, rules and settings files of Sova's per-session modes, which Sova's own engine runs (a plain pi terminal has no modes): normal, delegate and create, plus minor modes. Delegate orchestrates workers by four profiles — planning, investigation, routine and complex implementation — each a configurable backend/model/effort with an optional fallback (`mode-delegate.json`); the `spec` minor mode can hand its spec writing to one such worker (`mode-spec.json`); the `align` minor mode's Eagerness, writing style and Visuals live in `mode-align.json` |
| `extensions/spec/` | Not a pi extension (no `index.ts`; pi skips it): standalone `.sova/spec` tools that the `spec` minor mode in `extensions/mode/` tells the agent to run. `core/sova-spec.mjs` is read-only; `core/sova-spec-draft.mjs` keeps proposed documentation in full-copy drafts and promotes the implemented, verified part, plus decisions (notes, sections, agreed records not built yet) and `embeds`/`core`/`notOwned`-only changes (not on an agreed record that maps code) on doc-only evidence, writing only with `--write`; `core/sova-spec-review.mjs` records review evidence, and writes only under `.sova/spec/reviews/` and only with `--write` or `record` |
| `extensions/state-file/` | Not a pi extension (no `index.ts`; pi skips it, `install.sh` doesn't link it): `state-file.ts` (node built-ins only), the atomic writer the extensions' state files go through, which they import as a sibling. A write goes to a temp file `<file>.<pid>.<8 hex>.tmp` beside the target, then a rename, so a reader sees the old file or the new one; no fsync unless asked (`durable`). Sova's server keeps its own copy; `parity-cases.json` is the behaviour both share, run by `parity.ts` from each copy's tests |
| `extensions/process-facts/` | Not a pi extension (no `index.ts`; pi skips it, `install.sh` doesn't link it): `process-facts.ts` (node built-ins only), what Sova reads about running processes (start time, memory, session, program name, environment, cwd, which process holds a port): `/proc` on Linux, `ps` and `lsof` elsewhere, and an in-process stand-in in Sova's unit tests on macOS. The server and `claude-code/accounts.ts` import it as a sibling |
| `extensions/sessions/` | Live pi sessions on this machine find each other through a filesystem presence registry; ships the `pi-sessions` CLI (`bin/pi-sessions.ts`) and the record schema (`public/SCHEMA.md`) |
| `extensions/link/` | The tools of a session Sova has linked with sessions on other mesh hosts (`link_members`, `link_send`, `link_inbox`, and the file tools `link_offer`, `link_accept`, `link_decline`, `link_offers`): registered in a link member session the Overseer creates (Sova's `sova-link-tools` flag `member`) from its first request, and in any other session Sova hosts once Sova's `sova:link-live` hook says it is in a live link (at its next request, mid-run included; withdrawn at a compaction in no live link); none in a TUI, a worker or a session in no link; every call goes to the session's own Sova host, which moves the files |
| `extensions/remote/` | `--target <name>`: runs the session's tools on an ssh / AWS-SSM / docker / incus target from `targets.json`; inert without the flag. Its `argv.ts` is imported by Sova |
| `extensions/sandbox/` | `/sandbox on\|off`: per-session OS sandbox for the agent's tools (bubblewrap on Linux; fail closed elsewhere), with the policy in `sandbox-policy/` |
| `extensions/worktrees/` | The git worktrees a session works in: the parent agent's `worktree` tool (create, attach, detach, merge, land, list), kept in the session's `worktrees` entry; workers may start only in the session cwd or an active tracked worktree, and each merge the session makes becomes a card. Its `state.ts` is imported by Sova |
| `extensions/show-changes/` | The `show_changes` tool: opens Sova's changes viewer on uncommitted work, a worktree branch or one commit, optionally as agent-written steps. Read-only; Sova imports its `details.ts` (imports nothing) and `folders.ts` (the folders the viewer opens) |
| `extensions/stamp/` | A dim, right-aligned `1:43 PM · 5m ago` under each user and assistant message in the TUI transcript. Its `format.ts` (12-hour clock, date-prefixed stamp, relative age; no imports) is imported by Sova, so both show the same times |
| `extensions/codefold/` | Folds long fenced code blocks in assistant messages into one band |
| `extensions/topic-outline/` | Display-only live topic outline of the conversation, with jump-to-topic |
| `extensions/vision-delegate/` | Lets a text-only model work with images: a `look_at_image` tool plus automatic descriptions of read results and TUI attachments, routed to a fallback vision model |
| `extensions/usage-status/` | Subscription usage (Ollama Cloud, OpenAI Codex, Claude, Z.ai, DeepSeek balance) in the footer, plus a `/usage` overlay. Its `fetch.ts` (fetchers, cache, lock) is imported by Sova |
| `extensions/wake-nudge.ts` | Lets the model schedule one-shot wakeups |
| `extensions/working-subagent-count.ts` | Busy subagent and team-member counts on the "Working" line and in an idle widget |
| `sandbox-policy/` | Templates of the sandbox policy (`<platform>/policy.json` + `CLAUDE.md`), copied (never linked) into the agent dir by `install.sh` |
| `install.sh` | Merges `settings.json` into `~/.pi/agent/settings.json`, symlinks the other config files and every `extensions/*` directory but `mode`, `state-file` and `process-facts`, and every single-file `extensions/*.ts` extension into `~/.pi/agent`, and `pi-sessions` into `~/.local/bin` |

Each extension directory has its own README with usage and verification steps.
`claude-code` only works alongside `subagents` and needs an installed,
authenticated `claude` CLI; it starts no process until a Claude worker or
model discovery is requested. `subagents` also provides session-scoped coordinated
**teams** (`team_create`/`team_add`/`team_list`, `/team`): explicit roles and advisory
owned paths, a native roster/transcript workspace with direct follow-up and redirect
controls, and a status widget. See [docs/native-teams.md](docs/native-teams.md). Teams
stop with this Pi session; they do not provide peer-to-peer worker messaging.
Under Sova, every main chat gets the slim tools (the `slim-tools` extension flag,
`fold`): the agent and team tools are declared as two, `agent_ops` and `team_ops`,
each taking an `op` (`spawn`, `create`, …) and a `guide` op with that op's full
rules; `align`, `worktree` and `show_changes` take shorter forms, each rule said once.
Workers and team members get no flag and keep the long `show_changes`, `vis_guide`
and mode texts. The pi terminal never sets the flag either, so it keeps the 13
`agent_*`/`team_*` tools and the long `show_changes` and `vis_guide`; its `worktree`
tool is the short one, as everywhere.

## Pinned packages

`settings.json` pins every third-party package to an exact version or commit,
so `pi update --extensions` leaves them alone. To move one, run
`pi install <source>@<new version>`; pi rewrites the entry in the live
`~/.pi/agent/settings.json`, and `install.sh --save` copies it back here.

| Package | Pinned | Notes |
| --- | --- | --- |
| `npm:pi-powerline-footer` | 0.17.1 | Extension entry disabled |
| `git:github.com/tmustier/pi-extensions` | commit `09706a7` | Only the usage extension is selected, and it is currently toggled off |
| `npm:pi-btw` → local fork | 0.4.1 | Forked into `extensions/btw/`; degrades on headless hosts instead of going silent |

## Install

Requirements: pi installed globally (`npm i -g @earendil-works/pi-coding-agent`;
this config is used with 0.87.0; Sova's own `package.json` pins 0.87.1) and Node.js. Nothing is installed into this
directory: there is no `package.json`, and the extensions load through pi.
`claude-code` also needs an authenticated `claude` CLI.

```sh
~/.local/share/sova/pi-config/install.sh   # the default Sova installation
# or, from a Sova checkout:
pi-config/install.sh
pi            # installs missing pinned packages on first start
/reload
```

A copy of this directory can live anywhere. `install.sh` resolves its own
location, and the links it creates point at the real path of the copy.

For each of `keybindings.json`, `models.json`, `vision-delegate.json`, every
`extensions/*/` directory but `mode`, `state-file` and `process-facts`, and every `extensions/*.ts` file,
`install.sh` creates a symlink in the agent directory. `extensions/mode`, `extensions/state-file` and
`extensions/process-facts` are no pi extensions, and `extension-toggle` (the old `/extensions` command) is gone: a link to any
of them an older version made is removed (`--links` too), and `--check` fails on one.
It also links
`extensions/sessions/bin/pi-sessions.ts` to `~/.local/bin/pi-sessions`. An
existing symlink at a target is replaced, and an existing regular file or
directory is moved to `<name>.bak`. Nothing else under `~/.pi/agent` is
touched. The agent directory is `$PI_AGENT_DIR`, else `$PI_CODING_AGENT_DIR`,
else `~/.pi/agent`.

A new extension is not loaded until it is linked. Its imports of siblings
(`../worktrees/state.ts`, `../mode/`, `../state-file/state-file.ts`, `../process-facts/process-facts.ts`) resolve inside
this directory, linked or not: pi loads each extension from its real path, not the
link's.
`install.sh --links` refreshes only the extension links: it links what is
missing, repoints a symlink that points elsewhere, removes a dangling symlink
into this directory, leaves any non-symlink alone with a warning, and touches
no settings, config file or sandbox policy. It is safe unattended, e.g. as a
systemd `ExecStartPre=-…/pi-config/install.sh --links` of a service that
embeds pi, so each restart picks up a newly merged extension.

Edits in the checkout take effect in pi on the next `/reload`.

`settings.json` is not linked, because pi writes runtime state into its
settings file: the model last picked in the TUI (`defaultProvider`,
`defaultModel`), `lastChangelogVersion`, `/settings` changes, `pi install`.
Linked, all of that landed in this repository. Instead `settings.json` here is
a seed that `install.sh` deep-merges over the live `~/.pi/agent/settings.json`
and writes there as a regular file: every key the seed declares takes the
seed's value, and every other live key is kept as it was. Arrays such as
`packages` are replaced, not concatenated. With no live file, the seed is
copied as is. When the merge changes the live file, its previous content is
copied to `settings.json.bak` first; a symlink left by an older `install.sh` is
replaced without writing into its target. The seed pins no provider or model,
and runtime keys are deliberately not tracked: they live only in the live file.

Config moves between the two files explicitly:

- outward: edit the seed and re-run `install.sh`;
- back: after a deliberate change in the TUI or with `pi install`, run
  `./install.sh --save`. It copies the live values of the keys the seed already
  declares into the seed and lists them; a key the seed does not declare is
  never added, so a model choice stays out. Declaring a new key is an edit to
  the seed.

`./install.sh --check` changes nothing. It exits nonzero if any of those links
is missing or points elsewhere, if the agent's `extensions/` directory holds
anything that is not a symlink into this checkout (for example a hand-copied
extension file), or if `~/.pi/agent/settings.json` is a symlink, is missing, or
differs from the seed in any key the seed declares (each is printed with the
seed's and the live value).

### Credentials and external tools

This repository holds no credentials and pins no default model: pick one with
`/model` (or `Ctrl+P`) and pi remembers it in the live settings file. Each
machine needs the logins for the providers it uses:

| Needed for | Credential | Where it lives | How to set it up |
| --- | --- | --- | --- |
| `zai` provider | Z.ai API key | `~/.pi/agent/auth.json`, key `zai` | `/login` in pi, or `ZAI_API_KEY` |
| `ollama-cloud` provider (`models.json`) | Ollama API key | `auth.json`, key `ollama-cloud` | `/login` in pi |
| `openai-codex` models | ChatGPT Plus/Pro OAuth | `auth.json`, key `openai-codex` | `/login` in pi |
| `deepseek` provider (built-in catalog: `deepseek-flash`, `deepseek-v4-pro`), and the DeepSeek balance in `usage-status` | DeepSeek API key | `auth.json`, key `deepseek` | `/login` in pi, or `DEEPSEEK_API_KEY` |
| Local `ollama` provider | none (placeholder key; Ollama at `localhost:11434`) | | |
| `claude-code`, the Claude side of `mode`, the `topic-outline` Claude summarizer | Claude Code login | Managed by the `claude` CLI (`~/.claude/.credentials.json` on Linux); further logins in `~/.pi/agent/claude-accounts/<id>/` (see `extensions/claude-code/README.md`, Logins) | Install [Claude Code](https://claude.com/claude-code) and log in once inside `claude`; add more logins in Sova's Settings → Accounts |

pi writes `auth.json` with mode `600`; keep it that way (`chmod 600 ~/.pi/agent/auth.json`).
The `claude-code` extension spawns `claude` from `PATH`. The topic-outline summarizer runs
`~/.local/bin/claude` unless `claudeBin` in `~/.pi/agent/topic-outline.json` says otherwise.

`usage-status` reads these same credential files to show subscription usage, falling back to
`~/.codex/auth.json` for OpenAI if pi has no `openai-codex` login. A provider without a login
shows as unavailable. The `sessions` extension's jump-to-session focus uses `tmux` and, on
Hyprland, `hyprctl`. `pi-sessions` needs `~/.local/bin` on `PATH`. The extensions' TypeScript
tests and the `pi-sessions` CLI need Node's built-in type stripping (Node ≥ 22.19, pi's own floor).

## What is deliberately not here

Credentials (`auth.json`), sessions, the model catalog cache, model favorites
and the trust list are runtime state or secrets and are ignored by
`.gitignore`. The runtime keys pi writes into its settings file (the chosen
model, `lastChangelogVersion`, ...) stay in `~/.pi/agent/settings.json`; see
Install. `models.json` contains no keys; the local Ollama entry's
`apiKey` is the literal placeholder Ollama expects.

## Tests

```sh
node --test install.test.mjs
cd extensions/subagents && node tests/run.mjs && node tests/smoke.mjs && node tests/team-smoke.mjs && node tests/spec-landed.mjs && node tests/team-ui-smoke.mjs --phase all
cd extensions/claude-code && node tests/run.mjs && node tests/smoke.mjs
cd extensions/compact-handoff && node tests/run.mjs && node tests/compact-turn.mjs
cd extensions/mode && node --test --import ../claude-code/tests/hermetic-env.mjs modes.test.ts spec-mode.test.ts delegate.test.ts routing.test.ts align.test.ts align-worker-card.test.ts review.test.ts spec.test.ts align-settings.test.ts spec-guard.test.ts project-modes.test.ts project-tools.test.ts project-actions.test.ts create-mode.test.ts spec-agree.test.ts && node tests/spec-worker.mjs
cd extensions/model-policy && node --test --import ../claude-code/tests/hermetic-env.mjs policy.test.ts index.test.ts
cd extensions/provider-limits && node tests/run.mjs
cd extensions/model-levels && node tests/run.mjs
cd extensions/llm-inflight && node tests/run.mjs
cd extensions/command-palette && node --test --import ../claude-code/tests/hermetic-env.mjs test.mjs
cd extensions/sessions && node --test --import ../claude-code/tests/hermetic-env.mjs test.mjs
cd extensions/state-file && node --test --import ../claude-code/tests/hermetic-env.mjs state-file.test.ts
cd extensions/spec && node --test --import ../claude-code/tests/hermetic-env.mjs --test-concurrency=4 tests/*.test.mjs
cd extensions/codefold && node tests/run.mjs
cd extensions/stamp && node --test --import ../claude-code/tests/hermetic-env.mjs format.test.ts index.test.ts
cd extensions/usage-status && node --test --import ../claude-code/tests/hermetic-env.mjs fetch.test.ts index.test.ts ollama.test.ts && node ../claude-code/tests/with-home.mjs bun test --preload ../claude-code/tests/hermetic-env.mjs ./overlay.test.ts
cd extensions/remote && node --test --import ../claude-code/tests/hermetic-env.mjs argv.test.ts index.test.ts channel.test.ts connection.test.ts
cd extensions/link && node --test --import ../claude-code/tests/hermetic-env.mjs client.test.ts && node tests/run.mjs
cd extensions/sandbox && node --test --import ./tests/redteam-home.mjs tests/*.unit.test.ts tests/unit/*.unit.test.ts tests/unit/darwin-seatbelt-browser.integration.test.ts tests/unit/shadow-prune.integration.test.ts && node tests/run.mjs && node tests/broken-profile.mjs
cd extensions/worktrees && node --test --import ../claude-code/tests/hermetic-env.mjs state.test.ts git.test.ts spec.test.ts landing.test.ts landing.integration.test.ts served.test.ts mark.test.ts own-drafts.test.ts followed.test.ts set-aside.test.ts safety-net.test.ts && node tests/run.mjs
cd extensions/show-changes && node --test --import ../claude-code/tests/hermetic-env.mjs details.test.ts git.test.ts coverage.test.ts folders.test.ts && node tests/run.mjs
cd extensions/explain && node tests/run.mjs && node tests/smoke.mjs
cd extensions/topic-outline && node test.mjs
cd extensions/btw && node --test --import ../claude-code/tests/hermetic-env.mjs btw.test.ts && node ../claude-code/provider/typecheck.mjs ../../btw/btw.ts
cd extensions/vision-delegate && node tests/run.mjs
```

These make no model requests. `install.test.mjs` runs a copy of `install.sh`
against a temporary `HOME` and agent directory. Each extension line starts on a throwaway home:
`node --test` takes `--import ../claude-code/tests/hermetic-env.mjs`, `bun test` runs through
`../claude-code/tests/with-home.mjs` with `--preload` of it, and a runner script imports it first (sandbox:
`tests/redteam-home.mjs`); a line that can start without one fails Sova's checks. The subagent and Claude tests resolve the
globally installed pi package through the subagents TypeScript loader; no
dependencies are installed in this repository. Opt-in live tests that do make
small requests (`--live`) are described in each extension's README. The subagents suite's
real-TUI regression harness (`extensions/subagents/tests/team-ui-smoke.mjs --phase all`)
drives `/agents` and the native `/team` workspace in a private tmux server with fake
providers/workers and no model requests; it needs `tmux`.
