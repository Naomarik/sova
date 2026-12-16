# §app/new-session-dialog — New Session dialog
> Part of the Sova design spec · [overview](../design/overview.md)

Triggered by `New Session` (sidebar head, and the empty states).

The folder is **chosen, never typed**. The Folder field is a button showing the chosen path. It
opens a folder picker in place, under the field, inside the same dialog.

```html
<!-- Portal to body -->
<div class="scrim"></div>
<div class="modal" role="dialog" aria-modal="true" aria-labelledby="ns-title">
  <div class="modal-head"><h2 class="modal-title" id="ns-title">New Session</h2></div>
  <form class="modal-body" id="ns-form">
    <div class="field">
      <label class="field-label" for="ns-cwd">Folder</label>
      <button type="button" class="input input-mono folder-field" id="ns-cwd" title="/home/user/webapps/sova"
              aria-expanded="true" aria-controls="ns-picker" aria-describedby="ns-cwd-hint ns-cwd-error">
        <span class="folder-field-value truncate">~/webapps/sova</span>  <!-- none yet: .folder-field-empty "Choose a folder" -->
        …chevron-down, class="icon icon-sm icon-twist" (turns 180° while open)…
      </button>
      <span class="field-hint" id="ns-cwd-hint">pi runs in this folder and can read and change files in it.</span>
      <span class="field-hint" id="ns-cwd-project">This folder is in sova: the session starts as one of its coding sessions.</span>  <!-- only for a folder in a project; then also in the field's aria-describedby -->
      <span class="field-error" id="ns-cwd-error"><!-- on error only --></span>
    </div>

    <!-- Open picker (replaces the recent list while open) -->
    <div class="folder-picker" id="ns-picker" role="group" aria-label="Choose a folder" tabindex="-1"
         aria-activedescendant="ns-pf-0">  <!-- focused on open, not the filter -->
      <div class="folder-picker-bar">
        <nav class="folder-crumbs" aria-label="Path">
          <ol>
            <li><button type="button" class="folder-crumb" title="/home/user">~</button></li>
            <li><button type="button" class="folder-crumb" title="/home/user/webapps">webapps</button></li>
            <li><span class="folder-crumb-current" aria-current="location">sova</span></li>
          </ol>
        </nav>  <!-- outside $HOME the first crumb is "/" (li.folder-crumbs-root); Recent view: one current crumb "Recent folders" -->
        <button type="button" class="button button-ghost">Home</button>
        <button type="button" class="button button-ghost" aria-pressed="false">Recent</button>
      </div>
      <div class="search">
        …search icon…
        <input class="input" type="text" role="combobox" aria-label="Filter folders in sova"
               aria-expanded="true" aria-controls="ns-picker-list" aria-autocomplete="list"
               aria-activedescendant="ns-pf-0" aria-describedby="ns-picker-note" placeholder="Filter">
      </div>
      <ul class="list folder-list folder-picker-list" id="ns-picker-list" role="listbox" aria-label="Subfolders of sova">
        <li id="ns-pf-0" class="list-row list-row-interactive" role="option" aria-selected="true" title="/home/user/webapps/sova/docs">
          …folder… <span class="list-title truncate">docs</span> …chevron-right…
        </li>
        <li id="ns-pf-1" class="list-row list-row-interactive" role="option" aria-selected="false" title="…">
          …folder… <span class="list-title truncate">shared</span> <span class="folder-picker-link">link</span> …chevron-right…
        </li>
      </ul>
      <p class="folder-picker-note" id="ns-picker-note" aria-live="polite"><!-- state text, or empty (hidden) --></p>
      <div class="folder-picker-foot">
        <label class="folder-picker-hidden"><input type="checkbox"> Show hidden folders</label>
        <span class="modal-spacer"></span>
        <button type="button" class="button">Use This Folder</button>
      </div>
    </div>

    <!-- Closed picker: the recent list, as before -->
    <div class="field">
      <div class="spread">
        <span class="field-label" id="ns-recent">Recent folders</span>
        <label class="folder-picker-hidden"><input type="checkbox"> Show hidden folders</label>  <!-- the picker's own checkbox: one preference, two places -->
      </div>
      <ul class="list folder-list" role="listbox" aria-labelledby="ns-recent">
        <li class="list-row list-row-interactive" role="option" aria-selected="true" tabindex="0">
          …folder… <span class="list-title truncate">~/webapps/sova</span>
        </li>
      </ul>
      <span class="field-hint">3 hidden folders are not listed.</span>  <!-- only when rows were dropped -->
    </div>
  </form>
  <div class="modal-foot ns-foot">  <!-- wraps at phone width, so Cancel stays on screen -->
    <button class="button button-primary" type="submit" form="ns-form">Create Session</button>
    <button class="button" type="button" title="Starts in an empty folder of its own. Delete it when you're done.">Create Scratch Session</button>  <!-- neutral; Sova's own tabs; only while the Host is this computer -->
    <span class="modal-spacer"></span>
    <button class="button button-ghost" type="button">Cancel</button>
  </div>
</div>
```

**Surface: an in-place panel, not a nested dialog.** The picker opens under the field, inside
the dialog that's already open. The chosen path, the breadcrumb, and Create Session stay in one
view, so there's no second scrim, no second focus root, and no sheet on a sheet at folded width.
We rejected a nested `.modal` (the §app/new-session-dialog dialog opening another dialog): it hides the dialog it
belongs to, and on a phone it becomes a bottom sheet over a bottom sheet. A §chat/model-menu-style popover
doesn't fit either, because the picker needs a filter, a scrolling 44px list, and a breadcrumb,
and a popover inside a sheet would clip them.

**No free typing.** The user asked for it gone, so there is no path input and no paste
affordance. Every folder is reached by clicking or by the keyboard, and the filter only narrows
the current list. A folder with no readable route to it (say, an unreadable parent) can't be
chosen here. Start that session from a TUI.

The dialog makes one session. There is no type to choose: a group of sessions is made from the
sidebar or by the Overseer (§workspace.groups/making-a-comparison).

- **Prefill.** The `cwd` of the open session when it lives on the host serving the page (the dialog opens
  on that host; a session on another host has that host's folders, so it prefills nothing); else, on a project's page (`#/projects/<pid>`, any
  of its tabs, a project of this host), that project's root, so the dialog opens with this project
  already picked (the folder hint below says so, and the Project tab has it selected); else the
  most recently active session's `cwd`, skipping any folder that is hidden (below) while Show hidden folders is off. The field shows the
  path with `~`, and the full path goes in `title`. With nothing to prefill it reads "Choose a
  folder" in `--color-ink-muted`, and Create Session is `aria-disabled`. **The prefill is decided
  once, when the dialog opens**: turning the toggle on afterwards offers the hidden folders in the
  lists but never re-chooses the field.
- **The choice is where you are.** Opening a folder in the picker makes it the chosen folder,
  and the field updates as you go. Create Session creates the session in the folder the field
  shows, with the picker open or closed. "Use This Folder" and Enter on an empty list just close
  the picker.
- **Opening.** Clicking the field, or Enter/Space on it, toggles the picker (`aria-expanded`). It
  opens at the chosen folder, or at `$HOME` when there is none. **Focus goes to the panel
  (`tabindex="-1"`), never the filter**, because a focused text input raises a phone's keyboard.
  Filtering starts when the user taps the filter, or types while the panel has focus. The key
  then moves into the filter.
- **Listing.** `GET /api/folders?path=` (§REST in `shared/protocol.ts`) returns subfolders only,
  never files: dot folders only while "Show hidden folders" is on, symlinks to folders marked
  "link", names A to Z case-insensitively, at most 500. No path means `$HOME`. A listing never
  tells the page where home is: that comes from the server's own answer
  (§app.shell/home-folder), never from a folder the picker happened to open.
- **Hidden folders.** A folder is hidden when **any** component of its path starts with `.` (never
  `.` or `..`), so `~/webapps/.worktrees/sova-x` is hidden though its own name is not. Hidden
  folders are left out of every list this dialog offers — the picker's listing, the picker's
  Recent view, This Computer's recents, and the Remote tab's — until Show hidden folders is on.
  That is **one preference for this browser** (`sova:show-hidden-folders`, off unless it stores
  `true`), not one per dialog or per picker: the checkbox in the picker foot and the checkbox in
  each recent list's header read and write it, and it stays set until it is turned off. A remote
  folder is judged by its path on the target, never by its local placeholder under
  `~/.pi/agent/sova/targets/`, which is hidden itself. Browsing is never gated: a folder already
  chosen stays chosen, and the folder opened in the picker is still the choice.
- **Navigating.** Click a row, or Enter on the active row, to open it. Go up by clicking a
  breadcrumb segment, or with Backspace or ← while the filter is empty. **Home** opens `$HOME`.
  **Recent** (`aria-pressed`) swaps the list for the folders sessions already use — the visible
  ones, newest first, at most 20 — and opening one jumps there. Pressing Recent again goes back to
  the folder you were in. Dropping hidden rows is said in the note line, not left silent.
- **Filter.** Narrows the current list as you type (case-insensitive substring). It clears on
  every navigation.
- **Recent folders, picker closed.** The distinct session `cwd`s, most recently active first,
  hidden ones dropped while Show hidden folders is off, up to 20 rows. Click or Enter/Space picks
  one, and double-click picks it and submits, as before. The header row carries the checkbox, and
  when rows were dropped it is followed by one caption line, "3 hidden folders are not listed."
  ("1 hidden folder is not listed." for one). With every recent hidden, the header and its caption
  still render, so the toggle stays reachable and the missing rows are accounted for. The list is
  hidden while the picker is open, since Recent is there.
- **Submitting.** Create Session posts `{cwd}`. While pending, the button shows "Creating…" and
  is `aria-disabled`. Enter inside the picker never submits.
- **Ctrl+Enter (⌘Enter on a Mac) presses the main button from anywhere in the dialog**: a field, a
  list row, the open folder picker (on a row, the row's own pick runs first), on every tab, an
  extension's included (§app.new-session-dialog/extension-tab), though not while focus is inside that
  tab's own page. It does exactly what the main button does, and nothing while that is
  `aria-disabled`; the form never submits a second time for it. The button's hover text names it,
  "Create Session (Ctrl+Enter)" ("(⌘Enter)" on a Mac; an extension's own words in their place), with
  `aria-keyshortcuts`. It is the dialog's own key: not in the app's key table and not rebindable
  (§app.keyboard/table).
- **Create Scratch Session.** A second, neutral (never primary) button beside Create Session
  starts a scratch session (§app.session-list/scratch): `POST /api/sessions` with `{scratch:
  true}`. It ignores the Folder field and the project hint: the session runs in a fresh, empty
  folder of Sova's own and never starts a project's coding session. It doesn't need a folder
  chosen, so it is never disabled for lack of one. It sits in the dialog's foot, so each of Sova's
  own tabs (Project, This Computer, Remote) offers it, never an extension's tab
  (§app.new-session-dialog/extension-tab), and it is offered only while the Host is this
  computer: choosing another computer as host drops it from the foot. Its `title` says "Starts in an
  empty folder of its own. Delete it when you're done." While it is pending it reads "Creating…"
  and Create Session is `aria-disabled`; while Create Session or Connect is pending, or any other
  start in the page is (one at a time, §app.new-session-dialog/extension-tab), it is
  `aria-disabled`. On success it opens the new session as Create Session does. A failure shows the
  error banner "Couldn't create the scratch session. Nothing was started. {server reason}", and
  the dialog stays.
- **A folder in a project** (§app.projects/folder-sessions). While the Host is this one and the
  chosen folder is a listed project's root, inside it, or inside one of its worktrees as Sova names
  them (`<root's parent>/.worktrees/<root's name>-…`; the deepest root wins), a second hint line
  under the Folder field says "This folder is in {project}: the session starts as one of its coding
  sessions." and Create Session starts it as the Project tab does, in that folder: `POST
  /api/projects/:pid/overseer/coding` `{worktree: "later", cwd}`. The toast says "Coding session
  started in the project root." for the root, else "Coding session of {project} started in
  {folder}." (the folder with `~`), or the mode sentence when its mode couldn't be set; a 4xx
  shows the server's message under the Folder field. The projects are read when This Computer
  first shows (the Project tab's list); until they answer, Create Session stays `aria-disabled`,
  and a failed read starts plain sessions.
- **On success.** Close the dialog, navigate to the new session, and focus the composer, except
  on a touch-only device (`(hover: none) and (pointer: coarse)`), where that would raise the
  keyboard over the empty session. There the user taps the composer. When the command palette's
  `Ctrl/⌘+Enter` opened the dialog (§app.command-palette/picking), the new chat's message box starts with the
  text typed there, unsent; cancelling the dialog drops it.
- **On a server 4xx.** Show `.field-error` with the server's message, or "That folder doesn't
  exist. Pick one that does." Set `aria-invalid="true"` on the field, close the picker, and move
  focus to the field. The dialog stays open with the choice intact.
- **Other errors.** Show a `.banner.banner-error` inside `.modal-body`: "Couldn't create the
  session. Nothing was written. Try again."
- **Focus.** The dialog traps focus, with initial focus on the Folder field. While the picker is
  open it traps focus inside itself. Esc closes the picker only, and focus returns to the field.
  Esc with the picker closed, Cancel, and a scrim click close the dialog, and focus returns to
  the button that opened it. Below 768px the same markup renders as a bottom sheet. A viewport
  resize, a phone's keyboard opening included, never closes the dialog or the picker. Both are
  in-flow and have no resize handling.

### Remote

Above the Folder field, a `.tabs` strip (`role="tablist"`, `aria-label="Where pi runs"`), in this
order: **Project** (`branch`, below), **This Computer** (`folder`) and **Remote** (`terminal`), then any
tab an extension adds (§app.new-session-dialog/extension-tab).
Selection follows ←/→/Home/End, like the session pane's tabs. The order is not where it opens: the
dialog opens on This Computer with the Folder field focused, as it always has, and on Remote when
the prefill is a remote session's placeholder (below), with that target and folder chosen — unless
that folder is hidden and Show hidden folders is off, in which case the remote prefill is skipped
like a local one and the dialog opens on This Computer with no folder. Switching tabs closes the
picker and clears the field error; each tab keeps its own choice.

```html
<div class="tabs" role="tablist" aria-label="Where pi runs">
  <button type="button" role="tab" class="tab" id="ns-tab-project" aria-selected="false" tabindex="-1">…branch… Project</button>
  <button type="button" role="tab" class="tab" id="ns-tab-local" aria-selected="false" tabindex="-1">…folder… This Computer</button>
  <button type="button" role="tab" class="tab tab-active" id="ns-tab-remote" aria-selected="true" tabindex="0">…terminal… Remote</button>
</div>
<div class="stack" role="tabpanel" id="ns-tabpanel" aria-labelledby="ns-tab-remote">
  <div class="field">
    <span class="field-label" id="ns-targets">Target</span>
    <ul class="list folder-list" role="listbox" aria-labelledby="ns-targets">
      <li class="list-row list-row-interactive" role="option" tabindex="0" aria-selected="true" title="192.0.2.10 · ssh">
        …terminal… <span class="list-title truncate">acme prod</span>
        <span class="folder-picker-link truncate">192.0.2.10</span>
        <span class="chip chip-success"><i class="chip-dot"></i>Reachable</span>  <!-- chip-error "Offline" / plain "Not checked" -->
      </li>
    </ul>
  </div>
  <div class="field">
    <label class="field-label" for="ns-rcwd">Folder on acme prod</label>
    <button type="button" class="input input-mono folder-field" id="ns-rcwd" aria-expanded="false" aria-controls="ns-picker"
            aria-describedby="ns-rcwd-hint ns-cwd-error">
      <span class="folder-field-value truncate">/home/deploy/acme-site</span> …chevron-down…
    </button>
    <span class="field-hint" id="ns-rcwd-hint">pi's tools run in this folder on 192.0.2.10. Its transcript stays here.</span>
    <span class="field-error" id="ns-cwd-error"></span>
  </div>
  <!-- open: the same .folder-picker, browsing the target -->
  <div class="field">
    <span class="field-label" id="ns-rrecent">Recent remote folders</span>
    <ul class="list folder-list" role="listbox" aria-labelledby="ns-rrecent">
      <li class="list-row list-row-interactive" role="option" tabindex="0" title="acme-prod:/home/deploy/acme-site">
        …terminal… <span class="list-title truncate">/home/deploy/acme-site</span> <span class="folder-picker-link">acme prod</span>
      </li>
    </ul>
  </div>
  <div class="field">
    <span class="field-hint" id="ns-connect-hint">A new host? An agent asks for its address, checks it answers, and adds it to your targets.</span>
    <div><button type="button" class="button" aria-describedby="ns-connect-hint">…plus… Connect a New Target…</button></div>
  </div>
</div>
```

- **Targets.** `GET /api/targets`, fetched the first time the Remote tab shows. Each row shows the
  `label` (else the name), the `host` (else the `kind`) as a muted caption, and the server's last
  probe as a chip: `ok` → success "Reachable", `error`/`offline` → error "Offline" (its `error` in
  `title`), anything else → plain "Checking…". The server answers within 4 s and reports a probe
  still running as `unknown`, so the dialog asks again every 6 s, three times at most, then says
  "Not checked". While loading: "Loading targets…" as a hint. The
  wait is capped at 10 s, then the error below shows instead. A failed read shows `.field-error`
  "Couldn't read the targets. {message}". None configured: the hint "No targets yet. They live in
  `~/.pi/agent/targets.json`, and the connection agent can write one for you." The Connect button
  is there in every one of these states.
- **An offline target stays pickable.** The probe is a cached guess, and the host may be back. Its
  Folder hint says so instead: "The last check couldn't reach {target}: {error}. Browsing tries
  again." Browsing then says what happened, never an empty list.
- **Picking a target** clears the folder. The Folder field reads "Choose a folder on {target}"
  until one is chosen, and Create Session stays `aria-disabled` until both are.
- **Browsing** reuses the picker with these differences: `GET /api/targets/:name/folders?path=`
  lists the target's subfolders (no path: the folder the target is set to start in). Crumbs
  always start at `/`, since the target's `$HOME` isn't ours, and **no remote path is ever shown
  with `~`**. The Home button reads **Start** and opens the target's start folder. Recent lists
  this target's recent folders. The client gives up after 20 s ("Couldn't reach {target}. No answer
  within 20s."), so "Asking {target} for its folders…" always ends. The server's own wait is 15 s,
  longer for a target that declares a slow connect (§app.new-session-dialog/slow-targets).
- **Recent remote folders.** No endpoint of their own. A remote session's local cwd is a
  placeholder that mirrors the remote folder, `~/.pi/agent/sova/targets/<target>/<remote path>`,
  so the recents from `GET /api/cwds` already hold them. The Remote tab lists those (up to 20,
  newest first, the remote path with the target beside it, hidden ones dropped unless Show hidden
  folders is on), and This Computer's recents leave them out. Its header carries the same checkbox
  and the same caption. Click or Enter/Space picks target and folder at once, and double-click
  also submits.
- **Submitting** posts `{target, remoteCwd}` instead of `{cwd}`. Errors behave as on This Computer.
- **Connect a New Target…** posts `POST /api/sessions/connect` and hands the returned session over
  like a created one: the dialog closes, the new chat opens, and the composer takes focus. While
  pending it reads "Starting…" and is `aria-disabled` (Create Session too). A failure shows a
  `.banner.banner-error` at the top of the panel: "Couldn't start the connection agent. {message}"
  and the dialog stays.

**Picker states, remote** (the local table below otherwise applies):

| State | Note |
|---|---|
| Loading | Asking {target} for its folders… |
| 403 | Sova can't read this folder on {target}. Pick another one. |
| 404 | This folder doesn't exist on {target}. Pick another one. |
| 400, 502 (unreachable, or no such folder: the message says which) | Couldn't list this folder on {target}. {server message} |
| Client timeout (20 s), server gone | Couldn't reach {target}. {message} |
| Recent, none yet | No recent folders on {target} yet. |

**Picker states** (in `.folder-picker-note`, `aria-live="polite"`; empty when there's nothing to
say):

| State | Note |
|---|---|
| Loading | Loading folders… (the list is `aria-busy`) |
| No subfolders | No subfolders in {name}. You can still start the session here. |
| Filter matches nothing | 0 of {n} match “{filter}”. |
| Over 500 | Showing the first 500 folders, A to Z. Filter to narrow them. |
| 403 | Sova can't read this folder. Pick another one. |
| 404 (e.g. a deleted prefill) | This folder doesn't exist. Pick another one. |
| Other failure | Couldn't list this folder. {server message} |
| Recent, none yet | No recent folders yet. Sessions you start add theirs here. |
| Recent, every folder hidden | 1 hidden folder is not listed. / {n} hidden folders are not listed. |

**Keyboard** (on the panel or in the filter; both carry `aria-activedescendant` for the
listbox):

| Key | Does |
|---|---|
| ↓ / ↑ | Next / previous folder (stops at the ends) |
| Home / End | First / last folder (with an empty list they move the caret) |
| Enter | Open the active folder; with no rows, close the picker |
| Backspace, ← | Up one folder, only while the filter is empty |
| Esc | Close the picker (the dialog stays) |
| Typing | On the panel: moves into the filter with that character (Backspace there edits a non-empty filter) |
| Tab / Shift+Tab | Cycle through the crumbs, Home, Recent, the filter, Show hidden folders, and Use This Folder (Shift+Tab from the panel wraps to Use This Folder) |

**Accessibility.**

- The listbox is `role="listbox"` driven from a `role="combobox"` filter, not a `tree`. You see
  one level at a time and move between levels by opening folders, which is a list with
  navigation. A tree would claim expandable nodes and ← / → semantics that this doesn't have.
- The active option is `aria-selected="true"` (selection follows focus) and scrolls into view.
- The breadcrumb is `<nav aria-label="Path">` with the current folder as
  `aria-current="location"` and not a button.
- The field is a `<button>` labelled by the `<label for>` and described by the hint and error.
- Every control is at least 44px: crumbs (`--tap-min` wide and tall), Home, Recent, the rows,
  the checkbox rows (the picker foot and each recent list's header), and Use This Folder.

**Tokens.** Modal `--color-surface`, `--r-xl`, `--shadow-3`, border `--color-border`, and scrim
`--scrim`. Title `--fs-heading-m`. Field: `.input` with `--font-mono`. Picker `--color-sunken`,
`--r-lg`, `--color-border`, padding `--space-3`, gap `--space-2`. Crumbs `--font-mono` /
`--fs-mono` in `--color-accent` (links), with the current one `--color-ink` `--fw-semibold` and
`/` separators in `--color-ink-muted`. Lists `--color-bg` with `--r-md`, rows `--row-height` in
`--font-mono`, and the active or selected row `--color-accent-tint`. Note `--fs-caption` in
`--color-ink-2`. "link" `--fs-caption` in `--color-ink-muted`.

### Project

The **Project** tab starts a coding session that belongs to a project
(§app.project-overseer/new-coding-session, its `worktree: "later"` start): it runs in the project
root, and the worktree it later makes with its own `worktree` tool becomes its row's
(§app.project-overseer/coding-worktrees). It is for work not named yet: the conversation names the
branch, so the tab asks for nothing that names anything.

```html
<div class="stack" role="tabpanel" id="ns-tabpanel" aria-labelledby="ns-tab-project">
  <div class="field">
    <span class="field-label" id="ns-projects">Project</span>
    <ul class="list folder-list" role="listbox" aria-labelledby="ns-projects" aria-describedby="ns-project-hint ns-project-error">
      <li class="list-row list-row-interactive" role="option" tabindex="0" aria-selected="true" title="/home/user/webapps/acme">
        …branch… <span class="list-title truncate">acme</span>
        <span class="folder-picker-link truncate">~/webapps/acme</span>
        <span class="chip">Acme Corp</span>  <!-- an org's name, or "Standalone" -->
      </li>
    </ul>
    <span class="field-hint" id="ns-project-hint">pi starts in the project root. When it makes a worktree, the project tracks it.</span>
    <span class="field-error" id="ns-project-error"><!-- on error only --></span>
  </div>
</div>
```

- **The list.** `GET /api/projects`, fetched the first time this tab or This Computer shows: every project on this
  host that isn't archived, sorted by name (case-insensitive). Each row shows the name, the root
  (with `~`, muted mono) and a chip with its organization's name, or "Standalone" for a project in
  no organization. Click or Enter/Space selects one; double-click selects it and submits.
- **States.** While loading: the hint "Loading projects…". A failed read: `.field-error`
  "Couldn't read the projects. {message}". None: the hint "No projects on this host yet. Add one
  from Projects."
- **Preselected.** When the open session's folder (the prefill) is the root of a listed project or
  inside it, that project is selected (the deepest root wins); otherwise none is, and Create Session
  stays `aria-disabled` until one is. Preselecting chooses a row, never the opening tab.
- **Nothing else.** No Title, no model, thinking or mode picker, no prompt, and no line naming the
  model or mode: the session starts on the project's coding model and thinking, on this computer's
  default profile (§app.project-overseer/coding-mode), changed afterwards in the
  composer's menus. The one text is
  the field hint.
- **Submitting** posts `POST /api/projects/:pid/overseer/coding` with exactly `{worktree:
  "later"}`. Pending reads "Creating…", as on the other tabs. On success the dialog closes and the
  session opens with the composer focused (as **On success** above), and a toast says "Coding
  session started in the project root." When its mode couldn't be set (`modeNotSet`), the session
  still opens, and the toast says "Started, but its mode could not be set. Set it from the chat's
  mode menu before you send." instead.
- **Errors.** A 4xx (a 409 included: an archived project, a cap) shows the server's message as the
  `.field-error` under the list, and focus moves to the list; the dialog stays with the choice
  intact. Anything else shows the same banner as the other tabs.
- **Mesh.** Projects are this host's: the tab is offered only while the Host is the host serving
  the page (§mesh.remote-sessions/host-picker). Choosing another host drops the tab from the strip,
  and when Project was shown the dialog moves to This Computer.


## §app.new-session-dialog/extension-tab — An extension's tab

An extension that names `new-session` among its screens (§app.extensions/new-session-tab) may add one tab
of its own to the strip, after Remote. Sova asks each such running extension once per opening of the
dialog, except one the person hid in New Session or Sova muted there (§app.extensions/new-session-tab);
one that answers nothing, too late or wrongly has no tab this time. Each tab appears as soon as its
extension answers, after the extension tabs already shown, so a late answer never reorders the strip
under the person; the arrow keys and focus follow the tabs themselves, never their positions. The tab
shows the extension's label and icon (one Sova doesn't have draws the extension's own, else `sliders`)
on every Host.

```html
<button type="button" role="tab" class="tab tab-active" id="ns-tab-ext-acme" aria-selected="true">…building… Office Box</button>
<div class="stack" role="tabpanel" id="ns-tabpanel" aria-labelledby="ns-tab-ext-acme">
  <iframe class="ns-ext-frame" src="/ext/acme/#/new-session" title="Office Box" style="height: 240px"></iframe>
  <span class="field-error"><!-- Sova's own error for this tab's last start, else empty --></span>
</div>
```

- **The panel is the extension's own page**, `/ext/<id>/#/<route>`, same origin and not sandboxed, with
  its page's trust (§app.extensions/trust). It loads the first time the tab is chosen and stays loaded
  until the dialog closes, so switching away and back keeps what it showed and what was typed. It starts 240 px tall and takes the height it asks for,
  never less than 120 px nor more than 60% of the window's height, scrolling inside beyond that; a
  height it asks for while another tab is shown is ignored, and it keeps the last one.
- **A tab that names a host**, this computer's own id included. Choosing it sets the Host to that host
  (§mesh.remote-sessions/host-picker) and holds it there while the tab is chosen: the Host field is
  disabled and its hint adds "{tab} works on {host}." Choosing one of Sova's own tabs gives back the
  Host the extension's tab took (and that Host's tabs), in one click, unless the person picked a Host by
  hand meanwhile, even after passing through another extension's tab. A tab whose host
  isn't linked, or can't take a session now, stays in the strip disabled (`aria-disabled`, passed over
  by the arrow keys), its reason (Host's, or with the mesh off "{host} isn't linked to this computer.")
  a hint line under the strip, "{tab}: {reason}", the tab's `aria-describedby`. A tab that names no host works on whatever Host is chosen. The Project tab's
  rule is unchanged.
- **Sova's own main button serves the tab.** While the tab is chosen, the button reads what the tab last
  set (at most 24 characters; "Create Session" until it sets one), and is enabled, or busy, as the tab
  says; it starts `aria-disabled`. A press (or Enter in Sova's part of the dialog) is passed to the tab,
  which does its own steps. **Create Scratch Session** is not in the foot while an extension's tab is
  chosen. Cancel, Esc and the scrim close the dialog whatever the tab is doing, except while this
  dialog is creating or opening a session (on any of its tabs), when they do nothing; Esc pressed
  inside the tab's page closes it too, unless that page handles the key itself (`preventDefault`).
- **Creating the session.** When the tab asks, Sova creates the session on the host it names (when it
  names none: the host the tab itself works on, even while another tab and another Host are shown; for a
  tab that names no host, the dialog's Host) in a folder there, or on one of that host's targets in a
  folder on it, as This Computer and Remote do (`POST /api/sessions` `{cwd}` or `{target, remoteCwd}`,
  through that host for a peer), sending nothing else: no title, model or prompt.
  While it runs the tab's main button reads "Creating…" (`aria-busy`); on another tab the main button
  is `aria-disabled` and the foot says "{tab} is creating a session…".
- **Opening it.** On success Sova tells the tab, which may do what it needs (tell its own backend, say)
  and then acknowledges (§app.extensions/new-session-tab). Until it does, at most 2 s, the dialog stays
  open and the tab's main button reads "Opening…" (`aria-busy`); then, acknowledged or not, it opens the
  session as **On success** says: the dialog closes, the session opens, the composer takes focus.
- **A failure** is told to the tab and shown under that tab's own panel as `.field-error` with the
  server's message, and the dialog stays with the tab's own state intact. The error belongs to the tab
  whose start failed: it never shows under another tab, and stays through tab switches until that
  tab's next start. A request with bad fields is answered as a failure too, never left unanswered.
- **One start at a time in the whole page.** The dialog's tabs, an extension's page, the dialog's own
  Create Session, Connect and Create Scratch Session, `/new` in a chat
  (§chat.slash-commands/in-the-thread) and a playbook picked into a new chat
  (§app.session-list/scratch) share one: while one is creating or opening a session, a start asked by
  a tab or a page is answered "busy" (a tab's shows "Another session is still starting. Try again once
  it opens." under its panel); the dialog's main button, Connect, Create Scratch
  Session and Host are `aria-disabled`, and when the start runs elsewhere (an extension's page) the
  foot says "Another session is still starting."; the other starts fail with their own failure toast,
  whose reason is "Another session is still starting. Try again once it opens."
- **Opened on the tab.** The extension's own page can open New Session on its tab
  (§app.extensions/new-session-tab); the dialog then opens as it always opens and moves to the tab,
  its host chosen, when the extension's answer offers one this time and the tab can be chosen; once
  the person has pressed a key or the pointer in the dialog, or while a start runs, it stays put. While the dialog is already open, the request
  changes nothing.

## §app.new-session-dialog/slow-targets — Slow-to-connect targets

A target whose host is slow to reach cold (one behind AWS SSM with an EC2 Instance Connect key push
takes 10-30 s) can say so in `targets.json` with `connectTimeoutS`, an integer from 1 to 300 seconds,
on the entry that carries the `ssh` block; an entry reached `via` another takes the value of the
ssh-bearing target of its chain. Any other value makes the entry invalid, listed with the reason
"connectTimeoutS must be an integer 1-300".

- **Set.** ssh's `ConnectTimeout` is that many seconds, unless the entry's own `ssh.options` sets
  `ConnectTimeout`, which ssh takes first and the timers then follow. The server's reachability
  probe, the Remote tab's folder listing and every other command the server runs on that target
  wait the connect time plus 10 s, never less than the 15 s they wait otherwise; an offline result
  says "No answer within {N}s" with that bound. A remote session on it gives its startup check the
  connect time plus 10 s (never under 20 s) and its fast channel the connect time plus 5 s (never
  under 15 s).
- **Unset.** Nothing changes: ssh gets `ConnectTimeout=10`, and the server waits 15 s, the startup
  check 20 s and the channel 15 s, exactly as before the field existed, including for an entry that
  sets `ConnectTimeout` in its `ssh.options` alone.
- **Older readers.** The field is additive: a Sova or remote extension that predates it ignores it
  as an unknown key and keeps the entry valid.
- The dialog's own 20 s wait for a folder listing is unchanged: on a cold slow host it can give up
  first, and the server's run carries on, leaving the ssh connection warm for the next try.
