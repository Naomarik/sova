---
title: Align and alignments
description: With align on, the agent agrees with you on what to build before it builds. Each agreement is an alignment, a card you answer in chat.
group: Modes
subgroup: Minor
order: 4
---

## What align does

Align is a minor mode: turn it on in the chat's mode menu (see [Modes](/docs/modes/)), in either
major mode. While it's on, the agent works out what to build with you first, and records each
agreement as an **alignment** with its `align` tool. A chat can hold several alignments at once,
one per concern.

When an alignment opens depends on the **Eagerness** you choose in Settings → Alignment:

- **Eager**, the default: any request that implies work (a feature, a fix it investigated, a
  refactor, new files, any multi-step change) gets an alignment first, even one that already looks
  fully specified, and the agent leans toward asking. Questions and explanations need none.
- **Careful**: the agent asks itself what you want to be different when it's done. If it's the
  product, however you phrase it, it opens an alignment; if you want to know or understand
  something and the product can stay as it is, the answer comes in chat. Looking into something
  broken or missing is the first step of a change, so what it finds goes on a card, not into a plan
  in the reply. When it can't tell, it opens the alignment anyway.

Either way, nothing is built until you confirm an alignment (unless you said to skip alignment),
and a "go", "yes" or "fix it" to anything the agent sketched in chat opens a card first rather than
starting the build.

A reply that opens an alignment is a sentence or two naming the card and what the agent needs from
you; the card holds the rest. Every other reply has the shape every chat's replies have, align on or
off: a short summary first, then the full report (see [How replies read](/docs/modes/#how-replies-read)).

You never edit an alignment yourself. You answer in chat, and the agent records your answer.

## What an alignment holds

Each alignment has an id (`al_1`, `al_2`…), a title and a one-line summary of the concern. Then:

- **Findings** (`f1`, `f2`…): what the agent found while investigating.
- **Approach** (`a1`, `a2`…): the steps it proposes.
- **Rejected** (`x1`, `x2`…): alternatives it turned down, each with why.
- **Questions** (`q1`, `q2`…): what it needs you to decide. A question has a topic, the ask,
  optional context, optional options lettered a, b, c…, each with a one-line consequence of picking it, and a
  **recommendation** with its reason. A question has at most four options, and when it has any, the
  recommendation is always one of them. A question can name the findings it rests on and the approach
  steps its answer shapes.
- **Technical notes** (`t1`, `t2`…): the files, code and technical detail that a plan written for
  someone who doesn't read code leaves out of the other fields.

Ids are never reused within an alignment, so "q3" keeps meaning the same question.

## Settings → Alignment

How readily alignments open and how the agent writes them is set in **Settings → Alignment**. Its
**Plan choices** section holds the first three:

- **Eagerness.** **Eager**, the default, opens an alignment card for any request that implies
  work, and leans toward asking first. **Careful** opens one when you want something changed;
  questions get their answer in chat. Either way, nothing is built until you confirm a card. A
  change reaches open chats at their next message.
- **Writing style.** **Project manager**, the default, describes only screens, wording and
  behaviour, with no code; it still asks a technical choice you'd notice (speed, cost, data kept or
  lost) as a product question, and puts the technical detail in the technical notes. **Simplified**
  uses short sentences in everyday words and fewer items. **Technical** keeps files, code and
  technical trade-offs in the plan. A change reaches open chats at their next message.
- **Visuals.** With **Draw when it helps** on, the agent can draw on the card when a picture
  explains faster than words: a wireframe for a simple screen or a flow across screens, a clickable
  prototype for a screen beyond a simple one, or a flow for a change in behaviour, at most 3 per alignment. It applies to sessions
  you start after saving.
- **Adversarial review**, its own section, has a read-only reviewer check the plan and the diff of
  risky work. See [Adversarial review](/docs/modes/align/review/).

A profile can set its own eagerness, writing style and visuals, in its Models part (Settings → Profiles).
**Reset Alignment to Defaults**, at the bottom, puts the three plan choices back to Eager, Project
manager and Visuals off (Adversarial review stays as it is); Save Changes writes them, as any edit.
If only part of a save goes through, the banner says why, then "Your other changes were saved."

## Status

An alignment's status follows from its contents:

| Status | When |
|---|---|
| Aligning | A question is still open, or there are no questions yet |
| Confirmed | Every question is decided or dropped |
| Implementing | The agent has started building it |
| Done | The agent has finished it |
| Dropped | The agent dropped it, with a reason |

The agent can't mark an alignment Implementing or Done while a question is still open.

## Answer the questions

Answer in the composer, in your own words. Short forms work:

- **"3a"** answers question 3 with its option a.
- **"q1 yes, your recs for the rest"** decides q1 and takes the recommendations for the others.
- A **go-ahead** with questions still open takes the recommendations for them first. An answer to
  only some questions is not a go-ahead.

The agent records what you decided, not a quote of your message. The card says “you” for your
own answer, “accepted recommendation” when you took the recommendation, “automatic” for a
recorded rule, “delegated to the agent” when you left the choice to it, or “unknown” when the basis
wasn't recorded. Questions you didn't answer or delegate stay open.
If you change your mind, the agent reopens the question and keeps the earlier answer in its history.

With [Spec](../spec/) on, the agent can record your decision in a draft alongside the promise it
changes, including new answers while it builds. It keeps what it recommended and why separate
from your choice and any reason you gave. Accepting a recommendation doesn't make its reasoning
yours. If you leave a choice to the agent, the choice is credited to it. A model is named only
when the provider reports which model answered. Some providers don't. Earlier decisions stay
as recorded. The agent reports decisions it can't link instead of guessing. Without a spec, the decisions
stay in the chat.

## The card

Each alignment shows as a card in the transcript, where the agent's call is. The newest version of
each alignment is the full card. Earlier versions fold to one line that says what changed, such as
"q3 decided · +q11", and open in place.

The card shows the summary, then the **Approach**, then the questions. Open questions are expanded;
decided and dropped ones fold to one line with their outcome. **Technical notes** sit folded under
the Approach; **Findings** and **Rejected** start folded at the bottom. Past Aligning, a chip shows
the status. A visual is drawn under its question's context, or the alignment's under the summary,
and each alignment names its writing style in its header ("Project manager style"; an
older one may name none). A question with links has one quiet line under it that opens to the
findings and steps it names, each a link to its place on the card; an approach step that waits on
open questions shows a muted "waits on q2" pill whose popover links to them.
When the agent decides a request needs no alignment, it shows one line instead:
"No alignment needed", with why.

In a chat Sova runs with align on, the newest card of an open alignment can be answered directly:

- **Tick a recommendation** to take it.
- **Pick an option** to answer a question with it. Picking the option the recommendation names is
  the same as ticking it. Each question holds one pick.
- Your picks gather above the composer and go out with your next message, along with anything you
  type. You can send them with no text.
- **Go With Recommendations** sends one message: take every open recommendation, and go ahead. It
  waits while a turn runs, and while the composer holds a draft ("Send or clear your draft
  first.").
- **Begin** takes its place once nothing is left to answer (or there never was a question) and
  building hasn't started: it sends `al_N: go ahead.` as your message. It waits on the same things,
  and it's gone once the alignment is implementing. To change something instead, type it below. A
  card of differences (see [Spec](/docs/modes/spec/)) never has it: once you've answered them all,
  the agent acts on your answers by itself.

None of these change the alignment directly. They write an ordinary message for the agent to
record, exactly as if you had typed it.

## The badge in the message box

While an alignment is open, a small badge sits at the left edge of the message box. Its ring fills
as questions are decided, the number in the middle is the questions still open, and the dots under
it are the open alignments. A numeral on top (I, II, III…) counts any option cards waiting too.
Press it to open **Waiting on you**: each alignment with its progress and its next open question,
and **Show in Chat** to jump to its card. A card of differences (see [Spec](/docs/modes/spec/)) is
optional, so the badge doesn't count it, and neither does anything below.

## When the agent is waiting on you

When the agent's latest alignment change came after your last message and questions are open, the
session is **waiting on your answers**:

- It's listed in **Needs you** at the top of the sidebar. Hover the row for the reason, "3 open questions in al_3 {title}".
- It can send a phone notification, **Open questions**, on by default. See
  [Needs you](/docs/needs-you/).

Once you've replied and the agent moved on without touching an alignment, or you turn align off,
the questions stay on the card and the badge but leave Needs you and notifications. Once the
session's branch is merged, they leave Needs you too.

Whether or not it waits on you, a session's row shows its open questions as the number in the
glyph at the row's right, with a dot under it for each open alignment, the same count as the badge.
Hover the glyph to read it in words. It never clears on a visit: it goes only as questions are
decided.

Only your own messages count as a reply. A message from the Overseer or an extension doesn't, and
neither does an answer on a transcript card or an offer: pressing one while the session waits sends
a message marked **From a card**, which starts a turn but leaves the questions open and the session
waiting.

## What keeps the agent on it

- With each message you send while an alignment is open, the agent gets a hidden note listing the
  open questions with their ids, options and recommendations, so "3a" maps onto the right
  question. After a compaction it gets the same, with the decided questions too.
- When you asked for a change and the agent's reply reads like a plan that asks you to decide, but
  it recorded nothing, it gets one reminder to record it, once per run. A reply to a question is
  never reminded.
- **Nothing blocks the agent.** It can still edit, start workers or create worktrees while a
  question is open, so a stuck worker or a parallel concern never leaves the session stuck.

## Typed in a chat

`/align on` and `/align off` typed in a chat turn align on or off; anything else after `/align`
answers with its usage line. A pi terminal session has no align from Sova: no alignment cards, viewer
or commands there.

## Where align isn't available

- **The Overseer** is always in normal mode with no minor modes.
- **A project's coding sessions** start in this computer's default mode, so they have align when
  your default does, and an Overseer can start or switch one with align. Neither Overseer ever
  answers an alignment's questions: they're yours, and while a session waits on your answers, or has a card
  of differences still open, an Overseer can't turn its align off. A playbook run you answer yourself starts with align on.

Workers never get align: aligning is a conversation with you. A planning worker can still write an
alignment for the agent to import, as a file in the chat's shared folder, which a sandboxed worker
can write too.

## Handing a plan to its workers

A chat that is building a plan you agreed to (an alignment it has moved to implementing) hands that
plan to each worker it starts, so it doesn't have to retype the decisions into every brief. A single
worker gets the shortened card: the title, the summary, each decided question with your answer, the
steps, the technical notes, the findings, and what was turned down. A team's coordinator gets the
whole card — every field, each question decision first and every non-decision line labelled (the
options offered and which was taken, the recommendation, the earlier answers, what was turned down,
dropped questions, and the review) — so nothing unpicked, recommended, turned down or dropped reads
as a decision. It passes each member the parts its work needs; the rest of the team is told the plan
is held by the coordinator and asks it for what they need; if the only plan handed over is one the
chat named for reference (nothing being built yet), members are told that plainly instead. The
worker's row in its session view carries a quiet mark naming the plan it started from.

A plan that is not being built is never handed over on its own. If the chat names its id (`al_N`) in
the objective or a prompt, it rides along for reference only, under its own heading that says it is
not a build instruction. At most three plans are carried in full; any others are named by id and
title.

This is Sova's standard way a chat hands work over; there is no switch. A worker already running
keeps what it started with.
