# §chat/composer — Composer
> Part of the Sova design spec · [overview](../design/overview.md)

The composer is the form pinned to the foot of a chat where you write its next message, with Send,
Steer and Stop beside the textarea and the model indicator and mode switch in the foot below it.
In Focus (§chat.transcript/focus-view) it is hidden but kept, draft and all.

Owns: its markup, the textarea's keys and placeholder, a character typed outside a text field
(§chat.composer/type-anywhere), sending, steering and stopping, drafts, how big a message may be
(§chat.composer/message-limit), the disabled reasons, the waiting badge and its dialog, the `plus` button and its short menu, the
flyout that holds that menu and the model, login and sandbox panels, the sandbox shield, the worktrees control and its modal
(§chat.composer/worktrees-control), the @ menu's folder read,
and what the foot shows from a switch's first frame. Not here: the mode menu (§chat/mode-menu), the
model picker (§chat/model-menu), the slash menu (§chat/slash-commands), attaching images
(§chat.images/composer-attachments), dictation (§chat/voice), staged alignment answers
(§chat.alignment/card), shell mode, where a line runs as a command (§chat/shell-mode), the
Overseer's Quick Actions (§app.overseer/quick-actions), and a workspace's group composer
(§workspace/groups).

## §chat.composer/anatomy — Anatomy

The composer is one `<footer>` form holding the run status, staged answers, dictation strip and
pending attachments, then the reason strip, then the input row (mic, `plus` trigger, textarea, Send,
Stop), then the foot.

```html
<footer class="composer" data-drop="active|reject (only while dragging over it)">
  <!-- drag-over overlay; see §chat/images -->
  <div class="composer-drop" aria-hidden="true">
    <span class="icon" style="--icon: url(/icons/image.svg)"></span><span>Drop images to attach</span>
  </div>
  <form class="composer-inner" aria-label="Message the agent">
    <!-- the row's one live dot first, whenever anything works (a turn, Stopping, a rare state, a
         compaction, or ≥ 1 subagent working); then, while streaming only, the step's icon (shown
         in the narrow form only) and the words (shown in the wide form, visually hidden in the
         narrow one), §chat.transcript/streaming; Stopping and the rare states show their words in both -->
    <p class="run-status"><span class="live-dot" aria-hidden="true"></span><span class="run-status-state" title="Working · running bash"><span class="icon icon-sm run-status-narrow" style="--icon: url(/icons/wrench.svg)" aria-hidden="true"></span><span class="run-status-say">Working<span class="run-status-detail">· running bash</span></span></span></p>
    <!-- and, with workers: the subagents trigger, button.run-status-link, its ring meter and count
         and no dot of its own (§app/subagents-pane) -->
    <!-- and, when this chat tracks worktrees: the worktrees control, a branch icon, a state dot and
         "2 ready" or "3 worktrees", just left of the "N inputs" trigger, in that trigger's quiet
         link style; it opens the Worktrees modal (§chat.composer/worktrees-control) -->
    <!-- open alignments and option cards are not here: they are the waiting badge inside the
         message box, below (§chat.composer/waiting-badge) -->

    <!-- answers picked on an alignment card (recommendations ticked, options picked), staged for
         the next send (§chat.alignment/card); each question reads "rec" or its option's letter;
         a gathering transcript card's picks join them by its id, "cd_4 b"
         (§chat.transcript-cards/answering); omit when there are none -->
    <div class="align-picks" role="group" aria-label="Staged answers">
      <span class="icon icon-sm" style="--icon: url(/icons/check.svg)" aria-hidden="true"></span>
      <span class="align-picks-text">Answering: <span class="text-mono">al_3 q1 rec, q2 b; al_4 q2 rec</span></span>
      <button class="button button-icon button-ghost" type="button" aria-label="Clear Picks" title="Clear Picks">…close…</button>
    </div>

    <!-- dictation, while recording, transcribing or showing a dictation error; omit otherwise
         (§chat.voice/states) -->
    <div class="voice-strip" role="group" aria-label="Dictation">…Recording 0:07, the level, Cancel Recording…</div>

    <!-- pending attachments; omit the <ul> when there are none; see §chat/images -->
    <ul class="attachments" aria-label="Attachments">…</ul>

    <!-- the reason strip: why Send waits or can't send, just above the message box; empty, and not
         shown, when there is none; a reason for the ear only is visually hidden (§chat.composer/disabled-states) -->
    <div class="composer-reason composer-notice" id="composer-reason">…icon, reason, an action…</div>

    <div class="composer-row">
      <!-- the mic, first in the row; hidden when read only (§chat.voice/button) -->
      <button class="button button-icon button-ghost voice-button" type="button" aria-label="Dictate" title="Dictate">
        <span class="icon" style="--icon: url(/icons/mic.svg)" aria-hidden="true"></span>
      </button>
      <!-- the plus: opens the flyout on its short menu, right above itself (§chat.composer/composer-flyout) -->
      <button class="button button-icon button-ghost composer-menu-trigger" type="button" id="composer-menu-trigger"
              aria-label="More Actions" title="More Actions" aria-haspopup="menu" aria-controls="composer-flyout"
              aria-expanded="false">
        <span class="icon" style="--icon: url(/icons/plus.svg)" aria-hidden="true"></span>
      </button>
      <!-- the popover of the plus's menu and the model, login and sandbox panels -->
      <div class="model-menu composer-flyout" id="composer-flyout" popover="auto">…see "Composer flyout"…</div>
      <input class="visually-hidden" type="file" multiple tabindex="-1" aria-hidden="true"
             accept="image/png,image/jpeg,image/gif,image/webp">
      <label class="visually-hidden" for="composer-input">Message</label>   <!-- shell mode: "Shell command" -->
      <div class="composer-field">
        <!-- with a context reading, an open alignment or an option card: the waiting badge, at the
             box's left edge on its last line (§chat.composer/waiting-badge) -->
        <button class="waiting-badge" type="button" aria-haspopup="dialog" aria-label="…">…</button>
        <!-- in shell mode only (§chat.shell-mode/box): the marker, "!" or "!!", at the box's left;
             the box's edge in the caution tone, the placeholder "Run a command in {folder}…" -->
        <span class="composer-shell-marker" aria-hidden="true">!</span>
        <textarea class="input textarea composer-input" id="composer-input" rows="1"
                  placeholder="Enter sends" enterkeyhint="send"
                  aria-describedby="composer-reason"></textarea>   <!-- touch mode: no placeholder, enterkeyhint="enter" -->
      </div>
      <div class="composer-actions">
        <!-- Send; in shell mode it reads Run (§chat.shell-mode/box) -->
        <button class="button button-primary" type="submit">
          <span class="icon" style="--icon: url(/icons/arrow-right.svg)" aria-hidden="true"></span><span class="button-label">Send</span>
        </button>
        <!-- streaming only; last in the row, after the primary -->
        <button class="button button-destructive" type="button">
          <span class="icon" style="--icon: url(/icons/stop.svg)" aria-hidden="true"></span><span class="button-label">Stop</span>
        </button>
      </div>
    </div>

    <div class="composer-foot">
      <!-- chat sessions only: the model indicator, the flyout's second trigger -->
      <button class="composer-model" type="button" aria-haspopup="menu" aria-controls="composer-flyout"
              aria-expanded="false" title="zai/glm-5.3 · thinking high · Change model & thinking (Ctrl+P)"
              aria-label="zai/glm-5.3, thinking high — Change Model &amp; Thinking">
        <!-- the effort ring: a small 270° open ring, its arc filled to the level, a mark inside -->
        <svg class="effort-ring" data-level="high" aria-hidden="true">…track, arc, mark "H"…</svg>
        <span class="composer-model-id">glm-5.3</span>
      </button>
      <!-- a Claude Code model on a device with several Claude logins: the chat's login, the
           flyout's login trigger; see §app.claude-logins/active-login, /switch-login -->
      <button class="composer-login" type="button" aria-haspopup="menu" aria-controls="composer-flyout"
              aria-expanded="false" title="This chat runs on this Claude login: …" aria-label="Claude login: own@example.com">
        <span class="composer-login-avatar" aria-hidden="true">o</span>   <!-- round letter avatar -->
        <span class="composer-login-full" aria-hidden="true">own@example.com</span>  <!-- only at a composer 620px or wider -->
      </button>
      <!-- in shell mode only (§chat.shell-mode/box): the Shell mode chip, the terminal icon and its
           words in the caution tone -->
      <span class="chip chip-warn composer-shell-chip"><span class="icon icon-sm" style="--icon: url(/icons/terminal.svg)" aria-hidden="true"></span>Shell mode</span>
      <!-- chat sessions only: the mode switch, pushed to the right edge; see §chat/mode-menu -->
      <button class="button button-ghost mode-trigger" type="button" aria-haspopup="menu" …>…</button>
      <!-- the Overseer instead: no mode switch; Quick Actions in its slot, see below -->
    </div>
  </form>
</footer>
```

**The staged answers line** is 36px tall, with the composer's usual 8px gap under it. The empty space
between the status row's words and its own, and between its own and the message box, is 24px each, at
every screen size. Its `×` is a normal 44px button: its hover and pressed square is 44×44px, centred
on the `×`, level with the words. Its tap area is 44×44px too, but sits a little lower: from the end
of the status row's tap areas down to the message box, or to the next line where one sits between,
touching both and overlapping neither. Where the square's top reaches into the status row's tap
areas it is only paint and takes no taps.

In the Overseer only, the foot ends with the **Quick Actions** button instead of the mode switch,
which the Overseer doesn't have (§app.overseer/hosting). It opens the quick-action flyout
(§app.overseer/quick-actions). No other chat has it. A project overseer's foot, which has no
mode switch either, ends with its memory switch in that slot (§app.project-overseer/memory-switch).

```html
<div class="composer-foot">
  <button class="composer-model" …>…</button>
  <div class="composer-accessory">
    <button class="button button-ghost quick-actions-trigger" type="button" aria-haspopup="menu"
            aria-expanded="false" aria-label="Quick Actions" title="Quick actions · ask the Overseer">
      <span class="icon" style="--icon: url(/icons/command.svg)" aria-hidden="true"></span>
      <span class="action-menu-text">Quick Actions<span class="icon icon-sm" style="--icon: url(/icons/chevron-down.svg)" aria-hidden="true"></span></span>
    </button>
    <div class="model-menu action-menu" popover="auto">…one row per quick action…</div>
  </div>
</div>
```

It takes the mode switch's treatment: pushed to the right edge, the model indicator's scale (a
`--control-sm` row with a `--tap-min` target stretched over it by a `::after`), in the body face
at caption size, because its label is a name rather than a machine fact. It keeps its word at
every width; the model id is what shrinks. When the composer collapses, the foot keeps this
button in flow and drops the rest.

## §chat.composer/behavior — Behavior

How the textarea grows, which keys send, what Send, Steer and Stop do, where focus goes, how drafts
are kept, and what the foot and its model indicator show.

- **In a short window,** at most 560px high at any width (a phone on its side, or one whose open keyboard makes the window
  shorter), what has no room gives way and scrolls in place, in this order: the opened list of running commands
  (§chat.shell-mode/card); the draft, down to three lines, with the caret's line kept in sight; the
  attachments. So under any of these Send and the foot stay on screen, but for the
  opened list of commands in a window as low as 320px. The lines above the box (held notes, staged answers, notices) never
  shrink: several at once can still push the foot off. In a taller window none of this applies.
- **Auto-grow.** The textarea grows from 1 line (44px) up to `--composer-max` (40vh), or less in a short window (above), then
  scrolls. `field-sizing: content` handles it in Chromium. As a fallback, whenever the text changes set
  `style.height = "auto"` and then `style.height` to `scrollHeight` plus the box's own top and bottom
  borders, in px.
- **Keys.**
  - **Touch mode.** How the textarea was last pressed decides what `Enter` does. A `pointerdown`
    on it with `pointerType` "touch" turns touch mode on; a mouse or pen press turns it off.
    Focus by keyboard or by code leaves it as it was, and it starts off. There is no media query,
    no user-agent sniffing, no viewport width and no setting: a tap means an on-screen keyboard,
    whose Enter key is for lines, and the Send button is right there.
  - `Enter` sends, except in touch mode, where it inserts a newline and Send sends.
  - `Ctrl+Enter` / `⌘+Enter` sends in touch mode too, on every device. `Shift+Enter` always inserts a
    newline.
  - Neither of them sends, or runs in shell mode, while the key is held down and repeating. Nor for 500 ms after a
    card's view put text in the box (§chat.transcript-cards/view-api), and not before an `Enter` that was down then has
    come up. A choice on one of Sova's own cards holds nothing: `Enter` right after it sends.
  - Ignore `Enter` while `event.isComposing` (IME).
  - `enterkeyhint` is "enter" in touch mode and "send" otherwise.
  - **The key hint is in the placeholder** exactly when `Enter` sends (touch mode off): "Enter
    sends", and while streaming "Steer the current turn… Enter sends". In touch mode it's the
    short string alone (none / "Steer the current turn…"), swapped in place when the mode
    changes. A read-only composer keeps the short string. In shell mode the verb is Run: "Run a
    command in {folder}… Enter runs" (§chat.shell-mode/box).
  - **The placeholder fits its box.** One line, never wrapped, never scrolled sideways and never
    cut mid-glyph: the string and the textarea's own text width are measured whenever either
    changes, and the first of these that fits is the one shown, in this order — the whole string
    at the body size, the whole string at the caption size, the string without the key hint at
    the body size, that at the caption size, and last that string cut back to its last whole word
    plus an ellipsis at the caption size. **The key hint is what goes first**: it is the part a
    narrow box can spare, so a phone keeps "Steer the current turn…" whole and at full size
    instead of a shrunken or half-said line. Nothing under `--fs-caption` is used — a placeholder
    is a sentence, and `--fs-micro` is for labels and chips. A caption-size placeholder keeps the
    body line height, so it stays centred in the box.
  - Empty or whitespace-only text doesn't send, and Send is `aria-disabled` with no reason text,
    because the reason is obvious.
  - **`!` in the empty box** switches it to shell mode, where what you write runs as a command
    instead of going to the model (§chat.shell-mode/box).
- **Send.** Sends `{type:"steer"}`, as every message typed here does, whether or not a reply runs:
  idle, the server starts a turn with it exactly as with a prompt (the same checks, the same holds
  while a turn is starting or a compaction runs, the message marked as yours); busy, it is a steer,
  even when this pane hasn't seen the reply start yet (a quick second message). Only sends that are
  not typed here stay `{type:"prompt"}`, a follow-up mid-turn: a playbook (§chat/playbooks), a quick
  action, a review button and a card's confirm click. `/compact` is still Sova's own request, never a
  message. Clear the textarea only after the socket accepts the message.
  Show the user bubble optimistically and resume auto-follow. A command run from shell mode is no
  message: it never sends a steer or a prompt (§chat/shell-mode).
- **While streaming.** Send stays available and its label changes to `Steer`. Steers sent while
  the turn runs land together: each reaches the agent at its next step, in the order sent, each its
  own message, and the one reply after them answers them all (§chat.transcript/a-queued-message).
  The placeholder becomes "Steer the current turn…" (plus the key hint when Enter sends, see Keys).
  `Stop`
  (`.button-destructive`, outlined, never filled, one word so the button stays narrow) sends
  `{type:"abort"}`. Show it only while streaming, after Steer. A plain `Esc` in the composer
  stops too (§chat.composer/esc-stop).
- **After Stop.** The messages Stop takes back go into the composer ahead of what you typed, and
  the cursor goes to the end, scrolled into view, so your words stay in sight under long ones.
  The status reads "Stopping…" until the turn settles. Then the run status
  disappears, and an info row says "Stopped by you at `1:43 PM`." (the transcript's stamp: a
  12-hour clock, with the date in front on another day).
- **Focus.** Where focus and the on-screen keyboard go after a send, and why the mic never moves
  them: §chat.composer/focus.
- **Drafts** are never discarded. The draft survives disable/enable, reconnects, and errors, and
  it survives a reload too. Each session's draft lives in two places:
  - **In memory, per session path.** This is the authority within a tab, so switching sessions
    and coming back restores the draft at once.
  - **On the server, per session.** `PUT /api/sessions/draft { path, text, attachments? }` writes it
    to `~/.pi/agent/sova/drafts.json`, keyed by session id; whitespace-only text with no
    attachments deletes the entry.
    `GET /api/sessions/draft?path=…` returns it when the session is reopened, so a draft outlives
    a reload and follows you to your other browsers and devices.

  The stored draft is `{ text, attachments }`: pending images persist with the words, as
  `attachments: [{ path, name, mimeType, size }]`, at most 8 per session. Each is a file already
  uploaded into the session's attachments folder (§chat/images), so a reload restores the words and the
  images. A draft written in shell mode keeps its mode (`!` or `!!`) apart from its text, so it
  opens in shell mode again; a draft's text is only ever text, and only your page saves a mode
  (§chat.shell-mode/box). A draft is deleted only when it has neither text nor attachments. A send clears the
  draft in both places. A draft on a session nothing was ever sent in — images alone included — also keeps that session in the list (§app/session-list).
- **The foot** reads left to right: the model indicator, the Claude login, in shell mode the
  `Shell mode` chip (§chat.shell-mode/box), the disabled reason, then the mode switch
  (§chat/mode-menu) pushed to the right edge. It is a row of icons at every width: the effort ring,
  the login's avatar (§app.claude-logins/active-login), the sandbox shield and the mode icons
  (§chat.mode-menu/trigger). Where the composer is at least 620px wide, words come back beside the
  icons (the login's email, the modes' names); the icons never go. Under 480px the gaps between
  the foot's items narrow (from `--space-3` to `--space-2`), and an empty disabled reason takes no
  place. **The model's short name is the last thing to shrink**: where the row is still too tight
  once the gaps have narrowed, the mode switch's icons fold (§chat.mode-menu/trigger: the first
  mode icon, then "+N" for the rest), and only if that still doesn't fit does the name ellipsize,
  so a short name such as `Opus 5.5` reads whole at 320px. Both triggers stay at every width and
  shrink instead of widening the row: the mode switch drops its words before any icon and folds
  its icons before the name loses a letter. Every icon item keeps its complete wording as its accessible name and, on
  desktop, as its hover text.
- **Model indicator.** Chat sessions only. One item says what this turn will run, model and effort
  together: a small **effort ring**, then the model's short name, and no caret. Clicking it opens the flyout
  on its **model panel**, anchored above itself, which holds exactly those two controls (§chat/images).
  - **The effort ring** is the waiting badge's 270° open ring (§chat.composer/waiting-badge), much
    smaller (about 17px). Its arc fills on one seven-step scale for every model, whatever its
    ladder: off, minimal, low, medium, high, xhigh, max, off an empty ring and max the full arc.
    It is drawn in quiet ink, never the accent, with a mark in the middle: off none (the empty
    ring), minimal a dot, low `L`, medium `M`, high `H`, xhigh `X`, max a bolt (Sova's own SVG,
    not a star). The ring is omitted when the model's ladder has one level or none, exactly as
    the flyout's group is (a model with no effort choice shows no ring); until the model catalog
    brings that ladder, a known level other than "off" shows its ring.
  - **The name** is the model's existing short name: its Claude catalog name (`Opus 5.5`), a
    Fireworks model's name (§app.fireworks-provider/names), else its id without provider, date or `claude-` prefix (`gpt-6.1-sol`), cut with an ellipsis only
    when the foot is still too tight after its gaps narrow and the mode icons fold (**The foot**,
    above). The backend
    or provider name is not shown, and no provider icon is drawn, here or anywhere.
  - While a switch is pending it shows the **target** with a `.live-dot`, the model's and the
    level's each before their own value (the level's before the ring, the model's before the name); with no model yet it reads "Choose model". Its
    accessible name and desktop hover text are the complete wording: the full `provider/id` (a Fireworks
    model's name in the accessible name), the
    thinking level and what a click does. It carries `aria-haspopup="menu"`,
  `aria-controls="composer-flyout"` and an `aria-expanded` that is true only while the flyout is
  open **and anchored to it** — clicking it again closes it; the "+" button opens its own panel instead. The
  name is the indicator's one part that shrinks, and the foot's last: a long one ellipsizes rather
  than pushing the mode switch out, once the mode icons have folded; the ring never shrinks.
  While the composer is disabled it still shows the model and is `aria-disabled` with a dead
  click, like the flyout's own rows. It stays at every width, because it's the only place the
  model is on screen.

## §chat.composer/esc-stop — Esc stops the reply

A plain `Esc` (no Shift, Ctrl, Alt or ⌘) in the composer does what pressing Stop does whenever
Stop is on screen and usable: during a reply and during a compaction. Stop's hover text says so,
`Stop · Esc in the composer`; its accessible name stays "Stop".

- **Esc keeps its other jobs first.** A dictation that is recording or starting takes it and only
  cancels (§chat.voice/states). In shell mode it never stops the reply (§chat.shell-mode/box): in
  the empty `!` or `!!` box it leaves shell mode for a message box, and with a command typed it does
  nothing, so the reply keeps running. An open `/` or `@` menu takes it and only closes. An IME
  composition keeps it (`isComposing`, or Safari's composition-ending key, keyCode 229). An open
  popover that `Esc` closes, such as the composer flyout or a mode menu, takes it. A card that
  opens on hover is not one: `Esc` stops the reply. Of those cards only a reply's timing card
  stays open; the sidebar's hover peek closes, as it does on every `Esc`.
- **Never right after another Esc.** An `Esc` less than 500 ms after the previous `Esc` anywhere
  on the page does nothing here, whatever that one did: the press that closed a menu, the command
  palette, the model picker, a pane or a dictation, and a quick second press to be sure, never stop
  the reply. A held `Esc` counts as just pressed until it is released, and its repeats never stop.
- **Otherwise nothing** where Stop is missing (nothing runs, a read-only box) or `aria-disabled`
  (already stopping, the socket isn't open). Once per press: after it Stop is `aria-disabled`
  until the turn settles.
- **Everything after is Stop's.** The run status reads "Stopping…", the queued messages come back
  to the composer as on every Stop (your queued steers, then your queued follow-ups, ahead of what
  you typed), the transcript notes the stop, and the chat announces it as it does for Stop. Nothing
  else comes back: the reply's text stays in the transcript only.
- **Focus stays in the composer.** Only the composer acts on `Esc`; the page only notes when each
  `Esc` was pressed, for the rule above. Nowhere else, the group composer included, does `Esc`
  stop a reply.

## §chat.composer/focus — Focus after a send

- Focus returns to the textarea after Send, Steer, or Stop pressed with a mouse or pen, and after
  an `Enter` or `Ctrl+Enter` / `⌘+Enter` send. After one pressed by touch it returns only if the
  textarea had focus when the press began and the on-screen keyboard was up (up and down as in
  §chat.voice/button); otherwise nothing is refocused, a textarea still focused with the keyboard
  down loses focus, and a keyboard that was down stays down. The message is sent either way.
- **The same rule holds for every other button that sends a message on your behalf:** a Quick
  Actions pick (judged from the press on the Quick Actions button, a menu opened by keyboard
  counting as `Enter`, §app.overseer/quick-actions), an alignment card's Go With Recommendations
  and Review Plan / Review Implementation, a send from the Overseer's Ideas panel, Send Playbook
  and Regenerate.
- An alignment card's Begin (§chat.alignment/card) sends on your behalf too, and follows the
  same rule.
- Rewind and a tour's Ask About This Step still put focus in the textarea: they leave text there
  to edit and send nothing.
- The mic never moves focus: its press keeps the textarea's focus and selection, and dictated text
  lands at the caret (§chat.voice/insertion) as part of the draft.

## §chat.composer/type-anywhere — Typing anywhere starts a message

When focus isn't in a text field and you type a character, the message box you can see takes focus
and the character goes into it at the box's caret: where the caret was when you last left the box,
which is the end of the draft unless you had clicked inside the text. Nothing is sent: the draft
keeps the character like any typing (§chat.composer/behavior, Drafts), and typing continues in the
box. The browser types the character itself, so an accent key's composition, the `@` file menu and
Undo treat it exactly as a character typed in the box. So does shell mode: a `!` that lands in an
empty box that has shell mode enters it, as one typed in the box would (§chat.shell-mode/box). It
is always on: there is no switch.

- **A character** is any key that types one: a letter, a digit, punctuation, Shift for capitals and
  symbols, an Option (Mac) or AltGr character (`@`, `€`), and an accent key, whose character comes
  out in the box (´ then e gives é). A held key goes on repeating into the box. Outside a text
  field, an Option character whose key is an app key's Alt chord is not one: by default Option with
  O, N, D, M, W, comma or a digit 1–8 runs that app key (§app.keyboard/navigation) and types
  nothing. In a text field it types its character (§app.keyboard/table).
- **Keys that keep their jobs.** Space, Enter, Tab, Esc, the arrows, Page Up/Down, Home/End,
  Backspace and Delete; every Ctrl or ⌘ chord (Ctrl/⌘+C still copies), Ctrl+Alt with a letter or a
  digit included (an AltGr character, which Windows reports as Ctrl+Alt, still types); plain Alt
  on Windows and Linux; and the app's own keys (§app.keyboard/table), as the person's keyboard set
  has them: by default `/` session search, `?` Keyboard Shortcuts, `Alt+G` with the key after it (a page, §app.keyboard/navigation); and any plain key the
  person binds to an action in Settings → Keyboard. A key that starts or completes a sequence
  never types. So `/` from outside the box never starts a slash command: click in the box first. Every letter
  starts a message by default, `j`, `k` and `g` included, until the person binds one to an action.
- **Which box.** The open chat's, the Overseer's or a project overseer's. In a workspace, the
  focused pane's box, or the group box (§workspace.groups/the-group-composer) while Send to All is
  on (§workspace.groups/keyboard).
- **In Focus.** With Focus on (§chat.transcript/focus-view), a character turns Focus off and lands
  in the box, which comes back with its draft and caret as they were.
- **The box takes it while it can't send yet** (§chat.composer/disabled-states): connecting,
  reconnecting, a model switch, a compaction, an archived chat, and while a reply runs, where the
  message becomes a steer as usual.
- **When nothing moves.** The key does what it did before, and no message starts:
  - while a dialog, a sheet, a menu or the command palette is open, wherever focus is (the Context
    tab's sheet and the landing popovers count, even after a click on an empty part of them; a
    tooltip doesn't), or while focus is in a select, a menu or a list that jumps to the item you
    type (the mode menu, the model menu, the folder picker);
  - while Session details covers the box: in a window under 1280 wide, where it is a drawer over
    the chat or fills the screen (§app.subagents-pane/shell-a-third-column). Focus stays as it
    was; close the panel or click the box to write. From 1280 up it sits beside the chat, and the
    character goes to the box;
  - while the box can't take typing (the session is open in the TUI, an earlier Overseer
    conversation, a baton you don't hold); in a workspace whose focused pane is read-only, nothing
    goes to another pane instead;
  - before the chat's saved draft has loaded, so a character typed right after opening a chat can't
    replace it;
  - on a page with no message box (projects, settings, insights, organizations);
  - during an input method's composition;
  - when a part of the page already used the key: with focus inside a diff, `n` and `p` move between
    changes (right after a diff card opens, focus is on its toggle, outside the diff, so `n` starts
    a message);
  - inside an extension's frame, whose keys the page never sees.

  A button or a link with focus doesn't stop it, since neither uses letter keys. Text highlighted in
  the conversation doesn't either: the highlight clears, as a click would.
- **Any real keyboard.** It follows key presses, not the device: a laptop's, a desktop's, or a
  tablet's attached keyboard (an iPad with a Magic Keyboard) all start a message. An on-screen
  keyboard is unchanged: it types only into a field that already has focus.
- **Listed.** The Keyboard Shortcuts sheet has its row (§app.command-palette/shortcut-sheet): "A
  character", "Starts typing in the chat's message box, from outside a text field."
- **Screen readers.** In reading mode, a screen reader keeps its single-letter keys (h, k, b…): it
  takes them before the page sees them. The move into the box is a real focus move, announced as
  the message box.

## §chat.composer/disabled-states — Disabled states

While the composer can't send (the session is open in a TUI, the chat is reconnecting after its
socket dropped, a model switch is pending, or a new chat's context file or skill flip is saving),
the reason goes in `.composer-reason` and the
control is disabled. The reason is one line, per
the skill's copy ladder. It is a slim strip just above the message box (`.composer-notice`, keeping
the id `aria-describedby` points at), inside the composer and as wide as it, never in the foot's row
beside the model name, at every width (checked at 390 px and 1440 px); with no reason there is no
strip. An action's button (`Open Accounts`) never rises above the top of its strip, so right under
the status row it stays clear of that row's tap areas (§chat.transcript/streaming); a one-line
strip with an action is 28px tall. Every reason the composer shows goes there, the rows below and
its other notes alike (compacting, an upload, a shell-mode refusal, which wraps, a message too big to send,
§chat.composer/message-limit); one that is for assistive technology
only stays visually hidden. While the chat is reconnecting, the reason there is
for assistive technology only (visually hidden): what the eye reads is the note floating over the
transcript's end (§chat.transcript/instant-open), so nothing is added to the composer. A chat
closed for being quiet while its tab is open is none of these: its tab holds no socket, Send and
the controls work and wake it, and from then on they work as the "Chat connecting or starting" row
says. A new session, or any chat this tab is opening for the first time, is none of these either:
until its first `hello`, Send and the controls work the same way, and what they ask waits for the
chat (§chat.transcript/send-while-starting).
A peer session whose host is Read only or Display may be wrong (§mesh.compatibility/states) is not
one of the rows below: a notice takes the composer's place, Stop included
(§mesh.compatibility/read-only).

| Condition | Textarea | Buttons | Reason (with icon) |
|---|---|---|---|
| Session is live in a TUI | `disabled` | Send hidden | `attention` — "Read only while this session is open in the TUI." |
| Chat connecting or starting (a new session or a chat this tab opens, on its first connect; a chat this tab woke; until this connection's `hello`) | enabled (typing is fine) | Send and the model, thinking, mode, sandbox and login controls work: a message shows at once as `Sending…` and what each asks goes to the chat in the order asked; Stop is `aria-disabled` until the socket is open, then takes a waiting message back (§chat.transcript/send-while-starting) | none in the composer; the "Connecting to chat…" note floats over the transcript (§chat.transcript/instant-open) |
| Chat socket dropped, or its chat failed to start for now (until the next `hello`) | enabled | Send `aria-disabled` until the `hello`, Stop until the socket is open | `clock` — "Reconnecting. Your draft is kept." (hidden; shown as the floating note) |
| New chat whose setup card has a flip made here whose save hasn't settled (before its first message; §chat.context-approval/at-once) | enabled (typing and the draft kept) | Send `aria-disabled` until the server has answered every such save and a read of the card started after the answer has come back, or the save fails or times out (then its items go back as they were); a New item never holds it (§chat.context-approval/held-send) | `clock` — "Saving…" |
| No account works here (this computer's chat, not over a running turn; §app.claude-logins/setup-card) | enabled (the typed text stays) | Send does nothing; the setup card stands above the message box, scrolling inside itself when the window is short | "Connect an account, then send this. Your message stays here." |
| A chat on a Claude model while another account works, with no Claude Code here, or Claude Code known not signed in (§app.claude-logins/setup-card) | enabled | an `Open Accounts` action (Settings → Accounts → Claude); no card | "Claude Code isn't installed here, so Claude models can't answer. Pick another model, or add Claude Code in Settings → Accounts." · "Claude isn't signed in here, so Claude models can't answer. Pick another model, or sign in in Settings → Accounts." |
| Model switch pending (§chat/model-menu) | enabled | Send `aria-disabled` until `{type:"model"}` or an error | `clock` — "Switching model…" |
| A chat on an Antigravity model on this computer while Settings → Experimental's Antigravity (Google) switch is off (§app.antigravity-provider/switch) | enabled | Send `aria-disabled`; the model picker stays usable | `attention` — "Antigravity is off. Turn it on in Settings → Experimental, or pick another model for this chat.", once the chat has messages "Antigravity is off. Turn it on in Settings → Experimental to send in this chat, or start a new chat on another model." |
| Session is archived (§chat.transcript/instant-open, "An archived chat"; no socket is held) | not shown: a bar with the reason and one primary `Unarchive` (undo icon) takes its place; no message box, attachments or controls (the draft is kept and comes back on Unarchive) | only `Unarchive` | `archive` — "This session is archived. Unarchive it to send." |
| Server `error` with `code:"busy"` (the session reopens read only) | `disabled` | Send hidden | `attention` — "Read only while this session is open in the TUI." |

The mic (§chat.voice/button) follows the textarea, not Send: it is hidden when the session is live
in a TUI, and works in every other row above, because dictating is typing. On its own it is
`aria-disabled` only where the browser can't record (not a secure context, or no microphone API),
with that reason in its `title` rather than in `.composer-reason`.

The first connect's "Connecting to chat…" note (the socket's first connect, the chat starting, or
the session's list not here yet) fades in after a short delay, about 300 ms, so a quick switch never
flashes it; under reduced motion it appears after the same delay without the fade. "Reconnecting"
and every other reason show at once, and their controls are disabled from the first frame; on a
first connect the controls work from the first frame.

Send is enabled by typed text, an attachment, **or answers picked on an alignment card or a
gathering transcript card alone** (§chat.alignment/card, §chat.transcript-cards/answering): with
picks and no text it sends just their lines. With picks staged, a
typed local command (`/new`, `/tree`, `/agents`…) is sent as text after them, not run.

In shell mode (§chat.shell-mode/box) Send reads Run and follows the rows above. Only a typed command
enables it: an attachment or staged picks alone don't, because a command never carries them. A
command already running in this chat doesn't disable it: several run at once
(§chat.shell-mode/running). A Run the chat refuses shows the reason in `.composer-reason` with the
draft kept, and so do a Run with no open connection, and a Run pressed before the chat's `hello`
("Not connected yet. Run it again once the chat connects."): unlike a message, a command never
waits for the chat. A refusal takes the strip above the message box like every reason, wrapping
onto more lines when it is long. While a Run waits for the chat's answer, Run is
`aria-disabled` (§chat.shell-mode/box).

Use `aria-disabled="true"` rather than `disabled` on buttons whose reason matters. That keeps them
focusable, so the reason (tied to them with `aria-describedby="composer-reason"`) gets read. The
click handler checks the state and does nothing. The textarea takes a real `disabled` only in the
read-only live case.

## §chat.composer/message-limit — A message too big to send

One message may carry at most 16 MiB (16,777,216 bytes): the message as it goes to the chat, its
text and every attached image together, measured as the UTF-8 bytes of the whole frame. The limit
is one number, the same on every road into a chat (§app.access/other-roads) and for what the server
holds while a chat starts (§chat.transcript/send-while-starting).

- **The composer stops it.** Send or Steer on a message over the limit sends nothing: no
  `Sending…` row, nothing held for the chat, nothing kept for a later page. The text and its
  attachments stay in the composer as they were, and "That message is too big to send (over 16 MB).
  It's still in the composer." shows in the strip above the message box
  (§chat.composer/disabled-states) and is read out. Send stays usable: a smaller message sends, and
  the next Send clears the sentence. A `/compact` whose instructions are over the limit is stopped
  the same way. A Run in shell mode over it sends nothing, keeps the command in the box and shows
  the same sentence as its refusal (§chat.shell-mode/box). An answer to an extension's dialog over
  it sends nothing, the dialog stays open with it, and "That answer is too big to send (over 16 MB).
  The dialog is still open." is shown as a toast and read out. Whatever else the chat's socket would
  carry over the limit, it doesn't send.
- **The page never sends one over the limit.** The composer measures exactly what the chat's socket
  writes (the JSON frame, in UTF-8) against the same constant the server holds, so on every runtime
  no message from this page reaches a server over the limit.
- **Where the server says it was too big, the message comes back.** A server that closes the
  chat's socket with 1009 for a message over the limit (Sova's own listeners, on Bun or Node, and the
  dial-out stream server that carries a chat on a linked computer) has every message that connection carried and the chat
  hasn't acknowledged leave the thread instead of staying as `Sending…`, its text back in the
  composer, and the same sentence shown. One the chat has acknowledged never comes back, so nothing
  goes twice. This holds after the connection's `hello` too. Nothing sends it again on its own. The
  chat reconnects once on the usual backoff, and a close for size never starts a run of reconnects.
  The starting chat's hold that is full (§chat.transcript/send-while-starting) answers with a
  refusal instead of a close, and that one comes back on every runtime, Bun included.
- **A refusal naming one message gives back that message alone.** When the server refuses one
  message by its id (a starting chat's hold that is full, §chat.transcript/send-while-starting), only
  that message comes back to the composer; the others that connection sent go on.

## §chat.composer/composer-flyout — Composer flyout

Everything you do to a session that isn't typing starts at one ghost `plus` button in
`.composer-row`, right after the mic (§chat.voice/button). It replaced the two icon buttons that used to sit there (Attach Images and
Commands) and took the model trigger and the session's own facts out of the head (§chat/transcript): the
composer is where the session is acted on, and the head is for reading.

**The `plus` button opens a short menu right above itself**, the flyout's **plus** panel, in any
chat (a watched one included) and at every width, a bottom sheet on a phone. It holds the four of Sova's own
things you do to a chat that have no button of their own, and they act on the chat the button
belongs to, even in a workspace whose focused pane is another: **Attach images** first, then
**Playbooks**, a divider, then **Hide tool calls** and **Hide thinking**. After them come the rows
extensions add, each extension's under its own title (§app.extensions/plus-menu). Everything else you can
run lives in the command palette, which only `Ctrl/⌘+K` opens (§app.command-palette/opening) and
which still lists these four among its actions (§app.command-palette/rows); undoing the last turn
is the Timeline's Rewind (§chat.timeline/rewind). In the Lookbook's boxes (§chat.design-mode/chat-with,
§chat.design-mode/setup-card) the same `plus` opens this menu with **Attach images** alone. The button is the menu's trigger:
`aria-haspopup="menu"`, `aria-controls="composer-flyout"`, and `aria-expanded` true while the
flyout is open on this panel; clicking it again closes it. Its `aria-label` and its `title` are
both "More Actions", with no key: the menu has none (§app.keyboard/hover-text).

```html
<!-- the "plus" panel: what the plus opens, in the same popover -->
<div class="model-menu-list composer-flyout-list composer-flyout-plus" role="menu" aria-label="More actions">
  <div class="popover-item composer-flyout-item" role="menuitem" tabindex="0">
    <span class="icon icon-sm" style="--icon: url(/icons/attach.svg)" aria-hidden="true"></span>
    <span class="composer-flyout-label">Attach images</span>
  </div>
  <!-- off: the reason under the label, and the row's description -->
  <div class="popover-item composer-flyout-item popover-item-detail" role="menuitem" tabindex="-1"
       aria-disabled="true" aria-describedby="composer-flyout-playbooks-desc">
    <span class="icon icon-sm" style="--icon: url(/icons/file.svg)" aria-hidden="true"></span>
    <span class="popover-item-text">
      <span class="popover-item-label">Playbooks</span>
      <span class="popover-item-desc" id="composer-flyout-playbooks-desc">Read only while this session is open in the TUI.</span>
    </span>
  </div>
  <div class="popover-sep" role="separator"></div>
  <div class="popover-item composer-flyout-item" role="menuitemcheckbox" tabindex="-1" aria-checked="false">
    <span class="icon icon-sm popover-item-check" style="--icon: url(/icons/check.svg)" aria-hidden="true"></span>
    <span class="composer-flyout-label">Hide tool calls</span>
  </div>
  <div class="popover-item composer-flyout-item" role="menuitemcheckbox" tabindex="-1" aria-checked="false">…Hide thinking…</div>
</div>
```

**One popover, up to four triggers and five panels.** The `plus` opens the **plus** panel. The sandbox shield (§chat.composer/sandbox-shield)
opens the **sandbox** panel: the Sandbox group alone, its one place. The model indicator in `.composer-foot` (§chat/composer) opens the **model**
panel — the Model row and this model's Thinking ladder, the two things the indicator is the label
for, under a one-line summary at its top that spells the choice out in full: "{model} · {backend} ·
{effort}" (the model's Claude catalog name, a Fireworks model's name, else its id without the provider; its provider; the level; the effort part left out when the model
has no effort choice; the target while a switch is pending). The summary describes the panel's
menu (`aria-describedby`). The Model row opens the §chat/model-menu **picker** as a third panel, which comes back to the model
panel it was opened from. Where the Claude login label is shown (§app.claude-logins/active-login),
it is a fourth trigger and opens the fifth panel, **login** (§app.claude-logins/switch-login). Each trigger anchors the popover above **itself**: the math is the same,
measured on whichever element opened it, and closing returns focus there. The composer holds the
flyout's handle (`show(panel, anchor)` · `close()` · `open` · `anchor`, handed over once on
mount), so the indicator can toggle the menu it opened and mirror its state in `aria-expanded`.

The model row and the ladder live in the panel the indicator names, not in the command palette (its
Switch model only opens this panel, §app.command-palette/picking):
one control, one way in, and the thing that says what the session runs is the thing that changes
it.

```html
<!-- the flyout, empty until a trigger opens one of its panels -->
<div class="model-menu composer-flyout" id="composer-flyout" popover="auto"
     style="--menu-bottom: 72px; --menu-left: 388px">…</div>

<!-- the "model" panel: what the model indicator opens, in the same popover -->
<p class="composer-flyout-summary" id="composer-flyout-summary">glm-5.3 · zai · high</p>
<div class="composer-flyout-list" role="menu" aria-label="Model and thinking" aria-describedby="composer-flyout-summary">
  <div class="mode-option composer-flyout-item" role="menuitem" id="composer-flyout-model" tabindex="0"
       aria-haspopup="true" title="zai/glm-5.3">
    <span class="icon icon-sm composer-flyout-icon" style="--icon: url(/icons/worker.svg)" aria-hidden="true"></span>
    <span class="composer-flyout-label">Model</span>
    <span class="composer-flyout-value">glm-5.3</span>
    <span class="composer-flyout-meta">zai</span>
    <span class="icon icon-sm composer-flyout-chevron" style="--icon: url(/icons/chevron-right.svg)" aria-hidden="true"></span>
  </div>

  <div class="composer-flyout-sep" role="separator"></div>
  <div class="model-menu-group" role="group" aria-labelledby="composer-flyout-thinking">
    <div class="list-group-label" id="composer-flyout-thinking">Thinking</div>
    <div class="mode-option composer-flyout-item" role="menuitemradio" id="composer-flyout-thinking-high"
         tabindex="-1" aria-checked="true">
      <span class="icon icon-sm mode-option-check" style="--icon: url(/icons/check.svg)" aria-hidden="true"></span>
      <svg class="effort-ring" data-level="high" aria-hidden="true">…</svg>
      <span class="composer-flyout-label">high</span>
    </div>
    …one row per level…
  </div>
</div>
```

- **Mechanism.** A native `[popover="auto"]` in the model menu's shell (`.model-menu`), so it's in
  the top layer, no `.pane` clips it, and a click outside or `Esc` closes it for free. It's
  **anchored above** whatever opened it, because the composer is pinned to the bottom: on open,
  measure that element and set `--menu-bottom: {innerHeight − rect.top + 4}px` and `--menu-left:
  {rect.left}px`, moved left only as far as keeps the popover 4px inside the window (the sandbox
  shield sits at the right end; the `plus` at the left keeps the menu right above it). A resize re-anchors it; it closes only when the anchor isn't laid out anymore.
  Under 768px it's the same bottom sheet the model menu is.
- **Panels.** Up to five, one popover: **plus** (the `plus`'s short menu), **model** (the indicator's),
  the §chat/model-menu **picker**, which the Model row opens on its Providers step and a `Back` button above its search field returns
  from — to the model panel, which is the only way in (on a provider's step, `Back` first returns to Providers); and **login**, the login label's, where it
  is shown; and **sandbox**, the shield's, where it is shown. Only the panel in front is rendered, so it
  is also the whole keyboard order. One popover means no nested light-dismiss to reason about, and
  `Esc` always means "close the flyout".
- **Keyboard.** `↑`/`↓` move and wrap, `Home`/`End` jump, `Enter`/`Space` activate, `Esc` closes
  and returns focus to the trigger that opened it (the `plus`, for its menu), and tabbing out closes it (`focusout` outside
  the menu). Rows carry real focus with a roving `tabindex`, so they draw the standard
  `:focus-visible` ring. Opening a panel — including arriving back from the picker — focuses its
  first row that isn't disabled. **`Ctrl+P` / `⌘P`** opens the flyout straight on the picker (and
  closes it if the picker is already in front), with `preventDefault()` so print never fires. It's
  bound in chat sessions only; watch sessions print as usual.
- **Rows.** The panels' rows; §design.copy-deck/composer-flyout is the inventory. Attach images,
  Playbooks, Hide tool calls and Hide thinking are the plus panel's, Model and Thinking the model
  panel's, the Sandbox group the sandbox panel's.
  - **Attach images** opens the composer's file picker (§chat.images/composer-attachments) within
    the same click or key press, before anything else runs, since a phone's browser opens a picker
    only from the tap that asked for it, then closes the flyout with focus on the `plus`, not the
    message box, whose keyboard would cover the picker on a phone.
  - **Playbooks** closes the flyout and opens the Playbooks dialog (§chat.playbooks/entry-point),
    whose close without sending gives focus back to the `plus`.
  - **While the chat can't take input** (a watched or TUI-live session, connecting, reconnecting)
    Attach images and Playbooks stay in the menu, `aria-disabled` with a dead click, the composer's
    own reason (§chat.composer/disabled-states) shown under the label and named as the row's
    description; Playbooks in a chat no Sova chat holds, where the composer gives no reason, says
    "Only a chat open in Sova can send a playbook." The reasons are the palette's for the same rows
    (§app.command-palette/disabled). Opening the menu then focuses Hide tool calls, its first row
    that isn't disabled.
  - **Hide tool calls** and **Hide thinking** are `menuitemcheckbox` rows, checked while this
    chat's tool calls or thinking are hidden; picking one flips it and ticks in place, and the
    flyout stays open, so the tick is the feedback. They are a view preference this browser keeps
    per session, so they are never disabled, a read-only chat included. They are the same switches as the
    palette's Hide and Show rows and their keys (§app.command-palette/picking).
  - **Model** is the model panel's first row: the current id in mono with its provider, and a
    chevron (in an Antigravity chat with messages, whose model is kept, neither the chevron nor
    `aria-haspopup`: the row still opens to show the picker's reason, which is also its accessible
    description through `aria-describedby`, §chat.model-menu/states). It's the picker's trigger: `aria-haspopup="true"`, and while a switch is pending it's `aria-busy` with a
    `.live-dot` before the target id, and `aria-disabled` (§chat/model-menu "Pending"). Choosing applies
    immediately, closes the flyout, and focus returns to the textarea.
  - **Thinking** follows the Model row on the same panel: one `menuitemradio` per level of the **current model's** `thinkingLevels`,
    in ladder order, checked on the active one, each with that level's effort ring beside its name
    (the same ring and mark as the model indicator's). **The whole group is hidden when the model has
    one level or isn't in the model list yet** — a ladder with one rung is not a choice. Picking
    sends `{type:"set_thinking"}`; the checked state follows the server's `{type:"thinking"}`
    echo, never the click, because the server clamps to what the model supports. The flyout stays
    open so that echo is visible, including when it lands on a different level than the one
    picked. While the agent is running or the composer is blocked, every row is `aria-disabled`
    with the reason in `title`.
  - **Sandbox** sets this session's sandbox state (§chat.sandbox/states): a group labelled
    "Sandbox" of three `menuitemradio` rows, **Off**, **Subagents only** and **On**, checked on
    the state the session reports, never on the click, like the Thinking group, in the shield's panel only. Present only when
    the session's runtime has the sandbox extension's `/sandbox` command; otherwise the group is
    absent. A click on an unchecked row sends `POST /api/sandbox?path=` with `{state, on}`
    (`on` true only for On, so a host whose server predates the three states still understands
    it); the flyout stays open, the clicked row is `aria-busy` with a live dot and the three rows
    are disabled until the answer arrives. The group stays enabled while the agent runs, since a
    change reaches only the next tool call and later workers, and is `aria-disabled` only while
    the composer is (then its reason line is the composer's reason line and the rows have no
    `title`). Otherwise each row's `title` says what it confines and from when
    (§design.copy-deck/sandbox). The extension's own status line comes back as a toast and is
    announced. A refusal leaves the state as it was and toasts why. A host whose answer carries
    no state (an older server) reads as On or Subagents only from its `on`; asked for Off, it
    lands on Subagents only and the toast says that host has no Off.
  - **No Session info row.** The session's facts and spend live in the session pane
    (§app.subagents-pane/tabs), which the head's Session details button opens on Session and the
    pane head's token chip switches to Usage; the flyout has no modal of its own for them.
- **Changing the model re-reads the ladder.** The server re-clamps on a model switch and sends
  `{type:"thinking"}` again, so the group re-renders for the new model: switching from a model at
  `low` to one whose ladder is `off · high · max` shows those three, checked wherever the server
  put it.
- **Refusals.** A `{type:"error"}` while a thinking change is pending ends the pending state and
  shows a `.banner-error` in the transcript's banner slot, exactly like a refused model switch
  (§chat.model-menu/errors). The level on screen never changes on a refusal.

## §chat.composer/memory-status — Memory in the run-status row

The run-status row says what the chat's memory is doing, from the chat's `memory_status`
messages (§chat.memory/status); a chat that never got one has memory off and the row says nothing
about it.

- **Updating.** While a turn waits for the newest summaries (`updating`, at most 20 s), the turn's
  words read "Updating memory…" as a rare state does (after "Stopping…", a compaction's or a retry's
  words, before a provider wait's).
- **Preparing.** While memory is being prepared in a chat with history (`preparing`), the row
  carries "Preparing memory: 120 of 480 messages" (digits, the server's counts), idle or not, so
  the row shows for it alone. Short of room it ends in an ellipsis, with the whole text in its
  tooltip.
- **A problem.** A status with a `problem` shows the problem's sentence in the row in place of the
  preparing words, led by "Memory: " unless it already starts with "Memory", as a button that opens
  Settings → Memory.
- **Ready** shows nothing: merges written in the background never reach the row. `off` clears it.

## §chat.composer/sandbox-shield — Sandbox shield

While this chat's runtime has the sandbox extension, the composer foot shows a shield at its
right end, just before the mode switch, in every state (§chat.sandbox/states). It is a control:
a button that opens the flyout on its **sandbox** panel, anchored above the shield, holding the
Sandbox group (§chat.composer/composer-flyout). It is the one place to set the sandbox: the
`plus`'s menu and the command palette have no Sandbox rows. Clicking it again, or
`Esc`, closes it, and focus returns to the shield.

```html
<button type="button" class="composer-sandbox composer-sandbox-warn" aria-haspopup="menu"
        aria-controls="composer-flyout" aria-expanded="false"
        title="Sandbox on · workspace-write · partial enforcement (…)">
  <span class="icon icon-sm" style="--icon: url(/icons/shield-on.svg)" aria-hidden="true"></span>
  <span aria-hidden="true">Partial</span>
  <span class="visually-hidden">Sandbox on · workspace-write · partial enforcement (…)</span>
</button>
```

- **Glyph.** Its shape names the state, so the state never rests on hue alone. Each is a mask
  over `currentColor`, the same footprint as the old shield:

  | State | Icon | Look |
  |---|---|---|
  | On | `shield-on` | a heavy rim and a filled core |
  | Subagents only | `shield-partial` | the same rim, the core filled on its left half |
  | Off | `shield-off` | a thin dashed outline, no core, in `--color-ink-muted`: a faint ghost, still a button |

- **On's tone and word** follow the session's enforcement:

  | Enforcement | Class | Look |
  |---|---|---|
  | `full` | `composer-sandbox-ok` | the glyph in `--color-ink-2`, no word |
  | `partial` | `composer-sandbox-warn` | warning color, the word "Partial" |
  | `unavailable` | `composer-sandbox-error` | error color, the word "Unavailable" |
  | `unavailable` with reason `starting` (turning on, §chat.sandbox/states) | `composer-sandbox-warn` | warning color, the word "Turning on…", never the error look; its status line reads "Sandbox turning on…" |
  | anything else, e.g. a remote session | `composer-sandbox-warn` | warning color, the word "Not enforced" |

  Subagents only is `composer-sandbox-ok` and Off `composer-sandbox-off`, each with no word.
- **Name.** `title` and the visually hidden text are the extension's own status line, the one
  `/sandbox` prints in a terminal ("Sandbox on · workspace-write · full enforcement", "Sandbox off
  · workers unconfined"). `aria-expanded` is true while the flyout is open on its panel.
- **Target.** At least 44px wide (`--tap-min`), the glyph centred in it, and 44px tall: the
  button is the caption row's `--control-sm` high and an invisible extension above and below
  makes up the rest, as on the login indicator. The hover and open background fill the button.
- **Disabled** (`aria-disabled`, it opens nothing) while the composer is disabled. **Hidden** when
  the runtime has no sandbox extension, and when the composer is collapsed.
- **Source.** The server sends `{type:"sandbox", on, state, enforcement, status}` after the hello,
  after a rewind and on every `sandbox` entry, and only when the runtime has the `/sandbox`
  command. Until this visit's socket has said, the shield is the known one
  (§chat.composer/known-on-switch); the `commands` list after a hello settles it: without the
  `/sandbox` command there is no shield and no Sandbox group, and with it the `sandbox` message
  does.
- **Transcript.** Sova's transcript renders the `sandbox` entry as nothing: the shield and the
  toast are the web's only sandbox signals.

## §chat.composer/tokens — Tokens

The tokens the composer's ground, textarea, Send, Stop, reason and model indicator are drawn with.
Composer ground is `--color-surface` with a top border in `--color-border`, and padding
`--space-3` on top, `--space-4` at the sides and, under the foot, `--space-1` plus
`env(safe-area-inset-bottom)`, in a chat and in the group composer alike: the 44px tap areas of a
chat's foot then end exactly at the page's bottom edge, or at the top of the inset. An archived chat's
bar, which has no foot, keeps `--space-3` plus the inset at the bottom. The textarea uses
`.input`: 44px min, `--r-md`, `--color-border-strong` border, and an accent focus border. Its block padding is what's
left of `--control-md` after one body line (`--fs-body` × `--lh-body`) and the two borders as
drawn (the 1.5px stroke snaps down to 1px), split evenly, so an empty or one-line box is exactly
44px with its text centred at every text size; each added line grows it by one line height. Empty,
it stays one line — a placeholder wider than the box steps down and drops its key hint before it
is cut (§chat.composer/behavior), and it is never wrapped, so a turn starting never makes the
composer taller. A placeholder at the caption size keeps the body line height, so it stays centred
in the 44px box instead of riding up with a smaller line box. Send is
`.button-primary` (`--color-accent` / `--color-on-accent`). Stop is `.button-destructive`
(`--status-error` border and label, `--status-error-bg` on hover). The reason is `--fs-caption` in
`--color-ink-2`. The model indicator borrows the pair the foot uses — the name `--fs-mono` in `--color-ink-2`, everything else
`--fs-caption` in `--color-ink-muted` — with a `--color-sunken` fill on hover and while open, and
a `--tap-min` target stretched over a `--control-sm` row by a `::after`. Its effort ring is about
17px square: the track in `--color-border-strong`, the filled arc and the middle mark in
`--color-ink-2`, never `--color-accent`; the same ring sits beside each level of the flyout's
Thinking ladder and on the profile cards (§chat.profiles/picker). The login's avatar is a soft
chip about 17px tall, with no outline: a pale `--color-sunken` fill, `--r-full` (a circle for
one letter, a pill for two or three letters or a number), its text `--fs-micro` semibold in
`--color-ink-2`. While the login button is hovered or open, when the button itself takes the
`--color-sunken` fill, the chip takes the `--color-border` fill so it stays visible. The model panel's summary line is
`--fs-caption` in `--color-ink-2`, one line, ellipsized. The foot's gap is `--space-3`, `--space-2`
under 480px.
`.composer-inner` is centred at `--measure` plus `--space-9`, the transcript column's width, so it
widens with the column on desktop (§chat/transcript "Column width"). The slash menu spans it, and the model
menu keeps its own 360px cap.

## §chat.composer/accessibility — Accessibility

The composer has a real label, measured contrast, a named mic button and a Stop that reads as the
smaller, secondary action.

- **Label.** The textarea has a real (visually hidden) `<label>`, `Shell command` in shell mode.
  The placeholder is never the label.
- **Contrast.** On-accent on accent (Send) is 5.61 (dark) and 6.81 (light). The control border
  (border-strong on surface) is 3.47 and 3.61, clearing 3:1. Error on surface (Stop) is 5.42
  and 6.01.
- **Mic.** An icon-only 44×44 button named by `aria-label` ("Dictate", "Stop Recording" while
  recording, "Transcribing" while busy). Its states read from the end state — the accent fill, the
  stop glyph and the strip's word "Recording" — never from the live dot alone, and each is
  announced through the polite region (§chat.voice/states).
- **Stop placement.** It sits to the right of Steer, last in the row, with an `--space-2` gap. One
  word plus the square glyph makes it narrower than the primary it follows, so the destructive
  action reads as the smaller, secondary one. It's the only time the two appear together.

---

## §chat.composer/file-index-deadline — The @ menu's folder read has a time limit

Reading the folder for the @ menu has a 6-second budget, and a read that runs out answers as too slow
or as a partial list, never as a whole or empty one.

The @ menu lists the session folder's files from `GET /api/files?cwd=…` (`server/files.ts`). One
request spends one budget of 6 seconds on every stat, git call and directory read. When the budget
runs out:

- before there is any file to show (the folder's own stat, a git listing that never answered, or a
  walk that had read nothing), the answer is 504, "Reading this folder took too long — try the
  menu again", never a listing and never an empty one;
- when a walk of a folder outside git already has files, the answer is those files marked partial
  (`truncated`), never presented as the whole folder.

Neither answer is cached. A listing is cached for 30 seconds only when it was read within the
budget, and a read that finishes after the budget ran out never reaches the cache, so the next
open reads the folder again.

## §chat.composer/known-on-switch — Known from the first frame on a switch

Opening a chat, by a switch or after a reload, shows its model and thinking level, its mode,
whether a turn is running, its sandbox shield (§chat.composer/sandbox-shield) and its Claude login
(§app.claude-logins/active-login) from the view's first frame, never a placeholder that a known
value then replaces, and never a shield or login that blinks out and back. Each fact comes from the
first of these that knows it:

1. **This visit's socket**, once it has said (the hello, a `model`, `thinking`, `mode`, `sandbox`
   or `claude_login` message, a turn's start or end). What it says wins for the rest of the visit.
   A hello doesn't clear the shield or the login: the shield is settled by the `commands` list
   that follows it (no `/sandbox` command: none; else the `sandbox` message), the login by the
   `claude_login` message; from an older server or peer that sends none after a hello, the
   remembered login stays until about 2 seconds pass with no further message, then none shows.
2. **The newer of two remembered sources**: the session list's row and what this tab last saw of
   the session. The tab remembers each chat's model, thinking level, mode, running state, sandbox
   and Claude login in memory only (gone on reload), updated whenever its socket says one; a
   sandbox or login the socket said there is none of is remembered too, as known none. A
   remembered login carries no waiting pick (the pick lives in the server's memory; the row's own
   login says it). A remembered value written after the list was last fetched wins; otherwise the
   list's row does. The row carries the model, whether a turn is running (`busy`, or its activity
   reads working) and, for a chat this server holds open, the chat's own model, thinking level and
   mode, and, once its socket messages have been built, its sandbox and Claude login as they said
   them, null for none (`SessionSummary.chat`, read from memory with no file reads). That field is
   absent for a chat the server doesn't hold, and from older servers and peers, and its sandbox and
   login are absent until known; the composer then goes by the rest alone.

The placeholders ("Choose model", "Mode") show only when none of them knows. A known thinking level
shows before the model catalog has brought the model's ladder, unless it is "off" (a one-level
ladder's only level), so it doesn't pop in with the catalog; once the ladder is known the model
indicator's rule for omitting the effort ring applies. A remembered mode
says nothing about when a switch applies: until the socket's `mode` message the trigger makes no
"applies after this turn" promise and the menu shows neither the mid-turn nor the can't-switch
banner. A remembered running turn shows as one (Steer, Stop, the run status, and the sidebar's
Busy mark stays on), but until the socket is open Stop is `aria-disabled` and can't stop it, and on a reconnect Send is
`aria-disabled` too, until the chat's `hello`, with the "Reconnecting. Your draft is kept." reason,
so nothing goes into a closed socket or a chat still starting; on a first connect Send works and
what it sends waits for the chat as `Sending…` (§chat.transcript/send-while-starting), and once
the socket is open Stop takes that back. It counts as no turn starting (no list refresh). Answering an alignment card, "Switching model…" and the other pending states still
wait for the socket's own word.

## §chat.composer/waiting-badge — What's waiting on you, inside the message box

One small badge inside the message box, at its left edge and centred on the last text line, says
what in this chat waits for your answer: its open alignments (§chat/alignment), but never a card of
differences, which is optional (§chat.alignment/session-mark), its open option
cards, and the cards of an extension that wait for your answer; its arc says how full the chat's context window is. With one line it is centred on that line, beside the text; as the message grows to more
lines it stays on the bottom one, next to Send, and never rides up with the first. It replaces
the alignment chip and the Overseer's open-cards chip that used to sit in the
run-status row, and it adds no row: the run-status row keeps only its other parts, and the box
keeps its height. The text, typed or placeholder, starts right of the badge on every line, so a
wrapped message reads as one column beside it, at the 390px phone width too.

```html
<div class="composer-field" data-waiting="">
  <button type="button" class="waiting-badge" aria-haspopup="dialog"
          aria-label="Context: 40% used, as of the last reply · 3 questions open in 2 alignments, 1 card waiting — show what's waiting">
    <svg viewBox="-20 -22 40 42" aria-hidden="true">
      <circle r="14" class="waiting-badge-track" stroke-dasharray="65.97 87.96" transform="rotate(135)" />
      <circle r="14" class="waiting-badge-progress" stroke-dasharray="26.39 87.96" transform="rotate(135)" />   <!-- the context arc: 40% of the ring -->
      <text class="waiting-badge-count" y="5">3</text>
      <circle class="waiting-badge-dot" cx="-3" cy="17" r="2" /><circle class="waiting-badge-dot" cx="3" cy="17" r="2" />
      <text class="waiting-badge-cards" y="-9">I</text>
    </svg>
  </button>
  <textarea class="input textarea composer-input" …></textarea>
</div>
```

- **Its size.** The glyph draws 30px wide and about 31px tall, so its number and numeral read at
  a glance; it still sits on the bottom text line and never makes the box taller.
- **The ring.** A 270° arc open at the bottom: its track in the border colour (stroke 2.6 units), and over it in
  muted ink, the pair the sidebar row's sigil also draws, the chat's **context arc**: the share of its context window the last reply left filled,
  the reading the session head's gauge shows (§chat/context-window: the open chat's live fill),
  in the warn tone from 80% and the error tone from 95%, the head's own steps. With no context
  reading (the window unknown, no reply yet, or just compacted) it draws the track alone. The
  share of questions decided is no longer on the badge; each alignment's meter in the dialog says
  it (§chat.composer/waiting-dialog).
- **The middle number** is the open (undecided) questions of those alignments, bold (weight
  700) at 14 units, 11.5 units for two digits; above 99 it reads "99+" at 9.2 units. Its
  baseline sits at 0.36 × its size below the centre.
- **The dots** under it are one per open alignment, radius 2 units, centred, 6 units apart (closer together past
  6, so they stay within the ring's width).
- **The numeral on top**, in the accent, in a serif (Georgia, bold, 12.5 units) with a surface-coloured halo so it
  reads over the ring, counts the open option cards: I, II, III, IV, then V+
  for 5 or more; it is left out at 0. An option card is any open offer card of the session
  (§chat.offers/card), whatever offer the project declared, and in the Overseer's chat any of its
  open cards (§app.overseer/confirm). An extension's card that is open and takes an answer counts with them
  while it is a Needs You item (§chat.transcript-cards/answering), so one whose extension is off doesn't. It never depends on which offer a card is: there are no
  per-offer icons.
- **Only option cards.** With option cards and no open alignment it shows the track, the context
  arc and the numeral: no number, no dots.
- **Nothing waiting.** On every chat with a context reading, also when nothing waits on you, when
  alignment is off, and on the read-only view of a chat open in a TUI, the badge is there: the ring
  and the context arc alone, no number, no dots, no numeral; a press opens the dialog, which says
  nothing is waiting in this chat.
- **Nothing undecided.** With open alignments whose questions are all decided (or which have none)
  and no option card, the badge fades: its track and dots in muted ink at low opacity, and no
  number (never a "0"); the context arc stays at full strength in its muted ink, a step above the
  faded track, as the one reading a faded badge still carries, and an arc in the warn or
  error tone keeps that tone. Hover and focus bring it back to full strength. It still opens the
  dialog. With no context reading, no open alignment and no option card
  it is not there, and the text starts at the box's own padding again.
- **Its name.** The accessible name, and its hover text (the name without " — show what's
  waiting"), say the context and the counts in words: "Context: {n}% used, as of the last reply · {q} questions open in {n} alignments, {c}
  cards waiting — show what's waiting" ({n}% as the head words it, "<1%" under 1%; the context
  part left out with no reading; 1: "question", "alignment", "card"; parts with nothing in them
  are left out, "1 card waiting — show what's waiting"; faded: "All questions decided in 1
  alignment — show what's waiting", or "1 alignment open — show what's waiting" when it has no
  questions; nothing waiting: the context part alone, "Context: {n}% used, as of the last reply —
  show what's waiting", and with no reading either, "Nothing waiting — show what's waiting"). It is a button with a 44px target, never inside the textarea's own text; the ring is
  `aria-hidden`.
- **Clicking it** opens the Waiting on you dialog (§chat.composer/waiting-dialog).
- The counts follow the transcript as it streams, as the alignment counts do, the option
  cards follow the session's cards as Sova reads them, and the arc follows the chat's context
  reading as the head's gauge does.

## §chat.composer/waiting-dialog — The Waiting on you dialog

The badge (§chat.composer/waiting-badge) opens a centred dialog, "Waiting on you · {n}" where `n`
counts its items, with a close button (x), over a backdrop. Escape, a click on the backdrop and
the close button close it, and focus goes back to the badge. Below 768px it is the design
system's bottom sheet, and it fits a 390×844 screen, its list scrolling inside it.

It holds three groups, each a list of bordered cards, and leaves out a group with nothing in it:

- **Option cards.** Each open option card shows its title, its note under it, and its buttons,
  which act exactly as the card in the chat does (§chat.offers/card, §chat.offers/buttons): the
  same choice is sent for the same card, a button with a `confirm` asks its question first
  (Cancel, then its label again), and a card that is busy or can't be acted on here shows its
  buttons disabled. A card with rows (§chat.offers/card, Rows) shows its rows, each with its
  label, its owner link when it has one, and its own buttons, and its `all` button with its
  confirm; a press answers that row of the card in the chat. A press answers the card in the chat; it never makes a second card. Each also
  has **Show in Chat**, which closes the dialog and jumps to the card. In the Overseer's chat its
  open cards are listed instead, by id and title, with Show in Chat only.
- **Extension cards.** Each extension's card in this chat that waits for your answer shows its title and "From
  {extension title}", with **Show in Chat** only, which closes the dialog and jumps to the card. The dialog never
  answers one. They stand after the option cards, newest first.
- **Alignments.** Each open alignment, but never a card of differences (§chat.alignment/session-mark),
  shows its title, a meter "{decided}/{total}" of its live
  questions decided, the topic of its next open question ("Next: {topic}"; "All decided" when
  none is open), and only **Show in Chat**, which closes the dialog and jumps to the alignment's
  newest card (§chat.alignment/chip). The dialog never answers an alignment and never draws a
  second copy of its card.

Option cards come first, newest first, then extension cards; alignments last, in the order the chip's menu listed them, those
with an open question first, each group the last touched first. While the dialog is open its
counts and cards follow the chat; once nothing is left in it, it says "Nothing is waiting on you
in this chat." with the close button. Opened from a badge that shows only the context arc (nothing
waits), it says the same from the start: "Nothing is waiting on you in this chat.", with the close
button. With no item its title has no count: "Waiting on you".

## §chat.composer/worktrees-control — The worktrees control and its modal

When the chat tracks at least one worktree that isn't dropped (§chat/worktrees), the composer's
run-status row has a **worktrees control** just left of the "N inputs" trigger, in the same quiet
link style. It shows a branch icon, a dot and the one most useful fact with its count, the first
that holds:
- "1 needs you" / "{n} need you" (warn dot): a decision waiting for the user (behaviour differs, a
  question raised, can't tell whose failure, out of tries, a fix that needs your OK, drafts changed;
  §app.merge-queue/needs-user), or a request waiting for you to review it (§app.merge-queue/requests);
- "1 needs a fix" / "{n} need a fix" (error dot): back with the chat, approved and waiting for a
  fix, or paused by Stop (its chat fixes it; nothing for the user to press), or a branch whose
  head's dry run failed on its own change (one failing on the target too counts as needs you);
- "1 waiting for the merge thread" (no dot): a Can't tell whose failure the merge thread is still
  ruling on, before it reaches the user (§app.merge-queue/needs-user); its row reads **Waiting for
  the merge thread** with Remove from Queue only, never Ready with Land;
- "{n} ready" (success dot), counting only rows that read Ready to land
  (§chat.worktrees/ready-to-land); a Not marked done row never counts;
- "{n} done" (success dot), counting rows that read Done, where the queue doesn't serve the
  repository: never counted as ready;
- "1 checking" (a dry run running counts as checking);
- "{n} queued" (an approval whose dry run comes first counts as queued);
- "{n} landed" with the double check (`check-double`, in the success colour) in place of the branch
  icon and no dot, only when every worktree it shows has landed: each reads Landed, Merged or Landed · cleaned up,
  the branches the session row's landed mark counts (§app.session-list/content-rules "Row line
  3"); "1 landed" for one; its accessible name and hover say it, then the window's summary in
  brackets when that says more ("Worktrees: 3 landed (1 landed · 1 merged · 1 cleaned up)"; one:
  "Worktrees: 1 landed");
- "{n} worktrees" (no dot), a chat with some branches landed and the rest in no state above
  included: it never leads with what has landed while work is still open.

A chat with no worktrees has no control. At a narrow width the control shows the number alone, and
its words stay in its accessible name ("Worktrees: 2 ready · 1 queued"). It is a button with
`aria-haspopup="dialog"` and `aria-expanded`. Enter or a click opens the modal, and Escape closes it
and returns focus to the control (with the Land menu or a Land confirmation (§chat.composer/land-confirm) open,
Escape closes that first).

**The Worktrees modal** is titled "Worktrees", with the chat's title and a summary under it ("2 ready
· 1 queued · 1 landed"), and the header's ✕, which closes it. When every row has landed, as the
control counts it, the summary is the double check and "{n} landed" alone ("✓✓ 11 landed", Merged
and cleaned-up rows counted with them); a chat with any row not landed keeps its summary state by
state. The body explains nothing about Land;
while a served row's queue is paused, one line says so, naming its project (one line for each paused
project), with its why, and that Land still takes the approval. Then comes one row per worktree
(dropped ones left out), the branches in the merge queue first, in the order they will land
(§chat.merge-queue/land-order), then the rows that read Ready to land, in the order they would land
after those already in line, the order Land All queues them in (the one its chat marked done first
goes first, then the order the chat tracks them in), then the rest in the order the chat tracks
them. A row shows:
- first, the title of the chat that owns the branch (§app.merge-queue/owner), a link to that chat,
  then the branch in small mono, then an "archived" tag when that chat is archived (a row whose
  chat isn't known leads with its branch); that line names no worktree folder and the row carries no
  "Chat" label;
- on the line under it, the branch's place line, which unfolds to its folder
  (§chat.worktrees/place);
- on the line under that, its state, in the one vocabulary the pane and the Merge Queue view also use: **Ready to land** (with its
  short commit) · **Not marked done** (neutral: its code facts hold but its chat hasn't marked it
  done) · **Done** (where the queue doesn't serve the repository: its chat marked it done) ·
  **Uncommitted** ("{n} files not committed", and to commit it in its chat) · **No
  commits yet** · **Queued · 2nd** (with "starts in ~N min · takes ~N min"; read in land order, "Queued" with its
  place line, "Lands 2nd · after feat/a", ending in its order's mark, "Strict order", "Strict order ·
  In order · 2 of 3" or "Any order · 3 together"; behind a strict branch holding the line, "starts once {branch}
  lands or you remove it" in place of the estimate, §chat.merge-queue/land-order) · **Checking** ·
  **Conflict** · **Behaviour differs** (the target's side, the branch's side, the question and the
  proposal) · **Can't tell whose failure** (the check that failed on
  the merge and on the target alone) · **Needs you** (the question and its choices) · **Out of
  tries** · **Drafts changed** · **Approved · waiting for a fix** · **Back with the chat** ("try
  {n} of 3", its reason, the chat's answer, and **See Why**) · **Waiting for the merge thread** (a
  fix waiting for the thread to come back and check it, or a Can't tell whose failure it is still
  ruling on: Remove from Queue only) · **Paused: you stopped the chat** ·
  **Landing specs** · **Conflicts with
  {target}** · **In progress** · **Stale** (each with the readiness reason,
  §chat.worktrees/readiness) · a setup branch's dry run state for its head, with its why, the
  explainer's sentence and its **What's a dry run?** link: **Needs a dry run** · **Approved · dry run
  first** · **Dry run running** · **Dry run passed** · **Dry run failed** · **Dry run stopped** ·
  **Dry run couldn't run** (§app.merge-queue/dry-runs) · **No reading** · **Drafts to land** ("Code landed · 2 spec drafts not
  landed") · **Landed** ("as {sha}", "· not pushed" when it wasn't, and every note, named by its
  writer: "Merge thread: …", "You: …", "Flaky: …") · **Landed · cleaned up** · **Merged** · **Removed**.
  **Ready to land** only when the branch truly is (§chat.worktrees/ready-to-land), and only Ready to
  land (or, with no queue, Done) is green; no branch reads Ready to merge, Waiting for your OK or Blocked: one its chat hasn't marked
  reads Not marked done, or its readiness when its code facts don't hold, and doesn't count in "{n}
  ready" (in a served repository it keeps Land). One its chat marked done at its head never reads In
  progress or Not marked done: while something real holds it, it reads **Marked done · can't land
  yet: {reason}** (warning tone; "… 2 uncommitted files"), or **Marked done · checking its docs**
  while Sova tries its drafts, and doesn't count in "{n} ready" (§chat.worktrees/ready-to-land). **Landed** only while nothing is left
  (§chat.worktrees/nothing-left), however old the landing: a catch-up merge on top doesn't change it,
  and a real new commit ends it and brings back the branch's own reading with Land. A landed entry with
  no reading of the branch (the Overseer's rows) stays Landed; with real newer commits it keeps its "{n}
  newer commit not included" line, and Land where the queue serves the repository. With no queue entry to speak for it, a
  branch with nothing left reads Merged, or No commits yet when it never had a commit of its own
  (§chat.worktrees/merged-state), an inherited one included, by the session list's last reading;
- on a live row (ready, uncommitted, in the queue or waiting), its commits ahead of the target's
  head, lines added and removed, and when the branch last changed (its head commit's committer
  date, relative to now: "2h ago", "yesterday", "3d ago", then the day, "Nov 2", after a week; the
  full date and time as its hover and for a screen reader): "3 commits · +40 −2 · 2d ago"; landed,
  merged and removed rows show none of these, the date included;
- on a row of real work that no queue entry speaks for (Ready to land, Done, Landing specs, Marked
  done · can't land yet, Marked done · checking its docs, Not marked done, Conflicts with {target},
  In progress, and Uncommitted, which keeps "Commit it in its chat, then Land."), **the chat's
  say-so and the code facts, apart**, each on its own line, in this order: "Chat: marked done at
  {sha7}" or "Chat: not marked done"; what the review had come to, when the mark needed one
  ("Reviewed when marked: …", §chat.worktrees/ready-to-land); when the mark carries one, "Not
  checked: {line}"; then "Code: {nothing uncommitted | {n} uncommitted files} · {n} commits ahead ·
  {checks passed | checks failing | no checks run}" ("1 uncommitted file", "1 commit ahead"); and,
  when the row isn't Ready to land or Done, one plain line naming the single thing that keeps it
  from it, the first that holds: "Not ready: {n} uncommitted files", "Not ready: temporary commit
  ("…")", "Not ready: this chat's last test run at {sha7} failed" (only where the chat's own checks
  still hold, §chat.worktrees/ready-to-land), "Not ready: its spec drafts don't fit", "Not ready:
  its chat hasn't marked it done". A marked branch something holds has no Not ready line: its line
  is what holds it, as a sentence ("2 uncommitted files."), and none while its docs are tried. Where
  the merge queue runs the project's tests, a failing check run of the chat's is never that line: it
  is a **caution**, one line under the facts, on a Ready to land row too, its word in the warning
  tone, "Caution: Chat's last test run failed at {sha7}: 1 failing file.", naming the run by the
  kind it is filed under. What extensions say of the marked commit comes in lines after it
  (§app.extensions/ready-ask). A conflict is never the reason: an unmarked branch that conflicts
  reads Conflicts with {target} ("{n} files") with "Not ready: its chat hasn't marked it done". The
  chat's other work, when there is some, is one quiet muted note under them, never the state or the
  Not ready line, its parts joined with a serial comma and no full stop: "Its chat is working now,
  has 2 workers running, and has 3 open questions" (alone: "Its chat has 4 open questions"). No card
  appears in the conversation when a chat marks a branch: the rows say it;
- under those facts, the branch's summary in up to 5 bullets, once written
  (§app.merge-queue/branch-summary);
- "1 newer commit not included" only when the branch's commits past the approved one hold real work
  (§app.merge-queue/after-approval);
- its action, where one applies:
  - **Land** on a Ready, Drafts changed or Drafts to land row, on Out of tries, on a row of real work
    that reads Landing specs, Conflicts with {target}, In progress, Marked done · can't land yet,
    Marked done · checking its docs, Not marked done or No reading, which says its true state and keeps Land, and on a
    row whose chat marked it done but that is blocked for something the chat can fix (it approves it as
    Approved · waiting for a fix, §app.merge-queue/approve); never on Uncommitted, No commits yet,
    Stale, Landed, Landed · cleaned up, Merged or Removed. It asks once (§chat.composer/land-confirm),
    a compact button with a ▾ menu, a narrow tab of its own beside it, holding **Land in Strict
    Order** first ("Nothing approved after it starts until it lands or you remove it.",
    §app.merge-queue/strict-order),
    which asks the same confirmation as Land, **Land Without
    Review** (only when the project has a review kit) and **Land Without Its Specs…**, which asks
    first: "Its spec drafts stay drafts in this worktree. Only the code lands.", then, last after a
    separator, **Discard Branch…** (§app.merge-queue/discard-branch) for a branch of a project on the
    Projects list, whose row then always shows the ▾;
  - **Run Dry Run** (or **Run Dry Run Again**) beside Land on a setup branch whose head needs one,
    or whose dry run stopped or couldn't run; **Stop Dry Run** on one whose dry run runs or waits; **Fix** in
    Land's place, with **Fix in New Chat** first in its ▾ menu, on a row held up by a failure (a
    failed dry run, Out of tries; §app.merge-queue/fix);
  - no row offers Set Up Queue: a project not set up, or whose queue is switched off, is set up or
    turned on from its Merge Queue tab or Settings → Merge Queue (§app.merge-queue/setup,
    §app.merge-queue/switch). A project whose definition doesn't parse keeps Land, and the row reads "This project's .sova/project.json doesn't parse: {path:
    message}. Fix it on the target, or land a branch that fixes it; nothing else lands until it
    parses.";
  
  - **Accept** on Behaviour differs with a proposal, and **Answer in Chat** on a decision answered
    in words, which closes the modal and puts focus in the message box (§chat.merge-queue/decision);
  - **Land Anyway** and **Try Again** on Can't tell whose failure;
  - after Land, on any row (one waiting for you included), the toast says what the queue did, read
    from the entry it answered with (§design.copy-deck/merge-queue): queued and its place in line
    ("Queued feat/x · 2nd in line."), or approved and waiting for a fix, and why ("Approved feat/x ·
    waiting for a fix: …");
  - **Remove from Queue** on every row of an approval that stands (below);
  - **Remove Worktree**, last, where the server offers it: an install where automatic cleanup is off
    (§chat.worktrees/pane);
- its reviewer line while the branch's review runs and after it ends, with **Open Reviewer Chat**,
  the same row as the pane's (§chat.worktrees/pane);
- **Review Changes**, first among the row's actions, on every row of an active worktree whose folder
  exists and that has commits of its own (Ready, Uncommitted with commits, queued, checking, waiting
  for you, with its chat), the same button as the pane's rows (§chat.worktrees/pane). It opens the
  changes viewer over the modal on the branch as it is now against its merge-base with the branch it
  lands on, with the worktree's uncommitted files included and marked as uncommitted
  (§chat.changes/endpoint). Close or Esc
  closes the viewer alone, never the modal behind it, and focus returns to the row's Review Changes.

**Your Land stands while its chat fixes it.** A branch the queue sent back to its chat
(§app.merge-queue/send-back) keeps the user's approval (§app.merge-queue/standing-approval): it
offers no Land, no re-land and no send-back, here, in the session pane and on the Merge Queue tab.
Its line is the card's ("Back with the chat · try 2 of 3 · Unit tests failed"), then "Your Land
stands: it goes back in line by itself once its chat's fix is checked.", and for a strict branch
with branches waiting behind it, "Holding: {n} approved after it wait" after its "Strict order" mark (§chat.merge-queue/land-order). Once the fix is checked the
row reads Queued, with no click. It leaves that state only by landing, Remove from Queue, a
decision that waits for the user (the row then reads it, with its answers), Out of tries, the branch
merged into the target (**Merged**) or its worktree folder removed (**Removed**). Send Back, Land
This Commit Again and Land Newest Commit are on no row.

**Remove from Queue** is on every row of an approval that stands (approved and waiting for a fix,
queued, checking, back with its chat, paused, waiting for the user's decision, out of tries), here,
in the session pane, on the Merge Queue tab and on the chat's queue card
(§chat.merge-queue/chat-card). It takes the entry off the queue at once, with no confirm. It deletes
nothing: the branch, its folder, its commits, its drafts and its run's logs all stay. The entry ends
as cancelled, "removed by you", the chat's queue card gets a final **Removed** revision, and the row
then reads as the branch itself does (Ready with Land when it is ready to land, else its readiness).
Land, Remove from Queue and every answer on a row count only as the user's own click
(§app.access/your-click).

**In a repository the merge queue doesn't serve** (§app.merge-queue/served: not a registered
project, not set up, or its queue switched off) no row reads Ready, Landing specs or a queue state,
and none offers Land or says how to land or merge it: a branch its chat marked done whose code facts
hold reads **Done**, with its Chat, Not checked and Code lines and no reason line; an unmarked one
with clean facts reads **Not marked done** (neutral), with "Not ready: its chat hasn't marked it
done" and no instruction line (an uncommitted one reads "Commit it in its chat."). A Done row counts
in the control's own fact: "1 done" with its success dot, and the summary says so. One that isn't ready says
its true state, also with no Land. Every row keeps its state word, its facts line, its summary
bullets where its project is registered (§app.merge-queue/branch-summary) and Review Changes.
Switching a project's queue off or on changes its rows here at once (§app.merge-queue/switch).

**Land asks once** (§chat.composer/land-confirm): a row's Land queues nothing until its confirmation's
Land {n} Commits, and Land All queues nothing until its own confirmation's.

**Land All.** When two or more rows read Ready to land (each with no entry of its own in line), the
footer shows **Land All ({n})** at its right, {n} being those rows, a compact primary button with a ▾
menu as a narrow tab beside it holding **Land All in Order** ("Each one holds the ones after it until
it lands or you remove it."). Plain Land All queues them as one set in any order, each letting
others pass; Land All in Order queues them in order, each strict, holding the ones after it until it
lands or you remove it (§app.merge-queue/land-set, §app.merge-queue/strict-order). Either asks once,
its confirmation at the foot of the modal's body, Land All hidden while it is open
(§chat.composer/land-confirm), and queues the set all or none, on the user's own click
(§app.access/your-click). With fewer than two ready no Land All shows; in a repository the queue
doesn't serve no row reads Ready to land, so none shows there. Ready rows of two projects are refused
as one set ("Land All lands the worktrees of one project at a time"), queuing none.

**Row layout**, here and on the session pane's Worktrees rows (§chat.worktrees/pane) alike; the Merge
Queue tab's rows put their actions in the same places, by the queue's own room rather than the
screen's width (§app.merge-queue/view). On an unfolded screen (768px wide or more) a row puts its actions in a column at
its right, top-aligned, beside its title, facts and summary bullets, each button against the
column's right edge, never stretched to the column's width. Folded (narrower), the actions
sit on their own line under the bullets, right-aligned. Land's confirmation is right-aligned under
the row in both.

Every row action (Land and its ▾, Fix and its ▾, Run Dry Run, Stop Dry Run, Accept, Land Anyway,
Try Again, Answer in Chat, Remove from Queue, See Why, Review Changes) and both buttons of Land's confirmation
are one size on every screen, a phone and a touch screen included: a small button's height (36px),
only as wide as its label.

On a phone (narrower than 600px) each row has 12px side padding, wraps its title, branch and
bullets (nothing scrolls sideways), and keeps its actions on their own line at that same size:
Review Changes at the line's left and the row's other actions at its right. Land's confirmation
stays right-aligned.

The modal has no Close button in its footer (the header's ✕ closes it). The footer holds, on the
left, one line, "Land queues a branch; it lands as the commit that was tested.", shown only when a
row's repository is one the merge queue serves, and, on the right, **View Merge Queue**, which
opens the project's Merge Queue view (§app.merge-queue/view). It is one link per project: when the
chat's rows are in one project it reads as here, and with several each is named for its project,
"View {project}'s Merge Queue". A link shows only for a row's repository the merge queue serves; a
project not set up or whose queue is off, and a repository that isn't on the list, gets none. Land
All, when it shows (above), comes last, rightmost. With none of these, the modal has no footer.

The actions are the merge verbs (§app.project-services/merge-verbs). Land sends the commit the row
showed, so a branch that moved meanwhile lands what the user saw (§app.merge-queue/approve). After one, the row is read again
at once and then follows the queue's feed. A refusal shows its reason under the row and leaves the
row as it was. The modal, the control and the pane's Worktrees rows (§chat.worktrees/pane) read the
same state, so they always agree. The chat's row in the session list shows how many of its
worktrees haven't landed, one mark per branch state that holds and a landed mark, each counted
over the same rows by the same rule from the rows the list last read, as a symbol and (with more
than one worktree) its figure, with its words in its hover; a chat whose every branch has landed
reads "{n} landed" here and shows the landed mark alone there; how far it can lag is §app.session-list/content-rules "Row line 3". Nothing here shows live state or offers a restart.

## §chat.composer/land-confirm — Land asks once

Everywhere Land appears (the composer's Worktrees modal, §chat.composer/worktrees-control, the
session pane's Worktrees rows, §chat.worktrees/pane, the Merge Queue tab, §app.merge-queue/view, and
the project page's Sessions rows, §app.project-overseer/sessions-list, and the Agents board's rows,
§app.insights/team-cards, whose Land has no ▾ menu) the button reads **Land**, a compact button with
its ▾ menu as a narrow tab beside it, and pressing it queues nothing: it replaces the row's actions
with a confirmation, right-aligned under the row: "Land {branch}?", then, from a chat's rows (the
modal and the pane), "{n} commits go to {project}'s merge queue; {target} moves once checks pass.",
{project} being the branch's place (§chat.worktrees/place); on the project's own Merge Queue and
Sessions tabs and on an Agents board row, "{n} commits go to the merge queue; {target} moves once
checks pass.". Under it, **Not Yet** on the left and **Land {n} Commits** rightmost. One commit
reads "1 commit goes" and **Land 1 Commit**; a row whose count isn't known reads "Its commits go"
and **Land Branch**; a Drafts to land row reads "{n} spec drafts go" ("1 spec draft goes") and
**Land {n} Drafts** (**Land 1 Draft**), and its ▾ menu has no Land Without Its Specs…. A project
that lands by pull request, merge request or pushing the branch (§app.merge-queue/strategies) ends
the line with what happens instead, on a chat's rows and on the Merge Queue tab alike: "a pull
request opens on GitHub once checks pass.", "a merge request opens on GitLab once checks pass.",
"the branch is pushed once checks pass.". Under the line, one more says which order this Land uses
(§app.merge-queue/strict-order): from Land, "If it needs a fix, the branches behind it go first.";
from **Land in Strict Order** on the ▾ menu, which opens this same confirmation titled "Land
{branch} in strict order?", "Strict order: nothing approved after it starts until it lands or you
remove it.". Its toast says so: "Queued {branch} in strict order · {stands}." The confirmation's
action takes focus when it opens. Only Land {n} Commits approves the branch, at the commit the row
showed, in that order. On a setup branch whose head has no passing dry run, the line under "Land
{branch}?" reads "A dry run of {sha} runs first: {why}. Once it passes, it lands by itself." in
place of the line above, with the same buttons (§app.project-setup/land-gate). When the row shows a
caution for its chat's own check run (§chat.worktrees/ready-to-land), the confirmation repeats it,
"Caution: Chat's last test run failed at {sha7}: 1 failing file.", its first word in the warning
tone, then extensions' lines but a passed one (§app.extensions/ready-ask); they change nothing. Not
Yet, or Escape, puts the row's actions back and queues nothing. **An open confirmation belongs to
the branch it was opened on**, and so does any other menu or confirmation open on a branch's row: it
closes when that branch leaves the list, and never becomes another branch's. So it is on the Merge
Queue page, in the Worktrees window, in the session pane and in the session list. A new reading that
leaves the branch where it is keeps it open, with its counts as they are now; on the Merge Queue
page a branch that moves under **Not marked done** closes it too, and in the Sessions lists so does
its chat starting a turn, or a second branch of that chat becoming ready, since the row then offers
no Land. When the branch's changed files carry promises, the confirmation ends with one line more:
"9 of the promises its files carry were checked before this branch; 4 have no kept check." It counts
those whose kept check is older than the branch's own change to their files, and, as its own number,
those with no check at all (§tools.spec/kept-check, §tools.spec/freshness); a 0 leaves its clause
out, and a branch mapping no promise shows no line. It is a caution, nothing more: it never holds
the branch from Ready to land, never refuses, delays or reorders a Land, and adds no question, step
or confirmation. A decision's Land (Out of tries, a fix that needs your OK, Drafts changed) in the
Worktrees modal opens the same confirmation first, its order line saying the order it keeps ("It
keeps its place, in strict order: nothing approved after it starts until it lands or you remove
it.", or "It keeps its place in line."); on the queue card and the Merge Queue tab's Needs you it
acts at once, as before. The ▾ menu is a narrow tab distinct from Land: its items act without this
confirmation (Land Without Its Specs… keeps its own question, and Discard Branch… its own confirm,
§app.merge-queue/discard-branch), but for Land in Strict Order, which opens it.

**Land All asks once too.** Land All and Land All in Order, in the Worktrees modal's footer and in
the session pane's Worktrees section (§chat.composer/worktrees-control, §chat.worktrees/pane-queue),
queue nothing when pressed: Land All hides, and one confirmation opens under the rows, titled "Land
these {n} branches?" ("Land these {n} branches in order?" from Land All in Order), with "They join
the merge queue together, after the branches already in line: all {n} go in, or none do." Then the
branches in the order they would land, each with its place, "1st", "2nd", …, and two arrows, "Move
{branch} earlier" and "Move {branch} later" (the first's earlier and the last's later disabled); a
move is said aloud ("feat/b now lands 1st of 3."), and focus stays on the arrow pressed. Then one
line naming the order: "Any order: they start in this order, and if one needs a fix, the ones after
it go first." from Land All, "In order: each one holds the ones after it until it lands or you
remove it." from Land All in Order. Then each branch whose own Land would repeat lines, with them. Then, when there are any, "Left out, not ready:" and each row of
real work not ready, "{branch} · {its state word} · {the one thing that keeps it}" ("feat/c ·
Uncommitted · 3 files not committed"; "feat/d · Not marked done"); rows in line, landed, merged,
removed or stale are neither listed nor left out. **Not Yet** on the left and **Land {n} Branches**
(**Land {n} in Order**) rightmost, which takes focus when it opens. Not Yet, or Escape, closes it,
queues nothing and puts focus back on Land All. Only the confirm queues the set, every branch at the
commit its row showed, in the order the list shows then, all or none (§app.merge-queue/land-set),
its toast "Landing {n} branches: {branches}." ("Landing {n} branches in order: …"); a refusal keeps
the confirmation open with its reason under it ("{branch} can't be queued: {why}. None of the {n}
branches was queued.") and queues none.
