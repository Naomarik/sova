---
title: Spec
description: With spec on, the agent works from the project's spec. It reads the claims a task touches before coding, and proposes changes to them in drafts that become official when its branch lands.
group: Modes
subgroup: Minor
order: 6
---

## The project's spec

A project's spec is its documentation of what the product does, kept in the repository under
`.sova/spec/`: Markdown files that state the claims, and a record of each claim in a small file
beside its Markdown file (an older spec may keep every record in one `manifest.json`; the tools read
both, and one command converts it). A
claim is one promise about the product, listed with the files that implement it and labels saying
how far it has been checked. A project with no spec yet can start one: the agent begins it in a
draft.

Spec is a minor mode: turn it on in the chat's mode menu (see [Modes](/docs/modes/)), in either
major mode. While it's on, the agent follows a guide in two parts. A short **finding-your-way**
part rides every turn. The **writing procedure** (drafts, agreement, evidence, promotion) reaches
the agent once, when it starts to change what the product does or when your chat first touches a
draft that has an agreed list. Your chat's agent also
gets a short paragraph every turn, and a second procedure with the first, for
[keeping what you agreed](#keeping-what-you-agreed); workers get neither.

## Finding its way

The short part has the agent:

1. Search the spec with a few words of the task, a file or a name, and use the spec's map when
   that finds nothing.
2. Read the claims that fit, look at their neighbours, and check what relies on a claim it will
   change. A link it didn't read is unread, never absent.
3. Check each claim against the code it lists: a claim's labels are not proof, and where a claim
   and the code disagree, it says so.
4. Name the file or commit behind every finding, and report on the product, not on the spec
   procedure.

In Sova the agent does these look-ups with its `spec` tool, which every chat you code in and every
worker but a team's monitor has, whether or not spec is on. The tool only reads: the project's spec or
one of its drafts, in the chat's own folder or a worktree it tracks. In a project with no spec it
answers "This project has no spec here." For a folder that doesn't exist it answers with an error
saying so.

The spec tools a chat and its workers run, for look-ups and drafts alike, are the ones of the copy
of Sova that runs that chat, and the merge queue and releases use the running Sova's own, so a link
in your pi folder into an older copy of Sova never changes them. A pi terminal, and a chat on a
remote machine, use the tools installed in their own agent folder.

## Before coding

Before its first edit that changes what the product does, the agent reads the writing procedure.
If it hasn't read it by then, the procedure arrives once on its own, with the first spec note after
an edit, with your go-ahead on an alignment, or on the first tool result of a chat that reads or
lists a draft holding an agreed list (its list, first wording or reports) or runs a draft command on
it. After the chat is compacted it arrives again. It
never changes the chat's instructions, so a Claude Code chat doesn't restart for it.

The procedure has the agent read the claims the task touches, one passage at a time. It then
proposes the change to the spec in a **draft**, kept apart from the current spec, writing the new
promise before the code. A change reaches the spec only when it is **promoted**.

## While coding

After a tool call that brings new changed files, the agent gets a short **`[spec census]`** note on
that tool result. It says how many changed files the spec covers and how many no claim covers yet,
and names the new ones. Read-only tools don't trigger it.

If the change contradicts a claim that existed before the task, or changes what a user sees beyond
it, the agent updates that claim in the task's draft without asking: your go-ahead for the task
covers it. Its reply lists each one as "Also updates {claim}: {what}".

## With align on too

Without a project spec, decisions stay in the alignment and the session. With a spec, each
question can name the promise it decides. The agent records the answer only on that exact promise
in the draft. If the target is missing or ambiguous, it reports the decision as unlinked.
With align off, the agent can record a decision directly in a draft without making a card.

A promise's **decisions** keep the answer, its basis, who recorded it, when, and any recorded
decider and reason. What was recommended, why and by which model is kept beside it, even when you
chose something else. Accepting a recommendation never makes its reasoning yours, and a choice you
left to the agent is recorded as the agent's. Anything nobody recorded stays unknown.

Replacing an answer keeps the earlier one. `read` shows the choices that stand now, and
`read --history` adds the ones they replaced. `where` finds a promise by the words of its decisions and
named tests too, and says which one matched. Only new decisions carry these details: older ones stay
as they were recorded. Promoting a change to that
history or its test names alone leaves the existing check and test results in place. New checks
cover the behavior and words, not those lists. An older check of the whole record reads `unchecked`
if the lists it covered change.

A promise can name tests in its record's `tests` list. Those names and any saved with the check
appear together, once per exact test name. A name without a result reads *missing*, not *passing*.

When you confirm an alignment, that go-ahead is also your agreement to the promises it decides.
Before it builds anything, the agent writes each decision that changes behavior as a promise in a
draft and stamps it with who agreed and when, marked *agreed, not built*; the promises become official
when the branch lands. If the agent hasn't been given the writing procedure yet, it comes with that
go-ahead. The build then updates those same promises. If a later change edits the
numbers or names in a promise you agreed to without a new agreement, promotion points it out.

## Finishing

Before landing, the affected promises are compared with what was built, and each result is recorded with
the `spec_review` tool (listed only while spec is on; it is not in the chat's or a worker's tool list
with spec off). A review says **matches**, **differs** or **couldn't check**, what was tried, and which
wording and code were read. When either changes afterwards, that promise needs a new review. For work with
[a list of what you agreed](#keeping-what-you-agreed), people who built none of it do this, before the
branch is marked done. For other work the chat or its spec writer does it, and nothing waits for it. Sova's
server keeps the results, so while it is away none is recorded, and the agent is told so.

The agent updates only approved changes and differences shown on the differences card, asks before
correcting a pre-existing discrepancy, and flags any shortfall against agreed behavior for your decision,
never weakening a promise silently. **No wording change needed** in an older history means someone checked, not just
that the words stayed the same. A review neither promotes a draft nor blocks landing.

**Session detail → Spec** shows how far that has come, in this order:

1. **Needs you**, only when something does: a promise with a difference that asks for your decision, or an
   open question that names a promise. **Show in Chat** goes to the place where you answer it.
2. One block for each branch the chat worked on, with a line such as "6 promises changed, 4 checked."
   and its promises, each marked **New**, **Changed** or **Removed**. Those that need a decision come
   first, then those nobody can take or whose draft conflicts, those with a difference open, those that
   couldn't be checked, those that need checking, those that were reviewed, then **Landed**. A reviewed one reads
   **Matches**, **Differs** or **Couldn't check**. While a difference is open on a promise, it says so beside
   that, such as **1 difference open** or how far the change has come. An edit after a check says
   which: **Words changed since its check** or **Code changed since its check**. Open a promise for its
   wording before and after, the author's reason when given, and its history. **Signed Off** says who reviewed
   it and when, which wording they read, what they tried and what they found, and when a review doesn't count
   for the done mark. Past 25 promises, filters and **Show More** appear.
3. **Read, not changed**: the promises the chat or its workers only read.
4. Notes on activity that is missing and lookups that failed.

When the work has [a list of what you agreed](#keeping-what-you-agreed), its block opens with one sentence
on how far the work has got, in place of the counts. Once all is reviewed it says "Reviewed: everything matches
what you agreed." only when every promise, every agreed line and the whole journey match and nothing ever
differed. Else it says what is open, such as "Reviewed. 1 difference from what you agreed is open.", or "Nothing is
left open.", what is still open on these promises from earlier work, and what couldn't be checked. Under it is a line of steps: agreed list, promises written, divided, built, end check, marked done, landed. When differences were put to you, two more stand
apart from the rest, in another colour: **Differences** and **Fixes**. They are optional. They come after
Landed, or before it when you settled the differences before you landed anything. A step with nothing on
record is left out once a later one is ticked. Open the line for each step's fact and time. A step is ticked
for what is on record, never as a sign that the result is right. When later work takes over the name of work
that landed, the first keeps a line of its own, **Earlier work**, with how its differences ended. The rest is in
sections that fold, in this order:

- **Differences** from what you agreed: for each, the line of your agreed list or the promise it is about, what was agreed, what was built, why, what it costs, and
  how far it is, such as **Not answered**, **Answered** with your answer, **Accepted**, or **Left open** once
  the branch has landed. A change you asked for says how far it got: **To be changed**, **Being changed**,
  **Changed, not reviewed again yet**, **Changed and reviewed again**, or **Reviewed again: it still
  differs**, and then a second round begins under the same difference, with the first still shown. Those
  the chat fixed before asking you stand under a line of their own, and one that was no difference after all
  reads **Found by mistake**, with why. What later work settled says so only once that has landed: until then it
  reads **not landed yet**. One found on another computer says that its details aren't on this one.
  You read them here and answer them on
  the card in the chat, or with align off in the chat itself.
- **What you agreed**: the whole list, word for word, with what you said in quotes. **Show Reply** goes to the
  message of yours a line cites, when it is in this chat.
- **Promises**, as above, with every promise the draft changes, however it was edited. Until a promise is
  reviewed, its row also says what its worker recorded: **Met**, **Met in part**, **Part met** when only a part
  was theirs, **Not met**, that it stopped with a question, or that no result was recorded. That is the worker's
  own word, not a check. A row says when the wording moved: **Reworded since first written**, **Added after the
  first wording** or **Removed since first written**. An opened promise has the wording **Since First Written**,
  **Since the Draft Began** and **As It Is Now**, and what each report says about it.
- **Team**: how the work was divided, what each worker finished, and its report to read whole.
- **End check**: a progress bar from when the review begins until nothing is missing ("31 of 43 reviewed"), also
  when new work took the done mark back, and none once the work is marked done or landed. Then how many promises match
  the code, differ and couldn't be checked. After a landing it goes on showing what landed, or what a
  done mark given since covered, where that is on record, until the next done mark needs a review. Opened, it shows each group of promises with its reviewer and whether that
  one is running, between turns or ended, the lines you agreed, the
  links between groups and the whole journey, what the chat said wasn't checked, and a summary when the
  reviewers wrote one. An agreed line or the journey whose review is out of date reads **To review again**.

Looking at the differences is optional. While one is unanswered and the branch hasn't landed, a
plain block marked **optional** near the top of the tab says how many there are, and **Review in Chat**
goes to the card. After the landing, the work's own block says how many you can still answer, with the same button.
They never sit under Needs you, never mark the chat as waiting for you and never hold a landing. With
align off, **Open the Reply** goes to the reply that has them, also after the landing and in a reopened
chat. With **End review** off, no review is needed, and one line says so.

**Needs you** then also holds a worker that stopped on something you agreed, a line of the list that
waits for your answer, and a promise nobody can take. For the last two, **Answer in Chat** goes to the
end of the chat, where you answer. A worker's question stays until it is answered or the worker no longer
needs it.

When a draft's own file, `draft.json`, is missing or can't be read, its block says so and shows no steps, and
what is on record of the work made there stands on a line of its own. Put the file back and the rest returns.

After the worktree is gone, the chat still shows the list you agreed, the promises, who signed each one off,
and each difference with every round and how it ended. That comes from a record Sova keeps of each piece of
work, on this computer only: it is never in the repository or a shared link, going back in the chat takes
nothing out of it (an answer on record stays, and you answer again to change it), and the same chat opened on
another computer shows its work without the reviews. It stays when the draft, the worktree, the workers or
the chat are gone, so words of yours that a list quotes can outlast the chat you typed them in. Sova removes
it only when the work never landed and neither its draft nor any of its chats, archived ones included, exists
any more, and never when it couldn't look. The first wording,
the division and the reports go with the draft and read as not kept. An older chat shows what it saved
itself: up to 64 KB of the list and 500 promises for a draft. For its differences it shows your answer, and
says when it isn't known whether that was applied. Work without an agreed list shows its counts and
promises, and nothing more.

With spec off, the tab says so and still lists what the chat read or changed earlier. It follows the
chat, its workers and the branch's landing by itself, and changes nothing.

Once the agent stops editing, its next tool call carries one more line, the
**unread** line. It names the claims the agent's own changed files land in that the agent hasn't read
yet, ranked by the names, strings and numbers in the lines it changed, with a claim that only
shares a broad file with many others ranked lower: at most ten are marked read first, and the
rest are left to the one command that lists them, uncounted, so the line asks only for the ones it
names. A claim that still
states a value the change removed (say, "12 MB" after a limit went to 16 MB) says so and is always
marked read first. The agent reads the ones
marked first. The line comes once, and again only when a later edit lands in other claims.

When the work is done, the agent checks each promise it changed against what it built and records a short
note on what it checked. Its drafts become official when its branch lands: after the landing's checks pass,
the landing makes the branch's own drafts official in one step and commits that with the code, so the docs
land in the same merge as the code they describe, and there is no second, docs-only merge. A branch may
commit its drafts; only the official spec reaches the default branch, never a draft folder, and drafts
already on the default branch are left as they are. Drafts that wouldn't fit (a promise with no note, or one
that changed on the default branch since) hold the branch and go back to its chat, which fixes them without
a new commit. The merge queue makes them official in its merge copy before its checks run, so the docs that
land were tested; pressing Land never records you as agreeing to them. Where nothing lands branches, the
agent runs that one step itself before its last commit, and its work reads **Landed** in the Spec tab once what
that step wrote is on the default branch; drafts made on the default branch in the project's
main folder stay uncommitted there (Git ignores them in that folder only). A draft whose branch already
landed without it lands with that branch's next Land.

A turn with spec on ends when the model stops, as one with spec off does. Nothing re-prompts it, and
nothing checks what a reply says about the spec. The agent is asked to include the "Also updates"
lines and, where it keeps a list of what you agreed, that list and how the result compares with it
(see [Keeping what you agreed](#keeping-what-you-agreed)).

The tools check structure: that a claim exists, maps to files and is labelled. No check proves a
claim is true. That is still a reading of the code. Two readings a claim's line shows beside its labels
say how far that reading went: `checked <date> by <who>` when a landing kept a check of the record and
the words a reader sees now (else `unchecked`), and `out of date` or `unknown` when a promise's own words
no longer come first in Git — its code moved since, or nothing dates it. Neither is a state of the spec
or a reason to refuse anything.

## The spec writer

A chat's [profile](/docs/subagent-profiles/) can name a **spec writer**: a helper that
writes the spec drafts while spec is on, so the main model doesn't have to. Set it in the profile's
**Spec writer** row ("Use a spec writer while spec is on"). The gear on spec's row in the mode
menu opens that row for the profile this chat's helpers run on. With none, the session writes
the spec itself. Without a fallback, if the writer can't run, the session writes it too.

## What workers get

Spec is the one minor mode that reaches workers. While it's on, every worker the chat starts gets
the same short part and a short note. A worker that writes code also gets the writing procedure
once, with its first spec note, its own duties first. A worker whose instructions don't carry the
guide gets a brief quoting the rules from both parts. The note says:

- its brief is its go-ahead;
- it works in the draft its brief names, or says which one it started;
- it doesn't commit unless its brief says so, and then only on its brief's branch, never by
  landing on the default branch; its notes on what it verified go in its draft, which lands with
  the branch;
- its final report lists each claim it updated that existed before the task.

When the draft has a list of what you agreed, the worker is given that too, and leaves the draft and
its notes to the chat unless its brief says otherwise (see
[What workers are given](#what-workers-are-given)).

When a worker that wrote code finishes, its summary carries one line naming the claims its changes
landed in, and the changed files no claim covers.

A worker gets the modes its parent has when it starts, so turning spec on or off later doesn't reach
a worker that's already running. A team's monitor gets no guide. A worker that runs on its worktree's
own agent folder has spec only while its parent has it on, too.

## Keeping what you agreed

With spec on, the agent writes down what you decided before it builds, builds against that, and shows
you each place the result differs before it calls the work done. There is nothing to switch on. A
small change stays small: one request is one line in the reply that says what the agent is about to
do, and one line at the end if nothing differs.

### The agreed list

Before any code, the agent shows you the **agreed list** in a message and asks you to correct it. The
list starts with what you asked for and each point you said mattered, then your answers. Each line
names the message of yours it came from:

- **You said** holds your own words, quoted or closely put.
- **You accepted** is a choice the agent offered. It counts only when you typed the reply yourself,
  after you were shown that exact choice, and the reply answers it.

A "go" or "looks good" accepts what the message it answers showed, and nothing asked elsewhere or later.
"Your recs" accepts the recommendations you were shown. "Up to you" accepts nothing: it leaves those choices
to the agent, and they're recorded as its own. Silence, pressing Land and the agent's own recommendation
never count as your answer. Neither does a message in the chat that you didn't type, such as one from
another session or the merge queue.

Everything else sits apart from your decisions. **Left to us** holds what you left open or handed back, and small
things nobody raised. **Needs you** holds what matters and you haven't answered, and only the work
that rests on it waits. If you already said to build and nothing needs you, the agent shows the list
and carries on.

To change the list, say so in the chat. Your new decision becomes a new line, and what it replaces
stays, struck through.

Taking over from another chat: add your own `Replies are message ids in chat ...` line before your first
new line. Each header names the chat its message ids are in and applies to every line below it until the
next such header, so a list that passes between chats is checked against each chat's own messages.

Taking over work that is already built: run the check before changing any code, whatever the reports say.

### What workers are given

Sova gives each worker that has spec the whole agreed list and the full text of the promises its brief
names, or of every promise the draft changes when the brief names none. A line you agreed outranks
the brief. The chat's answer says what was handed over. When a worker starts outside the worktree that holds the
list, it says that nothing was, and names the folder to give.

If the list or one of its promises changes while a worker runs, a worker that can edit files gets the
new text at its next step; the chat tells the others. When more changed than fits in one note, the rest is
named there with the file to read it in. A worker that was already running when the list
was first written gets it with the next instruction that names one of the promises.

When a team does the work, its coordinator divides the promises before anyone builds, writes down
who has each one, then briefs each member. If nobody can take one, your chat is told why. Team briefing
is Sova's standard way a team starts: your chat writes an objective carrying what the coordinator needs
because it has not seen the conversation, the coordinator reads it and looks at the project, asks you
when a fact, limit or decision is missing (holding only the member whose work depends on the answer),
and briefs each member, copying every limit, decision and turned-down idea that bears on its work
under "From the chat:" word for word, never summarised ([Teams](/docs/teams/#team-briefing)).

Each worker records what it finished, promise by promise: met, met in part, not met, or stopped with a
question, and whether that is for the whole promise or only its part. A part never counts as the whole.
Beside that it writes a report: what it built, what it chose and why, and what it didn't check. The report
keeps a heading for each promise, whatever else the brief asks for in it, so the Spec tab can show each
promise what was written on it. A worker that can write files keeps its report beside the draft, in the draft
folder's `reports/` directory, with the division; they travel with the draft and never land. A Planning &
specs or Investigation member, which edits no project files, may write its handover note and reports there or
in the chat's shared folder.
A chat that builds alone records what it finished in the same way, and keeps no report.

### When a worker stops and asks

Where your decisions leave something open, a worker takes the simple answer and reports it. It stops that
part and asks when a line you agreed can't be met, when meeting it would break another, or when it can't
tell whether a choice is yours. Its other parts go on. The question reaches you in the chat, with what can't
be done, why, and the options, and the Spec tab lists it under **Needs you**. Nobody else answers it for
you. The agent never builds a workaround and calls it met.

### Where the result differs

With **End review** on (a normal per-computer setting, on by default), the work is reviewed before the agent
calls it done, by reviewers who built none of it. Each promise the work changed gets a review of its own, and
so does each line you agreed. The last one looks at the whole journey from end to end, and at the links
between promises.

- **Small work gets one reviewer.** More gets a review team: Sova groups the promises by the links between
  them, the team's coordinator settles the groups and flags one that is too large for one reviewer, and at
  most six reviewers work at once.
- **The chat never reviews its own work**, not even a one-line change it made alone. A chat that takes over
  work already built has it reviewed before it changes any code, whatever the reports say.
- **Each review says matches, differs or couldn't check**, what was tried, and which version was read. It
  records who looked at what and what they said. It is no proof that they were right.

Sova refuses to mark the branch done until every promise, every agreed line and the journey has a result for
the version that is there now. "Differs" and "couldn't check" are results too, so a difference never holds
the mark. It also refuses a list that can't be gone through line by line: one with no numbered line, a number
given twice, or a line that was deleted instead of struck through. A mark covers the work that was there when it
was given. When another draft that needs its review is there later, the branch no longer reads Ready to land, and
its row names that draft. If no reviewer can start, the agent says the work was not reviewed, and why, and the branch isn't
marked done.

**Only after the check has reported**, the chat fixes what only misses an agreed line and can simply be fixed:
the fix restores what you agreed, with no trade-off, lost feature or cost. **Not simple, so on the card:** it
changes how saved data is kept, rebuilds a page or flow, or removes something that was built. If the chat is
unsure, it goes on the card. If you asked to see differences first (for example "don't change any code yet, show me
first"), everything goes on the card and nothing is fixed automatically. The reviewers report every
difference, simple or not, and someone other than the fixer reviews each fixed promise again. The reply says
what was built and lists what was changed back under **Fixed back to what you agreed**. When a worker's
report gave a reason for building it differently, the line names that reason in a few words, so you can still
prefer the built way.

Where the chat thinks a difference is no difference, it can't set it aside itself. It may ask once for a
second look, by another reviewer than the one who found it when there is one. If that reviewer finds it was
a mistake, the difference is closed with who said so and why, and the reply names it. A review that still
says it differs is then done again. One you have already
answered can't be closed this way.

With align on, the rest comes as an ordinary alignment card, titled for example "5 places where this work
differs from what you agreed" and marked **optional**. A piece of work has one such card, and a difference
found later is added to it. Each difference is one question: what was agreed, what was built, why, and what
it costs. A difference from a line you agreed becomes a question, and so does a promise reworded without your
asking. Something that was left to the agent and came out otherwise is listed under **Choices made**.

The chat marks the branch done in the same reply, with Sova's own count of what the reviews found. Before
that, each differing promise is reworded to say what was built and reviewed again, briefly. The difference
stays on the promise's record.

The card is optional. You can answer it, leave it, or land as it is, and it never marks the chat as waiting
for you. Sova never holds the mark, readiness or Land for the card's answers.

The chat acts on your answers once every question is answered, or once you say to go ahead with what you
answered. Until then it changes no promise and sends no fix, before or after a landing. An answer you give
after going ahead waits in the same way. On this card a bare
go-ahead accepts nothing: it means go ahead with what was answered. The chat takes its own recommendations
for all of them only when you say so. What you answer decides what happens:

| Your answer | What happens |
|---|---|
| Accept it as built | The promise says only what was built, and your decision is recorded on it. That settles the difference. The agreed list gets the new line. |
| Change it to what was agreed | It goes back to be fixed. The promise is reworded to what you agreed, and someone other than the fixer reviews it again, with every other promise whose code the fix changed. If it matches, the difference is settled. If it still differs, the same question comes back for a second round, and the first stays shown. |
| Left open | Nothing is accepted, and no decision is recorded. The difference stays on the promise and lands with it. |

After a change, the chat marks the branch done again: a fix is new work, so the branch isn't marked done while
it is made. Accepting alone needs no new mark, and no new review unless the promise's words change.

There are two ways to use the card:

- **Before you land.** Answer, let the chat finish the changes, then land the result.
- **After you land.** What was built lands, and landing answers nothing. If you had answered something the
  chat hadn't acted on, its reply says so in one sentence. The card still takes answers: the chat acts on
  them in the same way, as follow-up work, on the same branch while its folder is there, else on a new one.
  Nothing more lands until you land it. When only a promise's words change, it is reviewed again but the
  branch isn't marked again: the chat says it is ready and that you can press Land.

While a landing is waiting its turn or being checked, the chat changes no promise. It may go on fixing, and
writes the promises once the branch has landed.

A promise that lands with a difference open says so on the project's Spec page: **Differs from what was
agreed**, with how many are open. A difference that no promise covers stands on its area's heading. The page
never says what differs: that is in the Spec tab of the chat that did the work, on its computer. The label
stays until the difference is settled and that has landed.

The card is the whole report of what remains different. Under **Findings** it also lists the small **choices
made** along the way, the promises **reworded** since they were first written, each with why, and anything that
wasn't checked. The reply beside it is a sentence or two that names the card, says plainly what was built, and
carries any **Fixed back to what you agreed** list.

There is no card when nothing differs: the agent says in one line that the work was checked against
what you agreed and all of it is met. It says so only when everything was reviewed and could be checked. If it fixed simple
differences first, its reply still says what was built and lists them. With align off
there is no card either: the differences come in the reply as numbered questions with lettered
options, and you answer there. The same rules hold, before and after a landing, and the Spec tab lists each
difference and how it ended, as it does with a card. Without a card, the reply carries the choices made, what was reworded
and what is **still open**, each only when there is something to list.

### What it never does

Land is always yours, at any time. Nothing that is still different holds it, and neither the merge queue nor
Land asks for a review. The done mark does, with spec mode and **End review** on, and only for a draft that
has both an agreed list and its first wording and hasn't landed yet. It has landed when Sova recorded its
landing and no promise changed since, or when the default branch's own spec says what the draft says. Making
it official in its own branch is no landing, so it is still reviewed first. A line you agree after a done
mark is reviewed before the next one, also when the work landed in between. So is a change made after the
landing for one of the work's differences, in code alone too; other later commits ask for no review. Drafts without both,
documentation-only drafts, work exempt from drafts, chats with spec off and **End review** off are marked
done as before. The agreed list, the first wording of the promises and the workers' reports (the division
among them) are kept beside the draft and never land: only the official spec does, with the decisions and
the open differences recorded on its promises.

They never count as uncommitted files in any project, whether Git tracks, stages or modifies them, and
whether or not an ignore file exists or `first-wording --write` has run. `first-wording --write` writes
an ignore file only as a convenience for Git. A folder holding only those files and its ignore file is
no draft. Whatever copies, sets aside, restores or recovers a draft keeps `agreed.md`, `first-wording/`
and `reports/` byte for byte; only deleting the draft or its worktree removes them.

With **End review** off (Settings, not Experimental), no review is required and there is no differences
card: the chat is not told to run the check, and compares affected promises with the code itself through the
normal `spec_review` path. A running chat is told of a change of this setting on its next turn;
one that had spec on from its start also gets its instructions rewritten, so its whole conversation is sent again
once. The agreed
list, first wording, worker hand-out of the list and promises, division and worker reports still run; the
agreed-list paragraph keeps its agreed-list steps, including the read instruction beginning "Before code for
a behavior change, or before checking or finishing work that has an agreed list, read ..." and "A small
change is one line" (only the end-check line is left out).

Work that started without an agreed list finishes as it began. Work that doesn't change what the
product does has no list, and neither does writing down what existing code already does. A chat whose
tools run on another machine doesn't get any of this.

## Project coding sessions

A project has no coding-mode setting of its own: its coding sessions start in this computer's default mode,
the one the default profile starts in (**Update {name}** in a chat's mode menu saves it), and the project
page names it. A coding session has spec only when that default does, and you or an Overseer can turn it on
or off in a running session, as in any chat.
