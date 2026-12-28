---
title: Sova extensions
description: Add an extension from a folder in Settings → Extensions, review what it runs before anything is on, and see each one's state, program and log.
group: Extending
order: 25.5
---

A Sova extension is something you add to Sova from a folder on this computer: a page of its own, a
program that runs beside Sova, and what it adds to Sova's screens and chats, in any mix. Sova shows
its page and its cards, runs its program, and knows nothing about what it does. Settings →
Extensions is where you add, approve and manage them. To build one, see
[Make Sova yours](https://github.com/Naomarik/sova/blob/master/docs/customization.md#sova-extensions)
in the repository.

## Add one

A folder is an extension when it holds a description file, `sova-extension.json`, at its root. Press
**Add Extension** and browse to the folder. Each folder you pass is read at once: it either names the
extension, with **Review**, or says plainly why it can't be used, such as no description file, a file
that isn't JSON, or an id another folder already has. Sova points at the folder and never copies,
moves or changes it.

**The review** comes before anything is on. It names the exact program, and says it runs as you with
no sandbox; that the extension's page runs on Sova's own address and can do what you can; its cards,
commands and what it offers the Overseer; whether it reads your chats (every chat on this computer:
conversations, titles, tags, memory, attachments and helpers' work, never your unsent drafts); which
version of Sova's extension rules it needs; and what was left out and why. Nothing runs until **Install and Turn On**. Cancel changes nothing.

## What each row says

Each extension has one row, with its name, its folder and one state:

| State | Means | The row offers |
|---|---|---|
| **Not Usable** | Its entry or description can't be used; the row says why. Nothing runs. | Remove |
| **Folder Not Found** | Its folder is gone. Its program is stopped. | Choose Folder, Remove |
| **Needs a Newer Sova** | It needs newer extension rules than this Sova has. Nothing runs. | Restart Sova or Open Updates, Remove |
| **Waiting for You** | Not approved. Nothing runs. | Review, Remove |
| **Changed** | Its code changed since you approved it. Its program goes on with the old code; its page and views are off. | Review, View Log, Remove |
| **Off** | Turned off. | the switch, Remove |
| **Stopped** | On, and its program exited or stopped answering; the row says which. | the switch, Start, View Log, Remove |
| **Starting** | On, and its program hasn't answered yet. | the switch, View Log, Remove |
| **Running** | On, and its program answers, or it has none. | the switch, Restart Program, View Log, Remove |

Everything on the tab applies at once, without the dialog's Save. **Remove** asks first, with **Also
delete its data**, unticked.

## Approval follows the code

Approval covers the exact entry and every file of the extension's code. Within about 3 seconds of an
edit to its code, the row reads **Changed** and its page stops being served; its program keeps
running the old code until it stops, and won't start again until you approve. Its data and logs never
ask again. What it keeps belongs in the data folder Sova gives it (`SOVA_EXTENSION_DATA_DIR`): a `data` or `logs`
folder at the top of the extension doesn't ask again either, but stays behind in a move.

An entry added or edited outside this tab reads **Waiting for You** and runs nothing until you
review it. Extensions you already had when you first started this version were approved once as they
stood.

Only your own click on this page adds, approves, turns on or off and removes an extension. A chat, a
script, another computer or an extension itself is refused.

## Development mode

Approving every edit gets in the way while you build an extension. **Development mode** is a switch per
extension: approve once, and from then on every edit to its folder goes live with no trip to Settings.
Turn it on with the tick in the review, at Install and Turn On or at Approve, or later with the
**Development mode** switch on its row. Only your own click turns it on or off; a chat, a script, the
Overseer, another computer or the extension itself is refused and told where to click. A
**Development** chip on its page shows that it is on.

**What you give up.** Every edit applies silently, new requests included: another program to run,
commands, cards, places on Sova's screens, reading your chats, refusing agents' edits, and what a mode
you approved holds, its instructions to the agent included. A mode you never approved still asks the
first time it is turned on. Sova can't tell who wrote a file, so anything that can write the folder (any
chat or worker, a git pull, any program) can change what runs as you, a sandboxed chat included. Turn it
on only for a folder you would trust that way, and off when you're done.

**What reloads.** An edit never restarts the program by itself: the running one keeps its code until a
reload. A chat working in the extension's folder gets a tool to reload it, read its state and read its
program's log, and its page has **Reload Extension**. Each reload refreshes the open page once, at the
same address inside it; one in a background tab refreshes when you look at it again. A description that
can't be used leaves the last good one live, says why, and comes back by itself once fixed.

## The program

When an extension names a program, Sova starts it, watches it and keeps its log, on your approval.
It runs from the extension's folder as you, with no sandbox, on a port Sova gives it, with a data
folder of its own and a key of its own; Sova's token isn't given to it. A program that fails is
started again, at most 5 times in a minute, then it stays Stopped until you press **Start**.
**View Log** shows its last lines.

Sova notes what it started the program with: its folder and command, and the port, address, key,
data folder and Chats folder it handed it. When one of those changes (a new folder or command in a
named list, a new address for Sova, a moved Chats folder), Sova stops the program and starts it again,
counting toward the 5 starts a minute. Files replaced inside the same folder restart nothing: the row
reads **Changed**, or, in a named list, **Restart Program** picks them up. If the new command can't be
found, the old program still stops, and the row reads **Stopped** with the reason.

The program keeps running when Sova restarts or stops. One that stopped at a crash or a reboot comes
back when Sova starts, not by itself at login.

## A guest with a name badge

An extension can hear what happens, show things, ask you with a card and say things to a chat, always
under its own name. A message it sends shows **From an extension** with its name, and it can never act
as you: it can't send your messages, answer your alignment questions, approve anything or turn a
project mode on.

## At the top of the session list

An extension can put tabs, menus, buttons, a line of status and a small drawing of its own between the
search field and the session list: a tab per client, say, or Mine and Team. The review names it among
the places the extension adds to.

A tab or menu can leave sessions out of the list, and Sova always says so. A line under the controls
says how many are hidden, with **Show All**. Search and Needs you say how many are outside the filter,
the session you have open stays listed, and a dot shows on the list when it is folded. The Overview and
the Agents board always show everything. Sova remembers what you chose in this browser.

Two extensions at most show there. If one stops or is turned off, its controls and its filter go and
every session shows again. The extension's page has **Hide at Top of Session List**, kept in this
browser. A drawing shows in Chrome and other Chromium browsers only; the rest works everywhere.

## Labels on sessions

An extension can have Sova show up to 4 of the labels it keeps on chats, such as a client or a
ticket: one muted line on each session row that carries one (the session list, the Agents board, a
project's Sessions tab), and one line along the bottom of the open session's head (`Project web-shop ·
Branch fix-rounding`). Sova draws them itself, as plain text that does nothing when pressed; the
extension only says which labels and where. Hovering a row shows each value with its name and the
extension it's from, and the details card lists them as facts.

However many extensions do this, a row gets one such line and a head one, at most 4 values on a row
and 6 in a head. A row that shows labels leaves out Sova's own "No project" and "No branch". A helper
session with none of its own shows the labels of the session that started it. Sessions from a linked
computer show them too, but only this computer's extensions choose what shows.

The extension's page has **Hide Labels on Sessions**, kept in this browser. An extension whose answers
break Sova's rules 3 times in a row is muted until you reload, and its page says so. The review names
it: "Shows its labels on sessions".

## A tab in New Session

An extension can add a tab of its own to the New Session dialog, beside Sova's, and start a session
from it, on this computer or a linked one. The tab shows the extension's own page, with the trust
you gave that page, and the review names it among the places the extension adds to. One session
starts at a time in the whole page, whoever asks, and the tab shows its own errors. Esc closes the
dialog from inside the tab too.

The extension's page has **Hide in New Session** (then **Show in New Session**), kept in this
browser: while hidden, Sova asks it nothing there. A tab that answers wrong, fails or is late three
times in a row is hidden until you reload the page, and the extension's page says so.

## In a chat

An extension can also reach into the chat itself. The review names each of these before you turn it on.

- **A tab in the session pane**, after Sova's own tabs, showing the extension's own page for that
  session. The extension says, chat by chat, whether it has one. Its page can hide it, with **Show in
  Session Pane** to bring it back.
- **Rows in the message box's + menu**, after Sova's own, in a group under the extension's name. A row
  runs the extension's command; it never writes in the message box or sends a message.
- **Cards that wait for your answer**, counted in Needs you like any other question.
- **Modes**, listed under the extension's name in the mode menu. The one approval of the extension
  covers its modes too.
- **A say before an agent's edit.** An extension can refuse an edit of a file it covers. The refusal shows
  on the edit's row in the chat, with the reason and **Allow Once**, which lets that one edit through.
  Only your own press allows it. **Let {name} refuse edits** on its row switches this off for every chat.
- **Quiet check chats** it starts to read something and answer once, such as a judge of a finished
  branch. They only read unless it asks for more, follow only the extension's instructions, stay out of
  your session list and Needs you, and are archived once they answer.
- **A word on a finished branch.** When a chat marks a branch done, the extension can say what it found:
  one line beside Ready to land, repeated in Land's confirm when it isn't a pass. It never holds the
  branch or changes a Land.

## Linking computers

An extension's program can propose linking this computer to another one. A proposal that only takes
access away applies at once; one that gives a computer more opens Sova's own dialog for you to
confirm. A row that is on has a second switch, **Let {name} link computers without asking**, off at
first: on, that extension's proposals apply without the dialog. Only your own click turns it on or
off, never the extension's key. When the extension's code changes the switch does nothing until you
approve it again, and approving again turns it off.

## Other computers

Extensions on your other computers show in a group of their own, **Not Installed Here**, with the
computer's name and no actions. Through another computer the tab is read-only: open Sova on the
computer an extension belongs to.
