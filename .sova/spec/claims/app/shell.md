# §app/shell — App shell
> Part of the Sova design spec · [overview](../design/overview.md)

```
unfolded (≥768)                                  folded (<768)
┌──────────────┬───────────────────────────┐     ┌──────────────────┐
│ sidebar-head │ session-head              │     │ list  OR  session│
│ search       ├───────────────────────────┤     │ (data-view)      │
│ session list │ [error banner, sticky]    │     │                  │
│  (pane)      │ transcript (pane)         │     │                  │
│              ├───────────────────────────┤     │                  │
│              │ composer                  │     │                  │
└──────────────┴───────────────────────────┘     └──────────────────┘
```

```html
<a class="button skip-link" href="#transcript">Skip to Transcript</a>
<div class="app" data-view="list|session" data-spine="on"? data-focus="on"?>   <!-- data-spine: ≥768, pane collapsed; data-focus: §chat.transcript/focus-view -->
  <aside class="app-sidebar" aria-label="Sessions">…§app/session-list…</aside>
  <main class="app-main">…§chat/transcript head, transcript, composer…</main>
  <!-- ≥768 only; CSS hides it folded; not rendered while the pane is collapsed -->
  <div class="pane-resizer" role="separator" aria-orientation="vertical"
       aria-label="Resize the sessions pane" title="Drag to resize · Double-click to reset"></div>
</div>
<!-- Portals (render at the body, never inside a .pane): scrim + modal, .toast-stack, live region -->
```

- **A third view.** `data-view` has a third value, `workspace` (§workspace/groups): the main column is
  `.workspace` instead of `.app-main`, holding N panes and one group composer. The sidebar,
  the resizer and the portals are unchanged, the second column keeps the same width and floor,
  and below 768px the workspace is the one column, tabs-only.
- **Columns.** `.app` is `height: 100%`, the window's height (§app.shell/viewport). At 768px and up the grid is `--sidebar-width` (300px
  by default, 64px while the sessions pane is collapsed into the spine — §app.shell/spine-column)
  plus `1fr`, with a border between the columns. Below 768px it's one column, and `data-view`
  decides which one shows: `list` when no session is selected, `session` when one is (or a page,
  or the overview at `#/overview`, §app.shell/overview). The shell
  is window chrome, so it uses `@media` rather than a container query, the same reasoning the
  skill gives for `.toast-stack`.
- **Scrolling.** The session list and the transcript each carry `.pane`, so each is an
  independent scroll region. The page itself never scrolls. `.app` is `overflow: clip` and
  `position: relative` at every width, so nothing absolutely positioned inside it (screen-reader
  text included) can extend the document past the window.
- **Routing.** Keep the selected session in the URL, e.g. `#/s/<encodeURIComponent(path)>`. That
  way reload and back work, and the folded back button is `history.back()` or a link to `#/`.
  The other routes follow the same rule: `#/overview` (§app.shell/overview), `#/usage` and `#/agents` (§app/insights), and a group opened as a
  workspace at `#/g/<id>` (split) or `#/g/<id>/<encodeURIComponent(path)>` (one member focused,
  §workspace/groups). `#/s/` never changes meaning: it is one session, alone, grouped or not; a Lookbook's open design or
  coordinator, or its open brief, rides on it as a `design=<label>`, `design=coordinator` or
  `design=brief.<run>` parameter (beside `host=` on a remote session), and each one opened is a
  history step (§chat.design-mode/open-history). An unknown group
  id routes to `#/` with a toast rather than rendering an empty frame. `#/overseer` is the
  Overseer (§app.overseer/identity-and-clear): the normal session view on whichever Overseer file
  is current, with `data-view="session"`; `#/overseer/h/<id>` is a previous Overseer conversation, read-only.
- **No rail and no bottom bar.** Sova has one destination, so there's no nav to place. This is
  a deliberate departure from the skill's three-pane desktop shell: the ≥1120 `desktop` band adds
  nothing here. **The spine is not a rail.** It is the sessions pane collapsed to 64px (§app.session-list/spine): it holds the pane's own contents, it replaces the pane rather than sitting beside it,
  and it links to no destination the expanded pane doesn't already link to. So the skill's
  `.rail` / `.navitem` component stays unported, and the spine is built from `.button-icon` and
  its own `.spine*` classes.
- **Dialogs** follow the skill's modal pattern and become a bottom sheet under 768px
  automatically (`.modal` restyles itself). Like `.app`, every dialog's frame is
  `overflow: clip`: it never scrolls, by the user, a script or the browser bringing a focused
  control into view. A focused control scrolls only the list it sits in (`.modal-body`, or a
  dialog's own scroll area), and each scroll area and switch row is `position: relative`, so a
  hidden input stays inside its row rather than reaching for the dialog.
- **Toasts** go in one `.toast-stack` portal. A toast carries a transient event: the confirmation
  of an action ("Copied path.", "Deleted {n} sessions."), the failure of an action you just took and
  what it left ("Couldn't open that session. …", "Couldn't delete sessions. Some may be gone; the
  list is refreshed."), or, on touch, the sentence of a status you tapped, which a pointer gets as its
  `title`. A toast is never the only record of a lasting state: a lasting error (a lost connection,
  a session that can't load) goes in the sticky banner. So the remote extension's connection
  notices (below) may toast: the chips hold the lasting fact, and the toast is just the event.

## §app.shell/viewport — The shell fills the visible viewport

On a phone (a browser tab or the installed app) the shell is exactly the visible window: the
list's head sits on the window's top edge and the composer's bottom edge on its bottom edge,
never clipped under the system gesture bar and never leaving the page scrollable, from the first
paint on (a reload, a relaunch of the installed app, or the tab reconnecting after a server
restart) and not only after the keyboard has opened once.

- **The shell is the window's height.** `.app` is `height: 100%`, the same measure as its
  ancestors (`html`, `body`, `#root`: `100%` of the window), not `100dvh`: two viewport measures
  that disagree (a browser's `100dvh` taller than the window after a launch) would give the
  document scroll range, and the head would ride up off the top once anything used it.
- **The document never scrolls.** `html` and `body` are `overflow: clip` with
  `overscroll-behavior: none`, so the user can't drag the page, and pulling at its ends neither
  bounces nor refreshes it. On the root, `clip` acts as `hidden`: a script or the browser could
  still scroll it if it had range, which the shell's height denies it.
- **A reload doesn't restore a document scroll.** `history.scrollRestoration` is `manual`, set
  before the first render, so a reload or relaunch never puts back a document offset left from
  before it. Each scroll pane keeps its own rules for where it starts.
- **The keyboard shrinks the shell.** The viewport meta says
  `interactive-widget=resizes-content`: opening the soft keyboard resizes the page to the space
  above it, so the whole shell shrinks, the head stays on screen and the composer rides on top of
  the keyboard. Closing it gives the height back. The page is never panned.
- **Edge to edge, with safe areas.** The viewport meta says `viewport-fit=cover`, so the page may
  run under the system bars and `env(safe-area-inset-*)` carries their size. The bottom inset is
  padded by what sits on the bottom edge (the composer, §chat.composer/tokens; the sidebar foot;
  the spine foot), so their surface continues under the gesture bar while their controls stay
  above it. In Focus (§chat.transcript/focus-view) the composer is hidden and the transcript reaches
  the bottom edge: its end padding, the Focus button, Jump to Latest and the wait note add the
  inset instead. `.app` pads the top, left and right insets itself, so the head is never under a status
  bar or a cutout; where the browser keeps those outside the page (Chrome on Android, in a tab or
  installed) they are 0 and nothing moves.

## §app.shell/overview — The overview on a phone (`#/overview`)

- **At 768px and up nothing changes.** The overview (§chat.transcript/landing-page) is the
  main column while no session is open, beside the list. `#/overview` shows the same page, and there
  is no Overview button.
- **Below 768px `#/` is still the list**, unchanged. The list's head row (the
  `sova` brand, `New Session`) gets one more control, right after the brand: an icon-only
  `button-icon button-ghost` button (`grid`: four squares; `aria-label` and
  `title` "Overview") that opens `#/overview`, one history entry above the list.
- **Opening Sova on a phone lands on the overview.** Below 768px, a fresh launch (opening the app,
  or Sova's plain address in a new tab) at no hash, `#` or `#/` opens `#/overview` one history entry
  above the list, before any route is read, so the first screen is the overview with its projects
  first (§app.projects/home-cards). Back from it reaches the list, unchanged, and Back from the list
  leaves it there: it never bounces to the overview. A reload keeps you where you were: a tab's
  first load, at any width and on any route, sets `sessionStorage["sova:launched"]`, and no later
  load in that tab lands on the overview (with no storage every load counts as a launch). It is
  read once, before routes are, and never on a hash change: every later move to the list (Back
  from a chat, a "Back to Sessions" link, the Sessions card) still goes to the list. Opening any
  other route (a session, a page) opens it, as before; at 768px and up nothing is pushed.
- **`#/overview` on a phone keeps the head.** The main column shows the same head row the list has
  (`.sidebar-head.overview-bar`: the brand, then `New Session`; no Overview button) above the
  overview. The brand leads to `#/`, the list, as it is in the list; a plain click on it there goes
  back to the list as the Sessions card does (below), so the list is never stacked twice. Back
  returns to the list.
- **Leaving by the Sessions card.** On a phone the card goes back to the list: `history.back()`
  when the list's Overview button or the launch opened the overview in this tab (so the list isn't
  stacked twice and Forward returns here), otherwise a new `#/` entry (a reload or a typed
  `#/overview`).
- **Everything else is as on master.** Every page's back link and "Back to Sessions" still goes to
  `#/`, the list. Organizations is reached only from the overview's Organizations card, its last
  section (§app/organizations).
  On a phone the overview holds the Projects section, the Start card (New Session), the Sessions card,
  Mesh, Extensions, the Explanations card (the way to `#/explanations`), the Shares card (the way
  to `#/shares`) and the Organizations card; the list holds New Session in its head
  and Usage, Agents and Settings in its foot, with no Shares.

## §app.shell/remote-session-chips — Remote session chips

A session on a remote target (§app/session-list "Remote sessions") carries two facts, each shown in the
session head and in Session detail: **what it is** (the always-on remote chip) and **whether the
host still answers** (the connection chip). Each has its own word and its own section below;
neither borrows the other's.

### The always-on remote chip

The identity of a remote session, and the one chip that does not wait for a report: it is built
from `SessionSummary.target`/`remoteCwd` (else a `cwd` under the placeholder), so it exists the
moment the session does — before any status arrives, and for a watched or TUI-owned session with
no chat socket at all. A local session has none.

- **What it says.** a `terminal` icon, the target's `label` from `GET /api/targets` (the name when
  that fails or the list hasn't loaded), `·`, then `remoteCwd`, the folder on the target. The
  target's `$HOME` isn't ours, so the path is never run through `~`.
- **It is identity, not liveness.** No state dot and no pulse — that is the connection chip's job,
  and the chips sit side by side so neither reads as the other. In the **session head** it is a
  plain `.chip`; in **Session detail** a `.chip.chip-count`. Either truncates the path rather than
  pushing the chip wide, and `title` carries the full `name (host):/remote/path`.

### The connection chip

The connection chip is fed by the remote extension's `setStatus("remote-status", <JSON>)`, which
the chat socket delivers as a fire-and-forget `ui_request`
(`{state:"online"|"unreachable"|"unknown", host?, latencyMs?, pinned, channelState?, lastOkAt, runningMs?, error?, at}`;
its plain `remote` status is TUI footer text and is ignored). `src/lib/remote-status.ts` parses it
(any other shape is ignored, never guessed at) and `src/components/RemoteStatus.tsx` renders it.
It says liveness only, never identity:

- **Only what the extension knows.** `connected` (success tone) means a real round trip
  succeeded **within the last 2 minutes**; an older success reads `last ok · 12m ago` with a
  neutral dot, so a stale reading is visibly old. A failure reads `unreachable` (error tone) with
  the failure's first line. Before the first report it reads `checking…` (neutral, never green),
  and after 30 s with no report at all, `no status`. While a command runs it reads `running 12s`
  (ticking locally between reports); it never says "hung" or "stuck", because a hung command and a
  slow one look the same from here. Ages are measured on the reporter's clock (`at`) plus the
  time since the report arrived, so a browser whose clock is off can't freshen them.
- **A rate-limited channel is not a lost host.** `channelState: "rate-limited"` means the host
  refused the fast channel's fresh ssh login (acme-prod allows about 6 per 30 s per source IP)
  while per-call ssh over the existing master still works. The word and the dot stay driven by
  `lastOkAt` (`connected` if recent), never red. The channel gets its own line:
  `rate-limited (ssh refused) · retry in 12s`, counted down on the 1 s clock from
  `channelRetryAt` (on the reporter's clock, like the ages), then `retry on next call` once it has
  passed or when no time was given. The pane shows it as a muted caption under the chip
  (`Fast channel rate-limited (ssh refused) · retry in 12s`); the head chip's `title` carries the
  same line.
- **In the session head**, after the always-on remote chip, a `.chip`
  button just before the `TUI` chip: state word, `·`, host (`user@hostname` once the extension's
  preflight answered; the host keeps its case inside the uppercase chip). Compact: no age, except
  on `last ok 12m ago`, where the age is the point. `title` carries latency, whether the fast
  channel is pinned and its state, and the last success's age and time. Clicking it opens Session
  detail on the Session tab, where the controls are. It is a plain uppercase chip, not
  `.chip-count`, and it stays in the head at every width. **Absent for local
  sessions**, and for a remote session not open for chat here (a watched or TUI-owned one): Sova
  only hears the status over its own chat socket, and a chip it can't feed would be a claim. (The
  always-on remote chip above has no such limit — it needs no report.)
- **In Session detail** (every tab), in the controls row under the pane's head, after the remote
  chip: the same chip as `.chip.chip-count` (host keeps its case) plus the
  age of the last success (`· 42s ago`, `· ok 5m ago`, `· never ok`) or the running time; the
  failure's first line under it in `.text-caption.text-error`; and the small ghost buttons. **Check
  now** (`/remote check`, one fresh round trip) and **Reconnect** (`/remote reconnect`, drop the
  fast channel and re-probe) are sent as ordinary prompts over the chat socket (the server runs
  extension commands at once, even mid-turn) with no "Ran" row, and are shown only while the
  runtime advertises the `remote` command; while one waits it reads `Checking…` / `Reconnecting…`
  and both disable, until the next report lands or 20 s pass.
- **Connection notices.** A `notify` from the extension starting with `remote:` (first loss of a
  host, recovery) is a connection event: its first line becomes a normal non-modal toast, and the
  same text isn't repeated within a minute, so a flapping host never stacks toasts.
- **Lifetime.** The status lives while the chat is open in this tab and goes with it: nothing
  reports after the socket closes, so nothing is shown. setStatus isn't replayed on `hello`, and a
  runtime that outlived its last socket has no session start to report on, so after each `hello`
  the `commands` message that follows (if it lists `remote`) triggers one silent `/remote status`:
  the extension re-publishes its current status, with no ssh and no toast. Until it lands, the
  connection chip reads `checking…` (the always-on remote chip never waits).

## §app.shell/the-open-failure-banner — The open-failure banner

A webapp-owned chat the server refuses to open answers the chat socket with `error` code `config`
and closes it (4422): something only a change outside Sova can fix (a remote session's local
placeholder folder is gone, the stored folder can't be reached for permission), so no reconnect
fixes it by itself. A plain local folder that is gone is not refused: the chat opens in the home
folder instead (§app.shell/missing-folder-home). The banner is one
`.banner.banner-error` in the transcript's `.transcript-banner` slot (§chat.transcript/anatomy), and
every word comes from `src/lib/open-failure.ts` — a pure function of the session summary, the
server's error text, and, when a targets list is at hand, its labels. It names the concrete thing
that's wrong, never a bare "can't be opened":

- **A stored folder that doesn't exist** — a remote session's local placeholder (named as a
  placeholder, with the target and its remote folder beside it), or, from a server older than the
  home-folder fallback, a plain local folder. The same reassurance every time: nothing in the
  session file changed; restore the folder, then reconnect.
- **Anything else**: the server's text verbatim under the same title.

The actions row is a `.cluster` in the banner's action slot, the first action solid and the rest
ghost:

- **Reconnect** — a plain retry, for the cases where the folder came back on its own.
- **Archive** — the Session pane's Archive gesture on the same endpoint
  (`POST /api/sessions/archive {path, archived:true}`), with the same toast and list refresh, then
  a route to the landing page (`#/`, the back link's href): the session on screen can't be opened,
  so the gesture leaves it. It moves the session to the Archive region — nothing is deleted, and
  unarchiving brings it back; the button's `title` says so. Absent when the summary says the
  session is already archived or wasn't started in Sova, exactly like the pane's button, and on a
  scratch session, which is never archived (§app.session-list/scratch).

## §app.shell/missing-folder-home — A local session whose folder is gone opens in the home folder

A local session whose stored working directory no longer exists (deleted, or moved away) opens,
resumes and reconnects in the home folder of the machine its chat runs on, instead of being
refused. Only a folder that is genuinely missing counts: a path that doesn't exist, or one whose
parent is not a folder. A folder that exists but can't be reached (permission denied) is still
refused with that reason (§app.shell/the-open-failure-banner), and so is any other open failure.
The check is made again by the chat's own process at the open, so a folder deleted after the
server's first look and before the chat process starts opens in the home folder too; a folder
that is still there opens there, unchanged.

It applies only where the stored folder is the session's own local one: a remote session (its
local placeholder is gone) is still refused, so a home folder of this machine never stands in for
a folder on a target; a chat whose folder Sova chooses (the Overseer, a baton or project overseer
session) keeps its own rule. A worker chat whose stored folder is gone follows the same rule as any
other chat. A chat running in the home folder this way loads its context files as its stored folder
allows, never the home folder's (§chat/context-scope).

Nothing on disk changes. The session file keeps its header (its id, its stored folder, its
project), its transcript and its worktree records; opening a chat never recreates the missing
folder, Sova never guesses where it moved, and never rewrites the stored folder. The fallback lasts for
that open: every open looks again, and once the folder is back the chat opens there. One folder that is
still there counts as gone too: what a retirement's stopped delete left, while it waits for its proof,
so no chat runs among those files (§chat.worktrees/retirement). Only one thing brings a folder back, and
it is never reading: a message to a chat whose own folder is in a retired worktree
(§chat.worktrees/retirement). When that can't happen, the chat stays in the home folder and is told
why.

- **The user is told.** While the chat runs in the home folder, the chat's hello carries
  `cwdFallback: { original, cwd }`, and the transcript's `.transcript-banner` slot shows a
  `.banner.banner-warn`: "This session's folder is gone", naming the stored folder and saying that
  the chat runs in the home folder instead and that the session file is unchanged. A folder that
  retired says so instead, titled "This session's worktree was retired": "This session's worktree was
  retired after {branch} landed. Send a message to bring it back, fresh from {target}.", or, where its
  branch was kept, "This session's worktree was retired after {branch} landed. Send a message to bring it
  back on {branch} as it was. It may be behind {target}." A folder still held
  after a stopped delete is titled "This session's worktree is being cleaned up": "This session's worktree was
  retired, but files stayed in {folder}, so this chat runs in your home folder, {home}, for now. Once Sova has
  proved those files safe to delete, a message brings the worktree back."
- **The agent is told.** Its system prompt gets a note after everything else it appends: the
  stored folder, that it no longer exists on this machine, that the session now runs in the home
  folder, and that earlier messages describe files in that folder which may no longer exist, so it
  must check before relying on them. For a folder that retired, it says instead that its worktree was
  retired after {branch} landed, and that the next message brings it back, fresh from {target} or, where
  its branch was kept, on that branch as it was, possibly behind {target}; for one
  still held, that files stayed there and nothing runs there for now, and that once Sova has proved them
  safe a message brings it back. pi's own prompt names the home folder as the working
  directory, and every tool runs there.
- **The sandbox does not widen.** With the sandbox on (§chat.sandbox/what-on-enforces), the
  fallback home folder is not a writable root: the chat writes only in its session tmp, the
  policy's `writable` roots and its active tracked worktrees, as before. A guided-tour recording
  from that chat runs under the same rule.

## §app.shell/resizing-the-sessions-pane — Resizing the sessions pane

The divider between the two columns is draggable. `.pane-resizer` is a child of `.app` (the
sidebar is `overflow: hidden` and would clip it), absolutely positioned against `.app`, which is `position: relative` at every
width (folded too: without it, absolutely positioned `.visually-hidden` text deep in a long
sidebar list escapes `.app`'s clip and makes the document scroll) — and it writes `--sidebar-width` on
`document.documentElement`.

- **An invisible 12px hit strip.** `left: var(--sidebar-width)` with `margin-left: -6px`, so it
  straddles `.app-sidebar`'s `border-right` evenly, top to bottom. **Nothing is drawn at rest**:
  the sidebar's own 1px border is already the divider, and a second mark for a control nobody is
  touching is clutter. On `:hover`, and for as long as `html.is-resizing` is set, a 1px
  `--color-accent` hairline lights up down the centre of the strip, over `--dur-fast`. 12px is
  under the 44px touch minimum on purpose: it is an edge, the edge has no other target within
  44px in either direction, and every pixel it grows is a pixel stolen from a list row's
  target.
- **Unfolded only.** `display: none` below 768px. Folded is a single full-width column with no
  divider and nothing to divide, so there is no handle to find.
- **Absent while the stored choice is collapsed.** `App.tsx` renders the handle only while the
  collapse choice (§app.session-list/spine) is expanded, whatever the window's width: a 64px column of
  fixed items has no width to choose, and a drag that "expanded" it would be a second, hidden way
  to do what the toggle does. It gates on the stored choice rather than on the spine being on
  screen because the handle's `resize` listener re-clamps the token it reads: left mounted, it
  would pull the 64px `--sidebar-width` back up to the 300 floor. Folded is unchanged — below
  768px CSS already hides the strip, so a folded window with a collapsed choice shows no handle
  either way.
- **The drag.** Pointer events with pointer capture, mouse and touch alike; `touch-action: none`
  on the strip keeps a touch drag from scrolling the page. While a drag is live the root carries
  `is-resizing`, and `html.is-resizing, html.is-resizing *` force `cursor: col-resize` and
  `user-select: none` — the pointer leaves the 12px strip on the first move, so the cursor and
  the selection guard have to hold across the transcript it runs over.
- **Clamp.** `300 … min(560, viewport − 440 − the session pane)`. The floor is the head's: at
  a 320px pane it has 295px inside (the 1px `border-right` is inside the width), and brand 63 +
  New Session 144 + the collapse toggle 44 + three 8px gaps take 275, so the head needs
  275 + 2 × 12 of padding + 1 = **300** — measured, the toggle overhangs the padding by 1px at
  299. The old floor of 240 predates the toggle and would clip it. 440 is `--main-min`, the
  transcript's floor; the session pane term is its real width **only while it is a static third
  column** (≥1280px), because below that it overlays the main pane and reserves nothing. The
  clamp is re-applied on `resize` and `orientationchange`, so shrinking the window pulls an
  over-wide pane back rather than squeezing the transcript out.
- **Default 300px — the floor — on every load and on every screen, desktop included, and the
  width is not persisted.** This is a decision, not an
  omission: a width is a posture for the task in front of you, not a preference, and a
  remembered one is a setting you have to notice and undo. Double-clicking the handle resets to
  300 for the same reason — the way back is always one gesture. **Collapsed or expanded is
  persisted** (§app.session-list/spine): that is a standing choice about the screen, not a posture, and it
  is undone by the same one gesture that made it. Expanding restores the width the pane had
  when it collapsed, within the load; a reload expands to 300.
- **One knob, three consumers.** `--sidebar-width` (while collapsed, holding `--spine-width`,
  §app.shell/spine-column) feeds the `.app` grid's first column, the
  session pane's `width: min(--subagents-width, 100% − --sidebar-width − --space-8)`, and
  `--measure`'s `clamp(72ch, 100vw − --sidebar-width − …, 110ch)` (§chat/transcript "Column width"). So
  dragging the pane reflows the transcript's line length **live**, under the pointer, and the
  reading column is never quietly wrong about how much room it has.
- **No keyboard path, and that is an accepted gap.** The handle has no `tabindex`, so it is not
  reachable by Tab, and it carries no `aria-valuenow`/`valuemin`/`valuemax` — the `role="separator"`
  is there to name the thing, not to make it a slider. **A keyboard-only user cannot resize the
  sessions pane at all.** It is a layout preference with no content behind it: everything the
  pane holds is fully readable at the 300px default, every row truncates rather than hides, and
  no fact is reachable only by widening. Nothing is lost but the adjustment itself. The right
  fix, if this is revisited, is `tabindex="0"` plus arrow keys and the three `aria-value*`
  attributes; until then this is written down rather than unnoticed.

## §app.shell/spine-column — The spine column

From 768px up, collapsing the sessions pane (§app.session-list/spine) narrows the grid's first column to
`--spine-width` — 64px, in `tokens.css`'s layout sizes beside `--sidebar-width` — and nothing
else about the shell changes.

- **One knob, not a second grid.** The app writes `--spine-width`'s value into the inline
  `--sidebar-width` on `<html>`, the same property the resizer writes. The `.app` grid, the
  session pane's `min(--subagents-width, 100% − --sidebar-width − --space-8)`, its third-column
  grid at 1280px and `--measure`'s clamp all read `--sidebar-width`, so the transcript's column
  widens and the session pane gets its room with **no** collapsed-state rule in the CSS. A rule
  that restated the width per consumer would be a second source for it, and the first to drift.
- **`data-spine="on"` on `.app`** while collapsed; absent, not `"off"`, when expanded. It is a
  hook for the state, not a layout switch — the column width comes from the knob above.
- **No resizer.** `.pane-resizer` is not rendered while the stored collapse choice is on — not
  merely while the spine is on screen — because its `resize` listener would re-clamp the 64px
  token back up to the 300 floor (§app.shell/resizing-the-sessions-pane). Folded, CSS hides the strip
  anyway, so nothing changes there. `.app-sidebar`'s 1px `border-right` stays the divider.
- **Folded is unaffected.** Below 768px the pane renders expanded whatever is stored, the grid is
  one column, and `data-spine` is not set.

---

## §app.shell/installable — The app installs like an app

The web app can be added to a phone's Home Screen or installed from a desktop browser, and it then
opens in its own window with no browser bar. On a Mac or Linux desktop where Sova was installed
with the installer, its app-launcher entry already opens Sova that way, unlocked, with no step in
the browser (§app.installer/app-entry).

- **The manifest** (`public/manifest.webmanifest`, linked from `index.html`) names it `sova`, gives
  it the id `/` (so its identity is the origin, not where it starts), starts at `/` with the whole
  origin in scope, asks for `display: standalone`, offers `window-controls-overlay` first
  (`display_override`), so a desktop window may hide its title bar
  (§app.shell/window-controls-overlay) while `standalone` stays the fallback, and carries 192px and
  512px icons, each also in a maskable form. `index.html` adds the iOS Home Screen tags (capable, a black
  status bar, the title `sova`, an apple-touch icon) and a theme colour.
- **The service worker** (`public/sw.js`), registered in production builds only (never under the
  Vite dev server), keeps the shell working offline: on install it seeds `/` and the hashed bundles
  it names, and every other client chunk the build lists in `assets/sova-chunks.json` (the screens
  that load on demand), answers page loads network first (falling back to the cached shell), hashed
  `/assets/` cache first, and other static files from cache while it refreshes them. The build
  stamps the served worker with a digest of that list and names its cache for the same digest, so a
  release whose chunks were renamed is a different worker: the browser installs it, install runs
  again and the new files are seeded, while an unchanged build leaves the browser's copy alone.
  Live data is never cached: nothing under `/api`, `/ws`, `/peer/`, `/ext/` or `/design/`. It also
  carries phone notifications (§app/notifications), which on an iPhone or iPad need the app added to
  the Home Screen.
- **Being installed changes nothing else.** The installed app is the same page at the same
  address, behind the same gate (§app/access). The one difference: installed on this computer and
  opened at a loopback address, its window sends outside links to the person's own browser
  (§app.outside-links/opening).

## §app.shell/window-controls-overlay — The installed window without a title bar

When the installed app's window hides its title bar (`display-mode: window-controls-overlay`: how
the installer leaves it on macOS, §app.installer/app-entry, or the browser's own toggle anywhere),
Sova draws a title band of its own in its place.

- **One band, the window's width.** A band runs across the whole top of the window, as tall as the
  title-bar area the browser reports (`env(titlebar-area-height)`, never a fixed number), in the
  surface colour (`--color-surface`) with a hairline under it. The window's buttons (the traffic
  lights) sit in it on the left and the browser's own cluster (its title-bar toggle and ⋮ menu) on
  the right. It holds nothing of Sova's.
- **It matches the browser's cluster.** The browser paints that cluster in the page's theme colour,
  which is always the worn theme's surface (§design.ground-rules/theme), dark or light, and changes
  with it the moment the theme changes; band and cluster read as one strip.
- **It moves the window.** The whole band is the window's drag region (`app-region: drag`):
  dragging it moves the window as a title bar does.
- **Everything else starts below it.** The shell begins under the band, so no page (the overview
  included), head or pane runs under the window's controls, and every head keeps its ordinary
  padding; the sessions pane keeps its usual width and floor
  (§app.shell/resizing-the-sessions-pane). Overlays that cover the window (the dialog scrim, the
  lightbox, a guided tour, a maximized extension, the drop overlay) and the stale-tab notice start
  below it too, and a centred dialog centres in the space under it. A maximized extension fills
  the whole window below the band, down to its bottom edge. A dialog that still reaches into
  the band stays clickable there (`app-region: no-drag`).
- **Showing the title bar again** (the browser's toggle) gives back the ordinary layout at once:
  the band goes and the shell starts at the window's top edge; hiding it brings the band back. An
  app installed before the band existed gets it the next time it loads Sova: the band is the page's
  own styling, and nothing in the browser's record of the app changes.
- **Still the installed app.** A window without a title bar counts as the installed app wherever
  Sova asks, as a standalone window does: the Home Screen check before phone notifications
  (§app/notifications) and the voice device's "(app)" label (§chat.voice/decoding).

## §app.shell/on-demand-screens — A screen that is not on the first page loads on demand

Sova's first load carries the shell, the session list, the chat and the landing page's own cards.
Every other screen is fetched the first time it is opened, not before: Settings, a project, insights,
the merge queue, extensions, organizations, releases, tours, the Overseer, the share pages, and the
dialogs no landing-page card opens.

- **While it arrives.** The main column shows the app's loading skeleton, never an empty frame: a
  quiet block in the app's own surface, labelled "Loading this screen" for a screen reader and with
  no visible words. It stands for the screen's own file and nothing else: a screen's nested on-demand
  pieces (a drawing's kind, a card's view) draw nothing until they arrive, so one still being fetched
  never blanks the column, and never takes a screen already drawn with it.
- **If it never arrives.** A screen's code file that cannot be fetched (a dropped connection, offline
  with nothing cached, a file gone mid-deploy) is the one failure this shape speaks for: the column
  says so in the app's voice, with the reason and **Try Again**, which loads the page again — the
  browser keeps a failed import for the page's life, so the same file can't be asked for twice. It
  never leaves the skeleton up indefinitely, and it never shows an empty column. What a screen draws
  and then throws or fails to read is not this: the screen arrived, and its own failure is its own.
- **Focus follows the screen.** Opening a screen at folded width puts focus on its heading, as it did
  when every screen was already loaded: the screen does it itself when it appears, because a screen
  fetched on demand mounts after the address moved.
- **Installed copies keep them.** The installed app's offline cache is seeded with every screen's
  files at install and re-seeded when a release changes them, so a screen that has not been opened
  since an update still opens offline.

## §app.shell/home-folder — Paths show `~` from the first paint

Displayed local paths write this computer's home folder as `~` (§design/copy-deck). The page learns
that folder from its own Sova server's answer (`GET /api/sessions/dir`, which names it), asked at
startup together with the session list; the list's first paint waits for both, so its folder
headings and every other path already show `~` the first time they are drawn, never the full path
first and `~` a moment later. If the home answer fails, the list still paints, paths show in full,
and the page asks the server again with each later read of the whole session list, and when the
folder picker or Settings → Extensions opens, until it has an answer; once known it asks no more,
and a later failure never clears it. Home is never guessed: not from a session's file path (a chat
kept in its chat home, §app/chat-homes, says nothing about where home is) and not from a folder the
folder picker listed, so where `~` appears no longer depends on what was opened first.
