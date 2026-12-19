# §app/insights — Insights
> Part of the Sova design spec · [overview](../design/overview.md)

What the user's pi extensions publish, read-only except for one cache: subscription usage, provider-reported credits and activity
(usage-status), which this server also keeps fresh itself (§app.insights/usage-refresh), teams and
subagents (from the subagents + sessions live records), the LLM calls in flight and their output-token ring
(the server's own count with its chat processes' reports, and each connected host's own count,
§app.insights/llm-inflight, §app.insights/token-velocity), and
per-session summaries (topic-outline, compaction). With the mesh on, the Agents board lists every
connected host's sessions, while the spend, worktrees and tokens a minute it reads stay this host's
(§app.insights/board-hosts). Data shapes are `UsageInsight`, `AgentsInsight`, and `SessionInsight` in
`shared/protocol.ts`. **Every status says where it came from**: live-sourced states can pulse,
while reported states (read from a session file after the fact) never pulse and carry
"as of `2:06 PM`". A live record lists at most 40 workers, live ones first and then the newest
(§app.subagents-pane/hidden-workers), so a count is always read from its `workerCounts` and a
working worker is never the one it leaves out.

## §app.insights/placement — Placement

- **Global:** two main-pane pages, each about one thing, entered from two pinned `.sidebar-foot`
  rows:
  - **`#/usage`** covers subscription limits, provider-reported credits and activity.
  - **`#/agents`** covers teams and subagents. Team deep links are `#/agents/{teamId}`.

  The head is full at 320px (§app/session-list). A third sidebar region would scroll away and mix non-session
  data into the session list. An overlay would hide the transcript. The foot is always visible,
  sits in the folded thumb arc, and needs no rail. At folded width both pages use
  `data-view="session"` and show `.app-back`.
- **Old URLs:** `#/insights` redirects to `#/usage`, and `#/insights/{teamId}` to
  `#/agents/{teamId}`, via `history.replaceState`, so no extra history entry is added.
- **Per session:** `details.outline` (the Current goal strip) sits directly under `.session-head`,
  above the live banner.
  Compactions stay in the transcript, at the point where they happened (§chat/transcript items).
- **Aggregates:** neutral count chips on session rows and in the session head.
- **All explanations:** their own page, `#/explanations` (§app.insights/explanations-page), entered
  from the overview's Explanations card (§chat/transcript) and from a session's insight strip, not
  from the foot. The sidebar foot has no Explained row — a grid of pages is not a doorway that
  fits a 44px row.
- No toasts, and nothing is announced on a poll.

## §app.insights/sidebar-foot — Sidebar foot

```html
<!-- after nav.sidebar-list, outside the pane -->
<div class="sidebar-foot">
  <div class="sidebar-foot-row">
    <a class="list-row list-row-interactive insights-row sidebar-foot-link" href="#/usage" aria-current="page"
       title="Usage&#10;Claude 5-hour: 10% used · 2h 10m of 5h · resets 6:59 PM; 7-day: 47% used · day 4 of 7 · resets Oct 9 10:00 PM&#10;OpenAI 7-day: 95% used · day 2 of 7 · resets Oct 8 9:30 PM&#10;…"
       aria-label="Usage: Claude 5-hour: 10% used · 2h 10m of 5h · resets 6:59 PM; 7-day: 47% used · day 4 of 7 · resets Oct 9 10:00 PM. OpenAI 7-day: …">
      <span class="icon" style="--icon: url(/icons/usage-coin.svg)" aria-hidden="true"></span>
      <span class="insights-row-text usage-glance">
        <!-- a two-window provider: the short window thin on top, the long one below -->
        <span class="usage-glance-item"><span class="usage-glance-tag">C</span>
          <span class="pace pace-two" aria-hidden="true">
            <span class="pace-bar pace-bar-thin"><span class="pace-fill" style="--pace-pct: 10%"></span><span class="pace-tick" style="--pace-at: 43%"></span></span>
            <span class="pace-bar"><span class="pace-fill" style="--pace-pct: 47%"></span><span class="pace-tick" style="--pace-at: 50%"></span></span>
          </span></span>
        <span class="usage-glance-item"><span class="usage-glance-tag">O</span>
          <span class="pace" aria-hidden="true"><span class="pace-bar"><span class="pace-fill pace-fill-error" style="--pace-pct: 95%"></span><span class="pace-tick" style="--pace-at: 29%"></span></span></span></span>
        <span class="usage-glance-item usage-glance-item-stale"><span class="usage-glance-tag">OL</span>…</span>
        <span class="usage-glance-item"><span class="usage-glance-tag">Z</span>…</span>
        <span class="usage-glance-item"><span class="usage-glance-tag">DS</span><span class="text-num">$4</span></span>
      </span>
    </a>
    <!-- the Resource monitor button, §app.resource-monitor/entry-button -->
    <button type="button" class="button button-icon sidebar-settings"
            title="Resource monitor" aria-label="Resource monitor">…activity…</button>
  </div>
  <!-- aria-current on #/agents and #/agents/* -->
  <a class="list-row list-row-interactive insights-row" href="#/agents"
     title="Agents: 7 agents working now: 2 sessions and 5 subagents. Output tokens a minute: 48k over the last 5 minutes, 12k over 30. Replies still being written aren't counted yet."
     aria-label="Agents: 7 agents working now: 2 sessions and 5 subagents. Output tokens a minute: 48k over the last 5 minutes, 12k over 30. Replies still being written aren't counted yet.">
    <span class="icon" style="--icon: url(/icons/agents-working.svg)" aria-hidden="true"></span>
    <span class="agents-ticker">
      <span class="agents-line">
        <span class="insights-row-text"><span class="text-num">7</span> agents</span>
        <!-- §app.insights/token-velocity: the 5-minute mean -->
        <span class="agents-readout" aria-hidden="true"><b class="text-num">48k</b> <span>tok/min</span></span>
      </span>
      <span class="agents-chart" aria-hidden="true">
        <!-- 180 = 30 columns × the measured 6px pitch at the 320px pane -->
        <svg class="velocity-chart" width="180" height="18" viewBox="0 0 180 18">…30 columns, baseline, dashed 30-minute mean…</svg>
        <span>30m</span>
      </span>
    </span>
  </a>
</div>
```

**Unfolded (≥768)** the foot holds **two stacked rows, and both are always present**, so the layout never
jumps under them: the Usage row is 44px and the Agents row 64px, the extra 20px holding the token chart
(§app.insights/token-velocity) on a second line. Only the **landing bar** comes and goes, above them
(above the host filter row while the mesh is on), while a merge queue or an open release has something
to show (§app.merge-queue/landing-bar); it is drawn by its own claim, not here. Besides it, those two
are the foot's only rows: it has no
Shares row, and the spine's foot has no Shares button — the Shares page is reached from the
overview's Shares card (§chat.transcript/landing-page) and from each Sharing section
(§app.session-share/shares-page). **Folded (<768) none of this shows**: a
phone's foot is one bar that opens a sheet holding these same rows verbatim
(§app.insights/sidebar-foot-phone). Each row is a `.sidebar-foot-row`: the whole-row link, then one 44px icon button at its
right end — the **Resource monitor** button on the Usage row (§app.resource-monitor/entry-button),
the Settings gear on the Agents row (§app/settings-dialog) — with one class between them, so the
two buttons stack in one column. The link's own bottom border divides the rows, and the row draws
the same line under its button, so the divider runs the full width. A single row split into two
links was rejected: 288px divided in two truncates "Claude 5-hour 96%". Neither row has a chevron.
They're whole-row links with a hover state and the `aria-current` tint, like session rows, and the
Usage glance needs the room.

- **Usage row, a glance at every provider:**
  - One segment per provider, in the fixed order Claude, OpenAI, Ollama Cloud, Z.ai, DeepSeek.
    The tags are exactly `C`, `O`, `OL`, `Z`, `DS`, each followed by a **pace meter**
    (§app.insights/pace-tick): a `.pace` box holding the provider's bars, with no number
    beside it; the meters share the glance row's free width, each at least 20px and at most
    64px, so they grow as the pane widens, never with their readings (the numbers are in the row's words, below). **A provider that reports a balance
    instead of windows (DeepSeek) shows the money, not a meter**: `DS $4`, mono, in `.text-num`.
    It has no quota, so there is no percentage to invent; its segment goes last, like its row.
  - **Two precisions for the one balance.** The foot is a shorthand, so it rounds to **whole
    currency units** ($4.29 → `$4`, $4.99 → `$5`; `moneyCompact()`, both fraction-digit options
    set to 0). The row's `title`/`aria-label` and the Usage page's row keep the **exact** amount
    ($4.29, "Topped up $4.29"; `money()`) — the cents stay one hover, or one click, away.
  - **Bars.** A two-window provider draws two stacked bars, its short window as a 2px bar on top
    and its long one as a 4px bar under it, 1px apart: Claude's 5-hour over the window flagged
    `active` when that is a 7-day one (a 7-day Fable, say), else its 7-day; Z.ai's plan window
    (5-hour) over MCP uses. A one-window provider draws one 6px bar: OpenAI the window flagged
    `active` (the first one, if several are), else its 7-day, else its longest; Ollama Cloud its included credits used (§app.insights/ollama-glance), a legacy percent reading its Monthly; never its activity or purchased credits. The TUI's compact status is separate (§app.insights/ollama-activity).
    Never Claude's Opus-only window. A provider sending only one of its two windows draws that one
    as a one-window provider does. A window of the pair with no current reading (its reset
    passed) keeps its place as an empty track, so the meter's shape never jumps.
  - **Which Claude login.** A device can hold several Claude logins (§app/claude-logins), and `C`
    reads one of them: **the open chat's recorded login** (its newest `claude-login` entry, as the
    chat's `claude_login` message names it, §app.claude-logins/active-login; before that message,
    the login the composer shows as known, §chat.composer/known-on-switch, so the glance doesn't
    jump on a switch), else **the login in
    use for new chats** (`claudeLogins[].inUse`: the first ready one in the device's order) — for a
    chat that has not recorded one yet, a TUI-watched session, a workspace pane that isn't a chat,
    and every page with no session open. Only with neither (an older server without
    `claudeLogins`, or no login ready) does it read `providers`' `claude`, Claude Code's own
    login. Its reading is that login's account row on the Usage page (the account's freshest
    reading that still has a current window, else its freshest: its logins share one quota), so the meter follows a failover in the same poll. The visible segment stays `C` and its meter: the glance has no room for a name. With
    more than one login, the row's `title` and `aria-label` name it after "Claude", by its row
    title (its email, else its label): "Claude (spare@example.com) 7-day: 61% used · …". With
    one login nothing is named, as before. `C` never pools accounts (a chat runs on one login),
    but the words then add one line per **other** account usable on this device — its logins on
    this device, never one another device holds or the pool keeps free; logins sharing an
    `accountUuid` are one account, never counted twice — each its account row's reading in the
    same form: "Claude (own@example.com) 5-hour: 0% used; 7-day: 40% used · day 3 of 7 · resets
    Oct 4 10:59 AM", or "… reading pending".
  - **Only current windows.** A window whose `resetsAt` is behind now is not a current reading:
    it is never one of the glance's bars (the choice above is made among the rest), and it never
    reaches the foot's fill, its tone or its words.
  - **Pending Claude reading.** `C` never swaps in another account's number. When the chosen
    login's reading has no current window (it was never read — a login just taken — or every
    window's reset has passed), the segment is a muted pending `C` meter
    (`.usage-glance-item-pending`: the stale item's muted ink, its two tracks empty and faded, no
    fill, no tick, never a tone), and the row's `title` and `aria-label` name the login, even
    when it is the only one, and say its reading is pending: "Claude (spare@example.com)
    reading pending".
    Claude Code's own login is read instead only when no login is chosen (the older server or
    no-login-ready case above). A chosen login in another not-`ok` state (signed out, sign-in
    expired) is missing data.
  - **Missing data.** A provider that isn't `ok`, or has neither windows nor a balance, is left
    out, as is Ollama Cloud with no current included-credit reading (§app.insights/ollama-glance). With nothing at all, the row reads "Usage".
  - **Tone.** Each bar's fill is neutral ink, `warn` when its used share runs more than 10
    points ahead of its tick, `error` at 90% or more, and, with no tick, `warn` from 80%
    (§app.insights/pace-tick, **Foot fill tone**). The hue is the meter's own status; the row's
    words carry the numbers. A balance has no bar: it takes `.usage-glance-item-high`
    (semibold ink, no hue) when the provider says it can't fund calls (`available: false`), out
    of credit being the only bad state money has.
  - **Stale.** Only when the whole cache file is old (`usage.stale`) the item takes
    `.usage-glance-item-stale`: muted, its fills muted ink with no tone, and no added text. A provider's own failed fetch — including
    the last known reading served while an older pi session rewrites the cache — neither dims nor
    annotates its item.
  - **Full text.** The row's `title` and `aria-label` spell everything out, every bar of every
    provider, in the meter's words (§app.insights/pace-tick, **Words**): the `title` is "Usage",
    then one line per provider ("Claude 5-hour: 10% used · 2h 10m of 5h · resets 6:59 PM; 7-day:
    47% used · day 4 of 7 · resets Oct 9 10:00 PM", "DeepSeek balance $4.29" — the exact amount,
    not the rounded one), then the other Claude accounts' lines; the `aria-label` is the same
    after "Usage: ", the lines joined by ". ". Nothing is appended for a stale file.
  - **Width.** The monitor button takes 52px of the row, so the glance is **tightened**:
    segments sit `--space-2` apart (twice the tag-to-meter gap, so each still reads as one
    pair), and the link's right padding drops to `--space-2`, since the button carries its own
    air around its icon. Measured in the 320px sidebar at a 1440px viewport, the glance box is
    215px; four meter providers at the 20px floor plus `DS $4` is 207px whatever the
    percentages. The meters' width comes from the pane, never from their readings: the glance
    box's free width is shared among the meters (tags, `DS $4` and the button keep their
    sizes), each between 20px and 64px: about 20px at the 320px pane, 64px at 560px. A number beside each meter was rejected: about 30px more per provider overruns the
    box. `.usage-glance` still clips
    (it never wraps) as a guard; the full reading stays in the row's `title` and `aria-label`.
- **Agents row, what is working right now:** `{n} agents` and how fast the agents are writing, on
  two lines in one 64px whole-row link, the gear centred at its right.
  - **The figure** is the working count (§app.session-list/working-now): the sessions whose own
    turn is running plus the subagents working, on this host and every connected host — the one
    figure the foot, the phone bar and the spine all show, so none of them disagree. It is printed short as agents:
    `{n} agents` (`1 agent`). A known count always shows the bare number, `0 agents` included: a
    floor (a connected host that isn't answering) is marked by no `+` or `~`, only by its
    sentence (below). The word follows the number shown, floor or not: `1 agent`, every other
    figure `agents`. While it is unknown the segment is the plain word "Agents", with no figure,
    never a 0. No other figure follows it in words — the breakdown is in its sentence — and
    teams are never counted (their members are subagents already).
  - **The velocity** (§app.insights/token-velocity): line 1 ends with the readout, `48k tok/min`
    (the figure semibold ink at body size, the unit muted micro), never shrunk or cut — `{n}
    agents` truncates first; line 2, aligned under the text, is the 30-minute column chart, full
    width, then a muted `30m`. `–` and the bare baseline while unknown, so the row never changes
    height.
  - **The scrub** (§app.insights/velocity-scrub): hovering the chart with a mouse, or holding the
    row still for 500ms with a thumb or pen and then dragging, reads one column out in a card
    above the pointer. While a mouse scrubs, the row's `title` is dropped and comes back when it
    leaves the chart; a click still opens Agents, and a hold never does.
  - The LLM calls in flight (§app.insights/llm-inflight) are not on the row, in its words or
    anywhere else in the sidebar.
- **The row's full sentence** lives in its `title` and `aria-label`: the destination, the working
  count's sentence, then the velocity's sentence — "Agents: 7 agents working now: 2 sessions
  and 5 subagents. Output tokens a minute: 48k over the last 5 minutes, 12k over 30.
  Replies still being written aren't counted yet."; "Agents: No agents working now. Output tokens
  a minute: …"; "Agents: Agents working now: not known yet. Output tokens a minute: not known
  yet." Each sentence ends in exactly one full stop.
  The row itself has room for the figures, not for the sentences.

The rows take no chip, because the pages carry the status, and no color but the usage meters'
fill tone (the landing bar above them has its own icon, count and tones). Each truncates with an ellipsis.

## §app.insights/sidebar-foot-phone — The foot on a phone: one bar, one sheet

Below 768px the sidebar foot is **one 44px bar** under the list, never the rows: on a phone the
list needs the room. The bar is one plain button; tapping it opens a **bottom sheet** (the
folded-width `.modal`, grip included; the scrim and Escape close it, focus is trapped inside and
returns to the bar) holding the foot's columns **exactly as §app.insights/sidebar-foot draws
them** — the host filter row (§mesh.remote-sessions/host-filter, only while the mesh is on), the
Usage glance row with its monitor button, and the Agents row with its Settings gear; it has no
Shares row (the Shares page is the overview's Shares card's, §chat.transcript/landing-page).
Nothing in them is rewritten, only re-homed: the Agents row's chart scrubs in the sheet
too, by a 500ms hold on the row and then a drag, and the sheet never scrolls under that drag
(§app.insights/velocity-scrub). At ≥768 the bar never shows and the foot
is §app.insights/sidebar-foot as drawn there; the spine is untouched by either. The sheet's
accessible name is "Hosts, usage and agents". While a merge queue or an open release has something
to show, the landing bar's own 44px strip sits directly above this bar, with its own sheet
(§app.merge-queue/landing-bar); it is neither part of this bar nor in this sheet, and the bar
itself stays 44px.

The bar itself reads the same data as the rows, left to right:

- **Mesh.** The connected count `{up}/{total}`, the host filter row's own figures
  (`connectedCount`) — shown only while the mesh is on, the same rule as the row.
- **Agents working.** The Agents row's icon (`agents-working`, a small bot head with sparks) and the Agents row's own figure, the working count
  (§app.session-list/working-now: the bare `{n}` whenever known, a floor too, `–` while unknown),
  no word — the bar is a strip of figures; the accessible name says it. Always shown, a complete
  `0` included.
- **Velocity.** Right after it, the Agents row's readout with a short unit, `48k /min` (`–` while
  unknown), then a 60×16 chart of the last 30 minutes in two-minute columns, the same
  drawing as the row's (§app.insights/token-velocity). The bar stays 44px.
- **Usage caps.** Every provider the glance has a part for — `usageGlance()`'s own parts, in its
  order (at most the five) — each as its `{abbr}` and the same pace meter the glance row draws
  (§app.insights/sidebar-foot, **Bars**, **Tone**; §app.insights/pace-tick), a credit provider as
  its `{abbr}` and money (`DS $4`), and a pending Claude reading as a muted `C` with empty tracks
  (§app.insights/sidebar-foot, **Pending Claude reading**). Each part keeps the glance's own
  emphasis: the meters' fill tones, an out-of-credit balance in **semibold ink**, and a stale
  whole-file reading muted, all as §app.insights/sidebar-foot states. Always shown while any
  provider reports; never an invented number. The bar is one line and never wraps: what a
  narrow phone can't hold clips at the edge, exactly like the glance row it stands for.

The bar's accessible name says the facts in words, then what the tap does: "2 of 3 hosts
connected. 7 agents working now: 2 sessions and 5 subagents. Output tokens a minute: 48k over the
last 5 minutes, 12k over 30. Replies still being written aren't counted yet. Claude
5-hour: 12% used · 1h 5m of 5h · resets 4:59 PM; 7-day: 87% used · day 6 of 7 · resets Oct 4
10:59 AM. Z.ai 5-hour: 41% used; MCP uses: 0% used. Open hosts, usage and agents." —
every glance part in the glance's own words; the agents clause is the working count's sentence
(§app.session-list/working-now): "1 agent working now: 1 session" at 1, "At least 3 agents working
now: …" while a floor, "Agents working now: not known yet" while unknown; the velocity's
sentence follows it (§app.insights/token-velocity). No LLM-calls clause.

## §app.insights/llm-inflight — LLM calls in flight: what the one count counts

**Sova counts the logical LLM calls in flight right now, across this host and every connected
host, and pushes the count to every browser; the sidebar shows no figure for it, but the
output-token ring the load average reads rides the same count (§app.insights/token-velocity).** A logical call is one request a process has sent to a model
provider and is still waiting on or receiving, from the moment it is issued until its response
ends, fails or is aborted. Time spent running tools between calls never counts, and neither does
a request still queued for a provider-limits slot or sitting out a cooldown
(§app/provider-limits): it counts from the moment the slot is granted. Every caller counts alike —
a main thread's turn, a subagent's or team member's, and background work: titles,
decisions, topic outlines, compaction, cache warming.

- **Where it is measured.** Each process counts its own calls, at the boundary every model
  call of that process passes through, and keeps nothing but begin/end bookkeeping and, from each
  call's end, the one number its reply reports as its output tokens (§app.insights/token-velocity):
  no payload, no transcript and no other token count is read or written for it, and nothing is
  written per token. The same boundary, at the same call end, appends the call's usage record
  (§app.insights/usage-ledger); that is the ledger's, not part of this count.
  - **pi** (Sova's own server with its one-shots, a chat process, a pi worker): the
    process's model runtime, which every session, compaction and background caller of that
    process shares. A call is counted once however many wrappers it passes through.
  - **Claude Code.** A chat session on the `claude-code` provider is a pi call like any other: one
    per model request of its stream, until the reply stops for a tool or ends. A Claude Code worker
    is a pi worker on that provider and counts the same way. Calls the CLI makes internally without
    reporting them (its own subagents, side queries, compaction) can't be seen, so while a Claude
    Code turn runs, in a session or a worker, the count is **partial** (below), never a guessed
    number.
  - **One-shot `claude -p`** (a decision, a title, a topic outline): counted as one call from the
    spawn to the process's exit — **approximate**: the process's start-up and exit count too, so
    for part of that time it may not be calling at all, and what it does inside can't be seen.
  - **Jev** (§app/decisions): from the request to its answer.
- **How a host adds up.** Sova's server reads its own process directly. A chat in a process of its
  own (a worker or a hidden chat included, §app.chat-processes/workers) counts its own calls, and
  the server counts them from what that process reports with its state, once, whether or not its
  parent is running (each report replaces its last one, and goes when the server lets go of the
  process; its tokens stay). Nothing else on the host is counted: no live record is read for it,
  and a pi or Claude Code run outside Sova (a terminal pi, say) is not part of the count. A counter
  that can't see its runtime makes the host's count **partial**.
- **Connected hosts.** While the mesh is on (§mesh/peers) and at least one browser is listening,
  the server holds one socket per peer to that peer's **local** count (`/ws/watch?feed=llm`,
  through the peer listener's gate) and adds it once per host. A peer only ever publishes its own
  host's count, never one it was sent, so no count is passed on and summed twice; a peer that
  turns out to be this host, or a host already counted, is not added again. A peer still
  connecting, unreachable, refusing, or too old to answer makes the total **partial** and is named
  in its sentence; it never adds a 0. A peer that answered and then went silent is pinged, and
  past a minute or so without a word its last count is dropped and it is unreachable. A count
  past sane bounds, from a process or a peer, is capped or ignored, never added whole. A dial-out
  pairing (§mesh/lan) gets no socket: its calls are not counted, and it doesn't make the total
  partial. With the mesh off, no browser listening, or a peer removed,
  no peer socket is open.
- **Pushed, not polled.** The count rides the session feed (`/ws/watch?feed=sessions`) as an
  `llm_inflight` frame: a full snapshot on every connect, then a frame each time the total or its
  coverage changes. No browser timer and no per-tab peer socket reads it, and it never triggers a
  re-read of the session list or the Agents page's data.
- **Three states, and only one of them may read 0.** The frame carries them as data; the sidebar
  no longer prints the count or its sentence (its figure is the working count,
  §app.session-list/working-now), so they are for its readers — the token ring's coverage
  (§app.insights/token-velocity), the server's own consumers and any later view.
  - **Complete** — every Sova process on every counted host reports and nothing is known to be
    unseen: the count is exact, `0` included.
  - **Partial** — the count is a floor: `partial` with the gaps that say why (Claude Code's own
    internal calls aren't visible; a process or a host doesn't report).
  - **Approximate parts.** `approximate` says how many of the `{n}` are one-shots (above): neither
    exact calls nor a floor.
  - **Unknown** — the page has no snapshot from the current connection (before the first frame,
    and from the moment the socket drops until the next snapshot). A previous connection's
    snapshot is never used.
- **What it is not.** It is not the number of HTTP requests on the wire, nor every model call any
  program on the machine makes: only Sova's server and its chat processes report, and its partial
  state says so whenever something of theirs is known to be missing.

## §app.insights/token-velocity — Token velocity: how fast the agents are writing

**The sidebar shows how fast the agents are writing: the output tokens a minute over the last 5
minutes as a labelled figure (`48k tok/min`), over a chart of the last 30 minutes, across this
host and every connected host.**

- **What is counted.** Each model call's **output tokens**, reasoning included, exactly as the
  provider reports them for that call — never input, cache reads or cache writes. They are added
  once, when the call ends (done, error or abort: whatever its reply reported by then), spread
  evenly back over the time its reply streamed, from its first streamed event to its end, into a
  ring of 60 thirty-second slots aligned to the epoch (slot *k* holds [*k* × 30 s, (*k* + 1) × 30 s)):
  the last 30 minutes. A 2-minute reply fills four or five slots, not one spike; the part of a reply older
  than 30 minutes is gone. The shares are rounded so a call's slots add up to exactly its count.
- **Where it is measured.** In the counter that counts the calls (§app.insights/llm-inflight), at
  the same boundary: a pi process reads the final message's output count of each call its model
  runtime makes. A chat on the `claude-code` provider, and a Claude Code worker (a pi worker on that
  provider), is counted once, as its pi call, never again by the CLI it drives. A one-shot `claude -p` and Jev add no tokens.
- **How it adds up.** As the calls do. A chat process, a worker's included, carries its ring in the report it sends the server with its state, and the server sums it with its own; a process that ends leaves its tokens in the server's ring until they age out. The server adds each connected host's own ring once. While anyone listens, a host
  that goes (a dropped peer) leaves its last ring in the sum until it ages out; tokens from before the server started, or ended while nobody
  listened by processes since gone, are not there.
- **Partial, never a guessed number.** Every gap of the calls count (a Claude Code turn running,
  whose internal calls' tokens can't be seen; a counter that can't see its runtime; a peer
  connecting, unreachable or too old) makes the tokens partial too, and so does a peer that
  publishes a count without a ring.
- **Bounds.** One process's slot is capped at 10,000,000 tokens and one host's at 100,000,000; a
  malformed ring is dropped (its tokens unknown, so partial), never its count with it.
- **Pushed with the count, never per token.** A call's tokens land at the instant it ends, in the
  one change that already pushes the `llm_inflight` frame for the count's drop. No timer, file or frame is added: time passing alone sends no frame (the browser
  slides the windows itself).
- **The means** are windowed means of the `tokens` ring on the `llm_inflight` frame
  (§app.insights/llm-inflight), computed in the browser by `tokenVelocityView()` in
  `src/lib/llm-inflight.ts`: for a window of W minutes, the tokens of the 2W thirty-second slots
  up to and including the current one (by the browser's clock, epoch-aligned; slots after the
  ring's newest are 0, slots older than its oldest are gone), divided by W.
- **The figure and the chart.** The readout is the 5-minute mean, `48k tok/min` (the phone bar's
  `48k /min`): the headline, since the newest minute under-reads while replies stream. The chart
  draws the last 60 thirty-second slots, oldest left and the current slot last, grouped into
  columns: on the Agents row 30 one-minute columns (two slots each), on the phone bar 15
  two-minute columns (four each). A column is the mean per-minute rate of its slots (a slot's
  tokens × 2), on a scale of the larger of 10,000 and the 30 minutes' peak slot — so a trickle
  stays low and a 100k+ load fills the height. A column with any tokens is at least 2px tall, so
  light load reads as low blocks, never as a scribble on the baseline; an empty one isn't drawn.
  Columns are `--color-ink-2` over a 1px baseline in `--color-border-strong`. The Agents row's
  chart (an `aria-hidden` SVG, 18px tall) is drawn at its line's own width in whole pixels: every
  column has the same pitch, the width ÷ 30 rounded down (never under 3px), with a 2px gap from a
  5px pitch and 1px under it, so no column is wider than another; it starts under the working
  count's text, and a muted `30m` ends level with the readout's right edge, the pixels the pitch
  leaves over going between them. The phone bar's chart is 60×16, 3px columns with a 1px
  gap. The **30-minute mean** is a dashed 1px line (2px dash, 3px gap) in `--status-info`, drawn
  behind the columns: a different hue from the neutral columns in both themes, so it never reads
  as their tops, and a different shape (dashed, horizontal), so it never rests on the hue alone;
  the sentence names the figure in words. It is a reference, not a status, so it takes neither
  the accent (kept for the primary action and the live-run mark) nor a warn or error tone. No
  gradient, and nothing moves, except the Agents row's scrub card as it lifts in
  (§app.insights/velocity-scrub).
- **Dense format**, for the readout: under 1,000 the whole number (`840`); 1,000
  to 9,999 one decimal and `k` (`8.4k`); 10,000 and up no decimal (`48k`, `120k`); a million and up
  one decimal and `M` (`1.2M`). A value is rounded once, to the whole token, before it is formatted,
  and a figure that rounds up into the next tier is printed in that tier (`9,999` → `10k`,
  `999,999` → `1.0M`).
- **Three states, as the calls count has them.**
  - **Complete** — every counted process and host keeps a ring: the bare figure, `0 tok/min` (and
    the baseline alone) included. Sentence: "Output tokens a minute: 48k over the last 5 minutes, 12k over 30. Replies still being written aren't counted yet."
  - **Partial** — the ring says some calls' tokens are known missing: the same figure and chart,
    and only the sentence says so: "Output tokens a minute: at least 48k over the last 5 minutes, 12k
    over 30. Some calls' tokens can't be seen. Replies still being written aren't
    counted yet."
  - **Unknown** — no snapshot on this connection, or a server too old to send a ring: the readout
    `–` over the baseline alone, and the sentence "Output tokens a minute: not known yet."
- **Where it shows.** On the foot's Agents row, the readout after the working count and the chart
  under them (§app.insights/sidebar-foot); on the phone bar after the agents figure
  (§app.insights/sidebar-foot-phone); on the spine, no item of its own: the agents tally's name and
  toast, and the Agents doorway's, end with its sentence (§app.session-list/spine). Every one of
  those names carries the sentence; the figure and chart alone are never the only place it is said.
  Per session, each Agents board row has its own 5-minute figure from the same slots
  (§app.insights/session-token-rate), delivered with the Agents page's poll and never on this
  frame; the rows are not shares of this figure and never add up to it.
- **The newest minute is hollow.** Tokens land when a reply ends, so the newest minute reads low
  while replies stream. Its column (the phone's newest two-minute column) is drawn as a 1px
  `--color-ink-2` outline with no fill, a shape and not only a tone, so the dip reads as "not in
  yet", not as slowing down; the sentence's last clause says why. With any tokens it is at least
  4px tall, the least an outline needs to show its hollow; with none yet it draws nothing, like
  any empty column. There is no live estimate.
- **Re-rendered by a local tick.** Between frames the windows and the chart slide with the clock: the sidebar
  re-reads the view every 30 s, only while the ring holds a token in its last 30 minutes and the
  tab is visible. An empty ring, or a hidden tab, runs no timer.

## §app.insights/usage-ledger — The usage ledger: every model call's tokens, recorded once

**Every model call made on this device by Sova or pi (main sessions, the Overseer, org and baton
sessions, workers at any depth, pi or Claude Code, and one-shots: decisions, titles, topic
outlines, image descriptions, compaction, branch summaries, cache warming, the merge queue's branch
summaries) writes one usage record
at its end, and every figure of spend Sova shows is read from these records and priced by one
function.** Standalone `claude` use outside Sova and pi is not recorded.

- **The record.** Token counts only, never a price: input, output, cache read, cache write (with its
  1-hour part when the provider reports it), the provider, the model asked for and the model that
  answered, when the call ended, the session that owns it, that session's parent (a worker's
  session), the kind (`main`, `worker`, `overseer`, `oneshot`), the purpose of a side call
  (`title`, `decide`, `outline`, `vision`, `branch-summary`, `compaction`, `cache-warm`, …, and
  `git-branch-summary`, the merge queue's branch summaries, with their project set, kept apart from
  `branch-summary`, which is a conversation's), the
  working directory and the org project when known, and a key that names the call. A call that
  reports no tokens writes nothing. Each attempt of a retried call is its own record.
- **How a Claude process started.** The first record of each Claude Code child the provider bridge
  launches for a conversation carries `launch`: `how` the conversation reached it (`fresh`, nothing
  before the turn's own user messages, so an overseer's first message with its run note is fresh;
  `resumed`, Claude's own saved copy picked up; `folded` or `joined`, the history re-sent condensed
  in one message; `view`, a memory view sent as written), `why` it was started
  (`new`, `process-start` after a server restart or a reopen, `reaped` after its idle process was
  closed, `ended`, `model`, `effort`, `system-prompt`, `tools`, `cwd`, `diverged`, `desynced`,
  `aborted`, `tool-results`, `nothing-new`, `login-leaving`, `login-picked`, `login-failover`,
  `fork`, `oneshot`), and, when it could not resume a saved copy, `fallback`, why not
  (`login-moved`, `not-continuation`, `settings-changed`, `memory-view`, `resume-failed`). Both are
  short kebab-case words: the parse takes an unknown one as written, and a reader that predates the
  field reads the record without it.
- **Where.** `<agent dir>/usage/v1/<UTC day>/<producer>.jsonl`, one file per process and day, one
  writer per file, one appended line per call; the shape and its strict parse are
  `pi-config/extensions/llm-inflight/usage-record.ts` (builtins only). The server's own main loop
  does nothing for a call but that one append.
- **Recorded at the boundary that already counts calls** (§app.insights/llm-inflight): the pi model
  runtime records each call when its stream ends; a Claude Code CLI (a chat on the `claude-code`
  provider, a Claude Code worker's included) is recorded from its stream, once per Anthropic message id,
  plus what its cumulative per-model totals show beyond those messages (its own subagents, side
  queries, compaction), measured against the last total recorded for that Claude session so a
  resume or a reattach never counts history again; a `claude -p` one-shot and a Jev call are
  recorded from their answers. A `claude-code` chat's calls are recorded from the CLI's stream
  only, never again by the pi runtime.
- **Whose call it is.** A call belongs to the session that registered with the process; a side call
  made for a session (a title, a summary) carries the session, working directory and purpose its
  caller names, so two concurrent side calls never take each other's owner. A worker names its
  parent session.
- **Counted once.** Records are deduplicated by their key, so a replayed stream or a record read
  twice adds nothing. A Claude Code residual record whose key names a `[1m]` model
  (`ccr:<session>:<total>:claude-opus-5-5[1m]`) is a double count, written before 7 Oct 2026 when
  the residual compared the CLI's `[1m]`-keyed totals with messages naming the model without it,
  so it re-added its whole turn: such a record is never folded into any figure, in any day, and the
  developer cache check (§app.insights/usage-resend) leaves it out too. No record written since
  has that key; the one-off repair (§app.insights/usage-ledger-repair) removes the old ones from
  the files. Nothing is recounted from transcripts: spend from before the ledger existed
  is not shown.
- **Off the main loop.** A helper child process of the server reads the records (at its start it
  catches up every day and every file past what it already read, then follows appends), keeps a
  rollup, prices it and answers every query; the server passes its answers to the browser
  unparsed. The helper stopping or restarting loses nothing and counts nothing twice.
- **Priced at read time, at the price in force at each call's own time**
  (§app.project-costs/pricing): a rollup row never spans a price change, and when the price
  history changes the affected days are priced again from the records. Subscription use (Claude
  Code, Codex) is priced at API prices like everything else.
- **Prices are data.** The dated price history lives in `<state root>/model-prices.json`; the
  checked-in seed is only the starting copy when that file is missing. The server pulls models.dev
  every 6 hours and on demand, and a pull only adds dated periods: an old period is never dropped
  or rewritten.

## §app.insights/usage-ledger-repair — Removing the 4–7 Oct doubled residuals from the usage files

**A one-off script, `bun scripts/usage-repair-1m-residuals.ts`, removes the doubled `[1m]` Claude
Code residual records (§app.insights/usage-ledger, "Counted once") from the usage files of
2026-10-04 to 2026-10-07, keeping a backup first.** It reads the agent dir from `--agent-dir`, else
`$PI_CODING_AGENT_DIR`, else `~/.pi/agent`, and no other days.

- **Dry run by default.** Without `--write` it changes nothing: it lists per day and file how many
  lines go, the records removed, the expected drop in dollars, and those days' totals by model
  before and after (`--json` for the same as data), then says to stop Sova's server and run it
  again with `--write`.
- **`--write`.** First it copies the four day folders, and the usage helper's saved snapshots of
  those days, to `<agent dir>/usage/v1-backup-<yyyymmdd-hhmmss>/` beside `v1`, and checks each copy
  byte for byte. Then it rewrites each file without the doubled lines, through a temporary file and
  a rename (a sealed `.jsonl.gz` gzipped again, an unfinished last line kept as it is), and deletes
  those days' snapshots so the helper counts the days again from their files when the server next
  starts, reusing no saved offset or row.
- **It refuses** to write, changing nothing, while a Sova server or usage helper on this agent dir
  runs (read from `/proc` on Linux); when it can't see this machine's processes (no `/proc`, or a
  sandbox's own), unless `--assume-stopped` says the server was stopped by hand; when a day holds a
  half-done helper write (`.sealing`, `.tmp`); and when the backup folder already exists.
- **No notice** on any tab: the totals of those days simply fall once the helper recounts them.
- **Undo.** Stop the server, put the backup's day folders back under `usage/v1` and its snapshots
  back under `sova/usage-ledger/days`, and start it again. The files come back as they were, but the
  ledger still never folds a doubled residual, so the doubled amounts don't return.

## §app.insights/reply-timing — Measured reply timing: each reply's wait, thinking and reply time, recorded once

**Every assistant reply in a chat Sova hosts (a main chat, a worker or team member at any depth, a
hidden chat, the Overseer, a project overseer, a baton session; on pi providers and Claude Code
alike) is timed as it streams, in the one chat loop every hosted chat runs, and a reply that
finishes writes one timing record into a device store beside the usage ledger.** A session open in
the terminal is never timed, and neither is a one-shot side call (a title, a decision, a summary, a
topic outline, an image description, a cache warm, a compaction's summary).

- **What is timed.** *Request sent*: when the agent's own model request goes out, after any wait
  for a provider slot. The first send counts: a request sent again before any part arrived (after a
  rate limit), and pi's automatic retry after a failed attempt, keep the first send's time until a
  reply is measured or the retry ends. *Wait for first token*: from the reply's first send to the
  first part of the reply of any kind (a thinking, text or tool-call part starting, or its first
  characters), so it includes the provider's retries and the backoff between them. A send heard
  outside a request's wait (a cache warm) is never a reply's. *Thinking time*: each
  thinking part's window, from its start to its last characters (to its end when it streamed none,
  as Claude's hidden thinking does), summed when thinking comes back later in the reply; a part's
  end that a provider sends only when the whole reply ends never stretches it. *Reply time*: each
  text and tool-call part's window, measured the same way. A reply *thought* when it wrote a thinking
  part, however short that part's window (its characters can all arrive at once, and Claude's hidden
  thinking can end as it starts); such a reply's output holds its thinking tokens. Times are taken
  when the chat process hears each event; nothing is written per token.
- **Which replies count.** Only a reply that finishes: it stopped, reached its length limit, or
  asked for tools. A reply that errors or is stopped writes nothing. An automatic retry's failed
  attempt writes nothing; the reply that finally succeeds is measured once, its wait running from
  the first attempt's send. A reply
  made while a compaction runs writes nothing. A Claude Code reply in which the CLI rejected a tool
  call's arguments and asked the model again (§app.claude-code-provider/invalid-tool-input) writes
  nothing: the rejected attempt's time is inside it. A Claude login failover inside a turn only
  lengthens that reply's wait for its first token. A reply whose request start was not heard
  writes nothing.
- **The record.** Its key (the session and the entry the reply was written as), when it finished,
  this device, the writing process, the session's kind (`main`, `worker`, `overseer`), the
  provider, the model asked for and the model that answered, the effort level the reply was
  requested at (`off` when none) and the provider-native level it ran at when the provider says,
  how it ended, when the request went out, the wait for the first token, the thinking time and the
  reply time (and within it the text and tool-call time), how many parts of each kind there were,
  every output token, and the provider's thinking-token count only where it reports one. A count
  the provider leaves out is absent, never 0; a 0 reported for a reply that had a thinking window
  is recorded as absent too. No prompt or reply text is kept.
- **Where.** `<agent dir>/usage/perf/v1/<UTC day>/<producer>.jsonl`: one file per chat process
  and day, one writer per file, one appended line per reply, under the usage ledger's rules
  (§app.insights/usage-ledger): a reader takes only terminated lines and deduplicates by key.
  Writing never throws, and never fails or holds up a reply. Records are never pruned and outlive
  their session (deleted or archived).
- **Live.** The chat tags the reply's end with its timing as it goes out, so a client watching the
  reply has it at once (§app.insights/reply-timing-hover).
- **This device only.** Like the Costs tab, the store counts the replies of the chats this
  device's server hosts; a chat a mesh peer hosts is timed on that peer.

## §app.insights/reply-timing-hover — A reply's own timing, on its head

**A measured reply's head (its model name and time) opens a card with that reply's own figures:
resting the mouse on the head opens it, and the time is a button that opens it on a tap or Enter and
keeps it open until a press elsewhere, Escape or a second tap.** A reply with no measurement (an
older one, one from the terminal, one that errored) looks exactly as it did: no card and no button.

- **The card.** First Effort (left out when not recorded). Then the headline: the overall speed
  (every output token over the thinking, text and tool-call writing time) as one large number, with
  every output token and that writing time under it. A reply too short for an overall speed leads
  with its writing time instead, labelled as a time ("Written in"), never under a speed's label; the
  line under it says it wrote too few tokens for a speed when it wrote fewer than 100, else that it
  was too quick for one (under 1 second). Then, under a divider, the reply's parts in the order they
  happened: First token, the wait for the first token; Thinking (only when it thought); Reply.
  Where the provider counts thinking tokens, Thinking and Reply are speeds, else times; a reply
  that wrote tool calls shows its reply time, never a reply-text speed. Nothing is estimated: a
  speed shows only when its part has at least 100 tokens over at least 1 second, and its time shows
  instead. A screen reader hears the card as one line, in the same order.
- **A live reply.** A reply that just finished in front of you gets its card at once: its head shows
  the time it ended, and the card opens before the transcript is read again.
- **Where it comes from.** On wire 2 (§app.harness/wire), an assistant reply's first row carries
  `reply` (a row fact: effort, the wait, thinking and reply time, output, the thinking-token count
  only where the split is real, the thinking and tool-call parts when any) when that reply was measured: on
  `GET /api/transcript` (one lookup in the timing store, §app.insights/reply-timing, per load; its
  light view carries no timing and looks none up, §app.harness/wire) and
  on the chat's hello and appends (the chat's own lookup: one load through the server when the chat
  opens, plus each reply it measures; a pane that attaches while that load is on its way gets its
  one hello when it arrives, whether it brought timings, none or failed; one still waiting after
  1.5 seconds gets its hello then, and again with the facts if they come); and on `/ws/watch`'s snapshot, history and appends
  (one lookup when the watch starts, asked again when an appended reply has no timing yet), so
  every view of a chat shows the card, read-only ones included (a session open in the terminal, a
  chat that can't be opened, a pi worker's pane). A live reply's wire-2 `message.end` carries the same `reply`
  when it finished and was measured. An unmeasured reply carries none; wire 1 never carries it, and
  its frames and rows stay byte for byte.

## §app.insights/performance-tab — The Performance tab (`#/agents/performance`)

**The Agents page's third tab, Performance, shows for each provider and model how fast this
device's measured replies were and how long they thought, and for each effort level that ran how
often and how long it thought, from the timing store (§app.insights/reply-timing).**

- **Route and controls.** `#/agents/performance`, never read as a team key. The Costs tab's
  controls: range chips `7d` · `30d` · `All` (30d by default) and the Provider and Model filters,
  kept in the URL; they apply to everything on the tab. Beside the By model card's title, a Sort
  menu: Most replies (the default), Fastest (highest median overall speed first) or Quickest first
  token (lowest median wait first). A model with no such figure sorts after those with one; ties
  fall to most replies, then provider and model. The sort is kept in the URL too (`sort=fastest`,
  `sort=first-token`, left out for the default), and coming back from Board restores the tab's last
  range, filters and sort.
- **Rows.** One row per provider and model, in five columns, one sentence under the card's title
  explaining them once: the model (its name, then its provider and reply count); overall speed, the
  headline (every output token over thinking and writing time), set larger than the rest; reply
  speed, where the reply text can be split out (no tool calls; thinking absent or counted);
  thinking, the thinking time per reply over the replies that thought; and the wait for the first
  token. Each cell is the median and at most one short muted line: under overall speed, a thin bar
  from the 10th to the 90th percentile with a mark at the median, every row on one scale (0 to the
  highest 90th percentile among the rows shown), and the average beside it; under reply speed, its
  10–90% range; under thinking, how many of the replies thought; under first token, the slow case
  (the 90th percentile).
- **Opening a row** (the chevron on its name; on a phone, a full-width Show Effort Levels button)
  shows an Effort levels panel under it. First, the model's thinking speed in one line. Then one
  line per effort level that ran, in five columns: the level; its replies and how many thought;
  thinking time per reply (median, then average and 10–90% range); thinking tokens per reply; and
  overall speed. Then a level switch, All levels (the default) and each level, each with its reply
  count, left out when the model ran at one level; picking a level marks its line with the
  selected-row tint and as current, and closing the row picks All levels again. Then two spread
  charts for the picked level, thinking time per reply and overall speed, side by side from 768px
  of pane width and stacked under it. Each chart leads with its median, 10–90% range and count, then draws one bar per band
  of values (up to 12; a bar's height is its share of the fullest band), a median line and a 10–90%
  bracket, its axis labelled with the lowest value, the median and the highest. A bar's band and
  count is its accessible name, shown when it is hovered or focused, and the bars are reached with
  the keyboard. A chart's axis is the whole model's, and every level is binned on the model's
  bands, so picking another level moves the bars without re-scaling, and two levels with the same
  spread draw the same heights.
- **Few replies.** Every figure, bar, range, chart and count is gated on that figure's own count
  (the replies it rests on), never on the row's reply total. A figure resting on fewer than 5 shows
  its median and that count (how many were long enough for a speed, how many thought, how many
  replies), with no bar and no range. Each chart is shown or replaced on its own: a replaced chart
  is one short line, its median and its count, then that a chart needs 5 and, at a single level,
  that All levels pools them; a thinking chart where no reply thought says so instead. If neither
  of the model's two chart figures reaches 5, there is no switch and no chart area, only one
  sentence giving the larger of their two counts. A figure no reply can give shows a dash and a
  2–3 word reason, its full sentence for a screen reader: the provider doesn't count thinking
  tokens; every reply wrote tool calls (a reply speed); no reply thought (a thinking figure of a
  group none of whose replies thought); no reply long enough yet. Speeds count only parts with at
  least 100 tokens over at least 1 second; times count every finished reply.
- **Where it comes from.** `GET /api/usage/performance` (range `7d`|`30d`|`all`, provider and model
  filters, time zone; main listener only) answers from the usage helper, relayed unparsed: one row
  per provider and model as the Costs tab names it (most replies first), each opening into one line
  per effort level that ran, every figure counting this device's measured replies whose local day
  falls in the range. Each figure gives its reply count, median and mean; from 5 replies also its
  10th and 90th percentile and log-spaced bins (at most 12); an effort level's bins are its
  model's bands, so they line up. `since` is the first measured reply on this device, null before
  any.
- **Says what it counts.** The tab says it counts this device only and since when replies were
  measured, that a range needs 5 replies, and what a speed needs. Before the first measured reply
  it says speeds appear as models answer.
- **When the helper is down** the tab says the counter isn't running yet and that nothing was lost,
  as the Costs tab does.
- **Phone.** Under 560px of page width each model is a card with no sideways scrolling: its name,
  provider and reply count; the overall speed as the headline with its bar across the card; reply
  speed, thinking and first token side by side, each with its line; then Show Effort Levels.
  Opened, the effort lines read as a short list, the switch wraps, and the two charts stack.

## §app.insights/usage-resend — What re-sending a conversation's history cost

The usage helper answers, per conversation, what was spent re-sending its history to a new Claude
process and why, from the records' `launch` (§app.insights/usage-ledger). A re-send is the first
call of a launch whose `how` is `folded` or `joined`; its cost is that call's input and cache-write
spend at the price in force (its output is the reply, counted as usual). `GET /api/usage/session`
and each of `GET /api/usage/costs`' top sessions carry `resend` when the conversation had any
launch with `launch` recorded: the re-send dollars and tokens, how many launches re-sent and how
many picked up Claude's saved copy, and the reasons (each `why` with its `fallback`), costliest
first. A conversation's own calls only: its workers and side calls are not in it, and records from
before the field existed count nothing. A developer check (`pnpm run claude:cache-check`) reads the
ledger files only, never calls a model, leaves out the doubled `[1m]` residuals the ledger leaves
out (§app.insights/usage-ledger), and prints per kind of conversation the share of its Claude
spend that went to re-sending history and the top reasons; for records without `launch` it
estimates a re-send from the token pattern (a cache write over 5,000 tokens where the cache read
falls short of the call before it by at least 5,000).

## §app.insights/usage-resend-display — Re-sent history beside a conversation's spend

Wherever a conversation's spend is shown with its re-sends (§app.insights/usage-resend) — each row
of the Costs tab's Top sessions (§app.insights/cost-history) and the Spend section of the session
pane's Usage tab (§app.subagents-pane/tabs), under its headline — one compact line says what
re-sending its history cost: `Re-sent history {n}× · {$x} · {p}% of its spend` (the Usage tab:
`of the main thread`, since the re-sends are the session's own conversation only; a share under 1%
reads `under 1%`; with no price, the tokens stand in for the dollars and the share is left out).
The re-sent dollars are already inside the spend beside it, never added to it. When the re-sends
are a quarter of that spend or more, the line is set in ink rather than muted, so an expensive
conversation stands out by its words and weight, never by color alone. The line is a disclosure
(`<details>`), opened by a tap, a click or the keyboard, never by hover alone: inside, one sentence
— "Each time, a new Claude process was sent the whole conversation again." — then one row per
reason, costliest first, `{reason} · {n}× · {$x}`, the reason in plain words (server restarted or
chat reopened, set aside while idle, settings or instructions changed, history rewound, branched or
compacted, Claude login changed, …; a reason the browser doesn't know shows as written), with the
reason Claude's saved copy wasn't picked up after it: `couldn't pick up its saved copy: {why}`
(login moved, the history changed since, settings changed, memory mode rebuilds its history,
picking up failed). When some launches picked up the saved copy instead, a last line says so:
`Picked up Claude's saved copy instead {n}×.` A conversation that re-sent nothing shows no line,
and neither does one whose launches were never recorded.

## §app.insights/cost-history — The Costs tab (`#/agents/costs`)

**The Agents page's Costs tab (beside Board, §app.insights/team-cards, Performance,
§app.insights/performance-tab, and Time Spent, §app.insights/time-tab) shows this device's spend at API prices from the usage ledger
(§app.insights/usage-ledger).**

- **Route.** `#/agents/costs` opens the Costs tab; it is never read as a team key. The filters live
  in the URL, so a reload or a shared link keeps them.
- **Controls.** Range chips `7d` · `30d` · `All` (30d by default), and beside them multi-select **Provider** and
  **Model** filters; the model choices narrow to the selected providers. The range and both filters
  apply to every section below.
- **Sections.** Stats: Total, Main sessions, Workers, One-shots, each a dollar figure with a small
  line under it, its cache hit rate (`96% from cache`; with no cache read or write in it, "No cache
  use reported"). A daily cost bar chart (local days). Tables by provider (tokens · hit rate ·
  cost), by model (Model · New input · Cache reads · Hit rate · Output · Cost, below), by kind and by project
  (registered projects, code checkouts, the Overseer and Other folders, §app.insights/cost-by-project).
  Top sessions, most expensive first; a click opens
  the session, and a row whose conversation re-sent its history says so under its name
  (§app.insights/usage-resend-display).
- **Cache hit rate.** The share of input tokens read from cache: cache read ÷ (input + cache read +
  cache write), output left out, in whole percent (`<1%` and `>99%` at the edges, never a rounded
  `0%` or `100%` that isn't exact). A table row with no cache read or write shows `—`, its `title`
  "No cache use reported for this model." (a provider row: "… for this provider."); such rows still
  count their input in a card's rate. A rate only: no figure of money saved. A Hit rate cell's
  `title` reads `{reads} of {new input + reads} input tokens read from cache`.
- **By model.** **New input** is the input tokens not read from cache: uncached input plus cache
  writes, so a provider that bills its new content as cache writes (Claude Code) and one that bills
  it as plain input read alike; its `title` gives the split, `{uncached} uncached · {writes}
  written to cache` (`91k uncached · 162.6M written to cache`). **Cache reads** is the cache read
  tokens alone. There is no separate cache write column: writes show in New input's `title` and in
  the row's breakdown.
- **A model row opens to where its cost went.** A click anywhere on the row (not one that ends a
  text selection), or Enter or Space on its name, opens or closes it; the name is a button with a
  chevron that turns when open (`aria-expanded`, `aria-controls` the detail row; screen readers
  hear ", show where {model}'s cost went" / ", hide …"). Every row starts closed and any number
  can be open. An open row stays open through the tab's refresh and a change of range or filter
  while its model is still listed; a model that leaves the table comes back closed. The open state
  is not in the URL. The open row shows **Where {model}'s cost went**: one horizontal bar in four
  parts, each as wide as its share of the row's dollars, then a legend in one fixed order, never
  sorted by size: **Cache writes, Cache reads, Output, Input**. Each part shows its dollars, its
  share of the row's cost in whole percent (`<1%` and `>99%` at the edges, as Hit rate) and its
  token count (`{n} tok`). Hovering Cache writes splits it into 1-hour and 5-minute writes, each
  its dollars and tokens (screen readers get the split as text). The parts are ink shades told
  apart by label and order as much as by shade, never by color alone.
  - **No price.** A model with no price on record shows the token split only and "No price on
    record, so no cost split."
  - **Free.** A model that costs nothing shows the token split only and, for a local model, "It
    runs on this device, so it costs nothing." (otherwise "It costs nothing, so there is no cost
    split.").
  - **Partly priced.** The dollars and shares split the priced calls only; each part's tokens
    still count every call, and a note says so: "{n} tokens had no price: the dollars split the
    priced calls, the token counts cover every call." (1: "1 token …").
- **Prices.** "Prices as of {date}" with the last change found, and a **Refresh Prices** button that
  pulls the prices now (§app.insights/usage-ledger); it says so when pulling is off or the prices are
  still the starter list.
- **When the helper is down** the tab says the counter isn't running yet and that nothing was lost;
  it never shows another count.
- **This device.** The tab says it counts this device only.
- Works at phone widths: tables stack under 560px of page width. Stacked, By model keeps one block
  per model; tapping the model's name opens its breakdown under the block, the legend one part per
  line with its tokens under its name. Where a table scrolls sideways, an open breakdown keeps to
  the visible width.

## §app.insights/cost-by-project — The Costs tab's By project table

**The Costs tab's By project table (§app.insights/cost-history) has one row per registered
project, one per code checkout on this computer that is no project, one Overseer row and one
Other folders row, and its rows add up to the tab's Total.** Every call is in exactly one row,
decided from the folder it ran in (its working directory), once per distinct folder:

- **Overseer.** A call that ran in the Overseer's folder (`<state root>/overseer`) or in an
  attached organization's workspace (`<state root>/workspaces/<org>`, or the folder the org is
  attached from) is the Overseer's: the global Overseer's conversations and each organization's
  sessions are one row, "Overseer".
- **Registered projects.** Otherwise a call belongs to the registered project whose folder it ran
  in, by the same rule as the sidebar (§app.projects/folder-sessions): the project's root, a folder
  inside it, or a folder inside one of its worktrees, a worktree that no longer exists included
  (`<root's parent>/.worktrees/<root's name>-…`); the deepest root wins. Unlike the sidebar, a
  worktree folder still on disk whose checkout is gone (its `.git` removed, a husk left, in no
  checkout) counts as gone, so it is its project's too. A call the ledger records
  with a project id is that project's. An archived project keeps its row, marked "archived". A
  project overseer's conversation runs in its project's root, so it counts in its project's row. The
  row shows the project's name.
- **Any other Overseer call** (a call recorded as kind `overseer` whose folder is in no project)
  is in the Overseer row.
- **Code checkouts.** A folder in no project that sits in a git checkout on this computer gets that
  checkout's row, named after the checkout's folder: walking up to the first `.git`, a folder there
  is the checkout; a `.git` file names its main checkout, so a linked worktree and its subfolders
  roll into the main checkout's row. A folder that no longer exists, or a husk in no checkout, is
  the checkout's when it was one of its worktrees as Sova names them (`<x>/.worktrees/<name>-…`
  beside an existing checkout `<x>/<name>`); a folder that no longer exists also when it sat inside
  an existing checkout. Git is never run.
- **Other folders.** Everything else is one row, "Other folders", always last whatever it cost:
  temporary and scratch folders (the system's temp folders, even holding a repository), folders
  that no longer exist and were never in a checkout, folders inside Sova's agent folder (a remote
  session's stand-in folder), and calls that name no folder.
- **Hover.** A project row's `title` says where its spend comes from: its root, then "Every
  session in this project's folders, worktrees included.", since it counts every session there and
  can be higher than the project page's Cost card (§app.project-costs/scope); an archived one adds
  " Archived.". The archived mark is a muted `archived` line under the name.
  A checkout row's: its path, then "Every session in this checkout, worktrees included." The
  Overseer row's: "The Overseer's and your organizations' conversations." Other folders': "{n}
  folders that are no project or checkout, and calls with no folder." (1: "1 folder …").
- **Order.** Most expensive first, Other folders last.
- **Unchanged.** The Total, the daily chart and every other table and stat are not affected by
  this grouping.
- **Wire.** Each row carries `kind` (`project` · `folder` · `overseer` · `other`), `name`, `path`
  (a checkout's folder, a project's root), `folders` (how many distinct folders it holds) and
  `archived` when it applies, beside `project` (the project id) and `cwd` (a checkout's folder) for
  an older browser. A browser shows `name` when it is there, else as before.

## §app.insights/time-tab — The Time Spent tab (`#/agents/time`)

**The Agents page's fourth tab, Time Spent, after Performance, shows how long you were at this
computer's sessions and how long its agents worked, summed across every session, by day and by
project.** A session's own figures stay on its own Time Spent tab (§app.subagents-pane/time-spent),
which is unchanged.

- **Route and controls.** `#/agents/time` opens it; it is never read as a team key. Range chips `7d`
  · `30d` · `All` (30d by default) and a **Project** menu: All projects (the default) or one By
  Project row, by name, Other folders last. Both live in the address, so a reload or a shared link
  keeps them, and they apply to everything on the tab; coming back from Board restores the tab's last
  range and project. While it shows, the board's polls rest.
- **The tab strip on a narrow screen** scrolls sideways, and the selected tab is brought fully into
  it, moving the strip only, never the page, so Time Spent, the last, is never cut off on a phone.
- **Headline.** Four figures, each with one short muted line under it:
  - **You**: your time at any session (§app.insights/time-tab-your-time), and under it your average
    per day that holds any of it ("No day of yours recorded" with none).
  - **Agents**: the agents' working hours (§app.insights/time-tab-agent-time), and under it the
    share the workers did ("No agent time" with none). Waiting On Workers is never in it.
  - **Agent Hours Per Your Hour**: Agents ÷ You over only the days that hold any of your time, so
    days from before your time was recorded, and days you weren't here, don't swell it; `—` with
    none of your time. Its `title` gives both sums and the day count.
  - **While You Were Away**: the agent hours that fell in moments you were at no session, and under
    it their share of Agents.
- **Daily chart.** "Hours per day": one bar per local day of the range (All starts at the first day
  with any time), its height the day's agent hours, with your hours drawn inside it as a darker bar
  on the same scale. Over 62 days the bars are weeks starting Monday ("Hours per week"), as on the
  Costs tab. A bar's days, You and Agents are its accessible name, shown in the chart's head when it
  is hovered or focused; otherwise the head gives the highest figure. Bars are ink shades, never colour alone;
  the accent marks only the selected tab and pressed chips.
- **Sections.** Under the chart, a switch picks one section at a time: **Your Time** (the default),
  **Your Messages** (§app.insights/time-tab-messages), **Agent Time**, **By Project** and **Top
  Sessions** (§app.insights/time-tab-tables).
- **Durations.** Hours and whole minutes (`3h 05m`, `45m`, `0m`); a ratio with one decimal and `×`
  (`5.6×`; from 100, whole).
- **Plain numbers.** Nothing is flagged, ranked against a target, warned about or commented on.
  Sorting a table is the only ordering.
- **Says what it counts.** A foot line says the tab counts this computer only, and since which day
  your time, agent time and tool time are each recorded. Another computer's sessions are counted on
  that computer; no total across computers exists.
- **Empty.** Before anything is recorded in the range: "No time recorded {in the last 7 days | in
  the last 30 days | yet}." then "Figures appear here as you work."
- **When the usage helper is down** the tab says the counter isn't running yet and that nothing was
  lost, as the Costs tab does, and shows no other figure. Another failure reads "Couldn't load time
  spent." with Retry.
- **Polling.** It reads again every 60 seconds and on the page's Refresh, in place, keeping scroll,
  focus and an opened row.
- **Phone.** Under 560px of page width every table stacks, one block per row, with no sideways
  scrolling.
- **Where it comes from.** `GET /api/usage/time` (range, project, time zone; main listener only),
  answered by the usage helper from this computer's Time Spent records, its reply timing
  (§app.insights/reply-timing) and tool-run records (§app.insights/tool-run-timing), its usage
  ledger (§app.insights/usage-ledger) and its message labels, relayed unparsed. The server adds
  whether message labels are on. Scripts read it as `usage.time`, a look in the catalogue
  (§app/settings-commands); being listed doesn't open it to agents.

## §app.insights/time-tab-your-time — Your time across sessions

**You on the Time Spent tab is the sum of this computer's Time Spent records
(§app.subagents-pane/time-spent-record) over the range, every second counted once.**

- **Same seconds as a session's tab.** A second counts toward You exactly as it counts toward a
  session's You (§app.subagents-pane/time-spent-counting): one clock per computer, so two devices at
  one moment add one second. A day is a local day in the browser's time zone.
- **Your Time.** The same activity rows as a session's breakdown, summed across sessions: Reading,
  Typing, Dictating, Scrolling, Reviewing Changes, Reviewing Screenshots, Viewing Tours, Other, each
  with a bar and its time: Reading first, then the rest largest first. A row with no time doesn't
  show. Reading opens on click
  to Main Thread, Alignments and Workers, which add up to Reading. The rows add up to You.
- **While You Were Away.** Agent hours (§app.insights/time-tab-agent-time) are cut against the
  moments any of your time was counted, at any session: what falls outside them is While You Were
  Away, whichever session the agent worked for.
- **Deleted sessions keep their hours.** Deleting a session, Clean Up included, keeps its hours in
  every total here: the day's You, its project's row in By Project and each activity row. Only those
  hours are kept, in 15-minute buckets by folder and activity, in the usage helper's own file
  (`<state root>/usage-time/you-v1.jsonl`, outside its snapshots); never the session's name, title
  or any text. Its own Time Spent tab and its Top Sessions row go with it. Removing the helper's
  snapshots and restarting it changes no day's You.
- **How they are kept.** A bucket is kept once it can no longer change (about 6 hours on), and a
  deleted session's remaining buckets the moment its record goes: a delete first asks the helper to
  keep them, waiting at most 1.5 seconds (a Clean Up's deletes share one 1.5-second wait), and the
  helper also keeps them when it sees the record gone. **Stated limit:** if the helper is down
  through the delete, up to about the last 6 hours of that session's You are lost.
- **Since when.** Your time exists only from the day Time Spent reached this computer; the foot line
  says that day. Earlier days have no You and are left out of Agent Hours Per Your Hour.

## §app.insights/time-tab-agent-time — Agent time: who, on what, which model

**Agents on the Time Spent tab is the time this computer's hosted chats spent on their replies and,
from the day tool runs were first recorded, running their tools; a chat waiting on its own workers is
shown apart and never added.**

- **What counts.** Each measured reply's whole window, from its request going out to its end
  (§app.insights/reply-timing), and each recorded tool run (§app.insights/tool-run-timing). A
  session's tool calls that overlap count once (three 1-minute calls at once are 1 minute), its
  waits on workers merged apart. Chats working at once each add their own hours, so Agents can pass
  the hours in a day; a window crossing midnight is split between its days. A deleted or
  archived session's agent hours stay, as its records do. A session open in a terminal and a
  one-shot side call are never timed, so never counted.
- **Tools from their first day.** Days before tool runs were first recorded on this computer count
  reply time only; the foot line says from which day tools are counted, and while the range starts
  before it, so does Agent Time: "Running Tools is counted from {date}; earlier days count reply
  time only." (none yet: "Running Tools isn't recorded yet: agent time is reply time only.").
- **Waiting On Workers.** Time a chat spent in a tool waiting on its own workers or team (a wait on
  a worker it started) is shown on its own line, **Waiting On Workers**, under Agent Time, and is
  never added to Agents, Running Tools, While You Were Away, Agent Hours Per Your Hour, By Project or
  Top Sessions. So a main thread waiting 2 hours on a worker that works those 2 hours adds 2 hours to
  Agents, not 4.
- **Agent Time** shows three groups, each row a bar and its hours, largest first:
  - **Who Worked**: Workers (workers and team members at any depth), Main Threads (every other
    session's own chat) and Overseer (chats the timing records mark as an overseer's). They add up
    to Agents.
  - **On What**: Thinking and Writing (the reply's thinking and reply time), Waiting For The Model
    (the rest of the reply's window, its wait for the first token included) and Running Tools. They
    add up to Agents.
  - **By Model**: each model's reply time (waiting, thinking and writing), named as the Costs tab
    names it; tool time belongs to no model, so these add up to Agents less Running Tools.
  Then Waiting On Workers, set apart, with "Not in Agents." under it.

## §app.insights/tool-run-timing — Tool runs, timed from now on

**From the day this ships, every tool call a hosted chat runs (the chats §app.insights/reply-timing
times) writes one timing record when it ends: its session, the tool's name, when it started, when it
ended, and whether it was a wait on the chat's own workers (`agent_wait`).**

- **Its own record.** It is written when the tool ends, never folded into the reply's record, which
  is written before the reply's tools run. A tool that ends after the chat stops still writes its
  record, so a 30-second tool run with no reply after it counts 30 seconds.
- **Under the timing store's rules.** Beside the reply timing records
  (`<agent dir>/usage/tools/v1/<UTC day>/<producer>.jsonl`), one writer per file, append only; writing never throws, and never fails or holds up a tool or a reply. Of the tool it keeps
  its name only, never its input or output. Records are never pruned and outlive their session.
- **Older chats.** A chat on code from before this writes none; readers treat that as no tool time,
  never as an error.
- **Any harness.** It is recorded the same way whichever agent harness runs the chat.

## §app.insights/time-tab-tables — By Project and Top Sessions

- **By Project.** Columns Project · You · Agents · Agent Hours Per Your Hour · Cost. Its rows are
  exactly the Costs tab's By project rows (§app.insights/cost-by-project): the same grouping by the
  folder each session ran in, the same names, archived marks and `title`s, so a project reads the
  same on both tabs. Cost is that row's spend at API prices over the range, every kind of call, as
  the Costs tab gives it with no filter. The ratio shows `—` for a row with none of your time. Most
  of your time first, Other folders last.
- **Top Sessions.** Up to 20 top-level sessions with the most of your time in the range, most first:
  Session (its title, its project under it) · You · Agents · Cost, where You, Agents and Cost
  include its workers' at any depth, so a worker has no row of its own. A click opens the session. A deleted
  session has no row; its hours stay in the totals (§app.insights/time-tab-your-time).

## §app.insights/time-tab-messages — Your Messages across sessions

**The Time Spent tab's Your Messages section totals, across this computer's sessions, the
labelled rows a session's Your Messages gives (§app.message-labels/time-spent-tab).**

- **Rows.** Specifying, Directing, Reworking, Asking and Unsorted, each with how many messages and
  the time credited to them (§app.message-labels/crediting: your seconds in its session since the
  message or action before it), in that order. A row with no message doesn't show. They don't add up
  to You: unlabelled messages and time after your last message are left out.
- **Which day.** A message counts on the local day it was sent. Sova keeps each message's send time
  with its label from the day this ships (§app.message-labels/labelling); a label stored before
  then counts on the day it was labelled, and while any in the range does, the section says so in
  one muted line: "Messages labelled before {date} count on the day they were labelled."
- **The switch off, or no label.** With message labels off the section isn't offered, as on a
  session's tab; labels stored before show again once it is back on. A range with no labelled
  message says "No labelled messages in this range."
- **Deleted sessions.** A deleted session's labels go with it (§app.message-labels/labelling), so its
  messages leave this section; its hours stay in You.

## §app.insights/usage-model-rows — One row per real model

The by-model tables (the Costs tab's, and the session pane's Usage tab, one row per model × origin)
group a Claude call by the catalog model that answered it (§app.claude-code-provider/catalog): its
recorded answer mapped through the catalog's answer ids, with any `[1m]` dropped, else the model
asked for, through the catalog or the legacy table (§app.claude-code-provider/legacy-ids). So
`opus[1m]`, `opus` and `claude-opus-5-5[1m]` calls that Opus 5.5 answered are one "Opus 5.5" row,
and a Haiku call inside an Opus session keeps its own "Haiku 4.5" row. The row's `title` lists the
ids that were asked for. A Fireworks call is grouped
by the version asked for, so "GLM 5.3 Flash (US)" and "GLM 5.3 Flash" are two rows, each at its own price
(§app.project-costs/pricing). A call answered by another model than the one asked for stays apart
(§app.claude-code-provider/model-identity), and a Claude id the catalog doesn't know keeps a row of its own, read by its name where it is a
standard id (§app.claude-code-provider/model-names). A
model Claude Code has dropped keeps its rows (§app.claude-code-provider/model-table). The Model filter offers the same rows; a link that names an old key
(`claude-code-cli/opus[1m]`) selects the row it now belongs to. Every total is unchanged: only the
grouping moves.

## §app.insights/velocity-scrub — Scrubbing the token chart: one minute's figures

**The Agents row's 30-minute chart (§app.insights/token-velocity) reads out any one of its
columns: the pointer picks a column, the column stands out, a 1px cursor line runs through it, and
a small card floats above the pointer with that minute's figures.** Of the token charts, only the
Agents row's scrubs — on the desktop foot and inside the phone foot sheet (§app.insights/sidebar-foot,
§app.insights/sidebar-foot-phone); the phone bar's 60px chart never does, and nor do the usage
meters' bars. The Usage page's burn charts have a readout of their own in this same card
(§app.insights/usage-burn).
Browser data only: the card reads the same `tokenVelocityView()` the chart draws from, so the two
can't disagree, and nothing is fetched, sent or stored.

- **Picking a column.** With a mouse, hovering the chart's line picks the column under the
  pointer (`columnAtX()` in `src/lib/llm-inflight.ts`: the x from the chart's left edge ÷ the
  pitch, clamped to the first and last column, so the pixels the pitch leaves over and the `30m`
  label pick the newest). Leaving the chart, or Escape, ends it; Escape keeps it hidden until the
  pointer leaves the chart. A click still opens Agents. With a thumb or a pen, holding the Agents
  row still for 500ms (the session rows' hold, `createHoldGesture`, 10px of drift allowed) starts
  it, with a short buzz where the phone has one (`navigator.vibrate(10)`); then dragging left and
  right moves the pick, the row keeping the pointer and the sheet not scrolling under the finger
  until it lifts. A touch that moves before the hold is a scroll, and a quick tap still opens
  Agents. Letting go, or a cancelled touch, ends it, and the click and context menu the hold
  leaves behind are swallowed, so a scrub never navigates. The row takes no long-press callout or
  text selection. While the ring is unknown nothing scrubs.
- **The chart while picking.** The picked column is drawn in `--color-ink` (the hollow newest
  column as an `--color-ink` outline) while every other column dims to 40% opacity, and a 1px
  `--color-ink` cursor line runs the chart's height through the picked column's centre, on whole
  pixels; an empty column shows the line alone. The baseline and the dashed 30-minute mean keep
  their look. The pick is a line and a fill, never a hue alone. With nothing picked the chart is
  exactly §app.insights/token-velocity's.
- **The card's words**, three lines (`velocityColumnAt()` in `src/lib/llm-inflight.ts`):
  1. The column's time span, mono, on a 24-hour clock in whole minutes, each end rounded down to
     its minute, never seconds: `14:06–14:07`, a column starting on the half minute included;
     the hollow newest column reads `Now`.
  2. Its rate in the row's figure style, the figure semibold ink and the unit muted:
     `38k tok/min` (`denseCount`), prefixed `at least` while the ring is partial.
  3. A muted caption: `3.1× the 30-min average` (the column's rate ÷ the 30-minute mean, one
     decimal); for a column with no tokens `No output`. The hollow newest column is a minute not
     yet over, whose replies count when they finish: with tokens its caption reads as partial,
     `So far this minute · 1.2× the 30-min average`; with none, `Nothing yet this minute`. It
     never claims replies are in progress.
- **The card's look** is the drag ghost's (§app.session-list/drop-overlay): surface fill,
  `--r-lg`, `--shadow-3` and the same 120ms lift (scale .96 to 1), but a neutral 1.5px
  `--color-border-strong` edge, never the accent. The two share one stylesheet rule, so they
  can't drift apart. It is fixed to the window over everything (the sheet and the toasts
  included), placed by a transform, and never takes the pointer.
- **Always above the pointer.** The card is centred on the pointer's x and its bottom edge sits
  14px above a mouse pointer's tip, or 40px above a finger or pen, so the finger never covers it.
  It stays 8px inside the window's left and right edges, and only when there is no room above
  (the window's top) does it go the same distance below. It follows with no transition.
- **Time passing.** The 30 s tick that slides the chart re-reads the picked column too: the
  pointer stays on its column index and the card follows what is now there.
- **Reduced motion.** The lift collapses under the global reduced-motion rule; the card reads
  completely from its end state.
- **Accessibility.** The card and the cursor line are `aria-hidden`, and nothing is announced per
  step: the scrub is an accelerator for the pointer, and the row's `aria-label` keeps the
  velocity's full sentence. While a mouse scrubs, the row's `title` is dropped, so the browser's
  tooltip never covers the card, and it comes back when the pointer leaves the chart.

## §app.insights/aggregate-chips-live-vs-working — Aggregate chips: "Live" vs "Working"

- **Live** is session-level: a TUI has the file open. It keeps the accent everywhere and says
  the same word everywhere: §app/session-list's sidebar row carries it as a **static** `TUI` lead mark before
  the title (no dot), and the session head as a **static** `TUI` chip. The pulse moved to Busy and to
  running work; no TUI mark pulses anywhere (§design.ground-rules/motion).
- **Working** is worker-level: a subagent is mid-task. On a member row it's
  `.chip-accent.chip-live` "Working", and pulses only when live-sourced (see Team cards). The one
  aggregate that also says "working" of a session's own turn is the working count's sentence, on
  the foot's Agents row and the spine's tally, which names the two apart: "7 agents working now: 2
  sessions and 5 subagents" (§app.session-list/working-now).
- **Aggregates are neutral** `.chip.chip-count`, with no dot and no pulse, so each row has only
  one pulsing thing:
  - **Session rows (§app/session-list):** no chip. While `live?.workers?.working ≥ 1` the row's
    activity column, on its left, shows the number of subagents working, a small muted figure that
    pulses only when the chat itself isn't replying (a replying row's dot pulses instead, so one
    thing moves); its `title` and the row's accessible name say it in words ("3 subagents working
    now"). It never takes the lead mark's place before the title.
  - **Session head:** no chip at all, working or not, team or not. The count is in the chat's
    subagents trigger and the session pane, and the head's row goes to the title and
    the context readout (§chat.context-window/width-budget). The Agents page, the composer's
    subagents trigger and the session pane keep their own counts.
  - The mark inside a sidebar session row is **never** a link or a button: it is part of the
    row's link, which opens the session. The foot's Agents row is still the way to the page from
    the sidebar.

## §app.insights/usage-page-and-agents-page — Usage page (`#/usage`) and Agents page (`#/agents`)

Both pages share one shell: a `.session-head` and a `.insights.pane` containing
`.insights-inner`.

```html
<!-- #/usage -->
<header class="session-head">
  <a class="button button-icon button-ghost app-back" href="#/" aria-label="Back to Sessions">…</a>
  <div class="session-head-main">
    <h1 class="session-head-title" tabindex="-1">Usage</h1>
    <p class="session-head-meta">Updated 2m ago</p>            <!-- never read: Not read yet -->
  </div>
  <button class="button button-icon button-ghost" aria-label="Refresh Usage">…refresh…</button>
</header>
<section class="insights pane" aria-label="Usage">
  <div class="insights-inner">
    <!-- stale banner here; no section head, since the h1 names the page -->
    <div class="usage-groups">…one .card.usage-rows per provider type, containing its rows…</div>
  </div>
</section>

<!-- #/agents and #/agents/{teamKey}: the Agents board (§app.insights/team-cards) -->
<header class="session-head">
  <a class="button button-icon button-ghost app-back" href="#/" aria-label="Back to Sessions">…</a>
  <div class="session-head-main">
    <h1 class="session-head-title" tabindex="-1">Agents</h1>
    <p class="session-head-meta">2 working · 5 live · $3.40 today · 3 unmerged</p>   <!-- Costs tab only -->
  </div>
  <button class="button button-icon button-ghost" aria-label="Refresh Agents">…refresh…</button>
</header>
<section class="insights pane" aria-label="Agents">
  <div class="insights-inner">
    <div class="board-bar">…host menu (mesh on) · search · filter chips · "{n} sessions live or open in Sova" with the totals (the head meta's only copy on this tab)…</div>
    …one group per state with rows, each a card of .board-row, one per session…   <!-- none: ONE .empty instead -->
  </div>
</section>
```

- **Split.** Usage and agents never share a page. The Agents page is the board
  (§app.insights/team-cards): one row per session, in the project Sessions tab's groups, saying
  where it belongs, its activity (its tokens a minute while it writes) with what it has spent, its
  branches' state. When nothing is in view, its whole body under the bar is one `.empty`
  (§design/copy-deck): the live fact first ("{n} sessions live." or "No session is live right
  now."), then the absence for the chip or search in force.
- **Tabs (Agents).** Under the head the Agents page has four tabs, Board (everything this section
  and §app.insights/team-cards describe), Costs (§app.insights/cost-history), Performance
  (§app.insights/performance-tab) and Time Spent (§app.insights/time-tab), at `#/agents`,
  `#/agents/costs`, `#/agents/performance` and `#/agents/time`.
- **Head meta (Agents).** `{w} working · {l} live · {$} today · {u} unmerged`: sessions in the
  Working state and live sessions among the rows the board lists, every listed host's
  (§app.insights/team-cards), this device's spend since local midnight at API prices, every
  call of every kind (§app.insights/usage-ledger, `GET /api/usage/today`; left out before its
  first answer and while nothing was spent today), and distinct
  unmerged branches among this host's worktrees read so far (left out before the first reading).
  The spend and the unmerged branches stay this host's, and the line says so: with the mesh on
  and the host filter on `All hosts`, "on {this host}: " goes before the spend ("2 working · 3
  live · on flow: $496.61 today · 12 unmerged", this host named as the host menu names it);
  narrowed to another host, the spend and unmerged parts are left out ("2 working · 3 live");
  narrowed to this host, or with the mesh off, it reads as above. The
  line's `title` says what each figure counts; with the mesh on (more than one host known): "Sessions
  working and sessions live on the board, whichever host they're on; what {this host} has spent
  since midnight at API prices (every call, subscriptions included); and unmerged branches in
  {this host}'s worktrees read so far." It shows once at every width: on the Board tab
  only on the count line directly above the board (§app.insights/team-cards), never in the head;
  on the Costs, Performance and Time Spent tabs, which have no count line, in the head.
- **Rows (Usage).** The Usage page lists provider types as separate `.card.usage-rows` surfaces in
  `.usage-groups`, with visible page-background spacing between types (§app.insights/usage-cards).
  Each row spans its provider surface, so a short row is never stretched to a taller neighbour's height. Its layout steps at 640px and 960px of the `insights` container
  width. The container is named, per the skill.
- **Polling** (frontend's call on intervals). Update in place and keep scroll position and
  focus. Don't show a skeleton again after the first load. The board keys its rows by session
  path, so a poll keeps an open ⋯ menu, a Land confirm and a rename field as they were.
- **Loading** (first load, after 300ms). The Usage page shows a skeleton in the rows' shape: one
  stack of 5 separate provider cards, each a title line beside 2 meter lines. The Agents page shows 1 skeleton list until the session list has loaded.
  Put `aria-busy` on `.insights-inner`.
- **Request error.** Show `.banner-error` at the top of `.insights-inner` with Retry: "Couldn't
  load usage." or "Couldn't load agents." Any data already loaded stays visible below it. The
  worktrees request never raises one (§app.insights/subagent-cards).

## §app.insights/usage-detail-reachability — Reading all of the TUI usage detail

The TUI `/usage` detail keeps every reported provider section and its error, freshness and reset information reachable when the content is taller than the terminal, including a 24-row terminal, by scrolling or paging rather than silently truncating the tail.

- Keep the overlay inside the terminal bounds. Its title and navigation/close hints remain visible while the content moves through a bounded viewport.
- Keyboard navigation can reach the first and last content rows, with visible position or remaining-content feedback; reaching an edge does not close the overlay or discard data. Escape retains its existing close behavior, and refresh retains its existing meaning.
- Apply reachability to the full detail, not only Ollama: adding Ollama activity/credits must not hide another provider's detail or error. No extra provider fetches, credential changes, status meaning changes or new web behavior are introduced by navigation.

## §app.insights/ollama-activity — Ollama Cloud's reported activity

Ollama Cloud activity readings show the provider's actual interval, reported USD, requests and separate input, cached-input and output tokens; the Usage page adds a daily USD trend with partial days marked, without inventing a quota.

- **Source and shape.** Accept the inspected activity response with `range`, `scope`, `granularity`, `from`, `until`, `totals` and `buckets` (the inspected selection is `7d`, `self`, `day`). Totals and bucket metrics are `request_count`, `usage_usd`, `input_tokens`, `cached_input_tokens`, `output_tokens`. `request_count` is required in totals and every reported bucket as a safe nonnegative integer; an absent or malformed request count makes that activity response unavailable. USD and token metrics may be omitted for legacy requests: a missing metric is unknown, never zero, and does not erase other valid reported metrics. Preserve the actual reporting bounds and scope; do not silently assume every response spans a reset cycle or every bucket a complete day. Normalize only valid finite nonnegative metrics when present and valid ordered reporting bounds. Invalid required reporting metadata is unavailable, never a successful all-zero reading. Unknown response fields do not become quota facts. Supported ranges are `24h`, `7d`, `30d` (default `7d`); supported scopes are `self` and `team` (default `self`, team requires an administrator). Custom ranges are not supported; unsupported or repeated query parameters are rejected with HTTP 400. Do not request invented reset-cycle bounds.
- **Usage row and TUI.** The Usage page's Ollama row and `/usage` detail show this as activity, not a monthly percentage. Label the amount "Reported USD", not subscription spend, balance or allowance used: `usage_usd` includes both requests covered by the plan and requests paid from purchased credits. Show requests and input, cached input and output tokens as distinct labelled quantities. Input includes cached-input tokens; explicitly identify cached input as included in input and never sum the two. Show the actual from/until interval; the range label alone is not the interval. On the Usage page the as-of caption and interval bounds read in the viewer's local time zone like the credits line (§app.insights/ollama-credits): "As of 12:00 PM", "Oct 2 12:00 PM → Oct 9 12:00 PM · end exclusive · self", each bound's exact ISO in its `title`, no raw ISO and no "UTC" label. The compact TUI status must not print an undefined or fabricated percent for an activity reading.
- **Daily trend.** Plot each reported day's `usage_usd` over the reported interval, with its date and amount available in text. Reporting bounds and buckets are UTC, with `from` inclusive and `until` exclusive; `7d` and `30d` cover complete days plus today. Mark a day partial when the reporting bounds or bucket bounds cover only part of that UTC day, including an unfinished current day. The provider's `partial` field means still in progress, not proof of interval completeness; reporting of new usage can be delayed. Preserve the provider's bucket boundaries rather than regrouping by the viewer's local date. In the date list each day reads as its UTC calendar date, never shifted across midnight by the viewer's zone: "Fri Oct 2 · $1.20"; a day split into several buckets adds each bucket's local start clock ("Fri Oct 2 3:00 PM"). Each entry's `title` keeps the bucket's exact ISO bounds. Missing days or missing USD values are gaps, not inferred zeros; no trend extrapolation, previous-cycle comparison or percent history is derived from activity totals. Distinguish this reported USD chart from quota burn and from this device's usage ledger/API-price estimates.
- **The activity line.** On the Usage page the activity is one line of the Ollama row (§app.insights/usage-cards): a full-width head holds the `h3` "Activity" (`#u-ollama-activity`), as-of caption and interval. Below it the meter block holds the five metrics and disclaimer; the trend block holds "Daily reported USD", a bar chart measured to the block's width (bars at a fixed pitch from the left edge, partial days muted, missing days a dashed base), and under it the date list in as many columns as fit. The interval's `from` and `until` each stay on one line, so a wrap falls at the "→", never inside a timestamp.
- **Activity is not subscription consumption.** Activity totals have no quota, reset or plan denominator. `usage_usd` is request value including purchased-credit usage, not a subscription debit. Do not divide rolling activity dollars by an allowance or subscription price, infer quota used, produce a run-out estimate or percent history from raw totals, or extrapolate the range into a month. Authoritative monthly included credits come separately from §app.insights/ollama-credits; speculative declared-budget consumption is not part of this feature. No personal allowance or subscription amount is hardcoded in public code, fixtures or documentation.
- **Compatibility.** Legacy monthly percent responses and caches remain supported alongside activity; activity and legacy data are distinguishable across fetch, cache, server wire, web and TUI. Credential handling and refresh/cache fallback remain §app.insights/usage-refresh's. The page summary acknowledges an activity-only provider's unknown included-credit status when no current balance is available (§app.insights/usage-cards).

## §app.insights/ollama-credits — Ollama Cloud's included and purchased credits

Ollama Cloud's monthly credit display reads authoritative included balance, allowance and UTC period from its balance endpoint, with purchased credits separate; rolling activity dollars never stand in for subscription consumption.

- **Fetch and parse.** Fetch `GET /api/balance` with the same bearer key as activity and no query parameters. Parse `included.balance_usd` as remaining included credits, `included.allowance_usd` as included credits available for the full period, `included.period.from` and `included.period.until` as the exact provider cycle, and `purchased.balance_usd` as remaining unexpired purchased credits. USD values must be finite and nonnegative; period bounds must be valid ordered UTC timestamps. Missing or malformed sections remain unknown, not zero, without discarding independent valid sections. Never require legacy session/weekly fields: the inspected response has none. When the balance API actually supplies legacy `session` or `weekly` `remaining_percent` and optional `resets_at`, the detail view may show those reported remaining shares and resets separately. Never invent those windows from activity or treat them as included-credit allowance.
- **Credits line.** Show "Included remaining" and the remaining USD against "Included allowance" for the full provider period, plus its actual start/end dates. The included period follows the plan's monthly reset schedule, including annual subscriptions: `from` is inclusive, `until` exclusive. The provider period is authoritative and never relabelled. Any included-credit meter uses only balance and allowance: used share is `(allowance − balance) / allowance` when allowance is positive and the pair permits a meaningful share; zero allowance, missing values or inconsistent pairs get no fabricated percent or divide-by-zero. Exact remaining and allowance values remain visible even when a percent is not meaningful. Label any derived figure as included credits used, never total request value or total subscription spend. No inferred run-out or historical consumption chart is introduced by this balance reading. On the Usage page this is one line of the Ollama row (§app.insights/usage-cards): the full-width credits section holds the `h3` "Included credits" (`#u-ollama-credits`), the as-of caption, and three adjacent figures for included remaining, included allowance and purchased remaining (stacked on narrow panes). The used share with its track, exact period and any legacy session/weekly shares follow. The purchased balance stays distinct but is never stranded in a separate trend column. Times read in the viewer's local time zone, never as raw ISO: the as-of caption is the app's stamp ("As of 12:00 PM", "As of Oct 8 3:12 PM" on another day), the period reads "Oct 1 3:30 PM → Nov 1 3:30 PM · end exclusive" (the year added outside this year, no "UTC" label), and a legacy session/weekly reset reads as a stamp. Each such time keeps its exact ISO in a `title`. Period bounds and as-of times each stay on one line rather than wrapping mid-time.
- **Purchased credits.** Show "Purchased remaining" separately with its USD balance. Purchased credits are not added to the included allowance, used-share numerator or monthly meter. Included exhaustion is not proof that calls cannot run: purchased credits may remain. No invented top-up history or expiry date is shown.
- **Independent freshness.** Activity and balance have independent last-success timestamps, errors and last-good readings in cache and wire data. Failure of one endpoint does not erase the other's success, block its display or advance the failed endpoint's timestamp. Kept balance after a failed fetch is explicitly marked as a previous reading with its own time and error; a fresh activity response cannot make that balance look current. The converse applies to kept activity. A balance whose provider period has ended is not a current included-credit reading, even if activity was just refreshed. Unknown or stale included credits never justify "All providers under limits." A kept reading is also previous when its own time is unknown, ahead of now or more than 10 minutes old. Refresh uses existing scheduling and locks, with no credential writes or token refresh.
- **Legacy and fallback.** Continue reading legacy monthly percent responses/caches. When no valid provider balance period is available, nothing stands in for it: a legacy monthly window has no reset, and activity is never turned into monthly consumption (§app.insights/ollama-reset). Older caches and servers without balance data remain usable, with absent included/purchased values unknown. The authoritative balance endpoint supersedes speculative configurable-budget estimates; the user's personal amount is not a product default.

## §app.insights/usage-cards — Usage rows

```html
<div class="usage-groups">
<section class="card usage-rows" aria-labelledby="u-claude">
  <article class="usage-row" aria-labelledby="u-claude">
    <header class="usage-row-id">
      <div class="usage-row-heading">
        <h2 class="usage-row-title" id="u-claude">Claude</h2>
        <p class="usage-row-plan text-caption text-muted">Claude · Max 20x</p>
      </div>
      <span class="chip chip-warn"><i class="chip-dot"></i>Near limit</span>
    </header>
    <div class="usage-row-lines">
      <div class="usage-line">
        <div class="meter usage-line-meter">
          <p class="meter-head"><span class="meter-label">5-hour</span>
            <span class="meter-value">96%<span class="meter-of"> used</span></span></p>
          <div class="meter-track-wrap" aria-hidden="true">
            <div class="meter-track"><span class="meter-fill meter-fill-warn" style="--meter-pct: 96%"></span></div>
            <span class="meter-tick" style="--meter-at: 55%"></span>
          </div>
          <div class="meter-context" title="2026-09-19T07:50:00Z">Resets in 2h 17m · 2h 43m of 5h</div>
        </div>
        <div class="usage-line-trend">…short-window burn lines and strip (§app.insights/usage-burn)…</div>
      </div>
      <!-- or, instead of the lines: <p class="usage-note">Not signed in. Run <code>claude /login</code> …</p> -->
    </div>
    <!-- a Claude account: its .usage-logins, then the sign-in .usage-caption -->
  </article>
  …Claude accounts share this provider surface; other provider types have separate surfaces…
</section>
</div>
```

- **Summary lead.** Above the rows, one `.usage-lead` line: one sentence per provider that needs
  attention, in payload order ("Claude's 5-hour window is rate-limited — resets in 1h 58m.",
  "DeepSeek is out of credit."), or "All providers under limits." when none does and every displayed quota-bearing provider has a current interpretable reading. When Ollama has activity but no current interpretable included-credit reading, the lead instead says "No reported limit needs attention. Ollama Cloud's included credits are unknown." if there is no attention sentence; with attention sentences it appends "Ollama Cloud's included credits are unknown." A stale balance is not a current reading. An authoritative positive-allowance included-credit reading may contribute its actual used share to attention status, never rolling activity dollars. Included exhaustion is described as "Ollama Cloud's included credits are used up.", not "Out of credit" or proof calls will fail, because purchased credits are separate. Claude's
  sentence reads the same login the sidebar foot's `C` does (§app.insights/sidebar-foot, **Which
  Claude login**): with no chat open, the login in use for new chats, never a limited login that
  no chat is on. With more than one login it names it: "Claude (spare@example.com)'s 7-day
  window is at 90%." A window whose reset has already passed adds no sentence, as it decides no
  head chip: a 7-day window at 100% whose reset is gone never reads "quota is used up".
- **macOS hint.** When the payload carries `claudeOwnLoginUnreadable` (macOS, and Claude Code's own
  login is neither in its file nor in a keychain this server can read,
  §app.claude-logins/macos-keychain), one muted `.usage-note` under the lead says "On macOS, add
  your Claude login under Settings → Accounts → Claude."
- **Rows.** The body under the lead is `.usage-groups`: separate `.card.usage-rows` surfaces for
  `providers[]` entries, in the order given: Claude, OpenAI, Ollama Cloud, Z.ai, DeepSeek. Page-background
  gaps and rounded card edges separate provider types; hairlines separate accounts within Claude.
  Each surface is named by its provider heading. When Claude has account rows, a shared `h2` Claude
  heading names the surface and each account's title is an `h3`; otherwise the row's provider title
  is the surface's `h2`. Each `article.usage-row` is named by its title (`aria-labelledby`) and only
  as tall as its own content. Z.ai follows the system
  like every other provider: no brand color, and the title is "Z.ai"; so does DeepSeek, titled
  "DeepSeek".
  - **Identity and lines.** A row has an identity part — the title, the plan caption, the head
    chip, a single login's chips, then a Claude account's logins list and the sign-in caption — and
    its lines: one `.usage-line` per window, balance or extra usage; Ollama has a full-width
    `.usage-credits` section and an activity line, in the order below. A window line pairs a meter summary (`.usage-line-meter`: number, bar, reset and burn
    lines) with a history block (`.usage-line-trend`: chart or strip, §app.insights/usage-burn).
    Keeping the rate and projection with the meter uses the space beside a tall plot without
    separating a chart from its window. For short windows with a history strip, the burn lines
    instead join that compact strip beside the meter, keeping the whole line short. Empty history
    blocks occupy no stacked gap. A note that replaces the meters, the limit-reached
    note and the last-stored-reading caption span the lines' full width.
  - **Widths** (the named `insights` container). From 960px the identity part is a 15rem column
    at the row's left with the lines beside it, and the row is as tall as the taller of the two.
    From 640px to 959px the identity part is a head across the row (title and caption at the left,
    the chip at the right), and the logins list and sign-in caption follow the lines. From 640px a
    line's meter block is 18rem wide on every row, so every bar on the page starts at the same
    left edge and has the same length, its trend block beside it. Under 640px everything stacks in
    one column, a line's trend under its meter. The DOM order is the same at every width: head,
    lines, logins, sign-in.
  - **Nothing folded.** Meaningful charts and strips are always visible beside their meters;
    a row has no disclosure. An all-zero first period with no past period uses the compact
    state described in §app.insights/usage-burn, rather than a full empty plot.
- **Claude: one row per account.** When the payload carries `claudeLogins` (every Claude login on
  this device, §app/claude-logins, in the device's order, `default` included; while the mesh is on,
  also every other login of the pool, §app.claude-logins/pool, each with its `holder`), Claude's
  place holds one row per **account** instead of the single Claude row: logins with the same
  `accountUuid` share one account's usage limits, so they share one row, where the first of them
  falls in the order (§app.claude-logins/registry, **Accounts, then logins**). A login with no
  account is a row of its own. An older server without the field gets the single row.
  - The title is the account's email (else the login's label, else "Claude Code's own login"),
    wrapping rather than overflowing. Under it, the caption reads "Claude · {plan}" with the plan
    as people say it ("Max 20x", "Pro"; never a billing type such as `stripe_subscription`), then,
    for an account of one login, that login's name when it has one worth saying: "Claude Code's
    own login" for `default`, else its label.
  - The account's usage is shown **once**, exactly like any provider row: meters, head chip,
    notes. Its reading is the freshest one among its logins that still has a window whose reset
    is ahead, else the freshest at all (an added login's own entry in the
    cache's `claudeAccounts`, `default`'s `providers`' `claude`, or, for a login another device
    holds or the pool keeps free, the figures its last holder published to the pool: 5-hour and
    7-day), since they all read the same quota (§app.insights/usage-refresh). A login kept free is
    never read, so its published figures never renew: when the reading shown is one, a meter whose
    reset has passed says "Not read while it is free." in place of "New reading at the next
    refresh.". An account of one login keeps that login's sign-in
    caption (from its own `.credentials.json`). With no reading at all, a login never read yet says
    "Not read yet. Its usage shows at the next refresh."; a login marked as needing sign-in is not
    fetched and, without a kept reading, says it is not fetched until Claude Code has signed it in
    again.
  - **Its logins.** The row then lists the account's logins, compactly (in the identity column
    from 960px, after the lines below that), under a caption "{n}
    logins in the pool" (the account's logins the pool has; `default` is never one of them, so it
    is listed but not counted) or, with none in the pool, "{n} logins on this device" — for an
    account of one login only when that login is in the pool ("1 login in the pool"). Each row: the login's name
    (§app.claude-logins/registry, **Names**), its standing chip, where it is while the mesh is on
    (**This device**, the holding device's name, **Free**, or **Stuck on** a device), and, for the
    login a new chat would start on — the first usable one in the device's order — a neutral
    `.chip.chip-count` "In use for new chats". An account of one login outside the pool (mesh off,
    or `default`) shows its standing and that chip in its identity part, under the caption, instead,
    with no list.
  - **Standing.** The chip speaks Settings → Accounts' words (§app.claude-logins/device-order):
    **Ready**, **Off**, **Limited until** a time, **Sign in again**, or **Not signed in** — and it
    never contradicts the head chip: a login whose recorded standing is ready while the account's
    reading has a window at 100% whose reset is still ahead reads **Limited until** that reset
    (the reading is the newer fact: the host only records a limit once a spawn has run into it). A
    window whose reset has passed counts for neither the head chip nor the standing: it describes a
    window that is gone. For a login on this device the standing is this device's own, the same
    Settings → Accounts → Claude shows, and a **Sign in again** chip's hover gives the reason the
    sign-in failed when one was recorded. A **Sign in again** chip (a signed-in login, or Claude
    Code's own, whose standing says sign in again; never **Not signed in**) is followed by an
    **Open Settings** button (tooltip "Opens Settings → Accounts → Claude.") that opens that tab.
    The button signs nothing in itself: the tab offers **Sign In Again** and **Clear** for a login
    of the pool (mesh on), and only **Clear** with the mesh off and for Claude Code's own login
    (§app.claude-logins/accounts-tab).
- **Scoped and active windows (any provider).**
  - A window with a `scope` is labeled `{window} {scope}`, e.g. "7-day Fable", the same form as
    "7-day Opus". It stays in source order, so Claude reads 5-hour, 7-day, 7-day Fable.
  - For the head chip, a scoped 7-day counts as a long window.
  - A window with `active: true` carries a neutral badge inside its label: `<span
    class="meter-label">7-day Fable <span class="chip chip-count" title="The window your current
    model counts against">Active</span></span>`. The badge has no dot, no hue, and no pulse,
    the same pattern as the Orchestrator badge.
- **Z.ai windows.**
  - The plan window is labeled like the others (`5h` → "5-hour"), and takes its reset from
    `resetsAt` when one is sent.
  - `mcp` is "MCP uses", the MCP tool-usage quota, shown as a percentage. Its context reads
    "{used} of {limit} uses" (comma thousands) when the window carries both `used` and `limit`
    (optional fields on `UsageWindow`), and is otherwise left out. Its reset is not read, so it
    has no reset line and no tick.
- **DeepSeek: a balance, not meters.** DeepSeek has no usage or quota API — the only account
  data is the prepaid credit — so its row carries `balance` and no windows. Its one line's meter
  block is a `.meter` with no track: a `.meter-head` with `.meter-label` "Balance" and the money left in
  `.meter-value` (`$4.29`, currency of the balance, `Intl.NumberFormat` `style:"currency"`), then a
  `.meter-context` with the non-zero parts of "Granted `$0.00`" and "Topped up `$4.29`" joined by
  " · ". With both at 0 that line is left out. There is **no percentage, no bar, and no reset
  line** — nothing resets; the balance goes down until it's topped up. When `available` is false the
  head chip is `.chip.chip-error` "Out of credit" and a full-width `.usage-note` after the balance line reads "This
  balance can't fund calls. They'll fail until it's topped up." A failed fetch that kept the balance
  says nothing: the balance reads as an ordinary one.
- **Ollama activity.** An activity reading is shown as §app.insights/ollama-activity specifies, not as a monthly quota meter. The activity section has no limit chip, pace tick, quota burn or inferred reset; a separate authoritative included-credit section follows §app.insights/ollama-credits. Legacy monthly percent readings retain the monthly meter. Ollama's sections are lines like any other: a credits line and an activity line (§app.insights/ollama-credits, §app.insights/ollama-activity). Its reset is only ever the provider's (§app.insights/ollama-reset).
- **Meters.** Each window gets a line whose meter block is a `.meter`. The number comes first, the bar second, and there's
  never a bar alone.
  - **Value.** `Math.round(pct)` followed by `%`. No decimals: the sources round, and a decimal
    claims precision we don't have. The fill's width is clamped to 100%.
  - **Context.** Only when `resetsAt` exists (Claude, OpenAI and Z.ai's plan window; Ollama's
    legacy monthly percent reports none, §app.insights/ollama-reset). Under 24h it's "Resets in
    2h 17m", otherwise "Resets Sep 25", with the ISO time in `title`. While the meter has a tick,
    the line adds its progress: "Resets Oct 9 · day 4 of 7", "Resets in 2h 17m · 2h 43m of 5h".
    Never estimate a reset.
  - **Tick.** A meter whose window has a known span and a reset still ahead carries the pace
    tick (§app.insights/pace-tick) on its track: a `.meter-tick`, a 1px ink line at the elapsed
    share (`--meter-at`), standing 2px past the track's top and bottom (on `.meter-track-wrap`,
    since the track clips its fill). A ghost meter has
    none.
  - **Reset already passed** (`resetsAt < now`: the reading is older than the reset, its fresh
    one not fetched yet, or it is a free login's pool figures). Use
    `.meter-ghost`, with no fill. The value keeps the old number, and the context says
    "Reset at `11:50`. New reading at the next refresh." (for a free login's figures, "Reset at
    `11:50`. Not read while it is free.").
  - **Fill color.** The fill is neutral. It gets `.meter-fill-warn` at ≥80% and
    `.meter-fill-error` at ≥100%. That matches the extension's own footer threshold, and it
    always pairs with the head chip. The foot's pace tones (§app.insights/pace-tick) are not
    used here: on a row the pace is the tick and the context line.
  - **Burn.** A day-plus window's meter summary carries its burn lines (rate, run-out or percent at
    reset, last period); short-window burn lines join the history strip when one is requested.
    Beside the summary, the history block carries a day-plus chart or under-day strip
    (§app.insights/usage-burn). DeepSeek's balance keeps its spend line beside its figures.
- **Head chip.** The worst window decides it. A window whose reset has already passed (the meter
  is a ghost) decides nothing. The words follow the skill's model-availability severities:

  | Condition | Chip |
  |---|---|
  | All windows < 80% | none |
  | Any window 80–99% | `.chip.chip-warn` "Near limit" |
  | A 5-hour window ≥ 100% | `.chip.chip-warn` "Rate-limited" (it comes back on its own) |
  | A 7-day, monthly, or MCP-uses window ≥ 100% | `.chip.chip-error` "Quota used" (waits for the reset) |
  | A balance with `available: false` | `.chip.chip-error` "Out of credit" (waits for a top-up) |
  | `error` set and `windows` (or a balance) kept | none: the kept reading is shown with no chip and no note, except Ollama's independently stale endpoint readings, which carry their own previous-reading time and error (§app.insights/ollama-credits) |
- **Provider not ok.** Ollama's independent activity and balance sections may still show a valid kept reading with its own time and failure note when the other endpoint fails (§app.insights/ollama-credits). Otherwise the row's lines are a single full-width `.usage-note` (`nologin`, `expired`, `nokey`,
  `badkey`, `na`, or `error` with no windows; see §design/copy-deck), with no chip and no meters. Commands in
  the note go in `<code>`.
  - `expired` (the provider refused the sign-in) has two notes, chosen from the row's `auth`.
    When `auth` says the access token's own expiry has passed and does not say the refresh token
    has expired too, the note is the soft one: the token expired `{ago}`, and it renews the next
    time Claude Code runs (OpenAI signed in through pi: the next time pi uses OpenAI), after which
    usage updates. Nothing needs the user. In every other case — the refresh token has expired,
    the row has no `auth`, or the access token has not reached its expiry (so it was revoked,
    not timed out) — the note stays "Sign-in expired. Run `claude /login` to renew it."
- **Sign-in token.** A row whose `auth.kind` is `"oauth"` ends its identity part with one muted
  `.usage-caption` line about the sign-in (under 960px of container width, after the lines and
  the logins list); an API-key provider (`auth.kind: "apiKey"`) and a row without `auth` get none. Times follow
  §design/copy-deck: a clock (with the date when it isn't today) for when, a relative age for
  when it happened.
  - Valid access token: "Sign-in renews by `{expiresAt}`", plus " · last renewed `{ago}`" when
    `refreshedAt` is known. With `refreshedAt` and no `expiresAt` (the Codex CLI's sign-in): "Sign-in last renewed `{ago}`".
  - Access token expired, refresh token not known to be expired, on a row whose state isn't
    `expired`: the soft sentence from the note above, as the caption (the meters are the reading
    from before it expired).
  - Refresh token expired: "Sign-in can't renew. Run `claude /login` to sign in again."
  - On a row whose note is already the `expired` one, the caption is left out: the note says it.
- **Whole file.**
  - The Usage page's head meta always shows "Updated {rel}" from `fetchedAt`, or "Not read yet",
    then " · next refresh {in}" while `nextFetchAt` is ahead. With the server's own poller
    (§app.insights/usage-refresh) that next refresh really happens without anyone on the page.
  - Refresh Usage (`POST /api/insights/usage/refresh`) fetches every provider now and replaces
    the page's data with the result; the head button is `aria-disabled` + `aria-busy` meanwhile.
  - `stale` is true when the file is more than 10 minutes old, which now means that this
    server's poller is failing or switched off and no TUI refreshed it either.
  - When `stale` is true and the last Refresh Usage failed, add a
    `.banner.banner-warn` (`clock`) above the rows with the failure and a `Retry`. Old data on
    its own gets no banner: the head meta shows the age, and Refresh Usage fetches it. The
    meters still render.
  - When `available` is false, replace the provider surfaces with one `.empty`. `missing` means unavailable,
    not an error. `corrupt` gets the error copy.

## §app.insights/pace-tick — Pace ticks

A usage meter says two things: how much of a window is used, and how much of the window has
gone. The bar's fill is the used share (`pct`, clamped to 100%); a **tick**, a 1px ink line
across the bar, stands at the share of the window elapsed, `1 − (resetsAt − now) / length`.
Fill past the tick means the quota is going faster than the window.

- **Span.** The window's span comes from its own data: its `startsAt` when the payload sends one
  (OpenAI, from the window's own `limit_window_seconds`), else `resetsAt` minus the length its
  label states (`5h`,
  `7d`, `7d scoped`, a Z.ai `{n}m|h|d|w`). Two Claude accounts' 7-day windows end at different
  times, so each reading has its own span.
- **No tick when it isn't known.** No `resetsAt` (an idle Claude 5-hour window, Ollama's legacy
  monthly percent, Z.ai's MCP uses), or a label of no stated length (`pri`, `plan`, a `month` without
  `startsAt`): no tick. A reset that has passed: no tick either. A tick is never estimated.
- **Ollama Cloud's included credits** take their span from the provider's own credit period,
  `included.period.from` to `included.period.until` (§app.insights/ollama-credits), whatever its
  length: the tick stands at the share of that period elapsed, and its words count its days.
- **Words.** A window of a day or more is "day {n} of {total}" (n from 1, in whole 24-hour days
  of its span); a shorter one "{elapsed} of {length}" ("2h 10m of 5h"). One bar in words is
  "{window}: {pct}% used · {progress} · resets {when}": `when` is the clock time, with its date
  when not today ("resets 6:59 PM", "resets Oct 9 10:00 PM").
  Without a tick the progress is left out, without a reset the reset is: "MCP uses: 0% used".
- **Foot fill tone.** In the sidebar foot (§app.insights/sidebar-foot) a bar's fill is neutral
  ink, `warn` when its used share is more than 10 points ahead of its tick (`pct − 100 ×
  elapsed > 10`), and `error` at 90% or more. A bar with no tick is `warn` from 80%. The Usage
  rows keep their own fill tones, which pair with the head chip (§app.insights/usage-cards).

## §app.insights/ollama-glance — Ollama Cloud on the usage glance

`OL` sits in the sidebar foot's usage glance in its fixed place, between `O` and `Z`
(§app.insights/sidebar-foot), whenever Sova has a current included-credit reading for Ollama
Cloud: current as §app.insights/ollama-credits rules it (its provider period not ended, and the
reading no more than 10 minutes old, its time known and not ahead of now).

- **The bar** is one 6px bar of the share of this period's included credits used,
  `(allowance − balance) / allowance` (§app.insights/ollama-credits, **Credits line**), with the
  pace tick of Ollama's own credit period (§app.insights/pace-tick). Its tone is the foot's
  (**Foot fill tone**): `warn` more than 10 points ahead of the tick, `error` at 90% or more.
- **Words.** The row's `title` and `aria-label` line reads "Ollama Cloud included credits: {pct}%
  used · ${balance} of ${allowance} left · {progress} · resets {when} · purchased ${purchased}",
  for example "Ollama Cloud included credits: 0% used · $299.95 of $300 left · day 1 of 30 · resets
  Dec 5 7:30 PM · purchased $0", the amounts exact (`money()`) with a trailing ".00" dropped
  ("$300", "$299.95"); a purchased balance that isn't known is left out.
- **Included credits used up, purchased left.** With the included balance at 0 and purchased
  credits remaining, the bar is full and `error`, and the words say "Ollama Cloud included credits
  used up; purchased ${purchased} left · {progress} · resets {when}". Never "out of
  credit": calls still run on purchased credits, and the item never takes
  `.usage-glance-item-high`.
- **No current reading.** With no current included-credit reading (none yet, a kept previous one,
  an ended period, or a pair with no meaningful used share), `OL` is left out of the glance and its
  words, never drawn from an old reading, until a current reading returns. Activity dollars never
  stand in for it or fill the bar.
- **Phones** show the same `OL` part on the phone bar, since it reads the glance's parts
  (§app.insights/sidebar-foot-phone). The Usage page is unchanged (§app.insights/usage-cards).

## §app.insights/ollama-reset — Ollama Cloud's reset is the provider's

Ollama Cloud's subscription period is the one its balance endpoint reports (`included.period`,
§app.insights/ollama-credits). Nothing else supplies a reset: the user doesn't declare one, and
none is guessed from the calendar or from a drop in usage. An activity reading keeps its own
reporting interval (§app.insights/ollama-activity).

- **Legacy percent.** A legacy monthly percent (`limits.monthly.usage`) comes with no reset and no
  start, so its `month` window has neither: its meter has no reset line and no tick
  (§app.insights/pace-tick), and its burn is the no-span rate (§app.insights/usage-burn). With a
  valid provider period the legacy percent is neither shown nor recorded
  (§app.insights/ollama-credits).
- **History.** A legacy percent sample is recorded without `resetsAt` or `startsAt`, so its
  periods follow the no-reset rule: a new one starts only when the percent drops. Samples and
  period summaries an older version recorded with a user-declared month's span still load as
  written; the first sample without a span starts a new period after them.
- **No declared day.** The Usage page has no reset-day control, the server no
  `PUT /api/insights/usage/reset-day` route, and the usage payload no `ollamaResetDay` and no
  window `declared` flag. `/usage` takes no argument: any argument, in any pi session, gets the
  warning "Usage: /usage" and opens nothing. A `usage-windows.json` an older version left in the
  agent dir is never read, written, deleted or synced (§mesh.sync/categories): a peer that still
  offers it has it refused as an unknown document.

## §app.insights/usage-refresh — Who keeps usage fresh

The usage cache (`usage-status.json` in the pi agent dir's `cache/`) is shared by every pi on the
machine and by this server. Three things refresh it, all through the usage-status extension's own
refresh, which holds a machine-wide lock and fetches only when the cache says its next fetch is
due (sooner after a failed fetch, never more often than the extension itself would):

- **The server's poller.** From 2–5 seconds after start, the server asks for a refresh (never a
  forced one) and schedules its next ask at the cache's `nextFetchAt`, never sooner than 30
  seconds and never later than 5 minutes, plus a few seconds of jitter. When another process holds
  the lock and publishes nothing, or the refresh itself fails, it asks again later; nothing stops
  the chain but shutdown. While a Refresh Usage is in flight it skips its turn. Each distinct
  failure is logged once, not on every tick. `SOVA_USAGE_POLL=off` in the server's environment
  switches it off (say, a second test server that shouldn't double the provider calls); every
  other value leaves it on. It never keeps the process alive, and it stops on shutdown. Each
  tick that yields a cache, fetched or adopted, hands it to the usage history, which also reads
  the file once at server start (§app.insights/usage-burn).
- **Refresh Usage** (§app.insights/usage-cards): a forced refresh, now.
- **A TUI pi**, unchanged: its own timer and after each turn.

Two servers with different agent dirs (the live one and a hermetic test server) keep separate
caches and locks, so each fetches on its own; servers on the same agent dir share one. A server or pi on another agent dir (a hermetic test
server) reads pi's `auth.json` from that dir, for the fetch and for the sign-in numbers below,
never the live `~/.pi/agent/auth.json`.

**Sign-in data.** `GET /api/insights/usage` adds `auth` (`UsageAuth`) to a provider when its
credentials say something: expiry times, when the sign-in was last renewed, and whether the access
and refresh tokens have expired by the server's clock. It comes from the same credential files the
usage fetch reads (Claude Code's `~/.claude/.credentials.json`, pi's `auth.json` in the agent dir (`~/.pi/agent/auth.json` on the live server), the
Codex CLI's `~/.codex/auth.json`), re-read only when a file changes; on macOS a Claude login with no
credentials file is read from its keychain item instead, for the fetch and for these numbers
(§app.claude-logins/macos-keychain), and then carries no `refreshedAt`. It carries numbers, enums and
booleans only: no string from a credential file ever leaves the server, with one named exception:
OpenAI's sign-in through pi (`openai-codex`) also carries the signed-in account's `email`, read on
the server from the access token's own claims (§app.openai-login/section); never the token or any
other string from it. Claude's
`refreshedAt` is the credentials file's modification time, and only while that time agrees (to
within 10 minutes) with an 8-hour token lifetime ending at `expiresAt`; otherwise it is left out
rather than guessed. OpenAI signed in through pi has an expiry and no renewal time; signed in only
through the Codex CLI, a renewal time (`last_refresh`) and no expiry. API-key providers carry
`{kind: "apiKey"}` and nothing else.

**Sova never writes a credential file and never refreshes a token.** A Claude sign-in renews only
when Claude Code itself runs; the Usage page says so (§app.insights/usage-cards) instead of
renewing it. The one exception is Settings → Accounts (§app.claude-logins/add-remove): at the
user's request Sova runs Claude Code's own `claude auth login` and `claude auth logout` in an added
login's directory, and deletes that directory on removal. Claude Code writes those credentials.
The second is OpenAI in Settings → Accounts (§app.openai-login/sign-in, §app.openai-login/sign-out):
at the user's request Sova runs pi's own sign-in and sign-out for `openai-codex`, which save the
sign-in to, and remove it from, pi's `auth.json`. pi renews it while chats use it; Sova never does.

**Every Claude login's usage.** Claude Code's own credentials are read from its own directory
(`$CLAUDE_CONFIG_DIR` when set, else `~/.claude`), as its spawns use it. Each other Claude login
assigned to this device (§app/claude-logins) is fetched the same way, with the access token in
its own directory's `.credentials.json`, only read, never refreshed or written. The cache keeps
`claude` as Claude Code's own login, so every older reader reads what it always did, and adds
`claudeAccounts`, keyed by login id (never `default`), each `{data?, fetchedAt?, nextFetchAt,
error?, skipped?}`; `CACHE_SCHEMA` is unchanged, since the field is additive. Each login keeps
its own cadence, `default` included: it is fetched when its own `nextFetchAt` is due (150 seconds
after a reading, 60 after a failure, 10 minutes after an HTTP 429, when the usage endpoint is
refusing) or on Refresh Usage; a failed fetch keeps its last reading and says why, and never
shortens the other providers' refresh. `default`'s cadence is in the cache's additive
`claudeFetchedAt` and `claudeNextFetchAt` (a cache without them reads `claude` as fetched with
the file and due now), and its failure stays `errors.claude`, carried while it waits. A login is
also due at once, and with it the whole cache, when it is held here with no entry yet (just
taken or added), or when a window of its last successful reading has reset since that reading;
the fetch moves the reading past the reset, and a failed one waits out its own retry, so
neither loops. The server's poller also wakes at the earliest Claude reset still ahead (within
its 30-second floor), so a reset is read soon after it passes. A login this device marks as needing sign-in
(`claude-accounts-state.json`) is never fetched, `default` included: it keeps its last reading,
marked `skipped: "auth"`, until its credentials change. A login no longer assigned here drops
out. A cache without `claudeAccounts` on a device that has added logins (an older extension
rewrote it) is refetched once; meanwhile the server serves its last readings of the logins
still held here, and none of a login it no longer holds.
`GET /api/insights/usage` adds each login's sign-in data (`auth`) from its own credentials file,
in the same numbers-only form.

**Window lengths.** Each OpenAI window in the cache also keeps `seconds`, its own
`limit_window_seconds`, and takes its label from it: `5h` or `7d` when within 5% of five hours or
seven days, else `pri`; the secondary window, which reads `5h` when it sends no length, included.
`CACHE_SCHEMA` is unchanged, since the field is additive. The server sends `resetsAt − seconds` as
the window's `startsAt` (§app.insights/pace-tick). A legacy Ollama percent has no reset in the
cache, and the server derives none (§app.insights/ollama-reset).

**Ollama response compatibility.** The fetch accepts both legacy `limits.monthly.usage` (a finite fraction, rendered as percent) and the activity response (§app.insights/ollama-activity). Existing percent caches still read correctly. Activity cache/wire data is separately identifiable and contains only normalized reporting metadata and metrics, never credentials. An activity response never fabricates `usedPct`, a quota window or a zero-percent reading. Activity and balance fetch failures keep their own last valid readings, timestamps and errors independently (§app.insights/ollama-credits); neither endpoint's success refreshes the failed endpoint's apparent age. Missing keys and refused keys keep their existing states. No credential source, credential write, token refresh or provider refresh schedule changes. Additive validated `usageEndpoint` metadata preserves the usage endpoint's own success time/error even for legacy percent responses, so balance failure cannot suppress a fresh monthly-percent history sample (§app.insights/usage-burn); activity failure never republishes the kept percent as fresh.

## §app.insights/usage-burn — Usage burn: how fast a subscription is going

**Each Usage row's meter says how fast its window is being used, how that compares with the last
period, and when it runs out at this pace. The figures come from the provider's own percent, recorded
over time on this device. Activity-only Ollama readings are not quota windows: their reported daily USD trend (§app.insights/ollama-activity) is not this percent history. They feed no percent series, inferred quota, period summary, run-out projection or previous-month consumption from raw totals; legacy Ollama percent readings keep this behavior.**

```html
<div class="usage-line">
<div class="meter usage-line-meter">
  <p class="meter-head">…7-day … 58% used</p>
  <div class="meter-track-wrap">…</div>
  <div class="meter-context">Resets Oct 9 · day 4 of 7</div>
  <p class="meter-context usage-burn-line">≈16%/day · at this pace used up <span class="text-mono">Wed 10:48 PM</span>,
    <span class="text-mono">19h</span> before reset <span class="chip chip-warn"><i class="chip-dot"></i>Runs out</span></p>
  <p class="meter-context usage-burn-line">Last 24h ≈22%/day · last week 81% (40% by this point)</p>
</div>
<div class="usage-line-trend">
  <div class="usage-burn-chart">…</div>
</div>
</div>
```

- **What is recorded.** Only what the providers report in the usage cache
  (§app.insights/usage-refresh): each `ok` window's percent with its `resetsAt` and, when known,
  its `startsAt` (OpenAI's own length), and DeepSeek's balance total. A legacy Ollama monthly
  percent has neither (§app.insights/ollama-reset). Ledger tokens are never used. A **series** is `claude:<accountUuid>` for
  each Claude account, then `openai`, `zai`, `ollama` and `deepseek`. Logins of one account feed one
  series. A login whose identity this device doesn't know yet is skipped, never filed under its
  login id. A window is keyed by its label plus its scope. A sample is stamped with the
  reading's own time: a Claude login's own `fetchedAt` (`default`: the cache's `claudeFetchedAt`),
  any other provider's with the cache's `fetchedAt`, except a legacy Ollama percent in a new cache: its sample uses the usage endpoint's own last-success timestamp (`usageEndpoint.fetchedAt`). A provider whose `errors` entry is set is not
  recorded, because a failed fetch keeps the old value under a fresh cache time, with one endpoint-specific exception: validated Ollama `usageEndpoint` metadata showing usage success permits a fresh legacy monthly-percent sample even when the aggregate Ollama error is only a balance failure. A usage-endpoint error excludes the kept percent even if balance succeeds or the aggregate error is absent. Explicit malformed endpoint metadata never falls back to the cache timestamp; an older cache without that metadata retains the original aggregate-error/file-time rule. A reading no newer
  than the last one recorded for its series and window is skipped.
- **When.** Each tick of the server's poller that yields a cache, whether it fetched it or adopted
  another process's (a TUI's), and once at server start from the file as it is. Nothing is
  recorded while the server is off, so history has gaps. Figures a pool holder published are not
  recorded.
- **Storage.** Append-only `<state root>/usage-history/v1/<UTC day>.jsonl`, one JSON line per
  sample, written by this server alone. Samples of closed periods older than 30 days are deleted
  at start and once a day. A period still open keeps all its samples until it closes and its
  summary is written: a 31-day month keeps its first day. A day file goes only once nothing in it
  is kept.
  - History is per device and never synced over the mesh. Lines are parsed strictly, and a bad
    line is skipped. The files are read into memory once.
  - Only changes are written: a reading whose percent or period differs from the last one
    written, plus a period's first reading and its last. The newest reading of an unchanged run
    is held back. It is written before the next change, once it is an hour newer than the last
    line (so a restart loses at most an hour of a plateau), and at the server's shutdown.
- **Period summaries.** When a period closes, one summary line is appended to
  `<state root>/usage-history/periods/v1.jsonl`, once. A period closes when a reading of the next
  period is recorded, or when its reset has passed. A window with no reset closes only when its
  percent drops.
  - A window's summary is `{series, window, startsAt, resetsAt, finalPct, hitLimitAt?, avgRate,
    tenths, firstAt, lastAt}`:
    - `tenths` is the percent at each tenth of the span: 11 numbers, from 0% to 100% of the way
      through. A tenth before the first recorded reading is `null`.
    - `avgRate` is the final percent ÷ the hours from the span's start to the 100% mark, or to
      its end when it never got there.
    - A window with no reset spans from its first recorded reading to its last.
  - DeepSeek's balance writes `{series, window: "balance", firstAt, lastAt, startTotal, endTotal,
    spent, perDay, currency}` for each run a top-up ends.
  - Summaries are kept for a year, judged by `lastAt`. Older lines are dropped at start and once
    a day by rewriting the file atomically.
  - Lines are parsed strictly, and a bad line is skipped.
  - A period still open when the server stops gets its summary once it closes, derived from its
    samples, whether that happens at the next start or later. A period whose time range overlaps
    an existing summary of its series and window already has one, so it is never written twice.
- **Periods.** A reading belongs to the open period when its start, when it carries one, else its
  reset, is within a tolerance of the period's: 2 minutes or 1% of the window's span,
  whichever is larger. Sub-second jitter and OpenAI's moving reset never split a period, and
  rounded keys are never compared. A new period starts when the reset moves forward past the
  tolerance, or when the percent drops. A window with no reset starts one only when the percent
  drops. DeepSeek's balance starts a new run whenever its total rises (a top-up).
- **The rates.**
  - **Window average:** the percent ÷ the time gone in the window's span
    (§app.insights/pace-tick), per hour for a window shorter than a day, else per day. It drives
    the projection, and it needs no history.
  - **Recent:** the change in percent over the last T inside the current period (T is 1 hour for
    a window under a day, 24 hours up to 8 days, 3 days beyond). It shows only when this period's
    recorded history reaches back T.
  - **Projection,** at the window average. When it reaches 100% before the reset, the time it does
    ("used up"); otherwise the percent at the reset (the percent ÷ the share gone, rounded). It is
    never a reset and never a tick, and it is always said with "≈" and "at this pace".
  - **Silence.** Nothing is said for a window at 0%, at 100% or more, a ghost (its reset has
    passed), or one with under 5% of its span gone.
- **Last period.** The previous period of the same series and window: its final percent (the last
  recorded, a lower bound when this device stopped recording before it ended), the time it
  reached 100% if it did, and its percent at the same share of its span as now. That last figure
  is left out when its recording starts after that point. For a window of a day or more, the
  previous period counts only when it ended within 10% of a span before this one began. For a
  shorter window it is the previous recorded window, whenever it was. The previous period is read
  from its samples while they reach back to within 10% of its span's start. Otherwise (its samples
  are older than 30 days) it is read from its summary: its tenths as the points, and its own final
  percent and 100% time. That is how "Last month 72% (27% by this point)" survives the 30 days.
- **Wire.** Each `UsageWindow` may carry `burn` (`UsageBurn`, filled by `GET
  /api/insights/usage`; older clients ignore it, older servers send none): the window-average
  rate, the recent rate and its span, the run-out time or the percent at reset, the last period's
  figures, when recording began, and the series and window keys. The balance carries its own
  `burn` (spend per day, its span, days left). Every window with a series also carries `history`
  (`{series, window}`), even with no burn.
  - The charts' periods come from a separate `GET /api/insights/usage/history?series=&window=&at=`:
    - the current period's samples;
    - every closed period of the last year, newest first, each with its span, final percent, 100%
      time and average rate. Its points are its samples while those cover it, else its summary's
      tenths, marked `coarse`.
  - The 5-hour strip comes from the same route with `strip=1`: the summaries of the last 30 days
    only, with no points.
  - Only the Usage page asks for them, so the payload the sidebar polls every 60 seconds stays
    small. The sidebar foot is unchanged.
- **The lines.** In the meter summary below its reset and uses, or beside it with a short-window
  history strip (§app.insights/usage-cards), `.meter-context.usage-burn-line` lines in
  `--color-ink-2`, with times and durations in mono:
  - The rate: "≈21%/h" or "≈16%/day", with one decimal under 1.
  - Runs out before the reset: "at this pace used up `Wed 10:48 PM`, `19h` before reset",
    followed by a `.chip.chip-warn` "Runs out". A window under a day says "used up in `1h 58m`,
    `19m` before reset", and one longer than 8 days gives the date ("`Oct 28`").
  - Otherwise: "on pace for 23% at reset".
  - The recent rate: "last hour ≈25%/h", "last 24h ≈22%/day", "last 3 days ≈4%/day".
  - The last period: "last window 64% (35% by this point)", "last week …" for 7-day windows,
    "last month …" for monthly ones. One that hit 100% reads "last week hit 100% at `Tue 3:10
    PM` (40% by this point)".
  - Arrangement: the first line is the rate and the projection. With a run-out its chip ends that
    line, and a second line holds the recent rate and the last period. Without one, the recent rate
    joins the first line, and the last period does too unless a recent rate is there, in which case
    the last period takes the second line. A second line starts with a capital.
  - **No span** (Z.ai's MCP uses, Ollama's legacy monthly percent, a window of no stated length): the
    rate over the recorded part of the current period, at most its last 7 days and at least 6
    hours, in uses when the window sends `used` and `limit`: "≈30 uses/day over 7 days · no reset
    reported, so no run-out estimate".
  - **DeepSeek's balance:** the spend over the run since the last top-up, at most 14 days and at
    least 6 hours: "≈$1.20/day over 14 days · about `15 days` left at this pace". Nothing shows
    while it isn't going down.
- **The chart.** A meter with a `history` key whose window is a day or more, with a known span,
  its reset ahead and any period recorded, gets a chart beside its summary (under it below 640px),
  the history block's full width, with a 64px plot. An all-zero current reading and current history,
  with no past period, instead show the compact text "0% used · {period title}" with no axes,
  stepper or reserved plot height. An absent recording reserves no chart space. Any historical
  period always keeps the chart and its stepper, even when both it and the current window are 0%,
  so historical dates, readings and comparisons are never made unreachable. It is `aria-hidden`, because the lines carry its figures in words; the
  stepper's buttons are the one control in it.
  - The y axis runs 0–100%, with a dotted 100% guide.
  - **This period:** a solid ink line of the recorded steps from the window start to now, ending
    at the current reading.
  - **Last period:** a dashed muted line across the window, aligned by the share of its span.
  - **At this pace:** a dotted ink line from now toward the reset at the window-average rate. It
    stops where it reaches 100%, or else runs to the reset at the projected percent.
  - **Now:** a thin vertical ink line.
  - **X axis, labelled.** Faint gridlines at each day from the window start. A 7-day window labels
    them by weekday, and its last label is the reset with its time ("Thu 6:00 PM"). A monthly
    window labels dated ticks about a week apart ("Oct 8") and its reset. A second row puts "now
    Mon 8:24 AM" (semibold ink) under the now line.
  - **Run-out pin:** when the projection reaches 100% before the reset, a `--status-warn` dot sits
    at that point, labelled above it in mono "used up Wed 10:48 PM".
  - **Legend** under the chart: "this week", "last week", "at this pace" (month or window for other
    lengths), each beside a sample of its line (solid, dashed, dotted).
  - **Readout.** A mouse hovering the chart, or a finger or pen pressing and dragging along it,
    puts a 1px accent line at the pointer and a floating card above it: the velocity scrub's
    card (§app.insights/velocity-scrub: `.float-card.float-card-neutral`, fixed to the window and
    placed by `floatAbove`, so it stays 8px inside the window's edges and is never cut off by the
    card, never taking the pointer). It sits at the pointer's x, just above the plot and its run-out
    pin's label, so it hides neither: its bottom edge is 14px above that top, or, when that is
    lower, 14px above a mouse and 40px above a finger. The chart takes
    horizontal drags and leaves vertical scrolling to the page. The card reads, in order: the time
    at the pointer, in mono ("Sun 2:30 PM"; for a monthly window, "Oct 9"). Then, before now, "**46%**
    used"; after now, "at this pace ≈**78%** used"; past the run-out, "used up by then, at this
    pace"; before the period's first recorded reading, "Not recorded". Then, when a last period was recorded there, "last week 31% by this point". The number
    comes first and is semibold. The card and the line hide when the pointer leaves, and when a
    touch ends or is cancelled. Both are `aria-hidden`.
  - **Stepper.** Above the plot, a row with buttons "‹" and "›" (`aria-label` "Earlier week" and
    "Later week", or month or window) around the shown period's name. A 7-day span reads "Week of
    Sep 25". A month that starts at local midnight on the 1st reads "Month of Sep"; any other
    month, or any other length, reads its date range, "Sep 25 – Oct 25". The name sits in a
    polite live region.
    - The newest step is the current period, exactly as above. "›" is disabled there, and "‹" is
      disabled at the oldest recorded period.
    - Stepping back shows that period as the solid line against the one before it as the dashed
      line (aligned the same way, and only when it counts as its last period). The axis is
      labelled for the shown period's span.
    - The projection, the now line and row, and the run-out pin show only on the current period.
    - A past period gets its own line above the plot, in the burn lines' style:
      - "hit 100% at `Wed 2:00 PM` · ≈12%/day" when it reached 100%;
      - else "peaked at 81% · ≈12%/day".

      The rate is its `avgRate`.
    - A period drawn from its summary adds a muted "Older than 30 days, so drawn at tenths of the
      week." (month or window).
    - The legend reads "week of Sep 25" and "week before".
    - The readout works the same on a past period: the time, "**46%** used" ("Not recorded" where
      nothing is), and "week before 31% by this point".
    - The summary's burn lines still describe the current window.
- **The 5-hour strip.** A meter whose window is under a day gets no chart. When it has a `history`
  key and its series has summaries from the last 30 days, it gets a strip instead: one bar per
  past window, oldest left, each as tall as its final percent (of a 24px strip). A window that
  reached 100% is drawn in `--status-warn`; the others in `--color-ink-2`.
  - Bars share one pitch, the width ÷ the count rounded down, never under 3px with a 1px gap.
    When they don't all fit, the newest that fit are drawn.
  - A muted caption under it reads "Last 30 days · 47 windows · 6 hit 100%". The hit count is
    left out at 0.
  - **Readout.** Hovering or touch-dragging the strip picks a bar and shows the same floating card
    (same placement, above the strip): the window's time range in mono ("Oct 3 9:00 AM – 2:00
    PM"), "**64%** used" (or "**100%** used"), "≈21%/h", and "hit 100% at `1:12 PM`" when it did.
    The picked bar gets a 1px accent outline. The strip is `aria-hidden`, and its caption
    carries the facts.

## §app.insights/team-cards — Agents board

`#/agents` is one board of sessions. Its rows come from the session list the sidebar loads
(main threads only: never a worker's own session or an Overseer file), joined by path with
`GET /api/insights/agents` (host sessions only: a headless worker pi owns no row). With the mesh
on, that list is this host's sessions and every connected host's, under the session list's own
rules (§mesh.remote-sessions/list): a down host's rows only while the host filter names that host
(its last known rows, marked down), a host that hides its sessions from this one never. One host
filter (§mesh.remote-sessions/host-filter) narrows the session list and the board together;
the board's bar carries it, and another host's row says so (§app.insights/board-hosts). The default
scope, with no chip on, is what the sidebar keeps on top: live sessions, and sessions started in
Sova that aren't archived. An archived session is in it only while it is open in a TUI or Working
(below); otherwise it shows only under Archived and in a search.

The board and a project's Sessions tab (§app.project-overseer/sessions-list) draw one shared
row, with the same parts: its group (name and count beside or above a rounded card of rows,
Landed folded), its row frame (the title glyph and the title, main text, activity, branches,
actions), its branch lines and words, its activity cell with the spend, Land with the confirm, Session details, rename
and the full ⋯ menu, at the same widths. What stays the board's own: its third line names the
project the session belongs to (the project page leaves its own name out), its search, filter
chips and totals, its own Needs-you rule (below) and its paging.

```html
<div class="board-bar">
  <button class="…mesh-host-trigger…" aria-haspopup="menu">All hosts ⌄</button>   <!-- the session list's host menu; only while it shows there (mesh on, more than one host known); every width -->
  <label class="search board-search">…<input class="input" type="search" placeholder="Search title, gist, path, branch"></label>
  <div class="board-filters" role="group" aria-label="Filter sessions">
    <button class="board-filter" aria-pressed="true">…check… Live <span class="board-filter-count">3</span></button>
    …Needs you · Has workers · Unmerged · Archived…
  </div>
  <div class="board-caption">
    <p class="board-count-line" aria-live="polite">5 sessions live or open in Sova</p>   <!-- narrowed to a host: "5 sessions on MacBook live or open in Sova" -->
    <p class="board-totals">2 working · 5 live · $3.40 today · 3 unmerged</p>   <!-- every width; the only copy on the Board tab; All hosts with the mesh on: "2 working · 5 live · on flow: $3.40 today · 3 unmerged" -->
  </div>
</div>
<div class="psess board-groups">   <!-- the shared session-list parts (src/components/SessionList.tsx) -->
  <section class="psess-group" data-group="needs-you" aria-label="Needs you">   <!-- each group with rows on this page: Needs you · Working · Ready to land · Idle · Old · Archived -->
    <div class="psess-gside"><h3 class="psess-gname">Needs you</h3> <span class="psess-gcount">2 waiting on you</span></div>   <!-- beside the card from 1200px of list, above it below that; amber -->
    <ul class="psess-list">
      <li class="psess-row board-row">   <!-- the title's link covers the row -->
        <div class="psess-main">
          <span class="row-glyph" role="img" aria-label="Context: 24% used, as of the last reply · 5 open questions" title="…the same…">…ring, context arc, 5…</span>   <!-- the waiting glyph, ~22px, in the title line before the title; an empty slot with nothing to show and on a Landed row -->
          <a class="psess-title psess-link" href="#/s/…">title<span class="visually-hidden">, Waiting on you: approval</span></a>
          <span class="psess-summary board-reason">…why it needs you…</span>   <!-- other rows: the summary, or "No summary yet" -->
          <span class="psess-by board-where" title="{cwd}">Sova · started by the overseer</span>   <!-- another host's row: its host mark first, "MacBook · Sova" -->
        </div>
        <div class="psess-age" title="…">active 4m ago / 2d old · Nov 30 / <span class="board-spend">$0.29 spent</span></div>   <!-- writing: live dot · 48k tok/min; the spend line only with a spend -->
        <div class="psess-branches">No commits yet / feat/branch-name</div>   <!-- up to 3, then +n more; none: No branch (empty on a row with a labels line) -->
        <div class="psess-acts">Land (one Ready to land branch) · Session details (aria-expanded; hidden under 720px) · ⋯</div>
        <!-- no facts line: no model, workers or team chips (Session details holds them); no context ring or question count: the title glyph says both -->
        <!-- under it, its whole width: the Land confirm, a Land refusal -->
      </li>
    </ul>
  </section>
  <button class="button board-more-rows">Show 50 More</button>   <!-- after the open groups, above Landed -->
  <section class="psess-group" data-group="landed" aria-label="Landed">…Landed (a chevron) · "Latest: {title} · landed 2d ago, and 4 more" · Show Landed…</section>
</div>
```

- **State.** One per row, said by the group it lists in and its state's word; no row carries a
  colored edge, a state chip or a second badge at any width. The states: **Needs you** when the
  session waits on input or has an extension dialog open; else **Working** when its turn runs or
  any of its workers works; else **Needs you** when its last turn failed or stopped on an error,
  or it has open alignment questions, or its decision marks (a reply that waits on you, a reply
  that says it is done without checking, §app.decisions/attention-signals) say so; else
  **Idle**. An archived session has only two states: **Working** while its turn runs or any of its
  workers works (until it stops), else **Archived**, whatever it waits on or last left: never
  Needs you. This is the board's own rule, not the sidebar's Needs-you list (which holds at most
  30, §app.session-list/needs-you): the board's Needs you count stays its own.
- **The state's word.** Each row's state has one word, said to screen readers as visually hidden
  text after its title (", Waiting on you: approval"), so it is never carried by the group's name
  or color alone: **Waiting on you** (an input request or a dialog), **Working**,
  **Working (team)** (only its workers work), **Broken** (the last turn failed or stopped on an
  error), **Waiting on you: decision** (open alignment questions, or a reply that asks you to
  choose), **Waiting on you: approval** / **: info** (a reply that asks for an approval or for
  information), **Done, unverified**, **Done** (an idle session whose last turn card says it did
  what was asked), **Idle** and **Archived**; in the Ready to land, Old and Landed groups the word
  is the group's name. Broken, Working and Working (team) are counted in code; only the waiting
  kind and the done words come from the turn card. A row that needs you says why in place of its
  summary, in one line ("Waiting on your input.", "Last turn failed: {message}", or a decision
  mark's sentence ending with its source, "Guessed by Jev.", "From code."), with no click.
- **Groups.** The project's Sessions tab's groups, in its order, an empty group left out:
  **Needs you** ("{n} waiting on you"), **Working**, **Ready to land**, **Idle**, **Old**, then
  **Archived** ("{n} sessions") when a chip or a search shows archived rows, and **Landed** always
  last, each with the project tab's count words (§design.copy-deck/project-sessions). Needs you
  and Working are the board's states above, and an archived row in neither lists under Archived,
  newest first. Any other row lists in the first that holds of Ready to land (a branch ready, in
  line, checking or stuck in the queue, or marked done by its chat and still held,
  §chat.worktrees/marked-held), Landed (it has branches and none is still live: each
  landed, removed, or already in its target), Old (no activity for 7 days or more), else Idle: the
  project tab's rules, on the branches the session list reports. Sessions from projects with and
  without a merge queue share one group named Ready to land; each row's own words say "Ready to
  land" or "Done". {n} counts the rows the chip and search show in that group, rendered or not.
  Each group is its own list, named by its name, and its name shows even when it is the only group
  with rows. Needs you's name and count are the needs-you amber (warn); no other group has a
  color. Within a group the last active comes first; in Ready to land, ready first, then checking,
  in line by place, stuck, held. Names scroll with the rows; none is pinned.
- **Landed.** Closed whenever the page opens, as one line, "Latest: {title} · landed {time}, and
  {n} more", with **Show Landed**, which opens it (the chevron beside its name closes it again);
  open, it lists its first 50, then its own **Show {n} More**.
- **Filter chips.** One at a time, a second press clears it; each shows its count, and a set one
  carries a check as well as the tint. **Live**: a TUI or runtime reports on it. **Needs you**:
  in that state, anywhere in the list, but never archived sessions. Its rows and count exclude
  every session whose `archived` flag is true, even with an error, an open dialog, open alignment
  questions, own or worker decision signals, a live record, a matching search, or a linked-team
  pin. A missing `archived` flag counts as not archived. This is filter eligibility only: the row's
  state precedence, every other scope and filter, and archived-session access through Archived
  or search with no chip stay unchanged. The separate attention digest keeps its own rules,
  including archived blockers (§app.overseer/attention-digest).
  **Has workers**: any worker listed or counted.
  **Unmerged**: the default scope narrowed to rows with an existing tree whose branch isn't
  merged (this host's rows only, §app.insights/board-hosts). **Archived**: only what you archived.
- **Search.** Every word must appear in the title, original title, gist, path, cwd, the
  session's project or organization name, a branch the session list reports, or a tree's branch
  or path. With no chip it searches every session, not only the default scope; a chip still
  narrows it.
- **Paging.** Every group but Landed shares one page: the first 50 rows in group order render, and
  a group with none of them draws nothing; one "Show {n} More", after those groups and above
  Landed, adds 50. Landed pages on its own (above). A team link's session (**Deep link**) always
  renders wherever it groups, and opens Landed when it lists there.
- **Title link.** The title is a real link to the session (`href` its session address, the
  sidebar's), and it covers the whole row: Tab reaches it (the row shows its focus ring), Enter
  opens the session, and Ctrl/Cmd-click, a middle click and the browser's own link menu open it in
  a new tab. No row has an Open button; while the rename field shows, it replaces the title, link
  included.
- **Row click.** A click or tap anywhere on a row that isn't a control (the summary, the where
  line, the activity and branch words, its bare surface), at every width, is a click on that
  link. Every control sits above it, keeps its own action and never opens the session: a ready
  branch's name, "+{n} more", Land and its confirm, the action
  buttons, ⋯ and its menu, and the rename field with its hint. The title glyph sits above it too,
  for its hover text, and a press on it does nothing.
- **Title glyph.** In the title line, before the title, every row carries the
  composer's waiting glyph (§chat.composer/waiting-badge) at about 22px, its number in the
  same proportion to the ring as the composer's (so the two read alike), at every width, stacked rows included: the 270°
  ring's track; over it the session's **context arc** in muted ink on a faint track (the sidebar
  row's sigil's colours), the share of its context
  window the last reply left filled, in the warn tone from 80% and the error tone from 95% (the
  head's steps); in the middle the number of its open alignment questions, "99+" past 99. No arc
  without a window or right after a compaction; no number with no open question; never the
  composer's dots or card numeral. The open view's live fill wins over the list's reading (the
  sidebar row's rule, §app.session-list/content-rules). A row with neither a reading nor an open
  question, and every Landed row, keeps an empty slot as wide as the glyph, so the titles line up.
  Its hover text and
  accessible name: "Context: {n}% used, as of the last reply · {q} open questions" ("1 open
  question"; either part alone when only it applies; {n} as the head words it, "<1" under 1%).
  It is no control, yet it sits above the row's link so its hover text shows: a press on it does
  nothing.
- **Columns.** Three, the project tab's, and no column header: Session, Activity and Branch,
  then the actions.
  Session: the title glyph and the title (the link above); under it the summary (the gist, else the now line; "No
  summary yet" when it has neither; none while Settings' Summary line is off,
  §app.settings-dialog/general), or on a needs-you row its reason, one line, whatever that
  setting; then the
  **where** line, muted, one line at every width (cut with an ellipsis; its `title` the session's whole `cwd`): the
  project's name, or "{org} · {project}"; then " · started by the overseer" for a coding session
  the overseer started, " · Project verbs playbook run" for one, or " · overseer" for the
  overseer's own chat; an organization's file no project claims, its organization's name alone;
  a session in neither, "No project · {folder}", its folder as the session's head names it: the cwd
  with `~` for home, or `{target}:{folder}` for a session on a remote target, never Sova's own storage
  folder for that target. Under it, on a row whose session carries a label an extension shows on rows,
  the labels line (§app.extensions/shown-labels), any host's row; the title link's hover text then adds
  each label with its name and extension. A row that draws the labels line says no "No project": its
  where line is the folder alone (after the host mark on another host's row).
  Activity: while the session has written in the last 5 minutes (its row has a figure,
  §app.insights/session-token-rate), the live dot and `{n} tok/min`; otherwise "active {time}"
  (its last activity). Under it its age, "started today" or "{n}d old · {date}"; a Landed row
  "started {date}" over "{n}d old", or "started today" alone; a session idle 7 days or more, not
  working or landed, carries the quiet ring. The cell's `title` holds "No activity for 7 days or
  more" on a quiet row, why there is no figure when there is none
  (§app.insights/session-token-rate), and "Last active {time}". Under the age, on every row that
  has spent anything, a third line, muted: "{$x} spent", what the session and its workers have
  spent, at any depth, at API prices, from the usage ledger (§app.insights/usage-ledger): its own
  calls, its one-shots and its workers'; its `title` "{$x} spent: this session and its workers at
  any depth, at API prices". No line with nothing spent or no record. In the 116px column it is
  cut with an ellipsis if ever too long, the whole figure in its `title`.
  Branch: the project tab's branch lines and words, each branch's state in words over its name,
  in mono (up to 3, then "+{n} more" / "Show fewer"; "No branch" when it has none, and nothing on a
  row that draws the labels line, the column keeping its width; a Ready to land
  branch's green dot and words), read from the session list's own branch rows: its place in line
  from the queue row, a landing time only from its readiness. A Ready to land branch the chat
  tracks, on this host's row, opens its summary (§app.project-overseer/ready-branch-popover). No cell shows an
  ahead/behind count or a line count.
  Actions: **Land** on a row that offers it (below), then Session details and ⋯; Archive and
  Move to group are in ⋯ only.
  Nothing runs under them: a row has **no facts line**, so no model, no workers count and no
  team chips. A session's workers and teams are in its Session details (the info button, or ⋯ →
  Open Subagents for its Agents tab); its context and open questions are the title glyph's, its
  spend the activity cell's.
- **Land.** A row of this host's offers **Land** (primary, small, named "Land {branch}") as a
  project row does (another host's row never does, §app.insights/board-hosts):
  only while the session isn't working and exactly one of its branches reads Ready to land with
  its queue's Land, so it is plain which. It asks first with the project tab's own confirm
  (§chat.composer/land-confirm), under the row: "Land {branch}?", "{n} commits go to the merge
  queue; {target} moves once checks pass." ({n} the branch's commits past its base from the
  worktrees reading, §app.insights/subagent-cards; "Its commits go" while unread), **Not Yet** and
  **Land {n} Commits** (**Land 1 Commit**; **Land Branch** while unread). Only that button, on your
  own click, approves the branch, at the commit the session list read; confirmed, it joins its
  merge queue, "Queued {branch} to land on {target}.", and the board reads again. A refusal shows
  under the row. Not Yet, or Escape, queues nothing and gives focus back to Land. Nothing on the
  board lands without it.
- **Totals.** The totals line (working · live · spend today · unmerged, with its `title`,
  §app.insights/usage-page-and-agents-page; the spend and unmerged are this host's) shows once on the Board tab at every width: on the
  count line directly above the board (`.board-caption`), never in the page head. From 768px it
  sits right-aligned on the count's line; below that it takes its own line under the count.
- **Wide and narrow.** The groups' layout follows the list's own width (the `psess` container),
  at one set of steps and widths, the same on the project's Sessions tab: the shared list's own.
  From 1200px each group's name and count sit in a column beside its card; below that, above it,
  so the card takes the list's whole width. From 720px a row lays Session, Activity, Branch and
  the actions side by side, with the same columns at every width from there: Activity 116px (a
  start date from another year wraps to a second line under the age); Branch a sixth of the
  list's width, never under 148px nor over 280px (its state words stay on one line, a branch name
  cuts with an ellipsis, whole on hover); the actions a fixed 160px column (Land, Session details,
  ⋯) so every row's columns line up whether or not it has Land; Session takes the rest. No column
  sizes to its text, so every card's columns line up whether its group's name sits beside it or
  above it. The title, the summary and the where line cut to one
  line each, and the title takes the spare room. Under 720px (a phone,
  or a laptop with Session details open beside the board) a row stacks: title (its glyph before
  it), summary and where line; then activity; then branches, with ⋯ at the row's top right as the door to
  every action: the Session details button is hidden there and ⋯ → Session Details stands in for
  it, while Land stays, above the ⋯.
- **Page.** Only this page drops the 1280px page cap: side margins `--space-4` below 1600px and
  `--space-6` from there, the content capped at 2400px and centered; the head, the bar and the
  board share the same left and right edges. Other insights pages keep 1280px.
- **Session details.** The info button (`aria-controls="session-pane"`, named "Session details of
  “{title}”") opens that session's Session detail pane (§app/subagents-pane) on its Session tab in
  place: the board stays on `#/agents`, and no session view opens. `aria-expanded` says whether
  the pane shows this row's session. Its own row's button closes it; another row's switches it
  to that session, on Session again. The pane follows the shell's
  bands, so from 1280px it takes a column and the board beside it reflows, usually to its stacked
  rows, where ⋯ is the door; below 1280px it covers the actions, and its own close comes first.
  Leaving the page closes it. With no chat on screen, workers come from the polled
  insight, the Timeline can't rewind ("Only a chat open in Sova can rewind."), and a row's jump
  says the message isn't in the transcript on screen. What a row no longer opens in place (its
  topics, its worktrees) is here: the Timeline and the Session tab's Worktrees.
- **⋯ menu.** Its button is named "Actions for “{title}”", the same on both pages. Session
  Details (Close Session Details while that row's pane is open), Open
  Subagents (opens the session with its pane on the Agents tab), Rename…, Regenerate Title ("A short name from what
  the session became.": the title call, as an open session's head does it, with its toasts and
  Undo, §app.session-list/auto-titles; off, reading "Regenerating title…", while one runs),
  Reset to Original Title (off when not renamed), Move to Group… (a screen of the groups, with
  "No group"; off on another host's row, §app.insights/board-hosts), Archive or Unarchive, Copy
  Path. After them, for a session on this host, comes what extensions add to the menu
  (§app.extensions/session-menu).
- **Rename.** Only ⋯ → Rename… renames on the board: nothing on the row starts it. In place, a
  title field (Sova's title store, §app.session-list/session-titles): Enter saves, Escape cancels, an empty field restores the derived title,
  and leaving the field saves what's in it (empty: cancels). A value equal to the title the field
  opened with is a cancel, never a write, on Enter or on leaving, even when the row's title
  changed while the field was open. Kept in Sova only.
- **Archive.** Only for sessions started in Sova, or already archived. Refused with its reason
  (open in a TUI, mid-turn, subagents working) before the press, never after. A scratch session
  (§app.session-list/scratch) has **Delete** there instead: one click, no confirm, no undo, the
  sidebar's Delete with the same toast and refusals. Its Move to Group… is off, reading "Scratch
  sessions stay in Scratch."
- **No open row.** A row doesn't open or expand: it has no chevron and no detail under it. Why it
  needs you is on the row; its topics, worktrees and workers are one click away in Session
  details (the info button, or ⋯ → Open Subagents).
- **Deep link.** `#/agents/{teamKey}` (a bare team id from an older link: the newest team with
  that id) keeps the team's parent session on the board whatever the filter, except that an
  archived parent never appears under Needs you, even when pinned or matching the search.
  The link opens that session's Session details pane on its Agents tab, once per link:
  polls don't open it again.

## §app.insights/board-hosts — Every host's sessions on the board

**With the mesh on, the Agents board (§app.insights/team-cards) lists every connected host's
sessions beside this host's, narrowed by the one host filter the session list uses
(§mesh.remote-sessions/host-filter). Another host's row names its host, and shows and offers only
what this host can know and do for it.**

- **Which rows.** The session list's own rules (§mesh.remote-sessions/list): a down host's rows
  only while the host filter names that host (its last known rows, marked down), a host that hides
  its sessions from this one never. Search and every chip's count count the rows listed, every
  listed host's.
- **One host filter, on the bar too.** While the session list shows its host row (the mesh on and
  more than one host known), the board's bar carries the same host menu at every width, a phone's
  and a collapsed session list's included: its trigger names the current choice as the host row
  does, and a click opens the same menu (`All hosts`, each host with its state dot and word,
  `Mesh details…`). It is one choice, not a copy: a pick on the bar narrows the session list too,
  the session list's pick shows on the board at once, with no reload, and it is remembered across
  reloads as the host row's is. With the mesh off, or one host known, the bar has no host menu.
- **Count line.** "{n} sessions live or open in Sova" with no chip and no search, "{n} sessions
  across every session" with a search and no chip, "{n} sessions" under a chip. While the host
  filter names a host, the count names it after "sessions": "3 sessions on MacBook live or open in
  Sova" with no chip and no search, else "3 sessions on MacBook"; this host is named as the host
  menu names it.
- **The host mark.** Another host's row is the board's one row with its where line starting with
  its host's mark, before the project ("MacBook · Sova"), drawn as the session list's third line
  draws it (§app.session-list/content-rules, §mesh.remote-sessions/row-host-state): the host's
  name in small mono, with a dot before it and its state's word after it only when that host can't
  be fully used ("down", "read only", "hidden"…), the name giving way before the word. A screen
  reader hears ", on {host}" after the title and its state word (", on {host}, read only"; down:
  ", on {host}, which can't be reached"). This host's rows look exactly as before.
- **This host's readings stay this host's.** Another host's row shows no tokens a minute and no
  spend line: its activity is "active {time}", and its activity cell's `title` says "On another
  host: its tokens and spend aren't counted here." (§app.insights/session-token-rate). Its
  worktrees aren't read and it never lists under Unmerged (§app.insights/subagent-cards), whose
  chip's `title` says "This host's worktrees only" while the host menu shows; the totals' spend
  and unmerged figures are this host's and say so
  (§app.insights/usage-page-and-agents-page). The Costs and Time Spent tabs stay this host's.
- **No Land.** Another host's row never offers Land, and its Ready to land branch opens no
  summary: Land can't reach that host's merge queue. It still lists under Ready to land or Landed
  from the branch rows its host's list brings, with its branch words and green dot.
- **What it does.** Its title link and a click on it open the session on its host
  (§mesh.remote-sessions/routing), and its Session details opens as any row's does. In ⋯,
  Session Details, Open Subagents, Rename…, Archive or Unarchive and Copy Path act on that session
  on its host; Move to Group… is off, with the session list's reason, "Groups hold this host's
  sessions only. That one lives on {host}." (§app.session-list/row-menu). After a change made
  there (a rename, a new or reset title, an archive or unarchive), and after the page's Refresh,
  the other hosts' session lists are read again at once, as the session list does, not at the
  next poll.

## §app.insights/subagent-cards — Board worktrees

The board reads `GET /api/insights/worktrees?paths=…` for the rendered rows only (under
Unmerged, for the default scope, which that chip needs a reading to decide), every 15s and
whenever that set of rows changes. It names only this host's rows: another host's row
(§app.insights/team-cards) is never asked about and never lists under Unmerged, and a change in
other hosts' rows never starts a reading. Readings are kept per session across requests. They feed the
Unmerged chip and its count, the totals line's unmerged figure, and the search's branch and
path words, and the commit count in a row's Land confirm; no row shows them otherwise. Rows in the
folded Landed group aren't rendered, so they aren't read.
A tree counts as merged when its tip is in the base or the shared answer finds no commit of its
own left to land (§chat.worktrees/nothing-left); else unmerged. A row's Branch column reads the session list's branch rows instead
(§app.insights/team-cards), so for a few seconds the two can disagree. A failed or
missing route (an older server) leaves those as unread, and says nothing else: no banner, no
toast.

- **No worktree lines on the board.** A row has no open row and lists no worktree of its own; a
  session's worktrees are in its Session details, on the Session tab's Worktrees
  (§chat.worktrees/pane).
- **No counts.** Nothing on the board shows ahead/behind arrows or counts, or lines added and
  removed, in a line, a chip or a `title`.

## §app.insights/session-token-rate — Each board row's tokens a minute

**Each Agents board row, and each row of a project's Sessions tab (the same row,
§app.project-overseer/sessions-list), shows how fast that session is writing: the output tokens a minute over
the last 5 minutes, for the session and its workers at any depth together, in the sidebar's
format (`48k tok/min`), with the live dot, in the row's activity column in place of "active
{time}" while it has a figure. There is no Tokens/min column.**

- **What is counted.** The tokens the sidebar's figure counts (§app.insights/token-velocity):
  each model call's output tokens, landed when the call ends and spread back over its reply, in 30 s
  epoch slots. For a row: the calls of its own chat process and of every worker chat it started,
  and theirs, at any depth (explain, handoff and btw chats count as its workers), each counted once:
  a process whose report already folds in another's is never added a second time.
- **Who has one.** Only sessions whose chats Sova's server runs on this host. A session on another
  host (on the Agents board, §app.insights/team-cards) shows its "active {time}" and no spend
  line, with the age cell's `title` saying "On another host: its tokens and spend aren't counted
  here." A session open in a terminal pi says "Open in a terminal pi: Sova can't
  see its tokens." the same way, unless a worker Sova runs for it wrote in the window: then the
  row shows that figure, as partial.
- **Not the sidebar's sum.** The rows never add up to the sidebar's figure, and nothing says they
  do: the sidebar also counts connected hosts, hidden chats and Sova's own one-shots.
- **Idle.** Nothing written in the last 5 minutes: no figure; the row says "active {time}", and
  its age cell's `title` "No output in the last 5 minutes.".
- **Hover.** The figure's `title` (and its accessible name) is one sentence: "Output tokens a
  minute: 48k over the last 5 minutes, 12k over 30 (this session 8k, its workers 40k). Replies
  still being written aren't counted yet." Partial (a Claude Code turn running, whose tokens land
  when it ends; a process that reports no ring or a partial one; a terminal pi row's own
  calls): "at least" before the 5-minute figure and "Some calls' tokens can't be seen." before the
  last sentence; the figure itself stays bare, as the sidebar's does.
- **Kept after a process goes.** A session's tokens stay on its row, attributed to it (a worker's to
  its parent's row), when its chat or worker process exits, idles out, is stopped, or reloads onto
  new code, until they age out of the window; a reload's new process adds to them, never replaces
  them. Once aged out they leave the server's memory too, whether or not a board is open (checked
  at most once per 30 s slot on the store's own calls, never on a timer). Tokens from processes
  that ended before this server started are not there.
- **Delivered with the poll.** The server keeps each session's slots in memory from what its chat
  processes already report with their state (no disk, no git, no new route, no timer, nothing per
  token; a report that repeats the last one is compared in place and costs nothing more) and
  puts them on `GET /api/insights/agents` only when the request asks (`?tokens=1`; then `tokens`,
  `{}` when none; without it the answer has no `tokens` and the server does no token work), keyed by
  the row's session id:
  only sessions with tokens in the last 5 minutes, each one compact string holding its last 5
  minutes' slots (from the oldest non-zero one) and its 30-minute total, its own and its workers'
  apart. The server builds that answer once per change and per 30 s slot; every poll in between
  reads the same copy. Never on the `llm_inflight` frame, whose host part goes to peers. The app's
  one agents poll (the sidebar's feed reads it on every page) asks only while the Agents board's
  Board tab is shown, or a project's Sessions tab shows a row working or active in the last 5
  minutes, and entering the tab asks at once; the poll pauses while the browser tab is
  hidden, and no second poll is added. Every other page's poll costs what it did without the
  figure. An older server that sends no `tokens` on a request that asked: every row's age cell's
  `title` says "This server doesn't report tokens per session."
- **Moves by itself.** The browser reads the 5-minute means with the sidebar's
  `tokenVelocityView()` once per answer whose `tokens` read differently from the last and on one
  shared 30 s tick for the whole board (an answer with the same `tokens` reuses the last reading
  whole), which runs only while a shown row has tokens and the tab is visible; nothing is computed
  per row per redraw. The 30-minute figure in the sentence is the latest answer's.

## §app.insights/worktrees-endpoint — Which worktrees a session touched

`GET /api/insights/worktrees?paths=<session path>,<session path>…` answers `WorktreesInsight`
(`shared/protocol.ts`) for the listed sessions only: the board asks for the rows it shows, and
nothing else is read. A path that isn't a session (the same check as `/api/insights/session`) or
whose file is gone comes back with `trees: []`, echoed as it was sent; a request without `paths`
is a 400. It never answers 500 for a repository: a git that fails, times out or refuses names
itself in that tree's `error`, and the tree keeps every reading that did succeed.

**Which trees.** Until sessions record their trees, they are inferred: the session's own folder
(its header cwd) when it is a *linked* git worktree, then every distinct folder a worker of the
session ran in (its worker manifests), taken to its worktree's top level, when that is a linked
worktree too. A main checkout is never listed, whoever ran in it: it is not a feature tree. One tree appears once per session, first
source wins. A folder that no longer exists is listed with `exists: false` and nothing else; a
folder that exists but is not in a git worktree, a relative path, and a remote session's
placeholder are not listed.

**What each tree says,** against its repository's base: the project's merge-queue target when a queue
is loaded and that branch exists, else local `master`, else `main`, else what
`origin/HEAD` points at; with none, no base fields at all. `merged` is `ancestor` when the tree's
HEAD is already in the base, `content` when it isn't but merging it would leave the base's tree
exactly as it is (a squash or rebase merge landed it), `catch-up` when nothing of its own is left for
another reason (§chat.worktrees/nothing-left: every commit past the base a merge or already landed),
otherwise `no`. `ahead`/`behind` count
commits each side has that the other hasn't; `added`/`removed` are the lines the branch changed
since it left the base (binary files count 0). `branch` is absent on a detached HEAD. `dirty` says
whether anything is uncommitted, untracked files included.

**Read-only and bounded.** Reading a tree never writes to it, but for the one exception below: no
index refresh or lock, no fsmonitor, no textconv or external diff, and the trial merge behind `content`
writes its objects to a scratch store that is deleted afterwards. The trial merge normally runs
outside the tree's folder and the project's, so nothing it writes, a merge driver's temporary files
included, is left in the main checkout or any worktree, even when git is stopped at its limit. The
exception is a project with a `.gitattributes` file on a git older than 2.43, or one whose version
can't be read: that git can't read the attributes from outside, so the merge runs in the checkout.
Its answers stay right, and a merge stopped at its limit can still leave git's temporary files there.
Every git runs without a shell under a 5-second limit,
at most four at a time. The comparison is kept until the tree's HEAD or its base moves, or what its
trial merge rests on changes (the configuration, attribute files and merge drivers' code,
§app/idle-git-cache); `dirty` is kept for ten seconds, and what hasn't been asked for in an hour is dropped. With git older than 2.38 there
is no trial merge, and `merged` is only ever `ancestor`, `catch-up` or `no`.

## §app.insights/explanations-page — Explanations page (`#/explanations`)

Every /explain page on this machine, as cards, on a page of its own in the insights family: the
same shell as Usage and Agents (§app.insights/usage-page-and-agents-page: `.session-head` with
`.app-back` to `#/`, a focusable `h1` "Explanations", a meta line and `Refresh Explanations`,
then `.insights.pane` > `.insights-inner`). It reads the explanations list the app already polls
(`GET /api/explanations`, every 60s) and the session list the sidebar loads; nothing else is
fetched except the lookups below.

```html
<header class="session-head">
  <a class="button button-icon button-ghost app-back" href="#/" aria-label="Back to Sessions">…</a>
  <div class="session-head-main">
    <h1 class="session-head-title" tabindex="-1">Explanations</h1>
    <p class="session-head-meta">12 explanations · newest first</p>
  </div>
  <button class="button button-icon button-ghost" aria-label="Refresh Explanations">…refresh…</button>
</header>
<section class="insights pane" aria-label="Explanations">
  <div class="insights-inner">
    <div class="explain-bar">
      <label class="field explain-bar-session">Session <span class="select-wrap"><select class="select">All sessions · one option per session with explanations</select></span></label>
      <div class="board-filters" role="group" aria-label="Date">…Today · 7 Days · 30 Days · All (aria-pressed)…</div>
      <label class="field explain-bar-sort">Sort <span class="select-wrap"><select class="select">Newest First · Oldest First</select></span></label>
    </div>
    <ul class="explain-grid explain-page-grid">
      <li class="card explain-tile">
        <a class="explain-tile-link" href="/explain/{id}?theme=dark">thumbnail (≥768px) · topic · "2h ago · glm-5.3" · summary · note</a>
        <p class="explain-tile-foot">From <span class="explain-tile-session">{session title}</span> <span class="chip">Archived</span> · <a href="#/s/{path}">Open in Session</a></p>
      </li>
    </ul>
  </div>
</section>
```

- **Routes.** `#/explanations` lists every explanation; `#/explanations/{sessionId}` is the same
  page with the session filter set to that session. Like the Agents page, the route is the
  filter's state: changing the session select replaces the hash (`#/explanations` for All
  sessions, no new history entry), and a hash change sets the select. The date filter and the
  sort are the page's own and reset when the page is left. At folded width the page uses
  `data-view="session"`, its title takes focus when the page opens, and Back (`.app-back`) goes
  to `#/`, the list, as every page's does.
- **Entry points.** The overview's Explanations card (§chat.transcript/landing-page), which is
  also a phone's way in (list → Overview → the card), and the insight strip's
  `Open {n} Explanations`, which opens `#/explanations/{sessionId}` (§app.insights/insight-strip).
- **Head meta.** `{n} explanation(s) · newest first` (or `· oldest first`, following the sort),
  where {n} counts the cards the filters leave. Left out until the first list has loaded.
- **Filters.** A bar above the grid:
  - **Session**: a select of `All sessions`, then one option per session that has at least one
    explanation, most recent explanation first, each named by the session's title (a session
    this tab can't resolve is named `session {first 8 characters of the id}`, and one this host
    says is gone `Session no longer on disk ({first 8 characters})`). A route naming a session
    with no explanations still selects it, and shows the empty state below.
  - **Date**: four toggle buttons, exactly one pressed, with a check beside the pressed one:
    `Today` (since local midnight), `7 Days`, `30 Days`, `All` (the default), counted back
    from now on each explanation's `createdAt`.
  - **Sort**: a select, `Newest First` (the default) or `Oldest First`, on `createdAt`.
- **Grid.** `ul.explain-grid` of cards, 1 column; 2 columns once the `insights` container is at
  least 640px wide, 3 at 1000px or more.
- **Card.** The explain tile (§chat.transcript/landing-page's former grid tile, `src/explain.css`):
  the thumbnail at 768px and up, the topic, `{relative time} · {model}`, the summary clamped to 3
  lines, and the advisory note when there is one. The thumbnail, topic, caption, summary and note
  are one plain link to `/explain/{id}` with no `target` (the same-tab rule of
  §app.insights/insight-strip). The thumbnail and the link wear the theme the window wears now,
  and follow it when it changes while the page is open (an Auto switch, §app.settings-dialog/themes),
  so a page opened after the switch opens in the theme on screen. Under it, a foot line says where
  the page came from:
  - The session in the session list: `From {title}`, an `Archived` chip when it is archived,
    then `· Open in Session`, a separate link to `#/s/{path}`.
  - A session the list doesn't carry (it has no user message, for one): the page asks this host
    once (`GET /api/sessions/summary?id=`). Found, it reads as above, but links to `#/sid/{id}`,
    since `#/s/{path}` opens only rows the list has and `#/sid/` adds the found one. While it is
    asking, or when the ask failed for any reason but "not found", it reads
    `From session {first 8 characters of the id} · Open in Session`, also to `#/sid/{id}`.
  - Not found: the plain text "Session no longer on disk", and no link.
  - The two links are siblings, never one inside the other; the card itself is not a target.
    Each link has the focus ring; the card's border lifts on hover over its page link.
- **Open in Session lands on the explanation.** The link opens the session, and once the
  explanation's row is in the transcript (with the chat's `hello` or the watch view's snapshot,
  or fetched down to it in one request when it's older than the rows they carry,
  §chat.transcript/rendering) the transcript scrolls
  the explanation's own row (the report row whose explanation id matches) into the middle and
  tints it, the transcript's usual jump (§app.insights/insight-strip, Jump to Message), and, like
  every jump, stops the transcript following the bottom, so Jump to Latest appears and rows still
  rendering can't pull the view back down. It works whether or not the session's runtime was
  already open, and it happens once: the request is dropped after
  it lands, after it fails, or 60s after it was made if it still hasn't, the fetch of older rows
  included. While that fetch is on its way it waits, with no toast: a slow fetch shows the
  transcript's top-edge bar (§chat.transcript/rendering). When the branch has no such row (the explanation's entry is not on
  the branch on screen, e.g. after a rewind: the list reaches the top without it, or the server
  finds none), the session stays open and a toast says "That explanation isn't on this branch of
  the session." Rows kept from the last visit never count as the whole transcript.
- **Empty.** With no explanation at all, the grid's place holds one `.empty`: "0 explanations
  yet." and "Run `/explain` in a session and its page shows up here." When the filters leave
  nothing: "{n} explanation(s) in all. None match these filters." and "Choose All sessions or
  All to see more." Neither shows before the first list has loaded; until then, after 300ms, a
  skeleton, with `aria-busy` on `.insights-inner`.
- **Request error.** `.banner-error` "Couldn't load explanations." with Retry, above whatever was
  already loaded.
- **Refresh.** The head's refresh re-reads the explanations and the session list.

## §app.insights/insight-strip — Insight strip (current goal and explanations)

The strip holds **only the newest topic-outline summary** — the goal the agent is on now — and
labels it "Current goal". Every earlier summary lives on the session pane's Timeline tab (§chat/timeline),
which draws them on the session's axis; the strip keeps no history of its own.

```html
<details class="outline">
  <summary class="outline-summary">
    <span class="icon icon-sm icon-twist" style="--icon: url(/icons/chevron-right.svg)" aria-hidden="true"></span>
    <span class="outline-label">Current goal</span>
    <span class="outline-now">· Audit and intercom removal complete</span>
    <span class="outline-count">12 topics</span>
    <span class="outline-count outline-explained">· Explained 3</span>
  </summary>
  <div class="outline-body">
    <div class="outline-column">
      <a class="button button-sm button-ghost outline-explained-open" href="#/explanations/{sessionId}">
        <span class="icon icon-sm" style="--icon: url(/icons/external.svg)" aria-hidden="true"></span>Open 3 Explanations
      </a>
      <button class="button button-sm button-ghost outline-explained-open" type="button" aria-controls="session-pane">
        <span class="icon icon-sm" style="--icon: url(/icons/clock.svg)" aria-hidden="true"></span>Open Timeline
      </button>
      <p class="outline-state">Latest · Why the watcher restarts · 2h ago</p>
      <p class="outline-overall">{overall}</p>
      <p class="outline-state">Updated 3m ago · behind the latest messages</p>
      <ol class="outline-topics">
        <li class="outline-topic">
          <div class="outline-topic-head">
            <span class="outline-topic-heading"><span class="outline-hash">#</span>Model selection and limits</span>
            <span class="outline-topic-time">2d ago</span>
          </div>
          <ul class="outline-bullets"><li>…</li></ul>
          <button class="button button-sm button-ghost outline-jump" type="button">Jump to Message</button>
        </li>
      </ol>
    </div>
  </div>
</details>
```

- **One row, both insights.** The outline and the session's /explain artifacts share this
  single disclosure, so the session head costs one row, not two.
- **One click, nothing nested.**
  1. Closed, the strip shows the `now` line and the counts it has.
  2. Open, it shows everything: the Timeline button and the Explanations link, `overall`, the state line, and
     every topic **flat** — its heading, its time, its bullets and its Jump, with no per-topic
     disclosure and no collapse state. The body scrolls inside `--outline-max`; it doesn't fold.
- **Column.** Open, everything in the body sits in one centered `.outline-column` — the same
  `max-width: calc(var(--measure) + var(--space-9)); margin: 0 auto; padding-inline: var(--space-4)`
  box `.transcript-inner` and `.composer-inner` center (§chat.transcript/transcript-items "Column
  width") — so the buttons, `overall`, the state lines and the topics track the column below at
  every width instead of pinning to the pane's left edge. `.outline-topics` and `.outline-overall`
  keep their `--measure` cap inside it; the body's own padding is vertical only (the shell keeps the
  full-width `--color-border` rule and the `--outline-max` scroll). Below §3's 72ch floor the box
  fills the pane, so narrower widths read exactly as a left-pinned column — the centering only shows
  when the column has margins to center in. The summary row above stays full-width chrome, like the
  session head it hangs from.
- **Explanations.** When the session has any, the summary gains
  `<span class="outline-count outline-explained">· Explained {n}</span>` after the topic count,
  counting finished, openable pages only (a run still in progress shows in the thread as its
  running row, and is counted and listed nowhere until its final entry lands),
  and the body opens with `Open {n} Explanations`, a link styled as a ghost button to
  `#/explanations/{sessionId}` — the Explanations page with this session's filter set
  (§app.insights/explanations-page) — followed by `Latest · {topic} · {relative time}`. There is
  no gallery dialog: the page is where explanations are browsed, one session's or all of them.
- **Every explain link opens in the same tab.** The Explanations page's cards
  (§app.insights/explanations-page), the transcript's report row and the session pane's explain row are all plain links to
  `/explain/:id` with no `target`. In an installed app a new tab is a new window whose history
  has one entry, so Back couldn't return to Sova; in place, it can. `/explain/:id` stays a
  standalone document for direct links. The server sends it with
  `Content-Security-Policy: sandbox allow-scripts` (no `allow-same-origin`): the model-written page
  runs in an opaque origin, so its scripts can't read Sova's storage or call its API as the
  user, while its one inline `?theme=` script still applies the theme, and the thumbnails'
  `sandbox=""` frames render as before. None of them carries the `external` icon or a "new tab"
  suffix any more, so each link's accessible name is just what it is — the report row and the
  pane row start with a visually hidden `Explanation: ` ahead of the topic, read as
  "Explanation: {topic}". The `external` glyph on `Open {n} Explanations` is unrelated: that link
  leaves the session for the Explanations page.
- **Open state.** The strip is closed by default and **nothing is persisted** — the open state
  lives in the component alone. The session view is a keyed `<Show>` on `viewKey()` (`src/App.tsx`,
  `chat:{force}:{path}` / `watch:{why}:{path}`), so a refetch doesn't remount the strip and a
  deliberate open survives updates, while navigating to another session, another mode, or the
  landing page remounts it closed. It should never stay open on nav away, so there is nothing
  worth persisting.
- **Opening a session.** Opening a session — a first visit or a switch back — shows its strip at
  its full height from the view's first frame, so the transcript below never moves when the
  insight lands. Until that load lands the strip is built from what the client already holds of
  THIS session, never another's: the session list's outline snapshot (`outlineNow`,
  `outlineTopics`, `outlineGist`) fills the closed row, "Current goal · {now} · {n} topics", and
  the body's `overall`, and the app's explanations poll gives the Explained count, the
  Explanations link and the Latest line. The state line, the live dot and the topics come with
  the insight, which then replaces all of it. A session the list knows no outline and no
  explanations for shows no strip and holds no space for one until its insight says otherwise.
- **Dismissal.** A `pointerdown` anywhere outside the strip closes it — the transcript, the
  sidebar, the composer, the pane — on the press, not the release. Inside is everything within
  the disclosure (the summary row, a topic's heading and bullets, Jump, `Open Timeline`,
  `Open {n} Explanations`). Following the Explanations link leaves the session, which remounts
  the strip closed. **Esc** dismisses it only when the
  press starts inside the strip, and never calls `preventDefault` — every other Esc in the product
  (the pane's close, Inputs' armed-rewind cancel, a dialog's own) keeps its behavior. Each of the
  three close paths — the summary toggle, the click-away, Esc — hands the transcript back the
  strip's `--outline-max` of flow.
- **Missing data.**
  - When `outline` is null but the session has explanations, the row still discloses: the label
    reads "Explained", the summary is `Explained · {n} · {latest topic}`, and the body holds the
    Explanations link and the Latest line.
  - When `outline` is null and there are no explanations, render no strip at all. Most sessions
    have neither, and an empty strip on each of them is noise.
  - Leave out an empty `now` (the summary then shows only the label and count), and likewise an
    empty `overall`.
- **Open Timeline.** A ghost button beside the Explanations link, opening the session pane on
  its Timeline tab (§chat/timeline): this goal's topics and every past summary's as chapter markers, with
  this session's inputs, tool density and idle gaps drawn in between them. It is always there,
  explanations or not — the summaries are what the axis is built from, and the Timeline is where
  the goals before this one went. It shares `.outline-explained-open`, so the two sit on
  the body's first line and space each other.
- **Topic details.** Each topic is an `li.outline-topic`: a static `.outline-topic-head` row (the
  heading, then the time at the end), then its `.outline-bullets`, then Jump. The head row is
  not a control — no pointer cursor, no hover underline. `.outline-hash` appears only on
  `manual` topics. The time is in mono 24-hour format, with the date prefix when the day isn't today
  (§chat/transcript timestamps). **It is the topic's own section's time** — `sectionAt`, the last
  message of the stretch of conversation the topic's latest update claimed
  (§app.insights/summary-sections) — so topics one summarizer run updated each show their own time.
  A topic without a section (a snapshot from before sections, or one the live overlay invented)
  shows `at`, the summary's own time: when the summarizer last wrote it.
- **Newest first.** Topics run newest first, by that same time; ties keep the later topic first. A
  topic the conversation returns to rises to the top. Only the display is sorted: the outline keeps
  its topics in the order they were created.
- **`updating` / `drafting`.** Put a `.live-dot` after `.outline-label` (a summarizer is running
  now), and the state line reads "Updating".
- **Jump to Message.**
  - It scrolls the transcript item whose entry id equals `entryId` into view, then stops
    auto-follow, so Jump to Latest appears (§chat/transcript). `entryId` is the first message of the
    topic's own section (§app.insights/summary-sections), so no two topics a run updated jump to the
    same place.
  - Leave it out when `entryId` is null or the transcript has no row for it (it was compacted
    away). That is asked of the rows the transcript renders, so a row it hasn't built yet still
    offers Jump, which builds it (§chat.transcript/rendering). While the transcript has older rows
    it hasn't fetched it is offered too, and the Jump fetches them down to the row
    (§chat.transcript/rendering); it removes itself if the branch has no such row. It is decided each time the strip
    opens, and when a topic arrives while it's open; a Jump that finds its item gone since then
    removes itself instead of scrolling nowhere. A topic without
    Jump still shows its heading, time and bullets.
- **Refetching.** Refetch after a watch `append` or chat `agent_settled`, debounced. Update in
  place.
- **Folded width.** `.outline-body` caps at 50vh instead of `--outline-max` (40vh).
- **Focus.** In Focus (§chat.transcript/focus-view) the strip is hidden on a single-chat screen;
  it comes back as it was when Focus turns off.

## §app.insights/summary-sections — One section of the conversation per topic

The per-session summary (the pi-config `topic-outline` extension) is written in runs. Between runs,
the offset (`basisLeafId`) keeps a run from summarizing messages an earlier run already did. Within
a run, **each section of the transcript is claimed by exactly one topic**, and a topic's Jump and
time come from its own section.

- **Claims.** Each topic update names the range of the run's new messages it covers, first and
  last (`from`/`to`). Within one run no two accepted ranges cover the same messages, except that two
  neighbours may share the one message where one ends and the next begins, as long as each keeps a
  message of its own. Ranges are taken in the model's order: one that overlaps a range already
  accepted in the run is dropped, whole, and so is one that runs backwards or names a message the
  run wasn't given. This is enforced in code, not only asked for in the prompt.
- **Lookback, for context only.** A run also reads the last 4 messages before its offset (user and
  final assistant text, at most about 2,000 characters in all, the oldest dropped first), marked
  already summarized, because the previous run may have cut a thread halfway. It never claims them:
  a range touching one is refused.
- **One fact, one topic.** The prompt asks the model to split the new messages into consecutive
  ranges, one per topic; never to repeat a fact in two topics; and to keep a report that mentions
  other threads in passing in the range of the ask it answers. Topics carry 1–3 bullets of
  outcomes; a next step ("The rerun goes ahead once the last fix branch is merged.") is not one.
- **Stored on the topic.** The snapshot keeps the claimed range on the topic (`range: {from, to}`,
  each an anchor with its entry id and timestamp) beside `anchor`, which becomes the range's
  start. Both are additive: a snapshot from before ranges loads as it did, everywhere it is read
  (the extension, its terminal panel, Sova's decoder), and a malformed range is ignored, not its
  topic. A model that answers in the older single-`anchor` form still works, as a one-message range.
- **Jump.** A topic's Jump (§app.insights/insight-strip) lands on the first message of its latest
  section, so two topics one run updated never jump to the same place. When that message is tool
  traffic no row marks, the range's ends move inward to the nearest message that has a row.
- **Time.** A topic's time is the last message of its latest section (`sectionAt`), not the run's
  clock, so topics one run updated show different times. It orders the strip's topics
  (§app.insights/insight-strip) and the Overseer's `Topics (newest first)` line
  (§app.overseer/tools). Without a section, a topic falls back to `at`, when the summarizer last
  wrote it.

## §app.insights/compaction-row — Compaction row

The compaction `info` row (§chat/transcript) becomes a disclosure. It's fed by
`SessionInsight.compactions`, matched to the row by id.

```html
<details class="disclosure compaction">
  <summary class="disclosure-summary">
    <span class="icon icon-sm icon-twist" …chevron-right…></span>
    <span class="disclosure-label">Compacted</span>
    <span class="disclosure-preview">· <span class="text-mono">67,401</span> tokens summarized</span>
  </summary>
  <div class="disclosure-body">
    <div class="compaction-summary">{summary}</div>
    <p class="toolcard-section-label">Files read</p>
    <ul class="compaction-files"><li>~/…/extensions.md</li></ul>
    <p class="toolcard-section-label">Files changed</p>   <!-- omit an empty list -->
  </div>
</details>
```

The summary is plain text with `pre-wrap`, the same as `.message-text`. Paths use `~` in place
of `$HOME`.

## §app.insights/tokens-motion-and-accessibility — Tokens, motion, and accessibility

- **Tokens.** One new token: `--outline-max` (40vh). **No new colors.** Neutrals and the status
  tokens cover everything, and accent appears only on live-sourced Working/Starting chips and
  focus.
- **Motion.** Nothing new animates but the token chart's scrub card, which lifts in (scale .96 to
  1, 120ms) like the drag ghost and collapses to its end state under reduced motion
  (§app.insights/velocity-scrub). The pulse is reused as the skill's live indicator. Meters
  never animate their fill.
- **Accessibility.**
  - The meter's number is its accessible value, and the track is `aria-hidden`.
  - Every section and card is labelled by its heading.
  - Status chips are text.
  - The foot row is a link named by its text.
  - Contrast pairs:
    - The meter fill is muted on sunken: 5.40 (dark) and 4.75 (light), both clearing 3:1 for a
      graphical object.
    - Ink-2 on sunken (card heads) is 7.65 and 7.22.
    - Ink-2 on accent-tint (the current foot row) matches the selected session row.

---

