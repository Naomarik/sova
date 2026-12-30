# §app/subagents-pane — Session detail pane
> Part of the Sova design spec · [overview](../design/overview.md)

The composer's "2 subagents working…" row opens a pane beside the session: this session's
workers on the left, the selected worker's live transcript on the right, read-only. It answers
"what are my workers doing right now?" without leaving the conversation that started them. The
list holds every worker the session's live record carries, live ones first, and the rest of the
active branch's workers one click away (§app.subagents-pane/hidden-workers).

It is **this session only**. `#/agents` (§app/insights) stays the cross-session surface: every running pi,
its teams and solo workers, as cards with no transcripts. The pane is for watching; the page is for finding.

## §app.subagents-pane/trigger — Trigger

There are two ways in, and both reach the pane whether or not anything is working: the composer's
subagents row, and `/agents`.

**`/agents` (and `/subagents`), bare, opens the pane.** It is a local command (§chat/slash-commands): Sova runs
it itself and sends nothing to the runtime, whose own `/agents` monitor is a TUI overlay and
answers a web session with "requires Pi's interactive TUI". Both are hidden from the "/" menu
(§chat.slash-commands/commands-that-need-the-terminal-ui) but work typed, and Enter on either
opens the pane instead of sending. The draft clears, the pane takes focus, and a live region says
"Subagents open." An already-open pane stays open (the command opens, it doesn't toggle) and says
"Subagents already open." **With arguments** — `/agents now` — it is the runtime's
command and goes through untouched, and so does `/agents` with images attached; the runtime
ignores the arguments and opens its terminal monitor (§chat.slash-commands/tui-subagents-command).

The subagents row was plain text: `.run-status`, shown whenever at least 1 worker runs — the
parent's own turn included (§chat/transcript "Run status") — and, once the parent is idle, also when the
session has workers it offers (below). It becomes a control. The `<p>` stays, and a
button takes its contents. The row is no longer only this: §chat/timeline's inputs trigger sits at its
right end, and the row renders whenever any of streaming, workers or inputs has something:

```html
<p class="run-status">
  <!-- the row's one live dot, while anything works (§chat.transcript/streaming); never the trigger's -->
  <span class="live-dot" aria-hidden="true"></span>
  <button type="button" class="run-status-link" aria-expanded="false" aria-controls="session-pane"
          aria-label="2 of 5 subagents working · 18 ended: 16 stopped, 2 failed — show subagents"
          title="2 of 5 subagents working · 18 ended: 16 stopped, 2 failed — show subagents">
    <!-- the ring: working of the live ones, filled clockwise from 12 o'clock; empty while none works -->
    <svg class="workers-ring" viewBox="0 0 14 14" aria-hidden="true">
      <circle class="workers-ring-track" cx="7" cy="7" r="6" fill="none"></circle>
      <circle class="workers-ring-fill" cx="7" cy="7" r="6" fill="none" transform="rotate(-90 7 7)"
              style="stroke-dasharray: 37.7; stroke-dashoffset: 22.6"></circle>
    </svg>
    <!-- narrow form -->
    <span class="text-num run-status-narrow">2/5</span>
    <!-- wide form -->
    <span class="run-status-wide">2 of 5 subagents working</span>
    <span class="icon icon-sm" style="--icon: url(/icons/chevron-right.svg)" aria-hidden="true"></span>
  </button>
</p>
```

- **Words when there's room, a ring and a count when there isn't.** It follows the run-status
  row's two forms (§chat.transcript/streaming, switched at a 620px composer). It never carries a
  live dot: the row's one dot, before everything else in it, says work is in flight, whether the
  parent's turn or only its workers. What the trigger shows instead is a **ring meter**: a static
  14px ring, its arc in ink over a muted track, filled clockwise from 12 o'clock by the share of
  the session's **live** workers that are working now (2 of 5: two fifths), and **empty** while
  none works. A worker is live until it has ended: one that is done, failed or stopped (status
  `done`, `error`, `killed`) has ended; every other one — starting, running, stopping, waiting (an
  idle team member is one) or restored (settled, with no process, but not ended: it can be
  resumed, §app.worker-restore/restore) — is live for this count. The session's worker list keeps every worker it
  ever started, so the ended ones are left out of the figure and named in the tooltip instead.
  Wide, the ring, the words — "2 of 5 subagents working", "5 subagents" while none works, with 5
  the live ones — and the chevron; narrow, the ring and the count, "2/5" while any work, else the
  live ones, "5". When none is live but some have ended, the row stays so the pane is still one
  click away: "18 subagents, all ended" (one: "1 subagent, ended") wide, "18" narrow, the ring empty. The words are the same
  whether or not the parent's own turn runs. Ended workers are told in the accessible name and
  tooltip, after the words and a " · ": "18 ended: 16 stopped, 2 failed" — stopped, failed, then
  done, a kind at 0 left out — or, all ended, "18 subagents, all ended: 16 stopped, 2 failed".
  When the list doesn't name every ended worker (a live record lists at most 40, the live ones
  first), the note is the count alone, "18 ended", never a split that doesn't add up; no note
  when none has ended, or before this view has the session's worker list. With
  team members among the working ones the noun follows them — "2 of 5 team members working", or
  "3 of 5 workers working" for a mix — and the tooltip adds the split, "1 subagent · 2 team
  members", on its own line. A working worker is a team member when the session's teams list
  claims it or its own row in the `workers` message names its team, so once the list has any
  team, the members of a team created after it read as team members before the list catches up. Either way the words are the tooltip and the accessible name, and
  the button's name is its label, so nothing is read twice; the ring is `aria-hidden`. The words
  or count keep `.run-status`'s look (caption, ink-2). A muted chevron says "opens to the right",
  and hover fills the whole control with sunken and lifts the words to ink. It never becomes a
  primary or secondary button: it's a status you can open, and the composer already has its one
  primary. It never shrinks: squeezed, its words used to run into the alignment chip beside it.
- **Size.** 36px drawn with an `--r-md` fill, a 44px hit area (a `::after` 4px above and below),
  and a net 20px of layout, so the composer doesn't jump whether this row stands alone or rides
  beside the Working state. In the row its inline padding and its offset left of where it would
  start are the row's gap — 8px wide, 6px narrow, where its parts also sit 4px apart — so its ring
  sits one gap after the row's dot, as the Working state's icon does.
- **The count changes in place.** The accessible name, which is also the tooltip, is the words
  plus the ended note and what the control does: "2 of 5 subagents working · 18 ended: 16
  stopped, 2 failed — show subagents" ("— show workers" once team members are among the working); with one team behind the count, the tooltip adds "Team · {name}"
  on another line. A watched session with no pane to open shows the same thing as plain text: the
  ring and the words wide; the ring and count narrow, the words visually hidden.

| State | Renders |
|---|---|
| Parent turn running (or Stopping, a rare state, a compaction), ≥ 1 working | The run status (§chat/transcript) after the row's one dot, **and** this trigger beside it, with no dot of its own: the ring at 2 of 5, "2 of 5 subagents working" wide, "2/5" narrow; labelled "2 of 5 subagents working — show subagents". This is how the pane is one click away mid-turn |
| Idle, 0 workers ever | No row, no trigger. `/agents` still opens the pane, which says so |
| Idle, ≥ 1 working | The row's one dot, then the trigger: the ring at 2 of 5, "2 of 5 subagents working" wide, "2/5" narrow; labelled "2 of 5 subagents working — show subagents" (with ended ones: "2 of 5 subagents working · 18 ended: 16 stopped, 2 failed — show subagents") |
| Idle, none working, ≥ 1 live | The trigger, **no dot in the row**: the empty ring, "5 subagents" wide, "5" narrow (5 live, ended ones left out); labelled "5 subagents — show subagents" (with ended ones: "5 subagents · 18 ended: 16 stopped, 2 failed — show subagents"). The per-worker counts and the Σ are what it's for, and they outlive the work |
| Idle, none live, ≥ 1 ended | The trigger, no dot: the empty ring, "18 subagents, all ended" wide, "18" narrow; labelled "18 subagents, all ended: 16 stopped, 2 failed — show subagents" |
| Hover · active | Sunken fill, ink words or count, icons to ink · active also moves 1px down, like `.button` |
| Focus-visible | The 2px accent ring, at `--r-md` |
| Pane open | `aria-expanded="true"`. **No pressed styling**: the open pane beside it is the state, and a tinted trigger would be one more accent-adjacent thing in a composer that has Send. Clicking again closes the pane |

The pane doesn't need the trigger to stay open: it survives a turn starting or ending. While the
parent runs, the trigger stays in the row beside its run status, so watching the workers mid-turn
is one click rather than a wait for the turn to settle.

Opening a chat shows the settled trigger from the view's first frame, with the count the session
list has for it (its live record's worker total, which still counts ended workers, with no ended
note) whenever the chat's socket hasn't said otherwise: the socket's live count and ended note
show while its latest `workers` message since the `hello` lists any, or when the list counts
none; a `workers` message listing none never takes a count the list has down to nothing. The
socket's first list can lower that figure once, to the live ones. The ended count is the
message's total less the live ones it lists. The `hello` alone changes nothing on the trigger —
its runtime's first `workers` can come well after it, or not at all while the runtime has no live
record yet, or list none while its extension is still restoring its workers — so the row never
blinks off and back at the `hello`. A working trigger (a filled arc) comes only from this chat's
own `workers` messages, and it never draws more working than its figure: a figure below the
working count reads as the working count. A watched session's trigger reads the same list count
until its insight lands, then the live ones and the ended note from the insight's worker list and
worker total.

## §app.subagents-pane/shell-a-third-column — Shell: a third column

```html
<div class="app" data-view="session">
  <aside class="app-sidebar" aria-label="Sessions">…§app/session-list…</aside>
  <main class="app-main">…§chat/transcript head, thread, composer…</main>
  <aside class="app-subagents" id="session-pane" aria-label="Session detail">
    <header class="subagents-head">
      <h2 class="subagents-title">Session detail</h2>
      <span class="chip chip-count">2 working</span>            <!-- omitted at 0 -->
      <button type="button" class="chip chip-count subagents-usage" aria-label="53.2k tokens — show usage"
              title="41.9k in · 11.3k out · 402k cache read · 61.8k cache write · $0.72">53.2k tokens</button>
      <button class="button button-icon button-ghost subagents-close" aria-label="Close session detail">
        <span class="icon" style="--icon: url(/icons/chevron-right.svg)" aria-hidden="true"></span>
      </button>
    </header>
    <div class="subagents-body">
      <ul class="subagents-list" aria-label="Subagents">…rows…</ul>
      <div class="subagents-view">…head + transcript, or an empty state…</div>
    </div>
  </aside>
</div>
```

The aside is a direct child of `.app`, after `.app-main`, and it's **mounted only while open**.
The grid keys off its presence (`.app:has(> .app-subagents)`), so nothing else has to change
state. Changing route closes it, with two exceptions: opened from the Agents board
(§app.insights/team-cards), it stays beside the board across `#/agents` ⇄ `#/agents/{teamKey}`, and
leaving the page closes it; opened from a row of a project's Sessions tab
(§app.project-overseer/sessions-list), it stays beside the project page while that tab shows, and
leaving the page or the tab closes it. There the pane sits beside the list rather than a session. The shell is the window, so, like §app/shell, the bands are `@media`:

| Window | The pane | Session pane (`.app-main`) |
|---|---|---|
| ≥ 1280 | A column: `--sidebar-width` · `minmax(--main-min, 1fr)` · `--subagents-width`. It pushes | Keeps at least `--main-min` (440px) |
| 768–1279 | A drawer over `.app-main`, anchored right, full height, `--shadow-2` and a left border. Width `min(--subagents-width, 100% − --sidebar-width − --space-8)` | Stays put underneath. The sidebar and at least a 64px strip of the thread stay visible |
| < 768 | Full screen over the session view | Hidden beneath, unchanged |

- **What wins when space is tight: the thread.** `--subagents-width` is `clamp(520px, 40vw,
  880px)`. 320 + 440 + 520 = 1280, so the column exists only where the session pane keeps its
  440px floor. Below that, the pane gives up its column and becomes a drawer, rather than
  squeezing the conversation the user is in.
- **The drawer is not modal.** No scrim, no focus trap, and the visible strip of the thread
  still scrolls. It's a second view of the same session, not a question.
- **Grounds.** The pane head and the list sit on surface, like the sidebar. The transcript
  view sits on paper, like the session's own transcript. That makes the nesting read as
  "a session inside a session".

## §app.subagents-pane/head — Head

`.subagents-head` matches `.session-head`: 56px, surface, a bottom border, so the two heads read
as one band across the window. The title, "Session detail", is `heading-s`. The count chip is
the neutral §app/insights aggregate, `{n} working`, with no dot and no pulse, left out at 0. Close
is a ghost icon button pushed right, `aria-label="Close session detail"`. Its chevron points
right: it sends the pane back the way it came.

**The token Σ** sits beside the working count as a second neutral chip, `{n} tokens` in mono
(`.subagents-usage`), left out when nothing has been spent. It is the **session's** spend, the
same figure the Usage tab headlines (§app.subagents-pane/tabs), read from the usage ledger
(§app.insights/usage-ledger, `GET /api/usage/session`): every call the session made, on every
branch, retries and housekeeping included, the side calls made for it, and every worker under it
at any depth. **Until that answer has loaded the chip is left out**, so it never shows one figure
and then another. A server restart changes nothing about it: the ledger is on disk. The headline is
input + output, the §chat/context-window token format. Everything the headline hides
is in the `title`: `{in} in · {out} out · {cacheRead} cache read · {cacheWrite} cache write` and
the cost at API prices (`$0.72`, `<$0.01`). **The chip is a button**: it opens the Usage tab, and its
accessible name says so ("53.2k tokens — show usage"). Under 520px of pane the chip goes and the
working count stays: one answers whether anything is happening, the other only how much it cost;
the Usage tab stays one tap away in the strip.

## §app.subagents-pane/tabs — Tabs, and what the Session and Usage tabs hold

The pane is Session detail: a head, the remote controls row (§app.shell/remote-session-chips), a
tab strip, and one tab's panel, which scrolls on its own. The tabs, in this order: **Session ·
Timeline · Agents · Usage · Time Spent · Context · Spec · Gallery** (`.tabs.session-tabs`, `role="tablist"`, one
`role="tabpanel"`; roving `tabindex`, Left/Right wrapping, Home/End). These eight are always in the strip,
empty or not. The tabs extensions add for this session come after them (§app.extensions/session-tab), each
joining at the end, so the strip never shifts under the reader.

- **Which tab opens.** Every door names its own tab (the head's Session details button, the
  remote chip, and the Session details button and ⋯ item of an Agents board or project Sessions
  tab row: Session; that ⋯'s Open Subagents and `#/agents/{teamKey}` links: Agents; the composer's subagents row: Agents; the Timeline doors,
  §chat.timeline/opening-it; the head's token chip: Usage). The pane keeps the chosen tab per
  session path, in memory only. With none kept, it opens on Agents when a worker is working at
  open, else on Session, settled once at open so the tab never moves when the last worker
  finishes. Usage, Time Spent, Context, Spec and an extension's tab are never the default. A kept tab the strip
  doesn't have opens as if none were kept; one kept on the tab's old name, Explain, opens on Gallery, and one kept on Sharing opens as if none were kept.
- **The strip never wraps** (§app.subagents-pane/tab-strip).
- **Session** is what the session is, in this order: Path (with Copy Session Path and Copy Resume
  Command), Repository, Worktrees (§chat.worktrees/pane), Background jobs while it has any
  (§app.background-jobs/pane), Identity, Compactions, Changes, Memory
  (§app.subagents-pane/memory-outline), and Sharing (§app.session-share/sheet) last.
  The session's actions sit at the right end of the Path heading row, so they add no row of their
  own and the path wraps below them at full width: Move into group (a small square folder icon,
  named "Move into group", opening the group menu anchored to it) and, for web sessions only, to
  its right Archive (a small square red trash icon named "Archive Session"; on an archived session
  the same square, not red, with the undo icon, named "Unarchive Session"; on a scratch session the
  red trash is named "Delete Scratch Session" and deletes it at once, §app.session-list/scratch).
  Neither has words; each
  is named by its `aria-label` and `title`, and each keeps a 44px touch target. Nothing that loads
  sits above them, so they don't move under a reader about to press one. Repository and Worktrees
  load after the rest, so each holds a placeholder the common case's size:
  Repository's is a clean repository's layout (its root, three facts, a two-line last commit and
  the Read line), and Worktrees' is as tall as its empty line; uncommitted changes, and each
  tracked worktree, still add their height when they land.
- **Usage** is what the session has spent, from the usage ledger (§app.insights/usage-ledger,
  `GET /api/usage/session`, polled while the tab shows). First the headline,
  `{n} tokens in and out · $x · {p}% from cache` (input + output; cache in its `title`; dollars at API prices,
  subscriptions included; the cache hit rate, below, left out when the session reported no cache use). Under it, when the session's own conversation re-sent its history, the
  re-sent line (§app.insights/usage-resend-display). Then a table with one row per model × origin, the main thread first and
  then the biggest spender: Model · Where (Main thread, Side calls, Subagents) · New input · Out ·
  Cache reads · Hit rate · Cost, with a **Main thread Σ** footer. New input (uncached input plus
  cache writes, its `title` the split) replaces In and Cache write, as on the Costs tab
  (§app.insights/cost-history). The **cache hit rate** is the
  share of input tokens read from cache: cache read ÷ (input + cache read + cache write), output
  left out, in whole percent (`<1%` and `>99%` at the edges, never a rounded `0%` or `100%` that
  isn't exact). A row with no cache read or write shows `—`, its `title` "No cache use reported
  for this model."; such rows still count their input in the headline's and Σ's rates. Each model
  row opens to **Where {model}'s cost went** as the Costs tab's By model rows do, staying open
  through the tab's polls while listed (the Σ footer doesn't open); in a table that scrolls
  sideways the breakdown keeps to the pane's visible width. Every branch counts, retries
  and housekeeping included; a fork counts only its own calls. Then this session's workers:
  `{n} subagents · {w} working`. Under 400px of pane the table stacks, one block per row: Model and
  Where on its first line, each count labelled under it; an open row's breakdown spans the block,
  its legend one part per line. Before anything is spent the tab says
  "Nothing spent in this session yet." (the worker count still shows when there are workers);
  while the first load is out it shows a placeholder, never that line.
- **Spec** follows the promises this session and its workers read, changed and checked, naming who
  did what (§app.subagents-pane/spec-tab). A worker's tab never takes in its parent's work. A remote
  session or one this host can't read says so rather than showing zero.
- **Sharing** is the Session tab's last section, after Memory (§app.session-share/sheet); its read
  and its live viewing count are that claim's.
- **Context** is what fills this chat's context window (§app.subagents-pane/context-tab).
- **Time Spent** is §app.message-labels/time-spent-tab, **Timeline** §chat/timeline, **Agents** the list and transcript below, and **Gallery** lists what was
  shown or made in the chat, by kind, each with its way back to its place in the chat (§app.subagents-pane/gallery-tab). Which skills the chat has read is Context's Skills offered; which it and its workers opened, Context's Everyone.

## §app.subagents-pane/tab-strip — The tab strip never wraps

In a narrow pane the tabs tighten, then the strip scrolls sideways,
and the selected tab is scrolled into view (to the nearest edge) when the pane opens and whenever
the tab changes, so a tab a door opened is never off-screen at 375px. An edge with tabs past it
fades to show there are more: the right while tabs run past it, the left once scrolled from the
start, and neither when all the tabs fit. The fade is every tab strip's own, with no script of the
pane's (§design/deviations): drawn from the strip's own scroll where the browser can, and in a
browser that can't (Firefox) from one shared script that marks which edges have tabs past them, so
it fades the same, and only then, everywhere.

## §app.subagents-pane/spec-tab — The Spec tab: how this session used and updated the spec

Session detail's **Spec** tab (§app.subagents-pane/tabs) follows promises, not counts of calls.
In Lookbook design B each row shows a copyable full § id, title (or **Title unavailable**) and
status. Count rows. Draft and review cards come first, then reads and unsuccessful lookups.
Search matches start collapsed unless they're all there is. Expand for the history and what still
needs checking. A later read never hides a change.

- **Whose work.** Cover the chat's whole saved active branch and the workers linked there, not a
  period or just the first edit. Name each actor on their own events in recorded order. A missing
  worker leaves a gap. A worker's tab omits its parent, siblings and inherited conversation.
  In a shared checkout count only the declarations or records an actor demonstrably changed, not
  failed, cancelled or competing writes. The writer can attest to an exact change, even by shell,
  when recording the reason.
- **Where.** Group by project and worktree when there's more than one. Resolve each activity in its
  own allowed root (§app.spec-lookup/spec-tool), by canonical § id, never by title or filename.
  The same id in two worktrees has two independent histories, even in one project. In one worktree
  repeated reads share a row; different drafts of that promise keep separate changes, comparisons
  and reviews within it. Where the source can't be resolved, keep the known id and say what's
  missing rather than borrowing another project's promise. Link to the current promise only when
  it exists in that project on the right host. **Also in** opens and focuses the same § in another
  worktree of that project, never an identically named promise in a different project.
- **Reads.** The coding spec tool's saved answers distinguish an explicitly requested passage from
  one supplied in the frame. A title alone is a match, never a read. A clipped passage stays
  **Partial** unless that actor received the contiguous continuation of that version in that root
  and draft. Valid empty answers, including a completed `where` with zero matches and exit 1, and
  plain no-spec answers are not missing history, failures or proof of a read. A damaged page or
  malformed match is unreadable, not an empty answer (§app.organizations/project-spec-activity).
  A reference or command alone proves
  neither success nor delivery.
- **Missing activity** warns of missing or unreadable evidence, including a lookup without a
  matching saved result, even in a batch. A later success never erases a real gap.
- **Unverified lookups** with a saved result that cannot establish delivery, including commands
  sharing a result, are not missing and do not count as reads. One expandable line counts distinct
  workers, distinguishing the chat. Open it for the actors and why the lookups don't count.
- **Failed attempts** stay visible separately in short notes by actor and kind, including failed
  lookups and draft edits. Count attempts, not distinct messages. Later success neither hides a
  failure nor proves it was a retry. Show the notes even without a confirmed promise. Reopening
  applies the same distinctions to saved evidence without rewriting it, exposing raw commands,
  paths or results, or changing Project Spec counts.
- **What changed.** Compare each promise with its own draft baseline. Show the old and proposed
  wording together with deletions and additions marked in **Changes**, or either alone in **Before**
  and **After**. Distinguish a new promise, a rewrite, a removal, a revert and a change to details
  alone. **Updating** marks work in progress and clears on failure, cancellation or revert.
  **Wording updated** requires changed text, even in a draft, never just a record change or an
  attempted edit. Show when it changed; don't infer time or order from today's files.
- **Why.** Show the author or spec writer's stated reason for this version separately from the
  change itself. An addition can document existing behaviour; a rewrite can correct stale wording.
  Without a reason for that promise, show the change without assigning a motive. Neither a draft's
  overall purpose nor overlap with changed code settles why a particular promise changed.

**Finishing review.** With Spec on, the chat or its writer compares affected promises with what
was built before landing; the review tool (`spec_review`) is listed only then
(§app.spec-lookup/spec-tool). Update only approved changes and differences shown on the card
(§tools.spec-agreed/differences-card). Flag pre-existing stale wording and ask
before rewriting. Bring any shortfall against agreed behaviour to the user for a decision, never
silently weaken the promise. A changed file alone doesn't prove stale wording.

Save each completed review's finding against the promise's words, record and relevant implementation
content. **Checked** requires a current **Reviewed update** or **No wording change needed** finding;
unchanged words alone never say that. Stale wording and an implementation shortfall both need a
decision. If the promise or its implementation differs, even in code alone, or the comparison can't
be repeated, show **Needs checking** and keep the earlier finding in history. An agreement or a
landing verification note isn't that review.

**Draft**, **Checked** and **Landed** are separate facts. Distinguish pending, conflicting and
already-current work. **Landed** takes a successful queue landing for the session whose tab is
open and the same worktree, with that run's proof for the draft, § and exact baseline and proposal
(§app.merge-queue/run). This can cover a worker's change without attributing the landing to the
worker. A code landing, a missing draft or matching current text alone doesn't suffice. An unlinked
landing is unknown; an unreadable history says it wasn't read. This review adds
no landing gate and promotes nothing by itself.

**Reopening.** Keep changes, reasons and reviews in active-branch session state (§app.harness/state)
for the session's lifetime, even after draft cleanup. Show known ids and report missing drafts,
wording or history. Backfill only from surviving evidence, never today's wording. Empty sessions,
failed or cut reads and skipped specs never look complete. Outside a project show activity unlinked.

**Reading the tab.** Read local details on opening, on **Refresh** and on relevant changes while
visible (including a rewind or worker finishing), not on every insight poll. Fetch wording only for
expanded rows, never in light transcript rows. Refresh keeps those rows open and rereads them.
Opening the tab writes nothing. A remote session isn't requested; a missing or unreadable session
or one on another host says **Not read** with its reason, never 0. The first load shows a skeleton;
a failed request gives its reason and **Try Again**. The tab doesn't expose conversation text, raw
tool output, local session ids or absolute checkout paths. Relative references in the wording stay.
The tab and its saved draft evidence are never served on a public share.

## §app.subagents-pane/gallery-tab — The Gallery tab: everything shown or made in the chat

The Gallery tab lists the chat's images, drawings, Lookbook designs, tours, explanations, documents
and links in one scrolling list, by kind, and every item leads back to its place in the conversation.

**Sections**, in this order, each a heading with its count that folds and unfolds: **Lookbook**
(§chat.design-mode/gallery), **Images**, **Drawings**, **Tours**, **Explanations**, **Files**,
**Links**. A section with nothing in it isn't drawn. Inside a section the newest item is first. A folded
section stays folded for that chat while the page is open.

- **Images** is a grid of square thumbnails: every picture you sent, every picture a tool returned,
  and every image named by its path that is still on disk (§chat.images/path-attachments). Under each:
  where it came from ("You", or the tool and the file's name when there is one; for an image named in a
  reply, a report or someone else's message, that) and its time.
- **Drawings** is one row per drawing in the chat's replies and on its alignments: its kind's icon, its
  title (its kind's name when it has none), where it sits ("In a reply", "On Alignment al_2") and its
  time. It is a titled row, never a small picture of the drawing. An alignment's drawings are listed
  once, from its newest version.
- **Tours** is one row per tour, with its title and step count, at its newest card
  (§app.tours/one-card).
- **Explanations** is one row per /explain page of this session, with its topic, summary, time and
  model; one that failed or was interrupted says so and opens nothing. Every session's are on the
  Explanations page (§app.insights/explanations-page).
- **Files** holds documents only: PDFs, office files, spreadsheets, CSV, audio and video the agent read
  or wrote; Markdown, text and HTML documents it wrote, never one it only read; and documents of any of
  these kinds you named in a message. Source code and settings files are never listed (Review Changes
  shows code the chat changed). An edit counts as Written, and a read, write or edit counts only when it
  succeeded. A row shows the file's name, its folder, when it was last used and every way the chat used
  it: "Written", "Read", "Named by you", each with "×2" when more than once.
- **Links** is one row per web address the agent read, with any of the tools that open one page by its
  address (Sova's own and the coding agents'), with the address, the time of its newest read and "×2"
  when it was read more than once. A long address is listed like any other. A read that failed isn't
  listed.

**Pressing.** Every item has **Show in Chat**, always visible, never only on hover. Pressing the item
itself opens it where there is something to open: an image in the image viewer, which steps through
all of the Gallery's images (§chat.images/lightbox); a design full size; an explanation's page; a text
document in the reading window (§chat.transcript/gallery-open-file); a link in a new browser tab.
Where there is nothing to open (a drawing, a tour, a document of another kind), pressing the item is
the same as Show in Chat. A document that doesn't open here has **Copy Path** too.

**Show in Chat** brings the item itself into view, tinted for a moment, by the Timeline's jump
(§chat.timeline/jumping): that very drawing in a reply that holds several, the tool step that returned
a picture, a tour's card, an alignment's full card, the Lookbook card a design or page asset belongs
to. Below the column band (1280) the pane closes
first. Only an item that isn't in the conversation on screen gets the jump's "isn't in the transcript"
line.

**The same thing twice.** The same picture shows once, marked "×3" for three appearances, and leads to
its newest one. Same means the same picture, never the same file name: a screenshot overwritten
between two reads shows as two tiles. A picture the chat only names by its path has no kept content to
compare, so it goes by its path: named several times it is one tile, with its count, at its newest
appearance, and it is never taken for a picture kept in the chat, even one of the same name. A document,
a link and a tour are each listed once, at their newest use.

**Live and long chats.** The sections follow the chat's saved messages: in a running chat they change
about a second after each reply or tool finishes, never while a reply is being written, and a section
appears with its first item. Behind another tab or in a hidden window nothing is read, and coming back
brings what was missed. After a
rewind, what was in the messages taken back is gone from the list. A section with more than 12 items
shows its newest 12 and **Show All {n}**. Thumbnails load as they scroll into view, and the tab reads
the chat through the pane's one read (§app.subagents-pane/session-rows), so opening it costs no more
than opening the Timeline.

**Empty.** With nothing in any section, the whole tab holds one message: "0 images, drawings or files
in this chat yet." and "They show up here as you and the agent add them." It isn't shown before the
first read has landed. When that read fails, the tab says it couldn't read the chat, and why.

**This chat only.** What a worker read or made isn't listed. In a chat with workers, a line at the foot
of the tab says their pictures and drawings are in each worker's transcript, on the Agents tab.

**Not listed:** source code the agent read or edited, web searches, an image whose file is gone and
that was never kept in the chat, and alignments themselves (the Timeline lists them).

**On a phone** the tab is one column with thumbnails 3 across, and rows and their controls keep a 44px
touch target.

**Other chats.** A chat running in a terminal, or held on another computer, shows the same sections; its
files never open here when they are on another computer (§chat.transcript/gallery-open-file). One held on
a computer with an older Sova shows what that computer can say: its files, links, Lookbook and
explanations, and image tiles with no picture that still lead to their place in the chat; its Lookbook
items have no Show in Chat (§chat.design-mode/gallery).

## §app.subagents-pane/session-rows — The Session, Timeline and Gallery tabs read only the new rows

The Session, Timeline and Gallery tabs draw from the pane's own copy of the chat's rows, read from its saved
file as light rows (`GET /api/transcript?view=light`), never from the open thread. The pane reads it
when it opens and again after each change to the file (a reply's end in a hosted chat, an append in
a watched one) and after a rewind.

- **Only the new rows.** After the first read the pane asks only for the rows after the last one it
  holds (`after=<row id>`, with `set=<row set>`, the row set its copy came from), and adds them to
  its copy: a reply costs the pane its new rows, never the whole branch again.
- **The whole branch when earlier rows changed.** When the server's rows were built again since
  that copy (a rewind, a fork, or a fact that makes earlier rows read differently: a connected tool
  server's list renaming earlier tool rows, a new alignment document, a shell command stopped or
  timed), or the row the pane names isn't on the branch, the answer is the whole branch (`whole:
  true`) and the pane replaces its copy with it. A row the pane already holds never reads
  differently from the same row in a whole answer.
- **What a light row says for the Gallery.** A light row still carries no picture and no reply text, but
  it names what the Gallery lists (§app.subagents-pane/gallery-tab): a reply's drawings in order, each
  by kind and title; for each picture a short key of its content, the same for identical pictures;
  a tour's title and step count; the run a Lookbook card stands for; and the path or web address a call that uses a file or opens a link
  names, long ones included. A picture itself is fetched one at a time, by its row and its place in
  it (`GET /api/transcript/image`), only when its tile scrolls into view or the viewer shows it; it is
  read under the same rules as the transcript it belongs to, and the browser keeps it. A row that isn't
  on the branch, or has no such picture, is a 404, and only raster pictures are sent, never an SVG or a
  page.
- **While the Gallery is on screen** the pane also reads the new rows during a run, about a second after
  a reply or a tool finishes, those that finish together in one read. The other tabs wait for the run
  to end.
- **One read at a time.** A change that comes while a read is on its way is read once, after it,
  never as a second read at once; closing the pane stops the read in flight.
- **Older servers and pages.** A server that predates the ask answers the whole branch, which the
  pane takes as a whole replacement; a page that doesn't ask gets the whole branch, as before.
  Nothing on screen differs between the two. Rows from a server that predates the Gallery's facts lack
  them, and the Gallery lists what it can (§app.subagents-pane/gallery-tab).

## §app.subagents-pane/time-spent — Time Spent: what the tab shows

Time Spent says how long you have been with this session and how long its agent has worked. It is
the session pane's Time Spent tab (§app.subagents-pane/tabs), and one session's figures appear
nowhere else: not in the chat head, and not beside a message. The Agents page's Time Spent tab
(§app.insights/time-tab) sums every session's on this computer, by day and by project. Every session has it: one chatting here, one watched
from a TUI, an archived one, and one on another computer. How the seconds are counted is
§app.subagents-pane/time-spent-counting; where they are kept is §app.subagents-pane/time-spent-record.

- **A tab of its own.** The figures fill the Time Spent tab from its top, with no fold and no heading
  over them, and the Session tab has no Time Spent section. Your Messages sits between the breakdown
  and Alignments (§app.message-labels/time-spent-tab).
- **The two figures.** At the top, **You** and **Agent**, each a plain duration in whole seconds, and
  one word: **Counting** while this page is counting this session, else **Paused**. While the pane
  is open on the Time Spent tab, You ticks every second that the word says Counting, and Agent takes
  in a turn still running. With the pane closed or on another tab, nothing ticks on screen, and the
  time still counts.
- **The breakdown.** It follows the figures directly, with no heading, its rows in this order: Reading,
  Typing, Dictating, Scrolling, Reviewing Changes, Reviewing Screenshots, Viewing Tours, Other. The rows add up to You, to the second. A row
  with no time doesn't show. Reading expands on click into Main Thread, Alignments and Workers, with no
  "Reading" prefix, which add up to Reading; one of those with no time doesn't show either. Main Thread
  is the session's main chat, and a folded alignment line counts there. While Your Messages shows,
  Reviewing Screenshots opens to what followed it: Followed By Reworking, Followed By Specifying,
  Followed By Directing and Followed By Anything Else (§app.message-labels/time-spent-tab). A row
  opened stays open through every tick and read while the tab shows.
- **Alignments.** A list under that heading, one line per alignment document (§chat.alignment/document)
  and not one per revision, so a document's revisions share one line. No documents, no list. A line
  gives the document's title and three figures:
  - **On screen:** the counted seconds any card of that document, of any revision, or its full report
    view had its content visible. An alignment collapsed to its one-line row doesn't count. A
    viewer open over the chat, an image open full size included, pauses this figure. It overlaps the
    breakdown: a card on screen while you type grows this figure and the second counts as
    Typing, so these figures don't add up to You. It says on screen, never read.
  - **To read:** the estimated reading time of the newest revision's text, at the idle cutoff's pace
    of about 250 words a minute (§app.subagents-pane/time-spent-counting).
  - **First shown to decided:** from when a card of that document was first on screen, by the record
    of the computer hosting the session (§app.subagents-pane/time-spent-record), to the revision where
    its last open question became decided. It includes time away, so it may be hours. A document with
    a question still open, with no questions, or with no first-shown moment in that record (one only
    seen before Time Spent reached that computer) shows none.
- **Plain numbers.** A figure's emphasis follows its place on the tab, never its size or value:
  the main times read brighter, labels and detail quieter. Nothing is flagged or commented on, and You
  and Agent are not compared.
- **Not Recording.** When the computer hosting the session refuses the recording or is too old to
  accept it, the word reads **Not Recording** in place of Counting or Paused and You doesn't tick. A
  figure from before stays only under that word, never under Counting or Paused. The word goes back
  once that computer accepts the recording. Nothing else says Not Recording: a brief network failure
  changes no word (§app.subagents-pane/time-spent-record).
- **Older sessions.** A session from before Time Spent reached the computer hosting it starts You and
  its on-screen figures from zero, with no sentence on screen about it. Agent still covers its whole length, and so may be far ahead of You.
- **Before the first read.** While its first read is out the tab shows a placeholder of about its
  usual height, never a zero.
- **Stated limits.** You can step back on screen when another device wins a moment; the record is
  right. A session deleted under an open pane can flip its word between Not Recording and Counting.
- **Quiet.** The ticking announces nothing to assistive technology (§app.subagents-pane/accessibility).
- **Not in this version.** An attention track on the Timeline tab, times
  per question, warnings, and a clear action. Nothing here asks "are you still there?" and nothing
  here tells the agent.

## §app.subagents-pane/time-spent-counting — Time Spent: when a second counts, and for what

You counts a second only when you are really at this session, and every counted second goes to
exactly one row.

- **When it counts.** While the page is visible and you have been active within the idle cutoff,
  **even when another window has focus**: a visible page keeps counting until the cutoff. Hiding the
  tab stops it at once. A screen going off stops it at once wherever the browser then reports the
  page hidden; where it doesn't, the idle cutoff stops it. Any touch, click, scroll or key, or the
  mouse moving over the page, resumes it at once, with no prompt, and puts off the cutoff.
- **The idle cutoff.** 60 seconds, plus the time the words in view take at about 250 words a minute,
  never above 3 minutes, and worked out again as the view changes. So a screenful of 500 words or
  more gets the whole 3 minutes. Text inside a closed disclosure isn't words in view.
- **Dictating holds it.** While voice input records, the idle cutoff doesn't stop the count, though
  no key is pressed. Hiding the page ends the recording (§chat.voice/mobile-lifecycle) and the count
  with it. The recording holds the count, and your newest real input still names the pane (Split view,
  below): the recording's pane gets Dictating while it is the named pane; once a wheel names another
  pane, that pane gets its own row (Scrolling, then Reading and so on) and never Dictating.
- **One row per second.** The first of these that is true names the second, so the rows always add up
  to You:
  1. Voice input is recording in the pane that counts: **Dictating**.
  2. You are typing in any input in the pane that counts: **Typing**.
  3. You scrolled in the pane that counts in about the last 1.5 seconds: **Scrolling**.
  4. A foreground view is open: the changes viewer (§chat.changes/viewer), **Reviewing Changes**; an
     image open full size in the viewer, any image and not only a screenshot, **Reviewing Screenshots**;
     a tour (§app/tours), **Viewing Tours**; an alignment's full report view, **Alignments** under
     Reading. The image viewer's time goes to the pane that was counting when it opened, normally the
     one whose image was pressed. A small image preview in the chat isn't the viewer: it stays Main
     Thread.
  5. Transcript rows are on screen: what fills the largest share of the screen names it. Alignment
     cards with their content visible, **Alignments** under Reading; a worker's transcript in the
     Agents tab or in a pane opened from the Agents board, **Workers** under Reading; any other row, an
     alignment collapsed to its one-line row and a revision folded to its one line included, **Main
     Thread** under Reading. A linked session in the Agents tab (§mesh.links/agents-pane) counts with
     the chat's rows, not as Workers. A tie goes to the alignment; a tie between a worker's transcript
     and the chat goes to the worker.
  6. **Other**.
- **A pane over the chat.** Where the pane is drawn over the chat (§app.subagents-pane/shell-a-third-column),
  the rows it covers are left out of the area, the words in view and on-screen time. With no worker open the
  pane's own content has no share, so the sliver of chat left showing counts as Main Thread, whatever
  you are reading in the pane. That is a stated limit.
- **It keeps up.** The row changes within about 2 seconds of the activity changing, so type, read,
  type shows as Typing, Reading, Typing.
- **Only your own scrolling.** The chat following new text is neither Scrolling nor activity: it
  doesn't resume a stopped count or put off the cutoff.
- **Split view.** Only one pane counts at a time (§workspace.groups/a-pane), named by your newest real
  input of any kind: a key names the pane holding the keyboard; a pointer move, wheel or touch names
  the pane under it. So wheeling over one pane while the keyboard sits in another's composer counts
  Scrolling for the pane under the wheel and nothing for the other, and typing in one pane's composer
  with the mouse resting over another counts Typing for the pane being typed in. A menu or dialog
  counts for the session it opened over.
- **Workers.** Reading a worker in the parent's Agents tab (§app.subagents-pane/transcript-view), or in
  a pane opened from the Agents board, is Workers under Reading on the parent. A worker opened as its own
  page has its own clock, not added to the parent's. With a session's pane open beside the Agents
  board, the board's own activity counts on that session. The project page, Settings and the overview
  count for nothing.
- **One clock per computer.** Devices reporting the same moment to one computer count it once, for the
  session and row of whichever had the newest real input: a phone on one session and a desktop on
  another add one second between them, not two, and the rows still add up to You. That computer's
  own time decides what is the same moment, so a device with a wrong clock changes nothing.
- **Computers count apart.** Each computer counts only its own sessions, and time at two computers at
  once counts on both. No total across computers exists for that to come out wrong in.
- **Agent.** The time the main thread's turns took, over the session's whole active branch. A worker's
  own time isn't added. It is the same however little of a long chat the page has loaded. A forked
  session's Agent covers its own active branch.

## §app.subagents-pane/time-spent-record — Time Spent: what is kept, and where

- **A moment-by-moment record.** The computer hosting the session keeps a record of what was counted
  moment by moment, and the tab's figures are its sums. So a session on another computer shows the
  same You from any device.
- **Until the session is deleted.** Archiving keeps it. Deleting the session removes it, however the
  session is deleted, Clean Up included (§app.session-list/archive-cleanup); only its hours by day,
  project folder and activity stay, with no name or text, in the Agents page's Time Spent totals
  (§app.insights/time-tab-your-time). Nothing else clears it.
- **Always on.** Settings has no switch for it. Message labels have a switch of their own
  (§app.message-labels/labelling), which never stops this record.
- **Beside the session, never in it.** The record is never written to the session's file, so a session
  open in a TUI is recorded too and its file stays untouched. The agent never sees it and it adds
  nothing to the context window (§app.subagents-pane/context-tab).
- **What a crash costs.** A page reports about every 15 seconds and whenever it is hidden or left, so
  with the network up a crash loses at most about 15 seconds.
- **A brief network failure.** It changes no word and doesn't read as Not Recording. The page keeps what
  it has not reported and sends it when it can. What it keeps is bounded, so a long outage drops the
  oldest first.
- **A resend counts once.** A resend with the same slice id counts once, and a late new report keeps
  its seconds. The one exception: the computer forgets its slice ids when its server restarts, so a
  report whose answer a restart lost can count again, its whole run.
- **A page can't inflate You.** A page's runs can sit at most 300 seconds ahead of the computer's own
  time, and seconds past that are dropped. So a report delayed by more than that can lose seconds.
- **A fork.** A forked session starts its record from zero; nothing carries over from the session it
  came from.
- **Share pages.** A public share page (§app.session-share/page) counts no time and shows none.
- **Another computer's access.** Recording and reading ask only for the `sessions` grant
  (§mesh.peers/grants): a computer that gives you that much records your time; one that gives less
  refuses it, which reads Not Recording (§app.subagents-pane/time-spent).
- **A row it doesn't know.** A computer that has this code reads a row it doesn't know as Other and
  counts the rest of the report.
- **Scripts.** Reading a session's record is in the catalogue (§app.commands/catalogue) as a look;
  recording isn't. Being listed doesn't open it to agents.

## §app.subagents-pane/memory-outline — Memory in the Session tab

The Session tab ends in a read-only **Memory** section, after Changes, holding the lines the model
sees now (`GET /api/memory?path=…`, §chat.memory/status), oldest first. It shows while the chat's
memory is on, or off with lines kept from when it was on; a session with neither has no section.
It is read when the tab opens, when the section is opened, and every 10 seconds while it is open
and memory is on. Nothing in it changes memory.

- **The heading** is a disclosure, folded at first: "Memory", then its type (", off" after it
  while memory is off), its line count and the view's size against the chat's ("UniiChat · 312
  lines · 96 KB of 128 KB").
- **States.** Off: "Memory is off, so the model sees the whole chat. These lines are kept for
  when it's back on." (in a chat on an Antigravity model: "Not in Antigravity chats: memory
  rewrites what the model is sent, and agy keeps the conversation itself.") Preparing: "Preparing memory: 120 of 480 messages. Until it's ready the
  model sees the chat as usual." Zoomable compaction with no compaction yet: "{n} messages
  summarized so far. Nothing has compacted yet, so the model sees the chat as usual." No messages
  yet: "No messages yet." UniiChat with messages but no lines yet: "No lines yet." A status
  `problem` shows as a warning banner, "Memory can't write summaries right now.", with its
  sentence. A failed first read says "Couldn't read this chat's memory." with Try Again; a failed
  later read keeps the lines on screen.
- **A line** is a row: its messages in mono ("40–47", or "12" for one message), then its text, or
  "Not summarized yet." in muted text. A line of several messages has a disclosure button
  (`aria-expanded`, named "Open messages 40–47") that reads the two lines under it
  (`GET /api/memory/open`, once) and shows them indented under it behind a thin rule, down to single
  messages; a single message opens onto its kind (You, Sova, Tool call, Tool result, Worker, Note),
  its time, "part 2 of 3" for a message logged in parts (§chat.memory/log), and its text, scrolling
  inside a capped box. Opening says "Loading…" while it waits and "Couldn't open
  these messages." with Try Again on failure.
- **Jump.** Each line has a "Show in transcript" button that lands on its first message's row
  (the transcript's jump, §chat.timeline/jumping); in the drawer band the pane closes on the jump.
  A message the transcript doesn't hold says "That message isn't in the transcript on screen."

## §app.subagents-pane/context-tab — The Context tab: what fills this chat's window

The Context tab shows what is inside this chat's own context window, and what each part costs. It
is read-only: nothing in it changes the chat, switches a file off or keeps a record of what was
sent. Each part is read as the chat's folder and the chat hold it now (`GET
/api/sessions/context-view`, the catalogue's `session.context.view`).

- **Whose window.** When the chat has workers with a session file, a **Whose context** picker
  leads the tab: This chat, **Everyone** (§app.subagents-pane/context-tab-skills-read), then each
  worker by its name. A worker's window reads the same way, from that worker's own session. A
  picked worker that leaves the list falls back to this chat.
- **The top line**, under **Context window**, is the fill as of the last reply, counted as the
  context readout counts it (§chat.context-window/last-reply): `{n} of {window} tokens · {p}%`,
  then the room left (`· {free} left`). Under it, once the window and the total are known, a fill
  bar spans the whole window: one part per line, each as wide as its share, and the room left as
  the bar's empty end. With no known window it reads `{n} tokens · this model's limit is unknown`.
  Before the chat (or the picked worker) has a reply that measured it, it reads "Nothing sent yet".
  A note under it says the sizes are estimates and what Other is; for a chat this server isn't
  running, it adds that its mode, rules and tools are unknown and fall under Other.
- **The lines**, biggest first, each a group: **Instruction files**, **Mode**, **Rules and docs**
  (the rest of the system prompt), **Skills offered** and **Tools**, each summed, and
  **Conversation** (the messages since the latest compaction, its kept part included, less the
  loaded subfolder files, which count under Instruction files; a command kept from the model with
  `!!` counts nothing, §chat.shell-mode/model). A line at 0 is left out, except
  Instruction files while it lists a file not yet loaded and Skills offered while it has any row. Once a reply has given a total, **Other**
  sits apart below them: the total minus every other line, never below 0, what the estimates don't
  explain (Claude Code's own prompt, for example), with that explanation on its row. Free has no
  line: the room left is the headline's `{free} left` and the fill bar's empty end. Every size is an
  estimate, shown with ≈: text at 4 characters a token, a skill as the model is offered it (name,
  description, location), a tool as its declaration. So the lines add up to the total whenever the
  estimates don't overshoot it.
- **One row.** Every line, and every part inside a group, is the same row: its name (a path or a
  tool's name in mono), a short line under it saying what it holds, a thin bar for its share of the
  window, and its ≈ size, right-aligned, with a line between rows. A row that opens is a button and ends in an arrow; a row
  that doesn't open (Other, and Conversation's counts) has no arrow, no hover and a muted name. A
  group opens the same way whatever it holds, one part or many.
- **Instruction files** is the one place files are listed, each once, named by its path: relative
  inside the chat's folder, `~/...` under the home folder and whole elsewhere. Its line says how
  many are loaded and how many aren't yet. Each file in the window, a subfolder file once it has
  loaded (§chat/subfolder-instructions), shows its folder and a **Loaded** chip; a file switched off
  for this chat (§chat.transcript/setup-card-toggles) isn't listed. Files in folders below the
  chat's folder that haven't loaded yet come last, under **Not yet loaded · not counted**: each shows
  what it would cost (`+≈{n}`), draws no share bar and isn't in any total. The folder walk follows
  the loading's rules and stops after 5,000 folders; then the group says "This list may be
  incomplete." A chat Sova doesn't look below (§chat.subfolder-skills/offering) lists no file of a
  folder below its own, and says nothing about it.
- **Skills offered** lists each skill by its name, its description under it, and a chip that tells
  a full read from a skim, counting only the conversation since the latest compaction: **Read**
  only when the whole `SKILL.md` has loaded (an invocation of it, a read of it, or a shell command
  that prints it); **Partly read** when only part of it has, with `{n} of {total} lines` beside
  the chip as plain text ("140 of 510 lines"); **Not read yet** when none of it has. The lines are
  counted against the file as it is now: paged reads add up, each line counted once, and a read
  cut short by its tool's own limit counts only the lines it got. A shell command counts only the
  lines Sova can tell it printed (such as `cat`, `head`, `tail` or `sed -n` with line numbers, and
  pipes through them); one it can't follow (`grep`, a pipe into another filter) counts none. When
  the file can't be measured, a read with no bounds shows Read and any other Not read yet. The
  line's `{r} read` counts whole reads only. A skill offered and not read at all in the window that
  the chat opened before its latest compaction shows **Read before the last compaction**; its text
  has left the window, so it counts and sorts as Not read yet. The line's own short line stays `{n} skills · {r} read`,
  `{n}` the skills in the window. Its sheet is laid out as Instruction files' is: on top `{r} read`,
  then `· {p} partly read` while some are and `· {m} not read yet` while some are, then a card of
  the skills read, biggest first, then those partly read, biggest first, then the rest, biggest
  first, under **Not read yet**. `{p}` counts only the skills above the Not offered yet section: a
  partly read skill that isn't offered yet (a subfolder's or a manual-only one) stays in that section
  with its Partly read chip, and is counted among the not offered yet, never in `{p}`. A group with
  none isn't shown.
  Unlike a file not yet loaded, a skill not read yet is already in the window: its name and
  description are what the line counts, so it keeps its `≈{n}` size and its share bar, stays in every
  total, and the heading doesn't say "not counted". A note under the heading says so. Any skill, read
  or not, opens to its text.

  A skill the chat loaded files of also says how much (§app.subagents-pane/context-tab-skill-loads).

  A last section, **Not offered yet · not counted**, lists the skills of folders below the chat's own
  that the model hasn't been offered (§chat.subfolder-skills/offering), and manual-only skills
  (§chat.skill-sources/manual-only), walked as the instruction files below the chat's folder are, under
  the same cap and its "This list may be incomplete." Each row shows the skill's name, its folder when
  it is below the chat's, its description, what it would add (`+≈{n}`) and no share bar, and opens to
  its text. It adds nothing to any total. Once a subfolder's skill is offered, it moves to Not read yet
  with its size counted, then to Read, and the conversation is counted less its listing, so it isn't
  counted twice. Its folder stays on its row, so two skills of one name can be told apart. A manual-only
  skill is never offered, so it stays in this section, chipped **Manual only** (**Partly read** once
  part of its text has loaded), and what it would add is its whole text. A skill whose whole text loaded
  without being offered (`/skill:` ran it, or the agent read its file) counts as Read with a size of
  `≈0`, last in the card, a manual-only skill included: its text is under Conversation, and no listing
  of it is in the window. The line's short line adds `· {k} not offered yet` while there are some, and
  the sheet's top line does too. The line stays while it has any row, even at `≈0`. A chat that loads no
  skills, a worker whose tools can't touch and read a file, or a chat Sova doesn't look below
  (§chat.subfolder-skills/offering) lists no skill of a folder below its own here, with no line saying
  why.
- **Conversation** opens to its parts: **Tool results**, **Replies** and **Your messages**, each
  with its count and ≈ size, then **Other messages** (an extension's messages and branch summaries)
  only while there are some, and, once the chat has compacted, the **Compaction summary** the
  window keeps, which opens like any part, saying when that compaction was. The counts are worked out at each read of the tab; nothing is stored.
- **The sheet.** Pressing a row that opens opens one sheet over the tab; it fades in. Its head is a breadcrumb,
  Context › {group} › {part}, with a **Back** button before it, then the title and its ≈ size. A
  group lists its parts there, its short line on top; pressing a part goes one level in. A part is
  read right in the sheet, shown by its type as the reading window shows a file (§app/markdown-viewer:
  a tool's declaration as JSON, a file by its name, a part Sova composed as markdown), with
  **Source** (markdown only) and **Copy**. Its subtitle is the full path for a file or a skill, the
  group's name for anything else. A file not yet loaded says when it would load; a skill says that
  its size counts only what the model is offered. Back and Escape go back one level, a breadcrumb
  step goes to that level, and leaving the last level closes the sheet; Escape in the sheet never
  closes the pane. Focus moves to Back as a
  level opens and returns to the row it was opened from. Narrower than 640px the sheet covers the
  tab; wider, it is a 520px drawer over the dimmed list, and pressing the list closes it. A file is
  read through the setup card's file read (§chat.transcript/setup-card-open-file), as it is on disk
  now, at every open; a read that fails is a toast, "Couldn't open that file." and the reason, and
  the sheet stays where it was. A fresh read of the tab updates the lines and an open group's list,
  keeping each row and the focus on it, and never reads an open file again. Picking another chat, or another window in Whose context,
  closes the sheet.
- **Fresh, without a timer.** It reads once when it opens, and again each time this chat's
  session file has changed and settled (a reply or a tool result written), never on a timer.
- **When it can't read.** While the first read is out: "Reading this chat's context." A chat on
  another machine: "This chat runs on another machine, so its context can't be read here." A
  failed read: "Couldn't read this chat's context." and the reason.
- **Where it is.** Every Session detail pane has it, an overseer's included; nothing is added to
  the overseer screens. A share page never shows it.

## §app.subagents-pane/context-tab-skill-loads — Skills offered: what this chat loaded from each

- **The figure.** A skill under Skills offered (§app.subagents-pane/context-tab) that this chat loaded
  any of since the latest compaction adds, beside its Read or Partly read chip, "loaded ≈{n} tokens
  from {m} files" ("1 file"). A skill of which only other files than its `SKILL.md` loaded is
  chipped **Used**, with the same figure.
- **What counts.** Its `SKILL.md` and every other file in the skill's folder the chat read: a read
  (pi's or Claude Code's, or a shell command that prints a file as Partly read counts them) whose real
  path is inside the folder of an offered or listed skill's `SKILL.md` is that skill's, the deepest
  such folder when they nest. A skill whose `SKILL.md` is a lone file, or whose folder holds the
  chat's own folder, takes no other file. `SKILL.md` counts by its own loads (running the skill loads
  it whole); every other file by the lines its reads reached, paged reads adding up, sized against
  the file as it is now (an image at pi's flat 1,200 tokens). Running a program the skill holds is
  not a read, so its output is not the skill's.
- **A note, never a sum.** The figure is never added to the row's size or to any total: what was
  loaded is already under Conversation.
- **The skill's sheet.** A row is one button that opens the skill's sheet, so the size's detail is on
  the sheet, not in a popover: **Description** "in every chat" `≈{n} tokens`, **SKILL.md** "when
  used" `≈{n} tokens`, and **Loaded** "in this chat", `≈{n} tokens` "from {m} files" or "not used";
  then the files it loaded, each by its path inside the skill's folder, "{read} of {lines} lines · "
  when only part of it loaded, and `≈{n} tokens`.
- The Everyone view (§app.subagents-pane/context-tab-skills-read) is unchanged.

## §app.subagents-pane/context-tab-skills-read — Everyone: the skills this chat and its workers read

Picking **Everyone** in the Context tab's Whose context (§app.subagents-pane/context-tab) replaces
the window view: no Context window top line, no fill bar and no lines. In their place, **Skills
read** counts the skills opened by this chat and every one of its workers.

- **Whose reads count.** This chat and all of its workers on the branch the chat kept, not only the
  newest the Agents tab lists: ended workers and team members included. The server sends each
  worker's record, listed or not; a worker the list leaves out joins once the pane has read its name
  (§app.subagents-pane/hidden-workers), and from then on it is in Whose context too, so a reader
  picked from Everyone can be shown. A worker with no Sova session file (an older Claude Code
  worker) isn't counted.
- **What a read is.** Every opening of a skill counts once: running it (`/skill:{name}`), a read of
  its `SKILL.md`, or a shell command that prints it. A file read in pages counts once per page. The
  overview doesn't tell a full read from a skim: it has no Read or Partly read marks.
- **Over the whole history.** Each chat's openings are counted over its whole history, not only its
  window: before its compactions too, along the path the chat kept. An opening on a branch the chat
  rewound away from doesn't count. A one-line note under the heading says so.
- **The list.** One row per skill name; when one name was opened at two or more `SKILL.md` paths,
  each path is a row of its own with the path on it. Rows come most openings first, then the one
  read by more chats, then by name. Each row looks like a Skills offered row: the skill's name, its
  full description under it, its ≈ size on the right, and a line of its total openings and how many
  chats opened it. The row names none of the chats that opened it; they are on its sheet. The size
  is the estimate Skills offered shows for that skill, what it costs to be offered (name,
  description, location), never its whole text. The description and size come from the listing a
  chat was offered, while Skills offered reads the `SKILL.md` on disk now, so the two differ only
  for a `SKILL.md` edited after it was offered; a skill no chat was offered has no description. Before
  any of them has opened a skill, a line says so in place of the rows.
- **A skill's sheet.** Pressing a skill opens the tab's sheet (Context › Skills read › {skill}),
  titled by the skill with its ≈ size, as every sheet is. On top are its description and the row's
  openings line; then an **Open Skill** row, which opens the skill's full text as a Skills offered
  row does, shown only when some chat's record names the skill's full path; then the chats that opened it, most openings first, then the latest: each with its name
  (this chat as This chat, a worker by its name), its openings and when it last opened it. Pressing
  a chat there switches Whose context to that chat, closing the sheet, and focus moves to the picker.
- **Not read by anyone.** A last section lists, by name, the skills offered to this chat or any
  counted worker whose name none of them opened, each once: its name, its description under it and
  its ≈ size, the same estimate. Its rows don't open. With none, the section isn't shown.
- **Live.** The list follows the pane's insight, read every 3 s while the pane is open: it updates
  as this chat or a worker opens more, and as a worker joins, with no reload. A read never starts
  while the one before it is still on its way: on a server slower than 3 s the next starts as soon
  as that one answers, so reads never pile up; closing the pane stops the poll, and a read already
  on its way finishes. Tabs
  asking for the same chat's insight at once share one read on the server. The server keeps each
  worker's parsed record per file and, when the file grew, reads only what was added since its
  last look; a file that shrank, was replaced or was rewritten in place is read whole again. So a
  poll of a chat with many workers reads only the new lines of the files that changed.
- **Rejected.** A grid of workers by skills, a Skills tab of its own, and counts across the whole
  project.

## §app.subagents-pane/body-list-transcript — Body: list | transcript

`.subagents-body` is a grid, `--subagents-list-width` (256px) · `minmax(0, 1fr)`. The list and
the transcript are **each their own scroll region**, and the body, the pane, and the page never
scroll. The list scrolls on its own (`overscroll-behavior: contain`). The transcript is a `.pane`.

**Under 560px of pane, it's list/detail.** One half shows at a time, and it gets the whole body:
the list, or one worker's view. `.subagents-body[data-view]` says which. A row opens its worker,
and the view head's back button (`.subagents-back`, a 44px ghost icon button, chevron left,
named "All subagents", or "All workers" when the session has a team) returns to the list with
the row still selected. Focus follows the swap: to the back button on opening, and to the
selected row on the way back. Rows gain a trailing chevron, because a row now opens something.
Neither the back button nor the chevron is drawn side by side. The pane is a named container,
`subagents`. The threshold is 560, the 256px list plus a 304px transcript, the least that reads
beside it. The 520px drawer used to keep both and left the transcript 264px: at 933 unfolded, a
tool row showed `bash sl…`. The rule contracts, so it has a `@media (max-width: 1279px)` floor,
per the skill's union. Below 1280 the pane is the 520px drawer or full screen, so it's always
list/detail. From 1280 the column is 40vw and asks its own box, so it's side by side from 1400.

- **Which half opens.** It's settled once, when the first workers arrive: 1 worker opens on
  that worker, and more open on the list. A second worker starting later doesn't swap the half
  under the reader. The pane (`SessionPane`) keeps the half across tab switches for as long as
  it's open. With nothing selected (no workers, or
  the list couldn't load), the view half shows, since it holds those empty and error states.
- **Stacking was rejected.** Putting the list on top of the transcript gave each one a strip,
  with no visible line between them, and at 30vh a list of 7 workers still scrolled.

## §app.subagents-pane/worker-rows — Worker rows

```html
<ul class="subagents-list" aria-label="Subagents">
  <li>
    <button class="subagent-row" type="button" aria-current="true">
      <span class="subagent-row-name">designer</span>
      <span class="subagent-row-status">
        <span class="context-ring" title="Context: 64,210 of 1,000,000 tokens (6%), as of the last reply.">…</span>   <!-- only with a fill and a window -->
        <span class="chip chip-accent chip-live"><i class="chip-dot"></i>Working</span>
      </span>
      <span class="subagent-row-meta meta-line">
        <span>claude code</span>
        <span class="meta-line-sep" aria-hidden="true">·</span>
        <span class="text-mono meta-line-shrink" title="claude-opus-5-5">Opus 5.5</span>
        <span class="meta-line-sep" aria-hidden="true">·</span>
        <span class="text-mono" title="18.4k in · 5.3k out · 242k cache read · 32.1k cache write · $0.41">23.7k</span>
      </span>
      <span class="icon icon-sm subagent-row-go" aria-hidden="true"></span>   <!-- list/detail only -->
    </button>
  </li>
</ul>
```

- **Anatomy.** The whole row is the button, 44px minimum. Line 1 is the name (the team role when
  the worker is a team member, else its own name), with the context ring and the status chip at
  the right; a team member with open inbox items also shows its `{n} open` count chip
  (§app.subagents-pane/member-inbox). A worker whose chat handed it a plan shows a quiet
  `plan {id}` chip before its status chip, its `title` naming the plan ("The plan this chat handed
  it when it started: "{title}" ({id})."); a worker given none, or recorded by an older pi-config,
  shows nothing (§chat.alignment/worker-handoff). Line 2 is the meta. Every line ellipsizes.
  **There's no excerpt of the worker's reply**, whether that's
  "No response yet." or the reply itself: one clipped line of a reply said little and cost every
  row a line. The transcript says it whole, one tap away.
- **The meta line ranks its facts** (`.meta-line`, shared with the transcript view's meta). It is
  a nowrap flex row and **leads with the provider** — the route that serves the model
  (`WorkerInfo.provider`): `claude code` for that backend, else the model ref's own provider, else
  the one pi's cached catalogs give for a bare id, by its id but for Fireworks, which reads its name. The provider, the tokens, the "as of" time and
  "last task failed" keep their room, and the **model id is the only part that shrinks**
  (`.meta-line-shrink`, ellipsized, 8ch floor, so a short id such as `haiku` or `glm-5.3` stays whole). A number that's been clipped is worse than a name
  that has, the model is the one fact already known from elsewhere, and a provider that clipped
  would be the least useful half of `zai · glm-5.3`. A worker whose provider can't be derived shows
  none: the pane never guesses one. Separators are `.meta-line-sep` dots, `aria-hidden`.
- **Model ids are shortened for display**: a Claude model reads its catalog name
  (§app.claude-code-provider/model-names) — `anthropic/claude-haiku-4-5-20251001` → `Haiku 4.5`,
  `claude-opus-5[1m]` → `Opus 5`; a Fireworks model reads its name (§app.fireworks-provider/names),
  `GLM 5.3 Flash (US)`; any other id loses its provider and dated build and takes a
  dotted version. An id that matches none of that is left as it is (`gpt-5-mini`). The **full id
  is the `title`**, here and in the transcript view's head, so nothing shortened is lost. When the
  model that answered is another catalog model than the one asked for, ⚠ follows the name
  (§app.claude-code-provider/model-identity).
- **Context ring.** Each row shows how full that worker's **own** context is
  (§app.subagents-pane/context-fill) as the session row does: §chat.context-window/sidebar-ring's
  12px ring, the same `contextStep` warn (≥80%) and error (≥95%) steps, and a `title` that is the
  view head's exact sentence ("Context: 64,210 of 1,000,000 tokens (6%), as of the last reply.").
  It sits in line 1's status slot, before the chip, not on the meta line: there the name gives
  up the 20px, and the meta line, already the row's tightest, keeps every fact. It is a different
  fact from the tokens beside it, which stay: the tokens are what the worker has spent, the ring
  how close its next reply is to its limit. No ring when there is nothing honest to draw — no fill
  yet, a fill with no known window, or a compaction since the last reply — exactly the sidebar
  ring's three cases (§chat.context-window/sidebar-ring's table); for a worker, what words there
  are to say live in the pane's view head ("Context compacted", "Context 64k" with the window
  unknown — and before the first reply there is nothing yet to say). For the selected worker the
  ring follows the open transcript's value, so row and head never disagree.
- **Order.** Working first, then the most recent activity first. Rows keep their identity across
  updates, so a row never jumps under the pointer except when its status changes.
- **Selected** is `aria-current="true"`: the house accent tint (like a selected session row) plus
  a semibold name, so the state isn't hue alone. Hover is sunken. Focus-visible is the ring, inset.
- **Selection.** Opening the pane selects the first row if nothing is selected yet. The
  selection is sticky while the pane is open: if the selected worker drops out of the live list,
  its last known record, and so its transcript, stays shown until you pick another row or close
  the pane. That keeps a finished worker's transcript readable after the parent prunes it.
- **Status** — the chip's word and tone for each worker state, the badges beside it and what
  the meta line adds: §app.subagents-pane/worker-status.

## §app.subagents-pane/worker-status — A worker row's status chip

The chip's word and tone are §app/insights's member table, word for word, and the chip always
carries the word:

  | Worker | Chip | Meta |
  |---|---|---|
  | `running` | `.chip.chip-accent.chip-live` Working | `{provider}` · `{model}` · `{tokens}` |
  | `starting` | `.chip.chip-accent.chip-live` Starting | `{provider}` · `{model}` |
  | `waiting` | `.chip` + dot, Idle | `{provider}` · `{model}` · `{tokens}` · as of `{HH:MM}` · after a failure: · last task failed |
  | `waiting`, a team member with no instruction yet (§app.teams/briefing) | `.chip` + dot, Waiting for brief | `{provider}` · `{model}` |
  | `stopping` | `.chip` + dot, Stopping | `{provider}` · `{model}` · `{tokens}` |
  | `done` | `.chip.chip-success` Done | `{provider}` · `{model}` · `{tokens}` · as of `{HH:MM}` |
  | `error` | `.chip.chip-error` Failed | `{provider}` · `{model}` · `{tokens}` · as of `{HH:MM}` |
  | `killed` | `.chip` + dot, Stopped | `{provider}` · `{model}` · `{tokens}` · as of `{HH:MM}` |
  | `restored` | `.chip` + dot, Restored | `{provider}` · `{model}` · `{tokens}` · as of `{HH:MM}` |
  | `running`, its model request waiting on its provider's limit (§app.provider-limits/waiting-shown) | `.chip` + dot, Queued, the waiting text in `title` | `{provider}` · `{model}` · `{tokens}` |
  | `restored`, mid-task at the restart (`interruptedAt`) | `.chip.chip-warn` Interrupted | `{provider}` · `{model}` · `{tokens}` · as of `{HH:MM}` |
  | a team member whose `ejectedAt` is set (§app.teams/seats) | `.chip` + dot, Ejected, **before** the status chip, which stays | unchanged |
  | its newest report says done but not that it ran tests or checks (§app.decisions/worker-report) | `.chip.chip-warn` + dot, Untested, **before** the status chip, which stays; the source in `title` | unchanged |

  **Tokens** are that worker's spend from the usage ledger (§app.insights/usage-ledger: its own
  calls and its own workers', at any depth; input + output, mono, the same §chat/context-window
  format and the same split-and-cost `title` as the head's Σ). A worker with no recorded call yet
  shows none: the meta line then reads exactly as it did before. It is one worker's spend, never
  the Σ.
  "As of" is `endedAt`, else `lastActivity`, mono 12-hour, the full ISO time in `title`. **Only a
  live-sourced Working or Starting chip pulses**, so each row has one pulsing thing at most.
  **Restored** workers (§app.worker-restore/restore) are the ones the session recorded before a
  server restart: no process runs them and they never pulse. One that was idle at the restart
  reads Restored, one that was mid-task reads Interrupted (warn: the turn it was on never
  finished), and one that had ended keeps its ending's chip; its tokens are the ledger's, as for
  any worker, so a restart never changes them. While
  the pane's connection is down, nothing pulses and every row reads "as of" the last update.
  **Waiting for brief** is a team member with a role and no instruction yet (§app.teams/briefing):
  it never reads Working, never pulses and never counts as working, and its meta carries no context
  ring and no "as of" time. It carries no tokens either: a member that has never been given an
  instruction has run no turn, so it has no spend. Its team's section head carries a count chip, `{n} waiting for brief`, over the whole roster, listed or not, leaving out a retired or ejected member
  (§design.copy-deck/subagents-pane); the session's working count leaves these members out.

## §app.subagents-pane/hidden-workers — Workers the live record doesn't list

A running session's list comes from its live record, which carries at most 40 workers within
its byte budget. The record lists the **live ones first** (starting, running, stopping,
waiting), then the newest; when the budget is tight it drops finished and restored workers,
oldest first, before any live worker's token count. So a working worker is always listed, with
its tokens, however many workers the session has started.

When the record's worker count is larger than the list, the end of the list says so:

```html
<li class="subagents-more">
  <p class="text-caption">40 of 57 shown</p>
  <button type="button" class="button subagents-more-button">Show 17 More</button>
</li>
```

- **The count** is the rows the list shows, of the record's worker count (`workerCounts.total`,
  the insight's `workerTotal`): nothing extra is read to show it. With every worker listed,
  nothing shows. The button is a regular `.button`, 44px, like a row: the line sits at the end of
  a list read by touch too.
- **Show {n} More** names how many it adds, all the hidden ones at once. One click reads the
  session file once (`GET /api/insights/session/workers`) and appends every worker recorded on
  the **active branch** that the live record doesn't list (§app.worker-restore/restore), newest
  first, after the listed rows. Then the line and the button go. If the record's count grows
  past the list again (a new worker pushed an older one out of the record), they come back.
- **Appended rows** are built from the session's own worker records: their final status (a
  worker that was alive when its host went away reads Restored or Interrupted, as after a
  restart), model, and its tokens from the usage ledger, like every row. They look like
  any other settled row and open the same read-only transcript.
- **Nothing runs in the background for the rows.** Polls and pushes never build these rows; only
  the click does, or the Context tab's Everyone, which reads the same list once to name the workers
  whose skills it counts (§app.subagents-pane/context-tab-skills-read). The insight reads those
  workers' skill records, for Everyone, and says when they worked and how each ended, for the Timeline
  (§chat.timeline/rows), from the records in the session file it reads anyway; never their rows. While the request runs the button is disabled and reads
  "Loading…"; a failure leaves the button for another try, with the reason in its `title`.
- **Out of reach.** `#/agents` and the Usage tab keep the live record's rows (the Agents board
  only gains the live-first order).

## §app.subagents-pane/transcript-view — Transcript view

A nested, read-only session view, for every worker but a design session and the design coordinator
(below): **no composer, no Send, no Steer, no Stop, no attach**, and
no disabled composer with a reason either. A team member's view puts it under a Transcript tab
beside its Inbox (§app.subagents-pane/member-inbox). The one exception is a restored worker
(§app.worker-restore/restore). Under its view head, a `usage-note` says what happened: a
`restored` one reads "Not running since a server restart." (interrupted: "Not running since a
server restart; it was mid-task at {HH:MM}, and that turn never finished."). The pane offers no
resume: that is the parent agent's `agent_resume` or `/agent-resume` (§app.worker-restore/resume).
A worker that had ended shows no note. The transcript itself stays read-only. A worker's session belongs to its worker, and the
webapp never writes to it (AGENTS.md: no file locking).

**A member waiting for its brief** (§app.teams/briefing) has only its session header, so this view
shows no first user message: its role is its standing instructions, never a row. Until the
coordinator's brief arrives its transcript is the empty state for a selected file ("0 entries in
{name}'s session so far"), and the brief is its first row when it does. Its head carries the
Waiting for brief chip (§app.subagents-pane/worker-rows).

**A design session and the design coordinator have a message box.** These two kinds, and no other
worker, are opened from the Gallery and the Lookbook card and read with a message box and Send under
their transcript (§chat.design-mode/chat-with, §chat.design-mode/chat-placement). What is sent goes
through the worker's delivery path (§chat.design-mode/delivery), so the webapp still never writes the
session file, and a shut-down one comes back by itself when a message reaches it
(§app.worker-restore/resume). The box has the main composer's mic and image attach
(§chat.design-mode/chat-with), and what you send shows in the transcript at once, while it still waits
(§chat.design-mode/waiting-messages). They have no Steer or Stop. Their transcripts read as
§chat.design-mode/chat-with says: your words under a label for where you wrote them, with no marks,
Sova's additions folded under a closed "Sova's note", a design's first message as "The brief", and,
in the Creative Director's, the prompt items of §chat.design-mode/prompt-history among its messages.
That reading is for the sessions a chat's Lookbook names, and changes nothing the models receive.

```html
<div class="subagents-view">
  <header class="subagents-view-head">
    <div class="subagents-view-name"><h3 class="subagents-view-title">designer</h3> <span class="subagents-view-wid text-mono text-muted">ag_03</span></div>
    <span class="chip chip-count" title="The modes this worker was given when it started.">spec</span>   <!-- only when it was given modes -->
    <span class="chip chip-count" title="The plan this chat handed it when it started: &quot;Autonomy settings&quot; (al_3).">plan al_3</span>   <!-- only when it started with a plan -->
    <span class="chip chip-accent chip-live"><i class="chip-dot"></i>Working</span>
    <p class="subagents-view-meta meta-line"><span class="text-mono meta-line-shrink" title="anthropic · anthropic/claude-opus-5">Opus 5</span> <span class="text-mono" title="effort medium"><span class="meta-line-sep" aria-hidden="true">·</span> medium</span> <span class="text-mono" title="18.4k in · 5.3k out · 242k cache read · 32.1k cache write · $0.41"><span class="meta-line-sep" aria-hidden="true">·</span> 23.7k tok</span> <span class="subagents-view-context"><span class="context-readout"><span class="context-compact" title="{the sentence}"><span class="context-ring" title="{the sentence}">…</span><span class="context-pct" aria-hidden="true">6%</span></span><span class="visually-hidden">{the sentence}</span></span></span></p>
  </header>
  <section class="subagents-transcript pane" tabindex="0" aria-label="designer transcript">
    <div class="subagents-banner stack-2">…banners, or nothing…</div>
    <div class="thread">…the same rows as §chat/transcript…</div>
  </section>
  <button class="button jump-latest subagents-jump">Jump to Latest · 3 new</button>   <!-- scrolled up only -->
</div>
```

- **Thread.** The same §chat/transcript rows, capped at the transcript column (`--measure` + `--space-9`) and
  centred, 16px side padding. Auto-follow and Jump to Latest behave exactly as §chat.transcript/live-watch.
  `.subagents-jump` is `.jump-latest` held inside the view's width.
- **Its sub-header and the transcript's last fact** — the name, id, modes chip, the plan chip
  when it started with a plan, status chip and the meta line with the context readout:
  §app.subagents-pane/transcript-head.
- **Every other state of the view** — banners, the empty states, a gone file, a lost connection:
  §app.subagents-pane/transcript-states.

## §app.subagents-pane/transcript-head — The view head

`.subagents-view-head` names the worker on surface above the scroll region, so
  it never scrolls away (sticky by construction, not by `position: sticky`). The title is body
  semibold, with **the worker id** right beside it, quieter (`.subagents-view-wid`: mono, caption
  size, muted ink); the title truncates (two lines at most) before the id or the chips go anywhere
  odd. Then **the modes it was given** at its start as a quiet `chip chip-count`, right before
  the status chip (§chat.mode-menu/workers: the names, comma-joined, e.g. `spec`; `title` "The
  modes this worker was given when it started."; a worker given none, or recorded by an older
  pi-config, shows no chip). A worker whose chat handed it a plan shows a quiet `chip chip-count`
  beside them, `plan {id}`, its `title` naming the plan ("The plan this chat handed it when it
  started: "{title}" ({id})."); a worker given none, or recorded by an older pi-config, shows
  nothing (§chat.alignment/worker-handoff). Then the same status chip as the row (then its team and badge chips,
  when it has them), then a meta line of four short facts, so it holds one row at a normal pane
  width: its team chip's tooltip is the team's objective, cut to 300 characters like the team
  heading's (§app.teams/objective). **The model** leads, bare and in mono, the only fact that clips
  (`.meta-line-shrink`); its `title` carries the route that serves it and the full id
  (`{provider} · {model id}`, e.g. an older native Claude Code worker's "claude code · claude-haiku-4-5-20251001"). Then **the
  effort**, as the bare level in mono (`low`, `title` "effort low"; a worker that reports none
  shows nothing here), then the worker's tokens as `{n} tok` (the usage breakdown in its `title`),
  and last the **context readout**
  (§app.subagents-pane/context-fill), pushed to the line's right edge, under the status chip, with
  no `·` before it: the gauge trails the facts that name the worker and what it has spent. **The effort leads the count**: what a worker is thinking at is a fact about
  the worker, where the count beside it is a running total that changes under the reader. **A
  separator belongs to the fact it introduces**: each `·` is inside its own fact's element, not a
  sibling before it, so a wrapped line starts with its own dot and no wrap can strand one. The
  model opens the line, undotted. The
  token number here is the worker's spend from the usage ledger (§app.insights/usage-ledger,
  `GET /api/usage/session` for the worker's own session id), the same figure as its row, read
  while the transcript is open so it moves as the worker's calls end; its `title` carries the
  split and the cost at API prices, for a Claude Code worker too.
  The head repeats the row on purpose: in list/detail, the list
  isn't on screen. There, the back button leads the head, and title, chips and meta sit beside
  it in `.subagents-view-id`.
- **Context readoutContext readout.** Last in the meta line, after the tokens, the meta line carries the worker's
  context fill (§app.subagents-pane/context-fill) in **compact form**, so the meta line spends as
  little width as it can: the worker row's ring (§chat.context-window/sidebar-ring, the
  same component, steps and hues) followed by the percent ("6%", hued at the same steps), with
  the full sentence (`contextSentence`, the chat head's) as the `title` and a visually hidden
  copy for AT. Where the ring has no shape to draw, the chat head's words stay
  (§chat/context-window): "Context compacted" after a compaction, "Context 64k" when the window
  is unknown; nothing before the first reply. Like
  the tokens it is the **open transcript's own** value, recomputed on every `snapshot` and
  `append`, and falls back to the row's. It isn't in a `.session-head`, so the head's width
  steps don't apply, and it never disappears on a phone. Where even the short line doesn't fit,
  the meta line wraps to a second line rather than clip the facts at its end, and because each dot belongs to the fact it introduces, a wrapped line begins with that
  fact's own `·` rather than leaving a dot stranded at the end of the line above.

## §app.subagents-pane/transcript-states — What the view shows instead

Banners go in `.subagents-banner`, sticky at the top of the scroll region, taking no space
  when empty, like `.transcript-banner`.

| State | Renders in `.subagents-view` |
|---|---|
| No workers (the list is empty) | `.empty.subagents-empty`, no view head: **0 subagents in this session.** Workers it starts show up here while they run. The list is empty, not hidden |
| Workers, none selected | `.empty.subagents-empty`: **{n} subagents, {w} working.** Pick one to read its transcript. |
| Workers list couldn't be fetched | `.banner-warn`: **Couldn't load this session's subagents.** {message} Your workers keep running. We'll retry on our own. Whatever is shown stays |
| Selected, file empty (just started) | View head, then `.empty.subagents-empty`: **0 entries in {name}'s session so far.** Entries show up here as it writes them. · a team member with no instruction yet: the same title, and the body says it waits for its coordinator's brief (§app.teams/briefing) |
| Loading (after 300ms) | View head, then §chat/transcript's loading skeletons in the thread. `aria-busy="true"` on the section |
| Selected, no session yet (older native Claude Code worker) | View head, then `.empty.subagents-empty`: **Its transcript isn't available in Sova.** `{name}` is starting — no Claude session yet. Latest: {preview, mono}. (Pi worker from an older pi-config: …runs on a pi that doesn't publish its session file yet.) |
| File gone, first load | View head, then `.empty.subagents-empty`: **Couldn't find this worker's transcript.** `{path}` is gone (an older native claude-code worker reads `Claude session {id}`). Nothing else changed. |
| File gone after loading | Keep what's shown. `.banner-warn` in the banner slot: **This transcript's file is gone.** What's shown is up to `{HH:MM}`. |
| Connection lost, retrying | Keep what's shown. `.banner-warn`: **Stopped watching. The connection dropped.** What's shown is up to `{HH:MM}`. Reconnecting… (§design.copy-deck/live-watch). Pulses stop |
| Gave up (its tries ran out; coming back to the page tries again at once with fresh tries, so a reader who comes back sees it only once those run out too, §chat.transcript/instant-open) | `.banner-error`: **Lost the connection to the Sova server.** Nothing in the session changed. Check `pnpm run dev:server` is running, then retry. · `Reconnect` |
| Back after 5+ minutes hidden, connection looking fine | The same as a drop: the view reconnects at once and its snapshot replaces what's shown; hidden for less, nothing happens (§chat.transcript/instant-open) |
| Other load error | `.banner-error`: **Couldn't load this transcript.** The file at `{path}` wasn't changed. {server message} · `Retry` |

A settled worker's transcript stays readable: Done, Failed and Stopped workers keep their rows
for as long as the parent lists them, and a selected one stays shown after that (sticky
selection, above).

## §app.subagents-pane/member-inbox — A team member's inbox

The Session detail pane's Agents tab shows each team member's inbox (§app.teams/inbox), read-only.
A worker that belongs to no team, or a member with no inbox file yet, shows none of this.

```html
<button class="subagent-row" type="button">
  …name · ring · status chip…
  <span class="chip chip-count" title="3 open items in its inbox">3 open</span>   <!-- n > 0 only -->
  …meta line…
</button>
<div class="subagents-view">
  <header class="subagents-view-head">…as in the transcript view…</header>
  <div class="subagents-view-tabs" role="tablist" aria-label="builder">
    <button role="tab" aria-selected="true">Transcript</button>
    <button role="tab" aria-selected="false">Inbox · 3 open</button>
  </div>
  <section class="subagents-inbox pane" role="tabpanel" aria-label="builder inbox">
    <ul class="inbox-list">
      <li class="inbox-item" data-status="new">
        <button class="inbox-item-line" aria-expanded="false">
          <span class="chip chip-warn"><i class="chip-dot"></i>Urgent</span>   <!-- urgent items only -->
          <span class="inbox-item-subject">Wrap up: context 78%</span>
          <span class="meta-line">Notice · from monitor · <span class="chip">New</span> · 5m ago</span>
        </button>
        <p class="inbox-item-note">…the member's note, when it set one…</p>
        <div class="inbox-item-body">…the message, once opened…</div>
      </li>
    </ul>
  </section>
</div>
```

- **The count on the row.** A team member's worker row (§app.subagents-pane/worker-rows) shows a
  quiet count chip, `{n} open`, when it has open items (new or read, not returned, never an
  instruction copy); none at 0.
- **Two tabs.** A team member's transcript view (§app.subagents-pane/transcript-view) gets two
  tabs under its head: Transcript (today's view, the default) and Inbox, labelled `Inbox · {n}
  open` when it has open items, else `Inbox`.
- **Each item.** Newest first, one row each: the urgent mark when urgent (a warn chip, dot and
  the word "Urgent"), the subject, then a meta line: its kind (Message, Question, Report,
  Handover, Notice, Instruction) · who sent it (`from builder`, `from main thread`, `from Sova`)
  · its status as a chip with its word (New, Read, Addressed, "Closed automatically" for an item
  addressed by Sova's safety net (§app.teams/inbox-zero), a plain chip unlike Addressed's, or
  "Returned to sender") · when it
  was sent, in relative time with the full time in `title`. An item that came from another
  member's inbox (moved at a handover or forwarded) says "Moved from {role}"; an item that moved
  away no longer shows in the old member's inbox. The member's note, when it set one, is on its
  own line.
- **The summary line.** Above the list, one line counts the inbox: `{o} open · {m} closed by
  {role} · {a} closed automatically` (a reply counts as closed by the member; a part at 0 is
  left out; no line when every part is 0). A server that doesn't send the split shows no summary line, and every closed item
  reads Addressed.
- **Opening.** A press on an item opens it (`aria-expanded`) and shows its whole message, read
  from the server only then; a second press closes it. Opening an item here never changes its
  status: only the member marks its items.
- **Read-only.** The user reads every inbox and changes nothing: no marking, no sending, no
  deleting. The server only reads the inbox files the main chat's extension writes and never
  writes them. The read is a looks entry on the commands catalogue.
- **Fresh while open.** The tab is polled while it is open, at the pane's own poll, so a new or
  addressed item shows without reopening.
- **How many.** The newest 500 items show; past that, a line under the list says "The newest
  500 of {total} items."
- **Empty and failed.** An inbox with no items reads "0 items in {role}'s inbox." over "Messages
  and notices sent to it show up here." A read that fails shows an error banner, "Couldn't read
  {role}'s inbox." with "Nothing in it changed." and the reason, and a Retry button.

## §app.subagents-pane/context-fill — Each worker's context fill

A worker's fill is §chat.context-window/last-reply applied to **that worker's own transcript**:
input + cache read + cache write of its last reply that measured the context (a failed, aborted,
synthetic or zero-usage reply is passed over), "compacted" when a compaction came after it, and
nothing before its first such reply. Never 0 for unknown. It rides the wire as
`WorkerInfo.context` (`ContextInfo` or `"compacted"`, absent when unknown) and
`WorkerInfo.contextWindow`, and on `/ws/watch` as `context` on every `snapshot` and `append`
(a fill, `"compacted"` stated explicitly, or `null` before the first reply).

- **Both backends, one rule.** A pi worker's reply carries `usage.input`, `cacheRead`,
  `cacheWrite` (a Claude Code worker's included); an older native Claude Code worker's `input_tokens`, `cache_read_input_tokens`,
  `cache_creation_input_tokens`, on every line the CLI repeats a reply on. Claude Code's
  `isApiErrorMessage` and `<synthetic>` replies count as failed, a `compact_boundary` as a
  compaction, and nested agents' (`isSidechain`) lines are their own context, so they are skipped.
- **Live workers** publish spend only (the live registry's schema is unchanged), so the server reads
  the fill off the **tail of the worker's transcript**, backwards from the end (16KB steps, 256KB
  at most), like the sidebar ring, and only again when the file's mtime or size moved. It lags a
  turn in flight exactly as §chat.context-window/honesty says a TUI row does: never wrong, only
  late. Only a local file is read: a pi session file the rest of the API accepts, never one under a
  remote target's placeholder tree, or the Claude session record `?claude=` reads. Anything else
  has no fill, never a 0.
- **Restored workers** take it from their transcript summary: the worker-transcript protocol's
  additive `lastContextTokens` (a number, or `null` when a compaction followed it), read by each
  backend's adapter over the worker's own branch or main chain.
- **The window** is the one the worker was **spawned** with. claude-code: the window of its
  catalog model (§app.claude-code-provider/catalog: 1,000,000 for a natively 1M model such as
  `claude-opus-5-5`, `claude-sonnet-5-5` or `claude-fable-5-1`, 200,000 for Haiku 4.5 and the 4.6
  models), an old id read as the catalog model it means and a `[1m]` id the CLI ran at 1M, else
  200,000 for an id the catalog doesn't know — and the model is the spawn model (the manifest's
  spec, else its last snapshot's biggest row). A restored or resumed row names what it ran under,
  by its catalog name: a restored `opus[1m]` worker reads "Opus 5.5". pi: the model's catalog
  window, and a fill takes its own reply's model's window when that differs.

## §app.subagents-pane/claude-code-workers — Claude Code workers

A worker started with `backend: "claude-code"` (by `agent_spawn`, a team member, a team's
coordinator or monitor, Delegate or any other caller) runs a Claude model on Sova's tools: it is a
pi worker whose model is the Claude Code provider's (`claude-code-cli/<catalog id>`), the same path
a Claude Code chat runs on (§app/claude-code-provider). Its CLI runs with no built-in tools; every
tool it calls is pi's, so its transcript is its pi session file, read, restored and resumed like any
pi worker's, and it is recorded with backend `pi`. What the spawn asks for maps onto that worker:

- **Model.** A Claude catalog id (an old id read as its catalog model,
  §app.claude-code-provider/legacy-ids), or Sonnet's current id when none is given.
- **Effort.** `low`, `medium` (the default), `high`, `xhigh` or `max`, kept as the worker's
  thinking level after its model is set; the provider passes it to the CLI as its effort.
- **Tools.** Claude's names map to Sova's: `Read` → `read`, `Bash` → `bash`, `Edit` → `edit`,
  `Write` → `write`, `Grep` → `grep`, `Glob` → `find`, `LS` → `ls`; Sova's own names are accepted
  as they are. Any other name (`WebFetch`, `Task`, …) is refused at spawn with that list. With no
  `tools`, the worker gets all seven. MCP servers are no `tools` name: a worker's servers travel
  in a list of their own (§app.mcp/who-gets), so this refusal never touches them.
- **`backendOptions`.** `permissionMode` `bypassPermissions` or `dontAsk` change nothing (the
  worker has exactly the tools it was given, with no approval step); `plan` leaves it only `read`,
  `grep`, `find` and `ls`. `acceptEdits` and `manual`, `allowedTools` and `maxBudgetUsd` are refused
  at spawn with the reason: Sova's tools have no per-call approval and no spend ceiling.
- **Team tools, sandbox, remote targets, spec mode, failover.** As for any pi worker: a member
  loads the member tools, the session's sandbox confines each tool call (§chat.sandbox/workers), a
  remote session's worker gets the remote tools, and a turn moves to another Claude login the way a
  chat's turn does (§app.claude-logins/failover).

A worker that ran before this change, on the Claude Code CLI's own tools, wrote no pi session file;
it wrote its own Claude Code transcript at `~/.claude/projects/<cwd-slug>/<sessionId>.jsonl`, and
its record holds the session id (`WorkerInfo.sessionId`). It stays readable; resuming it continues
on Sova's tools in a new pi session under the same id (§app.worker-restore/resume), whose first
message names this transcript's file. Its meta line's provider reads `claude code`: that
backend names its own route rather than an LLM provider. The viewer opens `/ws/watch?claude=<uuid>` instead of
`?path=`; the server finds the file by scanning the project dirs (id must be a UUID, the resolved
file must stay inside `~/.claude/projects`; `server/claude-transcript.ts`) and tails it read-only
like any other. CC's JSONL is normalized into the same `TranscriptItem` rows, each carrying a
pi-shaped synthetic `raw`, so every row renders through the existing components: prose, thinking
(redacted signature-only blocks are dropped), tool calls paired with their results (CC's `Bash`,
`Read`, `Edit`, `Write`, `Glob`, `Grep` map to pi's names and icons; anything else keeps CC's
name), compaction boundaries as info rows. Image blocks (`{type:"image", source:{type:"base64",
media_type, data}}`), in a tool result or a prompt, become the row's `images` as data URLs, the
same field a pi row fills, so a worker's image results show in its tool cards as a pi session's
do (§chat.images/thread-thumbnails); they never become placeholder text. Sidechains (a
worker's own Task agents), injected meta prompts and CLI bookkeeping lines produce nothing. Arguments are CC's own (`file_path`,
`old_string`), so an edit/write card shows JSON rather than pi's diff view. Read only, always:
nothing is ever sent to a Claude Code session.

## §app.subagents-pane/narrow-viewports — Narrow viewports

Folded (< 768), the pane is **full screen over the session view**. It isn't suppressed: on the
phone this is the only way to watch a worker without leaving the session, and it costs nothing
when closed. It's list/detail (Body, above). Close stays in the head at the right,
in the thumb arc, and Esc works with a keyboard. There's no swipe to dismiss, since a gesture is
never the door. The browser back button doesn't close it, because the pane isn't a route.

## §app.subagents-pane/accessibility — Accessibility

- **Landmark.** `<aside id="session-pane" aria-label="Session detail">`, a complementary landmark.
  The id is tab-neutral, because every trigger opens the same pane on its own tab: the composer's
  subagents row, the composer's inputs row (§chat/timeline) and the head's Session details button all point
  their `aria-controls` at this one id. The pane is in the DOM only while open, so that reference
  dangles while it's closed — intended, and the same pattern the subagents trigger has always had.
- **Opening** moves focus to the selected row, or the first row. With no rows, it goes to the
  close button.
- **Focus order** follows the DOM: head (close), the rows, then the transcript section
  (`tabindex="0"`, so the arrow keys and PageUp/PageDown scroll it), its banner actions, and
  Jump to Latest. In the column band, Tab from the session's composer reaches the pane next.
- **Esc** inside the pane closes it, unless a popover or menu inside it is open (that closes
  first). Focus returns to the trigger if it's still rendered, or else to the session's
  transcript section (`#transcript`). The same happens after Close.
- **Rows.** Each is a `<button>` in a labelled list. The selected one carries
  `aria-current="true"`. Its name reads the name, status word, and meta in order.
- **No aggressive live regions.** The pane announces nothing on updates: no `role="log"`, no
  `aria-live` on the list, the chip, or the thread. Status words are text, and a user who wants
  them reads the row. The session's single polite region (§chat/transcript) stays the only one.
- **Contrast.** Everything here is an existing pair: muted on accent-tint (the selected row's
  meta) is 5.05 (dark) and 4.68 (light), ink on accent-tint is 12.57 and 14.57, and muted on
  surface and sunken are already measured (§chat/transcript).

## §app.subagents-pane/motion — Motion

Opening, the pane fades in and slides 24px from the right over `--dur-base` with
`--ease-standard`, in every band. Closing is instant: the aside unmounts, and a surface that's
leaving shouldn't hold the eye. The column doesn't animate its width, because the thread
reflowing mid-animation is worse than a jump. Under `prefers-reduced-motion`, the slide goes
(the animation becomes `enter-fade`) and `tokens.css` collapses its duration. The live pulse is
the existing one.

## §app.subagents-pane/tokens — Tokens

Three new layout tokens in `tokens.css`: `--main-min` (440px), `--subagents-width`
(`clamp(520px, 40vw, 880px)`), `--subagents-list-width` (256px). **No new colors.** The pane uses
surface, paper, sunken, border, accent-tint for the selected row, and the §app/insights chips.

## §app.subagents-pane/rejected — Rejected

- **A route (`#/s/<path>/agents/<id>`).** Back would then close panes and walk through workers,
  where it should walk through sessions. The pane is a view of the session, not a destination.
- **Squeezing the thread to fit the column below 1280.** At 933 it leaves the conversation
  under 100px wide. The drawer keeps it whole underneath.
- **Hiding the sidebar to make room.** It moves the one navigation surface depending on
  whether a side panel is open.
- **Suppressing the pane when folded.** It removes the feature from the device the product is
  designed for.
- **A tab strip for workers.** Tabs truncate names at 3 workers, and they can't carry status
  and meta. The list can.
- **Opening `#/agents` from the trigger.** That's a different question (every session) and
  leaves the conversation.
- **A pressed or tinted trigger while open.** It adds a state that the pane beside it already
  shows.

---

