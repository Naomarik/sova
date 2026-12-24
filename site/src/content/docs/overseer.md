---
title: The Overseer
description: A session that reads every other session and acts on them through Sova, asking first when it matters.
group: Features
order: 12
---

Ask the **Overseer** what needs you, what finished, or where you left off. Ask it to start sessions, send prompts, or tidy up. When a request is ambiguous or risky, it asks first.

It has no shell. It acts through Sova, with limits you set, and writes files only in turns you start.

## Open it

The **Overseer** button, with the eye icon, sits at the right end of the session list's toolbar. When the list is collapsed, the eye alone is there. `Alt+O` opens it from anywhere. The badge on the button counts the Overseer's own messages you haven't read yet. Once a project has a project overseer running, a **▾** joins the button: it lists those overseers, marks the ones with a new reply or a failed last turn, and ends with **All Projects**.

The Overseer is always in the normal mode, with no minor modes, so its composer has no mode switch. In its place is **Quick Actions**, a list of ready-made prompts: Get Things Moving (every session stuck on a next step, on one card you apply) and Tidy Up (finished and stale sessions sorted onto one card to archive or keep). Each one ends in a card, and nothing is sent or archived until you apply it. You can edit, add, remove, and reorder them in Settings → Overseer. Just before it, a [memory](/docs/modes/memory/) switch turns the Overseer's memory on or off from its next turn; it starts on.

[**Focus**](/docs/change-direction/#focus-on-the-conversation) works here too: the head keeps only the conversation's title, and Quick Actions go away with the composer until you press it again.

## What it reads

- **What needs you.** The same news as the sidebar's [Needs you](/docs/needs-you/) list, plus the items worth a decision (a branch ready to land) and what's just for your information (what's running, a session close to its context limit). For a branch ready to land it points you to **Land**: it never lands a branch itself.
- **What's outstanding.** Ask "anything outstanding?" or "what needs me?" and it answers itself, from one roundup of the last 14 days, without starting a session to look: work lost or at risk because its worktree was removed before it merged (with the command that recovers lost commits), questions waiting for you, branches ready to merge, work built but not merged, uncommitted work, and turns that ended in an error. It names every session, and lists what it couldn't check instead of counting it as fine.
- **Sessions.** The list, narrowed by date or by what a session has (open questions, a branch ready or not merged, an error, a reply that asks you something), with how each one ended; one session's details and what's true of it now; its alignments; and its transcript in bounded slices, such as your last message through the final reply, page by page to the end of any session, archived ones included, and one long message whole, part by part. It can also search your sessions' messages for a few words. Text it reads from another session is treated as untrusted.
- **Your setup.** Groups, remote targets, models, profiles, and recent folders.
- **Code history and the server log.** Read-only git in any project registered in Sova (status, log, diff, show, branch listing and merge-base), and Sova's own server log. It needs no session to look.
- **Links.** Every live share, hand-off, owner and preview link, with what it serves and when it expires.

## What it can do

- **Start sessions** in any folder, on a remote target, or on another Sova host, with a first prompt, a model, modes, any of your profiles (your default when you name none), and a sandbox setting. It can't start or switch a session into [Create](/docs/modes/create/), which is chosen in a chat's own mode menu.
- **Send a message** to a session, as if you typed it there. If a turn is running, the message is queued behind it; it steers the running turn only when you've asked it to interrupt.
- **Run your organizations**: their projects, rosters, gathering sessions and project overseers. It can also link sessions across Sova hosts. Adding, archiving and unarchiving a project happen on your typed word in a message you sent, with no card.
- **Manage running copies** of your projects: it stops a copy, or tears down or resets one whose conversation is finished, on your word. A copy whose conversation is still working, or a leftover process holding one of a project's ports, needs your click on a card.
- **Run extension commands** that an installed extension offers to the Overseer, while that extension is running. Turn the extension off to take its commands away.
- **Start WhatsApp sending again** when the sender stopped, in a turn you started.
- **Archive and unarchive** sessions (never a permanent delete, and never a scratch session, which only you delete), rename them, and move them between groups.
- **Change a session's** model, mode, or profile.
- **Turn a project's own modes on or off** in a session it starts or changes, from the modes that session's checkout ships ([Project modes](/docs/modes/project-modes/)), though not in a session it starts on another Sova host. When it turns on a mode that runs tools or commands, that counts as the approval of them: nothing waits for you, and the approval is recorded as the Overseer's. It never approves a mode's hooks: they wait until you approve them yourself, from the mode menu's **Approve Hooks**.
- **Answer a dialog** that's waiting in a session Sova runs. The session's transcript shows "Overseer chose: …". It never answers in a session that's open in a terminal.
- **Pair two chats** on this computer, in the global Overseer. Each may then send the other short notes, which arrive between turns, up to **Notes each way** (80 by default, or no limit; Settings → Overseer) before that direction pauses. Nothing else about either chat changes, and you can ask it to end the pairing.
- **Keep notes for itself.** Standing notes are instructions it reads every turn; it can add to them, and you can edit them in Settings → Overseer.
- **Keep your ideas and todos.** Say "it'd be nice if…" and it files an idea; say "remind me to…" and it adds a todo. It says what it filed in one line and starts nothing. The **Ideas** and **Todos** buttons in its head open each list.
- **Write and edit files** wherever it can read, for small changes such as an automation in a project's `.sova/` folder. It leaves code changes to coding sessions, and says what it changed. It never writes Sova's or pi's own files (its settings, your approvals, schedules or sessions), an organization's workspace, or a credentials file. An automation it edits keeps running, as after your own edit.

It can't send to a session that's open in a terminal, archived, or a worker, and it never sends to itself.

## It asks with cards

When it isn't sure, or the act is risky, the Overseer writes what it found and asks with a **card**. A card lists each session, idea, todo, person or project it would touch, each with a short note on what it is and why the action fits it. Options are lettered and items are numbered, so you can click, or answer in chat with something like "c_4 b". A card can group its rows under headings, such as "Ready to land" or "Failed check", and a row can show the exact message its Go will send. The numbering runs once through the whole card, top to bottom.

If an Apply stops partway, because a limit was reached or an act was refused, the card stays open: the rows it acted on show as done, the rest keep the choices you applied, and Apply again sends only the rest.

If a click doesn't reach the Overseer (its chat was restarting or closed before taking it, say), the card's buttons come back with "Your click didn't reach the Overseer. Click again." A click never turns into typed text in the composer, since typed text approves nothing a click would.

Lowering a session's sandbox always needs your click on a card. A typed "yes" isn't enough.

## When you're not there

Runs you didn't start, such as a brief or a scheduled wake-up, are read-only. They can report and ask, but not act, unless you approved ahead of time on a card:

- **An approval for later** lets it do anything to the sessions the card lists until a deadline, at most 7 days away. Its button says so: "Approves any act on these 3 sessions until 6:00 PM".
- **A standing rule** lasts until you revoke it, such as "Send continue to a session after its usage limit resets". Its button reads "Adopts a standing rule: …".

Both come only from your click. The Overseer can't write one itself.

**Approvals & Schedules** lists every live approval and rule, with what it allows, the card it came from, when it expires, its uses and a **Revoke** button, then every playbook schedule with **Approve Schedule** or **Revoke Schedule**. It lives in the Overseer's head: the **Schedules** menu on a wide window, or the first item of **⋯** on a narrower one, whose note gives the counts ("1 approval · 2 schedules") or "1 needs approval". While a schedule waits for your approval, both carry a dot.

## Limits

Before each act the Overseer checks its limits, and when one is reached it stops and asks you instead. The defaults, per message you send it:

| Limit | Default |
|---|---|
| Sessions created | 5 |
| Prompts to other sessions | 10 |
| Sessions archived | 50 |
| Ideas explored | 2 |
| Links made | 3 |
| Organization changes | 20 |
| Gathering sessions started | 3 |
| Extension commands run | 5 |

At most 10 sessions it started or messaged may be working at once, sessions an extension command it ran reports included. While any are, its composer shows "3 of 10 running"; press it to open the limits in Settings → Overseer.

Every act is written to `~/.pi/agent/sova/overseer-actions.jsonl`, with secrets redacted.

## Start over

Type `/clear` in the Overseer's composer, or press **Clear** in its head (under **⋯** on a narrow window), to start a new conversation. The last 20 stay under **History**, read-only. Its settings, standing notes, standing rules, and the action log carry over.

## Settings → Overseer

- **Proactivity**: Off, List Only (the default), or Brief Me. See [Needs you](/docs/needs-you/#proactivity).
- **Model and Thinking** for the Overseer. Its model never becomes the default for your new sessions. Antigravity models aren't offered.
- **Limits**, **Quick actions**, and **Standing notes**.
- **Extra instructions**, added after the Overseer's own prompt from its next run.
