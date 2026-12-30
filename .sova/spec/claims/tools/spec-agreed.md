# §tools/spec-agreed — Spec mode keeps what you agreed
> Part of the Sova design spec · [overview](../design/overview.md)

A chat with spec on lists what the user decided before any code, builds against that list, and, when
**End review** is on (§app.settings-dialog/end-review), before it calls the work done shows the user
every place the result differs (§tools.spec-agreed/every-spec-chat). It adds nothing to the official
spec's form: the full English documentation stays as it is.

Three things are kept beside a feature's draft (§tools.spec/land), and none of them ever lands
(§tools.spec-agreed/never-lands):

| What | Where |
|---|---|
| The **agreed list**: what the user decided, each line with the reply it came from | `agreed.md` in the draft's folder, its only copy |
| The **first wording**: the promises as written before building | `first-wording/` in the draft's folder |
| The **reports**: what each worker built, what it chose and why, the division and, when **End review** is on, the check | `reports/` in the draft's folder |

In order: the list, shown to the user; the promises, in the draft; the first wording saved; the
work divided; the build, with a report per worker; the check and the card of differences when
**End review** is on (§app.settings-dialog/end-review); done. After
landing only the official spec and the decisions on its promises carry forward: nobody keeps these
files up to date.

- **A chat working alone** does the same without the division and the reports. It
  records a choice it makes as a decision on its promise when it makes it.
- **A chat whose tools run on another machine** gets none of this: Sova can't read its draft there.

## §tools.spec-agreed/every-spec-chat — This is how spec mode works, sized to the work

Whenever a chat has spec on, this is how it works: there is nothing to turn on and one way it behaves,
except **End review** (§app.settings-dialog/end-review), the normal per-computer setting on by default
for the end check and its differences card. With **End review** off, there is no end check, no check
report requirement and no differences card: the chat is not told to run them and compares affected
promises with the code through the normal `spec_review` path as spec mode does today; the agreed list,
first wording, worker hand-out of the list and promises, division and worker reports still run. With
spec off, nothing here exists: every prompt, worker, brief and answer is what it was, and the
`spec_review` tool is not listed at all (it is a spec-mode tool, §app.spec-lookup/spec-tool).

The chat's prompt carries one short paragraph after its spec block, never a worker's. Its agreed-list
steps are the same with **End review** on or off: write and show the agreed list before any code, what
"You accepted" needs, stop and ask when an agreed line can't be met, and its read instruction is
"Before code for a behavior change, or before checking or finishing work that has an agreed list,
read ..." (naming `$core/../AGREED.md`; both the on and off variants say this), and **A small change is one line** (with End review on or off; the check line is added only when End
review is on). Only with **End review** on does the paragraph also tell it to check before calling the
work done; **After the check, fix simple differences, recheck, and say what changed back**. That
file is the whole procedure, one copy, also handed over with the writing procedure
(§tools.spec/writing-on-demand), which names it; its check and differences-card steps apply only with
**End review** on. A test caps each chat paragraph at 180 words and the file at 1,500; raise a cap
before dropping a word that carries a rule.

- **A small change stays small.** The list is as long as what the user decided: one ask is one line,
  said in the reply that says what the chat is about to do, with no question and no wait of its own,
  with **End review** on or off. With **End review** on, a chat that does such a change alone checks it
  itself, and with no difference the user reads one line.
- **Work already under way carries on.** A draft that has promises but no agreed list, or no first
  wording, was started before this or for another purpose. Its chat finishes it as before: nothing is
  written up afterwards, no check is owed, its workers get what they got before, and no tool, chat or
  screen calls it broken, incomplete or unchecked. A chat open when this arrives does the same with
  the work it has begun, and keeps a list from its next piece of work on.
- **Work exempt from drafts** (it changes no behavior) has no list and no check.
- **A draft that only documents what the code already does** has none either. Writing the whole spec of
  an existing project works as before.
- **A project with no spec** starts its first draft with `new`, as before, and a feature's list goes
  in that draft.

## §tools.spec-agreed/list — The agreed list holds only what the user really decided

`agreed.md` opens with `Replies are message ids in chat <session id>.`, then has one numbered line per decision, `- A1. …`. It starts with what the user asked for, a line for each point they said mattered, then their answers. That header line may appear again: each `Replies are message ids in chat <session id>.` applies to every line below it until the next such header, so a taken-over list has sections for different chats, each with its own chat id; a single header keeps working as today. `AGREED.md` says: "Taking over from another chat: add your own `Replies are message ids in chat ...` line before your first new line." "Taking over work that is already built: run the check (§3) before changing any code, whatever the reports say." Each line is of one kind:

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
  line, under `Added <date>, after the user's reply <message id>`; a number is never reused; what it
  replaces, a line or part of one, stays struck through, marked `(replaced <date> by A<n>)`. The chat
  then updates the promises, the division and the workers (§tools.spec-agreed/handout), and looks
  again at finished work the change touches.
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

A change to a record alone (its `code`, labels, links) is not a rewording. Decisions recorded since are
listed with their promise. A draft with no first wording is an ordinary one: the answer says in one
sentence that none was saved, so what was reworded can't be told, and gives each changed promise the
state `unknown`, never `same`.

It also answers for the agreed list (`agreed`): each section under its `Replies are message ids in chat
<session id>.` header is read in that section's own chat, for its message ids, message times,
alignments (so `al_1` in two sections means each section's own alignment `al_1`) and its uncited
replies. Each line is listed with every message id it cites, looked up in that section's chat, and
what is there: `user` with when, the message's words, and the end of what the agent had last said or
shown before it, an alignment's questions included; `not-user` when someone or something else sent
it; `not-found`; `unreadable`; and `unsourced` for a line citing none.
`unlisted` gives the user's messages in that section's chat that no line cites, those before the
first cited one included, so a request or a decision left off the list shows: the chat's first
message and the newest 40, saying how many it left out between. An unreadable first chat doesn't
silence the second: each section is reported on its own. With no list yet it gives the uncited
messages for the chat `SPEC_AGREE_SOURCE` names; when that is unset it says it can't tell which chat.
Texts are cut at 2,000 characters, saying so. The command says what is there, never whether the
reply agrees: that is for whoever reads it. For each **You accepted** line it also compares the
cited message's typed time (held in the message record) with when the choice it replies to was shown
(the alignment's creation or question time in that section's chat) and flags the line `typed before
this was shown` when the message was typed before the choice was shown; when either time can't be
found, it says nothing about the timing. That check works per section. A line struck through is
listed as replaced and owes nothing. A missing or unreadable `agreed.md` is said, and changes
nothing else.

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
  folder, where Sova gives it write access (§tools.spec-agreed/reports); and when to stop and ask
  (§tools.spec-agreed/stop-and-ask).
- **With its brief**: the whole text, as the draft has it at that moment, of each changed promise the
  brief names by its §. A brief that names none gets every changed promise. Sova adds them after the
  brief, never shortened or reworded. This holds for a worker's prompt, the brief a coordinator sends a
  team member (§app.teams/briefing), and a later instruction that names a changed promise the worker
  wasn't given. The added text is not part of the assignment the team's roster and
  handover notes repeat.
- **An agreed line outranks the brief** and the plan its chat handed it
  (§chat.alignment/worker-handoff). Where they disagree the worker stops and asks.
- **The answer says what was handed over**: the draft, how many agreed lines and promises, and their
  size. It says nothing when the worker's folder has no agreed list, where it starts exactly as before.

**When the list or a promise changes midway.** A running worker whose list, or a promise it was given,
changed is told once per change at its next tool call, with the new text whole, every section and
`Replies are message ids in chat <session id>.` header included. A worker without the
spec census (§tools.spec/census-note) isn't told this way, so the chat tells it. After a compaction a
worker is given its list and promises again with its next tool result.

**A resumed worker** (§app.worker-restore/resume) starts with the list and its promises as they are
then, not as they were.

## §tools.spec-agreed/stop-and-ask — A worker decides the small things and stops for the agreed ones

- **It goes on alone** where the promise or the list leaves the choice open. It takes the simple
  answer and reports what it chose, why, and what that costs.
- **It stops that part and asks** when an agreed line can't be met, when meeting it would break
  another agreed line, or when it can't tell whether a choice is the user's. It never builds a
  workaround and reports the line as met. It says which line, why it can't be done, what it tried, and
  the options it sees. Its other parts go on.
- **How it asks.** A team member uses `team_ask`. A worker with no such tool ends its turn with an
  answer that opens `Stopped: A<n>` or `Stopped: §id`.
- **Only the user answers it.** A coordinator passes the question to the chat, and the chat asks the
  user: neither answers for them. The chat says in plain words what can't be done and why, with the
  options: as an alignment question when align is on, else in its reply. The answer goes on the agreed
  list as a line of its own, and the worker continues from that.

## §tools.spec-agreed/reports — Each worker reports its own work, promise by promise

Each worker that can write files keeps one report, `.sova/spec/drafts/<draft>/reports/<role>.md` in
the draft folder's `reports/` directory beside the draft (its name when it has no role; `-2`, `-3` …
when another worker has that file), and adds to it as each part is finished. That directory also
holds the division (`division.md`, §tools.spec-agreed/division) and, when **End review** is on, the
check's report (`check.md`,
§tools.spec-agreed/check), and travels with the draft (§tools.spec-agreed/never-lands); Sova gives
every worker that keeps a report, writes the division or does the check write access there. That
includes a Planning & specs or Investigation member, which edits no project files; the sandbox
lets a confined worker write there in its work tree (§teams.defaults/member-kinds), and these files
are never project files, never count as uncommitted and never land. A worker that can't write files
gives the same in its final answer. It has one heading per promise it worked on, `## §id`, and
under it:

- **Part**: which part of the promise was its own.
- **Built**: what it built, and the files.
- **Met**: yes, no and why, or only its part, naming who has the rest.
- **Chose**: each choice the promise left open, why, and what it costs.
- **Not checked**: what it didn't verify.

A worker writes only about its own work and never edits another's report. It isn't asked to label or
judge drift: that is worked out from the reports, the code and the first wording. A worker that takes
over from another starts its own report. Workers keep their reports there and leave the rest of the
draft and its notes to the chat or its spec writer unless their brief says otherwise.

## §tools.spec-agreed/division — Every promise has a worker before building starts

A team's coordinator is handed the whole agreed list and every promise the draft changes, word for
word, at its start, and divides them among the members. Before anyone builds it writes the division,
`.sova/spec/drafts/<draft>/reports/division.md` in the draft folder's `reports/` directory
(§tools.spec-agreed/reports): a line per changed promise with each worker that has it and which
part. It then briefs members. Sova gives it write access there.

- **None is dropped.** Every changed promise names at least one worker. One nobody can take is written
  as `nobody`, with why, and the coordinator tells the chat before building starts.
  The coordinator is shown each member's kind of work: a promise that needs building and has only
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
(§tools.spec-agreed/check).

## §tools.spec-agreed/check — Before the work is called done, someone who didn't build it compares

When **End review** is on (§app.settings-dialog/end-review), after building, and before the chat
marks the branch done (§chat.worktrees/ready-to-land), one agent that built none of it, coordinated
none of it and didn't write the promises checks the result. The chat starts it as an ordinary worker.
A chat that worked alone may start one or do the check itself, and says which. When End review is off,
the chat is not told to run this check or show a differences card: it compares affected promises with
the code through the normal `spec_review` path as spec mode does today; no end checker runs, no check
report is required and no card is made. The agreed list, first wording, worker hand-out of the list
and promises, division and worker reports still run either way.

**Sova enforces the check before the done mark, and never holds the mark for the card's answers.**
Sova requires a non-empty check report before the done mark only when **End review** is on
(§app.settings-dialog/end-review), the chat has spec mode on and the branch's work tree carries a
draft holding both an agreed list (`agreed.md`) and its first wording (`first-wording/`), not yet
official (a listed draft that also has its first wording; §tools.spec-agreed/handout,
§tools.spec-agreed/first-wording). When those hold, Sova refuses to mark the branch done
(§chat.worktrees/tool) until each such draft has a non-empty check report,
`.sova/spec/drafts/<draft>/reports/check.md` (§tools.spec-agreed/reports). So the branch cannot be
marked done or read Ready to land without the check having run. Drafts begun without both (no agreed
list or no first wording), documentation-only drafts, work exempt from drafts (no draft), chats with
spec mode off, and **End review** off are marked done exactly as today: no check report is required.
Sova reads only that the report file is there and not empty, never what it says, and never waits for
the card's answers: Sova never holds the mark, readiness or Land for an open difference, and
never reads card answers (§tools.spec-agreed/differences-card). The chat itself waits before it marks
the branch done while any question on the differences card is unanswered, until every question is
answered, the user explicitly says to go ahead with what they answered, or the user asks to land or
lands (§tools.spec-agreed/differences-card).

The check works in this order:

**Taking over already-built work.** A chat taking over work that is already built runs the check
before changing any code, whatever the reports say (§tools.spec-agreed/list).

1. **The list against the user's real replies**, from `reworded` (§tools.spec-agreed/first-wording):
   each section under its `Replies are message ids in chat <session id>.` header is read against that
   section's own chat (message ids, times, alignments and uncited replies; an unreadable first chat
   doesn't silence the second). Does each cited reply say that, was it typed by the user, did it come
   after the choice was shown, and did the user decide anything the list leaves out? A line that
   fails is a difference (including one flagged `typed before this was shown`), and nothing later
   counts it as the user's. Only a
   difference against an agreed line (a **You said** or **You accepted** line) goes to the
   differences card as a question and can get the fixed sentence; a change to a choice left to us
   (**Left to us**, delegated included) is not an agreed line and belongs under **Choices made**,
   never as a card question and never with that sentence (§tools.spec-agreed/differences-card).
2. **The division**, when the work was divided: does every changed promise have a worker and a report?
3. **The result against the list and the promises**: every agreed line and every changed promise,
   against the reports gathered by §, the code and, where it can run, the running result. A report is a
   lead, not proof. A shared promise is checked as one.
4. **The promises against their first wording**: a rewording that changes what was promised, and that
   no reply of the user's asked for, is a difference.

The user's own request wins: if the user said something like "don't change any code yet, show me
first" or otherwise asked to see differences before fixes, everything goes on the differences card
and nothing is fixed automatically. Otherwise, **Only after the check has reported:** the chat fixes
any difference that only misses an agreed line and can simply be fixed (restores agreed behaviour; no
trade-off, lost feature or cost). **Not simple, so on the card: it changes how saved data is kept,
rebuilds a page or flow, or removes something that was built.** If the chat is unsure it is simple,
it goes on the card. The fix is rechecked by someone other than the fixer (what the fix touched), and
`reports/check.md` is updated before the branch is marked done. The chat says plainly in its reply
what was built and what it changed back, in a **Fixed back to what you agreed** list distinct from
**Choices made**; when a worker's report gave a reason for having built a difference (for example
"remembers the count, since the tablet is shared"), the list's line names that reason in a few words
so the user can still say they prefer it. The differences card then carries only differences that
cannot be met, would cost something, or need the user's choice between what was agreed and what was
built; the waiting rules for what remains on it stand (§tools.spec-agreed/differences-card).

It changes nothing but its own report, `.sova/spec/drafts/<draft>/reports/check.md` in the draft
folder's `reports/` directory (§tools.spec-agreed/reports), and returns: how many of the changed
promises are met; every difference (simple or not), with what was agreed, what was built, why, and what it costs; the
small choices nobody had settled; and what it couldn't check. It reports and never passes or fails. It
writes that report also when it couldn't check everything, saying there what it couldn't check.

**When the check fails or can't start**, the chat says the work was not checked, and why, and does not
mark the branch done: with **End review** on, spec mode on and a draft holding both an agreed list and
its first wording, the mark waits for its check report. A check that wrote its report and left
something unchecked never holds the mark: the report says what wasn't checked and the mark's not
checked line says it too. One that found differences sends them to the card, and the chat waits for
the card's answers before marking done until every question is answered, the user explicitly says to
go ahead with what they answered, or the user asks to land or lands (§tools.spec-agreed/differences-card).
A broken check never stops the work being fixed and checked again.

## §tools.spec-agreed/differences-card — Each difference is the user's to accept or have changed

When **End review** is on (§app.settings-dialog/end-review), the chat turns the check's differences
into an ordinary alignment, with the `align` tool and the card every alignment has
(§chat.alignment/document): no new card, no new kind. When End review is off, there is no end check and
no differences card: the chat is not told to show one, and it compares affected promises with the
code through the normal `spec_review` path as spec mode does today; the agreed list, first wording,
worker hand-out of the list and promises, division and worker reports still run.

- **Its title** says how many: "5 places where this work differs from what you agreed". **Its summary**
  says how many of the agreed promises are met: "Matches 67 of 72 agreed promises; …".
- **The user's own request wins**: if the user said something like "don't change any code yet, show
  me first" or otherwise asked to see differences before fixes, everything goes on this card and
  nothing is fixed automatically.
- **Fix it and say so when it makes sense**: otherwise, **Only after the check has reported:** the
  chat fixes any difference that only misses an agreed line and can simply be fixed (restores agreed
  behaviour; no trade-off, lost feature or cost). **Not simple, so on the card: it changes how saved
  data is kept, rebuilds a page or flow, or removes something that was built.** If the chat is unsure
  it is simple, it goes on the card. The fix is rechecked
  by someone other than the fixer (what the fix touched), and `reports/check.md` is updated before the
  branch is marked done. The chat says plainly in its reply what was built and what it changed back,
  in a **Fixed back to what you agreed** list distinct from **Choices made**; when a worker's report
  gave a reason for having built a difference (for example "remembers the count, since the tablet is
  shared"), the list's line names that reason in a few words so the user can still say they prefer
  it. This card then carries only differences that cannot be met, would cost something, or need the
  user's choice between what was agreed and what was built; the waiting rules below apply to what
  remains on the card.
- **One question per difference**, naming its promise in `spec`: what was agreed, what was built, why
  and what it costs, in words that need neither the code nor the spec. Its options are real ones, among
  them accept it as built and change it to what was agreed, each saying what the user gets.
- **Only an agreed line is a difference.** A difference is a change to a line the user agreed — a
  **You said** or **You accepted** line in the agreed list. A change to a choice the user left to us
  (**Left to us**, a choice delegated to the chat included) is not an agreed line: it is never a
  question on this card, gets no fixed sentence and belongs under **Choices made**, with why.
- **Waiting for answers**: when **End review** is on, the card behaves like an ordinary alignment card. The chat waits while any
  question on it is unanswered: the chat does not mark the branch done until every question is
  answered, the user explicitly says to go ahead with what they answered (for example "go ahead with
  what I've answered" or "finish with what we decided, leave the rest open"), or the user asks to
  land or lands the branch. Sova never holds the mark, readiness or Land for the card's answers. A
  half-answer or silence without one of these changes nothing: no answer is applied, the card stays
  open, and the branch's ready and work state does not change, except when the user asks to land or
  lands (below). Landing is never blocked by an unanswered question (§tools.spec-agreed/never-lands).
- **A bare go-ahead accepts nothing on this card**: a bare go-ahead ("go ahead", "looks right, go
  ahead" or another go-ahead without explicit answers) accepts nothing on the differences card. It
  means go ahead with what was answered (the rule below), never `accept_all`; the chat takes the
  recommendations for the card's open questions only when the user explicitly says to accept them
  all (for example "accept all these differences" or "take the recommendations for all of them").
  This overrides align's general rule that a go-ahead with open questions accepts the
  recommendations (§chat.alignment/model); on this card that rule does not apply. A late go-ahead
  typed about the agreed list before the card appeared, delivered after it, is not an answer to any
  difference.
- **Accepted**, when reconciled: the promise says only what was built, and the answer goes on it as a
  decision with the user as the one who chose (§tools.spec/align-agree). The agreed list gets the new line.
- **To change**, when reconciled: the promise says again what was agreed, the work goes back to a worker,
  and the same check is made again of that difference and what the fix touched, by someone other than
  the fixer. One that still differs comes back as a new question on the same card.
- **Every answer given**: the chat reconciles every answer above, as accepted or changed, and no
  difference stays open; no promise gets the fixed open-difference sentence.
- **Go ahead with what I've answered, leaving the rest open**: when the user explicitly says to go
  ahead with what they answered (for example "go ahead with what I've answered" or "finish with what
  we decided, leave the rest open") or gives a bare go-ahead (above), the chat applies the answers
  already given: an accept puts only
  what was built in the promise, records the decision with the user as the one who chose, and adds
  the agreed-list line; a change puts what was agreed back in the promise, sends the work back to a
  worker to fix, and has it rechecked by someone other than the fixer. Each question left open: its
  promise says what was built, then the fixed sentence, word for word, with <what was agreed> in one
  sentence: "It was agreed that <what was agreed>; this is not settled yet." The promise says what
  was built then, and the fixed sentence marks the difference not settled yet; it never describes
  only the agreed wording, nor only the sentence.
  An `agreed` stamp already on the promise stays (it is the user's yes to what the promise said then,
  not an answer to the difference), and is shown as older than the text **only** when the promise
  contains that fixed sentence pattern, never for any other wording (§tools.spec/contents-view,
  §tools.spec/spec-map, §app.organizations/project-spec). Whitespace between the sentence's words is
  matched as whitespace: spaces, tabs, a single newline and indentation collapse (not a blank line),
  so a hard-wrapped promise still matches (as with `\s+` between words, never across a blank line).
  A test proves promises wrapped at several places and inside a list item read as open, no promise
  in the repo's current claims reads as open (0 hits), and a promise with the fixed sentence does
  read as open.
  The chat then marks the branch done with "checked; {n} differences not settled" as the mark's line
  when some differences are open (1: "checked; 1 difference not settled"); N counts every open
  difference on the card, answered-but-not-applied ones included; landing is never blocked.
- **Landing while the card is open**: when the user asks to land or lands with the card half-answered
  or ignored, the branch lands what was built and no answer is applied: no fix is made, no accept is
  recorded, no decision is recorded, and no other promise change is made. Each open difference's
  promise says what was built, then the fixed sentence, word for word, with <what was agreed> in one
  sentence: "It was agreed that <what was agreed>; this is not settled yet." On bare land no answer
  is applied: the promise describes the built behaviour, and the fixed sentence says the difference
  is not settled yet. The chat says plainly that the answers given so far were not applied and that the
  card stays open, marks the branch done with the same mark line "checked; {n} differences not
  settled" (1: "checked; 1 difference not settled"; N counts every open difference on the card,
  answered-but-not-applied ones included), and then lands. It is never recorded as accepted, the card
  stays open, and landing is never blocked (§tools.spec-agreed/never-lands). Sova's done gate,
  readiness, the merge queue and Land never read the card's answers.

**The card is the whole report**: the user reads one place and decides. Beside the questions it carries, as
findings, **Choices made** (the small ones nobody had settled, with why), **Reworded** (promises whose
wording changed since the first, and why) and anything **not checked**. What is still open is its open
questions. The reply is a sentence or two naming the card, as for any alignment (§chat.alignment/reply);
when the chat fixed simple differences before the card, the reply also carries the **Fixed back to what
you agreed** list, saying what was built and what it changed back (each line naming in a few words
any reason a worker's report gave for building the difference), distinct from **Choices made**.

**With no card**, the reply carries what the card would, each list only when it has something in it:
**Choices made**, **Reworded** and **Still open** (differences not settled yet, and anything not checked);
when simple differences were fixed, it also carries **Fixed back to what you agreed**, saying what was
built and what it changed back (each line naming in a few words any reason a worker's report gave for
building the difference), distinct from **Choices made**.
There is no card in two cases:

- **No differences.** The chat says in one line that the work was checked against what the user agreed
  and all of it is met. It says so only after a check that ran whole.
- **Align off**, since a chat without align has no alignments. The differences come in the reply as
  numbered questions with lettered options, and the user answers there; the same waiting and left-open
  rules apply. An answer becomes a decision on its promise with its ask and chosen option
  (§tools.spec/decision-entries).

**Enforced at the mark, never at Land.** When **End review** is on (§app.settings-dialog/end-review), Sova
requires a non-empty check report before the branch can be marked done only when spec mode is on and
the branch's work tree carries a draft holding both an agreed list (`agreed.md`) and its first wording
(`first-wording/`), not yet official: it refuses the mark until each such draft has its check's report
beside it (§tools.spec-agreed/check), so the branch cannot read Ready to land without it. Drafts begun
without both, documentation-only drafts, work exempt from drafts, chats with spec mode off and
**End review** off are marked done as before: no check report is required. The chat also shows the card
(or, with align off, the differences in its reply) before it marks the branch done, and never marks it
before the check has run. The chat waits for the card's answers as above: it marks the branch done only
once every question is answered, the user explicitly says to go ahead with what they answered, or the
user asks to land or lands; when some differences are left open it marks the branch done with
"checked; {n} differences not settled" as the mark's line (1: "checked; 1 difference not settled"),
where N counts every open difference on the card, answered-but-not-applied ones included.
Sova's own gate never waits for the card and never reads its answers: Sova never holds the mark,
readiness or Land for an open difference (§tools.spec-agreed/never-lands), and the branch is never
held for the card. Land is always the user's, at any time. When the user lands while the card is
open, the branch lands what was built and no answer is applied: no fix is made, no accept is
recorded, no decision is recorded, and no other promise change is made; the chat says plainly that
the answers given so far were not applied, marks the branch done with the same "checked; {n}
differences not settled" line, and keeps the card open. Every open difference's promise says what
was built, then the fixed sentence, word for word, with <what was agreed> in one sentence: "It was
agreed that <what was agreed>; this is not settled yet." (with any agreed stamp shown as older
than the text only when that fixed sentence pattern is there, matched with line wrapping collapsed,
above). A chat with spec off, a draft without both an agreed list
and its first wording, or **End review** off is unaffected: no check report is required, no end check
or card runs, and marking done, readiness and Land work as before.

## §tools.spec-agreed/never-lands — No landing reads what is kept here

No part of a landing reads what `agreed.md`, `first-wording/` or `reports/` hold: not the draft tool's
`check`, `status`, `diff`, `evidence`, `promote`, `refresh`, `land`, `drafts` and `prune`, not the
approval, not the merge queue. What they hold changes no answer of a landing, no exit code and no word
on a branch, and a branch that is unmarked, unchecked or has differences not settled yet keeps
Land wherever it has it today (§chat.worktrees/ready-to-land). Readiness asks only whether a draft
holding both an agreed list (`agreed.md`) and its first wording (`first-wording/`), not yet official and
not documentation-only, has its check report `reports/check.md` (a non-empty file), to enforce the check before the done
mark when **End review** is on and spec mode is on (§tools.spec-agreed/check); it never opens it, and
Sova never holds the mark, readiness or Land for an open difference or reads the card's answers.
When End review is off, spec mode is off, or no draft holds both, readiness asks for no check report.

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
