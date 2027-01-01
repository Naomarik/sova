---
watches: ["pi-config/extensions/subagents/**", "server/subagent-profiles.ts", "server/team-defaults.ts", "server/process-priority.ts", "server/worker-adapters.ts", "server/worker-restore.ts", "server/chat-workers.ts", "server/session-fork-routes.ts", "server/harness/pi/fork.ts", "shared/subagent-profiles.ts"]
alsoUpdate: ["pi-config/extensions/subagents/README.md"]
---
# subagents

Background workers and native coordinated teams (`agent_spawn`, `team_create`, …; a Sova main chat sees them as
`agent_ops spawn`, `team_ops create`, …). Sova imports its subagent
profiles, team defaults, the worker-transcript protocol, the fork core's server half, the worker-priority hook and
the member identity (`mailbox.ts`: `MEMBER_ENV`, `decodeMemberContext`, read by `workerExtensionFactories` to leave
the `spec` tool out of a monitor).

## What lives here

- [`README.md`](../../../pi-config/extensions/subagents/README.md) and
  [`pi-config/docs/native-teams.md`](../../../pi-config/docs/native-teams.md).
- Settings → Profiles (a profile's Models part) and the Delegate side: [modes/delegate](../../modes/delegate/overview.md).
- Tests: `cd pi-config/extensions/subagents && node tests/run.mjs && node tests/smoke.mjs && node tests/team-smoke.mjs`.

## What Sova relies on

Teams and their snapshots are a contract Sova parses: coordinate before changing them.

**Subagent profiles.** One module, `subagent-profiles.ts` (builtins only, plus `mode/delegate.ts`, `mode/spec.ts`,
`mode/align-settings.ts`, `subagents/team-defaults.ts` and `subagents/builtin-profiles.ts`), owns three things:
- `subagent-profiles.json`, the library of named setups. A profile bundles Delegate's four routes (which team members follow
  too, by the work kind each is named with), the standing coordinator and monitor, the spec writer, and optionally the
  reviewer and the align writing style / Visuals override. Each profile keeps a `members` key, the retired
  members default: nothing reads it, but older hosts require the key and stamp each profile with a hash that includes
  the value, so the parser reads it as they do (a worker tuple or null; absent reads null) and the writer writes it back.
  A new or copied profile writes null. Never write a library without it.
- `subagent-profiles-default.json`, this device's default. Never synced. The library syncs profile by profile: the newest edit per profile wins, deletions are recorded in Sova's sync state (never in the file), and a seeded starter's mtime is the epoch, so it yields to a library edited elsewhere.
- Each chat's hidden `subagent-profile` custom entry `{v: 1, profile}`: an id (an older build's `"off"` still parses,
  and reads as no pick), newest on the branch wins. It is an id reference, not a snapshot: editing a profile reaches
  every chat on it from its next turn or team action.

`builtin-profiles.ts` (builtins, type imports, `claude-code/accounts.ts` and the import-free `claude-code/catalog.ts` only; the server imports it too, and
Sova's scripts load it in plain Node, so nothing it reaches may need more than type stripping) holds the built-in Claude, OpenAI
and DeepSeek helper profiles (never stored), which accounts are connected here (a Claude sign-in, pi's own OpenAI
sign-in, an Ollama Cloud key; read from their files, stat-cached, never the keychain), and which profile of the user's takes a
built-in one's place (same id, then same name, then the seeded `my-setup` for Claude, shown as "Claude").
One route follows the plan: the built-in Claude's Planning is Fable 5.2 with an Opus 5.6 fallback only when every
Claude login a chat here may run on is known to include Fable (`ConnectedAccounts.claudeFable`, from
`accounts.ts` `includesFable`: Max and Ultra, and a Team seat whose own `userRateLimitTier` is Max 5x's, never the
organization's tier), else Opus 5.6 with no fallback. A Claude model the installed Claude Code lacks (the table
read dropped it) runs as its family's newest one it has (`catalog.ts` `shippedClaudeId`): Opus 5.5 on 2.1.346. Anything that can't be told counts as not included. One answer
holds for every chat here, so where it would differ per chat it is Opus. Which logins count (`claudeFableKnown`):
- Every login that is on and signed in here, Claude Code's own included.
- With linked computers, every login one of them may lend here, read from the pool's own list
  (`<agent dir>/sova/claude-pool.json`; the registry names one only once it was borrowed). A list that can't be read, or
  whose pool agent isn't running (`poolAgentAlive`, at most 30 s), means Opus, so while the server restarts too. Known
  gap: a login another computer has just added may be missing from the list for about a minute.
- A login reserved for a group ([claude-code](../claude-code/overview.md)), for everyone, while that group is listed with
  a caller and reservations are on; also while the record can't be read. One no chat can use doesn't count.
- A login that is off, only when no unreserved one is on and signed in: `selectId` then falls back to it. It also does
  when every login that is on is limited or leaving, which the planner doesn't see: known gap, to be fixed in `selectId`.

It is worked out at each resolution, so a login added, removed or switched
off, or a changed plan, reaches a chat at its next turn; a profile of the user's in Claude's place never moves.
A change to how a login is chosen (`walk`, `selectId`, `acquire`) is checked against this list.
`helperProfileOf` takes the accounts as its third argument: pass them wherever the agent dir isn't this process's own.

The module holds the shapes, the strict parses, the atomic writers and the pick entries (`restorePick`,
`pickEntryFor`). Nothing is seeded: an absent library reads as an empty one, written by nobody. One resolver,
`resolveSubagents`, goes pick → this device's default → the fallback: the built-in profile the connected accounts
give (Claude, then OpenAI, then DeepSeek), or no helper profile with none connected and for Sova's own chats (the
`no-helper-profile` launch flag, which the engine and this extension both register and read; a playbook card's
run; `SOVA_NO_HELPER_PROFILE=1`). With no helper profile, Delegate's prompt has the agent start workers on the
chat's own model (what a spawn naming no backend or model gets) and choose only their effort. Whatever the profile, `agent_models` lists no
Claude model while no Claude login is connected, unless the chat itself runs on one. A dangling or `"off"` pick falls to
the default; a missing, `"off"`, malformed or dangling default reads as the fallback; only a malformed library
falls to the legacy files.
- Written by the mode menu, Settings → Profiles, `/mode subagents <id|name>` ("off" answers with the profiles
  there are), the Overseer and the limit row.
- Read by Sova's mode engine (Delegate routing and the spec writer at each
  turn boundary, either major mode), by
  this extension (`team_create`, `team_add`, `team_succeed`, roster answers, `/team defaults`), and by the server:
  `server/subagent-profiles.ts` (Settings → Profiles' Models part, the `/api/subagents` pick route, the session-create field;
  `server/sessions-configure.ts` and `server/overseer-tools.ts` validate through it), `server/sync/docs.ts` (the
  library's mesh registration; the default file is deliberately absent), `server/chat-manager.ts` (the pick entry
  helpers and `saveModeDefault`), and `shared/subagent-profiles.ts` (types only).

**Team defaults.** Every `team_create` team gets Sova's coordinator and monitor; nothing turns either off and no
member the chat names is the lead (`orchestrator` and `defaults.coordinator`/`defaults.monitor` are refused as
unknown keys). `team-defaults.json` is the legacy input for their models and thresholds. It seeds the Teams rows of
Settings → Profiles' Models part and is read here at team creation. One resolver, `teamDefaultsNow`, always returns a full
value: where the settings name no model (Off, `teams: null`, an absent or malformed legacy file, the last with a
warning) both roles run on the chat's own model and effort with the built-in thresholds, so every reader (usage
pause, roster thresholds, a successor's standing text, retire timeout, planning) works the same. `enabled` on
`coordinator`/`monitor` is an accepted key whose value is ignored and never written; `monitor.usage.enabled` is the
real usage-pause switch.
`team-defaults.ts` (builtins only: types, defaults, strict parse, reader, atomic writer) is imported by
`server/team-defaults.ts`.

**Worker priority.** `priority.ts` (builtins only) is the `Symbol.for("sova:worker-nice")` hook through which the
server sets the niceness its hosted sessions' workers and tool commands start at, and the lowering this extension
does (§app.load-priority/workers). `server/process-priority.ts` imports it. Unset, as in the TUI, nothing changes.

**Usage parent.** A worker's loadout names its parent session and worker id (`WorkerSpec.parent`); Sova's chat
manager registers the worker's session with them, so its usage records name their parent (see
[llm-inflight](../llm-inflight/overview.md)).

**The worker-transcript protocol.** `worker-transcript.ts` (types, the one manifest fold `readWorkerManifests`,
usage helpers), `adapters/index.ts` and `adapters/pi.ts`, with claude-code's `transcript-adapter.ts` and
`provider/session-records.ts`: the per-backend readers that locate a worker's transcript and read its turns, model
and context fill for restored workers. `server/insights.ts`, `worker-restore.ts`, `worker-adapters.ts` and
`claude-transcript.ts` import them. Only the pi adapter (`server/harness/pi/`) may import `adapters/pi.ts`.

**The fork core**, `fork/`: the one owner of every fork's cache logic, for Sova's "Fork from here" and the
background forks `/explain` runs. Its server half:
- `fork/cache.ts` (runtime builtins only, pi types): a fork's inherited prompt-cache key and its `sova-fork-cache`
  entry, the `prompt_cache_key` hook and the Codex `session-id` affinity routing. `server/chat-manager.ts`,
  `server/harness/pi/fork.ts` and their tests import it.
- `fork/claude.ts` (builtins only, through `claude-code/provider/fork-point.ts`): seeding a UI fork with its Claude
  Code source's live CLI session. `server/session-fork-routes.ts` imports it.
- The rest of `fork/` (copy, mirror, child extension, background runner) needs the pi runtime and stays out of the
  server.

**Where workers run.** Every worker, team member and hidden chat (/explain, /compact-handoff, /btw) is a chat
process of its own, started through the server's `WorkerRegistry` (`server/chat-workers.ts`) from the `WorkerSpec`
this extension computes (`worker-host.ts`, `chat-worker.ts`). Every chat, worker and team member runs in a process
of its own, so a server restart never ends them. A parent's reload never ends them: its next manager reattaches. The dev watcher doesn't watch
this directory, so an edit to any file above reaches the server at its restart, and a running chat process at its
next code reload.

**Modes under a host.** A worker host's presence (`WorkerHostAnnouncement`) is what says Sova hosts the session, so
a `useWorktreeConfig` worker gets Sova's engine in its mode slot whatever its tree holds (`worktreeConfig`, the slot
recognised by the `mode` folder, never by an `index.ts` in it). The announcement's and `WorkerSpec`'s `modes:
"sova"` are still stamped for a subagents copy on older code, and no longer read here; a hostless pi terminal has
no modes, so its `useWorktreeConfig` worker gets no mode slot.

**The plan a chat hands over** (§chat.alignment/worker-handoff, §chat.alignment/coordinator-card; the mode side is
[modes/align](../../modes/align/overview.md)). Standard, always on: a chat implementing an alignment publishes it on the
same `mode:worker` event as `card` (the shortened slice, with what was turned down), `coordinatorCard` (the whole card
for a team's coordinator; §chat.alignment/coordinator-card) and `plan` (`{id, title}`). This extension appends the
right one after `prompt`: a chat's own worker gets `card`; a team's coordinator gets `coordinatorCard` (or `card` when
an older engine sent only that); a coordinated team's member gets one line naming its coordinator as the holder
(`workerCardHeldText`, mode/align.ts), or the reference form (`workerCardReferenceHeldText`) when only a named
reference plan is handed over — never a card; the monitor and a `useWorktreeConfig` worker get nothing. A plan
id (`al_N`) the chat names in the objective or a prompt rides on the discovery question (`mode:worker-discover`
`named`), so the engine can attach that non-implementing alignment as reference only. The plan a worker started from is
recorded with it, in its live snapshot (`plan`) and in its durable record (`worker-transcript.ts`
`WorkerManifest.plan`, written by `registry.ts` at publication and at a resume), so Sova's row can name it. With
nothing being implemented and none named, the event carries no `card`. Each spawn asks for the event again before it
takes its snapshot, so a plan or mode change reaches the next worker; pi's bus calls listeners as it emits, so the
engine has answered by then. The old Experimental file `align-worker-card.json` is ignored and left on disk.

**The agreed hand-out** (§tools.spec-agreed/handout, /division; the README has the rules). `agreed-handout.ts` composes
what a spec worker is given of a draft's `agreed.md` and changed promises; `mode/agreed-watch.ts` holds the per-worker
state file and the midway note, run by `mode/spec-worker.ts` and, for a worker on its worktree's own agent dir, by
`server/modes/engine.ts`. That note stays within what one tool result carries (`TOOL_RESULT_CHARS`, `roomBeside`): a caller
hands it the room its result has left. Drafts are read only through `spec/core/agreed.mjs`. Added text goes after the brief
(`afterTask`, or inside `laneSteer`), never into the recorded task. Its environment name, `SOVA_SPEC_AGREED_FILE`, is in
both lists of what a test must not inherit (`scripts/test-env.mjs`, claude-code's `tests/chat-env.mjs`), with
`SOVA_SHARED_DIR`: spec workers' report files are kept beside the draft in its tree, in `.sova/spec/drafts/<draft>/reports/`,
not in the shared folder. A test that turns spec on runs in a folder under no spec,
or on `tests/agreed-tree.ts`; this checkout may hold a listed draft of its own.
`review-brief.ts` holds a reviewer's and a review coordinator's rules, words only; who is one is the server's record,
never a role's name. Every op those texts spell has to be one `spec_review` takes.

**Slim tools** (`slim.ts`; [modes](../../modes/overview.md) says who gets the flag). At `session_start`, a chat whose
`slim-tools` flag is `fold` (every main chat Sova hosts) registers the 13 agent_* and team_* tools again hidden
(`exposure: "hidden"`: they still run, and the Overseer calls `agent_spawn`, `agent_steer`, `agent_transcript` and
`agent_list` by name, `server/overseer-idea-tools.ts`) and declares `agent_ops` and `team_ops`, each taking an `op` (the
old name without its prefix) and a `guide` op that returns that op's full rules (`rulesOf`, read from the hidden tools'
descriptions). Each op runs the full tool's own `prepareArguments` and schema, so an op accepts exactly what the
underlying tool accepts; a refusal carries the op's rules. Without the flag (the pi terminal) the 13 are registered as
they are (`tests/agent-team-tools.json` pins them). `SLIM_ADDED_TOOLS` must stay in `shared/profiles.ts`
`KNOWN_REMOVABLE_TOOLS`, so a profile without workers drops them too. Sova reads a folded spawn as a spawn
(`isSpawnResult`; `ToolRowInfo.spawnOf` on the transcript row; `server/tool-run-record.ts` for its wait op).

## When you change it, also update

- A profile, team-defaults or entry shape: the README, Settings → Profiles' reader in `server/`, and the site page
  `site/src/content/docs/subagent-profiles.md` when what the user sees changes.
- The worker-transcript protocol: both backends' readers (here and in claude-code) in the same branch.
- A message to the chat (a wake, a team notice, a planning message): send it through `sendToChat` in `index.ts`, never
  `pi.sendMessage`, so a main chat reads the tools it has (`agent_ops wait`, not `agent_wait`) (`main-chat.ts`; `server/slim-tools-messages.test.ts`
  fails otherwise). A wake or question line that `server/reports.ts` parses: both name forms there.
- The plan a chat hands its workers (`card`, `coordinatorCard`, `plan` on the mode event, and `named` on the discovery
  question): its text is the mode folder's ([modes/align](../../modes/align/overview.md)), the line a team's member gets
  is this extension's `index.test.ts`, and the row's mark runs through `sessions/schema.ts`, `workers.ts`,
  `sessions/index.ts` and Sova's `server/insights.ts` into `WorkerInfo.plan` (§app.subagents-pane/worker-rows).
- `spec-brief.ts` quotes `mode/spec-mode.md` by anchor: when the guide moves, run its test
  (`spec-brief.test.ts`; see [modes/spec](../../modes/spec/overview.md)).
