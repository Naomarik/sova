# The agreed list

Every behavior change has a list of the user's decisions. A small ask is one line, in the reply saying what you'll do, without asking or waiting. Behavior-preserving work, doc drafts, or no list or first wording need neither.

## 1. List

Start draft (`new`); write `agreed.md` in its folder (only copy):

```
Replies are message ids in chat 01a2b3c4-aaaa-7bbb-8ccc-0123456789ab.

- A1. You said (ab12cd34): "export CSV".
- ~~A2. You said (ab12cd34): "one file".~~ (replaced by A4)
- A3. You accepted (ef56ab78, "q4: yes", to q4 of al_1): screen order.

Added after reply 90ab12cd:

- A4. You said (90ab12cd): "one file".

Left to us (ef56ab78, "the rest is up to you"): file name, time zone.
```

Taking over from another chat: add your own `Replies are message ids in chat ...` line before your first new line.

Start with their opening request, then points they said mattered, then answers.

- **You said**: their words, quoting key ones.
- **You accepted**: a choice you offered, only when all three hold: they typed that message; it came after you showed them that exact choice; it answers it.
- **Left to us**: open or unraised. **Needs you**: matters unanswered.

**Your own suggestion is never an A line until they answer it.** "Go" covers only what it showed, never elsewhere or unshown. Silence and Land answer nothing; wake-ups, later sessions, queue notes, briefs aren't replies.

**"Up to you" or "whatever you think" accepts nothing**: those go under Left to us as `delegated`; with align on, `decide` them never `accept`/`accept_all`. "Your recs" accepts the recommendations you showed.

`reworded <name>` gives the chat id, uncited and cited message ids; run before and after; never guess.

Write its promises; then run `first-wording <name> --write` and **show the user the list it prints, in a message before any code**, for correction. Build if told and no Needs you (only its work waits).

Never commit or delete the list, first wording or reports: what is kept beside a draft never counts as uncommitted files; `first-wording <name> --write` only helps Git ignore them.

## 2. Build

Alone: record each choice as a decision on its promise.

Each brief names its promises by §; Sova adds their words and list.

- **Team**: its coordinator divides the promises before anyone builds, then briefs members. Tasks go to it, not members; tell the user of any promise nobody can take.
- **No team**: write `reports/division.md` beside the draft: per changed promise, workers and parts, or `nobody` and why; briefs say their part.

**When an agreed line can't be met or two conflict** (or `Stopped: A3`), only the user answers, as an align question (off: reply): what can't be done, why, options.

**Each new decision** is a new line; never reuse a number; strike what it replaces. Pass the answer to whoever stopped; restart an ended worker. Update promises and division, steer workers (no `[spec census]` notes), recheck work.

## 3. Check

With End review off, skip the check and card: compare affected promises with the code through `spec_review` as today; the rest still runs.

Start one worker that didn't build, coordinate or write its promises, with these steps in its brief (alone, check yourself and say so):

1. `reworded`: does each cited message say that, typed after seeing the choice? Anything they decided the list lacks differs.
2. If divided: has every changed promise a worker and a report in the draft's `reports/`?
3. Is every agreed line and changed promise met in code and, where run, results? Reports are leads, not proof; in shared promises find each part's owner.
4. A promise changed by rewording unasked by any reply differs.

It writes only `reports/check.md`: met/total, every difference (simple or not; agreed, built, why, cost), unsettled choices, unchecked or why not.

With End review on and spec mode on, Sova refuses the done mark until each draft holding both `agreed.md` and `first-wording/` has a non-empty `reports/check.md`, reading only that, never its words or answers.

## 4. Differences

None after check: "checked against what you agreed: all met", no card.

Before showing differences, when it makes sense, the chat fixes a difference that only misses an agreed line and is simple to fix (restores agreed behaviour, no trade-off, lost feature or cost; if unsure it is simple, card). If the user asked to see differences first (e.g. "don't change any code yet, show me first"), everything goes on the card; fix nothing automatically. Someone other than the fixer rechecks what each fix touched (the check's worker where one ran updates `reports/check.md` before done). The card carries only differences that cannot be met, would cost, or need the user's choice between agreed and built. The reply says plainly what was built and changed back under **Fixed back to what you agreed**, naming in a few words any worker report's reason for building it differently, so the user can still prefer the built way.

Alignment: title "5 places this work differs from what you agreed", summary "Matches 67 of 72; …", one question each (promise in `spec`: agreed, built, why, cost; accept/change). Findings: **Choices made**, **Reworded**, unchecked; reply names it. No card: reply carries those and **Still open** (unanswered, unchecked), no empty lists; align off: numbered questions, lettered options.

**The chat waits** while any question is unanswered: it changes nothing, sends no fix and does not mark done until all are answered, the user says go ahead with what they answered, or asks to land or lands. Sova never holds the mark, readiness or Land for card answers.

On this card a bare go-ahead accepts nothing: it means go ahead with what was answered. Never accept_all here unless the user says to accept them all.

Open differences carry this sentence, word for word, never paraphrased (`<what was agreed>` one sentence): `It was agreed that <what was agreed>; this is not settled yet.` An agreed stamp reads older than the text only then. The fixed sentence is only for an agreed line (`You said` or `You accepted`); a change to a choice left to us (`Left to us`) is not an agreed line and belongs under **Choices made**, not as a question on the card.

| How it ends | What the chat does |
|---|---|
| **All answered** | Reconcile all: accept => promise only what was built + decision + agreed-list line; change => promise says agreed again, back to a worker, fixed, rechecked by someone other than the fixer. |
| **Go ahead with these** | Apply answered ones as above; each left-open promise says what was built, then the fixed sentence word for word. Mark done `unchecked`: "checked; N differences not settled" (1: "checked; 1 difference not settled"; N = left-open); finish. |
| **Land** (bare, half-answered or ignored) | Apply no answer: no fix, no decision, no other promise change. Each open difference's promise says what was built, then the fixed sentence word for word; say answers so far weren't applied; keep the card open. Mark done `unchecked`: "checked; N differences not settled" (1: "checked; 1 difference not settled"; N = every open difference, answered-but-not-applied included); then land. Never recorded as accepted; landing never blocked. |
