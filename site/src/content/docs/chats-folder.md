---
title: Where your chats are kept
description: Each new chat keeps everything that is its own in one folder, its home; choose the Chats folder they live in, and know what happens to old archived chats.
group: Features
order: 14.2
---

Each chat Sova starts keeps everything that is its own in one folder, its **home**: its
conversation, its helpers' conversations, its records, its memory and attachments, and its shared
folder. All the homes sit in one **Chats folder**. Chats from before homes stay where they always
were, in pi's sessions folder, and are listed, opened, archived and resumed as before. Nothing
copies or converts them.

## Chat homes

Every new chat gets a home: New Session, Fork from Here, a chat a playbook or the Overseer starts.
Every worker, team member, coordinator and successor it starts writes into that same home.
Organization sessions and the Overseer's own conversation keep their own folders.

A chat with a home has no file in pi's own sessions folder, so `pi -r` and `pi -c` in a terminal
don't list it. In Sova it has the same row, search and marks as any other chat.

Only Sova writes a home's records. Its chat, workers and extensions may read it, and write only in
its shared folder (and an extension in a folder of its own there). A home stays until you delete its
chat: nothing removes one by itself, not archiving, age or a server start. Your own Delete removes
the whole home.

**Chat homes** in Settings → General, under **Chats · this computer**, is on by default. Off, new
chats are stored as before homes. Chats that already have a home stay listed either way, and a flip
applies to the next chat that starts.

## The Chats folder

By default the Chats folder is under `~/.local/state/sova/chats/`, outside pi's agent folder.
**Chats folder** in Settings → General shows where it is now; **Change…** moves every chat with a
home to a folder you pick, such as one you back up.

**Move your chats to this folder?** takes an empty or new folder, or makes a new `sova-chats` folder
inside the one you pick, and shows how many chats, files and bytes move and the free space there. A
folder inside a live-sync service (Dropbox, iCloud Drive, OneDrive, Google Drive, Syncthing) gets a
warning; you can still use it. **Move Chats** starts the move, and its progress shows to the end.

It is refused, with the reason and nothing moved, while any chat or helper is working, while a
background job still runs in the Chats folder, while a Transport, a compression or a Move Back is
under way, or when the folder is inside pi's agent folder, Sova's own state, a repository, or a
folder a sandboxed chat may write, already holds files, can't be written or lacks room.

While it runs, no chat is made or opened, and every chat process is stopped. Each file is copied,
written to disk, read back and checked before Sova switches to the new folder in one step, last.
Until then **Cancel Move** removes the partial copy and changes nothing; a move cut short by a crash
or a restart offers **Resume Move**. After the switch, a chat's next prompt writes in the new
folder, and an old path still opens the chat there. The old folder is kept: removing it is yours.

If the Chats folder goes missing (a backup disk not mounted, say), Settings and the top of the chat
list say so instead of showing a shorter list, and new chats are made as before homes until it is
back. If the small file that says where the Chats folder is gets damaged, Sova never guesses: the
Chats folder row reads **Not known** with no **Change…**, Settings and the chat list name that file
and what's wrong with it, and chats in homes stay unlisted until you fix or remove the file and
restart Sova. A damaged record inside a chat's home is kept aside beside it, never written over, and
a change Sova can't save there (a title, an archive mark) says so and keeps the value it had.

A server whose environment sets the folder (`SOVA_CHAT_HOMES`, as a test copy does) can't
change it in Settings.

Only your own click in Sova's page moves the Chats folder or cancels a move; a chat, a script, an
extension or another computer is refused.

## Archived chats are compressed

When you archive a chat, Sova indexes it for search, then compresses it, before the Archive
finishes. It stays in the Archive with its date, folder, title, model and tags, and its row's facts
line, after its time, reads **Compressed**. You can still open and read it, as any archived chat,
from any device, and opening it never unpacks it; anything that would change it (a send, a
Transport) is refused as for an archived chat. **Unarchive** unpacks it, checked against what was
compressed, back into an ordinary chat; if anything doesn't check, it stays compressed as it was.
You can still delete it. The Overseer's search still finds what was said in it, through its index,
without unpacking it. A chat that can't be compressed at that moment (a helper still running, say)
is archived all the same, and Sova tries again in the background.

Every archived chat is compressed this way; there is no setting to turn it off. **Compress** in
Clean Up compresses at once the archived chats of a range, or one archived chat, that aren't
compressed yet. Chats that are in the Archive only because they were started in a terminal are
never compressed or indexed.

Many chats cost the list little: Sova follows a log of what changed in the homes instead of
checking each one, so a list of thousands of chats reads like a list of a few.
