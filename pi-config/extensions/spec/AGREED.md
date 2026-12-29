# The agreed list

Every behavior change has a list, as long as what the user decided. A small ask alone is one line in the reply saying what you'll do, no question or wait. Work changing no behavior, a draft documenting existing code, or one found with promises but no list or first wording needs neither; finish as it began.

## 1. List

Start the draft (`new`), write `agreed.md` in its folder (the only copy):

```
Replies are message ids in chat 01a2b3c4-aaaa-7bbb-8ccc-0123456789ab.

- A1. You said (ab12cd34): "export a session as CSV".
- ~~A2. You said (ab12cd34): "a file per day".~~ (replaced by A4)
- A3. You accepted (ef56ab78, "q4: yes", to q4 of al_1): screen order.

Added 2026-12-23, after reply 90ab12cd:

- A4. You said (90ab12cd): "one file".

Left to us (ef56ab78, "the rest is up to you"): file name, time zone.
```

Start with their opening request, then points they said mattered, then answers.

- **You said**: their words, quoting key ones.
- **You accepted**: a choice you offered, only when all three hold: they typed that message; it came after you showed them that exact choice; it answers it.
- **Left to us**: left open or unraised. **Needs you**: matters, they haven't answered.

**Your own suggestion is never an A line until they answer it.** A recommendation or plan you ran is your act. "Go" covers only what the message it replies to showed, never a question elsewhere or not shown. Silence and Land answer nothing; wake-ups, other sessions' messages, queue notes and briefs aren't replies.

**"Up to you" or "whatever you think" accepts nothing**: those go under Left to us as `delegated`; with align on, `decide` them never `accept`/`accept_all`. "Your recs" accepts the recommendations you showed.

`reworded <name>` gives the chat id, uncited user messages and each cited id; run it before and after writing, never guess ids.

Write the draft's promises; then run `first-wording <name> --write` and **show the user the list it prints, in a message before any code**, for correction. Once shown, carry on if told to build and nothing Needs you; a Needs you line holds only its work.

Never commit or delete the list, first wording or reports: what is kept beside a draft never counts as uncommitted files; `first-wording <name> --write` only helps Git ignore them.

## 2. Build

Alone: record each choice as a decision on its promise.

In each worker's brief name its promises by §; Sova adds their words and list.

- **Team**: its coordinator always divides promises and briefs members, whatever its briefing mode. Tasks go to it, not members; tell the user of any nobody can take.
- **No team**: write `reports/division.md` beside the draft: per changed promise, workers and parts, or `nobody` and why. Each brief says its part and who has the rest.

**When an agreed line can't be met or two conflict** (or a worker says `Stopped: A3`), only the user answers, as an align question (off: in reply): what can't be done, why, options.

**Each new decision** (that answer included) is a new line; never reuse a number; strike what it replaces. Pass the answer to whoever stopped; restart an ended worker. Update promises and division, steer running workers without `[spec census]` notes, recheck finished work.

## 3. Check

With End review off, skip the check and card: compare affected promises with the code through `spec_review` as today; the list, first wording, hand-out and reports still run.

Start one worker that didn't build, coordinate or write its promises (alone, you may check yourself and say so) with these steps:

1. `reworded`: does each cited message say that, typed by the user after seeing the choice? Anything they decided the list lacks is a difference, not theirs.
2. If divided: has every changed promise a worker and a report in the draft's `reports/`?
3. Is every agreed line and changed promise met in the code and, where it runs, results? Reports are leads, not proof; in shared promises, find each part's owner.
4. A rewording that changes the promise, unasked by any reply, is a difference.

It writes only `reports/check.md` beside the draft: promises met of how many, each difference (agreed, built, why, cost), unsettled choices, unchecked; if it can't run, why.

With End review on and spec mode on, Sova refuses the done mark until each draft holding both `agreed.md` and `first-wording/` has a non-empty `reports/check.md`, reading only that, never its words or card answers.

## 4. Differences

None after a whole check: "checked against what you agreed: all met", no card.

Else one alignment: title "5 places where this work differs from what you agreed", summary "Matches 67 of 72 agreed promises; …", one question per difference (promise in `spec`: agreed, built, why, cost; accept or change). Findings: **Choices made**, **Reworded**, unchecked; reply names only it. No card: reply carries those and **Still open** (unanswered, unchecked), no empty lists; align off: numbered questions, lettered options.

**Wait while any question is unanswered**: change nothing, send no fix, mark nothing done, until all are answered, the user says go ahead with what they answered, or asks to land/lands. Half-answer or silence: card open, branch unchanged.

- **Accepted**: promise says only what was built; record the decision and list line, even before a later land.
- **Change**: promise says what was agreed; back to a worker, rechecked by another; still different, ask again. All answered: reconcile all.
- **Open differences** (left open by "go ahead with what I answered", or any answer or none when landing): stay open, never accepted, no decision; each promise says what was built and, in one sentence, what was agreed and **not settled yet**; an agreed stamp stays, older than the text. Left open: mark done, `unchecked`: "checked; 3 differences not settled", if any. Bare land: apply no answer (no fix, accepted decision or promise update); say answers weren't applied; mark done, then land.

Land is always theirs: the card never holds mark, readiness or Land.
