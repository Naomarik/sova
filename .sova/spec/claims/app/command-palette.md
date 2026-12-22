# §app/command-palette — The command palette and the shortcut sheet
> Part of the Sova design spec · [overview](../design/overview.md)

One dialog, the **command palette**, opened from anywhere with `Ctrl+K` (`⌘K` on a Mac): every session, project, view and action Sova can open or run, searched
from one field. And one sheet that lists the app's keyboard shortcuts. Both live in the browser only;
to draw itself the palette asks the server only for Sova's projects (the one list the page doesn't
already hold), and the sheet asks for nothing.

Owns: the palette's ways in, its tabs and rows, how a row is picked, a row's own actions menu
(`Alt+Enter`), the reasons a row is disabled, and the sheet with its `?` key. Not here: the dialogs
and panes a row opens (§chat/playbooks, §chat/images, §app/new-session-dialog, §app/settings-dialog),
the slash menu (§chat/slash-commands), the Timeline's Rewind (§chat.timeline/rewind), and the keys
themselves: the key table, the app-wide keys, the keyboard sets and Settings → Keyboard are
§app/keyboard. Alt+O (§app.overseer/identity-and-clear), Ctrl/⌘+P (§chat.model-menu/keyboard),
Ctrl/⌘+B and `/` (§app.session-list/spine) and a character typed outside a text field
(§chat.composer/type-anywhere) keep their own claims.

No slash command or server action is listed or run from it: a slash command is typed with `/`
(§chat/slash-commands), a server action runs from the command line (`sova run`, §app/commands).

The palette's key takes over one browser default:

| Key | Was | Now |
|---|---|---|
| `Ctrl+K` / `⌘K` | Chrome and Edge: focus the address bar for a search. Firefox: focus web search | Opens (or closes) the command palette, in a text field or out of one. It's the default of a rebindable row (§app.keyboard/table) |
| `?` outside a text field | Nothing | Opens the shortcut sheet. In a text field it types `?` as before |

## §app.command-palette/opening — Opening and closing the palette

- **`Ctrl+K` / `⌘K`** opens it from anywhere, a text field and another open dialog included (it
  opens on top of Settings, Worktrees or any other); pressed again while it's open, it closes it. Opened this way, its chat actions act on the chat on screen (a workspace's focused
  pane, §workspace/groups), and it opens on the **All** tab.
- **The composer's `plus` button doesn't open it.** It opens its own short menu above itself
  (§chat.composer/composer-flyout), with four of the palette's chat actions: Attach images,
  Playbooks, Hide tool calls and Hide thinking.
- **The rename key** (`session.rename`, no key by default, §app.keyboard/actions) opens it straight
  on the open chat's title field (§app.command-palette/picking, Rename); `Esc` there closes it.
- **A bare `/rename`** sent from a chat's message box (§chat.slash-commands/in-the-thread) opens it
  the same way, on that chat's title field, even in a workspace whose focused pane is another;
  `Esc` closes it and focus goes back to the message box.
- It's a modal (`.modal.palette`, a bottom sheet under 768px) named "Command palette": a search
  field with focus and the placeholder "Search sessions, projects, views and actions", the tabs, the
  list, and one help line of keys at the foot: "Close `Esc`", "Change tab `Alt+←` `Alt+→`", "Row
  actions `Alt+Enter`", "New session with this text `Ctrl+Enter`" (`⌘Enter` on a Mac). In a row's
  own list (the keyboard sets) or the title field it reads "Back `Esc`" alone.
- **On a phone** (a coarse pointer, or a window under 768px) nothing takes focus that would raise
  the keyboard: the dialog takes focus instead of the search field, and tapping the field types as
  usual. The key-help line isn't shown on a phone.
- **Closing:** `Esc`, the scrim, the palette's key again (`Ctrl/⌘+K`), or picking a row that closes it. `Esc` first closes an
  open row menu, then leaves the keyboard sets or the title field for the list (a title field the
  rename key opened has no list behind it: `Esc` closes). `Esc` is the palette's alone while it is
  open: one press closes only that, never a dialog under it. `Esc`, the scrim, the palette's key and
  a row that acts in place (hiding tool calls, copying, archiving, a saved rename, the sessions pane, choosing a
  keyboard set) return focus to what
  had it when the palette opened: what had focus at `Ctrl/⌘+K`. Opened over
  another dialog, focus goes back into that dialog: to what had it there, or else to the dialog
  itself, never to the page behind it. A row that goes
  somewhere (a route, a dialog, a picker) leaves focus to it. Each opening starts empty: no query and
  no row active.
- **Nothing before the first open.** Its code is a separate file the browser fetches on the first
  open. Every row but the projects shows at once; the projects are read once per opening.

## §app.command-palette/rows — What the palette lists

**Tabs**: **All** · **Sessions** · **Projects** · **Views** · **Actions** (`role="tablist"`, labelled
"Show"). `Alt+←` / `Alt+→`, or `Ctrl+←` / `Ctrl+→`, change tab wherever the caret is in the search
field, wrapping; a plain `←` / `→` changes tab only with the caret at the start / end of the field
and nothing selected, so the arrows still move the caret inside the words. `⌘` and `Shift` with an
arrow stay the field's (line ends, selecting). A click on a tab switches to it and gives the field
focus back; the tabs aren't Tab stops. Each tab's hover text names the keys ("Show sessions (Alt+←
Alt+→)").

**The rows**, by kind:

- **Sessions:** every session the sessions list shows, in its order; archived ones aren't listed.
  Each shows its title, then its project (else its folder's name), its active branch, and "this
  chat" for the one on screen.
- **Projects:** Sova's projects, archived ones left out; a project placed in an organization says
  that organization's name.
- **Views**, in this order: Overview, Projects, Organizations, Usage, Agents, Overseer, Shares,
  Mesh, Settings, then "Settings → {tab}" for each Settings tab in the rail's order, then each
  installed extension's page (its title, marked "extension"), then, while a chat is open, "Session
  details → {tab}" for each Session details tab (marked "this chat").
- **Actions**, in this order: New session · Session details ("open or close") · Jump to the message
  box · Archive this session · Rename this session · Copy the last reply · Open this chat's project ·
  Switch model · Toggle sessions pane · Hide tool calls (Show tool calls while they're hidden) · Hide
  thinking (Show thinking while it's hidden) · Attach images · Playbooks · Back · Forward · Keyboard
  shortcuts · Edit keys · Switch keyboard set…

There are no Sandbox rows (the sandbox shield is the one place to set the sandbox,
§chat.composer/sandbox-shield) and no Undo last turn (a rewind starts from the Timeline,
§chat.timeline/rewind).

**Each row shows its key** at its end, in mono, as the keyboard set in force in this browser has it
(§app.keyboard/sets), and screen readers get it in `aria-keyshortcuts` in its standard form
(`Meta+K` on a Mac, `Control+K` elsewhere, `Alt+ArrowDown`), none for a two-key sequence. Shown: "Alt+D" on Session details ("Alt+Shift+D" off a
Mac, §app.keyboard/table), "Alt+G then p" on Projects,
"Ctrl+P" / "⌘P" on Switch model. A row whose action has no key (the ones with no default the person
hasn't bound, §app.keyboard/actions) shows none; a row the key table doesn't have (a session, a
project, an extension's page, Edit keys) never does.

**What the list shows:**

- **All, empty search:** **Recent**, the 5 sessions with the newest activity, then **Actions**, the
  common ones: New session, Session details, Switch model, Keyboard shortcuts.
- **All, with a search:** the matches grouped Sessions, Projects, Views, Actions, best match first
  in each; each group shows its best 6 and says under them where the rest are, "{n} more in
  Sessions".
- **A kind's own tab:** all its rows (the matching ones with a search, best first), up to 100; past
  that, "{n} more. Type to find them."

**Filtering.** Every typed word must be in the row's label, its second words, or words it is found
by without showing them (Edit keys by "keyboard shortcuts change keys", Settings → Keyboard by "keys
shortcuts edit keys", Overview by "home", Copy the last reply by "clipboard"). A label that starts
with the query ranks first, then one where each word starts a word of the label, then one where each
word is inside the label, then a match that needs the second words. With nothing to show:

| Where | Line |
|---|---|
| A search matches nothing | "Nothing matches “{query}”. Ctrl+Enter starts a new session with it." ("⌘Enter" on a Mac) |
| Sessions, none | "No sessions yet. Ctrl+Enter starts one." ("⌘Enter" on a Mac) |
| Projects | "Reading the projects…" while they load; "Couldn't read the projects. {message}" on a failure; "Sova has no projects yet." |
| Any other empty tab | "Nothing here yet." |

## §app.command-palette/picking — Nothing runs until you choose a row

- **The active row.** No row is active when the palette opens, on an empty search, or after the
  search is emptied. Typing makes the first row that can act the active one, highlighted at the top
  of the list, so `Enter` after typing acts on the best match on show. `↓` / `↑` move the active
  row, wrapping (from none, `↓` is the first and `↑` the last); hovering a row makes it active.
  Changing tab picks again by the same rule. The active row is that row, not a place in the list:
  when the list changes under it (a session moving up in Recent, a new session) it stays on the row
  chosen, and once that row leaves the list none is active.
- `Enter` acts on the active row, and only on it. With no active row, or an active row that is
  disabled, `Enter` does nothing: the palette never acts on anything on an empty search or on close.
  A click acts on the clicked row.
- **`Ctrl+Enter`** (`⌘Enter` on a Mac) in the search field closes the palette and opens New
  Session; the new chat's message box starts with what was typed, unsent (§app/new-session-dialog).
  With nothing typed it opens New Session as `Alt+N` does. `Tab` moves focus, as everywhere in Sova.
- **What a row does:**
  - A **session** opens it; a **project** opens its page; a **view** opens that page, Settings
    (on that tab), the extension's page, or Session details on that tab for the chat.
  - **New session** opens New Session. **Session details** opens or closes it on the chat.
  - **Jump to the message box** puts the caret in the chat's message box, after the palette has
    closed.
  - **Archive this session** archives the chat with Undo, as the sessions list's drop on Archive
    does (§app.session-list/drop-overlay).
  - **Rename this session** turns the palette into the chat's title field: "Rename “{title}”. Enter
    saves; an empty title goes back to its first message." `Enter` saves the title and closes; `Esc`
    goes back to the list. A session no longer in the list reads "That session isn't in the list
    anymore."
  - **Copy the last reply** copies the text the chat's last reply's own Copy takes
    (§chat.transcript/message-actions), in the same key press or click, and closes.
  - **Open this chat's project** opens the page of the project the chat belongs to: a project's
    session, an organization's session a project claims, or a project overseer's conversation.
  - **Switch model** closes the palette and opens the composer's flyout on its model picker, as
    `Ctrl/⌘+P` does (§chat.model-menu/keyboard).
  - **Toggle sessions pane** collapses or expands the sessions pane (§app.session-list/spine) and
    says which.
  - **Hide tool calls** and **Hide thinking** (and their Show forms) flip whether this chat's
    transcript hides its tool calls or its thinking, a view preference this browser keeps per
    session; the next opening shows the other word.
  - **Attach images** opens the composer's file picker within the same click or key press (a
    phone's browser opens a picker only from the tap that asked for it).
  - **Playbooks** opens the Playbooks dialog (§chat/playbooks).
  - **Back** and **Forward** go back or forward in the browser's history.
  - **Keyboard shortcuts** opens the shortcut sheet (§app.command-palette/shortcut-sheet).
  - **Edit keys** opens Settings → Keyboard (§app.keyboard/settings-tab).
  - **Switch keyboard set…** keeps the palette open on a list of the person's keyboard sets
    (placeholder "Choose a keyboard set", a "Keyboard sets" back button above the field), the set
    in force checked and marked "in use". `Enter` or a click on another set makes it the set in
    force in this browser (§app.keyboard/sets), saving nothing on the server, closes the palette and says so ("{name} is in force in this browser now."); `←` at
    the field's start, `Alt+←`, `Esc` or the back button go back to the list. Filtering narrows the
    sets by name: "No keyboard set matches “{query}”."
- Every chat action and every key of §app.keyboard/actions run the same code, so a row and its key
  never do two different things.

## §app.command-palette/row-menu — A row's own actions (Alt+Enter)

`Alt+Enter` on the active row opens that row's own menu (`.popover`, `role="menu"`, named "{label}:
actions") over the list, under the row, or above it when the dialog has no room below. Its first
item takes focus; `↑` `↓` (wrapping), `Home` and `End` move, `Enter` or `Space` runs one, and `Esc`,
`←` or `Tab` close it and give the search field focus back. A disabled item says why under its
label and does nothing. A right-click opens no menu (menus open only through Sova's context menu,
§design/context-menus).

| Row | Items |
|---|---|
| Session | Open · Open beside this chat · Session details · Rename… · Archive |
| Project | Open · New session in {project} |
| View or action | Run · Change key… (only for a row whose key can be changed) |

- **Open beside this chat** opens the picked chat in the workspace of the group both chats are in
  (§workspace/groups). It never moves a chat into a group; otherwise it's disabled and says why:
  "Open a chat first: it opens beside that one.", "This is the chat that's open.", "Chats stand
  side by side in a group's workspace. This chat isn't in one.", "It isn't in {group}, this chat's
  group. Move it there first (right-click it in the list, then Move to Group).", or, for a scratch
  session (§app.session-list/scratch), "It can't go in {group}, this chat's group: scratch sessions
  stay in Scratch."
- **Session details** opens Session details on that session's Session tab. **Rename…** and
  **Archive** do what Rename this session and Archive this session do, on that session.
- **New session in {project}** opens New Session with the project's root chosen.
- **Change key…** opens Settings → Keyboard listening for a new key for that row
  (§app.keyboard/settings-tab).

## §app.command-palette/disabled — Disabled rows say why

A row that can't act now is `aria-disabled="true"`, with its reason under its label, never a silent
gray-out. It stays in the list and reachable with the arrows, and acting on it does nothing.

| Row | Disabled while | Reason |
|---|---|---|
| Every chat action (Session details, the message box, Archive, Rename, Copy, project, Switch model, Hide, Attach, Playbooks) | No chat is open | "Open a chat first." |
| Jump to the message box, Attach images, Playbooks | The chat has no composer on screen | "This chat has no message box on screen." |
| Attach images, Playbooks | The composer is off (a watched session, read-only, connecting) | The composer's own reason |
| Playbooks | The chat can't send one (no Sova chat holds it) and the composer gives no reason | "Only a chat open in Sova can send a playbook." |
| Archive this session | The chat can't be archived (§app.session-list/drop-overlay) | The drop overlay's own words |
| Archive this session | It's a scratch session (§app.session-list/scratch) | "A scratch session is never archived. Delete it instead." |
| Archive this session, Rename this session | The chat isn't in the sessions list | "This chat isn't in the sessions list." |
| Rename this session | Sova fixes its name | The fixed name's refusal (§app.session-list/fixed-names) |
| Copy the last reply | No view of the chat is on screen / it has no reply yet | "This chat's transcript isn't on screen." / "This chat has no reply to copy yet." |
| Open this chat's project | The chat isn't in a project | "This chat isn't in a project." |
| Switch model | The chat's composer has no model picker | "This chat has no model to switch." |
| Toggle sessions pane | Under 768px | "On a narrow screen the sessions list is its own page." |

Hide tool calls and Hide thinking are never disabled while a chat is open: they change only how this
tab draws the chat, so they work in a watched session too. New session, Back, Forward, Keyboard
shortcuts, Edit keys and Switch keyboard set… are never disabled, and nor is a session, project or
view row.

## §app.command-palette/shortcut-sheet — The shortcut sheet

- **`?`** opens it from anywhere outside a text field (on a US keyboard, `Shift+/`), but not while
  the palette is open. In a text field `?` types as before. The palette's **Keyboard shortcuts**
  action opens it too.
- It's a modal titled **Keyboard Shortcuts**: one row for each app-wide key in the key table
  (§app.keyboard/table) that has a key in the keyboard set in force, that key in mono (as the set has
  it, so a rebind shows here) and what it does; a row with no key isn't listed. Then the message
  box's own keys: shell mode's `!`, "In an empty message box: runs a command in this chat's
  folder.", and `!!`, "In an empty message box: runs a command the model never sees."
  (§chat.shell-mode/box), then its two `Esc` rows, "In an empty ! or !! box: leaves shell mode for a
  message box." (§chat.shell-mode/box) and "In the composer while a reply runs: stops it."
  (§chat.composer/esc-stop). The keys inside one panel (a workspace's `Ctrl+Alt+←/→`, a dialog's
  `Esc`, New Session's `Ctrl/⌘+Enter`, the palette's own `↑` `↓`, `Enter`, `Alt+Enter`, `Ctrl/⌘+Enter`
  and tab arrows, which its own help line names) keep their own claims and aren't listed.
- At its foot, **Edit Keys** ("Change these keys in Settings → Keyboard") closes it and opens
  Settings → Keyboard (§app.keyboard/settings-tab).
- `Esc`, the scrim, or **Close** ("Close this list (Esc)") closes it, and focus returns to what had
  it.
- Like the palette, its code loads on its first opening.
