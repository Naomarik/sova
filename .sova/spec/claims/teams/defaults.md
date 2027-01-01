# §teams/defaults — Team defaults
> Part of the Sova design spec · [overview](../design/overview.md)

Every team created with `team_create` (pi-config's subagents extension, in the TUI or in a
runtime Sova hosts) gets two standing members from Sova, never from the calling model's
arguments: a **coordinator** that does no implementation and is the only member that talks to the
main thread, and a **monitor** that watches the team's context and provider usage on a timer.
Nothing turns either off. The members the chat names run on their work kinds' models
(§teams.defaults/member-kinds). The parent chat's effective subagent profile
(§chat.subagent-profiles/resolution) chooses their models, thresholds and names; the Models part
of a profile in Settings → Profiles edits these choices, and is
their only editor (§chat.subagent-profiles/settings). Where no settings name a model for them, both run on the
chat's own model. Nothing here depends on Sova running. `team-defaults.json` remains the legacy
seeding/fallback input.

## §teams.defaults/file — The file, and what absent or malformed means

- **Where.** The effective team's section comes from the parent chat's current subagent profile,
  resolved by `subagent-profiles.ts` (§chat.subagent-profiles/resolution). The legacy input is
  `<agent dir>/team-defaults.json`, with `PI_CODING_AGENT_DIR` when set (a leading `~` expanded),
  else `~/.pi/agent`. The session stores an ID pick, not a settings snapshot; profile edits reach
  later team actions. Explicit member/call tuple choices are stored separately for succession.
- **Shape (version 1).** `coordinator {enabled, role, primary, fallback, instructions}`,
  `monitor {enabled, role, primary, fallback, contextPct, everyMinutes, usage {enabled, pausePct,
  resumeMarginMinutes}, instructions}`, `handover {retireTimeoutMinutes}`. `coordinator.enabled`
  and `monitor.enabled` must be booleans when present and are otherwise ignored: they turn nothing
  off, and nothing writes them. `monitor.usage.enabled` is the usage pause's switch. A worker tuple is
  `{backend, model, effort?}`; `fallback` is a tuple or `null`. A key the file leaves out takes
  the built-in default (coordinator `claude-code`/`claude-opus-5-6`/`medium`, monitor
  `pi`/`ollama-cloud/deepseek-v4.1-flash` with fallback `claude-code`/`claude-sonnet-5-6`/`low`,
  each Claude model its family's current one in Sova's catalog, §app.claude-code-provider/catalog; context 60 %,
  every 10 minutes, pause at 90 %, resume margin 5 minutes, retire after 10 minutes); a key it
  states must be valid.
- **Strict.** Anything else is **malformed**: unparseable JSON, a version other than 1, an
  unknown key, a wrong type, a backend other than `pi` or `claude-code` (only those load member
  tools), a pi model not in `provider/id` form, an effort outside
  `off|minimal|low|medium|high|xhigh|max`, a role that is blank, over 64 characters, multi-line,
  shaped like a worker ID, or equal (case-insensitively) to the other role, a percentage outside
  1–100, `everyMinutes` or `retireTimeoutMinutes` outside 1–1440, `resumeMarginMinutes` outside
  0–1440, or instructions over 4,000 characters. The reader returns every error, not the first.
- **When it is read.** The parent branch's effective profile is resolved fresh at every `team_create` and `team_add`, at every `team_roster` answer
  to a coordinator or monitor (the monitor's thresholds), at `team_succeed` (the retire timeout),
  and for `/team defaults` and `/team <objective>` planning. A change applies to the next of these, never to a member already
  running.
- **No effective teams section = the chat's own model.** Off, a profile with `teams: null`, and,
  when resolution uses the legacy files, an absent `team-defaults.json` (an absent library seeds
  from the legacy values first) still give a team its coordinator and monitor. Both run on the
  parent chat's own model and effort, with no fallback, and with Sova's built-in role names,
  thresholds, check interval, usage pause and retire timeout. Every reader above reads those
  built-ins, so the usage pause, the roster's thresholds, a monitor's successor, the retire
  timeout, the check interval, `/team defaults` and `/team <objective>` planning work exactly as
  in a configured setup.
- **Malformed legacy defaults = the chat's own model, visibly.** When resolution falls to a
  malformed legacy file, the team is created as if that file were absent, and the
  `team_create`/`team_add` result carries a warning line naming the file and its errors. The
  extension never writes, repairs or overwrites the file.
- **One reader.** `pi-config/extensions/subagents/team-defaults.ts` holds the types, the
  defaults, the strict parser, the reader and an atomic writer (temp file + rename, refusing a
  value that does not parse); it imports only Node built-ins, so Sova's server can import it.

## §teams.defaults/coordinator — The coordinator is enforced in code

- **When.** At every `team_create`. No setting, call option or missing or broken settings state
  leaves it out.
- **Members the chat names just build.** Every member a `team_create` or `team_add` names is a
  working member; none is ever made the coordinator, and there is no way to mark one as the lead:
  a member's `orchestrator` and the call's `defaults.coordinator` and `defaults.monitor` are
  refused as unknown settings (§app.teams/requests). A member the chat names with the
  coordinator's or the monitor's role is refused before any worker starts, saying the role is
  Sova's and to give the member another.
- **Sova starts it**: a member with role `coordinator.role` on the first tuple that passes the
  same checks a spawn applies — the backend is loaded, the model policy (`model-policy.json`,
  subagent dimension included) allows it, and the pi model is in the session's registry or the
  backend's own validation accepts it. The primary is tried, then the fallback; a primary that ran
  out of usage within the hour fails the checks (§teams.defaults/runtime-fallback), and a
  coordinator whose primary fails at runtime moves to the fallback there. When neither passes, or
  the settings name no model (§teams.defaults/file), it runs on the chat's own model and effort.
  Only when the model policy refuses the chat's own model too is **the team not created**,
  refused as its members on that model would be.
- **What the result says.** One line per member Sova added: role, backend/model/effort, and
  whether it is the primary, the fallback (with the primary's denial), or the chat's own model
  (because the settings name none, or with both tuples' denials). A primary or fallback turned off
  in Settings → Models is never named there, nor in `/team`'s planning line for the role: a
  turned-off primary reads "its primary is turned off in the user's model settings" (or "… for
  subagents …"), a turned-off fallback as none ("no fallback is configured"; the planning line:
  "on this chat's own model (its primary is turned off …, and no fallback is set)").
- **It does no implementation.** Its header says so: it writes each member's brief and starts it,
  then routes and unblocks the work and verifies and reports. It never edits project files itself.
  A legacy team recorded without briefing keeps the old header and task: it routes and unblocks
  the work the main thread assigned, as before. It keeps
  `team_roster`/`team_steer` and gains `team_report` and `team_succeed`; it still cannot add or
  stop arbitrary members. Like every member it keeps its inbox at zero (§app.teams/inbox-zero):
  it closes each report, question and notice in the same step as handling it, a question by
  answering it with `replyTo`.
- **It sees every teammate's assignment.** Its header lists each other member (the monitor aside)
  with the first message it was sent, cut after 1,500 characters with a marker giving the remaining
  length and telling it to ask that member for the rest — a new team's member starts with no task,
  so that is the coordinator's brief, or the chat's own message — and its `team_roster` repeats
  them with every steer or follow-up sent that member, newest last: up to 40 are kept (each up to
  2,000 characters; past 40 the oldest are dropped and counted), and the roster shows the first 500
  characters of each. A member of a new team not instructed yet reads as waiting for its brief,
  never as work unknown (§app.teams/briefing); a legacy team recorded without briefing keeps its
  members' prompts. A successor inherits its predecessor's assignment and all of those
  steers; a coordinator's successor sees every assignment in its own header. **Across a reload:**
  each assignment (up to 8,000 characters), each kept steer and each successor's inheritance are
  also appended to the parent session as `subagents-team-assignment-v1` custom entries and
  replayed, in order, onto the branch's recorded teams at `session_start`, so once a member of such
  a team is back (picked back up or `agent_resume`d) the roster and any later successor still have
  them. Where none was recorded, the roster says the assignment is not known and to ask the member.
  When the main thread adds members with `team_add`, the routing coordinator is sent a `notice`
  item (§app.teams/inbox) naming each new member and its assignment — a new team's member added
  without a task is named as waiting and the coordinator is asked to brief it — and the `team_add`
  result says it was queued for the coordinator (or, with no live coordinator, that it could not be).
- **It assigns the work** is §teams.defaults/coordinator-assigns' promise: it writes each member's
  brief and starts it; a legacy team recorded without briefing routes what the chat assigned.
- **Succession and pauses.** When the monitor flags a member over its context threshold and that
  member's assigned work is not verifiably finished, the coordinator calls `team_succeed`; it
  declines only if the member has already completed its assigned task. On a monitor `pause` it
  has the working teammates wrap up and reports the pause to the main thread with `team_report`;
  on `resume` it restarts them and reports the resume the same way.
- **Scope.** Members added with `team_add` are routed like the others. A team that has no
  coordinator, one made before every team got one and brought back by resuming its members,
  takes no new members: `team_add` is refused, saying to create a new team. There is no per-call
  limit: the coordinator and monitor count only toward the chat's running limit
  (§app.teams/running-limit), whose refusal names them, so each team runs 2 more workers than the
  chat names.

## §teams.defaults/member-kinds — A member names its work kind, and runs on that kind's model

Every member a chat names at `team_create` or `team_add` carries a **work kind**, one of Delegate's
four: `planning` (Planning & specs), `investigation`, `routine` (Routine implementation) or
`complex` (Complex implementation); the labels are accepted too. Sova runs the member on that
kind's model and effort from the chat's profile (§chat.subagent-profiles/resolution), in every major
mode, not only Delegate. There is no separate model for members: a profile has no Members row
(§chat.subagent-profiles/settings).

- **Most specific wins.** A model named for that member; then the member's kind; then a model
  named for the whole team (the call's `defaults.model`), only for members on its backend, which
  also covers a member with no kind. A member's `effort` alone changes only the effort. A member
  whose `backend` contradicts its kind's route is refused, not ignored. `defaults` takes no `kind`
  (§app.teams/requests). Sova's coordinator and monitor keep their own models (§teams.defaults/file).
- **Neither a kind nor a model is refused.** A member with no kind and no model, from the member or
  the whole team, is refused at once, before any worker starts and before seats or running workers
  are checked, and nothing in the call starts: "members[i] (builder) needs a kind: planning,
  investigation, routine or complex (or a model you were given)."
- **The kind's fallback.** When the kind's model can't run (Settings → Models or the model policy
  blocks it, it isn't available, or it ran out of usage within the last hour,
  §teams.defaults/runtime-fallback), the member runs on the kind's fallback. When the fallback can't
  run either, or there is none, the team doesn't start: the chat asks the user which model to use, as
  Delegate does.
- **A turned-off model named for a member.** A member, or a whole team, given a model turned off in
  Settings → Models is refused as a spawn is: the refusal tells the chat to search `agent_models`
  again with the name the user gave, start on the one allowed match and tell the user which copy,
  or ask the user, listing only allowed models (§chat.mode-menu/delegate-teams).
- **What the result says.** The `team_create` or `team_add` result says, for each member, which kind
  and model it got, and whether that was the fallback (with why the model couldn't run). A model
  turned off in Settings → Models is never named there, in the kind's refusal, nor in the planning
  message's line for its kind: a turned-off primary reads "its primary is turned off in the user's
  model settings" ("… turned off for subagents …" when only workers are kept from it), as in
  "(fallback; its primary is turned off in the user's model settings)" or "- routine (Routine
  implementation): its primary is turned off in the user's model settings, no fallback", and a
  turned-off fallback reads as none ("fallback: no fallback is set").
- **Planning and investigation members don't edit.** A Planning & specs or Investigation member is
  told in its standing instructions not to edit, create or delete project files; it reads, searches
  and runs read-only commands, and reports what it finds and proposes by message and in its final
  answer. Its instructions name the only files it writes: "The only files you write are your
  handover note and reports: one your brief or instructions name, or the full report a long final
  answer needs, in this chat's shared folder ($SOVA_SHARED_DIR) or this draft's reports folder." That
  new line applies to every team, legacy teams recorded without briefing included, and every
  successor; no legacy team keeps the old line. The sandbox lets a confined member write its report in the draft's
  `reports/` folder in its work tree; a report there is no project file, never counts as
  uncommitted and never lands (§tools.spec-agreed/reports).
- **Its coordinator sees its kind.** For every team whose coordinator briefs (either mode), the
  coordinator's header and `team_roster` show each non-duty member's kind of work and whether it may
  edit — `Kind of work: Planning & specs; told not to edit`, `Kind of work: Investigation; told not
  to edit`, `has no tool that edits` for a member whose tools cannot edit, or `may edit` — and the
  `team_add` notice names it too. A legacy team recorded without briefing is not changed.
- **Successors.** A member's successor (§teams.defaults/handover) has the same kind and runs on that
  kind's model under the chat's current profile; the kind is kept with the team, so a reload keeps it.
  When neither the kind's model nor its fallback can run, the successor keeps its predecessor's model
  and says so: mid-handover there is nobody to ask. A member of a team saved before members had
  kinds has none: its successor keeps its predecessor's model and says so, and is never refused. A
  model named for a member, or for its whole team, stays its successor's too.
- **No helper profile.** In a chat with no helper profile (§chat.subagent-profiles/no-helper-profile)
  nothing routes a member: a kind is optional, a member runs on the model named for it or its team,
  else the chat's own model, and its result line says no profile routes it ("this chat has no helper
  profile"). Settings → Profiles says it under Teams: "Members run on the Delegate model for their
  kind of work." (§chat.subagent-profiles/settings). A library that can't be read routes members by `mode-delegate.json`, as Delegate
  does then.
- **The chat is told to name one.** `team_create`'s and `team_add`'s text, the `/team <objective>`
  planning message and Delegate's instructions each say to name a kind for every member, so the
  refusal is rare. The planning message lists, one line per kind, what each runs on now.

## §teams.defaults/routing — Only the coordinator talks to the main thread

In a team the **routing coordinator** is the newest live member with the coordinator
duty (a successor takes over from its predecessor the moment it starts).

- **Wake.** Every member except the coordinator is spawned with `wake: false`.
- **Completions.** When any other member settles, its completion (the same summary the parent
  would get) is queued for the routing coordinator as a `report` item in its inbox
  (§app.teams/inbox; urgent when the task failed), not sent to the parent; it ends with the
  member's `[Left open: …]` line when it left items open (§app.teams/inbox-zero). A reply it makes
  on its own after finishing is routed the same way (§app.chat-processes/worker-reports). A killed
  member's completion goes nowhere. The monitor's own settles go nowhere (it settles after every
  check); only a failed monitor task is reported to the coordinator, except a failure that moves a
  standing member to its fallback or stops it, which is said once instead
  (§teams.defaults/runtime-fallback).
- **Questions.** Another member's `team_ask` is queued for the routing coordinator as a
  `question` item, which it answers with `team_msg` and `replyTo` set to that item; the member is
  told it was queued for the coordinator, with the item's id. The monitor has no `team_ask`.
- **The coordinator's own completion** (with its own `[Left open: …]` line when it left items
  open) goes to the parent as `subagent-complete`, starting a
  parent turn only when no other member (the monitor aside) is working — an interim "waiting on
  the builder" does not wake the parent; a quiescent team does.
- **No live coordinator.** If the team's coordinator has ended and no successor is live, routing
  falls back to the parent: completions and questions reach it in the main chat's own queue, and
  a completion then starts a parent turn despite `wake: false`, so the team is never silently
  orphaned.
- **A question for the main chat** (the coordinator's `team_ask`, or any member's while no
  coordinator is live) is a `team-question` that reaches a working chat after its current step,
  not after its final answer; an idle chat gets it as a new turn at once. The asker is told it
  reaches the chat after its current step.
- **Headers.** Each non-coordinator member's header names the coordinator role and says its final
  answer and its questions go there, not to the operator. For a new team that header is part of the
  member's standing instructions, not its first message: it is there before any brief arrives
  (§app.teams/briefing).
- **What `team_create` and `team_list` tell the caller.** They say members' `team_ask` questions
  go to the coordinator, and only the coordinator's `team_ask` (a `team-question`) and
  `team_report` reach the main thread.
- **Keep the standing members while work runs.** The `team_create` result, a team's `team_list`
  entry and the tool's guidelines tell the main thread not to stop (`agent_kill`)
  the coordinator or the monitor while any member is still working — even when the coordinator
  reports the objective complete — and that stopping them once no member is working is fine.

## §teams.defaults/team-report — Milestones reach the parent without asking for action

The coordinator's `team_report { report, kind? }` sends the parent a custom message of type
**`team-report`** (displayed, delivered as a follow-up, **no turn started**), beside the existing
`team-question` (which starts one). `kind` is optional and is `milestone` or `concern`; anything
else is refused (on both backends). The text's first line is `[Team report from coordinator <role>
(<ag_NN>), <team_NN> — <team name>]`, with ` · <kind>` before the closing bracket when a kind was
given; then the report; then a blank line and `(Informational: no action is requested. The
coordinator asks questions as team-question messages.)`. Only a member with the coordinator duty
has the tool; the parent refuses it from anyone else. Each report is a team action row
(`report`).

## §teams.defaults/monitor — A monitor member on a timer

- **When.** At every `team_create`, beside the coordinator, and nothing leaves it out. Sova
  starts it with role `monitor.role` on the first tuple that passes the spawn checks (primary,
  then fallback; a primary that ran out of usage within the hour fails them); when neither passes,
  or the settings name no model, it runs on the chat's own model and effort, and the result says
  so, as for the coordinator (§teams.defaults/coordinator). A monitor whose primary fails at
  runtime moves to the fallback, or is stopped when none can run, and a failed check that doesn't move it has its next
  check scheduled by the parent (§teams.defaults/runtime-fallback).
- **Tools.** `team_msg` (with an optional `notice`: `wrap-up`, `pause` or `resume`), `team_inbox`,
  `team_roster` (read-only) and **`wake_nudge`**, through the member extension (a claude-code monitor is a pi worker on
  the Claude Code provider, so the same). No other member has `wake_nudge`; the
  monitor has no `team_ask`, `team_steer`, `team_report`, `spec` or built-in tools, and it can never
  reach the parent. It also has `project_verbs`, as every worker does; a successor adds `team_ready`
  while it takes over. `spec` is the one worker tool it lacks (§app.spec-lookup/spec-tool).
- **Standing instruction** (its header, with the effective thresholds at spawn; subsequent
  roster answers and pause/resume checks resolve the chat's current profile): at each wake, read
  `team_roster`; a member whose context is at or above `contextPct` % of its window is told
  (`notice: wrap-up`) to finish its current step, write its handover note, and end its turn, and
  the coordinator is told too so it can start a successor. When usage checking is on and a
  provider a team member uses is blocked, it tells the coordinator (`notice: pause`) to have the
  whole team wrap up and go idle, then schedules `wake_nudge` for that window's reset plus
  `resumeMarginMinutes` (at most 24 h ahead, re-checking if the reset is later); on that wake,
  once that window's reset plus `resumeMarginMinutes` has passed, it tells the coordinator
  (`notice: resume`) to resume the team. A login is out when one of its non-weekly windows (such
  as `5h`) is at or above `pausePct` % or one of its weekly windows (a label starting `7d`) is at
  100 %; a weekly window below 100 % is informational and never a reason to pause. A provider is
  blocked only when every one of its logins is out: Claude counts Claude Code's own login and each
  added login this host has a reading for (one needing sign-in is not counted), so while any of
  them has headroom the team keeps working; every other provider is one login.
- **An early resume is refused.** The parent does not trust the monitor's clock reading: at a
  `pause` notice it records, for each blocked provider of the team, the blocking windows of the
  login that frees soonest (the one whose latest blocking reset is earliest), and until the
  latest of those resets plus
  `resumeMarginMinutes` (read at the resume) has passed, a `resume` notice is refused — nothing is
  delivered and no event is written — with a reply naming the window, its reset, the time resume
  is allowed from and how long that is, and telling the monitor to schedule `wake_nudge` then. A
  pause recorded with no such window (no cache, no tracked provider) holds nothing. The hold is in
  memory only: a pause restored after a reload has none.
  Otherwise it schedules the next check in `everyMinutes` and ends its turn; it never sleeps in a
  shell. Before ending each turn it closes that check's item and every other item it handled with
  `team_inbox done` (§app.teams/inbox-zero). Extra `instructions` from the file follow.
- **No note of its own.** The monitor holds no file tools, so its header names no handover note:
  it hands over over `team_msg` (see §teams.defaults/handover).
- **Notices are records.** A `wrap-up`, `pause` or `resume` notice is recorded as a team action
  of that kind (source `monitor`), and each is also appended to the parent session as a
  `subagents-team-event-v1` entry. Each notice is an urgent `notice` item in its recipient's inbox
  (§app.teams/inbox), so it is never refused or lost. A pause or resume event names the monitor. A
  `wrap-up` event is written once per member the notice was queued for and names that member (not the monitor),
  with `detail` like `context 78% of 200k` (or the tokens alone when the window is unknown, or
  `context unknown`). The monitor also sends `wrap-up` to the coordinator about each flagged
  member; that delivery is an event about the coordinator only when the coordinator's own context
  is at or above `contextPct` %.

## §teams.defaults/wake-nudge — The monitor's timer is held by the parent

A member cannot start its own turn, so `wake_nudge` is a mailbox request the parent serves, with
the wake-nudge extension's semantics: `schedule` (`delay` like `30s`, `5m`, `1h30m`, or an ISO
`at`), `list`, `cancel {id}`; at least 10 s and at most 24 h ahead, `at` up to 60 s in the past is
clamped to 10 s, at most 5 pending. At fire time the parent queues `[wake_nudge nN] Scheduled
wakeup fired … Reason: …` for the monitor as an urgent `notice` item from Sova (§app.teams/inbox),
which wakes it at once if it is idle; a fire is never refused or lost, so no check chain ends
silently.

**An idle team costs no monitor turns.** A nudge that comes due while no other member is working
and the team is not paused (a monitor `pause` notice not yet followed by `resume`) is **held**, not
delivered: one per monitor (later ones collapse into it), shown by `list`, droppable by `cancel`.
It is delivered — marked as held and released — at the parent's first refresh that sees a teammate
working again; every worker state change and every accepted steer schedules one, so the main
thread steering a member or a member starting a task resumes the checks. A paused team's nudges
always fire on time, so the resume check runs while everyone is idle; those fires are bounded:
after 30 consecutive fires with no other member working, scheduling is refused until some member
works again. Pending nudges, held or not, are kept in the team's mailbox and armed again when the parent's session starts after a reload or a restart, whether or not any member is still running; a nudge that came due meanwhile fires then.

**A paused team doesn't depend on its parent staying up.** When a nudge that isn't held comes due and
the parent has shut down, Sova brings the parent back, as for any chat's nudge
(§chat.wake-nudges/on-time, §chat.wake-nudges/kinds). The parent restarts a stopped monitor and only then
delivers the nudge. A due nudge stays in the mailbox until it has been delivered, and is never
dropped because its monitor wasn't running. Tries are bounded (§chat.wake-nudges/tries). A held nudge
brings nothing back. Archiving the parent cancels them all (§chat.wake-nudges/archive).

The pause survives a reload or restart too: a team whose last `pause`/`resume`
event on the active branch is `pause` is paused again at `session_start`, and when its monitor
rejoins (picked back up or `agent_resume`d) with no nudge pending it is sent its resume check at once, as an urgent `notice` item (run `team_roster`; resume if the window is back under the threshold or has reset,
otherwise schedule the check); the `agent_resume` result says so instead of "nothing was sent to
it". No other resumed member is sent anything.

## §teams.defaults/roster-context — Context size in the roster

`team_roster` and `team_list` show each live member's context: `context 123k/200k (61%)` — the
last reply's context tokens as the runner counts them, over the window of the model it was spawned
with (a pi model: the session's model registry; claude-code: its catalog model's window,
§app.claude-code-provider/catalog — 1,000,000 for a natively 1M model such as `claude-opus-5-5`,
200,000 for Haiku 4.5 — the same the session pane uses), rounded down to a whole percent. Unknown parts say so: `context —` before the first
reply, `context 64k/?` without a known window. For a monitor or coordinator, `team_roster` also
carries the parent chat's current effective profile thresholds and, from
`<agent dir>/cache/usage-status.json`, each
provider window the team's members use (percent and reset time, and the cache's age); for Claude
that is every window of every login counted on this host (§teams.defaults/monitor), each line
naming its login, weekly lines are marked informational below 100 %, only windows that block the
provider are marked at or over the pause threshold, and when some but not all logins are out a
line says how many still have headroom and that this is not a reason to pause. A window
whose reset time has passed is shown as reset with its usage unknown (the cached percent predates
the reset) and is never marked at or over the pause threshold, so a stale cache cannot keep a team
paused. A coordinator's roster also lists the assignments (§teams.defaults/coordinator). Each
member's line also carries its open-item count (`3 open items`, §app.teams/inbox) when it has any,
with its unanswered questions and the oldest one's wait (`3 open items (1 question unanswered 20
min)`, `(2 questions unanswered, oldest 20 min)`; a wait reads `under 1 min`, `20 min`, `2 h 5
min`), and once the team has any item, `team_roster` and `team_list` end with one team line,
`Inbox: {n} open · closed by members {m} · automatically {a}`.

## §teams.defaults/coordinator-assigns — The coordinator assigns the work, and never countermands the chat

With every new team briefed (§app.teams/briefing), the coordinator is the one that assigns. Its
standing instructions tell it: before its first brief, read the objective, each file the objective
tells it to read, any plan or agreed list it was given, and `team_roster`; then look in the project
only for what the briefs need — the files each part touches, where parts meet, how the work is
checked. It asks the chat with `team_ask` when a fact, limit or decision is missing or two conflict,
neither what it read nor the project settles it, and it changes what a member does; or when the
objective needs work no member can take. It never guesses one of these, and holds only the members
whose work depends on the answer. It then briefs: with All at once (the default), every member whose
brief is still owed gets it with `team_steer` so the team starts together, and only a member held
for an answer waits, to be briefed when the answer comes; with One at a time
(§app/team-briefing/mode), the first member who can start gets its brief, then the next when the
work needs it (a report or a question can be what makes it needed), and no member is left waiting
once its work can start. A brief says the task and what done looks like, the files and interfaces it
shares and with whom, the conventions, how to verify it, what to report and to whom, and its place
in the order. It is written from what the coordinator was given and found, keeping to each member's
role and owned paths. It says: Copy every limit, decision and turned-down idea that bears on it
under "From the chat:", word for word, never summarised. Keep what is marked as the user's marked
that way, and mark nothing else as theirs. A file is named with
the part to read rather than retyped; the brief is recorded as that member's assignment.

The coordinator's first message to a member is its brief, which starts it; the coordinator's own
first task adds nothing about writing briefs or never contradicting the chat (the standing lines
say both once): it says to follow the briefing instructions above, end the turn, and that
teammates' reports, questions and the chat's answers arrive as new messages; as they arrive it
verifies results against assignments, decides what is next, keeps the team moving, reports
milestones with `team_report`, and finishes with the team's outcome as its final answer. The split,
the order and routine choices are the coordinator's to decide. It never contradicts an instruction
the chat itself gave a member — a steer, a follow-up, or the message that started it — and never
tells a member that work from the chat is not its work; it checks `team_roster` before telling a
member what not to do, and directs a teammate only where its assignment leaves a gap or it is
blocked. A member whose row says it waits for its brief has been given nothing yet: if the chat has
started it, the coordinator continues from what the chat said instead of briefing over it.

A legacy team recorded without briefing keeps the old header and task: never invent tasks, never
reassign or cancel a teammate's assigned work, never tell a teammate its task was not assigned, and
ask the operator with `team_ask` when the objective seems to need work nobody was given; its
`team_add` keeps requiring a task per member. The main thread's steers and follow-ups to members
are legitimate assignments, a successor's inherited instructions included, under one label: "Later
instructions from the main thread (binding: part of <role>'s assignment[, including any inherited
from <old role> (<ag_NN>)]; never tell <role> they are not its work), newest last".

When the team builds a draft that has an agreed list (§tools.spec-agreed/division), its instructions
also say to write down which member has each promise (the division) before anyone builds, then brief
members, naming in each brief the
promises it covers, that member's part and who has the rest, and treat the tasks the chat wrote as
its own to divide: it may move work between members, keeps what the chat asked for, and tells the
chat what it moved. What the chat itself sent a member stays that member's work, as above.

When the team is a review team (§tools.spec-agreed/review-team), its instructions say instead to
read the groups Sova proposes and settle them: give each agreed line a place, move promises that
belong together, and flag and split an area too large for one reviewer, with why. Then it gets its
reviewers going, at most 6 at a time. Each takes its groups from Sova, so its brief says how, not
which promises. It watches how far the review is, has what an ended reviewer left handed on, hands a
full one over to a successor, sees that the last reviewer goes once the groups are done, and asks
the chat for another reviewer when one is needed. It reviews nothing itself.

## §teams.defaults/handover — Successors, handover notes and retirement

- **Where notes go.** In the chat's shared folder (§chat.sandbox/shared-folder):
  `<shared>/teams/<session>/<team_id>/<role>/handover.md`, where `<session>` is the parent
  session's id (reduced to `[A-Za-z0-9._-]`; a session without an id uses a key unique to that
  parent process) and the role is reduced to `[A-Za-z0-9._-]`. Team IDs restart at `team_01` in
  every parent session, so the session id is what keeps two sessions' notes apart; a worker's own
  teams use the worker's session id inside its top-level chat's shared folder. The directory is
  created with the team, and a confined member's own folder before it starts; every member's header
  but the monitor's names its own path, and `team_create`'s result says "Handover notes: {team
  dir} (each member writes only its own <role>/handover.md)". A confined member
  (§chat.worktrees/workers, §chat.sandbox/workers) can write its own note's folder and no other
  member's, so writing the note never fails for the sandbox and no member can write or plant
  another's. Only the note's own path starts a successor: another member's note, or any other
  file in the team's directory, starts none. The monitor has no file tools and no note. Team
  mailboxes stay in the agent dir (§app.teams/inbox). A member that was already running when
  notes moved here keeps the path its header named (`<agent dir>/sova/teams/…/handoffs/<role>.md`)
  until it hands off; a note written there isn't seen, so its successor starts when it ends or the
  retire timeout passes.
- **`team_succeed { role }`** — the routing coordinator's tool for any member, and the main
  chat's (below) for a coordinator or monitor only. It starts the successor of that
  member (itself included) through the same spawn path: role `<base>-<n+1>` where an existing
  `-N` suffix is stripped first (`builder` → `builder-2` → `builder-3`; the first free number
  wins), with the same tools, system prompt, cwd, backend options, extensions, ownership and duty.
  Its backend/model/effort follow the chat's current profile at successor spawn, except that
  explicit member or per-call choices remain binding. A standing duty uses its current configured
  tuple: the primary, else the fallback, else the chat's own model (also when the settings name
  none), where a primary marked out of usage counts as refused and a
  team whose duty already moved to its fallback keeps it (§teams.defaults/runtime-fallback); an ordinary successor has its predecessor's work kind and runs on that kind's
  route, else its fallback. When neither can run, or the member has no kind (a team saved before
  kinds), it keeps the predecessor's tuple and says so; a Planning & specs or Investigation
  successor is told not to edit (§teams.defaults/member-kinds). Running predecessors do not change model.
- **A replacement from the main chat.** The main chat's `team_succeed { team, role }` (`role` is a
  role or worker ID) starts a successor only for a member with the coordinator or monitor duty,
  only when no member of that team with that duty is live (working, idle or stopping), and only
  for the newest member with that duty; otherwise it is refused, saying why (a live coordinator
  hands over itself; other members are the coordinator's to succeed). So two coordinators are
  never live at once. It is the same successor path: the duty, `successorOf`, the predecessor's
  assignment and every inherited main-thread steer, and its handover note when there is one. The
  old member has ended, so the successor starts at once, the old member's seat is released, and
  the action's source is `parent`. A coordinator's successor routes the team as soon as it starts.
  A coordinator's successor that has no recorded assignment is told to ask the main thread with
  `team_ask`. A team restored from history is refused as `team_add` refuses it.
- **The note comes first.** For a live worker or coordinator, `team_succeed` starts nothing at
  once: the old member is told — as a redirect, so it lands ahead of anything already queued for
  it but never ahead of a delivery in progress, and is never refused because one is in progress
  (or, when the coordinator succeeds itself, in the tool result) — to finish its step, write or
  update its note, do no new work and end its turn, and the coordinator's result says the
  successor will follow. The successor starts as soon as the note file exists, whether or not the
  old member has ended a turn (follow-ups queued on it would keep it from ever settling), or when
  the old member ends, or when `handover.retireTimeoutMinutes` (read at `team_succeed`) pass —
  whichever is first. The routing coordinator is then sent a `handover` item (§app.teams/inbox)
  naming the successor and the true reason it started, judged from whether the note exists at that moment: the note is
  written; the member ended after, or without, writing it; the wait timed out; or the wait ran out
  just as the note appeared. The old member is told, again as a redirect, that its successor has
  started, to stop any work in progress, and to answer its questions. A member already ended when
  `team_succeed` is called, and a monitor, are succeeded at once.
- **A reload drops a handover still waiting.** A handover whose successor has not started yet
  (waiting for the note, for the old member to end, or for the retire timeout) is kept in the main
  chat's memory only, so a reload of the main chat drops it: no successor starts and nothing is
  sent. The old member keeps running and keeps its open inbox items (§app.teams/inbox); nothing on
  disk is lost, and the items move only when a later handover completes, or are returned when the
  member ends. Calling `team_succeed` again starts the handover over (the old member is told
  again); when its note is already written, the successor starts within a second.
  A handover whose successor has started but not yet called `team_ready` is dropped the same way:
  the old member is never retired by itself and keeps its seat, and the successor's `team_ready`
  is refused as having no handover pending. The successor link survives the reload (the
  successor's record keeps `successorOf`), so messages to the old member still reach it while it
  runs and are forwarded to the successor once it ends, and when it ends its open items move to
  the successor instead of returning to their senders. To finish such a handover, the main chat
  stops the old member with `agent_kill`, then releases its seat with `team_eject`.
- **Follow-ups still queued on the old member.** They are not removed: there is no
  backend-neutral way to clear a worker's queue, so they stay queued and run after the redirects.
  The successor already has every one of them among its inherited main-thread instructions, and
  the old member is told, in both redirects, that its assignment and every main-thread instruction,
  queued ones included, are its successor's now: not to act on them, and to reply only that its
  successor has them.
- **What the successor is told.** A worker's or coordinator's successor starts from the handover
  note: continue from the state it records, do not redo steps it marks done, verify them cheaply
  (`ls`, a quick grep, the tail of a file) instead of re-reading large inputs, and ask its
  predecessor over `team_msg` — at least once when in doubt — before `team_ready`, which retires
  it. Started without a note, it is told the note may be missing and why, and to ask its
  predecessor for its state first (or, if the predecessor has ended, to work it out from the files
  it owned). Its task quotes the old member's assignment and every inherited main-thread steer,
  oldest first, within 12,000 characters (the newest always; older ones counted), as binding —
  what it must get done, though not a script to restart from step 1. The steers are labelled as the
  main thread's, part of its assignment, which nobody on the team can cancel; if anyone tells it
  one is not its work, it still is: it replies that it came from the main thread and does it. **A monitor hands over by
  `team_msg` only**: its successor's task is the monitor task, prefixed with "you take over from
  <old>" (ask it over `team_msg`, call `team_ready`; when the old monitor has already ended, it is
  told so instead: nobody is left to ask and there is no `team_ready` to call), and the old monitor is told to brief it over
  `team_msg` — its pending nudges, notices sent, whether a pause is in force — and to run no
  further checks; no note is involved. That briefing request is a direct instruction on the old
  monitor's delivery lane, never refused for busyness; if it still could not be delivered (the old
  member is no longer live), the result says so instead of saying it was told. One pending handover per member, and a member still
  taking over cannot itself be succeeded until it has confirmed; the coordinator can start nothing
  else and stop no one. When the coordinator succeeds itself, routing moves to its successor at
  once, only the successor can start further successors, and the old coordinator runs until it is
  retired like any other member.
- **Retirement.** The old member is killed when its successor calls **`team_ready`** (only a
  successor has the tool; a monitor's successor has it too, on both backends), or when `handover.retireTimeoutMinutes` (read at `team_succeed`) pass
  after the successor started, first. **`team_ready` never cuts the old member off mid-turn:** if
  it is in a turn when the successor confirms (it may be answering the successor's question), the
  reply says so and the old member is retired as soon as that turn ends (it settles or exits); the
  retire timeout still applies if it never does. Either way the retirement is a team action row (`retire`),
  as is the start (`handover`). **The retired member's seat is released too:** once it has been
  killed, it is ejected exactly as `team_eject` would (the same persisted `eject` op), with the
  action's source `system`. **Its open inbox items move to the successor** (§app.teams/inbox),
  keeping their ids and senders, and are listed to it; a message sent to the old member after it
  is retired is forwarded to the successor, and the sender is told. A member that had already ended when its successor started — ended
  before `team_succeed`, or while the successor waited for its note — has nothing to retire and
  is ejected the same way as soon as the successor has started. While a handover is unfinished,
  `team_eject` refuses both of its members — the predecessor, whose successor has not started or
  not confirmed, and the successor that has not called `team_ready` — naming the handover and
  saying the predecessor's seat is released automatically.
- **The successor's record.** Its `subagents-team-v1` member record carries `successorOf`: the
  predecessor's worker ID (`ag_NN`). No other member has the key, and a record whose
  `successorOf` is not a worker ID is not adopted.
- **Events.** Handover, retire, wrap-up, pause and resume are also appended to the parent session
  as `subagents-team-event-v1` custom entries (`{version: 1, teamId, kind, workerId, role, at,
  detail?}`, `detail` at most 500 characters), which the team action history — in memory only —
  is not. A handover event is written when the successor starts, names the old member, and its
  detail is `successor <role> (<ag_NN>) on <backend>/<model>; retire on team_ready or after <N> min`.

## §teams.defaults/runtime-fallback — A standing role that fails at runtime moves to its fallback

The primary/fallback choice of §teams.defaults/coordinator and §teams.defaults/monitor is made
again while the team runs, not only when a coordinator or monitor starts.

- **Out of usage.** A failed turn is out of usage when its error says the provider's usage,
  credits, quota, balance or billing ran out, or that a usage limit was reached — a monthly,
  weekly or 5-hour one included — ("usage limit", "hit your limit", "out of usage", "limit will
  reset", quota, credit, billing, insufficient, balance, "monthly limit", "weekly limit"), or that
  its sign-in no longer works (401, 403, "not logged in", `/login`, an invalid API key, a failed
  sign-in or authentication). A plain 429 "rate limit" or "too many requests" is not, nor is a
  quota or limit over a short window — per minute, second or hour, RPM, TPM, "requests per",
  "tokens per" (such as "429 RESOURCE_EXHAUSTED: Quota exceeded for metric x, limit: 15 per
  minute") — while a monthly, weekly or 5-hour limit stays out of usage. Ollama's
  `429: {"message":"you (…) have reached your monthly usage limit, add usage credits: …"}` is. A
  Claude Code member's turn that fails once the bridge has tried every Claude login ends with the
  CLI's own text ("You've hit your limit · resets 3pm", "Claude AI usage limit reached|…", "Not
  logged in · Please run /login") or with "Claude usage limit reached" / "Claude sign-in failed";
  each is out of usage. One classifier decides this, shared with the provider-limits gate
  (§app.provider-limits/rate-limit).
- **When it switches.** A member with the coordinator or monitor duty, in a team of this
  session, whose turn ends with a failed task (an error; a stop or abort is not one) moves to
  its fallback **at once** when the failure is out of usage, and otherwise when it is its **3rd
  failed turn in a row** (a turn that succeeds starts the count again). A single rate limit or
  blip keeps today's path: its failure is routed as before. It switches only once per member, only
  while that member runs its role's current primary (the backend and model the chat's profile names
  now), and never while a handover involving it is pending; otherwise its failures are routed as
  before. Where the settings name no model, the role's primary is the chat's own model and it has
  no fallback.
- **The switch.** The team's duty is recorded as moved to its fallback, and an out-of-usage
  primary is also marked out for the chat (below); the member is stopped and its seat
  released (the persisted `eject` op, source `system`) before its successor is added, so a team
  with all 24 seats taken still gets it. The successor starts at once through the main chat's
  replacement path (§teams.defaults/handover): role `<base>-<n+1>`, the same duty, the
  predecessor's assignment and every inherited main-thread steer, its open inbox items, on the
  fallback. No note is asked for, and there is nothing to retire and no retire timer. The failed
  turn's own completion goes nowhere. A monitor's successor runs its first check at once, then its
  normal timer. A coordinator's successor sees every teammate's assignment in its header, routes
  the team from the moment it starts, and is told its predecessor stopped without a handover note
  and why.
- **What is said.** A `handover` event (`subagents-team-event-v1`) names the old member, with
  detail `successor <role> (<ag_NN>) on <backend>/<model>; fallback: primary <tuple> <reason>`, and
  a `handover` team action row (source `system`) carries the same. When the monitor switched, the
  routing coordinator gets one `handover` item saying so; it gets no `failed` report for the turn.
  In Sova the event reads, in the main chat and the team panel, one line like "Monitor moved to its
  fallback claude-sonnet-5-5: deepseek-v4.1-flash hit its monthly usage limit." (the old member's
  role, capitalized; the models by their own names). In the TUI it is a warning toast.
- **No fallback.** When the role has no fallback, or the fallback fails the spawn checks, nothing
  is started. A monitor is stopped, so it no longer wakes the coordinator: the routing
  coordinator gets one `notice` item and the main chat one displayed `team-notice` message that
  starts no turn, both naming the primary, the reason and that no fallback could run; a fallback
  turned off in Settings → Models is not named ("its fallback is turned off in the user's model
  settings", or "… for subagents …"). A
  coordinator is not stopped; the main chat gets one such `team-notice` naming `agent_kill` and
  `team_succeed`, and that turn's completion is not sent. Either is said once per member; later
  failures of that member are routed as before.
- **The out primary is remembered.** Only an out-of-usage failure of a standing member marks its
  running (backend, model) out for the chat — never a streak of other failures — with the reason
  and the time, appended to the parent session as a `subagents-dead-tuple-v1` custom entry (`{version: 1, backend, model, reason,
  at, teamId?, duty?}`) and replayed from all of the session's entries at `session_start`, so a
  reload keeps it. For 1 hour from that time every tuple check treats it as refused, saying it ran
  out and when it is tried again: a new team's coordinator and monitor, a member's work kind route
  at `team_create`, `team_add` and a successor (it then runs on the kind's fallback,
  §teams.defaults/member-kinds), and every later successor's standing tuple. After the
  hour new teams try the primary again. A team whose duty switched, for any reason (a streak
  included), stays on the fallback for that duty: its later successors of that duty skip the
  primary even after the hour. That is the team's alone: a streak switch writes no mark and no
  `subagents-dead-tuple-v1` entry, so other teams, new teams, `team_add` and members' kinds
  still use the primary; a reload reads the team's switch back from its handover event's
  `fallback: primary <tuple>` detail.
- **A monitor never goes silent.** After a failed monitor turn that does not switch it, when the
  monitor has no pending or held `wake_nudge`, the parent schedules its next check itself, in
  `everyMinutes`.

## §teams.defaults/command — `/team defaults`

`/team defaults` prints the parent chat's effective defaults now — both roles, the model each
will use (its primary and fallback, or the chat's own model, named, where the settings name
none), thresholds and the retire timeout — with profile/file provenance. It never says a role is
off. Off or a profile with no teams section says the roles use the chat's own model with Sova's
built-in values, and never claims a missing legacy file. Legacy resolution says when there is no
file, with the path, or gives the malformed reason. It starts no turn and changes no pick or
default; like other profile readers, its first read may seed an absent library.
