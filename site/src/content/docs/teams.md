---
title: Teams
description: A team is a group of workers with one shared objective, one role each, and an inbox each. Members message each other by role, a coordinator speaks for them, and a monitor watches their context and your usage.
group: Features
order: 9
---

## Get a team

Ask for one. In [Delegate](/docs/modes/delegate/), "have a team build it" is enough: when you ask
for a team, the agent always starts a real one (its `team_ops` tool's `create`), never separate
workers it calls a team. Without being asked, it starts a team when parts change the same files or
interfaces, stack on each other, feed each other findings, or have a checker sending findings
straight to builders. Focused jobs that don't depend on each other go to separate workers instead.

Teams aren't Delegate's alone: the agent can start one in any major mode.

A team starts with:

- **a name and a shared objective**, which every member is given. Your chat writes it with what the
  team's coordinator needs, because the coordinator has not seen your conversation: the goal, what
  done looks like, how to check it, where to work and what must not be done. Copy your decisions and
  limits word for word under **The user said:**, and keep anything you add or assume outside it. Add
  what applies: findings, attempts, what was turned down and why; open questions and who decides.
  Files are named by absolute path. There is no length limit;
- **one role per member**, such as `api`, `web` or `checker`, named with its role alone; the team's
  coordinator writes each member's brief and starts it (see [Team briefing](#team-briefing));
- **declared ownership**: the files or folders each member owns. Every member is told what it owns
  and what each teammate owns. It's a plan, not a lock: members share one folder, and they keep
  out of each other's paths unless their task says otherwise.

Your chat names only the members who do the work. Every team also gets a **coordinator** and a
**monitor** from Sova, so a team runs 2 more workers than it names: a team of two builders runs
four workers. For small jobs that don't depend on each other, separate workers cost less than a
team.

Members start together or not at all: every member is checked first, and if one can't start, none
keeps running. A chat runs at most 24 workers at once, idle ones and a team's coordinator and
monitor included, and a team seats at most 24 members.

## Team briefing

Team briefing is Sova's standard way a team starts. Your chat names each member with its role alone,
and the coordinator writes each brief. A member then starts like a new chat: its role, the team, what
each teammate owns and its tools are its standing instructions, but it runs nothing, makes no model
call and reads **Waiting for brief** until it is told what to do. Only a direct instruction starts
it: the coordinator's first message to it, its brief, or your chat's own. A teammate's message
meanwhile waits and arrives with that first instruction. The brief is recorded as the member's
assignment, so its handover note and a successor carry it. A member whose program can't start says so
when its brief arrives, and the rest of the team carries on. A waiting member stays waiting across a
restart. There is no switch: a team created before this change keeps the way it was created.

Before briefing, the coordinator reads the objective, any file it tells it to read, any plan or
agreed list it was given, and its roster, then looks at the project only for what the briefs need
(the files each part touches, where parts meet, how the work is checked). It asks your chat when a
fact, limit or decision is missing or two conflict, neither what it read nor the project settles it,
and it changes what a member does; or when the objective needs work no member can take. It never
guesses those, and it holds only the member whose work depends on the answer. Each brief says the
task and what done looks like, the decisions and limits that bear on it and what was turned down
where it bears on its work, shared files and interfaces, conventions, verification, what to report
and to whom, and its place in the order. It says: Copy every limit, decision and turned-down idea
that bears on it under **From the chat:**, word for word, never summarised. Keep what is marked as
yours marked that way, and mark nothing else as yours. A Planning & specs or Investigation member never edits project
files; it may write its handover note and reports in the chat's shared folder or the draft's reports
folder. The coordinator also sees each member's kind of work and whether it is told not to edit.

**How the coordinator briefs** in Settings → General chooses whether it briefs every member whose
brief is still owed in its first turn (the default, except a member waiting for an answer that would
change its work) or one at a time as the work needs it. It is a normal setting on this computer, read
when a team is created: a team keeps the mode it was started with, and changing the setting reaches
only the next team you start. A computer whose old setting was on with One at a time chosen carries
that choice over to the new setting.

**A team that builds from a list of what you agreed** is briefed by its coordinator like any new
team, and its coordinator also divides the promises. Any tasks your chat wrote go to the coordinator,
not to the members. It writes down who has each one before anyone builds, then briefs each member, all
at once or one at a time as the team's mode says; until then they read **Waiting for brief**. This is
settled when the team is created, so a team you already had when the list was written stays as it was.

## How members talk

Each member gets team tools of its own:

| Tool | What it does |
|---|---|
| `team_msg` | Sends a message to a teammate by role, or to `all`. It can be marked urgent, or as needing a reply, and a reply names the message it answers. |
| `team_inbox` | Lists the member's open items, opens them, and marks them done with a short note. |
| `team_ask` | Asks a question up the line: to the coordinator, or to your chat when no coordinator is left. |

This is what makes a team more than a set of workers. Members settle things between themselves,
without every exchange going through your chat:

- the `web` member asks the `api` member what an endpoint returns, and gets the answer from the
  member that wrote it;
- two members that share an interface agree on it before either builds against it;
- a checker sends its failures to the builder, the builder fixes them and asks for another run, and
  they go back and forth until it passes.

### Every member has an inbox

Every message becomes an item in the recipient's inbox, so sending never fails because a teammate
is busy, starting or being replaced:

- **An idle member** is woken within seconds with a list of what's new, by subject. It opens the
  items it needs.
- **A busy member** is never interrupted: it sees new items when its turn ends. An **urgent** item
  reaches it at its next step instead.
- **A question** (a `team_ask`, or a message marked as needing a reply) waits for an answer, and is
  never closed for the member.
- **A replaced member's** messages go to its successor, and the sender is told.

Members keep their inbox at zero: each closes an item in the same step as the work it asked for.
An item a member opened and forgot is closed for it when its turn ends. When
a member stops with items still open, they go back to whoever sent them, so nothing disappears
unanswered.

Inboxes are kept on disk with the main chat, so a server restart or a chat reload loses nothing.

## The coordinator

Every team gets a **coordinator**: a member that builds nothing and keeps the team moving. Your
[profile](/docs/subagent-profiles/)'s **Teams** section chooses its model; where it names
none (the built-in OpenAI profile, for one), the coordinator runs on your chat's own model.

- **It sees the whole team.** It's given every member's assignment, and its roster shows each
  member's state, how full its context is and how many items it has open.
- **It steers by role.** It can redirect a member's current task, or queue a follow-up, with
  `team_steer`. It never invents work, and never cancels what your chat assigned. In a team that
  builds from an agreed list it may move work between members, and tells your chat what it moved.
- **It answers the team's questions.** A member's `team_ask` goes to the coordinator, and its
  answer comes back as a reply.
- **It's the one voice back to your chat.** Members' results go to the coordinator, not to you.
  It sends milestones and concerns with `team_report`, which ask nothing of you and start no turn,
  and asks your chat with `team_ask` when the team needs something only it can decide. A question
  reaches your chat after its current step, even while it's busy, and ends a wait on workers
  (`agent_ops` `wait`), so it
  never waits for your chat's final answer. Its own result reaches your chat too, and starts a turn
  there only once no member is still working.
- **It hands members over.** When a member is running out of context before its work is done, the
  coordinator starts a **successor** (`team_succeed`). The old member writes a handover note first;
  the successor starts from that note and inherits its open items and its instructions, and the old
  member is stopped once the successor takes over. The coordinator can hand itself over the same way.

If the coordinator ends with no successor, its team reports to your chat directly, so a team is
never left with nobody to talk to. Your chat can start a replacement coordinator.

## The monitor

Every team also gets a **monitor**, its model chosen in the same Teams section, else your chat's
own. It runs on a timer and can't reach your chat; it tells the coordinator, and the members it's
about.

- **Context.** A member whose context passes the profile's threshold is told to wrap up, write its
  handover note and end its turn, and the coordinator is told so it can start a successor.
- **Usage.** With usage checking on, when a provider the team uses hits its limit, the monitor has
  the coordinator pause the team: everyone wraps up and goes idle. After the limit resets, it
  resumes the team. An early resume is refused.
- **An idle team costs nothing.** While no member is working and the team isn't paused, the
  monitor's checks wait.

## Watch a team

- The composer's row counts the team, such as "2 of 5 team members working". Press it, or type
  `/agents`, to open the Session detail pane: one row per member, under its role, with an
  `{n} open` count when it has open items.
- A member's view has two tabs: **Transcript**, and **Inbox**, where you read every item it got, who
  sent it, whether it's new, read or addressed, and the note it left. It's read-only: nothing you
  do there sends or marks anything.
- On the **Agents** page, a session's **Session details** (the info button on its row) list its
  teams and members.

Your chat can still steer any member directly, and the coordinator's view of that member's
assignment includes what your chat sent.
