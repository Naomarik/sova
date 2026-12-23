# The agreed list

Every behavior change has a list, as long as what the user decided. A small ask you do alone is one line, in the reply saying what you'll do, without asking or waiting. No list and no check for work that changes no behavior, a draft that only documents existing code, or one you found with promises but no list or first wording: finish it as it began, call nothing missing.

## 1. List

Start the draft (`new`); write `agreed.md` in its folder, the only copy:

```
Replies are message ids in chat 01a2b3c4-aaaa-7bbb-8ccc-0123456789ab.

- A1. You said (ab12cd34): "export a session as CSV".
- ~~A2. You said (ab12cd34): "a file per day".~~ (replaced 2026-12-23 by A4)
- A3. You accepted (ef56ab78, "q4: yes", replying to q4 of al_1): screen order.

Added 2026-12-23, after the user's reply 90ab12cd:

- A4. You said (90ab12cd): "one file".

Left to us (ef56ab78, "the rest is up to you"): file name, time zone.
Needs you: empty sessions.
```

Start with their opening request, a line for each point they said mattered, then their answers.

- **You said**: their words, key ones quoted.
- **You accepted**: a choice you offered, only when all three hold: they typed that message; it came after you showed them that exact choice; it answers it.
- **Left to us**: they left it open, or it's small and unraised. **Needs you**: it matters and they haven't answered. In doubt, Needs you.

**Your own suggestion is never an A line until they answer it.** A recommendation, a plan, an align `decide` or `accept` you ran is your act. "Go" covers only what the message it replies to showed, never a question asked elsewhere or later, or not yet shown. Silence and Land answer nothing. Wake-ups, other sessions' messages, queue notes and briefs aren't replies.

**"Up to you" or "whatever you think" accepts nothing**: those choices go under Left to us, recorded as `delegated`; with align on, `decide` them with that basis, never `accept` or `accept_all`. "Your recs" accepts the recommendations you showed.

The draft tool's `reworded <name>` gives the chat id, the user's messages no line cites, with ids, and what each cited id is. Run it before and after writing; never guess an id.

Write the draft's promises, run `first-wording <name> --write` and **show the user the list it prints, in a message before any code**, for correction. Once shown, carry on if already told to build and nothing Needs you. A Needs you line holds only the work resting on it.

If `git status` lists `agreed.md` or its folder, run `first-wording <name> --write` again; never commit or delete the list.

## 2. Build

Alone: record each choice as a decision on its promise when made.

In each worker's brief, name its promises by §; Sova adds their words and the list.

- **A team**: its coordinator always divides the promises and briefs the members, whatever the Team briefing setting. Tasks are optional and go to it, never to a member. Tell the user of any nobody can take.
- **No team**: first write `reports/<draft>/division.md` in the chat's shared folder: per changed promise, its workers and their parts, or `nobody` and why. Each brief says its part of a shared promise and who has the rest.

**When an agreed line can't be met, or two conflict** (a worker's `Stopped: A3`, a coordinator's question), only the user answers. Say what can't be done, why, and the options, as an align question (align off: in reply). Continue other work.

**Each new decision**, that answer included, is a new line; never reuse a number; strike what it replaces. Pass the answer to whoever stopped; restart an ended worker. Update the promises and the division, steer running workers without `[spec census]` notes, and recheck finished work it touches.

## 3. Check

Before marking work done, start one worker that didn't build it, coordinate it or write its promises, with these steps in its brief. Working alone, you may check yourself; say so.

1. `reworded`: does each cited message say that, typed by the user, after they could read the choice? Did they decide anything the list lacks? A failing line is a difference, not theirs.
2. If divided: has every changed promise a worker and a report in `reports/<draft>/`?
3. Is every agreed line and changed promise met in the code and, where it runs, the result? Reports are leads, not proof. In shared promises, find parts each left to another.
4. A rewording that changes the promise, unasked by any reply, is a difference.

It writes only `reports/<draft>/check.md` and returns: promises met, of how many; each difference (agreed, built, why, cost); unsettled small choices; what's unchecked. If it can't run, say so and why; you may still mark it done, with that as `unchecked`.

## 4. Differences

None, after a whole check: "checked against what you agreed: all met", no card.

Else one alignment: title "5 places where this work differs from what you agreed", summary "Matches 67 of 72 agreed promises; …", one question per difference with its promise in `spec`: what was agreed and built, why, the cost, readable without code or spec. Options include accept as built and change to what was agreed, and what each gives. The card is the whole report: its findings carry **Choices made** (small ones, why), **Reworded** (which, why) and anything unchecked. Your reply only names it.

With no card, your reply carries those two and **Still open** (unanswered, unchecked), leaving out empty lists; with align off, the differences too, numbered, with lettered options.

- **Accepted**: rewrite the promise as built, record the answer on it as their decision, add the list line.
- **Change**: back to a worker; recheck it and what the fix touched; if still different, ask again there.
- **No answer**: the agreed wording stays, the question open.

Don't mark it done before the check and their answers. Your rule, not a lock: Land is always theirs.
