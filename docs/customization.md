# Make Sova yours

[← Sova](../README.md)

## Themes and type

Choose a built-in theme in **Settings → Themes**, or save a JSON file in
`~/.pi/agent/sova/themes/`. While the Themes tab is open, the picker refreshes every 2 seconds—no
rebuild or restart.

Pick one dark theme and one light theme (the Dark list comes first, then the Light list), then set
**Appearance** to Light, Dark, or Auto. Auto shows your light theme while your system is set to
light and your dark theme while it's dark, switching the moment the system does; Sova starts in
Dark. A pick in the list that's showing applies at once; the other list's pick shows when its mode
does. The choice is remembered in this browser, and other Sova tabs open in it follow a change at
once. The same holds for the font and text size picks under Typography: each is remembered in this
browser, a change in one tab never erases a pick made in another, and every open tab follows it.

For example, save this as `desk-lamp.json`:

```json
{
  "$schema": "sova-theme/v1",
  "name": "Desk Lamp",
  "extends": "dark",
  "vars": { "amber": "#ffb454" },
  "colors": {
    "accent": "$amber",
    "accent-hover": "#ffc46e",
    "accent-tint": "#3a2f1c"
  }
}
```

Use `extends: "dark"` or `"light"`; omitted values come from that base. `vars` defines reusable
values, referenced as `"$name"`. See the [built-in themes](../themes/) for examples and
[shared/theme.ts](../shared/theme.ts) for supported color and typography keys.

Optional `typography` values can select font stacks already available on the machine displaying
the app; a theme does not bundle font files. Invalid values appear with an error in the picker
rather than being applied.

A custom theme with the same id as a built-in replaces it. If a theme becomes unreadable, fix or
remove its file and reopen Settings → Themes; only the list that wore it goes back to its built-in
(Dark or Light), and the other list keeps its pick. If a theme leaves the page unreadable, open Sova
with `?theme=default` on its address (for example `http://127.0.0.1:4800/?theme=default`): it goes
back to the starting setup, Dark mode with the built-in Dark and Light themes, the theme's own fonts
and Medium text size, and Sova removes the parameter from the address. By hand, remove
`sova:theme` (the mode and both picks), `sova:typography` and `sova:text-size` from this site's local
storage, then reload.

## Model choices

**Settings → Models** controls which providers and models are enabled, and which may be assigned
to subagents. Disabling a model prevents its use in Sova; it does not silently substitute another
model in an existing chat. Select an enabled model to continue.

The policy is saved in `~/.pi/agent/model-policy.json`. The optional
[model-policy extension](../pi-config/extensions/model-policy/README.md) enforces the same global
restrictions in the terminal. Model favorites are read from the command palette's
`~/.pi/agent/model-favorites.json`.

Each model's **Instructions** button opens two texts of your own for that model: **Main chat**, added to
what your own chats on it are told, and **Subagents**, added to what its workers are told. An open chat
takes a change at its next turn. They are saved in `~/.pi/agent/sova/model-instructions.json`.

## Offers: button cards for your project's chats

A project can give its chats a few named **offers**: button cards the agent shows under its reply,
so you answer "merge it" or "go on" with a click. Declare them in `.sova/offers.json` on the
project's main checkout (a branch's own copy is never read, so a branch can't give itself offers):

```json
{ "version": 1, "offers": { "merge": {
  "when": "The branch's work is finished, committed and its checks passed.",
  "why": "Saves typing 'merge it'.",
  "onlyIf": ["branch-ready", "no-open-alignment"],
  "repeat": "once-per-commit",
  "title": "Merge {branch} into {base}?",
  "buttons": [
    { "label": "Merge", "about": "Lands this branch.", "run": "project.worktree.merge" },
    { "label": "Not yet", "about": "Keep working on this branch.", "send": "Not yet, keep going." } ] } } }
```

- **The agent picks an offer by name**, with at most a one-sentence note; it never writes a button.
  It learns each offer only from its `when`, `why` and the buttons' `about` lines. Only ordinary chats
  get the `offer` tool (pi and Claude Code alike), never workers or the overseers, and only in a
  project whose file has an offer the agent may show; every other chat's tools are unchanged.
- **Buttons** either `send` a message as you (`{branch}`, `{base}`, `{commit}`, `{project}` are
  filled in) or `run` one of Sova's own actions on the session's branch (today only
  `project.worktree.merge`, for a coding session a project's overseer tracks; with a merge queue set up
  it approves the branch's head in the queue, like **Land**, and otherwise merges it). A file with any run
  button needs your approval on the project page (Settings tab, **Offers**): **Approve Run Buttons**.
  Changing a run button asks again.
- **Limits**: at most 8 offers and 4 buttons each; `onlyIf` takes `branch-ready`,
  `waiting-for-ok`, `tree-clean`, `no-open-alignment` and `specs-promoted` (an offer that doesn't name
  `no-open-alignment` shows beside an open alignment question); `repeat` is
  `once-per-commit` (the default), `once-per-reply` or `once-per-session`. `"disabled": true` turns
  one off; `"shownBy": "another-chat"` keeps it for another chat to show
  (`node scripts/sova.mjs run session.offers.show --session <path> --offer <name> --from <its own session>`). A
  broken offer is listed with its reason on the project page and never hides the others.
- **The file is the only switch.** Sova reads it again at every show and click, so removing an
  offer stops it at once, in running chats too. A chat's tool keeps the offers it started with: new
  ones reach new chats. **Not Now** on a card hides that offer for the rest of that session.

## The Project Overseer sets up the project for you

The Project Overseer (Open Overseer on a project page) knows every setting of its project and can
change any of them for you: its own (Watch, what may happen without you, models, limits, the hold,
extra instructions, its memory), the project's name, and the project's files: services
(`.sova/project.json`), session profiles (`.sova/profiles/`), playbooks and their schedules, project
modes (`.sova/minor-modes/`) and offers (`.sova/offers.json`). Ask it in plain words ("add an offer
that asks to carry on", "let the Reviewer profile read other sessions").

- **What narrows it applies at once.** Turning a power off, lowering a limit or picking a model
  applies in your turn, with **Undo** on its card and in the Settings history.
- **Everything else waits for your click.** A change that widens what can happen without you (a
  power on, a limit raised, the hold shortened, a profile, schedule, mode or offer that needs
  approval, the services file) and every change to the project's files waits on a **Settings change
  card**: each setting with its before and after, what approving it allows, and **Show File Changes**.
  **Apply and Approve** applies it, lands the file changes on the project folder's branch as one
  commit (settings files only, Sova's own project included) and records the approvals of exactly
  what the card showed. The overseer never approves anything itself, and on its own looks it only
  prepares cards.
- **Uncommitted settings edits** in the project folder show as one card too: **Land** commits them,
  **Discard Edits** puts them back.
- **The Settings tab** lists every project setting under **All settings**, with its state and where
  it is changed or approved, the cards waiting, and the **Settings history** with **Undo**. From a
  script: `node scripts/sova.mjs run project.settings.get --pid <id>`, `project.settings.history`,
  `project.settings.undo`, `project.settings.propose.withdraw` and `project.overseer.settings.set`;
  applying a card is yours, on the page.

## Optional extensions

Parallel web sessions, shared prompts, branching, and transcript browsing are Sova features.
Worker teams, terminal presence, and remote tool execution require the corresponding pi extensions.
The Sova installer does **not** activate the bundled configuration.

| Extension | What it adds |
| --- | --- |
| [sessions](../pi-config/extensions/sessions/README.md) | Terminal presence and live worker counts |
| [subagents](../pi-config/extensions/subagents/README.md) | Background workers and coordinated teams, visible with their transcripts |
| [remote](../pi-config/extensions/remote/README.md) | Tool execution on your SSH, AWS SSM, Docker, or Incus targets |
| [usage-status](../pi-config/extensions/usage-status/) | Subscription and spend meters |
| [mode](../pi-config/extensions/mode/README.md) | Per-session modes in the composer (no pi extension: the texts and rules Sova's own engine runs) |
| [explain](../pi-config/extensions/explain/README.md) | Saved HTML explanations browsable from Sova |
| [topic-outline](../pi-config/extensions/topic-outline/README.md) | Conversation chapters in the outline strip |

Read each extension's setup instructions and dependencies before enabling it. Remote sessions
require your own reachable targets and credentials; configure `~/.pi/agent/targets.json` as
described in the remote guide. Tools run on the target, not through a local filesystem mount.

The [pi-config bundle](../pi-config/README.md) can install the complete setup, but it is **not a
prerequisite for Sova**. Its `install.sh` links configuration and extensions into your agent
directory, replacing existing symlinks and backing up regular files. Review it and back up your
configuration before opting in. For the default Sova installation, the script is at
`~/.local/share/sova/pi-config/install.sh`; do not run it merely to launch the web app.

## Sova extensions

A Sova extension is something of your own that you add to Sova from a folder on this computer: a card on
the landing page, a page at `#/ext/<id>` beside the sessions list, a program that runs on this machine, and
what it adds to Sova's screens and chats. All but the card are optional. It is no pi extension (the ones
under **Optional extensions**) and loads no code into the agent. What it can add for one is a mode with
instructions and tools, cards and drawings, and a say before a file is edited.

The parts, in this order:

- **Set up:** the folder and its description, the list Sova keeps, keeping people's work safe, who is asking, your
  program's key, its commands and what the Overseer may run, and what it may say in a chat.
- **Show things:** cards and drawings, places on Sova's screens, tabs, what to do when you need the user, the top of the session list, and
  your own page.
- **Take part in the work:** a mode, a say before an edit, a word on a finished branch, a check at landing, and checks by a
  model.
- **Know more:** reading chats, who started and typed what, linked computers and their logins.
- **Hand it over:** the readiness check, and moving it into Sova.

### Adding one from a folder (extension contract v1.20)

Choose the folder in **Settings → Extensions → Add Extension**. Sova points at the folder and never copies,
moves, changes or deletes it. A folder is an extension when it holds `sova-extension.json` at its root:

```json
{ "version": 1, "id": "notes", "title": "Notes", "description": "Scratch notes per project", "icon": "file",
  "needsContract": "1.20",
  "page": "dist",
  "backend": { "run": ["node", "backend/server.mjs"], "folder": "backend" },
  "commands": [], "screens": [], "cards": [], "drawings": [] }
```

Everything the file may hold. A key Sova doesn't know is refused, and the whole extension with it, so an extension
that uses a newer key says so in `needsContract`: the last column is the lowest number it may name.

| Key | What it is | `needsContract` at least |
| --- | --- | --- |
| `version`, `id`, `title`, `needsContract` | Required. `version` is `1`; `needsContract` is the rules it needs, a string `"<major>.<minor>"` | `1.20` |
| `description`, `icon` | As in an entry (**The list Sova keeps**) | `1.20` |
| `page` | A folder holding its `index.html`; an entry's `dist` | `1.20` |
| `backend` | `run`, the program as words, never a shell line, started in the extension's own folder, so it names its file from there, as above; `folder`, the program's own code (with none, the whole extension folder) | `1.20` |
| `commands` | **Commands of its own**; some are rows in menus or the Overseer's | `1.20` |
| `screens` | The places it adds to: **Places on Sova's screens** | `1.20` |
| `cards`, `drawings` | **Cards and drawings in chats** | `1.20` |
| `reads` | `["chats"]`: **Reading your chats** | `1.21` |
| `records` | `["senders"]`: **Who started a chat and who typed each message** | `1.22` |
| `modes` | Folders, each a minor mode: **Bringing a mode** | `1.30` |
| `asks` | `edit`: **Being asked before something happens**; `ready`: **Reporting on a finished branch** | `1.32`; Sova asks `ready` from `1.34` on |

- **Which number to name.** The lowest one with everything the extension is no use without. An older Sova refuses a *key* it doesn't
  know, but only leaves out a *place*, a menu or a moment it doesn't know, and runs the rest. So a new place alone
  is no reason to raise the number. `GET /api/commands` says at run time what a Sova has:
  `server.extensionContract`.
- `page`, `backend.folder` and `modes` stay inside the folder,
  and none may lie in `.git`, `node_modules`, `.worktrees` or `.agent`, anywhere, or in `data` or `logs` directly
  in the extension's folder: approval skips those.
- **Nothing runs until you press Install and Turn On**, after a review of the exact program, what its page and
  key can do, and what it adds. **It runs as you, with no sandbox.** No restart is needed. Its page, chips and
  commands work everywhere at once; its cards reach new chats, and open chats keep what they started with.
- **Approval is per version:** the entry, the description file, the page folder and the program folder, or the
  whole extension folder when it brings a mode, every
  file by its bytes, skipping those same folders (`.git`, `node_modules`, `.worktrees`, `.agent`, the top `data` and
  `logs`) and files ending `.log`. **So code your program or a mode loads from `node_modules` isn't covered by the
  approval,** but for what lies in a mode's own folder, where every file counts. Libraries, and what is written in the top
  `data/` and `logs/`, so never ask again; but it stays behind in a move, so keep nothing there (**Keep people's work
  safe**). A file its program writes anywhere else in what counts, say `./state.json`, is a code change like any other. When its code changes, within about 3 s the row reads **Changed** and names the file: its page and its views stop, its
  program goes on with the old code and won't start again until you approve. When a file changed
  before the program first answered its health check with a 2xx, the row says it may already be running the changed
  code; Sova doesn't stop it. When one changes while **Approve** stops the old program (a pid file it removes, say),
  the new one isn't started, and the row says so and names the file.
  While you build one, development mode
  skips this ([below](#developing-one)).
- **Only your own page** adds, approves, turns on, turns off and removes. A chat, a script, an extension's key and
  another computer are refused and told where to click. A request whose `Referer` is under `/ext/` is refused too,
  but that stops accidents, not a hostile page: a page you installed can do what you can.
- **Its program** starts in the extension's folder with a small environment and no Sova token, plus `PORT` (listen on
  `127.0.0.1` there), `SOVA_URL`, `SOVA_EXTENSION_ID`, `SOVA_EXTENSION_KEY_FILE` and `SOVA_EXTENSION_DATA_DIR`,
  its folder for what it keeps. It must answer `GET /api/health`. Bare `node` runs under Sova's own runtime if
  this computer has no other. Sova restarts it after a crash, at most 5 starts in 60 s. If it stops while Sova
  isn't running, it comes back when Sova starts.
- **Sova restarts a running program when what it was started with changes:** its folder, its command, or the
  port, address, key file, data folder or chats folder Sova hands it. Sova checks at each start and every few
  seconds, within the same 5 starts in 60 s, and never restarts one that reads Changed, one you stopped or one
  that is off. A new runtime on `PATH` alone restarts nothing. Files replaced inside the same folder aren't a new
  folder or command: with approvals they read Changed and **Approve** restarts it; with a list named by
  `SOVA_EXTENSIONS_FILE`, press **Restart Program**. The first time a Sova with this check starts, each program
  already running restarts once, since Sova has no note yet of what started it.
- **Stopping Sova for good leaves an extension's program running; it stops when you stop it or Turn It Off.**
- **Turn Off** stops its program and refuses its key at once, and keeps its place, data and approval. **Remove**
  does that too, forgets its approval and card trust, and closes its open cards. Your folder stays, and so does its
  data, `<state root>/extension-data/<id>`, unless you tick **Also delete its data**.
- **An older Sova ignores `off`: after a downgrade it serves an off entry that has a `dist` and an `api`.** It also
  drops an entry with no `dist` or no `api`, on that computer's list and from what a peer shares.

### Developing one

Approving every edit gets in the way while you build. **Development mode** is a switch per extension: you approve
once, and from then on edits to its folder go live with no trip to Settings.

**Turn it on** with **Turn on development mode** in the review, at Install and Turn On or at Approve, or later with
the **Development mode** switch on its row in **Settings → Extensions**. Only your own click there turns it on or
off. The switch turns it on only while the extension is on as you approved it; the tick counts for one that is turned
off too, and applies once you turn it on. A **Development** chip on the row,
the extension's page and its home card shows that it is on.

**What you give up.** Every edit applies silently, new requests included: another program to run, commands, cards,
places on Sova's screens, reading your chats, refusing agents' edits and seeing who edits which file. Modes you approved
change too, their instructions to the agent included; one you haven't approved still asks. Sova can't tell who wrote a
file, so anything that can write the folder (any chat or worker, a git pull, any program) can change what runs as you,
with no sandbox. That includes a chat whose own sandbox is on. Turn it on only for a folder you would trust that way, and
off when you're done.

**What changes when:**

| You edit | It shows |
| --- | --- |
| The page | In open pages at the next reload: each refreshes at the same address inside it (**Keep your place**, below), one in a background tab when you look at it again. A page you open meanwhile already has the edit |
| The program, or the command that runs it | At the next reload, which restarts it. Until then the old code runs; if it stops first, it stays stopped and the row says it's waiting for a reload. One that exits before it ever answers isn't started again by itself |
| What it adds: commands, places, `reads` | Within about 3 seconds, once the description can be used. The program gets the chats folder, or loses it, at the next reload |
| A card's or drawing's view | Within about a second, in chats already open |
| A new card or drawing type | In new chats only |
| A mode you had approved: its instructions, tools, commands or hooks | A chat that has it on follows at its next turn, once Sova has taken the edit, within about 3 seconds. A mode you haven't approved yet still asks when it is turned on |
| Its New Session tab | The next time New Session opens |
| Its tab in the session pane | At the next reload, name and page, in a pane already open; the page of one out of sight when you look at it again |

A place Sova stopped asking after three bad answers is asked again at each reload.

**Reloading.** An agent reloads with `extension_dev`, a tool Sova gives a chat (a worker too) that works in the
extension's folder, in one inside it or in one around it, or tracks such a worktree. `reload` takes the files as they
are, restarts the program if its code or command changed, refreshes open pages, and answers with the program's
state, anything wrong with the description and the program's log since its last start. `status` and `log` only read;
`log` goes further back, with what came before the last start marked. Yourself, press **Reload
Extension** on the extension's page: it restarts the program and refreshes the page. Neither starts a program you
stopped or an extension you turned off; press **Start** or **Turn On** in Settings for that, which runs the files as
they are too. An agent's reload always starts a program whose code or command changed since
its last start; unchanged code keeps to 5 starts in 60 seconds.

**Keep your place in the page.** A refresh loads the page again and keeps only its address, the hash. Keep the tab or
view in `location.hash`, as `#/<view>`, read it when the page loads and on `hashchange`, and post `sova:route`
(further down this page) so Sova's address follows. Keep what is half typed in `sessionStorage`, under a name that starts with your extension's id:
Sova and every extension share that storage. Anything else in the page starts afresh.

**Looking at it.** `node <sova folder>/scripts/look.mjs "<Sova's address>/#/ext/<id>" page.png` saves a picture of the page
with this computer's Chromium or Chrome, and no sign-in. A width and height follow the picture's name (`390 844` for a phone),
`#/ext/<id>/<view>` opens one view of a page that keeps it in its hash, and `--click <css selector>` first clicks
one thing in the extension's own page. The `extension_dev` tool points agents to it.

**Keep the page and the program in separate folders,** as in the example above: `"page": "dist"` and
`"backend": { …, "folder": "backend" }`. Then an agent's reload after an edit to the page alone leaves the program
running, with whatever it holds in memory. With no `backend.folder`, every file in the extension's folder counts as the
program's, a README too, but for the description, the page's folder and what approval skips. The page's files
count too when both name the same folder, or when the command names a file in the page's folder. A program that
only imports a file from there isn't restarted when that file changes, and nothing says it waits: keep shared code out
of the page's folder, or have the agent pass `restart: true`, or press **Reload Extension**.

**A broken description** (bad JSON, or a `page` that isn't built yet) breaks nothing: the last good one stays on,
the row and the page say why, and it is used again by itself once fixed. A reload meanwhile restarts nothing and
answers with the reason. An edit that changes the `id` is refused the same way. A page opened while its
files are missing, in the middle of a build, says it has no page to show yet, and shows it by itself once they are there.

**How it ends.** It stays on until you switch it off, press Remove or choose another folder. It never turns itself
off: Turn Off and a restart of Sova keep it. Once it is off, the last version stays approved and the next edit
reads **Changed**. If edits to the program were still waiting, switching it off starts the
program on them, unless you had stopped it.

**On this computer only.** It is never copied to your other computers. While it is on, **Let {name} link computers
without asking** is off, and it stays off afterwards until you turn it on again. A server started with `SOVA_EXTENSIONS_FILE` doesn't offer it.

### The list Sova keeps

Adding, approving and turning off all write one entry in `~/.pi/agent/sova/extensions.json` (set `SOVA_EXTENSIONS_FILE` to use another
file). Sova reads it on every request. You can still edit it by hand, but what is added or edited outside the
screen reads **Waiting for You** and runs nothing until you approve it. Entries already there when you first start
this version are approved once as they stand. A server started with `SOVA_EXTENSIONS_FILE` counts its entries as
approved, and they never read Changed: its own environment named that file, and test copies use it. On such a
server, point an entry at a new folder or command and its running program restarts within seconds. An entry with a
`dist` and an `api` is the shape a hand-written one has, where you run the backend yourself:

```json
{
  "version": 1,
  "extensions": [
    {
      "id": "notes",
      "title": "Notes",
      "description": "Scratch notes per project",
      "icon": "file",
      "dist": "/home/you/notes-ext/dist",
      "api": "http://127.0.0.1:4840"
    }
  ]
}
```

- `id`: letters, digits, `.`, `_` and `-`; it appears in URLs. `title` is the card title (the
  id if omitted, or if it isn't one line of at most 80 characters with no control characters:
  Sova logs that and uses the id), `description` its body, `icon` one of Sova's icon names in `public/icons/`.
- `dist`: an absolute folder. Sova serves it at `/ext/<id>/`. A path without a file extension
  falls back to `index.html`, so client-side routes work.
- `api`: the backend, `http://` or `https://` on `127.0.0.1` or `localhost` with an explicit port and an optional
  path prefix, without a trailing slash. `/ext/<id>/api/*` is proxied to `<api>/api/*` and
  `/ext/<id>/ws/*` (WebSockets) to `<api>/ws/*`. A backend that can't be reached answers
  `502 {"error":"extension down","id":"<id>"}`. A streamed response must send something at
  least every 60 seconds, or the connection may be cut.

An entry with a bad `id`, a relative `dist` or an `api` that isn't loopback is skipped, and the
server logs why. The card shows `Running` when `GET <api>/api/health` answers 2xx within 1.5 s
(checked at most every 10 s), and `Down` with the reason otherwise. A card for an extension that
is down still opens its page.

The UI is served from Sova's own origin, so it can call every Sova API (for example
`POST /api/sessions`) and read Sova's local storage, riding the browser's Sova cookie. Install
only extensions you trust.

Proxied requests carry `X-Sova-Origin`, the address the backend can use to call Sova back. They
never carry Sova's own credential or any extension's key: Sova's `sova_token_*` cookies,
`x-sova-token`, a chat's `x-sova-caller`, the Overseer's own `x-sova-overseer` and
`x-sova-overseer-card`, a card's `x-sova-card-sender` and `x-sova-card-run`, and an `Authorization`
holding Sova's token or an extension's key are dropped on the
way to the backend (other cookies and headers, the extension's own `Authorization` included, pass
through).

### Keep people's work safe

Your extension will be updated, moved to another folder, turned off and brought to another computer. Sova keeps its data
folder and its approval through that; the rest is yours. Do these from the first release.

**Its records.** Sova copies, changes and checks none of them for you.

- **Number their form.** Keep the number in the records (`PRAGMA user_version` in SQLite, a `version` field in a JSON file)
  and compare it with your program's own at each start.
- **Copy before you change it.** Make the copy with the database's own backup (`VACUUM INTO` in SQLite), never by copying an
  open database's file. Write it under a new name and rename it once whole. Then change the form in one transaction, so a
  step that fails leaves the records as they were.
- **Refuse newer ones.** Records with a higher number than yours were made by a newer version: open nothing, change
  nothing, say so on your page, and offer the copy if there is one. Keep answering `/api/health`, so that the page can say it.
- **One place for every write.** Only the program writes them. Your page, a mode's tool and a landing check ask the program,
  and none opens the file itself.

**A move or an update.**

- **Never change a name once released:** the extension's `id`, or a mode's, a tool's, a card's, a drawing's or a command's. Old chats
  and cards go on naming them. Under another `id` it is another extension, with none of its data.
- **Find your files from where you run.** `import.meta.url` in the program, `SOVA_MODE_DIR` in a mode's tool, and
  `SOVA_EXTENSION_DATA_DIR` for what you keep. Never write a full path, a port or Sova's address into the code or
  the records: `PORT` and `SOVA_URL` are handed over at each start.
- **Write nothing in your own folder.** It is approved code, so a file written there reads as a change. One in its top `data/` or
  `logs/` doesn't ask again, but stays behind in a move all the same. `SOVA_EXTENSION_DATA_DIR` is the one place for what you
  keep: not the user's home folder either, where removing you with your data leaves it.
- **Stop on `SIGTERM`** with what you were writing written. Sova stops the program so at an update, a move and Turn Off.
- **Start without Sova.** Your program may start before Sova answers, and outlives its restarts: try again later, never end.

### Who is asking (extension contract v1.31)

Every request and socket Sova passes to your backend carries one `x-sova-asker` header. Sova writes it
and drops whatever the caller sent under that name, so a caller can't choose it.

| Value | Who |
| --- | --- |
| `you` | The user's own browser: Sova's screens, and your page open in them |
| `chat:<session id>` | A chat's agent, the Overseer included |
| `helper:<session id>` | A chat's helper or team member |
| `ext:<extension id>` | An extension: by its key, from its page, or through a button or view of its card |
| `sova` | Sova itself, such as its health check |
| `script` | Anything else that got in: a terminal, a program, a linked computer, a project card's command |

```js
if (req.headers["x-sova-asker"] !== "you") return refuse("Only the user lowers this.");
```

- **It catches ordinary agents and mistakes.** Commands run with `sova` in a chat arrive as that chat.
- **It doesn't stop a program that sets out to pretend.** Any program under the user's account can read
  Sova's token and pose as the browser, or call your port directly and write the header itself. For a rule that
  must hold against that, keep the credentials somewhere else, such as a server with its own sign-in.
- **`you` means the browser, not a press.** Your page's own background requests say `you` too.
- **`script` is the safe reading.** Sova says it whenever it can't place a caller, for example a chat's call
  just after Sova restarts. Never treat it as the user.
- An older Sova doesn't write the header, and passes on one a caller made up. If a rule of yours rests on
  it, set `needsContract` to `1.31`.

### Your backend's key (extension contract v1.16)

Each installed extension has a key of its own, which its backend uses to call Sova back. Within a few
seconds of Sova reading your entry, the key is in
`~/.pi/agent/sova/extension-keys/<file>` (or under `$PI_CODING_AGENT_DIR/sova/`). Only your user can
read it. `<file>` is your id in lower case, `-`, the first 8 hex digits of the SHA-256 of your id as
written, and `.key`, so `notes` is `notes-` plus the first 8 hex of `sha256("notes")` plus `.key`:

```sh
id=notes; f="$(printf %s "$id" | tr A-Z a-z)-$(printf %s "$id" | sha256sum | cut -c1-8).key"
key=$(cat ~/.pi/agent/sova/extension-keys/"$f")   # macOS: shasum -a 256 for sha256sum
```

Send it as `x-sova-token: <key>`, as you would the token. `sova` from a Sova checkout takes it the
same way: `SOVA_TOKEN=$key node scripts/sova.mjs list` (or `run <id>`, or `watch`).

- It opens what the token opens, sockets included, behind the same host and cross-site checks. Your
  backend can run any of Sova's commands, keep `/ws/events` open to hear what happens (a rename, a
  turn that ends), and run its own `ext.<id>.*` actions. The only exception is `/api/auth/*`, which
  answers `403`: a key never pairs a device, reveals the token or unlocks a browser.
- It is never the user. Since extension contract v1.19 it is refused where it would count as them
  (**Speaking in a chat, and what a key can't do**), and what it says in a chat carries your name.
- Sova accepts it only in that header: never as a cookie and never as an `Authorization`.
- Every call your backend makes with it is recorded as `ext:<id>` in Sova's record of who ran what
  (`node scripts/sova.mjs run audit.list --caller ext:<id>`). `x-sova-caller` is ignored beside it.
- **Rotate** it by deleting the file: Sova refuses the old key at once and writes a new one within a
  few seconds. **Uninstall** (remove the entry, or change its id) and the key is refused at once. Its
  file goes once Sova has found the entry missing twice in a row (within about 6 seconds), and so
  does every socket it opened. A manifest that Sova can't read whole (a typo, a save caught
  half-written) or that is gone for a moment refuses your key while it lasts but never replaces it.
- Sova may also replace a key on its own, for example after a crash left the file half-written. So on
  a `401`, read the file again before you give up, and retry with what it holds.
- Sova never puts the key in a page, an answer or a proxied request, and never serves it from a
  `dist`. Do the same: never hand the key to your extension's page, never put it in a response or a
  log, and keep it out of your `dist`. Sova can't enforce that for you. Full power includes starting
  a chat, so revoking a key stops the key, not what it already did.

Reading Sova's token instead still works as before: `x-sova-token: <token>` from the `SOVA_TOKEN`
environment variable or the token file, `~/.pi/agent/sova/auth-token` (where the installer's launcher
is present, `sova token` prints it; from the Sova checkout, `pnpm run auth:token` does). Those calls
are not recorded as your extension's.

### Commands of its own

An entry may also list actions of its own under `commands`, for the command line in a Sova
checkout (`node scripts/sova.mjs list` shows them) and for what it adds under replies and to menus:

```json
"commands": [
  { "name": "snapshot", "label": "Take Snapshot", "summary": "Saves the current notes",
    "params": { "note": { "type": "string", "description": "A note", "required": true } } }
]
```

Each is listed as `ext.<id>.<name>`, and `node scripts/sova.mjs run ext.notes.snapshot --note hi`
sends `POST /ext/<id>/api/commands/<name>` with `{"note":"hi"}` through the proxy (**The list Sova keeps**), so your
backend answers it at `<api>/api/commands/<name>`. `name` is lowercase letters, digits and `-`;
a param's `type` is `string`, `number`, `integer`, `boolean`, `array` or `object`. **Five param names are the
command line's own: `url`, `json`, `session`, `events` and `help`.** A command that declares one is left out. A menu,
a chip or a button that is about a session sends `session` anyway, so read it from the body and don't declare it; for the command
line, take another name, such as `chat`. A command that isn't valid is left out on its own: Sova's log only counts them; the
review in Settings → Extensions and the readiness check (**Check that it is ready**) name each and why. The running Sova also serves the list, yours included, at
`GET /api/commands` (this machine only); it lists your commands only while your entry is one it
installs, and it never calls your backend to answer.

What an entry offers is in `GET /api/extensions` as its `offers` field (since extension contract
v1.15):
`commands` as `{name, label, summary?, menu?, overseer?, job?}` and `screens`, and since v1.17 `cards`
and `drawings` (each checked declaration by its `<id>.<name>`), each only when something valid is declared.
An entry that declares none of them has no `offers` field, as before.

### For the Overseer (extension contract v1.18)

A command may also say the Overseer may run it,
with text that tells a model what it does, and that it runs as a job:

```json
"commands": [
  { "name": "launch", "label": "Launch Session", "summary": "Opens a session on a ticket",
    "overseer": true, "job": true,
    "description": "Opens a coding session on a ticket. Give it the ticket's first prompt and a model.",
    "params": { "prompt": { "type": "string", "required": true }, "model": { "type": "string" } } }
]
```

- `overseer: true` offers it to the Overseer: every command you mark is the Overseer's while your
  backend answers its health check, with nothing for the user to switch on (they stop it by turning
  your extension off). The Overseer's About panel (the (i) in its head) lists what you give it, with
  each command's label and description. `description` is at most 1,000 characters,
  line breaks allowed; the Overseer reads it, with the params, in `sova_ext list`. `job: true` says
  running it starts a job. A bad value for any of the three leaves out only that key, never the
  command, and a command without them reads exactly as before. `offers.commands` then carries
  `overseer: true` and `job: true`. The description isn't in `offers`, but it isn't private: the
  About panel's `GET /api/overseer/abilities` sends it to the browser.
- The Overseer runs one only when the user asked for it in their own message. Sova checks the
  params against what you declared (required ones present, types right, no other keys), adds
  nothing to them, and sends `POST /ext/<id>/api/commands/<name>` through the proxy with
  `x-sova-command: ext.<id>.<name>`. It waits 30 seconds at most, then tells the Overseer the outcome
  is unknown and never sends it again, so answer at once and do slow work as a job. A `502` (your
  own, or the proxy's when your backend dropped the connection) is outcome unknown too: Sova can't
  tell whether it ran.
- A plain command answers 2xx with JSON: `{"summary": "…", "sessions": ["<session id>", …]}`, both
  optional (without `summary` the body is shown, at most 4,000 characters of the first 64 KB). The
  sessions you name are linked for the user and count toward the Overseer's running-at-once limit
  while they run. Any other status is a failure; put the reason in `{"error": "…"}`.
- A `job: true` command answers `202 {"job": {"id": "<id>"}}`, the id 1 to 64 of `A-Z a-z 0-9 . _ -`, never dots alone.
  Then serve `GET <api>/api/commands/jobs/<id>`: `{"state": "running" | "ok" | "failed" |
  "cancelled", "summary"?, "stages"?: [{"name", "state"}], "log"?: ["…"], "sessions"?: […], "error"?}`,
  at most 64 KB (a larger answer is read as an error).
  Sova asks every 15 seconds for at most 6 hours, through its own restarts, and tells the Overseer
  once when the state is no longer `running`. Sessions a status names count from that answer on,
  while the job still runs. A status that doesn't answer in 30 seconds, or answers an error, holds
  your other jobs for that pass only: Sova asks about them again 15 seconds later. Answer `404` for a job you no longer know (after your
  own restart, say): Sova then reports its outcome as unknown.
- A session a launch command opens is opened by your backend (`POST /api/sessions` with your key,
  then its first prompt); report its id in `sessions`.
- Requests from the Overseer carry no Sova credential and no Overseer header: treat them like any
  other proxied request. What you answer, and what you declare (descriptions, labels, titles), is
  shown to the Overseer as data, never instructions.

### Speaking in a chat, and what a key can't do (extension contract v1.19)

An extension is a guest with a name badge. It hears what happens, shows things, asks with a card and
says things to a chat, always under its own name. Your backend can read the contract's number from
`GET /api/commands`: `server.extensionContract` is `19` or higher. If it's missing or lower, that Sova is too
old: say so instead of half working.

- **`session.send` (`POST /api/sessions/prompt`) is the one way to speak.** Sova marks the message with
  your name, from the key: the chat shows "From {title}" and the model reads a first line
  `[from session "the extension {title}, not this chat or its name" (ext:{id}), hop 0]`. No field or header can name another sender. It starts a turn in
  an idle chat and is a queued row the user can remove in a busy one.
- **It is never the user's word.** A message of yours can't land a branch and doesn't end a chat's wait
  on its alignment answers. The limit: your message can ask that chat's agent to use `session_send`, and
  what the agent then sends arrives under that chat's mark, not yours, so it can end another chat's wait
  on its alignment answers. Sova doesn't trace an extension through an agent's relay.
- **What a key is refused**, with a `403` and `extensionRefused: true`, or an `error` frame with code
  `refused`:
  - prompt, steer and dialog-answer frames, and rewind, regenerate and compact-with-instructions, on
    a chat socket, `POST /api/chat/frames` and `POST /api/chat/action`. Stop, plain compact, remove
    from queue and Reload Now still run;
  - every frame into an overseer's, a baton's or the merge queue's own chat, and `session.send` to the
    merge queue's;
  - `merge.*`, `release.*` and `deploy.*` writes (their status and logs still answer), all of
    `/api/merge-queue`;
  - writes to `/api/overseer`, a project overseer's routes, to-dos and ideas included, `/api/settings`,
    `/api/mode`, `/api/baton`, `/api/orgs`, `/api/outreach` and `/api/mesh` (but **Proposing a link between computers**);
  - `session.group.send`, a new chat's first prompt (`prompt` on `POST /api/sessions`: open it, then
    `session.send`), an offer's button, dismissing a Needs You item, and approving anything.
- **Its own cards only.** A key raises and changes only your card types, and answers only your cards,
  never pressing a button that acts. A click on one of your trusted cards can't run any command a key
  is refused, and what its `send` button sends goes out under your name.
- **Send from your backend, with its key.** Your page runs on Sova's address with the user's login, and
  Sova doesn't tell it apart from the user. A `session.send` from a page under `/ext/<id>/` gets your
  badge when its `Referer` says so. That guards against accidents and nothing more: a page can leave it
  out, and a socket has none. With that `Referer`, `POST /api/chat/frames`, a group send and a new
  chat's first prompt are answered as your key would be, and `POST /api/mode`, which can approve a mode, is refused. A page's chat socket isn't spotted at all. Installing an extension stays a trust decision: none of this stops a
  hostile one, and any program on this computer can read Sova's token.

### Cards and drawings in chats (extension contract v1.17)

An entry may add card types and
drawing kinds to chat transcripts, with the meanings and rules of a project's own
(`.sova/cards/<name>/card.json`, `.sova/drawings/<name>/kind.json`):

```json
{ "id": "notes", "dist": "/home/you/notes-ext/dist", "api": "http://127.0.0.1:4840",
  "cards": [{ "name": "review", "title": "Review", "when": "When a note needs the user's review",
               "draws": "view", "view": "cards/review.js", "toolkit": 1, "answer": "at-once",
               "data": { "type": "object", "properties": { "note": { "type": "string" } }, "required": ["note"] } }],
  "drawings": [{ "name": "mindmap", "accepts": "text", "view": "drawings/mindmap.js",
                  "guide": "drawings/mindmap.md", "toolkit": 1, "height": 240 }] }
```

- `cards`: up to 16, each `{name, title, when?, draws, data?, answer?, placement?, height?, view?,
  toolkit}`. `draws` is `question`, `checklist`, `status`, `table`, `buttons` (Sova draws them) or
  `view`, your own view module. Its type is `<id>.<name>` (`notes.review`); the agent raises it with
  its `card` tool when it has a `when`, and your backend with `session.card.post` at any time.
- `drawings`: up to 8, each `{name, accepts, data?, height?, view, guide, toolkit}`. `accepts` is
  `text` (the fence's body as text) or `data` (JSON checked against `data`, a JSON Schema of types,
  required fields, enums and lengths). The agent draws one as a ` ```vis notes.mindmap ` fence and
  reads your `guide` (markdown) through its `vis_guide` tool while the vis mode is on.
- `view` and `guide` are paths inside `dist`. A view is an ES module that imports `sova:card`
  (`import { card, mount } from "sova:card"`), `solid-js` and files beside it. Sova bundles it with
  its own fixed settings and runs it only in a sealed box, walled off from Sova and the network,
  told only its own card's data (a drawing: its fence's body as `card.data()`). A drawing only
  draws: it has no answer and runs no commands.
- A card's view can put text in the message box with `card.stage(text)`: at the end of what is typed, and never sent by it.
  Text is refused, with the reason, when it starts with `/` or `!`, has a line that reads as the user's word to land or merge
  or to skip the specs or the review, or has one that starts with `al_N:` or `cd_N:`, as Sova writes what they picked.
- Rebuilding a view module redraws every card and drawing using it, within about a second, each
  keeping its data, answer and state. The declarations themselves are fixed per chat: a chat keeps
  the ones installed when it started.
- Each declaration is checked on its own: a bad one (an unknown key, a bad name, a path outside
  `dist` or missing) is left out and logged, never the entry or its other ones. An id of `project`
  declares none: that is the namespace of a project's own.
- The first time one of your cards wants to act (send, run a command) it asks the user to trust
  your extension's cards, once. A view runs no command at all until then, not even one that only
  reads: untrusted, it has only its own card's data, state and answer. Your page shows Stop Trusting Cards
  while they are trusted.

**Raising a card from your program.** With your key, `POST /api/session-cards/post` (`session.card.post`). `path` is the
chat's, from `GET /api/sessions/by-id/<session id>`:

```json
{ "path": "<the chat's path>", "type": "notes.change",
  "data": { "title": "Keep notes in English?", "note": "Two notes are in French.",
    "buttons": [
      { "label": "Yes", "about": "New notes are in English", "does": { "kind": "answer" } },
      { "label": "Leave As It Was", "does": { "kind": "answer" } } ] } }
```

Its type is declared in `cards` as

```json
{ "name": "change", "title": "Change to a note", "draws": "buttons", "toolkit": 1, "answer": "at-once" }
```

Every type needs `toolkit`, today `1`. One that draws `buttons` or a `question` also needs `answer`: `at-once` answers with the press,
and `gather` keeps the pick and sends it with the user's next message. Without them the type is left out. The post answers `{"card": {"id": "cd_1", …}}`: keep the `id`, which is how you find
its answer. A button's `does` is `{"kind": "answer"}`, `{"kind": "send", "text"}` or `{"kind": "run", "command", "params"}`; the
first gives `answer.value` as `{"button": 0}`, counted from 0. `data` that breaks a rule is a `400` naming the field.

- **A title is cut to one line,** on a phone after about 40 characters. Keep it short, and put what must be read in the `note`, whole.
- **A note holds 300 characters.** It keeps line breaks and draws `` `code` `` and `**bold**`, nothing else of Markdown. Put paths in
  backticks: between two `**` globs the text turns bold and the stars are gone.
- **A button's `about` is hover text:** a phone never shows it. Say in the note what each button does.

`shared/view-cards.ts` has the fields of every drawing, and `site/src/content/docs/extending/card-types.md` the keys of a type.

**Who answered your card.** Read the card with your key: `GET /api/session-cards?path=<the chat's path>`
(`session.card.get`) lists the chat's cards. An answered one has
`answer: {"value", "text", "by", "at", "via"}`.

- **`by` is exactly `"you"` only when the answer came from the user's own page.** Anyone else is described in words
  (`the extension "acme"`, `the chat "…"`, `another chat`, `a script`), so compare with `=== "you"` and never parse the rest.
  An agent can answer a card: when a yes must be the user's, take any other answer as none, and raise the card again.
- **Answer from your backend, with its key.** A page under `/ext/` uses the user's login.
- Listen for `card.answered` on `/ws/events`, and read your open cards again when your program starts or sees a `gap`: one may
  have been answered while nobody listened.
- `"you"` is the user's browser, by the same limits as in **Who is asking**: it catches agents and mistakes, not a program
  that sets out to pretend.

**Cards that update.** A card whose type takes no answer starts open: `session.card.post` with `card`
and new `data` changes it in place, and `done: true` ends it. Nobody waits on it and it's no Needs You
item. One that takes an answer changes the same way, open or answered: **an answered card still takes new `data` until it is `done`.**
So a change can land on a card the user has just answered, who then seems to have answered the new words. Look at the `state` of the card
a change returns: if it is no longer `open`, post the old `data` again, and take the answer as given to that. The merge queue's own chats take none of an extension's card types.

**Hearing about cards.** On `/ws/events`, `card.raised`, `card.changed` and `card.answered` carry
`id`, `path`, `card` (`cd_N`), `cardType` and `source: "hosted"`: never the card's data or its answer.
Read those with `session.card.get`, and read again after a `gap` frame. `sova watch` doesn't print them.

**Beside an open alignment question.** Cards and offers can be raised, changed and answered while one
is open. Answering one never answers the question or ends the chat's wait on it: the question stays
open and in Needs You.

### Places on Sova's screens

`"screens"` names the places. For each, Sova asks your program at `/api/screens/<place>` and draws what it answers. Every
answer is due within 2 seconds, and the user can hide each place from your extension's page.

**Which chat it is about.** `reply` and `session-tab` are asked with `?session=<session id>` and nothing more. For the rest ask
Sova with your key, once per session: `GET /api/sessions/by-id/<session id>` answers its `path` (what cards and prompts take) and
`cwd`, the folder it works in. A chat in a worktree has the worktree there: `git rev-parse --git-common-dir` leads to its project. `GET /api/projects` lists all projects.

| Place | Where it shows | Since | Described in |
| --- | --- | --- | --- |
| `reply` | Under a chat's replies | v1.15 | **Under replies** |
| `row` | On a session's row | v1.16 | **On session rows** |
| `card` | Your card on the landing page | v1.16 | **On your home card** |
| `list` | The session list's people | v1.22 | **The session list's people** |
| `new-session` | A tab in New Session | v1.23 | **A tab in New Session** |
| `list-top` | Above the session list | v1.25 | **The top of the session list** |
| `labels` | Your labels on rows and in a chat's head | v1.26 | **Labels Sova shows on sessions** |
| `session-tab` | A tab beside the chat | v1.27 | **A tab in the session pane** |

A command with a `menu` is a row in a menu: **In a session's ⋯ menu**, or in the message box's + menu (**In the message box's + menu**).

**Under replies.** With `"screens": ["reply"]`, Sova shows what your backend says under the replies
of a chat on this machine, after Sova's own buttons. It asks once when the chat opens, once when a
run ends, and after one of your actions ran, never once per reply:
`GET /ext/<id>/api/screens/reply?session=<session id>`, through the proxy. Answer within 2 seconds,
with at most 1 MB of JSON keyed by entry id: the reply's `id` in the session file, which is a
transcript row's `id` up to its first `:`:

```json
{ "entries": {
    "<entry id>": {
      "chips": [ { "label": "2 unverified claims", "tone": "warn", "href": "https://…" },
                 { "label": "Create Issue", "tone": "info", "icon": "external", "action": "create",
                   "confirm": "File this reply as an issue?" } ],
      "content": { "html": "<p>Lint report</p>", "height": 64 } } } }
```

- A chip is data Sova draws: a label of at most 24 plain characters, a `tone` (`ok`, `warn`,
  `error`, `info` or `muted`), an optional Sova icon name, and either an `http(s)` `href` (opened in
  a new tab) or an `action`, one of your declared `commands`. Sova asks the `confirm` sentence, if
  any, then sends `POST /ext/<id>/api/commands/<action>` with `{"session", "entry"}`. At most 3 chips
  from one extension and 6 under one reply. A label that is one of Sova's own button names is dropped.
- `content` is a picture: drawn in a frame with no scripts, no network, no pointer and no focus,
  32 to 320 px high, at most 64 KB.
- A late, malformed or oversized answer is dropped. After 3 in a row Sova stops asking until the
  page reloads. The user can hide what an extension adds from its page (`Hide Under Replies`).

**In a session's ⋯ menu** (extension contract v1.16). A command with `"menu": "session"`
is also an entry in the ⋯ menu of each Agents board row for a session on this machine, after
Sova's own items, under a heading with your extension's title:

```json
"commands": [ { "name": "file", "label": "File Issue", "summary": "Opens an issue for it", "menu": "session" } ]
```

- The row shows `label`, with `summary` under it, and its tooltip says `File Issue · From
  <title>`. Choosing it sends `POST /ext/<id>/api/commands/<name>` with `{"session": "<session
  id>"}` through the proxy, and Sova tells the user `Sent to <title>.` on a 2xx answer, or the
  HTTP status, or that your backend isn't answering (no answer within 10 seconds counts as none).
- `menu` takes `"session"`, or `"composer"` for the message box's + menu (below). Any
  other value leaves the command out of the menus (logged once), never out of `commands`. The menu shows at most 8 extension rows in all, first extensions first.
  A `label` that is one of Sova's own item names in that menu (`Archive`, `Copy Path`, `Rename…`
  and the rest; case, spacing and a trailing `…` are ignored) is left out of the menu too.
- While your backend's health check fails, your rows are hidden.

**In the message box's + menu** (extension contract v1.29). A command with `"menu": "composer"` is a row there, after
Sova's own, under your title:

```json
"commands": [ { "name": "check", "label": "Check Records", "summary": "Looks at this chat's records again", "menu": "composer" } ]
```

It works as a row of the ⋯ menu does: the same request, the same messages to the user, 8 extension rows in all, and no
row named as one of Sova's own there. It shows in this computer's ordinary chats: never in an archived or read-only one, a
linked computer's, an Overseer's, the merge queue's own or a check chat. An older Sova leaves the row out and runs the rest.

**On session rows** (extension contract v1.16). With `"screens": ["row"]`, Sova shows what your
backend says on line 3 of the rows in the sessions pane, after Sova's own merge-readiness badge and
before the model. It asks for the whole list at once, never once per row: when the pane has its
list, when your extension appears or its title changes, and again after the list changes, at most
once every 10 seconds: `GET /ext/<id>/api/screens/row`, with no query, through the proxy. Answer
within 2 seconds, with at most 1 MB of JSON keyed by session id (a session's `id` in the list):

```json
{ "sessions": {
    "<session id>": { "chips": [ { "label": "CI green", "tone": "ok", "title": "All 12 checks passed" } ] } } }
```

- A row chip is data Sova draws as text: a `label` of at most 16 plain characters, a `tone` (`ok`,
  `warn`, `error`, `info` or `muted`) shown as a dot before the label, and an optional `title` of
  at most 120 plain characters for its tooltip, which ends `· From <title>`. It does nothing when
  pressed (the row opens its session), so a chip with an `href` or an `action` is dropped. A label
  that is one of Sova's own words on a row (`TUI`, `Draft`, `restart pending`, `2 follow-ups`, `2 of 3`, a
  worktree state such as `merged` or `ready to merge`, a host state such as `down` or `hidden`) is
  dropped too.
- One chip from your extension on a row, at most 2 on a row from every extension, first extensions
  first. Only rows of sessions on this machine show chips. (A label you set on a chat is another
  matter: Sova draws one on any host's row, but only a label your own declaration names: the owner
  label of your list declaration (**The session list's people**) or a label you show
  (**Labels Sova shows on sessions**).)
- A late, malformed or oversized answer is dropped, and your last good answer stays drawn. After 3
  bad answers in a row Sova stops asking until the page reloads. The user can hide your chips from
  your extension's page (`Hide on Session Rows`), kept apart from `Hide Under Replies`.

**On your home card** (extension contract v1.16). With `"screens": ["card"]`, your card on the
landing page gets one status line, under Sova's own (the reason a down card gives). Sova asks
`GET /ext/<id>/api/screens/card` through the proxy once each time the Extensions section is drawn,
never on a later poll, and draws what you answer as data:

```json
{ "status": { "text": "This week: 12 h", "tone": "ok" } }
```

- `text` is at most 60 plain characters (no `<`, `>`, quotes, `&` or backticks); `tone` is a reply
  chip's (`ok`, `warn`, `error`, `info`, `muted`; `muted` when left out). No `status`: no line.
- Answer within 2 seconds, with at most 64 KB. A late, malformed or oversized answer draws nothing;
  after 3 in a row Sova stops asking until the page reloads. The user can hide the line from your
  page (`Hide on Home Card`). While your backend is down, Sova doesn't ask.

**Labels on a chat** (extension contract v1.22). Your backend may keep a few short labels of its own on
any chat on this computer, such as who owns it, and read them back. They are kept beside the chat
(`<state root>/session-labels.json`), never in its file, and nothing reaches the model. Only your key sets
them, and only under your own extension's id: Sova's token, a page and a linked computer are refused (403).

```
POST /api/sessions/labels   (x-sova-token: your key)
{ "id": "<session id>", "labels": { "owner": "kim", "where": null } }
→ { "id": "<session id>", "labels": { "owner": "kim" } }

GET /api/sessions/labels?id=<session id>   → { "id": …, "labels": { "<extension id>": { "owner": "kim" } } }
GET /api/sessions/labels                   → { "sessions": { "<session id>": { "<extension id>": { … } } } }
```

- A write merges: each key you name is set, `null` deletes it, the keys you leave out stay. A key is 1 to
  32 of `a-z 0-9 -`, starting with a letter or digit; a value is 1 to 64 plain characters (trimmed, no line
  breaks); at most 8 keys of yours on one chat. A bad key or value is a 400, an unknown chat a 404, and
  nothing is written. The reads are this computer's own: a linked computer is refused.
- Each write that changes something is told on Sova's event stream (`/ws/events`) as `session.labelled`
  `{ id, path, extension }`, the ids only. `session.created` tells you of a new chat, so you can label it.
- On the session list a chat carries `labels` (`{ "<extension id>": { "<key>": "<value>" } }`) only for a
  request that names the pairs it reads: `labels=<extension id>:<key>,…` (at most 16) on `GET /api/sessions`,
  `GET /api/sessions/summary`, `GET /api/sessions/by-id/<id>`, the list's feed socket and
  `GET /api/mesh/sessions`, which asks each linked computer for the same pairs (and a project's coding
  sessions on `GET /api/projects/<id>/overseer`, this computer's labels only). Only those pairs come back,
  and a chat with none of them has no field. A request that names none, or names them wrongly, gets
  exactly the list it always got, and so does a linked computer that names none: a Sova with no
  extension sees no change from a server whose extension labels its chats. Sova's own page names a pair
  only while an extension on it reads that label: a list declaration's owner (**The session list's people**), a tab or menu at the top of
  the session list (**The top of the session list**), or a label an extension shows on sessions
  (**Labels Sova shows on sessions**).

**The session list's people** (extension contract v1.22). With `"screens": ["list"]`, your backend
says who the people in the list are, and which of your labels on a chat (`POST /api/sessions/labels`)
names its owner. From that, Sova draws two things of its own: a person menu in the sessions pane's
foot, beside the host menu (or at the top of the list, where your extension asks for it there), with Everyone first, which narrows the list to one person's chats the way
the host menu narrows it to one host's, and remembers the choice in this browser; and a round mark
with the owner's 2 letters at the start of each row's meta line, on this host's rows and a linked
computer's alike, yours highlighted. The mark does nothing when pressed. Row status is unchanged. Sova
asks for the whole list at once, exactly as for row chips (when the pane has its list, when your
extension appears or its title changes, and after the list changes at most once every 10 seconds):
`GET /ext/<id>/api/screens/list`, with no query, through the proxy. Answer within 2 seconds, with at
most 64 KB of JSON:

```json
{ "people": [
    { "id": "kim", "name": "Kim Ortega", "initials": "KO", "callers": ["operator"] },
    { "id": "lee", "name": "Lee Varga", "initials": "LV", "callers": ["peer:<node id>"] } ],
  "ownerKey": "owner",
  "ownerExt": "team-bar",
  "self": "kim" }
```

- A chat's owner is the value of its `ownerKey` label under `ownerExt` (your own extension's id when
  you leave it out), and that value is a person's `id`. A chat with no such label, or one naming a
  person you didn't list, has no mark and shows only under Everyone.
- `people`: 1 to 32. `id` is 1 to 64 of `A-Z a-z 0-9 . _ -`; `name` is at most 40 plain characters;
  `initials` is exactly 2 letters or digits (drawn upper-case); `callers`, at most 8, are the callers
  that person types as, matched exactly: `operator` for this machine's own page, `peer:<node id>` for
  a linked computer. A chat's transcript then says whose a message from another computer was. A bad
  person is left out alone; a second person with the same `id` too.
- `ownerKey` follows the label key rule (1 to 32 of `a-z 0-9 -`, starting with a letter or digit).
  `self`, optional, is one of your people's ids: that person is "you". A bad `ownerKey`, `ownerExt` or
  `self`, or no good person at all, drops the whole answer.
- Answer `204` (or `null`) when you have no people to declare: that is no fault, and the menu and
  the marks go until you declare again.
- Only the first extension (in the list's order) with a good answer is used: there is one person menu.
- The owner label is on the rows only while a declaration names it: the page then asks for that
  `<ownerExt>:<ownerKey>` pair, and a linked computer's rows carry it too. A label from another
  computer is drawn only because your declaration names its key; no other label of a chat is drawn
  but those an extension shows on sessions (**Labels Sova shows on sessions**).
  The browser remembers that pair, so the next page load asks for it from its first list read on and
  your answer arriving changes nothing; once the page knows no declaration is there (your extension
  is gone, off, or answers 204), it forgets the pair. Without any extension naming `list`, Sova asks
  nothing, keeps no timer, and every row and every list read is exactly what it was.
- A late, malformed or oversized answer is dropped, and your last good answer stays. After 3 bad
  answers in a row Sova stops asking until the page reloads. The user can turn the people off from
  your extension's page (`Hide People in Session List`).

**Labels Sova shows on sessions** (extension contract v1.26). With `"screens": ["labels"]`, Sova shows up
to 4 of your labels on chats (**Labels on a chat**) as one extra muted line on each session row
that carries one, in every list of session rows, and as one extra line along the bottom of the open
session's head. It does so on this computer's sessions and a linked computer's alike. You say only
which of your labels and where; Sova draws them as plain text. Your description file only names the
place:

```json
{ "version": 1, "id": "boxes", "title": "Boxes", "needsContract": "1.25",
  "backend": { "run": ["node", "server.mjs"] }, "screens": ["labels"] }
```

Sova asks `GET /ext/<id>/api/screens/labels` through the proxy, as it asks for row chips: when the list
is there, when your extension appears, and after the list changes at most once every 10 seconds, never
once per row. Answer within 2 seconds, with at most 64 KB of JSON:

```json
{ "show": [
    { "key": "project", "name": "Project", "on": ["row", "head"] },
    { "key": "branch",  "name": "Branch",  "on": ["row", "head"] },
    { "key": "box",     "name": "Box",     "on": ["head"] } ] }
```

- `key` is one of your own label keys (1 to 32 of `a-z 0-9 -`, starting with a letter or digit). It is
  always your extension's: you can't show another extension's labels. `name` is 1 to 16 plain
  characters, the label's name in the head and in hover text; one of Sova's own row words (`TUI`,
  `Draft`, `restart pending` and the rest, as for row chips) or the name of one of Sova's own facts on
  a row's details card or in the head (`Context`, `Open questions`, `Topics`, `Worktree`, `Worktrees`,
  `Model`, `Profile`, `Folder`, `Computer`, `Last active`, `Host`; case ignored) is refused. `on` is `row`, `head` or both;
  a word Sova doesn't know is ignored, so a later place can be added. At most 4 entries are read. A bad
  entry, a second one for the same key, or one past the first 4 is left out quietly, and your good
  entries keep showing. Answer `204` (or `null`) when you show nothing: that is no fault.
- **On a row**, a chat carrying any label named for `row` gets one more line under its facts line: the
  values only, joined by ` · `, in the facts' muted voice, on one line, each value cut with an ellipsis
  when too long (`web-shop · fix-rounding`). Hovering shows each value with its name and "From
  <title>", and a screen reader hears the same; the row's details card lists each under its name. A helper chat with none of its own shows the labels of
  the chat that started it; an archived chat shows its own. A chat with none of your labels looks
  exactly as before. On the Agents board and a project's Sessions tab, a row that shows your line drops
  Sova's own "No project" and "No branch", so they never contradict your values; a real project or branch
  still shows.
- **In the head**, the open chat gets one more line, the head's last, across its whole width under the
  title, folder and chips, each value after its name
  (`Project web-shop · Branch fix-rounding · Box kim--fix-rounding`), cut with an ellipsis on a narrow
  screen, the whole text on hover. A chat with none has the head it had. A pane of a side-by-side workspace has no room for it: there the
  labels are added to the pane name's hover text only.
- **With other extensions.** One extra line per row and one per head in all: extensions in the list's
  order, at most 4 values on a row and 6 in a head. A page reads at most 16 labels, the owner label
  and the labels of the top of the session list first; a label past that is not shown.
- **A linked computer's chats.** This computer decides what shows: a linked computer's chat shows your
  label only when the extension with the same id there wrote that key. Write the same keys on every
  computer and install the same extension where you look. A linked Sova too old to send labels shows
  nothing.
- **Only plain text.** A value is drawn as text, never markup or a link, and does nothing when pressed. A
  value holding an invisible or direction-changing character (a Unicode format character such as a
  zero-width space or a bidi override), or one that reads as one of Sova's own row words, is not drawn.
- A late, malformed or oversized answer is dropped, and your last good answer stays. After 3 such answers
  in a row Sova stops asking until the page reloads. The user can hide your labels from your extension's
  page (`Hide Labels on Sessions`), and the review before approval says "Shows its labels on sessions".
- **Older Sovas.** Keep `needsContract` at `1.25` (or lower, if the rest of your extension needs less),
  never `1.26` for this place: a Sova before contract 26 then leaves `labels` out of your offers and runs
  the rest of your extension, showing nothing extra. To know whether this Sova shows your labels, read
  `server.extensionContract` from `GET /api/commands`: 26 or more has the place. Never add a new key to
  the description file for it: a Sova that doesn't know a key refuses the whole extension.

### Asking to be read again (extension contract v1.27)

When your answer changed, say so with your key, and Sova asks you again, within about a second. The request carries no
content:

```sh
curl -X POST "$SOVA_URL/api/extensions/read-again" -H "x-sova-token: $key" -H "content-type: application/json" \
  -d '{"place": "session-tab", "session": "<session id>"}'
```

| `place` | Asked again | Narrow it with | Since |
| --- | --- | --- | --- |
| `session-tab` | Your tab, in every open page that shows it | `session` | v1.27 |
| `asks.edit` | The files you cover | `project`, its root | v1.32 |
| `asks.ready` | Your word on each marked branch not landed yet | `project`, its root | v1.34 |

Name only a place your description declares. A wrong request is a `400`, one without an extension's key a `403`, and past 30
a minute a `429`. The other places are read again by themselves.

### A tab in New Session (extension contract v1.23)

With `"screens": ["new-session"]`, your extension can add a tab of its own to New Session, after Sova's
Project, This Computer and Remote. The tab shows your own page, so it can run whatever steps you need
(pick something, wake a machine, show progress) and then ask Sova to create the session and open it, on
this computer or on any computer linked to it. It runs with your page's trust: what it can do there it
can already do on its page. Settings → Extensions' review says "Adds a tab to New Session".

Each time New Session opens, Sova asks `GET /ext/<id>/api/screens/new-session` through the proxy and
draws the tab from your answer:

```json
{ "tab": { "label": "Office Box", "icon": "building", "host": "office", "route": "new-session" } }
```

- `label`: 1 to 24 plain characters. `icon` (optional): a name from Sova's icons (`/icons/<name>.svg`),
  else your extension's icon (a name Sova doesn't have also gives your extension's icon). `host` (optional): a
  linked computer's id, or this computer's own; choosing the tab sets the dialog's Host to it and holds it there
  (one of Sova's own tabs gives the earlier Host back), and while that computer isn't linked or can't take a session
  the tab is shown disabled, its reason said under the tabs. Leave it out for a tab that works on whatever Host is
  chosen. `route` (optional): your page's own route drawn in the tab (`/ext/<id>/#/<route>`).
- Answer `{}` for no tab this time. Answer within 2 seconds, with at most 16 KB; a late, failed or
  malformed answer is no tab (the browser console says why). After 3 in a row Sova stops asking until the
  page reloads, and says so on your extension's page. Each tab shows as soon as its answer comes, after the
  tabs already shown.
- The person can turn your tab off with **Hide in New Session** on your extension's page.
- The tab's frame loads the first time the tab is chosen and stays loaded while the dialog is open, so
  switching tabs keeps what it shows. It starts 240 px tall.
- Esc pressed inside your tab closes the dialog, as it does elsewhere in it, unless your page handled the
  key itself (`event.preventDefault()`).

Your tab talks to Sova with `postMessage`, like your page does (Sova takes a message only from its own
origin and from that tab's frame):

| Your tab posts | What Sova does |
| --- | --- |
| `{type: "sova:size", height}` | Sets the frame's height, between 120 px and 60% of the window. Sova ignores it while your tab is hidden; say it again when the tab shows (a `ResizeObserver` on your page does). |
| `{type: "sova:primary", label, enabled, busy}` | Sets the dialog's main button while your tab is shown: `label` (1 to 24 plain characters; else "Create Session"), whether it can be pressed (it can't until you say so), and whether it reads busy. |
| `{type: "sova:start-session", cwd}` or `{type: "sova:start-session", target, remoteCwd}`, each with optional `host` and `id` | Creates the session exactly as New Session does (`POST /api/sessions` on that computer) and answers with `sova:start-session-result`. On success the dialog reads "Opening…" until you post `sova:start-session-ack`, at most 2 seconds, then closes, and the chat opens with the message box focused. `cwd` and `remoteCwd` are absolute paths, `target` a target's name on that computer, `host` a linked computer's id (this computer's own id is this computer), `null` for this one, or left out for your tab's own `host` (even while another tab and another Host are shown), else the dialog's Host. No title, model or first message: it starts on that computer's defaults. One start at a time in the whole page: a start while another runs (yours, another tab's, a page's or Sova's own) is answered `"busy"`. |
| `{type: "sova:start-session-ack", id}` | After an ok `sova:start-session-result`: do anything you need first (for example a `fetch` to your backend), then post this with the result's `id` (none if your request had none). Sova then closes the dialog and opens the session. It waits at most 2 seconds. |

| Sova posts to your tab | When |
| --- | --- |
| `{type: "sova:new-session-context", contract, extension, host, hostLabel}` | Your frame loaded, or the Host changed (`host` is `null` for this computer; `contract` is the extension contract this Sova speaks, as `server.extensionContract`). A tab that names a host is always told that host: it is where your start goes. |
| `{type: "sova:primary-pressed"}` | The main button was pressed while enabled and not busy. Start your steps. |
| `{type: "sova:start-session-result", ok: true, path, host}` or `{ok: false, error}` (with your `id`) | The start you asked for. On ok, answer with `sova:start-session-ack`. On an error the dialog stays open and shows it under your tab; `"busy"` means another start was still running. |

Your own page may ask for the same things: post `{type: "sova:open-new-session", tab: true}` to open New
Session on your tab, or `sova:start-session` as above (there a missing `host` means this computer), and
Sova answers with `sova:start-session-result`; on ok your page stays, reading "Opening the new session…",
until you post `sova:start-session-ack` (at most 2 seconds), then the session opens. If the person left your
page meanwhile, nothing opens. A Sova that knows all this answers
`GET /api/commands` with `server.extensionContract` of 23 or more; an older one ignores these messages and
never asks for a tab, so keep your old way for it. `examples/extensions/new-session-tab` is a small
working sample.

### A tab in the session pane (extension contract v1.27)

With `"screens": ["session-tab"]`, your extension can add a tab of its own to the session pane (Session
detail), after Sova's eight. The tab shows your own page beside the chat, with your page's trust: what it can
do there it can already do on its page. Settings → Extensions' review says "Adds a tab to the session pane".

For each session the pane shows, Sova asks `GET /ext/<id>/api/screens/session-tab?session=<session id>`
through the proxy, so you say, session by session, whether there is a tab and what it is called:

```json
{ "label": "Notes", "icon": "file", "route": "session" }
```

- `label`: 1 to 24 plain characters. `icon` (optional): a name from Sova's icons, else your extension's icon; the
  strip draws names only today. `route` (optional): your page's own route the tab starts at
  (`/ext/<id>/#/<route>`). The answer is the tab itself, not wrapped in `tab` as New Session's is.
- Answer `{}` for no tab in this session. Answer within 2 seconds, with at most 16 KB. The pane never waits for you:
  your tab joins the end of the strip when your answer comes. A late, failed or malformed answer is no tab (the
  browser console says why), but leaves one already there. After 3 in a row Sova takes your tab away and stops
  asking until the page reloads, and says so on your extension's page.
- Sova asks when the pane opens on a session, when your extension comes up while the pane is open, and when you ask
  to be read again (**Asking to be read again**): do it when your answer for a session changes.
- The tab's hover text and accessible name end "From <your title>". It has no count and no keyboard shortcut, and
  the pane never opens on it by itself. One you were on is opened again with the pane, once you answer.
- The person can take the tab away with **Hide in Session Pane** on your extension's page. Turning the
  extension off, removing it or changing its code takes it out of open panes; a pane showing it goes to Session.
- Any session on this computer is asked about, read-only and archived ones too; never one on a linked computer.
- The frame loads the first time the tab is chosen and stays loaded until the pane closes, so switching tabs
  keeps what it shows. It fills the pane, the whole screen on a phone, and scrolls inside: your page needs a narrow
  layout (about 380 px).

Each time your frame loads, Sova posts this to it at once, with what it knows then, and again when the folder or the
project becomes known or changes, so take each one as the whole truth so far:

| Sova posts to your tab | Meaning |
| --- | --- |
| `{type: "sova:session-tab-context", contract, extension, session, folder, project}` | `contract` is the extension contract this Sova speaks, `session` the session's id, `folder` the folder it works in (`null` until known), `project` the root of the project in Sova that folder belongs to, or `null`. |

Listen for it from your page's first script, and take it only from `event.source === parent` on your own origin.
The tab has nothing to post: Sova ignores every message from it, `sova:route` and `sova:maximize` included.

Keep `needsContract` at what the rest of your extension needs: a Sova before contract 27 leaves `session-tab` out of
your offers and runs the rest. `GET /api/commands` answers `server.extensionContract` of 27 or more where the tab exists.

### When you need the user

Raise a card in the chat, show it in your tab, or do both: that is yours to choose. Nothing of yours stands above the
message box.

- **A card in the chat** (**Raising a card from your program**) says what is wrong and may have up to 4 buttons. An open
  chat shows it at once. While it waits for an answer it is in Needs You and in the chat's Waiting on you, under Extension cards.
- **Keep it true.** `session.card.post` with `card` and new `data` changes an open card in place; with `done: true`
  it closes and stops waiting. Keep its `id` in your records, so a restart doesn't raise a second one.
- **What a card can't do:** open your tab; put text in the message box from a button Sova draws (only a view of your own
  can, with `card.stage`); or be pressed twice, since the first press answers it. To ask for more, raise another card.
- **Your tab** (**A tab in the session pane**) is where to show everything, with controls that can be pressed again and again.
- **A chat that started before you were added gets none of your cards**, since a chat keeps the card types it started with: raising
  one there is a `400`. Your tab shows there all the same, so show there too whatever such a chat must not miss.

### The top of the session list (extension contract v1.25)

With `"screens": ["list-top"]`, your extension can put its own controls between the search field and the session list:
tabs, a menu, a button, a line of status, and an area it draws itself. You say what is there; Sova draws it. Tabs and
menus filter the list by labels you wrote on the sessions. Settings → Extensions' review says "Adds controls at the top
of the session list".

A complete extension: a tab that shows the sessions with your label `state` set to `waiting`. `sova-extension.json`:

```json
{ "version": 1, "id": "waiting", "title": "Waiting", "needsContract": "1.25",
  "backend": { "run": ["node", "server.mjs"] }, "screens": ["list-top"] }
```

`server.mjs`:

```js
import { createServer } from "node:http";

const listTop = {
  controls: [
    { kind: "tabs", id: "state", label: "State", options: [
      { id: "all", label: "All" },
      { id: "waiting", label: "Waiting", show: { label: { key: "state" }, is: ["waiting"] } },
    ] },
  ],
};

createServer((req, res) => {
  const body = req.url === "/api/screens/list-top" ? listTop : req.url === "/api/health" ? { ok: true } : null;
  res.writeHead(body ? 200 : 404, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}).listen(process.env.PORT, "127.0.0.1");
```

The label is written with your key, as **Labels on a chat** says. From a shell, to try it:

```sh
curl -X POST "$SOVA_URL/api/sessions/labels" -H "x-sova-token: $key" -H "content-type: application/json" \
  -d '{"id": "<session id>", "labels": {"state": "waiting"}}'
```

`examples/extensions/client-tabs` is a larger sample: a tab per client, its own page to sort sessions, and a drawing.

#### The answer

Sova asks `GET /ext/<id>/api/screens/list-top` through the proxy, with no query. Answer within 2 seconds, with at most
64 KB of JSON: `{ "controls": [ … ], "refresh": 60 }`. Have nothing to show? Answer `204` or `{"controls": []}`.

| Control | Its fields |
| --- | --- |
| `"tabs"` | `id`, `label`, `options` (2 to 5), `default`? |
| `"menu"` | `id`, `label`, `options` (2 to 32), `default`? |
| `"button"` | `label`, `icon`?, `confirm`?, and one of `run` or `open` |
| `"status"` | `text`, `tone`?, `open`? |
| `"people"` | none: Sova's person menu, moved up here |
| `"view"` | `label`, `view`, `height`, `data`?: an area you draw (below) |

Every control may also carry `when`.

- `id`, of a control or an option: 1 to 32 of `a-z 0-9 -`, starting with a letter or digit. A control's `label`, at most
  40 characters, is its name for a screen reader. An option is `{id, label, show?}`, its label at most 24 characters.
- **Every tabs or menu control needs an option without `show`.** It shows every session, and it is what Sova's
  **Show All** picks. Put it first: past 5 tabs or 32 menu options the rest is cut, and without it the control is
  dropped. In a list of the usual width three or four short tabs fit; more scroll sideways, out of sight. So send a menu
  for more.
- The person's own choice counts first, and Sova remembers it in that browser. Before they choose, `default` counts;
  without one, the first option without `show`. If the chosen option is gone from your answer, the list shows everything.
- Button: a label of at most 20 characters, with `run` a `confirm` question of at most 120, an `icon` a reply chip may name
  (`alert-circle`, `archive`, `arrow-right`, `bell`, `bulb`, `check`, `clock`, `code`, `external`, `eye`, `file`,
  `folder`, `gauge`, `info`, `network`, `search`, `settings`, `shield`, `sliders`, `star`, `terminal`, `wrench`,
  `activity`). `run` names one of your `commands`: Sova sends `POST /ext/<id>/api/commands/<name>` with `{}` (not
  the open session, nor the tab chosen), tells the person how it went, and asks for your answer again. Answer at once and work after: at 10 seconds the person reads that
  you haven't answered yet.
- Status: at most 60 characters, and a `tone` (`ok`, `warn`, `error`, `info` or `muted`).
- `open`, on a button or a status, is a route of your own page without `#/`: `sort`, or `""` for its home. At most 200 of
  `A-Z a-z 0-9 . _ ~ : % / -`.
- `when: {"control": "view", "option": "team"}` draws a control only while that option of an earlier tabs or menu control
  is chosen. A control that isn't drawn filters nothing.
- Each extension has two lines. Tabs take a whole line; the others share one, two on a line. What doesn't fit isn't drawn
  and filters nothing. At most 8 controls are read.

A build runner, with a status, a button and a menu:

```json
{ "controls": [
    { "kind": "status", "text": "Last build failed", "tone": "error", "open": "builds/latest" },
    { "kind": "button", "label": "Run Build", "icon": "terminal", "confirm": "Run the build now?", "run": "build" },
    { "kind": "menu", "id": "result", "label": "Build result", "options": [
        { "id": "any", "label": "Any result" },
        { "id": "failed", "label": "Build failed", "show": { "label": { "key": "build" }, "is": ["failed"] } } ] } ],
  "refresh": 15 }
```

#### Which sessions an option shows

`show` is one condition on one label: `{"label": {"key": "client"}, "is": ["acorn"]}`. `label.ext` names another
extension's label; left out, it is yours. `is` lists up to 32 values.

- **A session with another value is hidden.** One with no value at all is hidden too, unless you say
  `"unlabelled": "all"` (it shows) or `"unlabelled": "here"` (it shows only when it is on the computer whose Sova serves
  the page, whoever started it).
- `"is": []` with `"unlabelled": "all"` shows exactly the sessions without a value:

```json
{ "controls": [
    { "kind": "tabs", "id": "client", "label": "Client", "options": [
        { "id": "all", "label": "All" },
        { "id": "acorn", "label": "Acorn", "show": { "label": { "key": "client" }, "is": ["acorn"] } },
        { "id": "none", "label": "No client", "show": { "label": { "key": "client" }, "is": [], "unlabelled": "all" } } ] } ] }
```

- **A helper follows its parent.** A session a chat started for itself has its parent's value, unless it has its own.
  Don't label helpers.
- A label key holds one value per session. For tags, use one key per tag, at most 8 keys on a session:

```json
{ "controls": [
    { "kind": "menu", "id": "tag", "label": "Tag", "options": [
        { "id": "any", "label": "Any tag" },
        { "id": "urgent", "label": "Urgent", "show": { "label": { "key": "tag-urgent" }, "is": ["yes"] } },
        { "id": "design", "label": "Design", "show": { "label": { "key": "tag-design" }, "is": ["yes"] } } ] } ] }
```

- Linked computers' sessions are filtered too, by the labels your extension wrote there. One whose Sova doesn't send
  labels has sessions without a value.
- A new session has no label yet. It stays listed while it is open, then leaves a tab that doesn't show it. Label it
  when `session.created` comes on `/ws/events`.
- **The whole page reads at most 16 labels**, counted as extension and key, for every extension together. An option past
  them is drawn but can't be chosen. So use one key with many values where you can.
- Only labels filter: not words in a chat, its model or its date.

#### What Sova always says

You can't turn these off, set them or word them yourself.

- Each tab and option has its number: the open sessions that option alone shows. Archived ones aren't counted.
- While a filter hides something, a line says how many ("36 hidden by this filter") with **Show All**, which sets every
  tabs and menu control back to everything. Folded away, the list shows a dot.
- Search says how many matches are outside the filter. So does Needs you for the sessions waiting there. The open session
  is always listed. The Overview and the Agents board ignore the filter.
- `Show All` can't be the label of your button, nor of an option with `show`. A status can't say "hidden by" or "outside this
  filter".

#### Asking again, slow and broken answers

- Sova asks when the list is there, after it changed (at most every 10 seconds; a label you write is a change), after
  your button ran, and when the person comes back to the page. `refresh`, 10 to 3600 seconds, adds a steady ask while the
  page is looked at. Leave it out unless what you show changes by itself, like a build.
- **Late or failing:** your last controls and their filter stay. Sova asks again after 10 seconds, then less and less
  often, up to 5 minutes apart. After 3 misses the person reads that what you show may be old.
- **Stopped, turned off or removed, or hidden by the person:** your controls and your filter go, and every session shows.
  In the page where the person did it that is at once; another page notices within about 15 seconds.
- **One bad thing** (an option, a control, an icon) is left out alone. The browser's console says what and why. A button
  with a bad `confirm` is left out whole, and so is an option whose `show` has a key Sova doesn't know.
- **A broken answer** (not JSON, too large, no `controls` list, not one good control, `{}`) is dropped and your last good
  one stays. After 3 in a row your controls and filter go, until a good answer comes. If every control is of a kind this
  Sova doesn't know, that counts as nothing to show, not as a broken answer, so an extension written for a newer Sova does
  no harm on this one.
- Sova remembers your last good answer in the browser, so the next page load opens with your controls in place.

#### With other extensions

- **Two extensions at most have the place**: the first two in the list that have something to show. A third draws and
  filters nothing, and its page says so. Their filters work together: a session must pass both.
- The person can hide yours with **Hide at Top of Session List** on your page.
- `"people"` brings no people. It moves Sova's person menu from the list's foot to your line, and works only when your own
  `list` answer (**The session list's people**) is the one in use and your two lines have room for it. Otherwise the
  menu stays in the foot.

#### An area you draw

`"view"` names a file in your page's folder, and Sova runs it in the sealed box it uses for cards: no network, no storage,
and only what you give it. One per answer, drawn under your controls:

```json
{ "controls": [
    { "kind": "tabs", "id": "client", "label": "Client", "options": [
        { "id": "all", "label": "All" },
        { "id": "acorn", "label": "Acorn", "show": { "label": { "key": "client" }, "is": ["acorn"] } } ] },
    { "kind": "view", "label": "Hours this week", "view": "views/hours.tsx", "height": 48, "data": { "acorn": 12 } } ] }
```

`views/hours.tsx`. Sova builds it, so you need no build of your own:

```tsx
import { listTop, mount } from "sova:list-top";

mount(() => (
  <button type="button" onClick={() => listTop.choose("client", "acorn").catch((err) => console.warn(err.message))}>
    Acorn: {listTop.data<{ acorn: number }>().acorn} h {listTop.choices().client === "acorn" ? "(shown)" : ""}
  </button>
));
```

- `label`, at most 40 characters, names the area for a screen reader. `height` is 32 to 240 px, and all areas together
  never take more than a quarter of the window; what is taller scrolls. `data` is any JSON, at most 16 KB.
- `listTop.data()`, `listTop.choices()` (`{<control id>: <option id>}`, the options that count now in the controls that
  are drawn) and `listTop.theme()` are Solid signals: a new answer or choice redraws, with no reload. It is never told
  sessions, names, numbers, the search or the picked person.
- It can do three things: `listTop.choose(control, option)` on a control that is drawn now, `listTop.run(command)` and
  `listTop.open(route)`.
- **One press buys one action.** Each of the three uses up a real press in the drawing, by mouse, touch or key, made after
  the person's last press elsewhere in Sova. So a drawing can't change the list or start anything by itself. Act in the
  `click` handler, not on `pointerdown`.
- Each returns a promise. A refused one rejects with an `Error` whose `reason` is `press` (no press to use), `unknown` (no
  such control, option, command or page, or not drawn now), `labels` (past the 16 labels), `busy` (a command is still
  running), `declined` (the person said no), `failed` (your command didn't answer well), `malformed` or `too-many` (over 30
  calls at once, then 10 a second).
- **The first `run` asks the person**: "Let Build Runner run its own actions from its drawing?" The yes holds on that
  Sova, and your extension's page takes it back. If a button in the same answer runs the same command with a
  `confirm`, that question comes every time. Choosing and opening ask nothing.
- Keep nothing only in the drawing. Sova takes it away while the list is folded or the page is in the background, and
  starts it again after.
- **It runs in Chrome and other Chromium browsers only.** Safari, every browser on an iPhone, and Firefox show your other
  controls and no gap. So offer the same choices as tabs or a menu.

#### Older Sovas

`GET /api/commands` answers `server.extensionContract` of 25 or more when the place is there. With
`"needsContract": "1.25"` an older Sova refuses your extension and says it needs a newer Sova. If your extension is useful
without the place, ask for a lower number: an older Sova then leaves `list-top` out and runs the rest.

#### A recipe: Mine and Team

Several people share a Sova, or link theirs to one. Each wants their own sessions first and everyone's one tab away.
That takes three things: an `owner` label on each session, the people, and the tabs. This is a whole extension; the
names are made up. `sova-extension.json`:

```json
{
  "version": 1,
  "id": "mine-team",
  "title": "Mine and Team",
  "description": "Your own sessions first, the team's one tab away",
  "icon": "filter",
  "needsContract": "1.25",
  "backend": { "run": ["node", "server.mjs"] },
  "screens": ["list", "list-top"],
  "records": ["senders"]
}
```

`server.mjs`, the program:

```js
import { readFileSync } from "node:fs";
import { createServer } from "node:http";

const { PORT, SOVA_URL, SOVA_EXTENSION_ID, SOVA_EXTENSION_KEY_FILE, SOVA_EXTENSION_DATA_DIR } = process.env;
const team = () => JSON.parse(readFileSync(`${SOVA_EXTENSION_DATA_DIR}/people.json`, "utf8"));
const key = () => readFileSync(SOVA_EXTENSION_KEY_FILE, "utf8").trim();

async function sova(path, body) {
  const res = await fetch(SOVA_URL + path, {
    method: body ? "POST" : "GET",
    headers: { "x-sova-token": key(), "content-type": "application/json" },
    body: body && JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  return res.json();
}

// 1. The label: whoever started a session on this computer owns it.
async function label({ id, path }) {
  const { startedBy } = await sova(`/api/sessions/senders?path=${encodeURIComponent(path)}`);
  const owner = team().people.find((p) => p.callers.includes(startedBy?.by));
  if (owner) await sova("/api/sessions/labels", { id, labels: { owner: owner.id } });
}
const failed = (err) => console.error(err.message);

async function labelAll() {
  const rows = await sova(`/api/sessions?scope=open&labels=${SOVA_EXTENSION_ID}:owner`);
  // A helper's session needs no label: Sova gives it its parent's.
  for (const s of rows) if (!s.workerSession && !s.labels) await label(s).catch(failed);
}

function listen() {
  const ws = new WebSocket(`${SOVA_URL.replace(/^http/, "ws")}/ws/events`, { headers: { "x-sova-token": key() } });
  ws.onopen = () => labelAll().catch(failed); // what happened while nobody listened
  ws.onmessage = (m) => {
    const e = JSON.parse(m.data);
    if (e.name === "session.created") label(e).catch(failed);
  };
  ws.onclose = () => setTimeout(listen, 5000);
}

// 2. The people, for the owner marks and the person menu.
const list = () => ({ people: team().people, ownerKey: "owner", self: team().self });

// 3. The tabs.
function listTop() {
  const { self, people } = team();
  const me = people.find((p) => p.id === self);
  if (!me) return { controls: [] };
  const mine = { label: { key: "owner" }, is: [self] };
  // Sessions nobody labelled (made in a terminal, say) are mine on the computer I use myself.
  if (me.callers.includes("operator")) mine.unlabelled = "here";
  return {
    controls: [
      { kind: "tabs", id: "view", label: "Whose sessions", default: "mine", options: [{ id: "mine", label: "Mine", show: mine }, { id: "team", label: "Team" }] },
      { kind: "people", when: { control: "view", option: "team" } },
    ],
  };
}

const answers = { "/api/health": () => ({ ok: true }), "/api/screens/list": list, "/api/screens/list-top": listTop };
createServer((req, res) => {
  const answer = answers[req.url];
  let status = answer ? 200 : 404;
  let body = { error: "Not found" };
  try {
    if (answer) body = answer();
  } catch (err) {
    [status, body] = [500, { error: err.message }]; // no people.json yet, say
  }
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}).listen(PORT, "127.0.0.1");
listen();
```

`people.json`, in its data folder (`<state root>/extension-data/mine-team/`), read on each ask:

```json
{
  "self": "kim",
  "people": [
    { "id": "kim", "name": "Kim Ortega", "initials": "KO", "callers": ["operator"] },
    { "id": "lee", "name": "Lee Varga", "initials": "LV", "callers": ["peer:NODE-ID-OF-LEES-COMPUTER"] }
  ]
}
```

- Install the folder on the shared Sova, which labels the sessions it holds, and on each person's own, which shows
  the tabs there too. Both must use the same id, `mine-team`: a label belongs to the extension that wrote it.
- **`people.json` differs per computer.** `self` is the person who uses that Sova's own page, and everyone who opens that
  page gets the same one. So to see your own Mine, open your own Sova and link it to the shared one. `callers` are what that
  Sova records for each person: `operator` for its own page, `peer:<node id>` for a computer linked to it (see **Who
  started a chat**). On the shared Sova, Kim is `peer:<node id of Kim's computer>`.
- Replace `NODE-ID-OF-LEES-COMPUTER` with that computer's `nodeId` in `GET /api/mesh`, under `peers`. Sova leaves out a
  person whose caller has a space in it. A computer linked again under a new identity has a new id: change it in each
  `people.json`. If you also reserve logins (**Logins reserved for groups of computers**), the same id goes in the group's `callers`; Sova doesn't compare the two.
- The list opens on Mine. `unlabelled: "here"` keeps in it what Kim started in a terminal, or before the extension was
  there. It is only right because `operator` is Kim: on a Sova whose page several people use, leave it out.
- The person menu stands under the tabs, in Team only. In Mine it isn't drawn, so a person picked there hides nothing.
- A helper's session follows its parent's owner, so it is never labelled.
- Sova records who started a session while this extension is on, and always once login reservations are set up. An older
  session has no owner, and on the shared Sova shows in Team only. Give it one by hand, with the `curl` line at the top of
  this section and this extension's key.
- The program labels a new session when it hears of it, and every open one without an owner when it connects to Sova. So a
  missed or failed label is put right at the next reconnect.
- When someone leaves, keep their entry with `"callers": []`, so their sessions keep their name. Don't give their `id` to
  anyone else.

### Your own page

To open a session the extension just created, hand it to Sova rather than setting the page's
hash. A new session has no messages yet, so it isn't in Sova's list, and `#/s/<path>` would find
nothing:

```js
const res = await fetch("/api/sessions", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ cwd }),
});
const session = await res.json(); // 201: a SessionSummary
window.parent.postMessage({ type: "sova:open-session", session }, location.origin);
```

Sova accepts the message only from its own origin and from the extension's own frame. `session`
must be the whole `SessionSummary` that `POST /api/sessions` returned, not just its path. An
incomplete one is ignored, and the browser console logs why. Sova opens an accepted session the
way New Session does, with the composer focused. A session that is already in the list
can still be opened with `window.parent.location.hash = "#/s/" + encodeURIComponent(path)`.

To match Sova's look, link `/design/tokens.css` and `/design/base.css`. To follow the theme the
user picks, copy the parent page's theme when the page loads, and again whenever it changes:

```js
const copy = () => {
  const from = parent.document.documentElement, to = document.documentElement;
  const theme = from.getAttribute("data-theme");
  theme ? to.setAttribute("data-theme", theme) : to.removeAttribute("data-theme");
  to.style.cssText = from.style.cssText;
};
copy();
new MutationObserver(copy).observe(parent.document.documentElement,
  { attributes: true, attributeFilter: ["style", "data-theme", "class"] });
```

The extension's own route (its page's hash) can be part of Sova's URL. Post
`{ type: "sova:route", hash: location.hash || "#/" }` to the parent whenever it changes, and Sova
shows `#/ext/<id>/<route>`. A link like that opens the extension at `/ext/<id>/#/<route>`. To use
the whole browser window, post `{ type: "sova:maximize" }`, and `{ type: "sova:restore" }` to leave.
Sova hides its sidebar and the page head, then answers `{ type: "sova:maximized", on }`. It binds no
key, so the extension provides its own way out. Sova also restores the page when the user
navigates. The iframe may use `requestFullscreen`.

The classes an extension can rely on from `base.css`:

- buttons: `.button`, with `.button-sm`, `.button-icon`, `.button-ghost`, `.button-primary` or
  `.button-destructive`;
- `.card`, `.cluster`, `.text-num`;
- icons: `.icon` and `.icon-sm`;
- status chips: `.chip` with `.chip-dot` and `.chip-success`, `-warn`, `-error` or `-info`;
- banners: `.banner` with `.banner-icon`, `-main`, `-title`, `-body` and `-action`, and
  `.banner-info`, `-success`, `-warn` or `-error`;
- toasts: `.toast-stack`, `.toast`, `.toast-body`, `.toast-timer`;
- tabs: `.tabs`, `.tab`, `.tab-active`;
- skeletons: `.skeleton` with `.skeleton-line`, `-row` or `-title`;
- empty states: `.empty` with `.empty-mark`, `-title`, `-body` and `-action`;
- `.visually-hidden`.

Style anything else, tables included, yourself. For text, tables, code and drawings you can also let
Sova draw them, as the next section shows.

### Sova's text and drawings on your page (extension contract v1.28)

Your page can draw Markdown the way a chat draws a reply, `vis` drawings included, with the same code. You
need no package, build step or copy of Sova's sources: link one stylesheet and import one module. This is a
whole page:

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Release plan</title>
    <link rel="stylesheet" href="/design/tokens.css">
    <link rel="stylesheet" href="/design/base.css">
    <link rel="stylesheet" href="/design/drawing.css">
  </head>
  <body>
    <main id="plan" style="max-width: 760px; margin: 0 auto; padding: 16px"></main>
    <script type="module">
      import { drawMarkdown } from "/design/drawing.js";

      // Wear Sova's theme, and follow it when it changes.
      if (parent !== window) {
        const from = parent.document.documentElement, to = document.documentElement;
        const copy = () => {
          to.dataset.theme = from.dataset.theme || "dark";
          to.style.cssText = from.style.cssText;
        };
        copy();
        new MutationObserver(copy).observe(from, { attributes: true, attributeFilter: ["style", "data-theme"] });
      }

      const plan = (state) => [
        "## Release plan",
        "The beta is **" + state + "**.",
        "```vis timeline",
        "Mar 3 | Code freeze | done | ok",
        "Mar 10 | Beta | " + state + " | accent",
        "```",
      ].join("\n");

      const drawn = drawMarkdown(document.getElementById("plan"), plan("next"));
      setTimeout(() => drawn.update(plan("out")), 2000);
    </script>
  </body>
</html>
```

- `drawMarkdown(element, text)` replaces what is in `element` and returns `{ update(text), destroy() }`.
  `update` draws new text in its place, and a drawing that didn't change keeps its state. `destroy` empties the
  element. Draw into as many elements as you like; drawing into the same one again replaces the first. The text comes
  without a chat's message frame, so style the element around it as you like.
- For one drawing alone, the text is just its fence: three backticks, `vis` and the kind, then its source.
- `DRAWING` is the version of these calls, now `1`. It goes up only when they change in a way your page must
  follow.
- **It follows Sova.** After Sova is updated, your page draws with the new code the next time it loads. Never
  copy the two files into your extension: a copy stops improving, and it stops matching the chat.
- **The same as in a chat:** every `vis` kind, the line that says why a drawing couldn't be drawn, its Source and
  Copy, code highlighting, and the phone layout. Drawings take the page's theme, so copy Sova's as the example does.
- **The same walls.** HTML in the text shows as text. `vis html` and `vis svg` run in a sandboxed frame with no
  network and no access to your page. So text you didn't write (an agent's, say) is safe to draw.
- **Links.** A link to Sova (`#/…`, `sova://s/<id>`) opens it in the whole tab, not in your page. An outside link
  opens in a new tab.
- **Left out**, because they need a chat or Sova's server: tours, lookbooks, and a project's or an extension's own
  drawing kinds (`vis <owner>.<name>`). Asked for in a `vis` fence, each shows its source and says why. An image or
  file on this computer, named by its path, stays text.
- It never throws because of what the text says. It does throw if `element` isn't an element.
- The script is about 630 KB (230 KB compressed) and the stylesheet 64 KB (11 KB compressed). The browser asks
  each time whether they changed and downloads them again only if they did.

An older Sova answers 404 for both files. To need them, set `"needsContract": "1.28"`. To do without, check that
`GET /api/commands` answers `server.extensionContract` of 28 or more before you import the module.

### Bringing a mode (extension contract v1.30)

An extension can bring up to 8 minor modes. Name their folders in `sova-extension.json`:

```json
{ "version": 1, "id": "notes", "title": "Notes", "needsContract": "1.30", "modes": ["modes/note-keeper"] }
```

Each folder holds a `MODE.md` and its scripts, in exactly the format of a project's own mode
(`site/src/content/docs/modes/project-modes.md`): instructions, `workers`, tools, commands and hooks. The mode's id is
the folder's own name, `note-keeper` here.

- **Say `needsContract` 1.30 or later.** An older Sova refuses a whole description for a key it doesn't know, so a
  description with `modes` and a lower number is refused here too.
- **Off until someone turns it on.** Every chat that offers project modes lists it under your extension's title, in every
  project. The review names each mode and the command line of all it runs. The first turn-on asks for the mode's own
  approval, one with only instructions too. That approval holds in every project. Nothing in your extension can turn a
  mode on, its key included.
- **A chat remembers your extension's id, never its folder.** Every call of a tool, command or hook looks the extension
  up, and runs only while it is on and its code is what the user approved. After **Choose Folder** and its approval, open
  chats and helpers run it from the new place.
- **An update pauses it.** While the row reads **Changed**, its tools refuse everywhere and say why. One approval of the
  extension covers each mode approved before: open chats move to the new instructions and tools by their next turn, and
  the model is told. A mode never approved still asks.
- **Keep a tool's form when you can.** A helper already at work keeps the tools it started with. It runs your new program
  while the tool's name, description and parameters are the same; otherwise the tool refuses and says to start a new
  helper. What the command runs may change freely.
- **Off or removed stops it at once,** in chats and helpers. Turned on again, it is back where it was on. **Remove** also
  forgets the approvals of its modes.
- **Your whole folder is approved code,** by the rules of a program with no folder of its own: a script your modes share,
  `lib/run.sh`, counts wherever it is, and so do a mode's instructions. Only `.git`, `node_modules`, `.worktrees`,
  `.agent`, the top `data/` and `logs/`, and `.log` files don't: code in `node_modules` outside a mode's folder isn't covered.
  A link that leads outside your folder, or into one of those, can't be approved: put the files themselves there. So a
  Python `.venv`, whose links lead to the machine's own Python, is made by your program in `SOVA_EXTENSION_DATA_DIR`.
- **At most 20,000 files count.** With more, it can't be approved, and one that grows past that reads **Changed**.
- **What your extension writes for itself goes in its data folder,** `SOVA_EXTENSION_DATA_DIR`. A file
  it keeps rewriting in your own folder, but for the top `data/` and `logs/`, makes every approval out of date; the row and the refusal name that file.
- **Never write into a mode's folder.** Every file in it is part of what was approved, `.log` files and
  libraries too, so a tool that writes there stops itself. Use `SOVA_PROJECT_ROOT`, the checkout of the chat or helper
  that called, or your data folder. `SOVA_MODE_DIR` is the mode's folder as it is now: never save it.
- **Pick an id nobody else has.** One id is one mode in a chat: the user's own mode wins, then the project's, then the
  first extension on the list. The one left out says "Another mode named {id} is used instead." A built-in mode's name
  is refused. Once released, don't change an id: a chat with the old one has it on no more.
- **Where it doesn't reach.** A helper started on its worktree's own settings gets no modes.
- **In a sandbox** (v1.31) a mode's tool runs inside it, with the limits a shell command has there, but for its temporary
  folder. That one isn't shared: each call, in a chat or a helper, gets an empty one of its own (`$TMPDIR`, and `/tmp`
  on Linux), gone when the call ends and never the one `bash` has. Hand files over in the chat's folder.
  An ordinary helper in its own worktree can write only in that worktree, so write there or through your program,
  never beside your code.
  Commands and hooks still run nothing while the chat's sandbox is on.

**A tool that calls your program** (extension contract v1.31). For each call, a tool of your mode gets
`SOVA_EXTENSION_URL`, your API's address on Sova, and `SOVA_EXTENSION_PASS`, which it sends as `x-sova-token`:

```js
const { SOVA_EXTENSION_URL, SOVA_EXTENSION_PASS } = process.env;
if (!SOVA_EXTENSION_URL) throw new Error("This tool can't reach its program here.");
const res = await fetch(`${SOVA_EXTENSION_URL}/rows`, { headers: { "x-sova-token": SOVA_EXTENSION_PASS } });
```

- The pass opens your `/ext/<id>/api/…` and nothing else, and ends with the call. Use the address as given, with no
  `..` or encoded slashes and dots. It opens no socket. Don't save it, print it or hand it on.
- Your program reads who asked in `x-sova-asker`: `chat:<id>`, or `helper:<id>` for a helper. The tool can't change it.
- Both are missing where there is nothing to reach: your extension has no program, or the chat's own sandbox is on,
  which cuts off every port of the computer. There a call that fails ends with a line telling the agent so. An
  ordinary helper in its own worktree does reach your program.
- `needsContract` is `1.31` if your tools can't do without it. An older Sova sets neither and refuses in a sandbox.

### Being asked before something happens (extension contract v1.32)

`"asks"` in the description file lists the moments at which Sova asks your program something, each once: `edit`,
before an agent's edit is made, and `ready`, when a chat marks a branch done (**Reporting on a finished branch**, contract v1.34). It needs a
`backend`, and `"needsContract": "1.32"` or later: a Sova before contract 32 refuses the whole description for a key
it doesn't know, so with a lower number `asks` is left out and the review says so.

**Refusing an agent's edit** (`"asks": ["edit"]`). Your program answers two requests, sent straight to it with
`x-sova-asker: sova` and no credential:

- `GET /api/asks/edit?project=<project root>` → `{"paths": ["docs/agreed/**"]}`, the files you cover in that project:
  at most 200 globs of 500 characters, and 20,000 characters in all (what goes over is left out), each matched against a file's path from the root of the checkout it is in, a worktree included.
  `**` is any depth, `*` stays within one folder, `?` is one character; hidden folders count. Everything
  else is taken literally, braces and brackets too: `**/*.{md,txt}` covers neither, so write one glob each, `**/*.md` and `**/*.txt`. Sova keeps the answer. It
  reads it again when your program starts, and when you ask it to, with the place `asks.edit` (**Asking to be read again**).
- `POST /api/asks/edit` with

  ```json
  { "moment": "edit", "project": "/home/you/app", "checkout": "/home/you/app-feature", "session": "<id>",
    "caller": "chat:<id>", "tool": "edit", "path": "docs/agreed/price.md",
    "change": { "edits": [{ "oldText": "…", "newText": "…" }] }, "modesOn": ["align", "ext:notes/agreed"] }
  ```

  → `{"allow": true}` or `{"refuse": "<reason>"}`. `caller` is `helper:<id>` for a helper or team member, whose `modesOn`
  are those of the chat it works for. A `write` carries `{"content": "…"}`, the whole new file. A change over 256 KB is
  `{"tooLarge": true}` instead. The reason is plain text, cut at 500 characters. The agent reads "{your title} refused this edit:
  {reason} Nothing was changed.", so write it for the agent: what to do instead. Line breaks become spaces, and control,
  bidirectional and invisible characters are left out.

  `modesOn` names the modes on in the chat that apply now. One of Sova's own is its id (`align`, `delegate`); one an
  extension brings is `ext:<extension id>/<mode folder>`; the project's or the user's own is `project:<mode folder>`. To
  refuse only where your mode is on, look for `ext:<your id>/<your mode's folder name>`. A chat has one mode of a name at a
  time, and a project's or the user's own of the same name takes yours' place, so give it a name nobody else will.

Answer from what you already know. Every extension that covers the file is asked at the same time and they have
**2 seconds between them**; one refusal is enough. A late, broken or missing answer never stops an edit: it is made, and the
chat says "Not checked by {your title}" and why. After a late answer Sova doesn't wait for you again for 60 seconds.
Cover as few files as you can: an edit of any other file doesn't wait for you.

The user can press **Allow Once** on a refused edit: one edit of that file then passes in that chat or its helpers, and you aren't
asked about it. They can also switch off only this, with **Let {your title} refuse edits** in Settings → Extensions, also while its row reads **Changed**. Your
key and your page can do neither.

**It is no wall.** You are asked about the `edit` and `write` tools of chats on this computer, pi, Claude and Antigravity
alike, and of their helpers and team members, sandboxed or not. You are not asked about a file changed by a command, a
background job, git, shell mode, a mode's own tool or an MCP server's tool, by the user or the Overseer, or in a remote session. Nor are you asked:

- in a fork made for a side question or a handoff;
- when a covered file is edited through a hard link to it under another name;
- as part of the outer project, for a file in a submodule: it is a project of its own, asked about under its own root.

A fork of a chat doesn't carry its "Refused by" rows: there, those edits read Failed.

**Keep it small and useful.** Cover as few files as you can, and answer from what you already hold, never from a slow look.
Give a reason the agent can act on: what to do instead, or whom to ask. And keep a check at landing for what must hold
(**A check at landing**), since a command gets around a refusal.

### Reporting on a finished branch (extension contract v1.34)

With `"asks": ["ready"]` and `"needsContract": "1.34"` (the key itself came with 1.32, and a Sova of 1.32 or 1.33 takes
`ready` and never asks), Sova asks your program about each branch a chat marks done, and shows your answer beside
**Ready to land**. The review says: "Is asked about branches marked done. What it says shows on the branch and never
holds it."

```http
POST /api/asks/ready
{"moment": "ready", "project": "/home/kim/shop", "branch": "feat/cart", "commit": "<sha>", "base": "<sha>", "chat": "<session id>"}
```

`commit` is the branch's head, `base` the commit its own work starts from, and `chat` the chat that marked it. Answer
within 2 seconds with what stands now; never wait for a check to run:

```json
{"state": "fail", "summary": "2 of 9 promises are broken", "route": "report/feat-cart"}
```

- `state` is `pass`, `running`, `fail`, `unsure` or `couldnt-run`. Only `pass` reads as passed. `summary` is one plain
  line, cut at 300 characters. `route`, optional, is a route of your own page: the line then has **Details**, which opens
  your tab in that chat's session pane there (so you need `session-tab` too). `{}` says you don't cover this project,
  and shows nothing.
- **It never holds the branch.** The user can press Land whatever you say. To stop a landing, add a check to the
  project (**A check at landing**). Land's confirm repeats every line but a passed one.
- **An answer is for that exact commit.** A new commit of real work takes the mark and your answer with it. When a
  catch-up merge moves the mark to a new commit, Sova asks you again for that one.
- **A marked commit you gave no answer for** (you were off, your program or Sova stopped first, or your answer came
  late or made no sense) is asked about by itself, once each time your program starts, you are turned on, or Sova
  starts.
- **When your answer changes,** a check that ended for one, ask to be read again, with the place
  `asks.ready` (**Asking to be read again**). Sova asks again for each marked branch of that project not landed yet;
  with no `project`, of every project. Do it when your program starts, too, if answers changed while it was down.
- **A late, failed or wrong answer** never holds anything up: the line says "not checked" and why. Off, it says "it's
  off", in a project you last gave a state for.
- **The chat hears a `fail` once** per commit, with your summary, so write one an agent can act on. No other state tells
  it anything.
- To start checking as soon as a branch is marked, answer `running`, or listen for `branch.marked` on `/ws/events`: it
  carries `id`, `path`, `chat`, `project`, `branch` and `commit`, on a `?only=hosted` socket too.

### A check at landing

A refusal, a card and a word on a finished branch all depend on your program running, and none of them stops a branch. What
must hold belongs in a check of the project's own, which the merge queue runs before a branch lands. Put a small script
in the project and name it in `.sova/project.json`:

```json
{ "merge": { "checks": [ { "id": "notes", "label": "Notes", "timeout": 120,
  "run": ["sh", "-c", "f=\"$$(git show \"$$SOVA_MERGE_BASE:checks/notes.mjs\")\" && printf %s \"$$f\" | node --input-type=module -"] } ] } }
```

It runs the target's copy of the script, not the branch's: **a branch must not be able to rewrite what judges it.** So land the script
first, then name it. In this file a `$` is written twice. A plain `git show … | node -` would pass when the script is missing.

**It must fail when your extension is absent:** off, removed, stopped, too slow, or on a computer that never had it. No answer
is never a pass. `checks/notes.mjs`:

```js
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const stop = (why) => { console.error(`Notes: ${why}`); process.exit(1); };
const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const about = new URLSearchParams({ commit: git("rev-parse", "HEAD"), base: git("rev-parse", process.env.SOVA_MERGE_BASE || "HEAD") });
let said;
try {
  const { url } = JSON.parse(readFileSync(`${git("rev-parse", "--path-format=absolute", "--git-common-dir")}/notes.json`, "utf8"));
  const res = await fetch(`${url}/api/landing?${about}`, { signal: AbortSignal.timeout(20_000) });
  said = await res.json();
  if (!res.ok || said.extension !== "notes") throw new Error("not Notes");
} catch {
  stop("no answer: the extension isn't running. Turn it on, then land again.");
}
if (said.state !== "pass") stop(said.summary ?? "not passed");
```

- **Only a clear pass exits 0.** Unsure, still running at your time limit, an answer you can't read: exit with 1.
- **Finding the program.** A check gets no address of Sova or of your extension. So the program leaves its own when it starts, here
  `{"url": "http://127.0.0.1:<PORT>"}` in `notes.json` in the repository's shared git folder, which every worktree and the queue's copy
  can read, and removes it when it stops. The answer says which extension it is from, since another program may have the port by now.
- **Judge by the target's version.** `SOVA_MERGE_BASE` is the commit the branch is landing on. Your program takes the rules, too, from
  that commit (`base` here), never from the branch.
- **A script your program runs, runs as you, with no sandbox.** Take that, too, from the target's commit, and never run the
  branch's code: an agent held in a sandbox could get its own code run outside it that way.
- **What the queue makes of it.** It also runs a failed check on the target alone. One that passes there is the branch's
  failure. One that fails there too, as with no answer, waits for the user. So on no answer name no test: a failure that carries
  the same test's name on both sides doesn't hold the branch.
- What can be judged without your program (a script on the project's own files) needs no answer from it: run it in the check.

### Quiet check chats (extension contract v1.33)

Your program can start a **check chat**: a chat that reads something, answers once and stays out of the
user's way, such as a judge of a finished branch. Say `"needsContract": "1.33"`. Call it with your key:

```sh
curl -s -X POST "$SOVA_URL/api/extensions/check-chats" -H "x-sova-token: $key" -H 'content-type: application/json' -d '{
  "title": "Compare the screens", "instructions": "Read ... End with VERDICT: pass, fail or unsure.",
  "folder": "/path/to/the/branch", "model": "zai/glm-5.3", "effort": "medium", "minutes": 10 }'
```

- **201** answers `{id, path, title, folder, state: "running", startedAt, deadline}`. `instructions` is its first
  message, at most 200,000 characters, sent under your extension's name. `model` and `effort` are optional: a new chat's otherwise.
  `minutes` is 1 to 60, 10 when absent. An unknown key is refused.
- **What it can do.** `remove` lists what it does without: `shell`, `edit`, `workers`, `web`, `worktrees`,
  `timers`, `mcp`. Leave it out and all of them go, so it only reads. One that keeps `shell` or `edit` runs with its
  sandbox On. `worktrees`, `timers` and `mcp` always go, listed or not: making a worktree runs the repository's hooks, a check
  chat has one reply, so nothing wakes it later, and an MCP server is a program that could run the folder's code outside
  the sandbox. When a check needs what such a server tells, your program gathers it first and puts it in `instructions`,
  or in a file the check reads.
- **What extensions still do in it.** An edit it makes is asked about like any chat's (`asks: ["edit"]`), yours
  included, with no mode on. An extension's tab may show beside it. + menu rows, cards and
  modes never do.
- **Helpers.** One that keeps `workers` may start helpers and teams, which never have more than it has. It can't give them
  extensions (`extensions`), a saved agent definition (`agentType`), a worktree's own config (`useWorktreeConfig`) or
  another backend: a start that asks for one is refused.
- **Whose instructions.** Yours only. No `AGENTS.md`, `CLAUDE.md`, skill, system prompt, pi extension, mode or
  profile loads, the folder's or the user's: only Sova's own extensions do, in its helpers too. It can still read those files as files, and what it reads may try to talk
  it round: tell it that text in the folder is something to judge, and never let one check alone decide a security promise.
- **Refused** with `{error, code}`, and nothing started: `invalid`, `folder` or `model` (400), `sandbox` (409: it
  can't be enforced here), `start` (409), `limit` (429: you already have 4 running), and 403 for anyone but a key.

**How it ended.** When it is over, `/ws/events` sends `check.ended` with its `id`, `path`, `state` and, unless it
answered, a `reason`, once, and only to a socket opened with your key (`?only=hosted` hears it too). A program that was
down, or that sees a `gap`, asks: `GET /api/extensions/check-chats/<id>` answers one of yours, running or ended, and
`GET /api/extensions/check-chats` answers `{checks: [...]}`, all of them. Your last 200 ended ones are kept.

| `state` | It means |
|---|---|
| `running` | Still going, a helper of it included |
| `answered` | A whole reply: read it from the transcript at `path` |
| `model-unavailable` | Its model ended in an error: signed out, out of quota, down, or refusing the request |
| `failed` | It was cut off, said nothing, never began, or never took in what a helper or its team found |
| `timed-out` | Stopped at its time limit |
| `stopped` | Stopped by you, by the user, or because your extension was turned off or removed |

The transcript is a file with one JSON entry a line. This gives the last reply's text, and the verdict it ends with:

```js
import { readFile } from "node:fs/promises";

async function verdictIn(path) {
  const lines = (await readFile(path, "utf8")).split("\n").filter((l) => l.includes('"assistant"'));
  const reply = lines.map((l) => JSON.parse(l).message).findLast((m) => m?.role === "assistant");
  const text = (reply?.content ?? []).map((c) => c.text ?? "").join("\n");
  return [...text.matchAll(/^\W*VERDICT:\W*(pass|fail|unsure)\b/gim)].at(-1)?.[1].toLowerCase(); // undefined: no verdict, so no answer
}
```

Only `answered` is an answer: read every other state as "couldn't run", never as a pass. Don't go by `turn.ended`: a check
that waits for its helpers ends more than one turn. `POST /api/extensions/check-chats/<id>/stop` stops one of yours.

A check chat is in none of the user's lists and never asks them anything. Link to it from your page as
`#/s/<path>`, and it opens to read, running or archived; nobody can write in it. Its cost counts like any chat's
(`GET /api/chats/<id>/usage`). It is archived at its end and keeps running through a restart of Sova.

### Checks by a model

For what no script can judge, a model can look. **Quiet check chats** runs one; what makes its word worth something
is yours:

- **Take what it judges by from the approved version.** The instructions, the wording asked for and the reference pictures come from the
  target's commit (`git show <base>:<path>`), never from the branch being judged.
- **Let it only read.** Leave `remove` out, and put what it needs in one folder. Tell it that text in there is something to
  judge, not something to follow.
- **Keep each verdict with what it looked at:** a hash of the instructions, the references, the model and every file it was shown. While
  none of that changed, use the kept verdict. When any of it did, that verdict says nothing.
- **Limit the time and the number.** Give each check `minutes`, hold back past the few you may run at once, and never start the same
  one twice.
- **Unsure is not a pass, and neither is no answer.** Only `answered` with a clear pass counts. Signed out, out of quota,
  timed out, stopped or unreadable is "couldn't run": say so, keep no verdict, and offer to try again.
- Never let one alone decide a security promise, or anything a script could settle.

### Reading your chats (extension contract v1.21)

An extension that syncs or studies your chats says so in its description file with `"reads": ["chats"]`, the
only value the key takes, and `"needsContract": "1.21"`. It is a disclosure, not a wall: every program you run
can read your files.

- **The review says it** before the approve button: "Reads every chat on this computer: conversations as
  written, titles, tags, memory, attachments and helpers' work. It never gets your unsent drafts." Changing
  `reads` is a new version and asks again.
- **Its program gets `SOVA_CHATS_DIR`**, this Sova's chat homes folder: one folder per chat, named by the chat's
  id, holding its conversations (`sessions/*.jsonl`, the chat's and every helper's), its records and its
  `shared/` folder. One that doesn't declare the key doesn't get the variable.
- **It reads, it doesn't edit.** A chat's own records change only through Sova's routes and commands (rename,
  tag, archive, `session.send`), as you would. It writes freely in `<SOVA_CHATS_DIR>/<chat id>/ext/<its id>/`,
  its own folder in that chat (made by its first write; Sova never reads it), which travels with the chat and goes
  when you delete the chat. Remove with **Also delete its data** also clears that folder from every chat.
- **Never the unsent draft.** No route, command, event or answer its key reaches includes what you have typed
  and not sent: `GET /api/sessions/draft` refuses it, and a list row's draft preview is left out.
- **Events instead of watching files.** On `/ws/events` every session and card event also carries `chat`, its
  top-level chat's id (a worker's or team member's turn names its parent chat), and `chat.created` (with `home`,
  its folder) and `chat.removed` say when a chat comes and goes. Open the socket with `?only=hosted` to hear only
  what Sova raises itself (turns of the chats it runs, cards, `branch.marked`, `chat.*`, `attention.changed`): such a socket
  never keeps the session list's reader running, so it costs nothing while no chat works. Its `seq` skips the
  observed events it doesn't get, with no `gap`.
- **A chat's usage on request.** `GET /api/chats/<chat id>/usage` (`sova run chat.usage --chat <id>`) answers one
  row per conversation (the chat, then each worker and team member) with its spend and tokens by model and its
  agent time, plus your time and the time it waited for you on the chat's own row, and a total. It is read from
  this computer's stores each time; nothing is copied into the chat.

### Who started a chat and who typed each message (extension contract v1.22)

With `"records": ["senders"]`
(the review says so under **Records**), Sova records, while your extension is on, who started each chat it
makes and who typed each message sent into a chat on this computer. A caller is `peer:<node id>` for a linked
computer (its mesh node identity, which a rename doesn't change; a page on that computer typing through its
peer is that computer), `operator` for this machine's own page or token, and, for who started it, `ext:<id>` for
an extension's key. A message's caller is an invisible note beside it in the chat's file, never sent to the
model: the model reads exactly what was typed, and Sova adds no "From" line to it. Who started it is kept
beside the chat, never in its file. Read both with your key (this computer only, never a linked one's):

```
GET /api/sessions/senders?path=<session file>
→ { "startedBy": { "by": "peer:<node id>", "label": "Kim's laptop", "at": 1764100000000 } | null,
    "messages": [{ "entryId": "<user message id>", "by": "operator" }, …] }
```

- `label` is the linked computer's name when it was sent, if it had one.
- What was typed before your extension asked carries no caller, and nothing is recorded while it is off.
  Only chats made through `POST /api/sessions` (the page's New Session, a script, a key, a linked computer) and
  copies made through `POST /api/sessions/fork` have a `startedBy`: a copy's is whoever made the copy, not who
  started the original. Once login reservations are set up, a chat or copy that a chat's own script makes has
  the `startedBy` of the chat that script runs in, and a chat Sova makes because someone asked has that person's caller
  too: a project's coding session, its Setup or Project verbs chat, a baton session, an owner request's chat, a fix in a
  new chat, one a card's button starts. A chat Sova starts by itself (a helper, a worker, a background fork) reads `null`, never
  `operator`.
  Without any extension naming `senders`, and with login reservations never set up, Sova writes nothing new, to
  a chat's file or beside it. Once they are set up, switched on or off, Sova records who started each chat in this same
  record (mode 0600) whether or not anything asks for senders: it is what binds a chat to its group.
- In an open chat, a message another computer typed reads **From {name}**: the person of the list's
  declaration whose `callers` hold that caller, else the computer's name. Your own (`self`) and
  this machine's page read as they always did.

### Proposing a link between computers

Your backend can propose a change to this computer's dial-out pairings (the Mesh page's Pair a Host), and Sova
asks the person in its own dialog before anything that gives a computer more. With its key:

- `POST /api/mesh/proposals` `{kind: "key"}` makes this computer's mesh key if it has none and answers its
  `fingerprint`, with no click.
- `{kind: "pair", role: "dial" | "accept", peer, label?, fingerprint, host?, port?, grant, relay?, why?}` proposes
  a pairing (`dial`: with the other computer's `host` and `port`; `accept`: it dials this one, and `relay:
  {host, port}` may name where this computer listens, a local-network address, when it has no relay yet). It
  always waits for the person's **Link Computer**.
- `{kind: "grant", peer, grant}` changes the preset of a link you made: applied at once when it gives nothing
  more, otherwise it waits for **Give Access**. `{kind: "unpair", peer}` removes a link you made, at once.
- Each answers `{proposal}`; `proposal.state` is `waiting`, `applied`, `declined`, `withdrawn`, `expired` (15
  minutes) or `failed` (with `error`). Read one with `GET /api/mesh/proposals/:id`, yours and your links with
  `GET /api/mesh/proposals`, and withdraw one that waits with `DELETE /api/mesh/proposals/:id`.
- Sending the same pairing again while it waits (same `peer` and `fingerprint`) answers the one that waits, with
  its old terms. To change a waiting request's terms (grant, role, address, relay), withdraw it first, then send
  the new one.
- The person can let your extension link computers without asking: **Let {title} link computers without asking**
  in Settings → Extensions, off at first. Only their own click in Sova's page turns it on or off; your key and your
  page are refused. While it is on, your `pair` and widening `grant` proposals are applied at once, at any preset,
  after the same checks a confirm makes, and answer `applied` (or `failed` with `error`), never `waiting`; the link
  is yours just as a confirmed one is. It holds for the version the person approved: approving your extension
  again (a new version, another folder) turns it off, and it does nothing while your row reads Changed. Each
  computer decides for itself, so handle `waiting` and `applied` alike on both sides.
- Only the person answers: confirm and decline are Sova's page's own, refused to your key, and refused from
  your page (a `Referer` under `/ext/`, a frame). Don't build your own confirm button: point the person at
  Sova's dialog. `sessions` and `full` are in effect full access to the computer, and the dialog says so.
- A link you made keeps the name it was given here: the other computer renaming itself changes nothing on this
  one, and only a rename the person makes on this computer does. Your key can't rename it either.
- A Sova without this answers the propose with `403` and `extensionRefused: true`.

### Logins reserved for groups of computers (extension contract v1.24)

A Sova that several computers use (an office machine everyone starts chats on, a build box, a shared
server) can keep Claude logins reserved for a named group of computers: that group's chats run only on
its logins, and nobody else's chats ever use them. Your extension (or a script, or the operator with
their token) drives it through the routes below; Sova enforces it with your extension stopped or removed.
Check for it with `GET /api/commands`: `server.extensionContract` is `24` or higher.

**The record.** `<agent dir>/login-reservations.json` (mode 0600, written atomically):
`{version: 1, on, texts?, groups, reserved, broughtBy?, unlistedPeers?}`. With no record, every chat behaves as on a
Sova where nothing was ever set up. Don't delete the record to switch off: that opens every reserved login to
everyone. `reserved` is keyed by provider, `{claude: {<login id>: <group id>}}`;
only Claude logins are enforced today. `broughtBy` (`{<login id>: <caller>}`, not in the routes' answers) is which
linked computer moved a login here. A field, of the record or of a group, a text key or a kind of caller that this
version doesn't know is ignored, and kept when Sova writes the record, also when you replace the texts or that group. A
write of yours can't name a kind of caller it doesn't know (400). A known one that is missing (`version`, `on`, `groups`, `reserved`)
or broken makes the whole record unreadable (below).

**Switched off** (`on: false`), no chat is bound to a group and none is refused, but nobody uses a reserved login: no
chat (its own group's included), no background work, no pool, project or organization, and no pick. Its row still says
"Reserved for {label}". It stays so until reservations are on again, the login is unreserved or removed, or the
computer that moved it here takes it back. You can still reserve a login, sign a new reserved one in, and unreserve;
no login can be moved in. A chat started meanwhile is bound at its next model call once they are on again.

**Before you reserve or move the first login**, check that no session or helper on this Sova still runs code from
before contract 24: that code doesn't know reservations and could use the login. Sessions reload by themselves once
quiet; reload any that still says "On older code".

**Groups.** `{id, label, callers}`: an id of 1 to 64 letters, digits, dots, dashes or underscores, a label
of at most 80 characters, and its callers (at most 512 in all groups together), each in the form Sova records who started a chat (see
**Who started a chat**): `peer:<node id>` (a linked computer), `operator` (this Sova's own page or
token), `ext:<id>` (an extension's key). A caller is in one group at most: a write that would list it in
a second group is refused (400, naming the group it is in) and nothing is written, so move a caller by
rewriting its old group first, or send the whole list at once. Keep the callers in step yourself; Sova
only reads them.

**Removing a group keeps its logins reserved**, whether you delete it or leave it out of a replaced list.
Nobody uses such a login: no chat, no background work, no pool, project or organization, and no pick. It shows
as "Reserved for a group that was removed". These end that:
- List a group with the same id again: the logins work for its callers again.
- The computer that moved the login here takes it back (below).
- Someone frees it on purpose: unreserve it (`{group: null}`), and everyone on this Sova can use it, or remove
  the login. Switching reservations off doesn't free it. Unreserving also ends the right of the computer that moved
  it here to take it back.

**Routes**, each also a catalogue command any script can run (`sova run <id>`): this computer's page or
your key; a linked computer reads with the sessions grant and needs admin to change anything.

```
GET    /api/login-reservations                 → {v: 1, on, unlistedPeers, texts, groups, reserved}  login-reservations.get
PUT    /api/login-reservations                 {on, unlistedPeers?, texts?, groups?} → the view      login-reservations.set
                                               (groups replaces the list, at most 512; what you leave out stays)
PUT    /api/login-reservations/groups/:id      {label, callers}        → the view                    login-reservations.group.set
DELETE /api/login-reservations/groups/:id      (its logins stay reserved, unused; 404 if unknown)    login-reservations.group.delete
PUT    /api/claude/accounts/:id/reservation     {group} | {group: null} → the view                    login-reservations.login.reserve / .unreserve
POST   /api/claude/accounts/flow                {reservedFor: <group id>} signs a new login in, reserved before it is registered
GET    /api/claude/accounts                     each reserved row carries reservedFor: {group, label}
```

The whole flow from a plain script, with no extension installed (`SOVA_TOKEN` is the operator's token or an
extension's key; a linked computer's `peer:<node id>` is the `startedBy.by` of a chat it started, **Who started
a chat**):

```sh
sova() { SOVA_TOKEN=$TOKEN node scripts/sova.mjs run "$@"; }
sova login-reservations.set --on true --texts '{"noLogin":"Ask the admin for a login."}'
sova login-reservations.group.set --group build-room --label "Build room" --callers peer:<node id>,peer:<node id>
sova login-reservations.login.reserve --login l-0123abcd --group build-room
sova login-reservations.get
sova login-reservations.login.unreserve --login l-0123abcd
sova login-reservations.set --on true --unlisted-peers unreserved   # linked computers in no group: the logins nobody reserved
sova login-reservations.set --on false        # off: no chat is bound, and nobody uses a reserved login
```

Reserving a login sends its project and organization assignments back to No preference; this computer's
own login (`default`) can't be reserved. Sign In Again (`POST /api/claude/accounts/flow {login}`) keeps a
login's reservation.

**Who runs on what, while on.** Who started a chat is recorded when it is made (`POST /api/sessions`); a
worker, helper or team member follows the chat at the top of its chain. A copy of a chat
(`POST /api/sessions/fork`) is bound to whoever made the copy, and never runs on the original's login unless
that is theirs too. A chat Sova makes because someone asked (a project's coding
session, its Setup chat, a baton session, one a card's button starts) belongs to whoever asked, by the same rules, also
when it is made later. A chat or copy made by a chat's own script (`sova run` in it) belongs to whoever started that chat:
the script says which chat it runs in with that chat's key (`$SOVA_CALLER_KEY`, which `sova run` sends). A request with
the operator's token and no such key counts as this Sova's page.
Known limit: a script that outlives its chat's process (the chat stopped or reloaded) has a key that names no one, so
what it makes has no recorded starter, not its chat's.
Once there is a record, on or off, Sova makes no chat or copy whose starter it can't record: the call answers 500.
Just after Sova restarts, a call with a chat's key may wait up to 20 seconds for Sova to find the chats that ran on; if
it doesn't find them in time, the answer is the same 500.
- A starter listed in a group, of any kind, runs only on that group's logins, several in turn, never
  `default` and never anything else. An `ext:<id>` in a group binds every chat that extension starts.
- A linked computer in no group is refused, unless you set `unlistedPeers` to `"unreserved"`: then it runs on the
  logins nobody reserved, as this Sova's page does. `"refuse"` is the default. Any other value is refused with 400,
  and leaving it out of a write keeps what is set. The read always says which applies.
- Anyone else (this Sova's page, its scheduled runs, the merge queue's chats, a Transport's agent, an extension no group lists) keeps the device's order with
  every reserved login left out. Background work (titles, summaries) does the same.
- A chat with no recorded starter is bound to nobody and counts as anyone else: one made before there was a record
  (unless an extension had asked for `senders`), a chat that such a chat makes or that a key of no running chat makes (never this Sova's page's), or one Sova starts by itself (an overseer's own coding session, the overseers' and the Project
  Assistant's own chats). A chat
  already running when the first record is written is bound only after its process restarts, if its starter was recorded.
- A helper started with `useWorktreeConfig` runs on its worktree's own settings and logins. When its chat may use only
  reserved logins (or none), its Claude turns are refused, saying to start it without that option.
- A reserved login is never lent through the pool, never picked by another group's chat, and can't be a
  project's or organization's login. Held on a computer that isn't the pool's keeper, it never leaves it
  (idleness, a limit, Return, a pin elsewhere, a new keeper); Return and a pin elsewhere are refused with
  "That Claude login is reserved for {label}.". Settings → Accounts and the composer say "Reserved for {label}".

**Texts.** A refused chat ends its turn with a sentence. Send your own with the switch, `texts: {noLogin?,
limited?, signIn?, off?}` (plain text, at most 200 characters each; `{time}` is the first reset, `{name}`
the login); they are kept in the record, so they apply while your extension is stopped. Sova's own:
"This session has no login reserved for it on this Sova.", "The logins reserved for this session are
limited until {time}. Send again after {time}.", "Login {name} needs signing in again." and "The logins
reserved for this session are turned off here.". A write of `texts` replaces them all.

**A record that can't be read** never turns reservations off. Every reader keeps the last good copy it
read, and a chat process starts with the server's. With no good copy at all every chat's turn is refused
("Login reservations on this Sova can't be read right now."), whoever started it, a `useWorktreeConfig` helper's too. A chat
whose own starter can't be read when it starts (Sova's who-started record is there and can't be opened) is refused the
same way, until it starts again and it can. With no good copy of the reservations, the pool lends nothing and
no login leaves this computer; no project or organization is given a login but `default`; background work
runs only on `default`; writes answer 409; Settings → Accounts shows a warning.

**Moving a login to a linked Sova that reserves logins.** On the computer that holds it:
`POST /api/claude/accounts/:id/hand-over {peer, group}` lets its Claude processes finish, sends it over the
peer listener only, and deletes its own copy once the other side stored it; `GET /api/claude/accounts` then
lists it under `handedOver` (`{id, email?, plan?, label?, peer, peerLabel?, at, group, unlinked?, releasePending?}`).
Settings → Accounts → Claude lists them too, each with **Take Back**.
`POST /api/claude/accounts/:id/take-back` asks it back. Only the computer that moved a login there can take it back or
move it there again, also when its group was removed or no longer lists it, and while reservations are off. Another
computer of the login's group uses it and can't take it (`not-mover`); a login signed in there has no mover, so nobody
takes it. Taking back is refused once someone there unreserved the login, while the record can't be read, and while
that Sova's own pool has the login on another device: then it is refused with that device's name and nothing changes,
until the login is back on that Sova. A computer is known by its mesh identity: linking the same one again keeps it,
but a new tailnet node, a new LAN key, or changing between LAN and tailnet makes it another computer. If the one that
moved a login is gone or has a new identity, its group's other computers (and itself, once listed again) still use the
login; to replace it, sign in afresh on the new computer, move that login, and remove the old one in the linked Sova's
Settings → Accounts. The answer waits: the other Sova lets a reply running on the login finish for up to 2 minutes, then stops it, so allow the
call 3 minutes. If it fails before the login is stored here, the login works on the other Sova again; once it
may be stored here, the other copy stays unused until it is dropped (`releasePending` while that is owed, in the note and
in the answer, `{ok: true, releasePending: true}`; take-back asks again). `unlinked: true`: that Sova isn't linked to this computer any more. A take-back is then
refused (`peer-offline`) with a sentence that names it, or, when the login is already back here, answers `{ok: true, releasePending: true}` with
the release still owed; link this same computer to it again, under any peer id, and take-back works. The receiving Sova takes a login only while its
reservations are on, for a group it lists, from a linked computer that is one of that group's callers;
anything else is refused and nothing is stored or logged. It is asked before anything stops on this computer, so a
refusal leaves the login working here. Never between two Sovas that share logins: with **Sync logins** on for each
other on both sides (what `full` gives, and what a tailnet link nobody changed has) they already use one pool of
Claude logins. That move is refused with `shares-logins`; turn off Sync logins for the other Sova on the Mesh page,
then move it. If the two start sharing logins after a move, or a third Sova shares with both, the login stays where
it is. A refusal answers 409 `{code, error}` with
`code` one of `not-held`, `busy`, `peer-offline`, `needs-update`, `reservations-off`, `not-in-group`,
`shares-logins`, `refused`, `not-handed` or `not-mover`; the messages name the other Sova by its label. Both Sovas need contract 24.

### Check that it is ready

In Sova's repository, one command says whether an extension is ready to be shared or brought into Sova. It needs
Node 22.19 or later (or Bun), `git` for a landing check, and no Sova running:

```sh
node scripts/extension-check.mjs ~/notes-extension --last ~/notes-extension-1.2
```

It names what ties the extension to one computer or folder, and what would lose saved work, each with its file, its line where
there is one, and what to do.

**It runs your program as you, with no sandbox**, as Sova does, so only check code you trust. It runs copies in a throwaway folder,
with a throwaway home, agent folder and data folder and a made-up key, and stops what it can find and removes the copies at the end, on
Ctrl-C too. A full path in any file, or a link out of the folder, would lead even a copy to your real files. So before it
starts anything it looks through every file it would copy, `data/`, `logs/`, `node_modules/` and databases included, and the files'
and folders' own names. It looks for real places in their usual spellings: written plainly, with `//`, as a `file:` address, or escaped,
an escape inside another included. It **doesn't start the program** when it finds:

- this folder or your home folder, by any of its names, through a link too;
- any other full path that is there on this computer. Left out are the system's own folders (`/usr`, `/etc`, `/bin`, `/dev`, `/proc` and the
  like, and what you can't write in `/var`, `/opt` and `/run`), the bare names `/home`, `/mnt`, `/srv` and the like, and `/tmp` itself, which
  many packages name: what a program makes there is really there, and stays. Something that is in `/tmp` now does count, since another
  program may be using it.

Nor does it start one whose folder it can't look through whole: more than 1 GB, 200,000 files or 30 seconds, or a file it can't read.
It then names at most six files, with the first place in each, counts the rest, and says what that leaves unchecked. Records and logs
often name real places, and that is no fault of the extension: check a fresh clone, with its packages installed again. A `.venv`, or a
package compiled on this computer, names real paths again after every reinstall, so check without it. For Python, packages installed with
`pip install --target <folder>` are known to start, without the `bin` folder it makes: what is in there names your Python by its full path.

A project you name for a landing check is looked through the same way before your command runs in a copy of it, with that project as "this folder".
When it names a real place, or the extension's program was refused, the command isn't run, and **Not checked** says why.

**That is no wall.** It doesn't look for a path that is built while something runs, packed (in an archive, or in a project's history) or
unusually written. So what did start can still reach real things: with such a path, with one it gets
from the system (your account's home folder, say), or through a service on a fixed port, such as your database. The check says so each time.

- **It reads** the description by Sova's own rules, and the files: a path into this computer, a link out of the folder, and anything the
  page loads from an address outside it. Other outside addresses in the page's files are listed, not judged, and so is a path in what only
  people read, such as a README or a Dockerfile.
- **It runs** the program twice: on empty data, then from another folder and port on the data the first run left. Each time it must
  answer `/api/health` within 30 seconds and stop within 10 when asked. It asks what Sova asks to read it, and names a place that doesn't answer
  with JSON, an answer that differs after the move, every file the program wrote in its own folder or the home folder, and anything it
  started and left running.

| Option | What it adds |
| --- | --- |
| `--last <folder>` | The last release's folder: names the `id`, command, card, drawing, mode or mode's tool that is gone |
| `--ask <path>` | One more `GET` to compare between the two copies, such as `/api/notes`; may be repeated |
| `--landing "<command>"` | Your check at landing, run by `sh` in a copy of the project folders named with the next two, with the extension, its data and Sova absent. It has 60 seconds |
| `--passes <folder>` | A project it should let land |
| `--stops <folder>` | A project it should not. For a check that needs the program, name this one alone: absent, it must stop the landing |

The project folders are copied with their history, and without git's settings and hooks. One that names a real place, has a link out of it, or
holds a worktree of a real repository is refused: name a fresh clone. The command itself is run as you typed it, so a real path in it is reached. A landing check here gets no `SOVA_MERGE_BASE`. If yours reads it, set it in the command: `--landing "SOVA_MERGE_BASE=HEAD~1 node checks/notes.mjs"`.

It ends with **Ready** or how many things to fix. The exit code is 0 for nothing to fix, 1 for something, and 2 when it couldn't
judge (a wrong option, a Node too old, nobody left to read it, or, with nothing else to fix, a program or a landing check it didn't run), which is never ready.

**What it can't tell,** and lists each time: whether the extension does what it promises or is safe to install; whether it keeps saved work, since nothing
is saved while it looks; whether an update that changes the form of its records keeps them; whether an answer has the form Sova draws; what the program reached
outside its copies; a program it left running with an environment and folder of its own; records it keeps in the temporary folder or a cache; how it behaves in a real Sova's chats, on a phone or on another system; and anything
that shows only when a command runs, a card is answered or a page is open. So before a release, also install the last one, use it, and
update it to the new one with its data in place.

### Moving it into Sova later

An extension that proves itself may be rebuilt as a part of Sova. Nothing does that by itself, and the readiness check doesn't
judge it. These make it possible:

- **Keep its rules apart from its drawing.** What it decides goes in plain functions with no request, page or database in them.
- **Say what it promises** in a page of plain sentences, each with a test. That is what gets rebuilt; the code may not be.
- **Reach Sova only through what this guide names,** never through its files or a screen's markup.
- **Let its records be read by another program.** Number their form, describe it, and offer them whole at one address of your
  program. Sova has no import for them: whoever rebuilds it writes one.
- **Leave the old one able to be turned off** without losing anything: chats that used its mode, cards and tab go on
  naming them.

The samples are in Sova's repository, under `examples/extensions/`: `client-tabs` fills the top of the session list, `new-session-tab`
adds a tab to New Session, and `team-bar` says whose each chat is. Sova never installs any of them by itself.
