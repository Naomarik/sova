# §tools/spec-agreed — Spec mode keeps what you agreed
> Part of the Sova design spec · [overview](../design/overview.md)

A chat with spec on lists what the user decided before any code, builds against that list, and, when
**End review** is on (§app.settings-dialog/end-review), shows the user every place the result differs
as it calls the work done (§tools.spec-agreed/every-spec-chat). It adds nothing to the official
spec's form: the full English documentation stays as it is.

Three things are kept beside a feature's draft (§tools.spec/land), and none of them ever lands
(§tools.spec-agreed/never-lands):

| What | Where |
|---|---|
| The **agreed list**: what the user decided, each line with the reply it came from | `agreed.md` in the draft's folder, its only copy |
| The **first wording**: the promises as written before building | `first-wording/` in the draft's folder |
| The **reports**: what each worker built, what it chose and why, and the division | `reports/` in the draft's folder |

In order: the list, shown to the user; the promises, in the draft; the first wording saved; the work
divided; the build, with each worker's results and report; with **End review** on
(§app.settings-dialog/end-review), the review of every changed promise (§tools.spec-agreed/check);
done, with the card of differences when there are some. The user's answers and the fixes they ask
for come after that, or never. After landing only the official spec carries forward, with the
decisions and the open differences on its promises (§tools.spec-agreed/open-findings): nobody keeps
these files up to date.

What a builder finished, what a reviewer found, how the review is divided and what became of each
difference are recorded as facts when they happen, in one record for each piece of work that Sova
itself keeps (§tools.spec-agreed/review-record). Sova works out where a promise stands from those
facts; it reads no status from a report's words, a file's time or a worker's name. **Each piece of
work has an identity of its own**, made once with its draft, so a later draft with the same name in
the same folder is other work. A draft from before this gets one the first time something is
recorded for it, and what was kept of it until then stays its own.

- **A chat working alone** does the same without the division and the reports, and has one reviewer
  check the result. It records a choice it makes as a decision on its promise when it makes it, and
  a result for each promise it finished (§tools.spec-agreed/reports).
- **A chat whose tools run on another machine** gets none of this: Sova can't read its draft there.

## §tools.spec-agreed/every-spec-chat — This is how spec mode works, sized to the work

Whenever a chat has spec on, this is how it works: there is nothing to turn on and one way it
behaves, except **End review** (§app.settings-dialog/end-review), the normal per-computer setting on
by default for the end check and its differences card. With **End review** off, there is no end
check and no differences card, and no review is required: the chat is not told to run them and
compares affected promises with the code through the normal `spec_review` path as spec mode does
today; the agreed list, first wording, worker hand-out of the list and promises, division and worker
reports still run. With spec off, nothing here exists: every prompt, worker, brief and answer is
what it was, and the `spec_review` tool is not listed at all (it is a spec-mode tool,
§app.spec-lookup/spec-tool).

The chat's prompt carries one short paragraph after its spec block, never a worker's. Its
agreed-list steps are the same with **End review** on or off: write and show the agreed list before
any code, what "You accepted" needs, stop and ask when an agreed line can't be met, and its read
instruction is "Before code for a behavior change, or before checking or finishing work that has an
agreed list, read ..." (naming `$core/../AGREED.md`; both the on and off variants say this), and **A
small change is one line** (with End review on or off; the check line is added only when End review
is on). Only with **End review** on does the paragraph also tell it to check before calling the work
done; **After the check, fix simple differences, have those reviewed again, and say what changed
back**. That file is the whole procedure, one copy, also handed over with the writing procedure
(§tools.spec/writing-on-demand), which names it; its check and differences-card steps apply only
with **End review** on. A test caps each chat paragraph at 180 words and the file at 1,500; raise a
cap before dropping a word that carries a rule.

- **A small change stays small.** The list is as long as what the user decided: one ask is one line,
  said in the reply that says what the chat is about to do, with no question and no wait of its own,
  with **End review** on or off. With **End review** on, a chat that does such a change alone starts
  one reviewer, also for one line, and never reviews its own work (§tools.spec-agreed/review-team);
  with no difference the user reads one line.
- **Work already under way carries on.** A draft that has promises but no agreed list, and no first
  wording or reports beside it, or a list and no first wording ever, was started before this or for
  another purpose. Its chat finishes it as before: nothing is written up afterwards, no check is
  owed, its workers get what they got before, and no tool, chat or screen calls it broken,
  incomplete or unchecked. A chat open when this arrives does the same with the work it has begun,
  and keeps a list from its next piece of work on.
- **Work exempt from drafts** (it changes no behavior) has no list and no check.
- **A draft that only documents what the code already does** has none either. Writing the whole spec of
  an existing project works as before.
- **A project with no spec** starts its first draft with `new`, as before, and a feature's list goes
  in that draft.

## §tools.spec-agreed/list — The agreed list holds only what the user really decided

`agreed.md` opens with `Replies are message ids in chat <session id>.`, then has one numbered line
per decision, `- A1. …`. It starts with what the user asked for, a line for each point they said
mattered, then their answers. That header line may appear again: each
`Replies are message ids in chat <session id>.` applies to every line below it until the next such
header, so a taken-over list has sections for different chats, each with its own chat id; a single
header keeps working as today. It is a header only as a whole line of its own with a real chat id,
outside a code block: the same words inside a decision's line or a quote are text, and change
neither that line nor the ones below it. Each agreed line is written on one line, never wrapped, so
nothing in a quote can be read as the list's own structure. A code block that never closes is read
as ordinary lines of the list, so one stray fence can't hide any. A quote that wraps all the same
stays a quote, also where one of its lines opens like a decision's number, Left to us, Needs you or
a line that says when more was added. Two limits: a quote that copies a header line exactly, alone
on its line, is taken for a header; and where a quote is opened and not closed, straight mark or
curly, nobody can tell where it ends: it can take in every line down to the next lone mark, whole
ones between included, or, where it wraps, be cut at a line that opens like structure. `reworded`
names an unpaired mark in any part of the list (§tools.spec-agreed/first-wording), and the division
and the done mark are refused, naming the lines it took in, where one has taken in a line that opens
like a numbered line with its citation (§tools.spec-agreed/check). The same goes for a closed quote
that runs over several lines and takes in one that opens like a numbered line with its citation,
until the quote stands on one line. So no agreed line with a citation loses its review unseen. What
is left of that limit: until it is mended, the lines taken in show as part of the quote, whole but
without a number of their own; and an unpaired mark that took in no numbered line, or a closed quote
that took in one with no citation, holds nothing up. `AGREED.md` says: "Taking over from another
chat: add your own `Replies are message ids in chat ...` line before your first new line." "Taking
over work that is already built: run the check (§3) before changing any code, whatever the reports
say." Each line is of one kind:

- **You said (`<message id>`):** the user's own words, quoted, or closely put with the key words quoted.
- **You accepted (`<message id>`, "their words", replying to `<what was shown>`):** a choice the chat
  offered. It is valid only when all three hold: the id is a message the user typed; that message came
  after the user was shown that exact choice; and it answers it. `reworded` flags a You accepted line
  `typed before this was shown` when the cited message's typed time (held in the message record) is
  before the time the choice it replies to was shown (the alignment's creation or question time in
  that section's chat), when both times can be found; when either time can't be found, it says
  nothing (§tools.spec-agreed/first-wording).

Everything else goes under **Left to us** (the user left it open, or nobody raised it and it is small)
or **Needs you** (it matters and the user hasn't answered). A choice the agent made is never an A line,
even when the user saw it and didn't object.

- **A go-ahead accepts only what it answers.** "Go" or "looks good" covers what the message it
  replies to showed. It never answers a question asked elsewhere, asked later, or not yet shown.
  Silence, a Land and the chat's own recommendation are never an answer.
- **Handing the choice back accepts nothing.** After "up to you" or "whatever you think", those choices
  go under Left to us and their decisions are `delegated`. Taking the recommendations by name ("your
  recs") accepts the ones that were shown.
- **Not everyone typing is the user.** A wake-up, another session's message, the merge queue, a chat
  queue and a worker's brief can sit in a chat as user messages. None is a reply
  (§chat.worktrees/land-own-word).
- **Shown before any code.** The chat puts the list in its reply, asks the user to correct it, and
  writes the draft's promises before the first code edit. When the user has already said to build
  and nothing is under Needs you, it carries on without waiting. A Needs you line holds only the
  work that rests on it.
- **Only the user changes it, through the chat.** A worker never edits it. A new decision is a new
  line, under `Added <date>, after the user's reply <message id>`; a number is never reused, in the
  sections of other chats included; what it replaces, a line or part of one, stays struck through,
  marked `(replaced <date> by A<n>)`. The chat then updates the promises, the division and the
  workers (§tools.spec-agreed/handout), and looks again at finished work the change touches.
- **Two agreed lines that can't both hold**, or one the code can't meet, stop the work that rests on
  them and go to the user (§tools.spec-agreed/stop-and-ask).

## §tools.spec-agreed/first-wording — Two draft commands: save the first wording, show what changed

Agents get no new tool: `sova-spec-draft.mjs` gains two commands.

**`first-wording NAME [--write]`** saves the promises as first written, once, before the first code
edit. It copies each claim file and record file under the draft's `spec/` that holds a promise the
draft adds or changes to the same path under `first-wording/` (`first-wording/claims/a/top.md`), with
`manifest.json` when the records live there. Without `--write` it lists what it would copy. Exit 0.

- `first-wording-exists` (exit 1): already saved. It is never overwritten or added to.
- `nothing-to-save` (exit 1): the draft changes no promise yet.
- With `--write`, also when it answers either of these, it writes an untracked `.gitignore` in the
  draft's folder that ignores `agreed.md`, `first-wording/`, `reports/` and itself, unless Git ignores
  them already; an ignore file that is there is left as it is. It is only a convenience for Git: the
  list, the first wording and the reports never count as uncommitted files to Sova with or without it,
  or before that command has run (§tools.spec-agreed/never-lands).
- When it saves, and when it answers `first-wording-exists`, its answer also gives the agreed list whole
  and one sentence: show this to the user in a message now, before any code. It reminds and enforces
  nothing. With no list it says nothing of one.

**`reworded NAME`** compares the first wording with the draft now and writes nothing. For each promise
either one changes from the draft's base it gives one `state`, with the line diff of the prose:

| `state` | Meaning |
|---|---|
| `same` | reads as first written |
| `reworded` | its prose differs from the first wording |
| `added` | the draft changed it only after the first wording was saved |
| `removed` | in the first wording, gone from the draft |

A change to a record alone (its `code`, labels, links, or the differences open on it) is not a
rewording. Decisions recorded since are listed with their promise. A draft with no first wording is
an ordinary one: the answer says in one sentence that none was saved, so what was reworded can't be
told, and gives each changed promise the state `unknown`, never `same`.

It also answers for the agreed list (`agreed`): each section under its
`Replies are message ids in chat <session id>.` header is read in that section's own chat, for its
message ids, message times, alignments (so `al_1` in two sections means each section's own alignment
`al_1`) and its uncited replies. Each line is listed with every message id it cites, looked up in
that section's chat, and what is there: `user` with when, the message's words, and the end of what
the agent had last said or shown before it, an alignment's questions included; `not-user` when
someone or something else sent it; `not-found`; `unreadable`; and `unsourced` for a line citing
none. `unlisted` gives the user's messages in that section's chat that no line cites, those before
the first cited one included, so a request or a decision left off the list shows: the chat's first
message and the newest 40, saying how many it left out between. An unreadable first chat doesn't
silence the second: each section is reported on its own. With no list yet it gives the uncited
messages for the chat `SPEC_AGREE_SOURCE` names; when that is unset it says it can't tell which
chat. Texts are cut at 2,000 characters, saying so. The command says what is there, never whether
the reply agrees: that is for whoever reads it. For each **You accepted** line it also compares the
cited message's typed time (held in the message record) with when the choice it replies to was shown
(the alignment's creation or question time in that section's chat) and flags the line
`typed before this was shown` when the message was typed before the choice was shown; when either
time can't be found, it says nothing about the timing. That check works per section. It also names
an unpaired quote mark in any part of the list, and a quote over several lines that takes in one
like a numbered line with its citation (§tools.spec-agreed/list). A line struck through is listed as
replaced and owes nothing. A missing or unreadable `agreed.md` is said, and changes nothing else.

Exit 0 whenever it could read the draft, whatever it found; 2 when the draft can't be read, as for every
draft command. Nothing in Sova acts on either command's exit.

## §tools.spec-agreed/handout — Every worker is handed the agreed list and its promises, word for word

Sova hands them over itself; the chat never has to paste them. It covers every worker that gets the
spec block (§chat.mode-menu/workers): builders, team members, a team's coordinator, read-only workers,
and one on its worktree's own agent dir. A team's monitor gets nothing.

**Which drafts.** Those in the worker's own work tree that hold an `agreed.md` and aren't official yet
(§tools.spec/draft-official). When its brief names one or more of them, only those.

- **At its start**, in its standing instructions: the whole agreed list, **every line and every
  `Replies are message ids in chat <session id>.` header, both (or all) sections included**; the §
  and title of every promise the draft changes; where its report goes, in the draft's `reports/`
  folder, where Sova gives it write access, and how it records what it finished
  (§tools.spec-agreed/reports); and when to stop and ask (§tools.spec-agreed/stop-and-ask).
- **With its brief**: the whole text, as the draft has it at that moment, of each changed promise the
  brief names by its §. A brief that names none gets every changed promise. Sova adds them after the
  brief, never shortened or reworded. This holds for a worker's prompt, the brief a coordinator sends a
  team member (§app.teams/briefing), and a later instruction that names a changed promise the worker
  wasn't given. The added text is not part of the assignment the team's roster and
  handover notes repeat.
- **An agreed line outranks the brief** and the plan its chat handed it
  (§chat.alignment/worker-handoff). Where they disagree the worker stops and asks.
- **A reviewer** (§tools.spec-agreed/review-team) gets the list at its start in the same way, and
  the words of its promises with the group it takes. In place of the builders' report rule it is
  told how to take work and record a review, and that it edits nothing.
- **The answer says what was handed over**: the draft, how many agreed lines and promises, and their
  size. Where the worker starts outside a worktree the chat tracks that holds a draft with an agreed
  list, the answer says in one line that nothing was handed over, and names the folder to give and
  how: a worker or a member is started anew there, and a team created wholly outside is created
  anew, since its coordinator needs the list too. The worker or team member starts all the same. A
  worker that was handed another list from its own folder gets no such line, nor does a resumed
  worker or a successor. This goes by the tracked worktrees and the drafts in them, never by the
  brief's words. With no such worktree, and no agreed list in the worker's own folder, it says
  nothing, and the worker starts exactly as before.

**When the list or a promise changes midway.** A running worker whose list, or a promise it was
given, changed is told once per change at its next tool call. The note stays within what one tool
result can carry, the tool's own output with it: the list first, every section and
`Replies are message ids in chat <session id>.` header included, then the promises, each whole or,
where there is no room, named by its § with its file in the draft, to be read there. The list is
named in the same way when it is too long, and nothing is cut. Where there is no room for the names
either, the next tool call tells it. A limit: a tool whose own output alone is more than a result
can carry is taken out of the conversation as before. A worker without the spec census
(§tools.spec/census-note) isn't told this way, so the chat tells it. After a compaction a worker is
given its list and promises again with its next tool result, within the same room; a reviewer gets
the list, and is told to ask Sova for its work again.

**A resumed worker** (§app.worker-restore/resume) starts with the list and its promises as they are
then, not as they were.

## §tools.spec-agreed/stop-and-ask — A worker decides the small things and stops for the agreed ones

- **It goes on alone** where the promise or the list leaves the choice open. It takes the simple
  answer and reports what it chose, why, and what that costs.
- **It stops that part and asks** when an agreed line can't be met, when meeting it would break
  another agreed line, or when it can't tell whether a choice is the user's. It never builds a
  workaround and reports the line as met. It says which line, why it can't be done, what it tried, and
  the options it sees. Its other parts go on.
- **How it asks.** It records the result stopped with its question (§tools.spec-agreed/reports), so
  the Spec tab can name the worker that stopped, what it stopped on and what it asks
  (§app.subagents-pane/spec-tab-team). Then it says the same in words: a team member with
  `team_ask`, a worker with no such tool by ending its turn with an answer. A coordinator passes a
  member's question on as it was asked.
- **Only the user answers it.** A coordinator passes the question to the chat, and the chat asks the
  user: neither answers for them. The chat says in plain words what can't be done and why, with the
  options: as an alignment question when align is on, else in its reply. The answer goes on the
  agreed list as a line of its own, and the worker continues from that. The question stays open
  until the chat records it as answered, or the worker or the one that took over from it withdraws
  it, for that very question: a message to carry on with something else never ends it, nor does a
  later result or a landing. The same call made again never asks a question a second time, one
  already answered included. In another call the worker names the question it asked before by its
  number. A stop in words on a promise or line it asked about before is refused, with that question,
  whether it is open or answered, and both ways on: its number, or `again` for one more question.
  Nor is a second question asked that nobody can take a promise while one is open on it; once that
  is answered it can be asked anew, the very same call only with `again`. Beyond the very same call,
  Sova never goes by the words.

## §tools.spec-agreed/reports — Each worker reports its own work, promise by promise

**What a worker finished is a recorded result, not a line in its report.** A worker building from an
agreed list records one for each promise it worked on, with the review tool
(§app.spec-lookup/spec-tool), as each part is finished; one call can hold several. A chat that
builds alone records one for each promise it finished in the same way, and keeps no report. A result
says:

- **met**, **partly met**, **not met** or **stopped**;
- whether it is for the **whole** promise or a **part**, and then which. A part never counts as the
  whole promise, whatever it says, and parts never add up to met: that is what the check looks at
  (§tools.spec-agreed/check);
- with stopped, its question, which has a record of its own, or the number of one it asked before,
  and the agreed line or promise it is about (§tools.spec-agreed/stop-and-ask);
- when it is the fix of a difference, which one. Only the one that fix was given to can record it,
  the chat included where it made a simple one itself (§tools.spec-agreed/differences-card).

It is the word of who built it and never a review. A later result of the same worker on the same
promise replaces its earlier one. One that was never recorded changes nothing and holds nothing: the
tab says that there is none only of a promise a report covers (§app.subagents-pane/spec-tab-team). A
worker on any other work is told nothing of this.

Each worker that can write files keeps one report too, `.sova/spec/drafts/<draft>/reports/<role>.md`
in the draft folder's `reports/` directory beside the draft (its name when it has no role; `-2`,
`-3` … when another worker has that file, or when it would be `division.md` or `check.md`, which are
others'), and adds to it as each part is finished. That directory also holds the division
(`division.md`, §tools.spec-agreed/division) and travels with the draft
(§tools.spec-agreed/never-lands); Sova gives every worker that keeps a report or writes the division
write access there. That includes a Planning & specs or Investigation member, which edits no project
files; the sandbox lets a confined worker write there in its work tree
(§teams.defaults/member-kinds), and these files are never project files, never count as uncommitted
and never land. A worker that can't write files gives the same in its final answer. The report has
one heading per promise it worked on, `## §id`, and under it:

- **Built**: what it built, and the files.
- **Chose**: each choice the promise left open, why, and what it costs.
- **Not checked**: what it didn't verify.

A worker writes only about its own work and never edits another's report. It isn't asked to label or
judge drift: that is worked out from the results, the reports, the code and the first wording. A
worker that takes over from another starts its own report and records its own results. A brief that
asks for a report in another form still keeps those headings, one per promise, so the Spec tab can
show each promise what was written on it (§app.subagents-pane/spec-tab-team); Sova reads no status
from them. A report from before results were recorded, with its own **Met** line, shows as written
and counts as no result. Workers keep their reports there and leave the rest of the draft and its
notes to the chat or its spec writer unless their brief says otherwise.

## §tools.spec-agreed/division — Every promise has a worker before building starts

A team's coordinator is handed the whole agreed list and every promise the draft changes, word for
word, at its start, and divides them among the members. Before anyone builds it writes the division,
`.sova/spec/drafts/<draft>/reports/division.md` in the draft folder's `reports/` directory
(§tools.spec-agreed/reports): a line per changed promise with each worker that has it and which
part. It then briefs members. Sova gives it write access there.

- **None is dropped.** Every changed promise names at least one worker. One nobody can take is
  recorded as a question for the user, like a worker's own (§tools.spec-agreed/stop-and-ask), with
  why, and the coordinator tells the chat before building starts. A promise has one such question
  open at a time: another is refused with the number of the one there is, whoever records it and in
  whatever words. The division says `nobody` for people to read; no status is taken from it. The
  coordinator is shown each member's kind of work: a promise that needs building and has only
  members told not to edit (§teams.defaults/member-kinds) counts as nobody's.
- **A promise may have several workers.** Each one's brief says which part is its own and who has the
  others.
- **A brief names its promises by §**, and Sova adds their words (§tools.spec-agreed/handout).
- **The coordinator always divides, then briefs** (§app.teams/briefing says how a team building from
  an agreed list starts, and what the chat and the members see). Its coordinator divides the promises
  before anyone builds, then briefs members; it writes the whole division first, also when it briefs
  one member at a time. Tasks the chat wrote are what it divides
  from: it keeps what they ask for, may move work between members so that every promise has one, and
  tells the chat what it moved.
- **Workers without a team** are divided by the chat, which writes the same file.
- **When a promise is added or changed midway**, the division is updated before the work on it goes on.

A shared promise is met only when its parts together meet it. That each worker met its own part
doesn't settle it: the part each thought another had is what the check looks for
(§tools.spec-agreed/check). The review is divided on its own, by a coordinator that had no part in
this (§tools.spec-agreed/review-division).

## §tools.spec-agreed/check — Before the work is called done, reviewers who didn't build it compare it with what was agreed

When **End review** is on (§app.settings-dialog/end-review), after building and before the chat
marks the branch done (§chat.worktrees/ready-to-land), every promise the work changed gets a review
of its own, and so do every agreed line that wasn't replaced and the journey as a whole
(§tools.spec-agreed/review-record). The reviewers built none of it, coordinated none of it and wrote
none of its promises: one reviewer for small work, a review team for more
(§tools.spec-agreed/review-team), with the work divided between them
(§tools.spec-agreed/review-division). A chat never reviews work it built itself.

When End review is off, the chat is not told to run this check or show a differences card: it
compares affected promises with the code through the normal `spec_review` path as spec mode does
today; no review is required and no card is made. The agreed list, first wording, worker hand-out of
the list and promises, division and worker reports still run either way.

**The done mark waits for the review.** Sova refuses to mark the branch done (§chat.worktrees/tool),
and names what is missing, at most 10 and how many more, until for every draft that needs the check:

- the agreed list can be gone through line by line: it has numbered lines, no two that stand share a
  number, and no quote, closed or not, can have taken one in (§tools.spec-agreed/list). A line that
  stood in any list Sova saved of this work, and is gone without being struck through, is named, and
  the mark waits until it is back or struck through;
- the settled division covers the promises and agreed lines the draft has now
  (§tools.spec-agreed/review-division);
- every changed promise, every agreed line that wasn't replaced and the journey has a result that
  counts (§tools.spec-agreed/review-team) for the version that is there now. One that differs or
  couldn't check is a result like any other;
- every promise's list of open differences is up to date (§tools.spec-agreed/open-findings).

**An open difference neither holds the mark nor stands in for a review.** Those are two facts. A
promise reworded to say what was built is therefore reviewed again, briefly, before the mark, also
when a difference stays open on it. The mark never waits for an answer on the card, a builder's
result, a report or a written file, and neither do readiness or Land. While the branch is approved
for landing the lists can't be written (§tools.spec-agreed/open-findings), and the refusal says to
wait for the landing. Where the record of the review can't be read, or whether the chat has spec
mode on, the mark is refused and says so, never guessed. Nor is anything else of a draft that can't
be read, or is of the wrong kind, such as a file where a folder belongs, taken as absent: it is
refused by its name. A draft folder that has its first wording or reports and no agreed list has
lost its list, whatever work its `draft.json` names. That it names no work yet, or another than
before, is no fault by itself: a name can be used again for new work. Where the agreed list of work
with a record has gone missing since, the mark is refused until it is back, and so it is for any
draft folder with its `spec/` and no `draft.json`, one that never had a list included. A first
wording gone missing leaves the review needed as it was: a lost file never ends the need for it. Two
limits: with the list, the first wording, the reports and the draft's own work identity all gone,
nothing says that there ever was one; and with the list kept but the first wording and that identity
both gone, the mark passes with no review, since a draft from before this looks the same. With no
reviewer to be had it stays refused: turning **End review** off is the user's own way round it, and
the chat doesn't propose it as one.

**Which drafts need it.** Only with **End review** on and spec mode on, and only a draft of the spec
at the top of the branch's work tree that holds both an agreed list (`agreed.md`) and its first
wording (`first-wording/`), either one counting as held when it went missing since the work has a
record, and whose work hasn't landed (§tools.spec-agreed/first-wording). **Landed** here is one of
two facts Sova sees: the work's record holds a landing from this folder, of the very version each of
its promises has now, its record included; or the draft changes at least one promise, and the
default branch's own committed spec says of each what the draft says, its decisions and named tests
included. Left out of both are only the lists of open differences, and of the second the `accepted`
label a landing itself adds. Being official in its own branch is no landing, nor is a receipt in the
draft, and the refusal says so. **The default branch**, for this check, for what `refresh` keeps
(§tools.spec/draft-refresh), for a landing by the draft tool (§app.subagents-pane/spec-tab-work) and
for the worktree tool's merge into another branch (§chat.worktrees/tool), is the one the project
lands onto: the merge queue's target where Sova has one, else the `merge.target` its main checkout
has committed in `.sova/project.json`, else the branch `origin`'s HEAD names, else `master`, else
`main`. Where none can be told, being official in the work tree counts. An agreed line added since
the work's last done mark is owed a review of its own, also where the work landed in between. One
that had its review after that mark, and landed with no new one, is asked about once more at the
next mark, and with it every promise whose code changed since. Work that landed with no mark goes by
the list at its landing, where the record has it. **Landed work needs the check again** once a
change for one of its differences was given out or made since that landing, until the journey was
reviewed after the change was made, or, while it was only given out, its answer was changed to
accepted or a review ended the difference. Until then the rules from before a landing hold whole.
Once code was changed its review is owed, whatever the answer becomes (but for one limit below).
Owed once the change was made are what the difference stands on, its promise, or its agreed line
where it stands on a heading, every other promise the draft still changes whose reviewed code
changed or whose review named that difference, and the journey, and where the change was made in a
follow-up's draft, they are owed there alone (where that draft doesn't change the promise or heading
the difference stands on, in another area too, the journey is owed in its place, and its reviewer
has to say what became of the difference; a later review in the first work that says so counts as
well); a change only given out and not made yet holds nothing by itself. Sova knows that there was
such a change by what was recorded, never by code having changed: with none, a later commit asks for
nothing. The mark, the review tool's status and the Spec tab's End check give one answer. A draft
that needs the check needs the review of its lines and of the journey also when it changes no
promise. A draft begun without either, a documentation-only draft, which is one that never had a
list, work exempt from drafts, a chat with spec mode off and **End review** off are marked done with
no check, and so is work on a spec in a folder below the top: the merge queue lands no drafts from
there either.

**Limits of that.** Work that landed with nothing on record here is asked for a review once other
work reworded its promise on the default branch, once it got a decision, or, where its chat never
used the review tool for it, once its draft was refreshed. So is a lower branch's draft that came
into a branch above it through Git. A promise that is official in the branch's own spec and that no
draft there changes, one put back in the draft alone or edited by hand, isn't asked for and lands as
it stands. Where a change made in a follow-up is accepted after all, and the branch is marked before
that decision is on the promise, nobody is asked to review the change. Words that are on the default
branch already can't be told from a landing of this work, whoever put them there. Where the merge
queue's target is only the branch the main checkout has, since the project's file names none, the
draft tool can't know it and goes by `origin`'s HEAD: where that is another branch that already says
the same words, `refresh` takes the promise out of the draft's changes and nobody reviews it. Naming
`merge.target` in that file mends it. A line added after a landing that no record has, of work never
marked, isn't asked for. A draft that only removes a promise the default branch already removed
counts as landed, so its agreed lines aren't asked for. A default branch put back by hand after a
landing, or a `draft.json` edited by hand, isn't noticed.

**Taking over already-built work.** A chat taking over work that is already built has it reviewed
before changing any code, whatever the reports say (§tools.spec-agreed/list).

**What the reviewers look at**, between them:

1. **The list against the user's real replies**, from `reworded` (§tools.spec-agreed/first-wording):
   each section under its `Replies are message ids in chat <session id>.` header is read against
   that section's own chat (message ids, times, alignments and uncited replies; an unreadable first
   chat doesn't silence the second). Does each cited reply say that, was it typed by the user, did
   it come after the choice was shown, and did the user decide anything the list leaves out? A line
   that fails is a difference (including one flagged `typed before this was shown`), and nothing
   later counts it as the user's. A line is judged by the user's own words: where the chat read a
   wish its own way, it matches only if that reading was shown to the user and they then answered
   it. Otherwise it differs, and the difference names the reading.
2. **The division**, when the work was divided: does every changed promise have a worker and a
   result?
3. **The result against the list and the promises**: every agreed line and every changed promise,
   against the builders' results and reports, the code and, where it can run, the running result. A
   result or a report is a lead, not proof. A shared promise is checked as one.
4. **The promises against their first wording**: a rewording that changes what was promised, and
   that no reply of the user's asked for, is a difference.

A reviewer changes nothing in the project or the draft. It reports and never passes or fails: every
difference (simple or not) with what was agreed, what was built, why and what it costs; the small
choices nobody had settled; and what it couldn't check, with why and what it tried. A coordinator
may also write a summary, `check.md`, among the reports; it opens as written, and nothing is read
from it.

**The end goes in one order**: the groups' reviews; the last reviewer; the simple fixes; each
promise that still differs reworded to say what was built; one round of short second reviews of
whatever that changed, and of the journey if any of it was; the lists of open differences; the
chat's own notes on each promise (§tools.spec/land); the mark.

**Nothing found in the second reviews has to be changed before the mark.** Differs is a result too,
so a new difference goes to the user, and a new choice that was left to us is only listed in the
reply. Only an edit the chat chooses to make asks for one more short review, of what it touched.

**What the chat fixes itself.** The user's own request wins: if the user said something like "don't
change any code yet, show me first" or otherwise asked to see differences before fixes, everything
goes on the differences card and nothing is fixed automatically. Otherwise, **Only after the check
has reported:** the chat fixes any difference that only misses an agreed line and can simply be
fixed (restores agreed behaviour; no trade-off, lost feature or cost). **Not simple, so on the card:
it changes how saved data is kept, rebuilds a page or flow, or removes something that was built.**
If the chat is unsure it is simple, it goes on the card. A simple fix is given to a worker or made
by the chat, recorded as the fix of that difference, and reviewed by someone who didn't make it,
with every other promise whose reviewed code it changed. The chat says plainly in its reply what was
built and what it changed back, in a **Fixed back to what you agreed** list distinct from **Choices
made**; when a worker's report gave a reason for having built a difference (for example "remembers
the count, since the tablet is shared"), the list's line names that reason in a few words so the
user can still say they prefer it. Where the chat thinks a difference is no difference, it doesn't
set it aside itself: it may ask once for a second look (§tools.spec-agreed/review-record), and its
reply names each one that was found by mistake, with why. What is left goes on the card
(§tools.spec-agreed/differences-card).

**When no reviewer can start, or one fails**, the chat says the work was not reviewed, and why, and
doesn't mark the branch done; it never reviews the work itself instead. What was already reviewed
stays (§tools.spec-agreed/review-record). A broken review never stops the work being fixed and
reviewed again.

## §tools.spec-agreed/review-record — One record of each piece of work's review, kept by Sova

**Sova's server keeps one record for each piece of work**: the changed promises and the agreed list
as they stood, how the review is divided and who was given what, every review, every difference with
its rounds, every answer, every builder's result and question, the done marks and what landed. It is
written with the review tool (§app.spec-lookup/spec-tool) and by Sova itself, one fact at a time, in
one order that no clock decides. Only the server writes it, and it takes who is calling from the
connection, never from what the call says. The Spec tab, the done mark and the briefs all read this
one record.

- **It stays** when the draft, the worktree, the workers or the chat are gone, and going back in a
  chat's history changes nothing in it, with one limit (§tools.spec-agreed/differences-card). Sova
  removes one only when the work never landed, none of its chats exists any more, archived ones
  included, and it sees that the draft is gone: deleted from a folder it can look into, or gone with
  a worktree Sova itself removed while its project is there. A project or a disk that is away keeps
  every record. Limits: a record stays for good where its project was deleted; where its worktree
  was moved or removed by hand, was gone already when Sova removed it, or left files behind that
  went later; where the whole folder for drafts is gone, or a folder in it doesn't say which draft
  it is; and so does a chat's own record of its reviews of official promises, also once that chat is
  deleted. So your quoted words in an agreed list can outlast the chat you typed them in, on this
  computer.
- **It is on this computer only**, in Sova's own files, never in the repository, a public share or a
  chat another computer asks for. A chat opened elsewhere shows its work without the reviews, and a
  chat whose tools run on another machine has no record.
- **A saved fact is saved once.** The same call made again answers with what was saved. With Sova's
  server away nothing is recorded, and the agent is told so; where it can't be told whether a call
  was saved, asking again settles it. One that can't be read says so in the tab, and nothing more is
  written to it. Each line is checked when a record is read, and one that isn't as it should be
  marks that record alone as damaged, never another. A limit: Sova doesn't guard its own files
  against an edit by hand, so a line changed so that it still reads as one passes as sound. A record
  written by a newer Sova isn't damage: the record can be read, nothing is written to it, and it
  says that it is from a newer version.
- **Older reviews**, saved in the chats before this, still show with their result. They say that
  what was tried, and which version was read, weren't recorded. A difference in one has no identity,
  so nothing is said to be the same as it.

**A review** is one reviewer's word on one changed promise, one agreed line, or the journey as a
whole. It says:

- **its result**: matches, differs, or couldn't check. Couldn't check needs why, and what was tried;
- **which version was read**: the promise's words and record, and exactly the code that was read for
  it;
- **what was tried**, at least one thing: ran a test, ran it, or read the code, each in a few words;
- **each difference it found**, as an entry of its own: what was agreed, what was built, why, and
  what it costs. Either the promise's words are out of date; or what was built differs from the
  promise, from an agreed line or from another promise, or the promise's meaning moved from its
  first wording unasked; or a choice that was left to us came out otherwise than the promise says.

It is a record of who looked at what and what they said, never proof that they were right.

**It speaks only for what it read.** A promise's review is out of date once the promise's words or
record change, or the code that was read for it does. A decision, a test's name, an open difference
or the `authority` and `evidence` labels written on the record don't put it out of date: they say
how far something is, not what is promised. One that couldn't check speaks only for the commit it
was made at. An agreed line's goes by the line's words, and the journey's by the division, who is in
which group included, and the reviews it was made on, so it is asked again, last, when one of those
changed. Both also go by any code file the reviewer named for it, and by nothing else. A fix in code
that many promises share asks for a new review of each of them. Such a review is a small one: the
reviewer is given the earlier one and what changed since. A promise that only depends on a changed
one isn't reviewed again for that: the last reviewer checks the links the change touches. The newest
review that counts speaks, and older ones stay in the history. What the Spec tab goes on showing
once work has landed is §app.subagents-pane/spec-tab-review's.

**The same difference.** Every difference gets an identity when it is first found. A reviewer is
shown the ones still open on the promise, and says when it finds one of them again. Two are the same
only then: being about the same promise or the same agreed line isn't enough, and one promise can
have several. A difference from an agreed line is one difference, also when the promise's review and
the line's both have it. So a review can name such a one also where it wasn't shown it, as long as
this work found it, it is open and it has no fix in its present round. Naming it changes nothing of
it: its round, its answer and where it is listed stay. Once a fix of it is recorded, a promise whose
review named it is owed one more review, also where its own code didn't change, and also after a
landing while the draft still changes that promise. Two limits: whoever reviews that promise again
later isn't shown it either, and can record it anew, as a second difference; and a difference keeps
the place its first review gave it, such as its area's heading, also where a promise turns out to
have it.

**A difference has rounds.** The first begins when it is found, before any answer. A fix belongs to
the round it was made in, a simple one, or a choice left to us that was mended, before you were
asked included. A review that began after that fix, by someone who didn't make it, and that counts
where the work has to be reviewed (§tools.spec-agreed/review-team), ends that round alone: the
difference is settled, or it still differs and the next round begins. Where nobody recorded a fix, a
review can find it settled only once what it was found on has changed. A review can settle one
difference while another on the same promise stays open. Rewording a promise never settles a
difference from an agreed line. Every round stays with how it ended.

**A difference can also be found by mistake.** A reviewer whose review counts, and who neither built
nor fixed that work, can say so, with why and what was tried. The chat may ask for one such second
look at a difference, while neither the promise nor the code read for it has changed. A promise
whose review only named it is looked at again with it, and once that promise or its own code
changed, the second look waits until that promise was reviewed again. Another reviewer than the one
who found it takes it, unless the work has only one. The difference then ends as found by mistake,
stays in the history with who said so and why, and comes off the promise's list. One you have ever
answered, in whatever round and also when that answer was taken back since, can't end this way.
Where the review that speaks for a promise, a line or the journey in that same work still names it,
that is owed a new review. An earlier work whose difference it was owes none.

**An answer has a state too**: given, released to be acted on, replaced, or dropped with its
question, each with the card's revision or the message of yours it came from. Accepting what was
built settles a difference only once you released that answer and the decision is on the promise's
record; on an area's heading, or where the promise is gone, the released answer is enough. Gone is
what the draft of the difference's own work says, or a draft that lists the difference on a heading.
Under any other draft that lacks the promise the answer is kept and waits for the draft it belongs
in, or, where landed work took the promise out, until the lists of open differences are next written
(§tools.spec-agreed/open-findings). A limit: an accepted difference of work that was thrown away,
whose promise is in no spec, waits for good, on no list and holding nothing. **What later work does
settles an earlier work's difference**, a review as well as an accepting decision, only while the
draft that carries it is there, and for good once that has landed: a decision only where the version
that landed has it, not one written into the draft afterwards. So it is in the work itself once its
draft is gone: after a landing only a decision on a version that landed counts, and one that was
thrown away with the draft leaves the difference open, accepted and not on the promise yet. A
follow-up that is thrown away settles nothing, and the difference is open again. Limits: a follow-up
merged by hand with no receipt, its folder gone, can't be told from a thrown-away one; a difference
accepted on a promise this same work added and then dropped again reads settled only while the draft
is there; a follow-up's review settles for good once that follow-up lands, also where the fix was
taken out again after the review and it landed with no done mark; and where a follow-up was thrown
away and the folder's own spec doesn't list the difference, such as a checkout switched to an older
branch, it reads settled until the list is there again; and where one draft is in two folders and
one of them is gone, the work as seen from that one reads accepted, not on the promise yet, until a
version with that decision landed, though the draft in the other folder has it; and where a landed
work's accepted difference gets its decision written and landed again within one turn, and the lists
aren't written before the draft goes, it reads the same once the draft is gone
(§app.subagents-pane/spec-tab-work).

## §tools.spec-agreed/open-findings — A difference stays on its promise's record until it is settled

The record of a promise lists the differences still open on it, by their identities alone: no text,
card, chat or quote, since the spec is published. That list is what says that a promise differs.
Nothing reads it from the promise's words. A choice that was left to us is never on it.

**Which promise.** The one that was reviewed. A difference from an agreed line that no promise
covers goes on the heading of the area the work belongs to, and so does one on a promise the work
removes. It is never put on a promise that isn't at fault. Where the area has no heading, Sova says
which one to add as soon as such a difference is reported, and again when a new round of reviews is
asked for, and the chat adds it to the draft, where it is reviewed like any changed promise; until
it is there the lists aren't up to date (§tools.spec-agreed/check). So nothing is open anywhere but
on a promise or its area.

**Sova writes the list, at set moments.** The chat asks for it before its notes and the mark, and in
the same way when an answer or a new review settled a difference afterwards. No other step writes
it, a landing least of all: it decides nothing about a difference and never waits for one. So where
a landed promise with a difference open was removed by work that didn't ask for the lists, the next
time the lists are written in that project, on a computer that has its record and with that landing
in the branch's history, puts it on the area's heading, whoever's work that is. Where that area has
no heading Sova says which one is missing, and no mark waits for it; a difference of work that
hasn't landed is never moved so. A limit: until that is done and has landed, such a difference is on
no list, and the project's Spec page doesn't show it. Nobody writes the list by hand, and one that
was edited by hand is put right the next time, except for an identity Sova has no record of. It adds
the differences found in this work that are open, and takes off one only in the draft that carries
what settled it: the change that was reviewed again, the decision that accepts it, or the review
that found it was a mistake (§tools.spec-agreed/review-record). Every other draft keeps it until
that has landed. One this computer has no record of, such as another computer's, stays, and reads
open with its details not on this computer.

**It never puts anything out of date.** Writing it changes no review, no kept check
(§tools.spec/kept-check) and no wording (§tools.spec-agreed/first-wording). It comes before the
notes of the same pass, so it leaves none of them behind. A promise or heading where only this list
changed needs the chat's note to land and nothing else. **A draft you approved for landing isn't
touched** while that approval stands: what is settled then comes off with the follow-up work after
the landing. A limit: a difference first found in that time isn't on the list that lands, so its
promise has no label on the project's Spec page until follow-up work lands.

**It lands with the promise**, and stays until what settles it has landed too. No landing settles
anything. When a draft is brought up to the newest spec, or two branches changed one promise's list,
both sides' additions stay and one goes only when a side took it off (§tools.spec/draft-refresh).

**Where it shows.** The project's Spec page labels the promise as differing from what was agreed,
with how many are open (§app.organizations/project-spec), on any computer, and the reading tools say
the same count (§tools.spec/contents-view, §tools.spec/spec-map, §tools.spec/single-read). While one
is open, an `agreed` stamp on that promise is shown as older than the text, never as simply agreeing
with it; no wording of the promise does that.

**A promise's words say what was built** and no sentence about the difference. Chats once wrote "It
was agreed that <what was agreed>; this is not settled yet." into them. They don't any more, and
Sova gives it no meaning: where it still stands it is ordinary text, a quoted one included, until
that promise is next reworded. It is never turned into an open difference.

**Follow-up work.** A difference belongs for good to the work it was found in, which keeps how it
ended. Later work that changes the promise is another piece of work: its reviewers are shown that
difference and its rounds, and a review there can settle it. So are the reviewers of later work in
which a change for it was recorded, whether or not that work changes the promise. Such a review is
saved once, where it was made, and the first work points to it. A limit: a change that was made and
never recorded as one is asked of nobody once the first work's draft is gone.

## §tools.spec-agreed/review-division — The review is divided by the links between promises

When the chat asks for it, Sova reads the draft and proposes the division, the same way each time;
no model does that part. It takes every promise the work changed and every agreed line that wasn't
replaced, and puts promises that belong together in one group:

- a promise that depends on another is the strongest link; two that list the same code are linked
  too, more weakly the more promises list that code;
- a group holds at most about 10 promises, a heading with no words of its own not counted, and fewer
  when they are long or much of them changed. The code a promise lists isn't counted: one promise
  can list more than anyone reads whole. These sizes share out the reading; they say nothing about
  how well it is done.

It also names the links that cross from one group to another: those are only where one promise
depends on another. Shared code helps to form the groups and is no such link. For the last reviewer
it also lists each code file this work changed that promises in more than one group list, with those
promises (§tools.spec-agreed/review-team). It names at most 30, those most groups share first, and
says how many it left out. Where Git can't say what the work changed, it says so and names none.
**Every changed promise and every agreed line has exactly one place**, and Sova refuses a division
where one has none or two. It makes none from a list whose lines can't be told apart or where one
went missing, and names them (§tools.spec-agreed/check).

**One group is settled at once**: it is one reviewer's work. With more, a review team's coordinator
settles them (§tools.spec-agreed/review-team). It may move promises that belong together, gives each
agreed line to the group whose promises carry it or, when none does, to the last reviewer, and flags
an area that is too large for one reviewer, with why, and splits it. One promise is never split
between two reviewers.

**When the promises, the agreed lines or their links change**, the chat asks again and gets a new
version. What didn't change keeps its place and its reviews; a new promise gets one. So does what
landed and a refresh then took out of the draft's changes: that alone makes no division out of date.
Such a promise is given to nobody again and counts in no group, and neither the last reviewer's part
nor the mark waits for it. A division that no longer covers what the draft has doesn't count for the
done mark (§tools.spec-agreed/check). A second chat on the same draft gets the division there is.

It is the review's own: how the build was divided is §tools.spec-agreed/division's. The review's
progress shows per group (§app.subagents-pane/spec-tab-review).

## §tools.spec-agreed/review-team — Who reviews: one reviewer or a review team, never who built it

**Small work, one group, gets one reviewer**, started by the chat as an ordinary worker with no team
around it. It reviews every changed promise, every agreed line and the journey.

**More than one group gets a review team** (§app.teams/briefing), created new for the review, so
nobody on it built, coordinated or wrote the work, and the building team's coordinator never leads
it. It has a coordinator, reviewers and a **last reviewer**; like every team it also has a monitor.
None of them edits the project or the draft. The coordinator settles the division
(§tools.spec-agreed/review-division) and gets the reviewers going.

**A reviewer takes a group from Sova**, one at a time, with the words of its promises, of those
across each link that leaves the group (one that landed and that the draft no longer changes as the
folder's own spec has it, with a word that it landed), the agreed list, and the differences still
open there. When it is done it takes the next while it has room for one, else it ends its turn. **At
most 6 reviewers work at once**, one that goes on with its group counted, so large work asks for
more turns, never for more agents than that. Every reviewer that has an agreed line reads the
replies it cites before giving any line a result, since a result stands; where one can't be read, it
says that it couldn't check that line, never that it matches. Two promises that say opposite things
are a difference of their own, recorded once and naming both, also inside one group and also when
the code does as one of them says.

**The last reviewer** is given its part only when every group has its results; with one group the
same reviewer does it. It checks what no group can see:

- each link that crosses groups, with both promises' words and both results;
- the changed code files that promises in more than one group list, one line each with those
  promises: something to look at in the journey, with no result of its own and never counted. Where
  there are no such links, or no such files, Sova says so, and nobody has to look for them;
- the agreed lines no promise covers. A line of another group whose reply can't be read it names in
  the journey's reason, and that line keeps its own reviewer's result;
- whether every changed promise was built and has a result, and, last, the journey from end to end.

**Whose review counts for the done mark** (§tools.spec-agreed/check): only one made for work Sova
gave to that reviewer, and only a reviewer the chat started for this review can be given any. Being
a reviewer is settled when it starts, never by a name, a claim or by not finding that it built
something. The chat's own review never counts, also for a one-line change it made alone, nor any
other worker's, and nobody reviews a fix of their own. Those are kept and shown for what they are:
they settle no difference and never make a promise read Matches. A worker that wrote code through a
shell of its own isn't told apart by that; one whose reviewed code changes while it reviews is
refused and begins again. In work that needs no such review, a chat's own review, or its worker's,
speaks for the promise as it always did. Where **End review** is switched off before the landing, an
assigned review that is current still stands, and only where there is none do theirs speak. Work
that was divided for a review and has landed keeps going by the assigned ones.

**A reviewer that ends halfway** keeps every review it saved. The rest is taken back and goes to the
next one, and nothing it hadn't finished can be saved any more. Each piece of work given out takes
one result for each promise, line or the journey, and a second is refused, saying where a difference
seen later goes: to a second look, or to a new review once something changed. So a reviewer can't
correct a result it has recorded: it stands until then.

**More reviewers.** Only the chat starts them. An area flagged as too large gets more than one, and
the coordinator asks the chat when the team has none free. After the chat was reloaded its team
takes no new members: the coordinator hands a full or ended reviewer over to a successor, and with
no coordinator left the chat starts another reviewer or team for what remains. What was reviewed is
on record, so a reload loses nothing.

**How far it is** the chat can ask Sova at any time: each group's reviewed and total, whether its
reviewer runs, what has no result, what couldn't be checked, the agreed lines and the journey
included, what must be reviewed again and why, and what is open; or that the mark waits for no
review of this work now. When no reviewer can start, the work is not reviewed, and the chat says so.

## §tools.spec-agreed/differences-card — Each difference is the user's to accept or have changed

When **End review** is on (§app.settings-dialog/end-review), the chat turns the differences the
reviews found into an ordinary alignment, with the `align` tool and the card every alignment has
(§chat.alignment/document): no new card, no new kind, only marked as the card of differences for its
work, by which Sova knows it. When End review is off, there is no end check and no differences card:
the chat is not told to show one, and it compares affected promises with the code through the normal
`spec_review` path as spec mode does today; the agreed list, first wording, worker hand-out of the
list and promises, division and worker reports still run.

- **One card for each piece of work.** A difference found later is added to it as a new question,
  and a second card for the same work is refused. An older chat that has two shows both, the older
  first. The card belongs to one chat at a time: where a second chat works on the same draft, an
  answer from a card that was replaced or is out of date there is refused, and says so. A limit:
  where a question nobody had answered was dropped and asked again, and the chat goes back to
  between the two, reading its card or starting a worker records the drop anew. The question then
  asks under Needs you, as the card there says it was dropped; no answer is lost.
- **Its title** says how many: "5 places where this work differs from what you agreed" (1: "1 place
  where this work differs from what you agreed"). **Its summary** says how many of the agreed
  promises are met: "Matches 67 of 72 agreed promises; …", and how many couldn't be checked, when
  any.
- **It carries what is left after the simple fixes** (§tools.spec-agreed/check): only differences
  that cannot be met, would cost something, or need the user's choice between what was agreed and
  what was built, or all of them when the user asked to see them first.
- **One question per difference**, naming its promise in `spec` and the difference it asks about:
  what was agreed, what was built, why and what it costs, in words that need neither the code nor
  the spec. Its options are real ones, among them accept it as built and change it to what was
  agreed, each saying what the user gets. The answer is recorded as one or the other, and belongs to
  that difference, not to the promise as a whole.
- **An agreed line that isn't met is a difference for the user, and so is a promise reworded
  unasked.** The first is a change to a line the user agreed — a **You said** or **You accepted**
  line in the agreed list; the second changes what was promised with no reply of the user's asking
  for it (§tools.spec-agreed/check). A change to a choice the user left to us (**Left to us**, a
  choice delegated to the chat included) is neither: it is never a question on this card, never open
  on a promise, and belongs under **Choices made**, with why. Where a review found that such a
  choice came out otherwise than the promise says, the chat either mends the code or rewords the
  promise to its own choice, before the mark, and someone else reviews it again. One found only in
  the second reviews needn't be mended first: the reply lists it under **Choices made**
  (§tools.spec-agreed/check).
- **Marked done with the card open**: in the reply that shows the card, the chat marks the branch
  done. Before that it makes each differing promise say what was built, with no sentence about the
  difference (§tools.spec-agreed/open-findings), and has those reviewed again, briefly. Sova counts
  what the reviews found and what is open (§chat.worktrees/ready-to-land); the chat types no count.
  The card stays open and is optional: the user may answer it, leave it, or land as it is.
- **Acted on once the card is finished**: the chat acts on the answers only once every question is
  answered, or the user explicitly says to go ahead with what they answered (for example "go ahead
  with what I've answered" or "finish with what we decided, leave the rest open"), for which it sets
  the card implementing with the rest open (§chat.alignment/tool). Until then a half-answer or
  silence changes nothing, before or after a landing: no answer is applied, no fix is sent and no
  promise changes. An answer given or changed after such a go-ahead waits in the same way, until
  every question is answered or the user goes ahead again, and no worker is handed it before then
  (§chat.alignment/worker-handoff).
- **A bare go-ahead accepts nothing on this card**: a bare go-ahead ("go ahead", "looks right, go
  ahead" or another go-ahead without explicit answers) accepts nothing on the differences card. It
  means go ahead with what was answered, never `accept_all`; the chat takes the recommendations for
  the card's open questions only when the user explicitly says to accept them all (for example
  "accept all these differences" or "take the recommendations for all of them"). This overrides
  align's general rule that a go-ahead with open questions accepts the recommendations
  (§chat.alignment/model); on this card that rule does not apply. A late go-ahead typed about the
  agreed list before the card appeared, delivered after it, is not an answer to any difference.
- **Accepted**: the promise says only what was built, and the answer goes on it as a decision with
  the user as the one who chose (§tools.spec/align-agree). With that the released answer settles the
  difference, and it comes off the promise's list (§tools.spec-agreed/open-findings). The agreed
  list gets the new line, which is reviewed at the next mark and holds neither the mark there is nor
  Land; where the work lands before that, the Spec tab can read "4 of 6 reviewed · 1 to review
  again" until that review, or until the draft is cleaned up. The answer takes no new review and no
  new mark unless the promise's words change.
- **To change**: the work goes back to a worker, briefed with the agreed line and the difference,
  and the chat records on the card who has it (`fix`, §chat.alignment/tool). The fixer records its
  result as the fix of that difference (§tools.spec-agreed/reports). **The promise is reworded to
  what was agreed first, then reviewed**: someone other than the fixer reviews it again, and every
  other promise whose reviewed code the fix changed, before the branch is marked done. The review
  that finds that it matches settles that difference, and no other.
- **Still differs**: the review finds the same difference again. Its own question is reopened for a
  second round, never asked as a new one, and the first round, its answer and its fix stay with how
  they ended. The promise says what was built again, and is reviewed as that.
- **Left open**: nothing changes. The difference stays on the promise's record and lands with it.
- **Found by mistake** (§tools.spec-agreed/review-record), while its question has no answer: the
  question is dropped with that reason, asks for nothing more, and the chat's reply names it.
- **Marked done again**: once a change is applied, the chat marks the branch done again. A fix is
  new work, so the branch isn't marked done from the fix until then; an accepted difference that
  adds only a decision takes no mark back (§chat.worktrees/ready-to-land). The line an accepted
  answer adds to the agreed list is reviewed when the branch is next marked done.
- **Landing needs nothing more**: the branch is already marked. It applies no answer and is never
  recorded as accepting one, the card stays open, and an unanswered question never blocks it
  (§tools.spec-agreed/never-lands). When the user lands with answers not acted on, the chat's reply
  says so in one sentence.
- **While the landing is queued or checking** the chat changes no promise, since the approval covers
  them as they stood. A fix may go on, and the promises are written once the branch has landed.
- **After a landing** the card still takes answers, and they are acted on in the same way, as
  follow-up work: on the same branch while its folder is there, else on a new branch with a newly
  named draft. An answer that adds only a decision, or only rewords a promise, takes no mark then; a
  reworded promise still gets its short review. The chat says it is ready and that the user can
  press Land. Nothing lands until the user lands it.

**The card is the whole report**: the user reads one place and decides. Beside the questions it
carries, as findings, **Choices made** (the small ones nobody had settled, with why), **Reworded**
(promises whose wording changed since the first, and why) and anything **not checked**. What is
still open is its open questions. The reply is a sentence or two naming the card, as for any
alignment (§chat.alignment/reply); when the chat fixed simple differences before the card, the reply
also carries the **Fixed back to what you agreed** list (§tools.spec-agreed/check), distinct from
**Choices made**.

**With no card**, the reply carries what the card would, each list only when it has something in it:
**Choices made**, **Reworded**, **Still open** (differences not settled yet, and anything not
checked) and **Fixed back to what you agreed**. There is no card in two cases:

- **No differences.** The chat says in one line that the work was checked against what the user
  agreed and all of it is met. It says so only after a check that ran whole and could check
  everything.
- **Align off**, since a chat without align has no alignments. The differences come in the reply as
  numbered questions with lettered options, and the user answers there; the same rules hold, from
  the mark in that reply to the answers after a landing. Each difference and each answer is on
  record all the same, the answer with the difference it is for, the choice and the message of the
  user's it came from, as the chat recorded it, and the Spec tab lists them as it does with a card
  (§app.subagents-pane/spec-tab-differences). The chat records each question in the words it put to
  the user; one with a quotation mark, backticks, an identity or a path is refused, since the spec
  can be public; an apostrophe counts as no quotation mark only inside a word. An accepted answer
  becomes a decision on its promise (§tools.spec/decision-entries): "Keep what was built.", with
  that question, or a plain one where none was recorded. Neither a reviewer's words nor the user's
  go into it, and it settles its difference in the same way. Once the work's draft is gone an answer
  is still taken; an accepted one's decision then waits for a follow-up's draft.

**At the mark, never at Land.** What the mark waits for is §tools.spec-agreed/check's. The chat
never marks the branch before the check has run, and shows the card (or, with align off, the
differences in its reply) in the same reply as the mark. Sova never reads the card's answers for the
mark, readiness or Land, and Land is always the user's, at any time.

## §tools.spec-agreed/never-lands — No landing reads what is kept here

No part of a landing reads what `agreed.md`, `first-wording/` or `reports/` hold: not the draft
tool's `check`, `status`, `diff`, `evidence`, `promote`, `refresh`, `land`, `drafts` and `prune`,
not the approval, not the merge queue. What they hold changes no answer of a landing, no exit code
and no word on a branch, and a branch that is unmarked, unchecked or has differences not settled yet
keeps Land wherever it has it today (§chat.worktrees/ready-to-land). The done mark is another
matter: with **End review** on it waits for the reviews (§tools.spec-agreed/check), and reads
`agreed.md` only for which lines need one. So is the worktree tool's merge into a branch that isn't
the default one, which asks the same before it makes a draft official there (§chat.worktrees/tool).
Once a branch is marked, no reading asks for a review again until new work or a reworded promise
takes the mark back, or a draft is there that the mark doesn't name (§chat.worktrees/ready-to-land),
and Sova never holds the mark, readiness or Land for an open difference or reads the card's answers.

What does land is the list of differences still open, on the promise's own record
(§tools.spec-agreed/open-findings).

- **Changing them is not a change to the drafts.** It starts no new try of a branch's drafts, never
  makes a sent-back branch read as fixed, and never makes an approval read "Drafts changed since you
  approved" (§chat.worktrees/landing-specs, §app.merge-queue/after-approval).
- **Land's copy of a draft leaves them out**, so one that can't be copied stops nothing; nothing kept
  beside a draft is ever committed or lands.
- **They never count as uncommitted files.** The agreed list, the first wording, the reports beside a
  draft and the draft folder's `.gitignore` if there is one never count as uncommitted files in any project: not for the done mark, readiness, the merge
  queue, Land, publishing or the safety net; not where Git tracks the draft's folder; not where an
  ignore file is missing or doesn't cover them; and not whether or not `first-wording NAME --write` has
  run. A tracked or staged copy counts no more than an untracked one. `first-wording NAME --write` may
  write an untracked `.gitignore` in the draft's folder, and a set-aside writes one too, for Git's own
  sake only: no reading here depends on one.
- **Nothing that copies or restores a draft may lose them.** Whatever Sova or the draft tool does with a
  draft's folder (copies it for a landing, sets it aside, puts it back after a landing that was undone
  or refused, moves it onto the newest spec, rebuilds it, recovers), the folder's own `agreed.md`,
  `first-wording/` and `reports/` stay byte for byte as they were. A copy that leaves them out is never
  put back by deleting the folder first. A draft carried into a new worktree, or handed to a fresh
  session, takes them along. Only deleting the draft or its worktree removes them.
- **Alone, they are not a draft.** A folder is no draft when it holds only what is kept beside one:
  `agreed.md`, `first-wording/`, `reports/`, and its `.gitignore` if there is one. It is then never
  counted, tried, landed or reported as one, and never stops a landed draft that a catch-up deleted
  from being put back (§chat.worktrees/drafts-safety-net). Beside any part of a draft they change
  nothing: a folder with `spec/` but no `draft.json` is held as it is without them.
