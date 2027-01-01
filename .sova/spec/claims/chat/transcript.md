# §chat/transcript — Transcript (main pane)
> Part of the Sova design spec · [overview](../design/overview.md)

## §chat.transcript/anatomy — Anatomy

```html
<main class="app-main">
  <header class="session-head">
    <a class="button button-icon button-ghost app-back" href="#/" aria-label="Back to Sessions">…chevron-left…</a>
    <div class="session-head-main">
      <h1 class="session-head-title" tabindex="-1">Add a watch endpoint for TUI sessions</h1>
      <p class="session-head-meta">
        <span class="text-mono" title="/home/user/webapps/sova">~/webapps/sova</span>
        <span aria-hidden="true">·</span>
        <span class="text-mono">claude-opus-5</span>
      </p>
    </div>
    <!-- a project's chat only, first on the right (§app.projects/head-button); the name hidden on a phone -->
    <a class="button button-ghost session-head-project" href="#/projects/prj_…" aria-label="Open the Sova page" title="Open the Sova page">…compass… <bdi class="session-head-project-name">Sova</bdi></a>
    <!-- the context readout (§chat/context-window) -->
    <!-- a session with a profile, once its first message is sent (§chat.profiles/after-first-message) -->
    <span class="profile-chip-wrap"><button class="button button-ghost profile-chip" aria-haspopup="dialog">…icon… Docs reviewer</button></span>
    <span class="chip chip-accent"><i class="chip-dot"></i>TUI</span>   <!-- live only; static, no pulse -->
    <a class="button button-icon button-ghost session-share-open" href="#/share/…" aria-label="Share session">…share…</a>
    <button class="button button-icon button-ghost session-details-open" aria-label="Session details">…info…</button>
  </header>

  <section class="transcript pane" id="transcript" aria-label="Transcript">
    <div class="transcript-banner">…error/notice banner; omitted when there is none…</div>
    <div class="transcript-inner">
      <div class="thread">…items…</div>
    </div>
    <button class="button jump-latest">…chevron-down… Jump to Latest · 3 new</button>  <!-- conditional -->
  </section>
  <button class="button focus-toggle" aria-pressed="false" aria-label="Focus" title="Focus">…expand…</button>  <!-- §chat.transcript/focus-view -->

  <footer class="composer">…§chat/composer…</footer>
</main>
<div class="visually-hidden" role="status" aria-live="polite"><!-- turn announcements --></div>
```

- **Head title.** Uses `.session-head-title`, a single line with the full text in `title`. The
  `h1` is sized as a heading-s on purpose: the page is dense and the title is chrome, not a
  display headline.
- **What the head holds.** Back, the title block, for a chat that belongs to a registered project
  its project button first on the right (§app.projects/head-button), the context readout
  (§chat/context-window), the remote chips, the `TUI` chip, a 44px **Share session** icon link (`.session-share-open`, icon `share`, to
  the share page `#/share/<id>`, §app.session-share/share-page) and Session details, and, in the
  title block under the path line while a transport from this device runs or needs you, its
  progress line (§app.transport/progress). No subagents or team chip (§app/insights). Nothing else: the model and the session's
  own facts moved into the composer (§chat/composer, §chat/images), which is where the session is acted on.
  In Focus (§chat.transcript/focus-view) the head holds only Back (where it shows) and the title.
- **Model.** Chat sessions read it off the composer's model indicator (§chat/composer) and change it in the
  flyout's Model row (§chat/images); neither is in the head. Watch sessions keep it in
  `.session-head-meta`, as plain mono text they can't change.
- **A usage-limit turn offers a subagent-profile switch.** In a held chat, the live errored
  assistant and the historical `:stop` error row carry the calm limit row beside that actual
  failure (§chat.subagent-profiles/limit-row). Its provider comes from the error text or that
  failed assistant's own producing model, never the chat's current model. The error feed yields
  to a matching live assistant row so the offer is not duplicated. Watched and worker transcripts,
  tool failures, and non-limit errors carry no such switch. It changes this chat's later
  subagent work only, and never switches automatically.
- **Overseer marks.** A user row the Overseer sent carries an **Overseer** tag
  (§app.overseer/sent-marker); its actions are unchanged, Rewind included. An Overseer dialog
  answer renders as the machine row "Overseer chose: {answer}" (§app.overseer/dialog-answers).
- **Copy Session Path.** Gone from the head. The path is a session fact, and it's copied from
  the session pane's Session tab instead, which is where the rest of them live.
- **Archive Session / Unarchive Session.** Web sessions only, in the Session pane, not the head. Moves the
  session between the sidebar regions (§app/session-list "Archiving"). `aria-disabled` while live and not
  archived.

## §chat.transcript/transcript-items — Transcript items (by `TranscriptItem.kind`)

The browser's **Compress thinking & tool calls** preference is on by default (§chat.work-chain-setting/preference). On, working rows use the existing compact timeline; off, the thinking disclosures and tool cards described below retain their original DOM, styles, spacing, and estimates. The preference updates every open transcript without a reload.

Render items in array order. The column is `.thread` (gap `--space-4`) inside `.transcript-inner`,
centred at `--measure` plus 96px (`--space-9`). Messages, tool cards, thinking, and thumbnails
cap at `--measure`.

**Column width.** `--measure` is 72ch (648px in Inter at 14.5px, where 1ch is 9px) at folded
width, and it grows with the pane from unfolded up:
`clamp(72ch, 100vw − --sidebar-width − --space-9 − 2 × --space-8, 110ch)`. That keeps 64px of
margin on each side of the column until the 110ch cap (990px). The formula is under 72ch until
the viewport reaches 1192px, so it grows without a jump. The banner, the composer
(`.composer-inner`), the Current goal strip (§app/insights), Jump to Latest, and a new session's
empty state (its profile cards and setup card) follow the same token, so they stay
aligned with the column.

| Viewport | Pane | `.transcript-inner` | Message cap | Composer |
|---|---|---|---|---|
| 390 (folded) | 390 | 390 | 358 (pane minus padding) | 358 |
| 768 | 448 | 448 | 416 (pane minus padding) | 416 |
| 1024 | 704 | 704 | 648 (72ch) | 672 |
| 1280 | 960 | 832 | 736 (~82ch) | 832 |
| 1440 | 1120 | 992 | 896 (~100ch) | 992 |
| 1920 | 1600 | 1086 | 990 (110ch, the cap) | 1086 |

The cap is the reading limit. Prose in Inter runs about 7px a character, so 110ch is about 140
characters, and the extra width mostly goes to code, diffs, and tool output. Everything up to
1191px, folded included, is the same as the old fixed 72ch.

**user.** A right-aligned tinted bubble.

```html
<article class="message message-user" aria-label="You, 14:06">
  <div class="message-head"><span class="message-author">You</span><span class="message-time">14:06</span></div>
  <div class="message-body message-text">{text}</div>
</article>
```

**assistant-text.** A left-aligned surface bubble. The author is the session's model id (short
form), a Claude model by its catalog name, of the model that answered when the reply records it
(§app.claude-code-provider/model-names, §app.claude-code-provider/model-identity), a Fireworks model
by its name, of the version that was asked for (§app.fireworks-provider/names), or `pi` when
unknown. Consecutive assistant-text items in one turn share one head: render
the head only on the first. A measured reply's head opens its timing card, and its time is a
button (§app.insights/reply-timing-hover); an unmeasured reply's head is as shown here.

```html
<article class="message">
  <div class="message-head"><span class="message-author text-mono">claude-opus-5</span><span class="message-time">14:06</span></div>
  <div class="message-body message-text">{text}</div>
</article>
```

MVP renders plain text with `white-space: pre-wrap` (`.message-text`). If markdown is added later,
drop `.message-text`. `.message-body` already styles `p`, `ul`, `ol`, inline `code`, and `pre`.
Don't syntax-highlight in accent colors; the accent means action.

**thinking.** Collapsed by default. A native `<details>`, so it needs no script and AT announces
expanded or collapsed. Only the expanded thinking content is inset 20px on each side and
uses italic 13.5px body text (`--fs-body` minus 1px) in `--color-ink-2`, on a subtle
`--color-sunken` quote-like block with `--space-3` padding and `--r-sm` corners. It draws no border.
Its summary stays unchanged; other disclosure bodies and tool output keep their own styles.
This treatment applies to settled and streaming thinking, with compact working rows enabled or disabled.

```html
<details class="disclosure">
  <summary class="disclosure-summary">
    <svg class="icon icon-sm icon-twist" aria-hidden="true">…chevron-right…</svg>
    <span class="disclosure-label">Thinking</span>
    <span class="disclosure-preview">· {first line of text, ~80 chars}</span>
  </summary>
  <div class="disclosure-body thinking-body">{text}</div>
</details>
```

While thinking streams, the summary shows `<span class="live-dot"></span>` after the label. The
preview updates live and the disclosure stays closed unless the user opened it. If the user opens
it, keep it open across updates, because the open state is theirs.

**tool-call and tool-result.** One card per call. Expanded tool content and returned media
have no horizontal separator beneath the summary; spacing, outer card boundaries, and focus
styles remain unchanged. Pair them by `toolCallId`, and render the card
at the tool-call's position. A result with no matching call gets its own card with the name
"result".

```html
<div class="toolcard">
  <details class="toolcard-details">
    <summary class="toolcard-summary">
      <svg class="icon icon-sm icon-twist" aria-hidden="true">…chevron-right…</svg>
      <svg class="icon icon-sm" aria-hidden="true">…terminal|file|search|more…</svg>
      <span class="toolcard-name">bash</span>
      <span class="toolcard-arg">npm run typecheck</span>
      <span class="chip chip-success"><i class="chip-dot"></i>Done</span>
    </summary>
    <div class="toolcard-body">                                 <!-- built the first time the card is opened -->
      <div class="toolcard-section">
        <div class="toolcard-section-label">Arguments</div>
        <pre>{JSON.stringify(args, null, 2)}</pre>
      </div>
      <div class="toolcard-section">
        <div class="toolcard-section-label">Output <button class="button button-sm button-ghost">Copy Output</button></div>
        <pre class="toolcard-output">{result text}</pre>
      </div>
    </div>
  </details>
  <!-- only when the result carries images: the .toolcard-media strip (§chat.images/thread-thumbnails) -->
</div>
```

- **Arg summary**, one line: `bash` → `command`; `read`/`write`/`edit` → `path` (or `file_path`);
  `grep`/`find` → `pattern`; otherwise the first string value in args. It's mono and truncated,
  with the full value in `title`.
- **Status chip.** The word always accompanies the dot.

  | State | Chip |
  |---|---|
  | No result yet and the session is streaming | `.chip.chip-accent.chip-live` "Running" |
  | Result is OK | `.chip.chip-success` "Done" |
  | Result is an error (`isError` in `raw`) | `.chip.chip-error` "Failed" |
  | An extension refused the edit before it was made | `.chip.chip-warn` "Refused", and under the row "Refused by {extension title}", its reason and, while that extension can still refuse edits, **Allow Once** (§app.extensions/edit-refused) |
  | No result and the session is not streaming | `.chip` "No result" (neutral) |

- **Errors.** Label the output section "Error" instead of "Output" and add
  `.toolcard-output-error`. The word carries the state, and the red border only reinforces it.
- **Long output.** Caps at `--tool-output-max` (320px) with its own scroll. Past 400 lines,
  render the first 200 and a `button-sm` "Show All 1,240 Lines".
- **Visibility.** Cards stay collapsed, but the summary row is always visible. The skill says tool
  turns are never hidden, since the record of what ran is the trust mechanism. Images the tool
  returned are always visible too, under the summary row, open or closed
  (§chat.images/thread-thumbnails); collapsing hides only Arguments and Output.
- **Built on first open.** Arguments and Output, with their highlighting, are built the first time
  the card is opened and kept after, as a report's body is. A running call's body follows its
  output from then on. So `Ctrl+F` finds a tool's arguments and output only in cards opened once.

**align.** An `align` tool result that changed an alignment (§chat.alignment/card): the card, or
for an earlier revision of the same alignment its one-line change row, at the call's position; the
call's own tool card renders nothing once this result is there. A failed `align` call stays an
ordinary tool-call and tool-result.

**tour.** A valid compact `record_tour` or `show_tour` projection (§app.tours/editions) renders its tour/progress card at the call's position when the call is its tour's newest successful tour call, and suppresses the paired result's duplicate row; an earlier call for the same tour is one tool line with what it reported then (§app.tours/one-card). It remains visible outside compressed thinking/tool groups. Hide tools also keeps every tour request, progress and failure row visible, even before a valid card projection exists, so waiting and cancellation never disappear into hidden work. Only a checked edition opens as a readable tour; malformed or failed results remain safe ordinary tool rows, never plausible finished tours.

**offer.** An `offer` call that showed a card (§chat.offers/card) renders the card at the call's
position, and the paired result draws nothing; Hide tools keeps it. A refused `offer` call stays an
ordinary tool-call and tool-result.

**wake.** A fired wake-nudge (pi-config's `wake_nudge` tool): under the hood a real `role:"user"`
message tagged `[wake_nudge n1] …` (shared/wake.ts `parseWakeNudge`), but it never reads as "You" —
a machine event fired the turn, not the person. Same `.toolcard` shell as tool-call/tool-result
(collapsed by default, left-aligned), with a bell where a tool card has its tool icon.

```html
<details class="toolcard">
  <summary class="toolcard-summary">
    <svg class="icon icon-sm icon-twist" aria-hidden="true">…chevron-right…</svg>
    <svg class="icon icon-sm" aria-hidden="true">…bell…</svg>
    <span class="toolcard-name">Wake nudge n1</span>
    <span class="toolcard-arg" title="check the build">check the build</span>
    <span class="toolcard-wake-time">fired 14:06 · 3m17s late</span>
  </summary>
  <div class="toolcard-body">
    <div class="toolcard-section">
      <pre class="toolcard-output">{the fired message, all four lines, exactly as sent}</pre>
    </div>
  </div>
</details>
```

- **Name.** Always "Wake nudge {id}", never the raw tag.
- **Wakes too**, each drawing the same card and treated as a wake everywhere below: a schedule's
  fire (§chat.schedules/fire), `[schedule s1] …`, named "Scheduled run s1", with `· {late} late`
  from its "Late by … (Sova was not running)." line; an extension job's end
  (§app.overseer/extension-commands), `[ext_job x1] …`, and a playbook's alignment request
  (§chat.playbooks/align-first), `[playbook_align pr_…] …`, named "Extension job x1" and
  "Playbook alignment", their `Reason:` line in the arg slot.
- **A background job's end** (§app.background-jobs/end-card) is a wake too: tagged `[job j1] …`, it
  draws the same card named "Background job j1", with what ran in the arg slot, `ended {HH:MM}` for
  when the job ended, read from its `Ended at` line (a card with none shows when it arrived), `· {late} late` from its "Late by … (Sova was not running)." line, and is treated as a
  wake everywhere below. Open, it shows the whole message: how long the job ran, where its output
  is or that it has none, how it ended, and its instruction.
- **Arg slot.** The parsed reason (`WakeInfo.reason`), muted, truncated with an ellipsis, full text
  in `title`. Empty when the extension wrote `Reason: (none)`.
- **Fired time.** Muted, `fired {HH:MM}` from the entry's own timestamp, same clock as every other
  row. `· {late} late` only when the fire was overdue (the extension's "Overdue by …" line);
  omitted for an on-time fire.
- **Open.** The whole message exactly as it was sent — all four lines (the fire line, the optional
  overdue line, the reason line, the standing instruction) — in mono, never rewritten or hidden.
- **An input, never one you typed.** A wake row is a Timeline input row (where it shows the
  reason, or "Wake nudge n1" with none — §chat/timeline), a rewind target, and a turn start for the "calls after the last user message" scan that
  decides whether an open tool call may still be running. It is not in what counts the messages
  you typed: the composer's "N inputs" trigger and the Timeline's Inputs Only view leave it out
  (§chat.timeline/inputs-only).
- **Never hidden, never titles the session.** "Hide tool calls" leaves wake rows alone, and a wake
  row never joins a hidden-tool-call group (it isn't a tool row). The session list never titles a
  session from a wake message — it waits for the next real one.
- **AT.** No author line, and the accessible name never says "You": the native `<summary>`'s own
  text ("Wake nudge n1 …") is what's announced.

**link.** A link message from a linked session on another host (§mesh.links/delivery): under the
hood a real `role:"user"` message tagged `[link_msg <link> <message>]` (`shared/link-message.ts`),
classified by that tag on reload and on the live path alike. It renders **nothing** in the thread
(no row, no pill, never "You") and is not counted among hidden rows. It is a turn start (the
"calls after the last user message" scan and turn boundaries treat it as one) but never an input:
not in the composer's "N inputs", the Timeline's Inputs Only view or the rewind targets, and
regenerating a reply to it is refused. The session list never titles a session from one. Its text
is shown only in the Agents tab (§mesh.links/agents-pane).

**topic.** A batch of notes other sessions pushed to a topic this session opened
(§chat.topics/delivery): under the hood a real `role:"user"` message tagged `[topic <name> tb_…, n
notes]` (`shared/topic-message.ts`), classified by that tag on reload and on the live path alike.
It renders as a compact collapsed card, never "You" (§chat.topics/row). Like a link message, it is
a turn start but never an input, regenerating a reply to it is refused, and the session list never
titles a session from one.

**shell.** A command you ran, with `!` or `!!` (pi's `bashExecution` entry), from Sova's message box
or from pi's own terminal: its card at its position (§chat.shell-mode/card), never the plain
`$ command` info row (which a consumer that didn't ask for wire 2 still gets). A command run while a
reply streams shows under that reply.

**info.** Compaction, labels, branch summaries and other short machine notes. Model changes,
thinking-level changes and the markers of Sova's modes are the exception: they render
**nothing** in the thread — they are settings history, not conversation. That history stays where
it belongs, on the Session pane's Changes disclosure and the Timeline's change markers
(§chat.timeline/rows); a switch's own feedback is the toast and the announcement
(§chat.model-menu/states).

```html
<div class="info-row" role="note">
  <span class="info-row-text"><svg class="icon icon-sm" aria-hidden="true">…info…</svg>
    Label "release" on <code>m41</code></span>
</div>
```

Server `text` is used as-is. Put machine facts (ids, model names, counts) in `<code>`.

**Handoff run rows.** A `/compact-handoff` run's `compact-handoff-run` entries
(§chat.slash-commands/compact-handoff-row) are info rows, one per run id: on load only the newest
entry per id renders, and a live append replaces the row carrying the same run id in place
rather than adding one at the bottom. The text is the server's one line: "Writing a handoff
note" (with `: {focus}` when given) while running, then "Handoff note saved" (with `: {path}`),
"Handoff note failed" (with `: {reason}`), "Handoff cancelled" or "Handoff interrupted". While running, the live
dot sits where the info icon goes; a failed run adds a `.chip-error` "Failed" chip and an
interrupted one a `.chip-warn` "Interrupted" chip before the text. An entry whose shape this
version can't read renders no row.

**unknown.** Render the same as info, with the text `Unrecognized entry <code>{raw.type}</code>`,
followed by a `.disclosure` labelled "Raw entry" that holds `<pre>` JSON. Never drop a row
silently.

**Model-context edits render nothing.** A `context_edit` entry (pi 0.87+; pi writes one itself
when it drops an abandoned attempt after a retried error or an overflow recovery) changes only
what the model is sent next: raw history, usage and the chat are unchanged, and pi's own chat
shows nothing for it either. So it yields no row, not an unknown one, and the message it edits
keeps its row exactly as recorded.

**report.** Subagent reports, and every other long extension message. A subagent's final
report (`custom_message`, customType `subagent-complete`) can run to 4000 characters of
markdown. As a centered caption-size info row it filled the whole viewport with literal `###`
and `**`. It's now a collapsed disclosure with the thinking disclosure's grammar: **one line**
closed, and the markdown on the left when open.

```html
<details class="disclosure report">
  <summary class="disclosure-summary report-summary">
    <span class="icon icon-sm icon-twist" style="--icon: url(/icons/chevron-right.svg)" aria-hidden="true"></span>
    <span class="visually-hidden">Report from </span>
    <span class="report-from">ag_01 · orchestrator</span>
    <span class="chip chip-success"><i class="chip-dot"></i>Success</span>
    <span class="disclosure-preview">All requested checks pass. Report for items 5 and 6, plus the item 1 flag check.</span>
  </summary>
  <div class="report-body">                                   <!-- rendered only once opened -->
    <p class="report-error">Error: spawn ENOENT</p>                <!-- only with an Error line -->
    <p class="report-meta">Session <span class="text-mono">~/.pi/agent/sessions/…jsonl</span></p>
    <div class="message-body md">…the worker's final output, as markdown…</div>
    <p class="report-meta">Truncated at 4000 characters. Use agent_transcript for the rest.</p>  <!-- only if cut -->
  </div>
</details>
```

- **What's parsed** (server, `TranscriptItem.report`). The subagents extension writes the
  header `### {id} ({name}) — {status}[ · task {outcome}]`, then an optional `Error:` line, an
  optional `Session:` line, then the final output. Older builds wrote `Subagent {id} ({name})
  finished its task.` / `was killed.`, followed by a `Final output:` label, and that parses
  too. The `[Use agent_transcript for more.]` trailer becomes a flag and leaves the body.
  Anything that doesn't parse still renders as a report, with no chip.
- **Closed: exactly one line.** Who (`{id} · {name}` in mono, or the message's customType), the
  status chip, then the body's first non-empty line, with markdown marks stripped (`#`, `**`,
  backticks, list bullets, link syntax). It's truncated with an ellipsis and never wraps.
- **Status chip.** Failure comes first, using the extension's own "failed" rule:

  | Worker | Chip |
  |---|---|
  | An `Error:` line, task `error`, or status `error` | `.chip-error` "Failed" |
  | Status `killed` | `.chip-warn` "Stopped" |
  | Task `aborted` | `.chip-warn` "Aborted" |
  | Task `success` | `.chip-success` "Success" |
  | Status `done` (older reports) | `.chip-success` "Done" |
  | `starting` / `running` / `waiting` / `stopping`, no task outcome | `.chip-info` with the status word |
  | Anything else | neutral `.chip` with the status word |

  "Waiting" with task `success` reads "Success". Waiting is the worker idling after a finished
  task, and the task result is what you're scanning for.
- **Open.** The body goes through the markdown renderer (§chat/markdown), capped at `--measure` and
  left-aligned in the disclosure's indent, with no left rule. It's never centered, and never
  caption size. Path chips work in it (§chat/images). Error is `--status-error` caption text. Session and
  the truncation note are `--color-ink-muted` captions. The body is parsed only when the row is
  first opened, so a transcript with dozens of reports stays cheap.
- **Explain rows: running.** An `/explain` run appends its `explain-doc` entry twice under one
  `data.id`: at spawn with `status: "running"` and an empty summary, and at settle with no
  `status`. Per id, only the newest entry renders (as with an older session's align-doc entries), so a settled run is one
  row, and a live append replaces the running row in place. A running row is not a link — there
  is no page yet — and reads "Explaining {topic}" with the live pulse where the chevron sits.
- **Explain rows: interrupted.** A run whose fork's chat is gone before it settled (its process died for good, or was stopped) leaves its running entry as the newest. A `/reload` of the parent or a server restart doesn't interrupt it: the parent watches the fork again and the row settles when the page is written. Opening the session writes nothing, so the
  row still reads Explaining then; the session's next prompt (or its next `/explain`) appends the
  final entry under the same id with `status: "interrupted"`, which replaces the row. It carries
  a `.chip-warn` "Interrupted" chip where a failed run has "Failed", and the reason under the row
  as a muted `.report-meta` line. When a complete page was on disk anyway (the entry has `note`),
  the row reads "Explained" and links to it like any finished row; when there was none (`error`),
  it reads "Explain" and is not a link. The session pane's explain row shows the same chip in
  place of Failed.
- **Other long extension messages** (intercom messages, team questions, broker reports): any
  `custom_message` longer than 200 characters or spanning lines gets the same row, with its
  customType in place of the agent and no chip. Markdown, not `<pre>`: these payloads are
  written as markdown (`**From …**`, `_id …_`), and the renderer never runs HTML. Short
  one-liners stay `.info-row` (compaction notes, and so on).
- **AT.** The native `<summary>` is the control, and its text is the name: "Report from ag_01 ·
  orchestrator Success All requested checks…". For non-agent messages the hidden prefix is
  "Message: ". Keyboard is native.
- **Tokens.** Summary: the disclosure's (`--fs-caption`, `--color-ink-muted`, `--control-sm`),
  with the sender in `--font-mono` `--color-ink-2`, capped at 40% of the row. Body: the
  `.disclosure-body` spacing (`--space-2` / `--space-4`, no left rule) as a flex
  column with a `--space-2` gap.

**Timestamps.** Take them from `raw.timestamp` when present and format as 12-hour `h:mm AM` in mono.
If the date isn't today, prefix `Mar 4 `. Put the full ISO string in `title`.

## §chat.transcript/message-actions — Message actions

One strip of actions under each delivered message: `<div class="message-actions" role="group"
aria-label="Actions for your message|this reply">`, holding `button.button-icon.button-ghost.message-action`
icons. Under a message of yours it is end-aligned like the message head (`.message-actions-end`).
The strip is Sova's built-in contribution to the reply place (§app.commands/reply-place); what
extensions add under a reply comes after it, outside the strip, and never changes it.

- **One strip per ENTRY, never per row.** An assistant message renders one row per content block
  (`<entryId>:<n>`), so the strip hangs off the entry's LAST row that shows text — never off a tool
  card, and never once per block. Rows that are not a user message or assistant text (wake nudges,
  tool calls, thinking, info, reports, compactions, and the synthetic `<entryId>:stop` row a failed
  or aborted turn leaves) get no strip. With tools or thinking hidden, the strip follows the last
  SHOWN text row; an entry with nothing shown has no strip, and the hidden-rows disclosure never
  draws one (it renders without the actions provider). Decided in `src/lib/message-actions.ts`,
  which is the only place that answers "where does a strip go".
- **What each role offers.** Your message: `Copy` · `Share` · `Rewind`. A reply: `Copy` · `Share` ·
  `Regenerate` · `Fork`. Fork (icon `branch`, "Fork from here") creates and opens an independent
  session through that reply; the original conversation is unchanged (§chat.session-fork/from-reply).
  Copy and Share come first, followed by Regenerate and Fork. Fork is the fourth reply action and
  needs no destructive confirmation, because it abandons nothing. In a chat on an Antigravity model
  Rewind, Regenerate and Fork are not shown: that chat never replays its history into a new
  conversation (§app.antigravity-provider/lifetime).
  **Share** (icon `share`, "Share from here") opens the share page with this message as the
  start (`#/share/<id>?from=<entryId>`, §app.session-share/share-page), in chat and watch sessions
  alike; sharing only reads, so it is never refused, except off while the view doesn't know the
  session's id yet. Copy is
  absent — not disabled — when there is no text to copy (an images-only message): a Copy that
  copies nothing would claim to have copied the message.
- **Quiet until the message is asked about, and every input can ask.** The strip is hidden with
  `opacity` alone — always in the DOM, always in the accessibility tree, always tabbable, and its
  height is always reserved, so a message never moves when a strip appears or leaves. A mouse
  reveals it by being anywhere over the message region: the whole row (`.entry`), not just the
  bubble, and the row includes its **action band**. A row is `display: contents` and has no box
  of its own, so the strip's box takes over the thread's `--space-4` gap above it (a
  `−--space-4` top margin, padded back down by `--space-4 − --space-1`): the band starts at the
  bubble's bottom edge, the icons stay where they were, the row's flow height doesn't change,
  and the pointer never leaves the row on its way down to a button. A keyboard reveals the strip
  by focusing into it (`:focus-within`, reached by Tab while it is invisible); touch reveals it by
  a TAP on the message, which stays until a tap lands on another message or outside every one.
  **A hidden strip's box takes the pointer and its buttons don't** (`pointer-events: none` on the
  strip's children only), and that is what makes the first tap safe: a tap where an unseen button
  is lands on the strip's box, reveals the row, and presses nothing. The reveal is applied on the
  `click` the tap produces, not at `pointerup`, because a touch's compatibility mouse events
  arrive after `touchend` and would press a strip made live any earlier. Hover is scoped to a
  fine pointer (`(hover: hover) and (pointer: fine)`), because a coarse one leaves `:hover` stuck
  on the last thing tapped. A press that travelled more than 10px is a scroll, not a tap, and
  reveals nothing.
  Three states hold the strip open regardless of the pointer: an armed confirm, Copy's check, and
  a refusal the row is keeping. Revealed, hover and focus still deepen the ink
  (`--color-ink-muted` → `--color-ink-2`), and a coarse pointer, with no hover to deepen it,
  starts at `--color-ink-2`; quiet is a semantic colour at full opacity, never alpha —
  muted measures 4.7:1 or better on every surface a message sits on, in both themes, where a 0.6
  alpha measured 2.4:1 and failed the 3:1 a glyph needs. Each button is 44px wide and reaches 44px
  tall through an `::after` extension, so the visual row stays 36px and messages keep their
  rhythm; the boxes never overlap (44 wide with the strip's own gap between them).
- **Copy.** Your message: its text as sent, with pi's clipboard paths already stripped. A reply:
  all of that entry's text blocks joined by a blank line — markdown source, never thinking or tool
  output. Available in watch mode too: the text is on screen, and nothing owns the clipboard. The
  icon flips to a check for 1.5s and the toast says "Copied message."
- **Copy the last reply**, the command palette's action (§app.command-palette/picking) and a key with
  none by default (§app.keyboard/actions), copies exactly what the newest reply with text would
  copy with its own Copy, from the chat on screen (a chat view or a watch view), without opening its
  strip; the toast and the live region say "Copied the last reply." With no reply yet it says "This
  chat has no reply to copy yet." Its key never fires in a text field, whatever it is: there a
  copy key copies the field's own text.
- **Rewind** (your messages) moves the branch to just before that message and hands its text back
  to the composer — the same request the Timeline's input rows make (§chat/timeline), with the same refusals.
  A message another session sent comes back without its `[from session …]` header line: the
  composer gets the body alone.
  **Regenerate** (replies) walks back to the user message that started the turn, rewinds there and
  re-sends that message's own stored text and images with the session's CURRENT model, so
  switch-model-then-regenerate compares. The whole turn re-runs, tools included, and the composer
  draft is not touched. The confirm names the message that started this REPLY — never "this turn" —
  because the server rewinds to the nearest user message and moves the leaf to ITS PARENT, and a
  MID-TURN STEER is a user message: in `u1 → a1 → tool → s1 → a2`, regenerating a2 resolves to the
  steer, so s1 and a2 leave while u1, a1 and the tool call stay; regenerating a1 resolves to u1 and
  takes a1, the tool call, s1 and a2 with it. A reply that answered a scheduled WAKE nudge has no
  message of yours to send again, so Regenerate is off there with that as its reason — permanently,
  since no amount of waiting turns a nudge into something you sent. A reply that answered a topic
  batch (§chat.topics/row) is the same, with its own reason: "That reply answered notes other
  sessions pushed to a topic, not a message you sent, so there's nothing to send again.", and so
  is a reply to a linked session's message: "That reply answered a linked session's message, not
  one you sent, so there's nothing to send again." So is a reply that answered a tour's sign-in notice
  (a "Tour sign-in" wake row, §app.tours/sites) or a playbook's alignment request
  (§chat.playbooks/align-first), each with its own reason (§design.copy-deck/main-pane).
- **Both confirm inline, in place.** The first press arms: the strip becomes the sentence plus
  `Rewind Here` / `Regenerate Here` and `Cancel`. Focus follows into the confirm and back to the
  button that armed it on Cancel or Esc. The sentence says what survives as well as what goes:
  "This message and every reply after it leave the branch. The session file keeps them."
- **Some refusals are only the server's to make.** A steer awaits the extension input handlers
  before it is queued, so a message can still be on its way out after the turn it meant to
  interrupt has ended: `isStreaming` is false and the pane looks idle, yet a rewind there would
  deliver that message into the branch it rewound TO. The server refuses with `queued`, and the
  strip shows the server's sentence. The client's own checks stay a fast path and never try to
  guess this state.
- **A blocked action keeps its reason.** `aria-disabled` with the reason as `title`, never hidden:
  "Stop the current turn first.", "Wait for the compaction to finish.", "This session is open in a
  terminal, so Sova won't write to it.", "Only a chat open in Sova can rewind." (watch mode),
  "A rewind is already in progress."
- **A refusal stays on the row.** The chat announces it once; the strip keeps the sentence under
  the message it was about (`.message-actions-refusal`), so looking away doesn't lose it. The
  server is the authority: the client's own checks are a fast path, and every refusal it sends is
  rendered as-is rather than pre-empted.
- **A live reply has no strip until it lands.** Streaming rows carry no entry ids, so nothing on
  them could be copied or regenerated by id; the resync after `agent_settled` replaces
  them with canonical rows and the strip appears then. A delivered message of yours in a running
  turn already holds its strip's box, empty, so nothing below it moves when the strip appears. The
  actions left out rather than drawn
  off are a Copy with nothing to copy (above) and, in a chat on an Antigravity model, Rewind,
  Regenerate and Fork, which that chat never offers (§app.antigravity-provider/lifetime); every
  other blocked action is drawn `aria-disabled`
  with its reason, a permanent one included (Regenerate on a reply to a wake nudge, a linked
  session's message or a topic batch).

## §chat.transcript/a-queued-message — A queued message (§chat/composer, sending)

A message of yours that hasn't been delivered says which state it is in, with a dot and the word:
`Sending…` while nothing is known to hold it, then `Queued` once the server says it holds it. A
steer (what you type while the agent works) handed into the running turn stays `Queued` until the
agent takes it at its next step; a handed follow-up (a worker's report, a wake-up, a playbook's step,
the Overseer's message that goes in when the turn ends), and a steer that started a turn of its own,
read `Sending…` again. Every `Queued` row carries one action, `Remove this queued message`, removed
BY ITS ID: a duplicate in the middle of three goes, and its twins still reach the agent together, in
order. An images-only message is a row like any other; a steer whose images are being described
stays `Queued`, and Remove then takes it out the moment that step finishes, so the agent never gets
it. Remove never takes another waiting message, even one with the same text, nor one something else
queued (a reminder, a worker's report, an extension's steer). When Sova can't name the one message a
handed steer is, it refuses rather than guess, with "pi queued work of its own alongside this
message, so it can't be taken back on its own. Press Stop to clear the queue.", and that row's
Remove stays off from then on. A removed message's text does not come back. Stop
takes every waiting message back to the composer, in order (after a removal, only the rest), a
`Sending…` row on a chat still starting too, before its `hello`, and the chat never runs one it
took back (§chat.transcript/send-while-starting). A
`Sending…` row and a delivered row draw no Remove at all, not even a disabled one. A message the
server holds behind a turn (a playbook's follow-up, a steer waiting behind one) turns `Queued` and
gets its Remove when the server says so. All of this holds in every chat: pi, Claude Code, workers,
team members. As the user decided, a `Queued` row in the Lookbook's two chats has this Remove too, with
one difference: there it puts words you typed in the box back in it (§chat.design-mode/waiting-messages).

**The live transcript keeps the session file's order at every moment.** A message waiting to be
taken sits below everything the agent has done so far in the turn. When the agent takes it, its row
moves to where it landed: after every step that ran before it, and before the steps after it. A step
that ran before a steer is never drawn below that steer, so the live view, the view at the turn's
end and the view after a reload read the same.

**Messages sent while a reply runs land together.** Every steer waiting while a chat is busy (the
composer's, and any other sender's, in every chat: main chats, workers, team members, the
Overseer's) is handed to the agent at once, behind the steers it already holds, and the agent takes
all of them at its next step: each its own message with its own images, in the order sent, and one
reply after them answers them all. Their rows turn into sent messages at the same moment. Follow-ups
(worker reports, wake-ups, a parent's follow-up instructions, a playbook) still go in one at a time,
each when the one before it has been taken, and order holds across the two: a steer sent after a
follow-up waits for that follow-up. A steer handed over in the instant the agent is already taking
the ones before it can land at the step after them instead; nothing is lost or reordered. A queued row is not an
`.entry`, so it wraps itself in a `display: contents` host that gives its Remove the same hover
and tap region every other strip has.

The row's head names who queued it: `You`, `Overseer` for a message the Overseer sent into this
session (§app.overseer/sent-marker), `From a session` under the sender header "From {title}" for one
another session sent (§chat.profiles/delivery), `From an extension` under the same header, with no link,
for one an extension sent (§app.extensions/name-badge), or `Sent by Sova` for one Sova queued for the
session itself (a group send, a remote status probe). Every one of them is removable the same way.

The states are the server's to report, and a queue snapshot proves only what it still holds. Every
departure is broadcast to EVERY client of the chat as `queue_item_gone {itemId, reason, text?}`,
and THAT moves the row — a message simply missing from the next snapshot is never called "sent",
because absence is equally true of a delivery, a Stop, a refused hand-off and another tab's
removal. The five reasons:

- **delivered** — the agent took it; the row becomes a sent message.
- **removed** — a `queue_remove` took it, possibly in another tab; the row goes in all of them, and
  **the text does not come back**. Delete is a discard: Stop takes the queue back to be edited and
  re-sent, Delete says this message should never be sent, and re-pasting it into the draft would
  undo the gesture the user just made. The requester's `queue_removed` ack only settles the
  request; the `text` on it names what left, it is not an instruction to restore it.
- **cleared** — Stop drained it; the row goes and `queue_cleared` returns the text, as it always did.
  A link message is never a queued row, and Stop never returns one (§mesh.links/delivery).
- **failed** — the hand-off was refused (a terminal took the file, a foreign writer, the model
  turned off in Settings); the row goes and the text comes back where it was typed.
- **dropped** — an extension `input` handler handled the message instead of queueing it (the
  model-policy extension does exactly this), so **no `message_start` will ever arrive**. Without
  this signal the row would sit on "Sending…" for the life of the pane over text the user has
  lost: the row goes and the text comes back.

A click on an Overseer's card is the exception wherever text would come back (cleared, failed,
dropped): the row goes, its text never reaches the composer, and its card's buttons come back with
the note "Your click didn't reach the Overseer. Click again." (§app.overseer/confirm).

A removal the server refuses because the agent already took the message, even in the same instant
Remove was pressed, says "Already sent. It can't be removed now.", and the row becomes the
delivered message it turned out to be, as does every message handed before it. One that reaches the
server after a follow-up was handed over is refused with "It's already with the agent, which takes
it at its next step. Stop takes it back."

## §chat.transcript/streaming — Streaming (chat sessions)

Driven by `ChatServerMessage.event`. Streaming working blocks follow the same browser-local compression preference as settled history (§chat.work-chain-setting/preference). Off, they render their original components directly, without a timeline wrapper or group control.

- **Start of turn** (`agent_start` / `turn_start`). Append a pending assistant `.message` with the
  class `message-streaming`. Its head is `author` + `<span class="live-dot"></span>`.
  `text_delta` appends into its body; `thinking_delta` feeds a streaming `.disclosure` placed
  before it. `toolcall_start` adds a `.toolcard` with the Running chip.
- **Joining mid-reply.** A browser that connects or reconnects while a reply streams shows the
  reply so far, from the hello's `live` snapshot: its thinking, text and tool calls, and each tool
  still running with its output so far. It then keeps streaming into that same message from the next
  delta, so nothing shows twice and nothing from before the reconnect is missing. Seeding the reply
  announces nothing and does nothing a turn's start does. A hello without `live` (an older server,
  or nothing streaming) shows only what streams after it, as before.
- **Run status.** Above the textarea, inside `.composer-inner`:
  `<p class="run-status"><span class="live-dot"></span><span class="run-status-state" title="Working · running bash"><span class="icon icon-sm run-status-narrow" style="--icon: url(/icons/wrench.svg)" aria-hidden="true"></span><span class="run-status-say">Working<span class="run-status-detail">· running bash</span></span></span></p>`.
  **One live dot leads the row whenever the session has work in flight**: a turn, Stopping, a
  rare state such as "Retrying after a provider error", a compaction, or at least 1 subagent
  working, the parent idle included. It is the row's first child and its only pulse: nothing else
  in the row carries a dot or moves (the subagents trigger shows a static ring, §app/subagents-pane).
  With nothing in flight the row has no dot.
  It is **one line at every width**, in one of two forms picked by the composer's own width (its
  `composer` container, with a `@media` floor). Both forms' markup is always there; CSS alone
  picks, so nothing moves when one gives way to the other.
  - **Wide** (a composer 620px wide or more): words. The dot, "Working", and the detail
    in mono, muted: "· running bash", "· thinking", "· writing", nothing between blocks. This is
    the loading pattern: say what's happening. A detail longer than the room (a long tool name)
    ends in an ellipsis rather than pushing anything; the whole text is the tooltip.
  - **Narrow** (under 620px): icons. The dot says work is in flight and one icon after it says what
    the turn is doing: `bulb.svg` while it thinks, `pencil.svg` while it writes, `wrench.svg` while
    it runs a tool (never the tool's name), none between blocks. The same words are visually hidden
    and are the tooltip.
  620px was measured, not chosen: it was the narrowest composer content width where the whole
  wide row — "● Working · running agent_spawn", "● 1 subagent ›", "1 align · 0/8 decided",
  "3 inputs ›" — fitted with nothing truncated at the Medium text size. With the subagents
  trigger's words ("◔ 1 of 5 subagents working ›") that row needs 712px; between the two the
  wide form's detail gives way ("· runni…" at 620px) as a long tool name's does, and the rest stays
  whole. Any threshold from 620px to 672px sorts the devices the same way, so it stays: the
  desktop and the Fold's open portrait at 704px (672px of composer) get words; phones, the cover
  screen, the open portrait at 616px and both open landscapes (933px and 816px, beside the
  sidebar) get icons.
  **Screen readers hear the words once in either form**: the one words span is visible in the wide
  form and visually hidden in the narrow one, and the icon and the dot are `aria-hidden`.
  **Stopping and the rare states keep their words in both forms**, after the dot: "Stopping…",
  "Compacting context", "Retrying after a provider error", "Updating memory…" (§chat.composer/memory-status), "Waiting for zai · 5 of 5 in use" (§app.provider-limits/waiting-shown). Short of room they end in an ellipsis,
  with the whole text in the tooltip; in the narrow form they give way first, down to about 4em of
  their words. The row is shared: it also carries the subagents trigger (§app/subagents-pane)
  the worktrees control ("2 ready", just left of the inputs trigger, §chat.composer/worktrees-control)
  and the inputs trigger ("7 inputs", which opens the Timeline with Inputs Only on, §chat/timeline), and it
  renders whenever any of the four has something to show,
  so an idle session with messages still has one. The subagents trigger follows the same two forms
  (words wide, its ring and a count narrow, §app/subagents-pane). The triggers never shrink, so none
  runs its words into the next. Open alignments and option cards are not in this row: they are the
  waiting badge inside the message box (§chat.composer/waiting-badge).
  **Nothing moves.** The row is 20px tall whatever it carries (the triggers' net height) with its
  own 4px bottom margin, so the textarea and the composer keep their place between idle and
  working and as the step changes. With the composer's 8px gap between rows, whatever follows the
  row sits 12px under it, in every chat and at every screen size: a trigger's 44px tap area and
  that of a 44px button right below it (the staged answers' `×`, §chat.composer/anatomy, or the
  dictation strip's) meet edge to edge and never overlap. The row's gap and each trigger's inline padding are 8px in the
  wide form; in the narrow one they are 6px and a trigger's parts sit 4px apart, so a working row
  with the subagents trigger and the inputs trigger stays on one line inside the composer at 344px.
- **End of turn** (`agent_settled`, or `agent_end` if that's all you get). Remove the live dots
  and the run status; the row's one dot stays while a subagent still works. Replace the optimistic items with the server's canonical ones if it sends
  them. Announce "Reply finished." in the polite live region; announce nothing per delta.
- **A turn that errors** (`type:"error"`, not a refusal) announces "The turn stopped with an
  error." — the banner's own title, so the failure is heard wherever the banner isn't being read:
  in a workspace a failed member looks exactly like a quiet one until you pan its pane, and the
  announcement is the one signal that crosses panes (§workspace/groups's pane-prefixed member form, "{pane
  name} — stopped with an error."). Once per error: the same failure re-reported on a reconnect
  loop says nothing, because each announcement would read as another error. It replaces that
  turn's "Reply finished." (Accessibility, below): the error is the ending.
- **Performance.** Batch deltas per animation frame. Never re-render the whole thread on each
  delta.

## §chat.transcript/runaway-stream — A runaway stream is stopped

Every runtime Sova hosts (ordinary chats, baton sessions and their wrap-up, the Overseer, a
project's overseer, a design session) has its turn stopped once the model's stream passes a limit for its kind. A
model that degenerates — endless whitespace inside a tool call is the case seen — otherwise streams
without end, and through pi 1.4 it cost the server more CPU with every piece it streamed, until
nothing else on it answered.

| Limit | Baton | Overseer | Project overseer | Ordinary chat | Design session |
|---|---|---|---|---|---|
| Raw whitespace in a row inside one tool call's arguments | 8,192 | 8,192 | 8,192 | 8,192 | 8,192 |
| One tool call's arguments | 65,536 characters | 65,536 | 65,536 | 1,048,576 | 1,048,576 |
| One reply (text, thinking and tool arguments) | 262,144 characters | none | 1,048,576 | none | 1,048,576, thinking counted apart (1,048,576) |
| One run, start to end | 10 minutes | 10 minutes | 10 minutes | none | none |
| The server stalled over 750 ms while one tool call is at least 131,072 characters | stop | stop | stop | stop | stop |

A design session's page has no size limit of its own (§chat.design-mode/streaming): its column is
the ordinary chat's safety stop, applied to a page written in the reply as well.

A project overseer's conversation lives in its org's workspace repo, which every host clones, so a
runaway reply there is capped: it can't write a line too long to read back or to back up.

- Characters are counted as they stream; the clock is checked as each piece arrives as well as by a
  timer, since a busy server runs timers late.
- A stop aborts the turn once (no automatic retry). Everyone connected gets the ordinary turn error
  (§chat.transcript/streaming), "Stopped the turn: {reason}." — e.g. "Stopped the turn: the model
  streamed 8,192 whitespace characters in a row into a tool call." The reply stays in the
  transcript as far as it got, ended as aborted. The server logs the stop.
- Past a stop, the server keeps answering: in the stub reproduction the stop cuts off the model's
  connection, and the stopped runaway costs the server's main thread under a quarter of a second.
  On pi 1.5 the same stream unstopped no longer stalls the server for seconds (pi parses a growing
  tool call as it streams), so the guard is what ends it: with the limits raised it runs on to its
  own end.

## §chat.transcript/live-watch — Live-watch (TUI-owned sessions, `/ws/watch`)

- **No persistent banner.** Watch mode has no "Live from TUI — read only" card; it was removed
  by boss directive. Read-only is already obvious from three things that stay:
  1. **The TUI chip in the session head** (`.chip.chip-accent`, the word "TUI", a **static**
     dot — never `.chip-live`; see §design.ground-rules/motion, "TUI never pulses", and §app/session-list). It carries the process
     facts in its `title`, updated from `live` whenever the session list refreshes:

     ```html
     <span class="chip chip-accent" title="Open in pi in a terminal · pid 889823 · Running: bash"><i class="chip-dot"></i>TUI</span>
     ```

     The pid and status are shown only here now. They're a detail you look up, not something
     read on every visit.
  2. **The disabled composer**, with its reason: "Read only while this session is open in the
     TUI." (§chat.composer/disabled-states). AT gets it through `aria-describedby="composer-reason"`.
  3. **The error banners** below, which still appear in `.transcript-banner` when something
     goes wrong.

  `.transcript-banner` renders only while one of those banners is showing. Otherwise it's
  omitted, so it takes no height.
- **Appends.** `append` items fade in (the rows' `.message` uses no transform, so no animation is
  needed).
- **Auto-follow.**
  - *Following* starts when the reader's own scroll brings the transcript's scroll bottom within
    80px of the end: the browser taking a view to the end doesn't make it following; only the
    reader's own scroll, a wheel down at the end, or Jump to Latest does
    (§chat.transcript/turn-end-keeps-reader). While following, every append, streamed delta or
    row below growing (an image decoding) scrolls to the bottom (`scrollTop = scrollHeight`, no
    smooth scroll). A change that adds no height (a control becoming available when the chat
    connects, hidden text, a Copy button's checkmark) never moves the view, following or not.
  - Any scroll up by the reader's own hand (a wheel, a trackpad, a touch, a key, a scrollbar
    drag) that takes the view off the very end stops following at once, however small, and a
    `.button.jump-latest` appears: "Jump to Latest · N new". Clicking it scrolls to the end,
    resumes following, and removes the button. Any other scroll stops following only when it
    takes the view up past 80px from the end (the browser's find landing on a row above, say).
    Content landing below a following view (a reply, a queued message drawn again after a switch
    back), the browser moving the view to keep a row in place or clamping it as rows below get
    shorter, and a bounce at the end on a phone never do, and the view goes back to the end. A new session's empty
    state (§chat.transcript/states) opens at its top, doesn't follow, and never shows it.
  - It also appears, not following, when you switch back to a session left at the end that gained
    rows while you were away: the view stops at the last row read, and "N new" counts the rows
    below it (§chat.transcript/rendering).
  - Chat sessions follow the same logic while streaming.
  - Sending a message always resumes following.
- **When the TUI closes** (`live` goes null on refresh). A `.banner.banner-info` appears in
  `.transcript-banner`, with title "The TUI closed this session." and body "You can chat in it
  here now." It's a one-time transition with an action, not a persistent card. Its `.banner-action` is `<button class="button button-sm">Open for Chat</button>`,
  which reconnects with `/ws/chat`.
- **Watch socket drops.** `.banner.banner-warn` with `alert-circle`. Title: "Stopped watching.
  The connection dropped." Body: "What's shown is up to `2:06 PM`. Reconnecting…" When it
  reconnects, the banner goes away. When its tries run out it shows the "Gave up" banner and its
  `Reconnect` button (§design.copy-deck/connection). Coming back to the page after the socket
  dropped (backing off or given up) tries again at once with a fresh set of tries, as a chat does
  (§chat.transcript/instant-open, "Coming back to the page"). After the page was hidden for 5
  minutes or more, a watch that looks connected reconnects on the return too, and its snapshot
  replaces the list as above; hidden for less, it is left alone. The snapshot replaces the list, and scroll position is
  kept if the user wasn't following. Older rows are fetched when wanted, as in a chat
  (§chat.transcript/rendering). While the rows held have no reply to read the context fill from,
  the gauge shows the fill the server read from the whole branch (the snapshot's, or the last
  append's).

## §chat.transcript/turn-end-keeps-reader — A turn's end never moves a reader who scrolled up

- **One swap.** When a chat turn ends, the streamed rows give way to the rows saved for that turn
  in one step: the saved rows land and the streamed rows and command rows leave together, so the
  page never lays out holding both. A reader scrolled up from the end stays on the line they were
  reading, not following, with Jump to Latest still showing, even while the saved rows are first
  drawn at an estimate: the last row that stays, at the top of the view or above it, is held in
  place until the reader moves (a wheel, a touch, a key or a press on the transcript). A reader at
  the end, following, stays at the end through it.
- **Following comes back only by the reader's hand.** A view that isn't following follows again
  when the reader's own scroll (a wheel, a touch, a key, or a press on the transcript such as
  dragging its scrollbar or opening a disclosure) brings it within 80px of the end of the rows as
  they stood, when they wheel down while already there, when the view gets narrower or wider,
  on Jump to Latest and on
  sending a message, or when a new session's empty state, which opens at its top
  (§chat.transcript/states), gives way to its first rendered row. Rows drawn shorter for a moment (a turn's saved rows at their estimate) don't
  bring the end closer; a lower end counts once it has stood 0.6 s. The view reaching the end any
  other way (the browser clamping it as rows below get shorter or leave) doesn't follow again: it
  stays where the browser put it, not following, with Jump to Latest showing, until one of those.
  A jump never turns following back on, even when it lands at the end (§chat.timeline/jumping):
  the reader keeps their place, with Jump to Latest showing.

## §chat.transcript/focus-view — Focus: only the conversation

Every single-chat screen (a chat, a watched session, the Overseer and its earlier conversations, a
project overseer) has one **Focus** button, and turning it on leaves the conversation alone on
screen: the head shrinks to its title, and the strips under it and the composer go away. It is a
reading view, at every width, desktop included.

```html
<div class="transcript-wrap">
  <section class="transcript pane">…</section>
  <button class="button jump-latest">…</button>
  <button class="button focus-toggle" type="button" aria-pressed="false|true" aria-label="Focus" title="Focus">
    <span class="icon icon-sm" style="--icon: url(/icons/expand.svg)" aria-hidden="true"></span>
  </button>
</div>
```

- **The button.** Icon only (`expand`, four corners), named "Focus" by `aria-label` and `title`,
  a `<button>` with `aria-pressed`, reached by Tab after Jump to Latest and before the composer. It
  sits in the transcript's bottom-right corner, just above the composer, and stays in that corner
  when Focus is on. On a screen wider than the conversation column, its right edge lines up with the
  right edge of the composer column under it (the column the thread shares), never against the
  scrollbar; where that column is full width, it sits a small inset from the transcript's right
  edge. With Focus on it sits just above the bottom edge and its gesture bar
  (`env(safe-area-inset-bottom)`, which the hidden composer no longer pays). It is round and drawn
  32px, with a 44px target through an `::after` (the message actions' pattern). Off it is quiet:
  the surface fill, a `--color-border` edge and muted ink, like the other icon buttons. On it is
  filled with `--color-accent-tint` and edged in `--color-accent`, with ink: the state reads from
  the fill and the edge, never from a hue alone. A workspace pane has no Focus button, and Focus
  changes nothing in a workspace.
- **What Focus hides.** In the head, everything but the title: the path line and Regenerate title,
  the context readout, the profile, code and remote chips, the `TUI` chip, Share session and Session
  details; on the Overseer's head its proactivity, Ideas, Todos, Schedules, History, Clear and ⋯;
  on a project overseer's head its state chip, Without you, Look Now, ⋯ and Session details, and its
  status strip. Back stays where it shows (below a 768px window), so the head is one line: Back and
  the title. Under the head, the Current goal strip (§app.insights/insight-strip) and a baton
  session's strip go. The whole composer goes: the run-status and workers row, staged answers, the
  input row and the foot; on a watched session, its read-only composer and its reason with it.
- **What it never hides.** The transcript's notices stay while something is wrong: a lost
  connection, a failed model or login switch, a chat that couldn't start or open, a reload onto new
  code that failed, and a project overseer's "Couldn't read its status". So do the thread's own rows,
  Jump to Latest and the wait note. The sessions pane is untouched.
- **The draft is kept.** The composer stays mounted, `inert` and hidden (no height, `visibility:
  hidden`), so a half-written message, its attachments and the caret are exactly as they were when
  Focus turns off. Focus inside the composer when Focus turns on moves to the Focus button.
- **It moves, briefly.** What hides collapses over `--dur-base` with `--ease-standard`; under
  `prefers-reduced-motion` it is instant. A view following the end stays at the end through it; a
  reader scrolled up keeps the row at the top of the view (§chat.transcript/turn-end-keeps-reader).
- **Nothing sits under the button.** The thread's end is padded by the button's height plus its
  gaps (and the bottom inset, in Focus), so the last message and its actions scroll clear of it. Jump
  to Latest and the wait note stay centred and leave the button's lane free, at a 344px screen too,
  and in Focus they ride above the bottom inset as well.
- **One choice per browser.** On or off is kept in this browser's `localStorage` (`sova:focus`,
  `"true"` for on; anything else is off), for every session at once, never per session: switching
  sessions (from the sidebar, or back to the list and into another) keeps it, and a reload brings
  it back. Blocked or full storage keeps the choice for the page. Two things turn it off: the
  button, and a character typed outside a text field, which ends Focus and goes into the message
  box (§chat.composer/type-anywhere). Space, the arrows, the Page keys, Ctrl/⌘+C and Tab leave it
  on, and there is no gesture. The shell carries it as `data-focus="on"`
  on `.app` (§app/shell), and the stylesheet does the hiding, on a `.app-main` that holds a
  transcript only.

## §chat.transcript/rendering — Opening and switching a long transcript

A transcript opens on its newest rows, and fetches the older ones only when they're wanted: as
the reader scrolls toward them, when a jump needs them, or all at once for a browser on this
machine. It builds about its newest 400 rows into the page on its own; older rows held are
built only as the reader scrolls up to them or a jump needs them. Nothing that's built is
virtualized.

- **Newest rows first.** The chat's `hello` and the watch view's snapshot carry only the
  transcript's newest whole entries: at least 60 rows, within about 256 KB, never opening on a
  tool result or inside a baton wrap-up. Nothing older follows on the socket: from then on it
  carries only live traffic, so a streamed event or an append never waits behind the transcript.
  So the first frame shows the end of the session as soon as those newest rows land, however
  long the session is, and its last 60 rows are built with it. The newest rows alone can't be
  much smaller than the newest entry: one that holds a large image arrives whole with them.
- **Older rows when wanted.** They come over REST (`GET /api/transcript`, read-only, never a
  runtime or a write), cut from the same rows the socket would have carried, so they fit onto the
  list exactly. Three things fetch them:
  - **Scrolling up.** While rows held are not yet built, a view within 2 viewports of the top
    of the built rows builds the next chunk above them. Once every row held is built and the
    view is within 2 viewports of their top, the next rows above are fetched: about 256 KB of
    whole entries, never opening on a tool
    result or inside a baton wrap-up. A list too short to fill that much fetches at once, until
    it's taller or reaches the top. While older rows remain, a line's height is held at the top
    of the transcript, so what appears in it never moves the view. Whether that line is there is
    settled before the first frame, from the rows the view opens with and what is known to be
    above them (rows kept from the last visit, the file's newest rows, or the `hello`): a
    transcript with older rows has it from its first frame, and one that opens on the whole
    branch never has it; nothing learned later adds it. It goes with the build of the last rows
    above, which keeps the view where it is. When a fetch (this one, or a
    jump's) takes longer than 0.4 s, a short bar sweeps in that line: the skeleton sweep, with no
    text; screen readers hear it as "Loading older messages" (a status region). The line sticks to
    the top of the view, over the rows, taking no pointer, so a jump fetching from the end shows
    it too.
  - **A jump** fetches every row down to its target in one request (below).
  - **A browser on this machine connecting directly** (the rule of
    §chat.transcript/compressed-transfer; the server says so with the `hello`) fetches all of
    them in the background right after the first paint, in chunks of about 1 MB while the browser
    is idle. They are held as data, built only as above, so a far jump lands without a fetch. A
    phone, or any client reaching the server through a proxy, never does, and neither does the
    Overseer (§app.overseer/transcript-window).

  Rows are built above the ones on screen while the browser is idle, a chunk at a time, each
  chunk sized to stay under a frame, until about 400 rows are built; past that, a chunk is built
  only as the view comes near the top of the built rows (above). Rows landing never build at
  once, and rows appended at the end are built as they come. The view doesn't move
  while they're added, not by a pixel: it keeps its distance from the end, which at the bottom is
  the bottom. Nor does it while a row above it is first drawn at its real height: every row,
  estimated or drawn, is laid out at a whole-pixel height.
  Rows added above aren't new content: they don't scroll a following view and don't count in
  Jump to Latest's "N new". Each fetch names the list's first row and its last entry; if the
  branch has moved under the list since (a rewind in another tab), the view starts again from
  the branch's newest rows, keeping the rows above them that are still their ancestors.
- **Nothing built is virtualized.** A built row stays in the page, so `Ctrl+F`, screen readers
  and text selection reach every row built so far: the newest 400 or so, and every row the
  reader has scrolled up to or a jump has built. A row held but not built, or not fetched, is not
  in the page, so the browser's own find does not reach it; the Timeline, the Gallery's Show in Chat, the outline's Jump to
  Message, Open in Session, the waiting dialog's Show in Chat and a card reference still reach every row on the
  branch, since each jump builds (and if need be fetches) its target first (below). A row off
  screen is skipped by layout and paint
  (`content-visibility: auto`), at a height estimated from its kind, its text and its images
  until it is first drawn. The estimate counts a card or disclosure at its collapsed height
  (a compaction as its folded disclosure, not its summary). A work timeline's rows are estimated
  at the height they take in the timeline instead: a step at its line plus the air between two
  of them, a run's head at the group line it carries over its first step, and a folded run at
  the group line alone. Text is wrapped at the width the
  transcript has at that moment, so the same row is estimated taller on a phone than on a wide
  window. A row that draws nothing (a tool result shown in its call's card) takes no space. A
  row's single image counts at the height its box will have
  (§chat.images/thread-thumbnails), two or more at an estimate of their rows of tiles. A
  row being pointed at or focused is always drawn whole, a focused one even scrolled away; a
  revealed row (§chat.transcript/message-actions) is drawn whenever it is on screen. Pressing in
  a row never changes whether it is skipped: a row that turned skippable mid-press crashed
  Chrome 154's tab.
- **Jumps build their target first.** Whether an entry can be jumped to is asked of the rows the
  thread renders, not of what is built. Every jump builds the rows down from its target if the
  fill hasn't reached it, then lands on it and tints it (§chat.timeline/jumping): a Timeline
  input row, the Gallery's Show in Chat, the outline's Jump to Message, Open in Session, and a
  switch back (below). A jump to a row the list doesn't hold, while the branch has rows above
  the list, fetches every row down to it in one request and then lands; nothing is said while it
  waits, and a slow fetch shows the top edge's bar (above). A newer jump replaces a waiting one. "Isn't in
  the transcript" still means the thread has no row for the entry: said by a list that reaches
  the top of the branch, or when the server finds no such row on it. It is also said when the
  rows down to it can't be fetched (the server unreachable, the file unreadable), so a jump never
  waits silently (§chat.timeline/jumping).
  Rows never drawn have estimated heights, so a jump lands once and holds its row in the middle
  while the rows around it are drawn (§chat.transcript/jump-landing).
- **Counts of the whole branch.** The `hello` and the snapshot also say what the counts need of
  the rows they don't carry: the ids of their inputs and, apart, of those the user typed, how many messages they hold, whether
  any is a reply, and the alignments still open among them (each one's newest revision there,
  and its row); so does each fetch, of the rows above what it returns. The inputs count, Fan
  Out's "up to message {n}" and the composer's waiting badge
  (§chat.alignment/chip) count the rows held plus those, so they're right from the first `hello`
  on, with no older row fetched. A newer revision among the rows held, or live, takes an
  alignment's place: one done or dropped there is no longer open.
- **Opening a disclosure keeps the view.** Opening or closing a tool card, thinking, a report or
  the hidden-rows disclosure never scrolls the transcript, even while following. Following is
  re-read from where the view now is, so Jump to Latest appears if the end has gone out of view.
  The same holds for any control in a row that the reader presses or types into (a button that
  opens a section, such as the Lookbook Setup card's rows, its Hide and Show, a search box or a menu
  that changes the list under it, §chat.design-mode/steady-cards), and for what that row draws a
  moment later: while the hold lasts, the row the reader acted in growing or shrinking never moves
  the view; following is re-read from where the view is, so if the row now runs 80px or more past
  the bottom, following stops and Jump to Latest shows. Growth anywhere else (a reply streaming in)
  and the view being resized are followed as ever. The hold ends on the reader's own scroll, on Jump
  to Latest, or 1.5 s after their last press.
  While following, the transcript also returns to the end when the view gets shorter (the
  composer's status row appearing) or a row below changes height with no new content (an image
  decoding). It keeps following when the view gets narrower or wider (a panel opening beside
  it, a window resized): the rows reflowing is not scrolling away.
- **Refetches keep rows.** A new `hello`, a turn-end reload or a new snapshot replaces the list,
  but every row whose entry renders the same keeps its element. A `hello` or snapshot replaces
  the list from its first row on; rows the list on screen already has above that one (kept from
  the last visit, or before a reconnect or a rewind) stay, since they are that row's ancestors,
  unless their inputs disagree with what the `hello` says of the rows above it (then only its own
  rows stay). A turn-end reload fetches again the rows the list holds, from its first row to the
  end; rows above them stay unfetched. A chat's `hello` that names the last row the view said it
  holds (`after`, §chat.transcript/instant-open) carries only the rows after it: every row up to
  that one stays, and the hello's rows follow it. Open cards, focus and a revealed action strip
  survive the end of a turn, a reconnect and a rewind; only changed and new rows are built.
- **Switching back.** The last 3 sessions opened in the tab keep their rows and where they were
  scrolled: at the end while following (and which row was last), else the row at the top of the
  view and its offset. So do the sessions in Recent, fetched ahead (§chat.transcript/recent-preload).
  Switching back to one shows those rows at once, where they were (with Jump to Latest when not
  following), while its `hello` or snapshot is on the way, then reconciles them as above. The
  last row read is the last row drawn when the reader left, live rows included: a running turn's
  prompt, reply and tool rows, and a message still queued, count as read when they come back as
  the transcript's rows. The server names the entry each message that ends was written as (on
  its `message_end`), so a live row knows its row; a reply still streaming when the reader left is
  the entry after the last row named, and a queued message delivered meanwhile is the next prompt
  with its text. Only rows that arrive after the reader left count as gained. One
  left at the end that gained rows while away, kept or brought by that `hello` or snapshot, stops
  at the last row read: that row's bottom at the bottom of the view, not following, with "Jump to
  Latest · N new" counting the rows below it, unless they're short enough that the view is still
  within 80px of the end: a transcript that fits on screen with them, or overflows it by less than
  80px, counts as within 80px and stays at the end, following, with no Jump to Latest. One that
  gained none stays at the end, following, as does one whose last
  row read isn't among its rows, or one the reader has scrolled or touched first. A kept
  spot whose row the `hello` didn't keep is fetched and placed then, unless the view has moved
  from the end meanwhile. Any other open lands at the end. A reload keeps nothing. Rows kept this
  way are never taken as the whole transcript: until this visit's `hello` or snapshot has said
  what's above them, nothing says a row isn't there, and nothing counts the whole list — with
  one exception: opening a chat whose rows were kept shows the inputs count
  (§chat.timeline/opening-it) that was known with them (the last visit's `hello`, or the Recent
  fetch that kept them), and this visit's `hello` corrects it. The count is kept with those rows
  alone; once the list holds other rows it is gone until the `hello`.

## §chat.transcript/jump-landing — A jump lands at once and stays put

A jump lands at once, with no smooth scroll: its row is put in the middle of the view and held
there, to the pixel, while the rows around it are first drawn at their real heights, so it never
moves once it is on screen; the hold ends once nothing has moved for a moment, or at the reader's
own scroll, wheel, touch, press or key. A jump to a row not built yet builds a few rows above it
too, so it can sit in the middle; one that is the first row the list holds sits at the top. Show in
Chat from the Gallery (§chat.timeline/jumping) puts and holds the item itself, a picture, a drawing or
a step, not its row, once whatever hid it is open: in the middle, or by its top when it is taller than
the view. It is held longer, for as long as a drawing above it is still loading (10 seconds at most), and
as it grows it stays whole in the view when the view can hold it. A
jump stops following and never turns it back on, even when it lands at the end
(§chat.transcript/turn-end-keeps-reader).

## §chat.transcript/compressed-transfer — A transcript travels compressed

A transcript crosses the network compressed whenever the browser can take it that way, except to
a browser on the same machine connecting directly, so a long session opens on a phone over a slow
link in a fraction of the time and a desktop browser beside the server pays nothing for it. Nothing on screen changes:
the rows, the `hello` and the snapshot are the same, and a client that doesn't ask gets exactly
what it did before.

- **Sockets.** The chat and watch sockets (`/ws/chat`, `/ws/watch`) accept `permessage-deflate`
  when the browser offers it, and compress each message of 1 KB or more on its own (no context
  carried between messages, either way); smaller ones, the streaming deltas, go as they are. A
  client that doesn't offer it gets uncompressed frames.
- **REST.** Every `/api/` response of a compressible type (JSON, text), and every design file under `/design/`
  (§app.extensions/design-css), is gzip- or
  deflate-encoded when the request's `Accept-Encoding` allows it, and says so with
  `Content-Encoding` and `Vary: Accept-Encoding`; without it, the response is unencoded. Images,
  event streams, partial content and anything already encoded pass as they are.
- **Not for this machine.** A client whose connection comes from this machine (loopback) and
  that carries no proxy header (`X-Forwarded-For`, `-Host` or `-Proto`, `Forwarded`,
  `X-Real-IP`, `Via`, or any `Tailscale-` header) is sent nothing compressed, on the sockets
  and REST alike: it has no bandwidth to save, and compressing only delays its paint. A phone
  reaching the server through `tailscale serve` also arrives from loopback, but with those
  headers, so it is compressed; so is any other forwarded client. A dev server's proxy that adds
  none of them (Vite's) counts as this machine.
- **Not covered.** The built app's static files, extension sockets and routes (`/ext/`), a
  peer's sessions (`/peer/`) and the share listener are sent as before.

## §chat.transcript/slim-rows — Rows carry what they draw

Tour tools retain only a bounded card projection with job/tour/edition references and the small summary needed to draw the card (§app.tours/editions). Their large script, report and picture bytes never become eager row payloads; full authoring arguments stay lazy and authorized. A malformed or failed result cannot look like a complete checked tour.

A transcript row carries what its folded form draws and no copy of the entry it came from, so a
long session's rows weigh about what its text weighs, and opening, switching and reloading never
wait on megabytes nobody looks at. Nothing on screen changes: every row, its time, its chips, the
inputs count, the context fill and the spend read exactly as before, and an opened tool card
shows exactly what it showed before.

- **No entry copy.** A row never carries its source entry. Each entry's first row carries that
  entry's facts once (its type, role, model, usage, stop reason, error, a tool result's failure,
  a compaction's figures), every row carries the entry's time, and a reply's other rows read the
  facts from its first one. An unknown row, whose card shows the entry as JSON, still carries it.
  A consumer that asked for wire 2 (§app.harness/wire) gets those facts in the harness contract's
  words instead (a setting change, a context reset, a compaction's figures, a reply's context
  fill, a tool result's tool and failure); every other consumer gets them as before.
- **No reasoning signatures.** The encrypted reasoning a provider returns with its thinking (and
  any signature on a text block or a tool call) never reaches the browser: not on a row, not in a
  streamed event, not through any route.
- **Tool calls load on opening.** A tool call's row carries its name, the one line its folded card
  shows, and the "+n −m" of an edit or write; its result's row carries whether it failed, and its
  images and named attachments. For the Timeline (§chat.timeline/rows), a call that starts workers or a
  team also carries the names it gave them, and its result's row the workers it really started, or, for a
  kill, those it stopped. The arguments, the output and the result's details come from
  `GET /api/transcript/tool` (read-only, a batch of row ids at a time) when the card is opened or
  about to be: the thread fetches the cards near the view, or under the pointer or focus, ahead of
  time, so opening one shows its body at once, with no flash and no jump. A card opened before its
  content has come says it is loading only after about 0.3 s, and a failed fetch says so with a
  way to try again. The folded line's tooltip shows the whole line, as before. Cards that draw as cards rather than
  tool cards (`show_changes`, `sova_card`, `sova_confirm`, `sova_link`, `sova_unlink`, `align`,
  `session_send`, `sova_create_session`, `sova_navigate`) keep their whole content on the row.
  While a reply streams, its rows show everything as they always did. One exception holds everywhere, streaming
  included: `record_tour`'s supplied credentials show as "[hidden]" and its arguments stream only once they end
  (§app.tours/sites).
- **Full content where it's needed.** Copying, the Changes viewer and every server-side reader
  (the Overseer's session reads) still get every tool's whole arguments and output, except `record_tour`'s
  supplied credentials, which every view shows as "[hidden]".

## §chat.transcript/recall-rows — Memory recalls are quiet rows

A memory recall — the model's `zoom`, `date` or `recall` call (§chat.memory/recall,
§chat.memory/recall-words) — draws as a slim, quiet tool row: the folded line the row carries
("Recalled messages 40–47", "Recalled message 40", "Date of message 40", `Recalled "release
notes"` for `recall`'s words, runs of spaces collapsed to one; while it streams, the same line from
its arguments),
in muted text after the clock icon, with no tool name, no "Done" chip and, folded, no card edge or
fill. "Running" and "Failed" still show. It opens
like any tool card, onto what the recall returned. Every memory-tool call gets this quiet row, a `recall` call
with no words included: it has no such line, but no tool name and no "Done" chip either.

## §chat.transcript/recent-preload — Recent sessions open at once

The sessions in the sidebar's Recent (§app.session-list/recent) are kept in memory, so opening
any of them paints its rows in the first frame, including one this tab hasn't opened yet. The
view then reconciles them with its own `hello` or snapshot (§chat.transcript/rendering); a chat's
`hello` brings only the rows after the last one kept (§chat.transcript/instant-open).

- **What is kept.** The sessions Recent lists with no search typed, the last 3 sessions opened
  (switching back to a session that isn't in Recent works as before), and every session a view
  shows now. Anything else is dropped. Membership follows Recent live: its count setting, and
  sessions moving in or out as they become active or archived.
- **Fetched in the background.** A Recent session not yet in memory is fetched with the
  read-only `GET /api/transcript`: its newest rows only, the ones the `hello` and the snapshot
  carry (§chat.transcript/rendering); fetching never opens a chat runtime or writes anything. One session at a time, in Recent's order, once
  every open view has painted its rows (or 10 s have passed), while the browser is idle. None
  while a turn runs in a session on screen; none for a Recent session in the middle of its own
  turn, until it ends. None at all when the browser asks to save data
  (`navigator.connection.saveData`). Peer sessions are fetched through the host, as their views
  are.
- **Kept current.** A kept Recent session whose file changed (`lastActiveAt`) after its rows
  were fetched, or after the last view showing it closed, is fetched again in the background:
  its newest rows, with any older ones a view fetched kept above them while they're still their
  ancestors. A failed fetch is retried only once the file changes.
- **A memory budget.** The Recent sessions kept beyond the last 3 opened and those on screen add
  up to at most 20 MB of transcript JSON (about 20-32 MB of memory). Past it, the largest go
  first. A session is not downloaded when the size its response announces can't fit, and one
  already found too big is not fetched again while the others are kept. Such a session opens
  the way any unkept one does: it lands at the end once its `hello` arrives.
- **A reload keeps nothing.** Each page load fetches what Recent needs again.

## §chat.transcript/instant-open — A chat opens on its saved rows while it starts

Opening a chat shows its newest rows at once, read from its saved session file and scrolled to the
end, whether or not its process is running. Opening it starts it, as a send would: a click in the
list, a reload, a tab the browser discarded coming back, a restored session and every pane of a
workspace, hidden tabs included (§workspace.groups/layout-tabs), each connect, and the process starts
behind the rows (§app.chat-processes/idle-stop); the chat's `hello` then brings its state (its
modes, model and controls). Nothing opens a chat asleep, except an archived chat, which opening never
starts ("An archived chat", below). The Overseer, a project overseer, a baton
session, a chat whose profile grants powers and a peer's chat open this way too, a peer's through
that peer. Views that
only watch (a TUI's session, a worker's or a hidden chat's file, an earlier conversation) are
unchanged.

- **Rows from the file first.** A chat with no rows kept in the tab (§chat.transcript/recent-preload)
  reads its newest rows with the read-only `GET /api/transcript` (the rows a `hello` carries,
  §chat.transcript/rendering), paints them, then opens its socket. Rows kept in the tab paint at
  once instead; the file is read first only when it changed after they were kept (its
  `lastActiveAt`), or when the chat is archived: an archived chat reads its newest rows from the
  file each time it opens, rows kept in the tab or not ("An archived chat", below). A file read that fails opens the socket as before, and so does one that hasn't
  answered within about 1.5 s: the socket then names no row, and rows the read brings after the
  chat's `hello` are not shown. A load of older rows asked while the view doesn't yet know what
  lies above its rows (a scroll up, a jump, §chat.timeline/jumping), before the chat's `hello` or
  in a chat that sends none because it isn't running (an archived chat, a chat asleep showing rows
  kept in the tab), doesn't wait for a `hello` and starts nothing: it reads the file's newest rows
  itself and goes on from them, up to the chat's first row. That read is one, however many scrolls,
  jumps and the open itself ask for it meanwhile, and a `hello` that lands first wins over it. A
  jump that can't land shows its usual toast; a scroll up that can't load shows nothing, as before,
  and the next scroll up tries again. So a slow, failed or absent start never leaves it waiting.
- **Nothing downloaded twice.** The socket names the last row the view holds
  (`/ws/chat?…&have=<row id>`), and the chat's `hello` carries its state and only the rows after
  that one (its `after` names it). Rows after it (a reply streaming, entries written between the
  read and the connect) come from the chat itself. When that row isn't on the chat's branch (a
  fork, a rewind), or lies above the first row of the usual `hello`, the `hello` is the usual one;
  so is it from a server, peer or chat process on older code, which ignores the name. Either way the
  rows on screen stay where they are: every row whose entry renders the same keeps its element
  (§chat.transcript/rendering, "Refetches keep rows"), and nothing flickers, jumps or is redrawn.
  A reader who scrolls while it connects stays where they scrolled when the `hello` lands.
  A reconnect names the last row held the same way. A `hello` whose `after` the view doesn't hold
  is not applied to the rows: the view reads the file's newest rows again instead.
- **While it starts.** Typing works. Send and the model, mode, sandbox and login controls wait
  until this connection's `hello` (`aria-disabled`, with the reason in `.composer-reason` for
  assistive technology only). Nothing is added to the composer: a small note floats over the end
  of the transcript, between its last row and the composer, taking no height: "Connecting to
  chat…", after about 300 ms (so a chat already running never flashes it), or "Reconnecting. Your
  draft is kept." at once while the connection retries. A start still going after about 5 s while
  a merge queue step holds the agents back (§app.load-priority/checks), a hold that began later in
  the start included, says why instead, once the server tells the tab (`start_slow`, at most once a
  connection): "Starting is slower than usual: the merge queue is checking a branch and its checks
  go first.", the composer's reason for assistive technology saying the same; a reason the composer
  speaks aloud is never covered by it. It lasts until that connection's `hello` or its end. A
  fast start, or one with no hold, never shows it, and an older server never sends it. The note goes when
  the chat is ready. A chat
  this tab woke, or opens for the first time (a new session too), is the exception, never on a
  reconnect: until its `hello`, Send and the controls stay usable, and what they ask
  goes to the server in order (§chat.transcript/send-while-starting).
- **Nothing typed or sent is lost, nor sent twice.** A message sent on a connection whose chat then
  fails to open comes back to the composer: the server refuses each message it held for the chat
  (`refused`), and the view hands back any sent on that connection it never had acknowledged when
  the connection ends or reports an internal error before its `hello`. Before any of that, the
  server tries a failed start once more, about a second later, still holding what the connection
  sent: when that start works, the messages go to the chat in order and nothing shows, no refusal,
  toast, banner or announcement. Only when the retry fails too are they refused, and those
  refusals, before the connection's `hello`, come back to the composer on screen quietly (their
  rows leave the thread), with no toast or announcement of their own: the "This chat didn't
  start." banner says it (§chat.transcript/states). So a truly broken chat shows that banner after
  two failed starts on the server, about 2 minutes at most when each start runs out its 60 s
  (§app.chat-processes/supervision), and the tab's own reconnects after it add no second banner.
  A start that failed only for being slow (§app/chat-processes) is the exception: the server
  doesn't try it again, so the banner shows after that one start, and the socket closes with a code
  the tab never reconnects on (4423). The tab then holds the chat as closed, as when its process
  closes while the tab is open (below): the banner stays, and the person's next send, or anything
  else that starts a closed chat, is the retry, one start for each; nothing starts it again by
  itself. What the tab held for that start besides messages is settled: a menu's lists waiting on it
  are refused, never left loading, and a request still held is answered as unanswered. A message sent on an
  earlier connection, after its `hello`, never comes back this way: that chat may have taken it
  (a link to it that drops, §chat.transcript/send-on-a-dropped-link). A
  click on an Overseer's card is the one message that never comes back to the composer: its card's
  buttons come back instead (§app.overseer/confirm). A message
  handed to the server for a chat still starting is the server's to deliver from then on, whether
  or not the tab stays (§chat.transcript/send-while-starting).
- **A chat closed while its tab is open.** When the chat's process closes for being quiet
  (§app.chat-processes/idle-stop), a tab showing it keeps its rows, draft and composer and closes
  its socket without reconnecting: no note shows and Send stays usable. Nothing the tab does on its
  own starts the chat again, neither a reconnect nor a server restart. Sending does: the message
  shows at once, the "Connecting to chat…" note floats meanwhile, and the message goes to the
  server the moment the tab's connection opens, before the chat's `hello`; the server holds it
  while the chat starts and hands it to the chat once, when it is ready, even if the tab has left
  by then (§chat.transcript/send-while-starting). So does a change of model, thinking level,
  Claude login, mode or sandbox, or a rewind, regenerate, Remove of a queued message or
  `/compact`: each goes to the server at once, in the order it was asked, and is applied before
  anything asked after it. Opening the mode menu starts the chat too, and its lists load once the
  chat is ready. A message for it from another chat or the Overseer (§app.chat-processes/idle-stop)
  starts it the same way, and so does bringing its workspace tab to the front
  (§workspace.groups/layout-tabs); moving focus between panes on screen doesn't. A jump to a row
  the tab doesn't hold and scrolling up for older rows start nothing of their own: they load from
  the file ("Rows from the file first", above).
  When something else opens the chat meanwhile (another tab, a worker's report, a wake nudge coming
  due, a background job's end card), the tab connects to it. Reloading the page, or opening the chat again, starts it (above).
  Archiving a chat tells its open tabs the same way (`closed`), so no tab reconnects and starts the
  archived chat again; whatever the chat answered before it closed (a send it took) reaches the tab
  first, so nothing it took comes back to the composer, and a server call it took is answered by it,
  never failed as unreachable. The socket closes with a code the web app never retries (4422), so
  a tab still on an older build, which doesn't know `closed`, stays down too. A person's own
  action on a closed chat from anywhere else opens it the same way (an archived chat excepted, below),
  never answering "open the chat first": a mode switch or a save of its mode as the default, a sandbox switch, a subagent profile
  pick, a restored worker's resume. What only reads it never opens it: its subagent profile
  (`GET /api/settings/subagents?path=`) and its memory outline come from its file.
- **An archived chat.** An archived chat (§app.session-list/regions-top-and-archive) reads only
  until someone unarchives it. Opening it in any way (the Archive press itself, a click in the list,
  a reload, a reconnect, its workspace tab coming to the front, another tab or device) shows its
  saved rows from the file, read again at each open even when the tab kept rows for it (so the
  count of rows above and the top of the list are right before a scroll), and starts nothing: the
  tab holds no socket, and a socket that connects anyway (a tab that didn't know yet, an older
  build) is answered `closed` (`archived`) and closed with the code no tab retries, before any
  process starts. No note floats, no banner shows, and nothing retries. Scrolling up reaches its
  first row, before and after an Unarchive, with the chat still not started ("Rows from the file
  first", above). It has no composer: in its place a bar holds the line "This session is archived.
  Unarchive it to send." (archive icon) and one primary `Unarchive` button (undo icon), with no
  message box, attachments, or model, mode or other controls; at phone width the button wraps
  under the line, at the end of the row, and Focus hides the bar as it hides a composer. Its
  message actions wait with the same reason. While Unarchive runs the button is busy, and a failure
  is Unarchive's usual toast. Nothing reads its draft while it is archived; Unarchive brings the
  composer back with the draft typed before the chat was archived, and the chat starts at the first
  send, as a chat closed while its tab is open does. Every other way to start it is refused with "That session is
  archived; unarchive it first." and changes nothing: a mode, sandbox or subagent profile switch, a
  restored worker's resume, a message from a script, a tour, a schedule or another chat
  (`POST /api/sessions/prompt`), each a 409 where it is a request, and a message a closed tab
  handed the server for it comes back as the session's draft. A chat that moved to another device
  (its Moved row, §app.transport/moved-row) is refused with where it went instead: "This chat moved
  to {device}; it runs there now." A worker's report never opens an archived parent. Every way of archiving (the Archive button, a drop on the Archive tile, the
  board's ⋯ menu, a project overseer's conversation pushed past its history) marks it archived,
  closes its chat quietly, cancels any report still waiting to open it, cancels its pending wake
  nudges for good (§chat.wake-nudges/archive) and stops its background jobs
  (§app.background-jobs/stopping). A chat still starting
  when it is archived closes as soon as its start finishes; a chat found running while archived
  (left from before this rule, or taken back by a restarted server) is closed quietly too, and its
  open tabs keep what they show. The special chats (the Overseer, a project overseer, a baton
  session) are never archived this way and keep their own rules.
- **Refusals after the paint.** A chat that turns out to be open in a TUI, or written by an unknown
  process, reopens read only over the rows already shown (§chat.transcript/live-watch). A chat that
  can't open (its remote placeholder folder is gone, its folder can't be reached; a local folder
  that is gone opens in the home folder instead, §app.shell/missing-folder-home) shows the open-failure banner (§app.shell/the-open-failure-banner)
  over them. A start that fails for now keeps them and retries: once on the server, quietly; if
  that fails too, the tab shows "This chat didn't start." and keeps reconnecting. A start that
  failed only for being slow is neither retried nor reconnected: the tab shows the banner and waits
  for the next send ("Nothing typed or sent is lost, nor sent twice", above).
- **Coming back to the page.** A phone or a laptop often drops a hidden tab's connection (a
  locked screen, a closed lid, a lost network) and lets its retries run out unseen. So when the
  reader comes back to the page (the tab is shown again, the window gets focus, the network comes
  back, or the browser restores the page from Back), a chat whose connection dropped by accident,
  whether it is still backing off or has given up ("Lost the connection to the Sova server.",
  §design.copy-deck/connection), tries again at once, with a fresh set of tries (about 18 s, as a
  first drop gets). Nothing tries while the page is hidden. Several of these signals at once (a tab
  shown and its window focused, say) are one try, as is a return within a second of the last, and
  a chat never has more than one connection attempt at a time: a try already under way is not
  started again, and a retry the backoff had scheduled no longer comes. The browser's offline flag
  never stops a try; only the connection's own answer counts.
  After the page was hidden for 5 minutes or more, a chat that still looks connected reconnects
  anyway when the reader comes back, since its connection may have died without a word (so does
  every live view on the same kind of connection: a terminal watch view, a subagent pane and the
  sidebar's live list, §chat.transcript/live-watch, §app.subagents-pane/transcript-view,
  §app.decisions/push): it may show
  "Reconnecting. Your draft is kept." for a moment, and the draft and the rows on screen stay where
  they are (the reconnect names the last row held, "Nothing downloaded twice", above). Hidden for
  less than that, a chat that looks connected is left alone. What the chat asks for when it
  connects is the same as any reconnect's. A chat its tab closed on purpose is never woken this way:
  one asleep for being quiet ("A chat closed while its tab is open", above), an archived chat, a
  chat whose folder is gone (its close no reconnect fixes) and a connection the token gate refused
  stay as they are until the reader acts, and a page that is locked (§app.access/unlock) never
  dials on a return. While the page stays in front and its window focused the whole time, nothing
  changes: the retries run out as before and the banner's `Reconnect` button
  is the way back. Share pages (§app.session-share/page) are unchanged.

## §chat.transcript/send-while-starting — A message sent while its chat starts is the server's to deliver

Pressing Send on a chat that isn't ready yet hands the message to the server at once: a chat whose
process isn't running (closed for being quiet while its tab is open, §chat.transcript/instant-open),
or a chat this tab is opening for the first time, before that connection's `hello` (a new session
included, so an Enter pressed the moment it opens is sent, not ignored). The message shows in the
transcript at once as `Sending…` (§chat.transcript/a-queued-message) while "Connecting to chat…"
floats; the server holds it while the chat starts and delivers it once, when the chat is ready,
whether the person stays on the chat, moves to another chat, home or Back, reloads the page or
closes the tab. A reconnect is not this: once the tab's connection to the chat has opened, Send
waits through a drop (§chat.composer/disabled-states).

- **A new chat with New items.** A first message is never refused for a context file or skill
  nobody has set: the chat starts with it off (§chat.context-approval/held-send). Before it goes in,
  the server checks the chat's list against its folder's saved switches and rebuilds the chat first
  when they differ; when that rebuild fails, or the switches can't be read, the message is refused
  and comes back as the draft
  (§chat.context-approval/at-once).
- **Straight to the server.** The tab writes the message, and anything asked of that chat before
  it (a change of model, thinking level, Claude login, mode or sandbox, a rewind, regenerate,
  Remove of a queued message or `/compact`), on the connection that wakes or first opens the chat
  as soon as it opens, oldest first, without waiting for the chat's `hello`; Send and the model,
  thinking, mode, sandbox and login controls stay usable meanwhile, so a model switch then Send
  goes in that order. A frame never goes on a connection
  that is still connecting: until it opens, the tab keeps it, also in the browser's storage. When
  the view closes first (another chat, home, Back), the tab opens a connection of its own just to
  deliver it, and stays to hear the answer. When the page goes before its connection opened (a
  reload, a closed tab), it hands what it kept to the server as it goes, with a request that
  outlives the page (`POST /api/chat/frames`), and the server runs it as it runs that
  connection's own frames: in order, each message once, a refusal back as the draft. That request
  never runs a command from shell mode (§chat.shell-mode/who). Sova need
  not be opened again. Only what that request can't carry (more than about 60 KB, a chat on a
  peer) stays in the browser for the next page load of Sova, which delivers it within a day; a
  message kept longer goes back to its chat's draft instead. A page never takes what another
  open page still holds for its own connection, so nothing asked once runs twice.
- **What the server holds has the message limit.** What one connection sends while its chat
  starts is held up to the limit of one message, 16 MiB in all (§chat.composer/message-limit). A
  message that would take what is held past it is not held and never reaches the chat. A prompt or
  steer is refused by its id and comes back to the composer alone, its row leaving the thread, with
  "That message is too big to send while this chat starts (over 16 MB waiting). It's back in the
  composer." in the composer's strip, read out at once, not as a failed start. A command from shell
  mode is refused back to its box the same way. Anything else (a model or mode change, a rewind)
  isn't done and is answered "This chat is still starting with over 16 MB waiting, so that wasn't
  done. Try again once it's open.": a model or thinking change says it where its own failure
  shows, anything else as a toast, read out; nothing comes back for it. When the
  connection has already gone (a closed tab, `POST /api/chat/frames`), a refused message goes back as
  that chat's draft. What was held before it still goes, in order, and a Stop that takes back a
  waiting message gives its room back.
- **The server runs it after the tab has gone.** What a connection sent while its chat was
  opening still reaches the chat, in order, when that connection closes before the chat is ready.
  A model or thinking change, mode or sandbox switch sent before the message is applied before
  it: a message that arrives while a model switch or a rewind is still under way waits for it.
- **Exactly once.** The chat takes each message by its client id once: a prompt or steer whose
  id it has already taken (a view coming back, a second tab, a retry) is answered as taken and
  never runs again. A view that comes back to the chat while such a message is still on its way
  connects at once and shows it as `Sending…` (§chat.transcript/a-queued-message) until the
  chat's own rows say where it is. The `Sending…` row stays from the press until the chat's own
  rows take its place; the chat's `hello` doesn't clear it.
- **Stop takes it back.** Once this tab's connection has opened and until the chat is ready (its
  `hello`), Stop takes back every message that connection carried and the chat hasn't taken, on a
  chat opening for the first time and on one waking alike: each `Sending…` row leaves the
  thread, its text goes back into the composer, "Stopped. Your message is back in the composer."
  is said, and the chat never runs it later, not even from what the server held for it. One the
  chat took in that instant stays sent, and its turn stops as any Stop stops it. Until the
  connection opens, Stop is `aria-disabled` (§chat.composer/disabled-states) and what waits goes
  as the connection opens.
- **A chat that doesn't start.** When a chat opening for the first time or waking fails to start,
  the server's one retry included (a start that was only slow gets none, §app/chat-processes), a
  tab still on it puts each waiting message's text back into
  the composer, its row leaves the thread, and "This chat didn't start." shows
  (§chat.transcript/states). A connection that closes for good before it ever opened hands its
  waiting messages back to the composer the same way, and so does one that ends before the chat's `hello`. Stop goes with those rows, unless a
  reply is under way or another message is still on its way. Nothing sends it again on its own: sending
  again is the person's.
- **A slash command shows once the chat has listed its commands.** A message starting with `/`
  sent before the chat has listed its commands (they come just after its `hello`) goes to the
  chat at once, as any message does; only how it shows waits for that list: no `Sending…` row
  meanwhile, and the chat doesn't read as working. Then a command the chat knows shows as its
  "Ran `/cmd`" row (§chat.slash-commands/in-the-thread), and anything else as an ordinary message. One that
  came back to the composer meanwhile never shows.
- **What can't be delivered comes back quietly.** When the chat can't take the message (it fails
  to start, the server's one retry included (§chat.transcript/instant-open), or its model has been turned off in Settings → Models) and no tab is there to hear it,
  the server puts the text back as that chat's saved draft, ahead of any draft already saved, so
  the session list shows the chat's draft mark and its composer holds the text when it is opened.
  An Overseer card's click is never put back as a draft, by the server or a tab (§app.overseer/confirm).
  No toast or notice says so. A tab still on the chat gets it back through the usual refusal
  (§chat.transcript/instant-open, "Nothing typed or sent is lost, nor sent twice"); a tab that
  moved elsewhere in the app puts it back into that chat's draft itself.

## §chat.transcript/send-on-a-dropped-link — A message sent as an open chat's link drops is the server's to deliver

A chat that is already open can lose the server's link to its process just as a message is sent:
a frozen machine, or a process too busy to answer for about 30 s. That message is never lost and
never runs twice, as for a chat still starting (§chat.transcript/send-while-starting).

- **Sent again when the link is back.** The server keeps each message and steer the chat hasn't
  answered for (taken, refused, or gone from its queue) and sends it again, in the order sent, as
  soon as the link is back to the same process (the chat's own `hello` names the same process);
  one sent while the link is down waits for it too.
  The chat takes each message once by its id, so one it already took is only answered as taken
  again, never run twice (§chat.transcript/send-while-starting, "Exactly once"). The server keeps
  up to 200 per chat; past that the oldest comes back to the composer as below, never dropped
  in silence.
- **Nothing shows meanwhile.** Its row keeps reading `Sending…`, through the chat's new `hello`,
  until the chat answers; no notice, toast or announcement.
- **Back to the composer when the chat stays out of reach.** When the link isn't back within about
  15 s (the wait a reconnecting chat gets, §app.chat-processes/server-messages), or the chat's
  process is replaced (a reload, or a `hello` naming another process) or stops meanwhile, nothing is sent
  again: each kept message comes back to the composer, and a toast, read out, says why, one for
  each message (§design.copy-deck/composer):
  - one the server had written to the chat, which may have arrived: "The chat couldn't be reached,
    so your message is back in the composer. It may have arrived already: check the thread before
    sending it again.", its row leaving the thread;
  - one the server never wrote (sent while the link was down): "The chat couldn't be reached, so
    your message wasn't sent. It's back in the composer.", its row going at the chat's next `hello`.

  With no tab left to hear it, the text goes back as the chat's saved draft, quietly
  (§chat.transcript/send-while-starting, "What can't be delivered comes back quietly"); an
  Overseer card's click never does (§app.overseer/confirm).
- **Stop takes them back.** Stop pressed while the link is down brings back, at once, every
  message that tab sent and the chat hasn't answered for, one still waiting on the server's check
  of its folder (§chat.transcript/send-while-starting) included, with the same toasts and rows as
  above; none of them
  is sent again after the link is back, so nothing stopped starts later. Other tabs' messages are
  unaffected. The Stop itself reaches no chat while the link is down, so a turn already running
  goes on after the link is back.
- **A shell command is never sent again.** One the chat hasn't answered when the link drops goes
  back to its box with "The connection dropped before the chat answered. Check the chat before you
  run it again.", and one run while the link is down is refused to its box at once
  (§chat.shell-mode/box, §chat.shell-mode/who).

## §chat.transcript/own-writes-across-restart — The server's own writes survive a restart

A session file that changed recently, from a process Sova can't identify and that no TUI claims,
opens read-only for 120 seconds, with the banner "It changed {just now | 2m ago} from a process we
can't identify, and no TUI claims it, so we only read it. Chatting here would put 2 writers on one
file." The age is live: it counts on while the banner is up, instead of freezing at connect time.

The server's own writes are not "a process we can't identify", **across a restart too**. It
keeps the size and modification time it or one of its chat processes last left each file in, in
`owned-writes.json` under Sova's state root (the most recent 500); each process that records one
locks the file for the moment it takes, so two processes recording at once never lose each other's
record, and a file whose size and time both still match opens
for chat at once. A stat is recorded only where the write is certainly the server's: a file it
just created, an entry a runtime it held just appended, and a stretch its write guard verified
entry by entry as its own. Each message a chat's run writes is recorded as soon as it is on disk,
not only at the guard's next check, so a chat process that dies mid-run leaves its last messages
known as the server's. A reply a server stop cuts off is one of these: the stop waits (a few
seconds at most) for each abort to write it, and each chat records it as it closes, before its
runtime finishes shutting down, so the next start can resume that chat (§app.overseer/auto-resume). Any later append by anyone breaks the match, and a TUI-live session is
refused before this check. A missing or corrupt file means nothing is known to be the server's,
and the 120-second rule applies.

## §chat.transcript/landing-page — The overview (`#/`)

With no session selected the main pane is the overview: not an empty state with a grid bolted on — it is one
page with up to eight parts, in this order (the Mesh card, §mesh.ui/card, sits after the Sessions
card). On a phone it is `#/overview`, under the list's head row, and opening Sova lands on it
(§app.shell/overview):

1. **The title**: `.overview-head` holding a plain `h1.overview-title`, "Overview" (`--fs-heading-m`,
   semibold, left-aligned on the sections' own left edge and cap), at every width — no mark and no
   body line; the session count lives only in the Sessions card.
2. **The Projects section**, always (with no project too), under a `Projects` section eyebrow
   with an `All Projects` link to `#/projects` at its right: a grid of cards, one per project on
   this host that is not archived, the ones that need you first, each with its icon, what is
   happening in it and a one-press `New Chat`, then a dashed `Add Project` tile
   (§app.projects/home-cards). It is the first section at every width.
3. **The Start section**, under a `Start` section eyebrow: one action card per way to start
   something, in a `ul.overview-actions` grid — `New Session` ("Start a chat with pi in any folder
   or on any host."), the only one. Organizations is not a Start
   card: it has its own section, the page's last (part 8). Each card is one
   `.card.action-card`: its icon (`plus`) on a 36px `--color-sunken` tile, the
   title (`--fs-heading-s`, semibold) and the line (`--color-ink-2`). The whole card is the control,
   a `<button>` that opens its dialog (New Session's), named by
   its title (`aria-labelledby`) and described by its line (`aria-describedby`). Hover lifts the
   border to `--color-border-strong` and the shadow to `--shadow-2`, like the extension cards; focus
   is the ring round the whole card. The grid is one column, and two once `.overview` (the
   `overview` query container) is at least 640px wide. It is read right after Projects at every
   width.
4. **The Sessions card**, always (at every width, with no sessions too), under a `Sessions`
   section eyebrow: one `.card.home-sessions`. It reads: `{n} session(s) across {m} folder(s)` as
   its title — main threads, archived included, and, leaving out each scratch session's own folder
   (Sova's, never one of yours, §app.session-list/scratch), their distinct folders;
   `{live} live · {working} working now` — live = every open session (open in a
   terminal, or a web session not archived), whether Folders lists it or, for a session in a project's folder, its project's block; never an organization's, §app.session-list/ordinary-surfaces, working = a live record says `working`, or the
   server reports a web session busy; when the Needs-you region would list anything, a warn chip
   `Needs you · {n}`, a warn border and `Waiting on you: {title}, {title}[ and {k} more]` — the
   region's rows (§app.session-list/needs-you, from the attention digest the page already polls,
   the same rows and the same proactivity rule, whatever filter an extension has put on the list; the first two, newest first, each a link to its
   session); and `Last active {title} · {relative time}` with a `Resume` button to it — Recent's
   first row (§app.session-list/recent). With no session at all: "Nothing yet: start one above."
   and no Resume. No server call of its own: the list and the digest the page already has.
   The card itself is one button (its `::after` covers it; the links and Resume sit above it).
   Pressing it opens the session list: on a phone it goes back to the list (§app.shell/overview);
   at 768px and up it expands the pane if it is collapsed into the spine, and focuses the list's
   search.
5. **The Extensions section**, shown **only when at least one extension is active** (on and approved): one card
   per extension, under the same section eyebrow (§app.extensions/cards).
6. **The Explanations card**, always (with no explanations too), under an `Explanations`
   section eyebrow: the Mesh card's shape (§mesh.ui/card) — one full-width `a.card.ext-card` to
   `#/explanations` (§app.insights/explanations-page) with the `file` icon, the title
   `Explanations`, a count chip (`{n}`), and one line: `Latest · {topic} · {relative time}`, or,
   with none, "No explanations yet. Run `/explain` in a session to write one." Before the first
   list has loaded the line reads "Reading explanations…". It is the way to the page at every
   width, and on a phone the only one outside a session (list → Overview → the card).
7. **The Shares card**, always (with no public link too) except while sharing is off
   (§mesh.public/sharing-off), under a `Shares` section eyebrow, after
   the Explanations card and before Organizations: the Explanations card's shape — one full-width
   `a.card.ext-card` to `#/shares` (§app.session-share/shares-page) with the `external` icon, the
   title `Shares`, a count chip (`{n}`: every live public link counted on the line), and one line:
   `{n} session shares · {n} organization links · {n} preview links` (`1 session share`,
   `1 organization link`, `1 preview link` at 1), then ` · {n} tour links` (`1 tour link`) only
   when there are live standalone tour (`/t/`) links, then ` · {n} viewing now` only while anyone is
   (the Shares page's own viewing count). Session shares are the shares with a live link and
   organization links every live hand-off and owner link, both from `GET /api/shares-overview` on
   this host and each up peer; preview links are this host's active previews from
   `GET /api/previews`, a person's own link (§mesh.public/preview) counted as one link of its own.
   With none: "No public links are open." Before the first read has answered the line reads
   "Reading shares…" and the chip is not shown. A host that doesn't answer is left out of the
   counts and the card never names it (the Shares page does). It reads again every 30 seconds
   while the overview is shown, and never while it isn't. It is the way to the Shares page at
   every width: the sidebar foot, its phone sheet and the spine have no Shares entry
   (§app.insights/sidebar-foot).
8. **The Organizations section**, always and always last (below Mesh, Extensions, Explanations and Shares),
   under an `Organizations` section eyebrow: one full-width `.card.overview-orgs`, the entry point
   to `#/orgs` (§app/organizations). Its head is the `network` icon on the same 36px sunken tile as
   the Start cards, the title `Organizations` (`--fs-heading-s`, semibold) — a link to `#/orgs`,
   44px tall as a target — and the line "Keep each client's people, projects, and hand-off
   sessions together." Its data is `GET /api/orgs`, polled every 30s while the page is shown (the
   same `OrgSummary` rows the org cards read, §app.organizations/org-cards); nothing else is fetched.
   - **With at least one org**, a `dl` of five totals across every org, each a figure
     (`--fs-heading-m`, semibold, tabular) over its label on a `--color-sunken` tile, as many to a
     row as fit at 96px or more: `Organization(s)`, `People` (roster size; `Person` for 1),
     `Project(s)`, `Open hand-off(s)` (baton sessions not done or closed) and `Needs you` — the sum
     of every org's Needs-you items (the org cards' count). Only while that sum is above 0 does its
     tile take the warn colour, a warn border and background and a dot, and the card a warn
     border; at 0 it reads like the others.
   - Then a `ul` of at most 5 rows, most recently active first (`lastActivityAt`, newest first;
     an org with none sorts last; ties keep the server's order). Each row is one `<a>` to
     `#/orgs/<id>`, 44px tall at least, reading: the org's name (medium weight, one line, ellipsis),
     `{n} people · {n} projects · {n} open hand-offs` (the org cards' counts line), a warn chip
     `Needs you · {n}` when that org has anything waiting (its title names the kinds, as on the org
     card), and `Active {relative time}` (`src/lib/format.ts`; the exact stamp in its title; left
     out when the server gives no activity). At 640px of `overview` width and up a row is one line
     in columns that line up from row to row; narrower, the name and chip lead and the counts and
     time share a wrapping line under them.
   - When there are more than 5 orgs, a `View all {N}` link to `#/orgs` follows the rows.
   - **With no org**: the head and its line, then a `Create Your First Organization` button-styled
     link to `#/orgs`. Before the first answer the card shows only its head; a failed first fetch
     says so under it and the poll retries.
   - The title, each row and `View all` are separate links, none inside another, in reading order,
     each with the focus ring; the card itself is not a target.

```html
<div class="overview">
  <div class="overview-head"><h1 class="overview-title">Overview</h1></div>
  <section class="explain-section" aria-labelledby="overview-projects-title">…Projects · All Projects, one .card.overview-project-card per project, the Add Project tile (§app.projects/home-cards)…</section>
  <section class="explain-section" aria-labelledby="overview-start-title">…Start, one .card.action-card per action…</section>
  <section class="explain-section" aria-labelledby="home-sessions-title">…Sessions, the .card.home-sessions…</section>
  <!-- only when at least one extension is active (§app.extensions/cards) -->
  <section class="explain-section" aria-labelledby="ext-section-title">…Extensions {n}, one .card.ext-card each…</section>
  <section class="explain-section" aria-labelledby="explain-section-title">
    <h2 class="explain-section-head" id="explain-section-title">Explanations</h2>
    <ul class="ext-grid ext-grid-full"><li><a class="card ext-card" href="#/explanations">…icon · Explanations · chip {n} · Latest line…</a></li></ul>
  </section>
  <section class="explain-section" aria-labelledby="shares-section-title">
    <h2 class="explain-section-head" id="shares-section-title">Shares</h2>
    <ul class="ext-grid ext-grid-full"><li><a class="card ext-card" href="#/shares">…external · Shares · chip {n} · counts line…</a></li></ul>
  </section>
  <section class="explain-section" aria-labelledby="overview-orgs-title">…Organizations, the .card.overview-orgs…</section>
</div>
```

- **Scrolling.** `.app-main` is a fixed-height flex column with `overflow: hidden`, so `.overview`
  is the scroll region itself (`flex: 1`, `min-height: 0`, `overflow-y: auto`). It carries no
  `.pane`: the tiles ask the window, not this box.
- **Width and padding.** `--space-4` of page padding on both sides at every width, `--space-5`
  above the title, and `--space-6` under the last row so the grid never runs into the viewport
  edge. The title and every section cap at `--page-max` (1280px) and centre, so they share one left
  edge: these are cards, not prose, so the reading measure is the wrong cap for them. The parts are
  `--space-5` apart.
- **The head is the section eyebrow**, the same rule as the Usage and Agents pages'
  `.insights-section-head` (§app/insights) — mono, `--fs-micro`, uppercase, `--ls-eyebrow`, `--color-ink-2`
  — with the count as the `.text-num` span inside it, in `--color-ink-muted` and no casing. A
  `display-l` page opener was rejected: this is the second thing on the page, not its title.
- **Where the CSS lives.** `.overview`, `.overview-head`, `.overview-title`, `.explain-section` and
  `.explain-section-head` are in `src/design/base.css`; the project cards' grid, the Start grid,
  `.action-card` and the Organizations card are in `src/home.css`, beside the Sessions card; the Explanations and Shares
  cards are extension cards (`src/extensions.css`); `.explain-grid` and every `.explain-tile` rule are in
  `src/explain.css`, which owns the tile on the Explanations page.
- **No grid here.** The overview no longer lists the pages themselves: the card leads to the
  Explanations page, where every one is a card with its filters (§app.insights/explanations-page).
  There is no gallery dialog any more, and the sidebar foot has no Explained row. The page's
  tiles open in the same tab (§app.insights/insight-strip, "Every explain link opens in the same
  tab").

## §chat.transcript/states — States

| State | What renders |
|---|---|
| No session selected (unfolded) | The landing page below, not a bare `.empty`: `.overview` fills `.app-main`: the title "Overview" in `.overview-head`, the Projects section's cards (§app.projects/home-cards), the Start section's action card (`New Session`), then the Sessions card, Mesh, the Extensions section and the Explained grid when there are any, and last the Organizations card. No composer |
| Loading transcript (after 300ms) | Three placeholder messages in `.thread`: a right-aligned `.skeleton` 40% × 44px, then a left `.skeleton-title` plus 3 `.skeleton-line` at 92/78/60%, then a `.skeleton-row` at 60% width. Put `aria-busy="true"` on the `section`. The head renders straight away from the `SessionSummary` |
| Error (a watched TUI session) | `.banner.banner-error` in `.transcript-inner`. Title: "Couldn't load this transcript." Body: "The file at `{path}` wasn't changed. {server message}." Action: `Retry`. A chat the server refuses to open shows §app.shell's open-failure banner instead |
| Empty (new session) | `.empty` with no icon: the title "New session in `~/webapps/sova`.", then, in an ordinary session, the profile cards and what the picked profile changes (§chat.profiles/picker), then the setup card (§chat.transcript/setup-card), then the footnote `.empty-body` "Your first message becomes its title.", then, for a local folder in a git repository with linked worktrees, the worktrees line (§chat.transcript/empty-worktrees). The composer has focus. Show it only while the thread, holding every row of the branch (a list this short sits at the top, so its older rows, if any, are fetched at once), has no **rendered row**: model, thinking and mode change rows, the profile entry and a Claude login note (§app.claude-logins/switch-login) draw nothing and don't count (the login note is drawn where it sits once a message is on the branch), while local rows such as "Ran `/cmd`" (§chat/slash-commands) still do. Once any rendered row exists, the thread renders normally with no empty state. It opens at its top (the title, then the profile cards), not at its end, and doesn't follow the end; the first rendered row puts the view back to following. Jump to Latest never shows over it: scrolling the empty state (the cards, the setup card) has no latest to jump to |
| Agent/server error (`type:"error"`, not busy) | `.banner.banner-error` placed as the last item of the thread (in flow). Title: "The turn stopped with an error." Body: "{message}. Your messages are kept. Send again to retry." The same failure reported again (a reconnect loop) keeps the one banner. It goes once a newer turn starts: a failed turn whose error is in its own row keeps it there, so the thread then reads as a fresh load of the chat does. What else sits in that place stays when a turn starts: a transcript reload that failed, a model turned off in Settings → Models, a usage limit's row offering another subagent profile (§chat.subagent-profiles/limit-row) |
| Chat didn't start (an `error` before this connection's `hello`, after the server's own retry, §chat.transcript/instant-open; a new session's first connect included, whose messages sent meanwhile come back, §chat.transcript/send-while-starting) | `.banner.banner-error` in the same place. Title: "This chat didn't start." Body: "{message}. Your message is back in the composer. Send again to retry." ("Your messages are back…" for more than one; "{message}. Send a message to retry." when nothing came back). {message} names the cause: for a start that was only slow (§app/chat-processes), "Its process was still starting after 60 s: the merge queue is checking a branch, and its checks go first" while a merge queue step holds the agents back (§app.load-priority/checks), else "Its process was still starting after 60 s"; for any other failure, the server's reason as before. A start that was only slow leaves the tab waiting for the next send rather than reconnecting (§chat.transcript/instant-open), and the banner stays meanwhile. One banner, however often the start fails again while the tab keeps reconnecting: the newest reason replaces the old. It goes once a newer turn starts; one that gave nothing back also goes at the chat's next `hello`. Never "The turn stopped with an error.": no turn ran |

## §chat.transcript/setup-card — Setup card

A new session's empty state (the "Empty (new session)" row of States, above) carries a card
between its title and its body: what pi loads into the prompt, the skills it offers this session,
and the repository around its folder. Its commit log and its token figures are
§chat.transcript/setup-card-figures; its words are the [copy deck](../design/copy-deck.md)'s
main-pane rows.

```html
<div class="empty">
  <p class="empty-title">New session in <code>~/webapps/sova</code>.</p>
  <section class="profile-picker" aria-label="Profile">…the profile cards (§chat.profiles/picker)…</section>
  <section class="setup-card" aria-label="Session setup">
    <details class="setup-context">                    <!-- closed by default -->
      <summary class="setup-group setup-sum" title="Everything pi loads into the prompt, plus the skills it offers.">
        …chevron… <span class="setup-sum-label">System context</span>
        <span>4 files, 2 skills on</span> <span>1 new, off</span> <span>1 changed</span>  <!-- the last two only when some -->
        <span class="setup-sum-facts">≈8.1k tokens</span>                    <!-- omitted when nothing is on -->
      </summary>
      <!-- the loadout: these two groups, or one line in their place; then the Tools group -->
      <div class="setup-group">…Context (/setup-card-context)…</div>
      <div class="setup-group">…Skills (/setup-card-skills)…</div>
      <div class="setup-group">…Tools…</div>
      <div class="setup-group">…MCP Servers (/setup-card-toggles)…</div>
    </details>
    <div class="setup-group">
      <h2 class="text-eyebrow setup-label">Repository</h2>
      …(/setup-card-repository)…
    </div>
  </section>
  <p class="empty-body">…</p>
</div>
```

- **When it shows.** Only inside that empty state, so only while the thread has zero rows, local
  rows included. The first row takes the empty state away, and the card with it.
- **The profile comes first.** In an ordinary session the empty state's profile cards and what the
  picked profile changes (§chat.profiles/picker) sit between the title and this card. The
  `sova-profile` entry draws no row, so picking a profile keeps the empty state.
- **System context is folded.** Everything on the card but Repository, that is the loadout (the
  `System context` line, Context and Skills, or the one line in their place), the Tools group and
  the MCP Servers group, sits in one `<details class="setup-context">`, closed by default. Its `<summary>` is the
  `System context` line with a chevron, and reads just "System context" when it has nothing to
  count. Repository stays outside it, always shown. Opening or closing it is kept for that session
  while the page is open, so the redraw after a profile pick or a switch flip (the runtime reopens)
  keeps it as it was; nothing is saved, so a reload of the page shows it closed again.
- **It lands whole.** It asks two things at once, the loadout (`GET /api/sessions/context`) and
  the repository (`GET /api/sessions/git`), and draws nothing until both have answered, whether
  each answered with data or with a failure. There is no skeleton and no placeholder: the card
  appears in one step under the title and never grows in a second. A read that doesn't answer
  keeps the whole card away.
- **Read once.** It reads when it appears, and again only if it is asked about a different
  session; then it disappears until both new answers are in. An answer that arrives after the
  card has gone, or for a session it no longer shows, is dropped. Nothing on it polls or links: no
  Refresh button, no timer, no anchors (a file's name is a button that reads that one file when
  pressed, /setup-card-open-file), and a commit's age is worked out when the card draws and
  doesn't tick. The loadout is redrawn in these cases only, the first three from
  /setup-card-toggles: a flip of a context file or skill switch, or a group switch, shows at
  once and the card is read again in place once its save is answered
  (§chat.context-approval/at-once), and again when the folder's chats are rebuilt
  (§chat.context-approval/live); a flip of an MCP server's switch draws the server's answer in
  place; when the chat says the switch window has opened after the first read, the loadout is read
  again, skipping the cache; and a profile pick that takes MCP Servers away or gives them back, or
  a sandbox change, reads the MCP Servers group again. None of them draws over a newer answer. Either answer can be the server's cached read of that folder, up
  to 30s old for the loadout and 10s for the repository, and a repository read already running
  for the same session is joined rather than repeated.
- **Order.** The loadout comes first and Repository last, every time. For a local folder pi's
  loader could read, the loadout is the `System context` line, then Context, then Skills. In
  every other case it is a single line (below). Each group after the first sits under a 1px
  `--color-border` rule.
- **The one aggregate line.** `System context` leading; then "{f} files, {s} skills on" (the
  context files on, and the offered skills on, manual-only ones never); then, while new ones start
  off and some row is New and off, "{n} new, off"; then, while some row is Changed and on, "{c}
  changed" (§chat.context-approval/marks), each with its mark (a dot, a diamond), never colour alone;
  then, right-aligned, its token figure alone (`≈8.1k tokens`; bytes and lines only when no row
  carries an estimate). It adds up every Context row and every Skills row that is on and offered (a
  row that is off, /setup-card-toggles, is listed but not counted), which is exactly what the two
  groups under it total. A skill counts as its listing, its name and description
  (/setup-card-skills), so the figure is what the prompt carries before the first message: the
  context files whole and each offered skill's description. Its `title` is the one sentence saying
  so: "Everything pi loads into the prompt, plus the skills it offers." It carries no heading,
  because it is a line and not a section. The figure is left out when nothing is on.
- **One line in place of Context and Skills.** A `.setup-note` in its own group, with no
  aggregate line:
  - A remote session: "Skills and context files are read on {target}, so they aren't listed
    here." Its folder is a placeholder on this machine, so the loadout is never read here. The
    Repository group still reads the target.
  - A folder that couldn't be read: the server's own sentence, such as "This session's folder no
    longer exists: {cwd}." or "Sova couldn't read this folder's setup: {message}." The same holds
    for a session file with no header and a folder that isn't an absolute path. The Repository
    group places the folder the same way, so for a missing folder and for those two it says the
    same sentence again under its own heading.
- **Couldn't read.** When a request fails outright (the server is unreachable, or it refused the
  request), the loadout's place says "Couldn't read what pi loads here. {message}" and the
  Repository group says "Couldn't read this session's repository. {message}". The message is the
  request's own: "The Sova server isn't reachable.", the server's error text, or the HTTP status
  line. The two fail independently, so one failure never hides the other group.
- **Width.** The card is at most `--measure` wide, the same column as the profile cards
  above it, and left-aligned inside the centred empty state. It is
  its own inline-size container. Under 420px across, every row, the aggregate line and each
  group's total put their figures on their own line under the name, left-aligned, except a row
  with a switch (/setup-card-toggles): it stays one line, its name ellipsised, then ≈tokens, then
  the switch at the right edge, its On or Off word hidden (a group switch keeps its word). The group padding tightens from `--space-4`/`--space-5` to `--space-3`/`--space-4`.
- **Accessibility.** The card is a `section` with `aria-label="Session setup"`. Context, Skills
  and Repository are `h2`s (the session head's title is the `h1`). The aggregate line has no
  heading. Icons are `aria-hidden`. Rows aren't focusable, so what a row's `title` carries (a full
  path, a skill's description) is available on hover only. The one exception: while the switch
  window is open, each context file and skill row's switch (/setup-card-toggles) is a focusable
  checkbox. The row itself still isn't focusable.

## §chat.transcript/setup-card-context — Setup card: Context

The files pi puts into the prompt, in the order it loads them.

```html
<div class="setup-group">
  <div class="setup-head">
    <h2 class="text-eyebrow setup-label">Context · 3</h2>
    <span class="setup-total">31 KB · 475 lines · ≈7.9k tokens</span>   <!-- omitted at 0 B · 0 lines -->
  </div>
  <p class="setup-note">Loaded into the prompt. Token counts are estimates: 4 characters per token.</p>
  <ul class="setup-list">
    <li class="setup-row" title="/home/user/.pi/agent/AGENTS.md">
      <span class="setup-name"><span class="setup-path">~/.pi/agent/AGENTS.md</span></span>
      <span class="setup-facts">≈530 tokens</span>
    </li>
    <li class="setup-row" title="/home/user/webapps/sova/CLAUDE.md">…</li>
    <li class="setup-row" title="/home/user/webapps/sova/.pi/APPEND_SYSTEM.md">
      <span class="setup-name">
        <span class="setup-path">~/webapps/sova/.pi/APPEND_SYSTEM.md</span>
        <span class="setup-role">appended to the system prompt</span>
      </span>
      <span class="setup-facts">≈480 tokens</span>
    </li>
  </ul>
</div>
```

- **Heading and count.** `Context · {n}`, where n is the rows listed, SYSTEM.md and
  APPEND_SYSTEM.md rows included. With none it reads `Context · 0`. While the switches show
  (/setup-card-toggles) the heading ends in the group's switch, "All context files", after its
  total, with the line a group flip leaves under it and its Undo (§chat.context-approval/group).
- **The total beside the label** (`.setup-total`) is the rows that are on added up, as size ·
  lines · ≈tokens (/setup-card-figures). It is left out when they add up to `0 B · 0 lines`.
- **Off rows.** A row that is off (/setup-card-toggles) stays listed and counted in the heading's
  n, but it is dimmed (`.setup-row-off`: its name and figures at half opacity) and no total counts
  it, because pi doesn't load it.
- **Load order, and each row's role.** A `SYSTEM.md` that replaces the default prompt comes
  first, marked "replaces the system prompt", because it is the prompt the rest is added to. The
  context files follow in the order pi layers them (pi's settings folder's, then the folders
  above the session's folder that it loads from, outermost first, then the folder itself), with
  no role. The folders above are only those up to its repository's top folder, never the home
  folder or above it, and none outside a repository (§chat/context-scope), so a file pi finds in
  any other folder is no row: the session can never load it. The APPEND_SYSTEM.md sources come last, in the order they are appended, each
  marked "appended to the system prompt". The role is muted caption text after the path, not a
  chip.
- **The row.** A file inside the session's own folder is named by its path from that folder, with
  no folder before it (`AGENTS.md`, `.pi/APPEND_SYSTEM.md`). Any other file is its path with the
  home folder written `~` (the full path when it isn't under home, or before home is known). The
  name is on one line and cut with an ellipsis when it doesn't fit. The full
  path is in the row's `title`. Then the role, if any, then its token estimate
  (/setup-card-figures).
- **Where the list comes from.** The same read as Skills (/setup-card-skills): the session's own
  chat when this server holds it, otherwise pi's loader for the folder, in both cases after the
  folder rule (§chat/context-scope). The folder's scan adds the files of folders inside the
  session's folder (§chat.context-approval/list); a scanned file that isn't inside the session's
  folder (one in a folder beside it in the repository) is not listed, since the session can't
  load it. Sizes are measured on disk
  when the server reads, never taken from the loader. A file the loader names but Sova can't read
  (gone since, a directory, a permission bit) is left out of the list rather than shown empty.
- **The note.** "Loaded into the prompt." The token sentence joins it exactly when at least one
  row carries a token estimate. This server sends one for every file it lists, so in practice the
  sentence is there whenever there are rows. The note is shown only when there are rows.
- **Empty.** With no rows there is no note, no list and no total, only "No context files. pi loads
  AGENTS.md or CLAUDE.md when a folder has one." The same line stands when every file pi names
  was one Sova couldn't read.
- **A total never counts a file the list doesn't show.** One list makes the rows, this group's
  total and its share of the `System context` line, and a file left out of the list is left out of
  all three. The converse doesn't hold for an off row: it is listed, but in neither total.

## §chat.transcript/setup-card-skills — Setup card: Skills

The skills pi offers this session: what it is **offered**, not what is loaded.

```html
<div class="setup-group">
  <div class="setup-head">
    <h2 class="text-eyebrow setup-label">Skills · 2</h2>
    <span class="setup-total">2 of 3 on · ≈160 tokens of descriptions</span>
    …the group switch (§chat.context-approval/group)…
  </div>
  <p class="setup-note">Offered to this session. Only a skill's description is in the prompt until the skill is used. Token counts are estimates: 4 characters per token.</p>
  <ul class="setup-list">
    <li class="setup-row" title="/home/user/.pi/agent/skills/pdf/SKILL.md&#10;Read and fill in PDF forms.">
      <span class="setup-name"><span class="setup-path">pdf</span></span>
      <button class="setup-facts setup-size" aria-haspopup="dialog" aria-expanded="false">≈40 tokens</button>
      …its switch (/setup-card-toggles)…
    </li>
  </ul>
  <!-- manual-only skills, apart -->
  <h3 class="text-eyebrow setup-label">Slash commands · 1</h3>
  <p class="setup-note">Not in the prompt. They load only when you type the command.</p>
  <ul class="setup-list">…`/skill:explorable` and its description…</ul>
</div>
```

- **Heading and count.** `Skills · {n}`, where n is the skills listed under it, off rows included,
  manual-only ones not. Beside the label, "{on} of {n} on · ≈{t} tokens of descriptions", the
  tokens adding up only the rows that are on (a listing is no file, so it has no size or lines).
  While the switches show (/setup-card-toggles) the heading ends in the group's switch, "All
  skills", with the line a group flip leaves under it and its Undo (§chat.context-approval/group).
- **Offered, not loaded.** The rows that are on are the skills pi lists to the model, in its order. A
  row that is off (/setup-card-toggles) stays listed in its place, dimmed like an off Context row,
  but it is not offered, so the model never sees it. Only a skill's name and description are in the
  prompt until the skill is used, and the note says so.
- **A row's size is its listing.** A row's `≈{n} tokens` is the estimate of what the prompt lists for
  the skill, its name, description and location, the part every chat carries, as the Context tab
  sizes an offered skill (§app.subagents-pane/context-tab). The group total and the `System context`
  line add up these figures (/setup-card). A server too old to send a listing's estimate leaves the
  row its whole SKILL.md's.
- **The size's detail.** The figure is a button, underlined with dots, that opens the design
  system's popover in the top layer, never a browser tooltip: it shows on hover or focus, a press
  pins it, and a second press, Escape or a press outside closes it. It gives two lines,
  **Description** "in every chat" `≈{n} tokens` and **SKILL.md** "when used" `≈{n} tokens`, the
  whole file's estimate. The project's Skills card and a folder's dialog have the same popover. The
  Context tab gives the same lines, with what that chat loaded, on the skill's sheet
  (§app.subagents-pane/context-tab-skill-loads).
- **Slash commands.** A manual-only skill (§chat.skill-sources/manual-only) is never offered, so it is
  not a Skills row: it is listed apart, after the Skills rows, under `Slash commands · {n}` with the
  note "Not in the prompt. They load only when you type the command.", each as `/skill:{name}` with
  its description and its own switch (and New mark), with no figure. It is in no total, and the
  Skills group switch doesn't cover it; the part has no group switch. With none, it isn't shown.
- **What didn't load.** Under the list (or under the empty line), one quiet line names each skill that
  couldn't load or lost to a same-named one, and why: `Not loaded: bad-skill (no description) ·
  clojure (same name as ~/.agents/skills/clojure)`. A skill whose file couldn't be read as front matter
  says `its front matter can't be read`. A chat with no such skill sees nothing new. A skill reached
  twice by two routes is one skill, and a warning about a skill that still loaded isn't named.
- **The row.** The skill's name, in the mono `.setup-path` face, with no path on screen and no
  role. The `title` holds the SKILL.md's full path, then on a new line its description, trimmed.
  A skill with a blank description or none gets only the path. A SKILL.md Sova can't read is left
  out of the list and its totals.
- **Where the list comes from, and its caveat.** When this server holds the session's chat, the
  list is that chat's own set, extension-added skill paths included. Otherwise (a session this
  server doesn't hold open, such as one a TUI owns) Sova asks pi's own loader for the folder
  without extensions, which can't see a skill path an extension adds. The list is then a lower
  bound, and the note says so: "Skills an extension adds aren't listed."
- **The note.** "Offered to this session. Only a skill's description is in the prompt until the
  skill is used.", then the caveat when Sova's loader built the list, then the token sentence
  (/setup-card-figures) when any row carries an estimate.
- **Empty.** With no rows there is no note, no list and no total, only "No skills offered to this
  session." It keeps the caveat ("… Skills an extension adds aren't listed.") when Sova's loader
  built the list, since an empty list from that loader may be missing exactly the skills an
  extension adds. A remote session never reads as one with no skills: it gets the single line in
  place of both groups (/setup-card).

## §chat.transcript/setup-card-repository — Setup card: Repository

The whole repository that contains the session's folder, or the folder on the session's
target. It is read-only git, and nothing fetches. The
heading is `Repository`, with no count and no total.

```html
<div class="setup-group">
  <h2 class="text-eyebrow setup-label">Repository</h2>
  <p class="setup-git">
    …branch icon… <span class="setup-git-head">main</span>
    <span class="setup-sep">·</span>                          <!-- this and the next only with an upstream -->
    <span title="Counted against the upstream as this repository last fetched it. Sova never fetches.">2 ahead origin/main</span>
  </p>
  <p class="setup-git">
    …file icon… <span>2 staged · 3 unstaged · 1 untracked</span>
    <span class="setup-num"><span class="setup-add">+120</span> <span class="setup-del">−40</span></span>   <!-- only when non-zero -->
  </p>
  <ul class="setup-list setup-commits">
    <li class="setup-git setup-commit">…clock icon… <span class="setup-oid">12a9ff6</span>
      <span class="setup-subject" title="spec: the three commits' claims, promoted from their draft">spec: the three commits' claims, promoted from their draft</span>
      <span class="setup-ago">2h ago</span></li>
  </ul>
  <p class="setup-git setup-gitdir">…folder icon… <span>Git folder</span> <span class="setup-num">25 GB</span></p>   <!-- /setup-card-git-folder -->
  <p class="setup-note">…at most one note, when there is one…</p>
</div>
```

- **The head line.** A branch icon, then the head: `{branch}`, or `{branch} · no commits yet` in
  an unborn repository, or `Detached at {7-character oid}` (`Detached` when git named no commit).
  Only when the branch tracks an upstream does a `·` follow, then `Level with {upstream}`,
  `{a} ahead, {b} behind {upstream}` (only the sides that aren't zero), or `{upstream} is gone`
  when that ref no longer exists locally. "Level with", not "up to date": the count is against
  the upstream ref as this repository last saw it, and the words' `title` says "Counted against
  the upstream as this repository last fetched it. Sova never fetches." A branch with no upstream
  shows nothing after the head.
- **The changes line.** A file icon, then `Clean`, or the tallies that aren't zero, joined by `·`,
  in the order conflicted, staged, unstaged, untracked. A path with both staged and unstaged
  changes counts in both, so the tallies can add up to more paths than changed. An untracked
  folder that git collapsed counts once. Then `+{added} −{removed}` (U+2212, add and delete ink),
  only when either is above zero. That is the worktree against HEAD (against the empty tree
  before the first commit), staged and unstaged together, summed over every path git counted.
  Untracked and binary files count no lines. The card lists no changed paths.
- **Commits.** Up to three rows, newest first (/setup-card-figures). An unborn repository shows
  none and no line in their place, since the head already says "no commits yet". Any other
  repository with none to show gets "The last commits couldn't be read." in their place.
- **The git folder.** After the commits, the git folder's size and, when its cleanup looks stuck
  or overdue, a warning (/setup-card-git-folder).
- **A cut status.** When git status's output hit its size cap, every count is a lower bound. The
  changes line reads `At least {tallies}`, or `Not fully read` when nothing was tallied, and
  never `Clean`. The note says "Git status was cut short, so these counts are lower bounds."
  unless a line-count note takes the slot. Only a whole status can say a repository is unborn:
  with a cut status, an unborn repository's head shows the branch name alone, and since git log
  has nothing to read, the commits' place says "The last commits couldn't be read."
- **The note**, at most one, after the commits. When git couldn't count every tracked path, the
  line-count note is one of: "Line counts stopped at the size limit. Paths past it say "not
  counted"." · "Counting lines took too long in this repository. Rows say "not counted"." ·
  "Git couldn't count lines here. Rows say "not counted"." Then the `±` sums only the paths
  counted, and it is absent when none were. The line-count note wins the slot over the
  cut-status note, and a cut status is still marked by the changes line's "At least". These are
  the repository's shared sentences, and the per-path "not counted" rows they name aren't on this
  card.
- **Not a repository.** One line: "{folder} isn't inside a git repository.", the folder written
  `~/…` here or `{target}:{path}` on a target.
- **Unavailable.** One line, the server's own sentence, for example "Git isn't installed on this
  machine.", "Git took longer than 12s in this folder. Nothing was changed.", "{target} didn't
  answer: {error}." or "This session's folder no longer exists: {cwd}." A failure is never cached,
  so the next card to appear reads again.
- **The group's two error lines.** The request itself failing reads "Couldn't read this session's
  repository. {message}" (/setup-card). Git failing on the far side of a request that did answer
  reads as the unavailable line. Each stands alone in the group, with no head line, changes line
  or commits.

## §chat.transcript/setup-card-figures — Setup card: the commit log and the token figures

A new session's setup card lists the context files pi loads, the skills it offers, and the
repository around the folder. Two of its figures:

- **Repository: the last three commits**, newest first, from `git log -3` in the same read that
  answers the rest of the group. Each row is `{short oid} {subject} {relative age}` in one line —
  the raw subject as git wrote it, never relabelled, cut at 300 characters by the server
  (`SUBJECT_MAX`), cut with an ellipsis at its end when the card is narrow (the full text is the
  row's title), and the age relative to now in the app's own words ("2h ago", "yesterday", "3d
  ago", and past seven days a date like "Mar 4"). Fewer than three when the repository has fewer
  commits. An unborn repository lists none and adds no note: the head line already reads "no
  commits yet". A log the byte cap cut still lists the commits that arrived whole. Only a failed
  read says so in words ("The last commits couldn't be read.") instead of showing an empty list. The
  read is capped at three because this is a glance at where the folder stands, not a log viewer.
- **Every loadout figure carries an estimated token count**, in the app's one token formatter
  (§chat/context-window: `812 · 8.4k · 237k · 1M`). A Context or Skills row shows only that
  estimate (`≈530 tokens`; a skill's is its listing, and its popover adds its SKILL.md's,
  /setup-card-skills), with no size and no lines, neither on screen nor in a tooltip; the
  section totals and the `System context` line keep `31 KB · 475 lines · ≈8.1k tokens`, the
  token figure last in both, so it reads as one column. The estimate is pi's own —
  `ceil(characters ÷ CHARS_PER_TOKEN)`, `pi-ai`'s `estimateTextTokens`, never a tokenizer (characters
  are the decoded text's JS string length, UTF-16 code units, the same count pi makes) — so the
  card says what a file costs before it is sent, marked `≈` because a model's real count differs,
  and the note under each section says what the mark means: "Token counts are estimates: 4
  characters per token." That note appears **exactly when the section shows token figures**, and a
  figure that isn't there is dropped rather than zeroed: a row the server sent no estimate for shows
  no figure at all (never its size, never `≈0 tokens` for a file nobody counted), and a total
  without estimates keeps bytes and lines.

## §chat.transcript/setup-card-git-folder — Setup card: the git folder's size, and when its cleanup is stuck

Right after the commits (or the line standing in their place), the Repository group of a new
session's setup card has one more row: how big the repository's git folder is, and a short warning
when git's cleanup looks stuck or hasn't run for a long time (§app/git-cleanup). Only the setup
card shows it; the session pane's Repository section doesn't.

```html
<p class="setup-git setup-gitdir" title="~/webapps/sova/.git">…folder icon… <span>Git folder</span> <span class="setup-num">25 GB</span></p>
<p class="setup-git setup-gitdir-warn">…alert icon… <span>Git's cleanup looks stuck: multi-pack-index.lock was left 3d ago.</span></p>   <!-- only with a warning -->
```

- **The size.** Every file in the repository's git folder, the one a linked worktree shares with
  its main checkout, each file's size summed, never by running `du`. The words are `Git folder
  {size}`, the size in binary units with one decimal under 10 (`812 B`, `4.2 MB`, `25 GB`), and
  the row's title is the folder (`~/…` here). A count that stopped at its limit of 50,000 entries
  reads `Git folder at least {size}`. The server reads it with the rest of the group and reuses it
  for 5 minutes per git folder, so a big repository is not walked on every card. A session on a
  target, or a folder the server couldn't read, shows no row.
- **Stuck.** When one of git's cleanup locks in that folder (`objects/maintenance.lock`, `gc.pid`,
  `objects/pack/multi-pack-index.lock`, `objects/info/commit-graphs/commit-graph-chain.lock`) is
  more than 1 hour old, a
  second row reads "Git's cleanup looks stuck: {lock name} was left {age}.", the age in the app's
  relative words ("2h ago", "3d ago", "Mar 4"). Its title is the lock's full path and "If no git
  command is running, deleting it lets cleanup finish."
- **Overdue.** Otherwise, when the folder holds more than 50 pack files, or more than 6,700 loose
  objects (git's own `gc.auto` default), the row reads "Git hasn't cleaned up here in a while:
  {n} pack files.", "…: {n} loose objects.", or with both "…: {n} pack files and {n} loose
  objects." (digits with thousands commas).
- At most one warning, stuck first. It is drawn in warn ink with the alert icon, and its words
  carry it alone.

## §chat.transcript/setup-card-toggles — Setup card: the folder's switches, and MCP servers for this chat

On an ordinary session this server hosts, before its first message, every context file row and
every skill row of the setup card (/setup-card-context, /setup-card-skills) carries its folder's
on/off switch (§chat.context-approval/modes): a flip turns that file or skill on or off for the
new chats of the session's project, or of its folder when it is no project, this session included.
The MCP Servers group's switches are this session's own.

```html
<li class="setup-row setup-row-off" title="/home/user/.pi/agent/AGENTS.md">
  <span class="setup-name">
    <span class="setup-path">~/.pi/agent/AGENTS.md</span>
    <span class="setup-mark">…New, or Changed since you turned it on and Accept Change…</span>
  </span>
  <span class="setup-facts">≈530 tokens</span>
  <label class="toggle toggle-switch setup-toggle">
    <input type="checkbox" aria-label="Load ~/.pi/agent/AGENTS.md" />   <!-- unchecked: off -->
    <span class="toggle-box" />
  </label>
</li>
```

- **Which rows switch.** Every context file the card lists, the global `~/.pi/agent/AGENTS.md` (or
  `CLAUDE.md`) included, and every skill, a manual-only one in its Slash commands part
  (/setup-card-skills). A
  SYSTEM.md that replaces the prompt and the APPEND_SYSTEM.md sources get no switch: they are always
  loaded.
- **When.** Exactly the Profile pick's window (§chat.profiles/picker, /applying): the switches show
  only while the session is before its first message, the server holds its chat, the session is
  local, ordinary (not the Overseer, a project overseer, baton, organization or worker session)
  and not open in a terminal. Otherwise the card is as before, with no switches, though a row
  this session keeps off still reads off (except while a terminal has it open, since the TUI
  loads every row).
- **The folder's switch.** Each context file and skill row shows its folder's decision
  (§chat/context-approval): the folder is the session's project (its folder, a folder inside it, or
  one of its worktrees, as §app/projects matches folders), or the session's own folder when it is no
  project. Its mark sits under its name (§chat.context-approval/marks). A flip saves to the folder's
  list (`PUT /api/folder-approvals`, §chat.context-approval/folders), shows at once and holds Send
  with "Saving…" until the rebuilt chat's card is read (§chat.context-approval/at-once); turning a row
  on is the operator's own page only (§chat.context-approval/who). There is no switch for this
  session alone, and the card writes no per-session list of context files or skills. Under the lists
  the card says where they are kept and opens them (§chat.context-approval/folders).
- **MCP Servers.** The card's MCP Servers group, after Tools, has one row for each server the chat
  could list (§app.mcp/tool-list): its name, its token cost measured at its last Check, and a switch
  that follows this section's window and holds for this chat alone; the group says so, "This chat
  only". A server starts as its New Chats switch says, not always on. A server that can't be
  switched on here keeps its row with no switch and says why: Waiting for You, no Check yet, or an
  address server under sandbox On (§app.mcp/sandbox). A refused entry (§app.mcp/rows) has no row at
  all. The group is one line, with no rows, in a remote chat and on a profile that removes MCP
  Servers, and only when this computer has a server or the folder declares one. A folder that is no
  project says its `.mcp.json` won't run (§app.mcp/project-servers). With no server on the computer
  and none declared there is no group. It adds nothing to the `System context` figures.
- **An MCP flip applies at once.** The card sends the session's MCP set (`POST /api/sessions/loadout
  {path, offMcp, onMcp}`), and while it applies every MCP switch is disabled. The route is for MCP
  servers only: context file or skill lists in its body are passed over, and the context file and
  skill flips an entry already holds are written back unchanged. A body that isn't an object, or bad
  `offMcp`/`onMcp`, is refused, 400 "Expected {path, offMcp?: server names, onMcp?: server names}". The server writes a
  hidden `custom` entry `customType: "sova-loadout"`, data `{v: 1, offContext: [absolute paths],
  offSkills: [SKILL.md paths], onSkills?: [SKILL.md paths], onContext?: [absolute paths], asking?:
  true, onlyContext?: [absolute paths], onlySkills?: [SKILL.md paths], offMcp: [server names], onMcp:
  [server names]}` (an entry from before skills were told apart by place names them in `offSkills` by
  name), the MCP lists only where a flip differs from the server's New Chats switch, newest on the
  branch wins, then rebuilds the session's runtime the way a profile pick does: open tabs get
  `reloaded` and reconnect, keeping the draft. The answer is the card's new loadout, which it draws
  in place. A refusal (409: "Context files, skills and MCP servers are fixed once a message is
  sent.", mid-turn, open in a terminal, a foreign writer, a special session) changes nothing and is
  shown as a toast. A set equal to the one the session already has writes nothing and rebuilds
  nothing.
- **Before the first message.** The session is built from its folder's decisions in the mode Sova is
  in. An unsent session that already holds context file or skill flips from before this switch was
  the folder's (`offContext`, `offSkills`, `onContext`, `onSkills`) keeps them laid over its folder's
  decisions; nothing writes new ones.
- **Written at the first message too.** When the first message is sent, the server writes the entry
  once, before the message goes in, so the list is fixed for the session's life
  (§chat.context-approval/fixed). A session started while new ones start on gets what it has off then
  as its `offContext` and `offSkills` (and the ones its folder keeps off that it keeps on as `onSkills`
  and `onContext`); from then on only those lists count, and a session with nothing off and no entry
  gets none. A session started while new ones start off always gets one, with `asking: true` and the
  exact lists of what it may load, `onlyContext` and `onlySkills`: anything not on them stays off,
  even what appears later. A session past its first message with no entry, or with one and no
  `asking` (one started before this feature), keeps loading as its entry says and never takes up its
  folder's decisions.
- **The entry.** It records exclusions only, never context: no file text, no skill text. It draws
  no transcript row, so writing it keeps the empty state and the session still counts as before
  its first message. It is never LLM context and the TUI ignores it.
- **What it changes.** The runtime is built with pi's loader overrides (`agentsFilesOverride`,
  `skillsOverride`), so an off file is absent from the system prompt, and an off skill is absent
  from the skills list in the prompt, from `/skill:` expansion and from the composer's slash list.
  The skill filter also covers skills an extension adds. A context file or skill named in the entry
  that no longer exists is ignored. Sova-hosted runtimes honour it for every model, pi's and Claude
  Code's alike (the Claude Code provider sends pi's own system prompt). Re-opening the session,
  and restarting the server, rebuild the runtime from the same entry, so the choice holds.
- **What it does not change.** A TUI that opens the session loads its own context files and
  skills: it does not read this entry. A remote session's card has no rows, so it has no switches.
- **Workers and subfolders.** A worker the session starts gets the session's fixed list and mode
  (§chat.context-approval/fixed). The instruction files and skills of
  folders inside the session's folder follow the entry too: a file or skill it has off never attaches
  (§chat.subfolder-instructions/loading, §chat.subfolder-skills/offering).
- **Off rows and the totals.** A row that is off stays listed, dimmed, with its switch off. The
  Context and Skills headings still count every row listed, but each group's total and the
  `System context` line add up only the rows that are on, so they say what this session loads and
  is offered.
- **The card's read.** Rows come from the runtime's lists before these switches, so an off row can
  be switched back on. The folder's cached read is shared as before; whether each row is off, and whether the
  switches show, is worked out for each session on every read.
- **Accessibility.** Each switch is a checkbox labelled "Load {path}" (the path as the row shows
  it) for a file and "Offer {name}" for a skill, checked when on, reachable by keyboard; a group
  switch is labelled "All context files" or "All skills" and reads `aria-checked="mixed"` in the
  middle.

## §chat.transcript/setup-card-open-file — Setup card: reading a context file or skill

Each row's name in Context and Skills (/setup-card-context, /setup-card-skills), the
`SYSTEM.md` and `APPEND_SYSTEM.md` rows included, is a button that opens that file in the
markdown viewer (§app/markdown-viewer) by its type, a markdown file on Rendered: the whole text as
it is on disk now, its front matter left out.

```html
<span class="setup-name">
  <button class="setup-path setup-open" type="button" aria-label="Read ~/AGENTS.md">~/AGENTS.md</button>
</span>
```

- **What opens.** The viewer's title is the name as the row shows it (`~/AGENTS.md`, a skill's
  name), its subtitle the full path. A skill opens its `SKILL.md` only, never the rest of its
  folder. Source and Copy are the viewer's own, so Source shows the exact file, frontmatter
  included.
- **The look.** The name keeps its mono text and its place; it underlines on hover and takes the
  standard focus ring. Its accessible name is "Read {name}". A row switched off
  (/setup-card-toggles) still opens, and its switch stays a control of its own: pressing the name
  never flips it.
- **The read.** Pressing the name asks the server for that file's text,
  `GET /api/sessions/context/file?path=<session file>&file=<listed path>`, then opens the viewer.
  The server serves only a path that this session's own setup read lists (context, skills,
  `SYSTEM.md`, `APPEND_SYSTEM.md`), or a subfolder instruction file the session could load as it
  works: its folder's own instruction file, in a folder below the session's folder that the loading
  doesn't skip (§chat.subfolder-instructions/loading; the Context tab opens these,
  §app.subagents-pane/context-tab), or the `SKILL.md` of a skill that folder's skills folder lists
  (§chat.subfolder-skills/offering), these two only where Sova looks below the session's folder. So the request reads no other file on disk; any other path is a
  404, "That file isn't in this session's system context." A remote session has no rows to press,
  and its request is refused. A file over 1 MB is refused with "That file is over 1 MB, too big to
  show here." Whatever goes wrong is a toast that starts "Couldn't open that file." and gives the
  server's reason; the viewer doesn't open.
- **Not cached, not pre-read.** Nothing is read until a name is pressed, and each press reads the
  file again.

## §chat.transcript/gallery-open-file — Reading a document from the Gallery

Pressing a text document in the Gallery's Files (§app.subagents-pane/gallery-tab) opens it in the
reading window (§app/markdown-viewer) by its type, as it is on disk now.

- **What opens.** Markdown, plain text and CSV. The window's title is the file's name, its subtitle the
  full path. A PDF, an office file, audio, video or an HTML document doesn't open in Sova: pressing its
  row is Show in Chat, and Copy Path gives its path.
- **Only the chat's own files.** The server (`GET /api/sessions/file`, the command `session.file`) gives
  a file's text only when this chat used it: a file its agent read, wrote or edited, successfully, on
  the chat's current branch, or one your own message names. A path only a reply, a tool's output, a
  worker's report or another session's message names is refused, in one sentence whether or not it
  exists. A document the agent only read may open this way even where the Gallery doesn't list it. A link
  opens only when it leads to a place inside the chat's folder or to another file the chat used; a
  folder that is itself a link, outside the chat's folder, is followed.
- **Closed names.** The deny list of §app.spec-lookup/code-read (credentials, `.git`, names that suggest
  a secret) holds even for a file the chat used. Inside the chat's folder it judges the path below that
  folder, and the project's own top-level `.sova` is let in; what the chat's folder and the folders
  above it are called closes nothing, unless one is exactly a credential folder (`.ssh`, `.aws`,
  `secrets` and the like). Outside the chat's folder it judges the whole path. The place a link really
  leads to is judged the same way, by its whole path when the link itself is outside the chat's folder. A line shaped like a key reads `[hidden]`.
- **Refusals.** A file that no longer exists, one over 1 MB, one that isn't text, and one the chat never
  used are each refused. In a compressed chat a document kept in the chat's own folder of files says it
  was compressed with the chat, and asks you to Unarchive to open it. Whatever goes wrong is a toast
  that starts "Couldn't open that file." and gives the reason; the window doesn't open.
- **Another computer's files.** A chat whose files are on another computer, a linked computer's chat or
  one working on an ssh target, opens none: pressing a document there is Show in Chat. The request is
  refused too, by the computer asked to pass it on and by the one that holds the file.
- **Read only when pressed.** Nothing is read until a row is pressed, and each press reads the file
  again. Opening never changes the file.

## §chat.transcript/empty-worktrees — The worktrees line under a new session

A new session's empty state (the "Empty (new session)" row of States, above) ends, below its
footnote and outside the setup card, with one muted line about the git worktrees of the
repository its folder is in. It is a plain status with nothing to press: finished worktrees retire by
themselves (§chat.worktrees/retirement). Its words are the [copy deck](../design/copy-deck.md)'s
§design.copy-deck/worktree-cleanup rows.

- **When it shows.** For a local folder inside a git repository with at least one linked
  worktree in git's list. A remote session, a folder outside a repository, a repository with no
  linked worktree, and a read that fails show nothing. Never in the Overseer's empty state.
- **The line.** "{total} worktrees", with " · {held} held" when any are held, and " · {retired} retired"
  when any retired in the last 7 days: "160 worktrees · 12 held". While retirement is off it never says
  held: "160 worktrees · 3 retired". On an install where automatic cleanup is
  off because it runs on an agent directory of its own, it ends " · automatic cleanup is off for this
  install". The counts are §chat.worktrees/cleanup's: every linked worktree in git's list, wherever
  its folder is, and what retirement holds or has retired in that repository.
- **Read once.** It reads when the empty state appears (`GET /api/worktrees/summary`), and again
  only when asked about a different session. Nothing polls: no timer. An answer for a session it no
  longer shows is dropped. It never holds up the setup card, and the card never waits for it.
- **Accessibility.** The line is a `p` in the empty state.

## §chat.transcript/tokens — Tokens

- **Page and head.** Page `--color-bg`. Head `--color-surface` with bottom border `--color-border`.
- **Messages.**
  - Assistant bubble: `--color-surface` with `--color-border`, and `--r-lg`.
  - User bubble: `--color-accent-tint`, with no border.
  - Text: `--color-ink`.
  - Head: `--fs-caption` in `--color-ink-muted`. Author: `--fw-semibold` in `--color-ink`. Time:
    `--font-mono`.
- **Thinking.** Summary `--fs-caption` in `--color-ink-muted`. Label `--fw-medium` in
  `--color-ink-2`. Body `--color-ink-2` on its inset `--color-sunken` panel, with no left rule.
  No open disclosure body or report body draws a left rule; its content keeps its left inset.
- **Tool card.** `--color-sunken`, `--r-lg`, and `--font-mono` / `--fs-mono`. Name `--fw-semibold`
  in `--color-ink`; arg `--color-ink-muted`. `pre` sits on `--color-surface` with `--r-sm`.
  Section labels use eyebrow styling (`--fs-micro`, `--ls-eyebrow`).
- **Work timeline** (§chat.transcript/work-chain) is the one place the tool card's ground and the
  thread's gap do NOT apply: a step's line draws on the page (`background: none`), with no border
  and no rounding, and its line is `--fs-mono` (a thinking step too, at `--fs-caption`) — the tool
  icon goes, the twist stays. A step's status is the chip's word and dot without the chip: no
  border, no ground, the chip's own text size, `--color-ink-muted` (`--status-error` for a failure,
  `--color-accent` for a live one). The run's fold mark is `--color-ink-muted` (`--color-ink` under
  the pointer, the focus ring on keyboard focus) on the page, and the folded run's line is
  `--fs-caption` `--color-ink-2`.
- **Tool card file content.** `write` content and each `edit` show as a diff
  (§chat.changes/tool-card-diff, drawn per §chat.changes/diff-renderer). `read` output is
  highlighted by file path (never auto-detected) in `pre.toolcard-code`: back on
  `--color-sunken`, where the syntax colors were checked, with `--color-ink` and no wrapping.
  Unknown extensions, errors, and args still streaming stay plain.
- **Info row.** `--fs-caption` in `--color-ink-muted`, with rules in `--color-border`.
- **Banners.**
  - Info: `--status-info-bg` with a `--status-info` icon.
  - Warn: `--status-warn-bg` with a `--status-warn` icon.
  - Error: `--status-error-bg` with a `--status-error` icon.
  - Title text is `--color-ink`; body is `--color-ink-2`.
- **Spacing.** Thread gap `--space-4`. Inner padding `--space-4` / `--space-6`. A work timeline's
  steps sit `--space-2` apart instead, on a `--space-5` line, with the rail closing over that gap.

## §chat.transcript/accessibility — Accessibility

- **The transcript isn't `role="log"`.** Streaming deltas would flood the announcements. It's a
  labelled `section`. A single visually-hidden `role="status"` region announces turn boundaries:
  - "Working." at the start of a turn.
  - "Reply finished." at the end.
  - "The turn stopped with an error." when a turn ends in an error — the banner's own title, said
    once per error (a reconnect loop's repeat of the same failure announces nothing), and instead
    of that turn's "Reply finished.": an errored turn still settles, and two endings would read
    as two turns.
  - "This chat didn't start." when a chat's start fails on the server's retry too (States), then
    "Your message is back in the composer." when one came back: once, however often the start
    fails again, and nothing else is said for it (no "couldn't be sent"). A start that fails and
    then works says nothing at all.
  - For watched sessions, "{n} new entries." throttled to at most once every 5s.
- **Articles.** Each message is an `article` with an `aria-label` like "You, 14:06" or
  "claude-opus-5, 14:07".
- **Disclosures** are native `<details>`/`<summary>`: Enter and Space toggle them and their state
  is announced. Don't add click handlers that call `preventDefault`.
- **Keyboard.** Tab order runs head → banner action (if any) → transcript disclosures and cards →
  Jump to Latest → composer. The transcript `section` is focusable (`tabindex="0"`) so keyboard
  users can scroll it with the arrow keys and PageUp/PageDown.
- **Contrast.**

  | Pair | Dark | Light |
  |---|---|---|
  | Ink on accent-tint (user bubble) | 12.57 | 14.57 |
  | Ink-2 on sunken (thinking body; tool card sits on sunken) | 7.65 | 7.22 |
  | Ink-2 on the page (a timeline step's line) | 7.81 | 8.44 |
  | Muted on the page (a step's arg, its status word) | 5.15 | 5.96 |
  | Muted on sunken | 5.40 | 4.75 |
  | Ink on info-bg | 11.07 | 15.57 |
  | Ink-2 on info-bg | 6.30 | 7.60 |
  | Info icon on info-bg | 5.33 | 5.55 |
  | Ink-2 on error-bg | 6.48 | 7.49 |
  | Error on error-bg | 5.01 | 5.16 |
  | Ink-2 on warn-bg | 6.02 | 7.78 |
  | Success on surface (chips) | 6.61 | 6.09 |
  | Error on surface (chips) | 5.42 | 6.01 |

## §chat.transcript/work-chain — The working renders as one timeline

A run of consecutive working rows — a thinking row, a plain tool call, an orphan result, whether
there is one of them or twenty — draws as a single timeline: one bare hairline rail in
`--color-border`, one line per step of `--timeline-row` (`--space-5`, 24px: the summary's
`min-height` and each rail segment's height) with `--timeline-gap` (`--space-2`) of air between two
steps, and no card behind any step summary — no fill, no border, no rounding, and no head line above
them. Expanded thinking content alone uses the inset, italic, subtly shaded quote-like block
specified in the transcript items; it adds no border or rail. The timeline is indented `--space-5` with the rail drawn inside that gutter: it runs from the
run's first line to its last, and reaches half the gap past its own row at each end so the air
between two steps never breaks the line.

**The rail carries one mark: the run's own.** No dot per step: a circle beside every chevron was two
marks before every line of text. Instead the rail holds the run's fold control, on the run's first
line and nothing else — a caret button pointing down while the run is open and right while it is
folded, named for what it does to the run ("Collapse these 6 steps"). A step's own disclosure stays
what it always was: its twist, whose whole row opens it, by click or by keyboard. So the reader has
one control per RUN on the rail and one control per STEP on the row, and neither is decoration.

Folded, the run draws as that one line: the caret and a count — `{n} steps`, and `· {m} failed` when
any step failed — in `--fs-caption` `--color-ink-2`, and no rail, no rows. Clicking the caret, or
that line, opens the run again; so does the Gallery's Show in Chat for a step inside it (§chat.timeline/jumping). A run of one step has nothing to fold and draws no control.

The type is the mono step: a step's line is `--fs-mono` (its name `--fw-semibold`
in `--color-ink`, its argument `--color-ink-muted`), and its status is the chip's word and dot
without the chip — `--color-ink-muted`, `--status-error` for a failure, `--color-accent` for a live
one — so no status is carried by hue alone. A thinking step keeps `--fs-caption` and its preview,
being prose rather than a machine fact. A step keeps its twist and drops the tool's icon, and it
opens the way every other disclosure does: click the row, or reach it by keyboard. It keeps its
whole row as the target, and its Arguments and Output.

The timeline breaks at anything that is the message rather than the working — a user or assistant
message, a report, a card tool (`sova_card`, `sova_confirm`, `sova_link`, `sova_unlink`, `align`,
`session_send`, `sova_create_session`, `card`, a project's or extension's transcript card whether
or not it was raised (§chat.transcript-cards/card-tool), `show_changes` with valid successful
details, `offer` with a card, §chat.offers/card, or `sova_settings` with a settings change card,
§app.project-overseer/settings),
a compaction, a topic, a wake, a worktree merge — so a card tool is never swallowed into a step. Tour tools `record_tour` and `show_tour` also break the timeline, including their safe request/progress/failure rows before a valid card projection; Hide tools never conceals them (§app.tours/recording).
A running turn and the settled transcript cut their runs by the same rule, each call's kind
saying whether it stands outside the run (§chat.transcript-cards/toolkit): a call that is only a
card once its result comes back is a step while it runs and leaves the run when its card draws, in
the running turn as in the settled one, so no row joins or leaves a run when the turn settles.
No step summary draws as a card; the expanded thinking aside is the only subtly shaded content.

A row that draws nothing is TRANSPARENT to the timeline: it is not a step and it never breaks a
run, so consecutive visible working rows join up across it with no gap. That is a tool result whose
call is in the list, a streaming block the session hides, and an empty streaming text block. Hidden
rows of a settled transcript are filtered out before the runs are cut, so they are not steps either,
and a streaming assistant-entry boundary is not a row at all: it does not break a run, where a
visible user, text or card row and a stop notice or an error do.

---

## §chat.transcript/open-questions — Open questions

- **Long info rows.** A multi-line custom entry renders as a centered `.info-row` between rules,
  which reads badly. A likely fix is left-aligned and rule-less beyond 1 line, or clamped at 3
  lines behind a disclosure. It's not specced yet and is out of the current brief.

---

