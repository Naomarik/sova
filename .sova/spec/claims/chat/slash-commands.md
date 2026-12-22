# §chat/slash-commands — Slash commands
> Part of the Sova design spec · [overview](../design/overview.md)

pi's slash commands, offered while you type. The server sends the list once per connection as
`{type:"commands", commands}`. Names come without the slash (`sessions`, `skill:omarchy`).
Sending `/name args` from the composer runs the command, as any typed message is sent.

Owns: when the menu opens, its markup, filtering, keys and announcements, where its tap target went (the Commands row),
what a sent command leaves in the thread, the bare commands Sova answers itself, `/rename`, `/compact-handoff`, `/btw` and its side chat,
the commands that need the terminal UI, and the terminal's own `/subagents` and palette. Not here:
the composer it opens in (§chat/composer), the dialogs a command may raise
(§app/extension-dialogs), and the session pane that `/agents` and `/tree` open (§app/subagents-pane).

## §chat.slash-commands/when-the-menu-opens — When the menu opens

The menu opens while the caret is in a `/` token and closes when the token ends; it never opens
without a command list or while the composer is disabled.

- **Trigger.** A `/` at the very start of the text, or right after whitespace, opens the menu.
  The **token** is everything from that `/` up to the caret, and it can't contain whitespace.
  The menu stays open while the caret is inside a token, and re-filters on every input.
- **Closing.** The menu closes when:
  - the token ends (a space is typed, or the caret leaves it);
  - `Esc` is pressed, which leaves the text alone;
  - an option is inserted;
  - the textarea loses focus.

  A token dismissed with `Esc` doesn't reopen until its text changes.
- **When it never opens.**
  - There is nothing to offer: no `commands` message has arrived yet, no playbook has a row
    (§chat.playbooks/ways-in) and the page adds no `/rename` row (§chat.slash-commands/in-the-thread:
    every chat with a sessions-list row whose name can change has one, even before its own list
    comes), or the list is empty.
  - The composer is disabled (read-only, connecting, reconnecting, or a model switch is pending).
    If it becomes disabled while the menu is open, close it.
  - The box is in shell mode (§chat.shell-mode/box).
- **While streaming it works as usual.** Sending `/name args` with **Steer** is fine. pi runs
  extension commands immediately, even mid-turn, and queues `skill:` and prompt templates as a
  steer with expansion. A turn starting or ending doesn't close the menu. The "Ran" row (below)
  applies in both states.

## §chat.slash-commands/markup — Markup

The menu is the **first child of `.composer-inner`** (which is `position: relative`), so it sits
just above the composer at full composer width, at every width including 320.

```html
<div class="command-menu" id="command-menu">
  <p class="command-menu-head" id="command-menu-head" aria-hidden="true">Commands · 3</p>
  <div class="command-list" id="command-listbox" role="listbox" aria-label="Commands">
    <div class="command-option" role="option" id="cmd-sessions" aria-selected="true" data-active>
      <span class="command-option-name">/sessions</span>
      <span class="chip">ext</span>
      <span class="command-option-desc" title="{full description}">Search and focus live pi sessions</span>
      <span class="command-option-location" title="{path}">user</span>
    </div>
    <div class="command-option" role="option" id="cmd-skill-omarchy" aria-selected="false">
      <span class="command-option-name">/skill:omarchy</span>
      <span class="chip">skill</span>
      <span class="command-option-desc">…</span>
      <span class="command-option-location">…</span>
    </div>
  </div>
  <p class="command-menu-foot"><kbd>Enter</kbd> or <kbd>Tab</kbd> to insert · <kbd>Esc</kbd> to close</p>
</div>
```

The textarea gains these attributes, and keeps them only while the menu is open:

```html
<textarea class="input textarea composer-input" id="composer-input" …
          aria-autocomplete="list" aria-controls="command-listbox"
          aria-activedescendant="cmd-sessions"></textarea>
```

- **Pattern.** This is the combobox pattern with a **listbox**, because inserting a name is
  choosing one value. Focus never leaves the textarea, and the active option is
  `aria-activedescendant`.
  - HTML doesn't allow `role="combobox"` on a `<textarea>`, so the textarea keeps its native
    role. It carries `aria-autocomplete="list"`, `aria-controls`, and `aria-activedescendant`,
    which are all valid on a textbox.
  - The active option gets `aria-selected="true"` plus `data-active` (the inset focus ring and
    sunken fill). It's the same treatment as the model menu.
  - Remove the three attributes when the menu closes.
- **Rows.** Each row has two lines and is at least 44px tall.
  - Line 1: the name with its slash, in mono, then the source chip.
  - Line 2: the description (muted, truncated, full text in `title`), then `location` (muted
    mono, up to 16ch, and 8ch when the composer is under 480px wide, with `path` in `title`).
    Leave out whatever is missing.
  - **No description** (`description` is optional, and extension commands may leave it out):
    render only the name, the source chip, and the location if present. Don't render an empty
    `.command-option-desc` or placeholder text. The location stays in the right column under
    the chip, so line 2 is just the right-aligned location. With no location either, the row is
    a single line and still 44px tall. The description tier of filtering skips it.
- **Source chip.** A neutral `.chip` with no dot and no color: `ext` (extension), `prompt`,
  `skill`, `built-in` (a command Sova answers itself: `/compact`, `/rename`), or `playbook` (a
  playbook's row, §chat.playbooks/ways-in). It's a category, not a status, so it carries no hue and no dot.
- **Id.** Option ids are `cmd-` plus the name, with anything outside `[a-z0-9-]` replaced by
  `-`. Add a suffix if two names collide.
- **Head.** "Commands · {n}" is the visible count. It's `aria-hidden` because the announcement
  (below) says the same thing.
- **Size.** Height is capped at `min(320px, 40vh)`, and the list scrolls inside it (keep the
  active option in view with `block: "nearest"`). The foot is hidden under 768px.
- **Motion.** It fades in once.

## §chat.slash-commands/filtering-and-order — Filtering and order

The menu filters the commands it offers by the token and orders them in three tiers.

- **Query.** The query is the token without its `/`, matched case-insensitively against `name`
  of the commands the menu offers (§chat.slash-commands/commands-that-need-the-terminal-ui hides some).
- **Order.**
  1. Names that **start with** the query.
  2. Names that **contain** it.
  3. Names whose **description** contains it.

  Within each tier, sort by name. An empty query (just `/`) lists every command the menu offers by name.
- **Active option.** The first row becomes active whenever the results change.
- **Empty result.** Keep the menu open, drop the list, and show
  `<p class="command-menu-empty">0 commands match “/{query}”. Enter sends it as a message.</p>`.
  In touch mode (§chat.composer/behavior) the second sentence is dropped: Enter adds a line there,
  so the copy doesn't promise a send. While it's empty, `Enter` is **not** intercepted: it does
  what `Enter` does in the composer.

## §chat.slash-commands/keyboard-and-mouse — Keyboard and mouse

Keys and clicks move through the menu, insert a command or close the menu, while focus stays in the
textarea.

| Input | Does |
|---|---|
| `↓` / `↑` | Moves the active option, wrapping. It never moves the caret while the menu is open |
| `Enter` / `Tab` | Replaces the token with `/{name} ` (with a trailing space) and closes the menu. The caret lands after the space, so arguments come next. `Enter` doesn't send; the *next* `Enter` does what `Enter` does in the composer (§chat.composer/behavior) |
| `Esc` | Closes the menu and leaves the text unchanged. It doesn't blur the textarea or clear the draft |
| Typing | Keeps filtering. A space or a caret move out of the token closes the menu |
| `Shift+Enter` | Newline as usual. The newline ends the token, so the menu closes |
| Mouse down on a row | Inserts, the same as `Enter`. Use `mousedown` + `preventDefault()` so the textarea keeps focus. Hover makes a row active |

## §chat.slash-commands/commands-row — Commands row

The composer has no Commands button or row, and nothing else lists the slash commands as a tap
target: neither the composer's `plus` menu (§chat.composer/composer-flyout) nor the command palette
(`Ctrl/⌘+K`, §app/command-palette) lists a slash command. Typing `/` is the one way in, on a phone as anywhere, with all the
keyboard and touch behavior above.

## §chat.slash-commands/announcements — Announcements

In the composer's polite live region, announce "{n} commands available." when the menu opens,
and again when the count changes, at most once a second. When there are none, announce
"0 commands match."

## §chat.slash-commands/in-the-thread — In the thread

A sent command leaves a local "Ran" row instead of a user bubble, and a few bare commands are
answered by Sova itself and never sent.

- **Sending.** A command typed in the composer goes as the composer's `steer` with the text
  `/{name} {args}` (§chat.composer/behavior): idle, the server runs it exactly as a `prompt`;
  while streaming, pi runs it as it does a steered command.
- **No optimistic bubble.** When the first token is a known command, don't add the optimistic
  user bubble. The command isn't a message to the model, and a template or skill expands into
  different text. A `/word` sent before the chat has listed its commands goes at once and shows
  nothing until the list comes: then its "Ran" row if the chat knows it, else its bubble
  (§chat.transcript/send-while-starting).
- **Local row instead.** Append a local `.info-row`:

  ```html
  <div class="info-row" role="note">
    <span class="info-row-text"><span class="icon icon-sm" style="--icon: url(/icons/terminal.svg)" aria-hidden="true"></span>
      <span>Ran <code>/sessions</code></span></span>
  </div>
  ```

  Args go inside the `<code>` too, truncated at 60 characters.
- **What follows.** Everything after that arrives as normal events and items, and renders with
  what already exists:
  - **Prompt templates and skills** expand into a **user** message (the expanded text), then an
    assistant turn.
  - **Extension commands** may add `custom` entries, which render as **info rows** (or
    **unknown** rows with the Raw entry disclosure) — except the markers of Sova's modes, which
    render nothing (§chat.transcript/transcript-items). They may also send `ui_request`s (§app/extension-dialogs), or
    produce nothing visible.
  - **A persisted running row.** An extension command may also append a `custom` entry at the
    start of its run that the thread renders as a live, self-updating row for the run's
    duration, then append the result under the same id when the run settles; the result row
    replaces the running row in place, live and on reload. `/explain` does this (§chat/transcript report,
    "Explain rows"), and so does `/compact-handoff`, whose `compact-handoff-run` row reads
    "Writing a handoff note" while its background fork writes and is replaced by the run's result
    (§chat.slash-commands/compact-handoff-row). Unlike the "Ran" row, it is persisted: a reload
    mid-run shows it still running. A run whose background chat is gone (the server stopped it, or its process died for good) stays running until the session's next prompt or its next run of the same command (`/explain`, `/compact-handoff`), which settles it as Interrupted; a `/reload` alone never interrupts one (§chat.transcript/transcript-items, "Explain rows:
    interrupted"; §chat.slash-commands/compact-handoff-row, "Interrupted").
- **Reload.** The persisted entries render the same way. The local "Ran" row is local only and
  isn't restored.
- **Unknown commands.** A `/word` that isn't in the list is sent and rendered as an ordinary
  message, with the optimistic bubble.
- **Local commands.** A few commands Sova answers itself and never sends: a bare `/new`
  (below), and a bare `/agents` / `/subagents`, which opens the session pane (§app.subagents-pane/trigger).
  Those two are left out of the menu (§chat.slash-commands/commands-that-need-the-terminal-ui),
  and typed, Enter runs them here, clears the draft, and adds no row to the thread: the pane opening is
  the result. Once the whole text is a bare local command the menu closes, and Enter runs it
  when Enter would send (in touch mode it adds a line, and Send runs it) rather than inserting a match (`/new` would otherwise pick `btw:new`); a partial token like
  `/ne` still opens it. Anything with arguments belongs to the runtime and goes through
  untouched. **Bare `/tree` and bare `/timeline` (§chat/timeline)** both open the session pane on Timeline
  the same way — draft cleared, no row in the thread — `/tree` with **Inputs Only** on (your own
  messages, each able to rewind) and `/timeline` with it off. The runtime registers neither, so
  neither appears in the menu, and either one with arguments is an ordinary message.
- **`/clear`.** In the Overseer only (§app.overseer/identity-and-clear), bare `/clear` is a local
  command: it starts a fresh Overseer conversation. Anywhere else it's an ordinary message.
- **`/mode`.** In the Overseer only (§app.overseer/hosting), `/mode`, with or without arguments,
  is a local command that switches nothing: it clears the draft's text and says "The Overseer is
  always in normal mode." in a toast and to assistive technology. `mode` is not in its menu.
  Anywhere else Sova answers it, and `/align` and `/review` too (§chat.mode-menu/typed-commands).
- **`/rename`.** In any chat with a sessions-list row, `/rename {name}` renames that chat as your
  own rename (§app.session-list/session-titles) and is never sent. Only a whole message counts:
  everything after `/rename` is the name, as typed (quotes included; a line break counts as a
  space), and `/renamed` or a `/rename` later in a message is an ordinary message. The text clears,
  nothing is added to the thread and the agent isn't told: a running reply goes on untouched, it
  isn't steered or queued, and a resting chat stays resting. It needs nothing of the chat, so what
  holds Send doesn't hold it: it runs while the chat connects or reconnects, compacts, switches
  model, saves a turn or has its model turned off. A box you can't type in (a watched session, a
  baton you don't hold) takes none, and an archived chat has no message box. It ends as the row menu's Rename…
  does (§app.session-list/row-menu): the toast "Renamed to “{name}”.", with no Undo, and the
  sidebar row, the Agents board row and the chat's head show the name. Attached images stay in the
  box. A bare `/rename` opens the command palette on this chat's title field, as Rename this
  session does (§app.command-palette/picking): Enter saves, an empty title goes back to the first
  message's, Esc closes it. The menu lists it as "Rename this chat" with the `built-in` chip, and
  Sova's row hides any command or playbook of your own named `rename`: typed, Sova's always runs.
  - **Refused.** In a chat whose name Sova fixes (§app.session-list/fixed-names) it isn't listed;
    typed anyway, it isn't sent, its text clears, and a toast says that chat's refusal. A name over
    80 characters changes nothing, stays in the box and says "A title is at most 80 characters."; one
    with a control character the same way, saying "A title can't hold control characters.". A
    name that is already the chat's title changes nothing, clears the text and says "Already named
    “{name}”.". A rename that can't be saved says "Couldn't rename this session. {reason}" and the
    text stays. While an alignment card's picks wait in the box (§chat.alignment/card), it is part
    of that message, as every local command is.
- **`/new`.** Bare `/new` is a local command too, as in the TUI: it creates an empty session in
  the chat's folder, opens it with the composer focused, and archives the session it left (only
  once the new one exists). A session that isn't web-spawned, or whose subagents are working,
  stays unarchived: archiving closes the runtime. The runtime doesn't register it, so it isn't
  in the menu. With arguments or images it's an ordinary message. In a scratch session
  (§app.session-list/scratch), bare `/new` starts another scratch session in a fresh, empty folder
  of its own and opens it, and leaves the session it came from untouched: never archived, still in
  Scratch until you delete it. One session starts at a time in the page
  (§app.new-session-dialog/extension-tab): `/new` asked while another session is still starting or
  opening starts nothing and archives nothing, and toasts "Couldn't start a new session. Another
  session is still starting. Try again once it opens." (in a scratch session: "Couldn't start a new
  scratch session. …").

## §chat.slash-commands/compact-handoff — /compact-handoff

`/compact-handoff [focus]` compacts a session after the agent writes down what the summary would
lose, and puts that note back right after the summary. It is an extension command
(`pi-config/extensions/compact-handoff/`), so it is offered in the menu like any other and runs
the same in the TUI and in Sova; `/compact` is unchanged.

- **Refused while busy.** While a turn runs, a compaction runs, messages are queued or an earlier
  `/compact-handoff` is still under way (its note being written, or its compaction waiting), it
  does nothing and says why in a notification. A session with no conversation on disk yet has
  nothing to hand off and is refused the same way. So is a session with nothing to compact yet:
  everything since its last compaction still fits in the recent part a compaction keeps (pi's
  `compaction.keepRecentTokens`, 20,000 tokens unless set), so a compaction would have nothing to
  summarize. No fork starts, and the notification says nothing can be compacted yet.
- **The note is written in a background fork.** Otherwise it starts a background fork of the
  session (§chat.session-fork/background): a hidden child with the whole conversation, on the
  session's warm prompt cache, that may only read (files, search, read-only shell; no writes, no
  web). It is told the session is about to be compacted and to end its reply with a handoff note
  inside `<handoff>…</handoff>`, holding only what the summary would flatten: it is told the
  compaction already keeps a structured summary and the last turns, and not to restate them (no
  current state, task list, or ids and files the summary names anyway). The note keeps the user's
  corrections and exact wording where it matters, fine distinctions, why a tempting option was
  rejected, unverified claims and how to verify each, traps already met, and where an older
  summary is wrong; plus the focus text, if given. With nothing that qualifies it writes
  `Nothing beyond the summary.` Nothing of that turn is written into the session: no instruction, reply or tool call
  appears in the thread or in the model's context, only the run's row
  (§chat.slash-commands/compact-handoff-row). The fork runs this way in every host and on every
  provider; a Claude Code session whose CLI session is live and idle is resumed and forked there,
  otherwise its history is replayed and a notification says the fork starts without the cache. If
  the fork can't be started, the command says so in a notification and does nothing else; it
  never falls back to a turn in the session.
- **Then it compacts.** When the fork settles, the last non-empty `<handoff>` block of its final
  reply is the note. It is saved, then the session compacts with the focus as the summary's
  instructions, plus a line saying a handoff note is saved and comes back after the summary. The
  session ends with the summary and the note after it, and no trace of the handoff turn.
- **An empty note.** A note that is just `Nothing beyond the summary.` (trimmed, case and a
  final period ignored) is still saved, file and entry, and the session still compacts, but the
  compaction's instructions get no line about a note, and no note comes back after that
  compaction or any later one; being the newest entry on the branch, it also keeps an older
  note from coming back in its place.
- **Messages during the fork.** The session stays usable while the fork writes. When a prompt,
  a topic delivery or a scheduled run reaches it meanwhile, the note is still saved the moment the
  fork settles, and the compaction waits for the next idle moment (the session settled, nothing
  queued). A prompt that starts in the instant before the compaction begins still wins: the
  compaction waits for the next idle moment again. A reload of the session while the fork writes doesn't stop it: the reopened session picks the run up, saves the note when the fork settles and compacts at the next idle moment.
- **Cancel.** `/compact-handoff cancel` stops the fork (Esc and Stop don't reach it), or drops a
  compaction still waiting for an idle moment; the note, if already saved, stays saved. With
  nothing under way it says so.
- **No compaction** when the fork fails, is stopped, or its reply carries no block: a notification
  says so and nothing is saved. A compaction that fails says so in a notification, except one the
  user stopped; the note stays saved either way.
- **The fork's own files** (the session copy it forked and its own session) live in a run
  directory under `<agent dir>/compact-handoffs/.runs/`, deleted when the run ends; a failed run's
  is kept for diagnosis and swept after 24 hours.
- **Where the note lives.** `<agent dir>/compact-handoffs/<session id>.md` (directory 0700, file
  0600, replaced atomically, the newest run wins), headed with the session id, folder, time,
  leaf and focus; plus a copy in the session's hidden `compact-handoff` custom entry
  `{v: 1, path, note, at, leafId}`, which follows the branch, a fork and a clone. The extension
  writes both itself, on the machine running pi, so a sandboxed session (its agent dir is
  read-only to tools) and a remote one (its tools run on the far host) save the same way.
- **The note comes back after every compaction**, its own, a plain `/compact`, a threshold or an
  overflow one: the newest `compact-handoff` entry on the branch is added in full as a hidden
  message right after the summary, saying when it was written and where it is saved, to check it
  against the summary and to verify what it marks unverified before relying on it. A note
  from before the fork (written by a reply in the thread) whose reply is still in the kept part of
  the history gets only that preamble and the path. It starts no turn: idle, it is added at once
  and the session waits for the user; a compaction during a run adds it at that run's next turn
  boundary. A branch with no entry adds nothing.

## §chat.slash-commands/compact-handoff-row — The /compact-handoff row

A `/compact-handoff` run is a persisted running row (§chat.slash-commands/in-the-thread): the
extension appends a hidden `compact-handoff-run` custom entry `{v: 1, id, status, at, focus?,
path?, error?}` (never model context) when the fork starts, with `status: "running"`, and again
under the same `id` when it ends, with `saved` (and the note's `path`), `failed` (and the
reason), `cancelled` or `interrupted`. In Sova only the newest per id renders, on reload and
live (the result replaces the running row in place); in the TUI each entry draws its own line
where it was appended, as `/explain`'s do.

- **In Sova** it is an info row: running, "Writing a handoff note" with the focus, if any, and the
  live dot where the info icon sits; saved, "Handoff note saved" with its path; failed, "Handoff
  note failed" with a `.chip-error` "Failed" chip and the reason; cancelled, "Handoff cancelled";
  interrupted, "Handoff interrupted" with a `.chip-warn` "Interrupted" chip. The compaction that
  follows is its own row.
- **Interrupted.** A run whose fork's chat is gone before it settled (its process died for good, or was stopped) leaves its running entry as the newest. Opening the session writes nothing, so the row still reads running then; the session's next prompt, or its next `/compact-handoff`, appends the `interrupted` entry, which replaces it. A `/reload` of the session, its process's crash, or a server restart interrupts nothing: the fork keeps writing, the session watches it again when it opens, and the row settles when the fork finishes.

## §chat.slash-commands/btw — /btw: a side conversation

`/btw <question>` asks a side question without touching the conversation: the main thread's turn,
context and queue are untouched, and the answer is recorded in the session as a `btw-note`, which
the thread shows as a report row with the question and the answer (never model context of the
main thread). It is an extension command (`pi-config/extensions/btw/`), offered in every chat's
slash menu with its subcommands:

- **`/btw <question>`** continues the side thread, which by default starts from the main thread's
  conversation; `--save` is accepted and changes nothing in Sova (every answer is already a note).
  Bare `/btw` asks for the question in a dialog ("BTW", "Ask a side question…"); an empty or
  cancelled dialog asks nothing.
- **`/btw:tangent [question]`** is the same without the main thread's conversation; switching
  between a contextual thread and a tangent starts a new thread.
- **`/btw:new [question]`** starts a fresh contextual thread; **`/btw:clear`** ends the thread.
- **`/btw:inject [instructions]`** sends the whole thread (each question and answer) to the main
  thread as your message, after a confirmation, and ends the thread; **`/btw:summarize
  [instructions]`** sends a summary of it instead, confirming with the summary's text.
- **`/btw:model <provider> <model> <api> | clear`** and **`/btw:thinking <level> | clear`** set or
  clear the side thread's own model and thinking level (otherwise it uses the main thread's); bare,
  each says what is in effect. A change takes effect at the next question, which continues the
  same thread.

The thread is the session's: its answers on the active branch (since the last `/btw:new`,
`/btw:clear` or switch) are what the next question continues, after a reload or on another
device alike. A failed question says why in a notification and keeps the thread.

## §chat.slash-commands/btw-chat — /btw's side thread is a hidden chat

The side thread runs as a hidden chat in a process of its own, started by Sova's worker host
like any worker (§app.chat-processes/workers), never inside the main chat's process; its session
is kept out of every session list. It starts from the main thread's conversation (none for a
tangent) and the thread's earlier answers, with the read-only tools read, grep, find and ls only:
it reads and answers, and never runs a command or changes a file. It has no other extensions but
the sandbox's while that is On, the main thread's system prompt followed by the aside instructions,
and the /btw model and thinking level. While the main chat's sandbox is On, the side thread runs
inside it: it starts under the main chat's sandbox scope through the same one call a worker's start
goes through (§chat.sandbox/workers), and when that sandbox refuses or can give it no launch, /btw
doesn't start the thread and says why. With the main chat's sandbox Off or Subagents only, it starts
unconfined (it has no tool that writes or runs anything). The side thread follows the main chat's
sandbox, not only the state it started under: when the main chat's sandbox turns On, turns off (to
Off or Subagents only), or changes its enforcement while a side thread is kept, the thread is
restarted under the new state before its next answer (a switch between Off and Subagents only
alone doesn't restart it: it runs unconfined under both), seeded with the same side conversation so far, so nothing said in it
is lost and a thread started unconfined never answers from outside a sandbox turned On since. A
thread picked up again after a reload, whose starting state isn't known, is restarted the same way
when the main chat's sandbox is On. Its model calls are counted like any chat's,
under the main thread.

The chat is kept between questions, so a follow-up continues it, and it outlives a reload, a
crash or new code of the main chat: the reopened session picks the thread up again, and a
question it was answering then is still answered and recorded once. A new thread, a cleared
one, a switch between contextual and tangent, a model or thinking change, and navigating the
session tree stop it; the next question starts a new one from the thread as recorded. A change of
the main chat's sandbox restarts it (above).
`/btw:summarize` writes its summary in a second hidden chat with no tools and only the summary
instructions, stopped when it answers.

## §chat.slash-commands/commands-that-need-the-terminal-ui — Commands that need the terminal UI

Some extension commands open TUI-only interfaces, such as custom overlays and pickers. Sova
can't show those. When a command's `ui_request` has a kind §app/extension-dialogs doesn't support, or the server
reports the command needs the TUI (answer the request with `ui_response` `value: null` so the
command isn't left waiting), replace the "Ran" row with:

```html
<div class="info-row" role="note">
  <span class="info-row-text"><span class="icon icon-sm" style="--icon: url(/icons/attention.svg)" aria-hidden="true"></span>
    <span><code>/sessions</code> needs the terminal UI. Run it in pi in a terminal.</span></span>
</div>
```

Nothing in the contract says ahead of time which commands are TUI-only, so the client keeps
its own table of them: `palette`, `sessions`, `sessions-back`, `codefold`, `usage`,
`usage-refresh`, `working-count`, `websearch` (it opens a browser on the server
machine), and `subagents` and `agents` (each only opens the terminal's subagent monitor). These
never appear in the menu. `team`, and every `team:…` or `team-…` form, is hidden from the menu too, though it is
not TUI-only. Hiding is the menu's alone: the full list still decides whether a typed `/word`
is a command. Sending a TUI-only command typed in full with no arguments (`/sessions`) shows
the row above in place of "Ran" right away, without waiting on the server; a bare `/agents` or
`/subagents` still opens the session pane instead (§app.subagents-pane/trigger).

## §chat.slash-commands/tui-subagents-command — `/subagents` and `/agents` in the terminal

In pi's terminal UI, `/subagents` and its twin `/agents` open the subagent monitor, and that is
all they do: they have no subcommands and offer no argument completions, and any text after the
name is ignored — the monitor opens. Choosing a worker's model is the parent agent's job, through
`agent_models`, not a command's.

## §chat.slash-commands/tui-palette-commands — Commands in the terminal palette

pi's `Ctrl+P` palette lists the installed extensions' commands under **Extensions**, each with
**Run command** and **With arguments…**, both of which send the command. Skills and prompt
templates have no root in the palette: they start model work, so they are typed in the editor,
where the text can be read before it is sent.

## §chat.slash-commands/tokens — Tokens

The tokens the slash menu, its head, rows and source chip are drawn with.

- **Menu.** `--color-surface` with a `--color-border` edge, `--r-md`, `--shadow-2`, and
  `max-height: min(320px, 40vh)`. It sits `--space-3 + --space-1` above the composer's content,
  on `z-index: 5` inside the composer's own stacking context.
- **Head.** Eyebrow style (`--font-mono`, `--fs-micro`, `--ls-eyebrow`) in `--color-ink-muted`.
- **Rows.** `--control-md` minimum. Name in `--font-mono` / `--fs-mono` / `--color-ink`.
  Description `--fs-caption` in `--color-ink-muted`; location `--font-mono` in
  `--color-ink-muted`. Hover and active use `--color-sunken`, and active adds the
  `--focus-ring` inset.
- **Chip.** The neutral `.chip`: `--color-ink-2` on `--color-surface`, with a `--color-border`
  edge.

## §chat.slash-commands/contrast — Contrast

The slash menu's text and focus ring measured against their grounds, in dark and light.

| Pair | Dark | Light |
|---|---|---|
| Ink on surface or sunken (name) | 12.34 / 13.43 | 17.86 / 14.78 |
| Muted on surface or sunken (description, location) | 4.96 / 5.40 | 5.74 / 4.75 |
| Ink-2 on surface (chip) | 7.03 | 8.72 |
| Accent ring on sunken | 5.08 | 5.63 |

---

