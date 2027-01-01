# §app/teams — Teams
> Part of the Sova design spec · [overview](../design/overview.md)

Teams are the subagents extension's coordinated worker groups (`team_create`, `team_add`,
`team_list`, `team_eject`, `team_succeed`; `pi-config/extensions/subagents/`): one unique role per member,
declared advisory ownership, and a roster persisted in the parent session as
`subagents-team-v1` custom entries. Every team gets Sova's coordinator and monitor
(§teams/defaults), and a team question for the chat ends an `agent_wait` early
(§app.teams/wait-steer). A member named with a prompt starts with that task as before; a member
named without one is created with its role and nothing to run and waits for its coordinator's brief;
an agreed-list team sends the chat's tasks to its coordinator (§app.teams/briefing). Sova
reads that roster (§app.insights/team-cards, §app.subagents-pane/worker-rows); the extension owns
every rule below.

## §app.teams/briefing — A member starts with its role, and its coordinator briefs it

Team briefing is Sova's standard way every new team starts; there is no switch
(§app/team-briefing). A team already created keeps the way it was created: a legacy team recorded
without briefing keeps its assigned-task members, its old coordinator instructions and its
`team_add` rule that requires a task per member; a team recorded One at a time finishes that way;
and a running member keeps what it started with. For every new team:
`team_create` and `team_add` create members with their roles; a member named with a prompt starts
with that task; one named without starts as below; the team
header is its standing instructions, no process starts for one with no task at creation, and
a sibling's message cannot wake an uninstructed member — today's rules below
(§app.teams/requests, §app.teams/inbox).

- **A role, not a task.** A member named with a role and no task is created the way a
  new chat is: its worker record and its session file exist, its conversation holds nothing, no
  process starts and no model call is made. It takes its team seat and one of the chat's running
  workers from creation (§app.teams/running-limit). Sova's own coordinator and monitor are not
  such members: they start with their standing instruction as before (§teams.defaults/coordinator).
- **The role is its standing instructions.** The team and objective, its role and duty, its
  declared ownership, the other roles and their owned paths, its work kind (and, for Planning &
  specs and Investigation, that it does not edit), its team tools (message, inbox, ask), its
  handover-note path, that it cannot spawn or stop workers, and one line saying it has no
  assignment yet and must not start work: all of it is its system prompt, before any message. Its
  conversation does not begin with it; the coordinator's brief is its first message.
- **What its row says.** Until it has been given an instruction, a member reads **Waiting for
  brief**, never as working: it has no process and no turn, Sova's live view reports it idle, and its
  team's section head counts the members waiting this way (`{n} waiting for brief`,
  §app.subagents-pane/worker-rows). Across a restart its record comes back Restored, never
  Interrupted (§app.worker-restore/restore), and its row keeps saying Waiting for brief; its
  transcript stays empty until the brief arrives.
- **Nothing but an instruction starts it.** A teammate's message, report, notice or question
  stored for a member that has been given no instruction is held: its wake is not delivered, and
  its items are listed in the turn the member's first instruction starts. Only a direct
  instruction starts an uninstructed member: the coordinator's first `team_steer` (its brief) or
  the chat's own `agent_steer`. The first one accepted marks the member as instructed, in the
  session's record, and the held items go out in that same first turn. A chat's own message that
  starts a member is recorded as an instruction from the main thread, so the coordinator's roster
  lists what the chat said and it can continue from it (§app.teams/inbox, §teams.defaults/coordinator).
- **The brief is the assignment.** The coordinator's first `team_steer` carries the
  task and what done looks like, shared files and interfaces, the conventions, how to verify, what to
  report and to whom, and its place in the order. It says: Copy every limit, decision and turned-down
  idea that bears on it under "From the chat:", word for word, never summarised. Keep what is
  marked as the user's marked that way, and mark nothing else as theirs.
  (§teams.defaults/coordinator-assigns). It is recorded
  as the member's assignment, so the roster, its handover note and a successor carry the brief
  instead of reporting the work unknown.
- **When a member cannot start.** Every check a worker passes before a batch starts still runs at
  creation (its model, its folder, its sandbox, its backend), and still refuses the whole team. What
  no longer happens at creation is the member's process start: a member whose process cannot start
  says so when its first instruction arrives, in the answer to the `team_steer` or `agent_steer`
  that carried it, and the rest of the team is unaffected.
- **The briefing mode.** The normal setting **How the coordinator briefs** chooses what the
  coordinator does: brief every member that has no task yet and is waiting for its brief in its
  first turn (the default, All at once), except a member waiting for an answer that would change its
  work, or brief one member at a time as the work needs it (One at a time,
  §app/team-briefing/mode). It changes only the coordinator's standing
  instructions; a member named without a task waits for its brief either way. A team keeps the mode
  it started with; a team recorded One at a time finishes that way.
- **Across a reload.** "No instruction yet" is recorded on the member's team record and cleared by
  an assignment entry in the session, so a reload keeps a waiting member waiting, a briefed member
  briefed, and its held items still held.
- **A team that builds from an agreed list** is one created while a named member's work tree holds
  a draft with an agreed list, by the hand-out's rule (§tools.spec-agreed/handout). It is not special —
  every new team starts briefed — but its coordinator also
  divides the promises before anyone builds, then briefs members
  (§tools.spec-agreed/division), whatever mode it uses. The chat may write tasks or not;
  a supplied prompt is accepted, never refused (playbook runs need it); every task the chat writes
  goes to the coordinator under its member's role, and
  the answer of `team_create` or `team_add` says so: "This team builds from an agreed list ({draft}).
  The tasks you wrote went to its coordinator, which divides the promises and briefs each member;
  members wait for its brief." Members read Waiting for brief then.
  It is settled at creation, kept across reload, `team_add` and successors. A
  team created before the list existed stays as it was.
- **A review team** is one the chat creates for the review of a piece of work
  (§tools.spec-agreed/review-team), and says so when it creates it. It starts briefed like every
  other. A task the chat writes for a member goes to its coordinator, as in a team that builds from
  an agreed list, so nobody takes work before the groups are settled. Every member runs as a kind
  that edits nothing (§teams.defaults/member-kinds), each reviewer is told how to take work and
  record a review, and its coordinator settles how the review is divided instead of dividing work to
  build. What makes a member a reviewer is settled when it starts, is never given to a running one,
  and holds across a reload and for a successor. The coordinator and the monitor review nothing.

## §app.teams/requests — How team and helper requests are read

This covers `team_create`, `team_add` and `agent_spawn`.

- **No per-request limit.** A call may ask for any number of members or agents, and an agent's
  `count` has no cap of its own. A request is bounded only by the chat's running limit
  (§app.teams/running-limit) and, for a team, its 24 seats (§app.teams/seats). It still starts all
  or nothing: every worker is checked before any starts, and a failure stops every one it started.
- **A list given as text.** `members` or `agents` given as a JSON string whose parse is a list of
  plain objects is read as that list; nothing else about the call changes. Any other string is
  refused, saying it must be a list of member (or agent) objects.
- **Shared settings beside `agents`.** In `agent_spawn`, `backend`, `model`, `effort`, `cwd`,
  `wake`, `tools`, `systemPrompt`, `backendOptions`, `extensions` and `useWorktreeConfig` given
  beside `agents` apply to every agent that leaves that setting out. If any agent sets it to a
  different value, the call is refused, naming the setting and those agents (`agents[i]`).
  `name`, `count`, `fork` and `agentType` beside `agents` stay refused, saying to put them inside
  each agent.
- **A shared prompt.** A `prompt` beside `agents` is every agent's prompt only when no agent has
  its own; otherwise the call is refused.
- **Never guessed.** A missing role, team name or objective is refused, never filled in. The
  objective has no length limit and is never cut (§app.teams/objective). A new team's member's task
  is optional: one named with a prompt starts with that task; one named with a role alone starts
  waiting for its coordinator's brief (§app.teams/briefing). A legacy team recorded without briefing
  still requires a task per member in `team_add`.
- **What a member takes.** A member takes `role`, `prompt`, `kind` (§teams.defaults/member-kinds), `ownedPaths`, `backend`, `model`, `effort`, `tools`, `systemPrompt`, `cwd`, `wake`, `backendOptions` and
  `extensions`. Its `prompt` is optional: a member named with a prompt starts with that task as
  before; a member named with a role and no task waits role-only for its coordinator's brief. A
  team that builds from an agreed list sends every task the chat wrote to its coordinator, and a
  supplied prompt is accepted, never refused (playbook runs need it; §app.teams/briefing). A legacy
  team recorded without briefing still requires a task per member in `team_add`. Its `extensions`
  follow `agent_spawn`'s rules (a path, or an installed `npm:` or
  `git:` source; never the subagents extension itself) and load beside its team tools. `count`,
  `fork`, `agentType` and any unknown setting are refused, naming the setting and how to get what
  it asks for (one member per role; `agent_spawn` for `fork` or `agentType`); nothing is dropped
  silently; `orchestrator` is one of those unknown settings: no member is marked as the lead
  (§teams.defaults/coordinator). `defaults` takes `backend`, `model`, `effort` and
  `backendOptions`; any other key, `kind`, `coordinator` and `monitor` included, is refused, naming it.
- **Sova's words.** These refusals are plain sentences of Sova's own that name the setting, given
  before the tool's schema check, never the schema's "schema is false" or "must be object".
- **Said up front.** The descriptions of `team_create`, `team_add` and `agent_spawn`, and the
  `/team` planning text, state every limit before a call: no per-request limit; 24 running workers
  per chat, idle ones and a team's coordinator and monitor included; 24 seats per team; members
  must be a list; which member settings are refused; and that only the coordinator hands a member
  over to a successor, or the main chat once no coordinator is live. `team_create`'s and
  `team_add`'s descriptions and the planning text also say that every team gets a coordinator and
  a monitor from Sova, so the chat names only the members who do the work; that each team runs 2
  more workers than it names; and that small independent jobs are cheaper as separate workers
  (`agent_spawn`). Their descriptions, their guidelines and the objective field's short description
  also say a new team's member named without a prompt starts with its role alone and waits for its
  coordinator's brief, a member named with a prompt starts with that task, an agreed-list team's
  tasks go to its coordinator, its coordinator writes each brief, and
  the objective must carry what the coordinator needs because it has not seen the conversation
  (§chat.mode-menu/team-briefs).
- **A task, or a role alone.** A member's `prompt` is optional on a new team: a member named with
  a prompt starts with that task as before; a member named with a role and no task is created with
  its role and waits role-only for its coordinator's brief, so `team_create` and `team_add` require
  a role per member and refuse a blank or missing role exactly as before. None refuses a supplied
  prompt; on a team that builds from an agreed list, the chat's tasks go to its coordinator. A
  legacy team recorded without briefing still requires a task per member when a member is added
  (§app.teams/briefing).

## §app.teams/objective — A team's objective has no length limit and is never cut

A team's objective has no character limit and is never shortened. `team_create`'s `objective` field
has no `maxLength`; `checkObjective` refuses a blank objective or one with control characters
(newlines and tabs kept) and nothing else, both when a team is created and when a saved team is
read back, so a long objective already recorded restores. `/team <objective>` sends the whole
objective in its planning message after the same control-character strip, never cut at a limit and
never marked truncated. The chat is asked to keep the objective short and to name files by absolute
path (§chat.mode-menu/team-briefs), but every member still carries the whole objective in its
header, and `team_roster` and `team_list` print it whole. What still bounds a tool call's arguments
is each transport's own limit, not a team limit. On screen, the Subagents pane's team heading clips
the objective to two lines and the team chip's tooltip cuts it to 300 characters, like the
heading's own tooltip (§app.subagents-pane/transcript-head); the TUI team workspace wraps it and
clips at the pane's height; no screen fails on a long one.

## §app.teams/running-limit — The running-workers limit and its refusal

- **24 per chat.** A chat may have at most 24 workers live at once. Every worker that has not
  ended counts: working, idle (waiting), starting or stopping, team members, a team's
  coordinator and monitor, and workers still being stopped after a failed start.
- **Checked first.** A request that would pass it is refused before any worker starts. Sova never
  stops a worker to make room.
- **The refusal.** It says how many workers the request needs, how many are live, how many more
  fit and how many to stop with `agent_kill`, and names each idle worker (ID and name) as the
  first to stop, or says none is idle. The count is worded for the caller: `team_create` names the
  members asked for and the coordinator and monitor Sova adds; `team_add` and `agent_spawn` count
  only the members or agents they start; a successor or a resume counts its one worker.

## §app.teams/seats — Seats, team_eject and restore

- **A team seats 24 members.** Every recorded member holds a seat, finished ones included,
  until it is ejected; a pending addition holds one too. A `team_create` that would pass 24, the
  coordinator and monitor Sova adds included, is refused before any worker starts, naming both
  counts. A `team_add` that would pass 24 is refused before any worker starts, and the refusal names the members that can be ejected
  (every member not ejected whose worker is not working, idle or stopping), or, when there are
  none, says to stop one with `agent_kill` first.
- **`team_eject { team, member }`** releases a seat. `team` is a team ID or unique name;
  `member` is an exact worker ID (`ag_NN`) or a role. It is a parent tool only: members and
  orchestrators never get it, as a pi extension tool or over MCP. It refuses, and changes
  nothing, for:
  - a team restored from history (read-only), in the same words as `team_add`'s refusal;
  - an unknown team or member;
  - a member already ejected (the refusal gives when);
  - a member whose worker is still working (starting included), idle or stopping — stop it
    with `agent_kill` first.
- **Persisted first.** A successful eject appends
  `{ version: 1, op: "eject", teamId, workerId, at }` to the same `subagents-team-v1` stream,
  then marks the member, then records one team action of kind `eject` (source `parent`). The
  answer names the member, the time and how many of the 24 seats are taken.
- **Roles stay reserved.** An ejected member keeps its role, worker ID, transcript and action
  history; its role can never be given to another member of that team.
- **An ejected member is out of the team's traffic.** It is left out of the state counts, which
  count seated members only; `team_list` and `team_roster` add `N ejected` beside them and end
  its line with `· ejected {UTC time}`. New members' headers leave it out of "Other members". A
  `team_msg` to `all` skips it and names it on the answer's skipped line. A direct `team_msg` or
  `team_steer` to it goes to its newest live successor, when it has one, and the sender is told
  (§app.teams/inbox); otherwise it fails saying it was ejected. `agent_resume` refuses it: an ejected worker holds no seat to come back to.
- **TUI.** The `/team` status widget hides an ejected member the way it hides a stopped one; a
  team whose members are all ejected or stopped leaves the widget. The `/team` workspace keeps
  the row and marks it `· ejected` after its state; its roster title counts `N ejected` apart.
- **Across reload and restart.** The restore fold replays eject entries in branch order (the
  first eject of a member stands; one for an unknown team or member is ignored), and counts only
  seated members against the cap, so a member added after an eject is kept even when the team
  has recorded more than 24 members in all. A malformed eject entry is ignored, never partially
  adopted. An adopted history team keeps its released seats. Sova's insights decode the same
  entry into `TeamMember.ejectedAt` (`shared/protocol.ts`).

## §app.teams/wait-completion — A settle agent_wait returned is not sent again

This holds for every subagent worker, teamed or not. A worker settle that an `agent_wait` returns
is not also sent to the parent as a `subagent-complete` message; a settle no wait returned still
is.

- **Returned.** While the parent's agent run is in progress, a settle routed to the parent is
  held rather than sent. If an `agent_wait` in that run returns the worker still settled (all
  settled, timed out, cancelled or stopped by a steer, §app.teams/wait-steer), its text carries that settle's summary, so the held message
  is dropped, whether the worker settled before or during the wait. The toast, the worker's
  record and its status are unchanged.
- **Timing.** A held settle no wait returned is sent where the run would otherwise stop, with its
  wake. It continues the same run, as before. A `wake: false` settle reaches the context at the
  next turn end, except that when a message from the user is waiting at that turn end, the user's
  message goes first and the settle stays held until a later turn end, so a chat's typed message
  never arrives together with a held worker update; it is held, never lost. A team report that
  lands at the same moment as the user's message can still reach a Claude Code chat merged with it
  in one block. A settle while the parent is idle is sent at once.
- **Stopped.** If the run is aborted, held settles go into the transcript without starting a turn.
- **Not returned.** If the worker started a new task before the wait returned (a queued steer),
  the held settle is sent as before, with its wake, where the run would stop. Overlapping waits on one worker release it only
  when the last one finishes; a settle that any of them returned is never sent.
- **Only the parent's copy.** A team member's completion routed to its coordinator
  (§teams.defaults/routing) still reaches the coordinator; only a `subagent-complete` to the
  parent is ever held.

## §app.teams/wait-steer — A steer ends agent_wait early

- **What stops it.** An `agent_wait` stops as soon as a steer reaches the chat: a team question
  (a `team-question`, §teams.defaults/routing) or a message the user sends while the chat works,
  as a steer (one queued as a follow-up for after the reply does not). A wait started while one
  is still unread stops at once. A team report
  (`team-report`) does not stop it, and neither does a member's question routed to its
  coordinator.
- **What it says.** Its result says the wait stopped early, who the steer came from (the
  asking member, by role and worker ID, and its team; or the user), which workers are still
  working, and to deal with it and then go back to waiting, beside what
  the workers had done by then.
- **The workers go on.** Nothing is stopped or cancelled. Anything they finish afterwards reaches
  the chat as usual, the same way as after a wait times out (§app.teams/wait-completion).

## §app.teams/kill — agent_kill stops workers by id, by a list of ids, by run, or all

This holds for every subagent worker, teamed or not. A main chat calls it as `agent_ops {op: "kill"}`
(§app.teams/slim-tools), whose op line reads `kill {id | ids | group | all: true, reason?}`.

- **One selector.** A call names workers by `id`, by `ids` (a list of worker IDs or names, as `agent_wait` takes),
  by `group` (a run), or `all: true`. `id` and `ids` may be given together: they are merged, and a worker named
  more than once (by ID and by name, say) is stopped once and listed once. Naming workers together with `group`
  or `all`, or none of them, is refused: "Provide exactly one of id (or ids), group, or all:true."
- **Each named worker.** A named worker not yet ended (running, idle or stopping) is stopped as a single-id kill
  stops it, with the call's `reason`, and the call returns once its child has ended. One already ended is reported,
  never stopped again; this holds for a single `id` too. The result has one line per worker, grouped by outcome:
  stopped (its ID, name and new status), already finished (with its status), not running (restored) for a worker
  restored from an earlier session with no process (it can still be resumed), failed to stop (with the error), or
  unknown (with the lookup's error; a name shared by several workers is reported here too, asking for an ID).
  The tool's description names all five outcomes. The result's data keeps them apart as its lines do: a restored
  worker is listed as not running, never among the already finished.
- **One bad id stops nothing else.** An unknown ID, or a worker that fails to stop, never keeps the others from
  stopping. The call fails only when no named worker was stopped, found already ended or found not running (all
  were unknown or failed to stop): its error has one line per ID, "<id> — failed to stop: <error>" or "<id> —
  unknown: <error>", written as the result writes those lines.
  A call whose only bad ID is its only ID fails with that ID's own error, unchanged, as it always has.
- `group` and `all` are unchanged: they list each worker they name as killed with its status, ended ones included.

## §app.teams/inbox — Each member's inbox: queued, never refused or lost

Every team message and every Sova notice to a team member becomes an **item** in that member's
inbox. Sending never fails because the member is busy, starting, asleep or being replaced, and
no item disappears without its sender or the coordinator being told. Messages to the main chat
(the coordinator's `team_ask` and `team_report`, completions routed to the parent) are unchanged:
they join the main chat's own queue, which never refuses.

- **An item.** A one-line subject (at most 120 characters; the sender's `subject`, else the first
  non-blank line of the message, cut to 120), the message (at most 8,000 characters), an optional
  `urgent` mark, an optional `needsReply` mark (`team_msg` only; it makes the item a `question`),
  and an optional `replyTo`: the id of the item it answers, which must exist in the same main
  chat. Sova fills in the rest and the sender can never set or fake it: the id
  (`i_<n>`, unique and increasing across the whole main chat, never reused), who sent it (a
  member's role and worker ID, `main thread` or `Sova`, taken from where the request came from,
  never from its body), when, and its kind: `message`, `question`, `report`, `handover`,
  `notice` or `instruction`, and once addressed, who closed it (`closedBy`: the member, a reply,
  or `auto` for closed automatically; an addressed item without it reads as closed by the
  member). An item is open while it is new or read and has not been returned; an `instruction`
  item is never open.
- **Sending answers at once.** `team_msg` to one member, several or `all` replies as soon as the
  items are stored, without waiting for any member to take them:
  `Queued for <role> (<ag_NN>): item i_41`, one line per recipient. `all` is one copy for each live
  member (working, idle or starting), the sender excluded; members that have stopped or were ejected
  are skipped and named on one info line (`skipped (stopped): monitor (ag_29)`), never reported as a
  failure. When a recipient has more than 50 open items the queued line says so
  (`builder has 63 open items`). There is no cap on sending. The descriptions of `team_msg`,
  `team_ask` and `team_steer` say "At most 8,000 characters; for longer, write a file in the chat's
  shared folder ($SOVA_SHARED_DIR) and send its path."
- **Waking the member.** An idle member's normal items are gathered for about 3 seconds, then it
  is woken once with one list; an urgent item wakes it at once. A busy member is never
  interrupted: on the pi backend (every team member today, Claude models included, which run as
  pi workers on the Claude Code provider) urgent items reach it at its next step, and normal
  items are listed once its current turn ends. On a backend with no next-step delivery, urgent
  items too wait for the turn's end. One wake is in flight per member; items that arrive meanwhile
  join the next list.
- **Questions.** A member's `team_ask` to its routing coordinator (§teams.defaults/routing) is a
  `question` item; the coordinator answers with `team_msg` and `replyTo` set to it. A `team_msg`
  sent with `needsReply: true` is a `question` item too, so it waits for an answer like one.
  Sova's notices, the monitor's included, are never questions.
- **Direct instructions skip the list.** The main chat's messages to a member (`agent_steer`,
  answers to its questions, the `/team` workspace's follow-up and redirect), the coordinator's
  `team_steer`, and Sova's handover instructions ("finish your step and write your handover
  note", "your successor has started") are delivered in full right away. Each waits its turn
  behind a delivery already in progress to that member and is never refused for it; a redirect
  goes ahead of deliveries still queued, never ahead of the one in progress. A copy goes in the
  inbox as an `instruction` item, as history; it is never listed in a wake and never counted
  open. They are still refused for a member that is
  not live, restored or being stopped.
- **Sova's notices are items**, so none can be lost: end-of-task reports to the coordinator (a
  failed task is urgent), handover notices, "new members were added" notices, the monitor's
  `wrap-up`, `pause` and `resume` notices (urgent), `wake_nudge` fires and the rejoined monitor's
  resume check (urgent).
- **Members on older code.** A member started before this change, or on a backend without team
  tools, cannot open an inbox: it keeps getting each message in full, on the same never-refused
  delivery.
- **Reading and lifecycle.** What a member reads and how it closes items: §app.teams/inbox-list. What happens to its items at its start, its end and a handover, and where they are kept: §app.teams/inbox-lifecycle.

## §app.teams/inbox-list — What a member reads in its inbox, and how it closes items

A member's inbox is read with `team_inbox`; a wake lists what waits, and open items are counted wherever the team is shown. This part of the inbox is what a member sees and does; sending and delivery are §app.teams/inbox, and a member's start, end and handovers are §app.teams/inbox-lifecycle.

- **The list.** `[Team inbox: N new (k urgent) — team_inbox open <ids> to read, done <ids> to mark
  addressed]`, then at most 20 lines, urgent first, oldest first within each, each with the id,
  kind, sender and subject (`! i_42 notice from monitor — Wrap up: context 78%`), and `… and M
  more` past 20. **A member must open an item to see it:** the list never shows a message's text,
  whatever its length; an item listed before and still unopened is marked `unopened` on its line.
  The one exception is a list of exactly one item, which shows that item in full under its line
  and counts as opening it. Unopened items are listed again only when new ones arrive or a turn
  ends with new items waiting, never on a timer. The list ends with a **Still open** block of at
  most 5 lines (inside the 20-line cap, `… and M more` past 5) naming the items the member has
  opened and not closed, questions first (`i_7 question from writer — opened, not answered`),
  and a closing line telling it to handle each item and close it in the same step as the work
  (§app.teams/inbox-zero). Neither the block nor the reminder ever starts a wake of its own.
- **Reading and marking.** `team_inbox` takes `action`: `list` (the default: open items, or
  `limit` of the newest), `open` (up to 20 `ids`, shown in full, marking them read), `done` (up to
  20 `ids`, marking them addressed, with an optional one-line `note` of at most 200 characters)
  and `sent` (the status and note of items this member sent). Each item goes new → read →
  addressed (new → addressed directly too). `done` closes an item as closed by the member. A
  reply whose `replyTo` names an open item in the replier's own inbox, of any kind, marks that
  item addressed, closed by a reply, with the note `answered in i_<n>`. The results of `open` and
  `done` end with the member's count of open items left (`2 open left`). `sent` shows how each
  addressed item was closed: `closed by builder`, `answered in i_52` or `closed automatically`.
  The sender is never woken when a status changes. Only the main chat's
  extension writes an inbox: a member's `team_inbox` is a request the main chat serves, so a mark
  racing a new delivery never loses the new item.
- **Open counts.** `team_roster` and `team_list` show each member's open-item count
  (`3 open items`), with its oldest unanswered question and how long it has waited when it has
  one (`3 open items (1 question unanswered 20 min)`), and one team line: `Inbox: {n} open ·
  closed by members {m} · automatically {a}`. Sova's screens show each member's inbox
  (§app.subagents-pane/member-inbox).

## §app.teams/inbox-lifecycle — A member's items at its start, its end and a handover

The inbox follows a member from its first instruction to its end: what waits for a member that has not been told anything, what happens to items when a member ends, is replaced or is retired, and where they are kept. Sending and delivery are §app.teams/inbox; reading and closing are §app.teams/inbox-list.

- **A starting member.** An item for a member that has not yet taken its first task is stored and
  listed after its first step. For a member of a new team that has been given no instruction yet
  (§app.teams/briefing), its items are held: every item that is not a direct instruction — a teammate's
  message, report, question or notice, urgent ones included — is stored and never wakes it, and
  its items are listed in the turn its first instruction starts. Only a direct instruction starts
  an uninstructed member: the coordinator's first `team_steer` (its brief), the main chat's own
  message, or Sova's handover instruction. The held items go out in that same first turn. When the
  main chat's own message starts an uninstructed member, that message is recorded as an instruction
  from the main thread, so the routing coordinator's roster lists what the chat said and it can
  continue from it.
- **A wake that fails** (the member's process did not start, or the delivery was refused) leaves
  its items stored and is retried after 5 s, 15 s and 60 s, then every 5 minutes, while the member
  is live. The first failure is recorded as a team action `wake retry`.
- **A replaced member.** An item (or a `team_steer`) to a member that has been succeeded
  (§teams.defaults/handover) goes to its newest live successor, and the sender's answer says so
  (`forwarded to builder-2 (ag_31)`); the item keeps its id and its original sender, and records
  whom it was first sent to. A message to a member that has ended while its successor is still
  starting is queued in its inbox, and the answer says the item moves to the successor; it moves
  once the successor starts, or is returned to its sender if none does. A `team_steer` in that
  window is refused, saying the successor is still starting: a direct instruction has no inbox to
  wait in.
  A message to a stopped or ejected member with no live or starting successor is refused, saying
  it stopped (or was ejected) and, for a stopped member, that `agent_resume` brings it back.
- **Moving and returning.** Every way a member ends counts as the end of its turn: when it is
  stopped, fails, is ejected, is found restored after a restart, or is retired by its successor,
  Sova first closes automatically every item it opened (with a turn record,
  §app.teams/inbox-zero) that is not a question, and only then
  moves or returns what is still open. Handled news is never returned as "not addressed" and never
  listed again to a successor. When a member is retired by its successor, its open items move to the
  successor, keeping their ids and senders, and are listed to it; a moved item leaves the old
  member's inbox and records whom it moved from, when and why; status lookups and `replyTo`
  follow the move. A member that ends with no successor (stopped, failed, ejected, or found
  restored after a restart) returns its open items to their senders, one "not addressed" notice per sender listing
  its items and why (an unanswered question always goes back); the
  items Sova sent go to the routing coordinator, or to the main chat when there is none. A
  return to the main chat is shown in its transcript and starts no turn. A resumed
  member (§app.worker-restore/resume) comes back with no open items: they were returned when it
  was found stopped, and its addressed history stays.
- **Kept on disk.** Each member's inbox is an append-only file under the main chat's team folder
  (`<agent dir>/sova/teams/<session>/mailbox/<team_id>/<ag_NN>/items.jsonl`), written only by the
  main chat's extension. A server restart, a chat reload or a member waking from sleep loses
  nothing: after a reload, live members with items not yet listed are woken again. Inboxes last
  as long as the main chat; compaction keeps every open item and the newest 2,000 addressed items
  per member.
## §app.teams/inbox-zero — Inbox zero: members close what they handle, Sova closes what they saw and forgot

Each member keeps its own inbox at zero, and Sova closes for it only what it has seen.

- **The norm.** Every member's standing instructions (helper, coordinator and monitor headers),
  the team tool descriptions and each wake list say: handle each item and close it in the same
  step as the work. A reply with `replyTo` closes the item; otherwise `team_inbox done` it with a
  short note on what you did. End each turn with nothing you have handled left open. They never
  present the safety net as a reason to skip closing, and they describe today's delivery (items
  queued in an inbox and listed in a wake), not "the parent session delivers it".
- **Seen means opened, in a turn.** An item counts as seen once the member opened it
  (`team_inbox open`, or the single item a wake showed in full). Sova records the member's turn
  in which it was seen, on disk with the read, so after a main-chat reload an item seen before it
  closes at the member's next turn end. A wake accepted after the member's turn ended but before Sova handled that
  end belongs to the next turn, never to the one that ended. An item shown by a wake whose turn
  Sova cannot place (one whose run had not begun before a main-chat reload) counts as not seen,
  even when the member ends, until the member opens it again.
- **The safety net.** When a member's turn ends, every item it saw in a turn that has ended and
  did not close is marked addressed, closed automatically, with the note `closed automatically:
  seen, not closed by <role>`. Never a question, never an `instruction`, never an item it has not
  opened (a listed subject is not seen), never a returned item. A member that stays busy keeps its
  items open: nothing closes before the turn that showed it has ended.
- **Items read before this change** have no turn record: they are never closed automatically.
  They stay open and are named in the Still open block until the member closes them.
- **Reports name what is left.** A member's end-of-task report to its coordinator, and the
  coordinator's own completion to the main chat, end with a line naming its open items after the
  safety net ran: `[Left open: i_7 question from writer (opened); i_9 report (unopened)]`, at
  most 10 items then `; … and N more`; none when nothing is open.

## §app.teams/inbox-gate — Open your inbox first

When a wake starts a member's turn (an idle member woken by its inbox) and its list names items
the member has not opened, every tool call other than `team_inbox`, `team_msg` and `team_ask` is
refused with `Open your inbox first (team_inbox open <ids>)`, naming those items, until the member
opens at least one item: an `open` naming an item the gate names, or any `open` that succeeds
(one that fails or names no item of its inbox does not count). Such a wake list says so in its
last line: `[Open your inbox first: team_inbox open <ids> — other tools are refused until you
open one]`. The gate never applies mid-turn (urgent items reaching a busy member at
its next step), never to a wake of exactly one item (it shows it in full), and never to a turn
started by anything else. Direct instructions (the main chat's `agent_steer`, the coordinator's
`team_steer`, Sova's handover instructions; kind `instruction`) never trigger it, and once one is
delivered nothing it asks for is refused: it lifts the gate for the rest of that turn. A member
that ends its turn without calling a tool cannot be stopped; that is an accepted limit.

## §app.teams/slim-tools — A main chat's agent and team tools: `agent_ops` and `team_ops`

Every main chat Sova hosts (§app.settings-dialog/slim-tools) has two agent and team tools, `agent_ops` and
`team_ops`, from its start or reload; there is no setting that gives it the 13 `agent_*` and `team_*` tools instead.
Those 13 stay registered, hidden from the chat: the two tools run them, Sova's own Overseer calls four of them
(spawn, steer, transcript, list) by name, and their texts are the ops' guides. Elsewhere in this spec an
`agent_*` or `team_*` name stands for the op a main chat calls (`agent_spawn` is `agent_ops` spawn). Workers and
team members have no agent or team tools, as before, and the Overseer, which Sova starts without the slim forms
(§app.settings-dialog/slim-tools), keeps its tools as they were. A chat an older Sova started with the 13 keeps them until it
starts again or reloads.

- **Two tools, one op each.** Each takes an `op` (the underlying tool's name without its prefix: `agent_ops` spawn is
  `agent_spawn`, `team_ops` create is `team_create`) and that tool's fields, and accepts exactly the arguments the
  underlying tool accepts (the same checks, then its schema). `{op: "guide", about}` returns an op's full rules as text. A bad
  call (an unknown op, a field the op doesn't take, today's refusals) answers with its reason, then that op's guide.
- **Names the chat reads.** Results name the folded ops, and so does every message Sova sends the chat: a worker's
  wake, a team's question, report or notice, a returned item, /team's planning message and a playbook run's start
  message name `agent_ops <op>` and `team_ops <op>`, never a tool the chat doesn't have (a spawn or
  team member refused because its model is turned off says to search `agent_ops models` again,
  §app.settings-dialog/models; a chat still running
  with the 13 from an older Sova is named its own tools). A report's "for more" line and a question's answer line
  read the same on screen in either form: the transcript takes `[Use agent_ops transcript for more.]` as it takes `[Use agent_transcript for
  more.]`, a flag that leaves the report's body (§chat.transcript/transcript-items).
- **On screen.** The transcript and the Timeline mark a folded spawn or team creation as they mark `agent_spawn` and
  `team_create` (which older chats' histories still hold), and a folded wait counts as a wait on workers.
- **A Claude Code chat's replay.** When a Claude Code chat's history is folded into one message
  (§app.claude-code-provider/continuity), the result of an `agent_ops` wait or transcript op keeps as much as an
  `agent_wait` or `agent_transcript` result does (a worker's report, at most 48,000 characters), the op read from
  the call in the same history; any other tool output, other `agent_ops` ops and a result whose call isn't there
  included, keeps 8,000.
- **Profiles.** `agent_ops` and `team_ops` are worker tools: a profile without workers has neither.
