---
title: Sova docs
description: Sova is where you run the pi coding agent. These pages explain how a chat's modes shape what the agent does, and how to use the features around them.
group: Start
order: 0
---

## Modes, in one paragraph

Every chat has one **major mode** and any set of **minor modes**. The major mode decides how the
agent works: **normal** is pi as usual, **delegate** has the agent route its work to subagents
(workers) instead of doing it all itself, and **create** does the same while it configures and extends
Sova for you. Minor modes add one thing each on top of that, such as
agreeing on a plan before building (**align**) or working from the project's spec (**spec**). You
switch them per chat from the mode menu in the composer, and a switch applies from that chat's next
message. [How modes work](/docs/modes/) covers the menu, the default for new chats, the mode
commands you can type in a chat, and your own personal modes.

## The modes

| Mode | Kind | What it does |
|---|---|---|
| [normal](/docs/modes/normal/) | Major | Pi as usual. The agent does the work itself, and can still start workers and teams. |
| [delegate](/docs/modes/delegate/) | Major | The agent plans and routes 4 kinds of work to workers, each on the model your profile names. |
| [create](/docs/modes/create/) | Major | Everything Delegate does, plus every way to make Sova yours. You say what you need, and it makes the change on a card, by Land, or with your OK. |
| [align](/docs/modes/align/) | Minor | The agent agrees with you on what to build first, and records each agreement as an alignment you answer in chat. |
| [spec](/docs/modes/spec/) | Minor | The agent reads the project's spec before coding, and proposes changes to it in drafts that become official when its branch lands. |
| [vis](/docs/modes/vis/) | Minor | The agent can draw small diagrams and charts in its replies, which Sova renders itself, record checked tours of a real interface, and open a [Lookbook](/docs/modes/vis/lookbook/) of one page from several models when you ask. |
| [memory](/docs/modes/memory/) | Minor | A cheap model folds the chat's messages into one-line summaries the agent can open back up, so a long chat outgrows its context. Only Sova's mode menu turns it on. |
| [project modes](/docs/modes/project-modes/) | Minor | A project's own modes, with its instructions, command-line tools, commands and hooks. None is on until someone turns it on in a chat, and only you approve its hooks. |

[Profiles](/docs/subagent-profiles/) hold how a chat starts and the models it and its helpers use:
Delegate's workers, [team](/docs/teams/) members, the spec writer and the reviewer. Each chat picks one in its mode menu.

## Around the modes

- [Teams](/docs/teams/): workers with one objective and a role each, who message each other by
  role, with a coordinator that speaks for them and a monitor on a timer.
- [Worktrees and changes](/docs/worktrees-and-changes/): work in a separate worktree, and read
  every change as steps before it lands.
- [Merge queue](/docs/merge-queue/): each branch is merged onto the newest main branch in a copy,
  checked there, and lands as exactly the commit that was tested. Its
  [settings](/docs/merge-queue-settings/) are in Settings → Merge Queue.
- [Releases](/docs/releases/): cut a numbered version from a project's Releases tab, and publish it
  when you say so. Its [settings](/docs/release-settings/) live in the project's own files.
- [MCP servers](/docs/mcp-servers/): give your chats more tools, from an address, a command or a
  project's `.mcp.json`.
- [Needs you and phone notifications](/docs/needs-you/): the sessions waiting on you, in the sidebar
  and on your lock screen.
- [The Overseer](/docs/overseer/): one chat that watches every session and acts for you.
- [Check in from your phone](/docs/phone/): pair a phone, and pick up a terminal session in the browser.
- [Fireworks](/docs/fireworks/): Fireworks' open models with your own key, only the ones it can use.
- [Change direction](/docs/change-direction/): rewind, regenerate, fork from a reply, steer, switch
  models, and Focus on the conversation.
- [Playbooks and schedules](/docs/playbooks-and-schedules/): written recipes an agent runs, by hand or
  on a schedule you approve.

## Extending

- [Extending Sova](/docs/extending/): every way to make Sova yours, by what you want to do.
- [The project definition](/docs/extending/project-definition/), [Card types](/docs/extending/card-types/),
  [Drawing kinds](/docs/extending/drawing-kinds/) and [Automation files](/docs/extending/automation-files/):
  what your project can declare.
- [Scripting Sova](/docs/extending/scripting/): drive Sova from your own program.
- [Add-ons in a Sova chat](/docs/extending/add-ons/): which features of a pi add-on work in a chat.

## Set up

- [Install Sova](/docs/install/): what it needs, and how to start it.
- [Updates](/docs/updates/): keep Sova current, from the install command or from Settings.
