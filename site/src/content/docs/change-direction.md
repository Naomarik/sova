---
title: Change direction
description: Rewind to before a message, regenerate a reply, fork from a reply, steer a running turn, switch models mid-session, and hide everything but the conversation.
group: Features
order: 14
---

A session doesn't have to go in a straight line, and changing course keeps the context you built.

## The actions under a message

Each message has a row of actions under it. Hover the message, tab into the row, or tap the message on a touch screen to show it.

| Under | Actions |
|---|---|
| Your message | Copy · Share · Rewind |
| A reply | Copy · Share · Regenerate · Fork |

When an action is off, it stays visible with its reason, such as "Stop the current turn first." A refusal from the server stays under the message it was about.

## Rewind

**Rewind** under one of your messages takes the session back to just before it. That message and every reply after it leave the branch, and its text comes back into the composer, ahead of any draft, so you can edit and send it again. Attached images aren't handed back. A message from another session comes back without the line naming its sender.

It asks first: the first press shows "This message and every reply after it leave the branch. The session file keeps them." with **Rewind Here** and **Cancel**. Nothing is deleted; the session file still holds the turns you took back.

Rewind won't stop a running turn for you. It's off while a turn or a compaction runs, while the session is open in a terminal, and in a session you're only watching.

A chat on an Antigravity model offers no Rewind, Regenerate or Fork: Google's program keeps that conversation itself, so it can't go back to an earlier message or replay its history into a new chat.

To undo your last turn, or go further back, use the session pane's **Timeline**: it lists every message sent to the session, each with its own Rewind. A message from another session, the Overseer or a teammate has a line above it naming the sender, such as "From the Overseer". Type `/tree` in the composer to open it with **Inputs Only** on, which keeps only the messages you typed. That filter and the composer's "{n} inputs" count leave out messages from others and scheduled wake-ups.

## Regenerate

**Regenerate** under a reply runs that turn again. Sova rewinds to the message of yours that started the reply and sends it again, with its text and images, on the session's current model. Switch models first and regenerate to compare. The whole turn runs again, tools included, and your composer draft is left alone.

If you steered the turn partway, the steer is the message that started the later reply, so regenerating that reply sends the steer again. The confirm names the message it will send. A reply to a scheduled wake-up, or to notes other sessions pushed to a topic, has no message of yours to send again, so Regenerate is off there.

## Fork from a reply

**Fork** ("Fork from here") opens a new session with the conversation up to and including that reply. Later messages and abandoned branches stay behind. The original session isn't changed, prompted, or told; no model is called to make the fork. A fork of a [scratch session](/docs/scratch-sessions/) is a scratch session too, in its parent's folder.

The fork has its own id and keeps the reply's model, thinking level, mode, sandbox, and worktree list. Worktrees are shared folders, not copies. Workers, teams, and scheduled wake-ups from the original don't carry over, though their messages are still there to read. The fork opens on the same Sova host as the original.

## Steer a running turn

While a turn runs, the composer's **Send** becomes **Steer**, and its placeholder reads "Steer the current turn…". What you send goes into the running turn at its next step, so you can correct course without stopping.

Until the agent takes it at its next step, your message shows as **Queued**, with a button to remove it, even after it has been handed into the running turn. Remove takes out only that message, never another one with the same text or something else waiting (a reminder, a worker's report). A removed message is discarded, and if the agent took it in the same instant, Sova says "Already sent. It can't be removed now." This works the same in every chat: pi, Claude Code, workers and team members.

A message you send while a new chat is still starting shows as **Sending…** and goes out once the chat is ready, in the order you sent it; Stop hands it back to the composer instead, and the chat never runs it.

**Stop** ends the turn, and so does `Esc` while you're in the composer. Anything still queued comes back to the composer for you to edit or send again, and the transcript notes "Stopped by you at 1:43 PM." An `Esc` that closes something (a menu, the Commands dialog the composer's `+` opens, the model picker, the session pane or a dictation) does only that, and an `Esc` within half a second of another never stops a turn, so a quick second press is safe.

## Type anywhere

You don't have to click into the composer first. Typing a character while focus isn't in a text field
puts it in the composer you can see, at its caret, and typing goes on there. Nothing is sent. Keys
with a job of their own keep it: Space, Enter, Tab, Esc, the arrows, every Ctrl or ⌘ chord, `/` for
session search and `?` for keyboard shortcuts, so a slash command still starts in the box. With Focus
on, a character brings the composer back.

## Run a shell command

Type `!` into the empty composer to switch it to shell mode: what you write runs as a shell command in the chat's folder, and the command and its output show as a card in the chat instead of going to the model. The box takes a caution edge, its placeholder reads "Run a command in {folder}…", **Send** reads **Run**, and the foot shows a **Shell mode** chip. The model gets the command and a cut of its output with your next message, and doesn't reply to them on its own. Type `!` again for `!!`: that command and its output never reach the model.

Backspace or `Esc` in the empty box goes back to a message box, and after a command runs the box is a message box again. `Esc` in shell mode never stops a reply. A command runs at once, even while the model replies; the box's Stop stops only the reply. Pasting text that starts with `!` enters shell mode the same way, and a draft written in shell mode reopens in it.

Shell mode is in every chat with its own agent and folder: ordinary and Claude Code chats, workers and team members. The Overseer, project overseers and project assistants have no shell, so there a leading `!` is sent as written, and a session open in a terminal stays read only.

## Switch models mid-session

The left of the composer's foot shows the model's short name, such as `Opus 5.6` (a [Fireworks](/docs/fireworks/) model's readable name, such as `GLM 5.3 Flash`), after a small ring whose fill and letter show the thinking level (L, M, H, X, a bolt for max; no ring when the model has no levels). Hover it for the full model, provider and level. Press it, then **Model**, or press `Ctrl+P` (`⌘P` on a Mac). Pick a provider, then a model, or type to search across them. The star on a model row (or `Ctrl+F`) adds it to Favorites at the top of the list without choosing it. The same menu holds the **Thinking** levels for the current model, each with its ring, under a line that spells out the choice in full, such as "glm-5.3 · zai · high".

- **Between turns.** A switch waits until the running turn finishes: "Model changes wait until this turn finishes."
- **It's this session's.** Once a session has your first message, a pick changes only that session. That holds in a brand-new session too: new chats start on the model of this computer's [default profile](/docs/subagent-profiles/).
- **Only models you allow.** A model turned off in Settings → Models isn't listed.

When the switch lands, Sova says "Model changed to {model}." If it fails, a banner says why and that you're still on the previous model.

## Focus on the conversation

**Focus**, the four-corners button at the transcript's bottom right, leaves only the conversation on screen: the header keeps just the session's title (and Back, on a narrow window), and the strips under it and the composer go away. Press it again to bring them back. Your draft and its attachments are kept as they were. Notices that something is wrong, such as a lost connection, still show.

Focus is set per browser, not per session: it stays on as you switch sessions and across reloads. Every single-chat screen has it, the Overseer's included; a workspace pane doesn't (its menu's **Focus** item only moves you to that pane).

## Follow the work as it happens

Tool calls read as cards you can open, and edits and writes show as diffs, with their "+n −m" count on the closed card. See [Worktrees and changes](/docs/worktrees-and-changes/#reviewing-what-changed) for reading a whole session's changes as steps.
