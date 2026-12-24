# §app/claude-logins — Several Claude logins, with failover
> Part of the Sova design spec · [overview](../design/overview.md)

A host can hold more than one Claude subscription login, so that a session or a worker that hits
a usage limit, or whose sign-in stops working, moves on to another login instead of stopping.
The unit is a **login**: one Claude Code config directory with its own `.credentials.json`, that
is, one refresh chain. Several logins may belong to the same Claude account (the same
`accountUuid`); they are kept, and listed together under that account. Claude Code stays the only
program that signs in, refreshes and signs out: Sova runs `claude` in the login's directory and
never writes a token itself.
On macOS, Claude Code keeps a login's credentials in the login keychain rather than in that file;
there a login is its directory plus its keychain item, and Sova reads the item wherever it would
read the file (§app.claude-logins/macos-keychain).

Claude Code's own directory (`~/.claude`, or `$CLAUDE_CONFIG_DIR` when the server has one) is
the implicit login `default`. A `$CLAUDE_CONFIG_DIR` that names an added login's directory (anything
under `claude-accounts/` of the agent dir or of pi's default `~/.pi/agent`, followed through links)
is not: that is what every `claude` Sova runs on an added login passes down to its tools, so a
process started under one (a pi, a Sova) takes `~/.claude` for `default`. It is always present, never moved, never in the pool
(§app.claude-logins/pool), never written by any of this, and always the device's last resort. With no other login added, everything behaves as before: every `claude` process runs on
`default`; a Claude Code chat's first turn records that it runs on `default` in a hidden entry,
which nothing shows.

A project, or an organization for the projects it places, can be given one of this host's logins
for the chats Sova starts in it (§app.claude-logins/project-login). A Sova that several computers use
can keep logins reserved for a named group of them (§app.claude-logins/reserved).

The login registry, per-spawn selection and failover live in the claude-code extension
(`pi-config/extensions/claude-code/accounts.ts`, node built-ins only); the server reads and
writes the registry through that file, like Settings → Profiles does `subagent-profiles.json` (through `/api/settings/subagents`).

## §app.claude-logins/registry — The registry and a login's directory

The registry is `<agent dir>/claude-accounts.json` (`{version: 1, logins, devices}`), written
atomically (temporary file, then rename). A malformed file lists no added login, is never
overwritten, and every spawn uses `default`.

Each login has an `id` (`l-` and 8 hex digits), an optional `label`, `addedAt`, `enabled`, the
`device` it is assigned to, and its `identity`: `accountUuid`, `email`, `orgUuid`, `orgName`,
`plan` and `rateLimitTier`, copied from `oauthAccount` in the directory's `.claude.json` (which
Claude Code writes at sign-in), or from `claude auth status --json` when that is missing. The plan
is the subscription (`subscriptionType`, else the organization type without its `claude_` prefix,
such as `max`), never the billing type (`stripe_subscription`); every surface shows it as people
say it, from the rate-limit tier when it names one ("Max 20x"), else from the plan ("Max",
"Pro"), and shows no plan for anything else. The identity names no token. `default`'s identity is read the same way from Claude Code's own
`.claude.json` (`~/.claude.json`, or `$CLAUDE_CONFIG_DIR/.claude.json` when that directory is
`default`'s), and never stored.

A login's directory is `<agent dir>/claude-accounts/<id>/`, mode 0700, derived from the id and
never stored. Inside it, `projects/`, `settings.json`, `CLAUDE.md`, `agents/`, `commands/`,
`skills/` and `plugins/` are symlinks to the same names in `default`'s directory (each one only
when it exists there; `projects/` always, created there if missing). So every login writes its
Claude session records into the one shared `projects/`: `--resume` after a switch finds the
session, and every transcript and usage reader keeps reading one place. A hermetic agent dir (a
test copy, marked by its own `claude-projects/` folder, which the hermetic setup creates) keeps them
apart from the real ones: there each added login's `projects/` links to `<agent dir>/claude-projects`
instead of `default`'s, and a link copied in pointing at `default`'s is re-pointed. There `default`
runs on `<agent dir>/claude-default/` (mode 0700) instead of its own directory: its `.credentials.json`
and `.claude.json` are links to `default`'s own (read through the link, never copied or written by
Sova), its other entries link as an added login's do and its `projects/` to `<agent dir>/claude-projects`,
so a hermetic chat on `default` signs in as this computer's own login and still writes its Claude
session records only inside the agent dir; nothing is added to `default`'s own directory. Two cases run
`default` on its own directory as always: a `default` directory already inside the agent dir (a test
fixture), and on macOS a `default` with no `.credentials.json`, whose keychain item is named for its own
directory (§app.claude-logins/macos-keychain). An agent dir without `claude-projects/` runs `default`
exactly as before. The links are repaired
whenever a login is used: a repair replaces a link that points elsewhere (the link itself, never
what it pointed to), leaves a real file or directory alone, never makes a link whose target lies
inside the login's own directory, and refuses a `default` directory that is itself under
`claude-accounts/`, before writing anything.

**Devices.** A login is assigned to at most one device (`device`): the device that holds it. While
the mesh is on, `null` means this host keeps it free for lending (§app.claude-logins/keeper) and
never runs it; with the mesh off, a login kept here is used like one assigned here. Each device has
its own ordered list of logins (`devices[<device id>].order`, which may include `default`, and
`defaultEnabled`). This host's device id is `SOVA_DEVICE_ID` when set, else its mesh id (`self.id`
in `<agent dir>/sova/peers.json`) when it has one, else `local`; a login assigned to `local`
belongs to this host, and a device entry kept under `local` moves to the mesh id at the next change. Only logins
assigned to this host are ever used here. A login this host has no order entry for comes after the
ordered ones, in the order they were added; `default` always comes last, wherever the order places
it: Claude Code's own login is the last resort.

**Accounts, then logins.** Every order — a device's, and the pool's (§app.claude-logins/pool) —
keeps the logins of one account (the same `accountUuid`) together: each account sits where its
first login falls, and its logins follow in their order; a login with no known account is an
account of its own. An order saved or merged that splits an account is read that way, so every
reader (selection, failover, lending, both pages) sees one order: accounts first, then the logins
inside each. After a failed sign-in, the next login tried is therefore the same account's next one.

**Names.** A login's name is its `label`; without one it is "Login N", N being its place among
its account's logins by when they were added (the oldest is "Login 1"); `default` is "Claude
Code's own login". A label is at most 80 characters; an empty one is removed.

## §app.claude-logins/add-remove — Adding and removing a login

Settings → Accounts → **Add login** starts `claude auth login --claudeai` for a new login
directory (with no Claude Code here it is refused before anything is made, saying signing in needs
Claude Code and giving the command that installs it, and Accounts shows that in its place,
§app.claude-logins/setup-card), with no terminal: its standard input is a pipe, `BROWSER` does nothing, and the
variables that would override a login (`ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN`,
`CLAUDE_CODE_OAUTH_TOKEN`) are removed. The dialog shows the authorize URL Claude Code prints
(to open in any browser, on any device) and a field for the code the page shows afterwards. The URL
is found whether Claude Code prints it on the same line as "visit:", on the next line, or as a
terminal hyperlink: terminal escape codes (hyperlinks, colours) are removed before the URL is
read, so how Sova's server was started (from a terminal that supports links, or not) never
matters, and the process also runs with `FORCE_HYPERLINK=0`, which asks for the plain form (a
Claude settings `hyperlinks` value outranks it); a URL is taken only once its line has ended,
never half-received. The
code is written to the process as one line; a code Claude Code refuses as malformed ("Invalid
code") keeps the flow waiting for another. Once Claude Code exits successfully and the directory
holds `.credentials.json`, the login is added to the registry, assigned to this host,
appended to its order, enabled, and shown with its email, organization and plan; while the mesh is
on it joins the pool, held by this device (one signed in reserved for a group, at this Sova's next
start, §app.claude-logins/reserved). **Sign In Again** on a login of the pool runs the same
flow for that login's id (`POST /api/claude/accounts/flow` `{login}`) in a fresh directory, moves the
new credentials into the login's directory here on success, and makes this device its holder
(§app.claude-logins/stuck). A flow that
fails, is cancelled, or is left alone for 10 minutes kills the process and deletes the new
directory; nothing is added. At most one flow runs at a time.

A login whose account (`accountUuid`) is already present is still added; the panel says it
shares that account's usage limits, so it only helps when the other login's sign-in fails.

**Remove** asks first, then runs `claude auth logout` in the login's directory (bounded; its
failure does not stop the removal), deletes the directory, and drops the login from the registry
and from every device's order; every project and organization here that used it goes back to "No
preference" (§app.claude-logins/project-login). While the mesh is on it also removes the login from the pool; when
another device holds it, that device stops every process on it and deletes its copy as plain files,
without signing out. A login whose linked computer has already been sent it back
(§app.claude-logins/move-to-linked) is never signed out either, which would end that computer's
sign-in: only this copy is deleted, its keychain item included. `default` cannot be removed.

## §app.claude-logins/device-order — This device's order, and which logins it may use

With the mesh off, Settings → Accounts lists this host's added logins in its order as **one block
per account** (§app.claude-logins/registry, **Accounts, then logins**): the block's head names the
account (its email, else "Unknown account"), its organization and plan, and, with more than one
login, "{n} logins share one quota"; its **Up** / **Down** move the whole account. Inside, each
login is a compact row: its name (§app.claude-logins/registry, **Names**) and "added {date}",
its standing chip and its **Use** switch. The row opens in place (§design.forms/opening-rows) to its other controls,
**Rename**, **Clear** and **Remove**; with more than one login in the account, its own **Up** /
**Down** there move it inside the account only. An opened row stays open until you leave Accounts. The name is renamed in place: **Rename** turns it into a
field with **Save Name** and **Cancel**; Enter or **Save Name** saves it as the login's `label`
(`PATCH /api/claude/accounts/:id` `{label}`), Escape or **Cancel** leaves it (and Settings stays
open), and an empty name goes back to "Login N". The field is the form kit's (§design/forms): a
name past 80 characters is kept whole, never cut, with its count "{n} / 80" red and "Login name
can be at most 80 characters." under it, and Save Name (and Enter) waits until it fits; the server
refuses such a name in the same sentence, both reading one rule (`shared/account-limits.ts`). A login's controls are named with its account
("Rename Login 1 of a@example.com"), so two accounts' "Login 1" never share a name. A login can be
switched off or on (**Use**, `enabled`; off = never chosen automatically) and removed. A login
that a project or organization here uses (§app.claude-logins/project-login) says so on its row:
"Used by: {names}"; so does `default`'s row. Its standing on this host is a chip: **Ready**, **Off**, **Limited until** a time
(`resetsAt`), **Sign in again**, or **Not signed in** (its directory holds no credentials; on
macOS, neither a `.credentials.json` nor a keychain item, so a login whose sign-in Claude Code
keeps in the keychain reads as signed in, and a **Sign in again** clears once Claude Code rewrites
that item, §app.claude-logins/macos-keychain). `default`'s **Not signed in** is a plain chip, not
an error, and it never reads **Ready** while its directory holds no sign-in and nothing says Claude
has one. A
limited or sign-in-again login has **Clear**, which forgets that standing. Under the blocks,
**This device's own login** lists `default` (always last) with its email, organization and plan,
its standing, **Use** and **Clear**, and, when its account is also one of the blocks, that it shares
that account's quota. Every change is saved at once.

## §app.claude-logins/spawn-selection — Every `claude` process runs on one login

Every `claude` process Sova or its extensions start runs on exactly one login, by setting
`CLAUDE_CONFIG_DIR` to that login's directory (or, for `default`, leaving the environment as it
was, less an inherited `CLAUDE_CONFIG_DIR` that names an added login's directory; in a hermetic agent
dir, setting it to that dir's `claude-default/`, §app.claude-logins/registry): the Claude Code chat provider's child for a session (a Claude Code worker's included: it is a
pi worker on that provider, §app.subagents-pane/claude-code-workers), a learned model's one-word test
(§app.claude-code-provider/default-test), the server's `claude --version` check, and the topic-outline
summarizer.

The login is **this host's first usable login in its order**: enabled, assigned here, neither
limited nor needing sign-in, and not leaving this device (§app.claude-logins/drain). A chat Sova
starts in a project that has a Claude login of its own (or its organization's) starts on that login
while it is usable, and a chat Sova starts takes a login saved for other projects only when no other
added login has room (§app.claude-logins/project-login); background jobs and terminal sessions keep
the order. While the mesh
is on, a chat's child or a worker that would otherwise start on `default` (nothing else usable here)
first asks this host's Sova to borrow a login (§app.claude-logins/borrow-return) and waits for it, up
to 30 seconds and only while that Sova's pool agent runs. A chat session records the login its child runs on in a hidden
`claude-login` custom entry (`{v: 1, login, label?, from?, fromLabel?, reason?, resetsAt?, text?}`),
written when the session's child first starts on a login (`default` included: a session with no
entry records the login it starts on) and whenever the login then differs from the session's last
one. When the session's child
starts again — after a restart, a model change, a rewind — it keeps its current (or newest
recorded) login while that login is still usable, else it takes the first usable one, and says so
(§app.claude-logins/login-moved). When no
login is usable, it keeps that login, else the order's first, passing over any that is leaving this
device (§app.claude-logins/drain): that is how it behaved before, and
the failure it meets is the one it would have met. A new chat's entries name logins by id only (§app.claude-logins/login-ids).

## §app.claude-logins/login-ids — A new chat's login entries hold no email

A new Claude Code chat's hidden `claude-login` entries (§app.claude-logins/spawn-selection) name
each login only by its id (`login`, and `from` on a switch). They hold no email, label, name or
note text that names a login. So a chat's conversation file, which its home keeps and other
devices may one day read (§app/chat-homes), carries no account's email.

- **What an entry keeps.** The login ids, the reason (`limit`, `auth`, `manual` or `moved`, with
  which of the moved cases it was) and the time a limit resets, enough to word the note again. A
  chat moved off its project's or organization's login (§app.claude-logins/project-login) also keeps
  whose login it was and that project's or organization's display name, so the note can name it; an
  entry never keeps a login's label or email. Each entry also keeps the id of the device that wrote
  it (its registry id, never a name), so a chat that moved here can tell (§app.claude-logins/login-moved).
- **Each device names them itself.** The note row in the chat, and the notification in a TUI, are
  worded where they are shown, from that device's own list of logins and the mesh pool's
  (§app.claude-logins/registry). Each login appears under the name the device's notices give it:
  its label, else its email, else its id. A login that device doesn't know reads "a login not on
  this device". The words are otherwise the ones the switch notes already use
  (§app.claude-logins/failover, §app.claude-logins/login-moved, §app.claude-logins/switch-login).
- **Which chats.** Every Claude Code chat started from now on, its workers included, whether it
  gets a home (§app.chat-homes/new-chats) or not. An older chat keeps writing and showing its entries as today: its existing entries keep the
  labels and text they hold, and Sova never rewrites them.
- **Which login a chat is on** is still read from its newest entry's `login`
  (§app.claude-logins/active-login), so nothing else changes.

## §app.claude-logins/failover — Moving to the next login on a limit or a failed sign-in

The claude-code transport recognises two account failures in a turn's stream: a **limit** (a
`rate_limit_event` whose status is `rejected`, then an error result; or an assistant error
`rate_limit` or `billing_error`; or a result reading "usage limit reached" or "hit your limit")
and an **auth** failure (an assistant error `authentication_failed`, `oauth_org_not_allowed` or
`account_on_hold`; a second `api_retry` for `authentication_failed` or a 401, decided then rather
than after the CLI's minutes of retries; or a result reading "Not logged in", "Please run /login",
"Invalid API key", "OAuth token expired/revoked", "401"). A rejection followed by an allowed status
(extra usage) and a successful result is not one, and an aborted turn never is. A limit carries
`resetsAt` and its window (`five_hour`, `seven_day`, …) when the stream gave them. The synthetic
assistant message that carries the failure never reaches the chat as an answer.

Each failure is recorded for the host in `<agent dir>/claude-accounts-state.json`. A limit puts
the login, **and every login here that shares its account**, out until `resetsAt` (15 minutes
when unknown). An auth failure puts the login out until its `.credentials.json` changes (Claude
Code re-signed it in or refreshed it) or the user clears it. Sova never runs a login that is out
to see whether it has recovered.

On a failure, a chat turn (a Claude Code worker's turn included) moves to the next usable login in this host's
order (for a chat in a project with its own login, that login first and logins saved for other work
last, §app.claude-logins/project-login), skipping, for a limit, every login of the same account (an auth failure may move to another
login of the same account). While the mesh is on, the failed login also goes back to the keeper
with its standing (§app.claude-logins/borrow-return), and when no other added login is usable here
the next one is borrowed first (not of the same account on a limit); `default` comes only after
that:

- **Chat session.** If the provider has not yet streamed anything for the turn, the session's
  child is restarted on the new login the way a model change restarts it (the history folded into
  one message), the turn is sent again, and the answer arrives in the same turn. The session gets
  a `claude-login` entry with the switch, and the chat shows it as a note row: `Claude: switched
  {from} → {to} ({5h limit, resets 15:00 | sign-in failed})`; a TUI shows the same text as a
  notification. If something had already streamed, the turn ends with its error as before, and the
  next turn starts a fresh child on the next usable login.
- **Worker.** A Claude Code worker is a pi worker on the provider, so its turn fails over exactly
  as a chat session's does, by the same code; its own session gets the `claude-login` entry and
  its transcript shows the note row.

With no usable login left, the failure ends the turn or the task exactly as before: the error,
and the team usage pause. A turn fails over at most once per login.

**Development switch.** With `SOVA_CLAUDE_ACCOUNTS_DEV=1` in the environment,
`<agent dir>/claude-accounts-dev.json` (`{"forceLimit": [ids], "forceAuth": [ids]}`) makes those
logins answer every message with a synthetic limit (resetting in an hour) or auth failure instead
of sending it to Claude, so failover can be driven end to end without spending a login. Without
the variable the file is never read.

## §app.claude-logins/active-login — Which login a chat is on

A chat's Claude login is its newest `claude-login` entry (§app.claude-logins/spawn-selection),
which the provider writes when the chat's child first starts and at every switch; a chat that has
none yet (it never ran a Claude turn here) is shown the login this device would start it on now:
its project's login while that is usable (§app.claude-logins/project-login), else its first usable
login in the device's order.

- **Composer foot.** On a chat whose model is a Claude Code model (`claude-code-cli/…`), on a
  device with more than one login to choose from (more than one in its order or, with the mesh
  on, any other login in the pool), a quiet `.composer-login` sits right after the
  model indicator: a round letter avatar holding the shortest start of the login's name (its
  email's part before the `@`, else its label or id), compared in lower case, that no other login
  of this device shares: usually one letter, at most three. A whole short name is its own start
  (`a` beside `ab`). When no start of up to three letters tells them apart (identical names, or
  names that part only later), it is the login's number in this device's order, from 1. Until
  the device's logins are read it is the name's first letter; the composer reads them once when
  the indicator first shows. Where the composer is at least 620px wide, the name (its email, else
  its label or id) comes back beside the avatar, in caption size and muted ink, the whole
  indicator ellipsized at 26 characters. It is a
  button (`aria-haspopup="menu"`, `aria-expanded`) that opens the flyout's login panel
  (§app.claude-logins/switch-login); in a chat that can't be written it is `aria-disabled`, like
  the model indicator. Its `title` says
  "This chat runs on this Claude login: {label ·} {email} · {plan}. Order and standing: Settings →
  Accounts." — or, before the chat recorded one, "This chat starts on this Claude login (first
  ready on this device): …", or, when the login comes from its project, "This chat starts on this
  Claude login (set for this project): …" ("(set for this project's organization)" when the
  organization's); its `aria-label` is "Claude login: {email}". While a pick waits it
  shows that pick instead (§app.claude-logins/switch-queue); while a pull is on its way it reads
  "Pulling {name} from {device}", and the chat keeps running on its current login. With a single login, or
  on another provider's model, nothing is shown.
- **Wire.** `/ws/chat` sends `{type: "claude_login", login}` (`ChatClaudeLogin`: `id`, `name`,
  `email?`, `planLabel?`, `recorded`, `several`, `pending?` — the waiting pick's `id` and `name` —,
  `pulling?` — a pull on its way, its `id`, `name` and `from` (the holding device), never sent
  together with `pending`, so an older client shows nothing for it rather than a held chat —,
  `source?` — `"project"` or `"org"` when the login shown before the first record is the chat's
  project's, §app.claude-logins/project-login — or `null` when the registry can't name one) after
  every hello, whatever the chat's model: the login on a device with several logins, else `null`;
  and whenever a `claude-login` entry is appended or the waiting pick changes, so a failover moves
  the indicator in the same turn. It is sent again to every open chat whenever this device's logins
  change (a login added, removed or renamed, its Use switched, the order changed in Settings →
  Accounts), so a page already open shows the login in force at once, without reconnecting. A hello doesn't clear the indicator: it shows the known login
  (§chat.composer/known-on-switch) until that message replaces it; from an older server or peer,
  which sends it only with several logins, the known login stays until about 2 seconds pass with
  no further message after the hello, then none shows. A switch still shows its note row.
- **TUI.** The usage-status footer shows the Claude usage of the session's login: its newest
  `claude-login` entry, else — before the session's first Claude turn — the login this device
  would start it on now (its first usable login, as above; Claude Code's own only when the
  registry can't be read). An added login's reading is its own entry in `claudeAccounts`;
  `default`'s is the cache's `claude`.
- **Usage readouts.** The sidebar foot's usage glance and the Usage page's summary lead read the
  same login for the chat on screen (§app.insights/sidebar-foot). Its `/usage` screen lists Claude Code's own login and then each added one, each titled
  "Claude · {email}" with its plan.

## §app.claude-logins/login-moved — A chat never changes login silently

When a chat's child starts again and the login the chat is on can no longer be used here — it left
this device (returned for idleness, by the user's **Return**, for a pin to another device, or for
a pick in a chat on another device, §app.claude-logins/switch-login), was
removed, was turned off, or is limited or needs sign-in — the chat does not change login without saying so. With
the mesh on, if that login is free at the keeper and ready, this device first borrows it back by
name, once (§app.claude-logins/borrow-return); when that works the chat stays on it and nothing is
shown. Otherwise the child starts on the next usable login (§app.claude-logins/spawn-selection) and
the session gets a `claude-login` entry with `reason: "moved"`, `from` (and, in a chat from before
login ids, `fromLabel`, §app.claude-logins/login-ids) and the text
`Claude: switched {from} → {to} ({from} {left this device | returned to the keeper | was removed |
is off in Settings → Accounts | is limited until {time} | needs sign-in})`; the chat shows it as a note row and a TUI as a
notification, like a failover's. In a chat whose newest entry another device wrote (it moved here, §app.transport), a
login that would read as left, removed or returned to the keeper reads `{from} is not usable on this device`
instead, since it never left from here; an entry that names no device keeps the words above. A limit or failed sign-in met in a turn keeps its own note
(§app.claude-logins/failover); a pick keeps `reason: "manual"` (§app.claude-logins/switch-login);
a chat that starts off its project's login gets a note of its own (§app.claude-logins/project-login).
The chat does not go back by itself when its old login is free again.

## §app.claude-logins/switch-login — Switching a chat's login from the composer

In a web chat on a Claude Code model, the composer's login label (§app.claude-logins/active-login)
opens the **login** panel of the composer flyout (§chat.composer/composer-flyout), which moves the
chat to another Claude login at any time.

- **What it lists.** Every login this device knows of, one group per account as Settings →
  Accounts lists them (§app.claude-logins/device-order): the group's label is the account's email
  (else "Unknown account"), and each row is a `menuitemradio` named like the login
  (§app.claude-logins/registry, **Names**). This device's own login (`default`, "Claude Code's own
  login") comes last, in its own group "This device". The chat's login is checked. A row can be
  picked when reservations let it (§app.claude-logins/reserved-chats, their words first) and its login is enabled and ready (not limited, not needing sign-in, signed in), not
  pinned to another device, and either held here (not leaving) or, with the mesh on, free at the
  keeper while the keeper is online and hasn't said it can't hand it over (its row says
  "Borrow"), or held by another device that is
  online and shares logins with this one (§app.claude-logins/pool) and hasn't said it can't hand
  it over: its row keeps reading "On {device}", with the hint "Asks {device} to hand it over
  after its current reply." Every other row is `aria-disabled` and says why, in this order of
  precedence: "{device} is offline" (its holder), "Not shared with {device}", "Stays on {device}"
  (its holder said it can't hand it over, or the keeper, a Mac that couldn't read it from its
  keychain, keeps it free; a newer pin of it in Settings → Accounts (pinning it again, or
  unpinning and pinning) makes it a Borrow row again, since the keeper then tries again, and
  while that keeper is offline the row reads "Keeper offline" in this place), "Pinned to
  {device}", "Keeper
  offline", "Leaving this device", "Off", "Not signed in", "Sign in again", "Limited until
  {time}". A pick sent anyway (another tab, an older page) is refused with the row's words. At its
  foot a **Manage Logins** link opens Settings → Accounts → Claude, where **Pin**
  and **Return** are (§app.claude-logins/accounts-tab); the picker has neither.
- **A pick.** The chat moves to that login now: its idle Claude Code process stops, and its next
  turn starts one on the picked login the way a model change restarts it (the history folded into
  one message, so that turn has no prompt cache). The session gets a `claude-login` entry with
  `reason: "manual"`, `from` (and, in a chat from before login ids, `fromLabel`,
  §app.claude-logins/login-ids) and the text `Claude: switched {from} → {to} (chosen by
  you)`; the chat shows it as a note row and the label moves at once. Before the chat's first
  message the note waits (§chat.transcript/states): the empty screen stays and the composer's
  label carries the pick. A chat that has no Claude
  process yet only records the pick, and its first turn starts there. The pick keeps the login on
  this device for the chat: it is never returned for idleness while the chat is on it
  (§app.claude-logins/idle-pin); only the user's **Return**, a pin to another device or a pick of
  it in a chat on another device takes it away, and the chat then says why (§app.claude-logins/login-moved). Otherwise the usual rules
  hold. It keeps that login across restarts while the login is usable, and
  a limit or a failed sign-in moves it on in the device's order (§app.claude-logins/failover); it
  does not come back by itself. Picking the chat's own login moves nothing and shows no note, but
  the pick stands from then on (as after a pick of another login), and the flyout closes
  on a pick.
- **Borrowing.** With the mesh on, picking a free login asks this device's pool agent to borrow
  that login by name (`only` in the borrow request), and the keeper lends that one or none
  (§app.claude-logins/borrow-return). The label shows the pick as waiting until the login is held
  here, up to 30 seconds. If it can't be borrowed, the chat stays where it was and the transcript's
  banner says why. The login the chat left loses that chat's pick and stays on this device until
  it is returned (§app.claude-logins/idle-pin).
- **Pulling.** Picking a login another device holds asks that device to hand it over, as
  **Return** does, for this device (§app.claude-logins/borrow-return): idle Claude processes there
  let go at once, a reply in flight finishes first (15 minutes at most), and a chat there that was
  on it moves to its next login and says why (§app.claude-logins/login-moved). The login is kept
  for this device on the way, and the chat keeps working on its current login meanwhile
  (§app.claude-logins/switch-queue); once the login is held here, the chat moves to it at its
  first quiet moment, like any pick, with the same note, and the pick keeps it here from then
  on. If it can't arrive — the holder went offline, said it can't hand it over (with its reason),
  or 20 minutes passed — the chat stays on its login and the banner says why. Nothing waits for
  an offline device: its rows can't be picked. With the mesh off there is no pool, and a login
  on another device can't be picked.
- **Workers.** A switch moves the chat only: its running workers keep their logins, and new ones
  start as any new chat in their folder does (the device's order, or their project's login,
  §app.claude-logins/project-login). A pick wins over the project's login for that chat.
- **Where.** The web only; a terminal session has no picker. `/ws/chat` takes `{type:
  "set_claude_login", login}` (`login`: a login id, or `null` to cancel a waiting pick), and the
  server calls the claude-code extension's `/claude-login` command handler directly, the way the web
  mode switch calls `/mode`. It is refused, with the reason in the banner, for a chat another
  writer has or that is open in a terminal, a chat not on a Claude Code model, and a runtime
  without the extension's command.

## §app.claude-logins/switch-queue — A pick while a reply runs

While the chat's reply runs (or a compaction), a pick waits for it. The login panel marks the
picked row with a live dot and "After this reply", and its first row reads "Switching to {name}
after this reply", followed by **Cancel switch**, which drops the pick. The composer's login label
shows the picked login's name after a live dot instead of the current one, and its `title` reads
"Switching to {name} after this reply. Open to cancel." Picking another login replaces the waiting
pick; picking the chat's current login cancels it. A message sent while the reply runs goes into
that reply as usual, on the login it runs on. When the reply ends, the pick is applied before the
next turn starts: anything still waiting in the chat's queue then waits until the switch has landed
(or failed), then goes as usual. A pick whose login can't be used by then is dropped and the banner
says why. The waiting pick is kept by the server, so every tab on the chat shows it and can cancel
it; a server restart drops it.

A pick of a login another device holds (a pull, §app.claude-logins/switch-login) waits in the
same place but holds nothing up: until the login is held here, the chat keeps working on its
current login, messages sent meanwhile run there as usual, and nothing in the chat's queue waits
for it. The panel's first row reads "Pulling {name} from {device}", followed by **Cancel Pull**,
and the picked row says "Pulling from {device}" after a live dot; the composer's login label
reads "Pulling {name} from {device}" after a live dot, its `title` "Pulling {name} from {device}:
this chat runs on {current} until it arrives. Open to cancel." **Cancel Pull** drops the pick and
withdraws the request if the holder hasn't started letting go (if it has, the login stays free at
the keeper); picking another login replaces the pull, and picking the chat's current login
cancels it. Once the login is held here the pull becomes a waiting pick: applied at once while the
chat is idle, else shown as "Switching to {name} after this reply" and applied when the reply
ends. If it can't arrive, the pick is dropped, the chat stays on its login and the banner says
why, after "Claude login unchanged:" like every refused switch: "{device} went offline",
"{device} couldn't hand it over: {reason}", "{device} didn't hand it over in 20 minutes", "This
device no longer shares logins with {device}", "{device} doesn't share logins with this device",
"{other device} has {name} now", "{name} was removed", or "The mesh is off, so {device} can't
hand over {name}". The chat's 20 minutes count from the pick. Two chats on this device pulling
the same login share one request: it is withdrawn only once neither waits for it, and the login,
once here, goes to each as a waiting pick. When the chat's runtime closes (a restart, an
archive) its pull is withdrawn; after a server crash the pick is gone, the device drops its pull
marks when it starts, and the login lands free at the keeper for anyone.

## §app.claude-logins/switch-cost — What a switch resends

Once the chat has a reply, the login panel ends with a muted note, "Switching resends ~{n} tokens
without cache": `n` is the chat's context fill as the head shows it (§chat.context-window/last-reply,
in §chat.context-window/format). Its `title` says "An estimate from the last reply's context. The
restart folds the history into one message, which the new login reads uncached." After a
compaction, until the next reply, the note reads "Switching resends this chat without cache", with
no number. A chat with no reply shows no note.

## §app.claude-logins/project-login — A project's, or an organization's, own Claude login

A registered project (§app/projects), or an organization for the projects it places, can be given
one Claude login of this host that its new chats start on.

- **Where it is set.** The project page's Settings tab has a **Claude login** card right after
  **Sessions it starts** (§app.organizations/project-page): one select offering "Same as
  organization" (only while an organization places the project, and then its default), "No
  preference (this computer's order)" (a standalone project's default), "This computer's own
  login" (`default`), and each added login on this device (with the mesh on, the pool's too) by its
  email (else its name, §app.claude-logins/registry, **Names**); a login reserved for a group
  (§app.claude-logins/reserved) is not offered, and naming one is refused: "That Claude login is
  reserved for {label}.". A pick saves at once. Its hint reads "Open chats keep
  their login. A pick in a chat's composer wins for that chat." The org page's Settings tab has a
  **Claude login for its projects** card (§app.organizations/org-page): the same select without
  "Same as organization", setting the login every project the org places follows unless that
  project picks its own. A project page opened for a peer's project (`?host=`) saves on the peer
  that holds it.
- **Where it is kept.** On the host that runs the project, in
  `<state root>/claude-login-assignments.json` (`{version: 1, projects: {<project id>: <login id> |
  "none"}, orgs: {<org id>: <login id>}}`, written atomically); never in an organization's workspace
  repo or `overseer.json`, so a clone or attach on another host starts with none.
  `GET`/`PUT /api/projects/:pid/claude-login` (`{login: <login id> | "org" | "none"}`) and
  `GET`/`PUT /api/orgs/:id/claude-login` (`{login: <login id> | "none"}`) read and write it; each
  answers the setting and what it resolves to (the login, and whether it is the project's or the
  organization's).
- **Which chats.** Every chat Sova starts in the project's folder (its root or inside it, or inside
  one of its linked worktrees, as §app/projects matches folders; an archived project matches
  nothing): a chat or coding session, its Claude Code workers and team members, the project's
  overseer and hidden chats, also when one starts again after a reap or a server restart. The
  server hands the resolved login to the chat's process when it starts it
  (`SOVA_CLAUDE_LOGIN_CONTEXT`); a chat opened in the server's own process (a failed start's
  fallback) gets none and keeps this computer's order. The Project Assistant's and the gathering sessions' chats
  run in the organization's workspace repo, in no project, and so are not covered. Work started from
  a terminal outside Sova, and background jobs (titles, memory summaries, topic outlines, Decisions,
  a learned model's one-word test), keep this computer's order (§app.claude-logins/spawn-selection).
- **How a chat starts.** A new chat in the project starts on the project's login while that login
  is usable here; with the mesh on and the login free at the keeper, the device first borrows it by
  name, as a composer pick does (§app.claude-logins/borrow-return). The chat's own login (recorded,
  or picked in its composer, §app.claude-logins/switch-login) still wins while it is usable: a
  change of the setting moves no open chat, and only chats that start later follow it.
- **Never silent.** When the project's login is limited or otherwise unusable, the chat starts on
  the next login with room in this device's order (a failure mid-turn moves on as
  §app.claude-logins/failover says) and the session gets a `claude-login` entry with `reason:
  "moved"`, whose note names the project's login, why it was skipped and the login used: `Claude:
  using {to} ({project | organization} {name}'s login {login} {is limited until {time} | needs
  sign-in | is off in Settings → Accounts | left this device | returned to the keeper | was
  removed})`. A brand-new chat with nothing recorded and a worker show it too. A project overseer
  starts on the project's login as well, but keeps no `claude-login` entry of its own (its loadout
  loads no extension, as for its failovers), so no note shows there.
- **Saved for its work.** A login assigned to a project or organization here (as resolved;
  archived projects left out) is saved for that work: every other chat Sova starts (in no project,
  or in a project with another login) takes it only when no other added login has room, before
  `default`.
- **Removing a login.** Settings → Accounts names, on each login's row, the projects and
  organizations using it ("Used by: {names}"); **Remove** on such a login says so before it asks,
  and the removal sets those assignments back to "No preference".

Apart from the last-resort rule above, a chat in no registered project, or in an archived one,
behaves exactly as before.

## §app.claude-logins/accounts-tab — Settings → Accounts → Claude

A tab in Settings, **Accounts**, between Models and Modes, holds one tab per provider
(§app/provider-keys); this is its **Claude** tab. Its **Claude Logins** section says that
every Claude process on this device (its mesh name, or "This device") runs on the first ready
login in the order, then lists the logins by account (§app.claude-logins/device-order); Remove asks inline
what goes away and what stays, and on a login a project or organization uses, first says "Used by
{names}: they go back to No preference." (§app.claude-logins/project-login). Under the list, **Add a login** (§app.claude-logins/add-remove) is
a panel with four states: starting ("Starting Claude Code's sign-in…"); waiting for the code (the
URL as a link with **Copy Link**, a **Code** field, **Finish Sign-In** and **Cancel**, and the
reason when Claude Code refused a code, as the Code field's one sentence under it); done (**Added**, the new login's email, organization and
plan, whether it shares an account already here, and **Done**); failed (the reason, "Nothing was
added.", **Close** and **Try Again**). Starting a sign-in keeps the list in place while it refreshes.
Accounts scrolls only as far as needed to show the code step, not pulling you back if you've
scrolled away while waiting. The link fits on
one line beside **Copy Link**, which copies the whole URL. Under the field, a quiet **Cancel**
sits beside the primary **Finish Sign-In** wherever the two fit.
Closing Settings cancels a flow still waiting for its code.
No Claude login's token or credential is ever shown or sent to the browser.
While this computer has logins it moved to a linked Sova (§app.claude-logins/move-to-linked), a list
under its logins names each and the Sova it is on, with **Take Back**. The row shows progress while
that waits (up to 3 minutes, also once Settings is closed and opened again), then any refusal. When
that Sova is no longer linked, the row says so, has no **Take Back**, and says linking this same
computer to it again lets you take the login back. A login back here whose copy there is still to be
deleted says so, and **Take Back** then only asks for that again, saying when it still isn't
confirmed; not linked, the row says that copy stays unused and linking again finishes it, with no
button.
Under the logins, one plain line says whether the Claude Code CLI was found
(§app.claude-logins/cli-status). Whether Claude is connected for the built-in Claude profile
(§chat.subagent-profiles/builtins) is this tab's reading too: Claude Code's own login or any added
one whose credentials file holds an access token, a file with an empty token being signed out, so a
computer whose logins all read Not signed in here has no Claude profile. On macOS, with no
credentials file, the profiles' reader, which never opens the keychain, takes an account in that
login's `.claude.json` for its keychain item. On macOS a login counts as signed in when its keychain item
exists (§app.claude-logins/macos-keychain), so **Add a login** finishes there too; and when this
device's own login can be read neither from its file nor from the keychain, a muted line under
**This device's own login** says "On macOS, add your Claude login under Settings → Accounts → Claude."
Below the CLI line, the tab's pay-as-you-go **Anthropic API key** (§app.provider-keys/pay-as-you-go).
The ChatGPT subscription sign-in is on the OpenAI tab (§app.openai-login/section).

**While the mesh is on** the section is the pool (§app.claude-logins/pool): an intro that every
device shares these logins, one at a time, borrowed from the keeper and given back after a limit,
on request or, away from the keeper, after 30 minutes idle unless a chat there picked it, with Claude Code's own login as each device's last resort; a
**Keeper** select (every device, this one marked, an offline one marked; a hint that says what the
keeper does, or that nobody can borrow while it is offline); then every login of the pool in the
pool's order, as one block per account like the mesh-off list (§app.claude-logins/device-order):
the head with the account's email, organization, plan, "{n} logins share one quota" and the
account's usage ("5h 42% · weekly 18%"): the newest reading published for any of its logins, its
5-hour or weekly figure going once that window's published reset has passed, or, with none
published, once the reading is older than the window (5 hours, 7 days). With nothing current left
the head shows no usage, never an older reading; it re-reads this every minute while the tab is open;
and **Up** / **Down** for the whole account; each login a compact row with its name and "added {date}" (renamed
in place the same way; the label is the pool's, so every device shows it and the device holding the
login writes it into its registry), a move under way ("Leaving this device (hit its limit):
waiting for its Claude processes to finish", "Returning after the current turn" while a Return
asked of its holder stands, "{device} couldn't return it: {reason}" when the holder published why
it can't, until a newer Return is asked ("{device} couldn't hand it over: {reason}" for a login
free at a keeper Mac, kept for a pin or a pull, until a newer pin of it, when the keeper tries again),
"{device} didn't return it"
once a request was dropped after 20 minutes, §app.claude-logins/borrow-return, …), a holder chip
(**This device**, the holding device's name, **Free**, **Stuck on** a device, or "{device} · not
shared" in warning tone), its standing chip and its **Use** switch; and, once the row is opened in place, the other controls: a pin select (**No pin** /
**Pin to** each device), **Return** (a held login not already leaving, and offered again after a
dropped request), **Sign In Again** (stuck, not shared, or needing sign-in), Up / Down inside its account
(with more than one login), **Clear** and **Remove** (which says it leaves the pool on
every device). A login this device holds shows this device's own standing when it has one, the one
its spawns obey and the Usage page shows (a sign-in mark here lasts until its credentials change or
it is cleared, §app.claude-logins/failover), so **Sign In Again** and **Clear** are offered whenever
it needs sign-in here; recorded ready here, it still shows a limit the pool knows for another login
of the same Claude account, so it never reads **Ready** while
the Usage page says **Limited**. Every other login shows the pool's standing. A **Sign in again**
chip's hover gives any recorded reason the sign-in failed, as in the mesh-off list.
A login held by a device that doesn't share logins with this one (§app.claude-logins/pool) reads
"This device doesn't share logins with {device}, so it can't ask for this login." with **Open
Mesh** (the Mesh page, where that device's Logins switch is), or, when that device refuses logins
to this one, "{device} doesn't share logins with this device, so it can't ask for this login."
with no **Open Mesh** (the switch is on that device). Either way it offers neither **Return** nor
the pin select, and **Sign In Again** brings it here by a fresh sign-in (§app.claude-logins/stuck).
Under it,
**This device's own login** lists `default` with its standing and **Use**. **Add a login** says the
new login starts on this device and joins the pool. The Mesh page names, on each host's line, the
login it holds ("Claude: {email}", "+N" for more) or "No Claude login", as a link that opens this
tab.

REST, like the other settings routes: `GET /api/claude/accounts`,
`POST` (start) and `DELETE /api/claude/accounts/flow`,
`POST /api/claude/accounts/flow/code` `{code}`, `PUT /api/claude/accounts/order` `{order}`,
`PATCH /api/claude/accounts/:id` `{enabled?, label?}`, `POST /api/claude/accounts/:id/clear` and
`DELETE /api/claude/accounts/:id`; while the mesh is on, also `PUT /api/claude/pool/keeper`
`{device}`, `PUT /api/claude/pool/order` `{order}`, `PATCH /api/claude/pool/:id` `{pin}` and
`POST /api/claude/pool/:id/return` (409 while the mesh is off; a Return, or a pin naming this
device, of a login whose holder and this device don't share logins also answers 409, with the
sentence that login's row shows), and `GET /api/claude/accounts` carries the pool (`pool`).
A malformed registry answers 409 to every change.

## §app.claude-logins/pool — One pool of logins across the mesh

While the mesh is on (§mesh.peers/off), the added Claude logins of every device form **one pool**.
A login (one refresh chain) is on exactly one device at a time: never copied to a second device
while it can run there. The pool is a document every device keeps and syncs over the peer
listener: each login's identity (email, account, organization, plan; never a token), label,
**Use**, pin, standing (limited until a time, or needs sign-in, as its last holder reported it),
the holder's latest usage reading, its **holder**: the device that has its credentials and
whether that device uses it (**held**) or keeps it for lending (**free**), a **Return** asked for it
(by which device, when, and, for a pick in a chat, for which device:
§app.claude-logins/borrow-return), and the holder's reason it can't hand the login over, which only
the holder writes and which ends when the login moves. It also records the
pool's order and which device is the **keeper**. Each field merges on its own, the newest edit
winning, so edits made on two devices to different fields or logins both survive; the holder
merges by a counter that only the device that has the credentials advances, so every device
converges on the true holder. A device ignores, field by field, a peer's edit or holder stamped
more than an hour ahead of its own clock, keeping its own value until its clock reaches that stamp
(so devices whose clocks differ by less than an hour see no difference), and a peer's holder whose
counter is more than 10,000 above its own for that login (above 2^32 for a login new to it); it
logs each ignored field once per peer and document. So no single document can plant an edit (a
removal, a keeper, a holder) that no later real edit outranks. A login can be added from any device; it starts held by that device.
The pool's order keeps each account's logins together (§app.claude-logins/registry). A device
follows the document for the logins it holds: their label, **Use** and order (the pool's order)
are written into its registry when they differ, so a rename, a switch or a move made on any device
reaches the spawns and the chats of the device that runs the login.
A device exchanges the pool directly only with peers whose grant includes logins
(§mesh.peers/grants): one that doesn't neither borrows from nor lends to it. It reads such a peer
as **not shared**, whether its own grant leaves logins out or the peer refuses them, never as an
ordinary holder: it can't ask that peer for a login it holds, so **Return**, a pin to this device
and a pick in a chat are refused for that login with the reason (§app.claude-logins/accounts-tab,
§app.claude-logins/switch-login). Membership stays per device: the document still reaches every
device through the others. A device on an older build ignores the fields it doesn't know (a
holder's reason, a Return's requester): it neither shows nor relays them, and everything else
works as before.
A login reserved for a group (§app.claude-logins/reserved) can be listed in the pool, but it is never
lent, borrowed, freed for a borrow or taken by name, and no limit, idleness, Return, pin or new keeper
moves it off the device that holds it. No rule counts logins: a device may give up any login it holds, its last included, and how much
of an account's quota is used never holds a login back (only a recorded limit or failed sign-in
does, §app.claude-logins/borrow-return).

## §app.claude-logins/keeper — The keeper

One device, the **keeper**, stores the credentials of every free login and never runs `claude` on
them. The user chooses it in Settings → Accounts; by default it is the device that already had
logins when the pool was first formed (the desktop that runs Sova), else the first device that adds
one. When the keeper changes, the old keeper hands each free login it keeps to the new one, the same
way a login is returned. While the keeper is offline no device can borrow; devices that hold a login
keep working on it.

## §app.claude-logins/borrow-return — Borrowing and returning, safe across crashes

A device that needs Claude and holds no usable login **borrows** a free one from the keeper, with no
per-device setup: the keeper offers the first free login in the pool's order that is enabled, not
pinned to another device, not limited (its account's limit not yet reset) and not needing sign-in —
a login pinned to the asking device first; a borrow that names one login (a pick in the composer,
§app.claude-logins/switch-login, or a new chat's project login, §app.claude-logins/project-login) is offered that login or none — and the credentials travel host to host over the peer
listener only, never through a browser. The move is two-phase: the borrower stores the offered
credentials aside, unused, and only after the keeper confirms, having dropped and deleted its own
copy, does the borrower start using them. A device **returns** its login with its current
(possibly refreshed) credentials on a usage limit or a failed sign-in, when the user asks (after
the current turn), when it is pinned to another device, or, when the device is not the keeper,
when it has been idle for 30 minutes and no chat there picked it (§app.claude-logins/idle-pin);
a login only in a Mac's keychain leaves only when asked (§app.claude-logins/macos-keychain).
**Return** is asked of the login's holder, from any device that shares logins with it, and the
holder carries it out after its current turn (§app.claude-logins/drain). A pick in a chat of a
login another device holds asks the same, naming the device that picked it (a **pull**): the
keeper that receives the login keeps it for that device while the pull is under 20 minutes old —
lent to no other, a borrow that names it included, unless the login is pinned to the device
asking — and the device that asked takes it at its next round, or at once when it is the keeper;
when the keeper is neither holder nor requester, all three must share logins. A plain **Return**
replaces a pull. A pull the chat cancels is withdrawn while the holder hasn't started letting go;
once it has, the login ends up free at the keeper for anyone, as it does when the requester's
server restarts (it drops its own pull marks). When the holder can't hand a login over, or a
keeper can't send one it keeps for a pull or a pin (a Mac whose keychain is locked), it says why
in the pool, for that request only (§app.claude-logins/macos-keychain), every device shows it,
and a chat's pull fails at once with that reason (§app.claude-logins/switch-queue). A holder never carries out a Return or a pull asked more than 20 minutes ago (a return
takes 15 at most), whatever the login, so one asked of an offline holder doesn't fire when it
comes back hours later; every device then reads it as "{device} didn't return it", **Return** is
offered again, and a chat waiting for that login stays on its own
(§app.claude-logins/switch-queue). Whichever device first notices a request has expired rewrites
it in the pool the same way on every device, so a holder on an older build, which knows no
20-minute rule, never carries it out either. A holder on an older build says nothing either way:
only the 20 minutes tell. A holder returning a login a chat pulled passes the pull along with it,
so the keeper keeps the login for the device that asked even before it has heard of the pull.
When a borrow finds no free login to offer, the keeper lends one it holds itself, the first in the
pool's order that has been idle for 30 minutes, has no `claude` process on it that is working, no
chat there picked and that the rules above would offer if it were free (a named borrow included),
one with no `claude` process on it at all first. Idle `claude` processes on it there let go first;
if one starts working instead, or they have not let go within seconds, nothing is lent. Otherwise
the keeper frees that login the way a login is returned and offers it in the same reply. Without a
borrow asking, the keeper never gives up a login it holds.
Before a login leaves a device, no new `claude` process there may take it and every running one
must stop (§app.claude-logins/drain); the device then sends it to the keeper and, once the keeper
has stored it, deletes its own copy as plain files — never `claude auth logout`. Each device keeps
a journal of every step it has started, so a crash or a lost reply at any step is finished or undone
when it restarts or the other device comes back: at no point can two devices run the same login,
and at no point is a login lost. A return the keeper cannot take yet (offline) waits, with the
login unused, and is retried when the keeper comes back.

## §app.claude-logins/drain — Every process on a login stops before it leaves

Every process that runs `claude` on an added login — a chat's child (in Sova or in a TUI,
a Claude Code worker's included), the topic summarizer — is tracked per login, with whether it
is in the middle of a turn. On Linux, a `claude` process that keeps no such record (one started
before this version, or by hand with `CLAUDE_CONFIG_DIR` set to the login's directory) is found by
that variable (the process list is read again at least once a minute, and at once before a login is
lent, returned or cut; only `claude` processes have their environment read) and counts as busy: its login is not lent, not returned for idleness, and at a cut it
is stopped too. When a login starts leaving a device, a chat's idle child on it is
stopped (its next turn starts on the device's next login, for a chat in a project with a login of
its own in the order §app.claude-logins/project-login gives, as after a model change, and shows
the move as a note, §app.claude-logins/login-moved); a Claude Code worker's
child is a chat's child and is treated the same. A login leaves once none of them runs on it. If some still do after a
bound (2 minutes after a limit, a failed sign-in or idleness; 15 minutes when the user asked, a
pin moved it or a chat on another device picked it), their `claude` processes are stopped and each continues on the next login.
What a process that has exited left behind holds nothing: its record counts only while its owner
still renews it (at least once a minute) or, on Linux, through a `claude` process that still runs
on that login's directory — a process id since reused by anything else is neither counted nor
stopped.

## §app.claude-logins/idle-pin — Idle return and pinning

A held login that no `claude` process on its device has used for 30 minutes goes back to the
keeper, unless that device is the keeper or a chat there picked it by hand. A login the keeper
holds never leaves for idleness. A login a chat picked in the composer
(§app.claude-logins/switch-login) never leaves for idleness while that chat is still on it: the
pick stands until the chat moves to another login (another pick, a limit or a failed sign-in, any
other move) or the chat is archived or deleted. The device keeps one mark per picking chat in the
login's directory (`.sova-picks/<session id>.json`), so the pick outlives the chat's `claude`
process and a restart, and the marks go with the login when it leaves the device. Idleness counts
from the last time any `claude` process used the login on its device, one that has since exited
included, not from when the login arrived. The user's **Return**, a pin to another device and a
pick of it in a chat on another device (§app.claude-logins/switch-login) still move a picked login; the chat then says why (§app.claude-logins/login-moved). **Pin** ("always give this login to device X") is the only per-device setting: the keeper
lends a pinned login only to its device, that device takes it as soon as it is free and ready, a
device holding a login pinned elsewhere returns it after the current turn, and a pinned login is
never returned for idleness (a limit still returns it; its device takes it back after the reset).
None of these moves a login reserved for a group on the device that holds it, nor any login there while
that device's reservations can't be read (§app.claude-logins/reserved).

## §app.claude-logins/stuck — A holder that went away

A login held by a device that is offline is shown **Stuck on** that device; one held by a device
that doesn't share logins with this one reads as not shared instead (§app.claude-logins/pool), and
is signed in again here the same way. Nobody reclaims it: it
becomes free again when that device comes back (and returns it), or when the user signs that login
in again on another device, which then holds it; the offline device, once back, deletes its old copy
(after stopping every process on it) instead of returning it. On macOS that sign-in runs in the
login's own directory, since Claude Code names the keychain item it writes by that directory, so
a cancelled or failed sign-in leaves the directory as it was (§app.claude-logins/macos-keychain).

## §app.claude-logins/migration — Forming the pool from existing logins

When the mesh is on and the pool first forms, every login already on a device stays there, held by
that device, in its order, and that device becomes the keeper if none is chosen. Nothing is signed
out, moved or deleted by forming the pool. With the mesh off there is no pool: the device is its own
keeper and holder, and every login on it is used as before (§app.claude-logins/spawn-selection).

## §app.claude-logins/cli-status — Is the Claude Code CLI here

Accounts → Claude's sign-ins end with one muted status line about the Claude Code CLI, read when the tab
opens and again when the program comes or goes (`GET /api/settings/claude-status`: `claude --version` on this host's first usable login,
and how many `claude-code-cli` models the server's runtime holds). It says, first match wins:
"Checking for the Claude Code CLI…" while it asks; "Claude Code CLI: {reason}" when the CLI could
not be run (not installed, no answer within 5 s, a failed `--version`); "Claude Code CLI {version}
· {n} model(s) in the picker." when models are registered; else "Claude Code CLI {version} found,
but no models are registered yet — start a session, or restart the server." It is a line, not a
control: nothing to switch, and nothing else on the tab waits for it.

## §app.claude-logins/setup-card — A setup card on Home until one account works

While no account on this computer can answer a chat, Home opens with a setup card, its first
section after the Overview title: "Connect an account to start", "Sova needs one to answer you." It
has a row each for Claude, OpenAI and another provider, each button opening that provider's tab in
Settings → Accounts (Claude, OpenAI, Other provider), the one place that signs in. When Claude Code
isn't installed, the Claude row says so and gives the command that installs it, with no sign-in,
and OpenAI's button becomes the main one. Its wording is §design.copy-deck/setup-card.

- **What counts as an account that works.** A provider pi lists models of, except Claude Code
  (always listed) and Antigravity (listed while its switch is on); a Claude login whose files are
  signed in and that a chat started on this page runs on (a login reserved for a group counts only
  where that group lists this page, §app.claude-logins/reserved), whatever its Use: a signed-in
  login switched off in Settings → Accounts still counts, since connected means signed in; a mesh-pool login this device can
  borrow; Claude Code's own `claude auth status --json` saying it is logged in (asked only when no
  login's files say signed in, and kept 30 seconds); Antigravity switched on and signed in. Claude
  counts only while its program is here (on the server's `PATH`, else `~/.local/bin/claude`,
  found anew each time, so installing it needs no restart). Nothing is sent to a provider to find out.
- **Not known is not none.** When something can't be read (pi's provider list, Claude Code giving
  no answer within 5 seconds or no yes or no, Antigravity not yet answered) the answer is unknown,
  and unknown never shows the card.
- **It goes by itself** once an account works, without a reload: the page asks again every 5
  seconds while the answer is no, every 30 seconds while it is unknown, when Settings closes and
  when the tab is shown again, and stops once an account works. Then it says "An account is
  connected. You can start a chat." to assistive technology and reloads the model list. When
  Settings closes and the card has gone, focus goes to the message box (not on a touch screen) or
  Home's New Session card.
- **A chat's message box.** While no account works, the same card stands above a chat's message
  box on this computer (a chat another host runs is not judged, and never over a running turn),
  and Send does nothing while the typed text stays (§chat.composer/disabled-states). A chat on a
  Claude model while another account works, with no Claude Code here or Claude Code known not to
  be signed in, gets no card but a line saying so, with Open Accounts.
- **Adding a login without Claude Code.** Settings → Accounts → Claude then shows, in place of Add
  Login, that signing in needs Claude Code, with the command and Copy Command, and Add Login comes
  back by itself once the program is there; an add asked for anyway is refused before anything is
  made (§app.claude-logins/add-remove).

The answer is one read, `GET /api/settings/accounts/setup`, never cached: `connected` (`yes`, `no`
or `unknown`) and `claude` (`program`, and `signedIn`: true, false or unknown).

## §app.claude-logins/macos-keychain — Claude logins in the macOS keychain

On macOS, Claude Code keeps a login's credentials in the login keychain, not in its directory's
`.credentials.json`: a generic password under the user's name holding the same JSON
(`claudeAiOauth`). Its service is `Claude Code-credentials` for Claude Code's own `~/.claude` run
without `$CLAUDE_CONFIG_DIR`, and `Claude Code-credentials-<h>` for a directory Claude Code runs with
`$CLAUDE_CONFIG_DIR` (an added login's `claude-accounts/<id>/`, or `default`'s own
`$CLAUDE_CONFIG_DIR`), `<h>` being the first 8 hex digits of the SHA-256 of that exact path. So when
this host is macOS, `HOME` is the user's own home (a test's throwaway home never reaches the
user's keychain: the user's own home is the one the system's user database records, learned
without running a program and never from `HOME` itself, on Node and Bun alike),
`$CLAUDE_SECURESTORAGE_CONFIG_DIR` is unset (it renames every item), and a login's directory holds
no `.credentials.json`, Sova reads that login's item instead, for every
login on this device, `default` and added ones alike:

- **Whether it is signed in** — Accounts → Claude's **Not signed in**, the check that finishes
  **Add a login** or **Sign In Again**, a spawn's refusal of a login that isn't signed in, and
  whether a login needing sign-in has been signed in again since (its credentials changed) — comes
  from the item's modification time, read from its attributes only (`security
  find-generic-password -s <service> -a <user>`, without `-w`): the secret is never read for it,
  and it works while the keychain is locked. That answer is kept at most 2 seconds. A query that
  fails for any reason but "no such item" (a timeout, a busy system) never counts as signed out:
  the login still counts as keychain-only, nothing moves it by itself, a **Return** or pin of it
  gets "it couldn't read the login from its keychain", and its item and directory are never
  removed as empty. Removing a
  login signs it out through Claude Code (`claude auth logout`) when either the file or the item exists.
- **Its usage and sign-in data** (§app.insights/usage-refresh): the usage fetch reads the item
  (`security find-generic-password … -w`) again for every fetch, so a token Claude Code renewed
  (it rewrites the item) is sent at once; the Usage page's sign-in numbers (expiry times, never a
  renewal time, since the item has no file time) come from one read kept at most 30 seconds per login.

A token read never prompts and gives up after 5 seconds; a failure of any kind (no item, a locked
keychain, as in an ssh session, a timeout, unparsable JSON) is quiet and leaves what a missing file
leaves: `nologin`, no `auth`, no token to hand over. The item's text lives only in memory for the
one read: it is never written to disk, logged or sent to the browser; only the access token is
used, and the sign-in data keeps only numbers. Sova never writes the item; it deletes it only once
the login has left this Mac (below). A file present, even
unreadable, decides alone, as before. No other platform ever runs `security`: elsewhere everything
is as before, byte for byte.

When this host is macOS and `default`'s login can be read neither from the file nor from the
keychain, `GET /api/insights/usage` and `GET /api/claude/accounts` carry `claudeOwnLoginUnreadable:
true` (absent otherwise), and the Usage page (under its lead line) and Accounts → Claude (under
**This device's own login**) each show one muted hint: "On macOS, add your Claude login under
Settings → Accounts → Claude." On every other platform neither field nor hint ever appears.

**A keychain login moves only when asked.** The pool (§app.claude-logins/pool) moves a login
between devices as its credentials file. A login this Mac holds whose credentials are only in its
keychain (no file, an item) leaves this Mac only when the user asks for it, from any device:
**Return**, a pin to another device, or a pick of it in a chat on another device
(§app.claude-logins/switch-login); or, asked on this Mac, a move to a linked Sova that reserves logins
(§app.claude-logins/move-to-linked). Then, once every process on it has stopped
(§app.claude-logins/drain), Sova reads the item (`security find-generic-password … -w`, the same
read as for usage) and sends its JSON, unchanged, as the login's credentials file, the way every
return sends it (§app.claude-logins/borrow-return); only after the keeper confirms it has stored
the login does this Mac delete the item (`security delete-generic-password -s <service> -a
<user>`) with the rest of its copy, so one refresh chain never has two live copies. From that
confirmation the login is out of this Mac's registry and never used here again; if the delete
fails, the journal keeps the step and it is retried until the item is gone (a missing item counts
as gone), its files going only after it, and the log says so in fixed words, never the secret.
It deletes the item only when it can confirm the item is unchanged since it was sent (its last
write time, kept in the move's journal step, so a restart between the send and the delete keeps
the check); when it can't — the item was rewritten (Claude Code renewed it on this Mac), or the
journal holds no dated reading (a step from before this check, or attributes with no date) —
this Mac keeps the item instead: the move stands, and the copy that moved may need signing in
again. The kept item stays behind unused; should that login later come back to this Mac as a
file, Claude Code may take the stale item first, and it may need signing in again here.
The item's text is read for that one send and kept nowhere else. If the item can't be read, the
login stays held and used on this Mac, its item untouched, and this Mac publishes why for that
request (§app.claude-logins/borrow-return), which every device words as "its keychain is locked"
(as in an ssh session), "its keychain didn't answer in time" (no answer within 5 seconds: it asked
for permission, or hung) or "it couldn't read the login from its keychain" (missing, or not a JSON
object); a reason a device doesn't know reads "it couldn't send the login". It doesn't try that request again; a new **Return** or pin does.
A keeper that doesn't confirm leaves the login held here too. When this Mac is the keeper, such a
login pinned to another device or pulled by one waits free here and is lent only to that device,
read from the keychain at the offer; if it can't be read then, this Mac publishes why, like a
holder does, so the pin or the picking chat's pull fails at once with that reason, and it doesn't
read the item again until it is pinned again (Settings → Accounts), never for a Return. From that
newer pin every device stops showing the reason, and the picker offers the login again
(§app.claude-logins/switch-login). A plain **Return** has nowhere to
go, and the login is used here again. Nothing else moves it: it is never returned, lent or
kept free on its own — not after a limit or a failed sign-in, not after 30 minutes idle, not for
a new keeper, not to answer a borrow — and such a move already under way for it is called off,
leaving it held and used here (its limit or sign-in standing still keeps it unused until that
clears, and Accounts → Claude shows that standing, with **Sign In Again** and **Clear**,
§app.claude-logins/accounts-tab). It is never deleted for having no file. While the mesh is on,
Accounts → Claude on this Mac offers **Return** and the pin select for it like for any held
login. Removing it from the pool, or another device signing it in again, still drops it here as
before, and now deletes its item too.

## §app.claude-logins/reserved — Logins reserved for a group of computers

A Sova that several computers use can keep Claude logins reserved for a named group of them. It is
off until something turns it on. Where it was never set up, every chat, spawn, failover, pick and
lend behaves exactly as before, at the cost of a look for the record as a chat starts, at each
selection and at each model call (one more while the chat's Claude process runs): a look opens
nothing unless the record changed, and nothing is written. Switched off after that, it binds and
refuses no chat, and the reserved logins sit unused: no chat, background work, pool, project,
organization or pick uses one until reservations are on again, it is unreserved or removed, or the
computer that moved it here takes it back (§app.claude-logins/move-to-linked).

- **Linked computers in no group.** `unlistedPeers` says what a chat one of them starts may use while
  reservations are on: `"refuse"`, the default, nothing, so it doesn't run; `"unreserved"`, the logins
  nobody reserved, like everyone else's (§app.claude-logins/reserved-chats). Absent, or a value this
  version doesn't know, acts as `"refuse"`. Settings has no control for it.
- **Where it shows.** On or off, `GET /api/claude/accounts` marks each reserved row `reservedFor:
  {group, label}`, and this Sova's Settings → Accounts says "Reserved for {label}" on its row, in the
  pool's list too; once its group is removed, plain words say so wherever {label} would show, in a
  chat too (or "another group" in one going by the copy it was handed, §app.claude-logins/reserved-chats),
  never the group's id. While the mesh is on, a reserved login the pool doesn't list yet
  (signed in reserved, or moved here from a linked Sova) is listed under the pool's blocks until this
  Sova's next start puts it in the pool's list. Either way it is never lent, borrowed, freed for a
  borrow or taken by name. Held on a device that isn't the pool's keeper, it never leaves that device:
  idleness, a limit, Return, a pin elsewhere or a new keeper never move it (a move already under way
  is called off), and Return or a pin elsewhere asked on that device is refused with "That Claude
  login is reserved for {label}.". A project or organization can't be given one ("That Claude login is
  reserved for {label}."), and it isn't among their choices. Background work (titles, summaries,
  memory, outlines) keeps the device's order with every reserved login left out. Removing a login
  drops its reservation.
- **Can't be read.** A record that is present but unreadable or malformed never turns reservations
  off: every reader keeps the last good copy it read (a bad read never replaces it), and a chat
  process starts with the server's last good copy. With no good copy at all, every chat's turn is
  refused with "Login reservations on this Sova can't be read right now.", whoever started it; the
  pool lends and frees nothing and takes nothing by name, and no login this device holds leaves it
  (Return and a pin elsewhere asked here are refused with that sentence); no project or organization
  is given a login but `default` (refused with that sentence); background work runs only on `default`;
  Settings → Accounts shows a warning; and writes are refused until the file is fixed or removed
  (removing it frees every login reserved in it).

- §app.claude-logins/reserved-record — The reservations record and its groups
- §app.claude-logins/reserved-routes — Changing reservations

## §app.claude-logins/reserved-record — The reservations record and its groups

What is reserved here, and for whom (§app.claude-logins/reserved), is one file on this Sova, kept in
step by whoever runs the groups.

- **The record.** `<agent dir>/login-reservations.json`, mode 0600, written atomically: `{version: 1,
  on, texts?, groups, reserved, unlistedPeers?, broughtBy?}`. Absent, nothing is reserved; `on: false`
  means off, with its groups and reservations kept. `version`, `on`, `groups` and `reserved` are
  required: a record without one of them, or with a broken entry of a kind this version knows, is not
  a good record (§app.claude-logins/reserved, **Can't be read**). A kind of caller, a text key, or a
  field of a group or of the record it doesn't know does nothing (an unknown caller matches nobody),
  and is kept when the record is rewritten, also by a write that replaces the texts or that group (a
  group left out of a new list loses them). Counts over the limits below are kept too.
  `reserved` is keyed by provider (`{claude: {<login id>: <group id>}}`); only Claude logins are
  enforced, other providers' keys are kept and ignored. `broughtBy` (`{<login id>: <caller>}`) says
  which linked computer moved a login here (§app.claude-logins/move-to-linked). The server, the pool
  agent and every chat process read it.
- **Groups.** A group is an id (`[A-Za-z0-9_.-]`, at most 64 characters), a label (at most 80) and its
  callers (a write is refused over 512 groups, or over 512 callers: "At most 512 callers in all groups
  together. Nothing was changed."), each in the form Sova records who started a chat
  (§app.extensions/login-reservations): `peer:<node id>` for a linked computer, `operator` for this
  Sova's own page, `ext:<id>` for an extension. A caller is in one group at most: a write that would
  list it in a second is refused with "{caller} is already in group "{label}" ({id}); a caller can be
  in one group only. Nothing was changed." and writes nothing, and a record listing a caller twice is
  not a good record. Whoever runs the groups keeps their callers in step; Sova only reads them.

## §app.claude-logins/reserved-routes — Changing reservations

This Sova's page, an extension or a script reads and changes the record
(§app.claude-logins/reserved-record) through these routes, and supplies the sentences a refused chat
shows.

- **The ways in.** `GET /api/login-reservations` answers `{v: 1, on, texts, groups, reserved,
  unlistedPeers}` (the last as it acts) and nothing else (no emails, plans or standings, nor who moved
  a login here); `PUT /api/login-reservations` `{on, texts?, groups?, unlistedPeers?}` switches it and
  may set `unlistedPeers` (left out, it stays as it was; any value but those two answers 400) and
  replace the texts and the whole group list; `PUT /api/login-reservations/groups/:id` `{label,
  callers}` adds or replaces one group, and `DELETE` removes it (an unknown id answers 404). A write
  naming a kind of caller this version doesn't know is refused (400); one already in the group stays,
  and the read shows it. Removing a group, by `DELETE` or by replacing the list without it, keeps its
  logins reserved, and nobody uses them: no chat, background work, pool, project, organization or
  pick. An answer being written then finishes, and that chat's next model call doesn't use the login.
  Listing a group with the same id again makes them work for it again; only unreserving a login or
  removing it frees it. `PUT /api/claude/accounts/:id/reservation` `{group}` reserves an added login
  of this host for a listed group (its project and organization assignments go back to No preference)
  and `{group: null}` unreserves it. `POST /api/claude/accounts/flow` `{reservedFor: <group id>}`
  signs a new login in that is reserved before it is registered, so no chat outside the group can take
  it even for a moment; **Sign In Again** (`{login}`) keeps the reservation. This host's `default`
  login is never reserved. All of these work while reservations are off too. Every write answers the
  view; from a peer each needs admin, like every write under `/api/claude`. Each of these but the
  sign-in is also a command in Sova's catalogue (§app.commands/catalogue), so a plain script drives
  the whole flow with no extension: `login-reservations.get`, `.set` (`--unlisted-peers` sets
  `unlistedPeers`), `.group.set`, `.group.delete`, `.login.reserve` and `.login.unreserve`.
- **Texts.** Whoever switches it on may supply `texts` `{noLogin?, limited?, signIn?, off?}` (plain
  text, at most 200 characters each, with `{time}` and `{name}` placeholders); they are stored in the
  record and carried to each chat process, so they show with the extension that supplied them stopped
  or gone. Without them Sova says: "This session has no login reserved for it on this Sova.", "The
  logins reserved for this session are limited until {time}. Send again after {time}.", "Login {name}
  needs signing in again." and "The logins reserved for this session are turned off here.".

## §app.claude-logins/reserved-chats — A group's chats run only on its logins

Once a reservations record exists, with reservations on or off, Sova records who started each chat
made through `POST /api/sessions`, and who made each copy of a session (**Fork from here**,
§chat.session-fork/from-reply), in its existing who-started record (`session-started-by.jsonl`, mode
0600), whether or not any extension asks for senders, before the start or the copy answers and before
any first message reaches the chat. A new chat's starter is recorded before its file is made, a copy's
right after, and each is read back. When that fails, no chat or copy is made, nothing of it stays, and
the request answers 500: "Couldn't record who started this session, so it wasn't made. Try again." or
"Couldn't record who made this copy, so it wasn't made. Try again.".

A copy belongs to whoever made it, not to whoever started its source, so it runs on its maker's
group's logins. A chat or copy that another session on this Sova makes, sending its own key
(§app.command-audit/keys), belongs to whoever started the chat at the top of that session's chain, and
has no recorded starter when that chat has none, or when the key names no running chat (a script that
outlived its chat's process); only a request with no key counts as made by this Sova's page. A session
Sova starts on someone's request (a playbook run in a new chat, a project's coding session, its Setup
or Project verbs chat, a baton session, an owner request's chat, a fix in a new chat, one a card's
button starts) belongs to whoever asked, as if they had started it themselves, also when it is made
later. One a project's overseer or the Project Assistant starts by itself, or a baton session the
Overseer starts, has no recorded starter, so it runs on the logins nobody reserved; a scheduled one,
the merge queue's and any other the Overseer starts count as made by this Sova's page. Known limit:
the agent that receives a Transport here counts as this Sova's page too, whoever asked for the move.
Just after this Sova restarts, a request with a chat's key waits until the chats that ran on are
found, up to 20 seconds; if they aren't, nothing is made, with the same answer.

Each time a chat's process starts (its first answer, a restart, a reload) the server hands it that
starter, and of its last good record only what that starter's rules need (its own group and no
other, no other caller, nor who moved a login here), with the project login's context, on or off, so
a chat started while reservations are off is bound at its next model call once they are on. While it
goes by that copy, any other group's {label} reads "another group". A process that started before
the first record existed is bound after its next restart, if its starter was recorded; a chat with
no recorded starter is never bound. One whose starter can't be read as its process starts (the
who-started record is there but can't be opened, and the server's copy of it in memory doesn't name
the chat) is not taken for one with none: on or off, its Claude turns are refused with "Login
reservations on this Sova can't be read right now." until it starts again and it can be read; while
it can't, that chat can make no session or copy. A worker, helper or team member follows the chat at
the top of its chain. No extension needs to be running for any of this. While reservations are off,
every chat keeps this device's order with every reserved login left out; while they are on:

- **In a group.** A chat whose starter is one of a group's callers, of any kind (`peer:`, `operator`,
  `ext:<id>`: an extension listed in a group binds all its chats to it), runs only on that group's
  reserved logins, in this device's order: from its first answer, after every restart, whoever types
  in it. A limit or failed sign-in on one moves it to the group's next one with the usual note
  (§app.claude-logins/failover); nothing else is tried: no other login, no borrow, never `default`.
- **No login.** A chat started by a linked computer in no group (unless `unlistedPeers` is
  `"unreserved"`, §app.claude-logins/reserved), or by a group with no reserved login here, does not
  run: each turn ends at once with the no-login text. When every login of its group is limited the
  turn ends with the limited text ({time} the first reset); when all are off, with the off text; else,
  with the sign-in text naming the login.
- **Everyone else.** A chat started on this Sova's page, by an extension or by a schedule that no group
  lists, or with `unlistedPeers: "unreserved"` by a linked computer in no group, keeps this device's
  order with every reserved login left out.
- **A helper on its worktree's own agent dir** (§chat.worktrees/worktree-config) goes by this Sova's
  record, never its tree's. When the chat it follows runs only on a group's logins, its Claude turn
  ends at once, before the tree's logins are read, with "This helper runs on its worktree's own
  settings, which have no login reserved for {label}. Start it without useWorktreeConfig."; when that
  chat has no login because a linked computer in no group started it, with the no-login text and that
  last sentence. While the record can't be read and no good copy is known it is refused as every chat
  is (§app.claude-logins/reserved). Any other such helper, or one on another provider's model, runs as
  it did.
- **The composer.** A login reserved for another group is listed but `aria-disabled` with "Reserved
  for {label}", and a pick of it is refused with "That Claude login is reserved for {label}."; while
  reservations are off, so is every reserved login, in every chat. In a group's chat every login not
  reserved for it reads "Only logins reserved for {label}" and a pick is refused with "This session
  runs only on logins reserved for {label}.". A chat with no login shows "No login reserved for this
  session" as its login. The terminal's `/claude-login` follows the same rules.

## §app.claude-logins/move-to-linked — Moving a login to a linked Sova that reserves logins

A computer can move one of its Claude logins to a linked Sova that reserves logins, as the pool
moves a login to another device (§app.claude-logins/borrow-return), but only along this path, and never
between two Sovas that share logins: with each granting the other Sync logins (§mesh.peers/grants) they
are one pool already. Every Sova has both sides.

- **Move.** `POST /api/claude/accounts/:id/hand-over` `{peer, group}` (this host's page or an
  extension's key) takes a login this device holds. It first asks the linked Sova whether it would
  take it, so a refusal stops and sends nothing; then it lets every Claude process on the login
  finish, for up to 2 minutes, and stop (§app.claude-logins/drain), and sends its identity and
  credentials to `peer` over the peer listener only. The receiving Sova takes it only while
  reservations are on there, only for a group it lists, only from a linked computer that is one of
  that group's callers, and only while the two don't share logins; otherwise it refuses and stores
  and logs nothing. Its peer routes (`/api/peer/claude-handover/*`) go with the sessions grant
  (§mesh.peers/grants), which every linked computer that starts sessions there has: the gate is the
  group for moving a login in, and who moved it for replacing it or taking it back. A login whose id
  is already there is replaced only by the computer that moved it in; from any other it is
  `refused`. It writes the reservation before it registers the login. Once stored there, this
  computer deletes its own copy as plain files (never `claude auth logout`) and drops it from its
  logins and its pool, keeping a note: `GET /api/claude/accounts` lists it under `handedOver` (its
  email, plan, label, the peer, the group, when, and `unlinked` while that Sova isn't linked), as
  does Settings → Accounts (§app.claude-logins/accounts-tab). A refusal keeps the login where it was
  and answers 409 with a `code`: `not-held`, `busy`, `peer-offline`, `needs-update`,
  `reservations-off`, `not-in-group`, `shares-logins` (it says to turn off Sync logins for that Sova
  on the Mesh page first) or `refused`; messages name the peer by its label ("{Sova} can't be
  reached", "{Sova} needs an update", "{Sova} refused it"). If the two start sharing logins after
  the move, or a third Sova shares logins with both, the login stays where it is: what the pool it
  left says of it as gone never deletes the copy that moved. A later Remove, or signing it in again
  on another device, still does.
- **Take back.** `POST /api/claude/accounts/:id/take-back` asks the linked Sova for it, which hands
  it only to the computer that moved it there, even when its group is gone or no longer lists that
  computer, with reservations on or off there. Another computer its listed group lists can use it
  but not take it, and is refused with `not-mover`, "Only the computer that moved this login to
  {Sova} can take it back."; anyone else with `not-handed`. Nobody can take back a login that was
  signed in there. It isn't handed over once someone there unreserved it, nor while the record there
  can't be read and no good copy is known, nor while that Sova's own pool has it on another device
  (refused naming that device, nothing changed, until it is back). Its chats there stop on it first:
  taking back waits up to 2 minutes for them, then a reply still running is stopped, so the
  credentials never leave while in use; meanwhile the pool there neither lends nor moves it. This
  computer adds it back, held here, and the linked Sova then deletes its copy and its reservation.
  If taking back fails, this computer calls it off and the login works on the linked Sova again; if
  this computer disappeared before the files were sent, it works there again within about
  30 seconds. Once the files were sent and this computer can't confirm it holds nothing of them (a
  crash, a link that stays down), the copy there stays unused until the login is taken back again,
  so taking back never leaves it live in two places. Credentials are taken back only for a login
  this computer moved, only from the Sova it went to (`not-handed` otherwise), found by node
  identity, else by peer id. While that Sova isn't linked, a login still there is refused with
  `peer-offline`: link this computer to it again first. A computer is known by its mesh
  identity, which unlinking and linking again keeps; a new tailnet node id, a regenerated LAN key, a
  change between LAN and tailnet, or a wiped or lost computer's replacement is another computer,
  which can't take back what the first one moved. Its chats there can still use the login once the
  group lists the new identity; to replace it, sign in afresh on the new computer, move that login,
  and remove the old one in the linked Sova's Settings → Accounts. Neither side ever logs or answers
  a credential. Until the linked Sova confirms it dropped its copy, or answers that it holds none
  given back to this computer (another computer under its peer id doesn't count), the note stays, it
  and the answer carry `releasePending`, and the next take-back asks only for that. Known gap: if
  the linked Sova stores a moved login but its answer never arrives, both keep a copy and this
  computer has no note of it, so taking it back is refused (`not-handed`); moving it there again
  repairs it. Known limit: a linked Sova on macOS gives back the login's credentials file and
  neither reads nor deletes its keychain item (§app.claude-logins/macos-keychain), so a login with
  only the item is refused and goes on working there, and a sign-in renewed only in the item isn't
  what comes back.
- **Sign in again** on the linked Sova is its own flow for that login, which keeps the reservation.
  Known limit: once the login's files were sent back, a new sign-in there isn't kept: it goes with
  that copy when it is released.
- **What an extension reads.** Support is the extension contract number: `GET /api/commands`
  `server.extensionContract` at least 24 on both Sovas.
