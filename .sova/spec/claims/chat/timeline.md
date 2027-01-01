# §chat/timeline — Timeline tab
> Part of the Sova design spec · [overview](../design/overview.md)

The session pane (§app/subagents-pane) has a **Timeline** tab: the whole session on one time axis. The outline's
topics are chapter markers, each message sent to the session is a row — yours, and one another
session, the Overseer or a teammate sent, under a line naming who sent it — and what the agent did
between two messages is a single line of counts under the row it belongs to — "3 replies · 14 tools ·
6m". Notable moments (a compaction, a rewind, a subagent starting, reporting, finishing or stopping,
a model, thinking or mode change, an alignment starting, moving to implementing, done, dropped or reopened, an
earlier summary of the session) get their own marker rows (a run of identical
ones shares one), and a stretch in which
neither the chat's agent nor its workers did anything gets a dotless "idle 38m".

It answers a question the transcript doesn't: *what shape did this session have?* The transcript
is every row in order. The timeline is the session at arm's length — where the topics turned,
where the long gaps were, where the model changed under you, what the session was about at each
point.

**It is also where you take a message back.** Each message on the branch carries a **Rewind** that
takes the chat back to just before it, and the message's text comes back to the composer so it
can be edited and sent again. It is pi's `/tree` on a user message, cut down to the one thing
people use it for: "take that back and let me say it better." One toggle, **Inputs Only**,
narrows the axis to the messages you typed and the gaps between them, which is the view `/tree` and
the composer's inputs row open.

This tab absorbed the old Inputs tab: the same rows, the same rewind rules, the
same notes, on the axis instead of in a second list of the same messages. Rewind is the pane's
only verb, and it lives on exactly one kind of row: a message on the active branch.

## §chat.timeline/opening-it — Opening it

- **The tab strip**, like any tab. The pane keeps the tab per session path. Opens with the
  filter off.
- **The outline strip's `Open Timeline`** (§app/insights), a ghost button in `.outline-body` beside
  `Open {n} Explanations`. The strip is where someone is already reading the session's chapters;
  the timeline is those chapters with everything else drawn in between them. Opens with the
  filter **off**.
- **A bare `/timeline` in the composer.** It opens the pane on Timeline with the filter **off**,
  **opens and never toggles shut**, clears the draft, and announces "Timeline open." The runtime
  doesn't register it, so it isn't in the command menu (§chat/slash-commands "Local commands").
- **A bare `/tree` in the composer.** It opens the pane on Timeline with the filter **on** — your
  messages, each with its Rewind — opens and never toggles shut, clears the draft, and announces
  "Timeline open, your messages only." pi's own `/tree` is a TUI built-in; this is the web's
  answer to the same wish. With arguments, either command falls through to a normal send.
- **The composer's inputs row**, below. It is the discoverable door: the tab strip only helps
  someone who already opened the pane, and `/tree` only helps someone who knows pi. It opens the
  Timeline with the filter **on**.
Each door **sets** the filter, even on a pane already showing the tab: `/tree` on an unfiltered
Timeline turns it on, and `/timeline` on a filtered one turns it off. A door that promised your
messages and showed everything, or the reverse, would be lying about where it goes.

### The inputs row

The composer's `.run-status` line (§chat/transcript) carries a right-aligned `button.run-status-link`, last
at the row's right end, beside the subagents trigger (§app/subagents-pane). The row's right-hand
parts sit together, and the first of them takes the one `margin-left:auto` (§app.overseer/confirm):

```html
<p class="run-status">
  <!-- the subagents trigger (§app/subagents-pane), when there is one -->
  <button type="button" class="run-status-link" aria-expanded="false" aria-controls="session-pane"
          aria-label="7 inputs in this chat — show them on the Timeline">
    7 inputs
    <span class="icon icon-sm" style="--icon: url(/icons/chevron-right.svg)" aria-hidden="true"></span>
  </button>
</p>
```

- **The count is the messages you typed on the active branch, exactly the rows Inputs Only
  lists**: never a message another session, the Overseer or a teammate sent, nor a wake nudge
  (one own-input rule, `isOwnInput` in `shared/senders.ts`, used by the filter and the count
  alike). It drops the moment a rewind lands, because the branch is what it counts. For the rows
  the chat doesn't hold, the hello's summary lists the ones typed by the user apart from its list
  of every input (`OlderSummary.ownInputs`),
  and a sender marker the chat holds for one of those rows takes it out of the count. The count stays visible: it is a fact about the session, whether or not the pane is open.
  While a turn runs it also counts each message you typed that the agent has already taken in it,
  a steer included, the moment it lands rather than when the turn ends; a message still waiting to
  be taken isn't on the branch yet and isn't counted.
- **Hidden at 0**, and hidden means *absent*: a session nobody has written to yet shows no control,
  not a greyed one. Before the chat's `hello` it shows the count known with rows kept for the
  session (§chat.transcript/rendering), when there is one. Otherwise, when the session is known to
  have an input — its list row has a derived title (a typed first message), or a row on screen is
  one the user typed — its box is held, invisible and out of the accessibility tree, so the status row is
  there at its final height from the view's first frame; the `hello` fills it in, or removes it
  (a branch rewound past its first message). A session known to have none (a new one) holds
  nothing. It counts the
  whole branch from then on, the rows held plus the inputs the `hello` names among the rows it
  didn't carry (§chat.transcript/rendering), with no older row fetched. Visible text is "7 inputs" / "1 input"; the accessible name says where it
  goes, singular throughout at one: "1 input in this chat — show it on the Timeline".
- **The row renders whenever any of its three parts has something to say** — a running turn,
  workers, or inputs (a held inputs box included) — so an idle session with messages still has one.

Both triggers point `aria-controls` at the pane's one tab-neutral id, `session-pane` (§app/subagents-pane). The
pane is in the DOM only while it's open, so that reference dangles while it's closed: intended,
and the same thing the subagents trigger has always done.

`aria-expanded` is **per destination, not per pane**: true only when the pane shows what that
trigger opens. For the inputs trigger that is the Timeline *with Inputs Only on*; a tab name alone
can't answer, so the app passes the answer down as one boolean.

| Pane state | Subagents trigger | Inputs trigger |
|---|---|---|
| Closed | `false` | `false` |
| Open on Agents | `true` | `false` |
| Open on Timeline, Inputs Only on | `false` | `true` |
| Open on Timeline, Inputs Only off | `false` | `false` |
| Open on Session, Skills or Gallery | `false` | `false` |

The unfiltered Timeline row looks odd — the pane is open on the right tab and the trigger says
collapsed — but `aria-expanded` answers "did *this* control's content open?", and it didn't:
activating the trigger still changes something (it turns the filter on).

**No chip for the timeline itself in the `.run-status` row.** It is one line in a chat and already
carries two controls. `/timeline` is a different door — typed, costing no pixels, gone the moment
it runs. The timeline is a place you go to look back, not a thing that becomes true mid-turn.

## §chat.timeline/rows — Rows

```html
<div class="spread">
  <p class="timeline-state">Updated 3m ago · behind the latest messages</p>
  <button type="button" class="button button-sm button-ghost" aria-pressed="false">Inputs Only</button>
</div>
<ol class="timeline" reversed aria-label="Session timeline">
  <li class="timeline-row" data-kind="marker">
    <span class="timeline-time" title="2026-09-19T14:58:40Z · 2d ago">14:58</span>
    <span class="timeline-dot" aria-hidden="true"></span>
    <span class="timeline-body timeline-body-static" title="Reworking the watcher so a save restarts only …">
      <span class="timeline-title">Goal · fixing the watcher restart loop</span>
    </span>
  </li>
  <li class="timeline-row" data-kind="gap">
    <span class="timeline-gap">idle 38m</span>
  </li>
  <li class="timeline-row" data-kind="input" data-input="e41f">
    <span class="timeline-time" title="2026-09-19T14:08:02Z · 2d ago">14:08</span>
    <span class="timeline-dot" aria-hidden="true"></span>
    <div><!-- the third grid column -->
      <div class="input-row-line">
        <button type="button" class="timeline-body input-row-body">
          <span class="visually-hidden">Jump to this message: </span>
          <span class="timeline-title input-row-title">can you check why the watcher restarts on every save</span>
        </button>
        <span class="input-row-actions">
          <button type="button" class="button button-sm button-ghost" data-focus="rewind"
                  aria-label="Rewind to before this message">Rewind</button>
        </span>
      </div>
    </div>
  </li>
  <li class="timeline-row" data-kind="density">
    <span class="timeline-meta">3 replies · 14 tools · 6m</span>
  </li>
  <li class="timeline-row" data-kind="chapter">
    <span class="timeline-time" title="2026-09-19T14:06:11Z · 2d ago">14:06</span>
    <span class="timeline-dot" aria-hidden="true"></span>
    <button type="button" class="timeline-body">
      <span class="visually-hidden">Jump to this message: </span>
      <span class="timeline-chapter"><span class="outline-hash">#</span>Model selection and limits</span>
    </button>
  </li>
</ol>
<p class="usage-note text-muted">Newest first, active branch only. A row jumps to its message; Rewind takes the chat back to just before it.</p>
```

`ol`, not `ul`: the order is the point. Every row is `li.timeline-row` with a `data-kind`, and
the kinds are the whole vocabulary — `input`, `chapter`, `marker`, `density`, `gap`.

| Kind | What it is | Dot | Clock | Jumps | Acts |
|---|---|---|---|---|---|
| `input` | One message sent to the session, clamped to two lines (`.timeline-title`, full text in `title`); images-only reads "1 image" / "{n} images"; a sender line above it when someone other than you sent it | Solid, muted | Yes | Its own message | Rewind, on the active branch |
| `chapter` | An outline topic, at its anchored message's time (`.timeline-chapter`, one line, ellipsized; `.outline-hash` for a `manual` topic) | Hollow, larger | Yes | The anchored message | — |
| `marker` | A notable moment, in regular weight ink-2 | Hollow, small | Yes | The entry it happened on, if any; else it is text | — |
| `density` | What the agent did after the input directly above it — an input and its density line stay together, input on top | — | — | — | — |
| `gap` | A stretch over the idle threshold in which neither the chat's agent nor any of its workers did anything, between the two rows it separates: the later one above it, the earlier one below | — | — | — | — |

**Newest first.** The pane opens at the top, and the top is now the live end: in a session being
watched, new rows arrive where you are already looking, and in a long one the freshest thing is
the thing you most often want. The axis still records the session's own direction, only read
backwards — a row **below** another *precedes* it in time, and the foot line says so out loud.
The order is computed chronologically (`timelineRows()`: gaps, tie-breaks, rewind standing) and
only then turned over for rendering, group-aware (`newestFirst()`): an input keeps its density
line directly beneath it, and a gap stays between the same two rows. The filter only hides
rows; the direction is the tab's, so both modes run newest first.

### Who sent it

A message another session or an extension sent (§chat.profiles/delivery,
§app.extensions/name-badge), one the Overseer sent (its
`sova-overseer-sent` marker, or a brief), one a teammate sent in a shared session (a
`sova-baton-sent` marker whose `by` isn't `operator`, §app.baton/attribution) and one another
computer typed while an extension records senders (a `sova-member-sent` marker whose caller isn't
the page of the computer that holds the chat, §app.extensions/senders) keep their row,
their place in time, their density line, their jump and their Rewind. Above the title, inside the
row's third column and outside its jump button (so no control nests in another), a
`p.session-sender.timeline-sender` names the sender the way the transcript does:

- **Another session**: the `network` icon, "From {title}" with the title a link to that session
  (`#/sid/<id>`), then "· hop {n}". No title: "From another session".
- **The Overseer**: the `eye` icon, "From the Overseer".
- **A teammate**: the `chat` icon, "From {name}", the name the shared session's roster gives the
  person ("Someone" while unknown).
- **Another computer** (§app.extensions/senders): the `network` icon, "From {name}", the person the
  extension's list of people gives that caller, else the computer's name. A message typed on the page
  of the computer that holds the chat, one you typed from this computer into a chat another holds, or
  one by the person the list calls you has no sender line.
- **An extension** (§app.extensions/name-badge), or a card's press marked during an alignment's wait
  (§chat.alignment/session-mark): the `sliders` icon, "From {title}", with no link and no hop.

The row's title, its tooltip and its full text are the message body: a message from another
session or an extension drops its `[from session …]` header line, and a brief drops its brief tag. The sender comes
only from those markers, never from the text, the same rule the transcript uses; one helper
(`sendersOf` in `shared/senders.ts`) reads them for both, in either arrival order. A wake nudge
keeps the row it always had, its reason as the title, with no sender line.

### Fixed rhythm, stated idle

**Rows do not scale with time.** A row is a row: the same height whether it followed the last
one by 4 seconds or by 4 hours. Idle time is *said* — "idle 38m" — never drawn.

Proportional spacing was the first cut and it is the wrong tool here. A session is minutes of
work separated by hours of nothing, so honest proportions give you a screen of whitespace with
four rows glued to the top, and the rows you want to read are the ones proportion squashes. A
fixed rhythm is also the only version that stays readable in a 520px pane, where the axis is a
column and not a canvas. The gap line keeps the information the spacing would have carried, in
a form you can read out loud.

**Idle means nobody worked.** A gap line shows only where neither the chat's agent nor any of its
workers did anything for longer than the threshold, and its duration is that silent stretch, not the
time between the two rows around it. Work that has no row of its own still breaks the silence: a
reply, from the message or result it answers, its thinking included; a tool call, until it ends; a
worker's own turn. A past summary's row doesn't: the summarizer is neither the agent nor a worker. Two
rows have at most one gap line between them, for the longest silent stretch. Inputs Only measures
something else, the time between your own messages (§chat.timeline/inputs-only).

**What isn't known is never called idle.** Where nothing records when a worker worked, the time it may
have worked in gets no gap line: from its start, or its last report, to its next report, and on from a
start no report followed. A tool call cut off with no result may have run up to the next row, and the
stretch just before a rewind may have held the turns the rewind took away: both count as work.

The threshold is a minute count, not a fraction of the session, so the same wall-clock silence
always reads the same way. It reuses the duration formatter (`duration()` in
`src/lib/format.ts`, "40s" · "42m" · "2h 17m" · "3d 4h"), so an idle line and a density line
speak the same language.

### Density, not rows

**Assistant turns and tool bursts never get a row each.** They fold into one `density` line
under the input that caused them: `{n} replies · {n} tools · {duration}`, each clause dropped at
zero, the whole row dropped when all three are.

A row per assistant block would be a second transcript — and the transcript
([§chat/transcript](transcript.md)) already renders every row, unwindowed, one scroll
away. Two renderings of the same thing is how they drift. Counts are also what the question
actually wants: "that one took fourteen tool calls" is a shape; the fourteen cards are detail,
and the jump is right there when you want them.

### Chapters, and whose clock they use

A chapter's time is **the anchored message's**, not the summarizer's. The anchor is the first
message of the section of the conversation the topic's latest update claimed
(§app.insights/summary-sections), so topics one summary run updated sit at different places. The summary was written
whenever the summarizer happened to run — often minutes or hours after the conversation it
describes, sometimes in a batch with five others — so placing a topic at the summary's time puts
it in the wrong part of its own session. The outline strip shows each topic at the end of its
own section (§app.insights/insight-strip), and at the summary's own time only for a topic with no
section; the axis places a chapter at the start, where Jump lands.

**When the anchor can't be resolved, the row says so.** The anchor is compacted off the branch,
or the entry id is null, and there is no message left to take a time from. The row falls back to
the summary's own time and is flagged: `.timeline-row-flagged`, the clock dimmed
(`.timeline-time-flagged`), and the title says it out loud — "summary time" after the topic, in
`.timeline-meta`. The row keeps its place in the order the fallback time gives it, which may be
wrong; the flag is what stops that from being a lie. Dropping the chapter instead was rejected:
a topic missing from an outline you can see in the strip above reads as a bug.

### Markers

One row each; identical runs fold into one (§chat.timeline/marker-runs):

| Marker | Copy |
|---|---|
| Compaction | `Compacted · {n} tokens summarized` |
| Rewind | `Rewound to an earlier message` |
| Subagent started | `{name} started` · several in one call: `{n} workers started`, their names under it |
| Subagent reported: its turn ended, well or in an error, and it is waiting | `{name} reported`, the first line of its update (or of the error) under it |
| Subagent ended on its own | `{name} finished` |
| Subagent gone because it failed or was stopped | `{name} stopped` · several by one command: `{n} workers stopped`, their names under it |
| Model change | `Model → {model}` |
| Thinking change | `Thinking → {level}` |
| Mode change | `Mode → {mode}` |
| Alignment | `Alignment {al_N} {started \| implementing \| done \| dropped \| reopened} · {title}` |
| Past summary | `Goal · {now}` |

**Workers.** "Finished" and "stopped" are said only of a worker that is gone.

- **A pause is a report.** A worker whose turn ended and that now waits for more work "reported",
  however often it does. The line under the row (`.timeline-meta`) is the first line of what it said;
  an update with no text has no such line. It stays on one line, cut with an ellipsis where the row
  ends, and the row's tooltip has the whole of it. A worker whose turn failed but that is still there,
  waiting, "reported" too, never "stopped": the line under its row is the first line of the error,
  when there is one.
- **An end is said once.** A worker that ends on its own "finished"; one that is gone because it
  failed or was stopped "stopped". Every stop gets exactly one row, also when the worker was only
  waiting, and also when stopping a busy one makes it send a last report. A worker brought back and
  stopped again has a row for each stop. One command that stops several workers is one row,
  `{n} workers stopped`, with their names under it and in the row's tooltip; a worker that was already
  over when its whole run was stopped isn't named there, as its own end has its row.
- **Where an end sits.** One worker that sent a last report is at that report: the row jumps to it and
  shows its first line, or the error's or the reason's when it was stopped. Otherwise a stop is at what
  stopped it, and jumps there: the command, or the handover's note for a team member a handover retired
  (one row each, `{name} stopped`). Workers stopped with nothing in the chat to say so (from the pane)
  within 3 seconds of one another share one row, which is text, as is any end with neither a report
  nor a command behind it.
- **A start says who.** One worker is `{name} started`. Several started in one call are one row,
  `{n} workers started`, with their names under it and in full in the row's tooltip. A start that was
  refused, a worker's or a team's, or whose call never ran, gets no row and adds to no count; where only
  some of a call's workers started, the row counts and names those.
- **No name known**: "A subagent started", "A subagent reported", "A subagent finished",
  "A subagent stopped".

A team's milestone reports and its questions get no row.

**Alignments.** Each lifecycle change an `align` call makes to a document (§chat.alignment/tool) is
one marker row at the call's time: the alignment started, moved to implementing, done, dropped, or
reopened. Nothing else an alignment does gets a row: no answers, edits, additions, removals,
reviews or blockers, and no "No alignment needed" exemption. The row reads "Alignment al_1 dropped ·
{title}", clamped to two lines like an input's, in the quiet marker style the model, mode and
subagent rows use; its hover title is the drop reason on a dropped row and the alignment's one-line
summary on every other. Pressing it jumps to that call's alignment row in the transcript, as other
jumping rows do: the full card (or the folded line of a dropped or done one, §chat.alignment/card)
when it is the document's newest revision, its one-line earlier revision otherwise. The rows are
built from the transcript, so a past chat has them too.

**The rewind marker names no turns.** It says a rewind happened and when, and stops. Naming what
was abandoned would need the whole session file — the branch the timeline reads is, by
definition, the one the abandoned turns are not on — and the marker is built from the invisible
`sova-rewind` entry the server leaves on the new tip ("What the server does", below), which
carries ids, not text. The axis already shows the abandoned turns for the one turn after a
rewind, with the text ("After a rewind", below); the marker's job is to record that the branch
moved.

**Past summaries.** Every summary the outline extension wrote on the branch is a marker at the
time it was written — `SessionInsight.outlines`, oldest first, consecutive repeats already dropped
by the server — reading `Goal · {now}`, the summary's one-line "now", with its longer `overall` in
the row's `title`. A summary with no "now" falls back to the first line of its `overall`. Read in
order, they are what the session was about at each point, which neither the chapters (topics,
not goals) nor the strip (the latest only) can say.

- **The newest snapshot gets no row.** It is the current goal, and the outline strip above the
  chat (§app/insights) already shows it; a row repeating it at the top of the axis would be the same
  sentence twice, one scroll apart.
- The list is read off disk, so a live session's strip can be one broadcast newer than the
  newest snapshot here. Then the newest *on disk* is still left off, and the strip shows a newer
  one: nothing is doubled, and one summary briefly has no row.

**A marker with no single message behind it is text, not a button.** The rewind marker, the
past summary, the model/thinking/mode change markers and a subagent's end the transcript has no row for
are the cases that exist today. The first three's entries render as nothing in the transcript (§chat.transcript/transcript-items), and the message
a rewind names is the one it took away, off the active branch by construction — so a button
there would only ever reach "That message isn't in the transcript on screen." The row keeps its
clock, its dot and its copy and drops the button: `span.timeline-body.timeline-body-static`, no
`Jump to this message: ` prefix, no pointer, no accent on hover. It is the precedent the density
and gap rows already set — nothing to land on, so nothing to press — and it differs from them in
the one way that matters: it happened at a time, on the axis, so it keeps the clock and the dot
they don't have.

Every marker that names a single entry jumps to it (a subagent's, where the transcript has one, an
alignment's), and a row whose message is gone from the
transcript — a chapter whose anchor was compacted away — still has a button and still says so
when it can't land. That is a jump that failed, not a row with nowhere to go.

Markers are ink-2 at regular weight. They are the axis reporting, not the session speaking.

### The state line

Above the list, `.timeline-state` carries the outline strip's own state sentence, word for word:
"Updated 3m ago · behind the latest messages", or "Updated 3m ago · current", or "Updating"
while a summarizer runs. The chapters on this axis come from the same summary as the strip's,
and an axis is far more persuasive than a list — it looks complete. Without the line, a session
whose summarizer last ran an hour ago would present an hour-old set of chapters as the whole
truth, with today's inputs drawn underneath them in the same ink. The line is the one place that
says which half is fresh.

When the session has no outline at all the line is left out, the chapters with it, and the axis
is inputs, density, markers and gaps — still a timeline, just without headings.

### Empty

"0 messages in this session yet." with "The timeline draws itself as you and the agent work."
An empty state leads with a live fact and states the absence second (§design/ground-rules).

## §chat.timeline/marker-runs — Marker runs

```html
<li class="timeline-row" data-kind="marker">
  <span class="timeline-time" title="2026-09-19T14:37:02Z to 2026-09-19T15:00:41Z · 2d ago">3:00 PM</span>
  <span class="timeline-dot" aria-hidden="true"></span>
  <button type="button" class="timeline-body">
    <span class="visually-hidden">Jump to this message: </span>
    <span class="timeline-title" aria-hidden="true">coordinator reported ×31</span>
    <span class="timeline-meta" aria-hidden="true">2:37–3:00 PM · Both reviewers are done; 2 findings left.</span>
    <span class="visually-hidden">coordinator reported, 31 times, 2:37 PM to 3:00 PM. Both reviewers are done; 2 findings left.</span>
  </button>
</li>
```

**Two or more consecutive markers of the same kind with the same copy are one row**, except rows for
several workers (below). A session whose worker reports thirty-one times in twenty minutes would otherwise spend thirty-one rows
saying one sentence, and push everything else off the pane. The row stays a `marker` row — the
five kinds are still the whole vocabulary — and reads:

- **Title**: the shared copy and the count, `{copy} ×{n}` ("coordinator reported ×31").
- **The line under it** (`.timeline-meta`): the time range from the oldest member to the newest,
  "2:37–3:00 PM"; "11:50 AM–12:10 PM" when the two ends fall either side of noon or midnight; a
  single time ("3:00 PM") when both ends show the same minute. A run whose newest member has a line of
  its own adds ` · ` and that line. For a worker's reports it is the first line of the latest one: "2:37–3:00 PM · Both reviewers are done; 2 findings
  left." When the latest one's turn failed, that line is its error's. A latest report with no text
  leaves the time range alone.
- **Clock**: the newest member's time, so the row sits where its latest moment does. The clock's
  `title` carries both absolute times and the newest's relative one: "{oldest} to {newest} ·
  {relative}".
- **Tooltip**: the newest member's, when the marker has one.

**It never opens.** There is no disclosure and no list of the members: the exact moments, and the
updates before the latest, are not shown anywhere on the axis. The count, the span and the latest
update are what the run is for; each moment is still in the transcript, one jump away.

**It jumps like a single marker**, to the newest member's entry. A run of markers with no entry
behind them (a rewind, a model/thinking/mode change, a subagent's end with none) is static text, as each of them is alone.

**Anything between splits a run.** Runs are only of rows that are next to each other in time: a
different marker, an input, a chapter or a gap (idle) line between two identical markers leaves
two rows, or two runs. "coordinator reported" and "coordinator stopped" differ in copy, so they
never share a row; the update under a report is not part of its copy, so reports that say different
things still fold. A row for several workers (`{n} workers started`, `{n} workers stopped`) never
folds, not even with one that reads the same: each keeps its own names. Only markers fold: inputs, chapters, density and gap lines are never grouped,
however alike. Runs are found in the chronological order, a display step over `timelineRows()`'s
output (`groupRuns()`), before the axis turns over; `timelineRows()` itself is unchanged. A run
keeps its oldest member's key, so a member arriving while you watch grows the row without
remounting it. Inputs Only hides markers, runs included, so the filter is unchanged.

## §chat.timeline/inputs-only — Inputs Only

One toggle button in the tab's own head, right-aligned on the state line's row:
`button.button.button-sm.button-ghost[aria-pressed]`, "Inputs Only". It is the filter's **only**
control: one press on, one press off, `aria-pressed` saying which. Pressed, a `check` icon sits
before the words, so the state has a shape and never rests on colour (§design/ground-rules).

**On, the axis is what you typed and the time between it.** Every `input` row of a message you
typed renders, each with its own density line under it (replies · tools · duration) and its
Rewind; the `gap` rows are measured again between the rows that remain, so "idle 43m" is the
silence between two of your messages, whatever the agent and its workers did in it. Every other row goes: chapters, compactions, rewind markers,
every subagent row (started, reported, finished, stopped), model/thinking/mode changes, alignment rows and past summaries, and the input rows
you didn't type, with their density lines — a message another session sent, one the Overseer sent
(its briefs included), one a teammate sent in a shared session, a turn the merge queue started
("From the merge queue", §chat.merge-queue/chat-turns), and a fired wake nudge. The rows a
fresh rewind left behind (below) stay when you typed them, and go when someone else sent them: a
left-behind row keeps its sender, so the filter never brings it back.

**A fired wake nudge is an `input` row with the filter off** (§chat/transcript "wake" — it's a
real user message under the hood, just rendered as a card in the thread). Its title is its
reason, or "Wake nudge n1" when the nudge carried none — never the tagged message's first line.
It gets the same density line and Rewind as any other input. It is not something you typed, so
Inputs Only leaves it out, and the composer's count doesn't count it. A background job's end card
(§app.background-jobs/end-card) is the same, titled "Background job j1".

The list's name follows it: `aria-label="Session timeline, your messages only"`, and the foot line
starts "Your messages only, newest first,".

**The state is in memory, never persisted.** The app holds it for the pane: it survives a switch
to another tab and back, and it goes off whenever the pane closes, however it closes. The doors
set it as they open the tab (above). There is no stored preference, because the filter is a
question you are asking right now — "just my messages" — not a way you like to read the session.

**Empty, filtered.** When the filter hides everything — a session with markers, chapters or
summaries but no message of yours on the branch — the panel says why rather than going blank:
"0 messages from you in this session yet." with "Turn off Inputs Only to see the rest of its
timeline." — a session whose only messages came from other senders included. A session with
nothing at all shows the ordinary empty state, filter or not.

## §chat.timeline/rewind — Rewind

**Only an `input` row acts, and only while it is on the active branch.** Its body is the jump —
the safe half of the row, and the whole of its hit area — and **Rewind** (ghost, `button-sm`)
sits apart at the row's end in `.input-row-actions`, so the destructive half stays small and
deliberate. Chapters, markers, density and gap rows never carry it: two places to destroy the same
branch is one too many, and the thing you take back is always a message on the branch — yours, or
one another session, the Overseer or a teammate sent.

**The message's own strip asks for the same thing** (§chat.transcript/message-actions): the Rewind under a
message in the transcript sends the identical `rewind` request over the same socket, with the same
two-step confirm and the same refusals — two places to ASK, one meaning, one request in flight at a
time. That strip is also where a reply's **Regenerate** lives, which is the "after the previous
input" case this tab deliberately doesn't offer: the row that acts here is still always a message
you sent.

The rules are the ones the Inputs tab used, unchanged, and they live in one module:
`src/lib/inputs.ts` decides which row may act (`rowAction`), the two-step confirm (`stepRewind`),
and the boundary and abandoned rows after a rewind (`viewRows`, `rewoundAt`, `sentSince`);
`src/lib/timeline.ts` only places those rows on the axis.

### Confirm, inline

Rewind is two steps, in the row, with no modal. The first press turns the row's button into
**Rewind Here** (destructive, focused) beside **Cancel** (ghost), and an `.input-row-note` says
"This message and every reply after it leave the branch. The session file keeps them." Esc
cancels without closing the pane. The Timeline is the one place to rewind from the browser: the
command palette has no Undo last turn (§app.command-palette/rows).

While one rewind is in flight its button reads "Rewinding…" with `aria-busy`, and every other
row is disabled ("A rewind is already in progress.").

### When it's off

Rewind is `aria-disabled` with the reason in its `title` and on `aria-describedby`, **never
hidden**:

| State | Copy |
|---|---|
| A turn is running | "Stop the current turn first." |
| A compaction is running (including a manual `/compact`) | "Wait for the compaction to finish." |
| Open in a terminal (TUI-live) | "This session is open in a terminal, so Sova won't write to it." |
| Watching, or no chat open here | "Only a chat open in Sova can rewind." |
| A rewind is in flight | "A rewind is already in progress." |
| A chat on an Antigravity model (§app.antigravity-provider/lifetime) | "Antigravity chats can't go back to an earlier message: agy keeps the conversation itself." |

Streaming refuses; it never auto-aborts. Stopping is the user's call, and a rewind that silently
killed a running turn and its workers would be the surprise. The server enforces all of this
again (below), so a stale pane can't get past it: a refusal's message shows inline under its row
(a `.text-error` span inside an `.input-row-note`, hung off the button's `aria-describedby`).

### After a rewind

The composer gets the message's text ahead of whatever draft was there, the same way a Stop
hands back queued messages, and announces "Rewound. Your message is back in the composer."
A message another session sent comes back as its body alone, without its `[from session …]`
header line (the chat strips it from the `rewound` reply's text, so the transcript's Rewind does
the same). Images aren't handed back, as in pi's `/tree`. The thread, context ring and mode redraw for the
new branch; a rewind to the first message leaves an empty thread.

On the axis, the rewound-to row stays as the **boundary** (`.input-row-boundary`, the accent tint)
with a focusable note, "Rewound to just before this message. Its text is in the composer.", and
focus lands on it. The messages that left the branch stay as a **shadow** for one turn:
`.input-row-abandoned`, muted ink, regular weight, no Rewind, and a visually hidden "Left behind
by the rewind." They keep their own times, so on this newest-first axis they sit **after** the
boundary — above it — which is the same place the Inputs list put them: beyond the line the
branch now ends at, where the turns you threw away happened. The
boundary and the shadow go as soon as the branch shows a message the rewind didn't know about,
which is the next send. Until then you can still see what you took back.

A shadow row still jumps (it toasts "That message isn't in the transcript on screen." once the
transcript has reloaded without it), and it has no density line: the replies it drew left the
branch with it. The rewind marker for this rewind lands at its own time, after them.

**Any successful rewind refreshes the axis once, whoever started it** — a Timeline row or the
transcript's Rewind. The chat tells the app each time the server says `rewound`; the app mints a counter
and hands it to the pane for that session path only, and the pane re-reads the transcript and
draws the boundary and the shadow. A rewind in one session never refreshes another's. **A refusal
refreshes nothing and changes nothing**: the rows are still true, so they stay as they are and
only the note under the row appears. Without this the rows went stale after an undo from outside the pane — they
kept offering Rewind on messages that had already left the branch, and the press came back "That
input is not on this chat's current branch anymore."

The two halves of that are independent on purpose. The notification the chat raises carries the
session path and the message id, and **no text**: the chat has already filled the composer from
the server's own reply, and the tab rebuilds its boundary and shadow from the id alone. Nothing
downstream can drift out of sync with what the composer shows, because nothing downstream holds
a second copy of it.

A refusal is **announced as well as shown**. The inline note is easy to miss for a screen-reader
user who just heard "Rewound.", so the polite region (§chat/transcript) gets the refusal's own words. **The
chat owns the announcement** — every refusal, whether a row asked for it, the transcript's Rewind did, or the
chat turned it down without asking the server — and the row owns the note. One owner, because two
code paths saying the same sentence is how the live region ends up reading it twice.

### What the server does

`{type:"rewind", id, entryId}` over the chat socket. The server runs the same guards as every
other write (TUI-live, foreign writer), refuses while streaming or compacting, and refuses an id
that isn't a user message on the active branch. Then it calls the SDK's
`navigateTree(entryId, {summarize:false})`, which moves the tip to that message's parent. On its
own that only moves an in-memory pointer, and pi reopens a file at its last line, so a reload or
restart would quietly put the abandoned turns back. So the server appends one invisible `custom`
entry, `customType: "sova-rewind"` (`data: {targetId, fromLeafId}`), on the new tip. It's
extension state: never model context, no row in either transcript, no usage. Then every client
of the chat gets a fresh `hello`, the workers snapshot and the chat's `mode`, and the requester
gets `rewound` with the text. Refusals come back as `rewind_refused`, never as a thread error.

## §chat.timeline/jumping — Jumping

`jumpToEntry` in `src/lib/jump.ts`, the one helper the outline strip and this tab share; the
Gallery's Show in Chat lands by the same rules, and on more (below), and the Spec tab's
(§app.subagents-pane/spec-tab) by the same rules on the message its button names: a question's or a
card's, a review, a worker's finish message, the reply that showed the differences, or the reply of
yours an agreed line cites. A difference's button goes to its question on the card when it has one,
else to its review where the chat made it, else to the reviewer's finish message; with alignment
cards off, to the reply that showed the differences, once there is one. A reply counts as that only
when it ends the very turn that showed them, and so for a done mark; else there is none. A limit:
where you type into the running turn after the mark or the differences and before its reply, or that
turn is cut short, no reply is tied to them, so there is no **Open the Reply** for it, then or
later. A worker's question goes to the first message that worker finished with after it stopped, and
a team member's has no button (§app.subagents-pane/spec-tab-team). Where nothing in the chat was
recorded as the place to answer, its button goes to the end of the chat instead and, where the chat
takes a message, puts the cursor in the message box. The transcript lands on the row, in the middle,
at once (§chat.transcript/jump-landing), and it tints for ~1.5s (`.entry-jumped`,
`JUMP_HIGHLIGHT_MS`). **The filter doesn't change a jump**: with Inputs Only on, pressing a row's
body lands on that message exactly as it would unfiltered, and the filter stays as it was.

- **Below the column band (1280)** the pane is a drawer over the transcript, so a landing would
  be behind it: **the pane closes on jump** there (and the filter goes off with it, as it does on
  any close), and stays open in the column band. The foot line says so at those widths, and only
  at those widths: "… A row jumps to its message and closes this pane; Rewind takes the chat back
  to just before it." A user who has never seen the pane stay open has no reason to be told it
  usually does.
- **The Gallery's Show in Chat** (§app.subagents-pane/gallery-tab) lands on the item itself, where the
  thread draws it, and opens only what hides it. A picture a tool returned lands on that picture, in the
  step that made the call, opening the step when the picture is folded inside it. A step in a folded run
  of work (§chat.transcript/work-chain) unfolds that run. A step hidden by "Hide tool calls" opens the
  hidden group that holds it, and the setting stays as it is. One drawing among several in a message, or
  on an alignment's card, lands on that drawing, not on the top of its row. An item of a run still going
  lands on what the run is drawing. When the row is there but the picture or drawing in it isn't, it
  lands on the row.
- **A message the transcript doesn't show** — compacted away, or not on the branch on screen —
  can't be landed on, so the jump says so instead of scrolling nowhere: "That message isn't in
  the transcript on screen." A jump to a message older than the rows the transcript holds fetches
  every row down to it in one request and lands (§chat.transcript/rendering), with no toast: a slow
  fetch shows the transcript's top-edge bar. Below 1280 the pane still closes at once, so the
  landing and the bar are in view. The line above is said when the branch has no such row, and
  when the rows down to it can't be fetched, so a jump lands or says so and never waits silently.
  The fetch starts at the click, and starts no chat of its own: asked before the chat's `hello`
  (or in a chat closed for being quiet), it reads the file's newest rows itself and fetches from
  them (§chat.transcript/instant-open); a fetch that can't land says the line above. The pane never waits on the whole transcript either: it reads every row of
  the branch without what only the thread draws (a reply's text, a tool's output, image bytes, a
  report's body), a small fraction of the transcript's size, so on a slow link its list is there
  and a jump's fetch has the link to itself.
- **A marker run** (§chat.timeline/marker-runs) jumps to its newest member's entry, as a
  single marker would; a run with no entry behind it is text.
- **Density and gap rows aren't buttons.** They describe a stretch, and a stretch has no one
  message to land on. The input above the density line is the landing, and it is one row away.
  The rewind, past-summary and model/thinking/mode change markers, and a subagent's end with no row in
  the transcript, aren't buttons either, for the same reason and with their clock and dot kept (above, "Markers").

## §chat.timeline/watch-mode — Watch mode

The tab works for a session Sova isn't running: the pane opens from the session head's
Session-details button, the rows render from the same transcript and insight the Session tab
reads, and the jumps land in the watched transcript. A TUI-live session is the case the axis is
most useful in — you didn't watch it happen, so the shape of it is all you have.

**Rewind is chat-only, and it says so.** Watching, every input row still shows its Rewind,
`aria-disabled`, with the reason: "This session is open in a terminal, so Sova won't write to
it." for a TUI-live session, "Only a chat open in Sova can rewind." otherwise. A button that
vanished in watch mode would leave a reader who used it yesterday wondering where it went.

While watching, the state line is the only thing that moves: it is re-read with the insight, on
the same debounce as the outline strip (after a watch `append` or `agent_settled`, §app/insights). New
rows arrive on the same refetch, at the top, where the reading already starts.

## §chat.timeline/no-virtualization — No virtualization

The axis for a 500-row session is roughly 40–120 items: a few dozen inputs, their density lines,
the outline's topics, a handful of markers, and the past summaries (the server caps those at 200). Windowing would cost a scroll
container with its own quirks, break `Ctrl+F`, and buy nothing measurable. Rows are keyed, so a
refetch or an armed Rewind never remounts the row under focus.

## §chat.timeline/accessibility — Accessibility

- **The list** is `<ol class="timeline" reversed aria-label="Session timeline">` (filtered: "Session
  timeline, your messages only"). An ordered list, so a screen reader announces the position and
  the count, which is the axis's whole claim; `reversed`, so that position counts from the
  session's start while the rows read newest first.
- **The filter** is one `button[aria-pressed]`, "Inputs Only": its name stays the same and the
  pressed state is announced, the way a toggle should read. The `check` icon is the visible twin
  of `aria-pressed`, not colour.
- **Each jump button opens with a visually hidden "Jump to this message: "** (an alignment row's
  with "Jump to this alignment: "), so its name says what it does, not just what it contains.
- **A sender line reads first.** It sits before the row's jump button in the DOM, as text with
  one link (the sending session's), so a screen reader hears who sent a message before its words,
  and the link and the jump are separate tab stops, never one inside the other.
- **Rewind** is never hidden when it can't act: it stays in the row, `aria-disabled`, with the
  reason in its `title` and on `aria-describedby`, so it reads out with the button. Its name is
  "Rewind to before this message"; armed, "Confirm: rewind to before this message".
- **A refusal** shows inline under the row *and* goes to the polite region, once, from the chat.
- **Focus follows the step**: into Rewind Here when a row arms, back to Rewind when it cancels,
  and onto the boundary note when the rewind lands — which is also how a screen-reader user hears
  where the branch now ends.
- **Esc** cancels an armed row without closing the pane; the pane's own Esc still closes it when
  nothing is armed.
- **The abandoned rows** carry a visually hidden "Left behind by the rewind.", because muted ink
  and a missing button say nothing out loud.
- **A run reads in words.** The visible `{copy} ×{n}` and the range under it are `aria-hidden`,
  and a visually hidden twin says them out loud: "coordinator reported, 31 times, 2:37 PM to 3:00
  PM" (one time when both ends show the same minute), then the latest update's first line where the
  row shows one, after the jump prefix on a button, alone on a static run. "×31" and an en dash read badly; the words don't.
- **A row that can't be jumped to isn't a button.** The rewind, past-summary and
  model/thinking/mode change markers, and a subagent's end with no row in the transcript, are `span`s, so a screen reader reads them as the lines of
  text they are and they never appear in the tab order — a control that could only fail is worse
  announced than absent.
- **Times are paired.** The visible clock is the 12-hour mono form (§chat/transcript timestamps); the `title`
  on `.timeline-time` carries the absolute time *and* the relative one ("2026-09-19T14:06:11Z ·
  2d ago"), so neither reading is lost. See §design/deviations for why the clock leads here and the relative form
  follows, which inverts the ground rule for lists.
- **A session that spans days** doesn't widen the clock column — a mixed-width column stops the
  digits lining up, which is the only reason the column is mono. The date lives in the `title`,
  and a night in which nobody worked shows as the gap row that crosses it ("idle 9h 12m").
- **The flagged chapter says it in text**, not only in dimmed ink: "summary time" is in the row's
  words, so the fallback survives being read aloud (§design/ground-rules: no color-only state).
- **The dots are `aria-hidden`.** They are the rail, and the rail is `data-kind`'s job in text.
- **Focus** stays on the row's button through a jump in the column band. Below it, where the jump
  closes the pane, focus goes back to the control that opened the pane, the way closing it any
  other way does.
- **No live region of its own.** The polite region belongs to the chat (§chat/transcript), and a timeline
  narrating its own refetches would talk over it. "Timeline open." and "Timeline open, your
  messages only." belong to the commands that ran in the composer, and are made there; the rewind
  outcomes are the chat's (above).
- **Contrast.** The clock is ink-2; the flagged clock and the density and gap lines are
  ink-muted, all on surface, the same pairings `.input-row-meta` and `.outline-state` already
  ship.

## §chat.timeline/rejected — Rejected

- **Proportional spacing.** Above: honest proportions hide the rows you came to read.
- **A row per assistant turn or tool call.** It rebuilds the transcript inside a 520px pane, and
  two renderings of one thing drift. The density line says the same in one row.
- **Chapters at the summarizer's time.** It puts a topic in the wrong part of its own session.
  The strip can live with it; an axis can't.
- **Dropping an unresolvable chapter.** A topic visible in the strip and missing from the axis
  reads as a bug. Flagging it is honest and costs one line.
- **Naming the turns a rewind abandoned, on its marker.** They aren't on the branch the tab
  reads, so it would take the whole session file to name them, for a marker.
- **Drawing the newest summary as a row.** The strip already says it; see "Past summaries".
- **A horizontal axis.** The pane is a 520px column. Horizontal would need panning to read a
  long session, and every label would be rotated or truncated.
- **Keeping a separate Inputs tab.** It listed the same messages the axis already drew, so the
  pane had two renderings of one thing and every change to one had to be made twice. The one thing only it had — Rewind — moved onto the axis's input rows, and the
  filter gives back the short list.
- **Newest first under the filter** (alone). Both modes run newest first, so the toggle changes
  only what rows there are, never which way the axis runs; the direction is the tab's.
- **Rewind on a non-input row.** The thing you take back is always a message on the branch. A marker
  or a chapter would be a second, vaguer handle on the same branch.
- **A second control for the filter** (a segmented pair, a menu, a remembered preference). One
  press on, one press off; see "Inputs Only".
- **A modal confirm.** It takes the user off the row they chose; the inline step keeps the
  choice and its consequence in one place.
- **Auto-aborting a running turn.** See "When it's off".
- **Showing every branch.** A tree picker is the TUI's `/tree`. Here, the branch you're on is
  the only one you can act on.
- **Summarizing the abandoned branch.** It costs a model call per rewind, and the file keeps the
  turns anyway.

## §chat.timeline/class-table — Class table

| Need | Classes |
|---|---|
| Head | `.spread` (the state line and the filter) · `.timeline-state` · `button.button.button-sm.button-ghost[aria-pressed]` (+ `.icon` `check` when pressed) |
| The list | `ol.timeline` (named by `aria-label`) · `li.timeline-row[data-kind="input\|chapter\|marker\|density\|gap"]` (+ `.timeline-row-flagged`; input rows `[data-input="<entry id>"]`, + `.input-row-boundary` / `.input-row-abandoned`) |
| Rail | `.timeline-dot` (`aria-hidden`); the line itself is `.timeline-row::before`, trimmed at the first and last row |
| Time | `.timeline-time` (mono, right-aligned) `.timeline-time-flagged` |
| Row body | `button.timeline-body` (the whole hit area and the jump) · `span.timeline-body.timeline-body-static` (a marker with nothing to land on) `.timeline-title` (2-line clamp) `.timeline-chapter` (+ `.outline-hash`) `.timeline-meta` (on a marker row one line, ellipsized; also a report's first line, the names of several workers started or stopped at once, and a marker run's time range with its latest report's first line; the run's title and that line are `aria-hidden` beside a `.visually-hidden` spoken twin) |
| Input row | a third-column wrapper · `.input-row-line` · `button.timeline-body.input-row-body` · `.timeline-title.input-row-title` · `.input-row-actions` (Rewind; armed: `.button-destructive` Rewind Here + ghost Cancel) · `.input-row-note` (confirm, boundary, `.text-error` refusal) |
| Between rows | `.timeline-gap` |
| Sender line | `p.session-sender.timeline-sender` (the transcript's sender header, `.timeline-sender` resets its margins for the row) · an `.icon` (`network`, `eye` or `chat`) · the session link |
| Borrowed | `.visually-hidden` (the jump prefix, the disabled reason, "Left behind by the rewind.") · `.usage-note.text-muted` (the foot) · `.empty.subagents-empty` (the empty states) · `.entry-jumped` (the landing tint, in the transcript) · `.outline-explained-open` (the strip's `Open Timeline` button, §app/insights) · `.run-status-link` (the composer's inputs trigger) |

The input row borrows the old Inputs tab's `.input-row-*` classes rather than growing its own,
so the boundary tint, the muted abandoned title and the note rhythm are the ones already
measured. A pressed-state style for the ghost toggle, and a `.timeline-*` home for the input
row's wrapper (it carries `grid-column: 3` inline today), are the designer's to add.

---
