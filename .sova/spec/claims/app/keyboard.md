# §app/keyboard — Sova's keys: one table, your keys, kept in keyboard sets
> Part of the Sova design spec · [overview](../design/overview.md)

Sova can be driven from the keyboard: every app-wide key is a row of one table, each row an action
with a default key (or none), and the person can change any of them in **Settings → Keyboard**. Keys
are kept in **keyboard sets**: named sets that each hold a key for every action, chosen or not, kept
by the server so every device and browser has the same sets, while each browser picks the one in
force there. So a later Sova with other default keys moves nobody's keys
(§app.keyboard/frozen-defaults). Every place that shows a key (the command palette's rows, the
shortcut sheet, hover text) shows the key in force, so a change shows everywhere at once.

**Sova's defaults** are the default keys of the Sova that is running, as the table below has them.
**Default** is only the name of the set everyone starts with: a set like any other, which can be
renamed, changed or deleted, and which can hold older keys than Sova's defaults.

Owns: the key table and its rules, the app-wide keys that have no other owner (session stepping,
the pages, New session, Session details, Changes, worktrees, Settings and the actions with no
default key), the keyboard sets, their storage and what an update does to them, Settings → Keyboard,
and hover text that names a key. Not here: the command palette and the shortcut sheet (§app/command-palette), and the keys whose
action another claim owns, which keep their claims and only take their key from this table: Alt+O
(§app.overseer/entry-button), Ctrl/⌘+P (§chat.model-menu/keyboard), Ctrl/⌘+B and `/`
(§app.session-list/spine), a typed character (§chat.composer/type-anywhere). Keys that belong to one
widget (a dialog's `Esc`, the arrows in a list or menu, the message box's `Esc` and `!` / `!!`, a
workspace's `Ctrl+Alt+←/→`, a diff's `n` / `p`, New Session's `Ctrl/⌘+Enter`, the palette's own keys)
are not in the table and can't be changed.

## §app.keyboard/table — The key table

All app-wide keys are rows of one table (`src/commands/keys.ts`). A row has a group, a name, what it
does (the shortcut sheet's line), its default key or none, and where it fires. Every row but the
typed character can be changed.

**Sova's defaults** (`Mod` is Ctrl, or ⌘ on a Mac): the keys a new set of keys starts with and Reset
gives. A set saved by an earlier Sova keeps the defaults it had (§app.keyboard/frozen-defaults).

| Group | Action | Default |
|---|---|---|
| Navigation | Command palette (§app/command-palette) | `Mod+K` |
| Navigation | Overseer | `Alt+O` |
| Navigation | Settings | `Alt+,` |
| Navigation | New session | `Alt+N` |
| Navigation | Next / previous session | `Alt+↓` / `Alt+↑` |
| Navigation | Sessions pane | `Mod+B` |
| Navigation | Search sessions | `/` |
| Navigation | Keyboard shortcuts | `?` |
| Pages | Go to Settings, Projects, the Overseer, Usage, Agents | `Alt+G` then `s`, `p`, `o`, `u`, `a` |
| Chat | Switch model | `Mod+P` |
| Chat | Changes | `Alt+M` |
| Chat | Worktrees | `Alt+W` |
| Session details | Session details | `Alt+D` on a Mac, `Alt+Shift+D` elsewhere |
| Session details | Session, Timeline, Agents, Usage, Time Spent, Context, Spec, Gallery tab | `Alt+1` … `Alt+8` on a Mac, `Alt+Shift+1` … `Alt+Shift+8` elsewhere |

Every other row starts with no key (§app.keyboard/actions), `Next / previous session (outside a text box)` among them: it stays a row to bind, and `j`, `k` and `g` are ordinary letters until the person binds them. On each system, by default no two rows
share a key or start one another's.

- **Two defaults go by the system.** Off a Mac (Windows, Linux and every other system), browsers
  use Alt+D for the address bar and, on Linux, Alt+1 … Alt+8 for their tabs, so there Session
  details and its tabs default to `Alt+Shift+D` and `Alt+Shift+1` … `Alt+Shift+8`; a Mac keeps
  `Alt+D` and `Alt+1` … `Alt+8`. The browser's own system decides, and every place that shows or
  checks a default uses that system's: Settings → Keyboard with its Reset, its count of changed
  defaults and its notes, a clash, the palette, the shortcut sheet and hover text. A keyboard set
  keeps both systems' defaults, so one set used on a Mac and on Linux has the right key on each, and
  Reset and Reset All Keys put back both. Shift is part of the key: off a Mac Alt+D runs neither row,
  and on a Mac Alt+Shift+D doesn't either. A key the person sets in a keyboard set replaces the
  default on every system.

- **A key is one step or a sequence of two** ("Alt+G then s"). The first step of a sequence waits 1.5
  s for the second; the next key either completes a row's sequence (that row runs) or counts as
  itself. A key that starts or completes a sequence never types; the second step is a plain key, pressed after
  `Alt` is let go.
- **Alt chords go by the key's place** (`KeyN`, `Digit1`, `Comma`, `ArrowDown`), so a Mac's Option
  characters don't hide them outside a text field: Option+N runs New session there. A `Mod` chord
  goes by the character typed, or by the key's place where the layout types no ASCII character
  there (Cyrillic) and, for a digit, where it types no digit there: on a French keyboard `Ctrl+1` is
  the key marked 1 & (it types `&`), and recording it records `Ctrl+1`. Alt keys go by the key's place on a US keyboard, so on another layout the letter on
  the key may differ from the one the hints show.
- **In a text field** (any field with a caret) a key with `Mod` or `Alt` fires, and so does a
  sequence that starts with one (`Alt+G` then a letter: off a Mac the letter goes to navigation, not
  into the field); a plain key, or a sequence that starts with one, never does: it types there. Back, Forward and Copy the last reply never fire in a text
  field, whatever their key (their likely keys move the caret or copy text there).
- **On a Mac, Option types in a text field.** There, Option with a key that types a character (a
  letter, a digit or punctuation such as the comma, or an accent key) runs no row, whatever the
  set's key, and the field gets the character: Option+N then a letter gives ñ or ã. Option with a
  named key (the arrows, Enter, Backspace) still runs its row there, and so does Option with `⌘` or
  `Ctrl`. Outside a text field, and off a Mac, nothing changes.
- **While a dialog, sheet, menu or popover is open**, no row fires but the command palette's, the
  Overseer's, the sessions pane's, Search sessions, Keyboard shortcuts and Switch model (each owner
  decides); and a plain key doesn't fire while focus is on a select or a list that jumps to the item
  you type.
- **A control keeps its own arrows.** With focus on a select, a range, radio or number field, or
  inside a list box, combo box, menu, menu bar, tree, tree grid, grid, radio group, slider or spin
  button, a row whose key is a navigation key (an arrow, `Home`, `End`, `Page Up`, `Page Down`,
  `Enter` or `Space`, with any modifier) doesn't fire: the control gets it (`Alt+↓` opens a
  dropdown on Windows and Linux). An Alt chord with a letter still fires there.
- **One key press runs at most one row.** Settings → Keyboard refuses a clash before saving, Reset
  included, warns before saving a key that would clash on the other system (a set's keys hold on
  every system, the defaults above don't), and shows a clash a set already has on this one, with a
  way out (§app.keyboard/recording, §app.keyboard/settings-tab). Should two rows still share a key, only one of them runs.
- **An owner that can't act leaves the key to the browser**: with no chat open, Session details and
  the chat keys do nothing and the key does what it did before. With a chat open but the act
  refused, the key says why in a toast and to screen readers ("This chat isn't in a project.").
- A key pressed inside an extension's frame never reaches Sova: the frame keeps it.

## §app.keyboard/navigation — The app keys

What each default key of the table does, where no other claim owns it:

- **Next / previous session** (`Alt+↓` / `Alt+↑`, also from the message box, where on a Mac
  Option+↓/↑ then switch session instead of moving the caret by a paragraph, and Settings → Keyboard
  says so on their rows; `j` / `k` open them too once the person binds them) open the next or previous session in the sessions list as it is drawn: its regions and
  groups in their order, folded ones skipped. With the pane not drawn (folded to the spine, or a
  phone's other page), the list's own order, without any session the list would leave out: by
  the host filter, the person menu, a search, or an extension's filter (§app.session-list/extension-filter). It stops at either end (a held key doesn't wrap).
  From no session, next opens the first and previous the last. The new row is scrolled into view,
  and focus moves with it when a session row had focus.
- **Pages:** `Alt+G` then `s` Settings, `p` Projects, `o` the Overseer, `u` Usage, `a` Agents. On a
  Mac, `Alt+G` in a text field types its character instead, like every Option chord there.
- **New session** (`Alt+N`) opens New Session (§app/new-session-dialog).
- **Settings** (`Alt+,`) opens Settings on General, as the gear does.
- **Session details** (`Alt+D` on a Mac, `Alt+Shift+D` elsewhere; §app.keyboard/table), with a chat
  open (a workspace's focused pane): opens Session details on that chat, or closes it when it is open
  on it. `Alt+1` … `Alt+8` (`Alt+Shift+1` … `Alt+Shift+8` off a Mac) open it on that tab
  (Session, Timeline, Agents, Usage, Time Spent, Context, Spec, Gallery), never closing it.
- **Changes** (`Alt+M`), with a chat open: the Changes viewer on its folder's uncommitted changes
  (§chat.changes/entry).
- **Worktrees** (`Alt+W`), with a chat open whose worktrees control shows: opens its Worktrees
  window (§chat.composer/worktrees-control).

## §app.keyboard/actions — Actions with no default key

These rows start with no key: Settings → Keyboard lists them as "No key", the palette shows no key
on them, and the shortcut sheet leaves them out until the person gives them one.

| Group | Action | Does |
|---|---|---|
| Navigation | Back · Forward | Goes back, or forward again, in the browser's history; never in a text field |
| Pages | Go to Overview · Organizations · Shares · Mesh | Opens that page (the Overview is the main column at `#/` from 768px up) |
| Chat | Archive this session | Archives the open session with Undo (§app.session-list/drop-overlay) |
| Chat | Rename this session | Opens the command palette on its title field (§app.command-palette/picking) |
| Chat | Jump to the message box | Puts the caret in the chat's message box |
| Chat | Hide or show tool calls · Hide or show thinking | Flips that view preference for the chat |
| Chat | Copy the last reply | Copies the chat's last reply (§chat.transcript/message-actions); never in a text field |
| Chat | This chat's project | Opens the page of the project the chat belongs to |
| Chat | Attach images | Opens the chat's file picker (§chat.images/composer-attachments) |
| Chat | Playbooks | Opens Playbooks for the chat (§chat/playbooks) |
| Settings | Settings → {tab}, one per Settings tab | Opens Settings on that tab |

Each does exactly what the palette's row of the same name does: one act, two ways in. A chat
action that can't act says why, in the palette's words (§app.command-palette/disabled): "This chat
has no message box on screen.", "This chat isn't in a project.", "This chat has no reply to copy
yet.", "Only a chat open in Sova can send a playbook.", a composer's own reason, a fixed name's
refusal, or why the session can't be archived.

## §app.keyboard/sets — Keyboard sets

- **A set** has a name (one line, 1–40 characters, unique whatever its case) and, for every action,
  a key or no key. It knows which keys the person chose, one an action lost or swapped to settle a
  clash included; the others are the defaults the action had when it came into the set
  (§app.keyboard/frozen-defaults). There are at most 20.
- **To start with** there is one set, **Default**, with no chosen key: every action is on Sova's
  default at the time.
- **The sets are shared; the pick is the browser's.** The server keeps the sets in `<state
  root>/keyboard-sets.json`, so every device and browser on this server has the same sets with the
  same keys. Which set is in force is each browser's own pick, kept in that browser: picking one
  changes the keys in that browser only, and a browser that never picked uses the first set. A
  picked set that another device deleted gives way to the first set, and Settings → Keyboard says
  so. The sets aren't tied to a chat's profile (§chat/profiles). A key is saved under its action's
  id, and an action's id never changes, so a saved key never silently drops off its action.
- **`GET /api/settings/keybindings`** answers the file's state (`ok`, `newer` or `damaged`), its
  `revision` and the document of sets, `{sets: [{id, name, defaults, overrides}]}`: `overrides` are
  the keys the person chose, `defaults` the defaults the set keeps, with both systems' keys where
  they differ. The sets it answers as `ok` are complete: a read that finds one missing an action
  completes it and saves it at the same revision, whoever asked (it is Sova's own upkeep, not that
  caller's change), the one Default set included when nothing is saved yet
  (§app.keyboard/frozen-defaults). **`PUT`** replaces the document after checking it, given the
  revision it was made from, and answers the new revision. A refusal is one sentence the page shows
  ("There's already a keyboard set called "Work".") with status 400, and so is a key holding a
  control or invisible character; a body over 4 MB is refused unread (413, "Keyboard sets are kept
  up to 4 MB; this save is larger."). Any caller past Sova's gate may read them; over the mesh,
  reading needs the `sessions` grant and changing them the `admin` grant. A key opens nothing its
  caller couldn't open.
- **Two windows saving.** A save made from an older revision than the server's is refused (409,
  `stale`, with the current document): the page reloads the sets and says "These keys were changed
  in another window. They've been reloaded; make your change again." Nothing is overwritten
  silently. Choosing a set saves nothing, so it never clashes with another window's edit, and neither
  does Sova completing the sets itself.
- **A damaged file** is kept aside and the default answered. **A file a newer Sova wrote** is read
  as the default and never written over (a save answers 409, `newer`): Settings → Keyboard says
  "These keys were saved by a newer Sova. This copy shows the default keys and can't change them
  until it's updated." and offers no change.
- **The page** reads the sets when the app starts, when Settings → Keyboard opens, and, quietly in
  the background, when the window comes back to the front (another device may have changed them). It
  puts the keys of the set in force into the table at once, so the palette, the shortcut sheet and
  hover text follow. Until the first read answers, the keys this browser last had are in force
  (§app.keyboard/frozen-defaults). A change shows at once; a save that fails puts back the last keys
  the server confirmed, never older ones.
- **Choosing a set** in Settings → Keyboard's picker, or in the palette's Switch keyboard set…
  (§app.command-palette/picking), makes it the set in force in this browser.

## §app.keyboard/frozen-defaults — An update moves nobody's keys

A key someone presses today does the same thing after any update, until they change it themselves.
Sova's defaults can change from one release to the next; the keys in the saved sets don't.

- **Every set holds a key, or no key, for every action**: the keys the person chose and, for every
  other action, the default it had when it came into the set. The keys in force come from the set
  alone. This holds for everyone, people who never changed a key or never opened Settings included,
  and for every set, not only the one in force. A new install starts on Sova's defaults.
- **The defaults a set keeps are those of the first Sova that reads it.** Someone who skips releases
  without opening Sova gets the defaults of the one they open next; from then on they stay.
- **Sova saves them by itself.** The first time the sets are read by a Sova that has an action they
  don't hold, every set is completed and saved, and a save from the page is completed the same way.
  Nobody clicks anything, no key in force changes, and nothing on screen says it happened. It is
  never another window's change: a window open since before can still save, with no "These keys were
  changed in another window", and its save moves no key the sets had already kept. An action still on
  a kept key that the person just gave to another one is left with none, on each system where the two
  would meet. A clash that stood before stays, and so does a key somebody chose for that action;
  Settings → Keyboard shows such a clash with its way out (§app.keyboard/settings-tab). If the sets
  can't be saved (a full disk), the same keys are in force and the next read tries again.
- **An action a release adds** arrives in every set with its default key when no key of that set
  clashes with it (the same key, or one that starts the other), and with no key when one does. So a
  new shortcut works at once for most people, and never takes a key someone already presses. Each
  system is judged on its own: the action can have its key on a Mac and none on Windows and Linux.
  Until Sova has added it to the set, it has no key.
- **Both systems' defaults are kept**, whichever device opened Sova first: a set saved from a Mac
  keeps the Windows and Linux keys of Session details and its tabs too, and the other way round.
- **An action a release drops** does nothing: it has no row, and its key is free for another. Its
  default stays in the saved sets, should it come back, while a set holds no more than 200.
- **Only a set Sova can read is completed.** A file a newer Sova saved, one that can't be read, and
  a damaged one are never completed or written over. A damaged one is kept aside as it was, and the
  sets then start again with a new Default; one that can't be set aside stays where it is, and no
  change is saved. Settings → Keyboard says which it is and which keys are in force meanwhile
  (§app.keyboard/settings-tab).
- **New defaults come in only when the person asks**, in Settings → Keyboard
  (§app.keyboard/new-defaults): **Reset** on a row takes that action's, **Reset All Keys** takes them
  all for that set, and recording the new default as a row's key is the same as its Reset. Nothing
  else in Sova offers or announces them.
- **From the first instant.** Each browser remembers the keys it last had in force and uses them as
  soon as a page opens, before the sets have arrived, so a changed or older key works at once and a
  new default never runs in its place. An action it doesn't remember has no key until the sets
  arrive. A browser with nothing remembered (its first visit, or no storage) starts on Sova's
  defaults.

## §app.keyboard/settings-tab — Settings → Keyboard

A Settings tab, **Keyboard**, whose place in the rail is the screen list's (§app/settings-dialog). It saves each
change as it is made, with no Save Changes (§app.settings-dialog/save-bar). Ways in: the rail, the
palette's Edit keys and its "Settings → Keyboard" view, a palette row's **Change key…**
(§app.command-palette/row-menu), and the shortcut sheet's **Edit Keys**.

- **Head:** "Keyboard", then "Your keys for Sova's actions. Click a key to change it. Esc, Tab and the
  arrows in dialogs and lists stay as they are." and "Alt keys go by where the key sits on a US
  keyboard, so on another layout the letter on the key can differ."
- **The set picker:** a select, **Keyboard set** ("Sets are shared by every device; the one you pick
  is in force in this browser."), showing this browser's set in force; picking another makes it the
  one in force in this browser and saves nothing ("{name} is in force in this browser now."), and the
  rows below edit the set it shows. Beside it:
  - **New Set** ("Make a new set from a copy of this one") asks for a name ("Name of the new set",
    "It starts as a copy of {set}."; **Create Set**, Cancel): the new set copies the set in force
    exactly, the keys chosen and the defaults it kept, and becomes the one in force in this browser
    ("Made the set {name}; it's in force in this browser now.").
  - **Rename Set** asks for the new name ("New name"; **Rename Set**, Cancel).
  - **Delete Set** (destructive) asks inline first: "{set} and the {n} keys you chose in it go away.
    Your other sets stay." [Delete Set] [Cancel]; with none chosen, "{set} goes away. Your other
    sets stay." The set in force deleted, the first set left takes over in this browser ("Deleted
    the set {set}. {other} is in force in this browser now."). With one set left it's
    `aria-disabled`, still reachable with Tab, and says why under the picker: "Sova keeps at least 1
    set: make another to delete this one."
  - A name refused says why under the field: "Give the set a name.", "A set's name fits on one
    line, up to 40 characters.", "There's already a set called "{name}".", "You can keep up to 20
    sets. Delete one first." `Esc` in the name field closes it.
- **The rows:** every action the table lets the person change, grouped **Navigation**, **Pages**,
  **Chat**, **Session details**, **Settings**, in the table's order: the action's name, what it
  does, and its key in the set as a button ("Alt+D", "Alt+G then s", "No key"). The list is compact:
  where there is room, the key sits beside the name and description rather than between them.
  On a Mac, a row whose
  key is Alt with a key that types (a letter, a digit or punctuation; §app.keyboard/table) adds "Not
  while typing in a text box." to what it does. A row that fires in text boxes, whose key moves the
  caret there on this system, adds "In a text box it no longer moves the caret.": on a Mac, Next and
  Previous session's defaults (Option+↓/↑, a paragraph's move in the message box). A row whose
  kept default has moved adds "Sova's default is now {key}." (or "… is now no key."), dismissed or not.
  **Find an action** ("Find an action or a key") narrows them: every word must be in the name, what
  it does, its group or its key. With none left: "{n} actions. None matches "{query}".", {n} being
  the rows searched. On a narrow screen the key sits beside the name, with the description wrapping
  underneath, so nothing a row says is cut off.
- **Changing a key:** clicking it records a new one (§app.keyboard/recording). **Reset** on a row,
  **Reset All Keys** at the foot and the line about changed defaults are §app.keyboard/new-defaults.
- **A clash already there:** a set made on another system can hold one here (a key it gave an
  action there is this system's default for another). Each of the rows says so under it, "{key} is
  {other}. Only one of them runs here. Taking it leaves {other} with no key on every system.", with
  **Take It From {Other}** (in Title Case; "Take It From Both" or "Take It From All {n}" for more than
  one), which saves that ("{other} has no key now."); the row's own key stays as it is on every
  system.
- **Change key…** from the palette opens the tab, clears the search, brings that row into view and
  starts recording it.
- **Another set comes into force** (picked here or in another tab, or this one deleted), or the keys
  can't be changed any more: whatever was open about the set before closes and saves nothing (a name
  being typed, Delete Set's or Reset All Keys' question, a key being recorded or judged), so nothing
  asked about one set is ever done to another, and the list shows every key again.
- **What happened to the sets** shows as a line above the picker, with **Dismiss**: "These keys were
  changed in another window. They've been reloaded; make your change again." (a save refused as out
  of date, §app.keyboard/sets); "{set} was deleted in another window or on another device. {first}
  is in force in this browser now." (this browser's pick gone); "Your saved keyboard sets couldn't be
  read, so Sova set the file aside. The default keys are in force." (a damaged file, and this browser
  goes to the first set). Only the first read after the damage is told of it: another browser whose
  picked set went with the file may be told that its set was deleted.
- **Saved by a newer Sova:** this browser keeps its pick, and is back on that set with its keys once
  Sova is updated. Until then a warning, "These keys were saved by a newer Sova. This copy shows the
  default keys and can't change them until it's updated.", and nothing on the page changes a key or a
  set: no New Set, Rename Set, Delete Set, Reset or Reset All Keys, and the keys can't be clicked.
- **Errors:** sets that can't be read show "Your keyboard sets couldn't be read." with the reason,
  "The keys this browser used last are in force." ("Sova's default keys are in force." when it
  remembers none) and **Try Again**. A save that fails says "Couldn't save that.
  {reason} Nothing changed." and shows the keys the server last confirmed. Saves go one at a time; a
  change made while an earlier one failed isn't sent ("Not saved: an earlier change wasn't saved.").

## §app.keyboard/recording — Settings → Keyboard: recording a key

- **Listening for the key.** Clicking a key ("Click, then press the new key") listens for the new one:
  it reads "Press a key…", and screen readers hear "Press the new key for {action}. Esc cancels." The next key
  press is the key, and nothing else on the page sees it. A key the browser keeps is judged at once;
  a modifier alone waits for its key. Any other first key waits 1.5 s for a second, to make a
  sequence: the button reads "{key} then…" ("Alt+G then…", "g then…"), and screen readers hear
  "{key}. Press a second key for a sequence, or Enter to keep {key}." While it waits, the 1.5 s
  running out, `Enter`, `Tab`, focus leaving the row or clicking the key again keeps the first key
  alone, judged as below; `Esc` drops it ("Nothing changed."); any other key is the sequence's second
  key, so `Enter` can't be one. **No Key** (while recording a row that has a key) leaves it with
  none. With no first key yet, `Esc` cancels ("Nothing changed."); `Tab`, focus leaving the row,
  clicking the key again, or picking another set end it.
- **Judged before it's saved:**
  - **Refused**, under the row, with why, then "{action} keeps {key}.": a key the browser keeps
    ("Ctrl/⌘+W closes the tab: the browser keeps it, so a page never gets it." for Ctrl/⌘+W, T, N,
    Q and Tab, and Shift with T, N, W and Tab); plain `Tab` ("Tab moves between controls; Sova keeps
    it for that.") and `Esc`; a text box's own editing keys, which a row would take from every text
    box (and outside one Ctrl/⌘+C copies the conversation's text): Ctrl/⌘ with A, C, V, X, Z or Y,
    Ctrl/⌘+Shift+Z, and Backspace or Delete with Ctrl/⌘ or Alt, each saying what it does ("Ctrl/⌘+C
    copies text; Sova keeps it for that.", "Ctrl/⌘+Z undoes typing; …", "Alt+Backspace deletes
    text; …"); plain `Enter`, `Space` or an arrow alone, which buttons and lists use
    (with a modifier, or `Space` or an arrow as a sequence's second key, they're fine); a sequence's
    second key pressed with Alt held ("Release Alt before the second key."); a second step holding
    Ctrl or ⌘ ("Only the first key of a sequence can hold Ctrl, ⌘ or Alt.").
  - **A browser's key**, warned, never refused: a key this system's browsers use for something of
    their own says so under the row before it's saved, "{key} {what it does} in browsers on {systems}:
    Sova takes it whenever {action} can act, and the browser gets it the rest of the time." ("Alt+←
    goes back a page in browsers on Windows and Linux: …") Off a
    Mac that's `Alt+D` ("moves to the address bar"), `Alt+←` ("goes back a page") and `Alt+→` ("goes
    forward a page"), on Windows and Linux; on Linux also `Alt+1` … `Alt+8` ("switches to tab {n}")
    and `Alt+9` ("switches to the last tab"). **Use It Anyway** saves
    it, or Cancel. When the key is also taken, the clash comes first, then the warning, then the way
    out. A Mac warns about none of these.
  - **A key that moves the caret**, warned, never refused: on a row that fires in text boxes, Option
    or ⌘ with an arrow (on a Mac), or Ctrl with an arrow, `Home` or `End` (on Windows and Linux),
    says "{key} moves the caret in text boxes on {systems}; Sova takes it there for {action}."
    ("Alt+↑ moves the caret in text boxes on a Mac; Sova takes it there for Previous session."),
    naming no system for a key that moves it on every system ("Ctrl+← moves the caret in text boxes;
    …"),
    with the browser's warning and before the way out. **Use It Anyway** saves it, or Cancel.
  - **A clash on the other system**, warned, never refused: a key free here that would share a key
    with another action where the defaults differ (Session details and its tabs; a Mac against
    Windows and Linux) says so before it's saved, "On Windows and Linux, Worktrees and Session
    details would both be Alt+Shift+D, so one of them would do nothing there." **Use It Anyway**
    saves it, or Cancel. It comes after a clash here and a browser's warning, and before the way
    out.
  - **The same key** it already has: nothing changes ("{action} keeps {key}.").
  - **Taken**: the clash in one sentence, "Alt+, is Settings." or "g clashes with Go to Settings and
    Go to Agents: one key starts the other.", then the way out. With exactly one other action hit
    and a key to give, **Swap Keys** ("Swap, and {other} takes {old key}."); otherwise **Use It
    Here** ("Use it here, and {other} loses its key."). And Cancel.
  - **Free**: saved at once ("{action} is now {key}.").

## §app.keyboard/new-defaults — Settings → Keyboard: Reset, and taking Sova's new defaults

Saved keys never move by themselves (§app.keyboard/frozen-defaults); this is where the person learns
that Sova's defaults have changed and takes them, one row or a whole set at a time.

- **When Sova's defaults have changed:** with the set in force keeping a default that isn't Sova's
  any more on this system, a line above the picker says "Sova's defaults have changed for {n} keys
  since {set} was saved. Your keys haven't moved." (1: "for 1 key"). {n} counts the actions on a
  kept default only: one whose key the person chose isn't counted, one a release added with no key
  because its key was taken is. It's this system's count: a default that moved only on a Mac says
  nothing elsewhere.
  - **Show Them** clears the search and narrows the rows to those {n}; a new search narrows them
    further. They stay listed, one just reset included, until **Show All Keys** (in the button's
    place), another set or Change key… brings the rest back. With the line gone meanwhile, "Showing
    the {n} keys whose default Sova has changed." stands under the search field with Show All Keys.
  - **Dismiss** hides the line for that set in this browser until another of Sova's defaults moves,
    or one of these moves again. Resetting some of the rows, putting one back on its older default,
    or Undo doesn't bring it back, and the rows keep their notes. A new set starts with nothing
    dismissed.
- **Reset**, on a row whose key differs from Sova's default on this system, gives the row that
  default as it is now, on every system, whether the person chose the row's key or the set kept an
  older default. On a row they chose the button reads "Reset" ("Back to {default}" or "Back to no
  key" on hover); on a row the line above the picker counts it reads "Back to {default}" or "Back to
  No Key" ("Put {action} on Sova's default" on hover). Its clashes and warnings are judged as a
  recorded key's are (§app.keyboard/recording): with none, it's saved at once ("{action} is on
  Sova's default now: {key}."); a key held by another action, one the browser uses, or a clash it
  would make on the other system is said under the row with the same ways out (Swap Keys, Use It
  Here, Use It Anyway, Cancel), so no two actions end up on one key unasked. When Sova's default
  here is no key and only the other system would clash, the way out reads **Reset Anyway**.
  Recording Sova's default as a row's key is the same as its Reset; recording the older default the
  set kept puts the row back on that one, and it no longer counts as chosen.
- **Reset All Keys**, at the foot, gives every action in the set Sova's defaults as they are now, on
  every system. It asks inline first: "Every key in {set} goes to Sova's defaults: the {n} you chose
  and the {m} whose default has changed. Your other sets stay. To keep a copy of these keys, use New
  Set first." [Reset All Keys] [Cancel]. Whichever of the two there is none of is left out. Defaults
  that moved only on the other system get a sentence of their own, "On Windows and Linux, 2 more keys
  go to Sova's newer defaults."; when those are all there is, the question is "On Windows and Linux,
  2 keys in {set} go to Sova's newer defaults. No key changes on this system. …". With every key
  Sova's default on both, the button is disabled ("Every key in {set} is Sova's default, on every
  system.").
  - **Undo.** Then "Every key in {set} is on Sova's defaults now." with **Undo**, which puts the set
    back exactly as it was, the older defaults included. It's a save like any other, refused when
    another window saved since; one that fails for another reason can be tried again. It stands
    beside the button and is offered until the next change to a key or a set, the next pick of a
    set, another window's save arriving, or the page closing or reloading; after that Sova no longer
    has the old keys.

## §app.keyboard/hover-text — Hover text says what a button does, and its key

- **Every icon-only button or link** has hover text: a `title` with the same short sentence as its
  accessible name, saying what it does (a composer image's "Remove {file name}"). A button with words
  keeps them as its name.
- **A button whose action has a key names it** at the end, in brackets, as the set in force has it,
  so a rebind shows there at once and an action with no key shows none:

| Button | Hover text |
|---|---|
| The model indicator | {model} · thinking {level} · Change model & thinking (Ctrl+P) |
| The Overseer button, toolbar and spine (§app.overseer/entry-button) | Overseer (Alt+O) |
| The sessions pane's Collapse / Expand (§app.session-list/spine) | Collapse sessions pane (Ctrl+B) |
| The spine's Search sessions, and the session search field itself | Search sessions (/) |
| The spine's New Session, the head's New Session ("Start a new session") | New Session (Alt+N) |
| The Settings gear, foot and spine | Settings (Alt+,) |
| The chat head's Session details | Session details (Alt+D) |
| Session details' tabs (the first 8) | Timeline (Alt+2) |
| The worktrees control (§chat.composer/worktrees-control) | This chat's worktrees: {summary} (Alt+W) |
| Session details' Review Changes (§chat.changes/entry) | Every uncommitted change, against HEAD. Nothing is changed. (Alt+M) |

  The key is never part of an accessible name: the spine's New Session is named "New Session", and
  its key, as the set in force has it, is in `aria-keyshortcuts` in the standard form (`Alt+N`;
  `Meta` for ⌘ and `Control` for Ctrl; none for a two-key sequence).
  The composer's `plus` (§chat.composer/composer-flyout) reads "More Actions", with no key: the
  short menu it opens has none, and the command palette's key is not the plus's.
  A Mac shows `⌘` for Ctrl ("Collapse sessions pane (⌘B)"). Off a Mac, Session details and its tabs read
  their default there ("Session details (Alt+Shift+D)", "Timeline (Alt+Shift+2)";
  §app.keyboard/table).
