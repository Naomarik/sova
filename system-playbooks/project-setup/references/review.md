# Landing review: how landing has been going, and what the setup can change

A **landing review** reads the merge queue's past for a period and says what slowed branches down,
which of it the setup can fix, and which it can't. You write one only when the user asks for it in
this chat ("Review how landing is going", "why do so many branches need Land again?", the opening
card's choice). Never offer one on your own, never act on one unasked. A review changes nothing: it
ends with a question, and each fix the user picks goes through the flow like any other change.

A project the queue doesn't serve yet has no landings to review: say so in one line and offer to set
the queue up.

## 1. Read the summary

`project_verbs` `merge.history {since?, until?}` (ISO dates; default the last 30 days up to now; take
the user's period when they name one). It answers `merge.digest`, Sova's own count of the queue's
event memory and history. Its sections:

| Key | What it counts |
|---|---|
| `landed` | branches landed (`branches`), releases apart (`releases`), each with entry, run, commit, time |
| `repeatLands` | branches given more than one Land before one landing, the extra Lands, and what came just before each extra one (`byCause`: `decision` answered with Land, its kind in `detail`; `removed`; `sent-back`, its cause in `detail`; `other`). A Land Again for newer work after a landing is a new landing, never a repeat |
| `conflicts` | conflict runs, how each ended (`byEnd`: `thread-resolved`, `chat-fixed`, `sent-back`, `user-decided`, `removed`, `out-of-tries`, `open`), the conflicted files (`byFile`, each with its runs) and `partial`: conflicts recorded before Sova kept their files whole, whose files are only those their one-line reason named |
| `failures` | failing tests by blame (`byBlame`: `branch`, `master` (the target's), `flaky`, `machine`, `resolution`, `reviewer`, `unclear`), each test with its check, first and last seen, runs and branches |
| `picks` | checks the merge thread added by hand (`merge.extend`), how often, with its reasons, which name the files that called for it |
| `sendBacks` | requests sent to a branch's chat by cause, and how the chat answered (fixed, needs you, can't, none yet) |
| `landTime` | Land to landed: typical and longest, split by what it waited on (`byWait`: `line`, `checks`, `thread`, `chat`, `you`, `out`, each with its landings, total, typical and longest) |
| `waitedOnYou` | how long cards waited on the user, card by card |
| `pauses`, `restarts` | queue pauses and run restarts by cause |
| `checks` | each check's runs, failures, typical and slowest time (naming the slowest run) |

Rules for reading it:
- Every list is `{items, more}`: at most 20 rows, `more` the rows left out. Say "and {more} more", and
  never count from `items` alone: the totals are the section's own numbers.
- `eventsFrom` later than `since`: the event memory starts there, so nothing before it is counted.
  Say so in the headline ("counted from {eventsFrom}"); never guess what came before.
- `conflicts.partial` above 0: some conflicts name only the files their reason listed, so the file
  counts are "at least"; say so.
- The numbers are Sova's: quote them, never recount them by hand from the events.

## 2. Open the worst cases

The summary says how often; the cases say why. For each section with something in it, open its
worst few (at most 3 per section, at most 15 in all: the most repeated file, the longest wait, the
test failing most): `merge.status {entry}` (the entry, its history and its newest events),
`merge.logs {run, step}` (a step's log: `merge` for a conflict, `regenerate`, `install`, `setup:<id>`,
`check:<id>`), `merge.events
{entry}` (`before`, the last event's seq, pages back). Read what the thread wrote on each (its
rulings, notes and diagnoses): it often names the cause already. A case you didn't open is never
called a cause.

## 3. Read what the setup says today

At the target's head (`git show <target>:<path>`), never your memory of it: `.sova/project.json`'s
`merge` section (each check's `timeout`, `rerun`, `report`, `optional`, the `rules`, `install`,
`regenerate`), and the merge thread's project notes, `.sova/playbook-config/merge-queue/PLAYBOOK.md`
with its references (their "Conflicts" and "Failures" sections are where conflict rules and failure
hints live). A finding the setup already covers is said as such ("a rule for this exists since …;
it didn't fire because …"), never proposed twice.

## 4. Write the landing review

In this order, each section a line or a short table, each number naming its cases (branch · `mq_…`
· `mr_…`), "None." for an empty one:

```
## Landing review · {since} to {until}
{n} branches landed · {n} needed more than one Land · typical Land to landed {time} (longest {time}, {branch}) · cards waited on you {hours}

### Repeat Lands          (each extra Land and what came before it)
### Conflicts by file     (file · times · how they ended · cases)
### Tests failing on {target}  (test · check · first/last seen · cases)
### Flaky tests           (test · check · times · cases)
### Checks added by hand  (check · times · the files the thread named)
### Waits and pauses      (Land to landed by what it waited on; pauses and restarts by cause)
### What the checks cost  (check · typical · slowest (run) · its limit)

### Setup can fix
1. {finding} ({cases}): {the change, in one line} → {where it goes}
### Not setup's to fix
- {finding} ({cases}): {whose it is and what they can do}
```

Then ask which of "Setup can fix" to write (an `align` interview when there are several, each fix an
option with your recommendation), and end your turn. Change nothing before the answer: no branch,
no file, no trial.

## 5. From a finding to a setup change

The general map. A project's own notes may add cases; none of these names a particular file of any
project, and none is built into the queue: the project declares it, you write it.

| Finding | The setup change | Where it goes |
|---|---|---|
| The same **generated** files conflict again and again (a built client, a schema dump, an index the build writes; never hand-edited) | declare them regenerated, with the one command that rebuilds them | `merge.regenerate` (`definition.md`) and, where the user agreed to one, a `.sova/bin/` script as its command |
| **Hand-written** files conflict the same way again and again (both sides appending to one list, a registry, a changelog) | a conflict rule: how the thread settles that file ("both sides appending: keep both, the target's first") | the merge thread's notes, "Conflicts" section |
| The thread adds the **same check by hand** for the same files | a folder rule | `merge.rules`: those paths → that check, with a `why` |
| A test **failing on the target**, or **flaky** | a failure hint (what the failure means and whose it is), tighter blame settings on its check (`rerun`, `report`, `rerunTest`), and a brief for a coding chat to fix the test | the hint in the merge thread's notes, "Failures" section; the settings on the check; the brief in your report |
| A check **timing out** or long waits on checks | limits from the measured times (about twice the slowest run the summary names), or a slow check made optional with a folder rule naming the paths that need it | the check's `timeout`; `optional` plus `merge.rules` |
| A **setup step** failing or rerunning (pauses, restarts by the machine) | the step's `inputs` and `timeout`, from its logs | the services half's `setup`, by the Project verbs method (`conform`) |

Rules for every fix:
- **Each cites its cases**: the branches, entries and runs it comes from, shown in the review first.
  A fix no case calls for isn't proposed.
- **A conflict is regenerated only when every conflicted file is a generated one.** A conflict that
  mixes generated and hand-written files is never regenerated, and the queue doesn't try: a generated
  file in a mixed conflict gets a conflict rule at most. Check each file you'd declare: the command
  must write it, nobody edits it by hand (its history and its header say so), and it is no install
  input (a lockfile never is a regenerated file: the install runs offline). The command must be
  offline, write only the paths it's given, and change nothing on an up-to-date copy (the trial
  proves it). Measure it in your worktree first, like a check.
- **A test is never taken out.** No skip, no "known failing" list, no check made optional to get
  past a red test, no limit raised over a hang. The fix to a failing or flaky test is the test's or
  the code's, so it goes to a coding chat as a brief: the test, its file, its check, first and last
  seen, the runs, the failure's message from the log, and the blame Sova gave it, with "fix the test
  or the code; never skip or remove it". You write the brief in your report; the user starts the
  chat.
- Then the usual flow: **drawn** or shown first (step 5), on a **setup branch** (step 6, one fix or a
  few agreed together per branch), checked, proven by a **trial** (step 8), proposed. It lands only on
  the user's Land. A branch that only adds a conflict rule or a failure hint changes no setup section,
  so it needs no trial, but you still show it and propose it.

## What is not setup's to fix

Say each plainly, with its cases and whose it is:
- a branch's own bug, or a chat that answered Can't: the branch's chat, or the user;
- a failing or flaky test: a coding chat (the brief above), on top of any hint you write;
- time cards waited on the user: theirs to decide; never "fixed" by a rule that answers for them;
- the machine (a full disk, a host that was down): the user's host;
- Sova itself (a queue step that misbehaved, a wrong blame): say so as Sova's, for the user to report.
