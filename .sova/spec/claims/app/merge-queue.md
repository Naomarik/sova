# §app/merge-queue — Merge queue
> Part of the Sova design spec · [overview](../design/overview.md)

Each project the merge queue **serves** (§app.merge-queue/served: on Sova's Projects list, with its
merge setup done and its queue switched on) has one **merge queue**, owned by Sova and worked mechanically. It is the only way
a branch reaches that project's target branch (`master`; `main` where the project's definition or
repository says so). Every other repository has no queue at all: its chats merge into its main
branch plainly, with git (§chat.worktrees/tool). The one exception is the queue's own settings
commit: a save from the queue's settings (§app.merge-queue/settings-save), one commit the user
confirms. Setting the queue up, or changing its checks, goes through the project's Setup chat as a
branch the user lands (§app/project-setup). The user approves a
branch (§app.merge-queue/approve); each branch belongs to one chat, by one rule
(§app.merge-queue/owner), which hears about it. Sova then merges it onto the newest target in a merge copy of
its own, one branch at a time, and turns its spec drafts into docs there. It runs the project's
checks on that commit (§app.merge-queue/run, §app.merge-queue/checks). Then the branch lands the
way the project's **How it lands** setting says (§app.merge-queue/strategies): by default Sova
fast-forwards the target to exactly the commit it tested (§app.merge-queue/land) and pushes it
(§app.merge-queue/push); a project may instead open a pull request on GitHub or a merge request on
GitLab (§app.merge-queue/requests), or only push the branch (§app.merge-queue/publish).
Every setting the queue uses shows in Settings → Merge Queue (§app.merge-queue/settings).
What leaves the computer is scanned for private names and secrets first, as far as the project's
scan setting says: names and secrets, secrets only, or off (§app.merge-queue/scan-setting).
Each branch's row says what the branch does, in a few bullets (§app.merge-queue/branch-summary).
A branch you won't land goes, with its folder and chat and no backup, by Discard Branch… in its
Land ▾ menu, at your click alone (§app.merge-queue/discard-branch).
A failure goes to the branch's chat only once the same check passed on the target alone
(§app.merge-queue/blame).
The project's folder rules, read from the branch, add the checks its changes call for, applied by
Sova at the start of every run (§app.merge-queue/rules). Each run is planned before it starts, with a
fingerprint of its inputs (§app.merge-queue/plan), and everything that happens to an entry or the
queue is recorded, with when and why (§app.merge-queue/activity), and counted over any period
(§app.merge-queue/history-summary). One screen explains the whole
queue, its runs and its history, and the project's releases (§app.merge-queue/explainer).
A project may name the files it regenerates, so a conflict only in them settles itself
(§app.merge-queue/regenerate).

A chat working the project's merge playbook, the **merge thread** (§chat.merge-queue/thread),
helps:
- it adds a note to each landing (§app.merge-queue/note);
- it adds checks the change could break, on top of the ones the folder rules trigger
  (§app.merge-queue/picks);
- it judges conflicts (§app.merge-queue/conflicts), in a scratch copy Sova makes for it and removes
  (§app.merge-queue/resolve-copy);
- it explains failures, in the entry's note;
- it checks each fix the branch's chat makes, and may put a branch whose chat found nothing to fix
  back in line as it is (§app.merge-queue/back-in-line);
- it hands a blocking review's report on to the branch's chat, which Sova keeps whole, one record
  per review, and sends in the reviewer's own words (§app.merge-queue/review-report,
  §app.merge-queue/send-back).

It acts only through the merge verbs (§app.project-services/merge-verbs). Sova starts every run by
itself, and a missing or slow thread never delays a landing.

The queue knows nothing about any one project. It reads only the project's definition
(`.sova/project.json`) and the existing verbs, so it works the same for every project: Sova's own
repository, a site with one test command, a project that has no tests. The queue models no "live"
or "not live" state anywhere and has no Restart Server control. Restarting stays where it is
(§app.updates/restart and the operator's Apply verb), with one exception that is no queue feature:
Sova's own merge thread restarts Sova after landings that change its server code
(§chat.merge-queue/sova-restart). The queue's part is generic: it tells the thread when nothing is
left to check, and holds new starts while the thread asks it to (§app.merge-queue/empty).

Batching ("test up to N branches together") is a per-project setting fixed at 1 and not shown.
There is no trial phase. A set-up project's queue is how its branches land while it is on; its one
switch, kept on this computer, turns it off (§app.merge-queue/switch), and then its chats merge
plainly, as in any repository the queue doesn't serve.

## §app.merge-queue/served — Which projects the queue serves

One rule decides whether a repository goes through the merge queue. It is **served** when all three
hold:
- its main checkout is the folder of a project on Sova's Projects list that isn't archived; a
  repository that is only a git folder, or that carries its own `.sova/project.json`, is not
  enough;
- its merge setup is done: the `.sova/project.json` at the target's head declares checks (a
  `merge` section's checks or `"none"`, or a test command, §app.merge-queue/checks), or it is there
  but doesn't parse, which is a broken setup said as such, never bypassed (§app.merge-queue/setup);
- and its queue is switched on (§app.merge-queue/switch). Every project's queue starts on.

So a repository is in one of four cases, and the rule tells them apart: **not a registered
project** (not on the list, or archived), **registered and switched off** (whatever its setup),
**registered and on but not set up**, and **served**. Only a served one has Land, Ready to land, Landing specs, a queue card or any prompt
to land. A switched-off queue never reads as not set up: it offers no Set Up Queue or Set Up with a
Chat, its setup and dry-run verbs (`merge.setup`, `merge.try` and Stop Dry Run) are refused with
"The merge queue is off for this project: turn it on in Settings → Merge Queue first.", and its Merge Queue tab shows that
it is off, with **Turn On** (§app.merge-queue/view).

Every repository that isn't served (one of the first three cases) merges plainly, and nothing
refuses it. Its chats merge a branch into its main branch with git when
the user asks or agrees, with no prompt beyond the sandbox's usual confirm, and the user's typed
"land it" or "merge it" makes the chat merge the branch into the main branch itself, the branch's
own spec drafts set aside and made official in the same step and none of its draft folders brought
onto the main branch (§chat.worktrees/tool, §chat.worktrees/drafts-never-land). For it Sova makes no queue record, go-ahead,
queue card, merge thread, merge copy or `[merge-queue]` message, offers no Land, and reads no
Ready to land or Landing specs (§chat.worktrees/ready-to-land). A registered project's branches
still get their summary bullets and their facts line, whether its queue is on, off or never set up
(§app.merge-queue/branch-summary); a repository that isn't a registered project gets neither.

**One answer, read at the moment of a merge.** Sova's server works the rule out and keeps the
answer in `<state root>/merge-served.json`: each served repository's main checkout and its target.
It writes the file at every start, before it takes any typed go-ahead, and again whenever the
answer changes (a project added to the list, removed or archived, a setup saved, a target whose
definition changed, a queue switched off or on): a switched-off project's repository leaves the
file at once, so the next merge in it is a plain one. A chat reads it afresh at each merge or "land it", never once at its start,
so a project listed or set up while the chat is open takes effect at its next merge. Every chat Sova
starts is told its server's state root. A chat Sova doesn't run treats every repository as not served. A
chat Sova runs with no state root reads as served, and one that finds the file missing or
damaged treats the repository as served, so a served project never merges around its queue. When
the server can't read its Projects list, it serves nothing until it can.

**Every way in asks the same rule.** Land, a typed go-ahead the queue picks up
(§chat.worktrees/landing-answers), the merge verbs from a chat, the Overseer or the assistant
(§app.project-services/merge-verbs), the queue's view, the merge thread's wake and readiness's
messages each ask it first. A request for a repository that isn't served is answered with one
sentence, "not a project the merge queue serves: merge it into main from the chat" (a merge
verb's error `unsupported`), and leaves no record behind: asking never creates a queue for it.

**Leftover records.** A queue record on disk for a repository that isn't served (one made before
this rule, a project since removed from the list, or one whose queue is switched off) is never
loaded at start-up: Sova neither runs it nor feeds it go-aheads, and leaves the file as it is. A
queue switched off while Sova runs is unloaded the same way (§app.merge-queue/switch).

## §app.merge-queue/switch — Turning a project's merge queue off and on

Each registered project's merge queue has one switch, **Merge queue** on or off, kept on this computer
beside the queue's other settings kept here (never in `.sova/project.json`), so flipping it makes no
commit, changes nothing in the repository and applies at once. Every project's queue starts on. The
switch is in the head of Settings → Merge Queue for that project, tagged **This computer**
(§app.merge-queue/settings), and a switched-off project's Merge Queue tab has **Turn On**
(§app.merge-queue/view). Like Pause, it passes only on the user's own click in Sova's page
(§app.access/your-click): a chat, a script, a card's command, an Overseer or the merge thread is
refused with where to click ("A chat can't turn the merge queue on or off: turn it yourself in
Settings → Merge Queue."; the Overseer's: "Only you turn a project's merge queue on or off: the
Overseer can't."), and nothing changes. It is a catalogue command, `project.merge-queue.switch.set`
("Turn Merge Queue On or Off", §app/commands), over `POST /api/merge-queue/projects/<project>/switch`.
Turning it on deletes what it kept, so an absent record reads on.

**Turning it off.** With nothing in line it flips at once. With branches in line (waiting, checking,
with their chat, or waiting for the user's decision), it asks first, "Turn off the merge queue?", counting them (from the queue's records when it isn't
loaded) and naming each, and those with a request open on the host ("{branch}'s request stays open
on the host."; "a's and b's requests stay open on the host."; "a's, b's, and c's requests stay open
on the host."): "2 in line, 1 checking.
Turning it off stops the check running now and takes them out of line. Their branches, commits and
spec drafts stay, and turning it back on doesn't put them back in line." ("…takes them out of line."
with none checking; "it" for one branch), with **Cancel**, which takes focus (Escape too), and **Turn
Off Queue**. A chat or script calling the route gets the server's own words instead: "2 in line, 1
checking: turning the merge queue off removes them from the queue and stops the check that runs;
their branches, commits and drafts stay. Confirm it (confirm: true)." Only once confirmed it:
- stops the running check, resetting the merge copy and leaving the target where it was, and stops
  a running dry run; a dry run still waiting for the merge copy never starts, and its chat hears "The
  dry run of {branch} at {sha} that waited for the merge copy won't start: the user switched the merge
  queue off. Nothing ran and nothing failed.";
- ends every approval, as Remove from Queue does (§app.merge-queue/after-approval), with the reason
  "merge queue switched off" and the activity line "Removed from the queue at {sha}: the merge queue
  was switched off.": its chat's card gets a final Removed revision, requests not yet delivered to a
  chat are dropped, and nothing is deleted (branches, folders, commits, drafts and run logs all stay);
- keeps the queue's Landed history;
- tells each chat whose branch was in line, as a hidden line at its next turn that starts no turn:
  "The user switched this project's merge queue off, so {branch} left its line at {sha}; nothing of
  the branch was deleted. Branches here no longer land through the queue." (with a request open on
  the host, after "deleted.": "Its request stays open on the host ({url}); nothing there was
  closed.");
- leaves every request already open on the host (§app.merge-queue/requests) open and untouched;
- and unloads the queue: no run starts, and no merge thread wake or typed go-ahead reaches it, while
  it is off.

A flip says what it did: "Turned the merge queue on.", "Turned the merge queue off." or "Turned the
merge queue off and took {n} branches out of line." A refusal shows under the switch in the
server's words.

The switch is refused, nothing changed, while a release of the project is open (§app.release/checks):
"A release is open for this project: finish or cancel it before turning the merge queue off.", and
while a settings save waits (§app.merge-queue/settings-save): "A settings save is waiting to land:
wait for it, or cancel it, before turning the merge queue off." If the turn-off itself fails, the
queue stays on: "The merge queue couldn't be turned off ({why}); it is still on."

**While it is off** the project isn't served (§app.merge-queue/served): its chats merge branches
into its target themselves when the user asks, no screen offers Land or reads Ready to land (a
branch its chat marked done reads Done instead, §chat.worktrees/ready-to-land), and its
settings show read only (§app.merge-queue/settings). It never reads as not set up: nothing offers to
set it up, and its branches keep their summaries and facts (§app.merge-queue/branch-summary).

**Turning it on** brings Land and the queue's notes back; it never queues anything again (an entry
a crash left in line is removed the same way first): a branch
the switch took out lands only by a new Land or a newly typed "land it". Each chat hears its
repository's landing note at its next turn (§chat.worktrees/landing-note).

**Everywhere at once.** A flip reaches every screen with no reload: the session list, the session
pane, the Worktrees window and its composer control, the project page and the landing bar follow it
on the click, and no kept reading (of the setup, the queue's view or the served answer) stands in
its way. The next merge or "land it" in any chat reads the new answer (§app.merge-queue/served).

## §app.merge-queue/approve — Approving a branch

**Approval isn't proof.** Under Spec, every route to approval checks the exact candidate before
setting drafts aside (§app.spec-signoff/delivery). A missing check can start review and leave
approval waiting, not authorize execution. Keep the approved commit and draft pins. Recheck before
repinning an authorized fix and before scheduling, also for existing approvals and retries. Checks
never widen the approval or split a set.

**Two ways to approve.** A branch enters the queue only on the user's approval:
- **Land**, in the composer's worktrees control (§chat.composer/worktrees-control), on the session
  pane's Worktrees rows (§chat.worktrees/pane) or on the Merge Queue view (§app.merge-queue/view);
- or the user typing "land it" (or "merge it") in the branch's own chat, which that chat records
  with `worktree land` (§chat.worktrees/tool). That action refuses any message the user didn't type
  themselves (§chat.worktrees/land-own-word), and the queue counts its record only once the chat's
  own conversation shows it (§app.merge-queue/typed-check). One typed go-ahead may cover several of
  the chat's branches, queued together as a set, whole or not at all (§app.merge-queue/land-set).

Both approve the same thing. The Land button asks once, on the row itself, before it approves
(§chat.composer/land-confirm); a typed "land it" asks nothing more. Nothing else approves: not the
merge thread, not the branch's chat, not an Overseer card, not another chat. Land counts only as the
user's own click in Sova's page (§app.access/your-click): the same request from a chat's script, a
tool, a token script or another session is refused with where to click, and nothing is queued. The
merge thread and the branch's chat can never start a landing; they only fix what the user's Land
already covers (§app.merge-queue/standing-approval). The one entry no person approves is a release's
own (its release commit, or the revert of an abandoned one): Sova adds it itself, approved `by:
release`, without review (§app.release/checks).

**What an approval pins.**
- The commit the screen showed: the row's head on the project page, in the composer's modal and in
  the pane, or a proposed run's reviewed tip; for a typed "land it", the head at that moment. A
  commit that isn't on the branch is refused ("{sha} isn't on {branch}"); a branch that has moved
  past it lands the shown commit, with "{n} newer commits not included" when those commits hold real
  work (§app.merge-queue/after-approval). When that commit is the branch's tip in its own folder,
  Sova first sets the branch's own committed spec drafts aside on it, in one guarded commit, and pins
  that commit instead, whatever the way of landing and without its specs too
  (§chat.worktrees/drafts-never-land).
- How it lands, as it is in effect at that moment (§app.merge-queue/strategies), so a settings
  change made after the approval never redirects it.
- A hash of the branch's own spec drafts (the files under each draft's `spec/`, as
  §chat.worktrees/ready-to-land reads them), with those drafts copied aside so the run uses exactly
  them. A draft the target already tracks is never the branch's own, even one the branch edits; of
  the others, a branch's own drafts are the ones Git doesn't track, plus any tracked draft the
  branch adds or changes since its merge base with the target, the one rule the chat's own merge
  uses too (§chat.worktrees/drafts-never-land). A draft already on the target is never hashed,
  named, landed or deleted.

The entry joins the end of the line, which runs in the order approvals came, and shows its place
("Queued · 2nd"). Approving a commit that is already queued changes nothing.

**Every approval has an order** (§app.merge-queue/strict-order): **let others pass**, what Land and a
plain "land it" give, or **strict**, from **Land in Strict Order** on the Land menu or "land it in
strict order" typed in its chat. The project has no setting for it: each approval says its own. A
new approval of a branch whose entry still stands (a decision's Land, Out of tries' Land, a typed
"land it" while it is with its chat) keeps the place and the order the branch already had, and
words or a menu item asking for strict order make it strict.

**Marked but blocked.** Land is also taken on a branch whose chat marked it done but that isn't
Ready to land only for something its chat can fix (§chat.worktrees/ready-to-land). A
branch that only conflicts with the target is Ready to land (§chat.worktrees/ready-to-land) and
joins the line as usual, and its run's conflict path takes over (§app.merge-queue/conflicts), using
no try. Where the project's merge checks include a test check (§app.merge-queue/broken-check), what
Sova reads from the chat's own check runs never holds an approved branch either: it joins the line
and the queue's own checks judge it. For spec drafts that don't fit, or the chat's own failing check
run where the project's merge checks include no test check, the entry reads
**Approved · waiting for a fix** and doesn't join the line yet; the chat is told, as a merge queue
request (§chat.merge-queue/requests), what still blocks it. Sova looks again every minute: once
nothing blocks the approved commit and its drafts, Sova puts it in line by itself, at that same
commit, with no new Land. A new commit becomes the one that goes in line only as a fix the chat
answered with, under the fix rules of §app.merge-queue/standing-approval.

**A setup branch's dry run comes first.** Land on a setup branch whose head has no passing dry run
is taken as **Approved · dry run first**: it joins the line, its dry run runs at its turn, and on a
pass its landing run follows at once, with no new Land (§app.project-setup/land-gate). A dry run that
fails on the branch's change sends it back to its chat with the Land standing
(§app.merge-queue/send-back).

**Real work keeps Land, whatever it reads.** Land is taken on a branch with something left
(§chat.worktrees/nothing-left) whatever its row says: a conflict, a chat still working, questions still
open. The row says that true state beside Land (§chat.composer/worktrees-control), and the approval goes
on as any other does.

**What it refuses**, with the reason and nothing queued:
- a branch with nothing left and no draft to land (§chat.worktrees/nothing-left), by Land, typed words
  or `merge.add`: "Nothing to land: everything on this branch is already on {target}." ({target} is the project's: "… already on master." where it lands on
  master.) No check runs, nothing reaches the target and no entry or other record is made. It comes
  first: only what is about the project and not the branch comes before it (the target branch itself,
  a repository the queue doesn't serve, an invalid or unset definition), so such a branch is never offered
  a dry run, or told that it is a scratch copy or has uncommitted files or a temporary commit. A branch
  whose only leftovers are spec drafts is not refused: its approval lands just the drafts
  (§app.merge-queue/run), and an approval of it without its specs is refused with the same sentence. Such
  an approval keeps the temporary-commit refusal below. An answer of unknown is not nothing, and isn't refused here;
- a branch with uncommitted files, a spec draft never committed included: the chat commits its
  drafts on its branch first, and Land then sets them aside. Drafts an earlier Land set aside are out
  of Git and never count (§chat.worktrees/drafts-never-land);
- a branch whose folder is busy as its drafts are set aside (a commit arrived in that instant, or git
  is at work there), with nothing changed: "… is busy (git is at work there): its spec drafts
  couldn't be set aside, try again";
- a branch with a temporary commit subject;
- the queue's own scratch copy (§app.merge-queue/resolve-copy);
- the target branch itself;
- a repository the queue doesn't serve (not on the Projects list, or its merge setup not done), with
  "not a project the merge queue serves: merge it into main from the chat", making no queue record
  (§app.merge-queue/served);
- while the target's `.sova/project.json` doesn't parse, any branch but one whose own commit carries
  a valid definition declaring checks: "The project's .sova/project.json is invalid: {path}:
  {message}. Fix it on the target, or land a branch that fixes it; nothing else lands until it
  parses" (§app.merge-queue/setup);
- an approval that lands as a request (§app.merge-queue/strategies) where none can open, whether by
  Land, typed words or Land Again: "This project has no remote named origin, so Sova can't open a
  pull or merge request here"; "origin isn't on GitHub or GitLab, so Sova can't open a pull or merge
  request here"; a How it lands that names the other host than `origin`'s, "origin is on GitLab, not
  GitHub: change How it lands" (or the reverse); or this computer not signed in to that host
  (§app.merge-queue/hosts). Push branch only isn't checked here.

An approval is still taken while the queue is paused; a pause stops runs, not approvals.

**A change to automatic cleanup is approved like any other.** A branch of Sova's own repository whose
commits change a file the `retire-lab` test group is triggered by (the list in `shared/retire-lab.json`:
the code that retires and removes worktrees) needs no rehearsal on a copy of the user's real state:
Land, its every option, a typed "land it" and every other way in take it as they take any branch, and
a fix commit under a standing Land (§app.merge-queue/standing-approval) that changes those files goes
in line as any fix does. A queue check never reads the user's real state; the queue's own checks run
`retire-lab`, the same scenarios built on made-up state, whenever those files change
(§app.merge-queue/checks).

**Its options.** Each is set once per approval, on the Land control's menu or in the typed words:
- **Land without review** ("land it, skip review") skips only the optional queue review
  (§app.merge-queue/review) for this approval, not independent Spec review.
- **Land without its specs…** ("land it without its specs") leaves the branch's drafts behind, set
  aside in its folder: none of them reaches the target, and the branch still has them to land later
  (§chat.worktrees/drafts-never-land). Its docs step then turns nothing into docs. With Spec work
  due, check what is actually included without credit for those drafts. Code alone doesn't add
  unchanged official promises to required review. Skipping ordinary review never waives sign-off
  for included promise changes.
- **Land in Strict Order** ("land it in strict order") makes the approval strict: nothing approved
  after it starts until it lands or is removed (§app.merge-queue/strict-order). It asks the same
  confirmation as Land (§chat.composer/land-confirm).

The Land menu has no choice of how it lands: the project's setting decides. But words typed in the
branch's chat that ask for a pull request or a merge request ("open a PR", "open an MR") are never
blocked: on a project the queue serves they record a go-ahead that lands as a request on `origin`'s
host whatever the project's setting, through the same checks (§app.merge-queue/strategies).

**After approval** (§app.merge-queue/after-approval): the user's one Land stands until the branch
lands, the user removes it, or it waits for the user's decision; Remove from Queue takes it back.

## §app.merge-queue/typed-check — A typed "land it" is checked against its chat

The go-ahead record `worktree land` writes (§chat.worktrees/landing-answers) names a chat, a branch
and a commit; the queue doesn't take its word for it. It counts only when all of these hold:
- the named chat works on that branch: its folder is the worktree the branch is checked out in, or
  inside it, or its worktrees list holds that worktree (created or attached). Any such chat counts.
  A worker chat, a merge queue chat, a record naming no chat and a chat whose saved conversation
  can't be found or read are refused;
- that chat's saved conversation shows, on its active branch (never a branch the user rewound away
  from), `worktree land`'s answer, not an error, recording that branch at that commit (for a set,
  every branch of it, each at its commit and position, §app.merge-queue/land-set);
- the user's newest message before that answer passes the same typed-word rule the action uses,
  read the same way (§chat.worktrees/land-own-word): not sent by the Overseer, a baton, another
  session or a chat queue, a marker saying so counting even when saved after the answer, and asking
  to land it. A later message from the user changes nothing.

A go-ahead for a repository the queue doesn't serve, or for a commit no longer its branch's head,
gets its own refusal first (§chat.worktrees/landing-answers), and only one that passes this check
meets the approval's own refusals (§app.merge-queue/approve).

Without its specs, skip review and a pull or merge request come from that message's words, never
from the record's own fields. The order (strict or let others pass) and, for a set, each branch's
position come from that one `worktree land` action, as its answer in the saved conversation shows
them, never from the record alone. Old chats' single-branch answers still read, as let others pass. Each recorded answer approves once, and Sova remembers it for good:
the steps taken (their branch, commit and the user's message) are kept in their own list, with no
limit, beside the queue's other records; a step is taken as it passes, whatever the queue then
answers. A new record naming a step already taken is refused, so a go-ahead taken back with Remove
from Queue can't come back by itself; the user types it again or presses Land. While that list
can't be read, every typed go-ahead is refused. The answer can reach the saved conversation a
moment after the record: the queue waits up to 30 seconds from the record's time for it (a check
that fails waits the same way), carrying on across a restart, and then refuses once.

A refused record queues nothing, shows no card and sends no notification: only the chat's model is
told, as a hidden line at its next turn (§chat.merge-queue/chat-turns): "{branch} at {sha} couldn't
be queued to land: Sova found no "land it" typed by the user in this chat for that commit. They can
type it here again, or press Land." Sova's log names the chat and the reason (no session, worker,
queue chat, not this branch's chat, sent by whom, not typed, used already, timed out, or the list of
steps taken unreadable). With a chat's sandbox
off, a program can still pose as the user's message or rewrite the saved conversation
(§app.access/click-limits).

## §app.merge-queue/after-approval — After approval: one Land stands, and taking it back

**After approval: one Land stands.** The user's one Land stands until the branch lands, the user
removes it, the user switches the project's queue off (which ends every approval, deleting nothing,
§app.merge-queue/switch), or it waits for the user's decision (§app.merge-queue/standing-approval). It covers the
fix commits and draft fixes the branch's chat makes while working the queue's requests, once the
merge thread confirms each changes only what was asked; nothing else.
- **A new commit that isn't a checked fix** (work the user asked for meanwhile, or anything the
  merge thread doesn't confirm) doesn't change the entry. The approved commit, with any checked
  fixes, lands, and the row says "1 newer commit not included" (or "{n} newer commits") only for real
  work: it counts the branch's own first-parent commits past it that aren't merges, none the target
  already has, so a catch-up merge counts for nothing and adds no line. After the landing, **Land
  Again** on the Landed card and rows lands that later work, and shows only when there is some. The
  chat is told at approval to leave the branch alone until it lands: real new commits stay allowed and
  read as new work (§chat.merge-queue/chat-turns).
- **Drafts edited after approval** (the branch's own drafts no longer match the pinned hash; an edit
  to any other draft in its worktree doesn't count): when the chat only made them fit, answering
  Fixed to the queue's request, and the merge thread confirms it, Sova re-pins the approval's drafts
  as they are now and the entry goes on, with no new Land. Drafts that changed together with a fix,
  between the request and the chat's Fixed answer, go to the merge thread with that fix and are
  judged as only made fit, whether or not the answer named them (§app.merge-queue/standing-approval).
  Only drafts changed after that answer, a new or changed promise, an edit the
  user made, or any drafts change not answered Fixed to a request of the queue's, stops the entry
  before its run starts, or voids a run already started, and waits for the user's decision as
  "Drafts changed since you approved" (§chat.merge-queue/decision), with Land (the drafts as they
  are now) and Remove from Queue; the chat's model reads it as a hidden line at its next turn, with
  no turn started (§chat.merge-queue/chat-turns).

**Back with its chat.** An entry the queue sends back (§app.merge-queue/send-back) is not final:
while the user's Land stands, Sova puts it back in line by itself once its chat's checked fix
arrives, up to its tries (§app.merge-queue/tries). There is no button to send anything back, and no
button to land the sent-back commit again or the branch's newest commit: Send Back, Send Back to
Chat, Land This Commit Again and Land Newest Commit exist nowhere. While it is with its chat:
- **"land it" typed in its chat** is the user's approval of the head at that moment, as always; it
  replaces the standing entry with a new one at that head (§chat.worktrees/land-own-word).
- **Remove from Queue**, at every stage (approved and waiting for a fix, in line, checking, back
  with its chat, paused, waiting for the user's decision, out of tries), takes the entry off the
  queue with no confirm and deletes nothing (branch, folder, commits, drafts and run logs stay): it
  ends cancelled, "removed by you", its card gets a final Removed revision, requests not yet
  delivered to its chat are dropped, and the branch reads as itself again. A release's own entry
  (§app.release/checks) ends plainly cancelled instead.

**Taking it back.** In the line, **Remove from Queue** takes a queued entry out of the line; nothing
lands, and the branch is Ready again. On a checking entry it stops the run, resets the merge copy
and leaves the target where it was. No screen has a separate Cancel button: Remove from Queue is
`merge.cancel` at every stage. Like Land, Remove from Queue counts only as the user's own click in
Sova's page (§app.access/your-click).

## §app.merge-queue/standing-approval — One Land covers the checked fixes

The user's Land (or typed "land it") is a **standing approval**: it stands until the branch lands,
the user removes it (Remove from Queue, or switching the project's queue off,
§app.merge-queue/switch), or it waits for the user's decision (§chat.merge-queue/decision), and while it stands the user never presses Land again for it.

**What it covers: checked fixes only.** A **fix** is what the branch's chat changes while working a
request the queue sent it (§chat.merge-queue/requests): commits it makes for that request, spec
drafts it only makes fit, or both. A reviewer's own fix, where the project lets the reviewer fix
(§app.merge-queue/review-kit), is a fix too, answered Fixed by the reviewer and checked the same way. A fix is **checked** once the merge thread confirms it changes
only what was asked and decides nothing that is the user's (§chat.merge-queue/thread), comparing the
branch as approved with the branch now, each against the target from its merge base, never a plain
diff from the approved commit; one that does decide something of theirs waits for them
(§app.merge-queue/needs-user). The standing approval covers checked fixes and nothing else:
- work the user asks the chat for meanwhile isn't covered, and isn't landed by it;
- when a fix sits on top of such work (commits of the branch's own, not on the target, authored
  before the request, by author date so a rebase keeps them, counted from the newest commit the Land
  already covers: the approved commit or an earlier fix the thread checked; merging the target in
  isn't such work, and neither is a commit the queue itself asked for: a request that follows up an
  earlier one of the same Land (a blocked return, a decision's held note, the thread's other
  approach after a Can't) counts from the request that started that work, back to the first one
  whose fix hasn't already gone back in line, never from before the newest covered fix was checked;
  a checked fix offered again for a follow-up covers its own commit. So a commit made for that work
  and answered again for its follow-up never reads as "a commit the merge queue didn't ask for";
  work the user asked for before it still does), the card asks the user once (§chat.merge-queue/decision): **Land** takes the
  branch at the fix's commit, that work included; **Remove from Queue** ends it;
- a fix that rewrote the branch's history (a rebase or an amend, so the approved commit isn't under
  it) is never carried, with or without other work on it: the card asks the user once, "The fix
  rewrote {branch}'s history (a rebase or an amend), so Sova can't tell the fix from other work on
  it: Land takes {branch} at {sha} as it is now", with **Land** and **Remove from Queue**. That Land
  is the user's own approval of the branch as it is, so its Landed card lists no rewritten commit as
  a fix. Sova doesn't match rewritten commits to the ones they replace (by patch id);
- a fix the merge thread finds changes more than was asked (which also catches work the user asked
  for after the request) is not covered: it waits for the user the same way, with what it changes
  beyond the request;
- a fix the merge thread can't check yet, because it isn't running (its provider down, crashed or
  stopped) or hasn't ruled on it, **waits for the merge thread**: the card reads "Waiting for the
  merge thread" (§chat.merge-queue/chat-card), and Sova hands the fix to the thread again whenever
  the thread next acts on the queue, every minute, and once more when a fix it was given has no
  ruling after 15 minutes. It lands only once the thread is back and has checked it: never
  unchecked, and it never asks the user or sends a notification for this. Remove from Queue still
  ends it.

**Drafts-only fixes make no commit.** When the chat only changes spec drafts to make them fit, its
answer says so (§chat.merge-queue/answers), and once the merge thread confirms them, Sova re-pins
the approval's drafts to exactly the drafts the thread checked. **Drafts that change with a fix go
with it.** Drafts the chat changed between the request and its Fixed answer belong to that fix, also
when the answer names only a commit: Sova records the fix as a commit and drafts, with the drafts'
hash at the answer, and the merge thread judges them with the commit as only made fit; once it
confirms them they are re-pinned the same way, and never read as "Spec drafts changed after its
chat answered Fixed". Only drafts edited after the answer wait
for the user as Drafts changed (Land takes them as they are now, or Remove from Queue). A new or
changed promise, or an edit the user made, is never a fix: it waits for the user
(§app.merge-queue/after-approval, "Drafts edited after approval").

**Back in line by itself.** A checked fix goes back in line by itself, at the newest commit the
Land covers, and a chat that finds nothing to fix can have the branch checked again as it is
(§app.merge-queue/back-in-line).

**The Landed card says what it took.** When a branch lands, its Landed card and row list the checked
fix commits that landed after the user's Land (never a rewritten one) (§chat.merge-queue/chat-card),
so the user sees everything that went in on their one Land.

**Never started by a chat.** The merge thread and the branch's chat can fix, answer and raise
questions; neither can approve, re-approve, start or move on a landing the user didn't approve. A
standing approval the user ended is never revived by a fix.

## §app.merge-queue/back-in-line — Back in line at the newest checked commit, and nothing to fix

**Back in line by itself.** Once a checked fix arrives, Sova re-reads the branch before it puts the
entry back: its newest commit must be free of the things Land refuses (uncommitted files, a
temporary commit subject, nothing to land) and of what Ready to land checks itself that the queue
can't settle (drafts that don't fit, and the chat's own failing check run only where the project's
merge checks include no test check; §chat.worktrees/ready-to-land). Where they include one, the
queue never waits on what Sova reads from the chat's own check runs: its own checks judge the fix in
its run. A conflict with the target never holds a fix out of line: its run's
conflict path takes it (§app.merge-queue/conflicts). When it is, the entry goes back in line at the
**newest commit its Land covers**: the newest fix commit the thread checked, else the approved
commit; a drafts-only fix keeps the newest checked commit, never the commit of the first Land. Sova
works that commit out once, from the entry's checked fixes, and the same commit serves every place
that records a fix, puts the entry back in line or waits for a fix. When a checked fix was held out
of line (an uncommitted file, drafts that don't fit) and what held it later clears by itself, with
no new answer, Sova puts the entry back in line by itself at that checked fix, never leaving it
"waiting for a fix"; a chat that answers Fixed with nothing new over it is taken, never told
"nothing changed", and puts it back at once. The drafts that go back in line with it are those of
the newest checked fix that changed them since the approval's drafts were last re-pinned. Back in line, it keeps its options (without review, without its specs), its order and its tries
(§app.merge-queue/tries), and runs every check from the start. Where it goes back follows its
order (§app.merge-queue/strict-order): an entry that lets others pass joins the end of the line, as
a new approval would; a strict one goes to the front and runs next. When it isn't, it stays with the chat
and the chat is told what still blocks it. A fix that arrives while the entry's run is checking
waits until that run ends: the run is never voided for it, and if the run lands, the fix is later
work, landed only by Land Again; if the run ends any other way, the merge thread checks the fix
next. A fix that arrives while the entry waits in line takes it out of the line until the fix is
checked.

**Nothing to fix.** When the branch's chat answers a request that nothing on the branch needs
fixing (a flaky test, a failure the target has too), it answers Can't with why
(§chat.merge-queue/answers), and the merge thread judges it. When the thread agrees, it puts the
entry back in line as it is, at the newest commit its Land covers, to run every check from the
start; the user's **Check Again** does the same (§app.merge-queue/needs-user). Either puts it at the
front of the line, as Try Again does, whatever its order; its run counts as one of the entry's tries if it fails, and
the same failure twice still stops it (§app.merge-queue/tries), so a
wrong call costs at most one more run. When that commit is a checked fix that was held out of line,
it goes back only once nothing holds it (the same holds as above: a temporary commit subject, drafts
that don't fit, a failed dry run, nothing to land, uncommitted files), and is then listed with the
Land's fixes; still held, it waits as "Approved · waiting for a fix" with that reason, its chat is
told what holds it, and Check Again is no longer offered.

## §app.merge-queue/send-back — The queue sends a branch back by itself

Every problem that is the branch's goes back to the branch's chat **by itself**, with no button and
no wait for the user, unless it needs the user (§app.merge-queue/needs-user). The user's Land stands
meanwhile (§app.merge-queue/standing-approval).

**What goes back.** A failure proven the branch's (§app.merge-queue/blame), a landing's or, under the
user's Land, a dry run's (§app.project-setup/trial); a conflict the merge
thread rules the chat should fix (§app.merge-queue/conflicts); a blocking review's whole report
(§app.merge-queue/review); spec drafts that don't fit at landing (§app.merge-queue/run); a setup or
install failure that is the branch's; on a project that lands on its host, host checks failing,
changes requested and conflicts on the host (§app.merge-queue/requests); and, before a
marked-but-blocked branch joins the line, what still blocks it (§app.merge-queue/approve).

**With a diagnosis.** The branch's queue card reads **Back with the chat** in place, with the try
count and what failed (§chat.merge-queue/chat-card). Each send-back reaches the chat as a request on
its merge queue chat queue (§chat.merge-queue/requests): what failed, where its log is, and the
merge thread's diagnosis when it has one (what it thinks went wrong and what to change), never more
than was asked. A failure's request waits for that diagnosis at most 5 minutes, then goes without
it; with no merge thread to call in, it goes at once. A diagnosis that comes after the request went
is sent as a request of its own and counts no try. The thread's note on the landing alone never
reaches the chat.

**A blocking review goes through the merge thread.** Its whole report goes to the merge thread first
(§chat.merge-queue/thread), and the request waits for the thread to hand it on, the same at most 5
minutes as a diagnosis, then goes by itself without a note; with no merge thread to call in, it goes
at once. Sova writes the request from the saved record of that review, never from the thread's
words: the reviewer's summary and every finding exactly as written, then the thread's note when it
gives one ("Merge thread: …"), so the thread spends nothing repeating the findings and can't drop or
soften one. A later note is a further `merge.rule` chat-fixes with its text while the entry is back
with the chat: it is kept on that review's record, shows on its card, and reaches the chat as a
short request of its own ("The merge thread adds a note on the review of {branch} at {sha}: …"),
counting no try. `merge.note` stays the landing note and never reaches the chat; a review that
waited out its 5 minutes goes without one. When the merge thread asks the user before handing the
report on, nothing goes to the chat until the user answers; their answer then goes to the chat with
the report Sova writes from the same record ("The review's findings, as the reviewer wrote them:",
then the report and the thread's note), and the review's card is Fixing again. A review whose try
would run out (the last try, or the same findings twice) waits for the user at once, with nothing
handed on. The chat shows the review's own card (§chat.merge-queue/review-card), and the queue card
reads "Back with the chat · try {n} of 3 · Review found {k} issues".

A conflict's request names the conflict as it is on the newest target at that
moment, never a conflict text from an earlier run or an older target.

**Never what isn't the branch's.** A flaky test, a failure the target shares, a test check broken on
the target, a machine or setup failure, a reviewer that fails, a run voided, and a merge thread
resolution that fails a check are never sent to the chat as the branch's: they stay with the queue
and the merge thread, or wait for the user (§app.merge-queue/blame).

## §app.merge-queue/tries — Three tries, then the user

Each standing approval has **3 tries**: each run of the entry whose failure is the branch's counts
one, when it fails, also when the merge thread then rules that it needs the user. A run voided, a
machine failure and a run whose failure wasn't the branch's count none, and neither does a conflict
that was already there when the user pressed Land (once).
- **The same failure twice** stops early: when a run fails the same way as the run before it (the
  same check and the same failing tests or files, or the same conflicting files, or the same review
  findings), the queue stops at that run, whatever tries are left. The merge thread's try-again or
  retry over a failure already counted uses no second try. A run the merge thread or the user's Check
  Again started after a chat answered that nothing needs fixing (§app.merge-queue/standing-approval)
  counts one try when it fails, and failing the same way again stops it here. Known limit: when the first run after the
  Land is voided, a conflict that was already there at the Land uses a try on the rerun.
- **Out of tries**, the entry waits for the user: its card moves down as **Out of tries** with the
  reason ("Tried 3 times: Unit tests failed each time", "Failed the same way twice: …"), **Land**
  (try again: a new entry and standing approval at the branch's newest commit with 3 new tries, the
  old entry ending "landed again by you", the new one keeping its place and order,
  §app.merge-queue/strict-order) and **Remove from Queue**; on the branch's rows Land gives its
  place to **Fix**, with Fix in New Chat and Land in its menu (§app.merge-queue/fix). Nothing more goes to the chat
  for it. Exactly one notification is sent (§app.notifications/delivery), and it shows in the Merge
  Queue tab's Needs you and the landing bar.
- The card shows the count while the entry is with its chat: "Back with the chat · try 2 of 3 · Unit
  tests failed" (§chat.merge-queue/chat-card).

## §app.merge-queue/needs-user — What waits for the user

Only a decision that is the user's waits for the user; everything else is settled by the merge
thread and the branch's chat by themselves.

**The user's.** Anything a person sees or does differently: wording (the words a person sees in the
product), layout, controls, defaults, notifications, noticeable timing, data kept or deleted,
permissions and safety; a change of meaning to a promise the user agreed; and anything the branch's
task never decided. A behaviour conflict includes UX and UI changes: anything that can't be resolved
without the user's input.

**Not the user's.** Regenerated files, recorded test outputs, lockfiles, list order with no visible
effect, compile fixes, internal logs, and code comments, identifiers and test names.

**Who raises it.** The merge thread rules first: it judges each conflict, failure, review finding
and fix, and may rule that it needs the user (§chat.merge-queue/thread). The branch's chat may also
raise it, by answering a request "Needs you" (§chat.merge-queue/answers). Neither can overrule the
other's raise: once either raises it, it waits for the user.

**"Can't".** A chat that answers "Can't: <why>" goes to the merge thread first, which may try one
other approach (a request to the chat with a different way, or a resolution of its own), or, when
the chat says nothing on the branch needs fixing (a flaky test, a failure the target has too) and
the thread agrees, put the entry back in line as it is, at the newest commit its Land covers
(§app.merge-queue/standing-approval, "Nothing to fix"). When that
too comes back "Can't", or the thread has no other approach, or it hasn't ruled within 5 minutes (a
wait a restart doesn't cut short), it is raised to the user as "can't be settled without you". A
second "Can't" after the other approach goes straight to the user.

**Check Again.** On an entry whose Land stands while its chat's Can't waits for the merge thread,
or that waits for the user as "can't be settled without you", the user has **Check Again**: it
puts the entry back in line as it is, at the front, at the newest commit its Land covers (a checked
fix there is listed with the Land's fixes), to run every check from the start, the run counting one
try if it fails (over a checked fix that was held, only once nothing holds it,
§app.merge-queue/back-in-line); the same failure twice still stops it (§app.merge-queue/tries). It
shows on the branch's queue card (§chat.merge-queue/card-states), on its row in the Merge Queue
tab (§app.merge-queue/view), and, for the decision, on the run page and in the landing bar with its
one confirm, "Check {branch} again at {sha}?" (§app.merge-queue/landing-bar-detail); nothing new
goes to the chat, and the queue records who checked it again and why (§app.merge-queue/activity), is a catalogue command over the merge verbs
(§app.project-services/merge-verbs), and counts only as the user's own click in Sova's page
(§app.access/your-click): never a chat's, the merge thread's or a script's.

**A check that also fails on the target.** When whose failure it is can't be told because the check
also fails on the target alone (§app.merge-queue/blame), the merge thread rules first, within the
same 5 minutes a diagnosis waits (§app.merge-queue/send-back): from the logs it may find it the
branch's (the chat fixes it) or try again, which counts no try. Only when it doesn't settle it does
the entry wait for the user as **Can't tell whose failure · waiting for you**, with the check and
its log, and exactly one notification is sent. While the thread rules, before any question
reaches the user, the entry shows under Needs you as **Waiting for the merge thread** (info), "Can't
tell whose failure: the merge thread is judging it; it asks you if it can't tell.", with See Why,
Review Changes and **Remove from Queue** only: never Ready with Land, and no Land, Land Anyway, Try
Again, Fix or failure line until it is raised. It counts in neither the Needs you tab's count nor its
warn colour, never takes the landing bar, and sends no notification; its branch's rows, the chat's
queue card and the composer's worktrees control read the same ("1 waiting for the merge thread",
§chat.composer/worktrees-control). Once raised, only the user settles it:
- **Land Anyway** lands the tested commit, noted "Landed anyway: {why}". When the target has moved
  since the run, it is rerun first, and a rerun that still can't tell lands too.
- **Try Again** puts the entry back in line at the same commit, to run every check afresh; it counts
  no try (§app.merge-queue/tries).
- **Remove from Queue** ends it (§app.merge-queue/after-approval).

Nothing goes to the branch's chat for it. The queue doesn't pause, and the branches after it go on,
but for a strict entry's, which wait for it (§app.merge-queue/strict-order).

**Also the user's**: a fix on top of work the user asked for, a fix the thread finds too wide
(§app.merge-queue/standing-approval; a fix the thread can't check yet waits for the thread, not the
user), drafts changed beyond fitting (§app.merge-queue/after-approval), and an entry out of tries
(§app.merge-queue/tries).

Each waits as one decision on the branch's card (§chat.merge-queue/decision), in the Merge Queue
tab's Needs you (§app.merge-queue/view) and in the landing bar
(§app.merge-queue/landing-bar-states), with exactly one notification (§app.notifications/delivery).
While a strict entry waits for the user, nothing approved after it starts
(§app.merge-queue/strict-order); its decision's Land keeps its place and order.

## §app.merge-queue/run — One branch at a time, in a merge copy

**The merge copy.** Each project's queue runs in one merge copy of the project, beside it, never
inside it: `<parent of the main checkout>/.worktrees/<repo>-merge`, marked as the queue's own. A
worktree already at that path that isn't marked as the queue's (one a person made on a branch called
"merge", say) is refused and never reset. A copy whose path would fall under Sova's state root or
any directory under `~/.pi` is refused before any git command runs, with the reason, and nothing is
blamed.

**A leftover git lock in the merge copy** that a cut-off git left behind is cleared, and the step
repeated, when Sova can prove nothing uses it; otherwise the queue pauses saying so
(§app.merge-queue/leftover-lock).

**One run per entry, its steps in order.** Each step's log starts at its first line, under the run's
own folder, so a failure at any step, the first included, has its log.
1. **Copy.** Any merge in progress is abandoned, and the copy is forced back to the target's newest
   commit: the local target under Merge locally; on a project that lands on its host (a request or a
   pushed branch, §app.merge-queue/strategies), the host's target, fetched from `origin` just before
   the run, never the local one. A fetch that fails is tried once more, then counts as a machine
   failure: the queue pauses and no branch is blamed. Its untracked files are cleared, keeping
   ignored setup outputs (dependency folders, its `.agent`), and its untracked spec drafts are
   removed; tracked drafts the target already has are kept.
2. **Merge.** The approved commit is merged onto the target's commit as a merge commit (as one
   commit, under One commit per branch, §app.merge-queue/strategies), or the merge
   thread's resolution is used. Git's recorded resolutions (rerere) are never used here, whatever
   the user's git config says. A conflict goes to the merge thread's judgement
   (§app.merge-queue/conflicts), except one only in files under `.sova/spec/drafts/`, which the
   queue settles itself, keeping the target's side, and goes on (§chat.worktrees/drafts-never-land),
   and one whose every other conflicted file is a file the project regenerates, which takes the
   regenerate step instead (§app.merge-queue/regenerate).
   Except for a release's entry, what is merged is a stand-in of the approved commit whose drafts
   are their merge base's, less the old drafts of the target it removed whole, so none of the
   branch's draft edits enters the merge (Git's rename detection can't carry one onto an official
   claim file); the merge commit still names the approved commit as its parent. A commit whose
   drafts Land already set aside (§app.merge-queue/approve) changes no draft, so it is merged as it
   is, by git's own `merge --no-ff`, the project's merge hooks included.
   A branch landing just its drafts may skip this step (below).
3. **Setup.** The project's setup steps (the definition's `setup`, §app.project-services/contract)
   run on the merged tree, so a branch that breaks setup is caught. Their results are reused while
   their argv and inputs are unchanged.
4. **Install.** When the branch changes one of the definition's install inputs (Sova's: the lockfile
   or `package.json`), the install runs offline.
5. **Docs.** Only the branch's approved, pinned drafts go into the merge copy. The running Sova's
   own `land`, never tools linked from the pi folder (§tools.spec/mode-reading), makes them official
   in one docs commit atop the merge. By §chat.worktrees/drafts-never-land, include untracked drafts
   and tracked ones the branch added or changed since the merge base. Never land or change a draft
   the target tracks; remove one only if the branch removed it whole. Copy each draft's landing
   marks from outside the tracked tree (§app.merge-queue/land) so `land` sees what already landed. What lands never carries the
   branch's draft folders: right after the merge (or the thread's resolution), before setup and the
   checks, and whether or not this step makes anything official (an approval without its specs, or
   a branch with no drafts of its own, included), the tree has `.sova/spec/drafts/` exactly as the
   target has it, with no draft folder the branch added and each draft the target had as the target
   has it, less an old draft the branch removed whole; under One commit per branch the one commit is
   the same. Land normally pinned a commit whose drafts are set aside already; this is what keeps
   out the drafts of one that still carries them (a commit below the branch's tip). A release's entry lands its
   commit as it is. A draft of the branch's own that doesn't fit sends the entry back to its chat by itself
   (§app.merge-queue/send-back): a request saying what doesn't fit and that fixing it in the drafts
   needs no commit. Once the chat answers Fixed with drafts only and the merge thread confirms they
   only fit now, Sova re-pins the approval's drafts and puts the entry back in line at the newest
   commit its Land covers (the newest checked fix, never the first Land's commit), with no new Land (§app.merge-queue/standing-approval). What it made official (the spec
   commit, each draft's hash and the spec tool's promotion entries) is kept with the run, for the
   landing to mark the branch's drafts with (§app.merge-queue/land, §app.merge-queue/publish).
   Keep promotion evidence per draft and §, including baseline, proposal, applicable check bindings
   and deletions. Confirm official changes against the real target, not this preview. Nothing
   reaches the branch's folder here.
   The step is skipped, with its reason, for a project
   with no spec, an approval without its specs, or a branch with no drafts of its own ("no spec
   drafts of the branch's own"). A dry run (§app.project-setup/trial) runs this step too, on its
   own commit with the branch's drafts as they stand when it starts, and keeps nothing it made.
6. **Checks.** The checks run on that commit, in order (§app.merge-queue/checks), with the review
   (§app.merge-queue/review) alongside them.
7. **Reruns.** A red check is rerun to place the blame (§app.merge-queue/blame), always fresh: a
   rerun reuses no earlier pass.
8. **Land** only after checking the actual final candidate under Spec. Include changes from both
   parents, resolution, regeneration, promotion and squash. Recheck affected inputs after the last
   mutation. The optional review, a dry run and an override of an ordinary check are never proof
   (§app.spec-signoff/delivery). Land the way the approval pinned (§app.merge-queue/strategies): under Merge locally, land
   (§app.merge-queue/land), then **push** (§app.merge-queue/push); otherwise publish the branch to
   its host (§app.merge-queue/publish) and, for a request, open it (§app.merge-queue/requests). Then
   the branch's chat hears of it (§chat.merge-queue/chat-card).

Under Merge locally nothing is committed after the checks: the commit that lands is the commit that
was tested, docs included. On the host the merge with the target is only tested: what is published
is the branch with its docs commit (§app.merge-queue/publish).

**A branch landing just its drafts** moves the target only by its spec commit. Whether its code is
already there the run decides from git, in the merge copy, never from a row's label: when the approved
commit is an ancestor of the target's commit, or is exactly a landing the queue has recorded for that
branch, the merge step is skipped ("{target} already has what {sha} holds"), so a leftover merge that
would conflict is never tried, and only drafts not proved landed are carried. Otherwise it merges as
usual, and a conflict goes to the merge thread. A merge that leaves the tree equal to the target's while
carrying drafts is discarded before the docs step, so the target moves by the spec commit alone; one
carrying none stops below. Under One commit per branch such a landing is the docs commit alone, with
its own message, never the target's previous commit's. A release's entry and a resolved conflict
always run the merge and never discard it.

**A landing that changes nothing stops here.** A run whose tree is the same as the target's changes
neither code nor specs. It stops there, whatever let it through: right after the merge with no drafts
to land, before setup, or after the docs step. No check or review runs, the target never moves and
nothing is published. The entry ends cancelled with "Nothing to land: everything on this branch is already on {target}.", not sent back and with nothing blamed, and its card says the same
(§chat.merge-queue/chat-card).

**One at a time.** A project's queue checks one entry at a time. The next waiting entry starts once
the previous one has landed, been sent back to its chat, waits for the user, been pushed, or has its
request opened, unless a strict entry holds the line (§app.merge-queue/strict-order). An entry
that lets others pass (Land and a plain "land it") that Sova puts back in line after a checked fix
(§app.merge-queue/standing-approval) joins the end of the line, as a new approval would; a strict
one goes back to the front. An open request never holds up the line, whatever its order
(§app.merge-queue/requests). Every run, the copy, setup and merge
included, has a run page with each step's log (§app.merge-queue/view). Each run is planned before
it starts, every step and every optional step it won't take with its reason (§app.merge-queue/plan),
and everything that happens to it is recorded as it happens (§app.merge-queue/activity).

**Frozen for a release.** While a release is open (§app.release/checks), the queue runs only that
release's entries, first in line; every other entry waits with "waits for {tag} to be published or
cancelled" (an entry an older server wrote may still read "… or abandoned", and counts as the same wait), and a run of another branch checking when the release starts is voided and goes back to
the front of the line, never blamed.

**Held for a restart.** While the merge thread holds new starts (§app.merge-queue/empty), no waiting
entry starts, each saying "Waiting: Sova is restarting"; a run already checking finishes.

**Held behind a strict branch.** While a strict entry is out of the line, nothing approved after it
starts, each such entry saying "starts once {branch} lands or you remove it"; a release's entries
and dry runs still run (§app.merge-queue/strict-order).

**Stopping and pausing** (§app.merge-queue/pausing): a run cut off mid-way is void and rerun, never
blamed; a paused queue starts no run until Resume.

## §app.merge-queue/strict-order — Strict order: a branch that holds the line

**Two orders.** Every approval (§app.merge-queue/approve) carries one of two orders, kept on its
entry until it lands or is removed:
- **Let others pass**, what Land and a plain "land it" give: while the branch is out of the line
  (back with its chat, waiting for the user, waiting for the merge thread), the entries after it go
  on, and once it is ready again it joins the end of the line, as a new approval would
  (§app.merge-queue/run).
- **Strict**, from **Land in Strict Order** on the Land menu (§chat.composer/land-confirm), "land it
  in strict order" typed in its chat (§chat.worktrees/land-set), or a set of branches queued in
  order, typed or by **Land All in Order** (§app.merge-queue/land-set): from its approval until it
  lands or you remove it, no entry approved after it starts a run, whatever it waits for. Once it is
  ready again it goes back to the front of the line and runs next. Its rows and card show "Strict
  order" at all times (§chat.merge-queue/land-order).

There is no project setting for it, and no default other than let others pass: each approval says
its own, and an approval that says nothing lets others pass.

**Approved after it.** Which entries a strict one holds is decided by the order their approvals
came, fixed once at approval and never changed by a fix going back in line, Check Again, Try Again,
a release voiding a run or a restart. A new approval of a branch whose entry still stands (a
decision's Land, Out of tries' Land, a typed "land it" while it is with its chat) takes over that
entry's place and order (§app.merge-queue/approve). Entries approved before a strict one are never
held by it: while it is out of the line they run in their turn. Only the chat that owns branches may
move them, among its own places (§app.merge-queue/reorder).

**What holds the line.** A strict entry holds it whenever it is open and neither in line nor
checking: back with its chat (a send-back, a blocking review, drafts that don't fit), approved ·
waiting for a fix, paused by Stop in its chat, waiting for the merge thread (a fix to check, a
conflict to judge, a Can't, whose failure it is), waiting for the user's decision (every decision of
§app.merge-queue/needs-user, Out of tries included), or held by a failed dry run. It holds nothing
once its checks passed on a project that lands on its host: a request waiting for review, opened,
pushed or closed holds nothing, as an open request never holds up the line (§app.merge-queue/requests).

**While the line is held**:
- no entry approved after the strict one starts, each reading "starts once {branch} lands or you
  remove it" in place of its estimate; a run already checking when it began holding finishes;
- approvals are still taken and join the line behind it;
- a release still goes first (§app.release/checks), as it does over any line; dry runs still run
  (§app.merge-queue/dry-runs);
- the queue's state reads **Holding** while nothing checks (never Held, which is the Merge Queue
  tab's list of worktrees retirement can't take), and the Merge Queue view, the landing bar
  and the chat's cards say which branch holds it, what it waits for and how many wait behind it
  (§app.merge-queue/view, §app.merge-queue/landing-bar-states, §chat.merge-queue/land-order).

**Until it lands or you remove it.** A held line waits for nothing else: no time limit frees it, and
neither the merge thread nor a chat can. It frees once the strict entry lands (or, on the host, is
pushed or has its request opened), or the user takes it off the queue: **Remove from Queue** on the
holding branch frees the line at once, the next entry starts, and its toast names it ("Removed
{branch} from the merge queue. {next} starts next."). Switching the queue off ends every approval,
the hold with them (§app.merge-queue/switch).

**Told once per hold.** When the line has been held for 20 minutes with at least one branch waiting
behind it, the user gets exactly one notification (§app.notifications/merge-queue), and the
entry's activity records it. The hold's start and whether it was told are kept with the strict
entry, so a restart of Sova neither sends it again nor loses it. A hold ends once the entry holds
nothing (back in line, landed, removed); holding the line again later starts a new hold, with its
own 20 minutes and its own one notification.

**A held line is quiet.** With nothing checking and nothing able to start, a held line counts as
idle: the merge thread is told so (§app.merge-queue/empty), Sova's merge thread may restart Sova
(§chat.merge-queue/sova-restart), and a waiting settings save goes in (§app.merge-queue/settings-save).

**Recorded.** Each approval keeps its order; a set queued by one go-ahead, a reorder and the held
line's notification are events of the entries they concern (§app.merge-queue/activity), and a
hold starting is a line in Sova's log. `merge.status` answers the hold
(§app.project-services/merge-verbs).

## §app.merge-queue/land-set — Several branches from one go-ahead, whole or not at all

**A set.** One typed go-ahead may cover several of a chat's branches: the chat lands them in one
`worktree land` action (§chat.worktrees/land-set), giving each its position (1st, 2nd, …) and the
set's order: **in order**, each strict, so each holds the ones after it until it lands or you
remove it (§app.merge-queue/strict-order), or **any order**, each letting others pass. The user's
own **Land All** (any order) and **Land All in Order** (in order), in the Worktrees modal and the
session pane (§chat.composer/worktrees-control, §chat.composer/land-confirm), queue a set too, through
`merge.add-set` (§app.project-services/merge-verbs): the worktrees of the rows that read Ready to
land, each already marked done by its chat, in the order its confirmation shows, each pinned to the
commit its row showed. It counts only as the user's own click (§app.access/your-click), needs no
typed word, and each branch is checked as a single approval is (§app.merge-queue/approve), whole or
not at all, below. It names two or more worktrees, all of one project ("Land All lands the worktrees
of one project at a time"), and its refusal names the branch by its name, never its folder.

**Checked as one.** For a typed set, the queue reads the set from that one action's answer in the chat's saved
conversation, never from the go-ahead record alone, and checks every branch of it as it checks a
single typed go-ahead (§app.merge-queue/typed-check) and a single approval (§app.merge-queue/approve).

**Only branches marked done.** A set of two or more is taken only when its chat marked each branch
done (§chat.worktrees/ready-to-land) at the commit it lands or a commit under it; otherwise none is
queued and the chat hears which aren't marked: "None of {branches} was queued to land: {branch}
isn't marked done. A go-ahead for several branches covers only the ones this chat marked done: call
worktree done on it once its work is finished, then worktree land again (or leave it out and say
why)."

**Whole or not at all.** When every branch passes, all of them are queued together, each an entry of
its own with its own standing approval, tries and card (§chat.merge-queue/chat-card), joining the
line after everything already in it, in their positions; a branch whose entry still stands keeps
the place it had (§app.merge-queue/approve). Before any branch's drafts are set aside, every
branch's folder must be at rest, so a refused set changes no branch. When any branch can't be
queued, none is: nothing is approved, no card shows, and the chat's model is told, as a hidden line
at its next turn (§chat.merge-queue/chat-turns), "{branch} can't be queued: {why}. None of the {n}
branches was queued." (from Land All, the confirmation shows that line instead) Each set's go-ahead approves once, as a single one does, and the set is an
event of its first entry: "One go-ahead queued {n} branches in order: {branches}." ("… in any
order: …").

**Afterwards each goes its own way.** Remove from Queue on one branch of a set takes only that one
off; in order, the branch after it is then held by the one before it, or freed when there is none.
The set's entries show together, with their positions and the set's order (§app.merge-queue/view,
§chat.merge-queue/land-order).

## §app.merge-queue/reorder — A chat reorders its own waiting branches

**At will, among its own places.** The chat that owns branches waiting in line may reorder them
with `worktree reorder` (§chat.worktrees/land-set), naming two or more of them, with no new word
from the user: move a branch earlier or later. Only branches waiting in line move: one checking, or out of the line (with its
chat, waiting for the user), is refused ("{branch} is being checked now: only waiting branches
move"), and so is a release's. It may also switch a set one go-ahead queued between in order and
any order (§app.merge-queue/land-set), naming two or more of its branches: the whole set switches.
The order of a Land, or of a single typed go-ahead, is the user's, and a reorder never changes it. The queue
moves them only among the places in line, and the approval places (§app.merge-queue/strict-order),
that the chat's own branches already hold: they trade places with each other, never ahead of another
chat's branch and never into a place another chat's branch holds, so no other branch moves.

**Checked as a typed go-ahead is.** A reorder counts only when its chat owns every branch it moves
(§app.merge-queue/owner) and that chat's saved conversation shows, on its active branch, the
action's answer naming them in their new order; anything else is refused, moves nothing, and the
chat's model is told why as a hidden line at its next turn (§chat.merge-queue/chat-turns).

**Said where it shows.** Each reorder is an event, "Reordered" in the Activity
(§app.merge-queue/activity), and a note on each entry it moved, which its card and rows show: "Its
chat reordered: {branch} now lands before {other}" (more than one pair: "… now landing feat/b 1st,
feat/a 2nd of its branches"; a switched set: "… now land in strict order" or "… letting others
pass") (§chat.merge-queue/land-order). The places on the Merge Queue view, the cards and the
worktrees control change at once. A refused reorder is told to the chat: "Sova's merge queue didn't
reorder your branches: {why}. The line is as it was."

## §app.merge-queue/leftover-lock — A leftover git lock in the merge copy

A git cut off mid-way can leave its lock behind in the merge copy, and every git step after it then
fails. The locks that can stop a copy step are looked at: `index.lock`, `HEAD.lock`, and a merge's
`ORIG_HEAD.lock` and `AUTO_MERGE.lock`, in the copy's own git folder and in each of its submodules'
kept there. Locks that stop nothing (`MERGE_HEAD.lock`, `MERGE_MSG.lock`, `config.lock`) are never
looked at.

**Found by the file, at any step.** When a step that writes in the merge copy fails (resetting it,
moving it, filling its submodules or LFS files, a merge, the docs commit), at any point of the run,
Sova looks for the lock file itself, never at git's message. The reset's first move, abandoning a
merge left in progress, is never read for a lock (it fails whenever no merge is in progress): a lock
stops the step right after it. A merge that stopped at a conflict (unmerged paths) is the branch's
conflict, whatever lock sits there; only a failed merge with nothing unmerged and a lock that stays is
the machine's. A lock's reason belongs only to the
failure it caused: a step whose failure the run ignores (putting the drafts folder back, say) never
makes it the run's reason, and a later step that passes clears it.

**Removed only when provably unused.** Sova removes the lock and repeats the step once only when the
copy is the queue's own and no git process works in it: the process table is read twice a quarter of
a second apart (each process's folder and the copy compared by their real paths, so a linked folder
counts), and the lock must be unchanged between the reads. Every lock found is judged before any is
removed: if one must stay, none goes. A merge that failed on a lock is undone before it runs again
(one stopped by `AUTO_MERGE.lock` has already written its files): the copy goes back to its commit
and its untracked files go, while ignored ones (the setup's cache) stay.
- **No `/proc`** (as on macOS, where Sova can't see which folder a git works in): removed only when
  no git runs anywhere on this computer, at both reads, and the lock is over 10 minutes old.
- **Never elsewhere.** Only those locks are looked at. Every copy step works detached, so none writes
  a ref: a lock in the repository's shared git folder (a ref's lock, `packed-refs.lock`), the main
  checkout's own locks and another worktree's are never judged or touched, and the step's own result
  stands.

**Cleared, the run goes on.** A removed lock costs the run nothing: no pause, no notification,
nobody blamed, and a line in the step's log and in the run's Activity: "Cleared a leftover git lock
in the merge copy ({path}), {age} old; nothing was using it." (with no `/proc`: "…, {age} old; no git
was running on this computer.").

**Not cleared, the queue pauses.** A lock Sova can't prove unused stays where it is, and the queue
pauses saying so (§app.merge-queue/pausing).

## §app.merge-queue/activity — Everything that happens to an entry, recorded and shown

**Recorded, with its time and reason.** Every change to an entry or to the queue is recorded as an
event, with when it happened and why:
- approved (by whom, and which way: Land or typed in its chat); a set one go-ahead queued, with its
  branches and its order (§app.merge-queue/land-set);
- a strict branch that has held the line 20 minutes, with what it waits for and how many it holds,
  when the user is told (§app.merge-queue/strict-order);
- reordered by its chat, "Reordered", with what moved (§app.merge-queue/reorder);
- waiting, and behind what (the entry ahead, a strict entry holding the line, a release, a hold, a
  pause, the merge thread);
- a run started, and a run restarted, with why (voided: killed, the server stopped, a release
  started);
- a check added, by a folder rule or the merge thread, with its reason;
- sent back, with the request; the chat's answer (Fixed, Needs you or Can't);
- each merge-thread decision (a ruling, a conflict's judgement, a fix's check), with what it read;
- a question waiting for the user, and the user's answer to it (which button, or a message to the
  chat), shown as You answered;
- paused and resumed, by whom and why;
- a leftover git lock cleared in the merge copy, with its file and how old it was
  (§app.merge-queue/leftover-lock);
- a conflict, with every conflicted file whole (never only the newest conflict's), so the history
  summary counts conflicts by file (§app.merge-queue/history-summary);
- the regenerate step: regenerated, with its files, or fell back to the conflict path, with why
  (§app.merge-queue/regenerate);
- checked again after a chat found nothing to fix, by the user's Check Again or the merge thread,
  with why and the try its run counts (§app.merge-queue/back-in-line);
- landed; pushed, or not pushed and why.

Each event of a run names the step of the run's plan it belongs to (§app.merge-queue/plan). Events
are never changed once recorded, and are kept for good with the entry, in the queue's list and then
in its history (§app.merge-queue/history).

**Shown.**
- Each entry's run has an **Activity** list, newest first, each event with who acted, its plan step
  and, for the merge thread's, what it read, on its run page and the queue screen's run detail
  (§app.merge-queue/view, §app.merge-queue/explainer), with the run's plan, planned against actual;
  the screen's Branch stories group them by attempt.
- An entry whose run was restarted shows how many times ("Restarted 2×") on the queue screen's Runs
  and story rows and its strip, each restart with why in its Activity.
- The merge thread's decisions show in one list for the project, each with its entry, what it
  decided, what it read and when, and the thread's health beside it: how long anything has waited on
  it (§chat.merge-queue/thread-health).
- `merge.status` for one entry answers its events, the history's entries included.

## §app.merge-queue/plan — Each run's plan, worked out before it starts

**Planned first.** Before a run starts, Sova works out its plan: every step it will take (copy,
merge, setup, install, "Regenerate conflicted files" only when the merge's conflict is confined to
the project's regenerated files (§app.merge-queue/regenerate), docs, each check with its tag, selection and reason, the review, the private
names and secrets step unless the project's scan is off, the land and the push or publish) and every
optional step it won't take, each with its reason. A scan turned off leaves its step out of the plan
altogether, never listed as skipped (§app.merge-queue/scan-setting). The plan is saved with the run, with a fingerprint of its inputs: the approved
commit, the target's commit, the setup in force (the target's definition), the scan setting in force
(this computer's override included), the folder rules read
from the branch (§app.merge-queue/rules) and the merge thread's picks so far. The same inputs always
give the same plan, and the run page shows the fingerprint, so two runs with the same fingerprint
visibly ran the same plan ("same inputs as run {run}"). A pick that arrives after the run started (§app.merge-queue/checks) is
added to the plan as a late step, with when it arrived; nothing else changes a saved plan.
When the branch's folder rules are refused (§app.merge-queue/rules), the plan shows a Folder rules
step marked refused, with the same reason the run fails with, and doesn't list that rule's checks as
planned: each shows as skipped with that reason. The run stops there, so every step after it that
would otherwise run shows as skipped, "not reached: the branch's folder rules are refused", and the
plan's counts say so. When the plan couldn't read the folder rules before the run (a merged read
that failed or ran out of time), the run runs the plan's checks and every check its own reading of
the rules in the merge copy sets off, never fewer, and its note says so ("The plan's run, and the
copy's {checks} with them").

**What it ran with.** Each run also records what it ran with: the versions of the tools its steps
ran on, as Sova can read them (the runtime, the package manager, git); whether it reused anything
(the merge copy's installed packages and build output, setup results unchanged since the last run,
passes from identical code) or was a clean run (§app.merge-queue/clean-run); and the settings in
force (reuse of passes, the review and its model, how it lands, push, and the scan for private names
and secrets when it isn't names and secrets).

**Planned against actual.** The run page shows each step of the plan with what happened to it,
from the run's events (§app.merge-queue/activity): passed, failed, skipped and why, run only if its
condition holds, added late ("grew with a late pick"), or not reached. Each rerun names the plan step
it carries out (its check's, or the copy's, setup's or install's on the target alone), so its events
line up with the plan. A run from before plans
shows its steps instead, and says so.

## §app.merge-queue/pausing — Stopping and pausing the queue

**Stopping.** A run that is killed, or loses its server mid-way, is **void**: it is
rerun from the start for the same entry, which keeps its place, and is never blamed. Each restart
is recorded with why (§app.merge-queue/activity), and the entry's row shows how many times its run
was restarted. A check that runs past its time limit doesn't void the run: it is settled once, on
the target alone, and run once more only when the agents' CPU limit slowed it; slowed again, only
that entry waits for the user and the queue never pauses for it (§app.merge-queue/time-limit).

**Pausing.** The user may pause the queue and resume it at any time. The queue also pauses itself,
with the reason shown, when:
- a machine or setup failure happens twice (§app.merge-queue/blame);
- the target moved outside the queue (§app.merge-queue/master-moved);
- the main checkout has uncommitted changes when a landing must update it
  (§app.merge-queue/land);
- the reviewer fails twice (§app.merge-queue/review);
- a landing the server was stopped in left the target at neither its base nor its tested commit
  (§app.merge-queue/land);
- the target moved but its checkout couldn't follow a local landing, a settings save or setup.
  The pause names the commit and the folder to reconcile. **Update Local Main** reports the
  same problem without pausing the line;
- the target's definition doesn't parse and nothing in line fixes it (§app.merge-queue/setup);
- a check runs past its time limit on the target alone too (§app.merge-queue/time-limit);
- a leftover git lock in the merge copy that Sova can't prove unused (§app.merge-queue/leftover-lock). The
  reason is plain words: the lock's exact file, how old it is, whether a git is still running in the
  copy (or that Sova can't tell), and that Resume tries again. When Sova can't tell and the lock is
  younger than 10 minutes, the queue pauses at once, never after the machine failure's retry; otherwise
  the step is a machine failure as any other (§app.merge-queue/blame), retried once, and its pause's
  reason is the lock's own sentence (§design.copy-deck/merge-queue), not the machine failure's. Nobody
  is blamed.

A paused queue starts no run until **Resume**. Each time the queue pauses itself, the user is sent a
notification with the reason (§app.notifications/merge-queue); a pause the user made sends none.

## §app.merge-queue/checks — What must pass

The checks come from the project's definition, read from the **target's** copy of it, never the
branch's. A branch that changes the definition is checked with the target's list, and its own
list takes effect once it lands (its folder rules are the one exception: they are read from the
branch, §app.merge-queue/rules); the checks it adds or changes are proved first, by its dry run
(§app.project-setup/trial).

**The definition's `merge` section** (§app.project-services/contract) declares the project's
required checks. Each check has an id, a label, an argument list and an optional time limit, and
may be marked rerunnable per file. The section may instead say `"checks": "none"`.

**The fallback chain**, first that holds:
1. the `merge` section's checks;
2. else the definition's test command (`test.run`), with the services it requires started in the
   copy's own slot;
3. else the queue isn't set up. It takes no approval, and the project offers its Setup chat
   (§app.merge-queue/setup).

A project that declared `"none"` lands after a clean merge, labelled **No checks declared**,
never "passed".

**Sova's required checks** are:
- typecheck (§app.server-runtime/typecheck);
- the unit tier;
- the integration set a landing runs (the runner's landing set, with the slow groups the change
  triggers, §app.server-runtime/test-tiers);
- the changed extensions' test suites;
- the spec replay, when the spec engine changed;
- statecharts tests, when statecharts changed;
- the build;
- the own tests of each playbook a user starts that the branch changes, when it has a `tests/`
  folder (§chat.playbooks/bundles), run before it lands; playbooks the branch doesn't change are
  not run, a changed one without a `tests/` folder is named in the check's notes, and a branch
  that changes none, or only ones without a `tests/` folder, skips the check and says so;
- the spec check and census, with the running Sova's own spec tools, as the Docs step;
- the leak scan over what would be pushed, as every pushing project's run has it: the Private names
  and secrets step (§app.merge-queue/names-step).

A check the project marks optional runs only when the merge thread picks it (Sova's: `e2e`, one
build and then each picked end-to-end walkthrough, and
`integration-group`, one slow integration group per pick). An optional check that takes a selection
and is given none (a dry run picks every optional check it runs with none, §app.project-setup/trial) never
fails for it: `e2e` reads "skipped: no walkthrough selected", and `integration-group` runs the slow
groups a landing runs for the branch's changes since its merge base with the target, or reads
"skipped: no slow group applies to this branch's changes" when there are none. A pick on a required check that would
skip itself (the
statecharts check skips unless statecharts changed) makes it run. A check with nothing to do for
this change exits clean and says why ("Spec replay · skipped: no
change to its paths"). Sova's checks are standalone scripts (`scripts/merge-checks/`).
- The changed extensions' suites come from `pi-config/README.md`'s Tests block and run at lowered
  CPU priority, so a landing never starves the live server or other chats. Each starts on a fresh
  throwaway home of its own, removed when it ends, without the variables of the chat that started
  the check (§app.server-runtime/test-coverage).
- The spec replay runs one at a time on the machine, under a lock that a stale holder loses.

**Checks the change's folders call for.** The project's folder rules (§app.merge-queue/rules),
read from the branch, are applied by Sova itself at the start of every run: each matched rule's
check runs with its selection, tagged Triggered with the rule's reason (Sova's: statecharts tests
when statecharts changed, the end-to-end walkthroughs when the composer or transcript changed, the
spec replay when the spec engine changed, a slow integration group when its code changed).

**Extra checks the merge thread adds**, on top of those, and the optional checks a run doesn't
run, each with why: §app.merge-queue/picks.

**Each check is shown tagged.**
- **Required** — the project declares it.
- **Triggered** — a folder rule matched the change's files (§app.merge-queue/rules), with the
  rule's reason and the paths that matched.
- **Added by merge thread** — with the thread's reason.
- **Skipped** — with the reason (a test check broken on the target among them,
  §app.merge-queue/blame).

Each also shows its time, its counts when it writes them (`SOVA_OUT`), and its log.

**Passes already had.** A test file that already passed on identical code isn't run again
(§app.server-runtime/test-reuse): Sova's type check, unit tier and integration set reuse passes from
any run on this computer, a chat's or a worker's included, and the queue's own earlier runs, so
retrying an entry on an unchanged target runs only what didn't pass.
- **A random re-check.** At each landing every test check runs a random sample of the files it
  would reuse, about 1 in 20 and at least 1 (`SOVA_REUSE_SAMPLE`, 0.05). A sampled file that fails
  is a failure like any other, blamed as usual, and the run says a reused pass didn't hold, naming
  the run it came from; every other file the check reused from that run is run again as well.
- **What it reads.** A check that reused passes reads "Passed · 412 ran, 568 already passed on
  identical code (28 re-checked)": "ran" counts the files with no earlier pass, "already passed"
  the reused ones, the re-checked among them, and "(… re-checked)" is left out when none were. Only
  a
  check whose every file was reused and none re-checked, such as the type check, reads Skipped, with
  the check's own words: "Skipped · already passed on identical code at 14:02 (feat/x's chat)". The
  check's log says which way it ran ("[passes from identical code may stand; 5% of them re-checked
  (SOVA_REUSE_SAMPLE=0.05)]" or "[fresh: every test file runs (SOVA_FRESH=1)]") and lists each
  reused file with when it passed and the run it came from (§app.merge-queue/view).
- **Always fresh.** The reruns that place the blame (§app.merge-queue/blame), every check of a
  release (§app.release/checks), and every check when the project turns reuse off (Settings →
  Merge Queue, "Reuse passes from identical code", on by default, §app.merge-queue/settings) run
  every file, with `SOVA_FRESH=1`; a setup branch's dry run (§app.project-setup/trial)
  and `merge.setup`'s own **Test run of the checks** (§app.merge-queue/setup) follow the same rule. A fresh run still
  keeps its passes. Setup and install steps get neither variable.

**What a check sees.** It runs in the copy, in its own working folder when it declares one
(`cwd`, relative to the checkout; else the copy's root, §app.merge-queue/project-shapes), with the
instance's own ports and variables, through an
allow-list that passes no chat or secret variable. It is told the run's base, tip and target, the
changed files, and the project's private-names file. When the names aren't set up yet, the Private names and
secrets step scans for secrets alone and says so, and the push is held (§app.merge-queue/names-step),
unless the project's scan is set to secrets only or off (§app.merge-queue/scan-setting). Every
check is told that setting (`SOVA_LEAK_SCAN`), and a check marked `leakScan: true` is left out of the
plan and the run while the scan is off. Services a check requires start through the project
engine in the copy's own slot and ports, and stop after the checks.

**Estimates.** "Starts in" and "takes" come from the project's own run history: each check's
recent passing times, never a run that reused passes. "Starts in" adds up the time of the entries
ahead. With no timed run yet,
a row shows no estimate rather than a guess; with timed steps but no passing run, each step's
median time is summed.

## §app.merge-queue/picks — The merge thread's extra checks, and the optional checks not run

**Extra checks the merge thread adds.** On top of the required checks and the ones the folder rules
trigger (§app.merge-queue/rules), the merge thread may add checks the change
could break, from the checks the project declares; it never removes one and never invents a
command. Each pick carries its
reason and, for a check that takes one, its selection: the slow integration group, or the
walkthroughs, it names (`merge.extend`'s `select`, §chat.merge-queue/thread). A pick of a check the
project marks `needsSelect` (§app.project-services/contract) that names no selection is refused
(`invalid-request`, saying `"<id>" (<label>) runs with a selection: send the pick's select (its
groups, files or walkthroughs)`), and nothing that call names is added; a dry run's picks
are Sova's own and still run with none (§app.merge-queue/checks). It can add checks,
never drop the required ones or the triggered ones. A pick that arrives while its entry waits
joins the entry's next run. A pick that arrives after the run started still runs in that run: it
is added after the checks already planned, tagged Added by merge thread with when it arrived, and
the run doesn't land, push or publish until it has run and passed (§app.merge-queue/plan). Picks
join the running run between its checks and while it waits for its review. A pick that reaches the
queue after the run's last look for picks but before anything lands (as the run ends, or while its
tested tip waits for the user's Allow or Land Anyway, or for a resume) starts the run again from the
start with the pick planned: every landing checks the run's seen picks first, the entry first in line ("{label} was added after the run's last look
for picks: running again with it before anything lands"), so nothing lands, pushes or publishes
before it ran; a late pick needing a service the run didn't start does the same ("… needs {service}:
running again with it"). A pick counts as seen once the run was handed it, at its start or at a look
for late picks. One commit of an entry starts again this way at most twice (the count is kept with the
entry, through a restart; a new commit starts again at none); after that, while its run checks or its
tested tip waits to land, it takes no more picks ("{branch}'s run has already run again 2 times for picks added after its last look:
this run takes no more picks"). Once the entry has landed, a pick for it is refused ("{branch} is
landed: nothing to extend").

**Optional checks that didn't run.** Every optional check the project declares that this run
doesn't run is listed on the run as not run, each with why (no rule matched its paths and the merge
thread didn't pick it; the rule that names it isn't on the target yet; a dry run picked it with no
selection).

## §app.merge-queue/rules — Folder rules: which changed paths run which check

**One format, in the definition.** A project's folder rules sit in its definition's `merge` section,
as `rules` (§app.project-services/contract). Each rule names the paths it watches (globs relative to
the checkout), exactly what it runs (`check`, the id of a check the section declares, and `select`,
the selection to run it with, when the check takes one) and its reason (`why`, shown on the run). A
rule names what to run, never only a check. The definition is refused, saying which rule and why,
when a rule names a check the section doesn't declare, or names a check marked `needsSelect` with no
selection. Rules matching one check run it once, their selections joined and their reasons listed
together; a matched rule with no selection runs it whole. A check marked `perSelector` (Sova's
`integration-group`) runs once per distinct selection instead, each with its own reason. A rule
asking for exactly what the run already runs adds its reason to that check, never a second run. Sova's own rules live in Sova's `.sova/project.json`, the same way as any project's; the
queue reads no rules file of its own anywhere else.

**Read from the branch.** The rules are read from the branch being landed (the merged tree in the
merge copy), as its review kit is (§app.merge-queue/review), so a rule the branch adds or changes
takes effect on its own landing. The list of checks itself still comes from the target's definition
(§app.merge-queue/checks): a rule naming a check only the branch declares doesn't run, and the run
lists it with "{check} isn't declared on {target} yet". A branch whose own definition is refused (as
above) goes back to its chat with the refusal, like a failed check (§app.merge-queue/send-back), and
so does a branch's rule that this run's changes hit and that names, with no selection, a check the
target runs only with one (the target's check decides, whatever the branch's copy says): no check
runs, and the reason reads "your branch's folder rules are refused: {paths} → {check}: "{check}"
runs with a selection on {target} and this rule names none"; a
branch with no definition of its own applies no rules, and the run says so.
When the branch changed its rules, the run says so plainly, "This branch changed its own rules",
with each rule it added, removed or changed.

**Sova applies them, at the start of every run.** Before any check runs, Sova matches the run's
changed files (the branch's changes against the target, never the docs commit's spec files)
against the rules, and adds each matched rule's
check with its selection, tagged **Triggered** with the rule's reason and the paths that matched. It
does so in every run, with no merge thread involved, so the same branch on the same target always
gets the same triggered checks (§app.merge-queue/plan). A required check a rule matches runs once, as
it would, and shows the rule's reason too. The merge thread only adds checks on top of these
(§app.merge-queue/checks): it never removes one and never runs a command no check declares.

## §app.merge-queue/time-limit — A check that runs past its time limit

A check that runs past its time limit (its `timeout`) is stopped. The queue then runs that same
check on the target alone, in the same copy, fresh, with the same limit, to learn whose the delay is:
- **It finishes there in time** (passing or failing): the over-run is the branch's. The entry goes
  back to its chat like any failure (§app.merge-queue/send-back), with the check, its limit, how long
  it ran on the branch's merge and on the target, and its log. The chat fixes it on its own and hands
  it back; it asks the user only for what is theirs to decide (§app.merge-queue/needs-user).
- **It runs over there too**: it isn't the branch's. The queue pauses itself (§app.merge-queue/pausing)
  with "{check} runs past its {limit} limit on {target} alone too", and asks the user. The entry keeps
  its place and nobody is blamed. The same holds when a red check's rerun on the target alone, to
  place the blame, runs over its limit.
- **Slowed by the agents' CPU limit.** A check that ran inside the agents' CPU limit
  (§app.load-priority/checks) is slowed by it when, over the time it ran, from systemd's own CPU
  counters (on a Mac, from Sova's own count, where held back means the step itself was paused, never
  the agents kept to their share, §app.load-priority/mac), all three hold: other work under the
  limit (the chats', jobs' and services' slices under the agents' slice, and the old slices units an
  earlier server started still run in, §app.load-priority/checks) used at least a quarter of the
  limit's cores (a third of the three quarters it may use while the queue checks: 7 of 28 cores),
  this server's ceiling slice (`sova.slice`; a copy's own, §app.load-priority/cpu-share) was
  held back (throttled) at least a tenth of that time, and the check itself used at least a tenth of
  a core on average, whatever the limit (so a check starved to a small part of the limit is still
  excused, and one that hangs never is). A slowed check cut off at its time limit is still timed on
  the target alone, as above; then, instead of the rules above, it is nobody's when the limit slowed
  it on the branch's merge and it finishes in time on the target with no such contention there (had
  the other work held the agents back just as much during that timing and it still finished in time,
  the branch is the slow one, and it is the branch's as above), or when it runs over on the target
  too and either run was slowed. The same holds when a red check's rerun on the target alone was
  slowed past its limit. The step says "slowed by the agents' CPU limit", and, unless another
  failure of the run is the branch's, the run ends as a machine failure with "{check} ran past its
  {N} s time limit, slowed by the agents' CPU limit" and the numbers: nobody is blamed and the
  branch's chat isn't told. The queue runs the entry again by itself, once, a minute later. Slowed
  again, only that entry waits for the user (§app.merge-queue/needs-user), with "Slowed by the
  agents' CPU limit twice: {why}. Raise the limit in Settings → General, or Land it again once the
  other agents' work is done.", offering Land and Remove from Queue; the queue never pauses for it
  and goes on to the next entry. A dry run's check slowed past its limit is the machine's, not the
  branch's. A check slowed only by its own demand, or one that hangs, is never excused: it is
  settled by the rules above.

A setup or install step that runs past its limit is a machine failure: retried once, then the queue
pauses (§app.merge-queue/blame). Apart from the one rerun of a check the CPU limit slowed, a run cut
off by a time limit is never voided and started again by itself: it is settled once, by these
rules, so a check that always runs over never loops.

**Stopping a step politely.** A check, setup or install step the queue stops (at its time limit, when
its entry is cancelled or taken back, or when the queue is turned off) gets SIGTERM, with its whole
process group, and SIGKILL only if it is still running 5 seconds later, so a git or a server it
started can finish what it writes and leaves no lock behind. The SIGKILL reaches whatever is left in
that process group, even once the step's own process has ended. A step stopped this way never counts
as passed, even when it exits 0 on the SIGTERM, so its result is never reused.

## §app.merge-queue/blame — Whose failure it is

A red check is never blamed on the branch until the same check has passed on the target alone,
in the same copy. Every rerun below runs fresh (§app.merge-queue/checks) and narrowly
(§app.merge-queue/flaky; reports: §app.merge-queue/project-shapes).

- **Named failing test files.** The failing files are rerun alone on the merge commit. Every rerun
  of named files, there and on the target, asks for exactly those files: a check that is the
  project's test command (`test.run`, after any wrapper such as `nice`) with selection flags after
  it is rerun as that test command alone with the files, so its flags (Sova's integration check:
  `--integration --landing --base …`) never drop one; any other check gets the files after its own
  command.
  - If they pass, they're **flaky**: noted, not blocking, counted. A rerun that didn't
    actually run them (they aren't among the files it reports it ran, or it ran no test at all)
    never makes them flaky: they go on to the target's rerun, as if they had failed again.
  - If they fail again, they're rerun on the target alone, in the same copy, with the target's own
    runner as it is, so a file only the branch's change triggers still runs there.
    - Failing there too makes them the **target's**: noted on the landing ("{check}: {files} also
      fail on {target} alone (not blocking)"), not blocking.
    - Passing there, or not existing there, makes them the **branch's**, but only once the target's
      rerun is known to have run them.
  - **Never a pass on a guess.** A failed file the target's rerun didn't actually run (a check that
    reports the test files it ran, as Sova's runner does in its `SOVA_OUT` report, and doesn't list
    it), or a target rerun that ran no test at all, tells nothing: whose failure it is **can't be
    told** ("can't tell whose failure: {check}'s {files} didn't run on {target} alone"), never
    blamed on the branch. The entry waits for the user as Can't tell whose failure, as below, unless
    another of its failures is proven the branch's, which sends it back as usual. The limit: a project whose runner doesn't report the files it ran is taken at its
    counts. A target rerun that ran nothing (no counts, or none passed or failed) can't be told; one
    that ran tests and passed makes the files the branch's, since nothing says whether the failed
    files were among them, nor whether such a runner skipped some of several named files while
    running others.
- **Failures followed by name.** When a check names failing tests but no file (a runner such as
  Kaocha), or names a file the merge doesn't have at that path (a bare file name), its failures are
  compared test by test:
  - the failing tests are rerun by name on the merge commit when the check declares how
    (§app.merge-queue/flaky); a failure that passes there is **flaky**;
  - the check is then rerun on the target alone. A failure the target shares is the
    **target's**, noted on the landing (a "Red on the target too" note), not blocking. A failure the
    target doesn't have, or a test that doesn't exist there, is the **branch's**, even when both
    runs fail the same number of tests.
  - Failures are compared by the test itself: the runner's verdict word (FAIL, ERROR) and the file
    and line it points at don't count, and repeats of one test count once. So a branch's new failure
    is never hidden by another test red on the target, and the target's own failing test stays the
    target's even when the branch moves its lines.
- **A whole check that names no failure** (typecheck, build, a suite's exit) is first rerun whole on
  the merge commit.
  - If it passes, it's **flaky**, as above, unless its report says the rerun ran no test at all
    (none listed as run, none passed or failed): that proves nothing, and it goes on as if it had
    failed again ("the rerun ran no test"). A check that writes no report, such as a build, is
    taken at its exit. The same holds for a failure followed by name.
  - If it fails again, it's rerun on the target alone.
    - Passing there makes it the **branch's**, unless its report says that run ran no test at all:
      then whose failure it is can't be told ("can't tell whose failure: {check} ran no test on
      {target} alone"), as below; the same holds for failures followed by name.
    - Failing there too, when both runs name their failures, they are compared test by test as
      above.
    - Failing there too when either run names nothing (the target's run included) means **whose
      failure it is can't be told**. It is never taken as the target's, and the branch is never
      blamed. The entry waits for the user as **Can't tell whose failure · waiting for you**, with
      the check and its log, as one decision with Land Anyway, Try Again and Remove from Queue
      (§app.merge-queue/needs-user). When it failed on the target, the view says the check is red
      on the target alone ("Red on {target} alone: {check}"); one that only ran no test there isn't
      called red.
- **A test check broken on the target** (its three runs fail the same way with no test run) is
  neither the branch's failure nor a Can't tell whose failure: §app.merge-queue/broken-check.
- **Setup fails** on the merged tree. It is first rerun once on the merge; passing then makes it
  **flaky**, as above. Failing again, setup is rerun on the target alone, with nothing reused.
  - If the target passes, it's the **branch's**, with the setup log.
  - If the target fails too, it's the **machine's**: the run is retried once, after 60 seconds. A
    second failure pauses the queue with the step's log. No chat is told, and the entry keeps its place.
- **The install fails.** It's the branch's, since the target alone needs no install. The message
  says to install the new package once in the project when the offline store lacks it.

**The branch's failure** goes back to its chat by itself, with the check, the test and file, the
error and the run's log (§app.merge-queue/send-back); the user's Land stands meanwhile.

## §app.merge-queue/clean-run — Clean Run, and what each run reused

**Reused by default.** The merge copy is kept between runs with its installed packages, build output
and setup results, so a run doesn't install and build from nothing each time (§app.merge-queue/run).
Each run records whether it reused anything, and what (§app.merge-queue/plan), and its run page says
so: "Reused: installed packages, build output, setup unchanged since {run}" or "Clean run: nothing
reused".

**Clean Run.** A clean run first clears everything the copy kept beyond the target's tracked files,
ignored files included (installed packages, build output, setup results), then runs setup and the
install from nothing, and reuses no pass from identical code (`SOVA_FRESH=1`,
§app.merge-queue/checks). It is the user's click, a catalogue command, offered:
- on the queue's head: on the entry checking now, **Clean Run** stops its run and starts it again
  clean, recorded as a restart ("you asked for a clean run", §app.merge-queue/activity); on the first
  entry in line, its next run is clean, and no other branch's;
- on a failed run's page: **Clean Run** checks the same commit again, clean, while its Land stands;
  being the user's own click, it counts against no try (§app.merge-queue/tries). On an entry whose
  Land no longer stands, it only makes the next run clean and says to Land it again.

An ask that hasn't run yet lapses when its entry is removed, and after a week.

**Weekly.** Once a week the queue makes a clean run by itself: the first run that starts 7 days or
more after the project's last clean run, or with none recorded, is clean, labelled "Weekly clean
run". A merge copy made new counts as clean for that rule ("new copy": nothing in it to reuse),
though its checks may still reuse passes kept outside the copy.

## §app.merge-queue/flaky — Flaky tests, counted across landings

**Rerun as narrowly as possible.** A failure suspected of being flaky is rerun as narrowly as the
check allows: only the failing test, where the check names it and declares how to rerun one test
by name (`rerunTest`, §app.project-services/contract); else only its file, where it can rerun files;
the whole check only when it names neither (a type check, a build, §app.merge-queue/blame). A
rerun by name counts a test passed only when its report lists that test as one that ran and passed
(a JUnit or TAP case, or `passedTests` in the check's report); any other name it was given stays
failing and goes on to the target alone, never counted flaky. A
failure it names but can't rerun alone gets no rerun on the merge at all and goes straight to its
rerun on the target alone ("can't rerun only the failing tests: not rerun"). The queue never reruns
a whole suite just to get a pass. A dry run (§app.project-setup/trial) still reruns a failure whole.

**Counted across landings.** Every flaky result (a failure that passed on its rerun, a setup step's
included) is counted once per run per check and test (its file and name, whichever the runner gave;
never merged by guess), across every run of the project but voided ones: how
often it was flaky, when first and when last, and its newest 20 runs. The queue's **Flaky tests** list, kept up to date as the queue changes, shows each one with that
count and those times, its runs, and **Fix in New Chat**, which starts a chat to fix it on a new
branch from the target (§app.merge-queue/fix). The counts are kept for good, with the history
(§app.merge-queue/history).

## §app.merge-queue/broken-check — A test check broken on the target

A **test check** is one whose command holds the project's whole test command (`test.run`), after
any wrapper such as `nice` and with any flags after it; a project with no `test.run` has none. A test check is **broken on the target**, neither the branch's
failure nor a Can't tell whose failure, when it names no failure and its three runs (on the merge,
its rerun there, and on the target alone) each fail with the same non-zero exit code and **no test
run**.
- **No test run** means the run's report exists and counts zero tests, with no failing files or
  names and no file listed as run. A run with no report at all (a crash midway, or a runner that
  writes none) shows nothing, and stays Can't tell whose failure: real failures may be in there.
  Sova's own runner writes a zero-count report on its usage-error exits
  (§app.server-runtime/test-tiers).
- **For the branch.** The queue skips that check for this branch: its steps read Skipped, and the
  branch carries on, its other checks deciding as usual, so it lands when they pass. The queue
  doesn't pause, and nothing waits for the user.
- **The flag.** "{check} is broken on {target}: no test ran ({first line it printed})" ("exit {code}"
  in the brackets when it printed nothing but the runner's framing), with **Fix in New Chat**, which
  starts a chat to fix it on a new branch from the target (§app.merge-queue/fix). It shows on the run (§app.merge-queue/view), in the Merge Queue tab's Needs
  you, in the landing's note as a Red on the target too note, on the strip's "Red on {target} alone:
  {check}", and as one push notification per check (§app.notifications/delivery). Finding it again
  in later runs updates the flag and sends no second notification.
- **When it clears.** A later run of that check that runs tests again (its step passes, or counts a
  test passed or failed) lifts the flag. A run the queue voided proves nothing either way.
- **Never on a release.** A release's run is never skipped past its gates: there the same failure
  waits on the user as Can't tell whose failure, with its gates unrun (§app.release/checks).

Any other run of it (a different exit code on one side, or one that ran a test) is blamed as above. A
check that isn't a test check (a build, a type check) failing on both sides keeps the rule above:
it waits as Can't tell whose failure, and the queue doesn't pause.

## §app.merge-queue/land — Landing exactly the tested commit

For Spec work, before recording intent and again on retry, verify the approval pins, exact tested
commit and tree, target base and current proof (§app.spec-signoff/delivery). Move only to that
commit against that expected old target, even on a checked-out branch. If the target moved, rebuild.
On recovery at the intended commit, verify promotion before finishing bookkeeping once. At the old
target recheck before retrying; at any other commit reconcile first.

This is how a branch lands under **Merge locally** (§app.merge-queue/strategies). A project that
lands on its host never moves its target here: the host merges (§app.merge-queue/requests).

**Before it moves anything**, the landing checks:
- the run passed (flaky and target-only failures noted, not blocking), or the user answered Land
  Anyway to a failure whose owner can't be told;
- the target is still at the run's base;
- the entry is still approved at its pinned commit and drafts (as a checked fix last re-pinned
  them, §app.merge-queue/standing-approval);
- and the main checkout, when it has the target checked out, has no tracked changes and no merge
  in progress.

**Then it moves the target.** The target fast-forwards to exactly the tested commit, never to a
new merge. The intent is written first, so a server stopped mid-landing finishes it at its next
start:
- target already at the tested commit → recorded landed, once;
- target still at the base → requeued in place;
- target at neither → the queue pauses for the user to look ("recovery").

A branch never lands twice, and never half-lands.

**The main checkout follows.** The main checkout (the live tree, which has the target checked out)
is fast-forwarded with it. If the check before the move finds uncommitted edits, nothing is forced
and the target isn't moved: the queue pauses with "The main checkout has uncommitted changes". On Resume, once the
checkout is clean and the target hasn't moved, the tested commit lands without a rerun.

If the target moved but the checkout couldn't follow, keep the landing intent and pause for
recovery. **Resume** and restart check the target and checkout before finishing the landing or
pushing. Bring an untouched old checkout forward, never overwrite edits. If the checkout can't
be verified, stay paused. Retry can't repeat a move awaiting recovery.

**The drafts it landed are marked, never moved.** The branch's folder never receives the spec commit,
so once the target is at the tested commit the queue writes the landing into each draft the run made
official: the spec tool's own promotion entries, and a `landed` receipt naming the spec commit (under
One commit per branch, the one commit), the target and the draft's hash as it landed. A draft whose
`draft.json` Git doesn't track gets them in that file: every draft Land set aside
(§chat.worktrees/drafts-never-land), and one never committed. One whose `draft.json` Git still
tracks (a landing that met drafts still in Git) gets them in the worktree's receipt store instead,
`<git-dir>/sova/landed-drafts.json` in that worktree's own Git dir, by draft name: outside the
tracked tree, seen by no other worktree and never by `git status`, and Sova makes no commit on the
chat's branch for it; the safety net then sets that draft aside or puts it back
(§chat.worktrees/drafts-safety-net). Every reader of the mark (readiness, nothing-left, the queue's next run and the
draft tool's `drafts` and `status`, §tools.spec/draft-hygiene) reads the store with the file. Nothing is deleted or
moved. A failed or voided run writes nothing, nor does a landing without its specs, and a draft
edited since its approval gets nothing: it isn't what landed. A server stopped right after the target
moved writes it when it finishes the landing at its next start. The write is atomic and takes the
draft tool's own lock; a lock another writer holds for a few seconds leaves the draft unmarked,
reading as lost, and is never taken over. The mark never leaves the branch's folder with
uncommitted changes, whether or not the branch committed its drafts: once landed the folder reads
Merged with its drafts marked landed (§chat.worktrees/readiness), never "Stale · merged, with
uncommitted changes", and Land Again still reads from the mark what already landed.
`scripts/mark-landed-drafts.ts` writes the receipt for such
a draft, and for one landed before receipts existed, given its spec commit: only when the draft is
official in the spec at that commit and the commit is on the target; it changes nothing it finds
already marked, and without `--write` only says what it would do.

**After a landing**, the entry reads **Landed**, with its commit and its note
(§app.merge-queue/note). In the branch's chat its queue card moves down as **Landed**, with the
note, "1 newer commit not included" and Land Again only when the branch's newer commits hold real
work (a catch-up merge isn't that), and "Not
pushed: {why}" when the push didn't happen (§chat.merge-queue/chat-card), and "Its change to {names}
was left out: old drafts on main are only changed there." when the branch edited old drafts the
target has (§chat.worktrees/drafts-never-land). The landing starts no turn
there: the chat's model reads one hidden line about it at its next turn
(§chat.merge-queue/chat-turns).
A landing wakes retirement: the branch and its folder go by themselves once nothing is left and
nothing is using them (§chat.worktrees/retirement).

## §app.merge-queue/push — Pushing after each landing

After each landing the queue pushes the target to its `origin` (when the project has one and its
definition doesn't turn pushing off; `origin` here is the remote the definition's `merge.remote`
names, when it names one, §app.merge-queue/project-shapes). This is Merge locally's push (§app.merge-queue/strategies);
the push setting shows only under it. Publishing a branch to the host follows the same rules,
and more (§app.merge-queue/publish).

- **Fast-forward only, never forced.** It pushes only when the remote branch is an ancestor of the
  new commit and every first-parent commit between them was landed by the queue; otherwise "master
  has {n} commit(s) the queue didn't land …".
- **A project with no `origin`** never pushes, and nothing is held.
- **Leak scan first.** The leak scan with the private names runs over what would be pushed, as the
  run's own **Private names and secrets** step (§app.merge-queue/names-step), and again right
  before the push; a hit stops the landing (or holds the push) there, shown where it is, for the user.
  The project's scan setting can narrow it to secrets alone or turn it off
  (§app.merge-queue/scan-setting); off, nothing is scanned before a push.
- **Release hold.** While a release is open the queue is frozen for it (§app.release/checks): only
  the release's own entries land, nothing is pushed ("held: release {tag} is open: nothing is pushed
  until it is published or cancelled"), and the target stays on the release. Publish lifts the hold
  with one atomic push of the target, the numbered tag and its channels (§app.release/publish);
  Cancel Release lifts it once a landed release commit's revert has landed (§app.release/abandon). No
  Pause or Resume is involved.

A push that is refused or held keeps the landing. The view's strip reads "master {sha} · not pushed:
{why}", and the next landing tries again.

**What origin has.** The strip's pushed commit is what `origin` has for the target (its
remote-tracking ref), not only what the queue last pushed itself: a project whose target matches
`origin` reads **Pushed** at that commit even before its queue has pushed anything. **No remote**
shows only for a project with no `origin`.

**Private names.** The leak scan (`scripts/merge-checks/leak-scan.mjs`) reads each project's private
names from that project's names file, never committed: `<state root>/merge-queue/<project
key>/names.json`, beside its queue. Sova's own repository falls back to
`<state root>/merge-round.json` until it has its own file. A run may name another file with
`--names` or `SOVA_LEAK_NAMES`. A file with a `privateNames` list counts as set up, even an empty
one: an empty list is an answer. It scans the range from the remote
branch to the new commit.

The merge thread asks for the names (§chat.merge-queue/thread), through the branch's chat
(§chat.merge-queue/asks). Until a project whose scan matches names (§app.merge-queue/scan-setting)
has them, its pushes are held: landings still complete locally, the strip reads "{target} {sha} · push held: private names
not set up yet", and the thread is called in once per landing. The next landing, a Resume or a
retry pushes what was held. Such a wait is not a stored hold: once the scan is set to secrets only or
off, the next push goes out (§app.merge-queue/scan-setting). A push the scan before pushing held,
for a find or because it couldn't look, stays held under every setting until the user answers it
(§app.merge-queue/scan-setting).

## §app.merge-queue/names-step — The Private names and secrets step

Every run of a project that pushes its target, or publishes its branches (by a request or by
Push branch only), ends with a step of its own, **Private names and secrets**, after the checks and
the review, unless the project's scan is off (§app.merge-queue/scan-setting), when the run has no
such step: the leak scan, with the project's private names and the secret patterns, over what the
landing would push or publish (§app.merge-queue/push, §app.merge-queue/publish). A release's entry
has no such step. It shows on the run page like a check, with its time and its log,
and never changes the run's verdict; the queue never lands a tested commit whose step found a match
not allowed, so neither Land Anyway nor a Resume skips it: only the project's scan setting turned
off leaves it out, for runs that start after the change. Under secrets only, the step scans for
secrets alone and says so ("secrets only: this project's scan setting matches no private names"),
and never waits for the user's answer on names. On a project that publishes its branches, a hit holds the
branch before anything is published, and the publication's own scan (its title, description and the
branch's commits) skips the matches the user allowed.
- **Nothing found**: the step passes, and the landing goes on.
- **A hit**: the step fails, showing where each hit is (the file and line, or the commit's message)
  and its kind, never the matched text. The entry waits for the user as a decision (Private names),
  notified like any decision (§app.notifications/merge-queue), with **Allow**, **Send Back**, **Ask the
  Merge Thread** and Remove from Queue:
  - **Allow** marks the hits (all shown, or the ones picked) as fine for this project, kept on this
    computer beside its names (`<state root>/merge-queue/<project key>/names-allowed.json`), by a
    hash of the name or the secret's kind, the file and the whole line, never the matched text; that
    match never stops a landing again. The tested commit then lands if the target hasn't moved, else
    the entry runs again;
  - **Send Back** sends the entry back to the branch's chat, as a request naming each place and kind
    and saying to rewrite its history to remove them (§app.merge-queue/send-back); the user's Land
    stands;
  - **Ask the Merge Thread** tells the merge thread where the hits are (places only), where the names
    themselves can be seen (§chat.merge-queue/names-interview); the decision stays open.
- **Names not set up yet**: the step scans for secrets alone and passes saying so; the branch lands,
  and the push is held until the names interview is answered (§chat.merge-queue/names-interview).
  Under secrets only, nothing is held for the names.
- **A names file that can't be read**: the step is skipped ("couldn't scan … nothing is pushed until
  a scan passes"); the branch lands, and the push stays held (below).

The actions show only while the entry waits for the user, and No private names only while the names
are unanswered; once they are answered, an earlier run's step reads "… weren't answered yet, so the
push waited for that answer."

**Again before every push.** Unless the project's scan is off, right before each push Sova scans what the remote doesn't have yet
(`{remote}..{tip}`) again, failing closed. A hit there holds the push, with its places, tells the
merge thread and notifies the user ("The merge queue needs you · {project folder}"); Allow answers it
the same way. A remote that doesn't have the branch yet (a first push) is scanned for everything the
push would publish: every commit no ref of that remote holds, failing closed (too many to read holds
it too). A push held because the scan couldn't look is recorded so, never as a find.

All of this follows the project's scan setting (§app.merge-queue/scan-setting): under **Secrets
only** the step and both scans look for secrets alone and nothing waits for the names, and while it
is **Off** a run has no such step and nothing is scanned before a push.

## §app.merge-queue/scan-setting — Scan for private names and secrets: names and secrets, secrets only, or off

Each project has one setting for the queue's scan, **Scan for private names and secrets**, with
three positions. It governs every place the queue scans what leaves the computer: the run's Private
names and secrets step and the scan again right before every push (§app.merge-queue/names-step), the
scan before a branch or request is published (§app.merge-queue/publish), the wait for the names
interview (§chat.merge-queue/names-interview), and a release's private-names gate
(§app.release/checks).
- **Names and secrets**, the default: the scan with the project's private names and the secret
  patterns, as those promises describe it.
- **Secrets only**: the scan looks for secrets alone. The project's private names are never
  matched, even when it has a list, and nothing waits for them: no push or publication is held
  because the names aren't set up, the merge thread isn't called in for them, and a release's
  Publish has no private-names gate.
- **Off**: nothing the project lands, pushes or publishes is scanned. A run has no Private names
  and secrets step, nothing is scanned before a push or before publishing (a request's title and
  description included), no push waits for the names, and a release's Publish has no private-names
  gate. A check the project marks as its own leak check (`leakScan: true`) is absent too on this
  computer, whether required, picked, set off by a folder rule or a release's gate: left out of the
  plan and the run's checks, never listed as skipped. Every check is told the setting
  (`SOVA_LEAK_SCAN`, §app.merge-queue/checks).

**Where it is set.** In the project file, as `merge.scan` in `.sova/project.json` (`"secrets-only"`
or `"off"`; `"names-and-secrets"` or no key reads names and secrets), shared with everyone who uses the repository; and this
computer may override it, kept beside the queue's other settings kept here, never in the
repository. This computer's choice, when it has one, is the one in force; else the project file's;
with neither, names and secrets. There is no default for all projects: each project is set on its
own.

**Who changes it.** The user, in Settings → Merge Queue, in the Landing group under the Private
names row (§app.merge-queue/settings). Picking another position asks where to keep it: **Save on
This Computer** (no commit, from the next run and the next push) or **Save to Project File** (one
commit on the target, waiting while a branch is checking or a release is open, as a settings save
does, §app.merge-queue/settings-save), or **Cancel**. While this computer overrides the project
file, **Clear Override** puts the project file's position (or the default) back in force. Both pass
only at the user's own click in Sova's page (§app.access/your-click). And the project's Setup chat, which may write `merge.scan` in its setup
proposal, landing at the user's confirm with the rest of the setup (§app.project-setup/trust). Every
other caller is refused, nothing changed, with where to click: another chat, a chat's script, a
card's command, the Overseer, a project overseer and the merge thread ("A chat can't change the
private names and secrets scan: change it yourself in Settings → Merge Queue."; the Overseer's: "Only
you change the private names and secrets scan: the Overseer can't. Change it yourself in Settings →
Merge Queue."; from another computer: "The private names and secrets scan is changed only on the
computer it applies to: open Sova there, Settings → Merge Queue."). A settings card never carries it: one that changes it, a Create card's or a project
overseer's, the services card over the whole project file included, is refused
("Only you change the private names and secrets scan: change it yourself in Settings → Merge
Queue.", §chat.create-mode/settings-cards). No chat has a verb for it or for this computer's
override. A branch that edits the project file changes it like any other
value there, once it lands by the user's Land, and the merge thread's note on that landing says
first and plainly that the scan setting changed, from what to what (§app.merge-queue/note).

**New runs only.** New runs and new pushes follow the setting; a stored hold for a scan hit stays
until the user answers it. A run already checking keeps the scan it planned, and a Private names
decision already waiting on a branch's card stays.
- **A stored push hold** (the scan before pushing found something, or couldn't look) stays held
  under every setting: lowering it to secrets only or off never releases it, and a landing's push
  while it stands leaves it held, unscanned. **Allow** releases it as before. A **Retry** or Resume
  answers it with the scan it was made under, names and secrets, over what the remote doesn't have:
  clean, the hold clears and the target is pushed; a find, or a scan that can't look, again keeps it
  held, with no second alert. A later commit that removes what was found doesn't clear it, since
  the scan reads every commit the remote lacks; it comes clean only when the names list changes,
  the user allows the match, or the remote already has those commits.
- **Only a push with no stored hold** follows the lowered setting: off scans nothing, secrets only
  matches no names, and neither waits for the names interview. A push waiting only for the names
  interview is not a stored hold: under secrets only or off it goes out with the next push.

**Absence is the signal.** While the scan is off, its step is simply absent wherever steps are
drawn: the run's plan and page (§app.merge-queue/plan) and the queue's Setup overview
(§app.merge-queue/explainer). Nothing else marks it: no banner, no warning, no Skipped row. Settings
→ Merge Queue shows the position in force and where it comes from ("Secrets only · this computer,
overrides project: Names and secrets", "Off · this computer, overrides Sova's default" when the
project file sets none, "Off · project file", "Names and secrets · Sova's default"),
and while the scan doesn't match names the Private names row says so ("Set up · 3 names · not
matched while the scan is secrets only", "… is off"). No Activity line records a
change: the project file's history is its record.

## §app.merge-queue/note — A note on each landing

Each entry may carry **notes**: short free text about what is worth knowing after it lands. The
merge thread's note is one text of at most 300 characters, for example "changes server code;
Sova restarts itself once the queue is idle", or "regenerated the lockfile". Sova adds its own beside it:
- the review's notes, each whole (§app.merge-queue/review);
- flaky tests;
- tests already failing on the target;
- a test check broken on the target, with its flag line (§app.merge-queue/blame);
- what a conflict resolution did;
- what the regenerate step regenerated ("Regenerated {files} with {command}",
  §app.merge-queue/regenerate);
- "No checks declared".

A landing whose branch changes the project's scan for private names and secrets in its project file
gets the merge thread's note saying so first and plainly ("Changes the scan for private names and
secrets from names and secrets to secrets only.", §app.merge-queue/scan-setting).

- **Who writes it.** The merge thread (§chat.merge-queue/thread) writes its note with the merge
  verbs, following what the project's playbook says is worth noting. The operator may also write
  one, which stands over the thread's. For each writer the newest write wins, and an empty one
  clears it. A note may be written before or after the landing.
- **On a send-back.** The thread's diagnosis of an entry sent back to its chat is added to that
  entry's queue card (§chat.merge-queue/card-states) and goes with the request
  (§app.merge-queue/send-back); its note on a blocking review shows after the findings on that
  review's card instead (§chat.merge-queue/review-card) and reaches the chat in the same words; that
  note is its `merge.rule` chat-fixes text, never `merge.note`. Its note on the landing alone never
  reaches the chat, a blocking review's included.
- **Review notes, in full.** The branch's Landed card shows a notes-only review's findings whole, as
  a folded list (§chat.merge-queue/chat-card), and the chat's model is told them quietly in its
  hidden line, starting no turn (§chat.merge-queue/chat-turns).
- **Where it shows.** On the landed row in the Merge Queue view, the composer's worktrees control,
  the session pane's Worktrees rows, on the branch's Landed queue card, and in the hidden line its
  chat's model reads (§chat.merge-queue/chat-turns).
- **No note, no placeholder.**
- **It never gates anything.** A landing never waits for a note, and Sova reads no meaning into
  it.

## §app.merge-queue/review — The optional review step

A project may declare a **review kit** in its definition's `merge` section. It is a skill-shaped
folder (instructions and references), usually `.sova/playbook-config/review/` (`.sova/playbooks/review/`
for a project set up before the move, §chat.playbooks/playbook-config).
It is never loaded into an ordinary chat: it isn't under the skills folders or in any skill path,
and only the review step opens it. A project with no kit has no review step.

**How it runs.** For each run, a fresh, read-only chat reviews exactly the commit being checked,
in the merge copy, alongside the checks, with the branch's own kit; these are the defaults
(§app.merge-queue/review-kit).
- It runs on the shipped **Merge reviewer** profile: no edit tools, no shell (no bash, no background
  jobs), no web, no workers, no timers, no worktrees and no MCP servers (§app.mcp/who-gets).
- It runs in mode normal with no minor modes at all: no Delegate, Align, Spec or Vis, and no
  memory. Its mode is pinned at creation, so the default modes saved on this computer never reach
  it, now or after they change.
- It opens on the review model the project has on this computer (§app.merge-queue/models), else
  on the new-chat default.
- Each attempt is a new chat, titled "Review · {branch} · {sha}" (with " · attempt {n}" after the
  first).
- Sova writes the change under review for it before it starts: the commits and the changed paths
  with their status in one file, and the whole diff from the target commit in another, in the run's
  folder (`<run>/review/change.txt`, `change.diff`), both named in its first message and removed
  when the review step ends; when Sova can't write them the step fails as the reviewer's failure.
  It reads and searches (of pi's built-in tools it has exactly read, grep, find and ls) those and
  the files of the merge copy, which is at the commit under review, and answers with `merge.review`.
  Through `project_verbs` it only reads and answers: status, logs, doctor, the merge, release and deploy
  reads, and `merge.review`; every other verb (test, up, apply, share, `merge.try` …) is refused as
  `forbidden` before it runs. Sova knows the reviewer by its own profile record (Sova's
  `merge-reviewer`), never by its title. It posts into no topic: its `queue_push` is refused before
  anything is pushed. It runs nothing and
  writes no file. A kit therefore holds instructions and references only; it has no scripts of
  its own.
- `merge.review` checks a verdict's shape before taking it and refuses a malformed one, saying
  what is wrong, so the reviewer fixes it and answers again: its text is a one-sentence summary (at
  most 300 characters), then one line per finding, `- [kind] file:line: text` (file and line
  optional; text at most 400 characters); ok carries no finding, notes and blocking at least one.
- Each attempt's chat is recorded with its run, branch, attempt and verdict (or that it failed),
  and is reached from the Merge Queue tab, the run page and the branch's own Worktrees row
  (§app.merge-queue/chats, §chat.worktrees/pane).

**Archived once done, reliably.** The reviewer answers while its own turn is still finishing, so
once the review step is done with it Sova waits for that turn (and its workers) to end, at most 2
minutes, and stops the chat if it hasn't by then; the run goes on meanwhile. Then it archives the
chat, up to 3 tries 2 seconds apart, and logs only a final failure; a second stop does nothing,
and a failure never fails the run. 30 seconds after Sova starts, it archives the same way every
reviewer chat still open that no review is waiting on. An archived
reviewer chat stays readable from its run and the tab's Queue chats until the user clears it
(§app.merge-queue/chats); a cleared one's run keeps its verdict and findings.

**Its verdict.**
- **ok** — no findings.
- **notes** — findings, attached to the landing: whole on the Landed card, and told quietly to the
  chat's model (§app.merge-queue/note). They never go to the chat to work on.
- **blocking** — the entry doesn't land. Its whole report goes to the merge thread first, which
  hands it to the branch's chat; Sova delivers the reviewer's own words, every finding as written,
  as a request (§app.merge-queue/send-back). The chat shows a **Review found issues** card for that
  review (§chat.merge-queue/review-card), and the queue card reads **Back with the chat** and points
  to it. Once the chat's fix is checked, the entry goes back in line and is reviewed again
  (§app.merge-queue/standing-approval). The merge thread may add a note and may rule that a finding
  needs the user (§app.merge-queue/needs-user); only then does it wait for the user, as a decision.
  It can't remove, rewrite or soften a finding. Land Anyway is never offered over a review.

**When the reviewer fails.** A reviewer that errs or passes its time limit is retried once,
after 60 seconds, then the queue pauses. No chat is told. The branch is never blamed for it.

**Skipping it.** "Land without review" (or "land it, skip review") skips it for that approval
only.

Each review's report is kept whole, one record per review (§app.merge-queue/review-report).

A verdict holds at most 10 findings, each of a kind: dead code, duplication, hack, missing test,
naming, or other. The kit is never a registered skill: it has no `SKILL.md`, and it is in no skills
folder or pi setting.

Sova's own first kit is simple: an ordinary code review that the branch adds no tech debt (dead
code, duplication, hacks or workarounds left in, missing tests for new behaviour, unclear names).
It also judges the diff against the project's testing principles (the testing guide's "Writing
tests" section): a clear break is blocking, a judgement call is a note. That is the reviewer's
judgement alone; nothing checks it mechanically.

The kit can be read, never edited, from Settings → Merge Queue (**Open Folder**,
§app.merge-queue/settings), as it is on the target. Review on or off is a setting saved there
(§app.merge-queue/settings-save).

## §app.merge-queue/review-kit — The branch's own review kit, what it may declare, and a reviewer that fixes

**The branch's own kit.** The kit that runs is the one in the commit under review (the merged tree
in the merge copy), so a branch that changes its kit is reviewed by its own. The run says so
plainly, "This branch changed its own review", with what changed in the kit's folder, and "This
branch gave its reviewer a shell" when the branch's kit adds a shell the target's doesn't. Each
verdict, its record (§app.merge-queue/review-report) and the run keep what the review ran with: the
kit's path and hash (the git tree of its folder at the commit reviewed), the model and effort, what
the kit declared, whether fixes were on, and whether it ran limited (below).

**What a kit may declare**, in its `PLAYBOOK.md`'s front matter, when the project wants more than the
defaults (§app.merge-queue/review: one read-only reviewer with no shell, 20 minutes, retried once):
`model` (`provider/model`), `thinking` (or `effort`), `passes` (1 to 3), `time-limit` (minutes, 1 to
120) and `tools: shell`. A value Sova can't take is left out and named in the review's log; the rest
applies.
- **The model**: this computer's review model for the project (§app.merge-queue/models), else the
  kit's when it can be used here (allowed by Settings → Models and signed in), else the new-chat
  default; a kit naming only an effort runs the chosen model at that effort.
- **Passes**: each a fresh reviewer, one after another, on the same commit. Their verdicts join as the
  strictest of them, with every finding (the same finding once, at most 10) and each summary in turn.
  The whole step, every pass and retry, stops at 120 minutes.
- **A shell** reviewer works in a folder of its own beside the project
  (`<parent>/.worktrees/<repo>-review-<entry>`, never the merge copy), at the commit under review,
  removed when the review ends. It starts only confined, its own sandbox on and enforced in full
  (partial enforcement counts as not confined, as for every unattended chat); otherwise a read-only
  reviewer runs instead, and the run says why ("limited").

**A reviewer that fixes what it finds.** Only with the project's explicit setting
(`merge.reviewFixes`, read from the target's definition only, off by default, and needing a review
kit) may the reviewer fix what it finds itself, and never on a release's entry. It works confined, as
a shell reviewer does, in its own folder at the branch's commit, and commits its fix there. A fix is
taken only with a blocking verdict: Sova puts its commits on the branch, which must still be at the
approved commit; when it can't, the review goes to the merge thread and the chat as usual. The fix
then goes the way of a chat's fix (§app.merge-queue/standing-approval): it counts as one try, the
branch's chat is told (a request it needn't answer), the merge thread checks it changes only what the
review found exactly as it checks a chat's fix, the checks run again, and the approval is re-pinned to
the fix; a fix the thread doesn't confirm waits for the user. Without the setting, nothing a kit
declares lets a reviewer edit or commit.

## §app.merge-queue/review-report — A review's whole report, kept

The queue keeps each review's report whole (§app.merge-queue/review): the reviewer's summary and
every finding (its kind, file and line, and text), never cut, one saved record per review, so a
later review of the same entry never overwrites an earlier one. The review card
(§chat.merge-queue/review-card), the chat's request (§app.merge-queue/send-back), the Landed card's
notes (§app.merge-queue/note) and the review step's log all hold every finding, read from that
record.

Only a one-line form is short: the review step's detail line and a flagged run's reason (200
characters), and a review note's line on the queue view's and Worktrees rows (300); a cut one ends in
"…".

Each record also keeps the merge thread's note on that review, the try it counted, the commit the
reviewer read and the target it was merged onto, the kit's hash and the model the review ran on
(§app.merge-queue/review), so a finding's file opens on the lines it names,
and its card's state, so the review card follows its own review whatever later runs of the entry do.
A run sent back for anything else (a failed check, drafts, a conflict) leaves the last review's
record and findings as they were. An entry keeps its newest 10 such records. A blocking review on
an entry with no standing approval (a release's) is kept as its verdict only, with no record. Two
reviews count as the same findings twice when they name the same findings, whatever their order or
the case and spacing of their words (§app.merge-queue/tries).

## §app.merge-queue/conflicts — When the branch conflicts with the target

A merge that conflicts is held in the copy, and the merge thread judges each conflict. A resolution
git recorded earlier is never applied silently, so the same conflict comes back to the thread every
time. A merge that fails with no unmerged paths left still counts as a conflict when git finds
conflicts between the two sides, never as a machine failure. The thread works each conflict out in a
scratch copy Sova makes for that attempt, and Sova removes the copy once the attempt ends
(§app.merge-queue/resolve-copy).

**Conflicts only in spec drafts aren't conflicts here.** A merge whose every conflicted file is under
`.sova/spec/drafts/` is settled by the queue itself, keeping the target's side, and the run goes on:
no merge thread, chat or user hears of it as a conflict (§chat.worktrees/drafts-never-land). In a
merge that also conflicts elsewhere, the draft files are settled the same way and only the others
go to the thread.

**Conflicts only in regenerated files settle by themselves.** On a project that declares the files
it regenerates, a merge whose every conflicted file outside the drafts is one of them takes the
regenerate step (§app.merge-queue/regenerate) before anyone hears of it; only when that step falls
back does it go to the merge thread as below. A merge that also conflicts in any file a person
wrote goes to the thread exactly as before, nothing regenerated.

**Before Land.** A finished branch that only conflicts with the target reads Ready to land
(§chat.worktrees/ready-to-land), and its chat is never asked to resolve the conflict itself: a note
sent before Land for other blockers says not to (§chat.worktrees/blocks-landing). After Land the
merge thread judges it, as below; the chat works on a conflict only when the thread rules that it
fixes it.

The thread rules each conflict one of three ways (`merge.resolve`,
§app.project-services/merge-verbs): no behaviour change, the chat fixes it, or the two sides want
different behaviour (it needs the user, §app.merge-queue/needs-user).

**The conflict probe leaves nothing in your folder.** The sanity probe of a resolution runs in the
entry's scratch copy (§app.merge-queue/resolve-copy), a copy of the project's files that isn't your
folder, made again if it is gone, so the project's merge drivers work and anything git leaves
behind when cut off goes with that copy, never into the main checkout. Git cut off at its time
limit gets SIGTERM, and SIGKILL only 5 s later.

**No behaviour change.** Neighbouring edits, imports, formatting, both sides extending a list: the
thread resolves the conflict itself. The approval carries, and the full checks run on the
resolution. The landing's note says what it resolved and why it was safe.

Sova still checks the resolution mechanically:
- it changes only lines inside the conflict hunks;
- it changes no mode;
- it has no rename, binary or deleted file.

Anything outside that counts as behaviour that differs.

**The chat fixes it.** A conflict the thread can't resolve safely but that needs no decision of the
user's goes back to the branch's chat by itself (§app.merge-queue/send-back), with the conflicting
files and the thread's diagnosis, as they are on the newest target. **One request, one answer.** The
request that asks the chat to merge the target in (the thread's ruling that the chat fixes it, and a
Behaviour differs decision's held note alike) also asks it, in the same request and whenever the
Land carries the branch's drafts (not one without its specs), to bring its spec
drafts up to date with the target's spec so they fit, which needs no commit
(§chat.worktrees/landing-specs), and one Fixed answer, a commit and drafts, covers both, the merge
thread judging those drafts as only made fit: the drafts that don't fit after the merge never come back as a
second round. The user's Land stands, and the
chat's checked fix goes back in line by itself (§app.merge-queue/standing-approval).

**The two sides want different behaviour.** The entry waits for the user as **Behaviour differs**,
one decision (§chat.merge-queue/decision). It shows both sides in plain words, the thread's question
and choices, and the resolution there is to take when there is one:
- **Accept** takes the resolution, and the checks run;
- a choice, or the user's own answer, written in the chat's message box, goes to the branch's chat
  with the queue's held note, for the chat to resolve it that way; its fix is then covered as any
  other (§app.merge-queue/standing-approval);
- **Remove from Queue** ends it.

Accept needs a resolution commit. Only a resolution the thread called no behaviour change brings
one: its contents, each conflicted file's whole merged text, which Sova commits in the scratch copy
(§app.merge-queue/resolve-copy), or its commit. The chat fixes it and needs the user carry no
contents (refused with them), so a question the thread raises has no Accept. A no-behaviour-change
resolution that fails the mechanical check counts as behaviour that differs: it waits for the user
as Behaviour differs, raised by the queue, with Accept on that resolution, and the thread may still
bring a resolution that passes or rule again: a new ruling of the thread's replaces that decision
the queue raised (a needs-user raises its own question), so the chat's fix it asks for is checked
as any other.

**A safe resolution that then fails a check** is never the branch's: the branch is not blamed and
nothing goes to its chat. The conflict is held again, in a fresh scratch copy, and the thread is
told its resolution failed and rules again: another resolution, the chat fixes it, or the user
decides. With no ruling within 20 minutes, or no thread, it waits for the user as Behaviour differs,
never the chat. A decision the thread or the chat raised is never overruled: the thread's only
ruling it takes is another question for the user.

**No thread.** Under the user's standing Land, a conflict no thread judged (none running, or no
ruling within 20 minutes) waits for the merge thread: the card reads "{reason}; waiting for the
merge thread", Sova hands it to the thread again once it runs (whenever it next acts on the queue,
or every minute), and it never goes to the chat unjudged; it waits as long as that takes, with no
notification and no question to the user. The queue moves on to the next entry meanwhile. An
approval from before the standing Land keeps the old way: the conflict goes back to the branch's
chat by itself, with the conflicting files named.

## §app.merge-queue/regenerate — Regenerating conflicted files the project builds

**Optional, and the project's.** A project may name the files it regenerates and the one command
that rebuilds them, in its definition's `merge` section: `regenerate`, with `paths` (globs, at most
50), `run` (the command, as an argv like setup's) and an optional `timeout` (seconds, default 120, at
most 1800) (§app.project-services/contract). The queue knows nothing about particular files: which
ones, and how they are rebuilt, is the project's, written by its Setup chat on a setup branch with
the user's go-ahead (§app.project-setup/landing-review). It is always read from the target's
definition, never the branch's. Validation refuses a glob that matches one of the install's inputs
(a lockfile can't be regenerated: the install runs offline) or `.sova/project.json`.

**Only when every conflict is in those files.** The step runs only when every conflicted file of the
merge, drafts apart (§app.merge-queue/conflicts), matches `paths`. A conflict in any other file, a
mixed one included, takes today's path unchanged and nothing is regenerated.

**What it does, in order.** In the merge copy: it takes the target's side of each conflicted file and
finishes the merge; runs the project's setup and dependency install exactly as a run does
(§app.merge-queue/run), so the command sees the branch's dependencies; runs the command with the
conflicted paths appended to its argv and in `SOVA_REGENERATE_PATHS` (one per line), within its time
limit. It is accepted only when the command exits 0, no unmerged path remains, and the command
changed nothing outside `paths` (against the tree after setup and the install); every declared file
that then differs from the merge commit, whether the command rebuilt it or setup and the install
already had, goes into the merge commit, so the commit holds exactly the files the checks see, and
the run goes on to the docs and the checks, which judge the result as any merge.
Any other outcome (a non-zero exit, the time limit, a change outside `paths`) falls back to today's
conflict path (§app.merge-queue/conflicts), with the step's log on the run.

**Shown where it ran.** The run shows a step **Regenerate conflicted files** with its log, only when
it was used (§app.merge-queue/plan); its event says what it regenerated or why it fell back
(§app.merge-queue/activity); the landing's note says so (§app.merge-queue/note); Settings → Merge
Queue lists the setting (§app.merge-queue/settings), and so do the Setup proposal
(§app.project-setup/proposal) and the queue screen's merge stage ("Generated files",
§app.merge-queue/explainer).

**Read before Land too.** A branch whose only conflict with the target is in regenerated files reads
as settling by itself: Land doesn't count it as a conflict already there, and the branch's reading
isn't Conflicts with {target} for it (§chat.worktrees/pane).

**Proved by a dry run.** A dry run of a setup branch (§app.project-setup/trial) proves the step the
same way, after setup and install: on an up-to-date copy, the command run over every tracked file
matching `paths` must exit 0 and change nothing, and the declared files as built after setup, the
install and the command must be the committed ones, else the dry run fails with the step's log.

## §app.merge-queue/resolve-copy — A conflict's scratch copy, made and removed by Sova

**Sova makes it.** When a landing attempt's merge conflicts and the merge thread is called in to
judge it (§app.merge-queue/conflicts), Sova first makes a scratch copy of the project for that
attempt: beside the project, like the merge copy (§app.merge-queue/run), never inside it, at the
target's newest commit, and on no branch. The message that calls the thread in says where the copy
is. The thread reads the copy and sends each conflicted file's merged text; Sova merges the branch
into the copy, writes those files there and commits the merge as the resolution. It may have Sova
run the install and selected tests in the copy (`merge.test`, §chat.merge-queue/thread-sandbox). It never makes a worktree or a branch of its own for a conflict
(§chat.merge-queue/thread). With no thread to call in, no copy is made.

**When it can't be made** (a folder Sova didn't make is already at its place, which is left as it
is; a place under Sova's state root; git refusing), the message says why, and the thread judges from
the diff alone, with no contents and no resolution commit: the chat fixes it, or it needs the user,
so you decide.

**The fix is kept out of sight.** The resolution commit the thread names when it judges the
conflict is kept by Sova under a hidden reference of the queue's own, never as a branch, so no
branch list or screen shows it and git's own cleanup can't drop it before the run merges it.

**Never something you can land.** A scratch copy is the queue's own. It never shows, even when a
branch was switched to in it:
- on the Merge Queue tab's Ready to land list (§app.merge-queue/view), so it never
  counts in the project card's Ready to merge figure, which reads that list
  (§app.projects/home-glance);
- among the branches that get bullets: no model is asked to summarize one
  (§app.merge-queue/branch-summary);
- in any chat's Worktrees section or worktrees control, the merge thread's own included
  (§chat.worktrees/pane);
- in a new session's worktrees line, on the tab's Held or Retired lists or in any count of them, even
  once its folder is gone (§chat.worktrees/cleanup).

An old branch a merge thread made to fix a conflict, whether or not it counts as a scratch copy below,
has nothing of its own left (every commit it has but a merge is on the target), so it is off the Ready
to land list by that answer alone (§chat.worktrees/nothing-left). Nothing in the queue removes it: it
retires by the rule below.

An approval of one, by Land, typed words or `merge.add`, naming its branch or its folder, is
refused with nothing queued: "{branch} is a scratch copy the merge queue made to resolve a
conflict, not work of yours to land: land the branch it was made for instead"
(§app.merge-queue/approve). One on a branch with nothing left is refused as nothing to land first,
whether named by its branch or its folder. That refusal comes before the setup branch's trial gate
(§app.project-setup/land-gate), so a copy that changes the project's setup is never told to run a
trial; a branch of yours with the same change still is.

**Known by who made it, never by its name.** A worktree counts as a scratch copy when Sova made it
for an attempt (by a mark Sova keeps in git's own record of the worktree, never by its folder or
branch name), or when one of the queue's own chats (§app.merge-queue/chats) created it, whatever it
or its branch is called. One a queue chat only attached is not one. So a copy a merge thread made
itself, on a branch of its own, before Sova made them, leaves every list above as soon as this
ships. Sova reads who made it from the queue chats' own files, since those chats are left out of
every ordinary list: one the chat created counts, one it dropped doesn't. A worktree of yours is never taken for one because of its name.

**Removed when its attempt ends.** As soon as the attempt the copy was made for ends (it lands, is
sent back, is cancelled or removed from the queue, or a newer approval of the branch replaces it),
Sova removes the copy, and the kept fix with it. Nothing is kept for later: a later try of the same
attempt whose fix is gone is judged afresh, never run on the missing fix, and the branch's next
attempt starts from the newest target.

**Tidied when Sova starts.** At startup Sova also removes every scratch copy it made and every kept
fix whose attempt has ended, or that the queue no longer has a record of, so one missed while Sova
was stopped isn't left behind. It never touches a copy or a fix that an attempt still in line,
checking or waiting for you needs, and removes those once that attempt ends. This tidying takes only
copies Sova made itself. A copy a merge thread made on a branch of its own (`feat/resolve-mq_*`) is
hidden as above, and retires like any other branch, folder and branch whatever the project's Delete
branches when cleaning up says, when the same rule allows,
those that look unmerged included: every commit it has but a merge is on the target
(§chat.worktrees/retirement). Its last commit stays restorable. The first pass's report lists these in
a group of their own, the queue's own, whether they retired or are held.

## §app.merge-queue/master-moved — The target moved outside the queue

Nothing refuses a commit made to the target from outside the queue: a hand commit, or a
Settings change the operator applied. A release isn't one: its commit lands through the queue as a
release entry (§app.release/checks). The queue notices it by comparing the target with the
landings it made. The queue's own commits never count as outside: a save from the queue's
settings (§app.merge-queue/settings-save) and,
on a project that lands on its host, the host's merges and Update Local Main
(§app.merge-queue/requests). There the queue compares the host's target with what it has
recorded, and a host merge never pauses the line.
- **With nothing in line** (no entry queued or checking), the move is simply taken and nothing
  pauses.
- **During a run**, the run is voided and the queue pauses: "master moved outside the queue ({old} →
  {new}) while {branch} was checking: that run was voided; resume once that is intended".
- **While Sova was stopped**, with entries in line, the queue starts paused the same way.
- **A settings card doesn't do this.** Its commit waits (§app.project-overseer/settings' held Apply) and
  applies at the queue's next quiet point as the queue's own move, so no run voids and the queue doesn't
  pause.

**Resume** accepts the new head, and waiting entries run on it.

Nothing inside Sova merges into the target of a project the queue serves (§app.merge-queue/served): `worktree merge` into it is refused
in a chat Sova runs (§chat.worktrees/tool), the project page's and a proposed run's Merge Branch read
Land (§app.project-overseer/coding-worktrees, §app.project-runtime/merge), and any other direct merge
of a coding branch into it, whoever asks, is refused: "{target} takes branches only through the
merge queue: Land the branch instead (nothing was merged)."

## §app.merge-queue/empty — When nothing is left to check, and holding new starts

Two things every project's queue does for its merge thread (§chat.merge-queue/thread), whatever
the project. What the thread makes of them is its playbook's business; Sova's own uses them to
restart Sova (§chat.merge-queue/sova-restart).

- **Telling the thread the queue is idle.** When the queue has nothing left to check and nothing
  running after it was busy, it tells its merge thread so, once (**Idle**). That happens when a run
  ends (it landed, was sent back to its chat, or waits for the user's decision, §app.merge-queue/needs-user) and nothing else is in line, when a cancel
  takes out the last entry in line or checking, and when a release's hold of the queue lifts at its
  Publish or Cancel Release. "Nothing left to check" means no entry checking or in line, and no conflict
  waiting for the thread's judgement; entries waiting for the user, on the host or sent back to
  their chat don't count, and neither do entries in line held behind a strict branch
  (§app.merge-queue/strict-order): a held line with nothing checking is idle. The message names the entry that changed last, the queue's newest landing
  with its commit, and the target's head. It is sent again only after the queue was busy again (or
  a release's hold lifted). Like every other call to the thread, it is fire-and-forget, never holds
  the line, and a thread that is missing or fails changes nothing. The Merge thread card reads it as
  "Told the queue is idle" (§app.merge-queue/chats).
- **Holding new starts.** `merge.hold {action: "set"}` holds the queue's new starts for 5 minutes,
  and `{action: "clear"}` lifts the hold (§app.project-services/merge-verbs). The project's merge
  thread may call it, for its own project, and the operator may too. Setting it again renews the 5
  minutes from then. While held, no waiting entry starts a run, a release's included; a run already
  checking or landing goes on to its end, and approvals are still taken into the line. Each waiting
  entry's reason says "Waiting: Sova is restarting", in the Merge Queue view and in `merge.status`
  (§app.merge-queue/view), over any other wait it had. A hold ends at the first of:
  - a clear;
  - Sova's server starting again (the hold is saved with the queue, and a start lifts it);
  - 5 minutes after it was last set.

  Then the hold's words go and waiting entries start as before. A hold is not a pause: the queue's
  state stays what it was, Resume doesn't end it, and nothing records it as the user's. `merge.pause`
  and `merge.resume` stay the user's alone (§app.merge-queue/run); the thread can call neither.

## §app.merge-queue/setup — A project not set up yet

A project on the Projects list with no checks declared and no test command isn't served by the
queue yet (§app.merge-queue/served): its chats merge plainly. A repository that isn't on the list
has no Merge Queue tab and no setup. Its Merge Queue tab says so in place of the view, explains in
plain words what the queue does and what setting it up changes, and offers **Set Up with a Chat**
(§app.merge-queue/view), which opens the project's Setup chat (§app/project-setup). There is no
form: the Setup chat is the only way to set the queue up, and there is no Initialize, Try It on
{Target} or Save Checks.

The Setup chat reads the project, asks the user what it can't find, and proposes the queue's
checks on a setup branch: listed checks, one test command with its time limit and what starts first,
or "no automated tests" (`"checks": "none"`), with the way of landing suggested from `origin`
(§app.merge-queue/strategies). It proves them with a dry run of that branch's head in the merge copy
(§app.project-setup/trial), and the branch can be merged only once such a dry run of its head passed
(§app.project-setup/land-gate). Merge Branch merges it into the target, the main folder
fast-forwarded, never forced, and refused while it has uncommitted changes
(§app.project-runtime/merge); from then on the queue serves the project, and its branches land
through it. A project with no `.sova/project.json` yet gets one on that branch.

**A switched-off queue is not "not set up" either.** A project whose queue is switched off, set up or not
(§app.merge-queue/switch) offers no Set Up with a Chat or Set Up Queue anywhere; `merge.setup`,
`merge.try` and Stop Dry Run are refused for it with "The merge queue is off for this project: turn it on in Settings → Merge Queue first.", and in Settings → Merge Queue Change Setup's place reads "Turn the queue on to change its setup."; the
Merge Queue tab and the Releases tab show no Change Setup while it is off. Its setup branches'
rows read no dry run state (no Needs a dry run, no Run Dry Run) while it is off, and a setup branch's
Merge Branch (on its Setup card or the project page) is disabled, its proposal card saying "Turn
the merge queue on to land its setup." and its Needs you row reading **Queue off**, and the server
refuses it: "Turn the merge queue on to change
this project's setup (Settings → Merge Queue): a setup branch merges only after a passing dry run."

`merge.setup` stays as the operator's own verb (§app.project-services/merge-verbs): no chat may call
it, with or without a test run. Its run of the checks before a save is called **Test run of the
checks** on screen, never a dry run, which is only a setup branch's (§app.project-setup/trial).
If this save moves the target but its checkout can't follow, return the setup commit and pause
for recovery. Keep the user's edits and name the folder to reconcile.

**A definition that doesn't parse is not "not set up".** Only a missing `.sova/project.json` (or one
declaring neither checks nor a test command) is not set up. When the target's file is there but
invalid:
- the Merge Queue view shows a **Definition invalid** chip and one banner, "This project's
  .sova/project.json doesn't parse.", with "{path}: {message}. Fix it on {target}, or land a branch
  that fixes it; nothing else lands until it parses."; what is in line still shows;
- Land stays everywhere (never Set Up Queue). The queue takes a branch whose own commit carries a
  valid definition that declares checks, checks it by that declaration, and lands it while the rest
  of the line waits; every other approval is refused with the parser's path and message
  (§app.merge-queue/approve);
- with branches in line and none that fixes it, the queue pauses ("definition-invalid"), runs
  nothing and hands nothing back; once the file is fixed, Resume runs them;
- the target still counts as managed by the queue, so a direct merge into it stays refused
  (§app.merge-queue/master-moved).

## §app.merge-queue/view — The Merge Queue view

The project page has a **Merge Queue** tab between Running Copies and Releases
(§app.organizations/project-page),
at `#/projects/<pid>/merge-queue`. While the queue doesn't serve the project (a definition that
doesn't parse aside, which shows its error instead), the tab shows only its head, "Merge queue"
with a **Not set up** chip, and one banner: "No merge queue settings are set up for this project",
then "Until they are, its chats merge branches into {target} themselves when you ask.", then what
the queue does, "Every branch you approve is merged onto {target} in a separate copy and checked
there; {target} then moves to exactly that commit.", and what setting it up changes, "Once it is set
up, branches land here only through the queue.", with
**Set Up with a Chat**, which opens the project's Setup chat (§app.merge-queue/setup,
§app.project-setup/start). While a setup branch is proposed or the Setup chat is working, the tab
shows the proposal, its newest dry run and the chat's state in that banner's place
(§app.project-setup/proposal). **Held** and **Retired** (below) show under it as well, as two plain
sections, since retirement covers every listed project. While a project's queue is switched
off (§app.merge-queue/switch), set up or not, the tab shows its head, "Merge queue" with an **Off** chip, and one
banner in the view's place, titled "The merge queue is off for this project." with "Its chats merge
branches into {target} themselves when you ask.", and **Turn On**; under it a **Landed** section
keeps the queue's history (its health summary, its search and the landed rows; with none, "Nothing
has landed through the queue yet."). It offers no Set Up with a Chat, no Land and no Ready to land
list. For a
project it serves, it shows, top to bottom:

- **The strip**: the target at its commit at the card's left, and "Pushed to origin", the commit
  `origin` has for it (§app.merge-queue/push), with **Pushed**, **Not pushed** or **No remote**,
  against the card's right edge, its words aligned right, the two side by side at every width
  (the first as wide as its words, at most 55% of the card); the Releases tab's strip has the same
  style (§app.release/tab). On a project that
  lands on its host, the strip instead reads the host's target, and "Local main is {n} commits
  behind." with **Update Local Main** when it is, held with its reason while it can't run
  (§app.merge-queue/requests). Not pushed always carries one sentence: the queue's why ("Push
  held: private names not set up yet."), or, when the target is ahead of `origin` with no why given,
  "Not pushed yet: goes out with the next landing." When a check is red on the target alone, a line
  says so: "Red on {target} alone: {check}". Nothing about live state, and no Restart control.
- **The queue's head**: its state (Idle, Running, Paused, Not set up, Off, Definition invalid; **Frozen
  for a
  release** while a release holds it and it isn't paused; **Holding** while a strict branch holds
  the line with nothing checking, §app.merge-queue/strict-order), **Queue Settings**, **Change Setup**
  (§app.project-setup/start), **Queue Overview**, which opens the queue's own screen
(§app.merge-queue/explainer), and
  **Pause Queue** or
  **Resume Queue**. A setup branch that is proposed shows under the head as its proposal
  (§app.project-setup/proposal). Open Merge Thread is not in the head: it is only in the Merge
  thread card. While a
  review runs, **Review running · {branch} · Open** sits beside them (§app.merge-queue/chats). One
  summary line
  is always shown under it: the checks, the review and its model, and how it lands ("11 checks ·
  review on, Opus 5.5 · pushes to origin"; "opens pull requests on GitHub"). **Queue Settings**
  opens Settings at its Merge Queue tab, on this project (§app.merge-queue/settings). The queue is
  described as "One branch
  at a time, in the order approved: one that needs a fix lets the others pass, unless you landed it
  in strict order. Each is merged onto {target} in a separate copy and checked there; {target}
  then moves to exactly that commit."
- **The week**, under the summary line and above the Merge thread card: the readout of the last 7
  days (§app.merge-queue/health).
- **The Merge thread card**, under the head: the thread's state, a question waiting on the user,
  **Open Merge Thread** (the tab's only one) and **Start Fresh…**, or a line saying no thread runs
  now
  (§app.merge-queue/chats).
- **Paused**, when paused: the reason in plain words (by you; the target moved outside the queue;
  setup failed on the target itself, twice; the project folder has uncommitted edits; the reviewer
  failed twice; a landing in flight at a stop needs a look), the
  queue's own why, and Resume.
- **Frozen for a release**, while one holds the queue: "{target} is frozen for release {tag}" with
  "Other landings wait in line, and nothing is pushed, until the release is published or cancelled."
  and **Open Releases** (§app.release/tab). With nothing checking, the line reads "{n} waiting for
  release {tag}: they start once it's published or cancelled." or "Nothing being checked. A branch
  you land now waits for release {tag}."

Under them, the same whatever tab is chosen:

- **Checking now**: the branch, its commit and chat, "{target} {base} + this branch → testing
  {tip}",
  the current check ("check N of M") with a meter, when it started, how long it takes, how many
  checks the merge thread added, and **View Checks**. While a dry run runs, the card shows it in a
  landing's place, with **Stop Dry Run** (§app.merge-queue/dry-runs). While the queue's run or
  dry run is checking and the server holds the agents back (§app.load-priority/checks), the card
  says so in a muted line of its own under the landing's or the dry run's progress: "Agents may use
  at most K cores while this runs.", K being the cores the hold leaves the agents, three quarters
  of the agents' CPU limit, exactly ("21 cores" for 28, "7.5 cores" for 10, "0.75 cores" for 1).
  The hold is the server's one hold, so between two steps of its own run a queue may still show it
  while another project's step holds; a queue with nothing checking never does. With the limit off,
  or where it can't apply, no line shows. With nothing checking and no
  dry run running, the card says so in its place: "Nothing being checked", then what happens next
  (or the frozen line above while a release holds the queue). While a strict branch holds the line
  (§app.merge-queue/strict-order), with nothing checking, a **Holding** card stands there instead,
  with a **Strict order** chip: its chat and branch (tapping it opens that chat), what it waits for ("Back
  with its chat · try 1 of 3 · Integration failed", "Waiting for your decision · …"), "It runs
  next once it's fixed. {n} approved after it wait until it lands or you remove it." ("1 approved
  after it waits"), "Started holding {when}",
  and **Remove from Queue**, which frees the line at once, its toast naming the branch that starts
  next. An empty status tab's fact then reads "Holding for {branch}: {n} approved after it wait until it
  lands or you remove it."
- **Waiting**, a section that opens and closes. It starts closed each time the Merge Queue tab is
  opened or reloaded, a return from a run's page included, and the project page's **Refresh
  Project** and a page the browser restores from its back-forward cache close it too; switching
  between the status tabs, and the queue's own live updates, leave it as it is. Closed, it is one
  header line with the count and, when the queue has an estimate, when the last one should be done
  ("Waiting · 3 · the last one done in ~40 min"; while the line is held, "Waiting · 3 · holding for
  {branch}", with no estimate), set no louder than the tabs under it (their size
  and weight). With nothing in line it is a plain line reading "Waiting · 0": no toggle, nothing to
  open. Opened, it shows the entries in line order. Each entry shows its place
  as its state chip ("In line · 2"), its branch and commit, its chat, when it was approved and how
  (the Land button, or typed in its chat), its options (without review, without its specs, strict order), "starts
  in ~N min · takes ~N min" (while the line is held behind a strict branch approved before it,
  "starts once {branch} lands or you remove it" instead), newer commits not included, and **Remove
  from Queue**. An entry's order shows as a mark on its place line: "Strict order", or for a set
  (§app.merge-queue/land-set) "Any order · 3 together", or for a set in order "Strict order · In
  order · 2 of 3": a strict entry, one of a set in order included, shows "Strict order" wherever it
  is listed, at all times while it stands. A release's own
  entry reads **Release** as its chip; while a release holds the queue, the other entries show no
  estimate and say why they wait. While the merge thread holds new starts
  (§app.merge-queue/empty), each waiting entry says "Waiting: Sova is restarting" instead. While a
  dry run runs, the header says its entries start once it ends, and the estimates count its
  remaining time (§app.merge-queue/dry-runs); an entry whose dry run comes first reads "Approved ·
  dry run first" as its chip.

**The status tabs.** Under Waiting, a strip of tabs, in this order: **Ready to land**, **Needs
you**, **With its chat**, **Waiting on GitHub** (or **Waiting on GitLab**, or **Waiting on the host** for a project that
only pushes its branches; only on a project that lands on its host, or while an entry still waits
on one, §app.merge-queue/requests), **Held**, **Landed**, **Dry runs** (§app.merge-queue/dry-runs) and
**Queue chats**. One tab shows at a time, under the strip; **Ready to land** is chosen
first. Each tab shows exactly the rows its section showed before the tabs (Ready to land was "Ready
to land, not approved", Landed was "Recent", Queue chats was "History"), with the same contents and
actions, nothing more and nothing fewer. A tab with nothing in it stays in the strip and, when
chosen, says in one line what the queue is doing now, then what will show there ("The queue is
idle. A branch shows here when it needs your decision."; the words: §design.copy-deck/merge-queue).
The fact is the queue's live state: "The queue is idle.", "1 being checked.", "1 being checked,
{n} waiting.", "1 dry run running.", "1 dry run running, {n} waiting.", "{n} waiting.", "The queue is
paused." or "The queue is paused with {n} waiting."
An empty tab's panel can be reached with the keyboard (Tab from the strip focuses it, with the focus
ring), so its line is read; a panel with rows is reached through its rows' own controls. Each tab's label carries its count ("Needs you ·
2"), but for Landed and Dry runs, which have none; Needs you's counts its rows, the broken-check rows included
and the rows waiting for the merge thread's ruling left out, and is in the warn colour while it is above 0. Landed shows the newest 20 until Show Older (§app.merge-queue/health); Dry runs shows at most the newest 20.

**The tab is in the address.** The chosen tab is part of the page's address, so a reload, Back and
Forward, and a link copied from the page keep it: Ready to land is the plain
`#/projects/<pid>/merge-queue`, and each other tab adds its word (`…/merge-queue/needs-you`,
`with-its-chat`, `waiting-on-host`, `held`, `landed`, `dry-runs`, `queue-chats`). A run opened from a tab keeps the tab
in its address (`…/merge-queue/needs-you/<run>`; from Ready to land, `…/merge-queue/<run>`), and
its **Back to Queue** returns there. Coming back from a run's page (Back to Queue, the path's
"Merge queue" or the browser's Back) scrolls the page so the tab strip is at its top, where the
rows the run was opened from are; any other visit opens at the top of the page. Opening the Merge
Queue tab from anywhere else (the project page's tab strip, the project card, the landing bar's
Queue, a chat's View Merge Queue) opens **Ready to land**, but for a branch waiting for you: the
landing bar's Queue while its card is about a waiting branch, and the bar's line for a waiting
branch that has no run (§app.merge-queue/landing-bar-detail), open **Needs you**. A waiting branch's
run page whose address names no tab leads back to Needs you (below). An address naming a tab the project
doesn't show (Waiting on GitHub on a project that lands locally) shows Ready to land. A typed or
pasted `…/merge-queue/ready` (and `…/merge-queue/ready/<run>`) opens Ready to land (or that run),
and the address is put back as the plain one in place, adding no history entry.

**Switching tabs never moves the strip.** Picking a tab whose rows are shorter than the one shown
leaves the strip where it was on the page: the panel keeps at least the tallest height it has had
since the tab was opened.

**On narrow room** (below), the strip keeps every tab on one line and scrolls sideways, fading at an
edge while tabs are hidden past it, as every tab strip does (§design/deviations); the tab chosen is
scrolled into view, clear of that fade.

Where retirement is off (§chat.worktrees/retirement), its sentence shows once, above the strip or, on a
project the queue doesn't serve, above Held and Retired, for every reason (a custom agent directory, a test
copy, the real install not switched on with `SOVA_RETIRE=on`, `SOVA_RETIRE=off`, or a server that can't tell) and even with no
rows. While it is off, Held lists no rows, no waiting line and no lock line, the tab and the queue's status
count none held or waiting, and none of it reads retirement's working record; the Retired list and its
Restore still read the ledger of removals. Remove on a Worktrees row
(§chat.worktrees/pane) is only for the custom agent directory and the real install switched off by default; the
other reasons (a test copy, `SOVA_RETIRE=off`, a server that can't tell) offer nothing.

The tabs' rows:

- **Ready to land**: the project's worktree branches with something left to land
  (§chat.worktrees/nothing-left), a clean tree, none of the queue's scratch copies
  (§app.merge-queue/resolve-copy), none of the branches Sova cuts for its own work, by their exact
  shape (`sova/conform-<6 hex>-a` or `-b`, `sova/settings-<YYYYMMDD-HHMM>`,
  `sova/release-revert-rl_…`; any other `sova/…` branch, a coding session's `sova/<name>-<6 hex>`
  included, is listed like any other, §app.project-overseer/coding-worktrees), a head that isn't a temporary commit, and no standing approval (in
  line, checking, with its chat or waiting for the user) and no landing at that commit (a row with only
  drafts left is listed whatever its head's subject says, and though it landed at that commit; a branch removed from the queue shows here again;
  the list is read at most every 15 seconds, so that row may take that long to appear). Land on a
  row whose chip says it is blocked for something its chat can fix approves it as **Approved ·
  waiting for a fix** (§app.merge-queue/approve). A setup branch's row also shows its dry run state
  for its head, its why and its actions: Run Dry Run, Stop Dry Run, or Fix with Fix in New Chat
  (§app.merge-queue/dry-runs, §app.merge-queue/fix).
  Each shows its chat and branch, then its chip, commit and "{n} commits ahead · +{a} −{d} ·
  {when}",
  and **Land** with the same menu as the modal's (Land in Strict Order, Land Without Review, Land
  Without Its Specs…, then, last after a separator, Discard Branch…, §app.merge-queue/discard-branch); every Ready to
  land row shows the ▾, one with only drafts left included.
  {when} is when the branch last changed, its head commit's committer date, said relative to now
  ("2h ago", "yesterday", "3d ago", then the day, "Nov 2", after a week), with the full date and
  time
  as its hover and for a screen reader. The chip is the readiness reading
  (§chat.worktrees/readiness)
  that the row's chat holds for the branch's worktree (a worker's chat: its own, then its top
  chat's),
  with its reason as its hover: **Ready to land** (success, the only green chip), **Not marked done**
  (neutral: its code facts hold but its chat hasn't marked it done, §chat.worktrees/ready-to-land;
  Ready to merge and Waiting for your OK no longer appear here), **Marked done · can't land yet**
  (warn) and **Marked done · checking its docs** (info) for a marked branch something still holds
  (§chat.worktrees/marked-held), never In progress or Not marked done for it, **Landing specs** (info, or warn when it can't land them), **In progress** (neutral),
  **Conflicts with {target}** or **Stale** (warn), **Drafts to land** (info). A branch
  with
  no known chat shows a neutral **No chat**; one whose chat holds no reading of it (the chat works
  in
  it without tracking it, or isn't among the chats Sova lists) a neutral **No reading**. The chip
  reports the branch's true state and the list doesn't wait on it. This list is wider than Ready
  (§chat.worktrees/ready-to-land): a row of real work stays on it, with Land and its menu, whatever the
  chip says, and only having nothing left takes a branch off it and out of every count that reads it. A
  row with only drafts left says "{n} spec drafts" where the commits would be, and its menu has no Land
  Without Its Specs….
  Under its facts each row of real work shows the chat's say-so and the code facts apart, as the
  Worktrees rows do (§chat.composer/worktrees-control): "Chat: marked done at {sha7}" or "Chat: not
  marked done", "Not checked: {line}" when the mark carries one, the Code line, the one "Not ready:
  …" line when it isn't Ready to land (for a marked, held one, what holds it as a sentence), the
  caution line of the chat's failing check reading where it holds nothing (§chat.worktrees/check-caution),
  which Land's confirm repeats, and the quiet note of the chat's other work.
  **Marked first.** The list shows the branches whose chat marked them done first, with no heading
  (those that read Ready to land, then the marked ones something still holds up), then the rest
  under a list-group heading, **Not marked done**, with its count; each part keeps the list's order. With none unmarked the heading doesn't show. The tab's count still counts every
  row.
  Land here asks once as the modal's does, its confirmation right-aligned under the row
  (§chat.composer/land-confirm), and only Land {n} Commits queues the branch. Its toast says what the
  queue did with it, as Needs you's does: queued and its place in line, or approved and waiting for a
  fix, and why (§design.copy-deck/merge-queue).
  Land there names no chat: the queue records the branch's owner by the same rule the row shows
  (§app.merge-queue/owner), so the chat the row shows is the one the queue records and tells.
- **Needs you**: entries waiting for the user's decision (§app.merge-queue/needs-user), in full
  words, each with Remove from Queue. No row here has a text box: a decision answered in words
  links to the branch's chat, where the user answers in its message box (§chat.merge-queue/decision).
  Once an answer goes through, a toast (and the screen reader) says what the queue did, read from
  the entry it answered with (§design.copy-deck/merge-queue): after Land, that it is queued and its
  place in line, or that it is approved and waits for a fix, and why; a refusal shows under the row.
  The rows:
  - **Behaviour differs · waiting for you**, with the target's side, the branch's side, the merge
    thread's question and proposal, Accept when it proposed a resolution, and **Answer in Chat**;
  - **Needs you · {branch}**, a question the merge thread or the chat raised, with its choices
    ("Choices: a · b"), "The merge queue's note to the chat isn't sent yet: it goes with your
    answer." and **Answer in Chat** ("can't be settled without you" when it came from a chat's "Can't",
    with **Check Again** beside it, §app.merge-queue/needs-user);
  - **Can't tell whose failure · waiting for you**, with the check that failed on both sides, its
    log, Land Anyway, Try Again and Fix in New Chat (§app.merge-queue/blame, §app.merge-queue/fix); a
    dry run that can't tell waits here the same way, and so does a Land's dry run that fails on
    {target} too, as **Dry run failed · waiting for you**, saying its failure once ("Fails on
    {target} too: not this branch's"), with Fix and Run Dry Run Again beside it, and Fix in New Chat
    and Land Anyway in Fix's ▾ menu (§app.project-setup/trial);
  - **Waiting for the merge thread**, a Can't tell whose failure the merge thread is still ruling on
    (§app.merge-queue/needs-user), with its line, See Why, Review Changes and Remove from Queue only;
    it isn't counted in the tab's label;
  - **Out of tries**, with the reason and Fix in Land's place, Land in its menu after Fix in New Chat
    (§app.merge-queue/tries, §app.merge-queue/fix);
  - **A fix needs your OK**, a fix on top of your own work or too wide, with Land
    (§app.merge-queue/standing-approval);
  - **Drafts changed since you approved**, with Land and Remove from Queue;
  - **Private names**, a hit of the Private names and secrets step, with **Allow**, **Send Back** and
    **Ask the Merge Thread**, answered on the queue as on the run's step and the chat's card
    (§app.merge-queue/names-step, §chat.merge-queue/decision); Ask the Merge Thread opens the merge
    thread. A button the row doesn't recognize shows an error and sends nothing, never a Land;
  - **Review the request**, a request's words waiting for you before it goes to the host, with
    Review Request (§app.merge-queue/requests);
  - a **Conflict** while it is being judged;
  - and, at the top, before the entries and apart from them, one row per test check broken on the
    target (§app.merge-queue/blame), which counts in the tab's label even with no entry: a **Broken
    on {target}** chip and when it was first found, "{check} is broken on {target}: no test ran
    ({first line})", "Every branch skips it until it's fixed, and lands without it.", **Fix in New Chat**, which starts
    a chat to fix it on a new branch from {target} (§app.merge-queue/fix), and **View the Log**, which
    opens the run that found it.
    It asks nothing and holds nothing up.
- **With its chat**: entries whose standing approval stands while their chat fixes something
  (§app.merge-queue/standing-approval), and branches **Approved · waiting for a fix**
  (§app.merge-queue/approve), each with its state in the card's words ("Back with the chat · try 2
  of 3 · Unit tests failed", "Waiting for the merge thread", "Paused: you stopped the chat"), **See
  Why** and **Remove from Queue**, with **Check Again** while its chat's Can't waits for the merge thread
  (§app.merge-queue/needs-user),
  and never Land, a re-land or a send-back button. The row reads "Your Land stands: it goes back in
  line by itself once its chat's fix is checked." A strict entry's row here or in Needs you adds
  "Holding: {n} approved after it wait" while entries wait behind it, after its "Strict order" mark
  (§app.merge-queue/strict-order). An entry leaves this list once it goes back in
  line, lands, waits for the user (it moves to Needs you), is removed, or its branch is deleted or
  its worktree folder removed.
- **Waiting on GitHub** (or GitLab): entries whose request is open, each with its request and its
  host state in the request's words (§app.merge-queue/requests), its chat as a link, **Open on
  GitHub** (or GitLab), and **Land Again** where it applies; host checks failing, changes requested
  and conflicts read "Back with the chat" while its chat fixes them (§app.merge-queue/requests).
  Opening the Merge Queue tab checks them on the host.
- **Held**: worktrees retirement can't take (§chat.worktrees/retirement), each with its chat as the
  other rows name it, its branch, and its reason in a sentence: "2 spec drafts not proved landed", "3
  uncommitted files: a.ts and 2 more", "A process is running in it: {command} ({pid}).". A row has no
  action: a branch held for its drafts also has its row under Ready to land, with Land, which lands
  just the drafts. Under the rows, a line counts those that only wait, with their reasons as its hover and
  for a screen reader: "{n} more waiting until quiet". They leave by themselves. If cleanup can't
  start for this project because its lock looks taken, the tab leads with one line saying so; it isn't a
  row and isn't counted. Branches a queue chat made never show here.
- **Landed**: the queue's health summary on top, then landings, each with a **Landed** chip,
  "Landed as {sha} · {when} · pushed" (or "not
  pushed: {why}"), "No checks
  declared" when so, every note, and **View Checks**; under the newest 20, **Show Older**, and a
  search by branch (§app.merge-queue/health). A request the host merged has, in place of
  Landed, a **Merged on GitHub** (or **Merged on GitLab**) chip, then "as {sha} · {when}", and never
  says pushed or not pushed; a pushed branch reads "Pushed {branch} at {sha}". Under the landings, in this
  same tab, the **Retired · {n}** list: branches that retired, newest first by date, the newest 20 and
  then **Show All**, each only its branch, "Retired {when}", whether its branch was kept or deleted where the ledger knows, and
  **Restore** where a last commit is pinned, which puts its folder back at its old place and the branch
  back at that commit, or leaves a branch still there as it stands (§chat.worktrees/retirement). A refusal shows under the row. A branch that came back, by Restore or
  a message, leaves the list and every count. If it retires again only the newest entry shows Restore;
  the older commit stays pinned with no row. Branches a queue chat made never show here.
- **Queue chats**: every chat the queue has had for the project, each opening its chat,
  with **Clear** and **Clear All…** (§app.merge-queue/chats). Each run's row in Checking now, Needs
  you, With its chat and Landed also shows its review with **Open Reviewer Chat**.

**Every row's chat.** Every row of Checking now, Waiting, Needs you, With its chat, Landed and Ready to
land names its chat by title: a row in the line or landed names the chat its entry recorded; a
Ready row names the branch's owner (§app.merge-queue/owner). The row's top line is that chat's
title first, then the branch name in small mono, then an "archived" tag when the chat is archived;
its second line is its state chip, its short commit and "{n} commits ahead · +{a} −{d}" (or the
row's own facts; a Ready row's end with " · {when}", above); its branch summary sits under that
(§app.merge-queue/branch-summary). A row
names no worktree folder and carries no "Chat" label. A click or tap anywhere on the row
outside its buttons, links and menus opens that chat; a click with a modifier key, or one that ends
a text selection, does nothing. The chat's title is also a real link to it, so it opens in a new
tab too, and it is never wrapped around the row's buttons. The chat opens whatever form its
recorded id takes (the link reaches the chat, never an empty "not found" view). An archived chat
still opens, with its "archived" tag. A row with no known chat leads with "No chat found for this
worktree" in place of the title, opens nothing when tapped, and keeps its buttons. A row whose chat
is a worker
never uses the worker's first message (its instructions) as a title: it reads "Worker {name} of
“{chat title}”" ("Worker of “…”" with no name), naming and linking the chat that runs it, up to the
top chat when workers run workers; when no such chat is known it reads "A worker's chat" and links
the worker. The run page names it the same way.

**Review Changes on every row.** Every row of those sections has **Review Changes**, which opens
the changes viewer (§chat.changes/viewer) over the tab: a dialog, a full-height sheet on a phone,
closed with Close, Esc or the scrim, focus back on the button. It needs no chat, so a row with no
known chat has it too; when the row's chat is known, its turns become the viewer's steps, else the
viewer shows the files alone. What it compares, read by the server from the queue's own records
(§chat.changes/endpoint):
- **Ready to land**: the branch as it is now against its merge-base with the target it lands on;
  uncommitted files in its worktree, if any appeared since the row was listed, are included and
  marked as uncommitted;
- **Checking now, Waiting, Needs you and With its chat**: the commit that was approved (with any
  checked fix since, §app.merge-queue/standing-approval), never a newer
  one on the branch, against its merge-base with the target;
- **Landed**: what that landing brought in, from the target before it to the landed commit.

**Its layout follows the queue's own room**, the width the project page gives the tab, never the
screen's: a phone, the Fold with the sidebar open and a narrow window read alike, and opening or
closing the sidebar can change it.
- **Under about 600px of room** the tab loses its outer card frame, and the strip, the Merge thread
  card, Checking now, Waiting, the tabs' lists and the run page's cards run edge to edge, split by hairlines, with
  12px side padding. Banners stay boxed, their button under their words. Each row stacks: the
  chat's title and the branch, wrapping anywhere; a facts line led by the state chip, then the
  commit and "{n} commits ahead · +{a} −{d}" (or the row's own facts), wrapping; the summary's
  bullets, wrapping; and the row's actions
  (Review Changes, Land ▾ or the row's other actions) on their own line under it, Review Changes at
  the line's left and the row's other actions at its right, each button the same size as with room.
  A card's head (Checking now, the Merge thread, Queue chats) puts its buttons on their own line
  under its title. Nothing scrolls sideways at 360px but the strip of status tabs, which keeps its
  tabs on one line and scrolls by itself, never the page.
- **With room**, every row of the tab alike (Checking now, Waiting, Ready to land, Needs you, With its
  chat, Held, Landed and Queue chats) puts its actions in a column at its top right,
  each button at its own width; an open Land confirmation spans the row, at its right. A card's head
  keeps its title and its buttons on one line.

Where a row's actions sit is decided by the room alone, never by how long the row's words are.
**Buttons**: every group of buttons on the tab, the run page and the Merge thread card has one even
gap between buttons and holds them on one centre line, wrapping as a group; a borderless button that
starts a line lines up with the words above it. On a touch screen the head's, the Merge thread
card's, banners', Queue chats' and the run page's buttons are 44px tall; a row's own actions keep
Land's size. Nothing is offered only on hover.

**The run page** (`…/merge-queue/<run>`) shows:
- its path, "Merge queue › {branch}" (a dry run's adds "· Dry run" and says a dry run's words,
  §app.merge-queue/dry-runs), led by a back arrow named **Back to Queue** that opens the
  tab on the status tab the run was opened from (44px square on a touch screen); while the run's
  entry waits for you and the address names no tab, the back arrow and the path's "Merge queue"
  both open **Needs you**;
- the branch and its verdict, the base, the branch's commit and the tested commit, when it started
  and how long it took, its chat, and how it was approved;
- one action row: **View Logs** (outlined, opening full width below the row: every step's log, in
  order, from the copy's first line) and **Open Merge Thread** (borderless), on one line at every
  width; Back to Queue is the path's arrow, never a third action;
- its review, when it has one: each attempt's reviewer chat, as on the rows
  (§app.merge-queue/chats);
- its plan, each step with what happened to it, planned against actual, and the run's inputs'
  fingerprint, what it ran with and whether it reused anything (§app.merge-queue/plan,
  §app.merge-queue/clean-run); "This branch changed its own rules" or "… its own review" when it did
  (§app.merge-queue/rules, §app.merge-queue/review); and its **Activity** list
  (§app.merge-queue/activity);
- "Nothing has merged from this run. {target} moves only once every check passes." while it runs,
  waits or conflicts, except on a run whose owner can't be told, where its own banner says it once;
- a verdict in plain words: the branch broke a check (back with its chat, its try count); the merge
  thread's resolution failed one (the branch not blamed), then where its entry stands now: it waits
  for your answer (in the block below, said only on the run page that shows that block; on an older
  run, at its newest run, with a link to that run's page opened from Needs you), its place in line, waiting for a fix, back with its chat,
  checking, landed, or taken off the queue since, and nothing when the queue no longer lists it;
  never "It comes back to you"; red on the
  target too, or flaky (noted, not blocking); can't tell
  whose failure it is ("Can't tell whose failure · waiting for you", with the checks that failed
  on both sides, "Nobody is blamed. Land Anyway lands the commit it tested; Try Again checks it
  afresh.", its answers in the decision block below); a test check broken on the target (a warning banner per
  such check, "{check} is broken on {target}: no test ran ({first line})", with "Skipped for this
  branch; it doesn't block. Every branch skips it until it's fixed on {target}.", with **Fix in New
  Chat** (§app.merge-queue/fix), beside the run's own verdict, §app.merge-queue/blame); stopped at a
  step, not the branch's fault (retried once, then paused, no chat told); stopped before it
  finished (nothing blamed); or passed, the target moved to exactly the tested commit;
- under the verdict, while the run's entry waits for you at this run (any decision, and the waiting
  states from before decisions; never while the merge thread is still ruling on whose failure it
  is): a **Waiting for you** block with the Needs you row's own parts, its decision's chip, its
  question ("can't be settled without you" when it came from a chat's Can't), its choices, the held
  note's line, both sides and the proposal, its answers (Accept, Land Anyway, Try Again, Land, Allow,
  Send Back, Ask the Merge Thread, as it offers), **Answer in Chat** for one answered in words, and
  **Remove from Queue** last, acting and saying what the queue did as they do there;
- for a red run, a "Whose failure is it?" block (machine or setup, already failing on the target,
  flaky), drawn from the reruns (§app.merge-queue/blame);
- **Checks and why**, its legend under the title: every step with its tag and reason, its failures,
  time and counts, and its log. Each row reads, in this order: its status mark, its name (its tag,
  such as **Required**, held to the name's last word: only the name wraps, and the tag drops under
  it
  only when that word and the tag can't share a line at all) with its
  description under it (the test counts there too, "11496 passed · 5 skipped", a failed count in
  red; a check that reused passes says so, "412 ran, 568 already passed on identical code (28
  re-checked)", and its **Log** lists the reused files with the run each came from,
  §app.merge-queue/checks), its time in a fixed column aligned right, then **Log**, in the same
  place on every row. A
  description shows at most 2 lines and ends in "…" when cut; a path in it that starts at the home
  folder shows it as `~/` (only where the path starts, never the same folder inside another path),
  and a commit is in mono. The marks: a check for passed, a cross for failed, a clock for running, a
  dash for skipped (or setup unchanged since the last run), an empty ring for waiting. A running
  check's time counts up from its start; a waiting or skipped one shows no time, and a skipped one
  no
  "0 passed".

**Open logs stay open.** A log opened on the run page (a check's **Log**, or View Logs) stays open
until the user closes it. Re-reading the run (every 3 s while it runs, and on each queue change)
never closes it, and never moves the keyboard focus or the log's scroll. The open log of a check
still running follows it: it is read again about every 3 s and stops updating once the check ends.
Whether it follows its bottom is decided when it is opened, not when the page loaded: a check that
was waiting when the page loaded and is running when its log is opened follows. A log short enough
to fit its panel counts as at its bottom, and keeps following as it grows past it. Scrolling up
stops following; scrolling back to the end resumes it.

Every action here is a catalogue command: Land, Remove from Queue,
Pause, Resume, Turn On (§app.merge-queue/switch), Accept, Land Anyway, Try Again, Start Fresh, Clear, Clear All, Run Dry Run, Run Dry
Run Again and Stop Dry Run over the merge verbs (§app.project-services/merge-verbs), Fix and Fix in
New Chat (§app.merge-queue/fix), Update Local Main, Publish and a
branch summary's Try Again over the queue's own routes, which the merge thread can't call, and
Restore over `session.worktree.restore` (§app.session-commands/sessions-sweep). Queue
Settings and Open on GitHub only
open a place. The view follows the queue live,
from the session feed's merge-queue frames, at desktop and phone widths. Each frame is the
project's whole view, sent only when it says something the last one sent didn't: a view read again
with nothing changed but its read time isn't sent. The same frames, every
served
project's, also drive the sidebar's landing bar, which answers a waiting decision in place after one
confirmation and opens this tab only through its links (§app.merge-queue/landing-bar,
§app.merge-queue/landing-bar-detail).

## §app.merge-queue/dry-runs — Dry runs, shown wherever the branch and the queue show

A dry run (§app.project-setup/trial) is about one branch but holds the whole queue while it runs, so
it shows both where the branch shows and where the queue shows, always with what it is and why.

**One vocabulary.** A setup branch's dry run state for its **newest commit** is one of these chips,
each with its line, the same on every screen below (the words: §design.copy-deck/merge-queue):
- **Needs a dry run** (info): no dry run of the head yet, "Needs a dry run: {why}" ({why} the
  branch's setup change, §app.project-setup/trial: "Needs a dry run: adds the merge check Playbook
  tests");
- **Approved · dry run first** (info): the user's Land stands and its dry run waits its turn, with its
  place ("Approved · dry run first · 2nd") and "Your Land stands: it lands by itself once its dry run
  passes.";
- **Dry run waiting** (info): the operator's Run Dry Run waits for the merge copy and starts by
  itself once it is free, "Dry run waiting · starts after {what holds the copy}" ("the landing of
  {branch}", "the dry run of {branch}", "release {tag}"), never refused as busy
  (§app.project-setup/trial);
- **Dry run running** (accent, as Checking): "Dry run running · check {N} of {M}: {why}";
- **Dry run passed** (success): "Dry run passed at {sha7}", then the branch reads as any other;
- **Dry run failed** (error): the failure line (§app.merge-queue/fix), naming the failing check and
  tests, the commit and whose failure it is; one that also fails on the target reads "Fails on
  {target} too: not this branch's" and waits for the user (§app.project-setup/trial);
- **Dry run stopped** (warn): "Dry run stopped by you" ("by {chat}", "by a Sova restart", "by a newer
  dry run"; a plain "Dry run stopped" when nothing recorded who, never "by you" when nobody pressed
  Stop), then "Run it again.", never "fix it";
- **Dry run couldn't run** (warn): "Dry run couldn't run: {why}. That's the machine, not this branch:
  run it again.";
- **Can't tell whose failure** (warn), with its answers (§app.project-setup/trial).

A dry run of an older commit is never shown as the branch's current one (§chat.worktrees/newest-commit).

**What it is, beside every one.** Every dry-run chip and line carries one plain sentence, "A dry run
checks the merge checks this branch adds or changes before they judge every branch after it.", and a
**What's a dry run?** link that opens the explainer (§app.merge-queue/dry-run-explainer).

**On the Merge Queue tab** (§app.merge-queue/view):
- **Checking now** shows a running dry run in place of a landing, never "Nothing being checked" while
  one runs: a **Dry run** chip, its chat and branch, "{branch} at {sha} · started by {who}" ({who}:
  "you", "your Land", its chat's title), its why ("Needed: {why}", as the Dry runs tab and the landing
  bar say it), "Runs this branch's new or changed checks on its own
  commit. Nothing lands from a dry run; landings wait until it ends.", what it runs ("Runs {n} of {m}
  checks: the ones this branch adds or changes.", or "Runs the setup steps only: it changes no
  check."), the current check ("check N of
  M") with a meter, when it started and how long it should take, **View Checks** and **Stop Dry Run**.
- **Waiting** counts the dry run's remaining time in its estimates, and while one runs says its
  entries start once it ends ("Waiting · 2 · they start once the dry run ends"). An entry approved
  with a dry run first shows "Approved · dry run first" as its chip, in line order; a dry run the
  operator's Run Dry Run left waiting shows there too, in line order, with its **Dry run waiting**
  chip and line, its chat and branch, and **Stop Dry Run**.
- An empty status tab's live fact names it: "1 dry run running." or "1 dry run running, {n} waiting."
- The **Dry runs** tab, between Landed and Queue chats, lists the project's newest 20 dry runs, newest
  first, the running one at the top: each with its chat and branch, its commit, who started it, its
  result chip, when it ran and how long it took ("2h ago · took 4 min"), its why, and **View Checks**;
  a running one also **Stop Dry Run**. Like Landed, its label has no count. Empty: "{fact} Each dry
  run shows here."
- The branch's **Ready to land** row shows its chip and line, with the actions below, and one state
  chip only: the dry run's, unless it passed, then the chat's readiness chip.

**On the branch's rows**: the Ready to land tab, the composer's worktrees control and its modal
(§chat.composer/worktrees-control) and the session pane's Worktrees section (§chat.worktrees/pane)
show the same chip and line, its sentence and link, and its actions:
- Needs a dry run, Dry run stopped and Dry run couldn't run: **Land** (which runs the dry run first,
  §app.project-setup/land-gate) and, beside it, **Run Dry Run** (**Run Dry Run Again** after one ran);
- Dry run waiting or running: **Stop Dry Run** (cancelling a waiting one), and Land (which waits
  for it);
- Dry run failed, the branch's own: **Fix** in Land's place, its ▾ menu leading with **Fix in New
  Chat**, then Run Dry Run Again and Land (§app.merge-queue/fix); failing on the target too, or Can't
  tell whose failure: Fix with **Run Dry Run Again** beside it, and in the ▾ menu Fix in New Chat,
  Land, and **Land Anyway** where a Land stands on it;
- Dry run passed: Land, as on any branch.

**The landing bar** reads a running dry run as its running state (§app.merge-queue/landing-bar-states):
"Dry run · {branch}".

**The run page** of a dry run (`…/merge-queue/<run>`, `…/merge-queue/dry-runs/<run>` when opened from
the Dry runs tab, whose Back to Queue returns there) says **Dry run** in its head chip and path ("Merge
queue › {branch} · Dry run"), who started it and why it was needed, and "Nothing lands from a dry run."
in place of the landing's "Nothing has merged from this run" line; **Stop Dry Run** while it runs. Its
verdicts are a dry run's: "Dry run passed. {branch} at {sha} can land." ("… lands now: your Land
stands." when one does), the failure line (§app.merge-queue/fix) with Fix and Fix in New Chat, Can't
tell whose failure with its answers, stopped (by whom) or couldn't run (the machine's). Its **Checks
and why** lists every check, those it didn't run as **Not run (unchanged)**, and each it ran with the
landing's tags, time, counts and Log; a check rerun on the target shows that run too. Its legend is
the dry run's own: "Runs the checks this branch adds or changes; the rest show Not run (unchanged)."
It says the commit ran "on its own (not merged with {target})". Its Spec docs step shows before the
checks, as a landing's does: made, skipped with its reason, or failed with what doesn't fit.

**Run Dry Run, Run Dry Run Again and Stop Dry Run** are the operator's own click in Sova's page
(§app.access/your-click), refused to scripts, chats' tools and the Overseers with where to click; the
chat that started a dry run may stop it with the merge verb (§app.project-services/merge-verbs). Each
is a catalogue command (§app/commands). Run Dry Run while the copy is busy is never refused and
its button never disabled: the dry run waits its turn, its chip and line reading Dry run waiting,
and starts once the copy is free (§app.project-setup/trial); its toast says "Dry run of {branch}
waiting · starts after {what holds the copy}.", else "Started a dry run of {branch} at {sha7}.", from
every button and menu item that runs one. Stop Dry Run answers "Stopped the dry run of
{branch}.", and on a waiting one cancels it before it starts. Each screen follows the dry run live, from the session feed's merge-queue frames.

## §app.merge-queue/fix — Fix and Fix in New Chat on a held-up branch

When a failure holds a branch up at its newest commit, its row says so in plain words and offers to
fix it, rather than only to land it again.

**When.** A branch is held up by a failure when its dry run of the head failed, fails on the target
too, or can't tell whose failure it is (§app.project-setup/trial), or its landing waits as Out of tries or Can't tell whose
failure (§app.merge-queue/needs-user). Its row (on the Merge Queue tab, in the worktrees modal and in
the session pane) and its run page then show:
- **the failure line**: the failing check, its failing tests (up to three, then "+{n} more") or what
  it printed, the commit ("at {sha7}"), and whose it is: "This branch's change breaks it", "Fails on
  {target} too: not this branch's", or "Can't tell whose failure: it fails on {target} alone too";
- **Fix** where Land (or Run Dry Run Again) was, always the button, and in its ▾ menu **Fix in New
  Chat** first, then the actions Fix took the place of (Run Dry Run Again, Land), then the menu's
  usual items. A dry run that fails on a check the target also fails ("Fails on {target} too: not
  this branch's") stops and asks the user: Fix with Run Dry Run Again beside it, and Fix in New Chat
  and **Land Anyway** in the ▾ menu (§app.project-setup/trial). A Can't tell whose failure decision keeps its own Land Anyway and Try
  Again beside it.

**What Fix sends.** Fix sends the branch's own chat (§app.merge-queue/owner) the failure's whole
context, as the user's message: what ran (a dry run or a landing) and on which commit, the failing
check with its failing tests and their errors, where its logs are (the run page and each log's path),
whose failure it is by the comparison with the target, and the branches it holds up (the line waiting
behind it, the branches that skip a check broken on the target). It ends: "Explain what's wrong and
propose how to fix it, then stop and wait for my guidance. Don't change any files before I answer.
Until I answer, that holds over anything else this chat is told: no edits, no commits and no merges,
not even of the target." The chat does exactly that: it diagnoses, proposes and waits, editing,
committing and merging nothing until the user answers.
Fix opens the chat. It is refused, nothing sent, while that chat is working ("{chat} is working: wait
for its turn to end, then press Fix.") or open in a terminal ("{chat} is open in a terminal: Fix can't
send to it from here."), and on a branch with no known chat ("No chat works on this branch: use Fix
in New Chat."). A refused Fix is never a dead button: its refusal shows on hover and as a line under
the row on press. Fix in New Chat's menu line says where it works ("Starts a chat with the failure, on
a new branch from {target}." or "… on this branch."); the toasts are "Sent the failure to {chat}." and
"Started a chat to fix {check} on {branch}." ("… on a new branch from {target}.").

**Fix in New Chat** starts a fresh coding chat of the project with that same context as its first
message, ending the same way, and opens it: for a failure the target shares, or a check broken on the
target, on a new branch cut from the target's newest commit; for the branch's own failure, on this
branch, in its worktree, refused like Fix while the branch's chat there is working or open in a
terminal. It is also on the Needs you tab's **Broken on {target}** row and the run page's broken-check
banner (§app.merge-queue/broken-check), on a new branch from the target.

**Once fixed**, the row goes back by itself: a newer commit on the branch is read afresh (Needs a dry
run, or its landing state), so the button returns to Land or Run Dry Run Again; a dry run that passes
on Try Again ends the hold too. Nothing is landed or approved by Fix or Fix in New Chat. Both are the
operator's own click (§app.access/your-click) and catalogue commands (§app/commands).

## §app.merge-queue/dry-run-explainer — What's a dry run?

Every **What's a dry run?** link (§app.merge-queue/dry-runs) opens a short explainer over the screen:
a dialog with room, a bottom sheet on a phone, closed by Close, Escape or the scrim, focus back on the
link. In four short parts, in plain words (the words: §design.copy-deck/merge-queue):
- **what it is**: a run of the merge checks a branch adds or changes, on its exact commit, in the merge
  copy; nothing lands from it and nothing is saved;
- **why it differs from running the tests**: a landing is checked with {target}'s checks, never the
  branch's own, so a branch can't weaken the checks judging it; so a new or changed check never runs
  while its branch lands, and the dry run proves it works before it judges every branch after it.
  Running the tests checks the code; a dry run checks the checks;
- **which branches need one**: only those that change the project's pipeline settings (merge checks,
  release checks or playbook, deploy targets, or a service a merge check needs), and each new commit
  of one;
- **what it costs**: only the new or changed checks and the setup steps run, so it is usually short;
  it uses the one merge copy, so landings wait while it runs; Land runs it first, then lands by itself.

It ends with **Dry runs in the docs**, the same text as a docs page (§site.docs/dry-runs).

## §app.merge-queue/discard-branch — Discard Branch…: a branch you won't land, gone with its folder and chat

A branch you won't land goes, with everything on it, from the Land ▾ menu. **Discard Branch…** is
that menu's last item, after a separator, on every Ready to land row of the Merge Queue tab
(§app.merge-queue/view) and on a chat's Worktrees rows that offer Land, in the Worktrees modal
(§chat.composer/worktrees-control) and the session pane (§chat.worktrees/pane-queue), for a branch
of a project on the Projects list. Every such row shows the ▾, a Drafts to land row included, though
Discard Branch… may then be its only item.

- **Its line.** Opening the ▾ asks the server what would go (a dry run), and the item's line names
  only the parts it found: "Deletes the branch and its folder, and archives its chat." ("… archives
  its chats." for more than one), "Deletes the branch and its folder." (no chat, and until the dry
  run answers: no chat is promised before then), "Deletes the branch and archives its chat." (no
  folder) or "Deletes the branch.".
- **Disabled, with its reason** as its line, in these words: "Its chat is working."; "Its chat is
  open in a terminal."; "A chat in its folder is open in a terminal." (another chat working there);
  "A worker is running in its folder." (a worker of its chat, or another chat or worker running in
  its folder now);
  "A process is running in its folder: {command} ({pid})."; "It's in the merge queue." (any standing
  approval: queued, checking, with its chat, waiting for you); "That's the main checkout."; "That's
  the branch it lands into."; "Its branch is checked out in another folder too: {path}." (neither
  folder goes); "Its branch moved since you looked: look again." (its
  tip isn't the commit the row showed); "There's no such branch any more."; "The branch it lands
  into couldn't be read."; a read that failed says so ("A chat's file couldn't be read, so Sova
  can't tell whether one works in its folder.", or the folder's own unreadable reason). Only the
  chat that works in the branch's folder is asked about: a chat that made the branch from another
  folder holds nothing.
- **Only your click.** The route, `POST /api/merge-queue/projects/:project/discard-branch` (its dry
  run too, which lists a chat's files), answers only the person's own page on this machine. The
  Overseer, a chat, a script or terminal with the token, and an extension get 403, "Only the user
  discards a branch. Ask them to press Discard Branch… in the Land menu. Nothing was deleted.", and a
  peer "A branch is discarded only on the page of the computer it is on. Nothing was deleted." Its
  catalogue entry is `project.merge-queue.discard-branch` (effect `changes`, §app/commands); listing
  it opens it to no agent.

Pressing it opens its confirm, and only that confirm's Discard Branch deletes anything
(§app.merge-queue/discard-confirm).

## §app.merge-queue/discard-confirm — Discard Branch…'s confirm, and what it deletes

Discard Branch… (§app.merge-queue/discard-branch) asks first, listing what goes, and deletes in order.

- **The confirm**, in place of the row's actions as Land's is (§chat.composer/land-confirm): "Discard
  {branch}?", then what goes, from the dry run, in this order, each part left out when the branch has
  none of it: "{n} commits not on {target}" ("1 commit"); its uncommitted files, ignored files and
  nested repositories, each kind counted ("{n} uncommitted files", "{n} ignored files", "{n} nested
  repositories"), with Remove Anyway's exact listing of them under the list
  (§chat.worktrees/leftovers), or, with only rebuildable folders, "Rebuildable files: {first 3}, and
  {n} more"; "{n} spec drafts"; "Its folder, {path}" (the path in mono, `~` for home); and each chat
  archived with it: "Its chat, {title}, archived", then "A chat in its folder, {title}, archived" for
  each other one, and "This chat, archived" for the one whose Worktrees list you are in. A branch
  whose chat works in another folder adds "Its chat works in another folder, so it stays." Then,
  plainly, "No backup is kept: its {n} commits not on {target} can't be brought back." ("its commit
  not on {target} can't"), or "Every commit is already on {target}. No backup is kept." Under it
  **Cancel**, where focus starts, and **Discard Branch** (destructive). Escape or Cancel closes it,
  deleting nothing, and puts focus back on the ▾. While the dry run runs it reads "Checking what
  goes…"; when it can't go, the reason stands in the list's place and Discard Branch is disabled.
- **On Discard Branch** Sova reads everything again under the repository's cleanup lock (a cleanup
  pass running refuses: "A cleanup of this repository is running: try again in a moment."), and a
  reason found now refuses, deleting nothing, with the reason under the row. When the folder's files
  differ from the listing you saw, nothing is deleted and the confirm asks again, "Its files changed
  since you looked. Nothing was deleted. This is what goes now.", over the new list; a chat newly
  in the folder in between does the same ("A chat started working in its folder since you looked.
  Nothing was deleted. This is what goes now."), so no chat is archived that the confirm didn't
  name. Then, each step only once the one before it went:
  1. **Its folder**, holding only the files you saw listed, removed as Remove Anyway removes one
     (its one `--force`, §chat.worktrees/leftovers), else plainly; a folder already gone that git
     still lists has that one record dropped by name.
  2. **Its branch**, deleted at exactly the tip you saw, never another, with **no backup**: no
     pinned commit, no Retired row and no restore, whatever the project's Delete branches setting
     says (§chat.worktrees/cleanup); its branch settings go with it.
  3. **Its chats archived**, as Archive does: the branch's chat when it works in the branch's folder,
     and every other idle chat working in that folder or a folder inside it (never a folder that
     only begins with its name; main chats only: no workers, none of the queue's own), each named in
     the confirm. A chat that works in another folder stays. A chat that
     can't be archived is closed, since its folder is gone.

  Done, a toast (and the screen reader) says "Discarded {branch}. Its chat is archived." ("Its {n}
  chats are archived.", or only "Discarded {branch}." when none was), and the row leaves the list,
  which is read again at once. A stop part way says what went and what stayed, on the row and in a
  toast, "Discard of {branch} stopped. {what was done}. {what stayed} stayed: {why}." ("Removed its
  folder. The branch and its chat stayed: Git kept the branch: …"; "Nothing was discarded. …" when
  nothing went), naming only parts the branch had; the row keeps that line until the page reloads.

## §app.merge-queue/run-logs — Run logs: packed as they age, cleaned only by you

Each run keeps its step logs in its folder on this computer. Sova packs a finished run's logs on its
own and never deletes them: once a run ended at least a day ago, each step log (and its counts
file) is gzipped in place; the run's record (`run.json`) and its small records stay as they are,
its landed-drafts receipt (`docs-landed.json`) included, and a run's record is never deleted, by
the sweep or by Clean Logs. A run in use is never touched: the queue's current run, a run an entry
still checking, still open or sent back and still waiting on its chat names, a run whose record says
it is running, and one with no recorded end. A sent-back entry that is done for good, by the same
rule as the history's (§app.merge-queue/history: a newer attempt replaced it, its branch landed, or
its branch or worktree folder is gone), no longer holds its runs in use: they are packed and
cleanable like any other finished run's. The sweep runs 1 minute after the queue starts, then
hourly, one at a time; each pass first asks git about the sent-back entries (§app.merge-queue/history).

**A run's drafts copy goes when the run ends.** The copy of the branch's spec drafts a run takes
into its folder at its start (read only during the run, §app.merge-queue/run) is deleted as the run
ends, whatever its result; nothing packs it. A later run of the same entry copies the drafts afresh.
A copy still on disk (a run a stop cut short, or a folder from before this rule), with any archive
an older sweep packed it into, goes at the next sweep once its run has ended and isn't checking,
whatever its age and even when an open entry names the run. Only the receipt of what the run landed
stays.

- **A packed log opens as before**: `merge.logs` and the run page's logs (§app.merge-queue/view)
  read it the same way, its tail and line count included.
- **Run logs, in the current merge thread's chat only.** The chat that is the project's current
  merge thread, and no other (an earlier thread's chat, a peer's session), shows a `Run logs` chip
  with the size in mono in its head, in the full chat head and the workspace pane head alike (the
  label hides on a narrow pane; its accessible name still reads "Run logs {size}" there). It opens a popover: "{size} in {n} runs, {m} packed." and "A
  finished run's logs are packed a day after it ends. Nothing is deleted unless you clean.", with
  `Clean Logs…` (destructive; disabled, with the reason, when nothing is cleanable).
- **Clean Logs** confirms first: "Deletes the logs of {n} runs ({size}). The newest 10 runs, the run
  checking now, and the runs of entries still open or sent back to fix keep theirs. Every run keeps
  its record, verdict, and steps." (`Clean Logs`, `Cancel`). The confirmation replaces the
  popover's first step in place, by mouse or keyboard, and focus moves to its `Cancel`. `Cancel` goes back to the first step with focus on
  `Clean Logs…`; Escape closes the popover from either step and gives focus back to the chip; focus
  moving outside the chip and its popover closes it, and a click on the popover's own text (not a
  button) keeps it open at the step it shows. It takes from each cleanable run (a
  finished run older than the newest 10, not checking, named by no entry still open or sent back and
  still waiting on its chat) everything in its folder but `run.json`, `changed.txt` and
  `docs-landed.json`: step logs, any drafts copy or archive still left, the run's service data. Toast, shown once (a second clean
  replaces it): "Cleaned the logs of {n} runs: {size} freed." Each cleaned run is marked so, and its steps' logs read one line, "(log cleaned)",
  in `merge.logs` and on the run page.
- **Only your click cleans.** Any other caller is refused (`forbidden`: "A chat can't clean the merge
  queue's run logs: use Clean Logs in the merge thread's chat yourself."); a clean without `confirm`
  answers `needs-confirm` (409).
- **Commands** (§app/commands): `project.merge-queue.run-logs` (looks, `GET
  /api/merge-queue/run-logs?project=|session=`) and `project.merge-queue.run-logs.clean` (changes,
  `POST /api/merge-queue/run-logs/clean {project, confirm}`).

## §app.merge-queue/history — Every finished entry, kept for good

**The working list and the history.** Each project's queue works from its list: every open entry,
and its newest 60 finished ones. Every finished entry is also kept for good in the project's
history, on this computer beside the queue's records, filed by the month it finished; nothing is
ever removed from it. The Merge Queue view (§app.merge-queue/view) and every reading of the queue
work from the list as before; the Landed tab shows the newest 20 landings and reads further back
through the history with Show Older and its search (§app.merge-queue/health), and the queue's own
screen shows it too (§app.merge-queue/explainer). Each entry's events (§app.merge-queue/activity)
are kept with it in the history, for good.

**Written once it is truly finished, one row per entry.** An entry is written to the history once it
is truly finished: it landed, was pushed, or was removed or cancelled; or it is a sent-back (or
closed) attempt that a newer attempt of the same branch replaced, whose commit or branch is already
in the target, or whose branch or worktree folder is gone. A missing worktree folder alone counts as
gone. Once filed as finished it stays finished, even if the folder comes back or the newer attempt
later leaves the list. If it changes again after that, its row is updated in place: the history
holds one row per entry, never two, and never a copy older than the entry as the queue last had it.
It is filed by the month it first became truly finished, and stays in that month.

**Which sent-back entries git is asked about.** Saving the queue never asks git: it uses what git
last said. The Merge Queue view's reading asks about its newest sent-back entries; the hourly sweep
(§app.merge-queue/run-logs) asks about every sent-back entry, at most 500 a pass, starting each pass
where the last stopped, so each is reached within a few passes however many there are. One it finds
done is filed and leaves the list like any other.

**What leaves the list.** Only finished entries beyond the newest 60 leave the list, oldest first,
and only once they are in the history. A sent-back entry still waiting on its chat is never dropped,
however old. The running server drops them the same way the saved file does, so what the queue
reads is the same however long Sova has been running and after a restart. A history that can't be
written never stops the queue's own save: nothing leaves the list then, and the next save tries
again.

**Looking up an entry, read-only.** `merge.status` for one entry (§app.project-services/merge-verbs)
finds it in the history too once it has left the list, and answers its history row beside the view;
`merge.logs` for that entry reads its last run. Every verb that changes an entry (`merge.note`,
`merge.cancel`, `merge.retry`, `merge.extend`, `merge.resolve`, `merge.rule`, `merge.answer` and the
rest), the user's and the merge thread's alike, refuses an entry in the history (`invalid-request`),
changing nothing: "{entry} ({branch}) is finished and kept in the merge queue's history ({month}, …):
the history is read-only, nothing changes it; Land the branch again for a new entry".

**Filled in once from older runs.** Once per project, when its queue first loads, the history is
filled in from the run records still on disk (§app.merge-queue/run-logs) for entries neither the
list nor the history has. Each such row is marked partial: its branch, commit, runs, the newest
run's result, blame and failing tests, and its times are known; its fix rounds, review findings and
requests are not. A refusal naming a partial row says "partial".

## §app.merge-queue/history-summary — The queue's history, counted

**One count, read-only.** `merge.history` (§app.project-services/merge-verbs) answers what the
queue's own records say about a period, by default the last 30 days: Sova counts it from the
history, the events and the run records (§app.merge-queue/history, §app.merge-queue/activity),
changing nothing. It counts:
- branches landed;
- branches that needed more than one Land for one landing (every Land since the branch's previous
  landing counts toward it, so a Land Again for newer work after a landing starts a new count), and
  what came just before each extra Land (a decision answered Land, a removal, a send-back, or Land
  pressed again while the earlier one still stood), and how many of those branches still wait at the
  period's end;
- conflicts by file, and how each ended (the merge thread resolved it, the chat fixed it, the user
  decided, sent back and not answered before the entry moved on, removed, out of tries, still open);
- failing tests by whose failure it was (the branch's, the target's, flaky, the machine's, a
  resolution's, the reviewer's, or can't tell), each with when it was first and last seen;
- the checks the merge thread added by hand, with its reasons;
- send-backs by cause, and how the chats answered;
- Land to landed, typical and longest, split by what it waited on (the line, the checks, the merge
  thread, the chat, the user);
- how long cards waited on the user, and each card's own wait;
- pauses and restarts by cause;
- each check's typical and slowest time.

**Every number names its cases.** Each count names its branches, entries and runs, so a reader can
open any of them; each list is capped, with how many it left out. Where the records start after the
period does, it says from when it counted ("Since {date}"), never guessing before it. It is the one count: the
Merge Queue tab's weekly readout (§app.merge-queue/health), the Setup chat's opening health line
(§app.project-setup/opening) and its landing review (§app.project-setup/landing-review) all read
it, so they never disagree.

## §app.merge-queue/health — The Landed history, searchable, with the queue's health

**Every landing, not just the newest.** The Landed tab (§app.merge-queue/view) shows the newest 20
landings, then **Show Older**, which reads further back through the project's history
(§app.merge-queue/history), 20 at a time, until there are none ("No older landings"). A search field finds landings by
branch name across the whole history.

**Its health, on top.** Above the landings, a short summary of the queue's recent health, from the
history and the runs' records: the usual time to land (from approval to landed), the pass rate
(runs that passed against all runs, leaving out voided, cancelled and dry runs and machine failures), the slowest checks, the flaky tests (§app.merge-queue/flaky)
and the usual reasons a branch was sent back. A number shows only with at least 3 runs behind it;
with fewer, the summary leaves it out rather than guess. The same summary and history show on the queue screen's Runs, Branch stories
and Setup history views (§app.merge-queue/explainer).

**The week, in a few lines.** The Merge Queue tab also shows, under its head's summary line, a small
readout of the last 7 days, read
from the queue's counted history (§app.merge-queue/history-summary), never counted apart: branches
landed, how many needed more than one Land and why, the time from Land to landed, and the hours
cards waited on the user. The reasons are one click away: each number opens to the branches and
what happened to each.

## §app.merge-queue/explainer — The queue explained, on one screen

A screen of its own explains a served project's whole queue: what happens to a branch from finished
to pushed, what is in the queue now, and what happened before, at `#/projects/<pid>/pipeline` (then a
view and the run, branch or release it has open; the releases under `…/pipeline/releases`, the
first view at the bare address). It opens from **Queue Overview** in the Merge Queue tab's head,
**Release Overview** in the Releases tab's head, **Queue Overview** in the Setup chat's head and
**Open Queue Overview** on its proposal card (§app.project-setup/proposal), and a run page's **Plan
and Activity**; while the project has a Setup chat
(§app.project-setup/chat), its head has **Back to Setup Chat**. Everything on it is read from the setup in force, the queue, the runs'
plans and events (§app.merge-queue/plan, §app.merge-queue/activity) and the history; it changes
nothing by itself. While the project's queue is switched off (§app.merge-queue/switch) the screen
leads with the Merge Queue tab's off banner and **Turn On**, offers no Clean Run, and its queue reads
"Nothing in the queue: it is off for this project."

**Its head.** The project and its target; a **Merge queue** / **Releases** scope switch; one line of
where things stand ("{n} branches in the queue · {n} landing now · {n} waiting for you · {n} landed
this week · last landed {when} ago", the waiting-for-you count only when a branch waits for the
user's decision); and the setup in force ("Setup v{n} · in force since {date} · {n} earlier
versions"): the versions count, oldest as v1, the target's commits to its definition that changed
the queue's setup.
While the Setup chat is changing the setup, a banner says so, with how much of its change is written
so far and **Review Draft**, which opens the Proposal view.

**Its views**, one at a time:
- **Setup**: the pipeline drawn from the setup in force, stage by stage (the branch ready, the
  merge, setup and install, the checks, the review, the private names and secrets step, the land and
  the push or publish), each with what it does and where a failure sends the branch. The Approved
  stage's rule says the two orders (§app.merge-queue/strict-order): "Branches land one at a time, in
  the order approved. One that needs a fix lets the others pass while its chat fixes it; one landed
  in strict order holds everything approved after it until it lands or you remove it.", with the
  facts Order ("Let others pass (Land), or strict order (Land in Strict Order): nothing approved
  after it starts until it lands or you remove it.") and Several at once ("One go-ahead in a chat may queue several of
  its branches, in order or in any order, all or none."). The private
  names and secrets stage reads the project's scan setting in force, this computer's override
  first (§app.merge-queue/scan-setting): its Secrets fact reads "Keys and tokens."; under secrets
  only it says the landing is scanned for secrets, its Names fact reads "Not matched: this project
  scans for secrets only.", and nothing warns of unanswered names; while the scan is off the stage
  isn't drawn at all. The checks show
  in their order and kind: required, run only when the changed files match (with the rule's paths),
  added by the merge thread. Selecting a stage or a check shows its rule, what triggers it and its
  pass rate.
- **In the queue**: the entry checking now, with its step and progress, and each waiting entry with
  its chat, what it waits behind and for how long; with nothing in line it says what happens next.
- **Runs**: one row per run, newest first, filtered All, In queue, Landed or Sent back, each with its
  branch, result, chat, how long it took and when. Opening a run shows its detail: the plan ("{n} in
  · {n} skipped", each skipped step with why), what the run did, step by step from its events,
  planned against actual, and its branch's story.
- **Branch stories**: one branch across every attempt: why each attempt was sent back, what its chat
  changed, and where it is now.
- **Proposal**: while the Setup chat proposes a change to the setup, the proposed pipeline side by
  side with the one in force, following the proposal live as the chat writes it, as Confirm would
  land it: the chat's changes merged onto the target's newest setup, so a branch behind the target
  never seems to undo newer edits; where its changes overlap newer ones on the target, it says so,
  and the merge thread judges the overlap at landing. With it, what changes, each change with its
  reason and its effect. Nothing changes until the user confirms it, with the
  proposal's own Land (or Merge Branch, §app.project-setup/proposal). While the chat is still
  writing (its working copy differs from the proposal's committed head) the view reads **Drafting**
  and the confirm waits.
- **Setup history**: each version of the setup, when it came into force and what it changed, down to
  a check's per-selection runs, its test report and its rerun by name.

**Releases, on the same screen.** The scope switch shows the project's releases the same way
(§app.release/tab): **Release setup** (the release pipeline, stage by stage, with each stage's rule
and pass rate), **Releases** (the recent ones, one in progress first), **Branches** (those in the
release in progress), the release **Proposal** while the Setup chat changes the release setup,
**Release history** (each version of the release setup) and each release's detail.

## §app.merge-queue/branch-summary — What a branch does, in a few bullets

**Each branch row of a registered project (on the Projects list and not archived,
§app.merge-queue/served) says what the branch does in up to 5 short bullets, whether the project's
queue is on, switched off or never set up: written in the background once its chat is idle, for every branch on
the Merge Queue tab's Ready to land list (§app.merge-queue/view) of a served project, for every
branch its chat marked done at its head in a project with no queue (§chat.worktrees/ready-to-land), and for every branch approved
at a commit.** Its rows keep
their facts line too ("3 commits · +40 −2 · 2d ago") with no queue, counted against where its
branches merge (the queue's target when it isn't set up, the worktree tool's target while it is off).
The background sweep of the Ready to land list runs only for served projects. A repository that isn't a
registered project gets no bullets.

- **What they say.** Plain words, most important first: what the branch adds, changes or fixes. They
  never name files or commit ids. A small branch may get 1 or 2.
- **Who writes them.** The summary-line model of Settings → Summaries
  (§app.settings-dialog/summaries): its Primary, then its Fallback when the Primary can't run or
  gives nothing usable; never the Session titles model. Settings → Models' switch applies as it does
  to the summary line: a model turned off there is skipped.
- **When.** Every branch on the Ready to land list (with no queue: every branch its chat marked done
  at that commit, read Done, §chat.worktrees/ready-to-land) gets bullets for its commit once
  the chat that owns it (§app.merge-queue/owner) is idle; a branch with no known chat, or whose chat
  is archived, counts as idle. Not at every commit: while its chat works, the row keeps the bullets
  it has. A sweep in the background does it, whether or not anyone is looking: about 30 seconds
  after Sova starts, then within about a minute of any of the project's refs moving (a branch made,
  moved or deleted, the target included), of a branch's chat being read idle, or of a summary's
  automatic retry coming due. Between those it looks at the refs' files only and asks Git nothing;
  a project whose refs can't be read that way (a reftable) gets the old sweep, at least every 5
  minutes and within about a minute of the target moving. Its first run after Sova starts writes every branch already
  on the list, those with no chat included. A branch that reads Ready to land
  (§chat.worktrees/ready-to-land) or is approved at a commit gets bullets for that commit too.
  Writes go one at a time on this computer, whatever started them and across every project; an
  approved branch's and a Try Again go ahead of the ones waiting (the one being written finishes
  first), and a waiting one already reads "Summarizing…". A commit is written at most once at a
  time. Opening or refreshing a view never starts a write, and a finished write doesn't start the
  next one by being shown. Once written, every view shows them at once.
- **What they're written from.** The branch's commit messages and the parts it changed, with lines
  added and removed, against the target; never the code change itself. On a large branch the newest
  messages are read in full and older ones by their subject only, and the list of parts is capped,
  so a summary costs about the same however large the branch is; when commits were left out, the ask
  says so ("the newest 200 of {n} commits").
- **Where.** Always shown, with no switch to hide them, under the row's facts line: on every row of
  a branch not yet landed on the Merge Queue tab (Checking now, Waiting, and the Ready to land,
  Needs you and With its chat tabs; §app.merge-queue/view) and on the Worktrees rows, in the composer's modal and the
  session pane (§chat.composer/worktrees-control, §chat.worktrees/pane). A landed row on the Landed tab
  keeps the bullets it had. On a phone they wrap; nothing scrolls sideways.
- **While writing**, the row says "Summarizing…", busy to a screen reader.
- **A newer commit.** The bullets of an earlier commit stay up, marked "From an earlier commit",
  until new ones are written for the new commit.
- **When it fails**, the row says "Couldn't summarize this branch" with **Try Again**, which writes
  it again for the same commit. Try Again shows only after a failure: a summary that worked offers
  no rewrite. While its request is out the button is disabled and marked busy; once the server
  takes it, the row reads "Summarizing…" in the error's place at once, on every row that shows the
  summary (the Merge Queue tab's, the Worktrees rows and the Sessions tab's popover), until the new
  summary is read or the failure is back (a read 1 s or more after it that still says failed is
  the failure, back). Nothing else on the row changes, and Land works as before. Try Again is a catalogue
  command (§app/commands). A failure because no model answered (none could run or was signed in, a
  timeout, the model service failing) is tried once more by the sweep, by itself, about 10 minutes
  later, while the branch is still on the list with its chat idle; a failure whose models answered
  with nothing usable (a reply that isn't bullets) never is. After that one retry it waits for Try
  Again.
- **Kept** per project and commit on this computer, so a restart doesn't write them again; a failure
  is kept too, with whether its retry was spent, and waits as above. Once the branch has landed or
  is gone they are dropped, unless a queue row still shows them; a live branch keeps only its newest
  few.
- **Spend.** Each write's calls are recorded in the usage ledger (§app.insights/usage-ledger) as
  one-shots under a purpose of their own, `git-branch-summary`, with the project set, so they are
  never counted as a conversation's `branch-summary`.

## §app.merge-queue/landing-bar — The landing bar in the sidebar foot

While a served merge queue (§app.merge-queue/served: switched on) or an open release on **this
computer** has something to show, the sidebar foot carries one **landing bar**, directly above its other rows (above the host filter row while the mesh
is on, else above Usage, §app.insights/sidebar-foot). With nothing to show it is not drawn at all, and
the foot is as before. It covers this computer's projects only, never a peer's.

```html
<!-- in .sidebar-foot, before the host filter row; one 44px row, the same at every width -->
<div class="landing-bar landing-bar-landing">
  <button type="button" class="landing-face landing-row" aria-expanded="false" aria-haspopup="dialog"
          aria-label="Landing feat/mesh-bar. step 6 of 13 · test:int · ~3 min left. 2 in line">
    <span class="landing-icon landing-tone-accent" aria-hidden="true">…</span> <!-- status icon, tinted by tone: carries the meaning -->
    <span class="landing-lines">
      <span class="landing-line1">
        <span class="landing-title">Landing feat/mesh-bar</span>   <!-- semibold, one line, ellipsis -->
        <span class="landing-sub">step 6 of 13 · test:int · ~3 min left</span> <!-- muted, inline after "· ", ellipsis; yields first -->
        <span class="chip landing-count" aria-hidden="true">+2</span> <!-- at most one short count, never cut -->
      </span>
      <span class="landing-track-row" aria-hidden="true"><span class="landing-track"> <!-- a thin line under the words, inside the row -->
        <span class="landing-seg landing-seg-passed"></span> … <span class="landing-seg landing-seg-running"></span> …
      </span></span>
    </span>
    <span class="landing-chevron" aria-hidden="true">…</span>     <!-- turns over while the detail is open -->
  </button>
</div>
```

**What it shows.** The bar is **one size everywhere**: a single 44px row, never taller and never
wrapping. In it, left to right: a **status icon** tinted by the bar's tone, the **title**, and a
short **sub line** inline after it, each on one line and cut off with an ellipsis when they don't
fit (the sub line yields before the title); after them, at most one short **count**, and a
**chevron** at the row's end. Under the words, inside the same row, runs the **step track** as a
thin line: one segment per step, coloured passed, running, failed, waiting, skipped (a short dash) or held. The
row never carries a note or a reason in full: those are cut short, and the status icon carries the
meaning (done, running, waiting for you, failed, paused). The count is its only chip: never a
"needs you" chip, never a review marker.

**The count.** At most one, short: "+{n}", the branches waiting in line behind a running landing
(or a paused queue), or, during a release, the landings waiting for it; when several entries wait
for you with nothing running, the others beyond the one the bar names. With none there is no count.
The words are cut before the count, so the count always shows whole. The accessible name says the
title, the sub line and the count in words ("2 in line", "2 waiting for the release", "1 more needs
you"); the sheet's and the floating detail's heads show the count in those words too.

**Hover card.** Hovering the bar with a mouse, or a press-and-hold on touch, shows a small floating
card above the bar with a bit more: the full title, the sub line, the current step and how long it
has run, the review's state (a landing, or a release's gating checks), the next branch in line (when
one waits), the count in words, and the note or reason cut to about two lines. A mouse shows it after
resting on the bar a moment; a hold, after about half a second. Its look is the
card over the token chart's (§app.insights/velocity-scrub): surface fill, large radius, raised
shadow, a neutral edge, never the accent; it stays inside the window, never takes the pointer and is
hidden from assistive tech (the bar's accessible name and the detail carry the same words). Leaving
the bar, lifting the finger, Escape or opening the detail hides it; a hold that shows it never opens
the detail.

**The detail.** A click (or Enter) opens the full detail as a floating panel over the session list,
directly above the bar; the sidebar and its rows never move.

Its states are §app.merge-queue/landing-bar-states; its detail, its actions and its phone and
collapsed forms are §app.merge-queue/landing-bar-detail.

**Which state wins.** One bar shows one state, in this order: a release that needs you; a landing
that needs you (only while nothing runs; while a landing or a dry run runs it shows only in the
detail); a release in progress; a running landing or dry run; a paused queue; then just landed or
published.

**About a minute.** Just landed, Pull request opened, Pushed and Published each stay **about a minute**,
for every landing and release, a landing with a note too; then the bar goes. They go at once when the
project's next run starts. A landing or release once shown that way is remembered by this browser, so
a reload doesn't show it again.

**Several projects.** One bar, for the project whose state ranks first by the order above. The other
busy projects add no count to the row: the hover card says "{n} more project busy" ("{n} more
projects busy"), and the detail lists every busy project, one line each.

**Right at page open.** The bar is right the moment the page opens and after every reconnect: the page
reads one small summary of every served project's queue and open release from the server (a
project whose queue is switched off is left out of it, and the bar drops it on the switch's click) (catalogue
entry `project.merge-queue.landing-summary`, `GET /api/merge-queue/landing-summary`, effect `looks`),
then follows the session feed's merge-queue and release frames for every project
(§app.merge-queue/view, §app.release/tab).

## §app.merge-queue/landing-bar-states — What the landing bar says

Each state the landing bar (§app.merge-queue/landing-bar) can show, in the Merge Queue tab's and the
Releases tab's own words (§app.merge-queue/view, §app.release/tab). The row shows each state's title
and a short sub line, cut with an ellipsis where they don't fit; a note or reason is cut short there,
shows to about two lines in the hover card and in full in the detail:

- **Landing** (a run checking): "Landing {branch}", sub line "step {N} of {M} · {step} · ~{n} min
  left" ("left" only when the queue has an estimate, never a negative one), {N} the running step's
  place on the track and {M} the number of segments the track draws; the hover card and the detail
  use the same numbers. The count "+{n}" while others wait in line. The track has one segment per
  check and per fixed step of the run (copy, merge, setup, install, docs, land, main checkout, push),
  in their order. Every step keeps its place for every project, and none is treated specially: a
  step that didn't run (Install dependencies, Spec docs, or Push with no remote) is drawn as a short
  dash, never like a step still to come. A check that is rerun (on the tip or on the target alone,
  §app.merge-queue/blame) pulses its own segment again and never adds one; a check the merge thread
  adds mid-run adds its segment and {M} grows by one. The review runs beside the checks, so it is never a segment; its state is in
  the detail. A project that opens a pull or merge request, or only pushes the
  branch, shows its own steps the same way (§app.merge-queue/strategies).
- **Dry run** (a dry run running, §app.merge-queue/dry-runs): "Dry run · {branch}", sub line
  "check {N} of {M} · ~{n} min left", the track one segment per step it runs (copy, setup, then each
  check it runs), and the count "+{n}" for the entries waiting for it. The hover card and the detail
  add its why, who started it and "Nothing lands from a dry run."; the detail's links are **Branch
  Chat**, **Checks** (its run page) and **Queue**. It never reads Landing.
- **Needs you** (warn tone): an entry waiting for the user's decision (Behaviour differs, a
  question the merge thread or the chat raised, Can't tell whose failure, Out of tries, a fix that
  needs your OK, Drafts changed since you approved, Review the request; §app.merge-queue/needs-user).
  Its title is that decision's own words, as the Needs you row names it ("A fix needs your OK",
  "Behaviour differs", "Can't tell whose failure", "Out of tries", "Drafts changed", "Private names
  and secrets", "Needs you" for a question), never a general "Waiting for you" (a state from before
  decisions keeps its own state words); its sub line is the
  branch and one line of why, in the tab's words. An entry back with its chat is never one, nor one
waiting for the merge thread's ruling on whose failure it is (§app.merge-queue/needs-user). A conflict the merge thread is judging is not one: at most the detail
  says "{branch} · conflict being judged". While a landing runs, a waiting entry does not take the bar
  and adds nothing to it (no chip, no count): it appears only in the detail. With nothing running,
  the waiting entry takes the bar, with the warn icon.
- **Just landed** (success tone): "Landed {branch}", "as {sha} · pushed" ("as {sha} · pushing" until the
  push is known, "as {sha} · on this machine only" with no remote) or, in warn tone, "as {sha} · not
  pushed: {why}", and the merge thread's note (cut short in the row, word for word in the detail). A request project reads "Pull request opened ·
  #{n}" (or the merge request's words, §app.merge-queue/requests), a push-only one "Pushed {branch}".
  A request that is open and waiting on its host never keeps the bar.
- **Holding** (warn tone, the clock icon), while a strict branch holds the line and nothing else
  takes the bar (a decision waiting for the user, a landing, a release, a dry run or a pause all
  come first) (§app.merge-queue/strict-order): "Holding · {branch}", sub line what it waits for,
  the count of those waiting; the hover card "{n} approved after it wait" ("1 approved after it
  waits"); the detail "It runs next once it's fixed; {n} approved after it wait until it lands
  or you remove it.", the next branches, each "starts once {branch} lands or you remove it", and
  **Remove from Queue**, with its one
  confirmation ("Remove {branch} from the merge queue?" with "Its branch, folder, commits and drafts
  stay. The line goes on: {next} starts next."), then **Branch Chat** and **Queue**.
- **Paused** (warn tone, the stop icon): the pause's title in the tab's plain words, its reason as the
  sub line ("Nothing in line" or "{n} branches in line" when it gives none), with **Resume Queue** and
  **Queue** in the detail. It shows the whole time the queue is paused, even with nothing in line. A queue whose settings don't
  read says "Queue settings are broken: nothing runs until they are fixed" (error tone), with
  Queue only and no Resume.
- **Releasing**: "Releasing {tag}" ("Releasing a new version" before a version is picked), sub line
  "Step {i} of {n} · {label}", and while the gating checks run, the queue run's current step after it,
  without a count of its own ("Step 4 of 7 · Gating checks · build · ~3 min left"): the track shows the
  release's steps, so the run's own count would match nothing on screen. The track has one segment per release step in plan order, a held step in warn; withdraw steps
  never show. The release and the landings it freezes are **one bar**: the gating checks segment
  carries the queue run's progress, and the count "+{n}" is the landings frozen until it ends
  (§app.release/checks).
- **Release needs you** (warn tone): "Ready to publish · {tag}"; "{step} is held for you" with
  **Continue** in the detail; "{step} failed" with **Retry Step** in the detail; "Publish failed: {why}"; "No word from the release
  chat for {n} min"; and while the release power waits, "Publishes in {m:ss}" (§app.release/quiet,
  §app.release/power).
- **Published** (success tone): "Published {tag}", "pushed to origin" or "on this machine only"; while
  its after-publish steps run, "Published, finishing · {step}"; an after step that fails is Release
  needs you.

## §app.merge-queue/landing-bar-detail — The landing bar's detail, actions, phone and spine forms

**The detail.** A click on the landing bar (§app.merge-queue/landing-bar), or Enter, opens its full
detail as a **floating panel** over the session list, directly above the bar. The sidebar never moves:
nothing in it is pushed, resized or scrolled by the panel. A second click on the bar, Escape or a
click anywhere outside the panel closes it; after Escape, focus returns to the bar. Its head repeats
the full title, sub line and count in words. The panel holds everything
the row cuts short: the full title and sub line, the full note or reason, and each entry waiting for
you while a landing runs (its branch and why, with a link that opens its run from the Merge Queue
tab's Needs you, `…/merge-queue/needs-you/<run>`, or the Needs you tab when it has no run, never
Ready to land), which shows nowhere else in the bar. For a landing: "{target} {base} + branch →
{tip}", the current step and how long it has run, the review's state (with its attempt, and a link to
the reviewer's chat while it runs), the next three branches in line with when each should start,
**Branch Chat**, **Checks** (the run page,
`#/projects/<pid>/merge-queue/<run>`) and **Queue** (`#/projects/<pid>/merge-queue`); a request just
opened adds **On GitHub** (or **On GitLab**), the request's page. The detail's **Queue** opens the
Merge Queue tab on **Needs you** while the bar is about a branch waiting for you (the Needs you
state), and on **Ready to land** otherwise (§app.merge-queue/view). For a
release: its base and commit, the release chat's last report, each step's one-line summary, why
Publish isn't offered yet, **Release Chat** and **Releases**.

**Links and buttons.** In the floating panel, the phone sheet and the collapsed popover alike, the
places to go (Branch Chat, Checks, Queue, Release Chat, Releases, On GitHub or On GitLab) are plain
links on one row, which never runs past the panel's edge. The things that do something (Land Anyway,
Accept, Try Again, Check Again, Land, Allow, Send Back, Ask the Merge Thread, Answer in Chat, Resume Queue,
Continue, Retry Step) are buttons on their own row above the links, drawn only when there are any.
Remove from Queue is never in the bar: it stays on the Needs you row and the run page. The only
Send Back is a Private names decision's own answer: there is no Send Back of a failure, and no
re-land button.

**Decisions.** Each entry waiting for the user's decision (§app.merge-queue/needs-user) shows in the
detail with its branch, its question or reason and its answers; with the bar on one, that decision's
question is the detail's first line. A decision answered in words offers
**Answer in Chat**, which opens the branch's chat at its card, where the user answers in the message
box (§chat.merge-queue/decision); the bar never holds a text box. An entry back with its chat isn't
listed as needing you.

**Actions in place.** Resume Queue, Retry Step and Continue act right there, through the
same catalogue commands the tabs use (the verbs `merge.resume`, `release.retry` and `release.continue`,
§app.project-services/merge-verbs, §app.release/verbs). A decision's answers (Land, Accept, Land
Anyway, Try Again, Check Again on a "can't be settled without you", and a Private names decision's
Allow, Send Back and Ask the Merge Thread) act right there too, after **one confirmation in the card**, never by opening the Merge Queue tab, in
the floating panel, the phone sheet and the spine's popover alike: pressing one puts, in place of
the card's buttons, a question naming the answer and the branch, with its commit where it matters
("Land feat/x at 20e78aa?"), one line saying what it does, the answer's own word as its button and
**Not Yet** (the words: §design.copy-deck/merge-queue). Not Yet, or Escape inside it, puts the
buttons back with focus on the one pressed, sends nothing and leaves the panel open. The confirmed
answer goes through the same queue command the Needs you row uses, as the user's own click
(§app.access/your-click). While it goes, the confirmation is busy and can't be pressed again. Then
the answered entry's buttons leave the card at once, and one line in the card says what the queue
did, read from the entry it answered with (after Land: queued and its place in line, or approved and
waiting for a fix, and why), or the queue's refusal word for word, as an alert; a screen reader is
told the same. The bar shows no toast for it. Ask the Merge Thread hands the places to the merge
thread and says so; it doesn't open the thread from the bar. Publish and Cancel Release open the
Releases tab. Neither Publish nor Cancel Release is ever in the bar.

**On a phone (<768px).** The bar is the same 44px row, directly above the foot bar
(§app.insights/sidebar-foot-phone), shown only while there is something to show. A tap opens a bottom
sheet with the detail and its actions, not the floating panel; the scrim and Escape close it, focus
is trapped inside and returns to the bar. A press-and-hold shows the hover card instead
(§app.merge-queue/landing-bar).

**Collapsed (the spine).** One icon with a status dot in the spine's foot, above Usage
(§app.session-list/spine); its accessible name and `title` are the bar's (title, sub line and the
count in words), and it opens the same detail as a popover beside the spine, which Escape or a click
outside closes.

## §app.merge-queue/owner — Which chat owns a branch

One rule says which chat owns a worktree's branch, and Sova uses it everywhere the queue needs a
chat it wasn't told: the chat a Ready row names and opens (§app.merge-queue/view), the chat a
Worktrees row names first (§chat.composer/worktrees-control), and the chat an
approval records, hears about its outcomes and shows its queue card (§chat.merge-queue/chat-card).
The owner is, the first that holds:
1. the chat that created the worktree and still tracks it (its own record, not dropped;
   §chat/worktrees), when it isn't archived;
2. else the newest main chat not archived working in the worktree's folder or inside it;
3. else the chat that runs the newest worker working there, not archived;
4. else the same three, in that order, among archived chats, so the row shows it marked "archived";
5. else none: the row reads "No chat found for this worktree", and no chat gets a card.

The owner is never a worker: wherever one turns up (it created the worktree, or works there), the
chat that runs it stands in for it, up to the top chat when workers run workers (at most 8 levels),
and a worker whose chat isn't known counts for nothing. The queue's own chats
(§app.merge-queue/chats) never own a branch. So a worktree created by one chat, with a newer worker
working inside it, belongs to the chat that created it, and one with no tracking chat where only a
worker works belongs to the chat that runs that worker. Land on its row with no chat named records
and tells that chat, so its card and the queue's requests reach it.

Working out owners never rereads chats' transcripts each time the view is read: Sova keeps which
chat tracks which worktree, and updates it as those chats' worktree records change.

## §app.merge-queue/chats — The queue's own chats, out of your lists and kept until you clear them

The merge thread (§chat.merge-queue/thread) and every reviewer chat (§app.merge-queue/review) are
the **queue's own chats**. Sova knows them by the profile entry in the chat's own file (Sova's
system profile `merge-thread` or `merge-reviewer`), never by title, so a chat titled "Review · …",
or started on a profile of yours with the same id, never becomes one. Its name is Sova's too: the
title Sova starts it with, which nothing renames (§app.session-list/fixed-names).
The mark holds for chats started before this shipped and after a restart.

**Out of every list.** No session list shows them:
- in the session pane: Recent, the overview's counts, the project and folder blocks, Folders, the
  groups and every way into one, the Archive with its counts and its Clean Up, Needs you, search
  and the Agents board (§app.session-list/ordinary-surfaces);
- on the server: Needs you and the notifications that follow it, Ready-to-merge reads, the Agents
  board, the Overseer's and the project overseers' session lists, and naming sessions.

Queue chats that already existed leave these lists too. A link still opens one: from the Merge
Queue tab, a run's page and the branch's own Worktrees row (§chat.worktrees/pane). The worktrees
they create are the queue's scratch copies: never a row in any Worktrees section, a queue chat's
own included, and never on a list you land from (§app.merge-queue/resolve-copy).

**Their settings are Sova's.** A mode switch (the mode menu), a settings change
(`POST /api/sessions/configure`) or another profile pick for a queue chat is refused (409), so it
keeps its mark and its modes: "That is one of the merge
queue's own chats: it keeps the modes and settings Sova starts it with." A message or act on one
from another chat or the Overseer is refused too: "That is one of the merge queue's own chats:
only Sova writes to it. Open it from the project's Merge Queue tab.", and so is a mesh link to one.
The user may still write in the chat itself. Clean Up never sweeps one, and refuses one named by
path: "That is one of the merge queue's own chats: clear it from the Merge Queue tab's Queue chats."

The project's Merge Queue tab (§app.merge-queue/view) is where they are found, in four places:
the Merge thread card and the head's running review, on every status tab; the reviews on the runs'
rows; and the Queue chats tab.

**The Merge thread card**, under the queue's head: "Merge thread" with its state chip (**Idle**,
**Working** while its turn runs, **Asking you** while a question is open), its memory type
("UniiChat"; "No memory" when it runs without), when it started, and its last event ("last: Read a
queued branch · {branch}, {when}"). It has **Open Merge Thread**, the tab's only one, and **Start
Fresh…**, on one line, which asks
first ("This thread is archived once its turn ends, and its memory of past landings goes with it.
The next event starts a new one. The old thread stays readable in Queue chats.", **Cancel** /
**Start Fresh**). A question it asks shows on the card (§chat.merge-queue/asks); one no branch chat
can carry has one button, **Answer in Merge Thread**, which opens the merge thread's chat to answer
in its message box, and no text box or Send Answer. With no thread:
"No merge thread now: the next event starts one (it reads each branch as it is queued)."

**A running review.** While a review runs, a button in the queue's head, beside Queue Settings and
Pause Queue, reads "Review running · {branch} · Open" (" (attempt {n})" after the branch on a retry) and
opens that reviewer's chat; it goes away when the review ends.

**Queue chats**, a status tab of its own (shown even before the queue has had any chat, with an
empty tab's line, §app.merge-queue/view): every one, the current
merge thread on top, then newest first, archived ones included, with the filters **All**, **Merge
threads** and **Reviews**. A thread's row reads "Merge thread" ("Merge thread (current)"), its
memory type and why it ended; a reviewer's "Review · {branch}" (" · attempt {n}"), "running" or
"Review: {verdict}" ("no verdict" when it failed or timed out) and its run; each with when it
started and ended. Every row's title opens its chat. Each row has **Clear**, except the current
thread, a running reviewer and a row already cleared; **Clear All…** asks first: "Deletes {n}
chats for good. Runs keep their verdicts and findings. The current merge thread and a running
review stay."

**The review on every run.** Rows of Checking now, Needs you, With its chat and Landed, and the run
page, show each of the run's reviewer chats, oldest attempt first: "Review: {verdict}" or "Review
running" (with " (attempt {n})" when there are several), then **Open Reviewer Chat**.

**Kept until the user clears them.** Sova never deletes a queue chat by age: archived, it stays
readable from Queue chats and its run for good. **Clear** archives the chat and deletes it for good;
**Clear All…** does so for every row it counted. A cleared row stays in Queue chats, marked cleared
("chat cleared"; a reviewer's "Reviewer chat cleared") with no link, and a cleared reviewer's run
keeps its verdict and findings, reading "· Reviewer chat cleared" in place of its link. A delete
that is refused leaves the row as it was. Both are catalogue commands over `merge.clear`
(§app.project-services/merge-verbs).

## §app.merge-queue/settings — The queue's settings, in Settings → Merge Queue

Every setting a project's merge queue uses shows in one place: the **Merge Queue** tab of the
Settings dialog (§app/settings-dialog). **Queue Settings** on a project's Merge Queue tab
(§app.merge-queue/view) opens it already showing that project. The tab shows one project at a
time, picked in its head from the projects that aren't archived (opened any other way, the first);
the heading stays on one line beside the picker at every width, the picker giving way. A row's tag
(**Project file**, **This computer**, **Set by Sova**) is a chip at its own width: at the row's
end, or under its value once a narrow screen stacks the row, never stretched across it.
First in the project's area, the tab has the project's **Merge queue** switch, On or Off, tagged
**This computer** (§app.merge-queue/switch). While it is off, the groups show read only under one line, "The
merge queue is off for this project. Its chats merge branches into {target} themselves when you
ask.", nothing on them can be changed or saved (no switches, no How it lands choice, no model
Change), and in Change Setup's place the head says "Turn the
queue on to change its setup."
A project the queue doesn't serve yet (its merge setup isn't done) shows, in place of the groups, the
Merge Queue tab's own words, "No merge queue settings are set up for this project", "Until they
are, its chats merge branches into {target} themselves when you ask.", what the queue does and what
setting it up changes (§app.merge-queue/view), with **Set Up with a Chat**, and under it the way of
landing suggested from `origin` (§app.merge-queue/strategies). Set Up with a Chat closes Settings
and opens the project's Setup chat (§app.project-setup/start). For a project it serves, the head
offers **Change Setup**, which does the same. What such a project shows (the suggestion, its models, Sova's fixed values,
no checks) is read from Git and this computer's files only: looking makes no queue and writes no
queue record.

**What it shows: the values the queue uses.** Project-file values are read from the target's head
("From {target} at {sha}"), never from the project folder. When the project folder's
`.sova/project.json` differs from the target's (an edit not committed yet), one line says so: "The
project folder's .sova/project.json differs from master's. These are master's values, which the
queue uses."

**Its groups**, each row tagged where its value lives: **Project file**, **This computer** or
**Set by Sova**.
- **Landing**: How it lands (§app.merge-queue/strategies), Lands into (the target), Push after each
  landing (only under Merge locally, §app.merge-queue/push), Private names: "Set up · {n}
  names" or "Not set up", never the names themselves (with "· not matched while the scan is
  secrets only" or "… is off" when the scan doesn't match names), under it **Scan for private names
  and secrets** (what is in force and from where, then Names and secrets, Secrets only or Off, each
  with a hint; tagged Project file, or with **Clear Override** while this computer overrides it,
  §app.merge-queue/scan-setting), and Delete branches when cleaning up (On or Off,
  Project file, off by default), with "Automatic cleanup removes a landed branch's folder and keeps the
  branch." while off and "Automatic cleanup removes a landed branch's folder, then the branch. Its last
  commit stays restorable." while on (§chat.worktrees/retirement), and One commit per branch (On or
  Off, Project file, off by default, only under Merge locally, §app.merge-queue/strategies).
- **Checks**: "{n} always, {m} when the merge thread picks them", then each check with its time
  limit, whether it reruns failed files, and whether it always runs or only when picked
  (§app.merge-queue/checks), "Reuse passes from identical code" (On or Off, Project file, on by
  default; not shown when the project declares no checks), with "A test file that already passed
  on exactly this code isn't run again; a few are re-checked at each landing. Reruns and releases
  always run in full." while on and "Every check runs in full." while off
  (§app.server-runtime/test-reuse), and "Longest a check runs: 30 min" (Set by Sova).
- **Before the checks**: Setup (its steps), Install (when it runs, offline, its time limit), "A
  failed setup: tried again once after 60 s" (Set by Sova), and, when the project declares one,
  **Regenerated files**: its paths, its command and its time limit (§app.merge-queue/regenerate),
  read only like setup and install.
- **Review**: Review each landing (on or off), Instructions (the kit's folder and file count,
  with **Open Folder**), Model with **Change** (§app.merge-queue/models), and Time limit ("20 min,
  tried twice, then the queue pauses", Set by Sova) (§app.merge-queue/review).
- **Merge thread**: Model with **Change**, Instructions ("Sova's method, then this project's own",
  with **Open Folder**), Fresh chat ("One endless thread with memory (UniiChat). A new one only
  when it's gone, open in a terminal, keeps refusing messages, leaves a fix or a conflict waiting 15
  minutes or is past half of its context, or when you press Start Fresh.", Set by Sova) (§chat.merge-queue/thread-life).
- **Request**, on a project that lands by request: Instructions (the request kit, with **Open
  Folder**, §app.merge-queue/request-kit).
- **Where it checks**: the merge copy's location (Set by Sova), and a warning when the project has
  submodules or uses Git LFS (§app.merge-queue/project-shapes).

**What can be changed here**, saved as §app.merge-queue/settings-save says:
- the review and merge-thread models (This computer);
- How it lands (§app.merge-queue/strategies);
- push on or off;
- the scan for private names and secrets, in the project file or as this computer's override,
  saved from its own row as §app.merge-queue/scan-setting says, never with the gathered changes;
- review on or off: off takes the kit's folder out of the definition, and on puts it back, offered
  only while that folder is on the target (§chat.playbooks/playbook-config), else hinting "Turning
  it on needs the review folder on the target: .sova/playbook-config/review.";
- each check's time limit (at most 30 min), whether it reruns failed files, and whether it always
  runs or only when the merge thread picks it;
- reuse of passes from identical code on or off;
- Delete branches when cleaning up on or off. A project the queue doesn't serve, a project with no
  definition among them, can't turn it on and keeps its branches;
- One commit per branch on or off, under Merge locally.

Everything else is read only: check commands, setup, install, the kit's folder, and every value
Set by Sova. A command is changed in a branch, where the queue tests it.

**Open Folder** opens the folder viewer's list (§app/folder-viewer) in place, under its row, on the
folder as it is at the target's head (**Close Folder** puts it away), and a picked file opens in the
reading window (§app/markdown-viewer): the review kit; the merge
thread's two playbooks as two labelled groups, "Sova's method" and "This project's"; the request
kit. It is read only, and no script in it runs. The merge thread reads the project's playbook from
the project folder (§chat.merge-queue/thread); when that copy differs from the target's (a change
not committed, or a file not tracked), its Instructions row says so: "The merge thread reads the
project folder's copy, which differs from {target}."

**On the project's Settings tab.** The All settings list has a **Merge queue** row with its state,
which opens this tab on that project, labelled "Settings → Merge Queue"
(§app.project-overseer/settings). The tab has its own link, `#/settings/merge-queue/<project id>`
(without an id: the picker's first project). The project overseer's settings tool can't change
these: they are the operator's, here.

**Commands.** `project.merge-queue.settings.get`, `project.merge-queue.models.set`,
`project.merge-queue.settings.save`, `project.merge-queue.settings.cancel`,
`project.merge-queue.scan.set` and `project.merge-queue.scan.clear` (the scan for private names and
secrets, §app.merge-queue/scan-setting), and the folder viewer's
`project.folder.list` and `project.folder.read` (§app/folder-viewer).

## §app.merge-queue/settings-save — Saving a queue setting

Only a project the queue serves saves anything here: on one it doesn't serve yet, a save, a model
pick or cancelling a waiting save is refused with "not a project the merge queue serves: merge it
into main from the chat" (its setup comes first, §app.merge-queue/setup). A project whose queue is
switched off saves nothing either: its settings are read only until it is turned on
(§app.merge-queue/switch), and a save waiting when it would be turned off keeps the switch from
turning off until that save is made or cancelled.

A setting kept on this computer (the models, How it lands when kept there, this computer's override
of the scan for private names and secrets) saves as it is picked,
with no commit, and applies from the next review, the next fresh merge thread or the next approval
("Saved the review model. Applies from the next review; one running keeps its model.").

**A setting in the project's file is one commit straight onto the target**, after the user
confirms. Changes are gathered on the tab ("{n}
changes to the project file.", with **Discard Changes** and **Save to {target}…**), and the
confirm lists each one and says "Save these changes to .sova/project.json as 1 commit on {target}?"
and "It applies from the next landing and isn't checked first." (Delete branches when cleaning up applies
from the next cleanup, and the confirm says so.) These saves are the tab's own,
not Settings' Save Changes (§app.settings-dialog/save-bar). This is the one exception to the rule
that everything reaches the target through the queue: the change itself is not checked first.
- Only the changed values of the `merge` section are rewritten (`push`; `review`; `reuse`, written
  `false` when turned off and its key removed when turned back on, listed as "Reuse passes from
  identical code: off" and titled "reuse passes from identical code off"; each check's `timeout`, `rerun`
  and `optional`, a switch turned off removing its key; `deleteBranches`, written `true` when turned on and
  its key removed when turned off, a project with no `merge` section getting one for it, listed as "Delete
  branches when cleaning up: on" and titled "delete branches on"; `squash` the same way, listed as
  "One commit per branch: on" and titled "one commit per branch on"; `scan`, saved from its own row
  (§app.merge-queue/scan-setting), written `"secrets-only"` or `"off"`, listed as "Scan for private
  names and secrets: secrets only", titled "scan for private names and secrets: secrets only", and
  its key removed when set back to names and secrets); every other byte of
  `.sova/project.json` stays as it was. The result must parse as a definition with exactly those
  changes, or nothing is saved.
- The commit is titled "Merge queue settings: {what changed}" ("Merge queue settings: push off;
  unit: 25 min, only when picked"), with the repository's identity, else "Sova merge queue". The main checkout is
  fast-forwarded to it, never forced.
- It is the queue's own commit: it raises no "moved outside the queue" flag
  (§app.merge-queue/master-moved), and goes to `origin` with the next landing, never on its own.
- Each change says where it went: "Saved to master as {sha}; pushed with the next landing."
- A save that fails reads "Couldn't save the queue settings." A confirmed refusal before the
  move says "{reason}. Nothing changed on {target}." A busy or missing response gives only the
  reason, without claiming the target stayed put.
- If the target moved but its checkout couldn't follow, the setting is saved. Keep that commit
  and pause for recovery, naming the folder to reconcile. Don't retry the save.

**It never cuts into a run.** On a project that lands locally, while a branch is checking, the confirm says so and its button reads
**Save When It Finishes**; the save then waits, "Saves when the current branch finishes.", with
**Cancel Save** ("Cancelled the waiting save. Nothing changed."). A second save made while one waits
joins it. A save also waits while a release is open (§app.release/checks) or the target has moved
outside the queue, until the queue resumes
(§app.merge-queue/master-moved). A waiting save is kept with the queue's records, so a server
restart keeps it; one that fails when its turn comes is kept as failed and not retried, shown as
"The waiting save couldn't be applied." with its changes, the reason and **Cancel Save**. The commit is made once that run has ended, so the run is never
voided and the queue never pauses for the wait; the next run uses the new values. A line held behind a
strict branch with nothing checking holds no save: it goes in at once (§app.merge-queue/strict-order).

**An uncommitted edit blocks it.** While the project folder's `.sova/project.json` has an
uncommitted edit (or differs from the target's), the project-file controls are greyed out with
"Commit or discard the edit in the project folder first.", and nothing is saved. Other tracked
files with uncommitted changes in the folder that has the target checked out refuse the save too,
and so does a merge, rebase, cherry-pick or revert in progress there: "{folder} has uncommitted
changes ({n} files: …): commit or put them away first (nothing is forced)" (or "{folder} has a merge
in progress: commit or put them away first (nothing is forced)"). Untracked files never block it. The
same holds on every project, whichever way it lands.

**Unsaved changes are never dropped silently.** Gathered project-file changes are kept, without
asking, when you switch to another Settings tab; when the target moves, they are applied again on top
of its newer values.
Closing Settings over them holds the close as the dialog's own forms do (§app.settings-dialog/save-bar):
"Your Merge Queue changes aren't saved.", "Save them on their tab, or discard them and close.", with
**Keep Editing** and **Discard and Close**. Switching the tab's project over them asks too: "Your
changes to {project}'s queue settings aren't saved.", "Save them first, or discard them and switch
to {other}.", with **Keep Editing** and **Discard and Switch**.

**On a project that lands on its host** (a request or a pushed branch, §app.merge-queue/strategies)
a project-file change is never a commit on the local target, since such a project never pushes it.
It goes out on a branch of Sova's own, `sova/settings-{YYYYMMDD-HHMM}`, cut from the host's target,
the only branch Sova pushes for it, through the same path as a branch (§app.merge-queue/publish):
- on a request project, as its own request (§app.merge-queue/requests), titled "Merge queue
  settings: {what changed}", with a plain description by Sova that the request kit's checks still
  run on when the project has a kit (§app.merge-queue/request-kit);
- on a Push branch only project, as that pushed branch, and you open the request yourself.

It applies once the host merges it. The save then answers with the request it opened (its number and
address) or the branch it pushed, instead of "saved"; local main doesn't move. There the confirm
says "Save these changes to .sova/project.json in a PR into {target}?" ("in an MR into {target}", "on
a branch pushed to origin") and "It applies once it's merged into {target}.", with **Open a PR**
(**Open an MR**, **Push a Branch**) and no waiting: since the target never moves, such a save goes out
at once, even while a branch is checking; after it, "Opened PR #{n} for the settings
change. It applies once it's merged into {target}." with **Open PR** (GitLab: "MR !{n}", **Open
MR**), or "Pushed the settings change as {branch}. It applies once it's merged into {target}."

**From a Create card.** A chat in Create can prepare these same changes on a Settings change card
(§chat.create-mode/settings-cards). The card's Apply stands for the confirm and goes this same way,
with the same commit, refusals and waits: while a branch is checking the card reads "Saves when the
current branch finishes." and has **Cancel Save**, and a chat never applies one.

## §app.merge-queue/models — The review and merge-thread models, per project

Each project has two models of its own on this computer: the **review model**
(§app.merge-queue/review) and the **merge-thread model** (§chat.merge-queue/thread). Each is a
model (its provider first: `provider/model`) and an effort, picked in the same model picker as the Project Assistant's (model
first, then effort), within Settings → Models' policy.
- **Until picked**, each reads "Same as new chats ({model} · {effort} today)" and behaves as it did
  before: the chat opens on the new-chat default. **Use New-Chat Model** puts a picked one back to
  that.
- **A change applies** from the next review, or the next fresh merge thread. A review already running
  keeps its model, and so does the merge thread until it is replaced.
- **A model turned off** in Settings → Models can't be picked ("{model} is turned off in Settings →
  Models and can't be used…"). One picked that later can't run (turned off since, or its backend
  not signed in) is kept, falls back to the new-chat default, and the row says why ("{model} isn't
  signed in on this computer").
- **Only the operator's page** sets them; no chat, the Overseer included, can.
- **Kept on this computer only**, never in the project's file and never in the shipped Merge
  reviewer or Merge thread profiles: a collaborator without these models is never handed them. A
  new project starts on the new-chat default.

## §app.merge-queue/strategies — How a branch lands

Each project in the queue has one **How it lands** setting:
- **Merge locally** (the default, and what every project already in the queue keeps): the target
  moves to exactly the tested commit and is pushed (§app.merge-queue/land, §app.merge-queue/push).
  Under it, **One commit per branch** (`merge.squash`, off by default, saved from Settings → Merge
  Queue) lands each branch as one commit on top of the target instead of a merge commit: the branch's
  changes and its docs together. Its message is the branch's one commit subject with "Landed from
  {branch} onto {target} as one commit.", or "Land {branch} onto {target} ({n} commits)" with each
  commit's subject. That one commit is what the checks test, so the target still moves to exactly the
  tested commit; the branch's own commit isn't on the target, as with a host's squash. A release's
  entry never lands as one commit.
- **Pull request on GitHub** or **Merge request on GitLab**: the branch is published and a request
  opened from it, which you or your team merge on the host (§app.merge-queue/publish,
  §app.merge-queue/requests).
- **Push branch only**: the branch is published, and you open the request yourself. It is how a
  project on any other host lands (§app.merge-queue/publish).

**The same start every time.** Whatever the setting, Land runs Sova's checks and the review first
(§app.merge-queue/run); only the ending differs. A project that wants its request open sooner
sets up "no automated tests" (§app.merge-queue/setup).

**Suggested from origin.** A github.com `origin` suggests Pull request; a GitLab host (gitlab.com,
a host named `gitlab.…`, or any host this computer's GitLab tool is signed in to,
§app.merge-queue/hosts) suggests Merge request; no `origin` or another host suggests Merge locally. The suggestion is offered to the Setup
chat (§app.project-setup/investigate), and shows on the settings' not-set-up note and on the setting's row while it differs from what is in effect ("Suggested from origin:
{why}"). Nothing changes until you pick.

**Where it is kept: either place, your choice when you save.**
- In the project's file, `merge.land`, shared with everyone who uses Sova on that repository, saved
  as §app.merge-queue/settings-save says. A file without the key reads Merge locally; the key is
  not part of the services definition, so changing it touches no running service.
- Or on this computer only, for that project.

When both are set, this computer's wins. The row says which one is in effect and where it comes
from ("Pull request on GitHub · this computer, overrides project: Merge locally", "{way} · project
file", "{way} · Sova's default"), with **Clear Override** while this computer's choice is in effect.
Picking another way asks where to keep it, **This computer only** or **Project file**, and saves with
**Save on This Computer** or **Save to Project File**.

**Pinned on each approval** (§app.merge-queue/approve): a setting changed after a branch is
approved never redirects it.

**The routes.** Setting how it lands, Publish and Update Local Main are the operator's page only: a
chat, a script, the Overseer or an extension is refused with a sentence. Saving `local` to the
project file removes the key.

**While a release is open** (§app.release/checks), a choice kept on this computer can't be set or
cleared: "how it lands can't change while release {tag} is open: change it after Publish or Cancel Release",
shown as an error, and Clear Override leaves the choice in place. A change to the project file is a
save, so it waits like any save and is made after Publish or Cancel Release
(§app.merge-queue/settings-save). **Releases need
Merge locally:** a release lands its commit on the target and pushes it itself, so a project that
lands by request or by pushing a branch can't release yet (§app.release/start).

**Typed words.** The Land menu offers no other way of landing. But "open a PR" or "open an MR",
typed by the user in the chat that owns the branch, is never blocked:
- on a project the queue serves, the chat records it with `worktree land` under the same rules as
  "land it" (§chat.worktrees/tool, §chat.worktrees/land-own-word), and that approval lands as a
  request on `origin`'s host, whatever the project's setting, after the same checks. The host decides,
  not the word: "open a PR" on a GitLab `origin` opens a merge request there, and "open an MR" on
  GitHub a pull request; the wording is never refused. The host and its sign-in are checked when the
  approval is taken (§app.merge-queue/approve, §app.merge-queue/hosts);
- in a repository the queue doesn't serve, nothing is recorded: the chat is told to open the request
  itself with the host's tool (`gh pr create`, `glab mr create`), with no Sova checks or scan.

"open the PR" is not a go-ahead, and the same rules as "land it" hold for not-now words and
questions (§chat.worktrees/tool).

## §app.merge-queue/project-shapes — Projects of any shape

The queue reads only the project's definition, so the same rules hold for a project in any
language and any layout:
- **A working folder per check.** A check may name the folder it runs in (`cwd`, relative to the
  checkout and inside it, §app.project-services/contract), so a repository of several packages runs
  each package's checks in its own folder, with variables of its own (`env`). Without one, a check
  runs at the copy's root. Its selection and its reruns' files are read from its folder, its report's
  files named from the checkout's root. A folder the merged tree doesn't have fails the check ("the
  check's folder {folder}/ isn't in the merged tree").
- **Test reports in any language.** A check's failing files and tests come from its `SOVA_OUT`
  report; where it writes none, from the report it declares (`report`: a JUnit XML file or folder, or
  TAP in a file or on its output), or from TAP on its output when that starts "TAP version"; only a report written during the
  run counts, so a project in any
  language has its failures named by file and test; else from the test file names in its output. Blame
  (§app.merge-queue/blame) and the flaky count (§app.merge-queue/flaky) use them alike.
- **Submodules and large files.** When the project has git submodules, each run checks them out in
  the merge copy at the commits the merged tree names; when it uses Git LFS, each run fetches its
  files there and checks none is left a pointer, each as a step of the run after the merge (a dry
  run's too). The main checkout's submodules follow each landing. Settings → Merge Queue warns of
  either ("Has submodules: each run checks them out from their own remotes"; "Uses Git LFS: each run
  fetches its files", and "git-lfs isn't installed on this computer: landings fail until it is."
  when it is missing, §app.merge-queue/settings). A submodule
  commit the branch points at that can't be checked out is the branch's failure; LFS files that can't
  be fetched (git-lfs missing, a file still a pointer) are a machine failure: the queue pauses after
  the second, and no branch is blamed (§app.merge-queue/blame).
- **A remote not named origin.** The remote the queue fetches from and pushes to is `origin`, or
  the one the definition's `merge.remote` names. Everything this spec says of `origin` (the push, the
  strip's "Pushed to", a host's target, publishing) means that remote.
- **No remote.** A project with no such remote lands locally and never pushes; nothing is held
  (§app.merge-queue/push), and the strip reads No remote ("no remote named {name}" when the
  definition names one the repository doesn't have).

## §app.merge-queue/publish — Publishing a branch to its host

For Spec work, after docs and draft removal verify the actual outgoing head and prove its merge
onto the pinned target gives the reviewed tree. Check before push, opening a request and recovery.
Don't replay an uncertain publish. Neither push nor request confirms a promise. Fetch the real merge
and verify the exact promotion, including squash equivalents; report a mismatch as merged but
unconfirmed (§app.spec-signoff/delivery).

Under Pull request, Merge request and Push branch only (§app.merge-queue/strategies), a branch
whose checks and review passed is published to `origin`. What goes out is the branch itself, under
its own name, with its spec docs: the merge with the host's target was only for testing. It goes out
exactly as the chat's folder has it, its own drafts set aside at Land and the spec docs commit on
top, never as a copy only the host has, so however the host merges it no draft of the branch's
reaches the target (§chat.worktrees/drafts-after-landing). An approved commit that still carries its
own drafts in Git (one below the tip) has them set aside in the chat's folder first, waiting while
that folder has uncommitted files or isn't on the branch. A head that would still bring them to the
target is refused, never pushed, and says to Land it again from its folder.

**Old drafts the target has.** A branch's removal of one lands. Its edit of one doesn't: before
publishing, Sova puts the target's version back on the branch, in the spec docs commit or else in a
commit of its own ("Old spec drafts left as the main branch has them: {names}"), and the Pushed or
requested card says "Its change to {names} was left out: old drafts on main are only changed there."

**The spec docs commit, in the chat's folder.** The run's docs commit (§app.merge-queue/run) is
made again on the approved commit itself and fast-forwarded into the branch's worktree, so the
chat's folder has the same commit and its next push never clashes. Sova makes it only while the chat
that owns the branch is idle (not busy, and no workers working) and its worktree has no uncommitted
edits and is on the branch; until then the entry waits, before anything is written or pushed, and
says which ("the chat working on {branch} is busy: the spec docs commit waits until it is idle"),
and Sova tries again by itself. A branch that has moved past the approved commit is handed back to
its chat: "Land Again to include the newer commits".
An approval without its specs, or a branch with no drafts of its own, gets no docs commit. The
reviewer on the host sees the docs change with the code.

**Its drafts read as landed.** Once the branch is published, each draft the run made official and
unedited since gets the spec tool's promotion entries, under the draft tool's lock, as it would have
had the tool landed it there: in the branch folder's `draft.json`, or, for a `draft.json` Git still
tracks, in the worktree's receipt store (§app.merge-queue/land); nothing is deleted or moved, and
nothing is committed for them. The
folder holds the docs commit, so that is all the draft tool's own rule needs
(§tools.spec/draft-official): a draft reads official however the host merges the request, squash
included, and whether or not the local target has caught up. A record the landing gave
`authority: "accepted"` needs this: without the entries it differs from the draft's, and the merged
row would say its drafts didn't land (§chat.worktrees/readiness).

**Pushed as a fast-forward, never forced.** A branch on `origin` that has commits the published one
lacks (someone pushed to it on the host) is refused with the reason, never overwritten, and nothing
is pushed. Nothing is published while a push hold is on (§app.merge-queue/push).

**Merged on the host.** Once the host merges the request or the pushed branch, by a merge commit, a
squash or a rebase, the head Sova pushed counts as landed for the branch, beside the approved commit
(§chat.worktrees/nothing-left), so the branch reads Merged and Land Again pushes on top of it.

**Scanned by Sova first.** Before anything is published, Sova itself scans all of it for
secrets and the project's private names (§app.merge-queue/push): every commit from the host's target
to the published tip (their messages, file names and added lines, spec text included; a merge read
against its first parent) and, for a request, its title and description. This holds whatever checks
the project lists; only the project's scan setting changes it (§app.merge-queue/scan-setting): under
secrets only it looks for secrets alone and never waits for names, and while it is off nothing is
scanned before publishing. A finding, or a scan that can't run (git failing, names that can't be read, more
than 2,000 commits), publishes nothing; the why never repeats the text that matched. A finding in the
branch's commits sends the entry back to its chat by itself (§app.merge-queue/send-back); one
in the request's words waits for you with the reason. A project whose scan matches names and whose
private names aren't set up publishes nothing, says so, and calls the merge thread in for them (§chat.merge-queue/thread).
Before this scan, the run's own Private names and secrets step has scanned the branch
(§app.merge-queue/names-step): a hit there waits for the user's Allow, Send Back or Ask the Merge
Thread, and this scan skips the matches the user allowed.

**Sign-in.** A request needs this computer's sign-in to its host (§app.merge-queue/hosts); a
missing one refuses it before anything is published. A request always opens on `origin`'s host. The
checks made at approval (§app.merge-queue/approve) run again here, in case anything changed since.

**When it goes out.** A new request waits for you to review its words first
(§app.merge-queue/requests). Push branch only, and Land Again onto a request already open, publish at
once; the entry reads Checking until it is out.

**Push branch only** ends here: the entry reads **Pushed**, "Pushed {branch} at {sha}", and the
request is yours to open.

**Never twice.** What Sova is about to publish is recorded before it pushes or opens a request. A
restart or a lost connection in between checks the host for the branch and the request first, so a
retry never pushes over it or opens a second request. A publication Sova stopped in the middle of is
finished from that same tested run at the next start, never rerun; until it goes out it reads "Sova
stopped while publishing it: finishing it".

## §app.merge-queue/requests — Pull and merge requests

On a project that lands by pull request on GitHub or merge request on GitLab
(§app.merge-queue/strategies), a branch that passed is published (§app.merge-queue/publish) and a
request is opened from it into the target.

**Its words, seen first.** Sova writes the request's title (the chat's title, else the branch's
name) and description (the merge thread's note, the checks that passed, the review's notes and the
specs it changes, ending "Opened by Sova"), following the project's request kit and the repository's
own template (§app.merge-queue/request-kit). Before anything goes to the host, the entry and the
chat's card show them to read and edit ("Review the request", **Review Request**): the title, the
description, **Open as a draft** (off: it opens ready), where the text came from ("Written from
{folder} · {n} checks passed", "{x} of {n} checks failed", or "No request folder: written in Sova's
plain default."), and **Publish Pull Request** (or **Publish Draft Merge Request**, and so on) and
**Remove from Queue**. There is no Send Back to Chat: a request's words are the user's to edit here.
Only Sova's own checks hold Publish (a title, on one line, at most 255 characters; a description of
at most 60,000): the kit's failed checks are shown, never a lock (§app.merge-queue/request-kit). A
wait on the chat, a finding in the words, a missing sign-in or private names not set up keep it
here, with the reason. When Sova couldn't write the text at all (a kit check that can't run), Review
Request opens an empty form with the reason and "Write the title and description yourself, then
publish." After Publish, it reads "Opening the PR" ("Opening the MR"; Push branch only: "Pushing the
branch") with the queue's reason as its line ("Publishing to GitHub."), and no Review Request, until
the request is open or refused. A refusal leaves the words as you left them, with Review Request and
"{reason}. Fix it, then publish again." The line moves on meanwhile.

**Who merges.** You or your team, on the host. Sova never merges a request and never turns on the
host's auto-merge.

**An open request never holds up the line.** The next branch starts as soon as it is opened. The
entry waits on the host (§app.merge-queue/view), and the card follows it
(§chat.merge-queue/chat-card): "PR #{n} open · checks running on GitHub" (GitLab: "MR !{n} open ·
…"), "… · checks passed on GitHub", then "Host checks failed", "Changes requested", "Approved",
"Conflicts on GitHub"; the first that holds of merged, closed, conflicts, host checks failed,
changes requested, approved, open. Host checks that report nothing read "… · no checks reported on
GitHub", never passed. **Open on GitHub** (or GitLab) shows whenever the request has an address.
Sova checks the host every 3 minutes while any request is open, and when the Merge Queue tab is
opened (at most every 20 seconds). These changes start no paid chat turn. The queue view lists open
requests newest first, with those closed or pushed in the last 7 days.

**Host checks failing** is not blamed on the branch as Sova's checks are, and the entry says nobody
is blamed. Host checks failing, changes requested and conflicts go back to the branch's chat by
themselves, as a request with the host's reason and the request's address
(§app.merge-queue/send-back), once per problem at the request's head, and the entry reads "Back with
the chat". While the user's Land stands, the chat's checked fix is checked again and pushed to the
same request by itself (§app.merge-queue/standing-approval), as Land Again would, up to its tries;
changes requested that ask for something the user must decide wait for them
(§app.merge-queue/needs-user). There is no Send Back to Chat.

**Merged.** Only when the host says merged does the entry read **Landed**, and the chat hears of it
as today (§chat.merge-queue/chat-turns). The host's merge counts as the queue's own
(§app.merge-queue/master-moved). The host may squash or rebase, so it says what Sova checked and
that the host's merge is final ("Merged on GitHub. Sova checked it merged with {target}; GitHub's
merge is final."). Deleting the branch on the host is left to the host's own setting; the worktree
retires by itself once nothing is left and nothing uses it (§chat.worktrees/retirement).

**Closed without merging** reads "Closed on GitHub", with **Land Again** while the queue still
serves the project; a repository it no longer serves shows no Land at all, even on an old closed
request. Land Again also shows while a request is open, or a branch pushed, once the branch has
newer commits that hold real work.

**New commits: added on top, never rewritten.** Land Again on a branch whose request is open,
waiting for review or closed puts the same entry back in line (it keeps its request). It checks it
again, merged with the host's latest target, makes a new docs commit for any new drafts, and pushes
it to the same request as ordinary new commits: what the request had stays an ancestor of what it
gets.

**Tested against what the host has.** Every run on such a project starts from the host's target,
fetched just before (§app.merge-queue/run), so a branch waiting while the host merges another is
tested on the host's newest target, and the host's merge never pauses the line
(§app.merge-queue/master-moved).

**Update Local Main** brings the target on this computer up to the host's, only when the user
presses it (§app.merge-queue/update-local-main).

## §app.merge-queue/update-local-main — Update Local Main

The target on this computer is never moved by itself. The Merge Queue tab and the entry show "Local
main is {n} commits behind" with **Update Local Main**, which fetches the host's target and
fast-forwards the local one, and the main checkout, to it. The queue does it itself, so it never
counts as moved outside the queue, and it never pauses the line; a run checking meanwhile keeps
going on its moved base and is never voided. When the project folder has uncommitted edits
("{folder} has uncommitted changes (…): commit or put them away, then Update Local Main again"), or
the local target has commits the host lacks, it is refused with the reason and nothing is forced.
If the local target moved but its checkout couldn't follow, record the move and tell the user
which commit the target reached and which folder to reconcile. Keep their edits and the line moving.
When it is already current it says "Local main is already current." While a release is open it is
refused too, since the target stays on the release: "{target} stays on the release commit while
release {tag} is open: update it after Publish or Cancel Release" (§app.release/checks).

## §app.merge-queue/hosts — GitHub and GitLab, signed in on this computer

The first hosts are GitHub and GitLab (gitlab.com or a GitLab of its own), together. Any other host
lands by Push branch only (§app.merge-queue/strategies).

**Their own sign-in.** Sova talks to GitHub only through its tool `gh`, and to GitLab only through
`glab`, using the sign-in the tool already has on this computer. It never asks for, stores, passes,
prints or reads a token. Before a request is published it checks the login:
- missing or expired: "Sign in to GitHub on this computer first (gh auth login)" (or "Sign in to
  GitLab on this computer first (glab auth login)", with " --hostname {host}" for a GitLab of its
  own);
- the tool not installed: "GitHub's command-line tool (gh) isn't installed on this computer" (or
  GitLab's, glab).

The How it lands row says whether this computer is signed in to the project's host.

**From the server only.** Every call to a host (find, open, read a request) is made by Sova's
server, never by a chat on a queue project: with no shell, the text passed on its input, no prompt,
pager, update check, telemetry or colour, and a time limit that stops the tool (15 s for the login,
30 s for a read, 90 s to open). An error Sova shows or keeps is cleaned first: no colour codes, no
line naming a token, secrets and credentials in addresses removed, at most 3 lines and 300
characters.

**What Sova reads of a request.** Open, draft, merged or closed; the host's checks running, passed,
failed or not reported (none reported, or a skipped GitLab pipeline, reads not reported, never
passed); its review approved, changes requested, review required or none; whether it merges cleanly
or conflicts; its head commit. Merged counts only on the host's word, with its merge or squash
commit. Before opening a request Sova looks for one already open from the same branch into the same
target, so a retry never opens a second (§app.merge-queue/publish).

**Logins kept from chats.** The Overseer's file tools can't read either tool's saved login, both
hosts' token shapes are redacted wherever the Overseer reads (§app.overseer/tools), and a sandboxed
chat sees neither tool's config (§chat.sandbox/what-on-enforces).

## §app.merge-queue/request-kit — The request skill folder

A project may declare a **request kit** in its definition's `merge` section (`merge.request`, such
as `.sova/playbook-config/request/`, or `.sova/playbooks/request/` for a project set up before the move,
§chat.playbooks/playbook-config). It is a skill-shaped folder, like the review kit
(§app.merge-queue/review): `PLAYBOOK.md`, its instructions on how to write a request's title and
description; `references/` (templates, examples); and `scripts/check*.mjs`, its own checks, run in
name order. It is never a registered skill and is in no skills folder. A named folder that is
missing, outside the project (by path or link) or has no `PLAYBOOK.md` is an error, never skipped;
a reference that links outside the folder isn't read. Sova ships an example kit in its own
repository.

**The text.** Sova writes each request's title and description by following the kit, with the
repository's own template when it has one (GitHub's `pull_request_template.md` in `.github/`, the
root or `docs/`; GitLab's `.gitlab/merge_request_templates/Default.md`, or its only one). Without a
kit, it writes a plain default: the chat's title, then "What this changes", "Sova's checks" (or "No
automated tests (the project's setting)"), "Review" and "Specs". The description always ends
"Opened by Sova".

**Its checks, before you see it** (§app.merge-queue/requests). Sova's own come first: a title, on one
line, at most 255 characters; a description, at most 60,000. Then each of the kit's checks reads the
title, description, host, branch and target, in its own folder, with a throwaway home, no token in
its environment and 20 seconds. A failing check sends the text back to be rewritten with its reason,
up to 3 tries in all. Still failing, the last text is shown for your review with the failing check
and its reason, and you may edit it and publish: the kit is house style, while the scan of the title
and description stays the safety gate (§app.merge-queue/publish). A check that can't start or runs
past its time refuses at once, and no text is shown.

It can be read, never edited, from Settings → Merge Queue's **Open Folder**
(§app.merge-queue/settings).
