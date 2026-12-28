---
watches: ["server/app.ts", "server/project-services/routes.ts", "shared/project-contract.ts", "shared/commands-*.ts", "shared/commands/*.ts", "shared/extension-offers.ts", "scripts/sova.mjs", "src/lib/reply-slot.ts", "src/lib/reply-place.ts", "src/components/ReplyPlace.tsx", "src/lib/menu-place.ts", "src/components/MenuPlace.tsx", "src/components/SessionRowMenu.tsx", "src/lib/row-place.ts", "src/components/RowPlace.tsx", "src/lib/plus-menu.ts", "server/extension-read-again.ts"]
alsoUpdate: ["shared/commands-catalog.ts", "shared/commands-ids.json", "agents/server/commands/overview.md", "docs/customization.md"]
---
# Commands and extensibility

Sova's user-visible actions as one catalogue of plain data, the command line that runs them, and
what extensions may add. The point is that a new action is reachable from a script, a later server
list, or an extension, by default, without anyone re-implementing it. Spec: `§app/commands`.

## What lives here

- `shared/commands-catalog.ts`: the catalogue. Each entry names an existing route (method, path,
  where each param goes), its `effect` (`looks` or `changes`), how it names a session
  (`sessionKey`), whether it can touch a session's file (`sessionFile`) and its `meshNeed`. Pure:
  it imports only `shared/project-contract.ts` (the `project.verb.*` family is made from `VERBS`
  and `DEPLOY_VERBS`, its params from `VERB_PARAMS` and `VERB_FLAGS`, the table the agents' verb
  tools are made from too). Erasable syntax only, with `.ts` import extensions, because the command line
  loads it through Node's type stripping.
- `shared/commands-ids.json`: every id ever shipped. Append-only: `ids` are the live entries'; an id
  whose action is removed is retired, never deleted (below).
- `shared/commands/chat.ts` (spread into `other.ts`'s `OTHER_ENTRIES`) and `server/chat-actions.ts` (`§app/chat-actions`): the in-chat actions
  (`chat.stop`, `chat.compact`, `chat.rewind`, `chat.regenerate`, `chat.queue.remove`,
  `chat.reload-code`), all on `POST /api/chat/action?path=&wait=`. The route hands the chat the frame
  its button sends, through a chat socket's own path (`server/ws.ts` `recordFrame`), once the chat's
  hello is in and at most once, and answers with the reply naming its request id. Past the wait, or
  when the chat restarts or reconnects first, it answers 202 `unknown` and nothing sends it again; the
  command line exits 5 then (below). A chat that never opens, or goes away before the frame went
  over, answers 503 `not-sent` ("The chat did not open; nothing was sent."), exit 1. A session a terminal holds is refused before any chat is asked;
  Stop and Reload Now on a chat that isn't open start nothing; an action stamps no seen mark.
- `docs/commands.md`: the generated inventory of every route (catalogue, not-a-command class, the
  areas left as is among them, or a pending row that may only shrink); `node scripts/commands-inventory.mjs` regenerates it and
  `--check` fails when it is stale (`server/commands-inventory.test.ts`).
- `shared/commands-ext.ts`: an extension's `commands` manifest key, as the command line reads it.
- `shared/commands-watch.ts`: `sova watch`'s lines: from the event stream (`/ws/events`,
  `fromStreamFrame`: the diff's fields plus `source` and `cursor`) and, as the fallback, a pure
  diff of two list reads.
- `server/commands-routes.ts`: `GET /api/commands` (`§app.served-commands/route`), the catalogue as
  the running server knows it: core entries, then each installed extension's offered commands
  (`server/extensions.ts` `installedExtensionCommands`, the manifest only, no backend probe), then
  the server's version. Main listener only (`full` on the peer listener, no route on the share
  listener). It is the inventory's `catalogue` class, not a catalogue entry.
- `scripts/sova.mjs`: the command line (`list`, `describe`, `run`, `watch`); its header documents it.
  Not the installed launcher named `sova`. Its exit classes are sova-project's (0 done, 1 failed,
  2 refused, 3 invalid, 4 busy) and, for `chat.*` only, 5. Exit 5: the action was handed to the chat
  but its outcome is unknown; it was not and will not be retried. That is a 202 `unknown` answer, or
  a connection that opened and then broke before any answer; one that never opened stays exit 1.
  `list` and `describe` print the served list and fall back
  to the checkout's copy; `watch` reads the event stream and falls back to the list diff.
- `server/caller-keys.ts` and `server/command-audit.ts` (`§app/command-audit`): who ran what. Each
  chat process gets its own key in `SOVA_CALLER_KEY` (issued at launch in `server/chat-host.ts`, kept
  hashed, naming its chat only while the supervisor tracks that process). `scripts/sova-token.mjs`
  sends it as `x-sova-caller` beside the token; the gate never reads it. Each call that shows the
  token in `x-sova-token` leaves a row `{at, caller, command?, method, route, status}` (the route as
  registered, never params; `sova run` names its command in `x-sova-command`), written off the
  request path and rotated; `audit.list` (`GET /api/audit`) reads it; a `/ws/events?with=command.ran`
  socket hears each row live. `scripts/chat-key-census.mjs <sessions dir>` counts what past chats
  ran with the operator's token, printing only names Sova defines.
- `server/extension-keys.ts` (`§app.extensions/backend-key`): each installed extension's own key, a
  credential its backend sends in `x-sova-token` (the gate takes it everywhere the token goes but
  `/api/auth/*`; never as a cookie; the peer listener never reads it). Its calls are rows with the
  caller `ext:<id>`. Kept in step with the manifest by a 3 s sync that closes a revoked key's sockets; with nothing
  installed and no key kept the timer stops and a watch on the manifest's folder wakes it.
- `shared/extension-offers.ts`: what an extension offers (its manifest `commands` and `screens`),
  validated and bounded on the server into `GET /api/extensions`'s `offers` field
  (`ExtensionInfo.offers`). The one mechanism every place on Sova's screens reads: a place asks only
  the extensions whose `screens` name it. `SCREEN_PLACES` lists the places.
- Places on Sova's screens. Each has Sova's own built-ins first (trusted, interactive) and then what
  extensions add (walled). `reply`, under a delivered message, and `row` (below):
  `src/lib/reply-place.ts` (the place, its built-ins and the extension lane: one request per such
  extension per session, keyed by entry), `src/components/ReplyPlace.tsx` (draws it: `MessageActions`
  for the built-ins, then `ReplySlot`), `src/lib/reply-slot.ts` and `src/components/ReplySlot.tsx`
  (an extension's answer validated into chips Sova draws and one sealed static frame).
- The row place, `row`, line 3 of a session row in the sessions pane (`§app.extensions/row-chips`):
  `src/lib/row-place.ts` (its built-in, the readiness badge in `ROW_BUILT_INS`; the chip validator
  and caps; the lane, one request per such extension for the whole list, keyed by session id, at
  most once per 10 s on a list change; its own off switch and auto-mute, the reply slot's policy
  under `ROW_OFF_KEY`), `src/components/RowPlace.tsx` (`RowPlaceView` draws the built-ins exactly
  as the row always drew its badge, then `RowAdded`, plain text, never a control: the row is the
  link). The pane (`Sidebar.tsx`) runs the one lane and hands it to every row through
  `RowPlaceContext`.
- The list place, `list`, a declaration about the whole list (`§app.extensions/list-place`, contract
  v1.22): `src/lib/list-place.ts` (the validator: people with 2 letters and callers, the owner label
  key, you; the lane, `createPlaceAnswers` in `row-place.ts` with the row place's pacing, timeout and
  mute, its own switch under `LIST_OFF_KEY`; the first good declaration wins; it names the owner's
  label pair the row reads carry, `src/lib/labels-ask.ts`, kept per browser under `sova:labels-read`
  so a reload starts labelled and the declaration arriving reconnects and redraws nothing), `src/components/ListPlace.tsx` (Sova's own
  owner mark on a row, any host's, and the person menu in the pane's foot beside the host menu).
  App runs the one lane and hands it down through `ListPlaceContext` (the transcript reads its
  callers). With no extension naming `list`: no request, no timer, no node, and today's URLs.
- The top of the session list, `list-top` (contract v1.25), between the search field and the list:
  `src/lib/list-top.ts` (the answer's rules, which option counts, what fits in two lines; a control that
  isn't drawn filters nothing), `src/lib/list-top-filter.ts` (which rows pass, what is hidden, each
  option's count, one pass per change), `src/lib/list-top-page.ts` (its own lane: a slow extension keeps
  its last controls and is asked again with back-off, never muted; three malformed answers in a row take them
  away; the last answers and the person's choices are kept per browser). Its options' pairs join the list
  place's in `src/lib/labels-ask.ts`, the one owner of the page's 16, and an option filters only once rows read
  with its pair have arrived (`noteLabelsRead`). App makes the one lane and hands it down through
  `ListTopContext`. With no extension naming the place: no request, no timer, the pane's own rows.
- The labels place, `labels` (contract v1.26, `§app.extensions/shown-labels`), a declaration naming up to 4
  of an extension's own label keys to show on session rows and in the open session's head:
  `src/lib/label-show.ts` (the answer's rules, the display check that drops Unicode format characters and
  Sova's own row words, the order and caps across extensions), its lane `createPlaceAnswers` in
  `row-place.ts` with the row place's pacing, timeout and mute, its own switch. Its pairs are the third
  remembered set in `src/lib/labels-ask.ts`, after the owner pair and the list-top pairs. Every list of
  session rows draws the row line (sessions pane, Agents board, a project's Sessions tab); `SessionView.tsx`
  draws the head line, and a workspace pane adds the labels to its name's hover text only. Plain text only.
  With no extension naming the place: no request, no timer, no extra pair, rows and heads unchanged.
- The New Session place, `new-session`, a tab after Sova's own in New Session (`§app.extensions/new-session-tab`,
  contract v1.23): `src/lib/ns-ext-tab.ts` (the answer's validator, asking each such extension once per
  opening, the frame's messages, the blocked-host rule), `src/lib/start-session.ts` (the start request,
  its run and the page's one guard; `start-session-sova.ts` binds it to `createSession`), the tab model in
  `src/lib/new-session.ts` (`tabsForHost`/`whereForHost` with extension tabs), and
  `src/components/NewSessionDialog.tsx` (the frames, the held Host, the main button). Sova's own tabs are
  its built-ins and stand first; with no extension naming the place: no request and today's strip.
- The session pane place, `session-tab`, a tab after Sova's eight in the session pane (`§app.extensions/session-tab`,
  contract v1.27): `src/lib/session-ext-tab.ts` (the answer's rules, New Session's; when each such extension is
  asked; the switch and the mute), `src/lib/pane-tabs.ts` (the one entry type, `PaneTab`, for Sova's tabs and
  extensions'; which tab shows), `src/components/SessionPane.tsx` (one strip and one panel for both: an entry says
  what it draws and whether it stays), `src/components/SessionExtTab.tsx` (the frame and what Sova tells it; it takes
  no message). `openExtensionTab(extensionId, route?)` in `src/lib/open-extension-tab.ts` opens the pane on such a
  tab from beside a chat. Only Sova's own tabs have shortcuts and palette rows (`TABS`). With no extension naming
  the place: no request and Sova's eight tabs.
- Read again (`§app.extensions/read-again`): `POST /api/extensions/read-again`, an extension's key only
  (`server/extension-read-again.ts`: what it may name, 30 a minute, `onReadAgain` for server-side places; an `asks.*`
  place counts once `setReadAgainAsks` is given what declares it). An open page hears a `session-tab` one
  as the feed's `extension_read_again` frame (`src/lib/read-again.ts` `onReadAgain`, and `onReadAgainGap` after the feed
  was down).
- The `ready` ask (`§app.extensions/ready-ask`, contract v1.34), a question the server asks, no place on a screen:
  `server/ready-ask.ts` (who is asked, what an answer is kept as, one commit's answer only, reading again) on its real
  sources in `server/ready-ask-live.ts`; the answers live with the mark in `ready-to-land.json`
  (`server/ready-to-land.ts` `DoneMark.said`). `server/merge-readiness.ts` asks after a mark is kept and answered, adds
  the lines last (`cautions`, Sova's own first; nothing that decides a branch reads them) and tells the chat once.
  `shared/ready-asks.ts` has the lines' words, `src/components/BranchCautions.tsx` draws them everywhere.
  `branch.marked` leaves from `server/branch-marks.ts`.
- Menu places: a menu Sova's own items and extensions both add to. There are two. `composer`, the message box's +
  menu (`§app.extensions/plus-menu`): `src/lib/plus-menu.ts` `plusMenu` is its one list, Sova's rows then the
  extensions', drawn by `src/components/ComposerMenu.tsx`. `session`, the Agents board row's ⋯ menu: `src/lib/menu-place.ts` (built-ins, which commands are entries
  (`"menu": "session"` on a manifest command, `MENU_PLACES` in `shared/extension-offers.ts`), the
  8-row cap, and running one through the proxy), `src/components/MenuPlace.tsx` (draws
  `MenuBuiltIns` where the menu stands them, then `MenuAdded`, one group per extension),
  `src/components/SessionRowMenu.tsx` (the menu; Copy Path is its built-in). It reads the page's
  extension list and asks no backend until a row runs.

## Rules, and the test that holds each

| Rule | Held by |
| --- | --- |
| A new user-visible action gets a catalogue entry by default, in the same change, outside the areas left as is (below) | review, this guide's `watches`, and `server/commands-inventory.test.ts`: a new route that is in no class arrives pending and fails |
| The areas left as is by choice are one list, `OPTED_OUT` in `server/commands-inventory/scan.ts`: none of their routes is pending, none is in a second class, an entry on one still makes it a command; a route in a core area still counts as pending growth | `server/commands-inventory.test.ts` ("the areas left as is, by choice" and the real app's "no route in an area left as is is pending") |
| An entry points at the existing route and never re-implements it: running it is the web app's own request | `server/commands-catalog.test.ts` (every route registered; an entry's request gets the route's own answer, refusals word for word) |
| Additions only add: nothing intercepts, vetoes or rewrites one of Sova's actions | the catalogue holds no handler, only data; `src/lib/reply-slot.test.ts` (a chip can't take one of Sova's action names) |
| Agents get an action only when it is opened to them on purpose. The one opening of extension commands is the global Overseer's `sova_ext` (`server/overseer-ext-tools.ts`, §app.overseer/extension-commands): only a command its extension marks `overseer: true`, while that extension is running, through the proxy, in turns the user started (no per-command switch: the user stops it by turning the extension off; the About panel, `GET /api/overseer/abilities`, reads the same list, `server/overseer-abilities.ts`) | nothing in the catalogue becomes an agent tool by being listed; a tool is its own change, reviewed as one. `sova_ext`: `server/overseer-ext-tools.test.ts`, `server/overseer-runtime.test.ts` |
| An entry's `meshNeed` is exactly what `server/mesh/access.ts` `classifyRequest` gives its route | `server/commands-catalog.test.ts` |
| No entry points at the peer, auth, share-page or extension-proxy routes (`/api/peer`, `/peer`, `/api/auth`, `/h`, `/i`, `/s`, `/ext`) | `shared/commands-catalog.test.ts` |
| Ids are append-only; core ids never start with `ext.` | `shared/commands-catalog.test.ts` against `shared/commands-ids.json` |
| A retired id stays listed and no live entry ever uses it again | `shared/commands-retired.test.ts` |
| An extension's actions are only ever `ext.<id>.<name>`, run through the existing proxy (which strips the token) | `shared/commands-ext.test.ts`, `server/sova-cli.integration.test.ts` |
| Extension content on Sova's screens is data Sova draws, or a walled-off frame (`sandbox=""`, its own CSP, no pointer or focus), never markup in the page; the one exception is the extension's own page (unsandboxed, the trust the user approved), in three places and no other: at `#/ext/<id>`, as its New Session tab and as its session pane tab. Each frame loads only `/ext/<id>/`; messages are taken only from its own frame on Sova's origin, and the session pane's takes none | `src/lib/reply-slot.test.ts`, `src/lib/reply-place-rule.test.ts`, `src/lib/ns-ext-tab.test.ts`, `src/lib/ns-ext-tab-rule.test.ts`, `src/lib/session-ext-tab-rule.test.ts` |
| Sova's own features use the same places as extensions: a place draws its built-ins first, then what extensions add, through one component; no second strip beside it | `src/lib/reply-place-rule.test.ts`, `src/lib/reply-place.browser.test.ts` |
| The session ⋯ menu draws Sova's items exactly as before (snapshot), its built-ins through the place, then extension rows through `MenuAdded` only; a down backend or a session on another host shows none | `src/lib/session-row-menu.test.ts`, `src/lib/menu-place-rule.test.ts`, `src/lib/menu-place.test.ts` |
| The + menu is one list, Sova's rows first; an extension's row can't take one of their names | `src/lib/plus-menu.test.ts`, `src/lib/menu-place-rule.test.ts`, `src/lib/menu-place.test.ts` |
| Only an extension's key asks to be read again, only for itself, for a place it declares, 30 a minute; the request carries no content | `server/extension-read-again.test.ts`, `src/lib/read-again.test.ts` |
| A command's `menu` key is validated on the server; a bad value drops the menu entry, never the command | `server/extension-offers-menu.test.ts` |
| A place asks only extensions whose offers name it: none, no request; one per extension when the view opens and when a run ends, never one per item | `src/lib/reply-place.browser.test.ts`, `src/lib/reply-slot-answers.test.ts` |
| A session row draws exactly what it drew before line 3 became a place (snapshot), its readiness badge as the place's built-in; extension chips only through `RowAdded`, plain data, never a control; one request per extension per list, never per row; none on another host's rows | `src/lib/session-row.test.ts`, `src/lib/row-place-rule.test.ts`, `src/lib/row-place.test.ts`, `src/lib/row-place.browser.test.ts` |
| What an extension offers is validated and bounded on the server; one that declares nothing gets the payload it always got; no secret rides along | `server/extension-offers.test.ts`, `server/extension-offers.integration.test.ts` |
| The command line talks only to this machine, the same in a chat and outside one | `scripts/sova.test.ts` |
| The served list is the catalogue plus exactly what installed extensions' offers name; it asks no backend; only the main listener has it | `server/commands-routes.test.ts`, `server/commands-served.integration.test.ts` |
| An in-chat action reaches its chat at most once; past the wait it is `unknown` (202, exit 5), never a retry; one that never reached its chat is `not-sent` (503, exit 1); only a reply naming its request id answers it | `server/chat-actions.test.ts`, `server/chat-actions.integration.test.ts`, `scripts/sova-unknown.integration.test.ts`, `scripts/sova-not-sent.test.ts` |
| A chat's key says who called and never lets anything in: every request gets the same answer with any `x-sova-caller` or none; only a call showing the token adds a row; no param value is recorded; neither step can change an answer | `server/caller-auth.test.ts`, `server/command-audit.test.ts`, `server/sova-caller.integration.test.ts`, `scenarios/audit.json` |
| An extension's key opens what the token opens but `/api/auth/*`, only in `x-sova-token`, is its extension's row, never reaches another backend or a peer, never appears in a page, and dies with its entry or file (its sockets too) but never with a bad save | `server/extension-keys.test.ts`, `server/extension-key-auth.integration.test.ts`, `server/extension-keys.integration.test.ts`, `scenarios/extension-key.json` |
| A key is never the user: `session.send` and a new chat's first message are marked from the key alone (`server/extension-sender.ts`), never a body or a header; a key's prompt, steer, dialog answer, rewind and regenerate are refused on every road; every door in `server/extension-doors.ts` is refused at the gate, with any `x-sova-caller` beside the key; a new write route that looks like a promise fails until it is on that table or named in the test with its reason | `server/extension-doors.test.ts`, `server/extension-openings.integration.test.ts` |
| "land it" sent by a key is never the user's word on any road, read with the landing code off the chat's file; an extension's message doesn't end an alignment's wait | `server/extension-openings.integration.test.ts`, `server/extension-doors.test.ts`, `server/align-state.test.ts` |
| A click on an extension's card opens no door its key can't, and what it sends is marked; a key touches only its own cards | `server/extension-cards.test.ts` |
| Card news is ids and type, never data or answers; one event per act, from the raise, revise and answer sites, never from `saveRecord`; `sova watch` prints none | `server/extension-cards.test.ts`, `server/events.test.ts`, `server/extension-openings.integration.test.ts` |
| A chat's open pane hears its cards change at once by a `cards_changed` frame with no content, and only for its own chat; a key-raised card names its extension's title | `server/extension-openings.integration.test.ts` |
| A page's Referer under `/ext/<id>/` badges a send only for an installed extension on this host: an accident guard, never a proof | `server/extension-openings.integration.test.ts` |
| With no extension installed nothing moves: same tools, prompts, goldens and loadouts | `server/harness/pi/golden/golden.test.ts`, `server/agent-loadouts.test.ts` |
| `extension_dev` is offered only where an extension in development mode has its folder at, in or around the chat's; it goes when the mode goes, never starts what the user stopped, and hands log lines over redacted and marked untrusted | `server/extension-dev-tool.test.ts`, `server/extension-dev-tool.integration.test.ts` |
| Only the user's own click turns development mode on or off, by its switch or a review's tick | `server/extension-dev.test.ts` |
| A key names its chat only while its process runs; a take-back's prune runs only after a whole take-back; a loadout can't choose a key | `server/caller-keys.test.ts`, `server/chat-host-caller-key.test.ts` |
| `command.ran` reaches only a socket that asked; the stream's ring, seqs and resumes are the same with it as without | `server/command-audit-events.test.ts` |
| `list`/`describe` use the served list and print the copy's output exactly when the server has none; `watch` hears hosted turns through the stream and falls back to the diff | `server/commands-served.integration.test.ts`, `scenarios/served.json` |

When a rule changes, change its test in the same change; a rule without a test is a wish.

## What is not a command

- Answering a chat's waiting dialog. It can approve a sandbox widening (`pi-config/extensions/worktrees`)
  and the Overseer's `sova_answer_dialog` records who chose; `POST /api/chat/action` refuses
  `ui_response` with a 400. (Stop, Compact, Rewind, Regenerate, Remove and Reload Now are `chat.*`
  entries now, above.)
- Adding, approving, turning on or off and removing an extension (`POST /api/extensions/inspect|install`,
  `/api/extensions/:id/approve|folder|on|off|program|link-trust|dev`, `DELETE /api/extensions/:id`, §app.extensions/loader): Trust
  grants, each at a door of `server/page-only.ts`: `link-trust` at `linkTrust`, `dev` at `devMode`, the rest at
  `extensions`. `GET /api/extensions/installed` and `:id/log` are
  page plumbing, `full` from another computer, and so is `:id/rev`, what an open page waits on for a reload in
  development mode. `extensions.list` stays the only command here.
- Reloading an extension in development mode, or reading its state and log (`server/extension-dev-tool.ts`,
  §app.extensions/dev-tool): the `extension_dev` tool, which calls the loader in the server's own process. No route
  or entry does it for a script or another chat, as with `project_verbs`' offer; the page's Reload Extension is the
  `program` route above.
- Running a command from shell mode (`!`/`!!` in a chat's message box, §chat.shell-mode/who): the `shell` frame
  goes only over a live `/ws/chat` socket. `POST /api/chat/action` refuses it with a 400, `POST /api/chat/frames`
  drops it and `shell_stop` (`postedFrames`/`deliverFrames`, `server/ws.ts`), and no route, entry or
  `session.send` text runs one: the server never reads a leading `!` in text, and a draft saved from anywhere
  but the page is a message. One chat can't make another run a command as the user; a person at the composer
  does. Seeing and stopping them are entries (the user's decision): `chat.shell.list` and `chat.shell.stop`
  (`shell_list`/`shell_stop` on `POST /api/chat/action`, the Stop Command entry's own socket the one non-page
  socket whose `shell_stop` goes through), so the Overseer or a script can free a chat a forgotten command
  holds; and `session.shell.output` reads a finished command's whole output. A `!!` command's text stays out
  of the list.
- Anything at a door the operator keeps closed: the peer listener's routes, `/api/auth/*`, the
  share pages, `/ext/*` (an extension's own actions are `ext.*`, reached through the proxy).
- Settings writes that grant power, trust or reach, or that show a secret: autonomy and permits,
  profile and schedule approvals, logins, keys, decisions settings, mesh grants, an offers
  file's run-button approval (`POST /api/projects/:pid/offers/approve`) and applying a project's
  Settings change card or landing its folder's settings edits (`POST /api/projects/:pid/settings/apply`,
  §app.project-overseer/settings), the inventory's Trust grants class. Applying a Sova-wide card
  (`POST /api/settings/apply`, §chat.create-mode/settings-cards) is in the settings area left as is,
  page-only by its own guard. The project overseer's own settings
  PATCH is a command (`project.overseer.settings.set`): it is the page's and a script's plain write, and what
  the overseer widens reaches it only through a card the operator applies. A plain preference
  a person sets (`settings.align.set`, the Overseer's own notes `overseer.notes.set`) is a command.
  A write to a file the runtime no longer reads is left out (`settings.spec.set`, `settings.delegate.set`).
- A public link that is minted or lengthened (`project.preview.create|extend`) or a list that
  prints live capability links (`project.preview.list`); revoking one (`project.preview.off`) is a command.
- Background sweeps and internal plumbing (a request the page makes to draw itself, a hook, a
  helper). An entry is something a person does.
- In the core areas these are classed one route at a time, by exact `METHOD /path` lists in
  `server/commands-inventory/scan.ts`, never a prefix, so a new route beside them still arrives
  pending: `page-plumbing` (`PAGE_PLUMBING`: attachments and uploads, a tool row's contents, a
  link's thread and seen mark, the remote folder picker, the explanations feed, the sessions
  folder's name), `chat-start` (`CHAT_START`: the new chat's setup card and profile pick),
  `capability-links` (`CAPABILITY_LINKS`: a project's preview links) and `grants` (`GRANTS`:
  schedule and draft-spec approval, schedule revoke, the Overseer's permits and their revoke).
  Any chat can run catalogue actions with the operator's token, so an
  approval or a grant is never one.
- No entry sets an overseer working: of the Overseer and the project overseers the catalogue reads
  them, keeps their lists and notes, and sets a project overseer's settings. Routes that start,
  message, run, code or clear an overseer, or turn its memory on, spend model time: they stay pending
  ("not yet"), never a class, so adding one is a decision of its own.
- The other core routes left pending, on purpose, unclassified: `GET /api/sessions/by-id/:id` runs
  the same `summaryById` as `session.get` (a duplicate); `POST /api/projects/:pid/services/:verb`
  runs the same verbs as `project.verb.*`. Undecided: `GET /api/diff/patch` (one file's patch, maybe
  only the viewer's page content); `GET /api/memory` and `/api/memory/open` (the Session tab's
  read-only Memory section, not a picker); `GET /api/sessions/git` (the setup card's repository
  read); `POST /api/sessions/connect` (starts a connection chat); `POST /api/subagents` (switches a
  held chat's subagent profile); `GET`/`DELETE /api/projects/:pid/files/:id` (a download, and a
  delete no one asked for yet); `GET /api/projects/:pid/runtime` and `POST …/runtime/merge`;
  `POST /api/projects/:pid/held/:holdId/cancel` (cancels a held act, releases nothing);
  `POST …/draft-specs/:sid/build` (it starts model work). `POST …/verbs/onboard` is a command now
  (`project.verbs.open`, the Running Copies tab's Set Up with a Chat / Change Setup…, which opens the project's
  standing Project verbs chat as `project.setup.open` opens its Setup chat), with `project.verbs.chat.get` and
  `project.verbs.chat.fresh` (Start Fresh, the user's own page only).
- **The areas left as is, by choice** (`§app.commands/opted-out`): every route under `/api/` in
  `OPTED_OUT` (`server/commands-inventory/scan.ts`): orgs, outreach, mesh, session-shares,
  public-links, previews, shares-overview, tours, voice, settings, claude, profiles, push, updates,
  themes, visitor-logging, baton, monitor, provider-limits, services. The user chose not to make
  them scriptable: the inventory classes them `opted-out`, never pending, and a new route there
  needs no entry. An entry there still wins (the `settings.*` reads, `settings.align.set`,
  `push.test`, `project.preview.off`, `org.owner.request.*` stay commands). Adding an area is the
  user's decision, never a way past the pending check.
- The core areas are not on that list and keep the default: sessions, projects, the Overseer, to-dos
  and ideas, and chats. Their routes not yet converted stay pending ("not yet"), and a new
  user-visible action there gets an entry.
- **Taking an area back**: remove its name from `OPTED_OUT`. Its routes not yet converted turn
  pending, and `pendingGrowth` fails by design, so the same change gives them entries, or lists each
  one still left as is in `OPTED_OUT` as a single `"METHOD /path"`. Then regenerate the baseline and
  `docs/commands.md`, and update `§app.commands/opted-out` through a spec draft.

## Adding an entry

1. Find the route that already does it. If there is none, the action is built first, as any
   feature is; the entry comes after.
2. Add the entry in its area file under `shared/commands/` (`sessions.ts`, `projects.ts`,
   `overseer.ts`, `other.ts`; `shared/commands-catalog.ts` assembles them): `meshNeed` is what
   `classifyRequest` says for the route, and the params name what the route reads. Add its id at
   the end of `shared/commands-ids.json`.
3. Add its bad-input case to `server/commands-fuzz.test.ts` (an addition to `FIXTURES`, or to
   `VALIDATE_ONLY` with a real reason, plus a per-id `anchors()` line when the route refuses an
   unknown id before it reads the body: a refused anchor and a real one that reaches the body's
   own checks; no other line of that file changes), then regenerate the
   route inventory with `node scripts/commands-inventory.mjs`.
4. `pnpm test -- shared/commands-catalog.test.ts server/commands-catalog.test.ts server/commands-inventory.test.ts server/commands-fuzz.test.ts` must pass, the first two unchanged.
5. Add the id to `§app.commands/catalogue`'s list through a spec draft.

## Removing an entry

An id is never deleted, renamed or reused. When the action behind an entry is removed, retire its id:
move it from `ids` to the end of `retired` in `shared/commands-ids.json` (append-only too), remove
the entry, its fuzz case and its route, regenerate the inventory, and take it out of
`§app.commands/catalogue`'s list and add it to that claim's retired ids through a spec draft.
`shared/commands-retired.test.ts` fails when a live entry uses a retired id; add the id to its list
of retired ids that must stay listed.

## When you change X, also update Y

| You change | Also |
| --- | --- |
| add or change a user-visible action (a route, a verb) | its catalogue entry and `shared/commands-ids.json`; none for a route in an area on `OPTED_OUT` |
| add a route anywhere | the baseline (`SOVA_INVENTORY_OUT=$PWD/server/commands-inventory/baseline.json pnpm test -- server/commands-inventory.test.ts`) and `node scripts/commands-inventory.mjs`; never by hand |
| `OPTED_OUT` in `server/commands-inventory/scan.ts` (only on the user's word, or to take an area back) | the baseline, `docs/commands.md`, "What is not a command" above, `§app.commands/opted-out` |
| a route an entry points at (path, method, body keys) | the entry; the catalogue tests tell you which |
| `shared/project-contract.ts` `VERBS` / `DEPLOY_VERBS` | the new `project.verb.*` id in `shared/commands-ids.json` |
| `shared/project-contract.ts` `VERB_PARAMS` / `VERB_FLAGS` (a verb's params) | both the tools (`server/project-services/tools.ts`) and the catalogue change: a tool wording change regenerates `server/agent-loadouts.snapshot.json` and reviews it as one; a catalogue param change updates the hash in `server/project-verb-params.test.ts`; a new flag goes into `scripts/sova-project.mjs` `VALUE`/`FLAG` |
| `server/mesh/access.ts` classification of a route an entry uses | the entry's `meshNeed` |
| the `commands` or `screens` manifest key, or the `offers` field | `docs/customization.md` "Sova extensions", `§app.extensions/offers`, the extension contract version in `§app/extensions` |
| add a place on Sova's screens | its name in `shared/extension-offers.ts` `SCREEN_PLACES` and `ScreenPlace`; Sova's own items there as its built-ins; the rule test above; `docs/customization.md` |
| add a menu place | its name in `shared/extension-offers.ts` `MENU_PLACES` and `ExtensionCommandInfo.menu`; Sova's own items there as its built-ins (`MenuBuiltIns`); `src/lib/menu-place-rule.test.ts`; `docs/customization.md` |
| add or change an item in the session ⋯ menu | `src/lib/session-row-menu.snapshot.json` (regenerate as its test's header says, and review the diff) |
| add a Sova action under a message | a built-in of the reply place (`ReplyPlace.builtIns` in the view), never a strip of its own |
| the in-chat actions' route or outcomes (`server/chat-actions.ts`) | `shared/commands/chat.ts`, `§app/chat-actions`, exit 5 in `scripts/sova.mjs` |
| what the command line prints or exits with | its header in `scripts/sova.mjs`, `§app.commands/cli`, `§app/served-commands` |
| the audit row's fields, the caller key's header or lifetime (`server/command-audit.ts`, `server/caller-keys.ts`) | `§app/command-audit`, `COMMAND_HEADER` in `scripts/sova.mjs`, `CALLER_HEADER` in `scripts/sova-token.mjs`, `CommandFrame` in `shared/events.ts` |
| a write route that counts as the user, approves, writes rules, reaches an overseer or changes Sova's own action | a row in `server/extension-doors.ts`, or its reason in `server/extension-doors.test.ts`; `docs/customization.md` |
| the extension contract | `EXTENSION_CONTRACT` in `shared/extension-contract.ts`, `ext-contract-v1.N` in `server/extensions.ts`, `agents/extensions/overview.md`, `docs/customization.md`, `§app/extensions` |
| what `GET /api/commands` answers | `server/commands-routes.ts`, `isServedList` in `scripts/sova.mjs`, `§app.served-commands/route` |
