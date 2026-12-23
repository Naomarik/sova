---
title: Profiles
description: "A profile is one named setup for a chat, in two parts: how a chat starts, and every model it and its helpers use. When a provider hits its usage limit, you switch a chat's whole Models part at once."
group: Features
order: 16
---

## Two parts

A profile is one named setup for a chat, in two parts:

- **When a Chat Starts**: the mode and add-on modes a chat starts in, which of the default tools it
  loses, which session powers it gains, One at a time and a first message. This part is fixed once the chat's first message is sent. You can still change the
  modes in the chat's mode menu.
- **Models**: the chat's own model and effort, and the models of its helpers. A chat can switch this
  part at any time, all at once.

The Models part holds:

- **This chat**: the model and effort the chat itself runs on. Without one, a chat keeps its own
  model.
- **Delegate**: a helper (backend · model · effort, plus an optional fallback) for each of
  Delegate's 4 work kinds: Planning, Investigation, Routine and Complex. See
  [Delegate](/docs/modes/delegate/).
- **Teams**: the models of the **coordinator** and **monitor** every new team gets from Sova, with
  the monitor's settings and the handover timeout, or none, when both run on the chat's own model.
  There is no model for members: each team member runs on its work kind's model, from Delegate.
- **Review**: the **spec writer**, the helper that writes spec drafts while
  [spec](/docs/modes/spec/) is on (or none, when the session writes the spec itself), and the
  **reviewer**, which reviews alignments while [adversarial review](/docs/modes/align/review/) is
  switched on.
- **Alignment**: optionally, the [align](/docs/modes/align/) eagerness, writing style and Visuals
  for chats on this profile, in place of this computer's own align settings.

A profile never turns on a project's own [project mode](/docs/modes/project-modes/). You can have
as many profiles as you like, each with a name you choose.

## Built in

Sova ships three profiles, each a whole setup named after the account it runs on. Settings →
Profiles lists them under **Built in**, and lists only the ones whose account is connected on this
computer:

| Profile | For | This chat | Delegate | Teams |
|---|---|---|---|---|
| **Claude** | a Claude sign-in | Opus 5.6, medium | Planning on Opus 5.6 at high, or on Fable 5.2 at high [where your plan includes it](#planning-on-fable); Investigation and Routine on Opus 5.6 at medium; Complex on Opus 5.6 at high | Coordinator on Opus 5.6 at medium, monitor on Haiku 5.5 at medium |
| **OpenAI** | an OpenAI sign-in | GPT-6.2 Sol, medium | GPT-6.2 Sol: Planning at xhigh, Investigation at low, Routine at medium, Complex at high | None chosen: both run on the chat's own model |
| **DeepSeek** | an Ollama Cloud key | DeepSeek V4.1 Flash, high | DeepSeek V4.1 Flash: Planning at max, Investigation at low, Routine and Complex at high | Coordinator at high, monitor at low |

Each names fixed models: a newer model doesn't move them.

### Planning on Fable

The Claude profile plans on Fable 5.2, with Opus 5.6 as its fallback, only when Sova is sure that
every Claude login that is on and signed in here includes Fable in its plan: Max, Ultra, or a premium seat on a
Team plan. With any other plan, or one Sova can't tell, it plans on Opus 5.6, because Fable would
[bill usage credits](https://support.claude.com/en/articles/15424964) there. A premium Enterprise
seat counts as one it can't tell. Add, remove or turn off a login and the next message follows. A
Claude profile you changed keeps the planner you saved.

With linked computers, a login one of them can lend here counts too, and while Sova can't read that
list, or its server is restarting, it plans on Opus 5.6. A login reserved for a group of computers
counts for everyone while that group can use it. One that nobody can use doesn't count.

### Changing a built-in profile

You can change one in place: edit it in
Settings → Profiles and press **Save Changes**, or press **Update {name}** in the mode menu of a chat
on it. Its first change makes it yours: a profile of yours with the same name, still listed under
**Built in** where it was, with a **Yours** chip, that takes the built-in one's place everywhere, so
it's listed once. Your version stays exactly as you saved it: it no longer changes with Sova updates.

**Reset to Defaults** brings back what Sova ships now, models and modes included, and deletes your
version. It's in the profile's editor, where **Save Changes** applies it, and in the mode menu of a
chat on that profile, which asks first and then says what new chats start in. Starting modes you
changed elsewhere since you saved your version stay as you set them. Chats you already have keep
their own modes.

A profile of yours with a built-in one's name
takes its place the same way.

Every chat you work in runs on a profile where one of these accounts is connected. With none, such
as a key for another provider, there is no built-in profile, and Delegate's workers run on the
chat's own model unless you name another, with the effort fitted to the work. To work with no helpers, turn Delegate off in the mode
menu.

## One default

Each computer has one **default profile**, and it decides everything a new chat starts with: both
parts. A new chat's empty screen opens with the default picked, its card marked **Default**;
picking another card is for that chat only. A project's coding sessions and any chat the Overseer
starts without naming a profile start on the default too (a project's own coding model, where it
sets one, is still that session's model).

Until you choose one, the default follows the accounts connected here: **Claude** with a Claude
sign-in, else **OpenAI** with an OpenAI sign-in, else **DeepSeek** with an Ollama Cloud key. Nothing
is saved for it, so connecting Claude later makes Claude the default.

Choose it with **Make Default** in Settings → Profiles. Once you have, nothing else moves it. The default stays on this computer: with [Mesh](/mesh) on, your
profiles sync to your other devices, but each keeps its own default.

## Switch a chat's profile

The mode menu's **Profile · {name}** row names the profile this chat's helpers run on, and opens a
picker: your profiles, this project's and the built-in ones, each with its **footprint**, the
distinct models it uses with the chat's own first, for example `Opus 5.6 + GPT-6.2 Sol` (at most 3,
then "+N"). The one this chat is on is checked; picking it again changes nothing.

Picking one switches **this chat's whole Models part**, at any time, before or after its first
message: its own model and effort, its helpers and its alignment settings. Its tools, session powers
and modes stay as they are.

- **All or nothing.** Sova checks the new model first, as a model pick in the composer is checked:
  it exists here, Settings → Models allows it, and this computer has credentials for it. If not,
  nothing switches and the menu says why. A chat is never left with its helpers on one profile and
  its own model on another.
- **During a reply**, the switch waits until the reply ends. A line above the composer says so,
  with **Cancel Switch**. Once it applies, the line says "This chat and its helpers are on {name}."
- **Across backends.** A chat can switch between a Claude Code model and an OpenAI Codex or pi model
  and keep the same conversation.
- From the next turn and team action on, the chat and every new helper use the new profile; a
  helper that's already running keeps the model it started with.

Under the list, **Manage Profiles…** opens Settings → Profiles on this chat's profile, at its
Models part (the Delegate, Create and spec gears do too), and **Save
Current as Profile** saves what this chat uses now as a new profile of yours. While this chat's
modes, model or effort differ from what a new chat on its profile would start with, the menu's footer
has **Update {name}**, which saves them into the profile (a built-in one's first update makes it
yours), then says what new chats now start with.

## "(edited)"

Choosing another model for a chat in the composer keeps its profile picked and marks it edited:
the mode menu then reads, for example, **Claude (edited)**. It reads so while the chat runs a model
other than the one its profile sets; choosing that model again, or picking the profile again, clears
it. An edit changes only the chat's own model: its helpers, the profile and the default stay as they
are.

## Edit them in Settings → Profiles

**Settings → Profiles** is the one place profiles are listed and edited, both parts; there is no
Subagents tab. The list has **New Profile**, then **Yours**, **This project** and **Built in**,
each row with its name and footprint, a **Default** chip on the default and, when Settings was
opened from a chat, a **This chat** chip on the profile that chat's helpers run on.

A profile's editor has its name, **Make Default** (or the Default chip), and two tabs:

- **Models**, first: **Set All To**, which changes every model row at once and keeps each row's
  effort, a **Jump to** row (Delegate, Teams, Review, Alignment), then a compact row per role
  (This chat, Delegate, Teams, Review) and Alignment. Teams with no models chosen reads "Uses the
  chat's own model"; members run on the Delegate model for their kind of work. Each row
  expands to the rest of its controls: backend, fallback, and for the coordinator and monitor their
  instructions, thresholds and handover. If another profile shares these models, it says "Also used
  by {name}": an edit changes it for both.
- **When a Chat Starts**: Mode, Add-ons, Tools, Session powers, One at a time and the first message.

A built-in profile opens in the editor like yours: its first change makes it yours, saved with **Save
Changes**. An edited built-in one has **Reset to Defaults** in Delete's place: with **Save Changes** it
deletes your copy and brings the built-in one back, also when it is the default. A profile of yours with no helpers of its own takes them from the default, and offers **Choose
Helpers** or **Open {default}**.

**Save Changes** saves it. A change to Models reaches every chat on that profile from its next turn;
a change to When a Chat Starts reaches new chats. Your profiles also have **Duplicate**, **Delete**
(not for the default) and **Hide From Picker**. A project's profiles are files in the project,
read-only here; one that asks for session powers needs your **Approve Profile**
first.

Each helper without a fallback says what happens when its model can't run:

| Role | Without a fallback, when the primary can't run |
|---|---|
| Delegate | The agent asks you which model to use. |
| Teams | The coordinator or monitor runs on the chat's own model, and the team's start says so. With one, a coordinator or monitor whose primary runs out of usage while the team runs moves to it. |
| Spec writer | The session writes the spec itself. |
| Reviewer | The review is recorded incomplete. |

A model you turned off in Settings → Models counts as one that can't run, for every helper and for
a team's members: a turned-off fallback is treated as none, and what the agent reads never names
the turned-off model. What you see (Sova's notice in the chat, the route's warning in Settings, the
reviewer's line on an alignment card) names it in full.

## After a usage limit

When a chat's turn ends on a usage limit, Sova reads which provider is exhausted from the error, and
judges the model the chat was actually running, even when it was edited away from its profile's.
Under the error, a row says "{model} is at its usage limit." (and when it resets, only when the
provider said so) and offers up to two presses, **Switch This Chat to {profile}**, for the first
profiles, yours then the built-in ones, that use no model from that provider, the chat's own model
included. Pressing one switches the chat's Models part, as a pick in the menu does. A helper's failure inside the thread, or an error
that isn't a usage limit, shows no row. If no profile fits, the row links to Settings → Profiles
instead. Nothing switches by itself.

## The Overseer

The [Overseer](/docs/overseer/) can list your profiles, start a session on one, and switch a chat's
Models part. Switching never changes a chat's tools or powers, and no Overseer call changes your
default. It starts a chat on any profile you ask for, both parts, and on your default when you name
none, as your own new chat does. A project's profile that asks for session powers needs your approval
first. Older versions had a switch, **The Overseer may start it**: it's gone, and a saved value is
ignored.

A project's coding session takes a profile's session powers only when you asked for that profile: a
project's overseer working on its own can't name one that has any, and an organization's projects
never take them.

## Where they're stored

Each profile is saved as two linked halves, so an older Sova and pi in the terminal keep reading
them as before:

| File | What it holds |
|---|---|
| `session-profiles.json` | Your profiles' When a Chat Starts part and the chat's own model |
| `subagent-profiles.json` | Their helpers and alignment settings, shared with pi in the terminal |
| `default-profile.json` | This computer's default profile, once you choose one; never synced |

The built-in profiles aren't in these files, so they never sync; one you changed is yours, and is
saved and syncs like any profile of yours.

A project's profiles are files in its `.sova/profiles/` folder. The file format is in the
repository's `docs/profiles.md`.
