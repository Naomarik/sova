# §app/commands — Commands
> Part of the Sova design spec · [overview](../design/overview.md)

Sova's user-visible actions are listed in one catalogue, `shared/commands-catalog.ts`, assembled
from one file per area under `shared/commands/` (`sessions.ts`, `projects.ts`, `overseer.ts`,
`other.ts`, `chat.ts`). Each entry
names an action Sova already has and points at the route that already does it. The `sova` command
line (`scripts/sova.mjs`) lists, describes and runs those entries from a terminal, and streams what
changes in the session list. Extensions add actions of their own under `ext.`. Nothing in the
catalogue intercepts, vetoes or rewrites one of Sova's actions: an entry only adds a way to reach it.
Being listed opens nothing to an agent: an agent gets an action only when it is opened on purpose. A
chat in Create is one such opening: its `sova_settings`, which only prepares a card, and its
`create_guide` are tools and no entries (§chat.create-mode/settings-cards, §chat.create-mode/entries).
The running server serves the catalogue, with its installed extensions' own entries, at `GET /api/commands` (§app/served-commands), and the command line reads it there.

## §app.commands/catalogue — The catalogue

Each entry has an `id`, a `label`, a one-line `summary`, an `effect` (`looks` changes nothing,
`changes` does), its `params`, its `route` (method, path, and whether each param travels in the
body, the query or the path), a `sessionKey` (whether it names a session by `path`, by `id`, or not
at all), a `sessionFile` (`never` touches the session's file, `refuses-live` is refused while a
terminal has the session open, `new` makes a new one) and a `meshNeed`.

- **It points, it never re-implements.** Running an entry is exactly the HTTP request its route
  takes from the web app, as the operator. Its answers, and every refusal, are the route's own,
  word for word: archiving a session open in a terminal still answers "This session is open in a
  TUI, so it stays on top while live. Nothing was archived." A value that travels in the path is
  never `.` or `..` (nor a `%2e` spelling of one): those would take the request off the entry's own
  route, so the request is never made, wherever the entry runs (`sova run` exits 3, a peer's run is refused as off the command's route).
- **The entries**, every id in `shared/commands-ids.json`'s `ids`, in the order they were added:
  `session.list`, `session.get`, `session.read`, `session.create`, `session.title.set`,
  `session.title.reset`, `session.tags.set`, `session.archive`, `session.unarchive`,
  `session.configure`, `session.mode.get`, `session.mode.set`, `session.send`,
  `project.verb.create`, `project.verb.up`, `project.verb.down`, `project.verb.apply`,
  `project.verb.status`, `project.verb.logs`, `project.verb.reset`, `project.verb.teardown`,
  `project.verb.doctor`, `project.verb.conform`, `project.verb.test`, `project.verb.share`,
  `project.verb.revoke`, `project.verb.deploy.check`, `project.verb.deploy.plan`,
  `project.verb.deploy.run`, `project.verb.deploy.status`, `project.verb.deploy.logs`,
  `project.verb.deploy.rollback`, `project.verb.deploy.request`, `project.services.view`,
  `overseer.attention`, `overseer.todo.list`, `overseer.todo.add`, `overseer.todo.update`,
  `overseer.todo.remove`, `models.list`, `extensions.list`, `session.fork`, `session.draft.get`,
  `session.draft.set`, `session.sandbox.set`, `session.tools.get`, `session.context`,
  `session.group.list`, `session.group.create`, `session.group.rename`, `session.group.delete`,
  `session.group.assign`, `session.group.send`, `session.insights`, `worker.resume`,
  `overseer.todo.reorder`, `overseer.todo.clear-done`, `overseer.idea.list`, `overseer.idea.get`,
  `overseer.idea.update`, `overseer.notes.get`, `overseer.notes.set`, `project.overseer.idea.list`,
  `project.overseer.idea.get`, `project.overseer.idea.add`, `project.overseer.idea.update`,
  `project.overseer.todo.list`, `project.overseer.todo.add`, `project.overseer.todo.update`,
  `project.overseer.todo.remove`, `project.overseer.todo.reorder`,
  `project.overseer.todo.clear-done`, `project.list`, `project.get`, `project.create`,
  `project.update`, `project.archive`, `project.unarchive`, `project.preview.off`,
  `project.worktree.list`, `project.worktree.merge`, `project.worktree.remove`,
  `project.files.list`, `project.costs`, `targets.list`, `folders.list`, `cwds.list`, `files.list`,
  `models.favorite`, `usage.costs`, `usage.performance`, `usage.today`, `usage.session`, `chat.usage`,
  `usage.sessions`, `usage.prices`, `usage.prices.refresh`, `insights.usage`,
  `insights.usage.history`, `insights.agents`, `insights.worktrees`, `insights.session.workers`,
  `insights.session.inbox`,
  `sova.health`, `settings.sova.get`, `settings.models.get`, `settings.provider-limits.get`,
  `settings.align.get`, `settings.delegate.get`, `settings.spec.get`, `settings.team.get`,
  `settings.summarizer.get`, `settings.overseer.get`, `settings.memory.get`,
  `settings.subagents.get`, `settings.align.set`, `push.test`, `chat.stop`, `chat.compact`,
  `chat.rewind`, `chat.regenerate`, `chat.queue.remove`, `chat.reload-code`, `audit.list`,
  `chat.mode-command`, `org.owner.request.chat`, `org.owner.request.done`,
  `org.owner.request.decline`, `settings.assistant-default.set`, `session.offers.get`,
  `session.offers.show`, `session.offers.choose`, `session.offers.snooze`,
  `session.offers.unsnooze`, `project.offers.list`, `project.settings.get`,
  `project.settings.history`, `project.settings.undo`, `project.settings.propose.withdraw`,
  `project.overseer.settings.set`, `project.claude-login.get`, `project.claude-login.set`,
  `org.claude-login.get`, `org.claude-login.set`, `server.restart`, `session.card.post`,
  `session.card.get`, `session.card.answer`, `project.cards.list`, `session.cleanup`,
  `session.title.auto`, `session.title.shorten`, `session.worktree.summary`,
  `session.worktree.status`, `session.worktree.retirement`, `session.worktree.restore`,
  `session.worktree.remove`, `session.diff.summary`, `overseer.get`, `overseer.memory.get`,
  `project.overseer.get`, `project.overseer.actions`, `project.overseer.memory.get`,
  `insights.usage.refresh`, `schedule.list`, `playbook.list`, `draft-spec.list`,
  `project.verb.release.status`, `project.verb.release.logs`, `project.verb.release.request`,
  `project.verb.release.start`, `project.verb.release.step`, `project.verb.release.notes`,
  `project.verb.release.continue`, `project.verb.release.retry`, `project.verb.release.publish`,
  `project.verb.release.abandon`, `project.verb.release.withdraw`, `mcp.servers.list`,
  `mcp.server.status`, `project.verb.release.note`, `project.coding.start`, `project.icon.get`,
  `project.icon.upload`, `project.icon.letters`, `project.icon.remove`,
  `project.merge-queue.landing-summary`, `project.merge-queue.history-summary` (the queue's counted
  history, §app.merge-queue/history-summary), `project.glance`, `session.job.list`,
  `session.job.stop`, `session.pairs.list`, `session.pairs.unpair`, `session.pairs.resume`,
  `attention.dismiss`, `attention.undismiss`, `project.copies.running`, `usage.time`,
  `project.merge-queue.dry-run.start`, `project.merge-queue.dry-run.stop`, `project.merge-queue.fix`,
  `project.merge-queue.fix.new-chat`, `project.verb.merge.stop-try`, `settings.search.get`,
  `settings.search.set`, `settings.search.local.start`, `project.verb.merge.add-set`,
  `session.scratch.create`, `session.scratch.delete`, `session.scratch.delete-all`,
  `login-reservations.get`, `login-reservations.set`, `login-reservations.group.set`,
  `login-reservations.group.delete`, `login-reservations.login.reserve`,
  `login-reservations.login.unreserve` (§app.claude-logins/reserved).
  `session.spec.review` starts or retries independent review for a local session:
  `POST /api/sessions/spec/review` with `path` and `action` (`start` or `retry`). It never
  submits a verdict or authorizes landing. `GET` on that path with the session `path` reads status
  only (`summary=1` omits detail). Neither operation is available to peers or on public shares
  (§app.subagents-pane/spec-tab).
  `project.verb.merge.add-set` is Land All and Land All in Order, the verb `merge.add-set`
  (§app.merge-queue/land-set), passing only on your own click (§app.access/your-click).
  `project.merge-queue.dry-run.start` is Run Dry Run and Run Dry Run Again, `project.merge-queue.dry-run.stop`
  Stop Dry Run (§app.merge-queue/dry-runs), `project.merge-queue.fix` and `project.merge-queue.fix.new-chat`
  Fix and Fix in New Chat (§app.merge-queue/fix), and `project.verb.merge.stop-try` the verb
  `merge.stop-try`, the stop verb (§app.project-services/merge-verbs).
  `chats-folder.get`, `chats-folder.preview`, `chats-folder.move` and `chats-folder.cancel` are the
  Chats folder row, its dialog's preview, Move Chats and Cancel Move (§app.chat-homes/chats-folder);
  the move and its cancel pass only on your own click (§app.access/your-click).
  `project.merge-queue.scan.set` and `project.merge-queue.scan.clear` set the scan for private names
  and secrets (in the project file or as this computer's override) and clear this computer's override
  (§app.merge-queue/scan-setting); both pass only on your own click in the page.
  `attention.dismiss` and `attention.undismiss` are Needs you's Dismiss and its Undo
  (§app.session-list/needs-you-dismiss), `meshNeed` `full`.
  The `project.verb.*` ids are made from the verb lists of `shared/project-contract.ts`, so a new
  verb is a new entry. The in-chat actions are the `chat.*` entries (§app.chat-actions/catalogue),
  and `chat.mode-command` runs a project mode's command (§chat.mode-menu/project-mode-commands).
  `insights.session.inbox` reads a team member's inbox (§app.subagents-pane/member-inbox).
  Running `audit.list` reads Sova's record of who ran what (§app.command-audit/list). The
  `org.owner.request.*` entries are an owner request's Start Chat, Mark Done and Decline
  (§app.project-assistant/request-chat). `settings.assistant-default.set` sets the Project
  Assistant's default model (§app.project-assistant/models). The `session.offers.*` entries read
  a session's offer cards, show one from another chat, click a button, and set or clear Not Now;
  `project.offers.list` is the project page's Offers list (§chat/offers). The `design.*` entries list
  a chat's designs, read a page, change a run's Setup, hide or show a provider on its Setup card, Start Creative Director, message, refine, retry,
  stop, remove, restore or delete a design, message the Creative Director, and read what the designs
  were told, the Lookbook-wide ones named for the Lookbook
  (§chat.design-mode/commands); a Lookbook brief's
  Start, answers and edits, the Creative Director's questions, bringing images in and an image's own note
  are the person's click and no entry (§app.access/your-click). Approving an offers
  file's run buttons, a profile's powers or a schedule is a trust grant and no entry
  (§chat.offers/approval, §chat.profiles/trust, §chat.schedules/approval). `session.sandbox.set`
  and `project.overseer.settings.set` stay entries, and answer a lowering or a power turned On with
  their route's refusal, as `server.restart` does for anything but the page (§app.access/your-click). The `project.settings.*`
  entries read a project's settings and their history, undo a change and dismiss a Settings change card;
  `project.overseer.settings.set` is the project overseer's settings PATCH (§app.project-overseer/settings).
  Applying a card is a trust grant and no entry, a Sova-wide card's `POST /api/settings/apply` included;
  `settings.cards.get` and `settings.cards.withdraw` read and withdraw Sova-wide cards. The `*.claude-login.*` entries read and set the
  Claude login a project's, or an organization's projects', new chats start on
  (§app.claude-logins/project-login). The `session.card.*` entries raise or update a transcript
  card, read a session's cards and answer one (§chat.transcript-cards/raise-command), and
  `project.cards.list` is the project page's Cards section (§chat.transcript-cards/files); trusting a
  project's or an extension's cards is a trust grant and no entry (§chat.transcript-cards/trust).
  `mcp.servers.list` and `mcp.server.status` read the MCP server list and one server's status
  (§app.mcp/reads); approving, adding or editing a server and signing in to one are the page's and
  no entry (§app.mcp/approval). `project.coding.start` starts a chat in a project, a home card's
  New Chat, and the `project.icon.*` entries read and set a project's icon
  (§app.project-commands/projects-sweep, §app.projects/icon). The `session.pairs.*` entries list the
  Overseer's pairings in force, end one and resume a paused one, as a paired chat's line does
  (§app.overseer/pairs); making a pairing is the Overseer's alone and no entry. Running a command from a chat's message box
  is no entry either: only that box starts one, so no script or chat can (§chat.shell-mode/who).
  Listing and stopping them are entries, `chat.shell.list` and `chat.shell.stop` (§app/chat-actions),
  so the Overseer and scripts can find a chat's running commands and stop a hung one; they only list
  and stop. `session.shell.output` reads a finished command's whole output (§chat.shell-mode/card).
- **Its mesh reach is its route's.** Each entry's `meshNeed` is the capability the peer listener's
  classifier gives its method and path (§mesh.peers/grants), and a test fails when they differ.
- **Never a door the operator keeps closed.** No entry targets the peer routes (`/api/peer`,
  `/peer`), the token routes (`/api/auth`), the share pages (`/h`, `/i`, `/s`) or the extension
  proxy (`/ext`).
- **Ids are append-only.** Every id ever shipped stays in a committed list; an id is never removed,
  renamed or given to another action. Core ids never start with `ext.`. An id whose action is
  removed is retired, never deleted: it moves from `ids` to the same file's `retired`, which is
  append-only too, and no entry may ever use it again. Retired: `settings.agents.get` (Settings →
  Agents, removed before it was released), and `session.tags.backfill`,
  `session.tags.backfill.status` and `session.tags.backfill.cancel` (their routes went with
  automatic session tags, §app.decisions/backfill, before the entries were released), and
  `session.worktree.cleanup` (nothing lists or removes worktrees by name since automatic retirement,
  §chat.worktrees/cleanup).

## §app.commands/cli — The `sova` command line

`node scripts/sova.mjs list [--json] [--session <id|path>]` prints every entry, the extensions'
included, and with `--session` the commands of that chat's project modes that are on
(§chat.mode-menu/project-mode-commands); `describe <id>` prints one entry as JSON;
`run <id> [--<param> <value>]… [--session <id|path>] [--json '<object>' | --json -] [--host <peer>]`
runs one and prints the route's JSON answer on stdout; `watch [--events a,b] [--since <stream>:<seq>]`
streams changes (§app.commands/watch).

- **Run from a checkout**, as `node scripts/sova.mjs`. The installed launcher named `sova`
  (§app.access/callers) is a different program and doesn't run these commands.
- **This machine only.** The server is `--url`, else `$SOVA_URL`, else
  `http://127.0.0.1:$SOVA_PORT` (4800); a chat Sova runs has `$SOVA_URL` set to its own server
  (§app.chat-processes/supervision). Any host but `127.0.0.1`, `localhost` or `::1` is refused
  before a request is made. It sends the token as `x-sova-token`, read as every script reads it
  (§app.access/callers), and in a chat Sova runs the chat's own key beside it as `x-sova-caller`.
  `run` names its command on the entry's request as `x-sova-command: <id>`; both headers only say
  who ran what (§app.command-audit/attribution), except that, once login reservations are
  set up, a session or copy made with a chat's `x-sova-caller` belongs to whoever started that chat, or
  to no one once that chat's process has ended (§app.claude-logins/reserved-chats), and a request
  carrying it can't approve a project mode's hooks
  (§chat.mode-menu/project-mode-hooks) or give any approval of §app.access/your-click. `run --host <peer>` (or `sova --host <peer> run
  <id>`) runs the command on a mesh peer through this machine (§mesh.peers/remote-commands).
- **Sessions by id or path.** `--session` takes either. Where the route takes a path, an id is
  turned into one through `GET /api/sessions/summary?id=`; where it takes an id, a path is turned
  into one the same way the list names it.
- **Exit classes**, as `sova-project`'s: 0 done; 1 failed (no answer, a 5xx, an answer that isn't
  JSON); 2 refused (a 401, 403 or 409, a host that isn't this machine); 3 invalid (a usage mistake, an
  unknown id or param, a 400 or 404); 4 busy (a 423 or 429); 5 outcome unknown, for an in-chat
  action only (§app.chat-actions/never-replay). A project verb exits by its own result code.
- **The same in a chat and outside one.** It never checks where it runs. In a chat, an entry that
  only looks takes the chat's own session (`SOVA_CHAT_ID`) when `--session` is left out; an entry
  that changes something always needs `--session` named.

## §app.commands/watch — Changes as a stream

`sova watch` changes nothing. It reads Sova's event stream when the server has one (§app.served-commands/watch); otherwise it opens `/ws/watch?feed=sessions` with the token header and prints
one JSON object per line: each frame the feed sends, as `{"event":"feed","frame":…}`, and the
changes it works out itself. It reads `GET /api/sessions` once to start from, then again after each
`list_changed` or `marks` frame (one read at a time, a burst folded into one more read), and prints
what differs between two reads: `created`, `removed`, `renamed`, `tagged`, `archived` (with
`archived: true` or `false`), `turn.started` and `turn.ended`, each with the session's `id`, its
`path` and `at`. `--events` keeps only the names it lists.

- **Best effort.** Without the event stream (§app.served-commands/watch), the changes are the difference between two reads of the list, so a turn that
  starts and ends between two reads is never printed, and two renames between reads print once,
  with the last title. `turn.*` follow the list's `busy`, which only sessions this server runs set.
  The list leaves out an empty session (no message of the user's yet), so a new one is `created`
  only once it is listed.
- When the socket closes it says so on stderr and exits 1.

## §app.commands/extension-commands — An extension's own actions

An extension's manifest entry (§app.extensions/manifest) may carry
`commands: [{name, label, summary, params, menu?}]`. Each valid one is listed as `ext.<extension id>.<name>`,
with `effect: changes`. Its optional `menu` key puts it in a menu of Sova's too
(§app.extensions/session-menu).

- `name` is `[a-z0-9][a-z0-9-]` up to 48 characters; `label` and `summary` are text; `params` is an
  object of `{type, description?, required?}` with `type` one of `string`, `number`, `integer`,
  `boolean`, `array` or `object`. A command that isn't valid is left out alone, and so is a second
  one with the same name; the rest of the extension stays.
- Since ext-contract-v1.18 a command may also carry, for the Overseer
  (§app.overseer/extension-commands): `overseer: true` (the Overseer may be given it), `description`
  (text for a model, 1–1,000 characters, line breaks allowed, no other control characters) and
  `job: true` (running it starts a job the extension reports on later). A bad value for any of
  them leaves out only that key, never the command. Nothing else changes for a command that
  carries them: the command line lists and runs it as before, and a command without them reads
  exactly as before.
- Its id is always under `ext.<extension id>.`, so an extension can never name, replace or shadow
  one of Sova's own entries.
- Running one is `POST /ext/<id>/api/commands/<name>` with the params as a JSON object, through
  Sova's extension proxy (§app.extensions/serving), which takes Sova's token off before the
  backend sees the request. The answer is the backend's, printed as it came.
- The command line reads the manifest file itself (`SOVA_EXTENSIONS_FILE`, else
  `<agent dir>/sova/extensions.json`), leaving out an entry marked `off`; the proxy still refuses any
  entry that isn't active (§app.extensions/loader). The server applies the same rules to list them in
  `GET /api/extensions`'s `offers` (§app.extensions/offers), where a reply chip's action is checked
  against them (§app.commands/reply-slot).

## §app.commands/reply-place — The reply place

What hangs under a delivered message is one place, the **reply place**, with two lanes in a fixed
order: Sova's own built-in contributions first, trusted and interactive, then what extensions add,
walled off. Sova's message actions (Copy, Share, Rewind or Regenerate, Fork:
§chat.transcript/message-actions) are its built-in contribution, drawn exactly as the strip was
before the place existed. Extensions add only under replies, after the strip
(§app.commands/reply-slot), never under your own message.

- **One component draws it.** A delivered message's strip and its extension lane are drawn only
  through the place; no feature hangs a second strip of its own beside it. A new Sova action under
  a message is one more built-in of the place.
- **Nothing extra without an extension that adds to replies.** Unless an installed, running
  extension's offers name `reply` (§app.extensions/offers), the place makes no request, holds no
  answer, and draws exactly what the strip drew before: the same buttons, order, labels,
  conditions, keyboard behaviour, classes and DOM.
- **Asked per session, never per reply.** Each extension whose offers name `reply` is asked once
  when the view has its session, again when the set of such extensions changes, once more when a
  run in that chat ends (a watched session, having no run of its own here, is asked when the view
  opens), and after one of its own chips' actions ran: `GET /ext/<id>/api/screens/reply?session=<id>`
  through the proxy. Its answer covers the whole session, keyed by entry id. A session on another
  host is never asked about: an extension is this host's.
- **The queued message's Remove is not in the place**: it is about the outgoing queue, not about an
  entry.

## §app.commands/reply-slot — What an extension adds under a reply

Under a reply, after Sova's own message actions in the reply place (§app.commands/reply-place), an
extension whose offers name `reply` may add **chips** and one **walled-off frame**. Each addition
names its extension.

- **The answer.** One JSON answer per extension for the whole session:
  `{"entries": {"<entry id>": {"chips": [...], "content": {...}}}}`, where an entry id is the reply's
  id in the session file (a transcript row's id up to its first `:`). Each entry is validated on its
  own; an entry id that isn't `[A-Za-z0-9_-]` up to 128 characters, or past the first 2000 entries,
  is dropped. The answer is read as it arrives and dropped whole past 1 MB.
- **Chips are data Sova draws in its own style:** a label of at most 24 plain characters (letters,
  digits, spaces and plain punctuation, never `<`, `>`, quotes or `&`), a tone (`ok`, `warn`,
  `error`, `info`, `muted`; every tone but `muted` with Sova's dot and the word), an optional icon
  from Sova's own icon names, and exactly one of an `http(s)` link, opened in a new tab, or one of
  the extension's own declared actions (its `offers.commands`). At most 3 chips from one extension
  and 6 under one reply. A chip that breaks a rule is dropped on its own. A chip whose label is one
  of Sova's own action names (Copy, Share, Rewind, Regenerate, Fork, Remove, or their button
  labels) is dropped too, as is an icon that stands for one of them, so a contribution never
  imitates, replaces or hides Sova's buttons.
- **An action asks first, then runs once.** A chip with a `confirm` sentence arms on the first
  press: the chips give way to the sentence with the extension's title, a button with the chip's
  label, and `Cancel`; focus moves to that button, and Esc or `Cancel` puts the chips back. Running
  it is `POST /ext/<id>/api/commands/<action>` with `{"session", "entry"}` through the proxy, then
  the extension is asked again. A failure stays under the reply in the error colour, and is
  announced: "{title} answered HTTP {status}." or "{title} isn't answering." No answer within 10
  seconds is "{title} isn't answering.", so one hung backend never keeps the reply's other chips,
  other extensions' included, waiting.
- **The frame is a picture, walled off.** It is `sandbox=""`: no scripts, no forms, no popups, no
  top navigation, no meta refresh, and an opaque origin, so no cookies, no storage and no way to
  reach Sova, its token or the page. Scripts stay off because a scripted frame can navigate itself
  away, and the request leaves before the page could stop it. Its document starts with the CSP
  `default-src 'none'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src
  data: blob:` and DNS prefetch off, before any of the extension's markup; the same CSP is the
  frame's `csp` attribute, which browsers that support it (Chromium) also hold any later document
  to. It sends no referrer, takes no pointer and no keyboard focus, so no link inside it can be
  followed. Should it load a second document anyway, it is removed at once and its extension is
  muted until the page reloads. Its height is the one it declared, held between 32 and 320 px,
  and its document is at most 64 KB.
- **The reply never waits.** Nothing is drawn until an answer lands. Each extension gets 2 s; an
  answer that is late, malformed, too large or throws is dropped whole while that extension's last
  good answer stays, and a newer ask supersedes one still out without counting against it. An error
  boundary around the slot means a failure there renders nothing while the reply renders as before.
- **The user's switch, and Sova's.** The user turns one extension's additions off, or back on, from
  its page (§app.extensions/page), and the page remembers it; they leave every reply at once. An
  extension whose answers are dropped, or have a part dropped, 3 times in a row, or whose frame
  navigated, is muted: no longer asked, and nothing of it drawn, until the page reloads.

## §app.commands/opted-out — Areas left as is, by choice

Every route the main listener registers is a catalogue entry's, in a class that is not a command,
or pending: not yet a command, on a list that only shrinks, so a new route that arrives pending
fails the inventory test. One of those classes is the areas the user chose not to make scriptable,
"Left as is, by choice": every route under `/api/` in `orgs`, `outreach`, `mesh`, `session-shares`,
`public-links`, `previews`, `shares-overview`, `tours`, `voice`, `settings`, `claude`, `profiles`,
`push`, `updates`, `themes`, `visitor-logging`, `baton`, `monitor`, `provider-limits` and
`services`. They are named in one list, `OPTED_OUT` in `server/commands-inventory/scan.ts`.

- **A route there is never pending**, and a new route there needs no catalogue entry.
- **An entry still wins.** A route there that a catalogue entry points at stays a command (the
  `settings.*` entries, `push.test`, `project.preview.off` and the `org.owner.request.*` ones), and
  that is no error there, while an entry on any other class's route is one.
- **It overlaps no other class.** A route that matches it and another class is an error.
- **The core areas keep the default.** Sessions, projects, the Overseer with its to-dos and ideas,
  and chats are not on the list: a new user-visible action there still gets a catalogue entry, and
  their routes not yet converted stay pending.
- **Taking an area back** is removing its name from the list. Its routes not yet converted then turn
  pending and fail the inventory test by design, so the same change converts them, or lists each
  one still left as is on the list as a single `METHOD /path`.
- **Adding an area is the user's decision.** The inventory test's failure names the list as a way
  out only for an area already on it, never as a fix for a new one.
