# §app/session-list — Session list (sidebar)
> Part of the Sova design spec · [overview](../design/overview.md)

Scratch sessions, the throwaway chats you delete by hand, have a region of their own in it, Scratch,
directly under Folders (§app.session-list/scratch).

## §app.session-list/anatomy — Anatomy

```html
<aside class="app-sidebar" aria-label="Sessions">
  <div class="sidebar-head">
    <a class="brand" href="#/"><svg class="icon" aria-hidden="true">…sova-mark…</svg>sova</a>
    <!-- folded (<768) only: the overview (§app.shell/overview) -->
    <button class="button button-icon button-ghost sidebar-overview" type="button" aria-label="Overview"
            title="Overview"><svg class="icon" aria-hidden="true">…grid…</svg></button>
    <span class="sidebar-spacer"></span>
    <button class="button" type="button"><svg class="icon" aria-hidden="true">…plus…</svg>New Session</button>
    <!-- unfolded (≥768) only: collapses the pane into the spine (§app.session-list/spine) -->
    <button class="button button-icon sidebar-spine-toggle" type="button" aria-expanded="true"
            aria-label="Collapse sessions pane" title="Collapse sessions pane (Ctrl+B)">
      <svg class="icon" aria-hidden="true">…panel-collapse…</svg></button>
  </div>

  <!-- The one toolbar line (§app.session-list/search), the same at every width: the search field
       on the left, then the Overseer split button. While the field is focused or holds a query it
       takes the whole line and the split button is hidden. -->
  <div class="sidebar-search" role="search">
    <label class="visually-hidden" for="session-search">Search sessions</label>
    <div class="sidebar-toolbar">
      <!-- the count is never printed on the line: kept in the DOM, visually hidden, for the field's
           description and the live count -->
      <p class="search-count visually-hidden" id="session-count" aria-live="polite">12 of 48 sessions</p>
      <div class="search">
        <svg class="icon" aria-hidden="true">…search…</svg>
        <input class="input" id="session-search" type="search" placeholder="Title, folder, or tag"
               title="Search sessions (/)"
               aria-describedby="session-count" autocomplete="off" spellcheck="false">
        <!-- only when the query is non-empty -->
        <button class="button button-icon" type="button" aria-label="Clear Search">…close…</button>
      </div>
      <!-- the Overseer split button (§app.overseer/entry-button): the eye, the word and the unread
           pill, then ▾ (only once a project overseer has started) -->
      <div class="button-split overseer-split">
        <a class="button overseer-entry" href="#/overseer"
           aria-label="Overseer · 2 new messages" title="Overseer · 2 new messages (Alt+O)">…eye…
          <span>Overseer</span><span class="overseer-entry-count text-num" aria-hidden="true">2</span></a>
        <button class="button button-icon overseer-split-menu" type="button" aria-haspopup="menu"
                aria-expanded="false" aria-label="Project overseers · 1 overseer with new replies"
                title="Project overseers · 1 overseer with new replies">…chevron-down…
          <!-- only while a listed overseer has a new reply or a failed last turn -->
          <span class="overseer-split-dot" aria-hidden="true"></span></button>
      </div>
    </div>
  </div>

  <!-- Here, between the search and the list: what extensions put at the top of it (§app.extensions/list-top), and Sova's
       line about what their filter hides (§app.session-list/extension-filter). Nothing at all with no such extension. -->
  <nav class="sidebar-list pane" aria-label="Session list">
    <!-- First region: Needs you (§app.session-list/needs-you), only while a session is blocked on
         you. Then Recent (§app.session-list/recent), then the user's own groups (§app.session-list/groups).
         There is no Profiles region: a session that runs with a profile keeps its row where it lives,
         with its chat showing the profile and its facts line naming it when it isn't this
         computer's default (§chat.profiles/after-first-message). All three omitted here for length. Then Automations and Projects (§app.projects/list), then Folders (below); then Scratch, only
         while it holds a session (§app.session-list/scratch); then Organizations
         (§app.session-list/organizations), then the Archive (§app.session-list/regions-top-and-archive). -->
    <details class="session-group" aria-labelledby="g-1" open>
      <summary class="session-group-head">
        <h3 class="list-group-label" id="g-1" title="/home/user/webapps/sova">
          <svg class="icon icon-sm icon-twist" aria-hidden="true">…chevron-right…</svg>
          <svg class="icon icon-sm" aria-hidden="true">…folder…</svg>
          <span class="session-group-path"><bdi>~/webapps/sova</bdi></span>
          <!-- only while an agent works in the folder: Busy's dot, pulsing (Content rules) -->
          <span class="session-group-active" title="An agent is working in this folder">
            <span class="session-rail-dot"></span><span class="visually-hidden">, an agent is working here</span></span>
          <span class="text-num">4</span>
        </h3>
      </summary>
      <ul class="list">
        <!-- A session row (§app.session-list/content-rules). A slim activity column on the left of
             every row, centred in the row's height: the replying dot, the number of subagents
             working, or the dot over the number; empty when nothing runs. On the right, centred
             in the row's height, the sigil alone in a slot as wide as the activity column plus 5px
             at the row's edge, so it sits 8px in from that edge (its empty box when it has nothing
             to draw), so
             every title ends at one edge; the facts line, its words led by the time, is drawn on
             every row: line 3 under a summary, draft or reason line, else line 2 itself:

               [=] ~/webapps/sova                                  4
                     • Merge queue retries and holds
                  3    Merge queue history review and…         (3)
                       5h ago · ⑂ 2 ▲ 1 ◷ 1 ✓✓ 3 · Reviewer    ··
                 ├──┤├─────── title column ──────────┤├sigil┤
               activity

             Line 1: at most ONE lead mark (failed turn, TUI, a needs-you kind, unread: the first
             that holds), the draft pencil, the title (bolder when unread), the baton holder.
             Line 2: the summary (or the draft line, or a project's reason line, or, with
             no summary to show, line 3's facts). Line 3: whose and where, the time, the count of worktrees
             that haven't landed, one mark per branch state in its state's colour and the landed
             mark last (each with its count when there is more than one worktree), the profile when it isn't this computer's default, what became of it,
             `restart pending`, extensions' chips. The sigil: the composer's glyph at row size, its
             arc the context used, its number the open alignment questions, a dot per open
             alignment.
        -->
        <li class="session-row-shell session-row-shell-current">
          <a class="list-row list-row-interactive session-row session-row-unread" href="#/s/…"
             aria-current="page">
            <!-- the activity column, drawn only while something runs: inert, aria-hidden, its
                 words in the clauses at the end. Here 3 subagents work while the chat itself
                 waits, so the number pulses (.session-activity-pulse); a replying row adds Busy's
                 dot above it (<span class="session-activity-dot" title="pi is replying in this
                 session"><span class="session-rail-dot"></span></span>), and then only the dot
                 pulses. "99+" adds .session-activity-count-wide. -->
            <span class="session-activity" aria-hidden="true"><span
                 class="session-activity-count text-num session-activity-pulse" title="3 subagents working now">3</span></span>
            <div class="list-main">
              <!-- line 1: the lead mark (aria-hidden, its words hidden beside it or in the clauses
                   at the end), then the title. The open row shows no failed-turn, needs-you or
                   unread mark; TUI shows on every row. Here: the unread dot, beside the number of
                   subagents working on the left. -->
              <p class="list-title" title="Merge queue retries and holds"><span
                   class="session-lead session-unread" aria-hidden="true"></span><span
                   class="visually-hidden">New activity. </span>Merge queue retries and holds</p>
              <!-- line 2: the summary; with no summary to show, line 3's facts come up here -->
              <div class="list-line list-summary-row">
                <p class="list-summary" title="…">Merge queue history review and landing improvements</p>
              </div>
              <!-- line 3: always, led by the time; the marks are aria-hidden, their words in the
                   titles and in the row link's name; while it replies the hidden part before the
                   time reads ", replying, " -->
              <div class="list-line list-meta-row">
                <p class="list-meta"><span class="visually-hidden">, </span><span class="session-time">5h ago</span> · <span class="session-worktrees" title="feat/a in ~/webapps/sova: Needs a fix · …&#10;feat/b in ~/webapps/sova: Queued · 2nd&#10;feat/c in ~/webapps/sova: Landed · as 1a2b3c4&#10;…"><span
                     class="session-worktrees-count" aria-hidden="true"><span class="icon icon-sm"
                     style="--icon:url(/icons/branch.svg)"></span><span class="text-num">2</span></span><span
                     class="session-branch-mark session-branch-mark-fix" title="1 branch needs a fix"
                     aria-hidden="true"><span class="icon icon-sm" style="--icon:url(/icons/alert-triangle.svg)"></span><span
                     class="text-num">1</span></span><span class="session-branch-mark session-branch-mark-queued"
                     title="1 branch queued" aria-hidden="true"><span class="icon icon-sm"
                     style="--icon:url(/icons/clock.svg)"></span><span class="text-num">1</span></span><span
                     class="session-branch-mark session-branch-mark-landed" title="3 branches landed"
                     aria-hidden="true"><span class="icon icon-sm" style="--icon:url(/icons/check-double.svg)"></span><span
                     class="text-num">3</span></span><span
                     class="visually-hidden">2 worktrees: 1 branch needs a fix, 1 branch queued. 3 branches landed. </span></span> · <span
                     class="session-profile" title="Profile: Reviewer"><span
                     class="visually-hidden">Profile </span><span class="session-profile-name">Reviewer</span></span></p>
              </div>
            </div>
            <!-- the sigil, alone on the right, inert, no tab stop; with nothing to draw it keeps
                 its empty box (.row-glyph-empty) -->
            <span class="row-glyph session-sigil" aria-hidden="true"
                  title="Context: 85% used, as of the last reply · 3 open questions">…the glyph: track, arc, 3, one dot…</span>
            <span class="visually-hidden">, 3 open questions</span><span class="visually-hidden">, 3 subagents working now</span>
          </a>
        </li>
      </ul>
    </details>
  </nav>
</aside>
```

This is the **expanded** pane. From 768px up the pane has a second, collapsed form — the spine,
§app.session-list/spine — which replaces the head, the search, the list and the foot inside the same
`aside`. The head's last item is the button that collapses it: an icon button to the **right** of
New Session, a rounded square with a divider and a chevron pointing left (`panel-collapse.svg`).
Below 768px the button is not rendered, because the pane there is the whole screen and has
nothing to collapse into.

The row does not display spec assessment observations or append them to readiness titles.
Its ordinary worktree line, readiness badge, and two-or-three-line anatomy remain as above.

## §app.session-list/spine — The spine

The sessions pane, collapsed. From 768px up the pane is either **expanded** (everything above) or
the **spine**: a 64px (`--spine-width`) column of 44px targets, in the same
`aside[aria-label="Sessions"]`. It is the same pane in a narrower form, not a navigation rail —
Sova still has one destination (§app/shell "No rail and no bottom bar") — so it carries the pane's own
things: New Session, search, the sessions that moved last, the region counts, the live tallies and
the foot's doorways. The code, the CSS and this spec call it the spine; the UI never does. Every
label a person reads says "sessions pane".

```html
<aside class="app-sidebar" aria-label="Sessions">
  <div class="spine">
    <div class="spine-head">
      <button class="button button-icon spine-item" type="button" aria-expanded="false"
              aria-label="Expand sessions pane" title="Expand sessions pane (Ctrl+B)">…panel-expand…</button>
      <button class="button button-icon spine-item" type="button"
              aria-label="New Session" aria-keyshortcuts="Alt+N" title="New Session (Alt+N)">…plus…</button>
      <button class="button button-icon spine-item" type="button"
              aria-label="Search sessions" title="Search sessions (/)">…search…</button>
      <!-- the Overseer entry button (§app.overseer/entry-button), with its unread count -->
      <a class="button button-icon spine-item" href="#/overseer"
         aria-label="Overseer" title="Overseer (Alt+O)">…eye…</a>
    </div>
    <nav class="spine-tiles pane" aria-label="Recent sessions">
      <a class="spine-tile" href="#/s/…" aria-current="page"
         title="{title} · {folder} · {model}{the row link's state clauses}"
         aria-label="{the same string}">
        <span class="spine-monogram" aria-hidden="true">AW</span>
        <!-- at most one: -live (TUI) | -busy (pi is replying) | -working (subagents) -->
        <span class="spine-dot spine-dot-live" aria-hidden="true"></span>
      </a>
    </nav>
    <!-- omitted when all four regions are off screen -->
    <div class="spine-regions">
      <!-- exactly while the Needs you region is shown (§app.session-list/needs-you) -->
      <button class="button button-icon spine-item spine-region" type="button"
              aria-label="Needs you · 2 sessions" title="Needs you · 2 sessions">…alert-circle…<span class="spine-count">2</span></button>
      <button class="button button-icon spine-item spine-region" type="button"
              aria-label="Folders · 4 folders" title="Folders · 4 folders">…chat…<span class="spine-count">4</span></button>
      <!-- exactly while the Organizations region is shown (§app.session-list/organizations); the warn
           dot and the name's waiting clause only while an org session waits on you -->
      <button class="button button-icon spine-item spine-region" type="button"
              aria-label="Organizations · 12 sessions · 2 waiting on you"
              title="Organizations · 12 sessions · 2 waiting on you">…building…<span class="spine-count">12</span><span class="spine-dot spine-dot-warn" aria-hidden="true"></span></button>
      <button class="button button-icon spine-item spine-region" type="button"
              aria-label="Archive · 40 sessions" title="Archive · 40 sessions">…archive…<span class="spine-count">40</span></button>
    </div>
    <!-- omitted when both tallies are 0 (the agents tally: only a complete 0) -->
    <div class="spine-stats">
      <button class="button button-icon spine-item spine-stat" type="button"
              aria-label="7 agents working now: 2 sessions and 5 subagents. Output tokens a minute: 48k over the last 5 minutes, 12k over 30. Replies still being written aren't counted yet."
              title="{the same}">…agents-working…<span class="spine-count">7</span></button>
      <button class="button button-icon spine-item spine-stat" type="button"
              aria-label="2 sessions open in a TUI" title="2 sessions open in a TUI">…terminal…<span class="spine-count">2</span></button>
    </div>
    <div class="spine-foot">
      <!-- only while the landing bar shows (§app.merge-queue/landing-bar): opens its detail as a popover -->
      <button class="button button-icon spine-item landing-spine" type="button" aria-haspopup="dialog" aria-expanded="false"
              aria-label="{the landing bar's title}. {its sub line}. {its count in words}" title="{the same}">…icon…<span class="landing-spine-dot landing-spine-dot-{tone}" aria-hidden="true"></span></button>
      <a class="button button-icon spine-item" href="#/usage"
         aria-label="{the usage glance sentence, else Usage}" title="{the same}">…usage-coin…</a>
      <!-- §app.resource-monitor/entry-button -->
      <button class="button button-icon spine-item" type="button" aria-label="Resource monitor" title="Resource monitor">…activity…</button>
      <a class="button button-icon spine-item" href="#/agents"
         aria-label="{the Agents row's full sentence}" title="{the same}">…agents-working…</a>
      <!-- while an update this copy can install is waiting (§app.updates/indicator): the name reads
           "Settings · update available" and an accent .update-dot sits at the button's top right -->
      <button class="button button-icon spine-item" type="button" aria-label="Settings" title="Settings (Alt+,)">…settings…</button>
    </div>
  </div>
</aside>
```

- **Collapsing and expanding.** Three ways, all the same toggle: the head's
  `.sidebar-spine-toggle` (expanded), the spine's first item (collapsed), and **Ctrl+B** (⌘+B on
  macOS; the default of a rebindable key, §app.keyboard/table) from anywhere in the app, from 768px up. Below 768px Ctrl/⌘+B does nothing and the
  head's toggle is not rendered: collapse is a desktop affordance. Each button says what it will do — "Collapse sessions pane" /
  "Expand sessions pane" — in its `aria-label`, and the same words plus the key in its
  `title`, "Collapse sessions pane (Ctrl+B)" ("(⌘B)" on a Mac), as the key table has it, so a rebind
  shows there (§app.keyboard/hover-text); while an extension's filter is on, the spine's Expand also carries a
  dot, and both say what it means (§app.session-list/extension-filter); `aria-expanded` is `true` on the head's button and `false` on the spine's. The glyphs
  are one drawing mirrored: a rounded square, a divider a third of the way in, and a chevron in
  the wide side pointing where the divider will go — left to collapse (`panel-collapse.svg`),
  right to expand (`panel-expand.svg`).
- **Remembered, per browser.** The state persists in `localStorage["sova:sidebar-collapsed"]`,
  `"1"` collapsed and `"0"` expanded, written through `writeKey` like every other `sova:` key. Anything else reads as expanded. This is the
  one thing about the pane's size that persists — the dragged width still doesn't (§app.shell/resizing-the-sessions-pane) — because collapsing is a standing choice about the screen, not a posture
  for one task, and a pane that springs back open on every reload undoes it.
- **What a toggle says and where focus goes.** Every toggle, by button or by key, announces
  "Sessions pane collapsed." or "Sessions pane expanded." through the one polite live region
  (`announce()`). The pressed button is unmounted by the swap, so focus moves to the toggle of the
  new state — Expand after collapsing, Collapse after expanding — **but only when focus was inside
  the pane at the moment of the toggle**. Ctrl/⌘+B pressed from the composer, or a click with
  focus elsewhere, leaves focus where it was: the toggle must not steal it.
- **The open session stays in sight.** When the spine appears, the open session's tile, if it is
  among the Recent rows, is scrolled into view with `block: "nearest"`.
- **Unfolded only.** Below 768px the stored value is ignored, not cleared: the pane renders
  expanded, as it always has, because folded it is the whole screen. Widen the window and the
  spine comes back.
- **One knob.** While collapsed the app writes `--spine-width` into the inline `--sidebar-width`
  on `<html>`, and `.app` carries `data-spine="on"` (absent when expanded). The grid, the session
  pane's width and `--measure` all read `--sidebar-width`, so they follow with no rule of their
  own, and `.pane-resizer` is not rendered while the stored choice is collapsed (§app.shell/spine-column).
- **The head** — Expand, New Session, and Search sessions. New Session opens the New Session
  dialog, exactly as the head's button does. Search sessions expands the pane and moves focus to
  the search field: a search needs the list to show its hits in. Its `title` is "Search sessions
  (/)", the app's hint style (like "Collapse sessions pane (Ctrl+B)", §app.keyboard/hover-text); its
  accessible name stays "Search sessions". The spine's New Session tile is titled "New Session
  (Alt+N)" and named "New Session", its key in `aria-keyshortcuts`; its Settings gear's `title` adds "(Alt+,)". The `/` key does the same thing: while collapsed it expands the pane and
  focuses the field, and expanded it just focuses the field (never from inside a text field).
- **The tiles are Recent** (§app.session-list/recent): the same sessions, in the same order, as many as the
  Settings count says — flat, no folders. A tile is a link to its session, 44 × 44, with a
  two-letter **monogram** in `--font-mono`, computed by `monogram()` in `src/lib/spine.ts`: the
  first letters of the title's first two words, or the first two letters of a one-word title,
  uppercased in the string itself (in code points, so an emoji stays whole). A title with no
  words has no monogram, and the tile shows the `chat` icon instead. The monogram is a
  place-marker, not a name — two sessions can share one — so the tile's `title` and `aria-label`
  are **one string**: "{title} · {folder} · {model}", the folder given the row's own
  treatment (`~`-shortened path, or the remote placement) and the model its short name (a session
  with no model drops that part; the tile keeps the model the row no longer shows), followed by
  the tile's state clauses — ", open in a TUI", ", pi is replying in this session", ", {n} subagents
  working now", and the remote mark's suffix. The open session's tile carries
  `aria-current="page"` and the row's current tint.
  With no Recent sessions the `nav` is still rendered, empty, so the groups below it don't move.
- **One status dot per tile**, top-right, from the row's own lead-mark states and tones:
  `.spine-dot-live` (a TUI has it — `--color-accent`, static), `.spine-dot-busy` (pi is replying —
  `--status-info`, pulsing), `.spine-dot-working` (≥1 subagent working — a hollow
  `--color-ink-muted` ring, pulsing). A tile has room for one mark, so it shows the first that
  holds of **TUI, Busy, working** — the row's lead-mark order (§app.session-list/content-rules).
  The tile's name still says all of them.
- **Region counts.** Needs you, Folders, Organizations and the Archive, each an icon over its count and named
  "{Region} · {n} sessions" in its `title` and `aria-label` (Folders counts folders: "Folders · {n}
  folders", 1: "1 folder") (Organizations adds " · {k} waiting on you"
  and a warn dot at its corner while an org session waits, §app.session-list/organizations). **A button is shown exactly when its
  region is on screen in the expanded pane**, and `n` is the count that region shows now: with no
  search, the plain totals ("12 folders", "321 sessions"); with a search on, each region's hit
  count — "4 folders" while the Folders head reads "4 of 12", "5 sessions" while the
  Archive's reads "5 of 321". Needs you's count is its rows, search or not. One rule decides both
  the region and its button (`showNeedsYou` / `showTop` / `showOrgs` / `showArchive` in `Sidebar.tsx`); a button derived from anything else, such as the Archive's
  total, is a door onto a region a no-hit search has removed. When neither region is on screen
  the whole `.spine-regions` box is omitted, not only its buttons — an empty box still draws its
  divider. Pressing a button expands the pane, scrolls that region into view, and moves focus to
  its first row: Folders', the Archive's, Organizations' and Needs you's own
  `<summary>`. Their open state is **left to the user** — it is their stored choice, and the button never
  forces one open. If the region is gone by the time the pane has expanded, focus goes to the
  head's collapse toggle.
- **Live tallies.** The working count (§app.session-list/working-now) — the expanded foot's
  Agents row's own figure (the bare `{n}` whenever known, a floor too, `–` while unknown), named by
  the count's sentence, then the load average's sentence
  (§app.insights/token-velocity): "7 agents working now: 2 sessions and 5 subagents. Output tokens
  a minute: 48k over the last 5 minutes, 12k over 30. Replies still being written
  aren't counted yet." — shown unless the count is a complete 0; and
  "{n} sessions open in a TUI" (every live session, whatever the search filters), only at
  n ≥ 1, with `.spine-stats` omitted when both are left out. They are **facts, not doorways**: nothing
  opens. Pointer users get the sentence as the `title`; a tap raises the same sentence as a toast,
  since there is no hover on touch.
- **The foot** — Usage (`#/usage`), Resource monitor, Agents (`#/agents`) and Settings, the
  expanded foot's two doorways and two buttons, in that order: the monitor sits right after
  Usage, as it sits beside the Usage glance. Above Usage, only while the landing bar has something
  to show, the **landing item**: one icon with a status dot in the bar's tone, named by the bar's
  title, sub line and count in words, which opens the bar's detail as a popover (§app.merge-queue/landing-bar). Resource monitor opens the monitor modal, exactly as
  the foot's button does (§app.resource-monitor/entry-button). The glance sentences are not dropped at 64px, only unprinted: Usage's `title` and
  `aria-label` are the usage glance in full words (`glanceText()`), and Agents' are the Agents
  row's own sentence (§app.insights/sidebar-foot, e.g. "Agents: 7 agents working now: 2 sessions
  and 5 subagents. Output tokens a minute: 48k over the last 5 minutes, 12k over 30.
  Replies still being written aren't counted yet."). Usage
  falls back to "Usage" only when its sentence is empty — no usage cache to read.
  What has no room is the printed text, not the fact.
  A doorway to the page on screen carries `aria-current="page"` and the tint.
- **Layout.** Five groups top to bottom — head, tiles, regions, tallies, foot — each a column
  of 44px items centred with `--space-1` between and `--space-2` above and below, split by
  `--color-border` rules. The tiles are the scroll region (`.pane`) and take the height that's
  left; the other four are pinned. They cost 721px with every item shown (each of the four region doors, two tallies and four foot items is a 44px
  item and its 4px gap; 625px measured at 1400×1000 with three doors and three foot items, plus one door's 48px and the monitor item's 48px), so the tiles keep a floor of one tile (60px), and on a window shorter than that the whole spine scrolls instead. The landing item, while shown, costs 48px more.
  Neither scrollbar is drawn: a 10px bar in a 64px column pushes every item off the shared axis.
  **The cost:** nothing shows that the tiles scroll, beyond the tile cut at the edge. Recent is 5
  by default and 20 at most, and every tile is also a row in the expanded pane.

## §app.session-list/content-rules — Content rules

- **Grouping.** Group by `cwd`. Groups are ordered by their most recent `lastActiveAt`. Rows
  within a group are ordered by `lastActiveAt`, newest first. Each group label shows three
  things:
  - the path with `$HOME` shown as `~` (mono, and case is preserved),
  - the full path in `title`,
  - a count of the rows currently visible.

  Long paths truncate **from the left**, because the leaf folder is what people scan for. The
  `rtl` + `<bdi>` pair in `.session-group-path` handles this. Labels stick to the top while their
  group scrolls.
- **Folder open/closed state.** Every folder is a `<details>` and its label a `<summary>`, in
  every region alike: Folders and inside an Archive date section. The
  whole label toggles it and the chevron rotates 90° when open, as the Archive's sections do, and
  like them a folder is **collapsed by default**: whatever is active already shows in Recent, so a
  folder starts as one line and opening it is how its rows are reached.
  - A folder holding an agent at work — a row pi is replying in (this tab's own run first, then the
    list's `busy`), a TUI session whose status is `Running…`, or a row with subagents working —
    shows one pulsing Busy dot on its head, before the count (`folderActive`), so a collapsed
    folder still says something is running inside it. Its name gains ", an agent is working here".
  - The user's choice per folder lives in `sessionStorage["sova:folder-open-{idPrefix}-{cwd}"]`
    (`"1"`/`"0"`, `folderOpenKey` in `src/lib/folder-open.ts`, written through `writeKey`) for the
    browser session. The region
    prefix is part of the key, so the same folder under Folders and inside an Archive day are two
    separate choices — they are two sections, and one holds rows the other doesn't.
  - It opens **without** changing the stored choice while a search query is non-empty (every hit
    has to be visible); when the search ends it goes back to the stored choice (`folderOpen`).
    Unlike an Archive date section, moving to a session inside it does NOT open it: an active
    session is already in Recent, and the folder keeps the user's choice.
  - A folder builds its rows only once it is first open (by the user, a stored choice or a
    search), and keeps them after it closes again. A folder never opened holds its head and count
    but no rows, so the browser's own find-in-page does not reach them; the sidebar search does,
    since it opens every folder with a hit.
  - The heading keeps its element, its level and its `id`: it sits inside the `<summary>`, which
    is what toggles, and `aria-labelledby` on the `<details>` still points at it. The sticky
    behaviour moves to the `<summary>` — a sticky heading inside a summary has nothing to stick in.
- **Remote sessions.** A session on a remote target (`SessionSummary.target`/`remoteCwd`, else a
  `cwd` under `~/.pi/agent/sova/targets/<target>/…`, which mirrors the remote folder) never shows
  that local placeholder. Its group label reads `terminal` icon, the target's `label` (else its
  name) and `·`, then the remote folder as-is: the target's `$HOME` isn't ours, so no `~` — but
  only while every row in the group runs at that one target and folder (`groupRemotePlaceOf` in
  `src/lib/remote-mark.ts`). A mixed group keeps the plain folder label — the `cwd` itself, `title`
  and all — and claims nothing about its rows, whose own marks say where each one runs. The target
  part never truncates; the folder truncates from the left like a local path. `title` is
  `name (host):/remote/path`. Labels come from `GET /api/targets`, fetched only when the list
  holds remote sessions and again when the set of targets it uses changes; if that fails, the name
  stands in. Search matches the target's name, label and remote folder instead of the placeholder.

  **Row remote mark.** Every remote row carries its own mark among line 3's facts, after the owner
  and host marks (with the Summary line off or no summary, on line 2): a 6px `.chip-dot` in the facts line's own muted ink — the connection dot's idiom
  without its tones, since remote-ness is a property of the row (`SessionSummary.target`/
  `remoteCwd`, per session), not of its group's first row, and a user group can mix remote rows
  with local ones beside them. The dot says "this runs on another host". `title` is
  `Remote: name (host):/remote/path.`. The mark never pulses and can't be taken for
  the replying mark, for the same three reasons the connection dot can't: it lives in the facts
  line, not before the title, it is smaller, and it never pulses. It comes before the time, with
  the other whose-and-where marks. Like the sigil it is inert (`title` and nothing else), with one difference: the row link's accessible name ends
  with a short hidden clause (", remote on {target}"), because which rows are
  remote is a fact a session is picked by, not a number watched one at a time.

  **Connection dot.** While a chat on that target is open in this tab, a 6px `.chip-dot` sits
  right after the target's label, before the `·`: success tone for `connected`, error tone for
  `unreachable`, the label's own muted ink for `last ok`, `checking…` and `no status` — the same
  reading as the head chip (§app.shell/remote-session-chips), from the freshest report among
  this tab's open chats on that target. It is `role="img"` with `aria-label="connection: <word>"`
  and a `title` starting `Connection: <word>` then the chip's hover text. It can't be taken for
  a row's replying mark: it lives in the group label, not before a row's title, it is smaller, and it never
  pulses. With no chat open on the target there's no dot, since nothing is reporting. The
  always-on remote chip (§app.shell/remote-session-chips) lives in the session head and Session
  detail, not here: a uniform group's label and every remote row's own mark already say what and
  where, so the connection dot stays the sidebar's one mark that needs a live report.

  ```html
  <h3 class="list-group-label" id="t-2" title="acme-prod (192.0.2.10):/home/deploy/acme-site">
    …terminal, icon-sm… <span>acme prod</span>
    <span class="chip-dot chip-success" role="img" aria-label="connection: connected" title="Connection: connected …"></span>
    <span aria-hidden="true">·</span>
    <span class="session-group-path"><bdi>/home/deploy/acme-site</bdi></span>
    <span class="text-num">2</span>
  </h3>
  ```
- **The row's frame.** Every session row keeps a slim **activity column** on its left, the same
  width on every row (24px, `--space-5`) whether or not it shows anything, so every title starts at
  one edge. It has at most three lines, and to their right, at the row's right edge, a **sigil
  slot** matches the activity column plus a 5px nudge at the edge (29px): the 18px sigil, centred
  in the row's height, sits 3px from the text, as the activity column's centre would put it, and
  8px in from the row's right edge, so it doesn't crowd the edge. A row with nothing for
  the sigil to draw keeps its empty box, so every title ends at one edge too and the sigils make one column down the
  whole list. There is no time column: the time leads the facts line. Lines 2 and 3 run under the
  title's column, never under the sigil or the activity column.
  - **Line 1:** at most one lead mark, then the title (below).
  - **Line 2:** the summary, or the draft line or reason line that stand in its place; with no
    summary to show, line 3's facts ("A row with no summary line" below).
  - **Line 3:** the row's facts, its words led by the time (worktrees, branch states, a profile
    that isn't this computer's default, `restart pending` and the like). Every row has a time, so
    every row has a facts line: line 3 under a line 2 of its own, else line 2. A row is two or
    three lines and never more.
  - **The pane is narrower than the row wants.** At any width the title, the summary and the
    facts give way first (each truncated with an ellipsis, the facts from their end); the time,
    the sigil and the activity column never shrink, and the time never wraps and is never cut.
- **The activity column.** What is running in the chat, centred in the row's height, on two-line
  and three-line rows alike:
  - **Replying**: the replying mark, Busy's bare 7px dot in the info colour, pulsing, while pi
    replies in the session (this tab's own run first, then the list's `busy`) and nothing holds it
    in a TUI. `title` "pi is replying in this session", or the provider-limit sentence while its
    request waits (§app.provider-limits/waiting-shown), which the row's name then adds too. The dot
    is the row's one replying sign on screen: the facts line keeps showing the time, and the row's
    name says ", replying, " before it.
  - **Subagents working**: the number of subagents working (`live?.workers?.working ≥ 1`), a
    small muted figure, "99+" past 99, `title` "{n} subagents working now" ("1 subagent working
    now"). It shows whatever else the row shows: on a replying row, a TUI row and a row with a
    lead mark before its title alike. The row's name says ", {n} subagents working now".
  - **Both**: the dot over the number, the pair centred together.
  - **Only one thing pulses**: the dot, or the number when there is no dot. A number with no dot
    means subagents are working while the chat itself waits.
  - **Nothing running**: the column stays, empty.

  Like the sigil it is `aria-hidden`, with its words in the row's name, and inert: no tab stop and
  no press of its own; pressing it opens the chat, like the rest of the row. It is drawn inside
  the row's own box, so it never reaches a folder's guide line (§app.session-list/guide-lines).
- **Hover words and the details card.** Each `title` this section gives a row's parts is its
  hover words while Session details on hover is off, and on a touch-only device. While it is on
  and the device has a mouse, those `title`s don't show and the row's details card says them all
  (§app.session-list/hover-card).
- **Row line 1.** One lead mark at most, then `SessionSummary.title`, truncated to one line, with
  the full title in `title=`. The server shows "[preview link]" in place of a preview link this host
  keeps (§app.project-overseer/previews) in every title, `originalTitle`, summary line, draft
  preview and reply error, before it cuts any of them, so no part of one is ever listed.
  `Untitled` renders in `--color-ink-muted`. An unread row's title is set one weight bolder
  whichever lead mark it shows (never on the open row). Between the lead mark and the title comes
  the draft pencil (an unsent draft in the composer, §chat.composer/behavior, this tab's own
  answer first; never on a never-sent row, whose line 2 already says it), its hidden word
  "Draft. " in the row's name; after the title the baton holder's name, muted (" · {name}",
  §app/baton). The row shows no profile icon before its title: a profile that isn't this
  computer's default is named on the facts line ("The profile on the facts line" below), and every
  profile is in its chat (§chat.profiles/after-first-message).
- **The lead mark.** One mark in one slot before the title, the first that holds:
  1. **Failed turn**: the `alert-circle` glyph in the error colour, when `turnError` is set: the
     last turn stopped with an error since you looked (§app.overseer/seen). Its `title`: "The
     last turn stopped with an error: {message}", or without a message "The last turn stopped
     with an error."; hidden words "Turn failed. ".
  2. **TUI**: the word `TUI` in small mono capitals in the accent, static, with no dot and no
     plate: a terminal pi holds the session (`live` is set). `title` "Open in a TUI · pid {pid} ·
     {status}"; the row's name ends ", open in a TUI".
  3. **A needs-you kind**, the first that holds of: asks you something (`chat`), waiting on a quiet
     team (`clock`), done but not checked (`check`), each in muted ink, never the accent; and may
     be looping (`refresh`), in the warning colour, for the session itself or one of its subagents
     (§app.decisions/attention-signals, §app.decisions/asks-user, §app.decisions/team-stall). Open
     alignment questions are never a lead mark: they are the sigil's number (below), so a session
     with open questions whose last reply also asks shows the ask. A kind's `title` says the fact in
     one sentence, then its source: "The last reply asks you something." (by ask kind: "The last
     reply waits on your decision." / "… your approval." / "… information from you."), "Waiting on
     subagents that have gone quiet.", "The last reply says it's done, but names something it
     didn't run or check.", "The last turn looks like it went in circles." / "A subagent looks stuck.", then
     "Guessed by {provider}." or "From code.". Its hidden words: "Asks you something. ", "Waiting
     on a quiet team. ", "Done, not checked. ", "May be looping. " / "A subagent may be stuck. ".
     Done, not checked is news: gone once the session is seen after it was classified; asks-you
     stays until the user answers.
  4. **Unread**: the 7px dot in the accent, when `unread` is set: activity since you last looked;
     hidden words "New activity. ". A failed turn takes its place and never sits beside it (an
     errored reply since you looked is new activity too). An unread row whose lead is another
     mark still says "New activity. " in its name, and its bolder title says it on screen.

  Each mark is a shape of its own, so its colour is never the only signal, and each is
  `aria-hidden`, with its words in the row's name. On the open session's row the failed-turn,
  needs-you and unread marks never show (you are looking at it), and no needs-you kind shows while
  this tab runs a turn there; TUI shows on every row. Replying and subagents working are never a
  lead mark: they are the activity column's (above), so a row with subagents working still shows
  its own lead mark before the title. No lead mark moves; what moves on a row is the activity
  column's dot or number, one thing at most.
- **The time.** Relative `lastActiveAt` ("just now", "4m ago", "2h ago", "yesterday",
  "Mar 4"; from another year the full date, "Dec 14, 2025"), muted mono at the facts line's own
  `--fs-micro` (11px at the default size), the first of the facts line's words (after only the
  whose-and-where marks), on line 3 or, with no summary to show, line 2. It is a time on every row, a replying one included: it never reads
  "replying" (the activity column's dot says that). A longer time takes its room from the facts
  after it, never from the title or the sigil, and no row widens anything for it. In the row's
  name it follows line 2's text after a ", ".
- **The sigil.** On the right of every row, centred in its height: the composer's waiting glyph drawn at 18px
  (§chat.composer/waiting-badge), the same shape the Agents board's and a project Sessions tab's
  rows draw at 22px (§app.insights/team-cards), its number kept at the 22px glyph's size so it
  stays legible, plus one dot under it per open alignment, as the
  composer's glyph draws them; the board's glyph keeps drawing none.
  - **Its arc** is the context the last reply left filled, the same reading as the head's gauge
    (`contextStep`): muted, the warning colour from 80% and the error colour from 95%. With no
    reading (no window known, no reply yet, or just compacted) there is no ring at all, track
    included (§chat.context-window/sidebar-ring).
  - **Its number** is the session's open alignment questions by the composer's own rule
    (`SessionSummary.alignOpen`): every open question for as long as its alignment is open, on the
    open chat and while the chat replies too (§chat.alignment/session-mark). It never shows 0, and
    reads "99+" past 99. It has no numeral for option cards.
  - **With nothing to draw** (no reading, no open alignment) the sigil keeps its empty 18px box,
    so every row's title ends at the same edge.
  - **Hover words**: its `title` is the context sentence, then the questions: "Context: 24% used,
    as of the last reply · 3 open questions" ("1 open question"); with alignments open but every
    question decided, "· 2 alignments open, all decided" ("1 alignment open, all decided") in
    the questions' place; without a reading, only the questions part; with no open alignment, only
    the context part.
  - **Pressing it does nothing of its own.** It is part of the row link: a press opens the chat,
    as anywhere on the row. It is no tab stop, and it is `aria-hidden`: the row link's name says
    the open questions in words (", 3 open questions"), and stays silent about the context
    (Accessibility).
- **Draft rows.** An empty husk — a session whose file holds no user message and no command run
  from shell mode anywhere (§chat.shell-mode/card: a chat holding only commands is listed, as `Untitled`,
  and the empty-husk cleanup keeps it) — is never
  listed, except: **a husk with a stored draft is** (§chat.composer/behavior, Drafts), or showing a
  playbook's card, previewed `Playbook: {title}` (§chat.playbooks/run-card), and so is a husk that
  carries a profile (§chat.profiles/singleton), as an ordinary `Untitled` row, and so is a project's
  Setup chat waiting for its first message (§app.project-setup/opening), listed by its title. The server sends it
  with `SessionSummary.draftPreview`, the draft's first non-empty line cut to about 80 characters.
  A draft holding only images counts too, and its preview is the count: `1 image`, `2 images`.
  The row keeps its `Untitled` title in `--color-ink-muted`. Line 2 leads with the `pencil` icon,
  then the preview, in place of a summary, with the Summary line switch on or off (a husk has no
  outline, so no topic count). The icon is decorative; the row's accessible name and the
  preview's `title` both say `Draft: {preview}`. That keeps a new chat you typed in from vanishing
  on reload. Send the draft and it becomes an ordinary row; clear it (or close the card) and the
  husk drops out again. Line 3 follows only when the row has something for it, as on any row.

  The pencil is pinned to the line box (`--fs-micro` × `--lh-micro` square, not `.icon-sm`'s
  16px), never shrinks, and takes `--color-ink-muted`, so a draft row is exactly as tall as its
  neighbours and the icon stays quieter than the preview beside it.
- **Row line 2.** `SessionSummary.outlineGist`, the outline's "overall" line from the session's
  latest `topic-outline` snapshot: **what the session is for**, not what the agent is doing this
  second. The line truncates after a few words in a narrow pane, so what stands there has to be the
  thing that makes this session recognizable — "Sova theming: palette, fonts, Themes tab", never
  "The round is committed as dc63576 with …". Snapshots written before the gist existed fall back
  to `outlineNow`, the rolling "now" line, so those rows keep the line they had. The snapshot is
  the last one in the file however far back it lies — the same one the thread's Current goal strip
  opens with (§app/insights) — not only one near the end: the server reads back from the end until
  it finds one, once per file, and after that reads only what is appended. `--fs-micro` in
  `--color-ink-2`, one line truncated with an ellipsis. `title=` carries the full line, and the
  "now" line under a `Now: ` label when it says something else — the latest activity is one hover
  away, never in the row. A row's project or organization reason line (`detail`, the Needs you
  and project rows' sentence) and a never-sent row's draft line take line 2 in its place, with the
  switch on or off. The row shows no topic count anywhere: the count is in the chat's outline
  (§app/insights).
- **A row with no summary line.** A row shows no summary while Settings → General's **Summary
  line** switch is off (§app.settings-dialog/general), and, with the switch on, when its session
  has no summary to show (no outline: older sessions, or topic-outline off). Such a row is **two
  lines**: line 3's facts, the time first, move up into line 2, and line 3 is never drawn. Every
  row has a time, so line 2 is never empty and no topic count stands in for it. The draft line
  and the reason line keep line 2, with the switch on or off, and the facts then take line 3.
  So with the switch on, every row with a summary is three lines.
- **Row line 3: the facts.** Drawn on every row (on line 2 when the row has no line 2 of its
  own); one line, never wrapped, in the meta's muted voice, in this order:
  1. **Whose and where**: the owner's two-letter mark, when an extension declares the people
     sessions belong to; the host mark (a peer's name, with its state word when it has one,
     §mesh.compatibility/marks); the remote dot ("Remote sessions" above). These three never shrink.
  2. **The time** ("The time" above), the first of the line's words, on every row.
  3. **Its worktrees and their branch states** (below).
  4. **Its profile**, only when it isn't this computer's default ("The profile on the facts line"
     below).
  5. **What became of it**: `Compressed` (§app.session-list/archive-compression), `Moved to
     {device}` (§app.transport/moved-row), `job running` (a shut-down chat whose background job
     still runs, §app.background-jobs/pane).
  6. **The readiness badge**: `restart pending` (§chat.worktrees/readiness). A row never shows a
     follow-up count.
  7. **Extensions' chips**, at most two (§app.extensions/row-chips).

  Every fact after the time takes a ` · ` before it ("5h ago · ⑂ 2 · Reviewer"); the
  whose-and-where marks take none. The model is never on the row: it is in the chat. After the whose-and-where marks
  the line truncates from its end, so the chips give way first, then the badge, then the words of
  what became of it, then the profile, then the branch marks, the worktree count last. The
  time, like the whose-and-where marks, never shrinks and is never cut.
- **The labels line.** A row whose session carries a label an extension shows on rows
  (§app.extensions/shown-labels) gets one more line after its facts line, in the facts line's muted
  voice: the values joined by ` · `, one line, never wrapped. It is in every list of session rows (the
  sessions pane, the Agents board, a project's Sessions tab), local and linked computers' rows alike. A
  row with none is exactly the row it was.
- **The profile on the facts line.** A row names its chat's profile only when it isn't this
  computer's default (§chat.profiles/default), so the many chats on the default show nothing for it
  and the few elsewhere stand out.
  - **Which profile.** The one the chat started on, the same one its head chip names
    (§chat.profiles/after-first-message, `SessionSummary.profile`). A later switch of the chat's
    profile (§chat.profiles/switch) doesn't change what its row names or whether it shows one.
  - **On the default or not** is decided exactly as the profile picker decides which card carries
    the Default chip (§chat.profiles/picker), by one rule both share: the chat's profile is found
    among the listed profiles, and a profile that is one half of a joined profile
    (§chat.profiles/joined) counts as that profile, so a chat started on the session half of the
    default shows nothing. A custom pick (Custom…) is never the default. A chat with no profile (an
    older chat, one started while there was no default, or on a default with helpers alone) shows
    nothing, as on the default. With no default at all, every chat with a profile names it.
  - **How it reads.** The profile's name alone, no icon, in the facts line's own muted ink, never
    the accent; a name longer than 16 characters' width (`16ch`) ends
    in an ellipsis, so it never pushes the rest off the line. `title` "Profile: {name}" (a
    project's profile: "Profile: {name} · {project}"). The row's name says "Profile {name}" with the
    other facts. It is no tab stop and has no press of its own.
  - **Where.** On the facts line, after the time and the worktrees: line 3 under a summary, line 2
    with no summary to show ("A row with no summary line" above). It never changes a row's height:
    the facts line is always drawn.
  - **Knowing the default.** The list reads this computer's default once, when it first shows a
    row with a profile; until that read has answered (or if it never does) no row names a profile,
    so a name never shows and then goes, and a later read that fails keeps the default it knew.
    Changing the default in Settings → Profiles updates the rows at once in that window (its
    answer is taken as the new default), and in other open windows the next time they come back
    into view, when each reads it again; rows then compare with the new default, so
    chats on the old default start naming it and chats on the new one stop. A connected host's rows
    are on that host's profiles, so they compare with that host's default, never this computer's,
    and name no profile while it isn't known.
- **Worktrees and branch states.** A row whose chat shows the worktrees control
  (§chat.composer/worktrees-control) — every session but an Overseer or a project Overseer, a
  worker's, a baton's and a target session's included — shows, once its branches are first read:
  - **The worktree count**: the `branch` glyph and the number of worktrees the session tracks
    that haven't landed, counted as the chat counts them (every worktree it tracks that isn't
    dropped, a forked chat's inherited ones included) less the landed ones, which the landed mark
    counts. None left, no count, never "0": a session whose every branch has landed shows the
    landed mark alone ("✓✓ 11"), and one with none landed shows the count as before.
  - **Then one mark per branch state that holds**, each the state's own symbol, in the chat
    headline's order: needs you (`alert-circle`), needs a fix (`alert-triangle`), waiting for the
    merge thread (`chat`), ready (`check-circle`), done (`check`), checking (`progress`, still: it
    never spins), queued (`clock`), and last **landed** (`check-double`, two ticks). Each mark and
    its count take the state's colour, as a row's
    branch mark did before the row showed one per state: ready, done and landed green, needs you amber,
    needs a fix red, waiting for the merge thread and queued blue, checking the accent colour. The
    worktree count stays in the line's muted ink. The colour is never the only sign: each state
    keeps its own shape, its hover words and its words in the row's name. Each counts every branch in its state (two checking branches read 2, where the
    chat's headline says "1 checking"). Beside each mark sits its count when the session has more than one
    worktree (landed ones included: "⑂ 3 ⚠ 1 ✓✓ 8"); with one worktree the mark stands alone (a
    chat whose one worktree has landed shows the double check alone, no number). A worktree in no
    such state (in progress, say) is in the count only.
  - **Landed** is what the Agents board and a project's Sessions tab group as landed: a branch
    that reads **Landed**, **Merged** or **Landed · cleaned up** in its chat's Worktrees window
    (§chat.composer/worktrees-control). The landed mark counts those and ⑂ counts the rest, so
    the two add up to the chat's worktrees. Near misses stay under ⑂ in their own state: **Stale**
    (merged, with uncommitted changes on top), **Drafts to land** (the code landed, its spec
    drafts didn't), **Removed** (the folder gone and the work not known to be merged), and a
    branch pushed or requested on a host that the host hasn't merged yet. A landed branch keeps
    counting for as long as its chat tracks it, its folder removed or not and the chat archived
    or not: the mark is a lasting tally of what the chat shipped, and it never fades by itself.
    It stops counting only when the branch gets a real new commit or uncommitted changes (it then
    reads its own state again) or its chat drops the worktree. **The cost, plainly:** in a forked
    chat, a branch inherited from the original chat whose folder was removed after it landed
    reads Removed on the row, since the row has no record of what became of it, so it stays
    under ⑂ there, though the chat's own Worktrees window reads it Landed · cleaned up.
  - **Each state is counted by the chat's own rule**, over the same queue rows its composer
    control counts, so a row and its chat never disagree once the row has caught up. Ready means
    exactly what it means there (a served branch Ready to land, never one Not marked done; an
    unserved Done is the done mark, never counted as ready), and a branch counts as needing a fix
    only while its chat's row reads back with the chat, approved and waiting for a fix, or paused:
    never once its fix is checked and it is back in line, once it waits for the user's decision
    (that is needs you), once it is removed from the queue, or once it is merged or its worktree
    folder removed (§chat.composer/worktrees-control "Your Land stands while its chat fixes it").
  - **No words on the line.** Each mark's hover words say it, one branch and many: "1 branch
    needs you", "2 branches need you", "1 branch needs a fix", "2 branches waiting for the merge
    thread", "3 branches ready", "1 branch done", "2 branches checking", "1 branch queued", "1
    branch landed", "8 branches landed". The
    worktrees' `title` (the count with its marks) lists each branch in
    the Worktrees window's words, its branch in its place (§chat.worktrees/place), state and detail
    or reason ("feat/x in AmalMoney: Queued · 2nd", "feat/y in ~/code/tools: Needs a fix ·
    {reason}"), then the after-merge lines (the branch status line and each routine follow-up,
    §chat.worktrees/readiness). The symbols and figures are `aria-hidden`; the row link's name says
    the worktrees that haven't landed and each state in words, then the landed ones in a sentence
    of their own ("3 worktrees: 1 branch needs a fix. 8 branches landed."; with no state, "1
    worktree."; all landed, "11 branches landed."). No mark is a tab stop, and pressing one does nothing of
    its own: it is part of the row link, which opens the session.
  - Merged and landed worktrees are counted by the landed mark, never by ⑂. Archived rows show these the same way as every
    other row. They follow the merge queue: a change the queue makes reaches the list within
    seconds, as the queue publishes it, a queue's first view after a server start included.
    Reading a row runs no queue view unless the list has none of that queue yet, and the git facts
    under a row are kept while the repo's refs don't change (§chat.worktrees/readiness). A landing
    reaches the landed mark the same way, within seconds of the queue landing it ("How far a row
    can lag its chat" below). The session pane's Worktrees section is unchanged; the chat's own
    worktrees control and its window's summary say "{n} landed" with the double check only when
    every branch has landed (§chat.composer/worktrees-control).

  **How far a row can lag its chat.** A chat reads its worktrees for itself; a row shows what the
  list last read and catches up on its own. These are the known bounds:
  - **Git's facts** reach the row at its next read, on the session's own cadence
    (§app/idle-git-cache): at once when its worktree's or base's refs move, five minutes at most
    while it is idle. The times below say how long an answer is kept; the row shows the new one at
    the read after that.
  - **A request landed or closed on the host** (§app.merge-queue/requests): up to 180 seconds while
    nothing reads the queue's view and the host can be read, which is how often the queue asks it.
  - **A read that failed.** A failed "already merged" check reads as not merged, and a setup read
    that reached the target's commit but not its definition reads as not set up: each stands until
    the refs it rests on move, 30 minutes at most. A setup read that found no commit is never kept.
  - **A tree nothing can stamp** (its folder has no `.git` left, or its refs are in a reftable):
    its "already merged" answer stands up to five minutes, and with no `.git` left its project too.
  - **Anything else no stamp sees**: the "already merged" answer, the merge setup and the queue's
    view stand 30 minutes at most. Switching a project's merge queue off or on is not one of them: it
    clears what the list kept for that project, so the row's next read, at once, follows it
    (§app.merge-queue/switch).
  - **An archived row** with nothing running keeps its last read (§app/idle-git-cache) while its
    queue entry still follows the queue. One whose queue view failed has no queue to follow, so it
    stays without its queue entry until its chat opens, its file or row changes, or a queue starts
    or gains its repo.


  The muted readiness badge says "restart pending" and nothing else: never a follow-up count (what
  the follow-up check finds is the "Open work" line in the worktrees' `title`,
  §chat.worktrees/readiness), never the word "merged" and never the ready or waiting phrases, which
  the branch marks and their words carry. A leftover worktree is only in a `title`, never counted.
- **No assessment line.** Session rows display no spec assessment observations; the ordinary
  row anatomy and geometry apply without an assessment-line exception.
- **Sizes at the narrowest pane.** The row's padding is `--space-2` (8px) top and bottom; the
  activity column (`--space-5`, 24px) is its left inset, so its text starts 24px in, and the sigil
  slot (`--space-5` plus a 5px nudge, 29px: the 18px sigil 8px from the pane's edge and 3px from
  the text) is its right inset, so its text ends 29px from the right edge. Every row's title column is
  the same width, whatever its time: no row widens anything for a long one. So at the narrowest
  pane (300px) the title column runs about 246px in Recent, and about 321px on a 375px phone (251px
  and 326px measured at 89085b05d, less the nudge's 5px). Lines 2 and 3 run under the same title column. Nothing
  wraps (`white-space: nowrap`, text truncating with an ellipsis), nothing clips, and the document
  never gains a horizontal scroll (checked at 300 and 320px panes and on 375 and 390px phones).
- **Row height.** Every row is two or three lines, one more with a labels line, and its height follows from them alone: the lead
  mark sits in the title's line box, the time, the branch marks and the profile in the facts
  line's, and the activity column's dot and number (about 21px together) and the 18px sigil are
  centred in the row's height, so none of them grows a row. A row with a summary, draft or reason
  line is three lines; any other row two; a labels line adds one more. Each line's box is rounded to a whole pixel (the title's
  21px and the micro lines' 14px at the default size) and a row's text is at least 40px tall, so a
  row is a whole number of pixels at every text size and a row arriving above the view moves the
  list by exactly its height. Measured at 89085b05d with the narrowest sidebar (300px, and a 375px
  phone; both themes, Summary line on and off): a **two-line row is 56px** at every text size and
  a **three-line row 69px** at Medium (68px at Small, 74px at Large), each plus its 1px divider
  (the last row in a list draws no divider), and the **open row** is the same height as any other
  row of its lines. Each row stays one target of at least `--row-height` (44px).
- **Other placements.** None for v1. The open session already shows its own run state (the
  `.run-status` line and the author's `.live-dot`, §chat/transcript), so the session head doesn't
  repeat the replying mark.
- **No live count under the search.** The expanded pane has no `N TUI` tally: each live row
  carries its own `TUI` lead mark, and the collapsed spine keeps its "{n} sessions open in a TUI"
  fact.
- **Selection.** The row link for the open session gets `aria-current="page"`, and the whole row
  is tinted with `--color-accent-tint`. The tint is never the only signal, because the head of the
  main pane repeats the title.
- **Refreshing** (polling or a WS nudge). Update rows in place and never re-show the skeleton.
  Keep scroll position and focus. If the focused row moves, it stays focused.
- **Only the user scrolls the list.** Nothing the app does moves what the session list shows:
  not a refresh, not a click on a row, not a row or a Needs you item arriving or going away above
  what is on screen, not a section above opening or closing on its own, not a search ending, on
  every device (an iPhone or iPad included). Every section, project and row keeps its element
  across refreshes (each is keyed by its id, a row by its path), so a refresh never tears down and
  rebuilds what the user is looking at, and a focused row keeps its focus. The rows on screen hold
  still: the first row in view stays exactly where it was, and what arrives or leaves above it
  shifts the list's scroll offset by its own height so that nothing on screen moves. A row that
  itself moves (into another state group or an open Done, or to another place in its list) or goes
  away is never followed: the next row or section head in view that kept its place holds still
  instead, so a moving row never carries the rest of the list with it. A list
  scrolled to its very top stays at its top, so what arrives there shows. When the user opens or
  closes a section themselves, the head they pressed is what holds still, except where the second
  exception below scrolls the list instead. On a phone, where an open session puts the list away,
  the list comes back where it was. Two exceptions, both presses the user makes: pressing a
  region's count on the side strip (the spine, §app.session-list/spine) scrolls that region into
  view, which is what the press asks for; and collapsing a group from its guide line while its
  head has scrolled out above the list's top scrolls the list so the collapsed head sits at the
  top (§app.session-list/guide-lines "Where you land").

## §app.session-list/hover-card — A row's details card on hover

With **Session details on hover** on (Settings → General, §app.settings-dialog/general; off until
you turn it on), resting a mouse pointer or keyboard focus on a session row opens a card beside the
list that holds everything the list knows about that chat, so its whole picture is one rest away
without opening it. The card holds facts only: no buttons, no links, no footer. With the switch off,
rows are exactly as §app.session-list/content-rules describes them, and nothing of the card runs.

- **Which rows.** Every session row the sidebar draws (§app.session-list/content-rules): Recent,
  groups, folders, projects, organizations, Automations, the Archive, and a search's hits in any of
  them. Needs you's slim rows, the spine's tiles, the Agents board and a project's Sessions tab are
  other rows and keep the hover words they have. The lifted row and the drop overlay's copy of a
  row never open a card.
- **What it says**, top to bottom. A fact with nothing to say is left out, so a quiet chat's card
  is short:
  1. **The title** in full.
  2. **The summary** in full and, when it says something else, the latest-activity line ("Now:
     …"), both whether the Summary line switch is on or off.
  3. **The chat's states** in words, one sentence each, every one that holds, most urgent first:
     the last turn failed ("The last turn failed: {message}"); open in a TUI ("Open in a TUI (pid
     {pid}, {status})."); replying ("Replying now.", or the waiting-for-the-provider sentence,
     §app.provider-limits/waiting-shown); "{n} subagents working now."; what it needs from you (the
     needs-you kind's sentence, §app.decisions/attention-signals); "New activity since you last
     opened it."; an unsent draft ("Not sent yet. Draft: {preview}" on a never-sent chat, else "Has
     an unsent draft."); then a background job still running, the baton's holder, "Moved to
     {device}" and "Compressed". On the open chat's row, as on the row itself, a failed turn, new
     activity and a needs-you kind are left out.
  4. **What a merge left**: the branch status line (§chat.worktrees/readiness), restart owed, not
     pushed, merged worktrees still tracked active, and then the follow-up check's sentence, "Open work (small): {cue}" or "Open work (significant):
     {cue}", quoted in full and set apart on a tinted ground, its words saying what it is so the
     tint is never the only sign (§chat.worktrees/readiness, §app.decisions/merge-followup).
  5. **Facts**, a label and its value each: **Context** ("24% used, as of the last reply"),
     **Open questions** (the count), **Topics** (the count), **Worktree** or **Worktrees**
     (the count of every worktree the chat tracks, landed ones included, so it can differ from the
     row's ⑂; then each branch state that holds, the landed one last ("8 branches landed"), with the
     row's own symbol in the row's colour and its words in the card's normal text colour, then
     up to 6 branches by name with their state and "and {n} more"), **Model**, **Profile** (the
     profile the chat started on, the one the row goes by, named here default or not, a project's
     with its project ("Release · sova"), and ", your default" after it when it is this computer's
     default by the row's rule,
     §app.session-list/content-rules "The profile on the facts line"; "your default" shows only
     once the window knows the default, and a connected host's row is compared with that host's),
     **Folder** (as its folder's label reads, a remote chat's on its target), **Computer** (the
     connected host it runs on, only when it isn't this one), each label the row's labels line shows,
     under its own name (§app.extensions/shown-labels), and **Last active** ("2h ago · {the
     exact date and time}").

  What the list doesn't know, the card doesn't say: open questions are a count, never their
  text; the profile is the one the chat started on, even after a switch; the "Open work"
  sentence is only for the chat's newest merge, only when the check named work, and only while
  attention signals are on; the context reading is as of the last reply, and a chat with no reply
  has none.
- **When it opens.** When a mouse pointer rests on a row for half a second (500ms), or keyboard
  focus rests on the row's link as long; focus a mouse click put there opens nothing. Sweeping the pointer or Tabbing down the list shows
  nothing. Once a card is open, moving to another row swaps it at once, and just after a card
  closes because its row was left (within 300ms) the next row opens without the rest, so the list reads
  down row by row. A touch or a pen never opens it: tap, press-and-hold and the row's menu work
  as without it.
- **When it closes.** When the pointer or focus leaves the row for somewhere that is no row; when
  anything scrolls (the list, or the page under it); on any key but Tab and the modifier keys,
  Escape included, which still does whatever else it does there; on any press, on the row (a
  click, a drag, a hold, the right-click that opens its menu, §app.session-list/row-menu) or
  anywhere else, so whatever a press or a key opens (a menu, a dialog) closes it first; when a row
  is lifted into the drop overlay (§app.session-list/drop-overlay); when the pane collapses into
  the spine; when the window loses focus or is resized; when the page moves to another view; when
  the switch is turned off; and when the row leaves the list. Those closes keep no grace: the next
  row waits its rest again. After a press on a row, that row's card stays away until
  the pointer leaves the row and comes back, so a card never opens over the chat just opened.
- **Where it sits.** From 768px up, 8px to the right of the sessions pane's edge, centred on the
  row's height and kept 8px inside the window's edges, so a row near either end still gets a whole
  card, at most the window's height less 16px; it lies over the left edge of the chat. Under
  768px, where the list fills the window, it is a strip across the window 8px from its sides and
  its bottom edge (clear of the device's safe area), or its top edge when the row's centre is in
  the window's lower half, so it never covers the row, at most half the window high; the strip
  can't scroll, so there it names at most 3 branches and cuts the summary at 3 lines.
- **It takes nothing.** One card for the whole sidebar. It never takes the pointer or the focus:
  it can't be clicked, hovered or Tabbed into, and the pointer passes through it to what is under
  it. It fades in quickly, with no fade when reduced motion is asked for.
- **The row's own hover words step aside.** While the switch is on and the device has a mouse,
  the row's small browser tooltips that the card repeats don't show: the title's, the summary's,
  the lead mark's, the activity column's, the worktrees' and each branch mark's, the profile's,
  the sigil's, the remote dot's, the host mark's and the extension chips'. The card
  says each of them. With the switch off, and on a touch-only device, they stay as they are.
- **Screen readers never hear it.** The card is hidden from assistive technology and never
  announced, and the row link's name is unchanged (§app.session-list/accessibility), so nothing is
  read twice. **The cost, plainly:** what the card adds to the row's name (the model, the context
  figure, the "Open work" sentence) a screen-reader user reads inside the chat, not from the list.
- **Nothing is fetched for it.** The card is built from the session list the window already holds,
  so it opens with no loading and needs nothing new from the server; a fact an older host's row
  doesn't carry is left out.

## §app.session-list/needs-you — Needs you

The top of the list, above Recent: the sessions blocked on you right now — a dialog open, an
errored turn, a subagent that ended in an error, an idle session with open alignment questions
whose branch is not merged (§chat.alignment/session-mark), a baton hand-off (the baton is with you, or a person needs
their link, §app.baton/needs-you), a tour recording waiting for you to sign in (§app.tours/sites), and an option card waiting for your answer (§chat.offers/card); a roster proposal stays a decide item. Then, as a
**softer tier** under the blockers, the turn card's guesses (§app.overseer/attention-digest, soft
items): a reply that waits on you (§app.decisions/asks-user) and a reply that says it is done
without checking. A team gone quiet (§app.decisions/team-stall) is not here: it is a quiet mark
on its row. Neither is a worktree ready to merge or waiting for your OK: that is the row's
branch status (§app.session-list/content-rules "Row line 3"). The blockers are the attention digest's **act** tier (§app.overseer/attention-digest), read
from `GET /api/overseer/attention`, the list the Overseer's "{a} need you" counts — less the
organization sessions (§app.session-list/ordinary-surfaces), which wait in the Organizations
region's own Needs you (§app.session-list/organizations). A registered project's own session (its
overseer's conversations and its builds, which live in its project's block) joins only for a
proposal waiting on you, a `playbook-review` item such as its Setup chat's
(§app.project-runtime/review), with that proposal's button (on a Setup proposal Land, or Run Dry Run
then Merge Branch); its other items, a
failed turn included, stay in its project's block. **The Overseer's count still includes
them, deliberately**: the Overseer reads the whole digest, like the org and project pages, so its
"{a} need you" can be higher than this region's count by the org sessions waiting on you. The digest, not the
session list, is the source: a hosted pending dialog, a worker error and every row's sentence
reach only the digest.

Needs you is a **shortcut, not a place a session lives**, exactly like Recent: every row is still in
Recent (when it moved lately), Folders, its project's block or the Archive, and its group. An organization session is
never a row here. Nothing is moved or hidden elsewhere. A row goes when the thing it waits on is done,
or when you dismiss a chat's row (§app.session-list/needs-you-dismiss), until that chat has something
new.

```html
<!-- First in .sidebar-list, above Recent. Only while it has rows and proactivity is not Off.
     Collapsed until you open it (open: the stored choice, or a search). -->
<details class="sidebar-region sidebar-needs-you" aria-labelledby="r-needs-you">
  <!-- The Groups head's pattern: the <summary> toggles, the <h2> is what the outline reads. -->
  <summary class="sidebar-needs-you-summary">
    <h2 class="sidebar-region-head" id="r-needs-you" title="The 2 sessions waiting on you, newest first.">
      <svg class="icon icon-sm icon-twist" aria-hidden="true">…chevron-right…</svg>
      Needs you <span class="sidebar-region-count">· 2</span>
    </h2>
  </summary>
  <ul class="list">…one slim row each: title, project name muted at the right, the kind word for screen readers only, Dismiss on a chat's row…</ul>
  <!-- only when the digest's 30-item cap dropped act items -->
  <p class="sidebar-region-note">Some sessions may not be listed: this list stops at the 30 most urgent items.</p>
</details>
```

- **Which sessions.** Every session with at least one act item or soft item in the digest, **one
  row per session** however many items it has, joined by path to the sidebar's search-hit list. So the
  search and the host filter narrow it like every other region, and a digest session the list
  doesn't carry is not listed. **The count in the head is the rows**, and the region never lists a
  row the rest of the pane hides.
- **It follows an extension's filter, and says how many it left out** (§app.session-list/extension-filter): while one
  is on, only the waiting sessions that pass it are listed, and a line says "5 more outside this filter", so
  nothing that waits disappears without a word.
- **Order: blockers first, then the softer tier**, each newest first by the session's newest
  item (`since`); ties break on path. A session with a blocker lists among the blockers. The
  softer tier sits under its own quiet label, "Maybe waiting on you", read as the name of its
  list. The head's count is every row, both tiers, by the same rule as the Overseer's "need you"
  count, so the two agree but for the organization sessions the Overseer also counts.
- **A project's deploy items** (`deploy-failed`, `deploy-request`, §app.project-services/deploy-status) belong
  to no session, so they list under the session rows as rows of their own, newest first, narrowed by the
  search (project, folder or sentence), each opening the project page's Deploy tab (`#/projects/<pid>/deploy`). The head's
  count and the spine's door count them too, and the head's title says how many are deploy items ("The
  2 sessions waiting on you, newest first, and 1 deploy item." / "1 deploy item waiting on you.").
- **A project's release items** (`release-ready`, `release-request`, `release-held`, `release-failed`,
  `release-quiet`, §app.release/quiet) list the same way, each opening the project's Releases tab. The
  head's title counts them ("… and 2 release items.").
- **WhatsApp sending down** (`whatsapp-down`, §app.outreach/sender-health), of no session too, lists
  the same way, one row per sender, opening Settings → Outreach. The head's count includes it, and its
  title names it ("… and 1 deploy item and WhatsApp sending." / "WhatsApp sending waiting on you.").
- **Not here: a project's own items.** A held act, a conflict to settle, a project whose
  stakeholder left and a WhatsApp message that wasn't sent belong to a project, not a session: they
  list in the Organizations region's own Needs you (§app.session-list/organizations), after its
  session rows, held acts first and soonest on top, each with **Cancel** (§app.project-overseer/holds),
  a standalone project's held act (one with no organization, such as the release power's waiting
  period, §app.release/power) included.
- **A question stays a question.** When a session's newest item is a waiting card or offer and it also has
  open alignment questions, its row is still that question: its kind word is Question and that sentence comes first in its hover text.
  On its own, or beside anything else, a card or offer row reads as it did.
- **Every row reads the same**, here and in the Organizations region's Needs you
  (§app.session-list/organizations), whatever it is about (words: §design.copy-deck/sidebar):
  - the **title** first: the session's title; on a row of no session what it is, by kind
    ("Deploy failed"), an owner's item its own request, a held act what waits. It is cut off with an
    ellipsis when it doesn't fit, never wrapped;
  - the **name**, muted, at the row's right: the project, "{org} · {project}" for an organization's, else
    the folder's last name ("{name} · {host}" for a session on another host). It takes at most 40% of
    the line and is cut off with an ellipsis past that; the title gives way first.

  **One slim line, and the buttons below when there are any**; the line is never shorter than the tap
  size (`--tap-min`, 44px). **No chip**, a proposal row included (§app.project-runtime/review): the
  row's kind or state word (Question, Failed, Your turn, Running and the like) is drawn nowhere. It is
  said only to a screen reader, after the line's words, and kept on the row's `data-kind-word`.
  **The sentence is hover text only**, on every
  row: the link's `title` is the row's whole title, then every sentence the session has, newest first
  ("3 open questions in al_3 Autonomy settings", "Waiting on a dialog.", "429 rate limited"), with
  summaries hidden in Settings › General too. An item with no sentence adds nothing to it. **No words
  say what the row opens**: "Open Chat", "Read Report", "Open Deploy", their like and the arrow are
  gone; pressing the row opens the same place.

  The rules live in `src/lib/needs-you.ts` and `src/lib/needs-you-row.ts`.
- **Folder paths leave the row** and go to the name's `title`. Two listed projects of one name in
  different folders read "Notes · work/notes", with only as many path segments as tell them apart; two
  items of one project stay plain.
- **The whole row is one link.** It is stretched over the row, one tab stop, with no `aria-label`: its
  name is its text (the title, the name, then the hidden kind word) and the sentence its description. What acts is a real
  button, its own tab stop beside the link, and pressing one doesn't navigate: **Dismiss** on a chat's
  row (§app.session-list/needs-you-dismiss) and, on a line of their own under the title, **Merge Branch** on a proposed
  playbook run (`playbook-review`, §app.project-runtime/review; on a Setup proposal, the proposal's own
  button: Land, or Run Dry Run then Merge Branch), which acts at once and says a refusal's
  reason, and **Cancel** on a held act (§app.project-overseer/holds).
- **Not a session row.** A row here has none of a session row's marks or gestures: no lead mark,
  time on a facts line, sigil, worktree line or merge badge, no press-and-hold, lift or drag, and no menu; a
  right-click is the browser's. The session's own row elsewhere keeps them all.
- **The open session stays listed**, drawn with the current tint like any row: the count is the
  digest's, and a number must match its list.
- **Collapsed by default, openable.** The head is a twist (`<details>`, the Groups head's
  summary-wrapping-`<h2>` form), and it keeps its count while collapsed. Once you open or close it,
  that choice is remembered for the browser tab in `sessionStorage["sova:needs-you-open"]`, `"1"`
  open and `"0"` collapsed, through `writeKey`; only `"1"` reads as open, so with no choice stored it
  is collapsed. **Forced open while a search is on**, without changing the stored choice, so every
  hit is visible.
- **Omitted entirely** when it has no rows and an extension's filter left none out — an empty "Needs you · 0" is a standing alarm at rest —
  and while Overseer proactivity is **Off** (§app.overseer/proactivity), or not yet read. The
  region appearing and going is the signal; Recent's divider moves up with it.
- **Freshness.** App holds the digest once for the page, with no timer: it reads it when the
  session feed opens (and after every reconnect), when the tab becomes visible again, and at once
  when a view's action asks for the session list — a baton strip's Get Link, hand-off, Take Back or
  Approve; between reads the feed pushes each changed digest (`attention`, §app.decisions/push),
  within about 5 s of the change. It hands that value to this region. The server keeps a digest for 3 seconds; an org or baton write that lands drops it, so the read right
  after one says what it changed.
- **The spine** carries its door, "Needs you · {n} sessions", shown exactly when the region is
  (§app.session-list/spine).

## §app.session-list/needs-you-dismiss — Dismiss a chat from Needs you

A chat's row in Needs you can be put away by hand, when you've read it and don't mean to act on it
now. **Dismiss** takes the row out of Needs you and out of every count until the chat has something
new. Nothing about the chat itself changes: its dialog stays open, its question stays unanswered, its
own row elsewhere (Recent, Folders, its project's block, Organizations) keeps every mark, and opening
it shows what it showed before.

```html
<li class="ny-row ny-row-dismissable">
  <!-- No aria-label: the link's name is its text, and its title, the sentence, its description. -->
  <a class="ny-link" href="#/s/…" title="{the chat's title}&#10;{every sentence, newest first}">…title, place, hidden kind word…</a>
  <!-- A chat's row only, both tiers, both lists. A direct child of the row, above the link: it stays at the
       row's right when Merge Branch takes its line. Tab order: link, ×, Merge Branch. -->
  <button class="button button-icon button-ghost ny-dismiss" type="button"
          aria-label="Dismiss {the chat's title}" title="Dismiss">…close…</button>
  <div class="ny-acts">…Merge Branch, Land or Run Dry Run…</div>
</li>
```

- **Which rows.** Every row of a chat, in the global Needs you and the Organizations region's, above
  "Maybe waiting on you" and under it: a chat with a dialog, an error or a proposal included (its Merge
  Branch, Land or Run Dry Run stays), and the open chat's row too.
- **Which don't.** A row of no session has no Dismiss: a deploy, a release, WhatsApp sending, an owner's
  request, a held act, a conflict, a stakeholder, a message not sent. Each stays until what it says no
  longer holds.
- **Showing it.** On a computer the × shows while the pointer is on the row or keyboard focus is on
  the row's link or the × itself, and showing it moves nothing else in the row: its lane is always kept. It is a real button:
  its own tab stop, and pressing it doesn't navigate. On a phone, or any screen with no hover, it is
  always shown, at the full tap size (`--tap-min`).
- **Pressing it.** The row leaves at once and focus goes to the next row's link, else the previous
  row's, else the region's head, else the pane's first head. Once Sova has saved it, the toast
  "Dismissed." with `Undo` shows for the app's action-toast time. If it can't be saved the row comes back
  and the toast says "Couldn't dismiss it." with the reason, with no Undo. The row sends what it covers:
  the chat's newest listed time (§app.overseer/attention-digest), so what the cap cut is covered too.
- **Undo.** Undo puts that row back at once, where its order puts it, as if it was never dismissed: no
  new phone notification or brief comes of what it covered. If the Undo can't be saved the row leaves
  again and the toast says "Couldn't undo it." with the reason. **There is no list of dismissed rows**: once the toast
  has gone, a dismissed row stays away until the chat has something new.
- **Something new brings it back.** A dismissal covers what was waiting when it was pressed, and only
  that. The row returns by itself as soon as the chat has an item that lists in Needs you and is new
  against what was covered: a new reply, more open questions, a new error, a subagent's new error, a
  dialog, a new option or transcript card, a new proposal, a new sign-in wait, the baton coming to you
  again. Looking at the chat, restarting Sova, a covered item going on waiting and a covered item ending
  never bring it back. A reply that adds nothing that lists has no row to bring back: the dismissal
  stands until something does. Once the row is back the dismissal is gone: pressing Dismiss again
  covers what waits then.
- **Archiving.** An archived chat can still raise a blocker, so archiving alone ends no dismissal. A
  record goes when the session's file is gone, or when an archived chat has nothing left that lists.
- **Sova remembers it, not the browser.** The dismissal is saved on the server (`POST` and `DELETE
  /api/attention/dismiss`, a session's path only), in
  `<stateRoot>/needs-you-dismissed.json` (atomic; tolerant on read: a missing or unreadable file hides
  nothing), so it holds across a restart and every window and device agree: a dismissal or an Undo
  drops the server's 3-second digest and reaches the others with the next `attention` push
  (§app.decisions/push), within about 5 seconds. A tab's own press holds only until the first digest
  after the save, so another window's Undo holds there too.
- **Counted nowhere.** The digest itself leaves out what's dismissed
  (§app.overseer/attention-digest), so one filter serves every count: this region's head and the
  spine's door, the Organizations region's `{k} waiting`, its org dot and its spine mark, the
  Overseer's "{a} need you", the overview's Sessions card and project cards, the phone app badge and
  the "{n} sessions need you" notification (§app.notifications/delivery). What reads waits from
  elsewhere than the digest honours it too: the baton's own waits in the Organizations region and an
  organization card's `Needs you · {n}` (§app.organizations/org-cards). With nothing left the region is
  omitted, like any empty Needs you.

## §app.session-list/recent — Recent

Near the top of the list, under Needs you (§app.session-list/needs-you) when it shows, above Groups: the few sessions that moved last, said once more so the one you
want back is the first thing on screen. With 48 sessions across 11 folders, the session you closed
five minutes ago is three collapsed sections down — and it is the single most likely thing you came
for.

Recent is a **shortcut, not a place a session lives.** Every row in it is still in Folders, its project's block
(a session in a project's folder, §app.projects/folder-sessions) or the Archive underneath, or, for a coding session the operator started in a project, among that
project's Sessions in the Projects region (§app.projects/list) (organization sessions are never eligible), or, for a scratch session, in Scratch (§app.session-list/scratch), exactly as a grouped session keeps its row in its region (§app.session-list/groups):
nothing is moved, nothing is hidden, and closing the gap between two copies of one row is not
something the user has to think about. It follows from that that Recent has **no actions of its
own** — no drag target, no remove, no count control. Every gesture a row has, it has where it
lives.

```html
<!-- First in .sidebar-list after the Needs you region, above the Groups region. -->
<section class="sidebar-region sidebar-recent" aria-labelledby="r-recent">
  <h2 class="sidebar-region-head" id="r-recent"
      title="The 5 sessions that moved last. Change how many in Settings, under General.">
    Recent <span class="sidebar-region-count">· 5</span>
  </h2>
  <ul class="list">…session rows, exactly as every other region draws them…</ul>
</section>
```

- **Flat, no folders.** A region without `<details class="session-group">` heads, as each user
group is inside (§app.session-list/groups). At five rows a folder head per row would BE the region, and the folder is already on each row's own meta
line. Rows are the same `SessionRow` as everywhere else, with the same lead mark, time and sigil,
summary line, facts line, menu and accessible name.
- **Not collapsible, and nothing persisted about it.** It is five rows; a twist would be a control
that saves four.
- **Who is eligible.** An ordinary session (§app.session-list/ordinary-surfaces: never an Overseer file
or an organization session, in any state — live, busy, unread or just replied), not archived
(`archived !== true`), whatever profile it runs with (`SessionSummary.profile`, neutral or not: a
profile session is a session like any other here, and the list has no other place that gathers
them) — and deliberately **not** the pane rule
`isTopSession`. A session you ran in a TUI last week and closed is exactly what this region is
for, and the pane rule files that under the Archive. Archiving is the user saying "done with
this", so an archived session never reappears here; that is the one gesture Recent has to honour,
or the archive gesture doesn't work.
- **The operator's own coding sessions are eligible too.** A coding session the operator started in
a standalone project (New Session in the project's folder, or the project's New Coding Session,
§app.projects/folder-sessions: `SessionSummary.project` `{kind: "coding", operator: true}`, no `org`)
is the operator's own thread, so Recent lists it under the same rules (not archived, by activity) while it stays listed among its project's Sessions. A build the project's
overseer started on its own (`kind: "coding"` without `operator`) never is, nor is any session a
server that sends no `operator` marks, nor an organization's. Folders and the Archive are
unchanged: such a session lives in its project's block, and Recent only says it once more.
- **Order: most recently active first**, by `SessionSummary.lastActiveAt`. **That field is the
session file's mtime** and the list carries no other activity signal, so it moves for anything that
writes to the session — a reply, a tool result, an outline snapshot, a background subagent's turn.
It is the honest answer to "what moved last" and NOT an answer to "where was I last", and the
region is named for the former. Ties break on `createdAt` (newer first), then on `id`, so the top
of the sidebar has one order and does not shuffle between polls.
- **The search narrows it** with everything else: Recent is built from the same hit list as the
regions below, so it can never show a row the query has ruled out, and the region disappears when
nothing matches. The rule lives in `src/lib/recent.ts`; the sidebar passes its hits in.
- **How many rows** is a preference — 5 by default, 3 at the fewest, 20 at the most — set in
**Settings › General and nowhere else** (§app.settings-dialog/general). It persists in
`localStorage["sova:recent-count"]`, so it is this browser's, like the theme. A stored value that
is not a whole number in range is the default; a number out of range is clamped.
- **Empty.** The region is omitted entirely — with 0 sessions the sidebar's own empty state is
already saying it, and "0 recent" above "0 sessions" says it twice.

## §app.session-list/groups — Groups

Groups are the user's **own** sections, below Needs you and Recent and above every other region: named folders they make and file
sessions into by dragging a row and dropping it on one (§app.session-list/drop-overlay). They live server-side in
`~/.pi/agent/sova/session-groups.json` (`server/session-groups.ts`), keyed by session id like the
archive, so every tab and every Sova server sees the same groups and clearing browser storage
loses nothing. A damaged file is kept aside and the region starts with no groups; an unreadable
one shows none and refuses every change (500); a newer Sova's is used (§app.server-runtime/state-files). `GET /api/session-groups` lists them; the other routes are in `shared/protocol.ts`.

**A group is additive.** It never moves a session out of its region or out of its own place in the
list: a grouped session still shows under Folders, its project's block or the Archive, so the same row can
appear in a group and below it at once. A session belongs to **at most one** group.

**Who can be grouped.** Every main thread that no organization owns (`canJoinGroup` in
`src/lib/regions.ts`): every ordinary session (§app.session-list/ordinary-surfaces), and a
registered project's own sessions as well — its overseer's conversations and its builds, whether
the operator or the project's overseer started them. A group draws and counts such a session like any
other member while it keeps its place in its project's block; it still stays out of Folders, Needs
you, Recent and the Archive as before. **Organization sessions are never grouped**, like the
Overseer's files and worker sessions: the Groups region never draws one, and the drop overlay's
group tiles, the session pane's `Move into group`, the Overseer and the server
(`POST /api/session-groups/assign`, 400) all refuse it with "Organization sessions stay with their
project." — on the disabled control, as its reason, before the press (the Overseer says the
server's reason in its reply). **Scratch sessions are never grouped** either
(§app.session-list/scratch): the row menu's Move to Group… and the session pane's `Move into
group` are disabled with "Scratch sessions stay in Scratch.", dragging one offers no group at all
(only Delete, §app.session-list/drop-overlay), and the server refuses the assignment with that sentence (409). An assignment made before this rule is kept on the server and not
drawn; a group left holding only such sessions shows as empty. A group opened as a workspace
(§workspace.groups/data) lists exactly the sessions its sidebar group draws, by the same rule
(`groupMembersOf`).

**Every open window sees a change at once.** Creating, renaming, reordering or deleting a group,
and putting a session into one or taking it out (from any window, the session pane or the
Overseer), reaches every open window of this server through the session feed's `groups_changed`
push, written by the group store itself; each window re-reads its groups and its list, with no
reload and no wait for a poll. An older window that doesn't know the push ignores it.

### Anatomy

```html
<details class="sidebar-region sidebar-groups" aria-labelledby="r-groups">
  <!-- The head is the twist: the <summary> toggles, the <h2> inside it is what the outline and
       `aria-labelledby` read (the folder-head pattern, not the Archive's bare <summary>). -->
  <summary class="sidebar-groups-summary">
    <h2 class="sidebar-region-head" id="r-groups">
      <svg class="icon icon-sm icon-twist" aria-hidden="true">…chevron-right…</svg>
      Groups <span class="sidebar-region-count">· 2</span>
      <!-- The region's one action, at the head's right end: there with the region shut. It opens
           the group picker (§app.session-list/group-picker) and makes nothing. Click and keydown
           stop here, as a group's `⋯` does, or they would toggle the region. -->
      <button type="button" class="button button-icon button-ghost group-picker-open"
              aria-haspopup="dialog" aria-label="Open Groups" title="Open Groups">
        <svg class="icon icon-sm" aria-hidden="true">…external…</svg>
      </button>
    </h2>
  </summary>

  <!-- One group: a <details>, like an Archive date section, and collapsed like one too. -->
  <details class="group-section">
    <!-- The twist, the name, the count, the actions — and NO folder icon: a group is the user's
         own name for a set of sessions, not a folder on disk. -->
    <summary class="list-group-label group-label" title="Work">
      <svg class="icon icon-sm icon-twist" aria-hidden="true">…chevron-right…</svg>
      <span class="group-name"><bdi>Work</bdi></span>
      <span class="text-num">4</span>
      <!-- The group's own actions, on its own name row. Always shown, muted until the row is
           hovered or focused. Click and keydown stop here, or they would toggle the section. -->
      <button type="button" class="button button-icon button-ghost group-actions"
              aria-haspopup="menu" aria-expanded="false" aria-label="Group actions · Work"
              title="Group actions">…more…</button>
    </summary>
    <!-- The panel is portaled to <body>, NOT left inside the summary: see "The actions menu". -->
    <!-- `.action-menu`: the model menu's shell at a menu's own width, placed by measuring the
         rendered panel and clamping it inside the window (both axes, both directions). -->
    <div class="model-menu action-menu" popover="auto">
      <div class="model-menu-list" role="menu" aria-label="Group actions · Work">
        <!-- Menu rows are .popover-item (§design/menu-rows); a row with its reason under the
             label is .popover-item.popover-item-detail. -->
        <a class="popover-item" role="menuitem" tabindex="0" href="#/g/…"
           aria-label="Open “Work” as a workspace">…external…<span class="popover-item-text">
           <span class="popover-item-label">Open workspace</span></span></a>
        <div class="popover-item" role="menuitem" tabindex="0"
             aria-label="Rename “Work”">…pencil… Rename…</div>
        <div class="popover-item" role="menuitem" tabindex="0"
             aria-label="Delete “Work”">…close… Delete group…</div>
      </div>
      <!-- Rename… and Delete group… each swap the rows for one screen inside this same menu:
           the name field (§ Renaming), or the question with Delete group + Cancel (§ Deleting). -->
    </div>
    <!-- Its members, flat: no folder level inside a group. -->
    <ul class="list">…session rows, exactly as Recent draws them…</ul>
  </details>

  <!-- A group with no sessions: the note. -->
  <p class="sidebar-region-note">No sessions yet. Drag a session to file it here.</p>
</details>
```

- **Placement.** Above Automations, Projects and Folders, below the search field. The region is always rendered — with no
groups it holds its head, with its `Open Groups` button, and the note "No groups yet. Drag a
session to start one." — because dragging a row is the feature's front door (its overlay's
`+ New group` makes the first group), the way the top region keeps its head when it is empty.
- **Order.** Groups keep their creation order, so a rename or a new group never shuffles the list.
Within a group every member is a row directly under the group's name, newest `lastActiveAt`
first, in one flat list as Recent draws them: no folder head, no per-folder section, and no folder
name on a row. A group is the user's own set, and the folder each member ran in is no part of it.
- **Indent.** An open group draws its own guide line under its chevron, down beside its rows
with its rows one step (`--space-5`) plus a folder's own 4px in, where its folders' rows used to
sit, so no title moved (§app.session-list/guide-lines). Under a group name the line and the step
are what tell its rows apart as the group's contents rather than the next group's; pressing the
line collapses the group.
- **The name row.** Twist, name, count, actions — and no folder icon. A group is the user's own
name for a set of sessions, not a folder on disk, and the icon read as a claim about the file
system that the `cwd` heads of Folders really make.
- **Count.** The region head counts **groups**. Within Groups only, a group's own session count
(every member it draws, the operator's coding sessions included) appears only while that group is
collapsed; an expanded group shows its rows instead of repeating the number. Folders' and the Archive's folder counts
remain visible whether expanded or collapsed. (Folders' head counts folders and the Archive's sessions, never groups.) While
searching the Groups region head reads `· {matching groups} of {all groups}`.
- **The region is a `<details>`**, and it is **collapsed on every page load**. The Groups region
is the user's own curation sitting above the whole list, and it grows without bound as they file
more away; starting it closed keeps the top of the sidebar the same height however many groups
exist, and Projects and Folders — the sessions they came for — stay in view. The twist is the whole head
row, keyboard-reachable like the Archive's.
- **The choice is never persisted.** Not `sessionStorage`, not `localStorage`, not the server:
opening the region lasts as long as the page does and no longer, so a reload always starts closed.
This is the deliberate exception to the Archive's rule (§app/session-list "Regions"), and there is no storage key
to read — `src/lib/group-open.ts` is the whole rule, inputs only.
- **Forced open** — without changing the choice, exactly as the Archive is — while a search is on
(a matching group must not hide its hits). When the search clears the choice answers again, so
a region the user never opened is shut again.
- **A group inside it is a `<details>` too**, like an Archive date section, and collapsed by
default on the same terms: memory only, no storage key, reopened by hand each page.
- **Under an extension's filter** a group says how many of its sessions are outside it, and one it emptied says that
  in place of the note below (§app.session-list/extension-filter).
- **Empty.** An empty group stays visible with `0` and "No sessions yet. Drag a session to file it
here.": it is what a group is when the user makes it, and its tile in the drop overlay is what fills it. While a search is on,
a group with no matching session is left out entirely. Every group reaches this state when its
last member leaves, an older build's `autoDissolve` group included (§workspace.groups/legacy-groups).
- **Creating.** The region makes no group: it has no `+` and no name field. A group is made
where a session is being filed: the drop overlay's `+ New group` (§app.session-list/drop-overlay),
`New group…` in the session pane's `Move into group`, and the Overseer. `POST /api/session-groups`, then the group appears at the end of the region in
creation order.
- **Open Groups.** The region's one action is `Open Groups` at the right end of its head
(`.button-icon.button-ghost` with the `external` glyph, as `Open workspace` has, `aria-label` and `title` "Open Groups",
`aria-haspopup="dialog"`), not a row: a row read as one of the groups and sat inside the list.
On the head it is there with the region shut and while searching, and at the end the name and
count keep their place. It is quiet like a group's `⋯` — the count's muted ink, coming up to full
ink when the head is hovered or it has focus — with the standard 44px target, hung into the head's
right padding so its glyph lines up with the `⋯` of the groups below. It stops its own click and
keydown, as the `⋯` does, so a press on it is not also a press on the summary, and it never opens
or shuts the region. Pressing it opens the group picker (§app.session-list/group-picker). With no
groups it is `aria-disabled` with the reason "No groups yet. Drag a session to start one." as its
`title`, and a press only says that reason through the polite region.
- **The actions menu.** A group's three actions live behind one `⋯` trigger on the group's own
name row, in the `<summary>` after the count — not in a tool row under the section, which cost
every group three buttons' worth of height whether or not anyone wanted them. The trigger is
`.button-icon.button-ghost`, ALWAYS drawn — a hover-revealed one is invisible to a touch user and
a guess to everyone else — in the count's muted ink, coming up to full ink on hover, on
focus-within and while its menu is open. Its 44px target is the standard one; only the glyph is a
step smaller (16px), and the box hangs into the sidebar's right gutter so the dots sit on the edge. It opens the same `popover="auto"` menu §chat/mode-menu and §workspace/groups use: `Open workspace`, `Rename…`,
`Delete group…`. **A control inside a `<summary>` costs two things.** The trigger stops its own
click and keydown, so a press on it is not also a press on the summary. And the menu's panel is
rendered OUT of the summary's subtree (a portal to `<body>`): a popover paints in the top layer
but stays where it is in the DOM, and a `<details>` toggles for a click on anything inside its
summary that has no activation behaviour of its own — which is exactly what a `role="menuitem"`
row is. Measured before the panel moved: pressing `Rename…` collapsed the group under the menu.
- **Opening it as a workspace.** `Open workspace` is the menu's first row, a link to `#/g/{id}` —
the group's members side by side, each a whole chat, with one composer that writes to all of them
(§workspace/groups). An empty group can't be opened as one: the row is `aria-disabled` with its reason under the
label ("Nothing is in it yet. Drag a session into it first."), said before the press rather than
discovered as a blank workspace. The head's `Open Groups` picker
(§app.session-list/group-picker) opens the same `#/g/{id}`, with the same refusal for an empty
group. The section is still the place you file sessions into; the workspace is the place you read
them in.
- **This is where membership changes.** The Groups region (a row dragged onto a group) and the
session details' `Move into group` are where a person puts a session into a group; the workspace
takes members out but adds none (§workspace.groups/group-lifecycle).
- **Renaming.** `Rename…` swaps the menu's rows for the same field, pre-filled, without closing
the menu — one question at a time, and nothing in the list below moves while it is answered. The
name is trimmed, 1–60 characters, and duplicates are allowed (nothing keys on a name).
`PATCH /api/session-groups/:id`.
- **Deleting.** `Delete group…` swaps the menu's rows for the question — "Delete “Work”? Its 4
sessions stay in the list." (empty: "Delete “Work”? Nothing is in it.") — with `Delete group`
(destructive, outlined) and `Cancel`. `Cancel` and Escape both close the whole menu: cancelling a
destructive ask means the gesture is off, not that it should be re-offered. It
removes the group and its assignments and never touches a session file. `DELETE
/api/session-groups/:id`; toast: "Deleted “Work”. Its 4 sessions are ungrouped."
- **Dragging.** Dragging a session row, with a mouse or a thumb, opens the drop
overlay (§app.session-list/drop-overlay). Dropping the row on a group's tile files it there,
dropping it on another group's tile moves it, and the group it is already in is marked `Current`
and does nothing. A grouped row also gets a `Remove from “Work”` tile. A drop says what happened
through `.toast` and the polite region: "Added to “Work”." · "Moved to “Home”." · "Removed from
“Home”." The list's own group sections are not drop targets.
- **Without a pointer** there is no drag: the session pane's `Move into group`
control (the session pane's Session tab, §app.subagents-pane/tabs) is the same change, as a popover radio list
(`role="menuitemradio"`, one row per group plus `No group`) with `New group…` at the end, which
creates the group and moves the session in one step. The Identity list shows the current group.
- **Search.** Groups are filtered by the same query as everything else, over the whole list rather
than one region's slice, and the region disappears when no group matches.

**Accessibility.** The region is a `section` labelled by its `h2`. The group label is a
`<summary>` and deliberately **not** a heading: headings inside `<summary>` are exposed
inconsistently (the same rule the Archive's summary follows), so the outline reads the region's
`h2` and then the group's rows, rather than a heading nobody can rely on. The label is a `<summary>`, so Enter or
Space opens and closes the section and AT announces expanded or collapsed. The `⋯` trigger inside
it keeps the section's own gestures: it stops click and keydown, so Enter or Space on the trigger
opens the menu and does not also toggle the section, and Tab reaches the trigger after the
summary. Escape closes the menu (and any screen it is showing) and returns focus to it. The region
head's `Open Groups` is a named button inside its `<summary>`, and it keeps the region's gestures
the same way: it stops click and keydown, so Enter or Space on it opens the picker and does not
also toggle the region. When the picker closes it hands focus back to `Open Groups`.
Dragging is a pointer gesture only (§app.session-list/drop-overlay): the popover path is what a
keyboard uses. Contrast is the region head's (ink-2 on sunken, 7.65 dark / 7.22 light).

## §app.session-list/group-picker — Open Groups: the group picker

The Groups head's `Open Groups` (§app.session-list/groups) opens a **group picker**: every group as
a tile, in one panel sized to its list, and a press on a tile opens that group's
workspace (`#/g/{id}`, §workspace.groups/routes). It is the drop overlay's shell and tiles
(§app.session-list/drop-overlay) with nothing in flight: no floating card, no target under the
pointer, no `+ New group`, no `Remove from …`, no Archive and no Cancel bar. It makes, moves,
archives and removes nothing; it only opens. The overlay is `src/components/GroupPicker.tsx`; its
tiles keep the drop overlay's row size (`DROP_LIST_FIT` in `src/lib/drag-overlay.ts`).

```html
<!-- Portalled to <body>, position fixed, inset 0, over everything. Only while the picker is open. -->
<div class="drop-overlay group-picker" role="dialog" aria-modal="true" aria-labelledby="group-picker-title">
  <!-- As big as the list, never the window: the drop overlay's own dropListLayout, written
       inline — one 260–320px column, then 2 and 3, then shorter rows, then a scroll. -->
  <div class="drop-overlay-panel" style="--drop-list-w: 320px; --pick-row-h: 52px; --pick-gap: 4px">
    <div class="drop-overlay-head group-picker-head">
      <div class="group-picker-head-text">
        <h2 class="drop-overlay-title" id="group-picker-title">Groups</h2>
        <p class="drop-overlay-hint">Open one as a workspace.</p>
      </div>
      <button type="button" class="button button-icon button-ghost" aria-label="Close" title="Close">…close…</button>
    </div>
    <!-- Row by row across the layout's columns (one full-width column when folded); the grid
         scrolls when the list outgrows the window. -->
    <div class="drop-overlay-grid group-picker-grid">
      <a class="drop-tile group-picker-tile" href="#/g/g1" title="Work">…folder… Work · 4 sessions</a>
      <!-- An empty group: shown, never a link: an `Empty` chip by the name, and its reason
           under it, wrapped and read whole. -->
      <a class="drop-tile group-picker-tile" role="link" tabindex="0" aria-disabled="true"
         title="Nothing is in it yet. Drag a session into it first.">…folder… Home
         <span class="chip drop-tile-chip">Empty</span> · Nothing is in it yet. Drag a session into it first.</a>
    </div>
  </div>
</div>
```

- **The tiles.** One per group, in creation order, each the drop overlay's group tile: a folder
  icon, the name on the first line, and its session count on the second ("1 session", "4
  sessions"), counted as the drop overlay counts them, over the whole list and not the search's
  slice. Every group is shown whatever the sidebar's search, and the region need not be open. With
  no group (the last one deleted elsewhere while it is open) the head's note reads "No groups yet.
  Drag a session to start one."
- **Opening one.** A populated tile is a link to `#/g/{id}`. A press closes the picker and the
  route opens the workspace, split. A modified click (a new tab or window) is the browser's and
  leaves the picker open.
- **An empty group can't be opened**, exactly as the group menu's `Open workspace` refuses it: the
  tile is shown, `aria-disabled`, in the drop overlay's disabled look, with an `Empty` chip after
  its name (the drop overlay's chip, where `Current` sits) and "Nothing is in it yet. Drag a
  session into it first." under it as its title and its second line. That line is never cut to an
  ellipsis: it wraps at any width and the tile grows to hold it, so the reason is on screen, not
  only in a tooltip. A press on it does nothing but say that reason through the polite region.
- **Nothing is being dragged.** The tiles never take the drop overlay's under-the-pointer look
  (accent tint and outline, drop words). Hover and keyboard focus are the plain affordance: the
  sunken fill under the pointer and the standard focus ring. The overlay keeps a normal cursor,
  scrolls its list with a finger or a wheel, and leaves text selectable.
- **Layout: the list's own size.** The drop overlay's shell (fixed to the window under `--scrim`,
  `--color-bg` panel, the head at body size with the hint in caption) — the scrim still fills the
  window, dimming the list the picker opened from — but the panel takes the **list's own size and
  no more**, measured by the drop overlay's own `dropListLayout` (`src/lib/drag-overlay.ts`,
  written inline by GroupPicker): one column of session-row tiles, a second and a third when the
  window's height won't hold it, rows shortened toward the 44px floor, then a scroll inside the
  panel (wheel, finger or keyboard) while the head stays put. So a few groups are a compact panel
  centred on the scrim, like the drop overlay itself, and it grows toward the window only as the
  list does — never a full screen holding one strip of rows. The tiles keep a session row's size,
  never stretched into cards: 52px tall at rest, filled **row by row** across the layout's columns,
  which share the panel's width evenly. An empty group's tile grows only as tall as its wrapped
  reason. Under 768px it is the shell's bottom sheet — the window's full width, one column, as
  tall as its list and no taller. The head carries the close control at its right end, a 44px
  `.button-icon.button-ghost` named "Close".
- **Closing.** The close control, Escape, and a press on the scrim outside the panel close it, and
  nothing changes. Opening a workspace closes it too. However it closes, focus returns to
  `Open Groups`.
- **The drop overlay is unchanged.** Dragging a row still opens it with every one of its targets
  and rules, at its own compact size; the picker only shares its shell, tile look and row size.

**Accessibility.** The picker is a modal `role="dialog"` labelled by its title. Opening it moves
focus to the first populated tile (else the first tile, else the close control), Tab and Shift+Tab
stay inside it (`trapFocus`), and Escape closes it from anywhere inside. A populated tile is a
link named by its own words, the group's name and count, under the hint that says what a link
does, so Enter opens it. An empty tile is still in the Tab
order, `role="link"` and `aria-disabled`, so its reason is read before any press.

## §app.session-list/drop-overlay — Dragging a row: the drop overlay

Dragging a session row doesn't aim at a target in the list. It opens a **drop overlay**: one
compact panel that holds every place the row can go, a target per group, `+ New group`, and
Archive (a scratch row's one place is Delete, below). In the list a group or the Archive region is usually off screen or scrolled away; the
overlay puts every target in view at once, each the size of a session row, as a list the eye
can read without travelling across the window. It grows with the number of groups toward
filling the window, and only then do its rows get shorter. A copy of the dragged row floats over
it under the pointer, so what is being dropped is never out of sight. It
is the same gesture with a mouse and a thumb: one Pointer Events path. The pure rules live in
`src/lib/drag-overlay.ts`, the overlay in `src/components/DropOverlay.tsx`, and the drop in
`Sidebar.tsx`.

```html
<!-- Portalled to <body>, position fixed, inset 0, over everything, toasts included. Only while a row is in flight. -->
<div class="drop-overlay" role="dialog" aria-modal="true" aria-labelledby="drop-overlay-title">
  <div class="drop-overlay-panel" style="--drop-list-w: 320px">   <!-- centred; a bottom sheet when folded -->
  <div class="drop-overlay-head">
    <h2 class="drop-overlay-title" id="drop-overlay-title">Move “<bdi>Fix the build</bdi>”</h2>
    <p class="drop-overlay-hint">Drop it on a group or on Archive. Let go anywhere else to cancel.</p>
    <!-- Only when the row can't join a group: the one reason, once, not on every tile. -->
    <p class="drop-overlay-note">Organization sessions stay with their project.</p>
  </div>
  <!-- Its own size, never stretched (dropListLayout): columns, rows and row height inline. Column-major:
       a column fills top to bottom before the next begins. Scrolls only at the 44px floor; auto-scrolls near its edges. -->
  <div class="drop-overlay-grid" style="grid-template-columns: repeat(1, minmax(0, 1fr)); grid-template-rows: repeat(4, 52px)">
    <div class="drop-tile drop-tile-new" data-drop-tile="new">…plus… New group</div>
    <div class="drop-tile drop-tile-remove" data-drop-tile="remove">…close… Remove from “Work”</div>   <!-- grouped rows only -->
    <div class="drop-tile drop-tile-current" data-drop-tile="g1" aria-disabled="true">…folder… Work <span class="chip">Current</span> · 1 session</div>
    <div class="drop-tile" data-drop-tile="g2">…folder… <bdi>Home</bdi> · 3 sessions</div>
  </div>
  <div class="drop-overlay-bar">
    <button type="button" class="drop-tile drop-tile-cancel" data-drop-tile="cancel">…close… Cancel</button>
    <div class="drop-tile drop-tile-archive" data-drop-tile="archive">…archive… Archive</div>
  </div>
  </div>
  <!-- The floating card. pointer-events: none; placed with a transform on every move. -->
  <div class="drop-ghost" aria-hidden="true">
    <ul class="drop-ghost-card"><li class="session-row-shell">…a copy of the dragged row…</li></ul>
    <p class="drop-ghost-target">…arrow-right… Move to “Home”</p>
  </div>
</div>
```

- **Starting it.** With a mouse, pressing a row and moving it about 6px opens the overlay at once,
  with no hold. With a thumb (and a pen), a press held still ~500ms **lifts** the row: it rises
  (surface fill, `--shadow-2`) and the phone buzzes briefly where it can (`navigator.vibrate`).
  Moving the lifted row more than 10px opens the overlay. A still mouse held 500ms lifts the row
  the same way. A touch that moves before the lift is a scroll or a tap, exactly as before. A
  press on a row closes its details card (§app.session-list/hover-card), and no card opens while a row is lifted
  or in flight.
  **Letting go of a lifted row without moving it** does nothing with a mouse: the row settles back,
  nothing opens and nothing is picked. With a finger or a pen it opens the row's menu
  (§app.session-list/row-menu), and still nothing is picked. The list has no multi-select: a row is filed one at a time, here
  or with the session pane's `Move into group`.
- **What a press is, and what it stops being.** A press becomes a hold only if it stays within
  10px of where it started and nothing interrupts it. Before the hold, a mouse that moves 6px
  opens the overlay, and a thumb that moves 10px is a scroll. A `pointercancel` (what touch sends
  the moment the list starts moving under a still finger) ends the press too, and so does a wheel
  scroll under a held mouse, the pointer leaving the row before the hold, capture being lost, and
  the window losing focus: every path where the `pointerup` may never arrive. A press that ends
  any of these ways does nothing.
- **What a hold leaves behind is swallowed.** A hold that fired, and a drag, swallow the `click`
  the pointerup produces and, on touch, the `contextmenu` that arrives before it: neither may reach
  the row's link, or the session would open under a gesture that meant something else. That
  suppression lasts for the whole press and for a second after it is **released**, never a second
  after the hold fired: a press may be held as long as the user likes, and a window measured from
  the hold would have run out under a 3-second press. The rules live in `src/lib/hold-select.ts`
  and `src/lib/drag-overlay.ts`.
- **Layout.** Fixed to the window, `inset: 0`, above the toasts (z-index 65; a toast from the
  last drop would otherwise cover `Cancel`). The page stays in view behind it under `--scrim`,
  as behind a dialog, with no blur: the panel is small, and the dimmed list still shows where the
  row came from. On it sits **one panel** (`--color-bg`, a thin border, `--shadow-3`, `r-lg`):
  centred in the window from 768px, and under 768px a bottom sheet the window's width, where a
  thumb rests. It holds a head ("Move “{title}”" at body size, one line, truncated, and the hint
  in caption), the list of targets, and a bar. The panel is as wide as the list and never
  narrower than 400px (folded: the sheet's width, the list filling it).
  **The targets are shaped like session rows**, not tiles: a 52px row, a 16px icon, the name on
  the first line and what it holds (or, under the pointer, what a drop does) on the second, both
  left-aligned, one line each and truncated, with the full name as the row's title.
  `dropListLayout` places them: **one column** the sessions pane's width (320px) while the rows fit
  the height the window leaves; when they don't, they continue in a **2nd, then a 3rd column**
  (column-major, like the list continuing), each at least 260px, so a narrow window, a phone
  included, stays one column and a phone on its side may take more; once 3 columns (or as many as
  fit) are full, **the rows get shorter**, down to 44px; only past that does the list scroll. So
  at 1440×900 a few groups are a short single column in the middle of the window, 20 are 2
  columns, and 40 are 3 columns of 46px rows without scrolling; on a 390×844 phone 20 groups
  scroll a single column of 44px rows. `+ New group` comes first, with a dashed edge and an
  accent `+`. With no groups yet its second line reads "No groups yet. Drop here to start one."
  `Remove from “{name}”` comes next, for a grouped row only, dashed with a close mark. The
  groups follow in their creation order, each with a folder icon and its session count. **The
  bar** holds `Cancel` (three fifths, first) and then, 12px away at the far end, Archive, both
  48px tall with the icon and label centred. Archive is outlined in the error colour with an
  error-coloured icon, as a destructive button is, and never filled; its reason, when it can't
  archive, wraps under the label and is read whole. The bar is part of the panel, so it is
  always in view: only the list scrolls. Near the list's top or bottom edge (56px) the list
  scrolls under a still pointer, faster the nearer the edge.
- **The floating card.** While the overlay is open, a copy of the dragged row, taken when the
  drag starts and looking as it does in the list, floats over everything. It has the surface
  fill, a 1.5px accent edge, `--shadow-3`, and sits 2% larger. With a mouse it trails the
  pointer, 16px right of and 20px below its tip, flipping left or up at the window's edge. With a
  finger or pen it is centred 32px above the touch, so the finger never hides it, or below the
  touch when there is no room above. It is 340px wide at most (300px with a finger) and always
  stays inside the window. Under it one line says where a drop now would put the row:
  "Move to “{name}”" (a grouped row) / "Add to “{name}”" · "Remove from “{name}”" · "Into a new
  group" · "Archive" · "Delete" (a scratch row) · "Cancel", with an arrow, or with a close mark
  "Already in “{name}”" (its own group), "Can't drop here" (a refused group or New group), "Can't
  archive", "Can't delete", and "Let go to cancel" over nothing. The card has `pointer-events: none`, and hit-testing reads the
  tiles' own rectangles at the pointer, so the card never stands between the pointer and a tile.
  The tile hit is the one under the pointer, never the one under the card's centre.
- **The target under the pointer** takes the accent tint, an accent border and a 1.5px accent outline; Archive
  and Delete take the error tint and an error outline, and `Cancel` the sunken look. Its words never change
  and it doesn't move or resize by a pixel: what a drop does is the floating card's line. Hue is
  never the only sign of it: the outline and that line say it too.
- **The row's current group** is marked `Current` and inert: a drop there does nothing.
- **Tiles that can't take the row are disabled, and say why in words.** The overlay always
  opens. An organization session can't join a group: the new-group and group tiles are disabled,
  and the head's note says "Organization sessions stay with their project." once. A project's own
  session — its overseer's conversation or any of its builds — is not refused, and each group
  tile's count includes the project sessions it holds. A peer's
  session gets "Groups hold this host's sessions only. That one lives on {host}." in the same
  way (a peer's own groups aren't this host's, so it gets no `Current` or `Remove` tile). Taking
  an organization session out of a group still works. Archive, when it can't archive, says why
  under its label: "Can't archive: {reason}" in `archiveBlockReason`'s words (open in a TUI, not
  started in Sova, mid-turn, with subagents working). A row that is already archived says
  "Already archived.", and an external row the Archive already lists says "Already in the
  Archive." A drop on a disabled tile does nothing but say its reason, as a toast and through
  the polite region.
- **A scratch row** (§app.session-list/scratch) has one target, **Delete**, in place of the
  groups and `+ New group`: the list holds that one row and nothing else, and the bar holds `Cancel`
  alone, since a scratch session is never archived and never grouped. Delete is drawn as Archive
  is (outlined in the error colour with an error-coloured icon, never filled), with the trash icon,
  "Delete" and, on its second line, "It goes at once. There is no undo." The bar's `Cancel` takes
  its whole width. The head reads "Delete “{title}”" in place of "Move “{title}”", the hint "Drop it
  on Delete. Let go anywhere else to cancel.", and the head has no note. Where Delete can't run now,
  it is disabled and its second line says why, wrapped and read whole, in Delete's words: "The agent
  is working. Stop it first." while its agent is mid-reply or a helper of it works, "It is open in
  a terminal. Close it there first." while a terminal holds it. A drop on it then says "Couldn't
  delete “{title}”. {reason}" as a toast and through the polite region, and deletes nothing.
- **Dropping.** On a group, the row goes into it (`setSessionGroup`) with the group toasts: "Added
  to “{name}”." · "Moved to “{name}”." · "Removed from “{name}”.". On Archive, the row is archived:
  the row moves immediately while `POST /api/sessions/archive` is pending, then
  "Archived. Find it under Archive." with `Undo`. Failure restores its previous archive state;
  stale polls cannot undo the local change. Undo also moves immediately and rolls back on failure; its toast is
  "Moved back to Folders." ("Moved back to {project}." when it goes back to a project of this computer, §app.session-list/regions-top-and-archive). An organization session goes to its project's Done list instead
  (§app.session-list/organizations), and an empty husk is deleted without an Undo
  (§app.session-list/regions-top-and-archive). This archive with Undo is one act, shared: the
  command palette's Archive this session and a session row's Archive in it (§app.command-palette/picking,
  §app.command-palette/row-menu) and the archive key (§app.keyboard/actions) do exactly the same, with
  the same toasts and the same Undo; a session this overlay would refuse to archive, they refuse in
  the overlay's words, and a scratch session, which has no Archive here, with "A scratch session is
  never archived. Delete it instead." A newer archive's toast replaces the last one, so only the latest Undo is on
  screen. On Delete (a scratch row), the overlay closes and
  the session is deleted at once, with no confirm, exactly as its Delete button deletes it
  (`POST /api/sessions/delete`)
  (§app.session-list/scratch): "Deleted “{title}”." only once the server's answer names its id,
  otherwise "Couldn't delete “{title}”." with the server's reason (a refusal while it works
  included), and the home page (`#/`) if that session was open. The row leaves the list at the
  server's `chat.removed` event. A delete is a drop only here: no other row has a Delete target,
  and on a scratch row every other place, Cancel included, cancels.
  On `+ New group`, the overlay closes and the New
  group dialog opens (below). On `Cancel`, on empty space, or on Escape, a `pointercancel` or the
  window losing focus, the overlay closes and nothing happens. The drop's `click` never reaches
  the row: nothing opens underneath.
- **New group dialog.** The standard `.modal` (a sheet at folded width), titled "New group", with
  "“{title}” moves into it." above one name field (placeholder `Group name`, 60 characters). The
  foot has ghost `Cancel` and primary `Create and Move`, which is disabled while the field is empty
  ("Type a name first."). Enter creates, Escape, the scrim and `Cancel` close it, and nothing is
  created. `Create and Move` is `POST /api/session-groups`, then the assign, then "Added to
  “{name}”." (or "Moved to …" for a grouped row). Focus is trapped in the dialog and returns
  where it was.
- **While it is open** the list under it doesn't scroll (a non-passive `touchmove` is refused
  while the row is lifted or in flight), iframes let the pointer through
  (`[data-row-drag] iframe`), and the row's text can't be selected or called out by a long press.
- **Reduced motion.** The overlay, the lift and the card's rise appear without a transition. The
  card still follows the pointer, since that is position rather than animation.

**Accessibility.** Opening it announces "Moving “{title}”. Drop it on a group, Archive, New
group, or Cancel." through the polite region (for a scratch row, whose one target is Delete:
"Moving “{title}”. Drop it on Delete or Cancel."). Escape cancels. Every tile carries its words, and
disabled tiles carry `aria-disabled` and their reason. The overlay is a pointer gesture: a
keyboard files a session with the session pane's `Move into group`, which does the same change.

## §app.session-list/row-menu — A session row's menu: right-click or hold

A session row in the sidebar has a menu of its own, opened from the row itself: a right-click with
a mouse, a hold with a finger or a pen. It is one of Sova's right-click and hold menus, and opens,
sits and closes as they all do (§design/context-menus). Every row in it is an action Sova already
offers elsewhere (the Agents board's ⋯, §app.insights/team-cards; the drop overlay,
§app.session-list/drop-overlay; the session pane's Archive Session,
§app.session-list/regions-top-and-archive), and it does exactly what that action does, with the
same toasts.

- **Where.** On every session row the sidebar draws, whatever region holds it: Recent, a group, a
  folder, a project, the Archive, Automations, and a search's hits in any of them. Nowhere else:
  a Needs you row is not a session row and has no menu (§app.session-list/needs-you), and group
  headings, project headings, panes, messages and the Agents board keep their own menus.
- **With a mouse.** The right-click never opens the session, and a right-click on another row
  while a menu is open moves the menu to that row. Holding a still mouse until the row lifts and
  letting go still does nothing. Opening the menu closes the row's details card
  (§app.session-list/hover-card).
- **With a finger or a pen.** The hold is the one that lifts the row for dragging: hold the row
  until it lifts (about 500ms, with a short buzz where the phone can,
  §app.session-list/drop-overlay), then let go without moving, and the menu opens. Moving the
  lifted row still drags it to the drop overlay instead, a touch that moves before the lift still
  scrolls, and a tap still opens the session. The phone's own long-press menu never shows over a
  row. The row gains no ⋯ button.
- **Its heading.** The session's title, on one line, cut short when long.
- **Its rows**, in two groups: the title's (Rename…, Regenerate Title, Reset to Original Title)
  and the session's (Move to Group…, Copy Path, Archive or Unarchive). A row that can't apply to
  this session is left out or disabled, and a disabled row says why on its second line.
  - **Rename…** turns the menu into a title field holding the current title, without closing it:
    Enter saves it to Sova's title store (§app.session-list/session-titles), Escape cancels, an
    empty field goes back to the original title, and a value equal to the title it opened with
    changes nothing, as the board's Rename… does.
  - **Regenerate Title** reads "A short name from what the session became." on its second line
    and does what an open session's Regenerate title does (§app.session-list/auto-titles): the
    menu closes, a toast says "Regenerating title…", and the session is named again by the title
    call; when it ends, a toast says "Renamed to “{title}”." with Undo, or "Couldn't regenerate
    the title." with the reason, the title kept. While a regenerate of this session runs, the row
    is disabled and reads "Regenerating title…". **Reset to Original Title** shows the original
    title under its label and clears the rename; disabled with "Not renamed." Both as the
    board's ⋯ has them.
  - A chat Sova names itself (§app.session-list/fixed-names) has none of these three rows.
  - A compressed chat (§app.session-list/archive-compression) has no Regenerate Title: it is kept as it
    was compressed, so Sova never names it again. Rename… and Reset to Original Title
    stay.
  - **Move to Group…** turns the menu into the list of places: No group, then each group in its
    creation order with the row's current one checked, then New Group…. Picking a group files the
    session there with the group toasts ("Added to “{name}”." · "Moved to “{name}”." ·
    "Removed from “{name}”."); picking its current group does nothing; New Group… closes the menu
    and opens the New group dialog the drop overlay opens. An organization session or a peer's
    session has Move to Group… disabled, with the drop overlay's reason: "Organization sessions
    stay with their project." or "Groups hold this host's sessions only. That one lives on
    {host}."
  - **Copy Path** copies the session file's path: "Copied path.", or "Couldn't reach the
    clipboard. Nothing was copied."
  - **Archive** does what a drop on Archive does: the row moves at once, "Archived. Find it under
    Archive." with Undo, an organization session going to its project's Done and an empty one
    being deleted instead. When the drop overlay's Archive can't take the row, the row here is
    disabled with the same words ("Can't archive: {reason}", "Already in the Archive."). On an
    archived session it reads **Unarchive** and does what Undo does: the row moves back at once,
    "Moved back to Folders." or "Moved back to {project}.".
  - **A scratch session** (§app.session-list/scratch) has **Delete** in Archive's place. It deletes
    the session at once, with no confirm and no Undo, and says "Deleted “{title}”." once the
    server confirms. While its agent or a helper works it is disabled with "The agent is working.
    Stop it first." Its Move to Group… is disabled with "Scratch sessions stay in Scratch."
- **While it is open.** The menu stays on its session: a list refresh redraws its rows from the
  session as it is now, and closes the menu when the session has left the list.

## §app.session-list/session-titles — Session titles: Sova's own store

**Renaming is Sova's, and only Sova's.** A session's title, set by a rename (the Agents board's `Rename…`,
§app.insights/team-cards), by the Overseer, by the chat's own agent at your word
(§app.session-list/agent-rename) or by the automatic namer (§app.session-list/auto-titles),
is stored by session id in
`~/.pi/agent/sova/session-titles.json`, or for a chat with a home in that home (§app.chat-homes/layout)
(`POST /api/sessions/title`, `server/session-titles.ts`)
and **not one byte is written into the session's `.jsonl`** — which is what lets a session open in
a TUI be renamed at all (the webapp must never write a file a TUI owns). Every summary the server
hands out carries the override as `title` and the derived one as `originalTitle`, so the rename is
the same everywhere a session is named, and clearing it has something to go back to. Titles are
capped at `SESSION_TITLE_MAX` (80, the derived title's own cap), trimmed, whitespace collapsed to
one line; a deleted session's title is forgotten with its file. **Sova's own chats are never
renamed**: the Overseer, a project overseer, a merge thread or reviewer, a release chat and a
gathering session keep a fixed name (§app.session-list/fixed-names), so the route refuses a title
for one, and a title stored for one before is not shown.

**Every stored title says who set it.** The store is version 2: `titles[id]` is either a bare
string, a title from before provenance existed, or `{title, by, at}` with `by` one of `user`,
`overseer`, `agent` or `auto` and `at` the ms epoch it was set. The route takes an optional `source`
(`user`, `overseer` or `agent`, anything else is a 400): the UI sends none, so `user`, and the Overseer's
`sova_create_session` and `sova_set_session` send `overseer`, on this host and on a peer (an older
peer ignores the field and stores a `user` title, which protects it just the same). A project's
overseer writes `overseer` too, on the server without the route: its `sova_rename_session` and the
`title` its `sova_create_session` gives a coding session (§app.project-overseer/tools); a title the
operator gives a coding session they start stays `user`. `agent` is a
chat's own agent renaming its chat with its `rename_chat` tool (§app.session-list/agent-rename),
which writes the store on the server without the route; the route takes `agent` only from
Regenerate title's Undo, putting back a name an agent gave (§app.session-list/auto-titles). Nobody but
the automatic namer (§app.session-list/auto-titles) writes `auto`. **A title is explicit when a
user, the Overseer or a chat's own agent set it, and every bare string counts as explicit** — so every title stored
before this rule is protected, whoever really set it. Every summary carries the stored title's
provenance as `titleBy` (`user`, `overseer`, `agent` or `auto`; a bare string reads `user`, and so
does a `by` this build doesn't know), present
whenever a title is stored for the session, even one that equals the derived title. Clearing
deletes the entry whatever set it; nothing remembers that a title was cleared, so a cleared session
is unnamed again, and the automatic namer may name it.

**A damaged store is kept aside** (§app.server-runtime/state-files): every title it held reads as
derived until the session is named again. A store of a version above 2 (a newer Sova's), or one
Sova can't read now, is left as it is and not used, and every title change is refused until it can
be. A title that can't be saved, for that reason or any other, is an error (500) naming the file
and why, and the title stays as it was. A name Sova gives a chat it just started (an automation's,
a playbook run's, a merge thread's, a Transport agent's) that can't be saved is logged, and the
chat starts with its derived title.

## §app.session-list/agent-rename — A chat renames itself when you ask

Ask an ordinary chat to rename itself ("call this chat Billing export") and its agent does, with one
server-hosted tool, `rename_chat` (§app.chat-processes/server-actions). Nothing else changes: the
name goes into Sova's title store as the agent's (`agent`, §app.session-list/session-titles), never
into the session's `.jsonl`.

- **Which chats.** Every ordinary chat has the tool. A worker or team member never does, nor a
  powers profile's chat, the Overseer, a project overseer, or any chat whose name Sova fixes
  (§app.session-list/fixed-names): the tool isn't in its list, and a call that reached the server
  anyway is refused, nothing stored (in a turn your own message started, with that chat's
  fixed-name sentence).
- **Only its own chat.** The tool takes no chat: it renames the chat the agent is in, and no other.
- **Only at your word.** It renames only in a turn your own typed message started (or your own
  click on a card). In any other turn — one the Overseer's message or a wake-up started, or any
  turn no message of yours started — it changes nothing and answers one sentence: "Only the
  user's own message can have this chat renamed, so its name is unchanged." Its description tells
  the agent to rename the chat only when you ask.
- **It may replace any name**, including one you typed. Afterwards the name is explicit like the
  Overseer's: the automatic namer never replaces it, Shorten long titles may shorten it, and
  Regenerate title or your own Rename… replace it as always; Undo after Regenerate puts the
  agent's name back as the agent's (§app.session-list/auto-titles).
- **The name.** Its description asks for a short label, 2 to 5 words and at most 36 characters;
  up to 80 (`SESSION_TITLE_MAX`) are accepted, cleaned like a typed title (trimmed, one line). A
  longer one, or one with control characters, is refused with one sentence and changes nothing.
  An empty name puts the chat's original title (its first message) back, whoever set the name.
- **Nothing announces it.** Its only trace is the tool's own step in the transcript, which reads
  "Renamed this chat to “{name}”." (or "Put this chat's original title back: “{title}”."). No
  toast, no notification and no new control. The sidebar, the Agents board and the open chat's
  head show the new name through the session feed, with no reload (§app.decisions/push).

## §app.session-list/auto-titles — Automatic session titles

A session is named by its first message until someone renames it, and a first message is a
question or an instruction, not a name. So Sova can name sessions itself, the way the Overseer does
when asked: one short title per session from what the session became, written into Sova's own
title store (§app.session-list/session-titles) as an `auto` title. Never into the
`.jsonl`, and **never over an explicit title** automatically: a title a user, the Overseer or a
chat's own agent set (§app.session-list/agent-rename), or any title stored before provenance
existed, is never replaced by the sweep or by the section button. Only two presses go further:
**Shorten long titles** may replace a long Overseer, agent or pre-provenance title (never a typed one), and **Regenerate title** (an open session's head, a
sidebar row's menu, the Agents board's ⋯) may replace whatever title that one session has.

**A title is a short label.** The sidebar row's title line holds about 32 characters, and the
summary line sits right under it (§app.session-list/content-rules, "Row line 2"). So a title is
2 to 5 words and at most 36 characters: a noun phrase, not a sentence and not an "X: Y" with a
tail. It is the label the user scans and searches for, and the summary line already explains, so
the title adds what the summary line lacks: it may share the summary line's subject words or
phrase, and adds one concrete detail about that subject from the topic headings or the opening
request (the user's own name for the thing, its cause or mechanism), so when such a detail is
there it is **never merely the summary line shortened, reordered or reworded**. An accurate
subject still comes first: it names the subject the whole session is about, the thing built,
fixed or decided, which the topic headings, the overall purpose and the opening request name;
topic bullets are secondary recent details that may sharpen it but never replace it, the added
detail is never a late bullet or side issue, and with no relevant detail to add the title names
the recognizable subject rather than inventing one. Not the opening question when the session
truly moved on to another main goal, and not one late side topic, in the user's own nouns, never
a status (merged, shipped, restart). Rows that would otherwise look alike are told apart: a merge, release or push names the branches or features that landed, never just
"merging branches"; a rerun names its round or model. A title typed by hand keeps its own cap
(80, `SESSION_TITLE_MAX`).

**Four ways in.** A background **sweep**, on by default and switched off in Settings → Summaries
(§app.settings-dialog/summaries), names sessions as they settle. A **Name sessions** button on
section heads names a section's unnamed rows on demand, whether the sweep is on or not. A one-shot
**Shorten long titles** in the same Settings section renames long titles. **Regenerate title**,
a button in an open session's head and a row in a session's menus (the sidebar row's,
§app.session-list/row-menu, and the Agents board's ⋯, §app.insights/team-cards), renames that
one session. All use the same title call and the same race-safe writer
(`server/session-autotitle.ts`).

**The title call.** A primary and an optional fallback from Settings, in order, each obeying the
model policy's global switch like the summary line: a model turned off in Settings → Models is
skipped. Each model is asked at most twice, never in a loop: a reply with no usable title (empty,
no JSON object, or a title the check below refuses) is asked once more with the same input plus
why it was refused (the refused title's words and characters, or that no title came back); an ask
that timed out is asked once more as it was; any other failure (quota, rate limit, auth, the model
unavailable) goes straight to the fallback. A pi ask times out after 20 seconds, so two asks end
sooner than the shared 45-second deadline a Claude Code ask keeps. The system prompt is the title
rules alone (the label rules above, sentence case, never name the app, with three examples);
**no Sova or agent system prompt goes with it**, and the user message holds only, in this order:

- its summary line (the last topic-outline snapshot's `overall`), labelled as already shown under
  the title and not to be copied, though its subject may be shared;
- that snapshot's topic headings in order, labelled as the subjects, each with at most 2 of its
  bullets, labelled as secondary recent details that may concern side issues;
- the session's first user message, whitespace collapsed (a wake nudge, a partner's link message
  or a topic batch, §chat.topics/row, is not one, as for the derived title), labelled as the
  opening intent, which the session may have moved on from: whole up to 2000 characters; a longer
  one is at most its first 1500 characters, then ` […] `, then at most its last 500, each part
  trimmed inward to a word boundary when one lies within 40 characters of its cut, never splitting
  a surrogate pair;
- or, with no summary line (Regenerate title only), its first 3 user messages instead: the first as that
  same excerpt, the second and third at most 600 characters each;
- on Regenerate title only, and only when the session has a stored title (read when the call
  starts), last, that stored title on one line, labelled as the current title being replaced, with
  the ask for a different one; a session with no stored title adds nothing.

**The session's current title is never in it** otherwise, whatever set it: the sweep, Name
sessions and Shorten long titles never send it. On pi the call is
`completeSimple` with that system prompt and one user message, temperature 0 and no reasoning
unless the row's effort asks for it; on Claude Code it is `claude -p` in an empty temporary
folder with `--system-prompt`, no tools, no setting sources, no MCP servers, no session
persistence and no JSON schema, on this host's Claude login. The reply is one JSON object
`{"title": "…"}`; the title is kept only if, cleaned like a typed title (trimmed, one line), it is
2 to 5 words and at most 36 characters, with a trailing period or wrapping quotes dropped.
Anything else leaves the session as it was.

**The write is race-safe.** A title is written as `{title, by: "auto", at}` only if, on a fresh
read of the store at write time, the session still has no explicit title (the sweep and the
section button). Shorten long titles and Regenerate title read the session's stored entry when
their call starts, and write only if a fresh read at write time finds that entry unchanged (same
title, same setter, same time; still absent if it was absent). A title the user, the Overseer or a
chat's agent set while the call was out wins, and the model's answer is dropped.

**The Overseer's titles follow the same budget.** `sova_create_session`'s and
`sova_set_session`'s `title` parameter tells the Overseer: 2 to 5 words, at most 36 characters, a
short label, not a sentence. The route still stores up to 80 characters, so nothing it sends is
refused for length.

**The sweep** runs on this host, for this host's sessions, while its switch is on:

- **When.** Every *interval* (default 5 minutes), and also shortly after a session's summary line
  changes (a nudge, scheduled for when that session will have been quiet long enough). Turning the
  switch on starts a run at once. A run builds no session list of its own: it picks from the rows of
  the last listing (a window's, or the one at Sova's start) and reads each pick again before naming
  it, so a chat active or titled since is left alone, and with no window open a chat no listing has
  shown yet is named after the next listing.
- **Which.** A session with no stored title at all, with a summary line, quiet for the *quiet
  period* (default 5 minutes, by its file's modification time), and none of: archived by hand, an
  empty husk, a subagent's or team member's own session, an Overseer file or other fixed-name chat (§app.session-list/fixed-names). A
  group member is swept like any session, in a group an older build made included
  (§workspace.groups/legacy-groups). Most recently active first.
- **How much.** At most 10 sessions per run, 2 at a time. Existing unnamed sessions are backfilled
  the same way, 10 per run, until none is left.
- **Once.** A session the sweep named has a stored title, so no later run looks at it again, and a
  later change to its summary line does not rename it. A session the models answered with no usable
  title, or failed on for any other reason, is not tried again until its summary line changes
  (remembered by this server process).
- **Backoff.** When every model tried fails for quota, a rate limit or auth, the run stops, and
  the sweep waits 30 minutes before its next one. When no model can run at all, the run stops.
- **Silent.** The sweep shows nothing but the titles themselves: no toast, no notification. An
  open sidebar picks them up through the session feed, which counts a changed title as a changed
  row (§app.decisions/push).

**The button.** On the heads of Folders, each user group, Organizations and the Archive, a
quiet 44px ghost icon button (`pencil`) at the head's right end, before a group's `⋯`, shown only
while that section holds at least 1 **nameable** row: a row with no stored title (no `titleBy`,
no `originalTitle`) that is not a draft-only row. Its `aria-label` and `title` are "Name {n}
sessions" ("Name 1 session"), counting the section's rows as the search shows them, each session
once. A press sends exactly those rows; while it runs the button is disabled, `aria-busy`, and
titled "Naming {n} sessions…". When it returns the list is fetched again and the rows show their
new titles. **No toast, no undo**: a title the user doesn't like is renamed or cleared like any
other (on the Agents board, §app.insights/team-cards). A click or keypress on the button inside a
`<summary>` never toggles its section. A row the model failed on stays nameable, so a second press
tries it again.

`POST /api/sessions/auto-title {paths, dryRun?}` (at most 200 paths) answers
`{results: [{path, outcome, title?, reason?}]}` in request order, 4 sessions at a time: `named`
with the title, `would-name` on a dry run, or `skipped` with a reason — `explicit` (it has a title
a user, the Overseer or a chat's agent set), `not-found`, `not-listed` (a husk, a worker's session, an Overseer
file), `no-input` (nothing to name it from), `no-model` (no title model can run) or `failed` (the
models failed, or answered with no usable title). The route may name an archived session and one
with no summary line, and **may redo an `auto` title**, never an explicit one; the button itself
sends only unnamed rows.

`POST /api/sessions/auto-title {paths: [path], redo: true}` is the **regenerate** form: exactly
one path (anything else is a 400), and it may replace any stored title, auto, Overseer, agent,
pre-provenance or typed, since pressing it is an explicit request; it needs no summary line. It
answers like any other call; `explicit` there means the title changed while the call was out.

**Shorten long titles.** `POST /api/sessions/shorten-titles {dryRun?}` finds this host's listed
sessions whose stored title is longer than 36 characters and was set by the namer (`auto`), the
Overseer (`overseer`), a chat's own agent (`agent`) or before provenance existed (a bare string), **never one with `by:
"user"`**, and renames each through the title call, 4 at a time, at most 200 per call; it
answers `{results}` like the auto-title route, with one more reason, `short` (by the time its turn
came, the session's title was no longer one it may shorten). A dry run calls no model and lists them as
`would-name`. Archived sessions are included; subagents' own sessions and Overseer files are not.

**Regenerate title.** It is in three places, each doing the same: a row in the sidebar row's menu
(§app.session-list/row-menu) and in the Agents board's ⋯ (§app.insights/team-cards), between
Rename… and Reset to Original Title, and a button in an open session's head. The head (the
single-session view, on desktop and phone) has
a quiet ghost icon button (`refresh`), labelled and titled "Regenerate title", at the start of the
open session's path line, before the path; never between the title and the context gauge. It is
sized to the path line's small text (a caption-sized icon) and never makes that line taller or
gives way when the path is truncated, so the title keeps the head's full width. It is not on a
workspace pane's head. A press of the button or the menu row sends the regenerate form for that
session to its own host. While it runs, wherever it was started, the head's button is disabled,
`aria-busy`, and titled "Regenerating title…", and the session's menu rows are disabled and read
"Regenerating title…"; a second press for that session while one runs does nothing. A press from
a menu closes the menu. Every press shows one toast for that session, read aloud too, that says
"Regenerating title…" and is then replaced by the outcome. When a title comes back the list is
fetched again, the head and the rows show it, and the toast says "Renamed to “{title}”." with
**Undo** for about 6 seconds, which puts back the name the session had: its previous stored title
(an Overseer's title back as the Overseer's, an agent's back as the agent's, any other as the user's), or, when none was stored,
its first-message name again. Undo then toasts "Title back to “{previous title}”.", or, when the
write fails, "Couldn't undo the new title." with the reason. When no title comes back, the title
stays as it was and the toast says "Couldn't regenerate the title." with the reason.

**Mesh.** Each host names its own sessions, with its own settings, models and keys. The button
splits a section's rows by host and sends each peer's rows to that peer
(`/peer/<id>/api/sessions/auto-title`, the usual routing); a peer whose Sova predates the route
answers 404, and its rows are skipped silently. Each host's sweep follows that host's own switch.

## §app.session-list/fixed-names — Sova's own chats keep the names Sova gives them

Some chats are Sova's own, and each is named for what it is, never for what was said in it. Their
name is **fixed**: Sova gives it, and nothing else ever changes it.

| Chat | Its fixed name |
|---|---|
| The Overseer (§app/overseer), its current conversation and every earlier one | "Overseer" |
| A project overseer (§app/project-overseer), current and earlier conversations | "Overseer · {project}", the project's current name: renaming the project renames it |
| The merge thread (§chat.merge-queue/thread) | the title Sova starts it with, "Merge thread · {project folder} · {date}" |
| A merge reviewer (§app.merge-queue/review) | the title Sova starts it with, "Review · {branch} · {commit}" (" · attempt {n}") |
| A release chat (§app.release/start) | the title Sova gives it, "Release {tag} of {project}", which Sova itself changes once the tag is picked; the chat a withdrawal starts reads "Withdraw {tag}" |
| A gathering session (§app/baton) | its public title |

Sova keeps the name it gives a merge thread, reviewer or release chat in a store of its own,
apart from the title store every rename writes (§app.session-list/session-titles). A chat started
before that store existed gets the name Sova gave it rebuilt from Sova's own records, never from
its stored title: a merge thread from the queue's thread record (its project and the day it
started); a reviewer from the queue's record of it (branch, attempt, run) and the run's commit
(else the commit its first message names); a release chat from its release record, with the
record's tag as it is now, and a withdrawal's chat as "Withdraw {tag}". Only when no record names
the chat (cleared, pruned, or kept under another state root) does it read the general word:
"Merge thread", "Merge review" or "Release chat". A name store Sova can't use reads
as empty (a damaged one is kept aside, a newer Sova's or an unreadable one left as it is,
§app.server-runtime/state-files), and each name it held is rebuilt from those records the same way;
a name that can't be saved is logged, and rebuilt again at the next listing.

- **One name everywhere.** Every summary the server hands out carries the fixed name as the
  chat's `title`, so every place that names a session reads the same one: the sidebar, the Agents
  board, the Merge Queue tab, the resource monitor (§app.resource-monitor/screen), the Overseer's
  tool results, briefs and notifications (§app.overseer/session-names), and every link to it.
- **Nothing overrides it.** Not its first message (the derived title), not an automatic title (the
  sweep, Name sessions, Shorten long titles or Regenerate title, §app.session-list/auto-titles),
  not a rename by the user, by the Overseer or by a chat's own agent (§app.session-list/session-titles,
  §app.session-list/agent-rename), and not an alias
  (§app.overseer/session-names).
- **Nothing offers to.** On such a chat the Agents board's ⋯ and the sidebar row's menu have no
  Rename…, Regenerate Title or Reset to Original Title (§app.insights/team-cards,
  §app.session-list/row-menu), and an open chat's head has no Regenerate
  title, and its agent has no `rename_chat` (§app.session-list/agent-rename). Every other way is
  refused (409 from the title route, an error from the tool), nothing stored, with one plain
  sentence: "An overseer keeps its own name.", "The merge queue's chats keep the names Sova gives
  them.", "A release chat keeps the name Sova gives it." or "A gathering session keeps its public
  title as its name." That covers the Overseer's `sova_set_session` with a title or an alias (the
  sentence, then "Nothing was changed.") and a project overseer's `sova_rename_session` (the
  sentence, then "Nothing was renamed.", §app.project-overseer/tools). The automatic-title route skips one as `not-listed`.
- **Names set before.** A title or alias already stored for such a chat stops showing: the fixed
  name takes its place, with nothing for the user to clear. A merge thread, reviewer, release chat
  or gathering session someone renamed reads its Sova name again.
- **What a conversation was about** stays apart from the name. The fixed name can't tell an
  overseer's conversations apart, so the Overseer's History and a project overseer's History still
  name each earlier conversation by what it was about: its automatic title when it has one, else
  its first message, "No messages" when it has none (§app.overseer/identity-and-clear,
  §app.project-overseer/page). The server sends that line as each History row's `about`, apart from
  its `title`, which is the fixed name.
- Sova knows these chats by the marks that make each one what it is (§app.overseer/identity-and-clear,
  §app.merge-queue/chats), never by a title.

## §app.session-list/regions-top-and-archive — Regions: top and Archive

`SessionSummary.origin` and `archived` divide the sessions into two regions (`isTopSession` in
`src/lib/regions.ts`):

- **Top region, named Folders:** sessions where `live !== null || (origin === "web" && !archived)`,
  meaning the ones running in a TUI right now, or started from Sova and not archived by the user,
  except the ones a project of this computer lists: a session in a registered, not archived
  project's folder on this host (`project.kind` `folder`, the membership rule of
  §app.projects/folder-sessions), not archived, is listed only with its project, in the Projects
  region for a standalone project and in the Organizations region for a placed one, never in
  Folders. A session from another computer (a mesh peer's row, whatever `project` the peer gave
  it) or a remote target's always stays in Folders when the rule above takes it. The shortcut
  regions (Needs you, Recent, Groups, Automations) list such a session as before.
- **Archive:** every other session. A server that sends no `archived` counts as not archived.
- **Neither:** the special sessions (§app.session-list/ordinary-surfaces). An Overseer file
  (`SessionSummary.overseer`, §app.overseer/identity-and-clear) is in no region, like a worker's own
  session. An organization session (`SessionSummary.org`) is in neither of these two whatever its
  `live`, `origin` or `archived`: it lives only in the Organizations region
  (§app.session-list/organizations), between the top region and the Archive. A scratch session
  (`SessionSummary.scratch`, §app.session-list/scratch) is in neither either, archived or not: it
  lives only in the Scratch region, directly under Folders.

Both regions use exactly the same folder groups and rows described above. Each region groups by
`cwd` independently, so one folder can appear in both. The Archive still lists a project's ended
folder sessions that aren't archived, as it lists every session the top rule leaves out. The Groups region above them is a third
region that cuts across these two: a session in a group keeps its row here as well, so a folder —
and a session — can appear in all three at once.

### What orders a region

Each region sorts for the question it answers, and they are not the same question:

- **Folders** orders by **`createdAt`, newest first** — when the session was STARTED. Folder
sections sit where their newest session puts them, and rows inside a folder are newest-created
first. `createdAt` is written once, in the JSONL header, and nothing an agent does moves it: a
folder does not jump to the top because a background subagent wrote a line in it, and a session
you started an hour ago is still an hour old however much output it has produced since. This is
the region you scan to find the session you started, so the stable fact is the one to sort on.
Ties break on `id`, and folder ties on `cwd` — uuidv7 ids and folder names are unique, so two
sessions sharing a millisecond still have one order, and it is the same order on the next poll.
- **The Archive and its date sections** order by **`lastActiveAt`, newest first** — unchanged. The
Archive is a place you look back from, and the last thing that happened is the handle you reach
for. **Recent** reads the same field for the same reason (§app.session-list/recent).
- **A user's group** orders by `lastActiveAt` too, one flat list with no folder sections
  (§app.session-list/groups).

Both rules live in `src/lib/session-order.ts` (`groupByCreation`, `groupByActivity`); the sidebar
picks one per region and the folder markup is shared.

```html
<nav class="sidebar-list pane" aria-label="Session list">
  <!-- Folders, the top region, right after Projects. With 0 rows and no query, keep the head
       ("Folders · 0") and replace the groups with <p class="sidebar-region-note">No sessions outside your projects. The archive below has the rest.</p>.
       With 0 rows while searching, omit the region. -->
  <details class="sidebar-region sidebar-folders" aria-labelledby="r-top" open={foldersOpen()} onToggle={…}>
    <!-- The Projects head's pattern: the <summary> toggles, the <h2> is what the outline reads. -->
    <summary class="sidebar-orgs-summary">
      <h2 class="sidebar-region-head" id="r-top">
        <svg class="icon icon-sm icon-twist" aria-hidden="true">…chevron-right…</svg>
        Folders <span class="sidebar-region-count">· 3</span>
      </h2>
    </summary>
    <details class="session-group" aria-labelledby="g-1" open>
      <summary class="session-group-head">
        <h3 class="list-group-label" id="g-1" title="/home/user/webapps/sova">…same as above…</h3>
      </summary>
      <ul class="list">…session rows…</ul>
    </details>
  </details>

  <!-- Archive: omitted entirely when it has 0 rows -->
  <details class="sidebar-region sidebar-archive" open={archiveOpen()} onToggle={…}>
    <summary class="sidebar-region-head">
      <svg class="icon icon-sm icon-twist" aria-hidden="true">…chevron-right…</svg>
      <span>Archive</span>
      <span class="sidebar-region-count">· 43</span>
    </summary>
    <details class="session-group" aria-labelledby="ga-1" open>
      <summary class="session-group-head">
        <h3 class="list-group-label" id="ga-1" title="/home/user">…</h3>
      </summary>
      <ul class="list">…session rows…</ul>
    </details>
  </details>
</nav>
```

**Separation.** Each region opens with a 44px `.sidebar-region-head` strip on `--color-sunken`.
The label is mono, micro, and uppercase, in `--color-ink-2`, and the count is in
`--color-ink-muted`. Regions are divided by a `--color-border` rule. The strip is a ground change
from the `--color-surface` sidebar, not a color accent, so it stays inside the color budget.
Folder labels keep sticking to the top of the pane as you scroll. Region heads don't stick.

**Labels.** The top region is "Folders · {n}", where n counts its **folders** (each folder keeps
its own session count), and the archive is "Archive · {n}", counting sessions. While a search is
active, Folders shows "· {folders with a hit} of {all its folders}" and the Archive "· {hits} of
{total}". An extension's filter changes what some heads count (§app.session-list/extension-filter).

**Empty top region.** With no query, the head stays ("Folders · 0") and the groups are
replaced by `.sidebar-region-note`, which names only the places below that hold a session: "No
sessions outside your projects. The archive below has the rest." while the Archive shows; "No
sessions outside your projects. Scratch below has the rest." when only Scratch (§app.session-list/scratch) does,
since a scratch session is never in the Archive; "No sessions outside your projects." when neither
does. The archive is also forced open (case 1 below). Emptied by an extension's filter, it says
that instead, and nothing is forced open (§app.session-list/extension-filter).

**Folders open/closed state.** Folders is a native `<details>`, **open by default**, like Projects:
the whole summary row toggles it and the chevron rotates. A collapse is remembered for the tab in
`sessionStorage["sova:top-open"]` through `writeKey`, `"0"` collapsed and anything else open. It is
**forced open**, without changing the stored choice, while a search has matches in it. When you
move to a session inside it (a click, a link, a notification, or loading the page on
it) it opens for that visit, without changing the stored choice, so its `aria-current` row is
visible, then it is yours to close: a collapse you make while on that session stays shut through
every refresh, running agent and new message until you open it or move to a session again. When
the search ends, or you move to a session outside it, it goes back to the stored choice. Collapsed, its head carries Busy's pulsing dot while an agent works
in one of its sessions (the Projects head's mark). Each folder inside keeps its own open state and
key (prefix `t`, §app.session-list/content-rules).

**Archive open/closed state.**

- It's a native `<details>`, **collapsed by default**. The whole 44px summary row toggles it,
  and the chevron rotates 90° when open.
- Remember the user's choice in `sessionStorage["sova:archive-open"]` (`"1"`/`"0"`), read on
  load and written on `toggle`. It lasts for the browser session, not across restarts.
- It opens automatically, **without** changing the stored choice, when:
  1. Folders is empty (otherwise the sidebar would show nothing but a closed strip);
  2. you move to a session in the archive (a click, a link, a notification, or
     loading the page on it), or the open session moves into it (archived while open), so its
     `aria-current` row is visible: opened once for that visit, then yours to close, and a
     collapse you make while on that session stays shut through every refresh until you open it
     or move to a session again;
  3. a search query is non-empty (see Search).

  When the condition ends, it goes back to the stored choice. Case 2 never closes under the user
  while they're on that session, and never reopens over their collapse either.

**Ordering.** Needs you, Recent, Groups, Automations, Projects, Folders, Scratch, Organizations,
Archive: the shortcut regions first, then Projects with Folders directly under it, Scratch under
Folders (only while it holds a session, §app.session-list/scratch), then Organizations, and the
Archive last. Inside each region, groups and rows are ordered by the rules above. A session moves between regions in place on refresh, for
example when its TUI closes and `live` becomes null. If it's the selected row, it keeps
`aria-current`, and case 2 keeps the archive open unless the user collapsed it while on that
session.

**Archiving.** Sessions started from Sova (`origin === "web"`) can be archived by hand, so
the top region doesn't keep every one of them forever.

- **Where.** An Archive Session button, a small red trash icon (`trash.svg`) with no words, at the
  right end of the Session tab's Path heading row (§app.subagents-pane/tabs), only on web sessions.
  On a scratch session the same button is **Delete Scratch Session** and deletes it instead
  (§app.session-list/scratch): a scratch session is never archived, and the archive route refuses
  one with its reason. Rows are links, so it can't live in them: a button inside `<a>` is invalid and
  splits the row's single target. Dragging a row to the drop overlay's Archive tile
  (§app.session-list/drop-overlay) does the same, with an `Undo` on its toast.
- **What it does.** `POST /api/sessions/archive { path, archived }`, then a list refresh.
  Dropping on Archive moves the row immediately, before the response; Undo moves it back
  immediately too. Pending changes and their settled result survive older list polls. A failed
  request restores the previous archive state without discarding other updated row metadata.
  A response with `deleted: true` removes the optimistic row entirely. The id
  goes into `~/.pi/agent/sova/archived-sessions.json`, then the chat is indexed for search and
  compressed before the answer (§app.session-list/archive-compression), the button busy meanwhile;
  nothing else in the session is written, except
  that an empty husk outside any organization's workspace is deleted instead
  (§app.session-list/archive-org-guard): the server's answer says so (`deleted: true`), and the
  toast is "Deleted. It had no messages, so there was nothing to archive." with no Undo.
  Otherwise the toast is "Archived. Find it under Archive.", with "It couldn't be compressed yet;
  Sova tries again in the background." added when it wasn't. The row moves to the Archive, and
  case 2 keeps it visible while it's open.
- **Changed outside this server.** The file is the archived set, whoever wrote it. When another
  process changes `archived-sessions.json` (another Sova server on the same state, a test, a script,
  an edit by hand), this server reads it again at its next look at a session's archived state after
  the write, within about a second, not only at its own next archive or its restart. So the chat's
  archived state follows the file: opening it reads only or starts it, and its refusals
  (§chat.transcript/instant-open, "An archived chat") hold or end, as the file now says; its row
  moves between regions at the next listing, as any change made outside Sova does
  (§app.session-list/listing-reuse). An archive or unarchive this server makes reads the file again
  and changes only that one id, so what another process wrote survives it.
- **A damaged file** is kept aside, and an unreadable one left as it is (§app.server-runtime/state-files):
  either way its chats read as not archived, and while it is unreadable archiving and unarchiving
  are refused, the reason shown as the Failure toast's server message.
- **Undo.** On an archived session the same button, not red and with the undo icon
  (`undo.svg`), is Unarchive Session; for a compressed one it unpacks it first
  (§app.session-list/compressed-unarchive). Toast: "Moved back to Folders.", or "Moved back to
  {project}." when it goes back to a project of this computer (a session in its folder, listed
  there and not in Folders).
- **Live.** A live session stays on top (in Folders, or its project's block when not archived)
  whether archived or not, and still shows its `TUI` lead mark.
  Archiving one is refused: the button is `aria-disabled`, and its `title` says "Open in a TUI.
  It stays on top while live." Unarchiving a live session works.
- **Failure.** Toast: "Couldn't archive this session. {server message}". Nothing moves on a
  failed non-drag archive action. A drag's optimistic move is restored. Failed Undo
  restores the archived row and says "Couldn't unarchive this session. {server message}".
- An archived session opens and searches like any other row, but reads only until you press
  Unarchive: opening it (a click, a link, a reload, another device) shows its saved conversation
  and starts nothing, and in place of its composer it shows only the line saying it is archived and
  an Unarchive button (§chat.transcript/instant-open, "An archived chat"). Unarchive there
  does what Unarchive Session does (the same request and toast) and brings the composer back, with
  its draft; the chat
  starts at the first send, like one closed for being quiet (§app.chat-processes/idle-stop).

**Accessibility.**

- Folders is a `<details>` labelled by its `h2`, which sits inside the `<summary>` (the Projects
  and Groups heads' pattern): the outline and `aria-labelledby` read the heading, and `<details>`
  announces expanded or collapsed on its own. Folder labels become `h3`, since they're nested one
  level deeper. A folder is a `<details>` (see Folder open/closed state) and its
  `h3` sits inside the `<summary>`: the heading and its level stay, `aria-labelledby` on the
  `<details>` still names the section, and `<details>` announces expanded or collapsed on its own.
- For the Archive, `<summary>` is what AT announces ("Archive · 43, collapsed"). Use a plain
  `<span>`, not a heading, inside it, because headings inside `<summary>` are exposed
  inconsistently. `<details>` announces expanded or collapsed on its own.
- Keyboard: Tab reaches the summary, and Enter or Space toggles it. Rows inside a closed archive
  aren't focusable, which is native `<details>` behavior.
- Contrast: ink-2 on sunken is 7.65 (dark) and 7.22 (light). Muted on sunken is 5.40 and 4.75.
- Touch: the summary is `--row-height`, 44px. At 320px the strip holds a 16px twist, the word,
  and the count, well inside the 288px of usable width.

## §app.session-list/ordinary-surfaces — Ordinary surfaces and the sessions they leave out

Most of the pane is **ordinary surfaces**: they list the operator's own sessions, and every one of
them reads the same predicate, so no surface can drift from the others. Three kinds of session are
**special** and never appear on any of them:

- **Overseer files** (`SessionSummary.overseer`, §app.overseer/identity-and-clear) — reached only through
  the Overseer's own door (the Overseer button, Alt+O, `#/overseer`). Unlike an organization session, an
  Overseer file is in no search and no region at all.
- **Organization sessions** (`SessionSummary.org`, §app.organizations/org-sessions) — reached only through
  the Organizations region (§app.session-list/organizations), which is built from the same search hits as
  every other region, so they stay searchable there.
- **The merge queue's own chats** (the merge thread and its reviewers, §app.merge-queue/chats) —
  reached only from the project's Merge Queue tab, a run, and the branch's own Worktrees row. Like an
  Overseer file they are in no region, no search and no group, nor in the Organizations region, the
  Overseer page or the Agents board.

Worker sessions are left out of every region too (they are reached through their owner's row), and
for the same reason: something other than the operator runs them.

A **scratch session** (§app.session-list/scratch) is not special: it stays ordinary, so Needs you,
Recent, the search and the overview's counts list it as before. Only its place differs: Folders,
a project's block and the Archive with its date sections leave it out, and the Scratch region
lists it instead. The Groups region never holds one.

**The ordinary surfaces**, each of which leaves every special kind out:

- the global **Needs you** region (§app.session-list/needs-you) and its spine door;
- **Recent** (§app.session-list/recent), the spine's tiles, and the overview's `Last active` / `Resume`
  (§chat.transcript/landing-page) — enforced in Recent's own eligibility rule, so every caller gets it;
  a session's profile never leaves it out of these, and, of the sessions a project owns, they add back
  the one kind the operator started: a standalone project's coding session marked `operator`
  (§app.session-list/recent), which stays in its project's block too;
- **Folders** and the **Archive** with its date sections, their counts and their spine doors
  (§app.session-list/regions-top-and-archive), and the overview's `{live} live` count. Folders
  also leaves out a session a project of this computer lists (a session in its folder, not
  archived): it is listed with its project only. The overview's `{live} live` still counts it;
- the **Archive cleanup**: its counts, its sweeps and its one-session list (§app.session-list/archive-cleanup;
  the server's guard is §app.session-list/cleanup-org-guard);
- the **Groups** region and every way into a group (§app.session-list/groups), which add back
  every session a registered project owns (its overseer's conversations and its builds, whoever
  started them): those can be grouped and are drawn in their group, while they stay out of Folders,
  Needs you (but for a Setup proposal waiting on you, §app.session-list/needs-you), Recent (but for the operator's own builds) and the Archive and keep their place in their project's block;
- the **recent folders** offered for a new session (`GET /api/cwds`, the New Session dialog's Recent
  folders, `sova_list_folders`): never the Overseer's folder
  (`<stateRoot>/overseer/`), never an attached org's workspace dir, and never a folder only an org's
  own conversations (a hand-off, a project overseer) ran in. A project root is still offered once an
  ordinary or coding session has run there: the operator codes there. Never a scratch session's
  own folder (§app.session-list/scratch), and the dialog's prefill never takes one either.

The rule is one predicate on the client, `isOrdinarySession` in `src/lib/regions.ts` (Recent widens it with `isOperatorBuild`, and the groups read their own rule, `canJoinGroup`: every
main thread with no `org`; neither changes it): a main thread
(not a worker, not an Overseer file, not one of the queue's own chats) with no `org` that no registered project owns. A project owns
its overseer's conversations and its builds (`project.kind` `overseer` or `coding`), which its own
region lists (§app.projects/list), until the operator archives a standalone project's build: then it
is ordinary again and lives in the Archive (and its cleanup) like any archived session, never in the
project's block; a session only in a project's folder (`project.kind` `folder`,
with `folderOrg` but never `org` when an organization places the project,
§app.projects/folder-sessions) stays ordinary: the shortcut surfaces, the Archive and its cleanup
list it as before, while its place in the pane is its project's block, not Folders (on this
computer; a peer's row stays in Folders). It is deliberately **not** folded into
`isMainThread`, which the Organizations region, the Overseer page and the Agents board still read.
A server or mesh peer that sends no `org` leaves the session ordinary, exactly as it is listed today.

The toolbar's hidden count (`{n} sessions`, `{visible} of {total} sessions`) counts every session the pane
draws once — org sessions included, the Overseer's never — so the number always matches the list.

## §app.session-list/scratch — Scratch sessions: throwaway chats you delete by hand

A **scratch session** is a chat for a quick question or a try-out. It doesn't belong to any folder
of yours, never mixes with your real work, and when you're done with it you delete it outright. It
is a session like any other while it runs (same composer, same model menu, same tools). It differs
in four ways: where it runs, where it is listed, that it can never be archived, and how it goes.

- **Starting one.** In the New Session dialog (§app/new-session-dialog), **Create Scratch
  Session** sits beside Create Session as a second, neutral (not primary) button. It ignores the
  Folder field and starts no project coding session, whatever folder is chosen. It is offered only
  while the Host is this computer, and is not offered while another computer is chosen as host. The
  session starts on the same default model as any new chat. Bare `/new` typed in a scratch session
  starts another scratch session, in a fresh, empty folder, and leaves the first one untouched
  (§chat.slash-commands/in-the-thread). The catalogue starts one too
  (§app.session-commands/sessions-sweep): `POST /api/sessions` with `scratch: true`. Asking for a
  scratch session on a remote target is refused (400): "A scratch session runs on this computer."
  A new chat started from a scratch session is a scratch session too, in a fresh, empty folder of
  its own: **Run Again** on its profile chip (§chat.profiles/after-first-message) and a playbook
  picked into a new chat because this one already runs a playbook (§chat.playbooks/ways-in). The
  server keeps to that whatever asks: `POST /api/sessions` with a `cwd` that is a scratch folder
  starts a scratch session in a new folder, never an ordinary chat in a scratch folder.
  One session starts at a time in the page (§app.new-session-dialog/extension-tab): `/new` in a
  scratch session, or a playbook picked into a new chat, asked while another session is still
  starting or opening starts nothing, and its failure toast gives the reason "Another session is
  still starting. Try again once it opens."
- **It starts without Delegate, align and spec.** Every new scratch session starts in the normal
  major mode with the align and spec minor modes off, whatever the default profile or a named one
  sets. Only those three go off: everything else follows the profile as for any new chat (vis stays
  on if it is on, and the model, effort, helpers and the profile itself). It is a fixed rule, with no
  setting. The server applies it once, when it makes the session: after the default or the named
  profile is applied and before any first message, so the first prompt already runs in it. It
  writes the session's `mode` entry even when nothing changes, so the session is pinned
  (§chat/mode-menu) and a later change of the default never moves it. Memory, project and personal
  modes are left as they came. It holds for every way one
  starts: Create Scratch Session, `/new` in a scratch session, the catalogue's `scratch: true`,
  Run Again from a scratch session's profile chip even when that profile turns Delegate, align or
  spec on (§chat.profiles/after-first-message), and a playbook picked into a new scratch session
  (§chat.playbooks/ways-in), whose own modes then apply after it as in any new chat. A fork of a
  scratch session keeps its parent's modes, and a scratch session that already exists is never
  switched. A chat with no modes to switch counts as done. Any other failure to switch (or to pin)
  never fails the create and never deletes the session: it is made (201), its answer carries
  `modesNotSet` with why (as `modelNotSet` does for a model), and the server's log keeps it; the page
  shows nothing for it. A start whose named profile couldn't be set still gets its scratch modes.
  You can turn any mode on afterwards, as in any chat; the mode menu offers no Update {name} in a
  scratch session (§chat.mode-menu/save-for-new-chats).
- **Its own empty folder.** A new scratch session always runs in a fresh, empty folder of Sova's
  own, one per session, made when it is created under Sova's state folder
  (`<stateRoot>/scratch/<uuid>/`). It never runs in the dialog's folder or in any folder of yours.
  Sova never offers it back to you as a folder: not in the New Session dialog's prefill or Recent
  folders (§app.session-list/ordinary-surfaces), and not as a project (§app.projects/registration).
  A fork of a scratch session keeps its parent's folder, so the files the parent made are still
  there. The folder is deleted with the last chat running in it: deleting one of two sessions that
  share a folder never removes the other's, and a folder any other chat still names, scratch or
  not, however its header spells the path, stays. Only a folder directly under the scratch folder is
  ever removed; a scratch session whose header names any other folder (the scratch folder itself,
  one inside a scratch folder, or a folder of yours) keeps that folder and everything in it.
- **The mark.** A session is scratch from its creation to its deletion. The mark is set when it
  is made and survives restarts. It is kept in Sova's own state, never in the conversation: in the
  chat's home (`chat/meta.json`, §app.chat-homes/layout), or in the server-wide
  `scratch-sessions.json` for a chat without one, and it travels on the wire as
  `SessionSummary.scratch: true`. A scratch session never becomes a normal one, and a normal one
  never becomes scratch: nothing offers either change (no Keep Session). A fork of a scratch session
  is scratch too (§chat.session-fork/from-reply). Its helpers (workers and team members) belong to
  it, and they go when it goes.
- **Where it is listed: Scratch.** The sidebar has a region of its own, **Scratch · {n}** (n counts
  its sessions), directly under Folders and above Organizations and the Archive
  (§app.session-list/regions-top-and-archive). It is one flat list, with no folder sections, and the
  most recently active session comes first (`lastActiveAt`, ties on `createdAt` then `id`, like
  Recent). It is a native `<details>`, open by default and collapsible like Folders, using the same
  head pattern (an `h2` inside the `<summary>`). A collapse is remembered for the tab, and the region
  opens for a visit to one of its sessions, exactly as Folders does (`sessionStorage["sova:scratch-open"]`,
  `"0"` collapsed). While a search is on it reads "Scratch · {hits} of {total}", and it is hidden
  when it holds no session (or no hit). Collapsed, its head carries Busy's pulsing dot while an agent
  works in one of its sessions, as the Folders head does. It has no door on the collapsed spine
  and no Name {n} sessions button (§app.session-list/auto-titles): its head's only tool is
  **Delete All…**. A scratch session is listed **only** there: never in Folders, never under a project,
  never in the Archive or its date sections. Needs you, Recent and search still show it
  (§app.session-list/ordinary-surfaces). The row (first on its meta line), and the open session's
  head (before the TUI chip), carry a plain `Scratch` chip, a tag with no dot
  (§app.session-list/chip), titled "A scratch session: delete it when you're done."
- **Never archived.** A scratch session has no Archive anywhere. The Session tab's trash button
  reads **Delete Scratch Session**. The row's menu (§app.session-list/row-menu) and the Agents
  board's ⋯ menu (§app.insights/team-cards) show **Delete** where Archive would be. Dragging its row
  offers Delete alone, never Archive or a group (§app.session-list/drop-overlay). The open-failure banner offers no Archive
  (§app.shell/the-open-failure-banner), and the profile chip has no Stop {Label}, which archives
  (§chat.profiles/after-first-message). `POST /api/sessions/archive` refuses it
  (409), and so does every other archiver, the Overseer's `sova_archive` (§app.overseer/tools)
  included: "That is a scratch session: only you delete scratch sessions, and they are never
  archived." As a safeguard, landing a branch and removing a worktree never archive a scratch
  session, even one that somehow ran in that worktree.
- **Not filed elsewhere.** Move to Group… is disabled on a scratch row, reading "Scratch sessions
  stay in Scratch.", and the server refuses to put one in a group with the same sentence (409).
  Transport (moving it to another computer) is not offered, and the server refuses it too (409):
  "A scratch session stays on this computer." (§app.transport/start).
- **Deleting one: one click, no confirm, no undo.** Delete (the Session tab's button, the row
  menu, the board's ⋯, a drop on the drop overlay's Delete) removes the session at once, through `POST /api/sessions/delete {path}`. It
  removes everything Clean Up's delete of one session removes (the conversation, the chat's home
  with its helpers' conversations and records, its draft, title, tags, group and the rest,
  §app.chat-homes/lifetime), and what an ordinary chat loses when it is archived: the files holding
  its shell-mode commands' whole output (§chat.shell-mode/lifecycle) and, for a chat without a home,
  its shared folder. It also removes the scratch folder and Claude Code's own on-disk copies of that
  chat's conversation and of its helpers' conversations. The folder goes only when no other chat
  still runs in it (a fork shares its parent's). Those copies are only the files
  named from this chat's own id and its helpers' ids (never another chat's), under the scratch
  folder's project in every Claude login's config folder (the default one and each
  `claude-accounts/<id>`). Nothing else in Claude Code's store is touched. It does not wait for the session to have been quiet for 2 minutes,
  as Clean Up does. The chat's helpers are stopped first, and Delete waits for them before its home
  goes; an idle helper never holds it up.
  - **Said only once it's done.** The toast "Deleted “{title}”." shows only when the server's answer
    names this session's id as deleted. Any other answer says "Couldn't delete “{title}”." with the
    server's reason, or "The server didn't say it was deleted." If that session was open, the page
    goes to the home page (`#/`). The row leaves the list at the server's `chat.removed` event.
  - **Refused with its reason, never silently.** While the agent is mid-reply, or a helper of it
    is working, Delete is disabled and says "The agent is working. Stop it first." (a press on the
    disabled Session-tab button says it as a toast, since a phone has no hover). The server
    refuses on its own (409), each time with its sentence: mid-reply, still starting (its process
    not up yet, so nothing could close it), a helper working, a command from shell mode running, or a
    helper still in use: "The agent is working. Stop it first."; open
    in a terminal: "It is open in a terminal. Close it there first."; not a scratch session: "Only
    scratch sessions can be deleted this way." The page shows that reason. A refusal never looks
    like nothing happened.
- **Deleting them all.** The Scratch head carries **Delete All…** (a quiet small button, like Clean
  Up…), shown while this computer has a scratch session: a peer's scratch rows aren't counted,
  since the route deletes only this computer's own. It opens an `alertdialog`, like Clean Up's
  confirm (§app.session-list/archive-cleanup), with focus starting on Cancel and Escape cancelling.
  The dialog names how many scratch sessions will go, says it can't be undone, and says how many
  are still working and will stay; when all of them are, nothing can be deleted now and its
  destructive button is disabled. An extension's filter can take the button away
  (§app.session-list/extension-filter). Confirming sends
  `POST /api/sessions/delete-scratch`, which deletes each scratch session the way Delete does and
  skips each one it can't delete. Whether one is open in a terminal is read as each is reached, so a
  session opened in a terminal while earlier ones were going is refused with that sentence and kept. The answer is `{deletedIds, refused: [{id, path, title, reason}]}`,
  each reason one of Delete's sentences, and the page says both what went and what stayed. A mark
  whose session file can't be found is skipped and kept, never cleared.
- **Never automatic.** Only your Delete and Delete All remove a scratch session. No age, idle
  time, restart or sweep deletes one on its own. Clean Up's sweeps by age and of empty sessions
  (§app.session-list/archive-cleanup) are your own action and are unchanged: they may take a
  scratch session like any other session, and then its scratch folder and Claude Code's copies (its
  own and its helpers') go with it, as with Delete. Clean Up's one-session list offers only archived sessions, so it never
  lists a scratch session.

## §app.session-list/organizations — Organizations

The organizations' sessions, in one region of their own: the **last region before the Archive**, so
the pane reads Needs you → Recent → Groups → Automations → Projects → Folders → Scratch (§app.session-list/scratch) → **Organizations** → Archive. It is the only
place in the pane that lists an organization session (§app.session-list/ordinary-surfaces): hand-offs
and gathering sessions, offers, and the coding sessions a project started; each project's current
overseer is not a row but an **eye on its project's heading**, and its cleared conversations are in
no region (they are in the overseer's own History, §app.project-overseer/page). Shape: its own
**Needs you** list first, then **organization → project**, each project's rows in three groups:
**Conversations** and **Conflicts to settle** (each split Not started / In progress / Done) and
**Sessions** (running or waiting, then Done), every Done collapsed. Its Sessions also list the sessions
in a placed project's folder (§app.projects/folder-sessions), which are not organization sessions and
stay on the shortcut surfaces and in the Archive, but not in Folders: on this computer the project
is their place; an archived one is in the Archive only. Every active project of an org
is listed under it, with sessions or without, and its name opens its page, so a project is one
click away from the pane.

Standalone projects (§app.projects/standalone) have a **Projects** region of their own, above
Folders and Organizations and shaped like it with no organization level: each project's heading with its
overseer's eye, then its sessions with no group heading, folded by the heading's own arrow (§app.projects/list). A standalone project's overseer
conversations and coding sessions are listed there and on no ordinary surface, as an
organization's are here, until a coding session is archived: it then moves to the Archive. The other
sessions in its folder (`project.kind` `folder`, §app.projects/folder-sessions) are listed in its
Sessions while not archived, and not in Folders; the shortcut surfaces and the Archive list them as
before. Unlike this region, the Projects region never lists an archived session and its head counts
projects (§app.projects/list).

```html
<!-- Omitted entirely when it has no row, no eye and no listed project (with a query: 0 hits), like the Archive. -->
<details class="sidebar-region sidebar-orgs" aria-labelledby="r-orgs" open>
  <!-- The Needs you head's pattern: the <summary> toggles, the <h2> is what the outline reads. -->
  <summary class="sidebar-orgs-summary">
   <h2 class="sidebar-region-head" id="r-orgs"
       title="Hand-offs, project overseers, and the coding sessions they started, by organization and project.">
    <svg class="icon icon-sm icon-twist" aria-hidden="true">…chevron-right…</svg>
    Organizations <span class="sidebar-region-count">· 12</span>
    <!-- only while ≥1 org session waits on you; open or collapsed -->
    <span class="chip chip-warn org-waiting" title="2 sessions waiting on you."><i class="chip-dot"></i>2 waiting</span>
    <!-- only while collapsed and an agent works in one of its sessions: Busy's dot, pulsing -->
    <span class="session-group-active" title="An agent is working in one of these sessions">
      <span class="session-rail-dot"></span><span class="visually-hidden">, an agent is working here</span></span>
   </h2>
  </summary>

  <!-- 1. Its own Needs you: only while it has rows. Not collapsible. -->
  <section class="org-needs-you" aria-labelledby="r-orgs-needs">
    <h3 class="list-group-label" id="r-orgs-needs"
        title="The 2 organization sessions waiting on you, newest first."><span class="org-needs-dot" aria-hidden="true"></span>Needs you <span class="text-num">2</span></h3>
    <ul class="list">…Needs you rows, §app.session-list/needs-you: one slim line, title then "{org} · {project}" muted at the right, no chip, Dismiss on a chat's row…</ul>
  </section>

  <!-- 2. One per org, by name A→Z, ties on id. Open by default, memory only. -->
  <details class="session-group org-section" open>
    <!-- no folder or building icon: an org is not a folder on disk (the group head's rule) -->
    <summary class="list-group-label group-label org-label" title="5 sessions in Mamluk Arabia. 1 waiting on you.">
        <svg class="icon icon-sm icon-twist" aria-hidden="true">…chevron-right…</svg>
        <span class="group-name"><bdi>Mamluk Arabia</bdi></span>
        <span class="org-needs-dot" aria-hidden="true"></span><span class="visually-hidden">, 1 waiting on you</span>
        <span class="session-group-active">…</span>
        <span class="text-num">5</span>
      <a class="button button-icon button-ghost org-link" href="#/orgs/org_…"
         aria-label="Open the Mamluk Arabia page" title="Open the Mamluk Arabia page">…arrow-right…</a>
    </summary>
    <!-- one per project, by name; Other last -->
    <!-- the sticky project heading: the h4 is the outline's name, the eye sits beside it -->
    <div class="org-project-head">
      <!-- the name is a link to the project's page (Other, with no project, is plain text) -->
      <h4 class="list-group-label org-project-label" title="~/webapps/rakiba-site">
        <a class="org-project-name project-region-link" href="#/projects/prj_…">…folder…<bdi>Rakiba site</bdi></a>
        <span class="text-num">6</span></h4>
      <!-- only while the project has a current overseer; hung into the right gutter -->
      <a class="button button-icon button-ghost org-overseer" href="#/s/<its path>"
         aria-label="Open the Rakiba site overseer · working" title="Open the Rakiba site overseer · working"
         aria-current="page"><!-- only while its conversation is open -->
        …eye…
        <!-- at most one mark: Busy's pulsing dot (working), else the turn-error mark, else the unread dot -->
      </a>
    </div>
    <!-- the project's groups, in this order; a group with no row is omitted -->
    <section class="org-group" aria-labelledby="…">
      <h5 class="org-group-label" title="Gathering sessions and offers sent to people.">Conversations <span class="text-num">5</span></h5>
      <!-- each state only while it has rows; rows by lastActiveAt, newest first -->
      <h6 class="org-state-label">Not started <span class="text-num">1</span></h6>
      <ul class="list">…rows; line 2 is the hint: "Link not sent yet" / "Not opened yet" / "Opened, no reply yet"…</ul>
      <h6 class="org-state-label">In progress <span class="text-num">2</span></h6>
      <ul class="list">…</ul>
      <!-- collapsed, memory only -->
      <details class="archive-date org-done">
        <summary class="list-group-label archive-date-label" title="Done or closed, and the ones you archived.">
          <svg class="icon icon-sm icon-twist" aria-hidden="true">…</svg> Done <span class="text-num">2</span></summary>
        <ul class="list">…</ul>
      </details>
    </section>
    <section class="org-group">
      <h5 class="org-group-label" title="Sessions asking someone to settle two decisions that disagree.">Conflicts to settle <span class="text-num">1</span></h5>
      …the same three states; each row's line 2 names what is in conflict: "In conflict: invoicing"…
    </section>
    <section class="org-group">
      <h5 class="org-group-label" title="Coding sessions this project started, and the other sessions in its folder.">Sessions <span class="text-num">3</span></h5>
      <ul class="list">…running or waiting…</ul>
      <details class="archive-date org-done">…Done: merged (per git), archived, or ended in a terminal; summary title "Merged, archived, or ended in a terminal."…</details>
    </section>
  </details>
</details>
```

- **Which sessions.** Every search hit with `SessionSummary.org` (§app.organizations/org-sessions) — the
  same hit list every region reads, after the host filter and the query. `org` wins over every other
  field: a TUI-live org coding session, a web one, an archived one all live here and nowhere else in
  the pane — except a cleared overseer conversation, which no region lists. Rows are the unchanged `SessionRow` — its activity column (replying, subagents working), its lead
  mark (TUI, unread dot, turn-error mark, needs-you kinds), baton holder suffix, time and sigil — and open `#/s/<path>`. A session in a
  placed project's folder (no `org`; `SessionSummary.folderOrg` names the org and project,
  §app.projects/folder-sessions) is a row in its project's Sessions, and not in Folders, never in the region's Needs
  you (the global one lists it), and never once archived (the Archive lists it);
  `folderOrg.projectArchived` leaves it out with its project.
- **Which projects.** Every project this host's project list (`GET /api/projects`, §app.projects/list)
  places in an org (`space.kind` `org`) and that isn't archived has its heading under its org,
  with sessions or without, and an org with such a project has its section even with no session:
  a project with no session is its heading alone (its linked name and a 0 count). The list is read
  with the session list, as the Projects region reads it. It holds this host's projects only, so
  it adds nothing while the host filter names a peer, and a peer's project is listed only through
  its sessions. A search keeps a session-less project only when the search finds the project
  (below).
- **An archived project is left out** (§app.organizations/archive): a session whose `org` carries
  `projectArchived` is in no org → project list, its project has no heading and no eye, and it is
  not in the region's count (nor its org's). Only while it waits on the operator is it shown, in the
  region's own Needs you. An org whose every project is archived and none waiting has no section; a
  region with nothing else left is omitted, as with no rows.
- **Its Needs you.** The region's first block, above the organizations: every org session **waiting on
  the operator**, one row per session, labelled with its place. A session waits on you when it isn't
  finished and its `baton`
  carries `needsYou` (a person's question, a limit reached), `sendLink` (a link to send) or at least
  one of `proposals` (a referral to approve) — read from the session list, so it holds whatever
  Overseer proactivity is — or when the attention digest has an **act** item for it (a dialog open, an
  errored turn, a worker error; §app.overseer/attention-digest). Its row is a Needs you row
  (§app.session-list/needs-you). Its **hover text** carries every waiting sentence, newest first: the digest's, verbatim, else the same words built from the baton — "{from} → you:
  {question}", "Send {to} their link: {question}", "Approve {name} ({role}) proposed by {by}?". Its **name** reads "{org} · {project}" (no project:
  "{org}"). Order: newest waiting item first (`since`), ties on path.
  Like the global Needs you, it is a **shortcut, not a place a session lives**: each row is still under
  its project. Not collapsible (the region's own twist collapses it); omitted when it has no rows. The
  global Needs you never lists these sessions (§app.session-list/needs-you). Like a global Needs you
  row, a row here has no menu of its own: it leaves when what it waits on is answered, or when you
  dismiss it (§app.session-list/needs-you-dismiss). A dismissed session is out of this list and of every
  `{k}` this region counts, the baton's own waits included, until it has something new.
- **A project's items, too.** The same block lists the digest's items that belong to a project
  rather than a session, each a row opening the project page, the digest's sentence as its hover text: first each
  held act (§app.project-overseer/holds), the one going ahead soonest on top, its sentence recounted
  on the list's clock and **Cancel** beside the row's link; then, newest first, each conflict for the
  operator to settle (`conflict-to-operator`, §app.requirements/routing) and each project whose main
  stakeholder left (§app.organizations/stakeholder), and each overseer's WhatsApp message that was
  not sent (`outreach-not-sent`, §app.outreach/send), which opens the person's page instead. Their
  name reads "{org} · {project}". The block, and the
  region, show while only such items wait.
- **Organization → project → rows, always.** The org level is drawn even with one org, so the shape
  doesn't change when a second is attached. There are no `cwd` folder heads: every gathering session
  shares the workspace folder, which means nothing to the operator. Orgs sort by name, then id; projects
  by name. A project the org's statecharts no longer know is "Unknown project"; a workspace file with
  no project is "Other", which sorts last.
- **The project level is a sticky label, not a section** (an `h4`, sticking like a folder label). Its
  `title` is the project root, `~`-shortened, read from the project overseer's folder when the region
  holds one, else from the project list's `root`; otherwise the project's name. The project's name
  is a link to its page (`#/projects/<pid>`, with `?host=` for a peer's project,
  §mesh.remote-sessions/org-pages), the Projects region's own link; "Other" (no project) is plain
  text. At
  folded width only project labels stick; org summaries don't, so two sticky levels don't eat the screen.
- **Three levels, told apart at a glance.** Organization, project and session rows each read as
  their own level, in the Projects region too (its projects are the project level): an org head
  is the pane's largest name (heading-s, semibold, full ink); a project head is a step down
  (body size, semibold, full ink, a muted `folder` icon before the name), set in one step under
  its org beside the org's guide line, one unbroken line centred under the org's chevron from its
  head down past its last project (in the Projects region, with no org, the project's own guide
  line runs from its arrow down beside its rows instead; §app.session-list/guide-lines); its groups and states keep their
  quieter labels (the eyebrow and caption), and its rows are the unchanged rows. Counts stay muted.
  Consecutive projects are split by space and a rule, at every width.
- **Order inside a project.** Rows by `lastActiveAt`, newest first, ties on `createdAt` then `id`
  (`src/lib/session-order.ts`'s activity comparator): the question here is who replied.
- **The project overseer's eye.** The project's current overseer (`org.kind` `overseer`, not
  finished) is never a row: it is a 44px ghost **eye** link at the end of its project's heading, hung
  into the right gutter like the org link, opening `#/s/<its path>` (a plain link: nothing is
  written). A started overseer is also a row in the Overseer split button's ▾ list, with the same
  mark: in words, or a new reply as the count of its unseen replies (§app.overseer/entry-button). A project with no overseer yet has no eye and no row
  there; its project page's Start Overseer is the way in. The eye reads only the session list, so nothing more is fetched, and carries at most one mark,
  in this order: **working** (the row's Busy: Busy's pulsing dot, the one sanctioned animation),
  **last turn failed** (the row's turn-error mark), **new reply** (the row's unread dot). Its name
  says the same: "Open the {project} overseer", plus " · working", " · last turn failed" or " · new
  reply". While its conversation is open the eye is tinted selected with `aria-current="page"`, like
  the global Overseer button on `#/overseer`, and shows no failed or new-reply mark (you are looking at
  it). Level and pause are not shown here: they are its chat head's (§app.project-overseer/page).
  Should a project ever list two current overseers, the newest is the eye and the other stays a row.
- **The project's groups**, in this order, each omitted while it has no row (a project with only an
  overseer is its heading and eye):
  - **Conversations**: its gathering sessions and offers (`org.kind` `gathering`/`offer`) that are not
    settle sessions.
  - **Conflicts to settle**: its settle sessions (`baton.settle`, §app.organizations/org-sessions),
    whoever started them — the operator's Reconcile or re-route, a project overseer's reconcile, or
    the run Sova starts itself after a resolution. Each row's line 2 names what is in conflict:
    "In conflict: {area}".
  - **Sessions**: its coding sessions (`org.kind` `coding`: the overseer's, Start Coding Session's and New Coding Session's), and the sessions in its folder (`folderOrg`).
  - A workspace file no project claims (`other`) is a plain row under its project ("Other"), with no
    group.
- **The three states** of a conversation or a settle session, each a label with its count, shown only
  while it has rows: **Not started** — nobody it was sent to has written yet (`baton.written` absent),
  even if a link was opened; **In progress** — someone has written and it isn't done or closed;
  **Done** — `done` or `closed` (`org.finished`), or archived. A Not started row's line 2 is a hint:
  "Link not sent yet" (no live link), "Opened, no reply yet" (a person opened a link, `baton.opened`),
  else "Not opened yet"; one the operator holds (Needs you says it) has none. On a settle row the hint
  follows the conflict: "In conflict: {area} · Opened, no reply yet".
- **Sessions** list the running and waiting ones (the row's own lead mark says which); a build **merged**
  (per git, `org.finished`) or archived is in the group's Done. A folder session is running or
  waiting while it is live, or a web session not archived (the Folders rule); otherwise it is in
  Done, and once archived it is not in the region at all.
- **Done** is a collapsed tail in each group (memory only, like the Archive's date sections), omitted
  when empty; open, its rows sit one step in beside its own guide line, under its chevron
  (§app.session-list/guide-lines); it replaces the old per-project Finished list. Like a folder's rows
  (§app.session-list/content-rules), a Done builds its rows only once it is first open (by the
  operator, a search or the selected session) and keeps them after it closes, so a project whose
  folder holds hundreds of finished sessions costs its Done head alone. A **cleared overseer conversation** (an
  `overseer` session that is finished) is listed nowhere in the pane: its overseer's History opens it.
- **Counts are sessions.** The region head counts every row it holds once, Done included (a Needs
  you row is not counted twice); while searching it reads "· {hits} of {total}". The eye is not a row
  and is not counted, and neither is a cleared overseer conversation. Each org's count stays visible
  open or closed, like a folder's in Folders; each project counts all its rows, Done included, and
  each group, state and Done counts its own. A project with no session counts 0, and adds none to
  its org's or the region's count; a region of such projects alone reads "· 0".
- **Nothing waits unseen.** While any org session waits on you, the region head carries a warn chip —
  dot and word, "{k} waiting" — open or collapsed, and so does the spine door (below). Each org summary
  carries a wordless warn dot with its hidden clause (", {k} waiting on you") and the count in its
  `title`. A collapsed region head, and an org head open or closed, carry Busy's pulsing dot while an
  agent works in any of its sessions (the folder head's mark, §app.session-list/content-rules).
  While an extension's filter leaves waiting org sessions out, its Needs you says how many, as the global one
  does (§app.session-list/needs-you), and the block and the region stand for that line alone too; the door's name adds it.
- **Open by default; a collapse is remembered for the tab** in `sessionStorage["sova:orgs-open"]`
  through `writeKey`, `"0"` collapsed and anything else open. Orgs open by
  default and every Done stays closed, both in memory only. **Forced open**, without changing the stored
  choice, while a search is on (with every org and Done that holds a hit). When you move to a
  session inside it (a click, a link, a notification, or loading the page on it) the
  region, its org and, if needed, its Done open for that visit without changing any choice, so its
  `aria-current` row, or its project's `aria-current` eye, is visible; then each is yours to close
  (the Archive's case 2): a collapse you make while on that session stays shut through every
  refresh, running agent and new message until you open it or move to a session again. A folder
  session of this computer's project opens its sections the same way, here or in the Projects
  region, since Folders no longer lists it; one Folders still lists (a peer's, or an archived one)
  opens nothing here.
- **The org link.** Each org summary ends with a 44px ghost icon link to `#/orgs/<id>`, hung into the
  right gutter like a group's `⋯`; it stops its own click and keydown so it doesn't also toggle the org.
  Names truncate with an ellipsis, the full name in `title`.
- **Archiving.** Org sessions are web sessions, so the session head's Archive button and the drop
  overlay's Archive tile (§app.session-list/drop-overlay) still work (§app.session-list/regions-top-and-archive "Archiving"). The row moves to its
  group's **Done** in its project, never to the Archive; Unarchive moves it back. A workspace file is never
  deleted by archiving, even empty (§app.session-list/archive-org-guard); an org coding session
  nothing was ever sent in is a husk like any other and is deleted. Toasts: "Archived. Find it in
  {project}, under Done." and "Moved back to {project}." (no project: "Archived. Find it in {org},
  under Done." / "Moved back to {org}."; a project with no name left: "its project").
- **Never grouped.** An org session can't be put in a group (§app.session-list/groups).
- **Search** matches an org row on the org's name, the project's name and the baton holder's name, on
  top of the usual fields, and a settle session on its conflict's area, so "rakiba", a person's name
  or "invoicing" finds it (§app.session-list/search). A
  search that hits a project's current overseer and nothing else there shows that project's heading
  and eye with no rows. A search also finds a listed project (above) by its name, its folder or
  its org's name: its heading, linked, stays under its org with only the rows the search hit
  (none, for a project with no session), and so does its org's section.
- **The spine** carries a door for the region, shown exactly when the region is on screen (a
  region of session-less projects alone included, its door reading 0): the
  `building` icon over the region head's count, named "Organizations · {n} sessions" in its `title`
  and `aria-label`, plus " · {k} waiting on you" and a warn dot at its corner while any org session
  waits (§app.session-list/spine). Pressing it expands the pane, scrolls the region into view and
  focuses its `<summary>`; the stored open state is left alone.
- **Accessibility.** The region head is the Needs you region's form, a `<summary>` wrapping the `h2`
  the outline reads; org heads and Done are `<summary>` with plain spans (headings inside a
  summary are exposed inconsistently — the Archive's rule); the Needs you label is an `h3`, project
  labels `h4`, group labels `h5` and state labels `h6`, and a project's eye is a real link beside its `h4`, never inside it. The warn and
  working dots carry hidden words. Enter or Space toggles; the org link and the eye are real links
  with a name.

## §app.session-list/archive-by-date — Archive by date

The Archive (only; the top region is unchanged) splits into date sections first, then into the
usual folder groups inside each section. Sections, newest first, keyed on `lastActiveAt` by
**local calendar day** in the browser's time zone (`archiveGroupOf` in `src/lib/archive.ts`):

| Section | `lastActiveAt` is |
|---|---|
| Today | today (a future time from clock skew counts as today) |
| Yesterday | the previous calendar day |
| Last 7 days | 2–7 calendar days ago |
| Last 30 days | 8–30 calendar days ago |
| Older | more than 30 days ago, or unparseable |

```html
<details class="sidebar-region sidebar-archive" open>
  <summary class="sidebar-region-head">…Archive · 43…</summary>
  <details class="archive-date" open={dateOpen(d)} onToggle={…}>
    <summary class="list-group-label archive-date-label">
      <svg class="icon icon-sm icon-twist" aria-hidden="true">…chevron-right…</svg>
      <span class="archive-date-name">Today</span><span class="text-num">4</span>
    </summary>
    <details class="session-group" aria-labelledby="a-today-0" open>
      <summary class="session-group-head">
        <h3 class="list-group-label" id="a-today-0" title="/home/user">…folder, path, count…</h3>
      </summary>
      <ul class="list">…session rows…</ul>
    </details>
  </details>
  <div class="archive-tools">…Clean Up…, see Archive cleanup…</div>
</details>
```

- **Order.** Rows keep the `lastActiveAt`-descending order; folder groups inside a section follow
  the usual rule (their newest row first), so one folder can appear in several sections.
- **Empty sections** are omitted, including while a search filters the list. The count is the
  rows visible in that section.
- **Collapsed by default.** Each section is a native `<details>`, so an open Archive first reads
  as five short lines (label + count), not a wall of rows. The whole 44px summary toggles it, and
  the chevron rotates 90° when open, like the Archive head. Folder groups inside an open section
  collapse on the same rule as everywhere else, and are collapsed by default too (see Folder
  open/closed state), so opening a date section shows its folders, each one line.
- **Open/closed state** follows the Archive's rule: the user's choice per section lives in
  `sessionStorage["sova:archive-date-open-{id}"]` (`id` is `today`, `yesterday`, `week`,
  `month`, `older`; `"1"`/`"0"`), read on load and written on `toggle`. A section opens
  **without** changing its stored choice while a search query is non-empty (so every hit is
  visible), and when you move to a session inside it it opens for that visit, then is yours to
  close: a collapse you make while on that session stays shut until you open it or move to a
  session again.
- **Look.** The summary is the `.list-group-label` eyebrow (mono, micro, uppercase, muted), plus
  semibold, at `--row-height`: a 16px twist in the folder icon's column, the name, and the count
  at the right. Hover inks it. It doesn't stick; the folder labels under it keep sticking. A
  `--color-border` rule separates sections and sits under an open section's summary. An open
  section draws a guide line under its chevron and its folders sit one step (`--space-5`) in
  beside it;
  pressing the line collapses the section (§app.session-list/guide-lines). No new colors.
- **Accessibility.** AT reads the summary ("Today 4, collapsed"); it holds spans, not a heading,
  for the reason given under Regions. Folder labels inside stay `h3`, each inside its own folder
  `<summary>`. Tab reaches each summary,
  Enter or Space toggles it, and rows in a closed section aren't focusable.
- **Row time vs section.** Row line 2 still uses `relativeTime`, which counts 24-hour spans, so
  just after midnight a row can read "3h ago" under Yesterday, or "yesterday" under Last 7 days.
  Accepted: the section answers "which day", and the row answers "how long ago".

## §app.session-list/guide-lines — A group's guide line collapses it

Every collapsible group inside a region has a guide line beside its contents, and pressing the
line while the group is open collapses it. The groups are organizations, user groups, folders (in
every list: Folders, inside an Archive day), the Projects region's projects, every
Done (an organization project's three, and a Projects-region project's "{n} done"), and every
Archive day. The region bands themselves (Needs you, Groups, Automations, Projects, Folders,
Organizations, Archive, and Scratch, a flat list with no groups inside, §app.session-list/scratch) have no line, and neither do the labels that don't collapse: an org's
project heading, Conversations, Conflicts to settle, Sessions, their state labels, and Other.

- **Every line runs down from its head's chevron**, its centre on the chevron's centre (within
  half a pixel, at any zoom: both are placed from the same tokens), from the head down to the end
  of the group's contents. An organization's line is one unbroken line down past all its
  projects, never a piece per project. Two kinds:
  - **Beside the contents**: an organization, a user group, an organization project's Done and
    an Archive day. The chevron keeps its place (the head's `--space-4` inset plus half the 16px
    icon), the line starts at the head's bottom, and the contents sit one step in to give it a
    lane of its own: an org's projects and its Done's rows `--space-5` + `--space-1` (28px, where
    an org's projects already sat), an Archive day's folders `--space-5` (24px), clear of the
    folder's own line further in, and a user group's rows `--space-5` plus a folder's 4px (28px),
    where its folders' rows sat. A user group holds its rows directly, so its line runs from its
    head down past its last row.
  - **Beside a folder's or a project's rows**: a folder (in every list) and a Projects-region
    project, and that project's "{n} done". A session row draws its activity column inside its own
    box (§app.session-list/content-rules), so the line runs beside the rows, never behind them, and
    nothing a row draws reaches it. The chevron and the line sit on the **fold axis**, 17px
    in from the block's own inset (a folder's 4px, so 21px from the list's edge): where the rows'
    state rail used to centre, so no head moved. The rows sit just clear of the line's 12px press
    box, 23px in from that inset (the axis plus half the box), so neither a row's hover nor the
    open row's tint ever reaches the line, and nothing sits on top of it; the open row needs no
    stronger line. A project's "{n} done" puts its chevron and line one step further in
    (`--space-5`, 24px, plus the axis: 41px from the project's inset), clear of the project's own
    line, and its rows 24px + 23px = 47px in.
- **The look.** Every line is 2px of `--color-border`, as before. On hover the pointer becomes a
  hand, the line takes `--color-border-strong`, its group's head lights up (the `--color-sunken`
  hover fill and full ink) so you can see what will close, and a tooltip reads "Collapse {name}",
  where {name} is what the head shows: the org's or group's name, the folder's path, the project's
  name, "Done" (or "{n} done"), the day's name.
- **What a press does.** The line is a transparent box about 12px wide (`--space-3`), centred on
  the 2px line, so a press up to 6px either side of it lands. Nested lines (a folder's inside an
  Archive day, a "{n} done" inside its project) stand far enough apart that
  their boxes never overlap; were two ever closer, their boxes would split at the midpoint
  between them. What sits on a line keeps its own press: a head on top of it (a sticky folder or
  project head). Pressing the line of an open group closes it exactly as pressing its head
  would: the same `toggle`, so the choice is remembered the same way, in the same place
  (a folder's and an Archive day's in `sessionStorage`, an org's, a group's, a Done's and a
  project's in memory), and it counts as your own collapse while you are on a session inside it
  (§app.session-list/organizations "Open by default"). A closed group draws no line.
- **Where you land.** If the group's head had scrolled out of view above the list's top, the list
  scrolls so the collapsed head sits at the top of the list, a sticky head included (its rows
  vanish under it). If the head was in view, nothing moves.
- **Keyboard and screen readers** keep using the head, which already opens and closes the group
  (Enter or Space on its `<summary>`, or the project's arrow button). The line is `aria-hidden`,
  has no `tabindex` and no role: a shortcut for a pointer, never another Tab stop. Its box is under
  the 44px target minimum on purpose: an affordance, not a destination, beside a head that is the
  full 44px control.

## §app.session-list/archive-cleanup — Archive cleanup

One quiet button at the end of the open Archive, after the date sections, deletes old or empty
sessions in bulk. It uses `POST /api/sessions/cleanup` (`cleanupSessions` in `src/lib/api.ts`).

```html
<div class="archive-tools">
  <button class="button button-sm button-ghost" aria-haspopup="dialog">Clean Up…</button>
</div>
```

- **Why one button.** Three delete buttons inline read as a toolbar competing with the date
  labels. One ghost `button-sm`, right-aligned in its own row under a `--color-border` rule, sits
  where a list's footer action would. The ellipsis says a dialog comes first.
- **Picker.** Clean Up… opens a `.modal` (`role="dialog"`, focus trapped, focus starting on the
  first action): title "Clean Up Archive", the line "Pick what to delete or compress. You'll see how
  many sessions match first.", then the three actions as `.list-row` buttons in a
  bordered `.cleanup-choices` box (`--r-lg`). Each row shows the label (`.list-title`), its scope
  (`.list-meta`, the same `cleanupScope` text as the confirm dialog), and a chevron. Accessible
  names stay "Delete Sessions Older Than 7 Days", "… 30 Days", "Delete Empty Sessions", with the
  scope as the description. Foot: spacer · `Cancel`. Esc and the scrim cancel.

```html
<ul class="list cleanup-choices">
  <li><button class="list-row list-row-interactive cleanup-choice" aria-label="Delete Sessions Older Than 7 Days" aria-describedby="cleanup-pick-0">
    <span class="list-main"><span class="list-title">Older Than 7 Days</span>
      <span class="list-meta" id="cleanup-pick-0">Sessions last active more than 7 days ago.</span></span>
    <svg class="icon icon-sm">…chevron-right…</svg>
  </button></li>
  …Older Than 30 Days, Empty Sessions…
</ul>
```

- **Actions.** `{ mode: "age", minAgeDays: 7 }`, `{ mode: "age", minAgeDays: 30 }`, and
  `{ mode: "husks" }` (sessions nothing was ever sent in — drafted ones included, and deleting
  one drops its stored draft too; a chat holding or running a command from shell mode is none, and
  is kept, and so is a project's Setup chat waiting for its first message). The server decides what matches and
  what it protects. The UI shows its numbers and never counts on its own. None of them ever
  matches a session in an attached organization's workspace `sessions/` (baton transcripts,
  project-overseer conversations), however old or empty; those are left out silently and are not
  in `skipped`. See §app.session-list/cleanup-org-guard. Nor do they ever match a Moved row, whose
  home is the safety copy of a chat that moved to another device (§app.transport/moved-row): it is
  left out silently too.
- **Never an organization session in the picker** (§app.session-list/ordinary-surfaces): they are
  never in the Archive, so the one-session list below never offers one. Nor a scratch session
  (§app.session-list/scratch), which is never archived and is deleted with its own Delete. The
  sweeps by age and of empty sessions treat a scratch session like any other, and deleting one
  also removes its scratch folder and Claude Code's copies of its and its helpers' conversations.
- **Hidden while searching.** Cleanup ignores the search, so a Clean Up… button under a
  filtered list would suggest it only acts on the matches. An extension's filter hides it for the same
  reason (§app.session-list/extension-filter).
- **Flow.**
  1. Pick an action: its row's meta line reads "Checking…" and every row and Cancel are
     `aria-disabled` while `dryRun: true` runs (Esc and the scrim do nothing then). When it
     answers, the picker closes and focus goes back to Clean Up…, so later dialogs return focus
     there too. On failure, the picker closes and a toast says "Couldn't check what to delete.
     Nothing was deleted. {server message}".
  2. The confirm dialog (`.modal` with `role="alertdialog"`, focus trapped, and focus starting on
     **Cancel**) shows the dry run's count, which is `deletedIds.length`, or `deletedCount` when no
     ids are sent:
     - Title "Delete {n} sessions?", then the scope ("Sessions last active more than 7 days
       ago." or "Empty sessions: nothing was ever sent in them."), then "This permanently deletes
       their transcript files — this can't be undone."
     - If any were skipped, a muted caption: "{n} skipped: {a} open in a TUI, {b} mid-turn, {c}
       just written. They stay as they are." It lists only the nonzero reasons.
     - Foot: `Delete {n} Sessions` (`.button-destructive`, "Deleting…" while pending) · spacer ·
       `Cancel`. Esc and the scrim cancel, except while deleting.
     - With 0 to delete, the title is "0 sessions to delete." and the body adds "Nothing matches
       right now, so nothing was changed.". The foot has only `Close`.
  3. Confirm: `dryRun: false`, then toast and announce "Deleted {n} sessions." (with the skipped
     sentence appended when nonzero) and refresh the list. If the open session's id is in
     `deletedIds`, go to `#/`.
  4. On failure: toast "Couldn't delete sessions. Some may be gone; the list is refreshed. {server
     message}", then close the dialog and refresh anyway.
- **Lenient responses.** Missing or malformed fields read as 0, or as no ids
  (`parseCleanupResult`), and never throw. A server without the endpoint (404) goes down the
  failure path in step 1.
- **Width.** One button fits any sidebar width. At 320px the picker is the usual bottom sheet
  and the scope lines wrap rather than ellipsize, since the cut-off part ("30 days") is the point.

### Deleting one session

The bulk actions never name a row, so one bad session would sit in the Archive forever. The
picker's second half fixes that: below the three bulk actions, when any session carries the
archive mark, the line "Or pick one archived session to delete or compress." and one `.cleanup-choice`
row per archived, not-live, ordinary session — newest first, titled with the session's own title, its meta
the relative time, its accessible name `Delete “{title}”`. The bulk actions stay the first focus.
Hidden while the Archive holds no archived row (the operator's order: archive first, delete
after).

- **Request.** `{ mode: "paths", paths: string[] }` — 1 to 100 paths, each validated exactly like
  the archive route's `path` (`resolveSessionPath`), so a path outside the sessions dir is a 400
  before anything runs. The UI always sends exactly one.
- **Every field is checked first.** In every mode, a `dryRun` that is present and not a boolean
  ("dryRun must be true or false"), a mode that isn't `age`, `husks` or `paths`, a `minAgeDays`
  that is present and not 7 or 30, and a `paths` that is present and not 1 to 100 strings are each
  a 400 with its sentence before anything runs: a malformed `dryRun` is never read as a real run.
- **Guard.** Only sessions carrying the archive mark are deletable this way; that's the order of
  operations (§app/session-list "Archiving"), and it's what stops a mis-click from destroying live work. An
  unarchived session is refused with the reason "Not archived — archive it first, then delete it."
  The bulk rules apply unchanged: live, mid-turn and just-written sessions are skipped and counted
  in `skipped`, and a file whose header doesn't parse, one that's already gone, or a path outside
  the sessions dir is refused rather than deleted. Refusals come back in the response's additive
  `refused: [{ path, reason }]` (absent for age and husks), one entry per refused path. A
  session in an attached organization's workspace is refused even when archived, with the reason
  "Belongs to an organization's workspace — Clean Up never deletes it." See
  §app.session-list/cleanup-org-guard.
- **Flow.** The same dry-run-then-confirm flow as the bulk actions, through the same dialog: for
  one path the scope line reads "One archived session: “{title}”." and the irreversibility line is
  singular — "This permanently deletes its transcript file — this can't be undone." Refusals show
  as muted captions (`“{title}”: {reason}`), and the toast appends their reasons; with 0 candidates
  and a refusal the body says "Nothing was deleted."
- **After.** The list refreshes like the bulk path, and the open session's deletion navigates to
  `#/` for the same reason (a transcript that can no longer load).
- **Recorded tours.** Only a transcript actually deleted by cleanup triggers its tour cleanup (§app.tours/storage): standalone source links and previews are revoked first, then the runtime is durably tombstoned in the same synchronous turn before any await to refuse new work and cancel attempts; recording children settle before host-local jobs, private state and source editions are removed. Dry runs and refused or skipped deletions leave these alone. A successful irreversible transcript deletion remains reported as deleted if later tour cleanup fails; missing-chat tour routes remain missing 404, and startup plus a cheap periodic sweep finish residual cleanup with bounded secret-free diagnostics. The sweep starts once every session root is registered. A shutdown waits (at most 5 s) for a pass already running and starts none. The pending-cleanup diagnostic is logged once, and again only after a clean pass. A chat whose remembered transcript is still in place is confirmed without listing any session folder. With no deletion marker, a chat's tours are cleaned only when its owner is confirmed absent on two sweeps at least a minute apart that see the same session folders; the first sweep after a start never cleans on absence alone, and a chat that reappears in between keeps its tours. A chat moved by hand outside Sova's known folders is therefore treated as deleted. A leftover whose deletion Sova itself recorded is finished on the first sweep. An access refusal caused only by permission, containment, symlink, header or index uncertainty never authorizes destructive tour cleanup; a confirmed absent owner or concrete regular contained deletion marker is required. Already-reviewed destination-owned hand-off snapshots and installation-wide reusable site approvals and test-account credentials are retained.

## §app.session-list/archive-compress — Compress, beside Delete in Clean Up

Clean Up (§app.session-list/archive-cleanup) also compresses: the archived chats of a range, or
one archived chat, whatever their age.

- **The button.** Older Than 7 Days and Older Than 30 Days each have a second, smaller
  button at the end of their row, just before its chevron: `Compress` (`button-sm button-ghost`,
  accessible name "Compress Sessions Older Than 7 Days", "… 30 Days"). The row and the button are
  siblings in the `li`, never one inside the other; every row's chevron sits at the box's edge, with
  Compress or without. Each one-session row below has one too ("Compress “{title}”"),
  except a row already compressed. Empty Sessions has none, since an empty session holds nothing to
  keep. Compress sends the same request as its row, with `action: "compress"` (absent or `"delete"`
  is a delete, as before). An `action` that is present and not one of those is a 400 with "action
  must be delete or compress", checked with every other field before anything runs. It takes
  only the sessions carrying the archive mark, in that range or that one path. Others, and ones
  already compressed, are left out silently. Live, mid-turn and just-written sessions are skipped and
  counted, as for a delete. It answers `compressedCount` and `compressedIds` in place of the deleted
  ones. What compressing does, and how a compressed chat then shows, is
  §app.session-list/archive-compression.
- **The flow** is the delete flow with its own words. The confirm dialog (`alertdialog`,
  focus on **Cancel**) is titled "Compress {n} sessions?", then the scope, then "They stay in the
  Archive, marked Compressed. You can still read, unarchive and delete them, and the Overseer can
  still search them." The skipped caption is the same. The foot is `Compress {n} Sessions` (`.button-primary`,
  "Compressing…" while pending) · spacer · `Cancel`. With 0, the title is "0 sessions to
  compress." and the foot only `Close`. Done: toast and announce "Compressed {n} sessions.", with
  the skipped sentence appended when nonzero, then refresh the list. Failure: "Couldn't compress
  sessions. Some may be compressed; the list is refreshed. {server message}". For one session the
  scope line is the one-session line, and the body "It stays in the Archive, marked Compressed.
  You can still read, unarchive and delete it, and the Overseer can still search it."

## §app.session-list/cleanup-org-guard — Cleanup never deletes organization sessions

Every session file inside an attached organization's workspace `sessions/` folder (baton
transcripts, project-overseer conversations, anything else started there) is out of reach of
`POST /api/sessions/cleanup`, in every mode. That folder belongs to the organization, and its
statecharts point at those files by name, so deleting one leaves a record whose
transcript is gone.

- **Older Than 7 / 30 Days, Empty Sessions.** An organization file never matches, however long it
  has been idle and whether or not anything was ever sent in it (a fresh baton waiting on its first
  link is a husk by shape). It is left out silently, like the Overseer's files, and is not counted
  in `skipped`.
- **Dry run = real run.** The count the confirm dialog shows comes from the same rule, so it never
  includes a file the delete would then refuse.
- **One archived session (`paths`).** Even archived and named, an organization file is refused with
  the reason "Belongs to an organization's workspace — Clean Up never deletes it."
- **Which folder.** The server's own mapping from a session path to its attached organization
  decides membership. Ordinary sessions, and a folder no longer attached, follow the usual rules.

## §app.session-list/archive-org-guard — Archiving never deletes organization sessions

Archiving an empty husk (a session nothing was ever sent in, with no stored draft) deletes its
file, since the list never shows a husk and an archive mark on it could never render. A chat that
holds a command run from shell mode, or is running one, is no husk: it is archived, and the command
its close stops is kept (§chat.shell-mode/lifecycle). A session
file inside an attached organization's workspace `sessions/` is the exception: `POST
/api/sessions/archive` never deletes one. A fresh baton still waiting on its first link is a husk
by shape, and the organization's statecharts name those files, so deleting one leaves a
record whose transcript is gone.

- **Archived instead.** Such a session is archived like any other: it gets the archive mark and
  its runtime is closed, and its file, its web origin, draft, title, tags, attachments and group
  stay as they were.
- **Which folder.** The same mapping as §app.session-list/cleanup-org-guard decides membership.
  Ordinary husks, and a folder no longer attached, are still deleted on archive.
- **A scratch session is never archived**, husk or not (§app.session-list/scratch): `POST
  /api/sessions/archive` refuses it with its reason and deletes nothing. It goes only by its own
  Delete.
- **Recorded tours.** Retaining the transcript on archive retains its tour pictures; the real deletion of an ordinary husk instead triggers the same source-link revocation, recording cancellation and settled artifact cleanup as other actual transcript deletions (§app.tours/storage). Independent destination-owned checked hand-off snapshots and installation-wide reusable site/account state survive. A later tour-cleanup failure does not reverse or misreport the actual husk deletion; missing-chat tour reads stay missing 404 while startup and periodic cleanup retry residual state. Permission, containment, symlink, header or index uncertainty can deny access but never alone authorize destructive tour cleanup; that requires confirmed owner absence or a concrete regular contained deletion marker.

## §app.session-list/search — Search

- **Matching.** Case-insensitive substring match on `title`, `cwd`, `model` (by its id and by the name the
  row shows), and the session's
  manual tags (§app.decisions/session-tags; never a topic), filtered on the client as
  the user types (no debounce needed for fewer than 2k rows). Without tags, a row matches as before.
- **Inside an extension's filter**, while one is on, which then says what matches outside it
  (§app.session-list/extension-filter).
- **Empty groups.** A group with no matching rows is hidden, and so is a region with none.
- **Organization rows** also match on the org's name, the project's name and the baton holder's
  name (§app.session-list/organizations).
- **Projects.** A project is found by its name or folder (an org's project by its org's name too),
  in the Projects region and the Organizations region alike: its heading, its name a link to its
  page, stays while the search is on, with no matching row under it when none of its sessions
  match (§app.session-list/organizations, §app.projects/list).
- **Every region.** The query filters the top region, Organizations and the Archive alike. While the query is
  non-empty, the Archive is forced open so matches are never hidden in a collapsed region.
  Clearing the query restores the stored open/closed choice. The count row
  (`{visible} of {total} sessions`) covers both regions, and each region head shows its own
  filtered count.
- **Count.** `.search-count` always says `{visible} of {total} sessions`, and just
  `{total} sessions` when the query is empty, but it is **never printed**: it stays in the DOM,
  visually hidden at rest and while searching alike, as the field's `aria-describedby` and the
  polite live region that speaks the filtered count. The line shows no resting session total.
- **One toolbar line, every width.** Below the brand row the pane carries exactly one toolbar
  row, unfolded and folded alike: the **search field** on the left, always on screen, taking the
  room the button leaves (placeholder "Title, folder, or tag", with its Clear Search `×` while
  there is a query; named "Search sessions" by a visually hidden label, its hover text "Search
  sessions (/)" with the set's key, §app.keyboard/hover-text), and at the right end the Overseer split button (§app.overseer/entry-button:
  the eye and the word Overseer, then ▾). When the line is tight the field shrinks, never the
  button. **Focus widens the field:** clicking into it, or `/`, gives it the whole line and hides
  the split button; leaving it while it is empty brings the button back. While it holds a query it
  keeps the whole line, focused or not, until the query is cleared. Nothing else is on it: no search toggle, no Close Search,
  no select control and no working count (that figure is the foot's, §app.insights/sidebar-foot).
  The hidden count stays in the DOM, so the field's description and the live count still speak.
  Blur never clears the field: leaving it and coming back finds the query as it was left.
- **Keys.** `/` anywhere, while focus isn't in a text field, focuses the field (from the spine,
  the pane expands first, §app.session-list/spine). `Esc` inside the field clears the query
  first; a second `Esc`, on the empty field, leaves it (the split button returns), and focus goes
  back to the list without moving it: the open session's row if it is on screen, else the first
  row on screen (with no row on screen the field simply loses focus). The list stays where it
  was scrolled.
  Clear Search returns focus to the input.

## §app.session-list/extension-filter — While an extension's filter is on

Controls that an extension puts at the top of the list (§app.extensions/list-top) can narrow it to a part of
the sessions. **Sova never hides one that way without saying so.** The sentences are Sova's own, outside
anything an extension draws, and no extension can change or remove them.

- **The line.** While the filter hides a session, or might, a line stands under the controls with `Show
  All`: "36 hidden by this filter". It counts the sessions outside the Archive that the host filter, and the
  person menu where it stands in the foot, would list, and adds the Archive's once they are read: "36
  hidden, and 30 archived", or with only those hidden "30 archived hidden by this filter". While none is
  known to be hidden and the archived sessions aren't read yet it says "This filter applies to archived
  sessions too", with no number, since none is ever guessed. A filter that hides nothing has no line.
- **Show All** sets every tabs and menu control, of both extensions, to its option that shows everything,
  those not drawn included, and the person menu up here to Everyone. It is a choice like any other
  (§app.extensions/list-top-controls), and is offered only where it would bring something back.
- **The open session stays listed**, whatever the filter, and is never counted as hidden. So a chat you
  start while a filter is on doesn't vanish under you; once you leave it, it is listed only where it passes.
- **Search** covers the filtered list, and the line then says what lies outside: "3 matches outside this
  filter", "0 matches outside this filter", or "Reading archived sessions…" until they are read. With no
  match inside and some outside, the list says so too (§app.session-list/states).
- **Needs you** (§app.session-list/needs-you) says what it left out in a line under its head: "5 more
  outside this filter", or "5 outside this filter" with none listed. It stands while the region is
  collapsed, and pressing it is Show All. The region and its door on the spine stand for that line alone
  too, and the door's name adds its words. Where the attention digest's 30-item cap dropped
  some it says "At least 30 more outside this filter", or with none known "More may be outside this filter".
  Items of no session, such as a failed deploy, are listed whatever the filter. Organizations' own Needs you
  has the same line.
- **Counts on the options** say how many sessions that option alone shows, the Archive's and the search left
  out, so they move only when sessions do, not when you open the Archive or search. An option has no number
  until the list was read with its label.
- **Every region follows it**: Recent, the spine's tiles, Groups, Automations, Projects, Folders, Scratch,
  Organizations and the Archive. Where a region would then say something untrue, it says what is so:
  - Folders, emptied by it: "No folder sessions match this filter.", and the Archive isn't opened for that;
  - a group: "4 sessions outside this filter." when emptied, "4 more outside this filter." under the rows it
    still lists. Deleting the group still names and counts every session in it;
  - Folders' and Projects' "of {total}" counts what was there before the filter;
  - the Archive's head has no number until the archived sessions are read, then the number it lists; emptied
    by the filter, the Archive stays and says "No archived sessions match this filter."
- **Nothing acts on what you can't see.** Scratch's `Delete All…` and the Archive's `Clean Up…` act on every
  session, so neither is offered while the filter hides something, or might.
- **Folded away.** While a filter is on and the list is the spine, its Expand button carries a dot, and its
  name and tooltip add "A filter is on", whether or not it hides anything just then.
- **Spoken once.** The search field's spoken count says both: "12 sessions. 36 hidden by this filter." The
  line itself is silent.
- **The list alone.** The Overview, the project cards, the Agents board, the app's badge and notifications
  ignore the filter and show everything. The host filter and the person menu in the foot have no line, as
  before.

## §app.session-list/working-now — Working now: the one count

**One count says how much work is running right now: the sessions whose own turn is running,
plus the subagents working, on this host and every connected host.** It is `workNow()` in
`src/lib/work-now.ts`, one pure function, and every place that shows it reads it — the foot's
Agents row and its doorway on the spine (§app.insights/sidebar-foot), the phone bar
(§app.insights/sidebar-foot-phone) and the spine's tally (§app.session-list/spine) — so no two
can disagree. The session list's toolbar line carries no working figure: it holds only the search
field and the Overseer split button (§app.session-list/search).

- **Sessions** are main threads whose own turn is running. On this host: each fresh host session
  in the Agents poll (a fresh live record that isn't a headless worker pi, `isHostSession`) whose
  `state` is `working`. On a connected host: each row of that peer's session
  list that isn't a worker's own session, with `activity.state` `working`, or not open in a TUI
  and `busy`. A session's subagents never make its own turn count.
- **Subagents** are workers working: each such session's `workerCounts.working` (starting,
  running or stopping; a waiting, done, failed or stopped worker never counts) on this host, and
  each peer row's `workers.working`. Team members are workers, so they are in it already: a team
  is never added, and no worker is counted twice.
- **The open chat** speaks for itself: while a chat is open, its socket's own run state and its
  socket's working-subagent count replace what the poll or the peer list said of that session
  (and count it when neither lists it yet), so the count moves with the composer, not 5 s later.
- **Connected hosts** count from the session lists the page already reads every 15 s
  (§mesh.remote-sessions/host-filter) — nothing new is polled. A peer that isn't answering, whose
  list is a stale one, or whose list hasn't come yet adds nothing, and the count is then a
  **floor**: the figures stay bare, and only the sentence says so — "At least 7 agents working
  now: 2 sessions and 5 subagents. Work on desk isn't counted: it isn't answering." ("desk and
  laptop … they aren't answering"; a floor of 0: "No agents seen working now. …"). A host that
  keeps its sessions from this one (`hidden`, §mesh.peers/grants) is left out altogether: nothing
  of it is shown, so it neither adds to the count nor makes it a floor.
- **Unknown** until the first Agents poll answers: no figure anywhere, never a 0, and the
  sentence "Agents working now: not known yet".
- **The sentence** — "7 agents working now: 2 sessions and 5 subagents" ("1 agent working now: 1
  session"; a part at 0 left out, "3 agents working now: 3 subagents"); "No agents working now" at
  a known 0. The count ignores the search and the host filter.

## §app.session-list/states — States

| State | What renders |
|---|---|
| Loading (first fetch, after 300ms) | 6 × `<div class="skeleton skeleton-row">` inside `.sidebar-list`, separated by `--space-2`. Put `aria-busy="true"` on the `nav`. Nothing appears before 300ms |
| Still loading (no list yet, a read running for 8 s) | The placeholder rows give way to `<div class="empty sidebar-still-loading" role="status">`: title "Still loading…", body the live fact: "{n} KB received so far." (MB past 1024 KB, one decimal) while the answer arrives, "Waiting for the server to answer." before its first byte. `aria-busy` stays on the `nav`. It leaves when the list lands, or for Error when the read fails (§app.session-list/list-reads) |
| Error (no list yet) | Only while this window has never held a list: once rows are on screen, a failed or hung read never shows it, and the window tries again quietly (§app.session-list/list-reads). `.banner.banner-error` at `--space-3` inset, with `alert-circle`. Title: "Couldn't read your sessions." Body: when the server didn't answer (the read hung three times, the connection failed, or a gateway answered 502, 503 or 504 for it), "The server didn't answer in time. Check it's running, then retry." when the server answered with an error of its own (a 401, a 500), "Nothing in `~/.pi/agent/sessions` or your chats folder was changed. Check the server is running, then retry." Either way the reason follows, muted: "(no answer after 3 tries)", "(The Sova server isn't reachable.)", "(503 Service Unavailable)", or the server's own error. `.banner-action`: `<button class="button button-sm">Retry</button>` |
| Empty (0 sessions on disk) | `.empty`. Title: "0 sessions in `{dir}`.", `{dir}` the sessions folder of the server's own agent dir (`GET /api/sessions/dir`), with the home folder as `~` (`~/.pi/agent/sessions` on a default host); once the chats folder exists (`GET /api/chats-folder`), "0 sessions in `{dir}` or `{chats folder}`.", the chats folder written the same way, since the chats made since chat homes are kept there; until the server has said, "0 sessions yet." Body: "Start one here, or run `pi` in a terminal. It'll show up in this list." One `.empty-action`: `New Session` (secondary) |
| No matches | `.empty`. Title: "0 of 48 match “{query}”." Body: "We search titles, folders, models, and tags." Action: `<button class="button">Clear Search</button>` |
| No matches, but some outside an extension's filter (§app.session-list/extension-filter) | `.empty`. Title: "0 matches for “{query}” in this filter." Body: "3 matches outside it." (1: "1 match outside it.") Action: `Show All` |
| No search, and a filter leaves nothing (an extension's, the host filter, the person menu) | `.empty`. Title: "0 of 48 sessions match this filter." No body and no Clear Search: nothing was searched |

## §app.session-list/tokens — Tokens

Sidebar ground `--color-surface`. Row hover and `:focus-within` `--color-sunken`, on the whole
row (`.session-row-shell`); open row `--color-accent-tint`, on the whole row
(`.session-row-shell-current`). Each row has a `--stroke-thin` `--color-border` divider under it,
the last in a list none. Title `--color-ink`, `--fw-medium` (530), at `--fs-body` − 1px (13.5px at
the default size; derived, so it follows Settings → Text size) and `--lh-body`; an unread row's
title `--fw-semibold` (600). Summary `--fs-micro`, `--color-ink-2`. Facts (line 3,
or line 2 with no summary) `--color-ink-muted`, `--fs-micro`. The title's line and the micro
lines are `--lh-body` and `--lh-micro` rounded to a whole pixel (21px and 14px at the default
size). Micro here is a
recorded exception (§design/deviations): the line is a row of short facts, never a sentence.
`.list-meta` elsewhere stays caption. Row padding `--space-2` top and bottom; on the left one side
width, `--session-side` (`--space-5`, 24px), the activity column's room, and on the right that
width plus `--session-sigil-nudge` (5px), 29px, the sigil slot's room, each flush with the row's
edge; both follow `--session-side` if it changes, the nudge staying at the right edge; the text
column at least 40px tall; `min-height: --row-height`.

**The activity column** (`.session-activity`). Inside the row's box, from its top to its bottom
on its left edge, `--space-5` wide, its contents stacked and centred both ways with a 3px gap: the
replying dot (`.session-activity-dot`, `--status-info`), Busy's 7px `--r-full` `currentColor` dot
(`.session-rail-dot`) running `live-pulse`; under it the subagents number
(`.session-activity-count.text-num`), `--font-mono` `--fs-micro`, line-height 1,
`--color-ink-muted`, running `live-pulse` (`.session-activity-pulse`) only when there is no dot,
and "99+" drawn with `letter-spacing: -0.1em` (`.session-activity-count-wide`) so it clears the
title at every text size. An idle row draws nothing in it. It is the only part of a row that ever moves,
and one thing in it at a time. The folder head's `.session-group-active` (`--status-info`,
inline-flex, `flex: none`) pulses the same Busy dot it always has.

**The time** (`.session-time`), the facts line's first words: `--font-mono` at the line's own
`--fs-micro` (11px at the default size) and line, `--color-ink-muted`, `nowrap`,
`flex: none`, never in another colour (a replying row's time is a time like any other). No time
column: the sigil sits in the row's right slot, inside the link's box, centred in the row's height,
3px from the text ((24 − 18) / 2) and 8px from the row's right edge (the same 3px plus
`--session-sigil-nudge`, 5px), so the sigils line up down the list.

**The sigil** (`.row-glyph.session-sigil`, `src/waiting-glyph.css`). The Agents board's row glyph,
drawn at 18 × 18 in the sidebar (`--sigil`, `SIGIL_PX`; the board's and a Sessions tab's stay
22 × 22), `overflow: visible`: its track `--color-border` and its arc `--color-ink-muted`, each
1.8 units with round caps, the arc `--status-warn` from 80% and `--status-error` from 95%; the
number `--font-body` weight 700 tabular in `--color-ink`, kept at the size it has on the 22px
glyph (`sigilCountSize`) so it stays legible; one `--color-ink` dot per open alignment
(`.row-glyph-dot`) at the composer glyph's place and spacing scaled to the row's ring, its dots
sitting just below the box. With nothing to draw, an empty box of the same size
(`.row-glyph-empty`). No animation and no transition.

**The lead mark** (`.session-lead`, on the title's line, `--space-2` before the title, its glyph
1em square at the title's size): the failed turn's `alert-circle` in `--status-error`
(`.session-turn-error`); `TUI` (`.session-lead-tui`, the word drawn by the stylesheet) in
`--color-accent`, `--font-mono` `--fw-semibold` uppercase at `--fs-micro` − 2px (9px at the
default size), line-height 1, `letter-spacing: 0`, no plate and no border, static; the needs-you
kinds (`.session-signal-wrap` holding `.session-signal-asks`, `-stalled`, `-unverified` in
`--color-ink-muted`, `-looping` in `--status-warn`); the unread dot (`.session-unread`) 7px,
`--r-full`, `--color-accent`. No lead mark moves.

**Line 3's marks.** The worktree count (`.session-worktrees-count`) and the branch-state marks
(`.session-branch-mark`, `.session-branch-mark-{you|fix|thread|ready|done|checking|queued|landed}`) are
12px glyphs dropped 2px below the baseline, 2px before a tabular figure, `--space-2` between
marks and none before the first (the landed mark leads when nothing else is left), and none
moves. The landed mark's glyph is `check-double`, two ticks far enough apart to stay two at 12px.
The worktree count is in `--color-ink-muted`; each branch-state mark, its
glyph and its figure alike, is in its state's tone: ready, done and landed `--status-success`, needs you
`--status-warn`, needs a fix `--status-error`, waiting for the merge thread and queued
`--status-info`, checking `--color-accent`, on a plain, hovered or open row in both themes. Every
tone stays at or above 4.5:1 on each of those grounds (lowest: light 4.83:1, the warn mark on the
open row; dark 4.67:1, the checking mark on a plain row); the landed mark shares ready's and done's
tone, so it adds no new pairing. The
remote dot (`.session-remote-dot`) is a 6px `.chip-dot` in `--color-ink-muted`, `flex: none`.
The profile (`.session-profile`, the name in `.session-profile-name`) is words in the line's own
`--color-ink-muted`, no icon, never wrapping, its name an inline-block capped at `16ch` with its
own ellipsis.

**The details card** (`.row-card`, `src/components/row-hover-card.css`, §app.session-list/hover-card).
Its own surface, neither a tooltip (`.tip`) nor a menu (`.popover`): `position: fixed`,
`--color-surface`, a `--stroke-thin` `--color-border` border, `--r-lg`, `--shadow-2`;
`min(320px, 100vw − 2 × --space-2)` wide, at most the window's height less 2 × `--space-2`;
padding `--space-3` `--space-4`; `--fs-caption` / `--lh-caption` in `--color-ink`. The title
(`.row-card-title`) at `--fs-body` / `--lh-body`, `--fw-semibold`; the summary and the now line
(`.row-card-summary`, `.row-card-now`) and the after-merge lines (`.row-card-merge`) in
`--color-ink-2`; the facts (`.row-card-facts`, a `dl` of `.row-card-fact` rows) under a
`--stroke-thin` `--color-border` rule, labels in `--color-ink-muted`, values right-aligned; the
worktrees' marks (`.row-card-marks`, the row's 12px glyphs, the worktree glyph in
`--color-ink-muted` and each branch state's glyph in its row tone, the words beside them in
`--color-ink`) and branches
(`.row-card-branches`, `--font-mono` `--fs-micro` in `--color-ink-2`) across the card's width;
nothing smaller than `--fs-micro`. The "Open work" line (`.row-card-open-work`) on
`--status-warn-bg` in `--color-ink`, `--r-md`, padding `--space-1` `--space-2`. Fades in over
`--dur-fast`, none under `prefers-reduced-motion`. `pointer-events: none`, `z-index` 45: above
the sidebar and its tooltips, below menus, the drop overlay, dialogs and toasts. The folded strip
(`data-place="bottom"` / `"top"`) is inset `--space-2` (plus the safe area) from the window's
sides and its bottom or top edge, at most `50vh` high, its summary clamped to 3 lines.

**Lines 2 and 3.** `.list-line` is `display: flex`, `align-items: center`, gap `--space-2`,
`min-width: 0`, `flex-wrap: nowrap`, with a 2px top margin on `.list-summary-row` /
`.list-meta-row`; inside it the text is `flex: 1; min-width: 0; margin: 0` and keeps its own
ellipsis, and a mark before it (the draft's pencil, an owner, a host, the remote dot) is
`flex: none`. The draft pencil leading line 2 is pinned to the line box (`--fs-micro` ×
`--lh-micro` square) in `--color-ink-muted`.

**The spine.** `--spine-width` 64px, `.app-sidebar`'s `border-right` kept; 44px items leave 9.5px
either side of the 63px content box, so a focus ring (2px offset + 2px width) clears the edge.
`.spine` is a flex column; `.spine-head`, `.spine-regions`, `.spine-stats` and `.spine-foot` are
`flex: none` columns, gap `--space-1`, padding `--space-2` 0, each after the head with a
`--stroke-thin` `--color-border` top rule; `.spine-head`'s top padding is `(56px − --tap-min) / 2`,
so Expand centres where the head's Collapse did. `.spine-tiles` is `.pane` with `flex: 1`, the same
gap, padding and rule, and `min-height: --tap-min + 2 × --space-2`. `.spine-item` is a ghost
`.button-icon`: transparent border and ground, `--color-ink-muted`; hover and press
`--color-sunken` with `--color-ink`; `[aria-current="page"]` `--color-accent-tint` with
`--color-ink`. `.spine-region` / `.spine-stat` stack the 16px icon over `.spine-count`, 2px apart;
the count is `--font-mono` `--fs-micro` tabular, line-height 1, `--color-ink-muted` (`inherit` on
hover). `.spine-tile` is 44 × 44, `--r-md`, `--color-ink-2` monogram in `--font-mono`
`--fs-mono` `--fw-medium` (the capitals are in the string, from `monogram()`; the tile's
`text-transform: uppercase` is redundant, not the mechanism); hover `--color-sunken` / `--color-ink`, current
`--color-accent-tint` / `--color-ink`, focus the standard ring. `.spine-dot` is 8px, `--r-full`,
`--space-1` in from the tile's top-right corner: `-live` `--color-accent` fill, `-busy`
`--status-info` fill, `-working` a `--stroke-icon` `--color-ink-muted` ring with no fill.
`live-pulse` runs on `-busy` and `-working` and on nothing else in the spine.

Chips, here and everywhere else in the app, are the one shared chip (§app.session-list/chip). Group
label `--font-mono`, `--fs-mono`, `--color-ink-muted`, padding `--space-3` `--space-4`
`--space-2`; a collapsed folder's label takes `--space-3` at the bottom too, so its padding is
even, and the folder after a collapsed one drops the `--space-4` top margin that otherwise
separates an open folder's last row from the next divider. Head
`min-height: 56px`, border `--color-border`. Brand is
`--fw-display`, letter-spacing −.03em, and `--fs-heading-s`. The mark takes `--color-accent`; the
word never does.

## §app.session-list/chip — The one shared chip

Every status pill, tag and count in the app is the one shared chip (`.chip`), and no screen sizes,
pads or nudges a chip of its own. It is the compact chip box: 16px tall, padding 0 6px, gap 5px, a
4px dot with no nudge. Its text is `--font-mono` uppercase, `--fw-semibold`, `--ls-mono-caps`
(.08em), line-height 1, at `max(9.5px, --fs-micro − 1.5px)`, so it follows Settings → Text size
(§app.settings-dialog/themes) and never goes below 9.5px. The label sits optically centred on its
cap height in every code font (trimmed to cap height and baseline where the browser supports
`text-box`). A `.chip-count` takes the same box, size and weight, keeps lower case and tabular
numbers, and an icon inside one is 12px. The tags once drawn by hand are this chip, each in its own
colour: on the pipeline screens "per selection" / "narrow rerun", "back", a name's role tag
("Decisions"), "Add" / "Change" / "Remove" and a tab's count; the resource monitor's "Guess"; the
changes viewer's "uncommitted", with a dot; the Merge Queue settings source tag ("Project file",
"Set by Sova", "This computer"). A collapsed step row keeps the bare status word and dot with no box
(§chat.transcript/tokens).

## §app.session-list/accessibility — Accessibility

- **Landmarks.** `aside[aria-label="Sessions"]` > `nav[aria-label="Session list"]`. Each folder is
  a `<details>` labelled (`aria-labelledby`) by the `h3` in its `<summary>`; a user group holds
  its rows directly, with no folder inside it. Rows are plain links in a `ul`, so the browser provides
  Tab/Enter behavior with no roving tabindex. Collapsed, the `aside` keeps its name and holds
  `nav[aria-label="Recent sessions"]` instead; every spine item is a real tab stop in reading
  order, with an `aria-label` and a `title` — the skill's rule, "an unlabeled icon is a guess",
  applied to every one. The spine's toggle carries `aria-expanded`, and Ctrl/⌘+B does the same
  as pressing it. What extensions put at the top of the list stands between the search field and the `nav`, in
  that Tab order (§app.extensions/list-top-controls).
- **Selected row.** Mark the link with `aria-current="page"`; the whole row takes the open tint.
- **One keyboard stop per row.** The row is its link and nothing inside it is a tab stop: not the
  activity column, not the lead mark, not the sigil, not a branch mark, not the profile. Nor is the
  details card a focus rests on (§app.session-list/hover-card): it can't be Tabbed into. Extra stops per row would add hundreds to a
  278-row list, and every fact they could offer is already in the link's name. Pressing anywhere
  on the row, its sigil and marks included, opens the session; none of them does anything of its
  own.
- **What the link's name says**, in reading order: the lead mark's hidden words where it has
  them ("Turn failed. ", the needs-you kind's words, "New activity. "; "New activity. " too on an
  unread row whose lead is another mark), "Draft. " for the draft pencil, the title and the baton
  holder, line 2 when it isn't the facts (the summary, the draft line or the reason), then the
  facts line in its order on screen: the whose-and-where marks' words ("Yours. ", a host's name),
  then ", " and the time (", replying, " and the time while
  the chat replies: the word is in the name, never on screen), then the worktrees that haven't
  landed and each state in words, then the landed ones ("2 worktrees: 1 branch needs a fix, 1
  branch queued. 3 branches landed. "; all landed: "11 branches landed. "), the profile when the
  row names one ("Profile Reviewer"), and the readiness badge and chips, then the clauses: the open questions (", 3 open questions"; 1: ", 1 open question"),
  ", open in a TUI", the provider-limit sentence while a reply waits on one, ", {n} subagents
  working now", the remote clause (", remote on {target}") and the host clause. Measured at
  d9350b85b: "Replying with three subagents Merge queue retries and holds, replying, 9m ago, 3
  subagents working now". The
  context reading is **not** in it: the name is read on every arrow-down through 279 rows, and
  "context 237,412 of 1,048,576 tokens (24%)" on each would bury the title the user listens for.
  **The cost, plainly: a screen-reader user gets no context fill from the list**, nor the model
  or the follow-up check's "Open work" sentence, which the details card shows a pointer
  (§app.session-list/hover-card) and which are hidden from assistive technology there. They open the
  session, where the head's gauge states the sentence and, through `#context-desc`, the number
  (§chat/context-window). A sighted pointer user gets the sentence on the sigil's hover; a touch
  user gets it on long-press, the platform's own `title` gesture.
- **Nothing relies on colour or motion alone.** Each lead mark has its own shape (the failed
  turn's circle, the word `TUI`, the needs-you glyphs, a dot for unread) and its words. The
  activity column's replying dot is told from the unread dot by its place (the left column, not
  before the title) and its colour, and its words are its `title` ("pi is replying in this
  session") and the row's name (", replying, "); the subagents number is a figure, with its words
  in the row's name. **The cost, plainly:** the row has no word for replying on screen any more
  (the user chose the dot alone), so under `prefers-reduced-motion`, which stops the pulse, a
  sighted user tells a replying row by the dot's place and colour. The branch marks are coloured by state, but each state has its own shape and words, so the colour only repeats them (the three green ones are three shapes: ready a check in a circle, done a plain check, landed a double check); and the sigil's
  warning and error colours repeat what the arc's length already shows. The marks and the sigil are
  `aria-hidden`; their `title`s are for pointers (with Session details on hover on, a mouse reads
  the details card instead, §app.session-list/hover-card), and the link's name is for everyone. The card is never
  announced.
- **Touch.** There is no hover on touch, and nothing on a row raises a toast: the row is the
  44px-plus target, and a tap on it, its marks included, opens the session. What a pointer reads
  in a `title` a touch user reads in the open session, or by long-press. The details card
  (§app.session-list/hover-card) never opens from a touch or a pen, and a touch-only device keeps the row's `title`s.
- **The spine's tile dots are the sanctioned wordless status.** Everywhere else, status is a mark
  **and** words, or a mark in a place of its own: a row's `TUI` is a word, and its replying dot
  stands alone in the row's activity column, its words in its `title` and the row's name. A 44px
  tile holding a two-letter monogram has no room for a word, and the spine exists to be narrow.
  What carries the state instead:
  1. **Shape and motion, not hue alone.** TUI is a filled static dot, Busy a filled pulsing dot,
     working a hollow pulsing ring: motion separates TUI from the other two, and fill separates
     Busy from working. The row says `TUI` in words where the tile can only mark it.
  2. **The tile's `aria-label` names the session and says its state in words**
     (§app.session-list/spine), so a screen-reader user hears what the row's lead mark says.
  3. **The `title`** names the session and folder; the state words are one gesture away in the
     session itself, which is where the tile goes.
  4. **It is opt-in.** The spine is a state the user chose, and the rows, with their words, are
     one Ctrl/⌘+B away.

  **The cost, plainly:** a sighted user sees a dot and no word, and under
  `prefers-reduced-motion` the pulse stops on its end state, so TUI and Busy — both filled — differ
  by hue alone (working keeps its ring). The rows don't share that limit. A TUI session that is
  also running subagents shows only its TUI dot; the tile's name still carries both. The folder
  head's Busy dot is the same mark carried up to a collapsed folder, not another status; it has its
  `title` ("An agent is working in this folder") and its hidden clause (", an agent is working
  here").
- **Narrow widths.** At the pane's narrowest, at a 390px phone and in both themes the title,
  summary and facts truncate before anything else, the time and the sigil never do, and every
  fact a truncated line lost is still in the link's name.
- **Contrast.** Ink on surface is 12.34 (dark) and 17.86 (light). Muted on surface is 4.96 and
  5.74. Muted on tint is 5.06 and 4.68. Accent on surface is 4.67 and 6.81. Accent on tint is
  4.76 and 5.55. All clear AA 4.5.
- **Folded width.** Opening a row sets `data-view="session"`. Move focus to the session head
  title (`tabindex="-1"`) so screen readers announce the new context.

---

## §app.session-list/listing-reuse — One listing, kept until a row changes

The server builds the session list once for every caller that asks while a build is running, and
keeps a finished list for further callers for as long as nothing its rows show has changed, however
long ago it was built: the session feed's comparison, the attention count, the Overseer, the profile,
schedule and share routes and `GET /api/sessions` all read the same list then. The next listing is built afresh when a chat is added, written, removed, archived or unarchived, or
renamed, when a live mark changes (a chat opens or closes in a TUI, a turn starts or ends, its
process dies), when a branch's state changes (merge readiness or a merge queue entry reads a new
answer), and on everything below that starts the next listing afresh, whatever makes the session
feed compare (§app.decisions/push) included. **A listing built afresh builds again only the rows the
change can touch**: that chat's row, for a change Sova can tie to one chat (its file written, a
store keyed by chat written by this server, a message its chat socket sends, its held chat's state);
every row, for anything else (a request that changes something, a write to a store every row reads
such as the Decisions settings or the organizations registry, a branch state read again, a store
or a chat home written by another program). Every other row is kept as it was, and a listing that
keeps rows reads exactly as one built from scratch would. No row is built again for its age, and
the feed's once-a-minute safety net builds none on its own account: its listing compares each
store a row reads with the stamp this server last knew it by and builds again only the rows whose
inputs moved (below). So a change no watch hears (another server's stores, a program writing
outside the watched folders) reaches the list within about a minute while a window is open, at
that safety net, and with none at the next listing. Loading or refreshing a window never reads a
kept list: its feed's new connection drops it, so the window's first list read is a new listing,
which builds again the rows whose inputs moved and shows a change made outside Sova at once, except right after a start, when it shows the saved list first (§app.session-list/saved-listing). Every later
read of that window (it comes back to the tab, its feed reconnects, the feed tells it the list
changed) says it already holds a list (`again=1`) and is answered from the list the server holds:
the session feed's last comparison while nothing has signalled a change since it ran, otherwise
any listing as above. None of those builds every row afresh, and none answers from before a
change this server made or heard: a request that changed something drops both first. That needs the session folders and live records watched, as they are from the server's start,
whether or not a window is open (§app.session-list/live-watch-scope); a folder the system refuses
a watch for is read as that section says. The session list, its live marks and its branch states
reach a window exactly as soon as before.

**One chat is looked up alone.** A place that needs one chat's row, by its path or id (the merge
queue finding a branch's chat or its title, a tour finding its chat, a worktree's removal finding
the chat that owns it, a share opening its chat), reads that chat alone and never builds the whole
list for it; the row it gets has the same fields as that chat's row in the list.

The schedule's discovery, which runs on a timer, reads the session
feed's last list instead while a feed is connected and nothing it watches has changed since that
list was built (§app.decisions/push), a list about two minutes old at most (the feed's safety net
renews it every minute); otherwise it lists as above. So an idle
server, with windows open or none, builds no row of the list: the feed's safety net only compares
files' sizes and dates.

**Only what changed is read again.** The session feed's comparisons don't read every file. The
folder watch (over the folders §app.session-list/live-watch-scope watches) names each session file
written, added or removed, and the next comparison
stats and reads only those files and keeps every other session as it was last read. A listing
opens a changed file once to build its row: its head, its outline and one window of its last
256 KB, which the row's model, context and ending all read from (a file's first read may go
further back, to its outline); its alignment and worker marks read only what the file gained
since their last read (the alignment mark reads a file untouched for 30 days or more again from its
start, §chat.alignment/session-mark). The feed's
own build looks at every folder and every file (a full build) only on its first listing, when the
watch can't say what changed (a folder joins or leaves the watched set, a watch fails, a change
comes with no file name), and every 5 minutes. Once a minute it also checks the size and
modification time of every session file it already knows, without listing a folder, and reads
again only those that moved, so a write the watch missed reaches the list within about a minute;
a file the watch missed altogether appears with the next full build. With nothing written, a
comparison reads no session file.
A session with no message of the user's yet is told apart from the read its row already made,
never by reading its file again. Every session stays in the list, however old: none is left out
to save work. Rows with the same last activity come in path order, so two listings of the same
sessions come in the same order. Every caller other than the feed lists as above. A comparison may
instead read a list another caller's build started less than 1 second ago, later than the last list
it read; that build looked at every folder and every file. If anything signalled after that build
started, a further comparison follows, so that change never waits for the safety net.

A change a caller makes through this server is never missed that way. Any request other than a
read (a REST call that is not `GET` or `HEAD`, a peer's included, before it runs and again when it
answers; but for the requests that only read, which start nothing afresh: the project verbs'
`status`, `logs` and `doctor`, the merge queue's `status`, `logs`, `events` and `live`, releases'
`status` and `logs`, deploys' `status`, `logs` and `check`, and each window's once-a-minute time
report; such a read whose answer says it changed something starts the next listing afresh once it
answered), any message a chat socket sends, every write this server makes to a session file, a
hosted chat's turn starting or settling and each of its tool calls ending (the Overseer's tools
write in process), a chat being opened by this server and a held chat's model, thinking level or
mode changing (its row carries the held chat's `chat` state), and every write to the stores a row reads (archived, titles, seen and the open
panes, drafts, groups, tags, attention signals, Sova's own sessions, the Decisions settings, the
organizations registry, the Overseer's and project overseers' state, kept preview links) start the
next listing afresh: no caller joins or reuses a list built before them, except a comparison as
above, which the further one then follows. So a caller that archives,
renames, creates a session or gives one a One at a time profile sees that change in the very next
listing it asks for, and so does the One at a time check that follows it.

## §app.session-list/list-builds — At most two list builds at a time

However many callers ask for the session list at once, the server runs one build of it and keeps
at most one more waiting. Every caller that asks while a build runs shares that waiting build, or
the running one where it may use it (§app.session-list/listing-reuse): a window's read and its
hung-read resend (§app.session-list/list-reads), a second device, the session feed's comparison,
the Overseer and its attention count, schedules and the merge queue. The waiting build starts when
the running one ends, so it started after each of its callers asked and reads every change made
up to then, a file written while the running build read it included. A file is read by one build
at a time: a build that needs a file another is still reading waits for that read and uses it. So
a slow start never piles builds on itself: five reads of the list while one build runs cause at
most two builds in all.

**Reads waiting together are one read.** A window's read of `GET /api/sessions` takes its turn in
the session feed's line, beside the feed's comparisons, of which at most one waits
(§app.decisions/push-comparisons). When that comparison is due and reads are waiting, it goes first,
then those reads. It never interrupts a read that is running, a read never waits for a comparison
that isn't due yet, and the same waiting reads are passed at most once: they go next even when
another comparison has come due. So a waiting read starts after at most the turn already running
plus one comparison, never behind a backlog of them, and constant changes never hold the list back.
(A window joining the feed is the exception: its own first comparison takes a turn of its own in
the line, in the order it came.) A comparison that fails never fails the reads behind it: they are
read and answered as usual. Every read already waiting when a turn
starts is answered by one read of its kind in that turn, made for the newest of them, so it starts
after each of them asked. A first read and a repeat read (`again=1`) are two kinds and never share
an answer, so a repeat read is never answered by a rebuild of every row. Reads of one kind waiting
behind a slow turn (two windows' first reads, a read and its hung read's resend,
§app.session-list/list-reads, the repeat reads of returns to the page, other tabs and a second
device) cost one build, not one each. A read that arrives while that one runs waits for the next
turn: it is never answered by a read that began before it. A read whose window has already given
up on it (a hung read aborted for its resend, a window closed) is dropped, before it waits or when
its turn comes: nothing is built for it, and it is answered with no list (`204`). So the server
never works through reads nobody waits for, and after a slow moment the list comes back with one
read of each kind.

## §app.session-list/saved-listing — After a start, the list shows from a saved copy

The server keeps a copy of what it read from each session file, so that a restart or a reboot
doesn't read every chat again before the list shows.

- **The saved copy.** `session-summaries.json` in Sova's state folder (`~/.pi/agent/sova/`),
  readable only by you: for each session file its size and modification time, what its row reads
  from the file (title, times, model, goal line, marks), where Sova's reads of it stopped, and the
  opening of its last message and reply and the end of its last reply (about 1,600 characters a
  chat; about 12 MB for 5,500 chats). It is saved whole, at most once a minute while something in
  it changed, and when the server stops.
- **Only changed chats are read again.** At a start the server loads the copy and checks each
  file's size and modification time against it. A file that matches is not opened; a file that only
  grew is read from where Sova stopped (§chat.alignment/session-mark says when its alignment mark is
  read again from the start); a new file, or one that changed otherwise, is read whole.
- **Rows at once.** From a start until the first full check of every file has finished, a window's
  first read (§app.session-list/list-reads) and its session feed are answered at once from the saved
  copy. Live, archived, renamed, grouped and attention marks on those rows are current; what comes
  from a chat's own text (its last activity, goal line, last-message preview, unread dot) is as Sova
  last saved it. A chat deleted while Sova was stopped still shows until the check (opening it says
  "Couldn't find this session."), and one made meanwhile appears with the check. Nothing on screen
  says a check is running: when it finishes, the rows that differ update in place
  (§app.decisions/list-rows). From then on every read works as §app.session-list/listing-reuse
  says. Every other caller (a peer, an older window, the Overseer, the attention count, schedules,
  the merge queue) waits for the check, as before.
- **When the copy can't be used as is.** A copy saved by a Sova whose rows read differently still
  shows at once, while every file is read again. A missing or damaged copy, or one of a version this
  Sova doesn't know, is ignored: the start reads every file, with Still loading
  (§app.session-list/states), as before, and a new copy is saved. None of these shows an error.
- **A deleted chat leaves at once.** Every session Sova deletes (§app.session-list/archive-cleanup) removes
  its entry from the copy, on disk too, as the delete finishes, so no text of a deleted chat stays
  there.

## §app.session-list/list-reads — How a window reads the list

A window reads `GET /api/sessions` (§app.decisions/list-rows, §app.session-list/listing-reuse) so that a slow
link still gets its list:

- **One read at a time.** Whatever asks while a read runs (a return to the page, the session feed's
  nudges and resyncs, this window's own actions, Retry) gets one more read after it, however many
  asked. A read that finishes always lands, whoever asked since: an answer is never dropped for a
  newer question. The one exception stays as it was: an answer read before this window's own archive
  or unarchive settled is dropped, and read again. A read that is replaced (it asks for the rows a
  place no longer needs, or more) or hangs is aborted, never left running beside the next.
- **One read per return.** Coming back to the page fires several events at once (the window
  focused, the tab shown, a page restored from Back, the network back) and often reopens the
  session feed's socket. A read sent within the last 5 seconds, running or landed, or one asked for
  and still waiting to be sent (§app.session-list/click-room), answers all of them: one return is
  one read. A reopened socket whose version the read can't continue still reads
  again (§app.decisions/list-rows "Safety net").
- **The first read is the open scope.** The window's reads ask for `scope=open`: every row but a
  worker's own session and an archived chat that isn't live, unless an organization or a project owns
  it (`inOpenScope` in `src/lib/summary-diff.ts`). The Archive's count adds the archived rows the
  server says it left out (`X-Sova-Archived-Count`, then each frame's `archived`), so "Archive · {n}"
  counts every archived session before they are read; the overview's "{n} sessions across {f}
  folders" adds the main threads and folders it left out (`X-Sova-Archived-Glance`, each frame's
  `glance`). Every read after the first says `again=1`. The first read also says it may take the
  saved list (`saved=1`), which the server gives only right after a start
  (§app.session-list/saved-listing, §app.decisions/list-rows); so does the next read after the feed
  says the server started again.
- **The rest when a place shows them.** While a place that shows or lists those rows is on screen,
  every read reads every row (no `scope`); a read of the open scope running is aborted for it, unless
  no list has landed yet, which lands first. Those places: the Archive open, a search, the Groups
  region open; a group's workspace, the projects and organizations pages, the Overseer page, the
  Agents board, the explanations, the resource monitor; and a chat route to one of those rows (an
  archived chat or a helper's own session opened by link or reload), whose column shows the loading
  block until the whole list lands, never "Couldn't find this session." unless the whole list lacks it
  too. Once no such place is on screen, the next read is the open scope again. The overview, the list
  and a chat the open scope carries never read every row.
- **A hung read is sent again.** A read that receives no byte for 20 seconds (from its send, its
  headers or its last chunk; a big list still arriving is never cut) is aborted and sent again, twice
  at most; the server joins the resend to the build already running (§app.session-list/list-builds).
  With no list yet, the third hang ends it as a failure and the sidebar shows Error, saying the
  server didn't answer in time, "(no answer after 3 tries)"; a read (with its retries) running 8 seconds shows Still loading
  (§app.session-list/states).
- **A list on screen is never replaced by an error.** Once the window holds a list, a read that
  fails, or hangs past its two resends, shows nothing: the window keeps its rows and tries again
  quietly, after 20 seconds, then 40, doubling up to every 2 minutes; whatever asks for a read
  meanwhile is answered by that retry. A read that lands starts that over at 20 seconds; the reader
  coming back to the page, or the feed reopening, sends the read at once and starts it over too.
  These retries are reads like any other: one at a time, never two running.

## §app.session-list/click-room — Two requests stay free for your clicks

A browser sends at most six requests to Sova at a time; any more wait inside the browser until one
ends. A window keeps two of them free for what you do: its background reads use at most four at once
(five only in the stuck case below, so one stays free even then). Those are the reads nobody clicked
for, every refresh a timer starts: the session list's reads after its first (its repeat reads and
quiet retries, §app.session-list/list-reads), the session pane's refresh, the Context tab's re-reads
of the chat it shows and the Repository section's own refresh, and every timed poll, each screen's
(the resource monitor, a project's pages, the Merge Queue tab, the overview's and the Agents board's
cards) and the app's own (shares, the mesh, background jobs, the team inbox, updates and the like).
More wait in the window, in the order asked. A poll keeps its one place in line: a tick while its
read waits changes what that place will read, never adds another, and a tick while it runs never
stops it. One abandoned while it waits (its screen left, its read replaced) is never sent, and the
screen keeps what it showed; one that fails frees its place, and a place always comes back. The
session list's reads after its first (a return's, a hung read's resend, a quiet retry) go to the
front of the line, in the order asked, and take the next place that frees, ahead of every other
background read. One that has waited 5 seconds with all four places still taken goes out anyway, as
a fifth request, since the list is the page. A window sends one list read at a time, so it never has
more than five open: the sixth stays free for your clicks. A list read's 20 seconds without an
answer (§app.session-list/list-reads) count from when it is sent, never while it waits. What you
start goes at once, past any that wait: New Chat, Send, an upload, opening a chat and its first
reads (a new chat's setup card included), the window's first list read, a click's own reads (a
Refresh button, the Repository section's included, a card's action, the Context tab's first read of
a chat you pick), and every request that changes something. So when Sova is slow a side panel
refreshes later, and your click still reaches Sova; when Sova is fast nothing differs.

## §app.session-list/first-listing — A cold listing reads a few files at a time

A listing that has session files to read (the first one after a start, a full build, a file the
cache doesn't hold; §app.session-list/listing-reuse) reads at most 24 of them at once, never every
file together, and its scan for worker marks has a limit of 24 of its own, so the memory a cold
listing takes stays bounded however many sessions there are. It reads every session that isn't
archived first: an archived session's file is opened only once every other session's file has been
read, and the worker-mark scan follows the same order. A listing still answers once, with every
session, archived ones included, once all are read: no caller ever gets a list with the archived
ones missing.

A file read from its start (a first read, or one that changed other than by growing) is read in
one forward pass that finds everything its row needs (its head, its outline, its alignment and
worker marks, and its last 256 KB for the model, context and ending), never once per mark; only
when that pass meets a file's first alignment result are the lines before it read once more. Those
passes run on a pool of worker threads (half the cores, 1 to 4), so a listing uses the machine's
other cores and the rest of Sova keeps answering while every file is read. A file under 64 KB, and
a grown file whose alignment lines Sova still holds, is read on the main thread, and if the
threads can't start, every file is, with the same rows.

## §app.session-list/live-watch-scope — Only open, running and recent chats are watched live

The session feed watches folders so that a change reaches the list within seconds
(§app.decisions/push). It watches them from the server's start, whether or not a window is open,
since attention signals and message labels hear chat changes from it too
(§app.decisions/attention-signals); with nothing written, the watch does no work. It watches only
the chats that can change soon. The rest are read on a full
build.

- **Always watched, as today:** pi's sessions folder itself, every organization's workspace
  `sessions/`, and the live-record folder.
- **Watched while one of its chats is open, running or recent:** each chat home's `sessions/`, and
  each of pi's per-folder sessions folders. Open means open in a window or held by this server.
  Running means its turn runs, a worker of its works, or a live record names it (a TUI included).
  Recent means last active in the last 7 days. The live-record folder stays watched, so a chat that
  starts running anywhere is watched from then on, and its writes reach the list as soon as before.
- **The rest reach the list on a full refresh.** A write to a chat outside these folders is read at
  the feed's once-a-minute check of the files it knows, or at its next full build, every 5 minutes
  (§app.session-list/listing-reuse). A new file there is read at the next full build.
- **The set follows the chats.** It is worked out again at each re-sync, once a minute while a
  window is open; with none, whenever a live record is written, and again within about 5 s of the
  first window opening, which also watches again any folder whose watch was lost while none was
  open, so a chat that starts running is
  watched at once and a folder that turned 8 days old is let go at the next re-sync. A folder
  whose last recent chat turns 8 days old stops being watched then, and one whose chat is opened or
  starts running is watched at once.
- **Running out of watches is logged.** When the system refuses a watch because its file-watch
  limit is reached, the server logs it instead of hiding it: "Session list: the system's file-watch
  limit is reached ({error}); {n} folders aren't watched, so their changes reach the list at the next
  full build." It logs this at most once per re-sync. The folders left out are read as unwatched
  ones are.

## §app.session-list/archive-compression — Archived chats are compressed

An archived chat is compressed when you archive it, so it stops taking room and stops costing the
list anything. It stays in the Archive, marked Compressed. A compressed chat is view-only: you can
read it; Unarchive unpacks it to use it again. You can still delete it, and searching across chats
still finds what was said in it (§app.session-list/archive-index).

- **At the Archive click.** Archiving a chat, whoever archives it (you, from the Archive button, a
  drop, the row menu or a group; the Overseer; or Sova itself, as when it retires the chat of a
  landed branch), first indexes it, then compresses it and checks the compressed copy reads back
  as the chat was, before the archive answers. Sova closes the chat first, so a chat open in a
  window, or written a moment ago, is compressed too: it shows view-only there at once
  (§app.session-list/compressed-view-only). While it runs, the Archive button is busy ("Archiving…"
  on the pane's); a drop on the Archive tile still moves the row at once.
- **When it can't yet.** A chat that can't be indexed or compressed at that moment (a helper, a
  command or a background job of it or its helpers still running, a failure) is archived all the
  same, uncompressed, and, when it would have been compressed, the toast says so:
  "Archived. Find it under Archive. It couldn't be compressed yet; Sova tries again in the
  background.", with its `Undo` (§design.copy-deck/archive-compression). It stays an ordinary
  archived chat until the background pass manages it.
- **On its own.** While the server runs, a background pass, first 2 minutes after the server
  starts and then every 5 minutes, takes any chat you archived that has no current index or isn't
  compressed, whatever its age, newest first, and indexes it, then compresses it; a few chats at a
  time, never slowing the list. It skips a chat for now on the grounds in "What never is", and a
  chat written in the last 2 minutes. A chat that fails is tried again 5 minutes later, then after
  twice as long each time, up to 6 hours, and named once in the server log.
- **A Moved chat's safety copy** is compressed 7 days after its Move (§app.transport/moved-row). Its
  row still opens the chat on the device it moved to.
- **By hand.** Clean Up's Compress compresses the archived chats of a range, or one archived chat,
  whatever their age (§app.session-list/archive-cleanup). Every compression, this one included,
  indexes the chat first.
- **What is compressed.** For a chat with a home, the whole home becomes one compressed file:
  conversations, records, helpers, mailboxes and shared folder (§app.chat-homes/layout). For an
  older chat, its own conversation file and its helpers' conversation files are each compressed
  where they are. Nothing is dropped.
- **What never is.** Only a chat carrying the archive mark is compressed. A chat is left as it is,
  and tried again at the next pass, when it is live in a TUI, mid-turn, has a worker, a command
  from shell mode or a background job of it or its helpers running, is still being written, or was
  unarchived or written after its compressed copy was made, or, for a chat with a home, any file
  in its home changed while it was being compressed; a chat compresses once at a time; the Archive click closes the chat itself and
  waits for its last write, so a chat open in a window, or written a moment ago, never holds it
  back. A chat that couldn't be indexed is never compressed. A chat that sits in the Archive only
  because it was started in a terminal, never archived in Sova, is never indexed or compressed.
  Nothing turns compressing off (§app.chat-homes/switch). Organization
  sessions, the Overseer's files and the merge queue's own chats are never compressed, as Clean
  Up never deletes them (§app.session-list/cleanup-org-guard).
- **In the list.** A compressed chat keeps its row in the Archive. It keeps its date section,
  folder, title, model and tags, taken from its row as it was when compressed. Its file is never
  read for the row. Its time leads its facts line as on any row, and that line reads "Compressed" (line 3, or line 2 while the row has no summary, §app.session-list/content-rules). The sidebar search still finds it
  by those kept fields.
- **Deleting it.** Clean Up's Delete, by age or of that one chat, removes its compressed files (for a
  chat with a home, its home) like any archived chat's (§app.chat-homes/lifetime).
- **Reading it, unarchiving it, searching it.** What it shows, the one thing that unpacks it, and
  the index that searches it:

- §app.session-list/compressed-view-only — A compressed chat is view-only
- §app.session-list/compressed-unarchive — Unarchive unpacks a compressed chat
- §app.session-list/archive-index — Archived chats are indexed for search

## §app.session-list/compressed-view-only — A compressed chat is view-only

A compressed chat (§app.session-list/archive-compression) is view-only: you can read it; Unarchive
unpacks it to use it again (§app.session-list/compressed-unarchive). It always reads as archived,
its row and its summary the ones kept when it was compressed. Opening or reading it never
unpacks it.

- **What you can read.** Opening it, by a click, a link, a reload or another device, shows it as
  any archived chat (§app.session-list/regions-top-and-archive, "Archiving";
  §chat.transcript/instant-open, "An archived chat") and starts nothing: its newest rows, older ones
  as you scroll up to its first row, a jump from the Timeline, a tool call's full output, and the
  images and attachments its rows show. Every other read about it (its draft, cards, offers, session
  details and insights, playbook runs, merge queue cards, a Transport preview, worktrees, tools,
  context, memory, and the public view of a share made before it was compressed) answers as for
  the same archived chat uncompressed. The Overseer reads it page
  by page and one row in full (§app.overseer/read-paging), and so do `session_read`
  (§chat.profiles/session-tools) and a peer reading it by id. Searching across chats (the
  Overseer's `sova_search_sessions`, §app.overseer/session-search) finds what was said in it
  through its index (§app.session-list/archive-index), and reads a hit's snippets in memory
  straight from the compressed file, never through the private copy below.
- **One private copy.** Every other read goes through one private unpacked copy of it in Sova's own state
  folder, readable only by Sova's user: the whole home for a chat with a home, each file for an
  older chat. It is made from the compressed file only when its size and checksum match what was
  recorded when it was compressed, and removed after 30 minutes unused (checked every 10 minutes;
  one a previous server left goes at the first check), a later read making it again; all copies
  together stay under 2 GB, the least recently used going first, never one being read. The
  compressed file, the place the chat was and the record of compressed chats are never written. A
  compressed file that doesn't read back as recorded is refused ("… doesn't read back as it was
  compressed", 404) and leaves no copy.
- **The pane.** It is an archived chat's, word for word (§chat.transcript/instant-open, "An archived
  chat"), and nothing in it says the chat is compressed. After Unarchive it turns into an ordinary
  chat's in place. A chat both Moved and compressed (a Moved chat's safety copy) shows its Moved
  panel instead (§app.transport/moved-row).
- **Nothing changes it.** Every act on it asks you to Unarchive first, with the archived wording,
  "That session is archived; unarchive it first." (409), and changes nothing: an image added to its
  draft, a send, a fork, a rewind, a rename, a mode switch, Regenerate Title, a new share, and the Overseer's and other chats' acts on it (`sova_send`, `sova_set_session`, archiving
  it, an idea's session link, `session_send`, a message from a script, a tour or a schedule), and a socket to it (`/ws/chat`, `/ws/watch`) or a
  start, refused before anything starts. Its row menu and pane don't offer Regenerate Title or Share
  on it. Archiving it again is refused with "This chat is compressed, so Sova only reads it.", and
  a Transport, in its dialog and at its start, with "A compressed chat can't be transported."
  (§app.transport/edge-cases).
- **Its draft still saves.** A draft is kept by Sova apart from the chat, so saving one changes
  nothing of it: what you typed, then archived at once, reaches the draft as the composer closes,
  after Archive compressed the chat, and Unarchive brings it back in the composer, with the images
  the draft already held. Saving it never unpacks it.

## §app.session-list/compressed-unarchive — Unarchive unpacks a compressed chat

Unarchive (the pane's, the row menu's, the session details pane's, the Overseer's, and the `Undo`
on an Archive's toast) is the one thing that unpacks a compressed chat (§app.session-list/archive-compression): it unpacks it back into an
ordinary chat, then unarchives it.

- **Checked, in order.** Its files are made again beside their places under temporary names,
  checked against the size and checksum recorded when it was compressed and read back from disk,
  then put in place, never over a file already there; its compressed record goes next, its
  compressed files last. Each file keeps its time, so the chat's last activity doesn't move; one
  chat unpacks once at a time, and nothing is written through a link. An Unarchive, or a start of
  the chat, while it is being compressed waits for that, then unpacks it.
- **Then ordinary.** It is no longer marked Compressed, out of the Archive, its row read from its
  file, out of the search index (§app.session-list/archive-index), and it opens at once and starts
  at the first send as any unarchived chat, the `Undo` of the Archive that compressed it included.
- **Or nothing.** Anything that doesn't check leaves it compressed exactly as it was, refused (409)
  with "{file} doesn't read back as it was compressed; nothing was unpacked." or "{place} is
  already there; nothing was unpacked.". While it unpacks, Unarchive is busy; a failure is
  Unarchive's usual toast, "Couldn't unarchive this session. {reason}", and what you typed stays
  in the composer.
- **Not these.** A Moved chat's compressed safety copy is never unarchived: it keeps its Moved row
  and panel (§app.transport/moved-row).

## §app.session-list/archive-index — Archived chats are indexed for search

Every archived chat gets a search index, so searching across chats
(§app.overseer/session-search) finds what was said in it quickly, compressed or not, without
unpacking it or reading it whole.

- **What it holds.** The words of what you and the assistant wrote, each pointing at the message
  it is in (where it is in the conversation, who said it, when, its id); never the messages
  themselves, tool calls, tool output or thinking. A search through it finds exactly what reading
  the chat would: every word, case-insensitive, in the same message.
- **Where.** In Sova's own data folder, one file per chat, readable only by Sova's user; never in
  the chat's home or beside its conversation, so compressing a chat or moving your Chats folder
  never touches it; after a move every index still matches its chat, and none names the old
  folder. Each is written whole or not at all, so a crash never damages another chat's.
  Each records the conversation it was made from (its size, time and checksum), so a chat that
  changed since is known, and its format's version. An index of another version, one not made from
  the chat exactly as it now is (or, for a compressed chat, from exactly what was compressed), and
  one found damaged when read are never used to answer a search; each is made again by the
  background pass.
- **Made at archive.** Every archive, and every compression, Clean Up's included, indexes the
  chat first (§app.session-list/archive-compression), so a chat archived while it couldn't be
  compressed is searched through its index at once. A chat that couldn't be indexed then, or
  that changed since it was indexed, is indexed again by the background pass.
- **Gone with the archive.** Unarchive, the `Undo` of an Archive included, removes the chat's
  index; so does every Delete (Clean Up's, by age, of empty sessions or of chosen chats, compressed
  or not, and the delete of an empty husk at Archive), so the words of a chat you deleted are not
  kept on disk; an index still being made for it then writes nothing. The background pass, at most
  once an hour, also removes any index whose chat is gone.
- **Once, for chats already archived.** After the update, the background pass's first runs index
  every chat you archived that has no index yet, and compress each not compressed yet, a few at a time, never slowing the list. It reads each
  compressed one once, in memory, straight from its compressed file, checked against what was
  recorded when it was compressed; one that doesn't check is left out and named in the server log.
  Until a compressed chat is indexed, a search says it wasn't searched.
- **Never these.** The chats a search never looks in (§app.overseer/session-search, "Never these")
  are never indexed, and neither is a chat in the Archive only because it was started in a
  terminal, never archived in Sova.
