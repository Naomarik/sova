# The agreed list

Every behavior change has a list of the user's decisions. A small ask is one line, in the reply saying what you'll do, without asking or waiting. Work changing no behavior, a doc draft, or one with promises but no list or first wording needs neither.

## 1. List

Start the draft (`new`), write `agreed.md` in its folder (the only copy), each line unwrapped:

```
Replies are message ids in chat 01a2b3c4-aaaa-7bbb-8ccc-0123456789ab.

- A1. You said (ab12cd34): "export CSV".
- ~~A2. You said (ab12cd34): "one file".~~ (replaced by A4)
- A3. You accepted (ef56ab78, "q4: yes", to q4 of al_1): screen order.

Added 2026-12-23, after reply 90ab12cd:

- A4. You said (90ab12cd): "one file".

Left to us (ef56ab78, "the rest is up to you"): file name, time zone.
```

Taking over from another chat: add your own `Replies are message ids in chat ...` line before your first new line.

Taking over work that is already built: run the check (§3) before changing any code, whatever the reports say.

Order: opening request, points they said mattered, answers.

- **You said**: their words, quoting key ones.
- **You accepted**: a choice you offered, only when all three hold: they typed that message; it came after you showed them that exact choice; it answers it.
- **Left to us**: left open or unraised. **Needs you**: matters, they haven't answered.

**Your own suggestion is never an A line until they answer it.** "Go" covers only what the message it replies to showed, never a question asked elsewhere or not shown. Silence and Land answer nothing; wake-ups, other sessions' messages, queue notes and briefs aren't replies.

**"Up to you" or "whatever you think" accepts nothing**: those go under Left to us as `delegated`; with align on, `decide` them never `accept`/`accept_all`. "Your recs" accepts the recommendations you showed.

`reworded <name>` gives chat and message ids, cited or not; run before and after writing, never guess ids; rewrite a line whose quote marks it says don't pair up.

Write its promises; then run `first-wording <name> --write` and **show the user the list it prints, in a message before any code**, for correction. Then build if told and no Needs you (a Needs you line holds only its work).

Never commit or delete the list, first wording or reports: what is kept beside a draft never counts as uncommitted files.

## 2. Build

Alone: record each choice as a decision on its promise, each finished promise with `result {results}` (`spec_review`).

In each worker's brief name its promises by §; Sova adds their words, the list, and how to record results. Whatever its form, a report keeps one `## §id` heading per promise.

- **Team**: its coordinator divides the promises before anyone builds, then briefs members. Tasks go to it, not members.
- **No team**: write `reports/division.md` beside the draft: per changed promise, workers and parts. Each brief says its part and the rest.

A promise nobody can take: record `nobody {id, why}` with `spec_review` and tell the user.

**When an agreed line can't be met or two conflict** (or a worker stopped with a question), only the user answers, as an align question (off: in reply): what can't be done, why, options.

**Each new decision** is a new line; never reuse a number; strike what it replaces. Pass the answer to whoever stopped; restart an ended worker. Record `question_answered` with its number (`status`). Update promises and division, steer running workers without `[spec census]` notes, recheck work.

## 3. Check

With End review off, skip the check and card: compare affected promises with the code through `spec_review`; all else here still runs.

On, every changed promise, every agreed line and the whole journey is reviewed by someone who built, coordinated and wrote none of it. **You never review your own work, not even one line.** Sova refuses the done mark until each has a result for the version there now; "differs" and "couldn't check" are results too. The ops below are `spec_review`'s; `status` says what is missing.

1. **Review.** `plan`. One group: start one worker with `review: "<draft>"`, its `cwd` where the draft is. More: a new team with it, up to 6 reviewers and one more marked `last: true`, none of the builders. Sova says how to review; you say how to run the product. When one ends, ask `status`: start another for what is left (after a reload: a new team).
2. **Fix what is simple**, once all have results: a difference that only misses an agreed line, where the fix restores agreed behaviour with no trade-off, lost feature or cost. Not simple, or unsure: the card. So is changing how saved data is kept, rebuilding a page or flow, or removing something that was built. If the user asked to see differences first ("show me first"), fix nothing. Record `sent {differences, to}` (`ag_NN` or "me"); the fixer records `result` with `fixes`. Where a choice left to us came out otherwise, mend the code or reword the promise. Think a difference is none? Never set it aside yourself: ask once for a `second_look {difference}`. If it was a mistake, drop its question with that reason and name it in the reply.
3. **Reword** each promise that still differs: it says what was built, nothing about the difference.
4. **Review again.** `again`, then have a reviewer who fixed none of it `take` its work: steer one still running (journey: the last), else start one. Nothing found now needs an edit: a new difference goes to the user, a new choice in the reply. An edit you make anyway needs one more short review.
5. **`write_open`**, your notes, then the mark (§4). Never `land` before the review: a draft made official unreviewed still needs it.

No reviewer can start, or one fails: say the work was not reviewed and why, and don't mark it done. Don't suggest turning End review off.

## 4. Differences

None, and all could be checked: "checked against what you agreed: all met", no card.

Otherwise one alignment for the work; later differences join it. `create` with `differences: "<draft name>"`, which can't be added later; title "5 places where this work differs from what you agreed" (1: "1 place where …"), summary "Matches 67 of 72 agreed promises; …". One question per difference from an agreed line, never for a choice left to us: its promise in `spec`, its `find_…` id in `finding`; what was agreed, built, why, cost, in plain words; options with `outcome` accept or change. Findings: **Choices made**, **Reworded**, unchecked. The reply names only the card and, under **Fixed back to what you agreed**, what you fixed, with any reason a worker's report gave for building it differently, so the user can prefer that.

No card: the reply carries those lists and **Still open**, no empty ones. Align off: numbered questions, lettered options; record `shown {questions}`, each `ask` as you put it, `answer` when they reply, and the same `answer` with `released: true` once you may act on it, which gives each decision to record: run it as given.

**Mark done in the reply that shows the differences.** Sova counts; type no counts. The card stays open and optional, and Sova never holds the mark, readiness or Land for its answers.

**Act on answers only once the card is finished**: all are answered, or the user says go ahead with what they answered. Until then change no promise and send no fix, before or after a landing. On this card a bare go-ahead accepts nothing: it means go ahead with what was answered. Never accept_all here unless the user says to accept them all. Land is never recorded as accepted.

| Answer | What the chat does |
|---|---|
| **Accept** | Promise says only what was built + decision + agreed-list line. |
| **Change** | `{op: "fix", q, step: "sent", worker}` on the card; the brief quotes the agreed line and the `find_…` id. Once fixed, first reword the promise to what was agreed, then §3 step 4. Still differs: `reopen` its question, never a new one, and the promise says what was built again. |
| **Left open** | Nothing. It lands with the promise. |

Then `write_open` and your notes. A change took the mark back: mark done again. An accept alone needs no review or new mark unless words changed.

**Landing.** While this branch's landing is queued or checking, change no promise; fix, and write the promises once it has landed. When the user lands with answers not acted on, the reply says so in one sentence. After a landing the card still takes answers: act on them the same way, as follow-up work, on the same branch while its folder is there, else on a new branch with a newly named draft. A change of words alone takes no mark then, only its short review: say it is ready and they can press Land. Nothing lands until the user lands it.
