---
title: Scratch sessions
description: Throwaway chats for a quick question or a try-out, each in an empty folder of its own, listed apart from your work and deleted by hand.
group: Features
order: 14.1
---

A **scratch session** is a chat for a quick question or a try-out. It runs in an empty folder of its
own, never in one of yours, is listed apart from your real work, and when you're done with it you
delete it outright. While it runs it is a chat like any other: the same composer, model menu and
tools.

## Starting one

**Create Scratch Session** sits beside Create Session in the New Session dialog. It ignores the
Folder field and starts the chat on the same default model as any new chat. It is offered only while
the Host is this computer: a scratch session always runs here.

Typing `/new` in a scratch session starts another one, in a fresh folder, and leaves the first as it
is. A new chat started from a scratch session is a scratch session too: **Run Again** on its profile
chip, or a playbook picked into a new chat. A fork of one is scratch as well, and runs in its
parent's folder, so the files the parent made are still there.

Every new scratch session starts in the normal mode with align and spec off, whatever your profile
sets; everything else (vis, the model, effort and helpers) follows the profile. You can switch any
mode on afterwards. The mode menu never offers to save a scratch session's setup into its profile.

## Where it is listed

The sidebar has a **Scratch** region of its own, directly under Folders, with the most recently
active session first. It collapses like Folders and hides when it holds nothing. That is a scratch
session's one place in the list: it is never in Folders, under a project or in the Archive. Needs
you, Recent and search still show it. Its row and its open session's head carry a plain **Scratch**
chip.

A scratch session can join a group like any other session: drag its row onto the group, or use Move
to Group… in its menu. The group lists it with its chip, beside your other sessions, and it stays
under Scratch too.

Sova never offers a scratch folder back to you: not as a recent folder, and not as a project.

## Deleting

A scratch session is never archived. Where Archive would be (the Session tab, the row's menu, the
Agents board's ⋯ menu, dragging the row, its pane's menu in a group's workspace) it offers
**Delete**, and nothing, including the Overseer, can archive one. It can't be transported to another
computer either.

**Delete** removes the session at once, with no confirm and no undo: its conversation, its home with
its helpers' conversations and records, its shell commands' saved output, Claude Code's own copies
of its conversations, and its folder once no other chat runs there. If it was in a group, it leaves
the group, which stays. "Deleted “{title}”." shows only once the server says it's done; otherwise
Sova says why it couldn't. While the agent or one of its helpers is working, Delete waits: "The
agent is working. Stop it first." A session open in a terminal is refused until you close it there.

**Delete All…** on the Scratch head deletes every scratch session on this computer, the ones in
groups too, after a confirm that says how many will go, how many of those are in groups, and how
many are still working and will stay. It then says what went and what stayed, and why. While an
extension's filter on the session list hides something, or might, it isn't offered, since it would
act on sessions you can't see.

Nothing deletes a scratch session on its own: no age, idle time or restart. Clean Up's sweeps by age
and of empty sessions, which you start yourself, may include one, and take its folder with it.
