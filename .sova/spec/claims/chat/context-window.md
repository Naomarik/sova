# §chat/context-window — Context window
> Part of the Sova design spec · [overview](../design/overview.md)

How full the model's context is, as of the last reply. The data is `ContextInfo
{ tokens, window | null }`, or `null` when there's no assistant turn yet. It appears in the
session head in **chat and watch** views.

## §chat.context-window/plain-text-not-a-meter — A token count with the list's ring, not a meter

The readout is a token count with the list's 12px ring beside it (§chat.context-window/sidebar-ring),
never a bar and never the ring alone. The skill's `.meter` puts a 6px bar under its number, and
in a 56px head that costs a line; the ring sits on the row. The count says how much is in
context, "222k", and from a 720px head also what it is out of, "222k / 1M". The share is the
ring's arc: **no percent is shown in the head.** The percent is said in the `title` and to AT
(§chat.context-window/exact-numbers), in the one sentence, and on the Context tab's top line
(§app.subagents-pane/context-tab).
Closeness to the limit is carried by the arc, then by the hue of the ring and the count, and at
the top step by a glyph too, so it never rests on hue alone.

## §chat.context-window/sidebar-ring — The list ring: a deliberate exception

**A ring is a bar**, and the rule above says the context readout is never one standing alone.
One list row gets one alone anyway: the session pane's worker row
(§app.subagents-pane/worker-rows, line 1). The sidebar's session rows (§app/session-list), the
Agents board's rows (§app.insights/team-cards) and a project Sessions tab's rows
(§app.project-overseer/sessions-list) draw no ring of their own: their context is the arc of the
composer's waiting glyph (§chat.composer/waiting-badge) — the sidebar row's sigil under its time,
the board's and Sessions tab's title glyph — which steps, hides and words its reading by the same
rules (no arc without a window or right after a compaction; the hover "Context: {n}% used, as of
the last reply", which the sidebar's sigil follows with its open questions). The heads borrow the
same ring but never alone: the session heads put the token count beside it
(§chat.context-window/markup), and the session pane's view head the percent in words
(§app.subagents-pane/transcript-view). This is the exception, stated once, with what buys it,
and the glyph's arc on those rows stands on the same grounds:

- **It is list-scale, where text is not affordable.** The head has 56px and a full line to spend;
  a row has a narrow line already holding its facts, and 279 of them scroll
  past. "24%" on every row is 279 numbers to read when the question is *which rows are close to
  the edge* — a question a shape answers at a glance and a column of digits does not.
- **It is static.** No animation, no transition, no indeterminate state, no pulse. It never
  reports that something is happening, only what the last reply left behind. The row's one
  sanctioned moving thing is still its replying mark.
- **The AMOUNT is the signal; hue only repeats it.** The arc length carries the fact at every
  value, including every value under 80% where there is no hue at all. `.context-warn` and
  `.context-error` recolour a ring that is *already visibly three-quarters or all the way round*.
  So this is not status by hue alone, and it doesn't need the dot-plus-word rule the chips live
  under — there is no word to drop, because the geometry is the word.
- **The sentence is the head's sentence.** The worker row's ring `title` is `contextSentence`,
  byte for byte what the head's gauge and `#context-desc` say; the glyph's hover says "Context:
  {n}% used, as of the last reply" (on the sidebar's sigil, then " · {n} open questions").
  Hover or long-press gets the numbers, and the session's head the exact ones; nothing is only in
  the arc.
- **The head keeps its text, and that is why the exception is safe.** A bar cannot say
  "compacted" and cannot name a token count. The head is where those sentences are said — the
  session head for a session row, the pane's view head for a worker row — so the ring never has
  to carry a state it has no shape for; it just doesn't render.

**What the ring cannot express**, and what happens instead:

| Case | The row shows | Where the fact lives |
|---|---|---|
| No window (the model's limit is unknown) | **No ring.** A fill with no denominator is a lie about the arc | The head: "237k", tokens only, no percent |
| Just compacted (`null` after a compaction row) | **No ring.** An empty ring would read as 0%, which is a claim we can't make | The head, in words: "compacted" |
| No reply yet (`null`, no compaction) | **No ring.** Nothing has filled anything | The transcript's empty state, "Nothing sent yet" |

In all three the worker row's line simply has no ring; a sidebar row's sigil and a board or
Sessions tab row's title glyph draw no arc, and the sigil shows the open questions alone, if any.

## §chat.context-window/honesty — Honesty: what the row's number is, and isn't

The head reads the **active branch**; the row reads the **file tail**. They are not the same fact,
and on some sessions they visibly differ:

- **A rewound or branched session can show a different fill in the row than in the head.**
  `readTailContext` scans backwards from EOF and takes the first assistant reply with usage,
  exactly as `readTailModel` takes the last model — "the file end wins", not branch-aware. Open a
  session whose active branch is behind the file's end and the head's gauge is the one that
  describes what you are looking at. The row is describing the file.
- **A TUI mid-turn lags.** The live record carries no context, so a watched session's ring holds
  the last reply's value until the new reply is appended and the index re-reads the tail. It is
  never wrong, only late — which is the same contract the head's gauge has during streaming.
- **The topics count comes from the same snapshot as the line it sits beside.** In the file, both
  are read off the one accepted `topic-outline` entry (`readTailOutline`), so the sentence and the
  figure describe one moment and cannot contradict each other. A live session's newer broadcast
  overrides both together when it carries its `topics` array; when it carries only a "now" line,
  the count stays at the file's — the one case where the two can be a snapshot apart, and it
  resolves as soon as the next entry lands.

## §chat.context-window/markup — Markup

It goes after `.session-head-main`, **before** the remote and `TUI` chips and Session details. It
is the only copy: the meta line carries no context. The same markup sits in every head that shows
a session's fill: the chat and watch head, a workspace pane's head (§workspace.groups/a-pane), the
Overseer page's head (§app.overseer/head-layout) and a project overseer's head
(§app.project-overseer/page).

```html
<header class="session-head">
  …back…
  <div class="session-head-main">
    <h1 class="session-head-title" …>…</h1>
    <p class="session-head-meta">
      <span class="text-mono" title="{cwd}">~/webapps/sova</span>
      …
    </p>
  </div>
  <span class="context-gauge {context-warn|context-error|context-compacted}" title="{exact sentence}">
    <!-- ≥95% only: -->
    <span class="icon icon-sm" style="--icon: url(/icons/alert-circle.svg)" aria-hidden="true"></span>
    <!-- with a window, never when compacted: the list's ring -->
    <span class="context-ring {context-warn|context-error}" title="{exact sentence}"><svg aria-hidden="true">…</svg></span>
    <span class="context-value" aria-hidden="true">222k<span class="context-of"> / 1M</span></span>
  </span>
  <span class="visually-hidden" id="context-desc">{exact sentence}</span>
  …remote chips… TUI chip… Session details…
</header>
```

**AT.** All the visible context text is `aria-hidden`, because CSS drops the window on a narrow
head. The fact reaches AT through **one** sentence, `#context-desc`, which sits outside the
readout and is never hidden. Point the head title at it with
`<h1 class="session-head-title" aria-describedby="context-desc" …>`. When nothing is shown (no
reply yet), omit both the sentence and the `aria-describedby`.

## §chat.context-window/format — Format

| Value | Shows | Rule |
|---|---|---|
| Tokens under 1,000 | `812` | exact |
| Under 10k | `8.4k` | 1 decimal, and a trailing `.0` is dropped (`8k`) |
| 10k to under 1M | `237k` | whole thousands, rounded. A value that rounds to `1000k` shows as `1M` |
| 1M and up | `1M`, `1.5M`, `2.1M` | 1 decimal, `.0` dropped. 1,048,576 shows as `1M` |
| Percent (the sentence only, never the head) | `24%` | `floor(tokens / window × 100)`, so it never shows 100% before the limit is actually reached. `<1%` when above 0 and under 1. Over the window it shows the real value (`103%`) |
| Head 720px and up | `222k / 1M` | tokens / window, beside the ring |
| Head under 720px | `222k` | tokens, beside the ring |
| Window unknown | `237k` | tokens only at every width: no ring, no color steps |

The numbers are mono (`--font-mono`, `--fs-mono`) with tabular numerals, in `--color-ink-2`.
"compacted" is `--fs-caption` body type in `--color-ink-muted`.

## §chat.context-window/steps-toward-the-limit — Steps toward the limit

| Share of window | Class | Color | Extra |
|---|---|---|---|
| under 80% | none | `--color-ink-2` | — |
| 80% and up | `.context-warn` | `--status-warn` (6.42 dark / 5.93 light on the head's surface) | — |
| 95% and up | `.context-error` | `--status-error` (5.42 / 6.01) | The `alert-circle` glyph before the ring |

Thresholds use the exact ratio, not the rounded percent. The head's ring fill and token count
take the same class.

## §chat.context-window/exact-numbers — Exact numbers (title and AT)

- **With a window:** "Context: 237,412 of 1,048,576 tokens (24%), as of the last reply."
- **Window unknown:** "Context: 237,412 tokens, as of the last reply. This model's limit is
  unknown."
- **Compacted:** "Context was compacted. The next reply reports the new size."

Use `title` on `.context-gauge` for hover, and the same text in `#context-desc` for AT. Use comma
thousands.

## §chat.context-window/states — States

| State | Shows |
|---|---|
| No assistant turn yet (`null` and no compaction row) | **Nothing.** No readout and no sentence. The empty state (§chat/transcript) already says "Nothing sent yet", and a "No replies yet" readout would repeat an absence |
| Just compacted (`null` after a compaction row) | `.context-gauge.context-compacted`: the word "compacted" (in body type, muted), no ring, at every width |
| Window unknown | The token count ("237k") alone, no ring, at every width |
| Streaming | It keeps the last reply's value until the turn ends, then updates. It never animates and never pulses |
| Watch view | Same rules, from the same data |

## §chat.context-window/last-reply — Which reply counts

"The last reply" is the last assistant reply on the branch that **measured the context**. Two
kinds of reply are passed over: one that ended in an error or was aborted (`stopReason` `error`
or `aborted`), whether or not it reports usage, and one whose usage reports zero input, cache read
and cache write. A failed request, such as a provider error, says nothing about the context.
The readout shows the most recent earlier reply that does measure it. A compaction met first
still means "compacted", and no qualifying reply means nothing is shown, as the States table
says. It never drops to 0% because of a failed reply. The same rule holds everywhere the fill is
shown: the head's value from the server, the client's recount of the loaded transcript and of a
live reply as it ends, and the sidebar ring read from the file's tail.

## §chat.context-window/width-budget — Width budget: what collapses first

The readout stays in the head row at **every** width, 320 included, and never moves to the meta
line. It narrows by the **head's** width (a named container on `.session-head`, with an `@media`
floor, because these rules contract):

1. **Head ≥ 720px:** the ring and "222k / 1M" (about 90px). The Overseer page's head follows the
   same step.
2. **Under 720px** (the Fold's cover screen, about 412px, and 320 included): the ring and
   "222k" (about 50px). A window-less "237k" and "compacted" read the same at every width.
3. A workspace pane's 40px head (§workspace.groups/a-pane) is never a 720px head: it shows the
   short form at every width.

Under 520px the cwd truncates first; the title block keeps its floor (below). Order of
sacrifice: the window, then the cwd. The title is the last thing to shrink. The model isn't in
this budget at all anymore: it lives in the composer flyout (§chat/images), which is full-width
at every size. The session head carries no subagents or team chip (§app/insights), so nothing
else competes with the readout for the row.

Two more head rules cover every head, not just chat:

- **Floor.** `.session-head-main` has `min-width: 72px`. Whatever else lands in the head later,
  the title and meta line can't collapse to nothing. Extra chips overflow before the title
  disappears, and each new head chip needs its own narrow rule.
- **Mode trigger** (chat, §chat/mode-menu). Not in the head: it lives in the composer (§chat/composer),
  so it takes nothing from this budget.

## §chat.context-window/tokens — Tokens

`--font-mono`, `--fs-mono`, `--fs-caption`, `--color-ink-2`, `--color-ink-muted`,
`--status-warn`, `--status-error`, `--space-1`. The sidebar ring adds `--color-border` (the
track) and reuses `--color-ink-muted` (the fill at rest) and the two status tokens (the fill at
its steps); its geometry — 12px box, 1.5 track, 2 fill — is written in §app/session-list's Tokens.

---

