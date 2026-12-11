---
title: Merge queue
description: Each project's branches reach its main branch through one queue. Sova merges each branch onto the newest main branch in a copy of its own, runs the project's checks there, and lands exactly the commit it tested.
group: Features
order: 10.5
---

A project on Sova's Projects list gets a **merge queue** once its checks are set up. From then on,
while the queue is on, it is the only way a branch reaches that project's main branch (`master`, or
`main`). A repository that isn't on the list has no queue, a project whose checks aren't set up yet
has none either, and you can [turn a project's queue off](#turn-it-off): in each of these, its chats
merge into the main branch plainly when you ask, and nothing offers Land.

**Land**, Ready to land and every prompt to land show only where the project's queue is set up and
on. Everywhere else a branch keeps its state, its commits and changes, its summary and **Review
Changes**, and a finished one reads Ready to merge.

## Land a branch

A branch enters the queue only on your word, in one of two ways:

- **Land**: in the composer's worktrees control, on the branch's row in the session pane's
  Worktrees section, or on the project's **Merge Queue** tab. Its menu also holds **Land in Strict
  Order** (see [Landing order](#landing-order)), **Land Without Review** (when the project has a
  review) and **Land Without Its Specs…**, which leaves the branch's spec drafts behind. The
  confirmation under the row says in one line which order the Land uses.
- **Typing "land it"** (or "merge it") in the branch's own chat. "land it in strict order", "land it
  without its specs" and "land it, skip review" are taken as said. Only your own typed message counts: one the Overseer,
  a baton or another chat sent never does.

Land approves exactly the commit the screen showed you. Work you do on the branch after that isn't
included ("1 newer commit not included"): land again for it. Land refuses a branch with uncommitted
files or a temporary commit (`WIP`, `fixup!`), and one with nothing left: "Nothing to land: everything
on this branch is already on master." A branch whose code already landed but whose spec drafts didn't
lands just the drafts. A branch whose chat
says it's finished but that is held up by something the chat can fix (a failing check, spec drafts
that don't fit) can still be landed: it reads **Approved · waiting for a fix**, its chat is told what
blocks it, and it joins the line by itself once nothing does. One that only conflicts with the main
branch joins the line at once, and the merge thread takes the conflict.

**One Land is enough.** Your Land stands until the branch lands, you remove it, or it waits for a
decision only you can make. While it stands, the queue and the branch's chat fix landing problems
between them, and you never press Land again for their fixes.

## Landing order

Branches run one at a time, in the order you approved them. Each row and card shows its place, counted
from the branch being checked: "Lands 2nd · after feat/a", with when it starts and how long it takes.
The worktrees control beside the composer and a chat's merge queue cards list its branches in the
order they land, and move when one lands, is removed or is reordered.

Every Land keeps its place in one of two ways while its chat fixes something:

- **Let others pass** (Land, "land it"): the branches behind it go first, and it rejoins the line once
  it's fixed.
- **Strict order** (**Land in Strict Order**, "land it in strict order"): from your Land until it lands
  or you remove it, nothing approved after it starts, whatever it waits for: its chat, the merge
  thread, or you. Once it's back, it runs first.

While a branch in strict order holds the line, the queue reads **Holding**. Where the branch being
checked would show, a **Holding** card names the branch, what it waits for ("back with its chat · try 1 of 3 ·
Integration failed"), that it runs next once it's fixed, and **Remove from Queue**, which frees the line
at once; the landing bar says the same ("Holding · feat/a"). The branches behind it read "starts once
feat/a lands or you remove it" instead of an estimate, and its own card and row read "Holding: 2
approved after it wait until it lands or you remove it". A branch in strict order says **Strict order**
on its row and card whether or not it is holding anything, a branch of an in-order set too. If the
line stays held for 20 minutes with branches waiting, you're told once. A release still goes ahead of a
held line, dry runs still run, and a request open on GitHub or GitLab holds nothing.

**Several branches at once.** A go-ahead typed in a chat may cover several of its branches marked done
("land them all"); the chat names any it left out, and why. It decides their order, putting a branch
after the ones it builds on, and queues them as a set, **in order** (each in strict order, holding the
next) or **any order**. Your own words win: "in order", "any order", "land feat/a then feat/b". The set
joins the line after everything already in it, each branch with its own card, marked In order or Any
order. The queue takes the whole set or none of it, and the chat is told which branch couldn't go, and
why.

**Land All.** With 2 or more branches Ready to land, the worktrees control beside the composer and the
session pane's Worktrees section show **Land All (N)** under the list; its menu holds **Land All in
Order**. The list already shows the ready branches in the order they would land, after the ones already
in line: the one its chat marked done first goes first. Either asks once: it lists the branches 1st,
2nd and so on, with arrows to move each earlier or later, says in one line which order it uses, and
names the branches it leaves out and why (not marked done, uncommitted files…). **Land All** queues
them as a set in any order; **Land All in Order** queues them in order, each holding the ones after it
until it lands or you remove it. All of them go in, or none do: a refusal names the branch and why.
Only your own click lands them; no chat can.

A chat may reorder its own waiting branches at any time, but only among the places its own branches
already hold, never ahead of another chat's. Each move is noted on the cards and in the queue's
activity: "Notes chat reordered: feat/b now lands before feat/a".

## What happens to it

1. **Merged in a copy.** Sova merges the branch onto the newest main branch in a separate copy
   beside the project, never in your folders. The branch's spec drafts become official there, so
   the docs that land are the ones that were tested. A project may name the files it regenerates
   and the command that rebuilds them: when every conflict is in those files, the queue takes the
   main branch's side, runs the command, and goes on, with a **Regenerate conflicted files** step
   and its log on the run. A conflict in any other file, or a command that fails, goes to the merge
   thread as any conflict does.
2. **Checked.** The project's checks run on that merge: the ones it always runs, the ones the
   change's files call for (the project's folder rules, read from the branch, so a rule it adds
   counts on its own landing), and any the merge thread adds for this branch. A project may also
   have a read-only **review** look at the change. A project that pushes ends the run with
   **Private names and secrets**: a scan of what would be pushed for secrets and the project's
   private names. The project's **Scan for private names and secrets** setting decides what it looks
   for ([Merge queue settings](/docs/merge-queue-settings/)): names and secrets (the default), secrets
   only, or off, and then the step isn't there. While a check runs with the agents' CPU limit on, the
   check goes first: your chats and workers are held to fewer cores until it ends, and the card says
   how many under the progress, such as "Agents may use at most 21 cores while this runs."
3. **Landed.** The main branch moves to exactly the commit that was tested, then your main folder
   follows, and the queue pushes it to `origin` (or the remote the project names). A project can instead land by opening a pull
   request on GitHub, a merge request on GitLab, or only pushing the branch (**How it lands**, in
   Settings → Merge Queue).

The branch's chat gets one card for its branch, from Land on, updated in place as it moves:
"Queued" with "Lands 2nd · after feat/a", "Checking · 4 of 7 steps", "Back with the chat · try 2 of 3 · Unit tests failed",
"Waiting for the merge thread". It moves to the bottom of the chat only when the branch lands or a
decision waits for you. The Landed card lists the chat's fixes that landed with your Land. The
worktree stays where it is: automatic cleanup ships switched off, so a finished one stays until
you press **Remove Worktree** on its row. A branch you won't land goes, with its folder and its
idle chats and no backup, by **Discard Branch…**, the last item of its Land ▾ menu, at your click
alone.

<!-- screen: landing-progress | A branch's card in its own chat, updated in place as the queue checks it: its place in line, the check running now and how long it takes. -->

## When something fails

A red check is blamed on the branch only once the same check has passed on the main branch alone,
in the same copy. A failure that also happens on the main branch is noted on the landing and
doesn't hold the branch. A failure is rerun as narrowly as the check allows (only the failing test,
when the check can rerun one by name), and a test that passes when run again is noted as flaky. The
**Flaky tests** list counts each one across landings, with **Fix in New Chat**.

### Sent back to the chat, by itself

When the problem is the branch's (a check it broke, a conflict the merge thread can't resolve
safely, review findings, spec drafts that don't fit), the queue sends it back to the branch's chat
on its own, with the merge thread's diagnosis. There is no Send Back button to press. The request
arrives on a chat queue Sova opens in that chat, from **Merge queue**, between turns and after your
own messages; it shows in the chat as one folded row, "Merge queue · feat/x · 2 requests". Your own
messages come first, and the requests are never your words or your go-ahead.

The chat answers each request in one of three ways:

- **Fixed**, with what changed: a commit, its spec drafts, or both. The merge thread checks that
  the fix changes only what was asked, and the branch goes back in line by itself, with the fix
  carried by your Land. A fix of the drafts alone needs no commit.
- **Needs you**: something only you can decide. It becomes a decision (below).
- **Can't**, with why. The merge thread may try one other approach, or, when the chat says nothing
  on the branch needs fixing (a flaky test, a failure the main branch has too) and the thread
  agrees, put the branch back in line as it is. If that fails too, it comes to you as "can't be
  settled without you". There, and while a Can't waits for the merge thread, **Check Again** puts
  the branch back in line at the front, as it is, to run every check from the start.

A conflict comes back as one request: merge the main branch in and bring the spec drafts up to
date with it, so one Fixed answer covers both.

The card shows where it stands, in place: "Back with the chat · try 2 of 3 · Unit tests failed",
the chat's answer ("Fixed: commit a1b2c3d"), "Waiting for the merge thread" while a fix waits to be
checked (a fix is never landed unchecked), and "Paused: you stopped the chat" after you press Stop
there; your next message lets the requests through again.

Each Land has **3 tries**. A run that fails the same way twice stops early. Out of tries, the card
reads **Out of tries** with the reason, and waits for you: **Land** tries again with three new
tries, or **Remove from Queue**.

**Remove from Queue** is on the branch's card and row at every stage. It takes the branch off the
queue at once and deletes nothing: the branch, its folder, its commits and its drafts stay.

### Decisions that wait for you

Only what is yours to decide stops for you: anything a person sees or does differently (wording,
layout, controls, defaults, notifications, noticeable timing, data kept or deleted, permissions and
safety), a change of meaning to something you agreed, or anything the branch's task never decided.
Either the merge thread or the branch's chat can raise it, and neither can overrule the other.
Each decision sends one notification, and shows on the branch's card at the bottom of its chat, in
the Merge Queue tab's **Needs you**, on the run's own page and in the sidebar's landing bar, which
answers it in place after one confirmation. Opening the queue while a branch waits for you opens
**Needs you**. After an answer or a Land, a message says what the queue did: queued and its place
in line, or approved and waiting for a fix, and why.

- **Behaviour differs**: the main branch's side, the branch's side and the merge thread's
  proposal, with **Accept** when it proposed a resolution.
- **Needs you**: a question from the merge thread or the chat, with its choices.
- **Can't tell whose failure**: a check failed on the merge and on the main branch alone.
  **Land Anyway** lands the commit it tested; **Try Again** checks it afresh and uses no try.
- **Private names**: the Private names and secrets step found something, shown by file and line
  and kind, never the text itself. **Allow** marks it as fine for this project, **Send Back** asks
  the chat to rewrite its history without it, and **Ask the Merge Thread** asks the thread.
- **Out of tries**, **A fix needs your OK** (a fix on top of work you asked for, or wider than
  asked) and **Drafts changed** beyond making them fit: **Land**.

No card has a text box. A question is answered in the chat's own message box: its choice buttons
put their words there for you to change or send, and the queue's note to the chat waits on the card
marked **Not sent yet**. The message box says so too ("Merge queue · feat/x · not sent yet: your
answer goes with it"). When you send, your answer and the queue's note reach the chat together, in
one turn. On the Merge Queue tab, **Answer in Chat** opens the branch's chat to answer there.

Land, the answers on a decision and Remove from Queue count only as your own click in Sova's page
(or, for Land, "land it" in your own words): never a chat's script, the merge thread or another
session. The queue's requests never count as "land it".

## The Merge Queue tab

The project page's **Merge Queue** tab shows the main branch at its commit and whether `origin` has
it, the queue's state with **Queue Overview**, **Pause Queue** and **Queue Settings**, what is being checked now (the
check, a meter and how long it takes), and **Waiting**, the line of waiting branches, which opens and
closes. Under the summary line, **the week** counts the last 7 days: branches landed, how many needed more
than one Land and why, the time from Land to landed, and the hours cards waited on you; each number
opens to its branches and what happened to each. Under them a strip of tabs sorts the rest: **Ready to land**, **Needs you**, **With its
chat**, **Waiting on GitHub** or **GitLab** (for a project that lands there), **Held**, **Landed**,
with the queue's health on top (the usual time to land, the pass rate, the slowest checks, the
flaky tests), each landing's notes, **Show Older** and a search by branch across the whole history,
and, under them, the **Retired** list with **Restore**, **Dry runs** (the
project's newest 20 [dry runs](/docs/dry-runs/)), and **Queue chats**.
Each tab has its own address, so a reload or Back keeps it. While automatic cleanup is switched off,
as it ships, one line says so and Held lists nothing; Retired and Restore still work.
Every row opens its chat and has **Review Changes**, which shows the change in the changes viewer.

When the review blocks a branch, the chat that has to fix it gets a **Review found issues** card with
the reviewer's whole report, the merge thread's note and how the fix is going. The branch's queue
card points to it.

<!-- screen: merge-queue-tab | A project's Merge Queue tab: the main branch at its commit, the branch being checked with its meter, the branches waiting in line, and the recent landings with their notes. -->

Each run has a page of its own: the branch, the commit that was tested, its verdict in plain words (and, for a red run, whose failure it is), then every check with why it ran, its time and its **Log**. Nothing merges from a run until every check passes.
The verdict also says where the branch stands now: waiting for you, its place in line, waiting for a
fix, back with its chat, checking or landed. While the branch waits for your decision at that run,
a **Waiting for you** block under the verdict shows the decision with its answers, as **Needs you**
does, and **Remove from Queue**.
It also says whether the run reused the merge copy's installed packages and build output, or was a
clean run. **Clean Run** checks the same commit again from nothing; the queue makes one clean run a
week by itself.

**Queue Overview** opens a screen that explains the whole queue: its setup drawn stage by stage
(each check with what sets it off and its pass rate), what is in the queue now, each run's plan
beside what it actually did, each branch's story and the history of the setup. Each run has an
**Activity** list too: everything that happened to it, newest first, with who acted and why.

<!-- screen: merge-queue-run | One branch's run page: its verdict, the tested commit, and Checks and why, each check with its result, its time and its log. -->

The queue pauses itself, and says why, when the main branch moved outside the queue, when the
project folder has uncommitted edits, or when setup fails on the main branch itself. **Resume
Queue** starts it again.

## The merge thread

Each project has one **merge thread**, a chat Sova starts to help the queue: it writes a note on
each landing, adds checks the change could break on top of the folder rules, judges conflicts and explains failures. It
acts only through the queue, never moves the main branch itself, and a missing or slow thread
never delays a landing. When it has a question about a branch, it asks in that branch's chat.
A question no branch's chat can carry shows on its card on the Merge Queue tab with one button,
**Answer in Merge Thread**, which opens the thread's chat: you answer in its message box.

The thread works read-only: its sandbox lets it write only in its own temp folder, never in your
project's folders, with no network. Everything beyond reading, such as restarting Sova after
landings, writing a conflict's resolution or running a test, it asks Sova to do. Its chat's head has
a **Run logs** chip with their size: Sova packs a run's logs a day after it ends and never deletes
them, unless you press **Clean Logs…**, which says what goes and asks first. The newest 10 runs, the
run checking now and the runs of entries still open keep theirs.

The thread and every review chat are the queue's own: they stay out of your session lists and are
opened from the Merge Queue tab, which keeps their history until you clear it. **Start Fresh…**
replaces the thread.

## Set it up

A project on the Projects list with no checks yet shows **Set Up with a Chat** on its Merge Queue
tab. That opens the project's Setup chat, one standing chat per project, working in a worktree of
its own. It reads the project, asks what it can't find, and proposes the checks on a setup branch:
listed checks, one test command, or no automated tests.

The tab shows what the branch proposes, read from its files, and every file it changes. Before it
reaches the main branch, its new checks get a [dry run](/docs/dry-runs/) on its exact commit,
because the queue checks a branch with the main branch's checks, not its own. A project the queue
doesn't serve yet offers **Run Dry Run** in Merge Branch's place until one passes. Once the checks
are on the main branch, the project's branches land through the queue. **Change Setup** opens the
same chat later. On a project already set up, a new Setup chat does nothing until you write: it
shows the current setup, one line of landing health for the last 30 days, and choices such as
**Review How Landing Is Going**, which asks it for a landing review of what slowed branches down
and what the setup could fix.

## Turn it off

Each project's queue has an on/off switch in the head of **Settings → Merge Queue**, tagged **This
computer**: it is kept only here, never in the project's file, and it starts on. It flips at once,
with no commit, and only on your own click.

With the queue off, the project works as one with no queue: no Land, no Ready to land, no prompt to
land, and its chats merge a branch into the main branch themselves when you ask, with the usual
confirm. The settings stay, shown read-only under "The merge queue is off for this project. Its
chats merge branches into {target} themselves when you ask." The project's Merge Queue tab shows
the same line with **Turn On**, and keeps its Landed history.

Turning it off while branches are in line asks first, naming them ("2 in line, 1 checking"), then
removes them all: the running check stops and every approval ends. Nothing is deleted: branches,
commits and drafts stay, and each chat whose branch was in line is told the queue is off. Turning it
back on queues nothing again: Land returns, and you land each branch anew. The switch is refused
while a [release](/docs/releases/) is open, and a release needs the queue on.

## Dry runs

A branch that changes the project's pipeline settings (its merge checks, release checks or
playbook, deploy targets, or a service a merge check needs) gets a **dry run** of the checks it adds
or changes before it lands. Its row says so and why ("Needs a dry run: adds the merge check …").
Land runs the dry run first, then lands by itself; **Run Dry Run** and **Stop Dry Run** are on the
branch's row. A running dry run shows in **Checking now**, the past ones on the **Dry runs** tab.
When a failure holds a branch up, Land becomes **Fix**, with **Fix in New Chat** beside it.
[Dry runs](/docs/dry-runs/) has the whole story.

**Settings → Merge Queue** shows every value a project's queue uses, each tagged with where it
lives (the project's file, this computer, or Sova), and lets you change them: how it lands, the
checks, the review and its model, and the merge thread's model. A change to the project's file is
saved as one commit you confirm. [Merge queue settings](/docs/merge-queue-settings/) has the whole
tab.

While a [release](/docs/releases/) is open, the queue is frozen for it: only the release's own
commit lands, nothing is pushed, and other branches wait in line until it is published or
abandoned.
